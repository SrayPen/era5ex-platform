"""Command-line interface for :mod:`era5ex`."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any, Sequence

from . import __version__
from .client import Client
from .exceptions import Era5ExError
from .tiles import parse_tile, tile_for_point, tiles_for_bbox


def _human_bytes(value: int | None) -> str:
    if value is None:
        return "unknown"
    size = float(value)
    for unit in ("B", "KiB", "MiB", "GiB", "TiB"):
        if abs(size) < 1024 or unit == "TiB":
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.2f} {unit}"
        size /= 1024
    return f"{value} B"


def _selection(parser: argparse.ArgumentParser, *, positional: bool = True) -> None:
    if positional:
        parser.add_argument("indices", nargs="*", help="Index IDs, for example TXx RX1day")
    parser.add_argument("--frequency", choices=("monthly", "annual", "yearly"))
    parser.add_argument("--family", help="Index family, for example single or compound")
    parser.add_argument("--theme", help="Theme/category, for example temperature")
    parser.add_argument("--metric", help="Metric, for example value, days, count, or duration_max")
    parser.add_argument("--time", help="One period or range: YYYY, YYYY-MM, or START:END")
    parser.add_argument("--start", help="First year/month (alternative to --time)")
    parser.add_argument("--end", help="Last year/month (alternative to --time)")
    spatial = parser.add_mutually_exclusive_group()
    spatial.add_argument("--bbox", nargs=4, type=float, metavar=("W", "S", "E", "N"))
    spatial.add_argument("--tile", action="append", help="20-degree tile ID; repeat for several")


def _selection_args(args: argparse.Namespace) -> dict[str, Any]:
    result = {
        "indices": getattr(args, "indices", None) or None,
        "frequency": getattr(args, "frequency", None),
        "family": getattr(args, "family", None),
        "theme": getattr(args, "theme", None),
        "metric": getattr(args, "metric", None),
        "time": getattr(args, "time", None),
        "start": getattr(args, "start", None),
        "end": getattr(args, "end", None),
        "bbox": getattr(args, "bbox", None),
        "tile": getattr(args, "tile", None),
    }
    return {key: value for key, value in result.items() if value is not None}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="era5ex",
        description="Discover and download ERA5-EX climate-extreme data.",
    )
    parser.add_argument("--version", action="version", version=f"era5ex {__version__}")
    parser.add_argument("--catalog", help="Catalog URL, local JSON/CSV file, or directory")
    parser.add_argument("--release", help="Release/collection ID")
    parser.add_argument("--cache-dir", type=Path, help="Persistent download cache")
    parser.add_argument(
        "--local-root",
        type=Path,
        help="Local release root containing manifest storage_key paths or basenames",
    )
    parser.add_argument(
        "--data-base-url",
        help="Base URL for data files, joined to each storage_key. Overridden by an "
        "href already in the catalog; falls back to $ERA5EX_DATA_BASE_URL",
    )
    parser.add_argument("--timeout", type=float, default=30.0, help="Network timeout in seconds")
    commands = parser.add_subparsers(dest="command", required=True)

    indices = commands.add_parser("indices", aliases=["list"], help="List available indices")
    indices.add_argument("--frequency", choices=("monthly", "annual", "yearly"))
    indices.add_argument("--family")
    indices.add_argument("--theme")
    indices.add_argument("--metric")
    indices.add_argument("--json", action="store_true")

    plan = commands.add_parser("plan", help="Preview files, URLs, and total size")
    _selection(plan)
    plan.add_argument("--json", action="store_true")

    download = commands.add_parser("download", help="Download selected assets")
    _selection(download)
    download.add_argument("--output", type=Path, help="Output directory (default: cache)")
    download.add_argument("--no-cache", action="store_true", help="Require and use --output")
    download.add_argument("--no-resume", action="store_true")
    download.add_argument("--retries", type=int, default=3)
    download.add_argument("--overwrite", action="store_true")
    download.add_argument("--json", action="store_true")

    tile = commands.add_parser("tile", help="Resolve points, boxes, or tile IDs")
    tile_mode = tile.add_mutually_exclusive_group(required=True)
    tile_mode.add_argument("--point", nargs=2, type=float, metavar=("LON", "LAT"))
    tile_mode.add_argument("--bbox", nargs=4, type=float, metavar=("W", "S", "E", "N"))
    tile_mode.add_argument("--id")
    tile.add_argument("--json", action="store_true")
    return parser


def _client(args: argparse.Namespace) -> Client:
    return Client(
        catalog_url=args.catalog,
        release=args.release,
        cache_dir=args.cache_dir,
        local_root=args.local_root,
        data_base_url=args.data_base_url,
        timeout=args.timeout,
    )


def _run(args: argparse.Namespace) -> int:
    if args.command == "tile":
        if args.point:
            tiles = (tile_for_point(*args.point),)
        elif args.bbox:
            tiles = tiles_for_bbox(args.bbox)
        else:
            tiles = (parse_tile(args.id),)
        rows = [
            {"id": tile.id, "geographic_id": tile.geographic_id, "bbox": list(tile.bbox)}
            for tile in tiles
        ]
        if args.json:
            print(json.dumps(rows, indent=2))
        else:
            for row in rows:
                print(f"{row['id']}\t{row['geographic_id']}\t{','.join(map(str, row['bbox']))}")
        return 0

    client = _client(args)
    if args.command in {"indices", "list"}:
        rows = client.list_indices(
            frequency=args.frequency,
            family=args.family,
            theme=args.theme,
            metric=args.metric,
        )
        if args.json:
            print(json.dumps([row.to_dict() for row in rows], indent=2))
        else:
            print("ID\tFAMILY\tTHEME\tFREQUENCIES\tMETRICS\tUNIT")
            for row in rows:
                print(
                    "\t".join(
                        (
                            row.id,
                            row.family,
                            row.theme,
                            ",".join(row.frequencies),
                            ",".join(row.metrics),
                            row.unit,
                        )
                    )
                )
        return 0

    plan = client.plan_download(**_selection_args(args))
    if args.command == "plan":
        if args.json:
            print(json.dumps(plan.to_dict(), indent=2))
        else:
            print(f"Files: {plan.file_count}")
            print(f"Size:  {_human_bytes(plan.total_bytes)}")
            for url in plan.urls:
                print(url)
        return 0

    result = client.download(
        plan,
        destination=args.output,
        cache=not args.no_cache,
        resume=not args.no_resume,
        retries=args.retries,
        overwrite=args.overwrite,
    )
    if args.json:
        print(json.dumps(result.to_dict(), indent=2))
    else:
        for path in result.paths:
            print(path)
        print(f"Downloaded: {len(result.downloaded)}; cache hits: {len(result.cached)}")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entry point. Returns an exit status to ease embedding and testing."""

    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return _run(args)
    except (Era5ExError, OSError, ValueError) as exc:
        parser.exit(2, f"era5ex: error: {exc}\n")
    return 2


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())

#!/usr/bin/env python3
"""Generate the ERA5-EX public catalog from science config and real assets.

The script uses only the Python standard library.  It imports the project's
lightweight ``ERA5EX_monthly_preprint/code/config.py`` for the authoritative index
sets and recombination rules, then inventories the annual and monthly merged
NetCDF directories.  Absolute input paths are never written to public JSON.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from typing import Any


PLATFORM_ROOT = Path(__file__).resolve().parents[1]
WORKSPACE_ROOT = PLATFORM_ROOT.parent
sys.path.insert(0, str(PLATFORM_ROOT))

from catalog.metadata import (  # noqa: E402
    COMMON_CAVEATS,
    COMPOUND_EVENTS,
    COMPOUND_METRICS,
    DATASET,
    SINGLE_INDICES,
)


DEFAULT_CONFIG = WORKSPACE_ROOT / "ERA5EX_monthly_preprint" / "code" / "config.py"
DEFAULT_ANNUAL = (
    WORKSPACE_ROOT
    / "Analysis_revision_v1"
    / "outputs"
    / "ERA5-EX Dataset"
)
DEFAULT_MONTHLY = (
    WORKSPACE_ROOT / "ERA5EX_monthly_preprint" / "data" / "merged"
)
DEFAULT_OUTPUT = PLATFORM_ROOT / "public" / "catalog"


def _load_config(path: Path) -> ModuleType:
    if not path.is_file():
        raise FileNotFoundError(f"science config not found: {path}")
    spec = importlib.util.spec_from_file_location("era5ex_monthly_config", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot import science config: {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    rendered = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    path.write_text(rendered, encoding="utf-8", newline="\n")


def _dataset_fields() -> dict[str, Any]:
    return {
        "dataset_id": DATASET["id"],
        "dataset_version": DATASET["version"],
        "catalog_version": DATASET["catalog_version"],
        "license": DATASET["license"],
        "doi": DATASET["doi"],
        "doi_url": DATASET["doi_url"],
        "version_doi": DATASET["version_doi"],
        "version_doi_url": DATASET["version_doi_url"],
    }


def _time_range(config: ModuleType) -> dict[str, Any]:
    start = int(config.YEAR_START)
    end = int(config.YEAR_END)
    return {
        "start": f"{start:04d}-01-01",
        "end": f"{end:04d}-12-31",
        "start_year": start,
        "end_year": end,
        "annual_steps": end - start + 1,
        "monthly_steps": (end - start + 1) * 12,
    }


def _single_class(config: ModuleType, index_id: str) -> str:
    groups = (
        ("monthly_standard", set(config.MONTHLY_STANDARD)),
        ("monthly_extension", set(config.MONTHLY_EXTENSION)),
        ("spell_days_monthly_additive", set(config.SPELL_ADDITIVE)),
        ("spell_length_within_month", set(config.SPELL_WITHIN_MONTH)),
    )
    found = [label for label, members in groups if index_id in members]
    if len(found) != 1:
        raise ValueError(
            f"{index_id}: expected one definition class from config, got {found}"
        )
    return found[0]


def _single_caveats(config: ModuleType, index_id: str) -> list[str]:
    caveats: list[str] = []
    if index_id in config.MONTHLY_EXTENSION:
        caveats.append(
            "The monthly value is an ERA5-EX extension of an index normally defined annually."
        )
    if index_id in config.SPELL_ADDITIVE:
        caveats.append(
            "Qualifying spells are identified on each complete calendar-year series; spell days are then attributed to their months, so monthly values sum to the annual value."
        )
    if index_id in config.SPELL_WITHIN_MONTH:
        caveats.append(
            "The monthly statistic truncates runs at month boundaries and cannot be recombined to the annual maximum; use the annual collection for annual CDD/CWD."
        )
    if index_id == "RX5day":
        caveats.append(
            "Five-day windows are labelled by their last day and do not cross a calendar-year boundary."
        )
    if index_id == "SDII":
        caveats.append(
            "A reporting period with no wet days has an undefined value (NaN), not zero."
        )
    if index_id in {"R95p", "R99p"}:
        caveats.append(
            "The percentile is computed from pooled baseline wet days, and only reporting-period wet days strictly above that threshold contribute."
        )
    return caveats


def _single_availability(
    config: ModuleType, index_id: str
) -> dict[str, dict[str, Any]]:
    monthly_variable = (
        f"{index_id}_within_month" if index_id in {"CDD", "CWD"} else index_id
    )
    annual_collection = "era5-ex-annual-v1"
    monthly_collection = "era5-ex-monthly-v1"
    return {
        "annual": {
            "available": True,
            "collection_id": annual_collection,
            "variable": index_id,
            "variable_name": index_id,
            "file_id": f"annual:{index_id}",
            "definition_scope": "calendar_year",
        },
        "monthly": {
            "available": True,
            "collection_id": monthly_collection,
            "variable": monthly_variable,
            "variable_name": monthly_variable,
            "file_id": f"monthly:{index_id}",
            "definition_scope": (
                "within_month" if index_id in {"CDD", "CWD"} else "calendar_month"
            ),
        },
    }


def _single_layers(config: ModuleType) -> list[dict[str, Any]]:
    science_ids = list(config.MONTHLY_INDICES)
    if len(science_ids) != 26 or len(set(science_ids)) != 26:
        raise ValueError("config.py must define exactly 26 unique single indices")
    if set(science_ids) != set(SINGLE_INDICES):
        missing = sorted(set(science_ids) - set(SINGLE_INDICES))
        extra = sorted(set(SINGLE_INDICES) - set(science_ids))
        raise ValueError(f"single metadata mismatch; missing={missing}, extra={extra}")

    result = []
    temporal = _time_range(config)
    for index_id in science_ids:
        meta = SINGLE_INDICES[index_id]
        annual_definition = meta["definition"]
        monthly_definition = annual_definition
        if index_id == "CDD":
            monthly_definition = (
                "Maximum length of a run of days with precipitation below 1 mm lying inside the month; runs are truncated at month boundaries."
            )
        elif index_id == "CWD":
            monthly_definition = (
                "Maximum length of a run of days with precipitation at least 1 mm lying inside the month; runs are truncated at month boundaries."
            )

        result.append(
            {
                "id": index_id,
                "short_name": index_id,
                "title": meta["title"],
                "display_name": meta["title"],
                "family": "single",
                "theme": meta["theme"],
                "event": None,
                "metric": None,
                "definition": annual_definition,
                "definitions": {
                    "annual": annual_definition,
                    "monthly": monthly_definition,
                },
                "definition_class": _single_class(config, index_id),
                "units": meta["units"],
                "recombines_to_annual_by": config.RECOMBINE[index_id],
                "recombination": config.RECOMBINE[index_id],
                "time_range": temporal,
                "baseline_period": f"{config.BASE_START}-{config.BASE_END}",
                "availability": _single_availability(config, index_id),
                "caveats": _single_caveats(config, index_id),
                "version": DATASET["version"],
                "license": DATASET["license"],
                "doi": DATASET["doi"],
                "version_doi": DATASET["version_doi"],
                "version_doi_url": DATASET["version_doi_url"],
            }
        )
    return result


def _compound_caveats(metric: str) -> list[str]:
    caveats = [
        "The annual collection publishes compound occurrence days only; event counts and duration statistics are monthly-only.",
        "Dry and wet compound events use a 1.5 mm precipitation split, distinct from the 1 mm single-index wet-day threshold.",
    ]
    if metric == "count":
        caveats.append(
            "Each full-year run has one start and is assigned to the month containing that start, including runs crossing a month boundary."
        )
    elif metric.startswith("dur_"):
        caveats.append(
            "Runs are truncated at month boundaries; monthly duration extrema or means do not reconstruct an annual duration statistic."
        )
    return caveats


def _compound_layers(config: ModuleType) -> list[dict[str, Any]]:
    events = list(config.COMPOUND_EVENTS)
    if len(events) != 8 or len(set(events)) != 8:
        raise ValueError("config.py must define exactly eight unique compound events")
    if set(events) != set(COMPOUND_EVENTS):
        missing = sorted(set(events) - set(COMPOUND_EVENTS))
        extra = sorted(set(COMPOUND_EVENTS) - set(events))
        raise ValueError(f"compound metadata mismatch; missing={missing}, extra={extra}")

    metrics = list(config.COMPOUND_RECOMBINE)
    if set(metrics) != set(COMPOUND_METRICS) or len(metrics) != 5:
        raise ValueError("config.py must define the five documented compound metrics")

    result = []
    temporal = _time_range(config)
    for event in events:
        event_meta = COMPOUND_EVENTS[event]
        for metric in metrics:
            metric_meta = COMPOUND_METRICS[metric]
            index_id = f"{event}.{metric}"
            annual = metric == "days"
            annual_availability: dict[str, Any]
            if annual:
                annual_availability = {
                    "available": True,
                    "collection_id": "era5-ex-annual-v1",
                    "variable": f"{event}_events",
                    "variable_name": f"{event}_events",
                    "file_id": f"annual:{index_id}",
                    "definition_scope": "calendar_year",
                }
            else:
                annual_availability = {
                    "available": False,
                    "collection_id": "era5-ex-annual-v1",
                    "variable": None,
                    "variable_name": None,
                    "file_id": None,
                    "reason": "The released annual collection contains compound occurrence days only.",
                }

            definition = f"{event_meta['condition']} {metric_meta['definition']}"
            result.append(
                {
                    "id": index_id,
                    "short_name": index_id,
                    "title": f"{event_meta['title']} - {metric_meta['title']}",
                    "display_name": f"{event_meta['title']} - {metric_meta['title']}",
                    "family": "compound",
                    "theme": "compound",
                    "event": event,
                    "metric": metric,
                    "condition": event_meta["condition"],
                    "definition": definition,
                    "definitions": {
                        "annual": definition if annual else None,
                        "monthly": definition,
                    },
                    "definition_class": metric_meta["definition_class"],
                    "units": metric_meta["units"],
                    "recombines_to_annual_by": config.COMPOUND_RECOMBINE[metric],
                    "recombination": config.COMPOUND_RECOMBINE[metric],
                    "time_range": temporal,
                    "baseline_period": f"{config.BASE_START}-{config.BASE_END}",
                    "availability": {
                        "annual": annual_availability,
                        "monthly": {
                            "available": True,
                            "collection_id": "era5-ex-monthly-v1",
                            "variable": f"{event}_{metric}",
                            "variable_name": f"{event}_{metric}",
                            "file_id": f"monthly:{index_id}",
                            "definition_scope": "calendar_month",
                        },
                    },
                    "caveats": _compound_caveats(metric),
                    "version": DATASET["version"],
                    "license": DATASET["license"],
                    "doi": DATASET["doi"],
                    "version_doi": DATASET["version_doi"],
                    "version_doi_url": DATASET["version_doi_url"],
                }
            )
    return result


def _expected_filename(
    layer: dict[str, Any], frequency: str, config: ModuleType
) -> str | None:
    if not layer["availability"][frequency]["available"]:
        return None
    start, end = config.YEAR_START, config.YEAR_END
    if layer["family"] == "single":
        stem = layer["availability"][frequency]["variable"]
        return (
            f"{stem}_{start}_{end}.nc"
            if frequency == "annual"
            else f"{stem}_monthly.nc"
        )
    event = layer["event"]
    metric = layer["metric"]
    return (
        f"{event}_{start}_{end}.nc"
        if frequency == "annual"
        else f"{event}_{metric}_monthly.nc"
    )


def resolve_href(storage_key: str, base_url: str | None) -> str | None:
    """Absolute download URL, or None when no serving endpoint is configured.

    `storage_key` is the stable part of a file's identity; the host is not. The
    catalog is generated before a host is chosen, so href stays null and every
    consumer must treat "listed" and "downloadable" as separate facts. Supplying
    a base URL later turns the same catalog into a working one without changing
    anything else.
    """
    if not base_url:
        return None
    return base_url.rstrip("/") + "/" + storage_key.lstrip("/")


def _digest_cache_path(output_dir: Path) -> Path:
    """Kept OUT of the published directory.

    The cache is keyed by absolute local path, and this module promises that
    absolute input paths never reach public JSON. Writing it beside the catalog
    would have shipped the generating machine's filesystem layout."""
    return PLATFORM_ROOT / ".sha256-cache.json"


def _load_digest_cache(path: Path) -> dict[str, Any]:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def file_sha256(path: Path, cache: dict[str, Any] | None) -> str:
    """SHA-256 of a file, cached on (size, mtime).

    The release is ~62 GB, so hashing it on every catalog regeneration would be
    minutes of pointless I/O. Size alone cannot detect silent corruption - a
    flipped byte keeps the length - so the digest is worth computing once and
    reusing until the file actually changes.
    """
    stat = path.stat()
    key = str(path)
    signature = [stat.st_size, int(stat.st_mtime)]
    if cache is not None:
        hit = cache.get(key)
        if hit and hit.get("signature") == signature:
            return str(hit["sha256"])

    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 22), b""):
            digest.update(block)
    value = digest.hexdigest()
    if cache is not None:
        cache[key] = {"signature": signature, "sha256": value}
    return value


def _file_record(
    layer: dict[str, Any],
    frequency: str,
    filename: str,
    directory: Path,
    base_url: str | None = None,
    digests: dict[str, Any] | None = None,
) -> dict[str, Any]:
    path = directory / filename
    present = path.is_file()
    size = path.stat().st_size if present else 0
    status = "ready" if present and size > 0 else "missing"
    storage_key = f"global/{frequency}/{filename}"
    href = resolve_href(storage_key, base_url)
    checksum = file_sha256(path, digests) if status == "ready" else None
    return {
        "sha256": checksum,
        "id": layer["availability"][frequency]["file_id"],
        "index_id": layer["id"],
        "layer_id": layer["id"],
        "collection_id": layer["availability"][frequency]["collection_id"],
        "frequency": frequency,
        "filename": filename,
        "basename": filename,
        "variable": layer["availability"][frequency]["variable"],
        "media_type": "application/x-netcdf",
        "bytes": size,
        "status": status,
        # published means "a consumer can fetch it", which is stricter than
        # "the file exists on the machine that generated this catalog"
        "published": bool(href) and status == "ready",
        "storage_key": storage_key,
        "href": href,
    }


def _files_catalog(
    config: ModuleType,
    layers: list[dict[str, Any]],
    annual_dir: Path,
    monthly_dir: Path,
    base_url: str | None = None,
    digests: dict[str, Any] | None = None,
) -> dict[str, Any]:
    records = []
    expected_paths: set[Path] = set()
    for layer in layers:
        for frequency, directory in (("annual", annual_dir), ("monthly", monthly_dir)):
            filename = _expected_filename(layer, frequency, config)
            if filename is None:
                continue
            expected_paths.add(directory / filename)
            records.append(
                _file_record(layer, frequency, filename, directory, base_url, digests)
            )

    excluded = []
    for frequency, directory in (("annual", annual_dir), ("monthly", monthly_dir)):
        if not directory.is_dir():
            continue
        for path in sorted(directory.iterdir(), key=lambda item: item.name):
            if not path.is_file():
                continue
            if path.name.endswith(".partial") or ".partial" in path.name:
                excluded.append(
                    {
                        "frequency": frequency,
                        "filename": path.name,
                        "bytes": path.stat().st_size,
                        "status": "excluded_partial",
                        "reason": "Incomplete temporary output; never exposed as an asset.",
                    }
                )

    unexpected = []
    for frequency, directory in (("annual", annual_dir), ("monthly", monthly_dir)):
        if not directory.is_dir():
            continue
        for path in sorted(directory.glob("*.nc"), key=lambda item: item.name):
            if path not in expected_paths:
                unexpected.append(
                    {
                        "frequency": frequency,
                        "filename": path.name,
                        "bytes": path.stat().st_size,
                        "status": "excluded_unregistered",
                        "reason": "NetCDF is not mapped to a registry layer.",
                    }
                )

    ready = [record for record in records if record["status"] == "ready"]
    return {
        **_dataset_fields(),
        "generated_from": [
            "ERA5EX_monthly_preprint/code/config.py",
            "Analysis_revision_v1/outputs/ERA5-EX Dataset",
            "ERA5EX_monthly_preprint/data/merged",
        ],
        "files": records,
        "excluded_files": excluded + unexpected,
        "summary": {
            "expected": len(records),
            "ready": len(ready),
            "missing": len(records) - len(ready),
            "excluded": len(excluded) + len(unexpected),
            "ready_bytes": sum(record["bytes"] for record in ready),
            "annual_ready": sum(
                record["frequency"] == "annual" for record in ready
            ),
            "monthly_ready": sum(
                record["frequency"] == "monthly" for record in ready
            ),
        },
    }


def _tile_schema() -> dict[str, Any]:
    tiles = []
    for v in range(9):
        north = 90 - 20 * v
        south = north - 20
        for h in range(18):
            west = -180 + 20 * h
            east = west + 20
            tiles.append(
                {
                    "id": f"h{h:02d}v{v:02d}",
                    "h": h,
                    "v": v,
                    "bbox": [west, south, east, north],
                }
            )
    return {
        "id": "era5-ex-global-20deg-v1",
        "status": "schema_defined_assets_not_generated",
        "crs": "EPSG:4326",
        "axis_order": ["longitude", "latitude"],
        "origin": [-180, 90],
        "bbox": [-180, -90, 180, 90],
        "tile_size_degrees": [20, 20],
        "tile_width_degrees": 20,
        "tile_height_degrees": 20,
        "matrix_width": 18,
        "matrix_height": 9,
        "columns": 18,
        "rows": 9,
        "tile_count": 162,
        "id_template": "h{h:02d}v{v:02d}",
        "storage_key_template": "tiles/{frequency}/{index_id}/{tile_id}.nc",
        "coordinate_membership": "west <= longitude < east and south < latitude <= north; the southernmost row also includes latitude = -90",
        "bbox_order": ["west", "south", "east", "north"],
        "tiles": tiles,
    }


def _availability_catalog(layers: list[dict[str, Any]]) -> dict[str, Any]:
    rows = [
        {
            "index_id": layer["id"],
            "family": layer["family"],
            "event": layer.get("event"),
            "metric": layer.get("metric"),
            "annual": layer["availability"]["annual"]["available"],
            "monthly": layer["availability"]["monthly"]["available"],
        }
        for layer in layers
    ]
    return {
        **_dataset_fields(),
        "rows": rows,
        "summary": {
            "logical_layers": len(rows),
            "single_layers": sum(row["family"] == "single" for row in rows),
            "compound_layers": sum(row["family"] == "compound" for row in rows),
            "annual_layers": sum(row["annual"] for row in rows),
            "monthly_layers": sum(row["monthly"] for row in rows),
            "annual_compound_layers": sum(
                row["family"] == "compound" and row["annual"] for row in rows
            ),
        },
    }


def _collections_catalog(
    config: ModuleType,
    files_catalog: dict[str, Any],
    availability: dict[str, Any],
) -> dict[str, Any]:
    temporal = _time_range(config)
    ready = files_catalog["files"]

    def stats(frequency: str) -> tuple[int, int]:
        selected = [
            item
            for item in ready
            if item["frequency"] == frequency and item["status"] == "ready"
        ]
        return len(selected), sum(item["bytes"] for item in selected)

    annual_count, annual_bytes = stats("annual")
    monthly_count, monthly_bytes = stats("monthly")
    base_collection = {
        "spatial_extent": {
            "bbox": [-180, -90, 180, 90],
            "crs": DATASET["crs"],
            "resolution_degrees": DATASET["spatial_resolution_degrees"],
            "grid_shape": {"latitude": 1801, "longitude": 3600},
            "latitude_order": "north_to_south",
        },
        "baseline_period": f"{config.BASE_START}-{config.BASE_END}",
        "license": DATASET["license"],
        "doi": DATASET["doi"],
        "version_doi": DATASET["version_doi"],
        "version_doi_url": DATASET["version_doi_url"],
        "version": DATASET["version"],
        "delivery": {
            "global_netcdf": "ready_for_publication",
            "20_degree_tiles": "schema_defined_assets_not_generated",
        },
    }
    collections = [
        {
            **base_collection,
            "id": "era5-ex-annual-v1",
            "title": "ERA5-EX annual indices v1.0",
            "frequency": "annual",
            "time_range": {
                "start": str(config.YEAR_START),
                "end": str(config.YEAR_END),
                "steps": temporal["annual_steps"],
            },
            "available_layers": availability["summary"]["annual_layers"],
            "ready_files": annual_count,
            "ready_bytes": annual_bytes,
            "compound_scope": "event_days_only",
        },
        {
            **base_collection,
            "doi": "10.57760/sciencedb.01h3n",
            "version_doi": "10.57760/sciencedb.01h3n",
            "version_doi_url": "https://doi.org/10.57760/sciencedb.01h3n",
            "id": "era5-ex-monthly-v1",
            "title": "ERA5-EX monthly indices v1.0",
            "frequency": "monthly",
            "time_range": {
                "start": f"{config.YEAR_START}-01",
                "end": f"{config.YEAR_END}-12",
                "steps": temporal["monthly_steps"],
            },
            "available_layers": availability["summary"]["monthly_layers"],
            "ready_files": monthly_count,
            "ready_bytes": monthly_bytes,
            "compound_scope": "days_count_and_within_month_durations",
        },
    ]
    grid = _tile_schema()
    return {
        **_dataset_fields(),
        "collections": collections,
        "availability_summary": availability["summary"],
        "grid": grid,
        "tile_schema": grid,
        "common_caveats": COMMON_CAVEATS,
    }


def build_catalogs(
    config_path: Path,
    annual_dir: Path,
    monthly_dir: Path,
    base_url: str | None = None,
    digests: dict[str, Any] | None = None,
) -> dict[str, dict[str, Any]]:
    config = _load_config(config_path)
    layers = _single_layers(config) + _compound_layers(config)
    files = _files_catalog(config, layers, annual_dir, monthly_dir, base_url, digests)
    availability = _availability_catalog(layers)
    indices = {
        **_dataset_fields(),
        "time_range": _time_range(config),
        "baseline_period": f"{config.BASE_START}-{config.BASE_END}",
        "common_caveats": COMMON_CAVEATS,
        "indices": layers,
        "summary": availability["summary"],
    }
    collections = _collections_catalog(config, files, availability)
    return {
        "indices.json": indices,
        "collections.json": collections,
        "files.json": files,
        "availability.json": availability,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--annual-dir", type=Path, default=DEFAULT_ANNUAL)
    parser.add_argument("--monthly-dir", type=Path, default=DEFAULT_MONTHLY)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument(
        "--base-url",
        default=os.environ.get("ERA5EX_DATA_BASE_URL"),
        help=(
            "Root URL that serves the NetCDF assets, e.g. "
            "https://example.org/era5ex. Files are addressed as "
            "<base-url>/<storage_key>. Omit it and every href stays null, "
            "which is the honest state until a host exists."
        ),
    )
    parser.add_argument(
        "--allow-missing",
        action="store_true",
        help="Write a development catalog even when expected assets are missing.",
    )
    args = parser.parse_args()

    cache_path = _digest_cache_path(args.output)
    digests = _load_digest_cache(cache_path)
    before = len(digests)
    catalogs = build_catalogs(
        args.config, args.annual_dir, args.monthly_dir, args.base_url, digests
    )
    args.output.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(digests, indent=1), encoding="utf-8")
    print(f"sha256: {len(digests)} cached ({len(digests) - before} newly computed)")
    missing = catalogs["files.json"]["summary"]["missing"]
    if missing and not args.allow_missing:
        raise SystemExit(
            f"refusing to publish catalog: {missing} expected merged assets are missing"
        )
    for filename, value in catalogs.items():
        _write_json(args.output / filename, value)

    summary = catalogs["availability.json"]["summary"]
    file_summary = catalogs["files.json"]["summary"]
    print(
        "generated "
        f"{summary['logical_layers']} layers "
        f"({summary['annual_layers']} annual, {summary['monthly_layers']} monthly); "
        f"{file_summary['ready']} files, {file_summary['ready_bytes']} bytes"
    )
    print(f"output: {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

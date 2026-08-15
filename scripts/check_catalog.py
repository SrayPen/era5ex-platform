#!/usr/bin/env python3
"""Self-check the generated ERA5-EX catalog and its source inventory."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Iterable


PLATFORM_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLATFORM_ROOT / "scripts"))

from generate_catalog import (  # noqa: E402
    DEFAULT_ANNUAL,
    DEFAULT_CONFIG,
    DEFAULT_MONTHLY,
    DEFAULT_OUTPUT,
    build_catalogs,
)


REQUIRED_INDEX_FIELDS = {
    "id",
    "short_name",
    "display_name",
    "title",
    "family",
    "definition",
    "definition_class",
    "units",
    "recombines_to_annual_by",
    "recombination",
    "time_range",
    "caveats",
    "version",
    "license",
    "doi",
    "version_doi",
    "version_doi_url",
    "availability",
}
ABSOLUTE_WINDOWS = re.compile(r"^[A-Za-z]:[\\/]")


class CatalogError(AssertionError):
    """Raised for a catalog invariant failure."""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise CatalogError(message)


def _load(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise CatalogError(f"missing generated catalog: {path.name}") from exc
    except json.JSONDecodeError as exc:
        raise CatalogError(f"invalid JSON in {path.name}: {exc}") from exc
    require(isinstance(value, dict), f"{path.name}: root must be an object")
    return value


def _walk_strings(value: Any, trail: str = "$") -> Iterable[tuple[str, str]]:
    if isinstance(value, str):
        yield trail, value
    elif isinstance(value, dict):
        for key, child in value.items():
            yield from _walk_strings(child, f"{trail}.{key}")
    elif isinstance(value, list):
        for number, child in enumerate(value):
            yield from _walk_strings(child, f"{trail}[{number}]")


def _check_no_local_paths(catalogs: dict[str, dict[str, Any]]) -> None:
    for filename, catalog in catalogs.items():
        for trail, value in _walk_strings(catalog):
            require(
                not ABSOLUTE_WINDOWS.match(value),
                f"{filename}{trail}: leaked absolute Windows path",
            )
            require(
                not value.startswith("\\\\"),
                f"{filename}{trail}: leaked UNC path",
            )
            require(
                not value.startswith("file://"),
                f"{filename}{trail}: leaked local file URI",
            )
            require(
                not value.startswith("/"),
                f"{filename}{trail}: leaked absolute POSIX path",
            )


def _check_release_metadata(catalogs: dict[str, dict[str, Any]]) -> None:
    expected_license = {
        "name": "CC BY 4.0",
        "spdx_id": "CC-BY-4.0",
        "url": "https://creativecommons.org/licenses/by/4.0/",
    }
    for filename, catalog in catalogs.items():
        require(catalog.get("license") == expected_license, f"{filename}: bad license")
        require(
            catalog.get("doi") == "10.6084/m9.figshare.31812172",
            f"{filename}: bad base DOI",
        )
        require(
            catalog.get("version_doi") == "10.6084/m9.figshare.31812172.v3",
            f"{filename}: bad version DOI",
        )
        require(
            catalog.get("version_doi_url")
            == "https://doi.org/10.6084/m9.figshare.31812172.v3",
            f"{filename}: bad version DOI URL",
        )


def _check_layers(indices: dict[str, Any]) -> dict[str, dict[str, Any]]:
    layers = indices.get("indices")
    require(isinstance(layers, list), "indices.json: indices must be an array")
    require(len(layers) == 66, f"expected 66 logical layers, got {len(layers)}")
    by_id = {item.get("id"): item for item in layers}
    require(len(by_id) == 66, "logical layer IDs must be unique")
    require(None not in by_id, "every logical layer needs an ID")

    singles = [item for item in layers if item.get("family") == "single"]
    compounds = [item for item in layers if item.get("family") == "compound"]
    require(len(singles) == 26, f"expected 26 single layers, got {len(singles)}")
    require(
        len(compounds) == 40, f"expected 40 compound layers, got {len(compounds)}"
    )

    for item in layers:
        missing = REQUIRED_INDEX_FIELDS - set(item)
        require(not missing, f"{item.get('id')}: missing fields {sorted(missing)}")
        require(item["definition"].strip() != "", f"{item['id']}: blank definition")
        require(item["short_name"] == item["id"], f"{item['id']}: bad short_name")
        require(item["display_name"], f"{item['id']}: blank display_name")
        require(
            item["license"]["spdx_id"] == "CC-BY-4.0",
            f"{item['id']}: wrong data license",
        )
        require(
            item["version_doi"] == "10.6084/m9.figshare.31812172.v3",
            f"{item['id']}: wrong version DOI",
        )
        require(item["definition_class"], f"{item['id']}: blank definition class")
        require(item["units"], f"{item['id']}: blank units")
        require(
            item["recombines_to_annual_by"]
            in {"sum", "max", "min", "daymean", "ratio", "none"},
            f"{item['id']}: invalid recombination rule",
        )
        require(
            item["recombination"] == item["recombines_to_annual_by"],
            f"{item['id']}: recombination aliases disagree",
        )
        availability = item["availability"]
        require(
            set(availability) == {"annual", "monthly"},
            f"{item['id']}: availability needs annual and monthly",
        )
        require(
            availability["monthly"]["available"] is True,
            f"{item['id']}: every logical layer must be monthly",
        )
        for frequency in ("annual", "monthly"):
            require(
                availability[frequency]["variable_name"]
                == availability[frequency]["variable"],
                f"{item['id']}: {frequency} variable aliases disagree",
            )
        require(
            item["time_range"]["start_year"] == 1950
            and item["time_range"]["end_year"] == 2025,
            f"{item['id']}: wrong time range",
        )

    for item in compounds:
        expected_annual = item["metric"] == "days"
        require(
            item["availability"]["annual"]["available"] is expected_annual,
            f"{item['id']}: annual compound availability must be days-only",
        )
    require(
        by_id["CDD"]["availability"]["monthly"]["variable"]
        == "CDD_within_month",
        "CDD monthly variable alias is wrong",
    )
    require(
        by_id["CWD"]["availability"]["monthly"]["variable"]
        == "CWD_within_month",
        "CWD monthly variable alias is wrong",
    )
    return by_id


def _check_availability(
    availability: dict[str, Any], layers: dict[str, dict[str, Any]]
) -> None:
    rows = availability.get("rows")
    require(isinstance(rows, list), "availability.json: rows must be an array")
    require(len(rows) == 66, "availability matrix must have 66 rows")
    require(
        {row["index_id"] for row in rows} == set(layers),
        "availability matrix IDs do not match indices.json",
    )
    require(sum(row["annual"] for row in rows) == 34, "annual matrix count != 34")
    require(sum(row["monthly"] for row in rows) == 66, "monthly matrix count != 66")
    require(
        sum(row["family"] == "compound" and row["annual"] for row in rows) == 8,
        "annual matrix must contain exactly eight compound event-day layers",
    )
    for row in rows:
        item = layers[row["index_id"]]
        require(
            row["annual"] == item["availability"]["annual"]["available"]
            and row["monthly"] == item["availability"]["monthly"]["available"],
            f"{row['index_id']}: matrix and registry availability disagree",
        )


def _check_files(files: dict[str, Any], layers: dict[str, dict[str, Any]]) -> None:
    records = files.get("files")
    require(isinstance(records, list), "files.json: files must be an array")
    require(len(records) == 100, f"expected 100 file records, got {len(records)}")
    require(len({item["id"] for item in records}) == 100, "file IDs must be unique")
    require(
        len({(item["frequency"], item["filename"]) for item in records}) == 100,
        "frequency/filename pairs must be unique",
    )
    require(
        sum(item["frequency"] == "annual" for item in records) == 34,
        "expected 34 annual files",
    )
    require(
        sum(item["frequency"] == "monthly" for item in records) == 66,
        "expected 66 monthly files",
    )
    for item in records:
        require(item["index_id"] in layers, f"orphan file {item['id']}")
        require(item["layer_id"] == item["index_id"], f"{item['id']}: bad layer_id")
        require(item["basename"] == item["filename"], f"{item['id']}: bad basename")
        require(item["status"] == "ready", f"{item['id']} is not ready")
        require(
            isinstance(item["bytes"], int) and item["bytes"] > 0,
            f"{item['id']} has invalid byte size",
        )
        require(
            item["filename"].endswith(".nc")
            and ".partial" not in item["filename"],
            f"{item['id']} exposes an invalid filename",
        )
        require(item["href"] is None, f"{item['id']}: unpublished href must be null")
        expected_file_id = layers[item["index_id"]]["availability"][
            item["frequency"]
        ]["file_id"]
        require(item["id"] == expected_file_id, f"{item['id']}: registry link mismatch")

    summary = files["summary"]
    require(summary["ready"] == 100 and summary["missing"] == 0, "bad file summary")
    require(
        summary["ready_bytes"] == sum(item["bytes"] for item in records),
        "ready byte total is wrong",
    )
    for excluded in files.get("excluded_files", []):
        require(
            excluded["status"].startswith("excluded_"),
            f"{excluded['filename']}: invalid excluded status",
        )
        require(
            not any(item["filename"] == excluded["filename"] for item in records),
            f"{excluded['filename']}: excluded file leaked into assets",
        )


def _check_collections(collections: dict[str, Any]) -> None:
    values = collections.get("collections")
    require(isinstance(values, list) and len(values) == 2, "need two collections")
    by_frequency = {item["frequency"]: item for item in values}
    require(set(by_frequency) == {"annual", "monthly"}, "bad collection frequencies")
    require(by_frequency["annual"]["available_layers"] == 34, "annual layers != 34")
    require(
        by_frequency["monthly"]["available_layers"] == 66,
        "monthly layers != 66",
    )
    require(by_frequency["annual"]["ready_files"] == 34, "annual files != 34")
    require(by_frequency["monthly"]["ready_files"] == 66, "monthly files != 66")

    tile = collections.get("grid")
    require(isinstance(tile, dict), "missing 20-degree tile schema")
    require(
        collections.get("tile_schema") == tile,
        "grid and tile_schema aliases disagree",
    )
    require(tile["matrix_width"] == 18, "tile matrix width must be 18")
    require(tile["matrix_height"] == 9, "tile matrix height must be 9")
    require(tile["columns"] == 18 and tile["rows"] == 9, "bad grid rows/columns")
    require(tile["tile_width_degrees"] == 20, "tile width must be 20 degrees")
    require(tile["bbox"] == [-180, -90, 180, 90], "bad grid bbox")
    require(tile["id_template"] == "h{h:02d}v{v:02d}", "bad tile ID template")
    require(tile["tile_count"] == 162, "tile count must be 162")
    require(tile["status"] == "schema_defined_assets_not_generated", "bad tile status")
    tiles = tile.get("tiles")
    require(isinstance(tiles, list) and len(tiles) == 162, "need 162 tile entries")
    require(len({item["id"] for item in tiles}) == 162, "tile IDs must be unique")
    for item in tiles:
        h, v = item["h"], item["v"]
        require(0 <= h < 18 and 0 <= v < 9, f"{item['id']}: tile index out of range")
        require(item["id"] == f"h{h:02d}v{v:02d}", f"{item['id']}: noncanonical ID")
        expected = [-180 + 20 * h, 70 - 20 * v, -160 + 20 * h, 90 - 20 * v]
        require(item["bbox"] == expected, f"{item['id']}: wrong bbox")
    require(tiles[0]["bbox"] == [-180, 70, -160, 90], "wrong NW tile")
    require(tiles[-1]["bbox"] == [160, -90, 180, -70], "wrong SE tile")


def _check_up_to_date(
    actual: dict[str, dict[str, Any]],
    config: Path,
    annual_dir: Path,
    monthly_dir: Path,
) -> None:
    expected = build_catalogs(config, annual_dir, monthly_dir)
    for filename in expected:
        require(
            actual[filename] == expected[filename],
            f"{filename} is stale; rerun scripts/generate_catalog.py",
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--annual-dir", type=Path, default=DEFAULT_ANNUAL)
    parser.add_argument("--monthly-dir", type=Path, default=DEFAULT_MONTHLY)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    filenames = (
        "indices.json",
        "collections.json",
        "files.json",
        "availability.json",
    )
    catalogs = {name: _load(args.catalog / name) for name in filenames}
    _check_no_local_paths(catalogs)
    _check_release_metadata(catalogs)
    layers = _check_layers(catalogs["indices.json"])
    _check_availability(catalogs["availability.json"], layers)
    _check_files(catalogs["files.json"], layers)
    _check_collections(catalogs["collections.json"])
    _check_up_to_date(catalogs, args.config, args.annual_dir, args.monthly_dir)

    file_summary = catalogs["files.json"]["summary"]
    print("catalog check: PASS")
    print("  logical layers: 66 (26 single + 40 compound)")
    print("  availability: 34 annual + 66 monthly")
    print(
        f"  source assets: {file_summary['ready']} ready, "
        f"{file_summary['ready_bytes']} bytes, "
        f"{file_summary['excluded']} excluded"
    )
    print("  tile schema: 18 x 9 = 162 non-overlapping 20-degree cells")
    print("  release metadata: CC BY 4.0; version DOI 31812172.v3")
    print("  public path leakage: none")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except CatalogError as exc:
        print(f"catalog check: FAIL: {exc}", file=sys.stderr)
        raise SystemExit(1)

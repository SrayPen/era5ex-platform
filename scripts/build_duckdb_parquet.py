"""Build compact ZSTD Parquet datasets for in-browser DuckDB-Wasm analytics.

Reads the validated 20-degree planning-grid centre previews in
`outputs/grid-previews/` (66 monthly + 34 annual layers, 1950-2025) together
with the public catalog (`public/catalog/indices.json` and
`public/catalog/collections.json`), applies the same TXx land mask to compound
days/count layers as `server/read-only-server.mjs`, and writes four read-only
Parquet tables into `public/duckdb/data/`:

  - indices.parquet  (66 logical layers + metadata)
  - tiles.parquet    (162 canonical 20-degree grid cells)
  - annual.parquet   (34 annual layers x 1950-2025 x valid land centres)
  - monthly.parquet  (66 monthly layers x 1950-01..2025-12 x valid land centres)
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
PREVIEWS = ROOT / "outputs/grid-previews"
CATALOG = ROOT / "public/catalog"
OUT_DIR = ROOT / "public/duckdb/data"


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def build_indices_table(indices: list[dict]) -> pa.Table:
    rows = {
        "index_id": [],
        "title": [],
        "family": [],
        "theme": [],
        "event": [],
        "metric": [],
        "units": [],
        "definition_class": [],
        "recombines_to_annual_by": [],
        "baseline_period": [],
        "annual_available": [],
        "monthly_available": [],
        "definition": [],
    }
    for item in indices:
        rows["index_id"].append(item["id"])
        rows["title"].append(item.get("title", ""))
        rows["family"].append(item.get("family", ""))
        rows["theme"].append(item.get("theme", ""))
        rows["event"].append(item.get("event"))
        rows["metric"].append(item.get("metric"))
        rows["units"].append(item.get("units", ""))
        rows["definition_class"].append(item.get("definition_class", ""))
        rows["recombines_to_annual_by"].append(item.get("recombines_to_annual_by", ""))
        rows["baseline_period"].append(item.get("baseline_period"))
        avail = item.get("availability", {})
        rows["annual_available"].append(bool(avail.get("annual", {}).get("available")))
        rows["monthly_available"].append(bool(avail.get("monthly", {}).get("available")))
        rows["definition"].append(item.get("definition", ""))
    return pa.table(rows)


def build_tiles_table(tiles: list[dict], land_tile_ids: set[str]) -> pa.Table:
    rows = {
        "tile_id": [],
        "h": [],
        "v": [],
        "lon_min": [],
        "lat_min": [],
        "lon_max": [],
        "lat_max": [],
        "lon_center": [],
        "lat_center": [],
        "is_land": [],
    }
    for t in tiles:
        lon_min, lat_min, lon_max, lat_max = t["bbox"]
        rows["tile_id"].append(t["id"])
        rows["h"].append(int(t.get("h", t.get("x", 0))))
        rows["v"].append(int(t.get("v", t.get("y", 0))))
        rows["lon_min"].append(float(lon_min))
        rows["lat_min"].append(float(lat_min))
        rows["lon_max"].append(float(lon_max))
        rows["lat_max"].append(float(lat_max))
        rows["lon_center"].append(float((lon_min + lon_max) / 2.0))
        rows["lat_center"].append(float((lat_min + lat_max) / 2.0))
        rows["is_land"].append(t["id"] in land_tile_ids)
    return pa.table(
        rows,
        schema=pa.schema(
            [
                ("tile_id", pa.string()),
                ("h", pa.int16()),
                ("v", pa.int16()),
                ("lon_min", pa.float32()),
                ("lat_min", pa.float32()),
                ("lon_max", pa.float32()),
                ("lat_max", pa.float32()),
                ("lon_center", pa.float32()),
                ("lat_center", pa.float32()),
                ("is_land", pa.bool_()),
            ]
        ),
    )


def build_series_parquet(
    frequency: str,
    indices_by_id: dict[str, dict],
    out_path: Path,
) -> tuple[int, set[str]]:
    freq_dir = PREVIEWS / frequency
    txx = load_json(freq_dir / "TXx.json")
    txx_cells: dict[str, list[float | None]] = txx["cells"]
    land_tiles = {
        tid for tid, vals in txx_cells.items() if any(v is not None for v in vals)
    }

    if frequency == "monthly":
        schema = pa.schema(
            [
                ("index_id", pa.string()),
                ("tile_id", pa.string()),
                ("year", pa.int16()),
                ("month", pa.int8()),
                ("time", pa.string()),
                ("value", pa.float32()),
            ]
        )
    else:
        schema = pa.schema(
            [
                ("index_id", pa.string()),
                ("tile_id", pa.string()),
                ("year", pa.int16()),
                ("value", pa.float32()),
            ]
        )

    files = sorted(freq_dir.glob("*.json"))
    total_rows = 0
    tmp_path = out_path.with_suffix(".parquet.part")

    with pq.ParquetWriter(
        tmp_path,
        schema,
        compression="zstd",
        compression_level=9,
        use_dictionary=True,
        write_statistics=True,
    ) as writer:
        for file_path in files:
            data = load_json(file_path)
            index_id = data["index"]
            meta = indices_by_id.get(index_id, {})
            mask_with_txx = (
                meta.get("family") == "compound"
                and meta.get("metric") in {"days", "count"}
            )
            labels: list[str] = data["labels"]
            if frequency == "monthly":
                years = [int(lbl[:4]) for lbl in labels]
                months = [int(lbl[5:7]) for lbl in labels]
            else:
                years = [int(lbl) for lbl in labels]
                months = []

            col_index: list[str] = []
            col_tile: list[str] = []
            col_year: list[int] = []
            col_month: list[int] = []
            col_time: list[str] = []
            col_value: list[float] = []

            for tile_id in sorted(data["cells"].keys()):
                values = data["cells"][tile_id]
                ref_vals = txx_cells[tile_id] if mask_with_txx else None
                for i, val in enumerate(values):
                    if val is None:
                        continue
                    if ref_vals is not None and ref_vals[i] is None:
                        continue
                    col_index.append(index_id)
                    col_tile.append(tile_id)
                    col_year.append(years[i])
                    if frequency == "monthly":
                        col_month.append(months[i])
                        col_time.append(labels[i])
                    col_value.append(float(val))

            if not col_index:
                continue

            if frequency == "monthly":
                batch = pa.RecordBatch.from_arrays(
                    [
                        pa.array(col_index, type=pa.string()),
                        pa.array(col_tile, type=pa.string()),
                        pa.array(col_year, type=pa.int16()),
                        pa.array(col_month, type=pa.int8()),
                        pa.array(col_time, type=pa.string()),
                        pa.array(col_value, type=pa.float32()),
                    ],
                    schema=schema,
                )
            else:
                batch = pa.RecordBatch.from_arrays(
                    [
                        pa.array(col_index, type=pa.string()),
                        pa.array(col_tile, type=pa.string()),
                        pa.array(col_year, type=pa.int16()),
                        pa.array(col_value, type=pa.float32()),
                    ],
                    schema=schema,
                )
            writer.write_batch(batch)
            total_rows += len(col_index)

    tmp_path.replace(out_path)
    return total_rows, land_tiles


def main() -> None:
    started = time.monotonic()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    indices_doc = load_json(CATALOG / "indices.json")
    collections_doc = load_json(CATALOG / "collections.json")
    indices = indices_doc["indices"]
    tiles = collections_doc["tile_schema"]["tiles"]
    indices_by_id = {item["id"]: item for item in indices}

    annual_rows, land_tiles_annual = build_series_parquet(
        "annual", indices_by_id, OUT_DIR / "annual.parquet"
    )
    monthly_rows, land_tiles_monthly = build_series_parquet(
        "monthly", indices_by_id, OUT_DIR / "monthly.parquet"
    )
    land_tiles = land_tiles_annual | land_tiles_monthly

    pq.write_table(
        build_indices_table(indices),
        OUT_DIR / "indices.parquet",
        compression="zstd",
        compression_level=9,
    )
    pq.write_table(
        build_tiles_table(tiles, land_tiles),
        OUT_DIR / "tiles.parquet",
        compression="zstd",
        compression_level=9,
    )

    manifest = {
        "schema_version": 1,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "tables": {
            "indices": {
                "file": "indices.parquet",
                "rows": len(indices),
                "bytes": (OUT_DIR / "indices.parquet").stat().st_size,
            },
            "tiles": {
                "file": "tiles.parquet",
                "rows": len(tiles),
                "land_tiles": len(land_tiles),
                "bytes": (OUT_DIR / "tiles.parquet").stat().st_size,
            },
            "annual": {
                "file": "annual.parquet",
                "rows": annual_rows,
                "bytes": (OUT_DIR / "annual.parquet").stat().st_size,
            },
            "monthly": {
                "file": "monthly.parquet",
                "rows": monthly_rows,
                "bytes": (OUT_DIR / "monthly.parquet").stat().st_size,
            },
        },
    }
    (OUT_DIR / "manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    elapsed = time.monotonic() - started
    print(f"Built DuckDB Parquet datasets in {elapsed:.1f}s:")
    for name, info in manifest["tables"].items():
        mb = info["bytes"] / (1024 * 1024)
        print(f"  {name:8s}: {info['rows']:>10,d} rows  ({mb:6.2f} MiB)")


if __name__ == "__main__":
    main()

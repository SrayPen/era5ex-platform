from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest


@pytest.fixture
def catalog_path(tmp_path: Path) -> Path:
    assets = tmp_path / "assets"
    assets.mkdir()
    rows = []
    definitions = [
        ("TXx", "monthly-v1", "monthly", "value", "h14v03", "1950-01", "1959-12", b"tx-monthly-a"),
        ("TXx", "monthly-v1", "monthly", "value", "h15v03", "1950-01", "1959-12", b"tx-monthly-b"),
        ("TXx", "yearly-v1", "yearly", "value", "h14v03", "1950", "1959", b"tx-yearly"),
        ("dry_hot", "monthly-v1", "monthly", "days", "h14v03", "1950-01", "1959-12", b"compound-days"),
        ("dry_hot", "monthly-v1", "monthly", "count", "h14v03", "1960-01", "1969-12", b"compound-count"),
    ]
    for index, collection, frequency, metric, tile, start, end, content in definitions:
        name = f"{index}_{frequency}_{metric}_{tile}_{start}_{end}.nc"
        source = assets / name
        source.write_bytes(content)
        rows.append(
            {
                "layer_id": index,
                "collection_id": collection,
                "frequency": frequency,
                "metric": metric,
                "tile_id": tile,
                "start": start,
                "end": end,
                "basename": name,
                "bytes": len(content),
                "sha256": hashlib.sha256(content).hexdigest(),
                "href": f"assets/{name}",
                "status": "available",
            }
        )
    rows.append(
        {
            "layer_id": "TXx",
            "collection_id": "monthly-v1",
            "frequency": "monthly",
            "href": "assets/not-there.nc",
            "status": "partial",
        }
    )
    catalog = {
        "schema_version": "1.0",
        "default_collection": "monthly-v1",
        "collections": [
            {"id": "monthly-v1", "frequency": "monthly"},
            {"id": "yearly-v1", "frequency": "yearly"},
        ],
        "indices": [
            {
                "id": "TXx",
                "label": "Monthly maximum of daily maximum temperature",
                "family": "single",
                "theme": "temperature",
                "frequencies": ["monthly", "yearly"],
                "metrics": ["value"],
                "unit": "degC",
            },
            {
                "id": "dry_hot",
                "family": "compound",
                "theme": "compound",
                "frequencies": ["monthly", "yearly"],
                "metrics": ["days", "count"],
                "unit": "days",
            },
        ],
        "files": rows,
    }
    target = tmp_path / "catalog.json"
    target.write_text(json.dumps(catalog), encoding="utf-8")
    return target


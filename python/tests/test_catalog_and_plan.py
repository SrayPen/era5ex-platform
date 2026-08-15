import hashlib
import json
from pathlib import Path

import pytest

from era5ex import Client, SelectionError


def test_catalog_is_lazy_and_list_indices(catalog_path: Path):
    client = Client(catalog_path)
    assert client._catalog is None
    rows = client.list_indices(frequency="monthly", family="single")
    assert [row.id for row in rows] == ["TXx"]
    assert rows[0]["unit"] == "degC"
    assert client.catalog.default_release == "monthly-v1"


def test_plan_filters_and_summary(catalog_path: Path):
    client = Client(catalog_path)
    plan = client.plan_download(
        "TXx",
        frequency="monthly",
        time="1955-06",
        bbox=(105, 20, 110, 25),
    )
    assert plan.file_count == 1
    assert plan.total_bytes == len(b"tx-monthly-a")
    assert plan.known_bytes == plan.total_bytes
    assert plan.files[0].tile == "h14v03"
    assert plan.urls == [plan.files[0].url]
    assert plan.to_dict()["selection"]["time_start"] == "1955-06"


def test_release_metric_and_empty_time(catalog_path: Path):
    client = Client(catalog_path)
    yearly = client.plan_download("TXx", release="yearly-v1", frequency="yearly")
    assert yearly.file_count == 1
    assert yearly.files[0].frequency == "yearly"

    count = client.plan_download("dry_hot", metric="count", time=(1962, 1964))
    assert count.file_count == 1
    assert count.files[0].metric == "count"

    empty = client.plan_download("TXx", frequency="monthly", time=2020)
    assert empty.file_count == 0
    assert empty.total_bytes == 0


def test_tile_selector_accepts_coordinate_pair(catalog_path: Path):
    client = Client(catalog_path)
    by_id = client.plan_download("TXx", frequency="monthly", tile="h14v03")
    by_point = client.plan_download("TXx", frequency="monthly", tile=(105, 25))
    assert by_id.urls == by_point.urls


def test_unknown_index_and_bad_time_raise(catalog_path: Path):
    client = Client(catalog_path)
    with pytest.raises(SelectionError, match="Unknown index"):
        client.plan_download("not-an-index")
    with pytest.raises(SelectionError, match="Start time"):
        client.plan_download("TXx", start=2000, end=1990)


def test_split_catalog_directory_availability_and_aliases(tmp_path: Path):
    content = b"compound monthly data"
    (tmp_path / "dry_hot_days.nc").write_bytes(content)
    (tmp_path / "indices.json").write_text(
        json.dumps(
            {
                "indices": [
                    {
                        "id": "dry_hot.days",
                        "family": "compound",
                        "theme": "compound",
                        "metric": "days",
                        "availability": {
                            "annual": {
                                "available": True,
                                "collection_id": "annual-v1",
                            },
                            "monthly": {
                                "available": True,
                                "collection_id": "monthly-v1",
                            },
                        },
                    },
                    {
                        "id": "dry_hot.dur_avg",
                        "family": "compound",
                        "theme": "compound",
                        "metric": "dur_avg",
                        "availability": {
                            "annual": {
                                "available": False,
                                "collection_id": "annual-v1",
                            },
                            "monthly": {
                                "available": True,
                                "collection_id": "monthly-v1",
                            },
                        },
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    (tmp_path / "collections.json").write_text(
        json.dumps(
            {
                "collections": [
                    {"id": "annual-v1", "frequency": "annual"},
                    {
                        "id": "monthly-v1",
                        "frequency": "monthly",
                        "time_range": {"start": "1950-01", "end": "2025-12"},
                        "spatial_extent": {"bbox": [-180, -90, 180, 90]},
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    (tmp_path / "files.json").write_text(
        json.dumps(
            {
                "files": [
                    {
                        "layer_id": "dry_hot.days",
                        "collection_id": "monthly-v1",
                        "frequency": "monthly",
                        "basename": "dry_hot_days.nc",
                        "bytes": len(content),
                        "sha256": hashlib.sha256(content).hexdigest(),
                        "href": "dry_hot_days.nc",
                        "status": "ready",
                    }
                ]
            }
        ),
        encoding="utf-8",
    )

    client = Client(tmp_path, release="monthly-v1")
    assert len(client.catalog.indices) == 2
    plan = client.plan_download("dry_hot", frequency="monthly", metric="event-days")
    assert plan.file_count == 1
    assert plan.files[0].bbox == (-180.0, -90.0, 180.0, 90.0)
    assert plan.files[0].start == "1950-01"
    assert [row.id for row in client.list_indices(metric="duration-mean")] == [
        "dry_hot.dur_avg"
    ]
    assert client.list_indices(
        release="annual-v1", frequency="yearly", metric="duration-mean"
    ) == []

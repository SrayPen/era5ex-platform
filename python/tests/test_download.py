from pathlib import Path

import pytest

import hashlib

from era5ex import ChecksumError, Client, DownloadError


def test_local_download_cache_resume_and_checksum(catalog_path: Path, tmp_path: Path):
    client = Client(catalog_path)
    plan = client.plan_download("TXx", frequency="monthly", tile="h14v03")
    output = tmp_path / "downloads"

    first = client.download(plan, output)
    assert len(first) == 1
    assert first.paths[0].read_bytes() == b"tx-monthly-a"
    assert first.downloaded == first.paths

    second = client.download(plan, output)
    assert second.cached == second.paths
    assert not second.downloaded

    first.paths[0].write_bytes(b"corrupt")
    with pytest.raises(ChecksumError, match="overwrite=True"):
        client.download(plan, output)
    repaired = client.download(plan, output, overwrite=True)
    assert repaired.paths[0].read_bytes() == b"tx-monthly-a"

    repaired.paths[0].unlink()
    partial = repaired.paths[0].with_name(repaired.paths[0].name + ".part")
    partial.write_bytes(b"tx-mon")
    resumed = client.download(plan, output, resume=True)
    assert resumed.paths[0].read_bytes() == b"tx-monthly-a"


def test_no_cache_requires_destination(catalog_path: Path):
    client = Client(catalog_path)
    plan = client.plan_download("TXx", tile="h14v03")
    with pytest.raises(ValueError, match="destination"):
        client.download(plan, cache=False)


def test_unpublished_ready_asset_plans_and_uses_local_root(tmp_path: Path):
    content = b"staged release asset"
    stage = tmp_path / "release"
    source = stage / "global" / "monthly" / "TXx_monthly.nc"
    source.parent.mkdir(parents=True)
    source.write_bytes(content)
    catalog = {
        "default_collection": "monthly-v1",
        "collections": [{"id": "monthly-v1", "frequency": "monthly"}],
        "indices": [{"id": "TXx", "family": "single", "theme": "temperature"}],
        "files": [
            {
                "layer_id": "TXx",
                "collection_id": "monthly-v1",
                "frequency": "monthly",
                "basename": "TXx_monthly.nc",
                "storage_key": "global/monthly/TXx_monthly.nc",
                "bytes": len(content),
                "sha256": hashlib.sha256(content).hexdigest(),
                "status": "ready",
                "published": False,
                "href": None,
            }
        ],
    }

    client = Client(catalog, local_root=stage)
    plan = client.plan_download("TXx")
    assert plan.file_count == 1
    assert plan.total_bytes == len(content)
    assert plan.urls == []
    assert plan.remote_file_count == 0
    assert plan.files[0].remote_available is False

    result = client.download(plan, tmp_path / "output")
    assert result.paths[0].read_bytes() == content

    # No staged copy and no endpoint: the asset is listed but not fetchable.
    # data_base_url is forced to None so an ERA5EX_DATA_BASE_URL in the ambient
    # environment cannot make this pass for the wrong reason.
    without_stage = Client(catalog, data_base_url=None)
    without_stage.data_base_url = None
    with pytest.raises(DownloadError, match="has no source"):
        without_stage.download(without_stage.plan_download("TXx"), tmp_path / "other")

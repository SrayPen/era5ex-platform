from pathlib import Path

from era5ex import Client


class FakeDataset:
    coords = {}
    dims = {}


class FakeXarray:
    def __init__(self):
        self.calls = []

    def open_dataset(self, source, **kwargs):
        self.calls.append(("one", source, kwargs))
        return FakeDataset()

    def open_mfdataset(self, sources, **kwargs):
        self.calls.append(("many", sources, kwargs))
        return FakeDataset()


def test_open_forces_decode_timedelta_false(catalog_path: Path, monkeypatch):
    client = Client(catalog_path)
    plan = client.plan_download("TXx", frequency="monthly", tile="h14v03")
    fake = FakeXarray()
    monkeypatch.setattr(client, "_xarray", lambda: fake)

    result = client.open(
        plan,
        download=False,
        xarray_kwargs={"decode_timedelta": True, "engine": "netcdf4"},
    )
    assert isinstance(result, FakeDataset)
    assert fake.calls[0][2]["decode_timedelta"] is False
    assert fake.calls[0][2]["engine"] == "netcdf4"


def test_open_multiple_uses_by_coords(catalog_path: Path, monkeypatch):
    client = Client(catalog_path)
    plan = client.plan_download("TXx", frequency="monthly")
    fake = FakeXarray()
    monkeypatch.setattr(client, "_xarray", lambda: fake)
    client.open(plan, download=False)
    assert fake.calls[0][0] == "many"
    assert fake.calls[0][2]["combine"] == "by_coords"


def test_open_reads_unpublished_asset_directly_from_local_root(tmp_path: Path, monkeypatch):
    stage = tmp_path / "release"
    source = stage / "global" / "monthly" / "TXx.nc"
    source.parent.mkdir(parents=True)
    source.write_bytes(b"fake netcdf for mocked xarray")
    catalog = {
        "default_collection": "monthly-v1",
        "collections": [{"id": "monthly-v1", "frequency": "monthly"}],
        "indices": [{"id": "TXx", "family": "single"}],
        "files": [
            {
                "layer_id": "TXx",
                "collection_id": "monthly-v1",
                "storage_key": "global/monthly/TXx.nc",
                "filename": "TXx.nc",
                "status": "ready",
                "href": None,
            }
        ],
    }
    client = Client(catalog, local_root=stage)
    plan = client.plan_download("TXx")
    fake = FakeXarray()
    monkeypatch.setattr(client, "_xarray", lambda: fake)

    client.open(plan)
    assert Path(fake.calls[0][1]) == source
    assert fake.calls[0][2]["decode_timedelta"] is False

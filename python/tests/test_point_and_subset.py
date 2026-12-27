"""point() and _subset() carry the two conventions this dataset actually uses:
longitude 0-359.9 degrees East, and latitude descending from 90 to -90.

Both fail silently when handled wrongly - a wrong longitude convention returns
the wrong side of the planet, and a slice built in ascending order against a
descending axis returns an empty selection rather than an error. Neither had any
test coverage.
"""
from __future__ import annotations

import types

import pytest

from era5ex import Client
from era5ex.exceptions import SelectionError


class Expr:
    """Stands in for a boolean DataArray so `|` can be exercised."""

    def __init__(self, tag):
        self.tag = tag

    def __or__(self, other):
        return Expr(("or", self.tag, other.tag))


class FakeCoord:
    def __init__(self, values):
        self.values = list(values)

    def __getitem__(self, i):
        return self.values[i]

    def max(self):
        return max(self.values)

    def __ge__(self, other):
        return Expr(("ge", other))

    def __le__(self, other):
        return Expr(("le", other))


class FakeDataset:
    def __init__(self, **coords):
        self.coords = {k: FakeCoord(v) for k, v in coords.items()}
        self.dims = {}
        self.sel_calls = []
        self.where_calls = []

    def __getitem__(self, key):
        return self.coords[key]

    def sel(self, indexers=None, method=None, **kwargs):
        self.sel_calls.append((dict(indexers or {}), method))
        return self

    def where(self, cond, drop=False):
        self.where_calls.append((cond, drop))
        return self


def _client_with(monkeypatch, dataset, catalog_path):
    client = Client(catalog_path)
    monkeypatch.setattr(client, "open", lambda *a, **k: dataset)
    return client


GLOBAL_0_360 = dict(longitude=[0.0, 120.0, 240.0, 359.9], latitude=[90.0, 0.0, -90.0])


# --------------------------------------------------------------- point()

def test_point_converts_negative_longitude_to_0_360(catalog_path, monkeypatch):
    """A user asking for the Amazon at -75 must land on 285, not on -75."""
    ds = FakeDataset(**GLOBAL_0_360)
    client = _client_with(monkeypatch, ds, catalog_path)
    client.point(-75.0, -5.0, plan=types.SimpleNamespace(selection={}))
    indexers, method = ds.sel_calls[-1]
    assert indexers["longitude"] == pytest.approx(285.0)
    assert indexers["latitude"] == pytest.approx(-5.0)
    assert method == "nearest"


def test_point_leaves_longitude_alone_on_a_180_dataset(catalog_path, monkeypatch):
    ds = FakeDataset(longitude=[-180.0, 0.0, 179.9], latitude=[90.0, -90.0])
    client = _client_with(monkeypatch, ds, catalog_path)
    client.point(-75.0, -5.0, plan=types.SimpleNamespace(selection={}))
    assert ds.sel_calls[-1][0]["longitude"] == pytest.approx(-75.0)


def test_point_honours_method(catalog_path, monkeypatch):
    ds = FakeDataset(**GLOBAL_0_360)
    client = _client_with(monkeypatch, ds, catalog_path)
    client.point(10.0, 20.0, plan=types.SimpleNamespace(selection={}), method="pad")
    assert ds.sel_calls[-1][1] == "pad"


@pytest.mark.parametrize(
    "kwargs",
    [
        dict(longitude=1.0, lon=1.0, latitude=2.0),
        dict(longitude=1.0, latitude=2.0, lat=2.0),
    ],
)
def test_point_rejects_duplicate_coordinate_arguments(catalog_path, monkeypatch, kwargs):
    ds = FakeDataset(**GLOBAL_0_360)
    client = _client_with(monkeypatch, ds, catalog_path)
    with pytest.raises(TypeError):
        client.point(plan=types.SimpleNamespace(selection={}), **kwargs)


def test_point_requires_both_coordinates(catalog_path, monkeypatch):
    ds = FakeDataset(**GLOBAL_0_360)
    client = _client_with(monkeypatch, ds, catalog_path)
    with pytest.raises(TypeError):
        client.point(10.0, plan=types.SimpleNamespace(selection={}))


def test_point_rejects_plan_combined_with_selection(catalog_path, monkeypatch):
    ds = FakeDataset(**GLOBAL_0_360)
    client = _client_with(monkeypatch, ds, catalog_path)
    with pytest.raises(TypeError):
        client.point(10.0, 20.0, plan=types.SimpleNamespace(selection={}), index="TXx")


def test_point_without_plan_restricts_to_the_containing_tile(catalog_path, monkeypatch):
    """Otherwise a single-point query would plan a download of the whole globe."""
    ds = FakeDataset(**GLOBAL_0_360)
    client = Client(catalog_path)
    monkeypatch.setattr(client, "open", lambda *a, **k: ds)
    seen = {}

    real_plan = client.plan_download

    def spy(**selection):
        seen.update(selection)
        return real_plan(**selection)

    monkeypatch.setattr(client, "plan_download", spy)
    client.point(112.5, 28.2, index="TXx", frequency="monthly")
    assert seen["tile"] == "h14v03"


def test_point_errors_when_coordinates_are_unrecognizable(catalog_path, monkeypatch):
    ds = FakeDataset(x=[1.0, 2.0], y=[3.0, 4.0])
    client = _client_with(monkeypatch, ds, catalog_path)
    with pytest.raises(SelectionError):
        client.point(10.0, 20.0, plan=types.SimpleNamespace(selection={}))


# --------------------------------------------------------------- _subset()

def test_subset_reverses_the_slice_for_descending_latitude(catalog_path):
    """This grid runs 90 -> -90; an ascending slice would select nothing."""
    ds = FakeDataset(**GLOBAL_0_360)
    client = Client(catalog_path)
    plan = types.SimpleNamespace(selection={"bbox": (100.0, 20.0, 120.0, 40.0)})
    client._subset(ds, plan)
    lat_slice = next(c[0]["latitude"] for c in ds.sel_calls if "latitude" in c[0])
    assert (lat_slice.start, lat_slice.stop) == (40.0, 20.0)


def test_subset_keeps_ascending_latitude_ascending(catalog_path):
    ds = FakeDataset(longitude=[0.0, 359.9], latitude=[-90.0, 0.0, 90.0])
    client = Client(catalog_path)
    plan = types.SimpleNamespace(selection={"bbox": (100.0, 20.0, 120.0, 40.0)})
    client._subset(ds, plan)
    lat_slice = next(c[0]["latitude"] for c in ds.sel_calls if "latitude" in c[0])
    assert (lat_slice.start, lat_slice.stop) == (20.0, 40.0)


def test_subset_converts_bbox_longitude_to_0_360(catalog_path):
    ds = FakeDataset(**GLOBAL_0_360)
    client = Client(catalog_path)
    plan = types.SimpleNamespace(selection={"bbox": (-75.0, -15.0, -50.0, 5.0)})
    client._subset(ds, plan)
    lon_slice = next(c[0]["longitude"] for c in ds.sel_calls if "longitude" in c[0])
    assert (lon_slice.start, lon_slice.stop) == pytest.approx((285.0, 310.0))


def test_subset_uses_where_when_the_box_wraps_the_prime_meridian(catalog_path):
    """On a 0-360 grid it is the PRIME meridian that wraps, not the antimeridian.

    Western Europe (-10 to 10) becomes 350 to 10, i.e. west > east, so a plain
    slice would be empty and the code must fall back to .where(). By contrast
    170 to -170 becomes 170 to 190, which is contiguous and needs no fallback.
    """
    ds = FakeDataset(**GLOBAL_0_360)
    client = Client(catalog_path)
    client._subset(ds, types.SimpleNamespace(selection={"bbox": (-10.0, 35.0, 10.0, 60.0)}))
    assert ds.where_calls, "a wrapping box must fall back to .where(), not slice()"
    assert ds.where_calls[-1][1] is True          # drop=True

    contiguous = FakeDataset(**GLOBAL_0_360)
    client._subset(contiguous, types.SimpleNamespace(
        selection={"bbox": (170.0, -10.0, -170.0, 10.0)}))
    assert not contiguous.where_calls
    lon_slice = next(c[0]["longitude"] for c in contiguous.sel_calls if "longitude" in c[0])
    assert (lon_slice.start, lon_slice.stop) == pytest.approx((170.0, 190.0))


def test_subset_casts_year_bounds_to_int(catalog_path):
    """The annual product indexes by integer year, not by a date string."""
    ds = FakeDataset(year=[1950, 2000, 2025], longitude=[0.0], latitude=[0.0])
    client = Client(catalog_path)
    plan = types.SimpleNamespace(selection={"time_start": "1961-01", "time_end": "1990-12"})
    client._subset(ds, plan)
    yr = ds.sel_calls[0][0]["year"]
    assert (yr.start, yr.stop) == (1961, 1990)
    assert isinstance(yr.start, int) and isinstance(yr.stop, int)


def test_subset_without_bbox_is_a_passthrough(catalog_path):
    ds = FakeDataset(**GLOBAL_0_360)
    client = Client(catalog_path)
    client._subset(ds, types.SimpleNamespace(selection={}))
    assert ds.sel_calls == [] and ds.where_calls == []

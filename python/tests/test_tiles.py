import pytest

from era5ex import SelectionError, parse_tile, tile_for_point, tiles_for_bbox


def test_point_resolver_accepts_both_longitude_conventions():
    assert tile_for_point(350, 0) == tile_for_point(-10, 0)
    assert tile_for_point(105, 25).id == "h14v03"
    assert tile_for_point(105, 25).geographic_id == "N10E100"


def test_tile_aliases_and_bbox():
    assert parse_tile("h14v03") == parse_tile("N10E100")
    assert parse_tile("h14-v03").bbox == (100.0, 10.0, 120.0, 30.0)
    assert {item.id for item in tiles_for_bbox((350, -10, 10, 10))} == {"h08v04", "h09v04"}


@pytest.mark.parametrize("lon", [-181, 361, float("nan")])
def test_invalid_longitudes(lon):
    with pytest.raises(SelectionError):
        tile_for_point(lon, 0)


def test_invalid_tile_id():
    with pytest.raises(SelectionError):
        parse_tile("h18v00")


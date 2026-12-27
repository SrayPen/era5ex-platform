"""Compound days/count store ocean as 0, so an unmasked area average is wrong.

Nothing raises when the mask is forgotten - the mean is simply pulled towards
zero in proportion to the water in the box. On the North China Plain box used in
the paper, sea cells are 9% of the grid and the unmasked mean comes out 8.7% low.
"""
from __future__ import annotations

import numpy as np
import pytest

xr = pytest.importorskip("xarray")

from era5ex import land_mask, mask_ocean
from era5ex.exceptions import SelectionError


def reference(nan_cells, *, steps=3, shape=(3, 4)):
    """A temperature-like layer: NaN off land, finite on it."""
    data = np.ones((steps, *shape), dtype="float64")
    for (row, col) in nan_cells:
        data[:, row, col] = np.nan
    return xr.DataArray(
        data,
        dims=("time", "latitude", "longitude"),
        coords={
            "time": np.array([np.datetime64(f"1990-{m:02d}-01") for m in range(1, steps + 1)]),
            "latitude": np.linspace(40, 32, shape[0]),
            "longitude": np.linspace(113, 120, shape[1]),
        },
    )


def test_mask_is_true_on_land_and_false_on_water():
    ref = reference([(0, 0), (0, 1)])
    mask = land_mask(ref)
    assert mask.dims == ("latitude", "longitude"), "time must be collapsed away"
    assert mask.sum().item() == 10
    assert not bool(mask[0, 0]) and bool(mask[2, 3])


def test_require_all_excludes_a_cell_that_is_missing_only_sometimes():
    """The precipitation mask shrinks in 2023; a part-time cell is not land.

    Admitting it would put a step into any series spanning the change.
    """
    ref = reference([])
    ref[2, 1, 1] = np.nan                      # present, then absent
    strict = land_mask(ref, require_all=True)
    loose = land_mask(ref, require_all=False)
    assert not bool(strict[1, 1])
    assert bool(loose[1, 1])
    assert strict.sum().item() == loose.sum().item() - 1


def test_mask_ocean_removes_the_zeros_from_the_mean():
    ref = reference([(0, 0), (0, 1), (0, 2), (0, 3)])   # top row is sea
    mask = land_mask(ref)
    days = xr.zeros_like(ref)
    days[:] = 0.0
    days[:, 1:, :] = 10.0                               # land has 10 days
    raw = float(days.mean())
    fixed = float(mask_ocean(days, mask).mean())
    assert raw == pytest.approx(10.0 * 8 / 12)
    assert fixed == pytest.approx(10.0)
    assert raw < fixed, "unmasked averages are pulled towards zero"


def test_masking_a_layer_that_already_uses_nan_is_harmless():
    ref = reference([(0, 0)])
    mask = land_mask(ref)
    before = float(ref.mean())
    after = float(mask_ocean(ref, mask).mean())
    assert before == pytest.approx(after)


def test_mask_records_that_it_was_applied():
    ref = reference([(0, 0)])
    out = mask_ocean(ref, land_mask(ref))
    assert out.attrs.get("land_masked") == "true"


def test_attributes_survive_masking():
    ref = reference([(0, 0)])
    ref.attrs = {"units": "days", "recombines_to_annual_by": "sum"}
    out = mask_ocean(ref, land_mask(ref))
    assert out.attrs["units"] == "days"
    assert out.attrs["recombines_to_annual_by"] == "sum"


def test_a_reference_without_spatial_dims_is_rejected():
    series = xr.DataArray([1.0, 2.0], dims="time")
    with pytest.raises(SelectionError):
        land_mask(series)


def test_non_xarray_inputs_are_rejected_clearly():
    with pytest.raises(SelectionError):
        land_mask(np.ones((2, 2)))
    with pytest.raises(SelectionError):
        mask_ocean(np.ones((2, 2)), np.ones((2, 2), dtype=bool))

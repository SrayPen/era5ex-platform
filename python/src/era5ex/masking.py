"""Land masking for layers that store ocean as zero rather than as missing.

Most ERA5-EX layers use ``NaN`` off land, so an area average ignores the ocean
without being told to. The compound-event ``days`` and ``count`` layers do not:
they store **0**. A zero is a real value, so it enters every mean and dilutes it
towards zero, silently and in proportion to how much water the region contains.

The size of the error is not academic. Over a North China Plain box, sea cells
are about 9 % of the grid; leaving them in shifts the regional mean by that
fraction and, because the sea fraction is constant while the land signal grows,
it also flattens the trend.

    reference = client.open(index="TX90p", frequency="monthly")["TX90p"]
    mask = era5ex.land_mask(reference)
    days = era5ex.mask_ocean(compound_days, mask)

``dur_avg`` and the other duration layers are *not* a usable reference: their
NaN means "no event in this month", which is a different thing from "not land".
Derive the mask from a temperature index, which is NaN off land and finite
everywhere on it.
"""

from __future__ import annotations

from typing import Any

from .exceptions import SelectionError

__all__ = ["land_mask", "mask_ocean", "ZERO_FILLED_METRICS"]

#: Compound metrics that store ocean as 0 instead of NaN.
ZERO_FILLED_METRICS = ("days", "count")

_SPATIAL = ("latitude", "longitude", "lat", "lon")


def land_mask(reference: Any, *, require_all: bool = True) -> Any:
    """Boolean mask, ``True`` where the reference variable has data.

    ``reference`` should be a layer that is NaN off land - any temperature index
    works. Non-spatial dimensions are reduced away, so a monthly reference gives
    a single time-invariant mask.

    With ``require_all`` (the default) a cell counts as land only where the
    reference is finite at *every* step. That matters because the precipitation
    mask is not constant: it loses 77 892 cells from 2023 onwards. Taking
    "finite at least once" would let those cells in for part of the record and
    put a step in any series that spans 2022/2023.
    """
    if not hasattr(reference, "dims"):
        raise SelectionError(
            "land_mask expects an xarray DataArray; got "
            f"{type(reference).__name__}"
        )
    spatial = [d for d in reference.dims if str(d).lower() in _SPATIAL]
    if not spatial:
        raise SelectionError(
            f"no latitude/longitude dimensions on the reference (dims={list(reference.dims)})"
        )
    collapse = [d for d in reference.dims if d not in spatial]
    finite = reference.notnull()
    if collapse:
        finite = finite.all(collapse) if require_all else finite.any(collapse)
    finite.name = "land_mask"
    finite.attrs = {
        "long_name": "land mask derived from a reference layer",
        "comment": (
            "True where the reference variable has data at "
            + ("every" if require_all else "any")
            + " step; use with mask_ocean() on compound days/count layers."
        ),
    }
    return finite


def mask_ocean(data: Any, mask: Any) -> Any:
    """Set non-land cells to NaN so they drop out of averages.

    Applying this to a layer that already uses NaN off land is harmless, so it
    is safe to apply uniformly rather than only to the zero-filled layers.
    """
    if not hasattr(data, "where"):
        raise SelectionError(
            f"mask_ocean expects an xarray object; got {type(data).__name__}"
        )
    out = data.where(mask)
    out.attrs = dict(getattr(data, "attrs", {}))
    out.attrs["land_masked"] = "true"
    return out

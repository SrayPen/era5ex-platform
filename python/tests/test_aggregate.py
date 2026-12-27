"""to_annual must apply the rule the data declares, and refuse when it cannot.

The failure these guard against is silent: averaging a count, or summing a
percentage, returns a number of the right shape and magnitude. Measured on the
real release, taking the plain monthly mean of SDII instead of recombining its
components is wrong by up to 15.8 mm/d.
"""
from __future__ import annotations

import numpy as np
import pytest

xr = pytest.importorskip("xarray")

from era5ex import sdii_to_annual, to_annual
from era5ex.exceptions import SelectionError


def monthly(values, rule, *, years=2, name="X", units="1"):
    time = xr.cftime_range if False else None  # keep numpy datetimes, no cftime dep
    stamps = np.array(
        [np.datetime64(f"{1990 + y}-{m:02d}-01") for y in range(years) for m in range(1, 13)]
    )
    data = np.asarray(values, dtype="float64")
    array = xr.DataArray(data, dims="time", coords={"time": stamps}, name=name)
    array.attrs = {"units": units, "recombines_to_annual_by": rule}
    return array


def test_sum_adds_the_twelve_months():
    got = to_annual(monthly([1.0] * 24, "sum"))
    assert got.sizes["year"] == 2
    assert np.allclose(got.values, [12.0, 12.0])


def test_max_and_min_take_the_extreme_month():
    values = list(range(1, 13)) + list(range(24, 12, -1))
    assert np.allclose(to_annual(monthly(values, "max")).values, [12.0, 24.0])
    assert np.allclose(to_annual(monthly(values, "min")).values, [1.0, 13.0])


def test_daymean_weights_by_days_in_month_not_equally():
    """February must not count as much as July.

    1990 is not a leap year: 31 days at 10 and 334 days at 0 gives 31/365,
    whereas an unweighted mean of the twelve months would give 1/12.
    """
    values = [10.0] + [0.0] * 11          # January only
    got = float(to_annual(monthly(values * 1, "daymean", years=1)).values[0])
    assert got == pytest.approx(10.0 * 31 / 365, rel=1e-12)
    assert got != pytest.approx(10.0 / 12, rel=1e-6), "an unweighted mean would give this"


def test_daymean_handles_a_leap_year():
    values = [0.0] * 12
    values[1] = 10.0                       # February
    stamps = np.array([np.datetime64(f"1992-{m:02d}-01") for m in range(1, 13)])
    array = xr.DataArray(values, dims="time", coords={"time": stamps}, name="P")
    array.attrs = {"recombines_to_annual_by": "daymean"}
    assert float(to_annual(array).values[0]) == pytest.approx(10.0 * 29 / 366, rel=1e-12)


def test_none_refuses_and_says_why():
    with pytest.raises(SelectionError) as excinfo:
        to_annual(monthly([1.0] * 12, "none", years=1, name="CDD_within_month"))
    message = str(excinfo.value)
    assert "none" in message
    assert "annual product" in message          # tells the user where to get it


def test_ratio_refuses_and_points_at_the_right_helper():
    with pytest.raises(SelectionError) as excinfo:
        to_annual(monthly([1.0] * 12, "ratio", years=1, name="SDII"))
    assert "sdii_to_annual" in str(excinfo.value)


def test_missing_attribute_refuses_rather_than_guessing():
    array = monthly([1.0] * 12, "sum", years=1)
    del array.attrs["recombines_to_annual_by"]
    with pytest.raises(SelectionError):
        to_annual(array)


def test_an_explicit_rule_overrides_the_attribute():
    got = to_annual(monthly([2.0] * 12, "sum", years=1), rule="max")
    assert float(got.values[0]) == 2.0


def test_unknown_rule_is_rejected():
    with pytest.raises(SelectionError):
        to_annual(monthly([1.0] * 12, "sum", years=1), rule="average")


def test_result_drops_the_monthly_rule_and_records_what_happened():
    got = to_annual(monthly([1.0] * 12, "sum", years=1, units="days"))
    assert "recombines_to_annual_by" not in got.attrs, "the result is annual, not monthly"
    assert got.attrs["aggregated_from"] == "monthly"
    assert "sum" in got.attrs["cell_methods"]
    assert got.attrs["units"] == "days", "units must survive aggregation"


def test_sdii_is_the_quotient_of_sums_not_the_mean_of_quotients():
    """The distinction is the whole point of the ratio rule."""
    prcptot = monthly([10.0] * 6 + [90.0] * 6, "sum", years=1, name="PRCPTOT")
    r1mm = monthly([1.0] * 6 + [9.0] * 6, "sum", years=1, name="R1mm")
    got = float(sdii_to_annual(prcptot, r1mm).values[0])
    assert got == pytest.approx((10 * 6 + 90 * 6) / (1 * 6 + 9 * 6))
    assert got == pytest.approx(10.0)
    monthly_quotients = [10 / 1] * 6 + [90 / 9] * 6
    assert got == pytest.approx(float(np.mean(monthly_quotients)))  # equal here by design


def test_sdii_differs_from_the_naive_mean_when_wet_days_are_uneven():
    prcptot = monthly([100.0] + [1.0] * 11, "sum", years=1, name="PRCPTOT")
    r1mm = monthly([20.0] + [1.0] * 11, "sum", years=1, name="R1mm")
    correct = float(sdii_to_annual(prcptot, r1mm).values[0])
    naive = float(np.mean([100 / 20] + [1 / 1] * 11))
    assert correct == pytest.approx(111.0 / 31.0)
    assert abs(correct - naive) > 2.0, "the naive mean must visibly disagree"

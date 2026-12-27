"""Curated, human-readable metadata used by ``scripts/generate_catalog.py``.

Scientific membership, recombination rules, periods, and compound event names
come from ``ERA5EX_monthly_preprint/code/config.py`` at generation time.  This module
only supplies labels and definitions that are awkward to recover from code.
"""

DATASET = {
    "id": "era5-ex",
    "title": "ERA5-EX global climate-extreme indices",
    "version": "1.0",
    "catalog_version": "1.0.0",
    "spatial_resolution_degrees": 0.1,
    "crs": "EPSG:4326",
    "baseline_period": "1961-1990",
    "license": {
        "name": "CC BY 4.0",
        "spdx_id": "CC-BY-4.0",
        "url": "https://creativecommons.org/licenses/by/4.0/",
    },
    "doi": "10.6084/m9.figshare.31812172",
    "doi_url": "https://doi.org/10.6084/m9.figshare.31812172",
    "version_doi": "10.6084/m9.figshare.31812172.v3",
    "version_doi_url": "https://doi.org/10.6084/m9.figshare.31812172.v3",
}


# id -> title, canonical definition, units, theme.  The thresholds and strict
# comparison operators intentionally mirror ERA5EX_monthly_preprint/code/monthly_*.py.
SINGLE_INDICES = {
    "FD": {
        "title": "Frost days",
        "definition": "Count of days with daily minimum temperature below 0 degC.",
        "units": "days",
        "theme": "temperature",
    },
    "SU": {
        "title": "Summer days",
        "definition": "Count of days with daily maximum temperature above 25 degC.",
        "units": "days",
        "theme": "temperature",
    },
    "ID": {
        "title": "Ice days",
        "definition": "Count of days with daily maximum temperature below 0 degC.",
        "units": "days",
        "theme": "temperature",
    },
    "TR": {
        "title": "Tropical nights",
        "definition": "Count of days with daily minimum temperature above 20 degC.",
        "units": "days",
        "theme": "temperature",
    },
    "TXx": {
        "title": "Maximum daily maximum temperature",
        "definition": "Maximum of daily maximum temperature over the reporting period.",
        "units": "degC",
        "theme": "temperature",
    },
    "TXn": {
        "title": "Minimum daily maximum temperature",
        "definition": "Minimum of daily maximum temperature over the reporting period.",
        "units": "degC",
        "theme": "temperature",
    },
    "TNx": {
        "title": "Maximum daily minimum temperature",
        "definition": "Maximum of daily minimum temperature over the reporting period.",
        "units": "degC",
        "theme": "temperature",
    },
    "TNn": {
        "title": "Minimum daily minimum temperature",
        "definition": "Minimum of daily minimum temperature over the reporting period.",
        "units": "degC",
        "theme": "temperature",
    },
    "TX90p": {
        "title": "Warm days",
        "definition": "Percentage of days with daily maximum temperature above its calendar-day 90th-percentile threshold.",
        "units": "%",
        "theme": "temperature",
    },
    "TX10p": {
        "title": "Cool days",
        "definition": "Percentage of days with daily maximum temperature below its calendar-day 10th-percentile threshold.",
        "units": "%",
        "theme": "temperature",
    },
    "TN90p": {
        "title": "Warm nights",
        "definition": "Percentage of days with daily minimum temperature above its calendar-day 90th-percentile threshold.",
        "units": "%",
        "theme": "temperature",
    },
    "TN10p": {
        "title": "Cool nights",
        "definition": "Percentage of days with daily minimum temperature below its calendar-day 10th-percentile threshold.",
        "units": "%",
        "theme": "temperature",
    },
    "DTR": {
        "title": "Diurnal temperature range",
        "definition": "Mean of daily maximum temperature minus daily minimum temperature over the reporting period.",
        "units": "degC",
        "theme": "temperature",
    },
    "WSDI": {
        "title": "Warm spell duration index",
        "definition": "Number of days in runs of at least six consecutive days with daily maximum temperature above its calendar-day 90th-percentile threshold.",
        "units": "days",
        "theme": "temperature",
    },
    "CSDI": {
        "title": "Cold spell duration index",
        "definition": "Number of days in runs of at least six consecutive days with daily minimum temperature below its calendar-day 10th-percentile threshold.",
        "units": "days",
        "theme": "temperature",
    },
    "RX1day": {
        "title": "Maximum 1-day precipitation",
        "definition": "Maximum daily precipitation total over the reporting period.",
        "units": "mm",
        "theme": "precipitation",
    },
    "RX5day": {
        "title": "Maximum consecutive 5-day precipitation",
        "definition": "Maximum running five-day precipitation total, labelled by the last day of each window.",
        "units": "mm",
        "theme": "precipitation",
    },
    "SDII": {
        "title": "Simple daily intensity index",
        "definition": "Total precipitation on wet days divided by the number of wet days (precipitation at least 1 mm).",
        "units": "mm/day",
        "theme": "precipitation",
    },
    "R1mm": {
        "title": "Wet days",
        "definition": "Count of days with precipitation at least 1 mm.",
        "units": "days",
        "theme": "precipitation",
    },
    "R10mm": {
        "title": "Heavy precipitation days",
        "definition": "Count of days with precipitation at least 10 mm.",
        "units": "days",
        "theme": "precipitation",
    },
    "R20mm": {
        "title": "Very heavy precipitation days",
        "definition": "Count of days with precipitation at least 20 mm.",
        "units": "days",
        "theme": "precipitation",
    },
    "CDD": {
        "title": "Consecutive dry days",
        "definition": "Maximum length of a run of days with precipitation below 1 mm.",
        "units": "days",
        "theme": "precipitation",
    },
    "CWD": {
        "title": "Consecutive wet days",
        "definition": "Maximum length of a run of days with precipitation at least 1 mm.",
        "units": "days",
        "theme": "precipitation",
    },
    "R95p": {
        "title": "Very wet-day precipitation",
        "definition": "Total precipitation from wet days above the pooled 1961-1990 wet-day 95th-percentile threshold.",
        "units": "mm",
        "theme": "precipitation",
    },
    "R99p": {
        "title": "Extremely wet-day precipitation",
        "definition": "Total precipitation from wet days above the pooled 1961-1990 wet-day 99th-percentile threshold.",
        "units": "mm",
        "theme": "precipitation",
    },
    "PRCPTOT": {
        "title": "Wet-day precipitation total",
        "definition": "Total precipitation on wet days with precipitation at least 1 mm.",
        "units": "mm",
        "theme": "precipitation",
    },
}


COMPOUND_EVENTS = {
    "dry_hot": {
        "title": "Dry and hot",
        "condition": "Daily maximum temperature is above its calendar-day 90th percentile and precipitation is below 1.5 mm on the same day.",
    },
    "wet_hot": {
        "title": "Wet and hot",
        "condition": "Daily maximum temperature is above its calendar-day 90th percentile and precipitation is at least 1.5 mm on the same day.",
    },
    "dry_cold": {
        "title": "Dry and cold",
        "condition": "Daily minimum temperature is below its calendar-day 10th percentile and precipitation is below 1.5 mm on the same day.",
    },
    "wet_cold": {
        "title": "Wet and cold",
        "condition": "Daily minimum temperature is below its calendar-day 10th percentile and precipitation is at least 1.5 mm on the same day.",
    },
    "warm_day_night": {
        "title": "Warm day and warm night",
        "condition": "Daily maximum temperature is above its calendar-day 90th percentile and daily minimum temperature is above its calendar-day 90th percentile on the same day.",
    },
    "cold_day_night": {
        "title": "Cold day and cold night",
        "condition": "Daily maximum temperature is below its calendar-day 10th percentile and daily minimum temperature is below its calendar-day 10th percentile on the same day.",
    },
    "warm_heavy_rain": {
        "title": "Warm with heavy rain",
        "condition": "Daily maximum temperature is above its calendar-day 90th percentile and precipitation is above the pooled wet-day 90th percentile on the same day.",
    },
    "cold_heavy_rain": {
        "title": "Cold with heavy rain",
        "condition": "Daily minimum temperature is below its calendar-day 10th percentile and precipitation is above the pooled wet-day 90th percentile on the same day.",
    },
}


COMPOUND_METRICS = {
    "days": {
        "title": "event days",
        "definition": "Number of days satisfying the compound-event condition in the reporting period.",
        "units": "days",
        "definition_class": "compound_event_days",
    },
    "count": {
        "title": "event starts",
        "definition": "Number of distinct events beginning in the month; run starts are identified on the full calendar-year series and attributed to their start month.",
        "units": "1",
        "definition_class": "compound_event_count_monthly_extension",
    },
    "dur_max": {
        "title": "maximum event duration",
        "definition": "Longest event run lying inside the month, with runs truncated at month boundaries.",
        "units": "days",
        "definition_class": "compound_duration_within_month",
    },
    "dur_min": {
        "title": "minimum event duration",
        "definition": "Shortest event run lying inside the month, with runs truncated at month boundaries.",
        "units": "days",
        "definition_class": "compound_duration_within_month",
    },
    "dur_avg": {
        "title": "mean event duration",
        "definition": "Mean length of event runs inside the month, with runs truncated at month boundaries.",
        "units": "days",
        "definition_class": "compound_duration_within_month",
    },
}


COMMON_CAVEATS = [
    "Temperature percentile thresholds use the 1961-1990 baseline and a centred +/-2-day calendar-day window.",
    "Precipitation percentile thresholds are pooled from wet days (precipitation at least 1 mm) in 1961-1990.",
    "Ocean and no-data cells are encoded as NaN.",
]

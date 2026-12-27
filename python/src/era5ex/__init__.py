"""Python access to the monthly and yearly ERA5-EX datasets."""

from .aggregate import AGGREGATION_RULES, sdii_to_annual, to_annual
from .catalog import CATALOG_ENV, DEFAULT_CATALOG_URL
from .client import Client
from .masking import ZERO_FILLED_METRICS, land_mask, mask_ocean
from .exceptions import (
    CatalogError,
    ChecksumError,
    DownloadError,
    Era5ExError,
    OptionalDependencyError,
    SelectionError,
)
from .models import DownloadPlan, DownloadResult, FileAsset, IndexRecord
from .tiles import Tile, normalize_longitude, parse_tile, tile_for_point, tiles_for_bbox

__version__ = "0.1.0"

__all__ = [
    "AGGREGATION_RULES",
    "CATALOG_ENV",
    "DEFAULT_CATALOG_URL",
    "CatalogError",
    "ChecksumError",
    "Client",
    "DownloadError",
    "DownloadPlan",
    "DownloadResult",
    "Era5ExError",
    "FileAsset",
    "IndexRecord",
    "ZERO_FILLED_METRICS",
    "land_mask",
    "mask_ocean",
    "OptionalDependencyError",
    "SelectionError",
    "Tile",
    "normalize_longitude",
    "parse_tile",
    "sdii_to_annual",
    "tile_for_point",
    "tiles_for_bbox",
    "to_annual",
]


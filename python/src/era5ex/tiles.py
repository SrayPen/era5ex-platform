"""Resolver for the ERA5-EX global 20-degree tile grid."""

from __future__ import annotations

from dataclasses import dataclass
import math
import re
from typing import Iterable, Sequence

from .exceptions import SelectionError


_HV_RE = re.compile(r"^h(?P<h>\d{1,2})[-_]?v(?P<v>\d{1,2})$", re.IGNORECASE)
_GEO_RE = re.compile(
    r"^(?P<ns>[NS])(?P<lat>\d{1,2})[-_]?(?P<ew>[EW])(?P<lon>\d{1,3})$",
    re.IGNORECASE,
)


@dataclass(frozen=True, slots=True)
class Tile:
    """One 20° × 20° grid cell (18 columns × 9 rows)."""

    h: int
    v: int

    def __post_init__(self) -> None:
        if not 0 <= self.h < 18 or not 0 <= self.v < 9:
            raise SelectionError(f"Tile indices out of range: h={self.h}, v={self.v}")

    @property
    def id(self) -> str:
        return f"h{self.h:02d}v{self.v:02d}"

    @property
    def west(self) -> float:
        return -180.0 + self.h * 20.0

    @property
    def east(self) -> float:
        return self.west + 20.0

    @property
    def north(self) -> float:
        return 90.0 - self.v * 20.0

    @property
    def south(self) -> float:
        return self.north - 20.0

    @property
    def bbox(self) -> tuple[float, float, float, float]:
        return (self.west, self.south, self.east, self.north)

    @property
    def geographic_id(self) -> str:
        ns = "N" if self.south >= 0 else "S"
        ew = "E" if self.west >= 0 else "W"
        return f"{ns}{abs(int(self.south)):02d}{ew}{abs(int(self.west)):03d}"

    def __str__(self) -> str:
        return self.id


def normalize_longitude(longitude: float) -> float:
    """Normalize a longitude from either common convention to ``[-180, 180)``."""

    try:
        value = float(longitude)
    except (TypeError, ValueError) as exc:
        raise SelectionError(f"Invalid longitude: {longitude!r}") from exc
    if not math.isfinite(value) or value < -180.0 or value > 360.0:
        raise SelectionError("Longitude must be finite and in -180..180 or 0..360")
    normalized = ((value + 180.0) % 360.0) - 180.0
    return 0.0 if normalized == -0.0 else normalized


def tile_for_point(longitude: float, latitude: float) -> Tile:
    """Return the tile containing a point."""

    lon = normalize_longitude(longitude)
    try:
        lat = float(latitude)
    except (TypeError, ValueError) as exc:
        raise SelectionError(f"Invalid latitude: {latitude!r}") from exc
    if not math.isfinite(lat) or not -90.0 <= lat <= 90.0:
        raise SelectionError("Latitude must be finite and in -90..90")
    h = min(17, max(0, int(math.floor((lon + 180.0) / 20.0))))
    v = 0 if lat == 90.0 else min(8, max(0, int(math.floor((90.0 - lat) / 20.0))))
    return Tile(h, v)


def parse_tile(value: str | Tile | Sequence[float]) -> Tile:
    """Resolve ``h00v00``, a southwest-corner ID, or a ``(lon, lat)`` point."""

    if isinstance(value, Tile):
        return value
    if not isinstance(value, str):
        if len(value) != 2:
            raise SelectionError("A tile coordinate must be a (longitude, latitude) pair")
        return tile_for_point(float(value[0]), float(value[1]))

    token = value.strip()
    match = _HV_RE.fullmatch(token)
    if match:
        return Tile(int(match.group("h")), int(match.group("v")))
    match = _GEO_RE.fullmatch(token)
    if match:
        south = float(match.group("lat")) * (1 if match.group("ns").upper() == "N" else -1)
        west = float(match.group("lon")) * (1 if match.group("ew").upper() == "E" else -1)
        candidate = tile_for_point(west + 1e-9, south + 1e-9)
        if not math.isclose(candidate.west, west) or not math.isclose(candidate.south, south):
            raise SelectionError(f"Geographic tile ID is not aligned to the 20° grid: {value!r}")
        return candidate
    raise SelectionError(
        f"Unrecognized tile {value!r}; expected h00v00, N70W180, or a (lon, lat) pair"
    )


def _longitude_ranges(west: float, east: float) -> list[tuple[float, float]]:
    raw_span = abs(float(east) - float(west))
    if raw_span >= 360.0:
        return [(-180.0, 180.0)]
    left = normalize_longitude(west)
    right = normalize_longitude(east)
    if left == right:
        return [(left, right)]
    if left < right:
        return [(left, right)]
    return [(left, 180.0), (-180.0, right)]


def tiles_for_bbox(bbox: Sequence[float]) -> tuple[Tile, ...]:
    """Resolve all grid cells intersecting ``(west, south, east, north)``.

    A west value greater than east denotes an antimeridian-crossing box after
    longitude normalization. Both ``[-180, 180]`` and ``[0, 360]`` inputs work.
    """

    if len(bbox) != 4:
        raise SelectionError("bbox must contain west, south, east, north")
    west, south, east, north = map(float, bbox)
    if not all(math.isfinite(value) for value in (west, south, east, north)):
        raise SelectionError("bbox values must be finite")
    if not -90.0 <= south <= north <= 90.0:
        raise SelectionError("bbox latitude must satisfy -90 <= south <= north <= 90")
    lon_ranges = _longitude_ranges(west, east)

    if west == east and south == north:
        return (tile_for_point(west, south),)

    matches: list[Tile] = []
    for v in range(9):
        for h in range(18):
            tile = Tile(h, v)
            lat_overlap = min(north, tile.north) - max(south, tile.south)
            if lat_overlap < 0 or (lat_overlap == 0 and south != north):
                continue
            for left, right in lon_ranges:
                lon_overlap = min(right, tile.east) - max(left, tile.west)
                if lon_overlap > 0 or (lon_overlap == 0 and west == east):
                    matches.append(tile)
                    break
    return tuple(matches)


def resolve_tiles(
    value: str | Tile | Sequence[float] | Iterable[str | Tile | Sequence[float]],
) -> tuple[Tile, ...]:
    """Resolve one or several tile selectors, preserving order without duplicates."""

    if isinstance(value, (str, Tile)):
        values: Iterable[str | Tile | Sequence[float]] = (
            [item.strip() for item in value.split(",") if item.strip()]
            if isinstance(value, str) and "," in value
            else (value,)
        )
    elif isinstance(value, Sequence) and len(value) == 2 and all(
        isinstance(item, (int, float)) for item in value
    ):
        values = (value,)
    else:
        values = value  # type: ignore[assignment]

    result: list[Tile] = []
    seen: set[str] = set()
    for item in values:
        tile = parse_tile(item)
        if tile.id not in seen:
            seen.add(tile.id)
            result.append(tile)
    if not result:
        raise SelectionError("At least one tile is required")
    return tuple(result)


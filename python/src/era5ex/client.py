"""Public ERA5-EX client."""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime
import hashlib
import math
import os
from pathlib import Path
import re
import shutil
import time as time_module
from typing import Any, Iterable, Mapping, Sequence
from urllib.error import HTTPError
from urllib.parse import unquote, urlparse
from urllib.request import Request, urlopen

from .catalog import Catalog, default_catalog_url
from .exceptions import (
    ChecksumError,
    DownloadError,
    OptionalDependencyError,
    SelectionError,
)
from .models import DownloadPlan, DownloadResult, FileAsset, IndexRecord
from .tiles import Tile, normalize_longitude, parse_tile, resolve_tiles, tile_for_point, tiles_for_bbox


def _default_cache_dir() -> Path:
    configured = os.environ.get("ERA5EX_CACHE_DIR")
    if configured:
        return Path(configured).expanduser()
    if os.name == "nt" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "era5ex" / "cache"
    root = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache"))
    return root / "era5ex"


def _values(value: str | Iterable[str] | None) -> tuple[str, ...]:
    if value is None:
        return ()
    if isinstance(value, str):
        parts = value.split(",")
    else:
        parts = [str(item) for item in value]
    return tuple(item.strip() for item in parts if item.strip())


def _matches(value: str, wanted: tuple[str, ...], *, unknown_matches: bool = False) -> bool:
    if not wanted:
        return True
    if not value:
        return unknown_matches
    folded = value.casefold()
    return folded in {item.casefold() for item in wanted}


def _canonical_frequency(value: str) -> str:
    folded = value.strip().casefold()
    if folded in {"annual", "annually", "year", "yearly"}:
        return "annual"
    if folded in {"month", "monthly"}:
        return "monthly"
    return folded


def _frequency_matches(value: str, wanted: tuple[str, ...], *, unknown_matches: bool = False) -> bool:
    if not wanted:
        return True
    if not value:
        return unknown_matches
    return _canonical_frequency(value) in {_canonical_frequency(item) for item in wanted}


def _canonical_metric(value: str) -> str:
    folded = value.strip().casefold().replace("-", "_")
    aliases = {
        "event_days": "days",
        "event_count": "count",
        "duration_max": "dur_max",
        "max_duration": "dur_max",
        "duration_min": "dur_min",
        "min_duration": "dur_min",
        "duration_avg": "dur_avg",
        "duration_mean": "dur_avg",
        "mean_duration": "dur_avg",
        "dur_mean": "dur_avg",
    }
    return aliases.get(folded, folded)


def _metric_matches(value: str, wanted: tuple[str, ...], *, unknown_matches: bool = False) -> bool:
    if not wanted:
        return True
    if not value:
        return unknown_matches
    return _canonical_metric(value) in {_canonical_metric(item) for item in wanted}


def _index_matches(value: str, wanted: tuple[str, ...]) -> bool:
    if not wanted:
        return True
    folded = value.casefold()
    return any(
        folded == selector.casefold() or folded.startswith(selector.casefold() + ".")
        for selector in wanted
    )


def _index_availability_matches(
    item: IndexRecord,
    release: str,
    frequencies: tuple[str, ...],
) -> bool | None:
    """Return availability match, or None when the catalog has no matrix."""

    availability = item.raw.get("availability")
    if not isinstance(availability, Mapping):
        return None
    candidates: list[tuple[str, Mapping[str, Any]]] = []
    for frequency, details in availability.items():
        if not isinstance(details, Mapping):
            details = {"available": bool(details)}
        if not details.get("available", True):
            continue
        candidates.append((str(frequency), details))
    if release:
        candidates = [
            (frequency, details)
            for frequency, details in candidates
            if not details.get("collection_id")
            or str(details["collection_id"]).casefold() == release.casefold()
        ]
    if frequencies:
        candidates = [
            (frequency, details)
            for frequency, details in candidates
            if _frequency_matches(frequency, frequencies)
        ]
    return bool(candidates)


def _time_key(value: Any, *, end: bool = False) -> int:
    """Map year/month/date-like input onto an inclusive month ordinal."""

    if isinstance(value, datetime):
        return value.year * 12 + value.month - 1
    if isinstance(value, date):
        return value.year * 12 + value.month - 1
    if isinstance(value, int):
        if value < 1:
            raise SelectionError(f"Invalid year: {value}")
        return value * 12 + (11 if end else 0)
    token = str(value).strip()
    match = re.match(r"^(?P<year>\d{4})(?:-(?P<month>\d{1,2}))?", token)
    if not match:
        raise SelectionError(f"Invalid time value {value!r}; use YYYY, YYYY-MM, or an ISO date")
    year = int(match.group("year"))
    month_text = match.group("month")
    month = int(month_text) if month_text else (12 if end else 1)
    if not 1 <= month <= 12:
        raise SelectionError(f"Invalid month in {value!r}")
    return year * 12 + month - 1


def _time_range(
    *,
    time: Any = None,
    start: Any = None,
    end: Any = None,
) -> tuple[int | None, int | None, str | None, str | None]:
    if time is not None and (start is not None or end is not None):
        raise SelectionError("Use either time= or start=/end=, not both")
    if isinstance(time, slice):
        start, end = time.start, time.stop
    elif isinstance(time, Sequence) and not isinstance(time, (str, bytes, bytearray)):
        if len(time) != 2:
            raise SelectionError("time must be one value or a (start, end) pair")
        start, end = time
    elif isinstance(time, str):
        separator = next((item for item in ("..", "/", ":") if item in time), None)
        if separator:
            start, end = (item.strip() or None for item in time.split(separator, 1))
        else:
            start = end = time
    elif time is not None:
        start = end = time

    start_key = _time_key(start) if start is not None else None
    end_key = _time_key(end, end=True) if end is not None else None
    if start_key is not None and end_key is not None and start_key > end_key:
        raise SelectionError("Start time must not be after end time")
    return (
        start_key,
        end_key,
        str(start) if start is not None else None,
        str(end) if end is not None else None,
    )


def _asset_time_intersects(asset: FileAsset, start: int | None, end: int | None) -> bool:
    if start is None and end is None:
        return True
    try:
        asset_start = _time_key(asset.start) if asset.start is not None else None
        asset_end = _time_key(asset.end, end=True) if asset.end is not None else None
    except SelectionError:
        # An evolving catalog should remain usable if an old record has an opaque label.
        return True
    if end is not None and asset_start is not None and asset_start > end:
        return False
    if start is not None and asset_end is not None and asset_end < start:
        return False
    return True


def _lon_ranges(west: float, east: float) -> tuple[tuple[float, float], ...]:
    if abs(east - west) >= 360:
        return ((-180.0, 180.0),)
    left, right = normalize_longitude(west), normalize_longitude(east)
    if left <= right:
        return ((left, right),)
    return ((left, 180.0), (-180.0, right))


def _bbox_intersects(
    first: Sequence[float],
    second: Sequence[float],
) -> bool:
    fw, fs, fe, fn = map(float, first)
    sw, ss, se, sn = map(float, second)
    lat_overlap = min(fn, sn) - max(fs, ss)
    if lat_overlap < 0 or (lat_overlap == 0 and fn != fs and sn != ss):
        return False
    for f_left, f_right in _lon_ranges(fw, fe):
        for s_left, s_right in _lon_ranges(sw, se):
            overlap = min(f_right, s_right) - max(f_left, s_left)
            if overlap > 0 or (overlap == 0 and (fw == fe or sw == se)):
                return True
    return False


def _asset_matches_tiles(asset: FileAsset, selected: tuple[Tile, ...]) -> bool:
    if not selected:
        return True
    if asset.tile:
        try:
            return parse_tile(asset.tile).id in {tile.id for tile in selected}
        except SelectionError:
            selected_aliases = {
                alias.casefold()
                for tile in selected
                for alias in (tile.id, tile.geographic_id)
            }
            if asset.tile.casefold() in selected_aliases:
                return True
    if asset.bbox:
        return any(_bbox_intersects(asset.bbox, tile.bbox) for tile in selected)
    # A catalog may advertise a global file rather than tiled files.
    return asset.tile is None and asset.bbox is None


def _safe_filename(asset: FileAsset) -> str:
    source_name = ""
    if asset.url:
        source_name = unquote(urlparse(asset.url).path)
    candidate = Path(asset.filename or asset.storage_key or source_name).name
    if not candidate or candidate in {".", ".."}:
        identity = asset.url or asset.storage_key or asset.index
        candidate = f"{asset.index or 'era5ex'}-{hashlib.sha256(identity.encode()).hexdigest()[:12]}.nc"
    return re.sub(r"[<>:\"/\\|?*\x00-\x1f]", "_", candidate)


def _asset_identity(asset: FileAsset) -> str:
    return asset.url or asset.storage_key or asset.filename or asset.index


def _hash(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _integrity_error(path: Path, asset: FileAsset) -> str | None:
    if asset.bytes is not None and path.stat().st_size != asset.bytes:
        return f"size {path.stat().st_size} != expected {asset.bytes}"
    if asset.sha256:
        actual = _hash(path)
        if actual.casefold() != asset.sha256.casefold():
            return f"SHA-256 {actual} != expected {asset.sha256}"
    return None


class Client:
    """Discover and retrieve ERA5-EX assets from a versioned catalog.

    Catalog loading is lazy, so constructing a client does not access the
    network. ``catalog_url`` may be an HTTP(S) URL, a local JSON/CSV path, a
    directory containing ``catalog.json``, or an in-memory mapping.
    """

    def __init__(
        self,
        catalog_url: str | os.PathLike[str] | Mapping[str, Any] | None = None,
        *,
        catalog: str | os.PathLike[str] | Mapping[str, Any] | None = None,
        release: str | None = None,
        cache_dir: str | os.PathLike[str] | None = None,
        local_root: str | os.PathLike[str] | None = None,
        data_base_url: str | None = None,
        timeout: float = 30.0,
    ) -> None:
        if catalog_url is not None and catalog is not None:
            raise ValueError("Pass catalog_url or catalog, not both")
        self.catalog_url = catalog if catalog is not None else catalog_url or default_catalog_url()
        self.release = release
        self.cache_dir = Path(cache_dir).expanduser() if cache_dir else _default_cache_dir()
        self.local_root = Path(local_root).expanduser() if local_root is not None else None
        # Endpoint serving <data_base_url>/<storage_key>. Lets a catalog whose
        # href is still null be used against any mirror, without regenerating it.
        self.data_base_url = data_base_url or os.environ.get("ERA5EX_DATA_BASE_URL")
        self.timeout = float(timeout)
        self._catalog: Catalog | None = None

    @property
    def catalog(self) -> Catalog:
        if self._catalog is None:
            self._catalog = Catalog(self.catalog_url, timeout=self.timeout)
        return self._catalog

    def refresh_catalog(self) -> None:
        """Discard the loaded catalog; the next operation reloads it."""

        self._catalog = None

    def _selected_release(self, release: str | None) -> str:
        return release or self.release or self.catalog.default_release

    def list_indices(
        self,
        *,
        release: str | None = None,
        frequency: str | Iterable[str] | None = None,
        family: str | Iterable[str] | None = None,
        theme: str | Iterable[str] | None = None,
        metric: str | Iterable[str] | None = None,
    ) -> list[IndexRecord]:
        """List available indices, optionally restricted by product metadata."""

        wanted_release = self._selected_release(release)
        wanted_frequency = _values(frequency)
        wanted_family = _values(family)
        wanted_theme = _values(theme)
        wanted_metric = _values(metric)
        result: list[IndexRecord] = []
        for item in self.catalog.indices:
            availability_match = _index_availability_matches(
                item, wanted_release, wanted_frequency
            )
            if availability_match is False:
                continue
            assets = [
                asset
                for asset in self.catalog.files
                if asset.index.casefold() == item.id.casefold()
                and _matches(
                    asset.release,
                    (wanted_release,) if wanted_release else (),
                    unknown_matches=True,
                )
            ]
            frequencies = item.frequencies or tuple(asset.frequency for asset in assets if asset.frequency)
            metrics = item.metrics or tuple(asset.metric for asset in assets if asset.metric)
            family_value = item.family or next((asset.family for asset in assets if asset.family), "")
            theme_value = item.theme or next((asset.theme for asset in assets if asset.theme), "")
            if wanted_release and self.catalog.files and not assets and availability_match is None:
                continue
            if wanted_frequency and frequencies and not any(
                _frequency_matches(value, wanted_frequency) for value in frequencies
            ):
                continue
            if not _matches(family_value, wanted_family, unknown_matches=False):
                continue
            if not _matches(theme_value, wanted_theme, unknown_matches=False):
                continue
            if wanted_metric and metrics and not any(
                _metric_matches(value, wanted_metric) for value in metrics
            ):
                continue
            result.append(item)
        return result

    def plan_download(
        self,
        indices: str | Iterable[str] | None = None,
        *,
        index: str | Iterable[str] | None = None,
        release: str | None = None,
        frequency: str | Iterable[str] | None = None,
        family: str | Iterable[str] | None = None,
        theme: str | Iterable[str] | None = None,
        metric: str | Iterable[str] | None = None,
        time: Any = None,
        start: Any = None,
        end: Any = None,
        bbox: Sequence[float] | None = None,
        tile: str | Tile | Sequence[float] | Iterable[str | Tile | Sequence[float]] | None = None,
    ) -> DownloadPlan:
        """Resolve a selection to concrete files without downloading anything."""

        if indices is not None and index is not None:
            raise SelectionError("Pass indices= or index=, not both")
        wanted_indices = _values(indices if indices is not None else index)
        known = {item.id.casefold(): item for item in self.catalog.indices}
        known_groups = {
            str(item.raw.get("event") or item.id.rpartition(".")[0]).casefold()
            for item in self.catalog.indices
            if item.raw.get("event") or "." in item.id
        }
        unknown = [
            value
            for value in wanted_indices
            if value.casefold() not in known and value.casefold() not in known_groups
        ]
        if unknown:
            raise SelectionError(f"Unknown index/indexes: {', '.join(unknown)}")

        wanted_release = self._selected_release(release)
        if wanted_release and self.catalog.releases and wanted_release not in self.catalog.releases:
            by_folded = {key.casefold() for key in self.catalog.releases}
            if wanted_release.casefold() not in by_folded:
                raise SelectionError(f"Unknown release/collection: {wanted_release}")
        wanted_frequency = _values(frequency)
        wanted_family = _values(family)
        wanted_theme = _values(theme)
        wanted_metric = _values(metric)
        start_key, end_key, start_label, end_label = _time_range(time=time, start=start, end=end)
        selected_tiles = resolve_tiles(tile) if tile is not None else ()
        if bbox is not None:
            if len(bbox) != 4:
                raise SelectionError("bbox must contain west, south, east, north")
            bbox = tuple(map(float, bbox))
            # Validation plus useful fallback when records expose tile IDs only.
            bbox_tiles = tiles_for_bbox(bbox)
        else:
            bbox_tiles = ()

        matches: list[FileAsset] = []
        for asset in self.catalog.files:
            metadata = known.get(asset.index.casefold())
            effective_family = asset.family or (metadata.family if metadata else "")
            effective_theme = asset.theme or (metadata.theme if metadata else "")
            if not _index_matches(asset.index, wanted_indices):
                continue
            if not _matches(
                asset.release,
                (wanted_release,) if wanted_release else (),
                unknown_matches=True,
            ):
                continue
            if not _frequency_matches(asset.frequency, wanted_frequency, unknown_matches=True):
                continue
            if not _matches(effective_family, wanted_family, unknown_matches=False):
                continue
            if not _matches(effective_theme, wanted_theme, unknown_matches=False):
                continue
            effective_metric = asset.metric or (
                metadata.metrics[0] if metadata and len(metadata.metrics) == 1 else ""
            )
            if not _metric_matches(effective_metric, wanted_metric, unknown_matches=False):
                continue
            if not _asset_time_intersects(asset, start_key, end_key):
                continue
            if selected_tiles and not _asset_matches_tiles(asset, selected_tiles):
                continue
            if bbox is not None:
                if asset.bbox and not _bbox_intersects(asset.bbox, bbox):
                    continue
                if not asset.bbox and asset.tile and not _asset_matches_tiles(asset, bbox_tiles):
                    continue
            matches.append(asset)

        matches.sort(
            key=lambda item: (
                item.index.casefold(),
                item.metric.casefold(),
                item.tile or "",
                item.start or "",
                item.url,
            )
        )
        selection: dict[str, Any] = {
            "release": wanted_release or None,
            "indices": list(wanted_indices),
            "frequency": list(wanted_frequency),
            "family": list(wanted_family),
            "theme": list(wanted_theme),
            "metric": list(wanted_metric),
            "time_start": start_label,
            "time_end": end_label,
            "bbox": list(bbox) if bbox is not None else None,
            "tiles": [item.id for item in selected_tiles],
        }
        return DownloadPlan(tuple(matches), selection, self.catalog.url)

    def _targets(self, plan: DownloadPlan, destination: Path) -> list[Path]:
        names = [_safe_filename(asset) for asset in plan.files]
        counts = Counter(name.casefold() for name in names)
        targets: list[Path] = []
        used: set[str] = set()
        for asset, name in zip(plan.files, names):
            if counts[name.casefold()] > 1 or name.casefold() in used:
                path = Path(name)
                details = "_".join(
                    part
                    for part in (
                        asset.release,
                        asset.frequency,
                        asset.index,
                        asset.metric,
                        asset.tile or "",
                        asset.start or "",
                        asset.end or "",
                    )
                    if part
                )
                details = re.sub(r"[^A-Za-z0-9_.-]+", "-", details)
                fallback = hashlib.sha256(_asset_identity(asset).encode()).hexdigest()[:8]
                name = f"{path.stem}__{details or fallback}{path.suffix}"
            if name.casefold() in used:
                path = Path(name)
                name = (
                    f"{path.stem}__{hashlib.sha256(_asset_identity(asset).encode()).hexdigest()[:10]}"
                    f"{path.suffix}"
                )
            used.add(name.casefold())
            targets.append(destination / name)
        return targets

    def download(
        self,
        plan: DownloadPlan | None = None,
        destination: str | os.PathLike[str] | None = None,
        *,
        cache: bool = True,
        resume: bool = True,
        retries: int = 3,
        overwrite: bool = False,
        local_root: str | os.PathLike[str] | None = None,
        **selection: Any,
    ) -> DownloadResult:
        """Download a plan with atomic writes, resume, retries, and validation.

        Existing valid files are reused. Existing invalid files are never
        overwritten unless ``overwrite=True``. A manifest SHA-256, when
        present, is always verified.
        """

        if plan is not None and selection:
            raise TypeError("Selection arguments cannot be combined with an existing plan")
        if plan is None:
            plan = self.plan_download(**selection)
        if not isinstance(plan, DownloadPlan):
            raise TypeError("plan must be a DownloadPlan")
        if retries < 0:
            raise ValueError("retries must be >= 0")
        if destination is None:
            if not cache:
                raise ValueError("destination is required when cache=False")
            output_dir = self.cache_dir
        else:
            output_dir = Path(destination).expanduser()
        output_dir.mkdir(parents=True, exist_ok=True)

        paths: list[Path] = []
        downloaded: list[Path] = []
        cached_paths: list[Path] = []
        for asset, target in zip(plan.files, self._targets(plan, output_dir)):
            source = self._asset_source(asset, local_root=local_root)
            was_downloaded = self._download_one(
                asset,
                target,
                source=source,
                resume=resume,
                retries=retries,
                overwrite=overwrite,
            )
            paths.append(target)
            (downloaded if was_downloaded else cached_paths).append(target)
        return DownloadResult(tuple(paths), tuple(downloaded), tuple(cached_paths))

    def _local_asset_path(
        self,
        asset: FileAsset,
        *,
        local_root: str | os.PathLike[str] | None = None,
    ) -> Path | None:
        configured = Path(local_root).expanduser() if local_root is not None else self.local_root
        if configured is None:
            return None
        root = configured.resolve()
        if root.is_file():
            return root
        candidates: list[Path] = []
        for relative in (
            asset.storage_key,
            asset.filename,
            f"{asset.frequency}/{asset.filename}" if asset.frequency and asset.filename else None,
        ):
            if not relative:
                continue
            relative_path = Path(relative)
            if relative_path.is_absolute() or ".." in relative_path.parts:
                continue
            candidate = (root / relative_path).resolve()
            try:
                candidate.relative_to(root)
            except ValueError:
                continue
            if candidate.is_file():
                return candidate
            candidates.append(candidate)
        searched = ", ".join(str(path) for path in candidates) or str(root)
        raise DownloadError(
            f"Local asset for {asset.index} was not found below {root}; checked {searched}"
        )

    def _remote_url(self, asset: FileAsset) -> str | None:
        """The asset's URL, from the catalog or from a configured endpoint.

        A catalog is generated before a host is chosen, so ``href`` may be null
        even where the file exists and is served somewhere. ``storage_key`` is
        the stable part of a file's identity, so a client pointed at a base URL
        can address the same catalog against any mirror.
        """
        if asset.url:
            return asset.url
        if self.data_base_url and asset.storage_key:
            return (self.data_base_url.rstrip("/") + "/"
                    + asset.storage_key.lstrip("/"))
        return None

    def _asset_source(
        self,
        asset: FileAsset,
        *,
        local_root: str | os.PathLike[str] | None = None,
    ) -> str:
        remote = self._remote_url(asset)
        try:
            local_path = self._local_asset_path(asset, local_root=local_root)
        except DownloadError:
            if remote:
                return remote
            raise
        if local_path is not None:
            return str(local_path)
        if remote:
            return remote
        name = asset.filename or asset.storage_key or "unnamed"
        raise DownloadError(
            f"Asset {asset.index!r} ({name}) is listed in the catalog but has "
            "no source. A null href means no public endpoint has been connected "
            "yet -- being listed and being downloadable are separate facts. "
            "Either pass data_base_url=... (or set ERA5EX_DATA_BASE_URL) to a "
            "server hosting <base>/<storage_key>, pass local_root=... to read a "
            "staged copy from disk, or obtain the published dataset from its DOI."
        )

    def _download_one(
        self,
        asset: FileAsset,
        target: Path,
        *,
        source: str,
        resume: bool,
        retries: int,
        overwrite: bool,
    ) -> bool:
        if target.exists() and not overwrite:
            problem = _integrity_error(target, asset)
            if problem:
                raise ChecksumError(
                    f"Existing file {target} failed validation ({problem}); use overwrite=True to replace it"
                )
            return False

        partial = target.with_name(target.name + ".part")
        if not resume and partial.exists():
            partial.unlink()
        if (
            resume
            and partial.exists()
            and (asset.bytes is not None or asset.sha256 is not None)
            and _integrity_error(partial, asset) is None
        ):
            os.replace(partial, target)
            return True
        last_error: Exception | None = None
        for attempt in range(retries + 1):
            try:
                self._transfer(source, partial, resume=resume)
                problem = _integrity_error(partial, asset)
                if problem:
                    raise ChecksumError(f"Downloaded {source} failed validation: {problem}")
                os.replace(partial, target)
                return True
            except Exception as exc:
                last_error = exc
                if isinstance(exc, ChecksumError) and partial.exists():
                    partial.unlink()
                if attempt < retries:
                    time_module.sleep(min(2**attempt, 8))
        if isinstance(last_error, DownloadError):
            raise last_error
        raise DownloadError(f"Unable to download {source}: {last_error}") from last_error

    def _transfer(self, url: str, partial: Path, *, resume: bool) -> None:
        parsed = urlparse(url)
        windows_path = bool(re.match(r"^[A-Za-z]:[\\/]", url))
        if parsed.scheme in {"", "file"} or windows_path:
            source = (
                Path(unquote(parsed.path))
                if parsed.scheme == "file" and not windows_path
                else Path(url)
            )
            if os.name == "nt" and parsed.scheme == "file" and re.match(r"^/[A-Za-z]:", str(source)):
                source = Path(str(source)[1:])
            source = source.resolve()
            offset = partial.stat().st_size if resume and partial.exists() else 0
            if offset > source.stat().st_size:
                offset = 0
            mode = "ab" if offset else "wb"
            with source.open("rb") as incoming, partial.open(mode) as outgoing:
                incoming.seek(offset)
                shutil.copyfileobj(incoming, outgoing, length=1024 * 1024)
            return

        if parsed.scheme not in {"http", "https"}:
            raise DownloadError(f"Unsupported download URL scheme: {parsed.scheme!r}")
        offset = partial.stat().st_size if resume and partial.exists() else 0
        headers = {"User-Agent": "era5ex-python/0.1"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        request = Request(url, headers=headers)
        try:
            with urlopen(request, timeout=self.timeout) as response:
                status = getattr(response, "status", None)
                if status is None:
                    status = response.getcode()
                append = bool(offset and status == 206)
                with partial.open("ab" if append else "wb") as stream:
                    shutil.copyfileobj(response, stream, length=1024 * 1024)
        except HTTPError as exc:
            raise DownloadError(f"HTTP {exc.code} for {url}") from exc

    @staticmethod
    def _xarray() -> Any:
        try:
            import xarray as xr
        except ImportError as exc:
            raise OptionalDependencyError(
                "Client.open() and Client.point() require xarray; install era5ex[xarray]"
            ) from exc
        return xr

    def open(
        self,
        plan: DownloadPlan | None = None,
        *,
        download: bool = True,
        destination: str | os.PathLike[str] | None = None,
        local_root: str | os.PathLike[str] | None = None,
        xarray_kwargs: Mapping[str, Any] | None = None,
        **selection: Any,
    ) -> Any:
        """Open selected NetCDF assets as an :class:`xarray.Dataset`.

        ``decode_timedelta=False`` is always passed to xarray to avoid a known
        ambiguity in climate-index duration variables.
        """

        if plan is not None and selection:
            raise TypeError("Selection arguments cannot be combined with an existing plan")
        if plan is None:
            plan = self.plan_download(**selection)
        if not plan.files:
            raise SelectionError("The selection contains no files to open")
        xr = self._xarray()
        sources: list[str] = []
        configured_local = local_root is not None or self.local_root is not None
        if configured_local:
            local_complete = True
            for asset in plan.files:
                try:
                    path = self._local_asset_path(asset, local_root=local_root)
                except DownloadError:
                    local_complete = False
                    break
                if path is None:
                    local_complete = False
                    break
                sources.append(str(path))
            if not local_complete:
                sources = []
        if not sources and download:
            sources = [
                str(path)
                for path in self.download(
                    plan,
                    destination,
                    local_root=local_root,
                ).paths
            ]
        elif not sources:
            for asset in plan.files:
                if not asset.url:
                    raise DownloadError(
                        f"Asset {asset.index!r} has no public href and no matching local file; "
                        "provide local_root=..."
                    )
                parsed = urlparse(asset.url)
                if parsed.scheme == "file":
                    path = unquote(parsed.path)
                    if os.name == "nt" and re.match(r"^/[A-Za-z]:", path):
                        path = path[1:]
                    sources.append(path)
                else:
                    sources.append(asset.url)

        kwargs = dict(xarray_kwargs or {})
        kwargs["decode_timedelta"] = False
        if len(sources) == 1:
            dataset = xr.open_dataset(sources[0], **kwargs)
        else:
            dataset = xr.open_mfdataset(sources, combine="by_coords", **kwargs)
        return self._subset(dataset, plan)

    @staticmethod
    def _coord(dataset: Any, candidates: Sequence[str]) -> str | None:
        names = list(getattr(dataset, "coords", {})) + list(getattr(dataset, "dims", {}))
        by_folded = {str(name).casefold(): str(name) for name in names}
        return next((by_folded[name.casefold()] for name in candidates if name.casefold() in by_folded), None)

    def _subset(self, dataset: Any, plan: DownloadPlan) -> Any:
        time_name = self._coord(dataset, ("time", "year"))
        start, end = plan.selection.get("time_start"), plan.selection.get("time_end")
        if time_name and (start is not None or end is not None):
            if time_name.casefold() == "year":
                start = int(str(start)[:4]) if start is not None else None
                end = int(str(end)[:4]) if end is not None else None
            dataset = dataset.sel({time_name: slice(start, end)})

        bbox = plan.selection.get("bbox")
        if not bbox:
            return dataset
        west, south, east, north = map(float, bbox)
        lon_name = self._coord(dataset, ("longitude", "lon"))
        lat_name = self._coord(dataset, ("latitude", "lat"))
        if lat_name:
            latitude = dataset[lat_name]
            try:
                ascending = bool(latitude[0] <= latitude[-1])
            except Exception:
                ascending = True
            dataset = dataset.sel({lat_name: slice(south, north) if ascending else slice(north, south)})
        if lon_name:
            longitude = dataset[lon_name]
            try:
                uses_360 = float(longitude.max()) > 180.0
            except Exception:
                uses_360 = False
            if uses_360:
                west = west % 360.0
                east = east % 360.0
            else:
                west, east = normalize_longitude(west), normalize_longitude(east)
            if west <= east:
                dataset = dataset.sel({lon_name: slice(west, east)})
            else:
                dataset = dataset.where(
                    (dataset[lon_name] >= west) | (dataset[lon_name] <= east), drop=True
                )
        return dataset

    def point(
        self,
        longitude: float | None = None,
        latitude: float | None = None,
        plan: DownloadPlan | None = None,
        *,
        lon: float | None = None,
        lat: float | None = None,
        method: str = "nearest",
        download: bool = True,
        destination: str | os.PathLike[str] | None = None,
        local_root: str | os.PathLike[str] | None = None,
        xarray_kwargs: Mapping[str, Any] | None = None,
        **selection: Any,
    ) -> Any:
        """Open data and select the nearest grid cell to a point."""

        if longitude is not None and lon is not None:
            raise TypeError("Pass longitude= or lon=, not both")
        if latitude is not None and lat is not None:
            raise TypeError("Pass latitude= or lat=, not both")
        longitude = longitude if longitude is not None else lon
        latitude = latitude if latitude is not None else lat
        if longitude is None or latitude is None:
            raise TypeError("point() requires longitude/latitude (or lon/lat)")
        containing_tile = tile_for_point(longitude, latitude)
        if plan is None:
            selection.setdefault("tile", containing_tile.id)
            plan = self.plan_download(**selection)
        elif selection:
            raise TypeError("Selection arguments cannot be combined with an existing plan")
        dataset = self.open(
            plan,
            download=download,
            destination=destination,
            local_root=local_root,
            xarray_kwargs=xarray_kwargs,
        )
        lon_name = self._coord(dataset, ("longitude", "lon"))
        lat_name = self._coord(dataset, ("latitude", "lat"))
        if not lon_name or not lat_name:
            raise SelectionError("Dataset has no recognizable longitude/latitude coordinates")
        lon = normalize_longitude(longitude)
        try:
            if float(dataset[lon_name].max()) > 180.0:
                lon %= 360.0
        except Exception:
            pass
        return dataset.sel({lon_name: lon, lat_name: float(latitude)}, method=method)


__all__ = ["Client"]

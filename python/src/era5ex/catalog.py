"""Catalog loading and schema-tolerant record normalization."""

from __future__ import annotations

import csv
import io
import json
import os
from pathlib import Path
import re
from typing import Any, Iterable, Mapping, Sequence
from urllib.parse import unquote, urljoin, urlparse
from urllib.request import Request, urlopen

from .exceptions import CatalogError
from .models import FileAsset, IndexRecord
from .tiles import parse_tile


DEFAULT_CATALOG_URL = "https://raw.githubusercontent.com/SrayPen/era5ex/main/catalog/"
CATALOG_ENV = "ERA5EX_CATALOG_URL"


def default_catalog_url() -> str:
    """Return the configured catalog location."""

    return os.environ.get(CATALOG_ENV, DEFAULT_CATALOG_URL)


def _first(record: Mapping[str, Any], *keys: str, default: Any = None) -> Any:
    for key in keys:
        value = record.get(key)
        if value is not None and value != "":
            return value
    return default


def _records(value: Any, *, id_key: str = "id") -> list[dict[str, Any]]:
    if value is None:
        return []
    if isinstance(value, Mapping):
        result: list[dict[str, Any]] = []
        for key, item in value.items():
            if isinstance(item, Mapping):
                row = dict(item)
                row.setdefault(id_key, str(key))
                result.append(row)
        return result
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return [dict(item) for item in value if isinstance(item, Mapping)]
    return []


def _strings(value: Any) -> tuple[str, ...]:
    if value is None or value == "":
        return ()
    if isinstance(value, str):
        values = re.split(r"\s*[,;|]\s*", value)
    elif isinstance(value, Sequence):
        values = [str(item) for item in value if item is not None]
    else:
        values = [str(value)]
    return tuple(dict.fromkeys(item.strip() for item in values if item.strip()))


def _bbox(value: Any) -> tuple[float, float, float, float] | None:
    if isinstance(value, Mapping):
        value = [
            _first(value, "west", "xmin", "min_lon", "minx"),
            _first(value, "south", "ymin", "min_lat", "miny"),
            _first(value, "east", "xmax", "max_lon", "maxx"),
            _first(value, "north", "ymax", "max_lat", "maxy"),
        ]
    if not isinstance(value, Sequence) or isinstance(value, (str, bytes)) or len(value) < 4:
        return None
    try:
        return tuple(float(item) for item in value[:4])  # type: ignore[return-value]
    except (TypeError, ValueError):
        return None


def _size(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        parsed = int(str(value).replace(",", ""))
    except (TypeError, ValueError):
        return None
    return parsed if parsed >= 0 else None


def _sha256(record: Mapping[str, Any]) -> str | None:
    value = _first(record, "sha256", "sha_256")
    checksums = record.get("checksums")
    if value is None and isinstance(checksums, Mapping):
        value = _first(checksums, "sha256", "sha-256", "SHA256")
    if value is None:
        value = _first(record, "checksum", "hash")
    if not isinstance(value, str):
        return None
    token = value.strip().lower()
    for prefix in ("sha256:", "sha256-", "sha-256:"):
        if token.startswith(prefix):
            token = token[len(prefix) :]
            break
    return token if re.fullmatch(r"[0-9a-f]{64}", token) else None


def _time_extent(record: Mapping[str, Any]) -> tuple[str | None, str | None]:
    start = _first(record, "start", "time_start", "start_time", "start_date", "date_start")
    end = _first(record, "end", "time_end", "end_time", "end_date", "date_end")
    extent = _first(record, "temporal_extent", "time_range", "interval")
    if isinstance(extent, Mapping):
        start = start or _first(extent, "start", "from", "min")
        end = end or _first(extent, "end", "to", "max")
    elif isinstance(extent, Sequence) and not isinstance(extent, (str, bytes)):
        if len(extent) >= 1:
            start = start or extent[0]
        if len(extent) >= 2:
            end = end or extent[1]
    value = _first(record, "datetime", "date", "year_month")
    start = start or value
    end = end or value
    return (
        str(start) if start is not None and start != "" else None,
        str(end) if end is not None and end != "" else None,
    )


def _local_path_from_url(value: str) -> Path:
    parsed = urlparse(value)
    path = unquote(parsed.path)
    if os.name == "nt" and re.match(r"^/[A-Za-z]:", path):
        path = path[1:]
    return Path(path)


def _origin(reference: str) -> str:
    parsed = urlparse(reference)
    if parsed.scheme in {"http", "https"}:
        return reference
    if parsed.scheme == "file":
        return _local_path_from_url(reference).resolve().as_uri()
    return Path(reference).expanduser().resolve().as_uri()


def resolve_reference(value: str, base: str) -> str:
    """Resolve an asset href relative to a local or remote catalog."""

    parsed = urlparse(value)
    if parsed.scheme in {"http", "https", "file"}:
        return value
    path = Path(value).expanduser()
    if path.is_absolute():
        return path.resolve().as_uri()
    return urljoin(base, value.replace("\\", "/"))


def _read_text(reference: str, *, timeout: float) -> tuple[str, str]:
    parsed = urlparse(reference)
    try:
        if parsed.scheme in {"http", "https"}:
            request = Request(reference, headers={"User-Agent": "era5ex-python/0.1"})
            with urlopen(request, timeout=timeout) as response:
                charset = response.headers.get_content_charset() or "utf-8"
                return response.read().decode(charset), response.geturl()
        path = _local_path_from_url(reference) if parsed.scheme == "file" else Path(reference)
        path = path.expanduser().resolve()
        if path.is_dir():
            for name in ("catalog.json", "index.json", "manifest.json", "files.csv"):
                candidate = path / name
                if candidate.is_file():
                    path = candidate
                    break
            else:
                raise CatalogError(f"No catalog.json, index.json, manifest.json, or files.csv in {path}")
        return path.read_text(encoding="utf-8-sig"), path.as_uri()
    except CatalogError:
        raise
    except Exception as exc:
        raise CatalogError(f"Unable to load catalog {reference!r}: {exc}") from exc


def load_payload(reference: str | os.PathLike[str] | Mapping[str, Any], *, timeout: float) -> tuple[dict[str, Any], str]:
    """Load JSON (or a files-only CSV) from disk or HTTP."""

    if isinstance(reference, Mapping):
        return dict(reference), "memory://catalog.json"
    raw_reference = os.fspath(reference)
    parsed_reference = urlparse(raw_reference)
    windows_path = bool(re.match(r"^[A-Za-z]:[\\/]", raw_reference))
    if parsed_reference.scheme in {"http", "https"} and parsed_reference.path.endswith("/"):
        merged: dict[str, Any] = {}
        found = False
        for filename, field in (
            ("indices.json", "indices"),
            ("collections.json", "collections"),
            ("files.json", "files"),
            ("availability.json", "availability"),
        ):
            document_url = urljoin(raw_reference, filename)
            try:
                document_text, _ = _read_text(document_url, timeout=timeout)
                document = json.loads(document_text)
            except (CatalogError, json.JSONDecodeError):
                continue
            if not isinstance(document, Mapping):
                continue
            found = True
            for key, value in document.items():
                if key not in {"indices", "collections", "files", "rows"}:
                    merged.setdefault(key, value)
            if field == "availability":
                merged[field] = document.get("rows", document.get(field, []))
            else:
                merged[field] = document.get(field, [])
        if not found:
            raise CatalogError(f"No catalog documents found below {raw_reference}")
        return merged, urljoin(raw_reference, "catalog.json")
    if parsed_reference.scheme in {"", "file"} or windows_path:
        local = (
            _local_path_from_url(raw_reference)
            if parsed_reference.scheme == "file" and not windows_path
            else Path(raw_reference)
        ).expanduser().resolve()
        if local.is_dir():
            merged: dict[str, Any] = {}
            found = False
            for filename, field in (
                ("indices.json", "indices"),
                ("collections.json", "collections"),
                ("files.json", "files"),
                ("availability.json", "availability"),
            ):
                candidate = local / filename
                if not candidate.is_file():
                    continue
                found = True
                try:
                    document = json.loads(candidate.read_text(encoding="utf-8-sig"))
                except json.JSONDecodeError as exc:
                    raise CatalogError(f"Catalog document {candidate} is not valid JSON: {exc}") from exc
                if not isinstance(document, Mapping):
                    raise CatalogError(f"Catalog document {candidate} must contain an object")
                for key, value in document.items():
                    if key not in {"indices", "collections", "files", "rows"}:
                        merged.setdefault(key, value)
                if field == "availability":
                    merged[field] = document.get("rows", document.get(field, []))
                else:
                    merged[field] = document.get(field, [])
            if not found:
                raise CatalogError(
                    f"No indices.json, collections.json, files.json, or availability.json in {local}"
                )
            # A synthetic filename gives urljoin() the correct directory base.
            return merged, (local / "catalog.json").as_uri()
    text, final_reference = _read_text(raw_reference, timeout=timeout)
    suffix = Path(urlparse(final_reference).path).suffix.lower()
    try:
        if suffix in {".csv", ".tsv"}:
            delimiter = "\t" if suffix == ".tsv" else ","
            return {"files": list(csv.DictReader(io.StringIO(text), delimiter=delimiter))}, final_reference
        payload = json.loads(text)
    except (json.JSONDecodeError, csv.Error) as exc:
        raise CatalogError(f"Catalog {raw_reference!r} is not valid JSON/CSV: {exc}") from exc
    if isinstance(payload, list):
        payload = {"files": payload}
    if not isinstance(payload, Mapping):
        raise CatalogError("Catalog root must be an object or a list of file records")
    return dict(payload), final_reference


class Catalog:
    """Normalized view over the evolving public catalog schema."""

    def __init__(
        self,
        reference: str | os.PathLike[str] | Mapping[str, Any],
        *,
        timeout: float = 30.0,
    ) -> None:
        self.payload, loaded_from = load_payload(reference, timeout=timeout)
        self.url = loaded_from
        self.base = _origin(loaded_from)
        self.default_release = str(
            _first(
                self.payload,
                "default_release",
                "default_collection",
                "latest_release",
                "release",
                default="",
            )
        )
        self.releases = self._release_records()
        self.indices, self.files = self._normalize()
        if not self.indices and not self.files:
            raise CatalogError("Catalog contains no usable index or file records")

    def _release_records(self) -> dict[str, dict[str, Any]]:
        releases: dict[str, dict[str, Any]] = {}
        value = self.payload.get("collections", self.payload.get("releases"))
        if isinstance(value, str):
            linked_ref = resolve_reference(value, self.base)
            linked, _ = load_payload(linked_ref, timeout=30.0)
            value = linked.get("collections", linked.get("releases"))
        for row in _records(value, id_key="id"):
            release_id = str(
                _first(row, "id", "collection_id", "release", "release_id", "name", default="")
            )
            if release_id:
                releases[release_id] = row
        return releases

    def _linked_records(self, value: Any, *, timeout: float = 30.0) -> list[dict[str, Any]]:
        if isinstance(value, str):
            linked_ref = resolve_reference(value, self.base)
            payload, _ = load_payload(linked_ref, timeout=timeout)
            return _records(_first(payload, "files", "assets", "items", default=payload))
        return _records(value)

    def _normalize(self) -> tuple[tuple[IndexRecord, ...], tuple[FileAsset, ...]]:
        index_rows: list[dict[str, Any]] = []
        file_rows: list[tuple[dict[str, Any], dict[str, Any]]] = []

        root_indices = self.payload.get("indices", self.payload.get("variables"))
        if isinstance(root_indices, str):
            linked_ref = resolve_reference(root_indices, self.base)
            linked, _ = load_payload(linked_ref, timeout=30.0)
            root_indices = _first(linked, "indices", "variables", default=linked)
        for index_row in _records(root_indices, id_key="id"):
            index_rows.append(index_row)
            for key in ("files", "assets", "items"):
                for file_row in _records(index_row.get(key)):
                    file_rows.append((file_row, {"index": _first(index_row, "id", "index", "name")}))

        for release_id, release_row in self.releases.items():
            inherited_release = {
                "release": release_id,
                "frequency": _first(release_row, "frequency", "temporal_resolution"),
                "base_url": _first(release_row, "base_url", "data_url"),
            }
            for index_row in _records(release_row.get("indices"), id_key="id"):
                row = {**inherited_release, **index_row}
                index_rows.append(row)
                for key in ("files", "assets", "items"):
                    for file_row in _records(index_row.get(key)):
                        file_rows.append(
                            (file_row, {**inherited_release, "index": _first(index_row, "id", "name")})
                        )
            for key in ("files", "assets", "items"):
                for file_row in _records(release_row.get(key)):
                    file_rows.append((file_row, inherited_release))

        manifest = self.payload.get("manifest")
        if isinstance(manifest, Mapping):
            for file_row in _records(_first(manifest, "files", "assets", "items", default=manifest)):
                file_rows.append((file_row, {}))
        elif isinstance(manifest, str):
            linked_ref = resolve_reference(manifest, self.base)
            linked, linked_from = load_payload(linked_ref, timeout=30.0)
            linked_base = _origin(linked_from)
            for file_row in _records(_first(linked, "files", "assets", "items", default=linked)):
                file_rows.append((file_row, {"_catalog_base": linked_base}))

        for key in ("files", "assets", "items"):
            value = self.payload.get(key)
            if isinstance(value, str):
                linked_ref = resolve_reference(value, self.base)
                linked, linked_from = load_payload(linked_ref, timeout=30.0)
                for file_row in _records(_first(linked, "files", "assets", "items", default=linked)):
                    file_rows.append((file_row, {"_catalog_base": _origin(linked_from)}))
            else:
                for file_row in _records(value):
                    file_rows.append((file_row, {}))

        # Basic STAC FeatureCollection support. Each data asset inherits properties.
        for feature in _records(self.payload.get("features")):
            properties = feature.get("properties") if isinstance(feature.get("properties"), Mapping) else {}
            inherited = {**properties, "bbox": feature.get("bbox")}
            assets = feature.get("assets")
            for asset_key, asset in assets.items() if isinstance(assets, Mapping) else ():
                if isinstance(asset, Mapping):
                    file_rows.append(({"asset": asset_key, **asset}, inherited))

        normalized_indices: dict[str, IndexRecord] = {}
        for row in index_rows:
            item = self._index(row)
            if item:
                previous = normalized_indices.get(item.id.casefold())
                normalized_indices[item.id.casefold()] = self._merge_index(previous, item)

        normalized_files: list[FileAsset] = []
        seen_files: set[tuple[str, str, str, str]] = set()
        for row, inherited in file_rows:
            merged = {**inherited, **row}
            item = self._file(merged, normalized_indices)
            if item is None:
                continue
            identity = item.url or item.storage_key or item.filename or ""
            key = (identity, item.index.casefold(), item.metric.casefold(), item.tile or "")
            if key in seen_files:
                continue
            seen_files.add(key)
            normalized_files.append(item)
            derived = IndexRecord(
                id=item.index,
                family=item.family,
                theme=item.theme,
                frequencies=(item.frequency,) if item.frequency else (),
                metrics=(item.metric,) if item.metric else (),
            )
            folded = item.index.casefold()
            normalized_indices[folded] = self._merge_index(normalized_indices.get(folded), derived)

        return (
            tuple(sorted(normalized_indices.values(), key=lambda item: item.id.casefold())),
            tuple(normalized_files),
        )

    def _index(self, row: Mapping[str, Any]) -> IndexRecord | None:
        index_id = _first(
            row, "id", "layer_id", "index", "index_id", "variable", "slug", "name"
        )
        if index_id is None:
            return None
        frequency = _first(row, "frequencies", "frequency", "temporal_resolution")
        if frequency is None and isinstance(row.get("availability"), Mapping):
            frequency = [
                name
                for name, details in row["availability"].items()
                if not isinstance(details, Mapping) or details.get("available", True)
            ]
        metric = _first(row, "metrics", "metric", "statistic")
        family = str(_first(row, "family", "kind", "index_family", default=""))
        if metric is None and family.casefold() == "single":
            metric = "value"
        return IndexRecord(
            id=str(index_id),
            label=str(_first(row, "label", "title", "long_name", default=index_id)),
            description=str(_first(row, "description", "definition", "summary", default="")),
            family=family,
            theme=str(_first(row, "theme", "category", "group", default="")),
            frequencies=_strings(frequency),
            metrics=_strings(metric),
            unit=str(_first(row, "unit", "units", default="")),
            recombines_to_annual_by=str(
                _first(row, "recombines_to_annual_by", "recombination", default="")
            ),
            raw=dict(row),
        )

    @staticmethod
    def _merge_index(previous: IndexRecord | None, current: IndexRecord) -> IndexRecord:
        if previous is None:
            return current
        return IndexRecord(
            id=previous.id,
            label=previous.label or current.label,
            description=previous.description or current.description,
            family=previous.family or current.family,
            theme=previous.theme or current.theme,
            frequencies=tuple(dict.fromkeys((*previous.frequencies, *current.frequencies))),
            metrics=tuple(dict.fromkeys((*previous.metrics, *current.metrics))),
            unit=previous.unit or current.unit,
            recombines_to_annual_by=(
                previous.recombines_to_annual_by or current.recombines_to_annual_by
            ),
            raw={**current.raw, **previous.raw},
        )

    def _file(
        self,
        row: Mapping[str, Any],
        indices: Mapping[str, IndexRecord],
    ) -> FileAsset | None:
        href = _first(row, "href", "url", "download_url", "uri", "path")
        storage_key = _first(row, "storage_key", "object_key", "key")
        index_id = _first(
            row,
            "layer_id",
            "index",
            "index_id",
            "variable",
            "variable_id",
            "layer",
        )
        advertised_name = _first(row, "filename", "basename", "file_name", "name")
        if index_id is None or (href is None and storage_key is None and advertised_name is None):
            return None
        status = str(_first(row, "status", default="")).strip().casefold()
        if status in {"missing", "unavailable", "pending", "failed", "error", "partial"} or any(
            marker in status for marker in ("excluded", "incomplete")
        ):
            return None
        index_id = str(index_id)
        metadata = indices.get(index_id.casefold())
        collection_id = str(
            _first(
                row,
                "release",
                "release_id",
                "collection_id",
                "collection",
                "version",
                default="",
            )
        )
        collection = self.releases.get(collection_id, {})
        root_base = _first(self.payload, "base_url", "data_base_url")
        base = str(
            _first(
                row,
                "_catalog_base",
                "base_url",
                default=_first(collection, "base_url", "data_url", default=root_base or self.base),
            )
        )
        if base != self.base:
            base = resolve_reference(base, self.base)
        if base and not base.endswith("/") and urlparse(base).path.rsplit("/", 1)[-1].find(".") < 0:
            base += "/"
        url = resolve_reference(str(href), base) if href is not None else None
        start, end = _time_extent(row)
        if start is None and end is None and collection:
            start, end = _time_extent(collection)
        tile_value = _first(row, "tile", "tile_id", "tileId")
        bbox = _bbox(_first(row, "bbox", "bounds", "extent"))
        if bbox is None and collection:
            spatial = _first(collection, "spatial_extent", "spatial", "extent")
            if isinstance(spatial, Mapping):
                bbox = _bbox(_first(spatial, "bbox", "bounds", default=spatial))
        tile: str | None = str(tile_value) if tile_value is not None else None
        if tile:
            try:
                parsed_tile = parse_tile(tile)
                tile = parsed_tile.id
                bbox = bbox or parsed_tile.bbox
            except Exception:
                # Preserve a publisher-specific tile ID; bbox filtering may still work.
                pass
        parsed_path = urlparse(url).path if url else str(storage_key or "")
        filename = advertised_name or Path(parsed_path).name
        published_value = row.get("published")
        published = published_value if isinstance(published_value, bool) else None
        return FileAsset(
            url=url,
            index=index_id,
            release=str(
                collection_id
            ),
            frequency=str(
                _first(
                    row,
                    "frequency",
                    "temporal_resolution",
                    default=_first(
                        collection,
                        "frequency",
                        "temporal_resolution",
                        default=(
                            metadata.frequencies[0]
                            if metadata and len(metadata.frequencies) == 1
                            else ""
                        ),
                    ),
                )
            ),
            family=str(_first(row, "family", "index_family", default=metadata.family if metadata else "")),
            theme=str(_first(row, "theme", "category", default=metadata.theme if metadata else "")),
            metric=str(
                _first(
                    row,
                    "metric",
                    "statistic",
                    "measure",
                    default=(metadata.metrics[0] if metadata and len(metadata.metrics) == 1 else ""),
                )
            ),
            start=start,
            end=end,
            tile=tile,
            bbox=bbox,
            bytes=_size(_first(row, "bytes", "size", "size_bytes", "content_length", "file_size")),
            sha256=_sha256(row),
            filename=str(filename) if filename else None,
            storage_key=str(storage_key) if storage_key else None,
            status=status,
            published=published,
            raw=dict(row),
        )


__all__ = ["Catalog", "CATALOG_ENV", "DEFAULT_CATALOG_URL", "default_catalog_url"]

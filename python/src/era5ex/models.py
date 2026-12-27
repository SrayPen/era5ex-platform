"""Small, immutable value objects returned by the public API."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterator, Mapping


class _RecordMapping(Mapping[str, Any]):
    """Give records both attribute access and lightweight mapping access."""

    def to_dict(self) -> dict[str, Any]:
        raise NotImplementedError

    def __getitem__(self, key: str) -> Any:
        try:
            return self.to_dict()[key]
        except KeyError:
            raise KeyError(key) from None

    def __iter__(self) -> Iterator[str]:
        return iter(self.to_dict())

    def __len__(self) -> int:
        return len(self.to_dict())


@dataclass(frozen=True, slots=True)
class IndexRecord(_RecordMapping):
    """Metadata for one logical ERA5-EX index."""

    id: str
    label: str = ""
    description: str = ""
    family: str = ""
    theme: str = ""
    frequencies: tuple[str, ...] = ()
    metrics: tuple[str, ...] = ()
    unit: str = ""
    recombines_to_annual_by: str = ""
    raw: Mapping[str, Any] = field(default_factory=dict, repr=False, compare=False)

    @property
    def name(self) -> str:
        """Alias for ``id``, convenient in notebooks."""

        return self.id

    # The catalogue JSON and the NetCDF attributes both spell these differently
    # from the dataclass. Someone who has read the catalogue will reasonably
    # write `row.title`, so accept that spelling rather than raise
    # AttributeError at them.
    @property
    def title(self) -> str:
        """The catalogue's spelling of :attr:`label`."""

        return self.label

    @property
    def units(self) -> str:
        """The catalogue's spelling of :attr:`unit`."""

        return self.unit

    @property
    def definition(self) -> str:
        """The catalogue's spelling of :attr:`description`."""

        return self.description

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "label": self.label,
            "description": self.description,
            "family": self.family,
            "theme": self.theme,
            "frequencies": list(self.frequencies),
            "metrics": list(self.metrics),
            "unit": self.unit,
            "recombines_to_annual_by": self.recombines_to_annual_by,
        }


@dataclass(frozen=True, slots=True)
class FileAsset(_RecordMapping):
    """A downloadable file advertised by a catalog manifest."""

    url: str | None
    index: str
    release: str = ""
    frequency: str = ""
    family: str = ""
    theme: str = ""
    metric: str = ""
    start: str | None = None
    end: str | None = None
    tile: str | None = None
    bbox: tuple[float, float, float, float] | None = None
    bytes: int | None = None
    sha256: str | None = None
    filename: str | None = None
    storage_key: str | None = None
    status: str = ""
    published: bool | None = None
    raw: Mapping[str, Any] = field(default_factory=dict, repr=False, compare=False)

    @property
    def size(self) -> int | None:
        return self.bytes

    @property
    def href(self) -> str | None:
        """The catalogue's spelling of :attr:`url`.

        ``None`` here means the same as a null href in the manifest: the file is
        listed but no endpoint serves it yet.
        """

        return self.url

    @property
    def remote_available(self) -> bool:
        """Whether the manifest currently advertises a public URL."""

        return bool(self.url)

    def to_dict(self) -> dict[str, Any]:
        return {
            "url": self.url,
            "index": self.index,
            "release": self.release,
            "frequency": self.frequency,
            "family": self.family,
            "theme": self.theme,
            "metric": self.metric,
            "start": self.start,
            "end": self.end,
            "tile": self.tile,
            "bbox": list(self.bbox) if self.bbox is not None else None,
            "bytes": self.bytes,
            "sha256": self.sha256,
            "filename": self.filename,
            "storage_key": self.storage_key,
            "status": self.status,
            "published": self.published,
            "remote_available": self.remote_available,
        }


@dataclass(frozen=True, slots=True)
class DownloadPlan(_RecordMapping):
    """An immutable preview of the files selected for an operation."""

    files: tuple[FileAsset, ...]
    selection: Mapping[str, Any] = field(default_factory=dict)
    catalog_url: str = ""

    @property
    def file_count(self) -> int:
        return len(self.files)

    @property
    def total_bytes(self) -> int | None:
        """Known total size, or ``None`` if any file lacks a size."""

        if any(item.bytes is None for item in self.files):
            return None
        return sum(item.bytes or 0 for item in self.files)

    @property
    def bytes(self) -> int | None:
        """Alias for :attr:`total_bytes`."""

        return self.total_bytes

    @property
    def known_bytes(self) -> int:
        """Sum of advertised sizes, ignoring files whose size is unknown."""

        return sum(item.bytes or 0 for item in self.files)

    @property
    def urls(self) -> list[str]:
        return [item.url for item in self.files if item.url is not None]

    @property
    def remote_file_count(self) -> int:
        return sum(item.remote_available for item in self.files)

    def to_dict(self) -> dict[str, Any]:
        return {
            "file_count": self.file_count,
            "total_bytes": self.total_bytes,
            "bytes": self.bytes,
            "known_bytes": self.known_bytes,
            "urls": self.urls,
            "remote_file_count": self.remote_file_count,
            "files": [item.to_dict() for item in self.files],
            "selection": dict(self.selection),
            "catalog_url": self.catalog_url,
        }


@dataclass(frozen=True, slots=True)
class DownloadResult(_RecordMapping):
    """Paths produced by :meth:`era5ex.Client.download`."""

    paths: tuple[Path, ...]
    downloaded: tuple[Path, ...] = ()
    cached: tuple[Path, ...] = ()

    def __iter__(self) -> Iterator[Path]:  # type: ignore[override]
        return iter(self.paths)

    def __len__(self) -> int:
        return len(self.paths)

    def __getitem__(self, key: str | int) -> Any:
        if isinstance(key, int):
            return self.paths[key]
        return super().__getitem__(key)

    # Mapping.keys() normally delegates to __iter__, while this class makes
    # iteration return paths for ergonomic ``for path in result`` usage.
    def keys(self):  # type: ignore[override]
        return self.to_dict().keys()

    def items(self):  # type: ignore[override]
        return self.to_dict().items()

    def values(self):  # type: ignore[override]
        return self.to_dict().values()

    def to_dict(self) -> dict[str, Any]:
        return {
            "paths": [str(path) for path in self.paths],
            "downloaded": [str(path) for path in self.downloaded],
            "cached": [str(path) for path in self.cached],
        }

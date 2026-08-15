"""Public exceptions raised by :mod:`era5ex`."""


class Era5ExError(Exception):
    """Base class for all package-specific errors."""


class CatalogError(Era5ExError):
    """The catalog cannot be loaded or has no usable records."""


class SelectionError(Era5ExError, ValueError):
    """A selection is invalid or matches no catalog assets."""


class DownloadError(Era5ExError):
    """An asset could not be downloaded after all retries."""


class ChecksumError(DownloadError):
    """A downloaded or cached asset failed integrity validation."""


class OptionalDependencyError(Era5ExError, ImportError):
    """An optional package required for an operation is unavailable."""


"""The catalog can be generated before a host exists, so a null href must not
mean "unavailable forever". These tests pin the three states a consumer can be
in: no endpoint, an endpoint supplied by the caller, and an href already baked
into the catalog.

The end-to-end case serves real bytes over HTTP from a temporary directory, so
it exercises the actual download path rather than a mocked one.
"""
from __future__ import annotations

import functools
import http.server
import json
import threading
from pathlib import Path

import pytest

from era5ex.client import Client
from era5ex.exceptions import DownloadError
from era5ex.models import FileAsset


STORAGE_KEY = "global/monthly/TX90p_monthly.nc"
PAYLOAD = b"not really netcdf, but the bytes must arrive intact\n"


def _asset(url: str | None = None) -> FileAsset:
    return FileAsset(
        url=url,
        index="monthly:TX90p",
        frequency="monthly",
        filename="TX90p_monthly.nc",
        storage_key=STORAGE_KEY,
        bytes=len(PAYLOAD),
        status="ready",
    )


def test_no_endpoint_raises_with_actionable_message() -> None:
    client = Client(catalog={"files": []}, data_base_url=None)
    with pytest.raises(DownloadError) as excinfo:
        client._asset_source(_asset())
    message = str(excinfo.value)
    # the error has to say what to do, not merely that something is missing
    assert "data_base_url" in message
    assert "local_root" in message
    assert "storage_key" in message


def test_base_url_is_joined_to_storage_key() -> None:
    client = Client(catalog={"files": []}, data_base_url="https://example.org/era5ex/")
    assert client._asset_source(_asset()) == f"https://example.org/era5ex/{STORAGE_KEY}"


def test_catalog_href_wins_over_base_url() -> None:
    """An explicit href is authoritative; a mirror must not silently override it."""
    client = Client(catalog={"files": []}, data_base_url="https://mirror.example/")
    assert client._asset_source(_asset(url="https://canonical.example/a.nc")) == (
        "https://canonical.example/a.nc"
    )


def test_env_var_supplies_the_endpoint(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ERA5EX_DATA_BASE_URL", "https://env.example/root")
    client = Client(catalog={"files": []})
    assert client._asset_source(_asset()) == f"https://env.example/root/{STORAGE_KEY}"


def test_download_against_a_real_server(tmp_path: Path) -> None:
    """Full path: null href in the catalog, endpoint supplied by the caller."""
    served = tmp_path / "served"
    (served / "global" / "monthly").mkdir(parents=True)
    (served / STORAGE_KEY).write_bytes(PAYLOAD)

    handler = functools.partial(http.server.SimpleHTTPRequestHandler,
                                directory=str(served))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_address[1]}"

    try:
        catalog = {
            "schema_version": "1.0",
            "default_collection": "monthly-v1",
            "collections": [{"id": "monthly-v1", "frequency": "monthly"}],
            "indices": [
                {
                    "id": "TX90p",
                    "label": "warm days",
                    "family": "single",
                    "theme": "temperature",
                    "frequencies": ["monthly"],
                    "metrics": ["value"],
                    "unit": "%",
                }
            ],
            "files": [
                {
                    "index": "TX90p",
                    "collection": "monthly-v1",
                    "frequency": "monthly",
                    "metric": "value",
                    "filename": "TX90p_monthly.nc",
                    "storage_key": STORAGE_KEY,
                    "bytes": len(PAYLOAD),
                    "status": "ready",
                    "url": None,
                }
            ],
        }
        client = Client(catalog=catalog, data_base_url=base,
                        cache_dir=tmp_path / "cache")
        result = client.download(destination=tmp_path / "out", index="TX90p",
                                 frequency="monthly")
        paths = [Path(p) for p in (result.paths if hasattr(result, "paths") else result)]
        assert paths, "download returned no paths"
        assert paths[0].read_bytes() == PAYLOAD
    finally:
        server.shutdown()
        server.server_close()


def test_generator_href_resolution() -> None:
    """The generator and the client must agree on how a key becomes a URL."""
    import sys

    root = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(root / "scripts"))
    # The generator belongs to the portal and is not part of the package repository.
    resolve_href = pytest.importorskip("generate_catalog").resolve_href

    assert resolve_href(STORAGE_KEY, None) is None
    assert resolve_href(STORAGE_KEY, "https://example.org/era5ex") == (
        f"https://example.org/era5ex/{STORAGE_KEY}"
    )
    # trailing and leading slashes must not produce a double slash
    assert resolve_href("/" + STORAGE_KEY, "https://example.org/era5ex/") == (
        f"https://example.org/era5ex/{STORAGE_KEY}"
    )

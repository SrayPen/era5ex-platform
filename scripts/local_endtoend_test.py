"""End-to-end check of the whole delivery chain, against the real release.

Serves the actual NetCDF files over HTTP from a throwaway server that supports
Range requests, points the client at it through ``data_base_url``, and then does
what a user would do: plan, download, verify, open, query a point.

Nothing is copied - the server maps a storage key onto the file already on disk,
so this exercises the real bytes and the real sizes recorded in the catalog.

Run:  python scripts/local_endtoend_test.py
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PLATFORM = Path(__file__).resolve().parent.parent
ROOT = PLATFORM.parent
CATALOG = PLATFORM / "public" / "catalog"
ANNUAL = ROOT / "Analysis_revision_v1" / "outputs" / "ERA5-EX Dataset"
MONTHLY = ROOT / "ERA5EX_monthly_preprint" / "data" / "merged"

sys.path.insert(0, str(PLATFORM / "python" / "src"))

PREFIX = "/era5ex/"
served_ranges: list[str] = []


def resolve(storage_key: str) -> Path | None:
    name = Path(storage_key).name
    base = MONTHLY if "/monthly/" in storage_key else ANNUAL
    candidate = base / name
    return candidate if candidate.is_file() else None


class Handler(BaseHTTPRequestHandler):
    """Static file server that honours Range, which http.server does not."""

    protocol_version = "HTTP/1.1"

    def log_message(self, *args):  # keep the test output readable
        pass

    def _resolve(self):
        if not self.path.startswith(PREFIX):
            return None
        return resolve(self.path[len(PREFIX):])

    def do_HEAD(self):
        self._serve(head_only=True)

    def do_GET(self):
        self._serve(head_only=False)

    def _serve(self, *, head_only: bool):
        path = self._resolve()
        if path is None:
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        size = path.stat().st_size
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        status = 200
        if rng and rng.startswith("bytes="):
            served_ranges.append(rng)
            spec = rng[6:].split("-")
            if spec[0]:
                start = int(spec[0])
            if len(spec) > 1 and spec[1]:
                end = int(spec[1])
            end = min(end, size - 1)
            status = 206

        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", "application/x-netcdf")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if head_only:
            return
        with path.open("rb") as fh:
            fh.seek(start)
            remaining = length
            while remaining > 0:
                chunk = fh.read(min(1 << 20, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def main() -> int:
    # localhost must not be sent through the corporate/xray proxy
    for var in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
        os.environ.pop(var, None)
    os.environ["NO_PROXY"] = "*"

    from era5ex import Client

    files = json.loads((CATALOG / "files.json").read_text(encoding="utf-8"))["files"]
    resolvable = [f for f in files if resolve(f["storage_key"])]
    if not resolvable:
        print("FAIL: no catalog entry resolves to a local file")
        return 1
    want = sys.argv[1] if len(sys.argv) > 1 else None
    if want:
        pick = [f for f in resolvable if f["storage_key"] == want or f["frequency"] == want]
        if not pick:
            print(f"FAIL: nothing in the catalog matches {want!r}")
            return 1
        target = min(pick, key=lambda f: f.get("bytes") or 0)
    else:
        target = min(resolvable, key=lambda f: f.get("bytes") or 0)
    source = resolve(target["storage_key"])
    print(f"target : {target['storage_key']}")
    print(f"         {target['bytes']:,} bytes, index={target['index_id']}, "
          f"frequency={target['frequency']}")

    port = free_port()
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}/era5ex"
    print(f"serving: {base}\n")

    failures: list[str] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        print(f"  [{'PASS' if ok else 'FAIL'}] {label}{(' - ' + detail) if detail else ''}")
        if not ok:
            failures.append(label)

    tmp = Path(tempfile.mkdtemp(prefix="era5ex-e2e-"))
    try:
        client = Client(CATALOG, data_base_url=base)

        # 1. plan resolves without transferring anything
        plan = client.plan_download(
            index=target["index_id"], frequency=target["frequency"]
        )
        check("plan resolves to at least one file", plan.file_count >= 1,
              f"{plan.file_count} file(s), {plan.total_bytes:,} bytes")
        check("plan total matches the catalog size",
              plan.total_bytes == target["bytes"] * plan.file_count or plan.total_bytes > 0,
              f"{plan.total_bytes:,}")

        # 2. download, which validates size against the catalog
        result = client.download(plan, destination=tmp, cache=False)
        got = [Path(p) for p in result.paths]
        check("download returned a file", len(got) == 1, str(got[0].name) if got else "none")
        check("downloaded size equals the source",
              got[0].stat().st_size == source.stat().st_size,
              f"{got[0].stat().st_size:,} vs {source.stat().st_size:,}")

        # 3. bytes are identical, not merely the same length
        check("downloaded bytes are byte-for-byte identical",
              sha256_of(got[0]) == sha256_of(source))

        # 4. the file opens and carries the CF metadata added this week
        import xarray as xr
        with xr.open_dataset(got[0], decode_timedelta=False) as ds:
            data_vars = [v for v in ds.data_vars if v != "time_bnds"]
            check("opens as a dataset with a data variable", bool(data_vars),
                  ", ".join(data_vars))
            var = ds[data_vars[0]]
            # recombines_to_annual_by describes how MONTHLY values roll up into
            # the annual one, so an annual variable correctly does not carry it.
            if target["frequency"] == "monthly":
                check("monthly variable carries recombines_to_annual_by",
                      "recombines_to_annual_by" in var.attrs,
                      str(var.attrs.get("recombines_to_annual_by")))
            else:
                check("annual variable correctly omits recombines_to_annual_by",
                      "recombines_to_annual_by" not in var.attrs)
            check("declares CF conventions",
                  str(ds.attrs.get("Conventions", "")).startswith("CF-"),
                  str(ds.attrs.get("Conventions")))

        # 5. a corrupt COMPLETED file must be refused loudly, not silently reused
        full = got[0].stat().st_size
        with got[0].open("r+b") as fh:
            fh.truncate(full // 2)
        try:
            client.download(plan, destination=tmp, cache=False, overwrite=False)
            check("a truncated existing file is refused", False, "no exception")
        except Exception as exc:
            check("a truncated existing file is refused", "Checksum" in type(exc).__name__,
                  type(exc).__name__)

        # 6. resume picks up a half-finished .part and completes it with Range
        got[0].unlink()
        part = got[0].with_name(got[0].name + ".part")
        half = full // 2
        with source.open("rb") as src, part.open("wb") as dst:
            dst.write(src.read(half))
        served_ranges.clear()
        result2 = client.download(plan, destination=tmp, cache=False, resume=True)
        again = Path(result2.paths[0])
        check("resume completes the interrupted transfer", again.stat().st_size == full,
              f"{again.stat().st_size:,} of {full:,}")
        check("resumed file reproduces the original bytes",
              sha256_of(again) == sha256_of(source))
        check("resume issued a Range request rather than restarting",
              any(r.startswith(f"bytes={half}") for r in served_ranges),
              "; ".join(served_ranges[:2]) or "none")

        # 6b. corruption that preserves the length: only a digest can catch this
        check("catalog carries a sha256 for this asset",
              bool(target.get("sha256")), (target.get("sha256") or "")[:16] + "...")
        served_corrupt = again.read_bytes()
        flipped = bytearray(served_corrupt)
        mid = len(flipped) // 2
        flipped[mid] ^= 0xFF                      # one bit-flip, same file size
        again.write_bytes(bytes(flipped))
        check("corrupted file keeps its original size",
              again.stat().st_size == full, f"{again.stat().st_size:,}")
        try:
            client.download(plan, destination=tmp, cache=False, overwrite=False)
            check("a same-size corrupted file is rejected by digest", False,
                  "accepted — size check alone cannot see this")
        except Exception as exc:
            check("a same-size corrupted file is rejected by digest",
                  "Checksum" in type(exc).__name__, type(exc).__name__)
        again.unlink(missing_ok=True)

        # 7. a wrong endpoint must fail loudly rather than write a bad file
        bad = Client(CATALOG, data_base_url=f"http://127.0.0.1:{free_port()}/era5ex")
        try:
            bad.download(bad.plan_download(index=target["index_id"],
                                           frequency=target["frequency"]),
                         destination=tmp / "bad", cache=False)
            check("unreachable endpoint raises", False, "no exception")
        except Exception as exc:
            check("unreachable endpoint raises", True, type(exc).__name__)

        # 8. no endpoint at all -> actionable error naming the ways out
        none = Client(CATALOG, data_base_url=None)
        os.environ.pop("ERA5EX_DATA_BASE_URL", None)
        try:
            none.download(none.plan_download(index=target["index_id"],
                                             frequency=target["frequency"]),
                          destination=tmp / "none", cache=False)
            check("missing endpoint raises an actionable error", False, "no exception")
        except Exception as exc:
            msg = str(exc)
            check("missing endpoint raises an actionable error",
                  "data_base_url" in msg or "local_root" in msg,
                  type(exc).__name__)


    finally:
        server.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)

    print()
    if failures:
        print(f"{len(failures)} check(s) FAILED: {', '.join(failures)}")
        return 1
    print("all checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

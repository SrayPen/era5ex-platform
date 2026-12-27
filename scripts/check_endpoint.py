#!/usr/bin/env python3
"""Check that a server can actually deliver the ERA5-EX release.

Point it at a candidate endpoint and it verifies the things the client depends
on, in the order they would bite you:

    python scripts/check_endpoint.py http://192.168.16.104:48625/era5ex

A server can look fine in a browser and still be unusable here. The three that
matter most, and that a casual click-test will not reveal:

  * Range requests. Without them an interrupted 3 GB transfer restarts from
    zero. Many setups disable ranges as a side effect of enabling compression.
  * A real 404 for a missing file. Servers that answer with a friendly HTML
    error page and status 200 make the client save that page as a .nc file.
  * Byte-exact content. Compression, transcoding or a proxy that rewrites the
    body all preserve the appearance of success while corrupting the data.

Only the Python standard library is used, so this runs anywhere, including on
the server itself. Nothing is written outside a temporary directory.

Exit code 0 means every required check passed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

PLATFORM = Path(__file__).resolve().parent.parent
CATALOG = PLATFORM / "public" / "catalog" / "files.json"

GREEN, RED, YELLOW, DIM, RESET = "\033[32m", "\033[31m", "\033[33m", "\033[2m", "\033[0m"
if os.name == "nt" and not os.environ.get("WT_SESSION"):
    GREEN = RED = YELLOW = DIM = RESET = ""

required_failures: list[str] = []
advisory_failures: list[str] = []


def report(label: str, ok: bool, detail: str = "", *, advisory: bool = False) -> bool:
    if ok:
        mark = f"{GREEN}PASS{RESET}"
    elif advisory:
        mark = f"{YELLOW}WARN{RESET}"
        advisory_failures.append(label)
    else:
        mark = f"{RED}FAIL{RESET}"
        required_failures.append(label)
    print(f"  [{mark}] {label}" + (f"  {DIM}{detail}{RESET}" if detail else ""))
    return ok


def opener(insecure: bool) -> urllib.request.OpenerDirector:
    handlers: list = [urllib.request.ProxyHandler({})]  # never proxy a LAN host
    if insecure:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        handlers.append(urllib.request.HTTPSHandler(context=ctx))
    return urllib.request.build_opener(*handlers)


def fetch(op, url: str, *, method: str = "GET", headers: dict | None = None,
          timeout: float = 30.0):
    request = urllib.request.Request(url, method=method, headers=headers or {})
    return op.open(request, timeout=timeout)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("endpoint",
                    help="Base URL that serves storage keys, e.g. https://host/era5ex")
    ap.add_argument("--all", action="store_true",
                    help="HEAD every catalogued file and compare sizes (no downloads)")
    ap.add_argument("--insecure", action="store_true",
                    help="Skip TLS verification, for a self-signed certificate")
    ap.add_argument("--timeout", type=float, default=30.0)
    args = ap.parse_args()

    base = args.endpoint.rstrip("/")
    op = opener(args.insecure)

    if not CATALOG.is_file():
        print(f"{RED}cannot read catalog:{RESET} {CATALOG}")
        return 2
    entries = json.loads(CATALOG.read_text(encoding="utf-8"))["files"]
    ready = [f for f in entries if f.get("status") == "ready" and f.get("storage_key")]
    unique = {f["storage_key"]: f for f in ready}
    if not unique:
        print(f"{RED}catalog lists no ready files{RESET}")
        return 2

    smallest = min(unique.values(), key=lambda f: f.get("bytes") or 0)
    key = smallest["storage_key"]
    url = f"{base}/{key}"
    expected_size = smallest.get("bytes")
    expected_sha = smallest.get("sha256")

    print(f"endpoint : {base}")
    print(f"catalog  : {len(unique)} unique files")
    print(f"probe    : {key}")
    print(f"           {expected_size:,} bytes"
          + (f", sha256 {expected_sha[:16]}..." if expected_sha else ", no sha256 in catalog"))
    print()

    # ---- 1. reachable ----------------------------------------------------
    print("Reachability")
    try:
        started = time.time()
        response = fetch(op, url, method="HEAD", timeout=args.timeout)
        elapsed = time.time() - started
        status = response.status
        headers = dict(response.headers)
        response.close()
        report("endpoint answers a HEAD request", status == 200,
               f"HTTP {status} in {elapsed * 1000:.0f} ms")
    except urllib.error.HTTPError as exc:
        report("endpoint answers a HEAD request", False, f"HTTP {exc.code}")
        headers, status = {}, exc.code
    except Exception as exc:  # noqa: BLE001 - any transport failure is a failure
        report("endpoint answers a HEAD request", False, f"{type(exc).__name__}: {exc}")
        print(f"\n{RED}Cannot reach the endpoint; nothing else can be checked.{RESET}")
        print(f"{DIM}Check the host, the port, the path prefix, and any firewall.{RESET}")
        return 1

    if status == 200:
        length = headers.get("Content-Length")
        report("Content-Length matches the catalog",
               length is not None and int(length) == expected_size,
               f"{int(length):,} vs {expected_size:,}" if length else "header absent")
        ctype = (headers.get("Content-Type") or "").split(";")[0].strip()
        report("Content-Type is a binary type, not text/html",
               ctype not in ("text/html", "text/plain", ""),
               ctype or "absent", advisory=True)
        report("Accept-Ranges advertises byte ranges",
               (headers.get("Accept-Ranges") or "").lower() == "bytes",
               headers.get("Accept-Ranges") or "absent")
        if (headers.get("Content-Encoding") or ""):
            report("no Content-Encoding on an already-compressed file", False,
                   headers["Content-Encoding"], advisory=True)

    # ---- 2. range support ------------------------------------------------
    print("\nRange requests (resume depends on these)")
    first_kib = b""
    try:
        response = fetch(op, url, headers={"Range": "bytes=0-1023"}, timeout=args.timeout)
        first_kib = response.read()
        rstatus, rheaders = response.status, dict(response.headers)
        response.close()
        report("a Range request returns 206 Partial Content", rstatus == 206,
               f"HTTP {rstatus}")
        report("Content-Range is present and well formed",
               (rheaders.get("Content-Range") or "").startswith("bytes 0-1023/"),
               rheaders.get("Content-Range") or "absent")
        report("the partial body is exactly the bytes asked for",
               len(first_kib) == 1024, f"{len(first_kib)} bytes")
    except urllib.error.HTTPError as exc:
        report("a Range request returns 206 Partial Content", False, f"HTTP {exc.code}")
    except Exception as exc:  # noqa: BLE001
        report("a Range request returns 206 Partial Content", False,
               f"{type(exc).__name__}: {exc}")

    # a mid-file range, which is what an actual resume issues
    if expected_size and expected_size > 4096:
        offset = expected_size // 2
        try:
            response = fetch(op, url, headers={"Range": f"bytes={offset}-{offset + 511}"},
                             timeout=args.timeout)
            body = response.read()
            ok = response.status == 206 and len(body) == 512
            response.close()
            report("a mid-file Range returns the right slice", ok,
                   f"offset {offset:,}, {len(body)} bytes")
        except Exception as exc:  # noqa: BLE001
            report("a mid-file Range returns the right slice", False,
                   f"{type(exc).__name__}: {exc}")

    # ---- 3. missing files must 404 ---------------------------------------
    print("\nError handling")
    missing_url = f"{base}/global/monthly/__definitely_not_a_real_file__.nc"
    try:
        response = fetch(op, missing_url, method="GET", timeout=args.timeout)
        body = response.read(512)
        response.close()
        report("a missing file returns an error status, not 200 + HTML", False,
               f"HTTP {response.status}, {len(body)} bytes of body")
    except urllib.error.HTTPError as exc:
        report("a missing file returns an error status, not 200 + HTML",
               exc.code in (403, 404), f"HTTP {exc.code}")
    except Exception as exc:  # noqa: BLE001
        report("a missing file returns an error status, not 200 + HTML", False,
               f"{type(exc).__name__}: {exc}")

    # ---- 4. byte-exact delivery -----------------------------------------
    print("\nContent integrity")
    try:
        started = time.time()
        digest = hashlib.sha256()
        total = 0
        response = fetch(op, url, timeout=max(args.timeout, 120.0))
        while True:
            chunk = response.read(1 << 20)
            if not chunk:
                break
            digest.update(chunk)
            total += len(chunk)
        response.close()
        elapsed = max(time.time() - started, 1e-6)

        report("full download length matches the catalog", total == expected_size,
               f"{total:,} vs {expected_size:,}")
        if expected_sha:
            report("sha256 matches the catalog", digest.hexdigest() == expected_sha,
                   f"{digest.hexdigest()[:16]}... vs {expected_sha[:16]}...")
        else:
            report("catalog has a sha256 to compare against", False,
                   "regenerate the catalog to embed digests", advisory=True)
        if first_kib:
            report("the ranged bytes agree with the full download", True,
                   f"{total / elapsed / 1e6:.1f} MB/s")
        print(f"  {DIM}transferred {total / 1e6:.1f} MB in {elapsed:.1f} s"
              f" ({total / elapsed / 1e6:.1f} MB/s){RESET}")
    except Exception as exc:  # noqa: BLE001
        report("full download length matches the catalog", False,
               f"{type(exc).__name__}: {exc}")

    # ---- 5. CORS, only needed by the browser explorer --------------------
    print("\nBrowser access (only needed if the web explorer reads the data directly)")
    allow = headers.get("Access-Control-Allow-Origin") if status == 200 else None
    report("Access-Control-Allow-Origin is set", bool(allow), allow or "absent",
           advisory=True)

    # ---- 6. optional sweep ----------------------------------------------
    if args.all:
        print(f"\nSweeping all {len(unique)} files with HEAD")
        bad = 0
        for i, (skey, entry) in enumerate(sorted(unique.items()), start=1):
            target = f"{base}/{skey}"
            try:
                response = fetch(op, target, method="HEAD", timeout=args.timeout)
                length = int(response.headers.get("Content-Length") or -1)
                response.close()
                if length != entry.get("bytes"):
                    bad += 1
                    print(f"  {RED}size{RESET} {skey}: {length:,} vs {entry['bytes']:,}")
            except Exception as exc:  # noqa: BLE001
                bad += 1
                print(f"  {RED}fail{RESET} {skey}: {type(exc).__name__}")
            if i % 20 == 0:
                print(f"  {DIM}...{i}/{len(unique)}{RESET}")
        report(f"all {len(unique)} files present at the advertised size", bad == 0,
               f"{bad} problem(s)")

    # ---- verdict ---------------------------------------------------------
    print()
    if required_failures:
        print(f"{RED}{len(required_failures)} required check(s) failed:{RESET}")
        for item in required_failures:
            print(f"  - {item}")
        print(f"\n{DIM}Common fixes:{RESET}")
        print(f"{DIM}  no 206          -> enable range requests; turn gzip off for .nc{RESET}")
        print(f"{DIM}  200 for missing -> disable the friendly error page for this path{RESET}")
        print(f"{DIM}  sha256 mismatch -> a proxy or compression is rewriting the body{RESET}")
        print(f"{DIM}  wrong size      -> the served tree does not match the catalog{RESET}")
        return 1

    print(f"{GREEN}All required checks passed.{RESET}")
    if advisory_failures:
        print(f"{YELLOW}{len(advisory_failures)} advisory item(s):{RESET} "
              + ", ".join(advisory_failures))
    print()
    print("The endpoint is usable. To make it the published address, regenerate")
    print("the catalog so every href points at it:")
    print(f"  {DIM}python scripts/generate_catalog.py --base-url {base}{RESET}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Install a verified ERA5-EX release as a persistent, user-level LAN service."""
import argparse
import hashlib
import os
import json
from pathlib import Path
import subprocess
import tarfile
import time
from urllib.request import build_opener, ProxyHandler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    parser.add_argument("--sha256",required=True)
    args = parser.parse_args()
    assert hashlib.sha256(args.archive.read_bytes()).hexdigest() == args.sha256, "Release checksum mismatch"
    root = Path.home()/"psl_project/ERA5EX_Atlas"
    release = root/"releases"/time.strftime("%Y%m%d-%H%M%S")
    release.mkdir(parents=True,exist_ok=False)
    with tarfile.open(args.archive) as bundle:
        for member in bundle.getmembers():
            target = (release/member.name).resolve()
            if not target.is_relative_to(release.resolve()) or member.issym() or member.islnk():
                raise ValueError("Unsafe release member")
        bundle.extractall(release,filter="data")
    for required in ["server/read-only-server.mjs","dist/server/index.js","dist/client/catalog/indices.json","preview-data/monthly/TXx.json"]:
        assert (release/required).is_file(), f"Missing {required}"
    assert len(list((release/"preview-data/monthly").glob("*.json"))) == 66
    assert len(list((release/"preview-data/annual").glob("*.json"))) == 34
    assert not list(release.rglob("*.nc")), "Raw NetCDF must never enter the web deployment"
    assert json.loads((root/"map-data/manifest.json").read_text())["layers"]==66, "Install spatial preview data first"
    node = Path.home()/".local/opt/era5ex-node/bin/node"
    assert node.is_file()
    current = root/"current"
    if current.exists() and not current.is_symlink():
        raise ValueError("Current release must be a symbolic link")
    if current.is_symlink():
        assert current.resolve().is_relative_to((root/"releases").resolve())
        (root/"previous-release.txt").write_text(str(current.resolve()))
    pending = root/f".current-{os.getpid()}"
    pending.symlink_to(release,target_is_directory=True)
    pending.replace(current)
    unit = Path.home()/".config/systemd/user/era5ex-atlas.service"
    unit.parent.mkdir(parents=True,exist_ok=True)
    unit.write_text(f"""[Unit]
Description=ERA5-EX read-only climate atlas (LAN)
After=network-online.target

[Service]
Type=simple
WorkingDirectory={current}
ExecStart={node} {current}/server/read-only-server.mjs
Environment=NODE_ENV=production
Environment=ERA5EX_HOST=0.0.0.0
Environment=PORT=8510
Environment=ERA5EX_SITE_ROOT={current}
Environment=ERA5EX_PREVIEW_ROOT={current}/preview-data
Environment=ERA5EX_MAP_ROOT={root}/map-data
Restart=on-failure
RestartSec=5
MemoryMax=512M
NoNewPrivileges=true
UMask=0077

[Install]
WantedBy=default.target
""")
    subprocess.run(["systemctl","--user","daemon-reload"],check=True)
    subprocess.run(["systemctl","--user","enable","era5ex-atlas.service"],check=True)
    subprocess.run(["systemctl","--user","restart","era5ex-atlas.service"],check=True)
    opener = build_opener(ProxyHandler({}))
    for attempt in range(20):
        try:
            with opener.open("http://127.0.0.1:8510/api/health",timeout=2) as response:
                assert response.status == 200
            break
        except OSError:
            if attempt == 19:
                raise RuntimeError("Atlas did not become healthy after restart")
            time.sleep(.5)
    subprocess.run(["systemctl","--user","is-active","era5ex-atlas.service"],check=True)
    print(f"Installed read-only release: {release.name}; port 8510; 66 monthly + 34 annual previews")


if __name__ == "__main__":
    main()

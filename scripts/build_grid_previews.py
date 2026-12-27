"""Sample actual monthly/annual NetCDF at each 20-degree grid centre.

The small derived series support read-only web charts. They are point samples,
not cell means or a replacement for the full 0.1-degree source data.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
from pathlib import Path
import time

import netCDF4
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WORKSPACE = ROOT.parent
ANNUAL = WORKSPACE / "Analysis_revision_v1/outputs/ERA5-EX Dataset"
MONTHLY = WORKSPACE / "ERA5EX_monthly_preprint/data/merged"
OUTPUT = ROOT / "outputs/grid-previews"


def source_path(asset):
    folder = MONTHLY if asset["frequency"] == "monthly" else ANNUAL
    hits = list(folder.rglob(asset["filename"]))
    if len(hits) != 1:
        raise ValueError(f"Expected one source for {asset['id']}, found {len(hits)}")
    return hits[0]


def build(asset):
    started = time.monotonic()
    path = source_path(asset)
    destination = OUTPUT / asset["frequency"] / f"{asset['index_id']}.json"
    if destination.exists():
        old = json.loads(destination.read_text())
        if old.get("source_sha256") == asset.get("sha256"):
            return f"cached {asset['id']}"
    with netCDF4.Dataset(path) as ds:
        variable = ds.variables[asset["variable"]]
        latitude = np.array(ds.variables["latitude"][:])
        longitude = np.array(ds.variables["longitude"][:])
        normalized = (longitude + 180) % 360 - 180
        lat_indices = [int(np.argmin(abs(latitude - lat))) for lat in range(80, -81, -20)]
        lon_indices = [int(np.argmin(abs(normalized - lon))) for lon in range(-170, 171, 20)]
        lat_sorted, lon_sorted = sorted(lat_indices), sorted(lon_indices)
        # A single strided hyperslab lets HDF5 decompress each touched chunk once.
        lat_slice = slice(lat_sorted[0], lat_sorted[-1]+1, lat_sorted[1]-lat_sorted[0])
        lon_slice = slice(lon_sorted[0], lon_sorted[-1]+1, lon_sorted[1]-lon_sorted[0])
        lat_order = [lat_sorted.index(i) for i in lat_indices]
        lon_order = [lon_sorted.index(i) for i in lon_indices]
        length = variable.shape[0]
        sampled = np.empty((length, 9, 18), dtype=np.float32)
        for begin in range(0, length, 12):
            values = np.ma.filled(variable[begin:begin+12, lat_slice, lon_slice], np.nan)
            sampled[begin:begin+12] = values[:,lat_order,:][:,:,lon_order]
        if asset["frequency"] == "monthly":
            clock = ds.variables["time"]
            dates = netCDF4.num2date(clock[:], clock.units, getattr(clock,"calendar","standard"))
            labels = [f"{date.year:04d}-{date.month:02d}" for date in dates]
        else:
            labels = [str(int(year)) for year in ds.variables["year"][:]]
        cells = {}
        for v in range(9):
            for h in range(18):
                series = sampled[:,v,h]
                cells[f"h{h:02d}v{v:02d}"] = [round(float(x),4) if np.isfinite(x) else None for x in series]
        payload = {"index":asset["index_id"],"frequency":asset["frequency"],"units":getattr(variable,"units",""),"sampling":"nearest grid-centre point, not an area mean","source_sha256":asset.get("sha256"),"labels":labels,"cells":cells}
    destination.parent.mkdir(parents=True,exist_ok=True)
    temporary = destination.with_suffix(".json.part")
    temporary.write_text(json.dumps(payload,separators=(",",":"),allow_nan=False),encoding="utf-8")
    temporary.replace(destination)
    return f"built {asset['id']} · {len(labels)} steps · {time.monotonic()-started:.1f}s"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers",type=int,default=4)
    parser.add_argument("--index")
    args = parser.parse_args()
    assets = json.loads((ROOT/"public/catalog/files.json").read_text())["files"]
    assets = [asset for asset in assets if asset["status"]=="ready" and (not args.index or asset["index_id"]==args.index)]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        tasks = [pool.submit(build,asset) for asset in assets]
        for n,future in enumerate(as_completed(tasks),1):
            print(f"[{n}/{len(tasks)}] {future.result()}",flush=True)


if __name__ == "__main__":
    main()

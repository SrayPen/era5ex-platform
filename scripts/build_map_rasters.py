"""Create private 1-degree monthly display rasters, not downloadable source data.

Samples the nearest original 0.1-degree cell at 1-degree pixel centres. Values
are quantized into little-endian uint16 files; zero means missing. Only coloured
PNG images are served to the browser. Full-resolution point curves are separate.
"""
from concurrent.futures import ProcessPoolExecutor, as_completed
import argparse
import json
from pathlib import Path
import time

import netCDF4
import numpy as np

from build_grid_previews import ROOT, source_path

OUTPUT = ROOT / "outputs/map-rasters"
HEIGHT, WIDTH, MONTHS = 180, 360, 912
SHAPE = (MONTHS, HEIGHT, WIDTH)
EXPECTED_BYTES = MONTHS * HEIGHT * WIDTH * 2


def build(asset, definition):
    started = time.monotonic()
    identifier = asset["index_id"]
    target = OUTPUT / f"{identifier}.bin"
    header = OUTPUT / f"{identifier}.json"
    if header.exists() and target.exists() and target.stat().st_size == EXPECTED_BYTES:
        old = json.loads(header.read_text(encoding="utf-8"))
        if old.get("source_sha256") == asset["sha256"] and old.get("schema_version") == 1:
            return f"cached {identifier}"
    units = definition["units"]
    offset = -100.0 if units == "degC" else 0.0
    scale = 0.01 if units == "degC" else (0.25 if units == "mm" else (0.05 if units in {"mm/day", "mm day-1"} else 0.005))
    ocean_reference = None
    if definition["family"] == "compound" and definition.get("metric") in {"days", "count"}:
        ocean_reference = np.memmap(OUTPUT/"TXx.bin", mode="r", dtype="<u2", shape=SHAPE)
    histogram = np.zeros(65536, dtype=np.int64)
    partial = target.with_suffix(".bin.part")
    with netCDF4.Dataset(source_path(asset)) as ds, partial.open("wb") as output:
        variable = ds.variables[asset["variable"]]
        assert variable.dimensions == ("time", "latitude", "longitude"), variable.dimensions
        lat = np.asarray(ds.variables["latitude"][:])
        lon = (np.asarray(ds.variables["longitude"][:])+180)%360-180
        lat_indices = [int(np.argmin(abs(lat-y))) for y in np.arange(89.5,-90,-1)]
        lon_indices = [int(np.argmin(abs(lon-x))) for x in np.arange(-179.5,180,1)]
        lat_sorted, lon_sorted = sorted(lat_indices), sorted(lon_indices)
        assert np.all(np.diff(lat_sorted)==10) and np.all(np.diff(lon_sorted)==10)
        lat_order = [lat_sorted.index(i) for i in lat_indices]
        lon_order = [lon_sorted.index(i) for i in lon_indices]
        lat_slice = slice(lat_sorted[0], lat_sorted[-1]+1, 10)
        lon_slice = slice(lon_sorted[0], lon_sorted[-1]+1, 10)
        clock = ds.variables["time"]
        dates = netCDF4.num2date(clock[:],clock.units,getattr(clock,"calendar","standard"))
        labels = [f"{d.year:04d}-{d.month:02d}" for d in dates]
        assert labels == [f"{y:04d}-{m:02d}" for y in range(1950,2026) for m in range(1,13)]
        for begin in range(0, MONTHS, 12):
            block = np.ma.filled(variable[begin:begin+12,lat_slice,lon_slice], np.nan)
            block = block[:,lat_order,:][:,:,lon_order]
            valid = np.isfinite(block)
            if ocean_reference is not None:
                valid &= ocean_reference[begin:begin+12] != 0
            encoded = np.zeros(block.shape,dtype="<u2")
            codes = np.rint((block[valid]-offset)/scale).astype(np.int64)+1
            if codes.size:
                assert codes.min() >= 1 and codes.max() <= 65535, f"Quantization overflow: {identifier}"
                encoded[valid] = codes.astype("<u2")
                histogram += np.bincount(codes,minlength=65536)
            output.write(encoded.tobytes())
    assert partial.stat().st_size == EXPECTED_BYTES
    partial.replace(target)
    count = int(histogram.sum())
    assert count > 0, identifier
    cumulative = np.cumsum(histogram)
    low = int(np.searchsorted(cumulative, count*.02))
    high = int(np.searchsorted(cumulative, count*.98))
    minimum = round(offset+(low-1)*scale,4)
    maximum = round(offset+(high-1)*scale,4)
    if maximum <= minimum:
        maximum = minimum+1
    nonzero = np.flatnonzero(histogram)
    metadata = {
        "schema_version":1,"id":identifier,"title":definition["title"],"family":definition["family"],
        "theme":definition["theme"],"units":units,"width":WIDTH,"height":HEIGHT,"resolution_degrees":1,
        "first_month":labels[0],"last_month":labels[-1],"months":MONTHS,"scale":scale,"offset":offset,
        "minimum":minimum,"maximum":maximum,"colour_scale":"fixed 2nd–98th percentile across all months",
        "data_minimum":round(offset+(int(nonzero[0])-1)*scale,4),
        "data_maximum":round(offset+(int(nonzero[-1])-1)*scale,4),
        "sampling":"nearest original 0.1-degree cell at each 1-degree pixel centre",
        "source_sha256":asset["sha256"],"paper_doi":"10.1038/s41597-026-08312-x",
    }
    header.write_text(json.dumps(metadata,indent=2),encoding="utf-8")
    return f"built {identifier}: {MONTHS} monthly rasters in {time.monotonic()-started:.1f}s"


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers",type=int,default=8)
    args=parser.parse_args()
    OUTPUT.mkdir(parents=True,exist_ok=True)
    definitions={row["id"]:row for row in json.loads((ROOT/"public/catalog/indices.json").read_text(encoding="utf-8"))["indices"]}
    assets=[row for row in json.loads((ROOT/"public/catalog/files.json").read_text(encoding="utf-8"))["files"] if row["frequency"]=="monthly" and row["status"]=="ready"]
    reference=next(row for row in assets if row["index_id"]=="TXx")
    print(f"[1/{len(assets)}] {build(reference,definitions['TXx'])}",flush=True)
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        tasks=[pool.submit(build,row,definitions[row["index_id"]]) for row in assets if row["index_id"]!="TXx"]
        for n,future in enumerate(as_completed(tasks),2):
            print(f"[{n}/{len(assets)}] {future.result()}",flush=True)
    manifest={"schema_version":1,"resolution_degrees":1,"layers":len(assets),"months":MONTHS,"source_resolution_degrees":.1,"ids":[row["index_id"] for row in assets]}
    (OUTPUT/"manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf-8")
    print("All 66 monthly layers ready",flush=True)


if __name__=="__main__":
    main()

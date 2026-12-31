# era5ex

`era5ex` is the Python client for the monthly and yearly ERA5-EX global
extreme-index dataset. It provides one workflow for discovering indices,
estimating a request, downloading versioned NetCDF assets, and opening them
with xarray.

The client is catalog-driven. It does not hard-code filenames, years, or the
availability differences between monthly and yearly products.

## Install

```bash
python -m pip install "era5ex[xarray] @ git+https://github.com/SrayPen/era5ex.git"
```

The `xarray` extra is needed for `Client.open()`, `Client.point()`, and
`to_annual()`.

For development, from a clone of the repository:

```bash
python -m pip install -e ".[test,xarray]"
pytest
```

Python 3.10 or newer is required. Discovery, planning, downloading, and the
CLI otherwise use only the Python standard library.

## Data

The package reads the file list (`catalog/`) from this repository. The NetCDF
files are not downloaded automatically. Download them first:

- monthly dataset: Science Data Bank, https://doi.org/10.57760/sciencedb.01h3n
- annual dataset: Figshare, https://doi.org/10.6084/m9.figshare.31812172

Put the files in one folder and pass it as `local_root`. Please cite the dataset
that you use. The data are licensed CC BY 4.0 and the code is licensed MIT.

## Example

Annual TX90p of 2022, in %, for the grid cell nearest to Changsha, China, from
`TX90p_monthly.nc` in the folder `ERA5-EX_Monthly`:

```python
from era5ex import Client, to_annual

client = Client(local_root="ERA5-EX_Monthly")
plan = client.plan_download(index="TX90p", frequency="monthly")
print(plan.file_count, plan.total_bytes)            # 1 1188858700
tx90p = client.point(112.98, 28.19, plan=plan)["TX90p"]
annual = to_annual(tx90p)
print(round(annual.sel(year=2022).item(), 1))       # 23.8
```

## Selecting data

```python
from era5ex import Client

client = Client(release="era5-ex-monthly-v1", local_root="ERA5-EX_Monthly")

for item in client.list_indices(frequency="monthly", family="single"):
    print(item.id, item.label, item.metrics)

plan = client.plan_download(
    indices=["TXx", "RX1day"],
    frequency="monthly",
    time=("2001-01", "2020-12"),
    bbox=(100, 20, 125, 45),
)

print(plan.file_count, plan.total_bytes, plan.urls)
ds = client.open(plan)  # opens the local files, returns xarray.Dataset
series = client.point(
    116.4,
    39.9,
    indices="TXx",
    frequency="monthly",
    time="2001-01:2020-12",
)
```

`plan.total_bytes` is `None` if any matching manifest row lacks a size;
`plan.known_bytes` always gives the sum of the known sizes. Record objects
support both attributes (`item.id`) and mapping access (`item["id"]`) and have
`to_dict()` methods.

Ready manifest rows remain in a plan before public hosting is enabled. Such a
file has `asset.remote_available == False`; it contributes to `file_count` and
the byte estimate but not to `plan.urls` or `plan.remote_file_count`. This makes
the same catalog useful for release staging and for the public client.

`Client.open()` always calls xarray with `decode_timedelta=False`. Pass other
xarray options through `xarray_kwargs`, for example:

```python
ds = client.open(plan, xarray_kwargs={"chunks": {"time": 12}})
```

Use `download=False` to pass catalog URLs straight to xarray when the selected
backend supports remote reads.

For an unpublished or locally mirrored release, point the client at the root
containing each manifest `storage_key` (or the advertised basename):

```python
client = Client(catalog_url="./catalog/", local_root="D:/era5-ex-release")
ds = client.open(plan)  # opens matching local files directly; it does not copy them

# The per-call form overrides Client.local_root:
ds = client.open(plan, local_root="D:/another-release")
client.download(plan, "./data", local_root="D:/another-release")
```

With neither a matching local file nor a public `href`, `download()` and
`open()` fail with a message explaining that the asset has not been published.

## Selection model

`list_indices()` accepts `release`, `frequency`, `family`, `theme`, and
`metric`. `plan_download()` additionally accepts:

- `indices="TXx"` or a list of index IDs;
- `time="2001"`, `time="2001-01"`, `time="2001:2020"`, a two-item tuple,
  or separate `start` and `end`;
- `bbox=(west, south, east, north)`;
- `tile="h14v03"`, a list of IDs, a geographic alias such as `N10E100`, or a
  `(longitude, latitude)` point.

Both `frequency="annual"` (the catalog term) and `frequency="yearly"` are
accepted. Compound event groups are shorthand selectors, so
`indices="dry_hot", metric="days"` resolves the `dry_hot.days` logical layer.
Metric aliases such as `duration-max`, `duration-min`, and `duration-mean` map
to the catalog's `dur_max`, `dur_min`, and `dur_avg` names.

Longitude inputs may use either -180..180 or 0..360. Bounding boxes that cross
the antimeridian are supported.

The canonical 20-degree grid contains 18 columns west-to-east and 9 rows
north-to-south. `h00v00` covers 180°W–160°W and 70°N–90°N. Utilities are also
available directly:

```python
from era5ex import tile_for_point, tiles_for_bbox

tile_for_point(105, 25).id             # h14v03
tiles_for_bbox((350, -10, 10, 10))     # accepts the 0..360 convention
```

## Downloads and cache

If no destination is given, files go to the platform cache directory. Override
it with `Client(cache_dir=...)` or `ERA5EX_CACHE_DIR`.

- writes are atomic via `filename.part`;
- partial HTTP downloads use a `Range` request when `resume=True`;
- transient failures are retried with bounded backoff;
- manifest byte sizes and SHA-256 values are verified when present;
- valid existing files are cache hits;
- existing invalid files raise an error unless `overwrite=True`.

`cache=False` requires an explicit destination. No file is overwritten by
default.

## CLI

```bash
era5ex indices --frequency monthly --family compound
era5ex plan TXx RX1day --frequency monthly --time 2001:2020 \
  --bbox 100 20 125 45
era5ex download TXx --frequency yearly --time 1981:2020 --output ./data
era5ex --local-root /data/era5-ex-release download TXx --frequency monthly
era5ex tile --point 105 25
```

Add `--json` to `indices`, `plan`, `download`, or `tile` for machine-readable
output. Global options such as `--catalog`, `--release`, and `--cache-dir` go
before the subcommand.

## Catalog configuration

Set the catalog per client:

```python
client = Client(catalog_url="https://example.org/era5ex/catalog.json")
client = Client(catalog_url="https://example.org/era5ex/catalog/")  # split documents
client = Client(catalog_url="./catalog.json")
client = Client(catalog_url="./catalog/")
client = Client(catalog_url={"indices": [...], "files": [...]})
```

Or set `ERA5EX_CATALOG_URL`. Catalog loading is lazy, so creating `Client()`
does not make a network request.

The preferred public shape is:

```json
{
  "schema_version": "1.0",
  "default_collection": "era5-ex-monthly-v1",
  "collections": [
    {"id": "era5-ex-monthly-v1", "frequency": "monthly"}
  ],
  "indices": [
    {
      "id": "TXx",
      "family": "single",
      "theme": "temperature",
      "frequencies": ["monthly", "yearly"],
      "metrics": ["value"],
      "unit": "degC"
    }
  ],
  "files": [
    {
      "layer_id": "TXx",
      "collection_id": "era5-ex-monthly-v1",
      "frequency": "monthly",
      "metric": "value",
      "tile_id": "h14v03",
      "start": "1950-01",
      "end": "1959-12",
      "basename": "TXx_h14v03_1950-1959.nc",
      "bytes": 123456,
      "sha256": "...",
      "href": "data/TXx_h14v03_1950-1959.nc",
      "status": "available"
    }
  ]
}
```

For migration tolerance, the parser also understands `releases`, nested
`files`/`assets`, `manifest.files`, linked JSON/CSV manifests, common field
aliases, and basic STAC FeatureCollections. Rows marked missing, unavailable,
pending, failed, error, or partial are ignored.

# ERA5—EX platform

## Current LAN atlas

The read-only globe and unified workspace are deployed on the `sernia` laptop:
`http://192.168.11.95:8510` (LAN access only).

The globe marks all 162 planning-grid centres. Charts include 66 monthly and 34
annual layers for 1950–2025, sampled from the real NetCDF at each grid centre.
They are point samples, not area means. Raw files, downloads and exports are
blocked by the server. Contact: pengshilei@isa.ac.cn.

The globe now supports monthly spatial overlays, index/month selection, and
linked 12-month or full-record point curves. Display rasters sample the original
0.1° cells on a 1° grid and use a fixed colour scale across months. The paper is
cited throughout the atlas: https://doi.org/10.1038/s41597-026-08312-x.

Operational details are in `maintenance-guide/05_内网只读部署.md`.

An Environment90m-inspired catalogue, spatial planner, and Python client for
the ERA5—EX annual and monthly extreme-climate datasets.

The portal and client share one generated manifest. The current release
inventory contains:

- 66 logical layers: 26 single indices and 8 compound events × 5 measures;
- 34 annual and 66 monthly NetCDF source assets;
- 1950–2025 coverage on a global 0.1° grid;
- 61,941,068,178 bytes (57.69 GiB) of validated source data;
- a canonical 18 × 9, 20° planning grid (`h00v00` … `h17v08`);
- two interrupted `.partial` files explicitly excluded from publication.

The public catalogue is functional. The full NetCDF payload is not copied into
this web project: `href` remains null until a durable object-store destination
is connected.

## Structure

```text
app/                  vinext/Next portal, methods, and docs
catalog/              index definitions and registry generator inputs
public/catalog/       browser- and client-readable JSON catalog
python/               installable Python client and CLI
scripts/              catalog generation and validation
tests/                rendered portal and catalog contract tests
```

## Run the portal

Requires Node.js 22.13 or later.

```bash
npm install
npm run dev
```

Production verification:

```bash
npm run lint
npm test
```

## Regenerate the catalog

The generator inventories the real release files from the parent workspace.

```bash
python scripts/generate_catalog.py
python scripts/check_catalog.py
```

Generated public files:

- `public/catalog/indices.json` — definitions, units, frequency availability,
  recombination rules, and caveats;
- `public/catalog/collections.json` — annual/monthly collection summaries and
  the 20° grid contract;
- `public/catalog/files.json` — physical assets, sizes, storage keys, and
  publication state;
- `public/catalog/availability.json` — explicit 66-row annual/monthly matrix.

## Python client

```bash
python -m pip install -e "python[xarray]"
```

```python
from era5ex import Client

client = Client(catalog_url="./public/catalog")
client.list_indices(frequency="monthly", family="compound")

plan = client.plan_download(
    indices=["dry_hot.days"],
    frequency="monthly",
    bbox=[100, 10, 120, 50],
    start="1991-01",
    end="2020-12",
)
print(plan.file_count, plan.total_bytes, plan.remote_file_count)
```

See `python/README.md` and the portal `/docs` route for the full API and CLI.

## Publication boundary

Before switching remote downloads on:

1. Upload only the 100 `ready` assets under an immutable release prefix.
2. Add SHA-256 values and public HTTPS URLs to the generated file records.
3. Set `published: true` only after remote readback/checksum verification.
4. Regenerate the catalogue and rerun both Python and portal tests.

The dataset record is [ERA5—EX Dataset v1.0, Figshare version
3](https://doi.org/10.6084/m9.figshare.31812172.v3), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Modification and maintenance

The dedicated Chinese operation guide and helper scripts are in
[`maintenance-guide/`](maintenance-guide/README.md).

# ERA5-EX catalog source

The public catalog is generated, not hand-edited. Scientific membership,
frequency availability, recombination rules, event names, and periods are read
from `ERA5EX_monthly_preprint/code/config.py`; labels and prose definitions live in
`catalog/metadata.py`; real merged NetCDF names and byte sizes are discovered
from the annual and monthly output directories.

From `era5ex-platform` run:

```powershell
python scripts/generate_catalog.py
python scripts/check_catalog.py
```

All paths written to `public/catalog` are publication-relative storage keys.
Local source paths are deliberately never serialized. A file with a `.partial`
suffix is recorded under `excluded_files` but is never a downloadable asset.

The 20-degree tile matrix is a delivery contract only. Its status remains
`schema_defined_assets_not_generated` until a separate tiling workflow creates
and publishes the 162 tiles per layer.


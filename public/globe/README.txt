Land mask: Natural Earth 1:110m admin-0 country boundaries, public domain.
Source: the existing ne_110m_admin_0_countries.shp in this research workspace.
Rebuild: python scripts/generate_globe_mask.py
Map credit: https://www.naturalearthdata.com/about/terms-of-use/

The base terrain and moving ocean lines are navigation styling. The active
monthly overlay represents real ERA5-EX index values; its resolution and colour
scale are stated in the interface.
All 162 entry points are the centres of the real 20-degree planning cells in
public/catalog/collections.json. These cells are not observation stations or
pre-generated tiled data products.

The monthly overlay now shows real ERA5-EX values sampled at 1-degree pixel
centres from the original 0.1-degree cells. Coloured PNGs come from /api/map.
The decorative terrain remains only when a data layer is not loaded.
Paper: https://doi.org/10.1038/s41597-026-08312-x

"""Build the globe's small, local geographic mask from Natural Earth boundaries.

No runtime mapping service or climate observations are used for this illustration.
Requires pyshp and Pillow; the source is the existing public-domain 1:110m map.
"""
from pathlib import Path

import shapefile
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / "Analysis_revision_v1/config_data/World_SHP/ne_110m_admin_0_countries.shp"
OUTPUT = ROOT / "public/globe/land-mask.png"


def main():
    image = Image.new("RGB", (2048, 1024), "black")
    draw = ImageDraw.Draw(image)
    for shape in shapefile.Reader(str(SOURCE)).shapes():
        geometry = shape.__geo_interface__
        polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        for polygon in polygons:
            for number, ring in enumerate(polygon):
                points = [((lon + 180) / 360 * 2048, (90 - lat) / 180 * 1024) for lon, lat in ring]
                draw.polygon(points, fill="white" if number == 0 else "black")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    image.save(OUTPUT, optimize=True)
    print(f"Natural Earth globe mask: {OUTPUT.name} ({OUTPUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()

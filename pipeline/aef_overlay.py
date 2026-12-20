"""Overlay for the 3D city: where the land surface changed strongly between 2017 and 2025 (AlphaEarth embeddings)
and buildings stand today (OSM), inside the Yangihayot and Sergeli boundaries. Mostly new residential quarters.
Input: pipeline/out/aef_change/aef_change_2017_2025.tif (1 - cosine similarity, EPSG:32642, 20 m; aef_change_clip.py).
Output: app/data/city/aef_change.png (RGBA) and app/data/city/aef_change.json (corners for a MapLibre image source, stats).
Usage: python -I aef_overlay.py <aef_change.tif> <app/data/city>"""
import json, os, sys
import numpy as np, rasterio
from rasterio.features import rasterize
from pyproj import Transformer
from shapely.geometry import shape, mapping
from shapely.ops import transform as shp_transform
from PIL import Image, ImageFilter

tif, city = sys.argv[1], sys.argv[2]
AREAS = ['yangihayot', 'sergeli']
THRESH = 0.25          # 1 - cosine similarity; citywide median 0.09, p90 0.31
COLOR = (217, 71, 43)  # accent vermilion

with rasterio.open(tif) as src:
    v = src.read(1).astype('float32'); T = src.transform; crs = src.crs; H, W = v.shape
fwd = Transformer.from_crs('EPSG:4326', crs, always_xy=True).transform
inv = Transformer.from_crs(crs, 'EPSG:4326', always_xy=True).transform

def geoms(path):
    fc = json.load(open(path, encoding='utf-8'))
    for f in fc['features']:
        if f.get('geometry'): yield shp_transform(fwd, shape(f['geometry']))

px_m2 = abs(T.a * T.e)
alpha = np.zeros((H, W), 'float32'); stats = {}
for a in AREAS:
    dmask = rasterize(((mapping(g), 1) for g in geoms(os.path.join(city, f'{a}_boundary.geojson'))), out_shape=(H, W), transform=T, dtype='uint8') > 0
    bld = rasterize(((mapping(g), 1) for g in geoms(os.path.join(city, f'{a}_buildings.geojson'))), out_shape=(H, W), transform=T, dtype='uint8', all_touched=True)
    built = np.array(Image.fromarray(bld * 255).filter(ImageFilter.MaxFilter(3))) > 0   # +20 m around footprints
    ok = dmask & np.isfinite(v)
    changed = ok & (v >= THRESH)
    new_built = changed & built
    stats[a] = {
        'district_ha': round(ok.sum() * px_m2 / 1e4), 'built_ha': round((ok & built).sum() * px_m2 / 1e4),
        'changed_ha': round(changed.sum() * px_m2 / 1e4), 'changed_built_ha': round(new_built.sum() * px_m2 / 1e4),
        'share_of_built_pct': round(100 * new_built.sum() / max(1, (ok & built).sum()), 1),
    }
    inten = np.clip((v - THRESH) / (0.6 - THRESH), 0, 1)
    alpha = np.where(new_built, np.maximum(alpha, 0.45 + 0.5 * inten), alpha)
    # changes without buildings (fields, cleared land) are left out: on the map they read as noise

rgba = np.zeros((H, W, 4), 'uint8'); rgba[..., 0], rgba[..., 1], rgba[..., 2] = COLOR
rgba[..., 3] = np.nan_to_num(alpha * 255).astype('uint8')
Image.fromarray(rgba, 'RGBA').save(os.path.join(city, 'aef_change.png'), optimize=True)
xy = lambda c, r: [round(x, 6) for x in inv(*(T * (c, r)))]
meta = {'corners': [xy(0, 0), xy(W, 0), xy(W, H), xy(0, H)], 'threshold': THRESH, 'pixel_m': abs(T.a), 'stats': stats,
        'source': 'AlphaEarth Foundations Satellite Embedding V1, 2017 vs 2025 (Google, Google DeepMind; CC BY 4.0), via Source Cooperative tge-labs/aef; buildings © OpenStreetMap contributors'}
json.dump(meta, open(os.path.join(city, 'aef_change.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(meta, ensure_ascii=False, indent=1))

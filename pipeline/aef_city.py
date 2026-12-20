"""Read the AlphaEarth Foundations annual embedding (AEF v1, Source Cooperative mirror, CC BY 4.0, anonymous HTTPS)
for the whole of Tashkent and keep it as a plain array: 64 bands, int8, north-up, EPSG:32642.

The COG is read by HTTP range requests in strips, so progress is visible and a broken connection loses one strip only.
Raw AEF COGs are stored bottom-up (positive y pixel size): rows are flipped here.

Usage: python -I -X utf8 -u aef_city.py <year> <url of the .tiff> <out_dir> [res_m: 10, 20, 40 or 80]
Output: <out_dir>/emb_<year>.npy (int8, 64 x H x W, -128 = no data), <out_dir>/emb_<year>.json (grid)
"""
import json, os, sys, time
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('GDAL_VRT_ENABLE_PYTHON', 'NO')
os.environ.setdefault('GDAL_HTTP_MERGE_CONSECUTIVE_RANGES', 'YES')
os.environ.setdefault('GDAL_HTTP_MULTIPLEX', 'YES')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4')
os.environ.setdefault('GDAL_HTTP_RETRY_DELAY', '2')
os.environ.setdefault('GDAL_HTTP_TIMEOUT', '120')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tiff')
os.environ.setdefault('GDAL_CACHEMAX', '768')
import numpy as np, rasterio
from rasterio.windows import Window
from rasterio.enums import Resampling
from pyproj import Transformer

year, url, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
res = float(sys.argv[4]) if len(sys.argv) > 4 else 20.0
BBOX = (69.115, 41.158, 69.485, 41.428)   # the city with a margin of a few hundred metres
STRIP = 256                               # native rows per request group

tr = Transformer.from_crs(4326, 32642, always_xy=True)
xs, ys = zip(*[tr.transform(a, b) for a in (BBOX[0], BBOX[2]) for b in (BBOX[1], BBOX[3])])
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
t0 = time.time()
# 20, 40, 80 m are the overviews stored in the file: opening the overview itself makes sure only its blocks are fetched
LEVEL = {10.0: None, 20.0: 0, 40.0: 1, 80.0: 2}[res]
with rasterio.open('/vsicurl/' + url, **({} if LEVEL is None else {'overview_level': LEVEL})) as ds:
    T = ds.transform
    print('opened in', round(time.time() - t0, 1), 's: size', ds.width, ds.height, 'bands', ds.count, ds.dtypes[0], 'block', ds.block_shapes[0],
          'transform', tuple(round(v, 2) for v in T)[:6], flush=True)
    assert T.e > 0, 'expected a bottom-up AEF COG'
    c0 = max(0, int((x0 - T.c) / T.a)); c1 = min(ds.width, int(np.ceil((x1 - T.c) / T.a)))
    r0 = max(0, int((y0 - T.f) / T.e)); r1 = min(ds.height, int(np.ceil((y1 - T.f) / T.e)))
    f = int(round(res / T.a))
    c1 -= (c1 - c0) % f; r1 -= (r1 - r0) % f
    cover = ((c1 - c0) * T.a) * ((r1 - r0) * T.e) / ((x1 - x0) * (y1 - y0))
    print('window cols', c0, c1, 'rows', r0, r1, f'= {100 * cover:.0f}% of the city box, step {f} px', flush=True)
    W, H = (c1 - c0) // f, (r1 - r0) // f
    out = np.full((ds.count, H, W), -128, 'int8')
    for a in range(r0, r1, STRIP):
        b = min(a + STRIP, r1); t = time.time()
        h = (b - a) // f
        part = ds.read(window=Window(c0, a, c1 - c0, b - a), out_shape=(ds.count, h, W), resampling=Resampling.nearest)
        i = (a - r0) // f
        out[:, i:i + h, :] = part
        print(f'rows {a}-{b} of {r1}: {time.time() - t:.0f} s, total {time.time() - t0:.0f} s', flush=True)
out = out[:, ::-1, :]                      # north-up
os.makedirs(out_dir, exist_ok=True)
np.save(os.path.join(out_dir, f'emb_{year}.npy'), out)
grid = {'year': int(year), 'crs': 'EPSG:32642', 'res_m': res, 'west': T.c + c0 * T.a, 'north': T.f + r1 * T.e, 'width': W, 'height': H, 'url': url,
        'source': 'AlphaEarth Foundations Satellite Embedding V1 (annual), Google and Google DeepMind, CC BY 4.0, via Source Cooperative tge-labs/aef'}
json.dump(grid, open(os.path.join(out_dir, f'emb_{year}.json'), 'w', encoding='utf-8'), indent=1)
print('saved', out.shape, 'nodata share', round(float((out[0] == -128).mean()), 3), 'in', round(time.time() - t0), 's', flush=True)

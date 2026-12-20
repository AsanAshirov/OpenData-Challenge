"""Read a small window of AlphaEarth Foundations annual embeddings (AEF v1, Source Cooperative mirror,
CC-BY 4.0, anonymous HTTPS) for two years and compute a per-pixel change score.
Raw AEF COGs are stored bottom-up (positive y pixel size): rows are flipped here to north-up.

Usage: python -I aef_change_clip.py <out_dir> <url_year_a> <url_year_b> <lon_min> <lat_min> <lon_max> <lat_max> [res_m]
Outputs in out_dir: aef_change_<a>_<b>.tif (float32, 1 - cosine similarity, EPSG:32642),
                    aef_change_<a>_<b>.png (quick-look), aef_pca_rgb_<year>.png (3-band PCA preview)
"""
import os, sys, time
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_VRT_ENABLE_PYTHON", "NO")
import numpy as np, rasterio
from rasterio.windows import Window
from rasterio.transform import Affine
from pyproj import Transformer
from PIL import Image

out_dir, url_a, url_b = sys.argv[1], sys.argv[2], sys.argv[3]
lon0, lat0, lon1, lat1 = map(float, sys.argv[4:8])
res = float(sys.argv[8]) if len(sys.argv) > 8 else 20.0
tr = Transformer.from_crs(4326, 32642, always_xy=True)
xs, ys = zip(*[tr.transform(a, b) for a in (lon0, lon1) for b in (lat0, lat1)])
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)

def read(url):
    t = time.time()
    with rasterio.open("/vsicurl/" + url) as ds:
        T = ds.transform  # bottom-up: T.e > 0, T.f = south edge
        assert T.e > 0, "expected bottom-up AEF COG"
        c0 = int((x0 - T.c) / T.a); c1 = int(np.ceil((x1 - T.c) / T.a))
        r0 = int((y0 - T.f) / T.e); r1 = int(np.ceil((y1 - T.f) / T.e))
        w = Window(c0, r0, c1 - c0, r1 - r0)
        f = res / T.a
        shape = (ds.count, int(round((r1 - r0) / f)), int(round((c1 - c0) / f)))
        arr = ds.read(window=w, out_shape=shape, resampling=rasterio.enums.Resampling.nearest)
    arr = arr[:, ::-1, :]  # flip to north-up
    gt = Affine(res, 0, T.c + c0 * T.a, 0, -res, T.f + r1 * T.e)
    print("read", url.rsplit("/", 3)[-3], arr.shape, round(time.time() - t, 1), "s", flush=True)
    return arr, gt

def deq(a):
    a = a.astype(np.float32); m = a == -128
    v = ((a / 127.5) ** 2) * np.sign(a); v[m] = np.nan
    return v

A, gt = read(url_a); B, _ = read(url_b)
ya = url_a.split("/annual/")[1][:4]; yb = url_b.split("/annual/")[1][:4]
a, b = deq(A), deq(B)
cos = np.nansum(a * b, 0) / (np.sqrt(np.nansum(a * a, 0)) * np.sqrt(np.nansum(b * b, 0)) + 1e-9)
chg = (1 - cos).astype(np.float32)
chg[np.isnan(a).all(0) | np.isnan(b).all(0)] = np.nan
os.makedirs(out_dir, exist_ok=True)
prof = dict(driver="GTiff", width=chg.shape[1], height=chg.shape[0], count=1, dtype="float32",
            crs="EPSG:32642", transform=gt, nodata=np.nan, compress="deflate")
with rasterio.open(os.path.join(out_dir, f"aef_change_{ya}_{yb}.tif"), "w", **prof) as o:
    o.write(chg, 1)
v = np.nan_to_num(chg, nan=0); hi = np.nanpercentile(chg, 99)
g = (np.clip(v / hi, 0, 1) * 255).astype(np.uint8)
rgb = np.stack([g, (g * 0.35).astype(np.uint8), (255 - g) // 4], -1)
Image.fromarray(rgb).save(os.path.join(out_dir, f"aef_change_{ya}_{yb}.png"))
for yr, x in ((ya, a), (yb, b)):
    flat = np.nan_to_num(x.reshape(64, -1).T)
    mu = flat.mean(0); U, S, Vt = np.linalg.svd(flat[::37] - mu, full_matrices=False)
    p = (flat - mu) @ Vt[:3].T
    lo, hi2 = np.percentile(p, 2, 0), np.percentile(p, 98, 0)
    p = np.clip((p - lo) / (hi2 - lo), 0, 1).reshape(x.shape[1], x.shape[2], 3)
    Image.fromarray((p * 255).astype(np.uint8)).save(os.path.join(out_dir, f"aef_pca_rgb_{yr}.png"))
print("change stats: p50 %.3f p90 %.3f p99 %.3f" % tuple(np.nanpercentile(chg, [50, 90, 99])))
print("bounds UTM42N:", gt.c, gt.f - res * chg.shape[0], gt.c + res * chg.shape[1], gt.f)

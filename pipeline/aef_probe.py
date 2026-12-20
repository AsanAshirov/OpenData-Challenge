"""Probe an AlphaEarth (AEF v1) COG on Source Cooperative over HTTPS without credentials.
Usage: python -I aef_probe.py <https url of .tiff>"""
import sys, time, os
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_VRT_ENABLE_PYTHON", "NO")
import rasterio
url = sys.argv[1]
t = time.time()
with rasterio.open("/vsicurl/" + url) as ds:
    print("size", ds.width, ds.height, "bands", ds.count, "dtype", ds.dtypes[0])
    print("crs", ds.crs, "transform", ds.transform)
    print("overviews", ds.overviews(1), "block", ds.block_shapes[0], "interleave", ds.interleaving)
print("open sec", round(time.time() - t, 1))

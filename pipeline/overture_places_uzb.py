"""Extract Overture Maps places inside Uzbekistan's bbox (anonymous S3, pyarrow predicate pushdown on bbox).
Keeps all places but writes a CSV of education/health/childcare ones and a category count table.
Usage: python -I overture_places_uzb.py <release e.g. 2026-12-16.0> <out_dir>"""
import sys, time, csv, os
from collections import Counter
import pyarrow.dataset as ds, pyarrow.fs as pfs, pyarrow.compute as pc
sys.stdout.reconfigure(encoding="utf-8")
rel, out = sys.argv[1], sys.argv[2]
fs = pfs.S3FileSystem(anonymous=True, region="us-west-2")
d = ds.dataset(f"overturemaps-us-west-2/release/{rel}/theme=places/type=place", filesystem=fs, format="parquet")
W, S, E, N = 55.9, 37.1, 73.2, 45.6
f = (pc.field("bbox", "xmin") >= W) & (pc.field("bbox", "xmax") <= E) & (pc.field("bbox", "ymin") >= S) & (pc.field("bbox", "ymax") <= N)
t0 = time.time()
cols = {"id": pc.field("id"), "name": pc.field("names", "primary"), "cat": pc.field("taxonomy", "primary"), "basic": pc.field("basic_category"),
        "conf": pc.field("confidence"), "x": pc.field("bbox", "xmin"), "y": pc.field("bbox", "ymin"),
        "country": pc.field("addresses")}
tab = d.to_table(filter=f, columns={k: v for k, v in cols.items() if k != "country"})
print("rows in bbox", tab.num_rows, "sec", round(time.time() - t0, 1), flush=True)
rows = tab.to_pylist()
cc = Counter(r["cat"] for r in rows)
keys = ("school", "kindergarten", "preschool", "child_care", "day_care", "education", "college", "hospital",
        "clinic", "doctor", "medical", "health", "pharmacy", "dentist", "polyclinic", "maternity")
os.makedirs(out, exist_ok=True)
with open(os.path.join(out, f"overture_places_{rel}_uzb_bbox_social.csv"), "w", newline="", encoding="utf-8") as fo:
    w = csv.writer(fo); w.writerow(["id", "name", "category", "basic_category", "confidence", "lon", "lat"])
    n = 0
    for r in rows:
        if any(k in ((r["cat"] or "") + " " + (r["basic"] or "")) for k in keys):
            w.writerow([r["id"], r["name"], r["cat"], r["basic"], r["conf"], r["x"], r["y"]]); n += 1
print("social rows", n)
with open(os.path.join(out, f"overture_places_{rel}_uzb_bbox_category_counts.csv"), "w", newline="", encoding="utf-8") as fo:
    w = csv.writer(fo); w.writerow(["category", "count"])
    for k, v in cc.most_common(): w.writerow([k, v])
print([kv for kv in cc.most_common() if kv[0] and any(k in kv[0] for k in keys)][:25])

"""Inspect untrusted raw files (read-only). CSV: header + first rows + row count.
ZIP with geojson: feature count and top tag values. Usage: python -I inspect_raw.py <file> [nrows]"""
import csv, io, json, sys, zipfile
from collections import Counter
sys.stdout.reconfigure(encoding="utf-8")
csv.field_size_limit(10**8)
p = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv) > 2 else 3
if p.lower().endswith(".csv"):
    rows = list(csv.reader(open(p, encoding="utf-8-sig", errors="replace")))
    print(p.split("/")[-1], "rows:", len(rows) - 1)
    print("  header:", rows[0])
    for r in rows[1:1 + n]:
        print("  ", [c[:40] for c in r])
elif p.lower().endswith(".zip"):
    z = zipfile.ZipFile(p)
    for name in z.namelist():
        print("  member:", name, z.getinfo(name).file_size)
        if name.endswith(".geojson") or name.endswith(".json"):
            g = json.loads(z.read(name).decode("utf-8"))
            feats = g.get("features", [])
            print("  features:", len(feats))
            keys = Counter(); gt = Counter()
            for f in feats:
                keys.update((f.get("properties") or {}).keys()); gt[(f.get("geometry") or {}).get("type")] += 1
            print("  geom types:", gt.most_common())
            print("  prop keys:", keys.most_common(40))
            for k in ("amenity", "healthcare", "building", "operator:type", "isced:level", "capacity"):
                c = Counter((f.get("properties") or {}).get(k) for f in feats)
                print(f"  {k}:", c.most_common(12))

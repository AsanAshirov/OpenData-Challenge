"""Summarise HOT OSM education facilities export (read-only).
Usage: python -I osm_edu_summary.py <hotosm_uzb_education_facilities_osm_geojson.zip>"""
import json, sys, zipfile
from collections import Counter
sys.stdout.reconfigure(encoding="utf-8")
z = zipfile.ZipFile(sys.argv[1])
g = json.loads(z.read("education_facilities.geojson").decode("utf-8"))
F = [f["properties"] for f in g["features"]]
def kind(p):
    return p.get("amenity") or p.get("building")
cap = [p for p in F if p.get("capacity_persons") not in (None, "", "0")]
print("capacity_persons filled:", len(cap), Counter(kind(p) for p in cap).most_common(5))
print("sample caps:", [(p.get("name"), p.get("capacity_persons")) for p in cap[:8]])
print("adm2 pcode sample:", Counter(p.get("adm2_pcode") for p in F).most_common(3))
print("n distinct adm2:", len(set(p.get("adm2_pcode") for p in F)))
tk = Counter((p.get("adm2_name"), kind(p)) for p in F if (p.get("adm1_name") or "").lower().startswith("tashkent city") or "toshkent shahri" in (p.get("adm1_name") or "").lower())
print("adm1 names:", Counter(p.get("adm1_name") for p in F).most_common(20))
for (a, k), c in sorted(tk.items()):
    if k in ("school", "kindergarten"):
        print("  ", a, k, c)
print("operator_type:", Counter(p.get("operator_type") for p in F).most_common(6))
print("source:", Counter(p.get("source") for p in F).most_common(3))

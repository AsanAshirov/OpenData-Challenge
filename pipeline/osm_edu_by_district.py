"""Count OSM (HOT export) schools and kindergartens per census district polygon and compare with registries.
Usage: python -I osm_edu_by_district.py <hotosm_edu_zip> <districts.geojson> <schools_shifts_by_district.csv> <preschool_by_district.csv> <out_csv>"""
import csv, json, sys, zipfile
from collections import Counter
from shapely.geometry import shape
from shapely.strtree import STRtree
sys.stdout.reconfigure(encoding="utf-8")
zp, dg, sch, pre, out = sys.argv[1:6]
g = json.loads(zipfile.ZipFile(zp).read("education_facilities.geojson").decode("utf-8"))
D = json.load(open(dg, encoding="utf-8"))["features"]
polys = [shape(f["geometry"]) for f in D]; ids = [f["properties"]["geo_id"] for f in D]
tree = STRtree(polys)
cnt = Counter()
for f in g["features"]:
    p = f["properties"]; k = p.get("amenity") or p.get("building")
    if k not in ("school", "kindergarten"): continue
    try: pt = shape(f["geometry"]).representative_point()
    except Exception: continue
    for i in tree.query(pt):
        if polys[i].contains(pt): cnt[(ids[i], k)] += 1; break
S = {r["geo_id"]: r for r in csv.DictReader(open(sch, encoding="utf-8-sig"))}
P = {r["geo_id"]: r for r in csv.DictReader(open(pre, encoding="utf-8-sig"))}
rows = []
for gid in ids:
    rs = int(S.get(gid, {}).get("schools") or 0); os_ = cnt[(gid, "school")]
    rows.append(dict(geo_id=gid, osm_schools=os_, registry_schools=rs,
                     osm_school_coverage=round(os_ / rs, 2) if rs else "",
                     osm_kindergartens=cnt[(gid, "kindergarten")], registry_preschool_orgs=P.get(gid, {}).get("orgs", "")))
with open(out, "w", newline="", encoding="utf-8") as fo:
    w = csv.DictWriter(fo, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
tot_o = sum(r["osm_schools"] for r in rows); tot_r = sum(r["registry_schools"] for r in rows)
print("OSM schools in census polygons:", tot_o, "registry:", tot_r, "ratio", round(tot_o / tot_r, 2))
cov = sorted([r for r in rows if r["registry_schools"]], key=lambda r: r["osm_school_coverage"])
print("districts with OSM coverage >= 0.8:", sum(1 for r in cov if r["osm_school_coverage"] >= 0.8), "of", len(cov))
for r in rows:
    if r["geo_id"].startswith("toshkent_shahri/"): print("  ", r)

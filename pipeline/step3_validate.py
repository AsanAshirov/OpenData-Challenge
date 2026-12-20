"""Validate app/data boundary outputs.

usage: python -I -X utf8 step3_validate.py <app_data_dir> <census_lookup.csv> <gb_adm1.geojson>
"""
import os
import sys
import json

import pandas as pd
import shapely
from shapely.geometry import shape, Point
from shapely.ops import unary_union

d, lookup_csv, adm1_path = sys.argv[1:4]
lk = pd.read_csv(lookup_csv)
load = lambda n: json.load(open(os.path.join(d, n), encoding="utf-8"))["features"]
dist, pts, regs = load("districts.geojson"), load("district_points.geojson"), load("regions.geojson")

ids = set(lk.geo_id)
pid = [f["properties"]["geo_id"] for f in dist]
qid = [f["properties"]["geo_id"] for f in pts]
print(f"polygons: {len(set(pid) & ids)}/{len(ids)} (dups {len(pid)-len(set(pid))}, extra {set(pid)-ids})")
print(f"points:   {len(set(qid) & ids)}/{len(ids)} (dups {len(qid)-len(set(qid))})")
print(f"regions:  {len(regs)}")

G = {f["properties"]["geo_id"]: shape(f["geometry"]) for f in dist}
bad = [k for k, g in G.items() if not g.is_valid]
print("invalid polygons:", bad)
# label point inside own polygon
outside = [f["properties"]["geo_id"] for f in pts
           if f["properties"]["geo_id"] in G and not G[f["properties"]["geo_id"]].contains(shape(f["geometry"]))]
print("points outside own polygon:", outside)
# point inside own region polygon
R = {f["properties"]["region_index"]: shape(f["geometry"]) for f in regs}
wrong_reg = [f["properties"]["geo_id"] for f in pts
             if not R[f["properties"]["region_index"]].buffer(0.01).contains(shape(f["geometry"]))]
print("points outside own region:", wrong_reg)

country = unary_union(list(G.values()))
ref = unary_union([shape(f["geometry"]) for f in json.load(open(adm1_path, encoding="utf-8"))["features"]])
print(f"area districts/ADM1(OSM2017) = {country.area/ref.area:.4f}; uncovered share of ADM1 = {ref.difference(country).area/ref.area:.4f}")
holes = [shapely.Polygon(i) for p in getattr(country, "geoms", [country]) for i in p.interiors]
big = sorted((h.area * 1e4, h.representative_point().coords[0]) for h in holes if h.area > 1e-4)
print(f"interior holes: {len(holes)}, >~1km2: {[(round(a,1), (round(x,3), round(y,3))) for a,(x,y) in big[-10:]]}")
ov = sum(G[a].intersection(G[b]).area for a in G for b in G if a < b and G[a].intersects(G[b]))
print(f"total pairwise overlap area (deg2): {ov:.6f}")

P = {f["properties"]["geo_id"]: f["properties"] for f in pts}
checks = {"qoraqalpogiston_respublikasi/nukus_shahar": (59.6, 42.46),
          "surxondaryo_viloyati/termiz_shahar": (67.28, 37.22),
          "toshkent_shahri/chilonzor_tuman": (69.2, 41.3),
          "toshkent_shahri/yangihayot_tuman": (69.2, 41.3),
          "toshkent_shahri/yunusobod_tuman": (69.2, 41.3),
          "samarqand_viloyati/samarqand_shahar": (66.96, 39.65),
          "namangan_viloyati/davlatobod_tuman": (71.6, 41.0),
          "namangan_viloyati/yangi_namangan_tuman": (71.6, 41.0)}
for k, (x, y) in checks.items():
    gid = next((g for g in P if g == k or g.startswith(k.rsplit("_", 1)[0])), None)
    p = P.get(gid)
    if p is None:
        print("check: missing", k); continue
    dkm = ((p["lon"] - x) * 84) ** 2 + ((p["lat"] - y) * 111) ** 2
    print(f"check {gid}: {p['lon']},{p['lat']} vs ~{x},{y}  ({dkm**0.5:.0f} km)  contains_ref={G[gid].contains(Point(x,y))}")
print(lk.groupby("region_ru").size().to_frame("census").join(
    pd.Series([f["properties"]["region_ru"] for f in dist]).value_counts().rename("polygons")).to_string())

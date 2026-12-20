"""Match geoBoundaries ADM2 features to census geo_ids by name within region.

usage: python -I -X utf8 step1_match_gb.py <gb_adm2.geojson> <gb_adm1.geojson> <census_lookup.csv> <out_csv>
"""
import os
import sys
import json
import difflib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pandas as pd
from shapely.geometry import shape
from shapely.strtree import STRtree
from boundary_common import ISO_TO_REGION, norm

gb2, gb1, lookup_csv, out_csv = sys.argv[1:5]
adm2 = json.load(open(gb2, encoding="utf-8"))["features"]
adm1 = json.load(open(gb1, encoding="utf-8"))["features"]
lk = pd.read_csv(lookup_csv)
# renamed units (geoBoundaries 2020 name -> current census name)
ALIAS = {"Boz": "Bo'ston"}

r_geoms = [shape(f["geometry"]) for f in adm1]
r_idx = [ISO_TO_REGION[f["properties"]["shapeISO"]] for f in adm1]

rows = []
for i, f in enumerate(adm2):
    g = shape(f["geometry"])
    p = g.representative_point()
    # region = ADM1 with the largest overlap (fallback nearest)
    best, best_a, regs = None, 0, set()
    for rg, ri in zip(r_geoms, r_idx):
        if rg.intersects(g):
            a = rg.intersection(g).area
            if a > 0.1 * g.area:
                regs.add(ri)
            if a > best_a:
                best, best_a = ri, a
    if not regs:  # tiny/edge features: nearest region
        best = min(zip(r_geoms, r_idx), key=lambda t: t[0].distance(g))[1]
        regs = {best}
    name = f["properties"]["shapeName"]
    name = ALIAS.get(name, name)
    is_city = name.lower().endswith(" city")
    rows.append(dict(fi=i, name=name, region_index=best, regions=regs, is_city=is_city,
                     key=norm(name), lon=p.x, lat=p.y, share=best_a / g.area))
src = pd.DataFrame(rows)

lk["is_city"] = lk.district_type.eq("shahar")
keys = {}
for r in lk.itertuples():
    keys[r.geo_id] = {norm(r.district_en), norm(r.district_ru), norm(r.district_uz_latn),
                      norm(r.district_name_key)}

cands = []
for s in src.itertuples():
    for r in lk[lk.region_index.isin(s.regions)].itertuples():
        sc = max(difflib.SequenceMatcher(None, s.key, k).ratio() for k in keys[r.geo_id])
        if s.is_city != r.is_city:
            sc -= 0.3
        cands.append((sc, s.fi, r.geo_id))
cands.sort(reverse=True)
used_s, used_g, match = set(), set(), {}
for sc, fi, gid in cands:
    if fi in used_s or gid in used_g or sc < 0.7:
        continue
    used_s.add(fi); used_g.add(gid); match[fi] = (gid, sc)
# second pass: leftovers matched nationally (ADM1 2017 vs ADM2 2020 border drift)
for s in src[~src.fi.isin(used_s)].itertuples():
    best = max(((difflib.SequenceMatcher(None, s.key, k).ratio() - 0.3 * (s.is_city != r.is_city), r.geo_id)
                for r in lk[~lk.geo_id.isin(used_g)].itertuples() for k in keys[r.geo_id]), default=(0, None))
    if best[0] >= 0.85:
        used_s.add(s.fi); used_g.add(best[1]); match[s.fi] = (best[1], best[0])

src["geo_id"] = src.fi.map(lambda x: match.get(x, (None, None))[0])
src["score"] = src.fi.map(lambda x: match.get(x, (None, None))[1])
src = src.merge(lk[["geo_id", "district_ru", "district_en"]], on="geo_id", how="left")
src.drop(columns="regions").to_csv(out_csv, index=False, encoding="utf-8")
print(src.sort_values("score")[["name", "region_index", "share", "district_en", "district_ru", "score"]].head(40).to_string())
print("unmatched source:", src[src.geo_id.isna()][["name", "region_index", "lon", "lat"]].to_string())
miss = lk[~lk.geo_id.isin(src.geo_id)]
print("census without gB polygon:", len(miss))
print(miss[["geo_id", "district_en"]].to_string())

"""Combine geoBoundaries ADM2 (OCHA 2020) with OSM patches for units created/missing since,
key everything to census geo_ids, simplify, and write web GeoJSON.

usage: python -I -X utf8 step2_build.py <gb_adm2.geojson> <gb_match_raw.csv> <osm_geom.json>[,<osm_geom2.json>...]
        <census_lookup.csv> <soato_crosswalk.csv> <out_match_csv> <out_app_data_dir>
"""
import os
import sys
import json
import math

import pandas as pd
import shapely
from shapely.geometry import shape, mapping, LineString, Polygon, MultiPolygon
from shapely.ops import polygonize, unary_union

gb_path, match_csv, osm_paths, lookup_csv, xwalk_csv, out_match, out_dir = sys.argv[1:8]

# OSM relation id -> census geo_id (units absent from geoBoundaries 2020)
OSM_PATCH = {
    10041797: "qoraqalpogiston_respublikasi/bozatov_tuman",
    7505068: "qoraqalpogiston_respublikasi/taxiatosh_tuman",
    15602076: "qashqadaryo_viloyati/shahrisabz_shahar",
    8660162: "qashqadaryo_viloyati/shahrisabz_tuman",
    15603118: "qashqadaryo_viloyati/kokdala_tuman",
    15614705: "navoiy_viloyati/gozgon_shahar",
    14348867: "namangan_viloyati/davlatobod_tuman",
    14354025: "namangan_viloyati/yangi_namangan_tuman",
    11183885: "surxondaryo_viloyati/bandixon_tuman",
    11087853: "sirdaryo_viloyati/sayxunobod_tuman",
    11087876: "sirdaryo_viloyati/sirdaryo_tuman",
    5750388: "toshkent_viloyati/oqqorgon_tuman",
    5748414: "toshkent_viloyati/chinoz_tuman",
    11992833: "xorazm_viloyati/tuproqqala_tuman",
    12030887: "toshkent_shahri/yangihayot_tuman",
}

# OSM city relations that replace geoBoundaries city polygons (gB/OCHA city shapes are crude and
# visibly offset, e.g. Nukus/Qarshi/Kattaqo'rg'on/Navoiy several km south of the real city)
OSM_CITY = {
    7284021: "qoraqalpogiston_respublikasi/nukus_shahar",
    15534510: "andijon_viloyati/andijon_shahar",
    15534184: "andijon_viloyati/xonobod_shahar",
    13070474: "buxoro_viloyati/buxoro_shahar",
    15624670: "buxoro_viloyati/kogon_shahar",
    15606915: "qashqadaryo_viloyati/qarshi_shahar",
    15613446: "navoiy_viloyati/navoiy_shahar",
    15623085: "navoiy_viloyati/zarafshon_shahar",
    15589846: "samarqand_viloyati/samarqand_shahar",
    15596345: "samarqand_viloyati/kattaqorgon_shahar",
    8310445: "sirdaryo_viloyati/guliston_shahar",
    11086479: "sirdaryo_viloyati/yangiyer_shahar",
    7726941: "toshkent_viloyati/olmaliq_shahar",
    7774377: "toshkent_viloyati/angren_shahar",
    7726940: "toshkent_viloyati/bekobod_shahar",
    7723809: "toshkent_viloyati/chirchiq_shahar",
    18507147: "toshkent_viloyati/ohangaron_shahar",
    18507227: "toshkent_viloyati/nurafshon_shahar",
    7163853: "toshkent_viloyati/yangiyol_shahar",
    15537982: "fargona_viloyati/fargona_shahar",
    15537298: "fargona_viloyati/qoqon_shahar",
    15537983: "fargona_viloyati/quvasoy_shahar",
    15540055: "fargona_viloyati/margilon_shahar",
}

lk = pd.read_csv(lookup_csv)
assert set(OSM_CITY.values()) <= set(lk.geo_id), set(OSM_CITY.values()) - set(lk.geo_id)
xw = pd.read_csv(xwalk_csv, dtype=str)
lk = lk.merge(xw[["geo_id", "soato"]], on="geo_id", how="left")
L = lk.set_index("geo_id")

# ---------------- OSM relations -> polygons
def rel_polygon(rel):
    outer, inner = [], []
    for m in rel.get("members", []):
        if m.get("type") != "way" or "geometry" not in m:
            continue
        coords = [(p["lon"], p["lat"]) for p in m["geometry"] if p]
        if len(coords) < 2:
            continue
        (inner if m.get("role") == "inner" else outer).append(LineString(coords))
    po = unary_union(list(polygonize(unary_union(outer))))
    if inner:
        pi = unary_union(list(polygonize(unary_union(inner))))
        po = po.difference(pi)
    return shapely.make_valid(po)

osm = {}
for p in osm_paths.split(","):
    for e in json.load(open(p, encoding="utf-8"))["elements"]:
        if e["type"] == "relation" and (e["id"] in OSM_PATCH or e["id"] in OSM_CITY):
            osm[e["id"]] = (rel_polygon(e), e["tags"])
missing = (set(OSM_PATCH) | set(OSM_CITY)) - set(osm)
assert not missing, f"OSM relations missing: {missing}"

PATCH_NOTE = {}

# ---------------- geoBoundaries
gbf = json.load(open(gb_path, encoding="utf-8"))["features"]
gm = pd.read_csv(match_csv)
units = {}  # geo_id -> dict(geom, src_name, src_code, method, notes[])
for r in gm.itertuples():
    f = gbf[r.fi]
    method = ("name_fuzzy_within_region" if r.region_index == L.loc[r.geo_id, "region_index"]
              else "name_fuzzy_national_fallback")
    note = [f"score={r.score:.2f}"]
    if r.name != f["properties"]["shapeName"]:
        note.append(f"renamed: {f['properties']['shapeName']} -> {r.name}")
    units[r.geo_id] = dict(geom=shapely.make_valid(shape(f["geometry"])),
                           src_name=f["properties"]["shapeName"],
                           src_code=f"geoBoundaries:{f['properties']['shapeID']}",
                           method=method, notes=note, src="geoBoundaries/OCHA 2020")

# ---------------- replace gB city polygons by OSM ones: old gB city area goes to the
# neighbouring gB tuman (same region) with the largest contact, the OSM city is then cut out
modified = set()
for rid, gid in OSM_CITY.items():
    old = units[gid]
    ring = old["geom"].buffer(0.003).difference(old["geom"])
    nb = [(units[o]["geom"].intersection(ring).area, o) for o in units
          if o != gid and L.loc[o, "district_type"] == "tuman" and
          L.loc[o, "region_index"] == L.loc[gid, "region_index"] and units[o]["geom"].intersects(ring)]
    if nb:
        host = max(nb)[1]
        units[host]["geom"] = unary_union([units[host]["geom"], old["geom"]])
        units[host]["notes"].append(f"absorbed old gB polygon of {old['src_name']}")
        modified.add(host)
    del units[gid]
    PATCH_NOTE[rid] = (f"gB city polygon ({old['src_name']}, {old['src_code']}) replaced by OSM "
                       f"city boundary; old gB shape given to {host if nb else 'nobody'}")
OSM_PATCH.update(OSM_CITY)

# ---------------- patches: smaller first, each patch minus earlier ones
patches = sorted(((osm[rid][0], rid) for rid in OSM_PATCH), key=lambda t: t[0].area)
taken = []
for g, rid in patches:
    gid = OSM_PATCH[rid]
    note = [PATCH_NOTE.get(rid, "absent from geoBoundaries 2020 (new/renamed unit); OSM polygon")]
    # gB city polygons win over a patch unless the patch lies mostly inside that city
    for ogid, u in units.items():
        if L.loc[ogid, "district_type"] == "shahar" and u["geom"].intersects(g):
            inter = u["geom"].intersection(g).area
            if 0 < inter < 0.5 * g.area:
                g = g.difference(u["geom"])
                note.append(f"minus city {u['src_name']}")
    for tg in taken:
        g = g.difference(tg)
    tags = osm[rid][1]
    units[gid] = dict(geom=g, src_name=tags.get("name"), src_code=f"osm:relation/{rid}",
                      method=("osm_city_override_manual_id" if rid in OSM_CITY else "osm_relation_manual_id"),
                      notes=note, src="OpenStreetMap")
    modified.add(gid)
    taken.append(g)

patch_union = unary_union(taken)
patch_gids = set(OSM_PATCH.values())
for gid, u in units.items():
    if gid in patch_gids:
        continue
    if u["geom"].intersects(patch_union):
        lost = u["geom"].intersection(patch_union).area / u["geom"].area
        if lost > 0.001:
            cut_by = [units[pg]["src_name"] for pg in patch_gids
                      if units[pg]["geom"].intersects(u["geom"]) and
                      units[pg]["geom"].intersection(u["geom"]).area > 0.001 * u["geom"].area]
            u["notes"].append(f"trimmed {lost:.0%} for OSM unit(s): {', '.join(cut_by)}")
            for pg in patch_gids:
                if units[pg]["geom"].intersects(u["geom"]):
                    a = units[pg]["geom"].intersection(u["geom"]).area / u["geom"].area
                    if a > 0.001:
                        units[pg]["notes"].append(f"cut from gB {u['src_name']} ({a:.0%} of it)")
        u["geom"] = u["geom"].difference(patch_union)
        modified.add(gid)


def clean(g):
    """polygonal parts only; drop thin slivers created by differencing"""
    g = shapely.make_valid(g)
    parts = [p for p in getattr(g, "geoms", [g]) if isinstance(p, (Polygon, MultiPolygon))]
    polys = []
    for p in parts:
        polys.extend(getattr(p, "geoms", [p]))
    if not polys:
        return g
    tot = sum(p.area for p in polys)
    keep = [p for p in polys if not (p.area < 0.02 * tot and
                                      4 * math.pi * p.area / (p.length ** 2) < 0.15)]
    keep = [p for p in keep if p.area > 1e-7] or polys
    return unary_union(keep)

gids = [g for g in lk.geo_id if g in units]
geoms = [clean(units[g]["geom"]) for g in gids]

# fill interior gaps created by mixing sources (only gaps touching a modified unit;
# untouched gaps, e.g. foreign enclaves, stay)
country = unary_union(geoms)
holes = [Polygon(r) for p in getattr(country, "geoms", [country]) for r in p.interiors]
filled = 0
for h in holes:
    hb = h.buffer(1e-5)
    nb = [(geoms[i].intersection(hb).area, i) for i in range(len(gids)) if geoms[i].intersects(hb)]
    if not nb or not any(gids[i] in modified for _, i in nb):
        continue
    i = max(nb)[1]
    geoms[i] = unary_union([geoms[i], h])
    filled += 1
    units[gids[i]].setdefault("filled", 0.0)
    units[gids[i]]["filled"] += h.area * 1e4 * 0.93
for g in gids:
    if units[g].get("filled", 0) > 0.5:
        units[g]["notes"].append(f"+{units[g]['filled']:.0f} km2 gap fill")
print(f"holes: {len(holes)}, filled: {filled}")
print("coverage valid before simplify:", shapely.coverage_is_valid(shapely.GeometryCollection(geoms)) if hasattr(shapely, "coverage_is_valid") else "n/a")
TOL = float(os.environ.get("SIMPLIFY_TOL", "0.004"))
simp = list(shapely.coverage_simplify(geoms, TOL))
simp = [shapely.make_valid(s) if not s.is_valid else s for s in simp]


def rnd(geom, nd=4):
    return shapely.set_precision(shapely.make_valid(geom), 10 ** -nd)


def feat(geom, props):
    return {"type": "Feature", "properties": props, "geometry": mapping(geom)}


def props_for(gid, pt, src):
    r = L.loc[gid]
    return {"geo_id": gid, "name_ru": r.district_ru, "name_uz": r.district_uz_latn,
            "name_en": r.district_en, "district_type": r.district_type,
            "region_ru": r.region_ru, "region_uz": r.region_uz_latn,
            "region_index": int(r.region_index),
            "soato": None if pd.isna(r.soato) else str(r.soato),
            "lon": round(pt.x, 5), "lat": round(pt.y, 5), "geom_src": src}

polys, points, label = [], [], {}
for gid, g in zip(gids, simp):
    g = rnd(g, 4)
    if g.is_empty:
        print("EMPTY after simplify:", gid)
        continue
    pt = g.representative_point()
    label[gid] = pt
    polys.append(feat(g, props_for(gid, pt, units[gid]["src"])))

for gid in lk.geo_id:
    if gid in label:
        points.append(feat(label[gid], props_for(gid, label[gid], units[gid]["src"])))
    else:
        print("NO POLYGON:", gid)

# regions: dissolve the un-simplified district geoms, then simplify as a coverage
reg_geoms, reg_props = [], []
for ri, grp in lk.groupby("region_index"):
    gg = [geoms[gids.index(g)] for g in grp.geo_id if g in gids]
    u = unary_union(gg).buffer(0.0005).buffer(-0.0005)
    reg_geoms.append(u)
    reg_props.append({"region_index": int(ri), "region_ru": grp.region_ru.iloc[0],
                      "region_uz": grp.region_uz_latn.iloc[0], "region_en": grp.region_en.iloc[0],
                      "n_units": int(len(grp))})
reg_simp = shapely.coverage_simplify(reg_geoms, TOL * 1.5)
regions = []
for g, p in zip(reg_simp, reg_props):
    g = rnd(shapely.make_valid(g), 4)
    pt = g.representative_point()
    p.update(lon=round(pt.x, 5), lat=round(pt.y, 5))
    regions.append(feat(g, p))

os.makedirs(out_dir, exist_ok=True)
def dump(name, feats):
    path = os.path.join(out_dir, name)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh, ensure_ascii=False,
                  separators=(",", ":"))
    print(f"{name}: {len(feats)} features, {os.path.getsize(path)/1e6:.2f} MB")
dump("districts.geojson", polys)
dump("district_points.geojson", points)
dump("regions.geojson", regions)

rows = []
for gid in lk.geo_id:
    u = units.get(gid)
    if u is None:
        rows.append(dict(geo_id=gid, source_feature_name="", source_code="", match_method="none",
                         note="no polygon; point fallback"))
    else:
        rows.append(dict(geo_id=gid, source_feature_name=u["src_name"], source_code=u["src_code"],
                         match_method=u["method"], note="; ".join(u["notes"])))
rows.append(dict(geo_id="", source_feature_name="Yangi Toshkent Tumani",
                 source_code="osm:relation/17389398", match_method="unused",
                 note="OSM-only unit not in census 2026 lookup; not used"))
pd.DataFrame(rows).to_csv(out_match, index=False, encoding="utf-8")
print("match rows:", len(rows))

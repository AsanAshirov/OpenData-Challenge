"""Convert raw Overpass JSON (out tags geom / out center) into compact GeoJSON layers
for the 3D city demo, plus per-district stats.

Usage:
    python -I build_city_layers.py <raw_dir> <out_dir>

raw_dir must contain: boundaries_geom.json, buildings_bbox.json,
  <area>_layers.json, <area>_poi.json for area in AREAS.
Data: (c) OpenStreetMap contributors, ODbL.
"""
import json
import os
import re
import sys
from datetime import date

from pyproj import Transformer
from shapely import make_valid
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, mapping, shape
from shapely.ops import linemerge, polygonize, transform, unary_union
from shapely.prepared import prep

AREAS = {  # key -> OSM relation id of the district boundary
    "yangihayot": 12030887,
    "sergeli": 2447546,
}
LEVEL_H = 3.2
DEFAULT_H = {"apartments": 15.0, "residential": 9.0}
OTHER_H = 6.0

to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True).transform


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def coords_of(geom_list):
    return [(p["lon"], p["lat"]) for p in geom_list if p is not None]


def relation_polygon(rel):
    """Assemble a (multi)polygon from a relation's member way geometries."""
    outers, inners = [], []
    for m in rel.get("members", []):
        if m.get("type") != "way" or not m.get("geometry"):
            continue
        c = coords_of(m["geometry"])
        if len(c) < 2:
            continue
        (inners if m.get("role") == "inner" else outers).append(LineString(c))
    if not outers:
        return None
    outer = unary_union(list(polygonize(linemerge(outers))))
    if inners:
        inner = unary_union(list(polygonize(linemerge(inners))))
        outer = outer.difference(inner)
    if outer.is_empty:
        return None
    return make_valid(outer)


def way_geometry(el, want_area):
    c = coords_of(el.get("geometry") or [])
    if len(c) < 2:
        return None
    closed = len(c) >= 4 and c[0] == c[-1]
    if want_area and closed:
        p = Polygon(c)
        if not p.is_valid:
            p = make_valid(p)
        return p if not p.is_empty else None
    if want_area:
        return None
    return LineString(c)


def element_geometry(el, want_area):
    if el["type"] == "way":
        return way_geometry(el, want_area)
    if el["type"] == "relation" and want_area:
        return relation_polygon(el)
    return None


def polys_only(g):
    """Keep only polygonal parts (intersections can yield lines/points)."""
    if g is None or g.is_empty:
        return None
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    parts = [p for p in getattr(g, "geoms", []) if p.geom_type in ("Polygon", "MultiPolygon")]
    if not parts:
        return None
    return unary_union(parts)


def lines_only(g):
    if g is None or g.is_empty:
        return None
    if g.geom_type in ("LineString", "MultiLineString"):
        return g
    parts = [p for p in getattr(g, "geoms", []) if p.geom_type in ("LineString", "MultiLineString")]
    return unary_union(parts) if parts else None


def rnd(obj):
    """Round all coordinates in a GeoJSON geometry dict to 6 decimals."""
    if isinstance(obj, (list, tuple)):
        if obj and isinstance(obj[0], (int, float)):
            return [round(obj[0], 6), round(obj[1], 6)]
        return [rnd(o) for o in obj]
    return obj


def feature(geom, props):
    gj = mapping(geom)
    return {"type": "Feature", "geometry": {"type": gj["type"], "coordinates": rnd(gj["coordinates"])},
            "properties": {k: v for k, v in props.items() if v not in (None, "")}}


def write_fc(path, feats, extra=None):
    fc = {"type": "FeatureCollection"}
    if extra:
        fc.update(extra)
    fc["features"] = feats
    with open(path, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(path)


NUM_RE = re.compile(r"[-+]?\d+(?:[.,]\d+)?")


def parse_num(v):
    if v is None:
        return None
    m = NUM_RE.search(str(v))
    if not m:
        return None
    try:
        x = float(m.group(0).replace(",", "."))
    except ValueError:
        return None
    return x


def building_height(tags):
    btype = tags.get("building", "yes")
    levels = parse_num(tags.get("building:levels"))
    if levels is not None and not (0 < levels <= 80):
        levels = None
    h = parse_num(tags.get("height"))
    if h is not None and 'ft' in str(tags.get("height")):
        h = h * 0.3048
    if h is not None and 0 < h <= 300:
        src = "tag"
    elif levels is not None:
        h, src = levels * LEVEL_H, "levels"
    else:
        h, src = DEFAULT_H.get(btype, OTHER_H), "default"
    base = parse_num(tags.get("min_height"))
    if base is None:
        ml = parse_num(tags.get("building:min_level"))
        base = ml * LEVEL_H if ml is not None else None
    if base is not None and not (0 < base < h):
        base = None
    return round(h, 1), src, (int(levels) if levels is not None and levels == int(levels) else levels), base


def area_m2(g):
    return transform(to_utm, g).area


def length_m(g):
    return transform(to_utm, g).length


def main(raw, out):
    os.makedirs(out, exist_ok=True)
    attribution = "© OpenStreetMap contributors (ODbL)"
    bnd = load(os.path.join(raw, "boundaries_geom.json"))
    osm_base = bnd.get("osm3s", {}).get("timestamp_osm_base")
    rels = {e["id"]: e for e in bnd["elements"] if e["type"] == "relation"}
    bpoly = {}
    for key, rid in AREAS.items():
        bpoly[key] = relation_polygon(rels[rid])
    # The two districts are adjacent: assign each building to exactly one by centroid.
    prepared = {k: prep(v) for k, v in bpoly.items()}

    # ---- buildings (one bbox download covering both districts)
    braw = load(os.path.join(raw, "buildings_bbox.json"))
    bfeats = {k: [] for k in AREAS}
    bstats = {k: {"n": 0, "foot": 0.0, "src": {"tag": 0, "levels": 0, "default": 0},
                  "apt_levels": [], "types": {}, "max_h": 0.0, "n_9plus": 0} for k in AREAS}
    seen = set()
    for el in braw["elements"]:
        tags = el.get("tags", {})
        if "building" not in tags or tags.get("building") == "no":
            continue
        oid = el["type"][0] + str(el["id"])
        if oid in seen:
            continue
        seen.add(oid)
        g = element_geometry(el, True)
        g = polys_only(g)
        if g is None:
            continue
        c = g.representative_point()
        key = next((k for k, p in prepared.items() if p.contains(c)), None)
        if key is None:
            continue
        h, src, levels, base = building_height(tags)
        btype = tags.get("building", "yes")
        props = {"id": oid, "type": btype, "height_m": h, "height_source": src,
                 "levels": levels, "base_m": base, "name": tags.get("name")}
        bfeats[key].append(feature(g, props))
        s = bstats[key]
        s["n"] += 1
        s["foot"] += area_m2(g)
        s["src"][src] += 1
        s["types"][btype] = s["types"].get(btype, 0) + 1
        s["max_h"] = max(s["max_h"], h)
        if (levels or 0) >= 9 or (src == "tag" and h >= 28):
            s["n_9plus"] += 1
        if btype == "apartments" and levels is not None:
            s["apt_levels"].append(levels)

    sizes, stats = {}, {"generated": date.today().isoformat(), "osm_data_timestamp": osm_base,
                        "source": "OpenStreetMap via Overpass API", "license": "ODbL 1.0",
                        "attribution": attribution, "height_rule": {
                            "tag": "height tag (m)", "levels": f"building:levels x {LEVEL_H} m",
                            "default": "apartments 15 m, residential 9 m, other 6 m"},
                        "areas": {}}

    for key in AREAS:
        poly = bpoly[key]
        ppoly = prep(poly)
        meta = {"name": key, "osm_relation": AREAS[key], "attribution": attribution,
                "osm_data_timestamp": osm_base}

        # boundary
        sizes[f"{key}_boundary"] = write_fc(os.path.join(out, f"{key}_boundary.geojson"), [
            feature(poly, {"name": rels[AREAS[key]]["tags"].get("name"),
                           "name_ru": rels[AREAS[key]]["tags"].get("name:ru"),
                           "name_en": rels[AREAS[key]]["tags"].get("name:en"),
                           "osm_id": "r%d" % AREAS[key]})], meta)
        sizes[f"{key}_buildings"] = write_fc(os.path.join(out, f"{key}_buildings.geojson"), bfeats[key], meta)

        # roads / green / water from the area query
        lay = load(os.path.join(raw, f"{key}_layers.json"))
        roads, green, water = [], [], []
        green_geoms, road_len = [], {}
        for el in lay["elements"]:
            t = el.get("tags", {})
            oid = el["type"][0] + str(el["id"])
            if "highway" in t or "railway" in t:
                if el["type"] != "way":
                    continue
                g = lines_only(way_geometry(el, False))
                if g is None:
                    continue
                if not ppoly.contains(g):
                    g = lines_only(g.intersection(poly))
                    if g is None:
                        continue
                kind = "rail" if "railway" in t and "highway" not in t else "road"
                cls = t.get("highway") or t.get("railway")
                cls_base = cls.replace("_link", "")
                roads.append(feature(g, {"id": oid, "kind": kind, "class": cls_base,
                                         "link": True if cls.endswith("_link") else None,
                                         "name": t.get("name"), "lanes": parse_num(t.get("lanes")),
                                         "oneway": "yes" if t.get("oneway") == "yes" else None}))
                road_len[cls_base] = road_len.get(cls_base, 0.0) + length_m(g)
                continue
            if "waterway" in t and t.get("waterway") != "riverbank":
                g = lines_only(way_geometry(el, False)) if el["type"] == "way" else None
                if g is None:
                    continue
                if not ppoly.contains(g):
                    g = lines_only(g.intersection(poly))
                    if g is None:
                        continue
                water.append(feature(g, {"id": oid, "kind": t["waterway"], "name": t.get("name"),
                                         "width": parse_num(t.get("width"))}))
                continue
            is_water = t.get("natural") == "water" or t.get("landuse") in ("reservoir", "basin") \
                or t.get("waterway") == "riverbank"
            gkind = t.get("leisure") if t.get("leisure") in ("park", "garden") else \
                t.get("landuse") if t.get("landuse") in ("grass", "forest", "meadow", "village_green",
                                                          "recreation_ground") else \
                t.get("natural") if t.get("natural") in ("wood", "scrub") else None
            if not is_water and gkind is None:
                continue
            g = polys_only(element_geometry(el, True))
            if g is None:
                continue
            if not ppoly.contains(g):
                g = polys_only(make_valid(g).intersection(poly))
                if g is None:
                    continue
            a = area_m2(g)
            if a < 1:
                continue
            if is_water:
                water.append(feature(g, {"id": oid, "kind": t.get("water") or t.get("landuse") or "water",
                                         "name": t.get("name"), "area_m2": round(a)}))
            else:
                green.append(feature(g, {"id": oid, "kind": gkind, "name": t.get("name"),
                                         "area_m2": round(a)}))
                green_geoms.append(g)
        sizes[f"{key}_roads"] = write_fc(os.path.join(out, f"{key}_roads.geojson"), roads, meta)
        sizes[f"{key}_green"] = write_fc(os.path.join(out, f"{key}_green.geojson"), green, meta)
        sizes[f"{key}_water"] = write_fc(os.path.join(out, f"{key}_water.geojson"), water, meta)

        # POI
        praw = load(os.path.join(raw, f"{key}_poi.json"))
        poi, pcount = [], {}
        for el in praw["elements"]:
            t = el.get("tags", {})
            if el["type"] == "node":
                lon, lat = el["lon"], el["lat"]
            elif "center" in el:
                lon, lat = el["center"]["lon"], el["center"]["lat"]
            else:
                continue
            pt = Point(lon, lat)
            if not ppoly.contains(pt):
                continue
            typ = t.get("amenity")
            pcount[typ] = pcount.get(typ, 0) + 1
            poi.append(feature(pt, {
                "id": el["type"][0] + str(el["id"]), "type": typ, "name": t.get("name"),
                "name_ru": t.get("name:ru"), "name_uz": t.get("name:uz"),
                "operator": t.get("operator"), "operator_type": t.get("operator:type"),
                "capacity": t.get("capacity"), "beds": t.get("beds"),
                "isced_level": t.get("isced:level"), "healthcare": t.get("healthcare"),
                "street": t.get("addr:street"), "housenumber": t.get("addr:housenumber"),
                "levels": parse_num(t.get("building:levels")),
            }))
        sizes[f"{key}_poi"] = write_fc(os.path.join(out, f"{key}_poi.geojson"), poi, meta)

        # demo camera: densest ~3x3 km window of mid/high-rise (>=7 floors) buildings
        hi = []
        for f in bfeats[key]:
            p = f["properties"]
            if (p.get("levels") or 0) >= 7 or (p["height_source"] == "tag" and p["height_m"] >= 21):
                c0 = shape(f["geometry"]).centroid
                hi.append(to_utm(c0.x, c0.y))
        core = None
        if hi:
            cell = 500.0
            grid = {}
            for x, y in hi:
                ij = (int(x // cell), int(y // cell))
                grid[ij] = grid.get(ij, 0) + 1
            best = max(((sum(grid.get((i + di, j + dj), 0) for di in range(6) for dj in range(6)), i, j)
                        for i, j in grid), key=lambda t: t[0])
            n_hi, i0, j0 = best
            back = Transformer.from_crs("EPSG:32642", "EPSG:4326", always_xy=True).transform
            w, s_ = back(i0 * cell, j0 * cell)
            e, n_ = back((i0 + 6) * cell, (j0 + 6) * cell)
            core = {"bbox": [round(w, 5), round(s_, 5), round(e, 5), round(n_, 5)],
                    "center": [round((w + e) / 2, 5), round((s_ + n_) / 2, 5)],
                    "buildings_7plus_floors_in_window": n_hi,
                    "note": "3x3 km window with most >=7-floor buildings; suggested initial camera view"}

        # stats
        s = bstats[key]
        area = area_m2(poly)
        green_area = area_m2(unary_union(green_geoms)) if green_geoms else 0.0
        apt = s["apt_levels"]
        minx, miny, maxx, maxy = poly.bounds
        with_h = s["src"]["tag"] + s["src"]["levels"]
        stats["areas"][key] = {
            "name": rels[AREAS[key]]["tags"].get("name"),
            "name_ru": rels[AREAS[key]]["tags"].get("name:ru"),
            "osm_relation": AREAS[key],
            "bbox": [round(minx, 5), round(miny, 5), round(maxx, 5), round(maxy, 5)],
            "demo_core": core,
            "area_km2": round(area / 1e6, 2),
            "buildings": s["n"],
            "built_footprint_km2": round(s["foot"] / 1e6, 3),
            "built_footprint_share": round(s["foot"] / area, 4),
            "buildings_with_height_or_levels": with_h,
            "share_with_height_or_levels": round(with_h / s["n"], 4) if s["n"] else None,
            "height_source_counts": s["src"],
            "buildings_9plus_floors": s["n_9plus"],
            "max_height_m": s["max_h"],
            "apartments_count": s["types"].get("apartments", 0),
            "apartments_with_levels": len(apt),
            "mean_levels_apartments": round(sum(apt) / len(apt), 2) if apt else None,
            "building_types_top": dict(sorted(s["types"].items(), key=lambda kv: -kv[1])[:10]),
            "schools_osm": pcount.get("school", 0),
            "kindergartens_osm": pcount.get("kindergarten", 0),
            "clinics_osm": pcount.get("clinic", 0),
            "hospitals_osm": pcount.get("hospital", 0),
            "doctors_osm": pcount.get("doctors", 0),
            "health_total_osm": sum(pcount.get(x, 0) for x in ("clinic", "hospital", "doctors")),
            "green_area_km2": round(green_area / 1e6, 3),
            "green_share": round(green_area / area, 4),
            "green_features": len(green),
            "water_features": len(water),
            "road_features": len(roads),
            "road_length_km": {k: round(v / 1000, 1) for k, v in sorted(road_len.items(), key=lambda kv: -kv[1])},
            "note": "OSM completeness varies; counts of social facilities are OSM-mapped objects, not official registers.",
        }
    stats["file_sizes_bytes"] = sizes
    with open(os.path.join(out, "city_stats.json"), "w", encoding="utf-8") as f:
        json.dump(stats, f, ensure_ascii=False, indent=2)
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(stats, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

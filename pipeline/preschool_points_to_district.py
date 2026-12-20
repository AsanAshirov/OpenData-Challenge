"""Assign preschool registry points (data.egov.uz) to districts via geoBoundaries ADM2 polygons,
then map polygons to SOATO by fuzzy English-name match with the census crosswalk.

Usage:
  python -I preschool_points_to_district.py <adm2_geojson> <crosswalk_csv> <state_csv> <nonstate_csv> <out_dir>

Outputs:
  out_dir/adm2_to_soato_match.csv          polygon -> soato mapping with match score
  out_dir/preschool_registry_by_district.csv  counts of state / non-state preschool orgs per SOATO district
"""
import csv, json, re, sys, difflib
from collections import Counter
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8")

MANUAL = {  # geoBoundaries shapeName -> soato, for names fuzzy matching gets wrong (filled after review)
    "Guzar": "1710207",          # crosswalk English label says "Gissar", Russian is Гузарский
    "Boz": "1703209",            # Boz = Bo'ston (Bustan) district, Andijan
    "Khanabad city": "1703408",  # crosswalk label "Khanabadcity"
    "Uzbekistan": "1730230",     # Uzbekistan district, Fergana (not the country)
}


def norm(s):
    s = s.lower()
    city = bool(re.search(r"\bcity\b", s))
    s = re.sub(r"\b(city|district|town)\b", "", s)
    s = s.replace("а", "a")  # Cyrillic a in some shapeNames
    for a, b in (("dzh", "j"), ("dj", "j"), ("kh", "x"), ("y", "i"), ("aa", "a"), ("oo", "o"), ("ou", "u"), ("o", "a"), ("u", "a")):
        s = s.replace(a, b)
    return re.sub(r"[^a-z]", "", s), city


def main(geo, xw_path, state_csv, nonstate_csv, out_dir):
    g = json.load(open(geo, encoding="utf-8"))
    xw = [r for r in csv.DictReader(open(xw_path, encoding="utf-8-sig")) if r["soato"].strip()]
    cand = {}
    for r in xw:
        n, c = norm(r["siat_name_en"])
        cand.setdefault(c, {}).setdefault(n, []).append(r)
    polys, pmap, rows = [], [], []
    used = Counter()
    for f in g["features"]:
        name = f["properties"]["shapeName"]
        n, c = norm(name)
        if name in MANUAL:
            soato, score = MANUAL[name], 1.0
        else:
            pool = cand.get(c, {})
            best = difflib.get_close_matches(n, list(pool), n=1, cutoff=0.6)
            if best and len(pool[best[0]]) == 1:
                soato = pool[best[0]][0]["soato"]
                score = round(difflib.SequenceMatcher(None, n, best[0]).ratio(), 2)
            else:
                soato, score = "", 0
        used[soato] += 1
        polys.append(shape(f["geometry"]))
        pmap.append(soato)
        rows.append([name, soato, score])
    names = {r["soato"]: (r["siat_name_en"], r["geo_id"]) for r in xw}
    with open(f"{out_dir}/adm2_to_soato_match.csv", "w", newline="", encoding="utf-8") as fo:
        w = csv.writer(fo)
        w.writerow(["shapeName", "soato", "siat_name_en", "geo_id", "score", "dup_count"])
        for name, s, sc in rows:
            w.writerow([name, s, names.get(s, ("", ""))[0], names.get(s, ("", ""))[1], sc, used[s] if s else 0])
    tree = STRtree(polys)

    def assign(path, lon_col, lat_col):
        cnt, bad, outside = Counter(), 0, 0
        for r in csv.DictReader(open(path, encoding="utf-8-sig")):
            try:
                a, b = float(r[lon_col]), float(r[lat_col])
            except (ValueError, TypeError):
                bad += 1; continue
            # columns are labelled Kenglik(lat)/Uzunlik(lon) but values are swapped in the source
            lon, lat = (a, b) if 55 < a < 74 else (b, a)
            if not (55 < lon < 74 and 37 < lat < 46):
                bad += 1; continue
            p = Point(lon, lat)
            hit = [i for i in tree.query(p) if polys[i].contains(p)]
            if not hit:
                outside += 1; continue
            cnt[pmap[hit[0]] or "unmatched_polygon"] += 1
        return cnt, bad, outside

    st, st_bad, st_out = assign(state_csv, "Kenglik", "Uzunlik")
    ns, ns_bad, ns_out = assign(nonstate_csv, "Kenglik", "Uzunlik")
    print("state: assigned", sum(st.values()), "bad coords", st_bad, "outside", st_out, "in unmatched polygons", st["unmatched_polygon"])
    print("nonstate: assigned", sum(ns.values()), "bad coords", ns_bad, "outside", ns_out, "in unmatched polygons", ns["unmatched_polygon"])
    with open(f"{out_dir}/preschool_registry_by_district.csv", "w", newline="", encoding="utf-8") as fo:
        w = csv.writer(fo)
        w.writerow(["geo_id", "soato", "orgs_state", "orgs_nonstate", "orgs_total"])
        for r in xw:
            s = r["soato"]
            if used[s]:
                w.writerow([r["geo_id"], s, st[s], ns[s], st[s] + ns[s]])
    print("districts with polygon:", sum(1 for r in xw if used[r["soato"]]), "of", len(xw))
    print("unmatched polygons:", [n for n, s, sc in rows if not s])
    print("low-score matches:", [(n, names[s][0], sc) for n, s, sc in rows if s and sc < 0.85])
    print("dup soato:", [(names[s][0], k) for s, k in used.items() if s and k > 1])


if __name__ == "__main__":
    main(*sys.argv[1:6])

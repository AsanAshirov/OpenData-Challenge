"""Summarise SIAT district commissioning series: housing vs school places / clinics / beds / networks.
Usage: python -I siat_commissioning_summary.py <raw/siat_commissioning dir> <raw/siat dir> <out_csv>"""
import json, sys, os, csv
sys.stdout.reconfigure(encoding="utf-8")
cdir, sdir, out = sys.argv[1:4]
S = {"housing_k_m2": (sdir, 4549), "apartments": (cdir, 4553), "school_places_k": (cdir, 1907),
     "school_places_new_k": (cdir, 1908), "clinic_visits_per_shift": (cdir, 1913), "hospital_beds": (cdir, 1910),
     "water_net_km": (cdir, 1954), "gas_net_km": (cdir, 1957)}
Y = [str(y) for y in range(2018, 2026)]
data, names = {}, {}
for k, (d, i) in S.items():
    j = json.load(open(os.path.join(d, f"siat_{i}.json"), encoding="utf-8"))[0]
    for r in j["data"]:
        c = r["Code"]; names[c] = r["Klassifikator_ru"]
        vals = [r.get(y) for y in Y]
        data.setdefault(c, {})[k] = sum(float(v) for v in vals if v not in (None, "", "-"))
        data[c][k + "_2025"] = r.get("2025")
rows = []
for c, v in data.items():
    if len(c) != 7: continue
    h = v.get("housing_k_m2") or 0; sp = v.get("school_places_k") or 0
    rows.append(dict(soato=c, name_ru=names[c], **{k: round(v.get(k, 0) or 0, 1) for k in S},
                     school_places_per_1000m2=round(sp * 1000 / (h * 1000) * 1000, 2) if h else None))
with open(out, "w", newline="", encoding="utf-8") as fo:
    w = csv.DictWriter(fo, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
print("period", Y[0], "-", Y[-1], "districts", len(rows))
for c in ("1700", "1726", "1726292", "1726283", "1726294", "1726262"):
    v = data.get(c, {}); print(c, names.get(c), {k: round(v.get(k, 0) or 0, 1) for k in S})
top = sorted(rows, key=lambda r: -r["housing_k_m2"])[:25]
print("\nTop-25 districts by housing commissioned 2018-2025 (k m2) with school places commissioned (k):")
for r in top:
    print(f"  {r['soato']} {r['name_ru'][:28]:28s} housing {r['housing_k_m2']:8.1f}  apts {r['apartments']:7.0f}  school_places {r['school_places_k']:5.1f}  clinic_visits {r['clinic_visits_per_shift']:6.0f}")

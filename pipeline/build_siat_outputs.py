"""Build tidy district-level outputs from SIAT SDMX JSON series.

Usage:
  python -I build_siat_outputs.py <raw_siat_dir> <crosswalk_csv> <out_dir>

Inputs: siat_<id>.json downloaded from
  https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_<id>.json
Outputs (in out_dir):
  pop_history_long.csv          district rows (7-digit SOATO), persons
  pop_history_region_long.csv   national + region rows (4-digit SOATO), persons
  pop_quarterly_long.csv        quarterly permanent population (series 3404)
  health_siat_long.csv          SIAT health series, district + region rows
  housing_by_area.csv           housing commissioned, district + region rows
  preschool_siat_region.csv     SIAT preschool series (region level only)
"""
import csv, json, os, sys

URL = "https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_{}.json"

# siat_id -> (indicator, unit_in_source, multiplier_to_output_unit, output_unit)
POP = {
    "246": ("population_total", "thousand persons", 1000, "persons"),
    "248": ("population_urban", "thousand persons", 1000, "persons"),
    "247": ("population_rural", "thousand persons", 1000, "persons"),
    "561": ("population_age_0_2", "persons", 1, "persons"),
    "2838": ("population_age_3_5", "persons", 1, "persons"),
    "223": ("births", "persons", 1, "persons"),
    "226": ("deaths", "persons", 1, "persons"),
    "237": ("natural_increase", "persons", 1, "persons"),
    "238": ("arrivals", "persons", 1, "persons"),
    "239": ("departures", "persons", 1, "persons"),
}
HEALTH = {
    "1362": ("outpatient_clinics", "units", 1, "units"),
    "1418": ("hospitals", "units", 1, "units"),
    "1432": ("hospital_beds", "thousand units", 1000, "beds"),
    "2846": ("doctors", "persons", 1, "persons"),
}
HOUSING = {
    "4549": ("housing_area_commissioned", "thousand m2", 1000, "m2"),
    "4551": ("residential_buildings_commissioned", "units", 1, "units"),
    "4565": ("apartment_building_area_commissioned", "thousand m2", 1000, "m2"),
    "4567": ("apartments_commissioned_in_mkd", "units", 1, "units"),
    "4561": ("individual_housing_area_commissioned", "thousand m2", 1000, "m2"),
    "4583": ("housing_area_per_1000_pop", "m2 per 1000 persons", 1, "m2 per 1000 persons"),
}
PRESCHOOL = {
    "1409": ("preschool_orgs_total", "units", 1, "units"),
    "1420": ("preschool_places_total", "units", 1, "places"),
    "1413": ("preschool_children_total", "persons", 1, "children"),
    "1936": ("preschool_orgs_nonstate", "units", 1, "units"),
    "2711": ("preschool_places_nonstate", "units", 1, "places"),
    "1937": ("preschool_children_nonstate", "persons", 1, "children"),
    "1347": ("preschool_coverage_1_6_pct", "%", 1, "%"),
    "767": ("preschool_coverage_3_6_pct", "%", 1, "%"),
    "1967": ("preschool_places_commissioned", "places", 1, "places"),
}


def load_rows(raw_dir, sid):
    for el in json.load(open(os.path.join(raw_dir, f"siat_{sid}.json"), encoding="utf-8")):
        if isinstance(el, dict) and "data" in el:
            return el["data"]
    raise ValueError(sid)


def iter_values(rows):
    for r in rows:
        code = str(r.get("Code", "")).strip()
        for k, v in r.items():
            if k[:4].isdigit() and isinstance(v, (int, float)):
                yield code, r.get("Klassifikator_ru"), r.get("Klassifikator_en"), k, v


def level(code):
    return {4: "region", 7: "district"}.get(len(code), f"other_{len(code)}") if code != "1700" else "national"


def main(raw_dir, xw_path, out_dir):
    sys.stdout.reconfigure(encoding="utf-8")
    xw = {}
    with open(xw_path, encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if r["soato"].strip():
                xw[r["soato"].strip()] = r["geo_id"]

    def write(path, header, rows):
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(rows)
        print("wrote", path, len(rows))

    # 1. population
    dist, reg, dropped = [], [], set()
    for sid, (ind, _u, mult, unit) in POP.items():
        for code, nru, nen, yr, v in iter_values(load_rows(raw_dir, sid)):
            val = round(v * mult, 1)
            lv = level(code)
            if lv == "district":
                if code not in xw:
                    dropped.add((sid, code, nru)); continue
                dist.append([xw[code], code, ind, int(yr), val, unit, sid, URL.format(sid)])
            else:
                reg.append([lv, code, nru, ind, int(yr), val, unit, sid, URL.format(sid)])
    # districts created after 2010 are published as 0 before they existed: drop leading zeros
    first_nz = {}
    for r in dist:
        if r[4] != 0:
            k = (r[1], r[2])
            first_nz[k] = min(first_nz.get(k, 9999), r[3])
    n0 = len(dist)
    dist = [r for r in dist if r[3] >= first_nz.get((r[1], r[2]), 9999)]
    print("dropped leading-zero (pre-creation) district rows:", n0 - len(dist))
    # derived net migration = arrivals - departures
    def derive(rows, key_idx, ind_idx, yr_idx, val_idx):
        acc = {}
        for r in rows:
            if r[ind_idx] in ("arrivals", "departures"):
                acc.setdefault((tuple(r[i] for i in key_idx), r[yr_idx]), {})[r[ind_idx]] = r[val_idx]
        return acc
    for (k, yr), d in derive(dist, (0, 1), 2, 3, 4).items():
        if len(d) == 2:
            dist.append([k[0], k[1], "net_migration", yr, d["arrivals"] - d["departures"], "persons", "238-239", URL.format(238) + " ; " + URL.format(239)])
    for (k, yr), d in derive(reg, (0, 1, 2), 3, 4, 5).items():
        if len(d) == 2:
            reg.append([k[0], k[1], k[2], "net_migration", yr, d["arrivals"] - d["departures"], "persons", "238-239", URL.format(238) + " ; " + URL.format(239)])
    dist.sort(key=lambda r: (r[1], r[2], r[3]))
    write(os.path.join(out_dir, "pop_history_long.csv"),
          ["geo_id", "soato", "indicator", "year", "value", "unit", "siat_id", "source_url"], dist)
    write(os.path.join(out_dir, "pop_history_region_long.csv"),
          ["level", "soato", "name_ru", "indicator", "year", "value", "unit", "siat_id", "source_url"], reg)
    print("dropped district codes not in crosswalk:", sorted(dropped))

    # quarterly population
    q = []
    for code, nru, nen, per, v in iter_values(load_rows(raw_dir, "3404")):
        q.append([level(code), xw.get(code, ""), code, nru, per, round(v * 1000, 1), "persons", "3404", URL.format(3404)])
    write(os.path.join(out_dir, "pop_quarterly_long.csv"),
          ["level", "geo_id", "soato", "name_ru", "period", "value", "unit", "siat_id", "source_url"], q)

    # health, housing, preschool (district + region rows)
    for fname, spec in (("health_siat_long.csv", HEALTH), ("housing_by_area.csv", HOUSING), ("preschool_siat_region.csv", PRESCHOOL)):
        rows = []
        for sid, (ind, _u, mult, unit) in spec.items():
            for code, nru, nen, yr, v in iter_values(load_rows(raw_dir, sid)):
                rows.append([level(code), xw.get(code, ""), code, nru, int(yr[:4]), ind, round(v * mult, 2), unit, sid, URL.format(sid)])
        # drop pre-creation zeros of new districts (leading zeros in district series)
        fnz = {}
        for r in rows:
            if r[0] == "district" and r[6] != 0:
                fnz[(r[2], r[5])] = min(fnz.get((r[2], r[5]), 9999), r[4])
        rows = [r for r in rows if r[0] != "district" or r[4] >= fnz.get((r[2], r[5]), 9999)]
        write(os.path.join(out_dir, fname),
              ["level", "geo_id", "soato", "name_ru", "year", "indicator", "value", "unit", "siat_id", "source_url"], rows)


if __name__ == "__main__":
    main(*sys.argv[1:4])

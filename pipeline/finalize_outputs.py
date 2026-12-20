"""Build preschool_by_district.csv and health_by_district.csv, then print sanity checks.

Usage:
  python -I finalize_outputs.py <out_dir> <work_dir> <crosswalk_csv> <census_preschool_csv> <moh_registry_csv>
"""
import sys
import pandas as pd

sys.stdout.reconfigure(encoding="utf-8")
EGOV = "https://data.egov.uz/apiData/MainData/GetByFile?id={}&fileType=4&tableType=2"
MOH_ID = "6b1bd5ce24304bd66c6d38e8"
PRE_STATE, PRE_NONSTATE = "6107f0572a2e256d868e8766", "6107f0922a2e256d868e8768"


def main(out, work, xw_path, census_pre, moh_csv):
    xw = pd.read_csv(xw_path, dtype={"soato": str}, encoding="utf-8-sig").dropna(subset=["soato"])
    xw = xw[["soato", "geo_id"]]
    xw["region"] = xw.soato.str[:4]

    # ---------- preschool ----------
    reg = pd.read_csv(f"{work}/preschool_registry_by_district.csv", dtype={"soato": str})
    cen = pd.read_csv(census_pre)
    c = cen[(cen.table_id.astype(str) == "3.25") & (cen.sex == "total")][["geo_id", "value"]]
    c = c.rename(columns={"value": "children"})
    siat = pd.read_csv(f"{out}/preschool_siat_region.csv", dtype={"soato": str})
    s = siat[(siat.level == "region") & (siat.year == 2024) & siat.indicator.isin(["preschool_places_total", "preschool_children_total", "preschool_orgs_total"])]
    s = s.pivot_table(index="soato", columns="indicator", values="value").rename(columns={
        "preschool_places_total": "region_places_2024", "preschool_children_total": "region_children_2024", "preschool_orgs_total": "region_orgs_2024"}).reset_index()
    p = xw.merge(reg.drop(columns=["geo_id"]), on="soato", how="left").merge(c, on="geo_id", how="left")
    p = p.merge(s.rename(columns={"soato": "region"}), on="region", how="left")
    p.insert(2, "year", "orgs: registry 2024 snapshot; children: census 2026-01-15")
    p = p.rename(columns={"orgs_total": "orgs"})
    p["places"] = pd.NA  # not published at district level by any source found
    p["source_url"] = (EGOV.format(PRE_STATE) + " ; " + EGOV.format(PRE_NONSTATE)
                       + " ; census 3.25 https://stat.uz/census2026/api/download.php?lang=en&fmt=csv&t=3.25"
                       + " ; SIAT 1409/1420/1413 region level")
    kpo = p.children / p.orgs.where(p.orgs > 0)
    p["orgs_quality"] = "ok"
    p.loc[p.geo_id.str.contains("_shahar") | p.geo_id.str.startswith("toshkent_shahri/"), "orgs_quality"] = "low_city_polygon"
    p.loc[kpo.isna() | (kpo > 400), "orgs_quality"] = "unreliable"
    p.loc[p.orgs.isna(), "orgs_quality"] = "no_polygon"
    print(p.orgs_quality.value_counts().to_string())
    cols = ["geo_id", "soato", "year", "orgs", "orgs_state", "orgs_nonstate", "orgs_quality", "places", "children",
            "region", "region_orgs_2024", "region_places_2024", "region_children_2024", "source_url"]
    p[cols].to_csv(f"{out}/preschool_by_district.csv", index=False, encoding="utf-8")
    print("preschool rows", len(p), "with orgs", p.orgs.notna().sum(), "with children", p.children.notna().sum())
    rs = p.groupby("region")[["orgs_state", "orgs_nonstate", "orgs"]].sum().join(s.set_index("soato"))
    print(rs.to_string())

    # ---------- health ----------
    h = pd.read_csv(f"{out}/health_siat_long.csv", dtype={"soato": str})
    hd = h[h.level == "district"].merge(xw[["soato"]], on="soato")
    hd = hd.assign(geo_id=hd.soato.map(dict(zip(xw.soato, xw.geo_id))))
    hd = hd[["geo_id", "soato", "year", "indicator", "value", "unit", "siat_id", "source_url"]].rename(columns={"siat_id": "dataset_id"})
    m = pd.read_csv(moh_csv, dtype={"Hudud kodi": str})
    m = m[m.Daraja == "tuman"].rename(columns={"Hudud kodi": "soato"}).merge(xw[["soato", "geo_id"]], on="soato")
    mm = pd.DataFrame({
        "geo_id": m.geo_id, "soato": m.soato, "year": 2026,
        "indicator": "moh_registry_" + m.Korsatkich, "value": m["Muassasalar soni"], "unit": "units",
        "dataset_id": MOH_ID, "source_url": EGOV.format(MOH_ID)})
    mpop = m[m["Korsatkich tartibi"] == 1]
    mm = pd.concat([mm, pd.DataFrame({"geo_id": mpop.geo_id, "soato": mpop.soato, "year": 2026,
                                      "indicator": "moh_registry_population_denominator", "value": mpop["Aholi soni"],
                                      "unit": "persons", "dataset_id": MOH_ID, "source_url": EGOV.format(MOH_ID)})])
    health = pd.concat([hd, mm]).sort_values(["soato", "indicator", "year"])
    health.to_csv(f"{out}/health_by_district.csv", index=False, encoding="utf-8")
    print("health rows", len(health))
    print(health.groupby("indicator").agg(n_soato=("soato", "nunique"), y0=("year", "min"), y1=("year", "max")).to_string())

    # ---------- sanity checks ----------
    pop = pd.read_csv(f"{out}/pop_history_long.csv", dtype={"soato": str})
    popr = pd.read_csv(f"{out}/pop_history_region_long.csv", dtype={"soato": str})
    print("\n== population coverage by indicator (n districts, years)")
    print(pop.groupby("indicator").agg(n=("soato", "nunique"), y0=("year", "min"), y1=("year", "max")).to_string())
    tot = pop[pop.indicator == "population_total"]
    nat = popr[(popr.level == "national") & (popr.indicator == "population_total")].set_index("year").value
    for y in (2015, 2020, 2025, 2026):
        ds = tot[tot.year == y].value.sum()
        print(f"{y}: sum districts {ds:,.0f} vs national {nat.get(y, float('nan')):,.0f} diff {ds - nat.get(y, 0):,.0f} ({len(tot[tot.year == y])} districts)")
    for ind in ("births", "arrivals", "departures", "deaths"):
        a = pop[pop.indicator == ind].groupby("year").value.sum()
        b = popr[(popr.level == "national") & (popr.indicator == ind)].set_index("year").value
        print(ind, "2024 districts", a.get(2024), "national", b.get(2024))
    yh = pop[(pop.soato == "1726292") & (pop.indicator == "population_total")]
    print("Yangihayot (1726292) population years:", yh.year.min(), "-", yh.year.max(), yh.set_index("year").value.to_dict())
    # breaks: |yoy| > 15 % or series start after 2010
    t = tot.sort_values(["soato", "year"]).copy()
    t["yoy"] = t.groupby("soato").value.pct_change()
    br = t[t.yoy.abs() > 0.15]
    print("YoY breaks >15%:")
    print(br[["geo_id", "soato", "year", "value", "yoy"]].to_string())
    late = t.groupby("soato").year.min()
    print("series starting after 2010:", late[late > 2010].to_dict())
    hs = pd.read_csv(f"{out}/housing_by_area.csv", dtype={"soato": str})
    print("\n== housing coverage")
    print(hs.groupby(["indicator", "level"]).agg(n=("soato", "nunique"), y0=("year", "min"), y1=("year", "max")).to_string())
    hd2 = hs[(hs.level == "district") & (hs.geo_id.notna())]
    print("housing district soato matched to crosswalk:", hd2.soato.nunique())


if __name__ == "__main__":
    main(*sys.argv[1:6])

# Boundary sources (downloaded 2026-12-19)

Downloaded files are untrusted raw data; do not edit. Processing scripts live in `Demo/pipeline/`
(`step1_match_gb.py`, `step2_build.py`, `step3_validate.py`, run via `run_boundaries.sh`).

## 1. geoBoundaries gbOpen UZB ADM2 (base layer, 193 polygons)
- API: https://www.geoboundaries.org/api/current/gbOpen/UZB/ADM2/ (metadata saved as `geoboundaries/meta_adm2.json`)
- File: https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/UZB/ADM2/geoBoundaries-UZB-ADM2.geojson
  (and the `_simplified` variant, not used)
- Upstream source: OCHA ROCCA, HDX https://data.humdata.org/dataset/ubbekistan-update (boundary year 2020, build Nov 02 2026)
- License: **CC BY 3.0 IGO** — attribution: "geoBoundaries (Runfola et al.) / OCHA ROCCA".
- Known issues: no SOATO/P-codes (names only, English/Russian transliteration); missing units created
  2019-2022 and some older ones (Chinoz, Oqqo'rg'on, Sirdaryo, Sayxunobod, Shahrisabz, Ko'kdala, Bandixon,
  G'ozg'on...); city polygons are crude and several are offset by ~3-5 km from the real city.
- gbHumanitarian UZB ADM2: does not exist (API returns 404).

## 2. geoBoundaries gbOpen UZB ADM1 (only used to assign ADM2 features to regions; not in output)
- https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/UZB/ADM1/geoBoundaries-UZB-ADM1.geojson
- Source: OpenStreetMap / Wambacher (2017). License: **ODbL 1.0**.

## 3. OpenStreetMap administrative relations (patches + city overrides, 38 polygons)
- Overpass API: https://overpass-api.de/api/interpreter (geometry, OSM base 2026-12-19T13:38Z..13:42Z),
  https://overpass.private.coffee/api/interpreter (tag listing of all admin_level 4/6 relations, OSM base 2026-06-01).
- Queries: `rel(196240);map_to_area->.a;rel(area.a)[boundary=administrative][admin_level~"^(4|6)$"];out tags;`
  and `rel(id:...);out geom;` for the relation ids listed in `Demo/pipeline/step2_build.py` (OSM_PATCH, OSM_CITY).
- Files: `osm/osm_adm6_tags.json`, `osm/osm_patch_geom.json`, `osm/osm_patch_geom2.json`, `osm/osm_city_geom.json`.
- License: **ODbL 1.0**, "© OpenStreetMap contributors". OSM admin relations in Uzbekistan carry no `ref:soato`
  tags (checked: 0 of 204 admin_level=6 relations), so the join is by name + manually verified relation ids.

## 4. HDX COD-AB (cod-ab-uzb)
- Not downloaded: geoBoundaries ADM2 above is the same OCHA ROCCA 2020 dataset re-packaged.

## Licensing of the derived files (`Demo/app/data/districts.geojson`, `district_points.geojson`, `regions.geojson`)
Mix of geoBoundaries/OCHA (CC BY 3.0 IGO) and OpenStreetMap (ODbL) geometry. Treat the result as an ODbL
derivative database and show on the map: "Boundaries: © OpenStreetMap contributors (ODbL); geoBoundaries / OCHA ROCCA (CC BY 3.0 IGO)".
Boundaries are approximate and for visualisation only.

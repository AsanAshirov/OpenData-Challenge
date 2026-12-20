# HOT OSM export: Uzbekistan education facilities (скачано 2026-12-19)

- Датасет HDX: https://data.humdata.org/dataset/hotosm_uzb_education_facilities (организация Humanitarian OpenStreetMap Team; данные OSM на 2026-12-02, ресурс обновлён 2026-12-03)
- Файлы:
  - https://production-raw-data-api.s3.amazonaws.com/ISO3/UZB/education_facilities/hotosm_uzb_education_facilities_osm_geojson.zip
  - https://production-raw-data-api.s3.amazonaws.com/ISO3/UZB/education_facilities/hotosm_uzb_education_facilities_osm_metadata.json
- Лицензия: ODbL 1.0, «© OpenStreetMap contributors».
- Без логина, curl.

| файл | sha256 | байт |
|---|---|---|
| hotosm_uzb_education_facilities_osm_geojson.zip | 3e82a784ff7e16e46b3ec25b42ba8c0fb1a8949fe93dc925af6d8baea07f2262 | 1952000 |
| hotosm_uzb_education_facilities_osm_metadata.json | bdd489222f25bd1613882c8a01011c7bec1ca7e7d68bbf2f3c45f8f7bc21402b | 6346 |

Содержимое (проверено скриптом `Demo/pipeline/inspect_raw.py`): 15 234 объекта (14 123 полигона, 1 092 точки); amenity=school 7 818, kindergarten 2 225, college 1 005, university 348. Поле `capacity_persons` пустое у всех. Есть `adm2_pcode`/`adm2_name` (COD-AB 2020, 189 районов, без Янгихаёта).
Счёт по полигонам переписи: `Demo/pipeline/osm_edu_by_district.py` → `Demo/pipeline/out/osm_edu_by_district.csv`.

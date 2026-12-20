# Overture Maps places: выборка по bbox Узбекистана (скачано 2026-12-19)

- Релиз: 2026-12-16.0, `s3://overturemaps-us-west-2/release/2026-12-16.0/theme=places/type=place/` (анонимный доступ, без логина).
- Скрипт выборки: `Demo/pipeline/overture_places_uzb.py` (pyarrow, фильтр по bbox 55.9–73.2 E, 37.1–45.6 N). **bbox захватывает соседние страны** — перед использованием обрезать по контуру Узбекистана.
- Лицензия Overture places: CDLA-Permissive-2.0 (по документации Overture; в этой сессии не перепроверялось).
- Всего в bbox: 33 302 места; социальных (школы, сады, клиники, аптеки и т. п.): 4 580. Покрытие тонкое (около 600 «school» против 11 136 школ в реестре), поэтому как источник координат школ — слабый.

| файл | sha256 | байт |
|---|---|---|
| overture_places_2026-12-16.0_uzb_bbox_social.csv | e86ed4efd530868d88a5fbff8eaf357a17357b2571c475c0e7979c08a5bf973c | 692034 |
| overture_places_2026-12-16.0_uzb_bbox_category_counts.csv | b748e1fc79b4b25907297e3b49fabc02bee1196695fef6df2d70d15663097a50 | 15217 |

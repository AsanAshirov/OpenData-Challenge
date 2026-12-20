# Sources: population history and service capacity (downloaded 2026-12-19)

All downloads were made with curl and no login. The raw files are in `Demo/raw/siat/`, `Demo/raw/egov/` and `Demo/raw/geoboundaries/`.
SIAT (siat.stat.uz) and data.egov.uz show no explicit licence in the API payloads. Both are official open-data portals of the Republic of Uzbekistan. Cite them as "National Statistics Committee of Uzbekistan (SIAT)" and "data.egov.uz / <publisher>".

## SIAT SDMX JSON: https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_{id}.json

| id | title (ru / en) | level | years | last modified | used in |
|---|---|---|---|---|---|
| 246 | Численность постоянного населения (всего) / Permanent population, thousand, 1 Jan | 206 districts + regions | 2010–2026 | 2026-11-12 (recalculated on census 15.01.2026) | pop_history_long |
| 248 | … (город) / urban | districts | 2010–2026 | 2026-11-12 | pop_history_long |
| 247 | … (село) / rural | districts | 2010–2026 | 2026-11-12 | pop_history_long |
| 561 | Постоянное население 0–2 лет / aged 0–2, persons | districts | 2010–2026 | 2026-11-12 | pop_history_long |
| 2838 | Постоянное население 3–5 лет / aged 3–5, persons | districts | 2010–2026 | 2026-11-12 | pop_history_long |
| 223 | Число родившихся / births | districts | 2010–2025 | 2026-04-20 | pop_history_long |
| 226 | Число умерших / deaths | districts | 2010–2025 | 2026-04-20 | pop_history_long |
| 237 | Естественный прирост / natural increase | districts | 2010–2025 | 2026-04-21 | pop_history_long |
| 238 | Численность прибывших / arrivals | districts | 2010–2025 | 2026-04-21 | pop_history_long (and net_migration) |
| 239 | Численность выбывших / departures | districts | 2010–2025 | 2026-04-22 | pop_history_long (and net_migration) |
| 3404 | Постоянное население, квартальная / quarterly population | districts | 2024Q1–2026Q3 | 2026-11-11 | pop_quarterly_long |
| 1362 | Число амбулаторно-поликлинических учреждений (по районам) / outpatient clinics | districts | 2010–2025 | 2026-09-30 | health_by_district |
| 1418 | Число больничных учреждений (по районам) / hospitals | districts | 2010–2025 | 2026-09-30 | health_by_district |
| 1432 | Число коек больничных учреждений / hospital beds, thousand | districts | 2010–2025 | 2026-09-30 | health_by_district |
| 2846 | Количество врачей / doctors | districts | 2010–2025 | 2026-10-21 | health_by_district |
| 4549 | Общая площадь введенного в эксплуатацию жилья / housing commissioned, thousand m2 | districts | 2010–2025 | 2026-11-13 | housing_by_area |
| 4551 | Количество введенных жилых зданий / residential buildings commissioned | districts | 2010–2025 | 2026-11-13 | housing_by_area |
| 4565 | Площадь введенных многоквартирных домов / apartment-building area | regions | 2010–2025 | 2026-11-20 | housing_by_area |
| 4567 | Количество введенных квартир в МКД / apartments commissioned | regions | 2010–2025 | 2026-11-13 | housing_by_area |
| 4561 | Площадь введенных ИЖС / individual housing area | regions | 2010–2025 | 2026-11-20 | housing_by_area |
| 4583 | Площадь введенного жилья на 1000 человек | regions | 2000–2025 | — | housing_by_area |
| 1409 | Количество дошкольных образовательных организаций (всего) | regions | 1991–2025 | 2026-11-17 | preschool_siat_region, preschool_by_district (region cols) |
| 1420 | Количество мест в ДОО (всего) | regions | 2010–2025 | 2026-11-17 | same |
| 1413 | Количество воспитанников ДОО (всего) (the English metadata mislabels it "educators") | regions | 2010–2025 | 2026-11-17 | same |
| 1936 / 2711 / 1937 | Негосударственные ДОО: организации / места / дети | regions | 2016/17–2024 (0 from 2023) | 2025-09-06 | preschool_siat_region |
| 1347 / 767 | Охват детей 1–6 / 3–6 лет ДОО, % | regions | 2007/2012–2025 | — | preschool_siat_region |
| 1967 | Ввод в действие мест ДОО | regions | 2010–2025 | 2026-08-06 | preschool_siat_region |

Also downloaded but not used, because they are national or region level only or duplicate the series above: 1364, 2456, 2458, 2459, 3186, 3187, 3189, 3193, 3194, 4283, 1904, 1905, 1906, 4555, 1391, 1392, 1415, 1416, 3444, 3445.

## data.egov.uz: https://data.egov.uz/apiData/MainData/GetByFile?id=<structId>&fileType=4&tableType=2

| structId | title | publisher | updated | used in |
|---|---|---|---|---|
| 6b1bd5ce24304bd66c6d38e8 | Реестр медицинских учреждений Министерства здравоохранения и районная панель мониторинга (district panel: 21 facility types × 221 territories, SOATO-coded) | Ministry of Health | 2026-12-16 | health_by_district (moh_registry_*) |
| 6107f0572a2e256d868e8766 | Информация о государственных ДОО (наименование, тип, адрес, геопозиция), 6,780 rows | Agency of Preschool Education | 2024-01-25 | preschool_by_district (orgs_state) |
| 6107f0922a2e256d868e8768 | Информация о негосударственных ДОО (наименование, адрес, геопозиция), 27,169 rows | Agency of Preschool Education | 2024-04-23 | preschool_by_district (orgs_nonstate) |
| 61b6d9a6505cb76ddd3bc785, 61b6d942505cb76ddd3bc781, 61b6d913505cb76ddd3bc77f, 61b6d97a505cb76ddd3bc783 | MoH: number of outpatient clinics, hospitals, beds, outpatient capacity (region level only) | Ministry of Health | 2026-12-10 | not used (region only) |

## Boundaries (used only to assign preschool points to districts)
- geoBoundaries gbOpen UZB ADM2 (source OCHA ROCCA, boundary year 2020, 193 features), licence CC BY 3.0 IGO.
  https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/UZB/ADM2/geoBoundaries-UZB-ADM2.geojson

## Census 2026 (already in the project)
- Table 3.25: children under 7 attending preschool institutions, by district. Read from `data/processed/census2026_district_education_preschool.csv`.

# Kontur Population: Uzbekistan, H3 400 м (скачано 2026-12-19)

- Датасет HDX: https://data.humdata.org/dataset/kontur-population-uzbekistan (Kontur; ресурс 2026-12-06)
- Файл: https://geodata-eu-central-1-kontur-public.s3.amazonaws.com/kontur_datasets/kontur_population_UZ_20261201.gpkg.gz
- Лицензия: CC BY 4.0 (по карточке HDX). Без логина.
- Содержимое: шестиугольники H3 разрешения 8 (~400 м) с числом жителей; по описанию HDX это слияние GHSL, Meta HRSL, Microsoft Buildings и OSM. Формат GeoPackage (SQLite) в gzip. Проверено чтением распакованной копии во временной папке: таблица `population` (EPSG:3857), поля `fid, geom, h3, population`, 122 586 строк, сумма 37 543 200 чел. Читать: распаковать gzip в отдельную папку → Python `sqlite3` + shapely (WKB после заголовка GPKG).

| файл | sha256 | байт |
|---|---|---|
| kontur_population_UZ_20261201.gpkg.gz | bc18b5152f4d17c7f6225a634e6edd41ea46eb3816d2ebe6b8fbc792915a11f2 | 8825625 |

# HeiGIT: Uzbekistan risk assessment indicators, ADM2 (скачано 2026-12-19)

- Датасет HDX: https://data.humdata.org/dataset/uzbekistan---risk-assessment-indicators (HeiGIT; период 2026-02-26 … 2026-08-27, ресурсы обновлены 2026-08-26/2026-10-12)
- Файлы: https://hot.storage.heigit.org/heigit-hdx-public/risk_assessment_inputs/uzb/UZB_ADM2_<тема>.csv
- Лицензия: CC BY-SA 4.0 (по карточке HDX). Без логина.
- 199 районов, ключ `ADM2_PCODE` (COD-AB, например UZ22220). Нужна таблица pcode → название (есть в cod-ab-uzb и в `hotosm_education`: поля adm2_pcode/adm2_name).

| файл | содержимое | sha256 | байт |
|---|---|---|---|
| UZB_ADM2_access.csv | население в 5/10/20 км от школы, 30 мин/1 ч/2 ч до больницы и первичного звена | 9df168268f3652825e719e25312e8f60155e82152449704d41fc23451165e0f1 | 15108 |
| UZB_ADM2_coping.csv | показатели способности справиться | d53d18e2184268a6d4458905f6abd2907e4cc75ffdf4e0a47621f44ddf0979ff | 46753 |
| UZB_ADM2_demographics.csv | население, дети до 5, пожилые, ЖВР (WorldPop) | e49e0a9b5c074a18be00d26e967c803c5fd6acb3907345fb5ffcf4cf91cd517e | 13834 |
| UZB_ADM2_evacuability.csv | эвакуируемость | 5557a15f139fc754ffa3bf89ad3d7aaaf9797ef1ac431288aa1eea481781c6e0 | 13128 |
| UZB_ADM2_facilities.csv | число школ, больниц, объектов первичного звена (OSM) | 371845f810b4cd57d4d3786efaa9ed6e2e42e9586f4c7954a1065452f77d7d5e | 4697 |
| UZB_ADM2_flood_exposure.csv | население/посевы/школы/больницы в зоне паводка 30 см при RP10/50/100/… | b62dc3c896056d7192aa0bb97bb74b2db523ed5bcb89f72ba5f4118324c717ae | 50525 |
| UZB_ADM2_rai.csv | Rural Access Index по группам | 32fab52921496f1752068e8b765ba35159e84bb0f6a7258365e5a0bf5adc6196 | 20231 |
| UZB_ADM2_rural_population.csv | сельское население | 6694d30a2c7c61ac445dc8c2f8438975db4a4b0e787dd767a05de49782cfc10e | 13538 |
| UZB_ADM2_vulnerability.csv | уязвимые группы, доля сельского населения | ab2460534854024d5b6a15ba24ca0a7237203bc6be246469a8c0453eb8b9b2b3 | 24223 |

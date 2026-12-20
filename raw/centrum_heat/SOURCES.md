# Centrum Heat district metrics

Copied from the team repo https://github.com/AsanAshirov/Hackathon (commit debe4bbab9ba0b9259de9c40a8aafdee443cb14c, 2026-12-06), file data/districts.geojson.
Landsat 8/9 surface temperature 2021-2026 (USGS, public domain), OSM green spaces (ODbL). Merged by pipeline/merge_heat.py.
sha256: f7b3f1963c920b190d5f13f54dcd07f35099bad49359e13889cdd81ab6a6797a

# Centrum Heat city layers (whole Tashkent)

Copied from the same repo and commit on 2026-12-19. Used by pipeline/build_tashkent.py, which writes app/data/tk.

| File here | File in the repo | What it is |
|---|---|---|
| tiles/ (238 pbf, metadata.json) | ml/outputs/web/tiles | vector tiles z12-14: buildings (height_m, height_source, anomaly_c) and streets; OpenStreetMap (ODbL), heights from OSM levels, GHSL or building type |
| walk_graph.parquet | walk graph of the routing module | 148,508 street pieces up to 100 m, EPSG:32642, OpenStreetMap (ODbL) |
| sites.geojson | data/sites.geojson | 1,924 OSM points: schools, kindergartens, clinics, hospitals and others |
| grid90.json | data/grid90.json | 52,631 cells of 90 m with modelled residents (district population spread by building volume), sum 3,083,090 |
| parks.geojson | data/parks.geojson | 427 parks and green spaces, OSM |
| waterways.geojson | data/waterways.geojson | rivers, canals, ditches, OSM |
| districts.geojson | data/districts.geojson | outlines of the 12 districts, OSM |

What build_tashkent.py changes: adds walking metres to the nearest school, kindergarten and clinic to every building (ws, wk, wc);
rebuilds the building layer of the zoom 13 tiles from zoom 14 so that every building is there, and of the zoom 12 tiles
with the buildings of 250 m2 and more or 9 m and taller (82 thousand); leaves out 93 OSM "schools"
whose names are tutoring, language, music or sports centres.

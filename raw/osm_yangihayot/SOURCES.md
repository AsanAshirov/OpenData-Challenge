# Sources: OSM 3D city layers (Yangihayot + Sergeli, Tashkent)

- **Source:** OpenStreetMap, via Overpass API (https://overpass-api.de/api/interpreter)
- **License:** Open Database License (ODbL) 1.0. https://www.openstreetmap.org/copyright
- **Required attribution:** "© OpenStreetMap contributors"
- **Query date:** 2026-12-19. OSM data timestamps: boundaries 2026-12-19T13:35:08Z, buildings 2026-12-19T13:45:21Z, layers and POI 2026-12-19T13:41–13:45Z
- **Fallback mirrors** (overpass.kumi.systems, overpass.private.coffee) returned a server-side error ("osm3s_osm_base" missing), so every file here came from overpass-api.de.

## Areas
| Key | OSM relation | Name | Overpass area id |
|---|---|---|---|
| yangihayot | [12030887](https://www.openstreetmap.org/relation/12030887) | Yangi hayot Tumani / Янгихаётский район (admin_level 6) | 3612030887 |
| sergeli | [2447546](https://www.openstreetmap.org/relation/2447546) | Sergeli tumani / Сергелийский район (admin_level 6) | 3602447546 |

## Raw files (untrusted, as downloaded)
- `boundaries_list.json`: admin boundary relations in bbox 41.15,69.05,41.40,69.40 (tags only), used to find the relation ids
- `boundaries_geom.json`: `rel(id:12030887,2447546); out geom;`
- `buildings_bbox.json`: `way/rel["building"]` in bbox `41.160,69.170,41.275,69.325` (covers both districts), `out tags geom qt`. Buildings are assigned to a district locally by representative point.
- `<area>_layers.json`: highways (motorway…residential, links, living_street), railways (rail/light_rail/subway/tram/narrow_gauge), water (natural=water, landuse=reservoir/basin, waterway=river/canal/stream/ditch/drain), green (leisure=park/garden, landuse=grass/forest/meadow/village_green/recreation_ground, natural=wood/scrub), all inside the district area.
- `<area>_poi.json`: `nwr[amenity~school|kindergarten|clinic|hospital|doctors]` in the district area, `out center tags`.

## Processing
- Fetch script: `Demo/pipeline/fetch_osm.sh`. Converter: `Demo/pipeline/build_city_layers.py` (Python with shapely and pyproj; areas computed in UTM 42N, EPSG:32642).
- Outputs go to `Demo/app/data/city/`. Coordinates are rounded to 6 decimals. Roads, water and green are clipped to the district boundary.
- Building height: `height` tag → else `building:levels × 3.2 m` → else a default (apartments 15 m, residential 9 m, other 6 m). The rule used for each building is in `height_source` (tag/levels/default).
- OSM completeness varies. Most buildings are tagged `building=yes` with no levels, so their 6 m height is a placeholder. School, kindergarten and clinic counts are objects mapped in OSM, not official registers.

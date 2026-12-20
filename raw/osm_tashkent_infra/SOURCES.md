# OpenStreetMap: infrastructure of Tashkent

Data (c) OpenStreetMap contributors, Open Database License (ODbL) 1.0.
Fetched 2026-12-20 with `pipeline/fetch_infra.py` from the Overpass API; bounding box S,W,N,E = 41.1636,69.1218,41.4225,69.4771.
OpenStreetMap is mapped by volunteers: power lines and parking lots are not complete.

## lines.json

2867 elements, 1.7 MB, endpoint https://overpass-api.de/api/interpreter

```
[out:json][timeout:150][maxsize:268435456];
(
 way["power"~"^(line|minor_line|cable)$"](41.1636,69.1218,41.4225,69.4771);
 nwr["power"~"^(substation|plant)$"](41.1636,69.1218,41.4225,69.4771);
 way["man_made"="pipeline"](41.1636,69.1218,41.4225,69.4771);
 nwr["amenity"="parking"](41.1636,69.1218,41.4225,69.4771);
);
out tags geom qt;
```

## points.json

4002 elements, 1.2 MB, endpoint https://overpass-api.de/api/interpreter

```
[out:json][timeout:120];
(
 nwr["amenity"~"^(fuel|pharmacy|marketplace|hospital|charging_station|bus_station)$"](41.1636,69.1218,41.4225,69.4771);
 node["highway"="bus_stop"](41.1636,69.1218,41.4225,69.4771);
 nwr["railway"="station"](41.1636,69.1218,41.4225,69.4771);
 node["station"="subway"](41.1636,69.1218,41.4225,69.4771);
);
out tags center qt;
```


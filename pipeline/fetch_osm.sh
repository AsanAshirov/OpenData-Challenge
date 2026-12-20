#!/usr/bin/env bash
# Fetch OSM layers for Yangihayot (rel 12030887) and Sergeli (rel 2447546) from Overpass.
# Buildings are fetched by the combined bbox of both districts and assigned to districts locally.
# Usage: bash fetch_osm.sh <out_dir> [step...]   steps: buildings yangihayot_layers yangihayot_poi sergeli_layers sergeli_poi walk
set -u
OUT="$1"; shift
EPS=("https://overpass-api.de/api/interpreter" "https://overpass-api.de/api/interpreter" "https://overpass.private.coffee/api/interpreter" "https://overpass-api.de/api/interpreter" "https://overpass.kumi.systems/api/interpreter" "https://overpass-api.de/api/interpreter")
UA="opendata-demo-pipeline/0.1"
BBOX="41.160,69.170,41.275,69.325"   # S,W,N,E covering both districts

q_buildings() { cat <<Q
[out:json][timeout:180][maxsize:536870912];
(way["building"]($BBOX); rel["building"]($BBOX););
out tags geom qt;
Q
}
q_layers() { cat <<Q
[out:json][timeout:180];
area(id:$1)->.a;
(
 way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street)$"](area.a);
 way["railway"~"^(rail|light_rail|subway|tram|narrow_gauge)$"](area.a);
 way["natural"="water"](area.a); rel["natural"="water"](area.a);
 way["landuse"~"^(reservoir|basin)$"](area.a);
 way["waterway"~"^(river|canal|stream|ditch|drain|riverbank)$"](area.a);
 way["leisure"~"^(park|garden)$"](area.a); rel["leisure"~"^(park|garden)$"](area.a);
 way["landuse"~"^(grass|forest|meadow|village_green|recreation_ground)$"](area.a); rel["landuse"~"^(grass|forest|meadow)$"](area.a);
 way["natural"~"^(wood|scrub)$"](area.a); rel["natural"~"^(wood|scrub)$"](area.a);
);
out tags geom qt;
Q
}
# walking network extras: footways, paths, courtyard service roads (for walking reach in the 3D city)
q_walk() { cat <<Q
[out:json][timeout:180];
way["highway"~"^(footway|path|pedestrian|steps|service|track|cycleway|corridor|living_street|residential|unclassified)$"]($BBOX);
out tags geom qt;
Q
}
q_poi() { cat <<Q
[out:json][timeout:180];
area(id:$1)->.a;
nwr["amenity"~"^(school|kindergarten|clinic|hospital|doctors)$"](area.a);
out center tags;
Q
}

valid() { python -I -c "
import json,sys
try:
    d=json.load(open(sys.argv[1],encoding='utf-8'))
except Exception as e:
    print('  invalid json:', str(e)[:80]); sys.exit(1)
if 'remark' in d: print('  remark:', d['remark'][:200]); sys.exit(1)
print('  ok elements=%d base=%s' % (len(d.get('elements',[])), d.get('osm3s',{}).get('timestamp_osm_base')))
" "$1"; }

fetch() { # name query
  local name="$1" q="$2" tmp="$OUT/.$1.part"
  for ep in "${EPS[@]}"; do
    code=$(curl -s -m 300 -A "$UA" "$ep" --data-urlencode "data=$q" -o "$tmp" -w "%{http_code}")
    sz=$(stat -c %s "$tmp" 2>/dev/null || echo 0)
    echo "$name via $ep -> HTTP $code, $sz bytes"
    if [ "$code" = "200" ] && valid "$tmp"; then mv -f "$tmp" "$OUT/$name.json"; return 0; fi
    rm -f "$tmp"; sleep 20
  done
  echo "  FAILED $name"; return 1
}

for step in "$@"; do
  case "$step" in
    buildings) fetch buildings_bbox "$(q_buildings)";;
    yangihayot_layers) fetch yangihayot_layers "$(q_layers 3612030887)";;
    yangihayot_poi) fetch yangihayot_poi "$(q_poi 3612030887)";;
    sergeli_layers) fetch sergeli_layers "$(q_layers 3602447546)";;
    sergeli_poi) fetch sergeli_poi "$(q_poi 3602447546)";;
    walk) fetch walk_bbox "$(q_walk)";;
  esac
  sleep 3
done

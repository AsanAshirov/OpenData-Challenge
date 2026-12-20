"""OSM walking extras (footways, paths, service roads...) -> app/data/city/walk_extra.geojson.
Usage: python -I build_walk_layer.py <raw/osm_walk/walk_bbox.json> <app/data/city/walk_extra.geojson>
Coordinates are rounded to 6 decimals like the road layer, so shared OSM nodes match exactly when the graph is built."""
import json, sys, collections

src, dst = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))
feats, kinds = [], collections.Counter()
for el in d.get('elements', []):
    if el.get('type') != 'way' or 'geometry' not in el:
        continue
    cls = el.get('tags', {}).get('highway')
    if el.get('tags', {}).get('access') in ('private', 'no'):
        continue
    coords = [[round(p['lon'], 6), round(p['lat'], 6)] for p in el['geometry'] if p]
    if len(coords) < 2:
        continue
    kinds[cls] += 1
    feats.append({'type': 'Feature', 'properties': {'class': cls}, 'geometry': {'type': 'LineString', 'coordinates': coords}})
json.dump({'type': 'FeatureCollection', 'features': feats}, open(dst, 'w', encoding='utf-8'), separators=(',', ':'))
print(len(feats), dict(kinds.most_common()))

#!/usr/bin/env python
"""Map layers of the city as ready GeoJSON files, so that the map's worker reads them itself.

The page used to build these layers and hand them to the map as objects. MapLibre copies such an object value by
value on the page's thread before it reaches the worker: the 42 thousand cells froze the page for about two seconds
at every start, the street flows for another second. A file is fetched and parsed by the worker; the page stays free.

Inputs (app/data/tk, written by build_tashkent.py):  cells.json, sites.json, flows.json
Outputs (app/data/tk):
  cells.geojson         90 m cells with residents: a square each, with the walking metres and the heat anomaly
  poi.geojson           schools, kindergartens, clinics as points
  poi_sq.geojson        the same as 18 m squares (the prisms that stand above the roofs)
  flow_streets.geojson  street pieces with the children who walk along them to school
                        (pieces under 25 children are never drawn and are left out)
  flow_trips.json       the sampled home-to-school paths for the moving dots

  --tiles   also rebuild the building layer of the zoom 13 and 12 tiles from the zoom 14 tiles
            (uses build_tashkent.py and raw/centrum_heat)

Run:  python -I pipeline/build_map_layers.py [--tiles]
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TK = ROOT / 'app' / 'data' / 'tk'
MIN_POP = 3            # cells with fewer residents are not drawn
MIN_FLOW = 25          # the lowest number of children at which a street piece is drawn (the layer filter of the app)


def load(name):
    return json.loads((TK / name).read_text(encoding='utf-8'))


def square(lon, lat, half):
    dx, dy = half / (111320 * math.cos(math.radians(lat))), half / 111320
    a, b, c, d = f'{lon - dx:.6f}', f'{lat - dy:.6f}', f'{lon + dx:.6f}', f'{lat + dy:.6f}'
    return f'[[[{a},{b}],[{c},{b}],[{c},{d}],[{a},{d}],[{a},{b}]]]'


def write(name, feats):
    p = TK / name
    p.write_text('{"type":"FeatureCollection","features":[\n' + ',\n'.join(feats) + '\n]}', encoding='utf-8')
    print(f'{name}: {len(feats):,} features, {p.stat().st_size / 1e6:.1f} MB')


def cells():
    c = load('cells.json')
    dp, an = c.get('dp'), c.get('an')
    feats = []
    for i, p in enumerate(c['pop']):
        if p < MIN_POP:
            continue
        props = f'{{"i":{i},"p":{p},"ds":{c["ds"][i]},"dk":{c["dk"][i]},"dc":{c["dc"][i]},"dp":{dp[i] if dp else -1},"a":{(an[i] / 10 if an else 0):g}}}'
        feats.append(f'{{"type":"Feature","properties":{props},"geometry":{{"type":"Polygon","coordinates":{square(c["lon"][i], c["lat"][i], 42)}}}}}')
    write('cells.geojson', feats)


def sites():
    s = load('sites.json')
    pts, sqs = [], []
    for i, x in enumerate(s):
        props = json.dumps({'i': i, 'k': x['k'], 'kids': x.get('kids') or 0}, separators=(',', ':'))
        pts.append(f'{{"type":"Feature","properties":{props},"geometry":{{"type":"Point","coordinates":[{x["lon"]:.6f},{x["lat"]:.6f}]}}}}')
        sqs.append(f'{{"type":"Feature","properties":{props},"geometry":{{"type":"Polygon","coordinates":{square(x["lon"], x["lat"], 9)}}}}}')
    write('poi.geojson', pts)
    write('poi_sq.geojson', sqs)


def flows():
    f = load('flows.json')
    s, feats = f['seg'], []
    for i in range(0, len(s), 5):
        if s[i + 4] < MIN_FLOW:
            continue
        feats.append(f'{{"type":"Feature","properties":{{"f":{s[i + 4]}}},"geometry":{{"type":"LineString","coordinates":[[{s[i] / 1e5:.5f},{s[i + 1] / 1e5:.5f}],[{s[i + 2] / 1e5:.5f},{s[i + 3] / 1e5:.5f}]]}}}}')
    print(f'flows: {len(s) // 5:,} street pieces, {len(feats):,} with {MIN_FLOW} children or more')
    write('flow_streets.geojson', feats)
    p = TK / 'flow_trips.json'
    p.write_text(json.dumps({'note': f.get('note', ''), 'trips': f['trips']}, separators=(',', ':')), encoding='utf-8')
    print(f'flow_trips.json: {len(f["trips"]):,} paths, {p.stat().st_size / 1e6:.2f} MB')


def tiles():
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_tashkent as bt
    bt.fill_lower_zooms(bt.OUT / 'tiles')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    cells(); sites(); flows()
    if '--tiles' in sys.argv:
        tiles()

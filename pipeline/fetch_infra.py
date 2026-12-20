"""Fetch city-wide infrastructure of Tashkent from OpenStreetMap (Overpass API) for the analytics dashboard.

    python -I -X utf8 pipeline/fetch_infra.py

Writes two raw answers and SOURCES.md into raw/osm_tashkent_infra/ (the files are data, nothing in them is executed):
  lines.json  - power lines, cables, pipelines, substations, power plants, parking lots (full geometry)
  points.json - fuel stations, pharmacies, markets, hospitals, bus stops, metro and railway stations, charging points
The bounding box is the one of the city tiles (app/data/tk/city.json, "bounds").
Standard library only. build_dash.py reads these files; if they are missing, the dashboard goes without the OSM panels.
"""
import datetime
import json
import os
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.dirname(HERE)
OUT = os.path.join(DEMO, 'raw', 'osm_tashkent_infra')
# public Overpass instances, tried in this order; the first one that returns JSON wins and is written to SOURCES.md
ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
             'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
UA = 'opendata-demo-pipeline/0.1'


def bbox():
    with open(os.path.join(DEMO, 'app', 'data', 'tk', 'city.json'), encoding='utf-8') as f:
        w, s, e, n = json.load(f)['bounds']
    return f'{s:.4f},{w:.4f},{n:.4f},{e:.4f}'


def queries(b):
    return {
        'lines': f'''[out:json][timeout:150][maxsize:268435456];
(
 way["power"~"^(line|minor_line|cable)$"]({b});
 nwr["power"~"^(substation|plant)$"]({b});
 way["man_made"="pipeline"]({b});
 nwr["amenity"="parking"]({b});
);
out tags geom qt;''',
        'points': f'''[out:json][timeout:120];
(
 nwr["amenity"~"^(fuel|pharmacy|marketplace|hospital|charging_station|bus_station)$"]({b});
 node["highway"="bus_stop"]({b});
 nwr["railway"="station"]({b});
 node["station"="subway"]({b});
);
out tags center qt;''',
    }


def fetch(query):
    data = urllib.parse.urlencode({'data': query}).encode()
    last = None
    for attempt in range(2):
        for ep in ENDPOINTS:
            try:
                req = urllib.request.Request(ep, data=data, headers={'User-Agent': UA})
                with urllib.request.urlopen(req, timeout=60 if attempt == 0 and ep == ENDPOINTS[0] else 200) as r:
                    raw = r.read()
                js = json.loads(raw)
                if 'elements' not in js:
                    raise ValueError('no elements in the answer')
                return raw, ep, len(js['elements'])
            except Exception as e:  # noqa: BLE001 - any failure moves on to the next mirror
                last = f'{ep}: {e}'
                print('  failed', last, file=sys.stderr)
                time.sleep(4)
    raise SystemExit(f'Overpass did not answer: {last}')


def main():
    os.makedirs(OUT, exist_ok=True)
    b = bbox()
    rows = []
    for name, q in queries(b).items():
        print('query', name)
        raw, ep, n = fetch(q)
        with open(os.path.join(OUT, name + '.json'), 'wb') as f:
            f.write(raw)
        print(f'  {n} elements, {len(raw) / 1e6:.1f} MB from {ep}')
        rows.append((name, n, len(raw), ep, q))
    today = datetime.date.today().isoformat()
    with open(os.path.join(OUT, 'SOURCES.md'), 'w', encoding='utf-8') as f:
        f.write('# OpenStreetMap: infrastructure of Tashkent\n\n')
        f.write('Data (c) OpenStreetMap contributors, Open Database License (ODbL) 1.0.\n')
        f.write(f'Fetched {today} with `pipeline/fetch_infra.py` from the Overpass API; bounding box S,W,N,E = {b}.\n')
        f.write('OpenStreetMap is mapped by volunteers: power lines and parking lots are not complete.\n\n')
        for name, n, size, ep, q in rows:
            f.write(f'## {name}.json\n\n{n} elements, {size / 1e6:.1f} MB, endpoint {ep}\n\n```\n{q}\n```\n\n')
    print('done ->', OUT)


if __name__ == '__main__':
    main()

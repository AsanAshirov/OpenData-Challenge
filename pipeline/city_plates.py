"""Turn OSM line/point layers into polygons ("plates") so they can be extruded and lifted in the 3D view.
usage: python -I city_plates.py <city_dir> <area> [<area> ...]
writes <area>_roads_poly.geojson, <area>_water_poly.geojson, <area>_poi_poly.geojson"""
import sys, json, os
from shapely.geometry import shape, mapping, Point
from shapely.ops import transform, unary_union
from pyproj import Transformer
fwd = Transformer.from_crs(4326, 32642, always_xy=True).transform
inv = Transformer.from_crs(32642, 4326, always_xy=True).transform
WIDTH = dict(trunk=16, primary=13, secondary=11, tertiary=9, residential=6, living_street=5, unclassified=6, service=4, rail=5)
KIND = dict(school='school', kindergarten='kindergarten', clinic='clinic', hospital='clinic', doctors='clinic')

def rnd(geom):
    def r(c): return [r(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 6), round(c[1], 6)]
    m = mapping(geom); m['coordinates'] = r(m['coordinates']) if m['type'] != 'MultiPolygon' else [[r(ring) for ring in poly] for poly in m['coordinates']]
    return m
def explode(geom):
    return list(geom.geoms) if geom.geom_type in ('MultiPolygon', 'GeometryCollection') else [geom]
def save(path, feats):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'type': 'FeatureCollection', 'attribution': '© OpenStreetMap contributors (ODbL)', 'features': feats}, f, ensure_ascii=False, separators=(',', ':'))
    print(os.path.basename(path), len(feats), os.path.getsize(path), 'bytes')

d = sys.argv[1]
for area in sys.argv[2:]:
    load = lambda n: json.load(open(os.path.join(d, f'{area}_{n}.geojson'), encoding='utf-8'))['features']
    by = {}
    for f in load('roads'):
        c = f['properties'].get('class', 'residential')
        if c == 'subway': continue
        w = WIDTH.get(c, 5) * (0.7 if f['properties'].get('link') else 1)
        by.setdefault(c, []).append(transform(fwd, shape(f['geometry'])).buffer(w / 2, quad_segs=2, cap_style='flat'))
    feats = []
    for c, gs in by.items():
        u = unary_union(gs).simplify(1.0)
        for p in explode(u):
            if p.geom_type == 'Polygon' and p.area > 4: feats.append({'type': 'Feature', 'properties': {'class': c}, 'geometry': rnd(transform(inv, p))})
    save(os.path.join(d, f'{area}_roads_poly.geojson'), feats)
    ws = []
    for f in load('water'):
        g = transform(fwd, shape(f['geometry']))
        ws.append(g if g.geom_type in ('Polygon', 'MultiPolygon') else g.buffer(3, quad_segs=2))
    u = unary_union(ws).simplify(1.0)
    save(os.path.join(d, f'{area}_water_poly.geojson'), [{'type': 'Feature', 'properties': {}, 'geometry': rnd(transform(inv, p))} for p in explode(u) if p.geom_type == 'Polygon'])
    feats = []
    for f in load('poi'):
        pr = f['properties']; k = KIND.get(pr.get('type'))
        if not k: continue
        g = shape(f['geometry']); pt = g if g.geom_type == 'Point' else g.representative_point()
        circ = transform(inv, transform(fwd, pt).buffer(45, quad_segs=6))
        feats.append({'type': 'Feature', 'properties': {'kind': k, 'osm_type': pr.get('type'), 'name': pr.get('name') or pr.get('name_ru') or pr.get('name_uz') or '',
                      'lon': round(pt.x, 6), 'lat': round(pt.y, 6)}, 'geometry': rnd(circ)})
    save(os.path.join(d, f'{area}_poi_poly.geojson'), feats)

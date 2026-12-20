#!/usr/bin/env python
"""Whole-Tashkent layer for the 3D city view.

Inputs (raw/centrum_heat, copied from the team's Centrum Heat repository, all derived from OpenStreetMap):
  tiles/            vector tiles z12-14: every building with a height, every street piece
  walk_graph.parquet  street graph of the city, pieces of <= 100 m (EPSG:32642)
  sites.geojson     schools, kindergartens, clinics, hospitals (OSM points)
  grid90.json       90 m cells with modelled residents (district totals spread by building volume)
  parks.geojson, waterways.geojson
plus the detailed footways of the south of the city already in app/data/city (walk_extra and the two road files).

Outputs (app/data/tk):
  tiles/            the same tiles; every building gets an id and ws / wk / wc = walking metres
                    to the nearest school / kindergarten / clinic or hospital along the street network
  graph_*.bin       the street graph for the browser (CSR arrays)
  sites.json        facilities with the residents for whom each one is the nearest
  cells.json        residents and walking distances per 90 m cell
  city.json         shares of residents within 5 / 10 / 15 minutes by district, proposed school sites
  parks.geojson, water.geojson

Run:  python -I pipeline/build_tashkent.py
"""
import heapq
import json, re
import math
import shutil
import struct
import sys
import time
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely
from pyproj import Transformer
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'raw' / 'centrum_heat'
CITY = ROOT / 'app' / 'data' / 'city'
OUT = ROOT / 'app' / 'data' / 'tk'
TO_UTM = Transformer.from_crs(4326, 32642, always_xy=True)
TO_LL = Transformer.from_crs(32642, 4326, always_xy=True)

NOT_WALKABLE = {'rail', 'subway', 'light_rail', 'motorway'}
SPEED = 80.0                       # metres per minute, as in the app
BANDS = [400, 800, 1200]           # 5 / 10 / 15 minutes
SNAP_SITE = 150.0                  # a facility farther than this from any street is left out
SNAP_HOME = 300.0                  # same for buildings and cells
KINDS = {'school': 'school', 'kindergarten': 'kindergarten', 'clinic': 'clinic', 'hospital': 'clinic'}
DISTRICT_ID = {'Sergeli': 'toshkent_shahri/sirgali_tuman'}
# OpenStreetMap tags language courses, tutoring centres, music and sports schools as amenity=school too.
# A point counts as a general school if it has no name, or its name says school / maktab / a number and none of the words below.
NOT_SCHOOL = re.compile(r"educat|learning|learn cent|language|academy|o.?quv markaz|укув марказ|учебн|уч\. центр|ta.?lim markaz|imtihon|ielts|robo|coding|"
                        r"programming|dance|tennis|music|suzish|club|дюсш|развити|детский дом|orphanage|ijodiyot|texnikum|тгпу|автомото|bog.?cha", re.I)
IS_SCHOOL = re.compile(r"school|maktab|мактаб|школ|лице|litse|lyceum|gimnaz|гимназ|internat|интернат|martab|№|^\W*\d+\W*$", re.I)
NOT_KINDERGARTEN = re.compile(r"educat|learning|language|academy|o.?quv markaz|укув марказ|учебн|ielts|robo|coding|programming|dance|tennis|club", re.I)


def keep_site(kind, name):
    if kind == 'school':
        return not name or bool(IS_SCHOOL.search(name) and not NOT_SCHOOL.search(name))
    if kind == 'kindergarten':
        return not name or not NOT_KINDERGARTEN.search(name)
    return True


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def district_id(name):
    if name in DISTRICT_ID:
        return DISTRICT_ID[name]
    return 'toshkent_shahri/' + name.lower().replace("'", '').replace('ʻ', '').replace(' ', '_') + '_tuman'


# ---------------------------------------------------------------- street graph
def build_graph():
    a_parts, b_parts = [], []
    col = pq.read_table(RAW / 'walk_graph.parquet', columns=['geometry']).column('geometry').to_pylist()
    geoms = shapely.from_wkb(col)
    xy, idx = shapely.get_coordinates(geoms, return_index=True)
    lon, lat = TO_LL.transform(xy[:, 0], xy[:, 1])
    ll = np.column_stack([lon, lat])
    same = idx[1:] == idx[:-1]
    a_parts.append(ll[:-1][same]); b_parts.append(ll[1:][same])
    n_team = int(same.sum())
    for name in ['yangihayot_roads', 'sergeli_roads', 'walk_extra']:
        fc = json.loads((CITY / f'{name}.geojson').read_text(encoding='utf-8'))
        for f in fc['features']:
            if (f.get('properties') or {}).get('class') in NOT_WALKABLE:
                continue
            g = f['geometry']
            lines = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates'] if g['type'] == 'MultiLineString' else []
            for L in lines:
                arr = np.asarray(L, dtype=float)[:, :2]
                if len(arr) > 1:
                    a_parts.append(arr[:-1]); b_parts.append(arr[1:])
    A, B = np.vstack(a_parts), np.vstack(b_parts)
    pts = np.vstack([A, B])
    q = np.round(pts * 1e6).astype(np.int64)
    uq, inv = np.unique(q, axis=0, return_inverse=True)
    inv = inv.ravel()
    lonlat = uq / 1e6
    x, y = TO_UTM.transform(lonlat[:, 0], lonlat[:, 1])
    xy_n = np.column_stack([x, y])
    # the same OSM vertex can differ in the 6th decimal between the two sources: join nodes closer than 0.4 m
    pairs = cKDTree(xy_n).query_pairs(0.4, output_type='ndarray')
    if len(pairs):
        g = coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), shape=(len(xy_n), len(xy_n)))
        _, lab = connected_components(g, directed=False)
        first = np.full(lab.max() + 1, -1, dtype=np.int64)
        order = np.arange(len(lab))
        first[lab[::-1]] = order[::-1]
        rep = first[lab]
    else:
        rep = np.arange(len(xy_n))
    u, v = rep[inv[:len(A)]], rep[inv[len(A):]]
    w = np.hypot(xy_n[u, 0] - xy_n[v, 0], xy_n[u, 1] - xy_n[v, 1])
    keep = u != v
    u, v, w = u[keep], v[keep], w[keep]
    lo, hi = np.minimum(u, v), np.maximum(u, v)
    order = np.lexsort((w, hi, lo))
    lo, hi, w = lo[order], hi[order], w[order]
    firsts = np.ones(len(lo), dtype=bool)
    firsts[1:] = (lo[1:] != lo[:-1]) | (hi[1:] != hi[:-1])
    lo, hi, w = lo[firsts], hi[firsts], w[firsts]
    # keep the largest connected component: a footpath that OSM leaves unconnected must not trap a walker
    n_all = len(xy_n)
    g = coo_matrix((np.ones(len(lo)), (lo, hi)), shape=(n_all, n_all))
    _, lab = connected_components(g, directed=False)
    used = np.zeros(n_all, dtype=bool); used[lo] = True; used[hi] = True
    counts = np.bincount(lab[used])
    main = counts.argmax()
    in_main = (lab == main) & used
    new_id = np.full(n_all, -1, dtype=np.int64)
    new_id[in_main] = np.arange(in_main.sum())
    ek = in_main[lo]
    lo, hi, w = new_id[lo[ek]], new_id[hi[ek]], w[ek]
    w = np.maximum(w, 0.05)
    G = {'n': int(in_main.sum()), 'lonlat': lonlat[in_main], 'xy': xy_n[in_main], 'u': lo, 'v': hi, 'w': w}
    log(f"graph: {G['n']:,} nodes, {len(lo):,} edges, {w.sum() / 1000:,.0f} km; team segments {n_team:,}; "
        f"main component holds {in_main.sum() / used.sum():.1%} of nodes")
    G['tree'] = cKDTree(G['xy'])
    return G


def csr(G, extra_u=(), extra_v=(), extra_w=(), n=None):
    n = n or G['n']
    u = np.concatenate([G['u'], np.asarray(extra_u, dtype=np.int64)])
    v = np.concatenate([G['v'], np.asarray(extra_v, dtype=np.int64)])
    w = np.concatenate([G['w'], np.asarray(extra_w, dtype=float)])
    return coo_matrix((np.concatenate([w, w]), (np.concatenate([u, v]), np.concatenate([v, u]))), shape=(n, n)).tocsr()


def snap(G, lon, lat):
    x, y = TO_UTM.transform(np.asarray(lon, dtype=float), np.asarray(lat, dtype=float))
    d, i = G['tree'].query(np.column_stack([x, y]))
    return i, d


def nearest_facility(G, sites, tree=False):
    """Network distance from every node to the nearest facility of one kind, and which facility it is.
    With tree=True also the shortest-path tree: predecessor of every node on its way to the facility
    (an index >= n is the facility itself, src[index - n] is its number in `sites`)."""
    lon = np.array([s['lon'] for s in sites]); lat = np.array([s['lat'] for s in sites])
    node, d = snap(G, lon, lat)
    ok = d <= SNAP_SITE
    src = np.flatnonzero(ok)
    n = G['n']
    virt = n + np.arange(len(src))            # one extra node per facility, joined to its street node by the snap distance
    M = csr(G, virt, node[src], np.maximum(d[src], 0.05), n=n + len(src))
    dist, _, source = dijkstra(M, directed=False, indices=virt, min_only=True, return_predecessors=True)
    which = np.where(source[:n] >= n, src[np.clip(source[:n] - n, 0, len(src) - 1)], -1)
    if tree:
        return dist[:n], which, ok, {'dist': dist, 'pred': _, 'src': src}
    return dist[:n], which, ok


PARK_SNAP = 60.0                   # a point of a park edge farther than this from any street is not an entrance


def park_distance(G, M):
    """Network distance from every node to the nearest park or green area (Centrum Heat list from OSM, 0.5 ha and
    more, cemeteries left out). A park is entered anywhere along its edge: points every 40 m, snapped to the streets."""
    feats = json.loads((RAW / 'parks.geojson').read_text(encoding='utf-8'))['features']
    pts, used = [], 0
    for f in feats:
        if (f['properties'].get('kind') or '') == 'cemetery':
            continue
        ring = np.asarray(shapely.geometry.shape(f['geometry']).exterior.coords)[:, :2]
        x, y = TO_UTM.transform(ring[:, 0], ring[:, 1])
        line = shapely.LineString(np.column_stack([x, y]))
        at = np.linspace(0, line.length, max(4, int(line.length // 40)), endpoint=False)
        pts.append(shapely.get_coordinates(shapely.line_interpolate_point(line, at)))
        used += 1
    d, i = G['tree'].query(np.vstack(pts))
    nodes = np.unique(i[d <= PARK_SNAP])
    dist = dijkstra(M, directed=False, indices=nodes, min_only=True)
    log(f'parks: {used} green areas, {len(nodes):,} street nodes on their edges')
    return dist, used


FLOW_WALK_MAX = 2400.0             # 30 minutes: a child who lives farther is not counted as walking
FLOW_MIN = 25                      # children: quieter street pieces are not drawn
FLOW_TRIPS = 3200                  # sample of home-to-school paths for the animation


def school_flows(G, tree, schools, cell, kids):
    """Every child of 7-17 walks to the nearest school along the shortest path: children per street piece,
    children arriving at each school, and a sample of whole paths. A model, not a count."""
    n = G['n']
    dist, pred, src = tree['dist'], tree['pred'], tree['src']
    d_cell = cell['d'][:, 0]
    walk = np.isfinite(d_cell) & (d_cell <= FLOW_WALK_MAX) & (kids > 0)
    load = np.zeros(len(pred))
    np.add.at(load, cell['node'][walk], kids[walk])
    order = np.argsort(-dist[:n])
    order = order[np.isfinite(dist[order])]
    for u in order.tolist():                       # from the far ends towards the schools
        l = load[u]
        if l > 0:
            q = pred[u]
            if q >= 0:
                load[q] += l
    for k, si in enumerate(src):
        schools[si]['kids'] = int(round(load[n + k]))
    slon = np.array([schools[si]['lon'] for si in src]); slat = np.array([schools[si]['lat'] for si in src])
    u = np.flatnonzero((load[:n] >= FLOW_MIN) & (pred[:n] >= 0))
    q = pred[u]
    a = G['lonlat'][u]
    b = np.where((q < n)[:, None], G['lonlat'][np.minimum(q, n - 1)], np.column_stack([slon, slat])[np.clip(q - n, 0, len(src) - 1)])
    o = np.argsort(load[u])                        # busiest last: drawn on top
    u, a, b = u[o], a[o], b[o]
    E5 = lambda v: np.round(v * 1e5).astype(np.int64)
    seg = np.column_stack([E5(a[:, 0]), E5(a[:, 1]), E5(b[:, 0]), E5(b[:, 1]), np.round(load[u]).astype(np.int64)])
    rng = np.random.default_rng(7)
    cand = np.flatnonzero(walk & (d_cell >= 200))
    pick = rng.choice(cand, size=FLOW_TRIPS, replace=True, p=kids[cand] / kids[cand].sum())
    trips = []
    for c in pick.tolist():
        v, path = int(cell['node'][c]), []
        while 0 <= v < n:
            path.append(G['lonlat'][v]); v = int(pred[v])
        if v >= n:
            path.append((slon[v - n], slat[v - n]))
        if len(path) < 2:
            continue
        line = shapely.LineString(path).simplify(3e-5)
        trips.append([int(t) for t in np.round(shapely.get_coordinates(line) * 1e5).astype(np.int64).ravel()])
    fin = np.isfinite(d_cell)
    stats = {'kids': int(round(kids.sum())), 'walk15': int(round(kids[fin & (d_cell <= BANDS[2])].sum())),
             'walk30': int(round(kids[fin & (d_cell > BANDS[2]) & (d_cell <= FLOW_WALK_MAX)].sum())),
             'beyond30': int(round(kids[~fin | (d_cell > FLOW_WALK_MAX)].sum())),
             'mean_m': int(round(float((kids[walk] * d_cell[walk]).sum() / kids[walk].sum()))),
             'pieces': int(len(seg)), 'busiest': int(seg[-1, 4]) if len(seg) else 0, 'busiest_at': [round(float(a[-1, 0]), 5), round(float(a[-1, 1]), 5)] if len(seg) else None,
             'min_drawn': FLOW_MIN, 'walk_max_m': FLOW_WALK_MAX, 'trips': len(trips)}
    out = {'note': 'model: every child of 7-17 (census share of the district) walks to the nearest OSM school along streets; seg = lon1,lat1,lon2,lat2 (1e-5 deg), children; trips = sampled paths, lon,lat pairs (1e-5 deg)',
           'seg': seg.ravel().tolist(), 'trips': trips}
    (OUT / 'flows.json').write_text(json.dumps(out, separators=(',', ':')), encoding='utf-8')
    log('school flows:', json.dumps(stats))
    return stats


# ---------------------------------------------------------------- vector tiles (Mapbox Vector Tile spec 2.1)
def rv(buf, i):
    r = s = 0
    while True:
        b = buf[i]; i += 1
        r |= (b & 0x7F) << s
        if b < 0x80:
            return r, i
        s += 7


def wv(v):
    out = bytearray()
    while True:
        b = v & 0x7F; v >>= 7
        if v:
            out.append(b | 0x80)
        else:
            out.append(b); return bytes(out)


def fields(buf):
    i, n = 0, len(buf)
    while i < n:
        s = i
        key, i = rv(buf, i)
        f, wt = key >> 3, key & 7
        if wt == 0:
            v, i = rv(buf, i)
        elif wt == 2:
            ln, i = rv(buf, i); v = buf[i:i + ln]; i += ln
        elif wt == 5:
            v = buf[i:i + 4]; i += 4
        elif wt == 1:
            v = buf[i:i + 8]; i += 8
        else:
            raise ValueError(f'wire type {wt}')
        yield f, wt, v, buf[s:i]


def ld(field, payload):
    return wv(field << 3 | 2) + wv(len(payload)) + payload


def packed(buf):
    out, i, n = [], 0, len(buf)
    while i < n:
        v, i = rv(buf, i); out.append(v)
    return out


def centroid(geom):
    """Mean vertex of a polygon feature, tile units."""
    x = y = 0; sx = sy = 0.0; k = 0; i = 0; n = len(geom)
    while i < n:
        cmd = geom[i]; i += 1
        c, cnt = cmd & 7, cmd >> 3
        if c == 7:
            continue
        for _ in range(cnt):
            dx, dy = geom[i], geom[i + 1]; i += 2
            x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1)
            sx += x; sy += y; k += 1
    return (sx / k, sy / k) if k else (0.0, 0.0)


NEW_KEYS = ['ws', 'wk', 'wc', 'wp']
_next_id = [1]


def rebuild_buildings(layer_fields, z, tx, ty, lookup, stats):
    keys = [bytes(v).decode() for f, _, v, _ in layer_fields if f == 3]
    n_values = sum(1 for f, _, _, _ in layer_fields if f == 4)
    extent = next((v for f, _, v, _ in layer_fields if f == 5), 4096)
    feats = []
    for f, _, v, _ in layer_fields:
        if f != 2:
            continue
        fid, tags, other, geom = None, [], [], []
        for ff, _, vv, rr in fields(v):
            if ff == 1:
                fid = vv
            elif ff == 2:
                tags = packed(vv)
            elif ff == 4:
                geom = packed(vv); other.append(rr)
            else:
                other.append(rr)
        feats.append((fid, tags, other, centroid(geom)))
    if not feats:
        return None
    c = np.array([ft[3] for ft in feats])
    px = (tx + c[:, 0] / extent) / 2 ** z
    py = (ty + c[:, 1] / extent) / 2 ** z
    lon = px * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * py))))
    dists = lookup(lon, lat)                       # (n, 3) metres, nan = no data
    if stats is not None:
        inside = (c[:, 0] >= 0) & (c[:, 0] < extent) & (c[:, 1] >= 0) & (c[:, 1] < extent)
        stats.append((lon[inside], lat[inside], dists[inside]))
    k0 = len(keys)
    new_vals = {}
    out_feats = []
    for (fid, tags, other, _), dd in zip(feats, dists):
        tags = list(tags)
        for j in range(len(NEW_KEYS)):
            if not np.isfinite(dd[j]):
                continue
            m = int(min(6000, round(dd[j] / 10) * 10))
            vi = new_vals.setdefault(m, n_values + len(new_vals))
            tags += [k0 + j, vi]
        if fid is None:
            fid = _next_id[0]; _next_id[0] += 1
        body = wv(1 << 3) + wv(fid) + ld(2, b''.join(wv(t) for t in tags)) + b''.join(bytes(o) for o in other)
        out_feats.append(ld(2, body))
    out = bytearray()
    it = iter(out_feats)
    for f, _, _, raw in layer_fields:
        out += next(it) if f == 2 else bytes(raw)
    for k in NEW_KEYS:
        out += ld(3, k.encode())
    for m in new_vals:                                # dict keeps insertion order = index order
        out += ld(4, wv(5 << 3) + wv(m))
    return bytes(out)


def process_tiles(lookup):
    src, dst = RAW / 'tiles', OUT / 'tiles'
    if dst.exists():
        shutil.rmtree(dst)
    stats, n_tiles, n_feat = [], 0, 0
    for p in sorted(src.rglob('*.pbf')):
        z, tx, ty = int(p.parts[-3]), int(p.parts[-2]), int(p.stem)
        data = p.read_bytes()
        out = bytearray()
        for f, wt, v, raw in fields(data):
            if f == 3 and wt == 2:
                lf = list(fields(v))
                name = next(bytes(vv).decode() for ff, _, vv, _ in lf if ff == 1)
                if name == 'buildings':
                    nb = rebuild_buildings(lf, z, tx, ty, lookup, stats if z == 14 else None)
                    if nb is not None:
                        out += ld(3, nb); n_feat += sum(1 for ff, _, _, _ in lf if ff == 2)
                        continue
            out += bytes(raw)
        q = dst / str(z) / str(tx)
        q.mkdir(parents=True, exist_ok=True)
        (q / f'{ty}.pbf').write_bytes(bytes(out))
        n_tiles += 1
    meta = json.loads((src / 'metadata.json').read_text(encoding='utf-8'))
    for L in meta['vector_layers']:
        if L['id'] == 'buildings':
            L['fields'].update({'ws': 'walking metres to the nearest school along streets (10 m steps, absent = no street within 300 m)',
                                'wk': 'same, nearest kindergarten', 'wc': 'same, nearest clinic or hospital', 'wp': 'same, nearest park or green area of 0.5 ha and more'})
    (dst / 'metadata.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding='utf-8')
    log(f'tiles: {n_tiles} files, {n_feat:,} building features rewritten')
    stub_tiles(dst)
    fill_lower_zooms(dst)
    lon = np.concatenate([s[0] for s in stats]); lat = np.concatenate([s[1] for s in stats]); d = np.vstack([s[2] for s in stats])
    return lon, lat, d


def tile_range():
    """The zoom-12 tile rectangle of the source tiles, and its bounds in degrees."""
    xs = sorted(int(p.name) for p in (RAW / 'tiles' / '12').iterdir())
    ys = sorted(int(p.stem) for p in (RAW / 'tiles' / '12').rglob('*.pbf'))
    x0, x1, y0, y1 = xs[0], xs[-1] + 1, ys[0], ys[-1] + 1
    lat = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 4096))))
    return (x0, x1, y0, y1), [round(x0 / 4096 * 360 - 180 + 1e-4, 5), round(lat(y1) + 1e-4, 5), round(x1 / 4096 * 360 - 180 - 1e-4, 5), round(lat(y0) - 1e-4, 5)]


def stub_tiles(dst):
    """Empty tiles for the corners of the rectangle that hold no data, so the map never asks for a missing file."""
    (x0, x1, y0, y1), _ = tile_range()
    n = 0
    for z in (12, 13, 14):
        k = 2 ** (z - 12)
        for x in range(x0 * k, x1 * k):
            for y in range(y0 * k, y1 * k):
                q = dst / str(z) / str(x) / f'{y}.pbf'
                if not q.exists():
                    q.parent.mkdir(parents=True, exist_ok=True); q.write_bytes(b''); n += 1
    log(f'tiles: {n} empty stubs added')


# ---------------------------------------------------------------- every building at the lower zooms too
# The source tiles thin the buildings out below zoom 14 (6.8 thousand at zoom 12). The map should show the whole
# city, so the building layer of the zoom 13 and 12 tiles is rebuilt from the zoom 14 tiles under them.
# Zoom 13 gets every building. Zoom 12 gets the large and the tall ones (about a third): a view at that zoom covers
# most of the city, and 150 thousand buildings take the browser over ten seconds to prepare. The small houses are
# drawn there as 90 m blocks coloured the same way (the cells layer of the app).
Z12_MIN_AREA = 250.0               # m2 of footprint
Z12_MIN_HEIGHT = 9.0               # metres


def value_number(b):
    """A number out of a vector-tile Value message (None for strings and booleans)."""
    for a, _, c, _ in fields(b):
        if a == 3:
            return struct.unpack('<d', bytes(c))[0]
        if a == 2:
            return struct.unpack('<f', bytes(c))[0]
        if a in (4, 5):
            return float(c)
        if a == 6:
            return float((c >> 1) ^ -(c & 1))
    return None


def rings(geom):
    out, x, y, i, n = [], 0, 0, 0, len(geom)
    while i < n:
        cmd = geom[i]; i += 1
        c, cnt = cmd & 7, cmd >> 3
        if c == 7:
            continue
        if c == 1:
            out.append([])
        for _ in range(cnt):
            dx, dy = geom[i], geom[i + 1]; i += 2
            x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1)
            out[-1].append((x, y))
    return out


def encode_rings(rs):
    out, x, y = [], 0, 0
    zz = lambda v: (v << 1) ^ (v >> 63)
    for r in rs:
        out += [1 << 3 | 1, zz(r[0][0] - x), zz(r[0][1] - y), (len(r) - 1) << 3 | 2]
        x, y = r[0]
        for px, py in r[1:]:
            out += [zz(px - x), zz(py - y)]; x, y = px, py
        out.append(1 << 3 | 7)
    return b''.join(wv(v) for v in out)


def ring_area(r):
    return abs(sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))) / 2


def merged_buildings(dst, z, X, Y):
    """Building layer of tile z/X/Y made of the zoom-14 tiles under it (None if they hold no buildings)."""
    k = 2 ** (14 - z)
    keys, kidx, vals, vidx, feats = [], {}, [], {}, []
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (Y + 0.5) / 2 ** z))))
    m_per_unit = 40075016.686 * math.cos(math.radians(lat)) / 2 ** 14 / 4096
    for i in range(k):
        for j in range(k):
            q = dst / '14' / str(X * k + i) / f'{Y * k + j}.pbf'
            data = q.read_bytes() if q.exists() else b''
            for f, wt, v, _ in fields(data):
                if f != 3 or wt != 2:
                    continue
                lf = list(fields(v))
                if next(bytes(vv).decode() for ff, _, vv, _ in lf if ff == 1) != 'buildings':
                    continue
                ck = [bytes(vv).decode() for ff, _, vv, _ in lf if ff == 3]
                cv = [bytes(vv) for ff, _, vv, _ in lf if ff == 4]
                ext = next((vv for ff, _, vv, _ in lf if ff == 5), 4096)
                hk = ck.index('height_m') if 'height_m' in ck else -1
                for ff, _, vv, _ in lf:
                    if ff != 2:
                        continue
                    fid, tags, geom = None, [], []
                    for a, _, b, _ in fields(vv):
                        if a == 1:
                            fid = b
                        elif a == 2:
                            tags = packed(b)
                        elif a == 4:
                            geom = packed(b)
                    rs = rings(geom)
                    if not rs:
                        continue
                    cx, cy = centroid(geom)
                    if not (0 <= cx < ext and 0 <= cy < ext):
                        continue                      # the piece lies in the buffer: the neighbouring tile holds this building
                    if z == 12 and ring_area(rs[0]) * m_per_unit ** 2 < Z12_MIN_AREA:
                        h = next((value_number(cv[tags[a + 1]]) for a in range(0, len(tags), 2) if tags[a] == hk), None)
                        if h is None or h < Z12_MIN_HEIGHT:
                            continue
                    out = []
                    for r in rs:
                        pts = []
                        for x, y in r:
                            pt = (round((x + i * ext) / k), round((y + j * ext) / k))
                            if not pts or pts[-1] != pt:
                                pts.append(pt)
                        if len(pts) > 1 and pts[0] == pts[-1]:
                            pts.pop()
                        if len(pts) >= 3 and ring_area(pts) > 0:
                            out.append(pts)
                    if not out:
                        continue
                    nt = []
                    for a in range(0, len(tags), 2):
                        key, val = ck[tags[a]], cv[tags[a + 1]]
                        if key not in kidx:
                            kidx[key] = len(keys); keys.append(key)
                        if val not in vidx:
                            vidx[val] = len(vals); vals.append(val)
                        nt += [kidx[key], vidx[val]]
                    body = (wv(1 << 3) + wv(fid) if fid is not None else b'') + ld(2, b''.join(wv(t) for t in nt)) + wv(3 << 3) + wv(3) + ld(4, encode_rings(out))
                    feats.append(ld(2, body))
    if not feats:
        return None, 0
    layer = wv(15 << 3) + wv(2) + ld(1, b'buildings') + b''.join(feats) + b''.join(ld(3, x.encode()) for x in keys) + b''.join(ld(4, x) for x in vals) + wv(5 << 3) + wv(4096)
    return layer, len(feats)


def fill_lower_zooms(dst):
    (x0, x1, y0, y1), _ = tile_range()
    for z in (13, 12):
        k, n, size, big = 2 ** (z - 12), 0, 0, 0
        for X in range(x0 * k, x1 * k):
            for Y in range(y0 * k, y1 * k):
                layer, cnt = merged_buildings(dst, z, X, Y)
                q = dst / str(z) / str(X) / f'{Y}.pbf'
                data = q.read_bytes() if q.exists() else b''
                out = bytearray()
                for f, wt, v, raw in fields(data):     # keep every layer but the thinned buildings
                    if f == 3 and wt == 2 and next(bytes(vv).decode() for ff, _, vv, _ in fields(v) if ff == 1) == 'buildings':
                        continue
                    out += bytes(raw)
                if layer is not None:
                    out += ld(3, layer)
                q.parent.mkdir(parents=True, exist_ok=True); q.write_bytes(bytes(out))
                n += cnt; size += len(out); big = max(big, len(out))
        log(f'tiles: zoom {z} rebuilt from zoom 14: {n:,} buildings, {size / 1e6:.1f} MB, largest {big / 1e3:.0f} KB')


# ---------------------------------------------------------------- where a new school would reach most people
def ball(off, nbr, wgt, src, cap):
    dist = {src: 0.0}
    heap = [(0.0, src)]
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist.get(u, 1e18):
            continue
        for k in range(off[u], off[u + 1]):
            nd = d + wgt[k]
            if nd <= cap and nd < dist.get(nbr[k], 1e18):
                dist[nbr[k]] = nd; heapq.heappush(heap, (nd, nbr[k]))
    return dist


def propose_schools(G, M, cell, k=10):
    """Greedy maximum coverage: points that bring the most residents now beyond 15 minutes within 15 minutes."""
    far = np.flatnonzero((cell['pop'] > 0) & np.isfinite(cell['snap_d']) & ~(cell['d'][:, 0] <= BANDS[2]))
    if not len(far):
        return []
    off, nbr, wgt = M.indptr, M.indices, M.data
    by_node = {}
    for ci in far:
        by_node.setdefault(int(cell['node'][ci]), []).append(int(ci))
    # candidates: one per 270 m lattice bin among the far cells (the one with most residents)
    x, y = G['xy'][cell['node'][far], 0], G['xy'][cell['node'][far], 1]
    bins = {}
    for ci, bx, by in zip(far, (x // 270).astype(int), (y // 270).astype(int)):
        if (bx, by) not in bins or cell['pop'][ci] > cell['pop'][bins[(bx, by)]]:
            bins[(bx, by)] = int(ci)
    cands = list(bins.values())
    log(f'school sites: {len(far):,} far cells with {cell["pop"][far].sum():,.0f} residents, {len(cands):,} candidate points')
    cover = []
    for ci in cands:
        reach = ball(off, nbr, wgt, int(cell['node'][ci]), BANDS[2])
        got = [c for node, d in reach.items() for c in by_node.get(node, ()) if d + cell['snap_d'][c] <= BANDS[2]]
        cover.append(np.array(got, dtype=np.int64))
    left = np.zeros(len(cell['pop']), dtype=bool); left[far] = True
    picks = []
    for _ in range(k):
        gains = [cell['pop'][c[left[c]]].sum() if len(c) else 0.0 for c in cover]
        b = int(np.argmax(gains))
        if gains[b] < 50:
            break
        ci = cands[b]
        node = int(cell['node'][ci])
        picks.append({'lon': round(float(G['lonlat'][node, 0]), 6), 'lat': round(float(G['lonlat'][node, 1]), 6),
                      'pop': int(round(gains[b])), 'district': cell['district'][ci]})
        left[cover[b]] = False
    return picks


# ---------------------------------------------------------------- main
def write_outlines():
    """District outlines of the city (OpenStreetMap, as in Centrum Heat): the country map uses simplified ones."""
    src = json.loads((RAW / 'districts.geojson').read_text(encoding='utf-8'))['features']
    rnd = lambda c: [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]
    feats = [{'type': 'Feature', 'properties': {'geo_id': district_id(f['properties']['name'])},
              'geometry': {'type': f['geometry']['type'], 'coordinates': rnd(f['geometry']['coordinates'])}} for f in src]
    (OUT / 'districts.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}, separators=(',', ':')), encoding='utf-8')
    log(f'districts.geojson: {len(feats)} outlines')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    G = build_graph()
    M = csr(G)

    raw_sites = json.loads((RAW / 'sites.geojson').read_text(encoding='utf-8'))['features']
    sites, dropped = [], {}
    for f in raw_sites:
        p = f['properties']
        if p['kind'] not in KINDS:
            continue
        if not keep_site(p['kind'], p.get('name') or ''):
            dropped[p['kind']] = dropped.get(p['kind'], 0) + 1
            continue
        lon, lat = f['geometry']['coordinates'][:2]
        sites.append({'id': p['id'], 'k': KINDS[p['kind']], 'sub': p['kind'], 'n': p.get('name') or '', 'd': district_id(p['district']) if p.get('district') else None,
                      'lon': round(lon, 6), 'lat': round(lat, 6), 'a': p.get('anomaly_c'), 'c': p.get('canopy')})
    order = ['school', 'kindergarten', 'clinic']
    log('left out as not general schools / kindergartens (by name):', dropped)
    node_d, node_which, by_kind = [], [], []
    for kind in order:
        ss = [s for s in sites if s['k'] == kind]
        if kind == 'school':
            d, which, ok, school_tree = nearest_facility(G, ss, tree=True)
        else:
            d, which, ok = nearest_facility(G, ss)
        node_d.append(d); node_which.append(which); by_kind.append(ss)
        log(f'{kind}: {len(ss)} in OSM, {int(ok.sum())} within {SNAP_SITE:.0f} m of a street')
    park_d, n_parks = park_distance(G, M)
    node_d = np.column_stack(node_d + [park_d])        # columns: school, kindergarten, clinic, park

    def lookup(lon, lat):
        i, sd = snap(G, lon, lat)
        d = node_d[i] + sd[:, None]
        d[sd > SNAP_HOME] = np.nan
        d[~np.isfinite(d)] = np.nan
        return d

    # --- residents per 90 m cell
    g90 = json.loads((RAW / 'grid90.json').read_text(encoding='utf-8'))
    pop = np.array(g90['population'], dtype=float)
    clon, clat = np.array(g90['lon']), np.array(g90['lat'])
    cnode, csnap = snap(G, clon, clat)
    cd = node_d[cnode] + csnap[:, None]
    nodata = csnap > SNAP_HOME
    cd[nodata] = np.nan
    cdist = [g90['districts'][i] for i in g90['district']]
    cell = {'pop': pop, 'node': cnode, 'snap_d': np.where(nodata, np.inf, csnap), 'd': cd, 'district': [district_id(n) for n in cdist]}

    def shares(mask):
        p = pop[mask]; d = cd[mask]
        tot = p[np.isfinite(d[:, 0])].sum()
        out = {'pop_model': int(round(p.sum())), 'pop_no_street': int(round(p.sum() - tot))}
        for j, kind in enumerate(order + ['park']):
            dj = d[:, j]
            out[kind] = [round(float(p[dj <= b].sum() / tot), 4) if tot else None for b in BANDS]
            fin = np.isfinite(dj) & (p > 0)
            if fin.any():
                o = np.argsort(dj[fin]); cw = np.cumsum(p[fin][o])
                out[kind + '_median_min'] = round(float(dj[fin][o][np.searchsorted(cw, cw[-1] / 2)] / SPEED), 1)
        out['park_300'] = round(float(p[d[:, 3] <= 300].sum() / tot), 4) if tot else None
        # the 15-minute city of a family: how many of school, kindergarten, clinic and park are within 15 minutes
        cnt = (d <= BANDS[2]).sum(axis=1)
        street = np.isfinite(d[:, 0])
        out['m15'] = [round(float(p[street & (cnt == k)].sum() / tot), 4) if tot else None for k in range(5)]
        return out

    districts = {}
    dnames = np.array(cdist)
    for name in g90['districts']:
        districts[district_id(name)] = shares(dnames == name)
    city = shares(np.ones(len(pop), dtype=bool))

    # --- residents for whom each facility is the nearest (within 15 minutes, and at any distance)
    for j, kind in enumerate(order):
        which = node_which[j][cnode]
        dj = cd[:, j]
        ok = (which >= 0) & np.isfinite(dj)
        near = np.bincount(which[ok & (dj <= BANDS[2])], weights=pop[ok & (dj <= BANDS[2])], minlength=len(by_kind[j]))
        anyd = np.bincount(which[ok], weights=pop[ok], minlength=len(by_kind[j]))
        for s, a, b in zip(by_kind[j], near, anyd):
            s['p15'] = int(round(a)); s['pn'] = int(round(b))

    # --- buildings: rewrite the tiles, count by district
    blon, blat, bd = process_tiles(lookup)
    dfc = json.loads((RAW / 'districts.geojson').read_text(encoding='utf-8'))['features']
    polys = [shapely.geometry.shape(f['geometry']) for f in dfc]
    tree = shapely.STRtree(polys)
    pi, gi = tree.query(shapely.points(blon, blat), predicate='within')
    bdist = np.full(len(blon), -1); bdist[pi] = gi
    for k, f in enumerate(dfc):
        m = bdist == k
        did = district_id(f['properties']['name'])
        districts[did]['buildings'] = int(m.sum())
        districts[did]['buildings_far_school'] = int((m & ~(bd[:, 0] <= BANDS[2])).sum())
    city['buildings'] = int(len(blon)); city['buildings_in_districts'] = int((bdist >= 0).sum())
    city['buildings_far_school'] = int((~(bd[:, 0] <= BANDS[2]) & (bdist >= 0)).sum())
    log(f"buildings: {len(blon):,} in the tiles, {city['buildings_in_districts']:,} inside the 12 districts")

    picks = propose_schools(G, M, cell)

    # --- children of school age per cell: the census share of 7-17 of the district, scaled to its census population
    census = {x['id']: x for x in json.loads((ROOT / 'app' / 'data' / 'districts.json').read_text(encoding='utf-8'))['districts']}
    kids = np.zeros(len(pop))
    cdid = np.array(cell['district'])
    for did in set(cell['district']):
        m = cdid == did
        c = census.get(did)
        if c and pop[m].sum() > 0:
            kids[m] = pop[m] * (c['pop'] / pop[m].sum()) * c['share_7_17']
    flow = school_flows(G, school_tree, by_kind[0], cell, kids)
    flow['by_district'] = {}
    for did in sorted(set(cell['district'])):
        m = cdid == did
        ds_, k_ = cd[m, 0], kids[m]
        st = np.isfinite(ds_)                      # cells with a street nearby: the shares are taken among them, as for residents
        base = k_[st].sum() or 1.0
        flow['by_district'][did] = {'kids': int(round(k_.sum())), 'far15': int(round(k_.sum() * (1 - k_[st & (ds_ <= BANDS[2])].sum() / base))),
                                    'beyond30': int(round(k_.sum() * (1 - k_[st & (ds_ <= FLOW_WALK_MAX)].sum() / base)))}
    far15 = sum(v['far15'] for v in flow['by_district'].values()); b30 = sum(v['beyond30'] for v in flow['by_district'].values())
    flow.update({'walk15': flow['kids'] - far15, 'walk30': far15 - b30, 'beyond30': b30})

    # --- outputs
    keep = pop > 0
    r10 = lambda a: [int(round(v / 10) * 10) if np.isfinite(v) else -1 for v in a]
    cells = {'cell_m': 90, 'note': 'residents: district totals spread by building volume (Centrum Heat model); d*: walking metres along streets, -1 = no street within 300 m',
             'districts': [district_id(n) for n in g90['districts']],
             'lon': [round(v, 5) for v in clon[keep]], 'lat': [round(v, 5) for v in clat[keep]],
             'pop': [int(round(v)) for v in pop[keep]], 'di': [int(v) for v in np.array(g90['district'])[keep]],
             'ds': r10(cd[keep, 0]), 'dk': r10(cd[keep, 1]), 'dc': r10(cd[keep, 2]), 'dp': r10(cd[keep, 3])}
    (OUT / 'cells.json').write_text(json.dumps(cells, separators=(',', ':')), encoding='utf-8')
    (OUT / 'sites.json').write_text(json.dumps(sites, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    meta = {'generated': time.strftime('%Y-%m-%d'), 'speed_m_per_min': SPEED, 'bands_m': BANDS,
            'graph': {'nodes': G['n'], 'edges': int(len(G['u'])), 'km': round(float(G['w'].sum() / 1000))},
            'facilities': {k: len(v) for k, v in zip(order, by_kind)}, 'parks': n_parks, 'facilities_left_out': dropped, 'city': city, 'districts': districts, 'school_sites': picks, 'flow': flow,
            'bounds': [69.1218, 41.16355, 69.47714, 41.4225], 'tile_bounds': tile_range()[1]}
    (OUT / 'city.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding='utf-8')
    write_outlines()

    # street graph for the browser: CSR, both directions
    off = M.indptr.astype('<u4'); nbr = M.indices.astype('<u4')
    wgt = np.minimum(np.round(M.data * 10), 65535).astype('<u2')
    (OUT / 'graph_nodes.bin').write_bytes(np.round(G['lonlat'] * 1e6).astype('<i4').tobytes())
    (OUT / 'graph_off.bin').write_bytes(off.tobytes())
    (OUT / 'graph_nbr.bin').write_bytes(nbr.tobytes())
    (OUT / 'graph_w.bin').write_bytes(wgt.tobytes())

    parks = json.loads((RAW / 'parks.geojson').read_text(encoding='utf-8'))
    for f in parks['features']:
        p = f['properties']
        f['properties'] = {'name': p.get('name'), 'kind': p.get('kind'), 'area_ha': p.get('area_ha'), 'canopy': p.get('canopy')}
    (OUT / 'parks.geojson').write_text(json.dumps(parks, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    water = json.loads((RAW / 'waterways.geojson').read_text(encoding='utf-8'))
    water['features'] = [{'type': 'Feature', 'properties': {'kind': f['properties'].get('waterway'), 'name': f['properties'].get('name')},
                          'geometry': {'type': 'LineString', 'coordinates': [[round(c[0], 6), round(c[1], 6)] for c in f['geometry']['coordinates']]}}
                         for f in water['features'] if f['properties'].get('waterway') in ('river', 'canal', 'stream', 'drain')]
    (OUT / 'water.geojson').write_text(json.dumps(water, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    log('city:', json.dumps(city, ensure_ascii=False))
    for k, v in districts.items():
        log(k.split('/')[1], v['school'], v.get('school_median_min'), v['pop_model'], v.get('buildings'), v.get('buildings_far_school'))
    log('school sites:', picks)
    for p in sorted(OUT.rglob('*')):
        if p.is_file() and p.parent == OUT:
            log(f'  {p.name}: {p.stat().st_size / 1024:,.0f} KB')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()

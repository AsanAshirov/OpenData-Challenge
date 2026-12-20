"""Assemble app/data/tk/dash.json: everything the analytics dashboard of Tashkent shows, in one small file.

    python -I -X utf8 pipeline/build_dash.py [<Opendata/data>]

Reads (all inside the project unless noted):
  app/data/districts.json                  census 2026, school register, SIAT, registers (build_indicators.py)
  app/data/tk/city.json, cells.json, sites.json, aef.json, districts.geojson   the city model (build_tashkent.py, aef_*.py)
  pipeline/out/pop_history_long.csv        births, deaths, migration by year (build_siat_outputs.py)        optional
  pipeline/out/health_siat_long.csv        doctors, beds, clinics by year (build_siat_outputs.py)            optional
  <Opendata/data>/processed/siat_energy_district_long.csv        gas and heating in dwellings by year        optional
  <Opendata/data>/processed/census2026_district_age_sex.csv      five-year age groups by sex                 optional
  raw/osm_tashkent_infra/lines.json, points.json   OpenStreetMap (fetch_infra.py)                            optional
<Opendata/data> defaults to ../data next to the Demo folder. A missing optional input leaves its panel out.
Standard library only. Coordinates in the output are whole units of 10 m east and north of the south-west corner.
"""
import csv
import datetime
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.dirname(HERE)
DATA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(DEMO), 'data')
TK = os.path.join(DEMO, 'app', 'data', 'tk')
OUT = os.path.join(TK, 'dash.json')

POP_YEARS = list(range(2010, 2027))
FC_YEARS = list(range(2027, 2036))
VITAL_YEARS = list(range(2010, 2026))
KINDS = ['school', 'kindergarten', 'clinic', 'park']
AGES = ['0-4', '5-9', '10-14', '15-19', '20-24', '25-29', '30-34', '35-39', '40-44', '45-49', '50-54', '55-59',
        '60-64', '65-69', '70-74', '75-79', '80-84', '85 and over']
V_CLASSES = ['220', '110', '35', 'low', 'na']     # kV: 220 and above, 110, 35, below 35, not tagged


def jload(*p):
    with open(os.path.join(*p), encoding='utf-8') as f:
        return json.load(f)


def rows(path):
    if not os.path.exists(path):
        print('  (missing, panel left out)', os.path.relpath(path, DEMO))
        return []
    with open(path, encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))


def num(x):
    try:
        v = float(x)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def rnd(v, d=0):
    if v is None:
        return None
    return int(round(v)) if d == 0 else round(v, d)


# ---------------------------------------------------------------- geometry
def ring_area(r):
    return abs(sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1))) / 2


def dp(pts, tol):
    """Douglas-Peucker on a list of (x, y)."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        n = math.hypot(dx, dy) or 1e-9
        best, at = 0.0, -1
        for i in range(a + 1, b):
            d = abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / n
            if d > best:
                best, at = d, i
        if best > tol and at > 0:
            keep[at] = True
            stack.append((a, at))
            stack.append((at, b))
    return [p for p, k in zip(pts, keep) if k]


def dp_ring(ring, tol):
    """A closed ring has no chord to measure from, so it is cut at the vertex farthest from the first one."""
    far = max(range(len(ring)), key=lambda i: math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]))
    return dp(ring[:far + 1], tol) + dp(ring[far:], tol)[1:]


def inside(x, y, ring):
    c = False
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


# ---------------------------------------------------------------- inputs
dj = jload(DEMO, 'app', 'data', 'districts.json')
city = jload(TK, 'city.json')
aef = jload(TK, 'aef.json')
cells = jload(TK, 'cells.json')
sites = jload(TK, 'sites.json')
gj = jload(TK, 'districts.geojson')

D = sorted((d for d in dj['districts'] if d['id'].startswith('toshkent_shahri/')), key=lambda d: d['id'])
IDS = [d['id'] for d in D]
IX = {i: k for k, i in enumerate(IDS)}
assert len(D) == 12, len(D)

# projection: 10 m units from the south-west corner of the districts
rings_ll = {}
for f in gj['features']:
    g = f['geometry']
    polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    outer = max((p[0] for p in polys), key=lambda r: len(r))
    rings_ll[f['properties']['geo_id']] = outer
W = min(p[0] for r in rings_ll.values() for p in r)
S_ = min(p[1] for r in rings_ll.values() for p in r)
E = max(p[0] for r in rings_ll.values() for p in r)
N = max(p[1] for r in rings_ll.values() for p in r)
LAT0 = (S_ + N) / 2
KX = math.cos(math.radians(LAT0)) * 11132.0
KY = 11057.4


def xy(lon, lat):
    return ((lon - W) * KX, (lat - S_) * KY)


RING = {i: [xy(*p[:2]) for p in rings_ll[i]] for i in IDS}          # full rings in 10 m units, closed
BOX = {i: (min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)) for i, r in RING.items()}


def district_at(x, y):
    for i in IDS:
        b = BOX[i]
        if b[0] <= x <= b[2] and b[1] <= y <= b[3] and inside(x, y, RING[i]):
            return IX[i]
    return -1


# ---------------------------------------------------------------- series from the long tables
hist = {}        # (geo_id, indicator) -> {year: value}
for r in rows(os.path.join(DEMO, 'pipeline', 'out', 'pop_history_long.csv')):
    if r['geo_id'] in IX and r['indicator'] in ('births', 'deaths', 'net_migration'):
        hist.setdefault((r['geo_id'], r['indicator']), {})[int(r['year'])] = num(r['value'])
health = {}
for r in rows(os.path.join(DEMO, 'pipeline', 'out', 'health_siat_long.csv')):
    if r.get('geo_id') in IX:
        health.setdefault((r['geo_id'], r['indicator']), {})[int(r['year'])] = num(r['value'])
SOATO = {d['soato']: d['id'] for d in D}
energy = {}
energy_city = {}
for r in rows(os.path.join(DATA, 'processed', 'siat_energy_district_long.csv')):
    key = 'gas' if r['siat_id'] == '1243' else 'heating' if r['siat_id'] == '3197' else None
    if not key:
        continue
    if r['soato'] in SOATO:
        energy.setdefault((SOATO[r['soato']], key), {})[int(r['year'])] = num(r['value'])
    elif r['soato'] == '1726':
        energy_city.setdefault(key, {})[int(r['year'])] = num(r['value'])
ages = {}
for r in rows(os.path.join(DATA, 'processed', 'census2026_district_age_sex.csv')):
    if r['geo_id'] in IX and r['age_group'] in AGES and r['sex'] in ('male', 'female') and r['urban_rural'] == 'total':
        ages.setdefault(r['geo_id'], {'male': [None] * len(AGES), 'female': [None] * len(AGES)})[r['sex']][AGES.index(r['age_group'])] = rnd(num(r['value']))

GAS_YEARS = sorted({y for (i, k), v in energy.items() if k == 'gas' for y in v})
HEATING_YEARS = sorted({y for (i, k), v in energy.items() if k == 'heating' for y in v})
HEALTH_YEARS = sorted({y for v in health.values() for y in v})
BUILT_YEARS = sorted({int(y) for d in D for y in (d.get('built') or {}).get('years', {})})
AEF_YEARS = sorted(int(y) for y in aef['city']['by_year'])
HOUSING_YEARS = sorted({int(y) for d in D for y in (d.get('housing_hist') or {})})

# ---------------------------------------------------------------- cells: heat and canopy by district (as in the app: weighted by residents)
heat = [[0.0, 0.0, 0.0, 0] for _ in D]      # sum p*an, sum p, sum canopy, cells
cd = cells['districts']
for i, p in enumerate(cells['pop']):
    if not p:
        continue
    k = IX.get(cd[cells['di'][i]], -1)
    if k < 0:
        continue
    h = heat[k]
    h[0] += p * cells['an'][i] / 10
    h[1] += p
    h[2] += cells['ca'][i]
    h[3] += 1

# ---------------------------------------------------------------- OpenStreetMap infrastructure (optional)
INFRA = os.path.join(DEMO, 'raw', 'osm_tashkent_infra')
osm = None
overlay = {'power': [], 'subs': [], 'parking': [], 'metro': []}


def v_class(tags):
    best = 0.0
    for part in str(tags.get('voltage', '')).replace(',', ';').split(';'):
        v = num(part.strip())
        if v:
            best = max(best, v)
    if not best:
        return 'na'
    kv = best / 1000 if best > 1000 else best
    return '220' if kv >= 200 else '110' if kv >= 100 else '35' if kv >= 30 else 'low'


def geom_xy(el):
    """Vertices of a way, or of the outer members of a relation, in 10 m units; a node gives one point."""
    if el['type'] == 'node':
        return [[xy(el['lon'], el['lat'])]]
    if el['type'] == 'way':
        return [[xy(p['lon'], p['lat']) for p in el.get('geometry', []) if p]]
    out = []
    for m in el.get('members', []):
        if m.get('type') == 'way' and m.get('role', 'outer') != 'inner' and m.get('geometry'):
            out.append([xy(p['lon'], p['lat']) for p in m['geometry'] if p])
    return out


def centre(el):
    if 'center' in el:
        return xy(el['center']['lon'], el['center']['lat'])
    pts = [p for part in geom_xy(el) for p in part]
    if not pts:
        return None
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


if os.path.exists(os.path.join(INFRA, 'lines.json')):
    osm = [dict(power_km={c: 0.0 for c in V_CLASSES}, cable_km=0.0, pipe_km=0.0, subs=0, plants=0, parking=0, parking_ha=0.0,
                fuel=0, pharmacy=0, market=0, hospital=0, charging=0, bus_stop=0, metro=0, rail=0) for _ in D]
    seen = set()
    for el in jload(INFRA, 'lines.json').get('elements', []):
        key = (el['type'], el['id'])
        if key in seen:
            continue
        seen.add(key)
        tg = el.get('tags') or {}
        pw = tg.get('power')
        if pw in ('line', 'minor_line', 'cable') and el['type'] == 'way':
            pts = geom_xy(el)[0]
            cls = v_class(tg)
            run = []
            for a, b in zip(pts, pts[1:]):
                k = district_at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
                if k < 0:
                    if len(run) > 1 and pw != 'cable':
                        overlay['power'].append((cls, run))
                    run = []
                    continue
                km = math.hypot(b[0] - a[0], b[1] - a[1]) / 100
                if pw == 'cable':
                    osm[k]['cable_km'] += km
                else:
                    osm[k]['power_km'][cls] += km
                    if not run:
                        run = [a]
                    run.append(b)
            if len(run) > 1 and pw != 'cable':
                overlay['power'].append((cls, run))
        elif pw in ('substation', 'plant'):
            c = centre(el)
            k = district_at(*c) if c else -1
            if k >= 0:
                osm[k]['subs' if pw == 'substation' else 'plants'] += 1
                if pw == 'substation':
                    overlay['subs'].append((c[0], c[1], k))
        elif tg.get('man_made') == 'pipeline' and el['type'] == 'way':
            pts = geom_xy(el)[0]
            for a, b in zip(pts, pts[1:]):
                k = district_at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
                if k >= 0:
                    osm[k]['pipe_km'] += math.hypot(b[0] - a[0], b[1] - a[1]) / 100
        elif tg.get('amenity') == 'parking':
            c = centre(el)
            k = district_at(*c) if c else -1
            if k >= 0:
                osm[k]['parking'] += 1
                ha = 0.0
                if el['type'] != 'node':
                    for part in geom_xy(el):
                        if len(part) > 3 and part[0] == part[-1]:
                            ha += ring_area(part) / 100          # (10 m)^2 = 100 m2; 10 000 m2 = 1 ha
                osm[k]['parking_ha'] += ha
                overlay['parking'].append((c[0], c[1], k))
    P_KEYS = {'fuel': 'fuel', 'pharmacy': 'pharmacy', 'marketplace': 'market', 'hospital': 'hospital', 'charging_station': 'charging'}
    seen = set()
    metro_at = []
    if os.path.exists(os.path.join(INFRA, 'points.json')):
        for el in jload(INFRA, 'points.json').get('elements', []):
            key = (el['type'], el['id'])
            if key in seen:
                continue
            seen.add(key)
            tg = el.get('tags') or {}
            c = centre(el) if el['type'] != 'node' else xy(el['lon'], el['lat'])
            k = district_at(*c) if c else -1
            if k < 0:
                continue
            if tg.get('amenity') in P_KEYS:
                osm[k][P_KEYS[tg['amenity']]] += 1
            elif tg.get('highway') == 'bus_stop':
                osm[k]['bus_stop'] += 1
            elif tg.get('station') == 'subway' or tg.get('subway') == 'yes':
                if all(math.hypot(c[0] - m[0], c[1] - m[1]) > 15 for m in metro_at):     # one station mapped twice within 150 m
                    metro_at.append(c)
                    osm[k]['metro'] += 1
                    overlay['metro'].append((c[0], c[1], k))
            elif tg.get('railway') == 'station':
                osm[k]['rail'] += 1
    for o in osm:
        o['power_km'] = {c: rnd(v, 1) for c, v in o['power_km'].items()}
        for f in ('cable_km', 'pipe_km', 'parking_ha'):
            o[f] = rnd(o[f], 1)
else:
    print('  (no raw/osm_tashkent_infra: the OpenStreetMap panels are left out; run fetch_infra.py)')


# ---------------------------------------------------------------- districts
def series(src, years):
    return [rnd(src.get(y)) if src.get(y) is not None else None for y in years]


def forecast(d):
    """Mean yearly growth over the window after the last boundary change (the app's growth_pct rule), compounded;
    the low and high lines use the lowest and the highest yearly rate inside the same window."""
    ph = {int(y): v for y, v in (d.get('pop_hist') or {}).items() if v}
    y0, y1 = (int(x) for x in d['growth_window'].replace('-', '–').split('–'))
    rates = [ph[y] / ph[y - 1] - 1 for y in range(y0 + 1, y1 + 1) if ph.get(y) and ph.get(y - 1)]
    mid = (ph[y1] / ph[y0]) ** (1 / (y1 - y0)) - 1
    lo, hi = min(rates), max(rates)
    base = ph[y1]
    out = {k: [rnd(base * (1 + r) ** (y - y1)) for y in FC_YEARS] for k, r in (('mid', mid), ('lo', lo), ('hi', hi))}
    out.update(rate=round(mid * 100, 2), rate_lo=round(lo * 100, 2), rate_hi=round(hi * 100, 2), window=[y0, y1])
    return out


out_d = []
for d in D:
    i = d['id']
    k = IX[i]
    m = city['districts'][i]
    ring = RING[i]
    area_km2 = ring_area(ring) / 10000                         # (10 m)^2 -> km2
    simp = dp_ring(ring, 2.5)
    if len(simp) > 200:
        simp = dp_ring(ring, 5)
    cx = sum(p[0] for p in ring[:-1]) / (len(ring) - 1)
    cy = sum(p[1] for p in ring[:-1]) / (len(ring) - 1)
    start = int(d.get('series_start') or 2010)
    ph = d.get('pop_hist') or {}
    a = aef['districts'].get(i) or {}
    b = d.get('built') or {}
    by = b.get('years') or {}
    h = heat[k]
    o = d.get('outages') or {}
    rec = dict(
        id=i, name_ru=d['name_ru'], name_uz=d['name_uz'], name_en=d['name_en'],
        poly=[[rnd(p[0]), rnd(p[1])] for p in simp], at=[rnd(cx), rnd(cy)],
        area=round(area_km2, 1), pop=d['pop'], density=rnd(d['pop'] / area_km2),
        pop_model=m.get('pop_model'),
        kids717=d.get('school_age'), kids717_2030=d.get('school_age_2030'), share717=d.get('share_7_17'),
        kids36=d.get('kids_3_6'), kids36_2030=d.get('kids_3_6_2030'), preschool_cov=d.get('preschool_cov'),
        series_start=start,
        pop_hist=[rnd(ph.get(str(y))) if y >= start and ph.get(str(y)) else None for y in POP_YEARS],
        fc=forecast(d),
        births=series(hist.get((i, 'births'), {}), VITAL_YEARS), deaths=series(hist.get((i, 'deaths'), {}), VITAL_YEARS),
        mig=series(hist.get((i, 'net_migration'), {}), VITAL_YEARS),
        ages=ages.get(i),
        far={q: round(1 - m[q][2], 4) for q in KINDS}, far_any=round(1 - m['m15'][4], 4),
        median={q: m.get(q + '_median_min') for q in KINDS},
        fac={q: sum(1 for s in sites if s['k'] == q and s['d'] == i) for q in ('school', 'kindergarten', 'clinic')},
        schools=d.get('schools'), students=d.get('students'), shift=[d.get('shift1'), d.get('shift2'), d.get('shift3')],
        shift2=round((d.get('shift2', 0) + d.get('shift3', 0)) / d['students'], 4) if d.get('students') else None,
        load=d.get('school_load'), load2030=d.get('school_load_2030'), students2030=d.get('students_2030'),
        seat_gap=d.get('seat_gap_now'), seat_gap2030=d.get('seat_gap_2030'),
        gas=[energy.get((i, 'gas'), {}).get(y) for y in GAS_YEARS], heating=[energy.get((i, 'heating'), {}).get(y) for y in HEATING_YEARS],
        no_gas=rnd(d.get('no_gas_people')),
        outages=dict(n=o.get('incidents'), hours=o.get('object_hours'), elektr=o.get('elektr'), gaz=o.get('gaz'),
                     issiqlik=o.get('issiqlik'), suv=o.get('suv')) if o else None,
        doctors=series(health.get((i, 'doctors'), {}), HEALTH_YEARS), beds=series(health.get((i, 'hospital_beds'), {}), HEALTH_YEARS),
        clinics=series(health.get((i, 'outpatient_clinics'), {}), HEALTH_YEARS),
        doctors10k=d.get('doctors_per_10k'), beds10k=d.get('beds_per_10k'), primary=d.get('primary_care'),
        apts=[rnd((by.get(str(y)) or {}).get('apts')) for y in BUILT_YEARS],
        seats=[rnd(((by.get(str(y)) or {}).get('school_k') or 0) * 1000) if by.get(str(y)) else None for y in BUILT_YEARS],
        housing=[rnd((d.get('housing_hist') or {}).get(str(y))) for y in HOUSING_YEARS],
        new_ha=a.get('ha_new'), new_share=a.get('share_new'),
        new_by_year=[rnd((a.get('by_year') or {}).get(str(y), 0) * 0.81, 1) for y in AEF_YEARS],
        heat=round(h[0] / h[1], 2) if h[1] else None, canopy=round(h[2] / h[3] / 100, 4) if h[3] else None,
        lst=(d.get('heat') or {}).get('lst_median'),
        osm=osm[k] if osm else None,
    )
    out_d.append(rec)


# ---------------------------------------------------------------- the city as one more record
def add(key, sub=None):
    vals = [(r[key] if sub is None else (r[key] or {}).get(sub)) for r in out_d]
    return sum(v for v in vals if v is not None) if any(v is not None for v in vals) else None


def add_series(key, n):
    return [(sum(r[key][j] for r in out_d if r[key][j] is not None) if all(r[key][j] is not None or j < 0 for r in out_d) else None) for j in range(n)]


def add_series_any(key, n):
    """Sum where at least one district has a value (districts formed later count from their first year)."""
    return [(sum(r[key][j] for r in out_d if r[key][j] is not None) if any(r[key][j] is not None for r in out_d) else None) for j in range(n)]


POP = sum(r['pop'] for r in out_d)
AREA = sum(r['area'] for r in out_d)
wavg = lambda f: sum(f(r) * r['pop'] for r in out_d if f(r) is not None) / sum(r['pop'] for r in out_d if f(r) is not None)   # noqa: E731
students = add('students')
shift = [sum(r['shift'][j] or 0 for r in out_d) for j in range(3)]
# population by year: the raw table still holds the old boundaries of Sergeli before its series start, so the city sum uses it as is
city_hist = []
for y in POP_YEARS:
    vals = [(d.get('pop_hist') or {}).get(str(y)) for d in D]
    city_hist.append(rnd(sum(v for v in vals if v)) if any(vals) else None)
c_fc = {k: [sum(r['fc'][k][j] for r in out_d) for j in range(len(FC_YEARS))] for k in ('mid', 'lo', 'hi')}
c_fc.update(rate=round(((c_fc['mid'][-1] / city_hist[-1]) ** (1 / len(FC_YEARS)) - 1) * 100, 2), window=[2021, 2026])
c_ages = None
if all(r['ages'] for r in out_d):
    c_ages = {s: [sum(r['ages'][s][j] or 0 for r in out_d) for j in range(len(AGES))] for s in ('male', 'female')}
c_osm = None
if osm:
    c_osm = {}
    for f in osm[0]:
        c_osm[f] = {c: round(sum(o[f][c] for o in osm), 1) for c in V_CLASSES} if f == 'power_km' else round(sum(o[f] for o in osm), 1)
    for f in ('subs', 'plants', 'parking', 'fuel', 'pharmacy', 'market', 'hospital', 'charging', 'bus_stop', 'metro', 'rail'):
        c_osm[f] = int(c_osm[f])
doctors = add_series_any('doctors', len(HEALTH_YEARS))
beds = add_series_any('beds', len(HEALTH_YEARS))
ca = aef['city']
out_c = dict(
    id='', area=round(AREA, 1), pop=POP, density=rnd(POP / AREA), pop_model=city['city'].get('pop_model'),
    kids717=add('kids717'), kids717_2030=add('kids717_2030'), share717=round(add('kids717') / POP, 4),
    kids36=add('kids36'), kids36_2030=add('kids36_2030'),
    series_start=2010, pop_hist=city_hist, fc=c_fc,
    births=add_series_any('births', len(VITAL_YEARS)), deaths=add_series_any('deaths', len(VITAL_YEARS)), mig=add_series_any('mig', len(VITAL_YEARS)),
    ages=c_ages,
    far={q: round(wavg(lambda r, q=q: r['far'][q]), 4) for q in KINDS}, far_any=round(wavg(lambda r: r['far_any']), 4),
    median={q: city['city'].get(q + '_median_min') for q in KINDS},
    fac={q: sum(r['fac'][q] for r in out_d) for q in ('school', 'kindergarten', 'clinic')},
    schools=add('schools'), students=students, shift=shift, shift2=round((shift[1] + shift[2]) / students, 4),
    load=round(100 * students / shift[0], 1), load2030=round(100 * add('students2030') / shift[0], 1), students2030=add('students2030'),
    seat_gap=add('seat_gap'), seat_gap2030=add('seat_gap2030'),
    gas=[energy_city.get('gas', {}).get(y) if energy_city.get('gas') else rnd(wavg(lambda r, j=j: r['gas'][j]), 1) for j, y in enumerate(GAS_YEARS)],
    heating=[energy_city.get('heating', {}).get(y) if energy_city.get('heating') else rnd(wavg(lambda r, j=j: r['heating'][j]), 1) for j, y in enumerate(HEATING_YEARS)],
    gas_weighted=not energy_city.get('gas'),
    no_gas=add('no_gas'),
    outages={k: sum((r['outages'] or {}).get(k) or 0 for r in out_d) for k in ('n', 'hours', 'elektr', 'gaz', 'issiqlik', 'suv')},
    doctors=doctors, beds=beds, clinics=add_series_any('clinics', len(HEALTH_YEARS)),
    doctors10k=round(doctors[-1] / POP * 1e4, 1) if doctors and doctors[-1] else None,
    beds10k=round(beds[-1] / POP * 1e4, 1) if beds and beds[-1] else None, primary=add('primary'),
    apts=add_series_any('apts', len(BUILT_YEARS)), seats=add_series_any('seats', len(BUILT_YEARS)),
    housing=add_series_any('housing', len(HOUSING_YEARS)),
    new_ha=ca['ha_new'], new_share=ca['share_new'], new_by_year=[rnd(ca['by_year'].get(str(y), 0) * 0.81, 1) for y in AEF_YEARS],
    heat=round(wavg(lambda r: r['heat']), 2), canopy=round(wavg(lambda r: r['canopy']), 4), lst=None,
    osm=c_osm,
)
out_c['outages']['hours'] = round(out_c['outages']['hours'], 1)

# ---------------------------------------------------------------- overlays for the district model
ov = {}
for q in ('school', 'kindergarten', 'clinic'):
    pts = []
    for s in sites:
        if s['k'] == q and s['d'] in IX:
            x, y = xy(s['lon'], s['lat'])
            pts += [rnd(x), rnd(y), IX[s['d']]]
    ov[q] = pts
if osm:
    lines = []
    for cls, run in overlay['power']:
        s = dp(run, 2.0)
        mid = s[len(s) // 2]
        k = district_at(*mid)
        lines.append([V_CLASSES.index(cls), k] + [rnd(v) for p in s for v in p])
    ov['power'] = lines
    ov['subs'] = [rnd(v) for p in overlay['subs'] for v in p]
    ov['parking'] = [rnd(v) for p in overlay['parking'] for v in p]
    ov['metro'] = [rnd(v) for p in overlay['metro'] for v in p]

res = dict(
    generated=datetime.date.today().isoformat(),
    proj=dict(w=W, s=S_, kx=KX, ky=KY, width=rnd((E - W) * KX), height=rnd((N - S_) * KY)),
    years=dict(pop=POP_YEARS, fc=FC_YEARS, vital=VITAL_YEARS, gas=GAS_YEARS, heating=HEATING_YEARS, health=HEALTH_YEARS,
               built=BUILT_YEARS, aef=AEF_YEARS, housing=HOUSING_YEARS),
    ages=[a.replace(' and over', '+') for a in AGES], v_classes=V_CLASSES,
    osm_schools=city['facilities']['school'], reg_schools=add('schools'),
    outage_period='01.11–05.12.2026',
    city=out_c, districts=out_d, overlay=ov,
)
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(res, f, ensure_ascii=False, separators=(',', ':'))

kb = os.path.getsize(OUT) / 1024
print(f'dash.json {kb:.0f} KB; residents {POP:,}; beyond 15 min from a school {out_c["far"]["school"] * 100:.1f}% '
      f'(~{out_c["far"]["school"] * POP / 1000:.0f} thousand); schools OSM {res["osm_schools"]} / register {res["reg_schools"]}; '
      f'new built-up {out_c["new_ha"]} ha; density {out_c["density"]} per km2; area {out_c["area"]} km2')
print(f'forecast 2035: {c_fc["mid"][-1]:,} (low {c_fc["lo"][-1]:,}, high {c_fc["hi"][-1]:,}); second shift {out_c["shift2"] * 100:.1f}%; load {out_c["load"]}% -> {out_c["load2030"]}%')
print('polygon vertices:', sum(len(r['poly']) for r in out_d), 'max', max(len(r['poly']) for r in out_d))
if osm:
    print('OSM:', json.dumps({k: v for k, v in c_osm.items()}, ensure_ascii=False))
    print('overlay: power lines', len(ov['power']), 'substations', len(ov['subs']) // 3, 'parking', len(ov['parking']) // 3, 'metro', len(ov['metro']) // 3)

"""Add what was commissioned per district in 2021-2025 (SIAT, statistical reporting) to app/data/districts.json:
new apartments (4553), school places (1907 total, 1908 new build), polyclinic capacity (1913), hospital beds (1910),
water and gas network km (1954, 1957). Housing m2 (4549) is already there as housing_hist.
Usage: python -I merge_commissioning.py <raw/siat_commissioning> <app/data/districts.json>   (idempotent)"""
import json, os, sys

raw, dst = sys.argv[1], sys.argv[2]
YEARS = [str(y) for y in range(2021, 2026)]
SERIES = {'apts': 4553, 'school_k': 1907, 'school_new_k': 1908, 'clinic_visits': 1913, 'beds': 1910, 'water_km': 1954, 'gas_km': 1957}

def rows(sid):
    data = json.load(open(os.path.join(raw, f'siat_{sid}.json'), encoding='utf-8'))[0]['data']
    return {r['Code']: r for r in data}

tables = {k: rows(sid) for k, sid in SERIES.items()}
data = json.load(open(dst, encoding='utf-8'))
n = 0
for d in data['districts']:
    out, by_year = {}, {}
    for k, t in tables.items():
        r = t.get(d.get('soato'))
        if r is None: continue
        vals = [r.get(y) for y in YEARS]
        out[k] = round(sum(v for v in vals if isinstance(v, (int, float))), 1)
        if k in ('apts', 'school_k'):
            for y, v in zip(YEARS, vals): by_year.setdefault(y, {})[k] = v
    if 'apts' in out:
        out['years'] = by_year
        d['built'] = out
        n += 1
    else:
        d.pop('built', None)
nat = {k: round(sum(d['built'].get(k, 0) for d in data['districts'] if 'built' in d), 1) for k in SERIES}
zero = [d['id'] for d in data['districts'] if 'built' in d and d['built'].get('school_k', 0) == 0]
data['meta']['built'] = {'years': '2021–2025', 'national': nat, 'zero_school_districts': zero}
src = data['meta'].setdefault('sources', [])
if not any(s.get('key') == 'built' for s in src):
    src.append({'key': 'built', 'title': 'Ввод в эксплуатацию по районам 2021–2025: квартиры, ученические места, поликлиники, сети — SIAT 4553, 1907, 1908, 1913, 1910, 1954, 1957', 'url': 'https://siat.stat.uz'})
json.dump(data, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('merged', n, 'national', nat, 'zero-school districts', len(zero))

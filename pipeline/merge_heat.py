"""Add summer heat and green-space metrics for the 12 Tashkent city districts to app/data/districts.json.
Source: the team's own earlier project "Centrum Heat" (Uzspace Hackathon 2026), data/districts.geojson,
https://github.com/AsanAshirov/Hackathon (Landsat 8/9 surface temperature 2021-2026, OSM green spaces).
Usage: python -I merge_heat.py <raw/centrum_heat/districts_heat.geojson> <app/data/districts.json>  (idempotent)"""
import json, sys

src, dst = sys.argv[1], sys.argv[2]
heat = json.load(open(src, encoding='utf-8'))
data = json.load(open(dst, encoding='utf-8'))
by_id = {d['id']: d for d in data['districts']}
special = {'sergeli': 'sirgali'}
n = 0
for f in heat['features']:
    p = f['properties']
    slug = p['name'].lower().replace("'", '').replace('\u02bb', '').replace(' ', '_')
    gid = f"toshkent_shahri/{special.get(slug, slug)}_tuman"
    d = by_id.get(gid)
    if d is None:
        print('no match for', p['name']); continue
    g = p.get('green', {})
    d['heat'] = {
        'lst_median': p['lst_median'],            # deg C, land surface at ~11:04, core summer 2026
        'hotspot_share': p['hotspot_share'],      # share of territory in persistent hotspots
        'canopy_share': p['canopy_share'],        # tree canopy share
        'green_m2': g.get('green_m2'),            # public green space per resident, m2
        'rule300': g.get('rule300'),              # share of residents within 300 m of a >= 1 ha green space
        'rank_lst': p['rank_lst'],
    }
    n += 1
data['meta'].setdefault('sources', [])
if not any(s.get('key') == 'heat' for s in data['meta']['sources']):
    data['meta']['sources'].append({'key': 'heat', 'title': 'Жара и зелень Ташкента: Landsat 8/9 2021–2026 — проект команды Centrum Heat (Uzspace Hackathon 2026)', 'url': 'https://github.com/AsanAshirov/Hackathon'})
json.dump(data, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('merged', n)

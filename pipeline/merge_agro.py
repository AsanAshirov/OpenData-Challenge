#!/usr/bin/env python
"""Agricultural census 2026 by district -> app/data/districts.json (field `agro`, meta.agro).

Source: data/processed/census2026_district_agriculture.csv (official tables Q1.2-Q4.7 of stat.uz/census2026;
land and crops refer to 2025, livestock to 15 January 2026). Idempotent.
Run:  python -I pipeline/merge_agro.py
"""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT.parent / 'data' / 'processed' / 'census2026_district_agriculture.csv'
DST = ROOT / 'app' / 'data' / 'districts.json'

LAND = {'Open land sown to annual crops': 'sown', 'Land under cover (greenhouses)': 'greenhouse', 'Temporarily unsown land': 'unsown',
        'Land under perennial crops': 'perennial', 'Land under natural hayfields and pastures': 'pasture',
        'Forest and other wooded land': 'forest', 'Land used for fish farming (aquaculture)': 'fish'}
CROPS = {'Cereals and pulses': 'cereals', 'Industrial crops': 'industrial', 'Vegetables': 'vegetables', 'Potatoes': 'potatoes',
         'Melons and gourds': 'melons', 'Fodder crops': 'fodder', 'Flowers': 'flowers', 'Other crop areas': 'other'}
TREES = {'Fruit and berry plantations': 'fruit', 'Grapevines': 'grapes', 'Mulberry trees': 'mulberry', 'Poplars': 'poplar',
         'Willows': 'willow', 'Paulownia': 'paulownia', 'Ornamental trees': 'ornamental'}
STOCK = {'Cattle': 'cattle', 'of which cows': 'cows', 'Sheep and goats': 'sheep', 'Horses': 'horses', 'Camels': 'camels',
         'Pigs': 'pigs', 'Poultry': 'poultry', 'Bee colonies, number': 'bees'}
# table id -> (group, farm category): all farms, dehkan and household farms, farm enterprises
TABLES = {'Q1.2': ('land', 'all'), 'Q1.7': ('land', 'hh'), 'Q1.5': ('land', 'farm'),
          'Q2.2': ('crops', 'all'), 'Q2.7': ('crops', 'hh'), 'Q2.5': ('crops', 'farm'),
          'Q3.2': ('trees', 'all'), 'Q3.7': ('trees', 'hh'),
          'Q4.2': ('stock', 'all'), 'Q4.7': ('stock', 'hh'), 'Q4.5': ('stock', 'farm')}
NAMES = {'land': LAND, 'crops': CROPS, 'trees': TREES, 'stock': STOCK}


def main():
    T = defaultdict(lambda: defaultdict(dict))
    with open(SRC, encoding='utf-8-sig', newline='') as fh:
        for r in csv.DictReader(fh):
            t = TABLES.get(r['table_id'])
            if not t or not r['value']:
                continue
            key = NAMES[t[0]].get(r['indicator_en'])
            if key:
                T[r['geo_id']][t][key] = float(r['value'])
    data = json.loads(DST.read_text(encoding='utf-8'))
    rnd = lambda d, nd: {k: (round(v, nd) if nd else int(round(v))) for k, v in d.items()}
    tot = defaultdict(float)
    n = 0
    for d in data['districts']:
        t = T.get(d['id'])
        if not t:
            d.pop('agro', None); continue
        n += 1
        a = {'land': rnd(t[('land', 'all')], 1), 'crops': rnd(t[('crops', 'all')], 1), 'trees': rnd(t[('trees', 'all')], 1),
             'stock': rnd(t[('stock', 'all')], 0)}
        hh_c, hh_s, hh_l, hh_t = t[('crops', 'hh')], t[('stock', 'hh')], t[('land', 'hh')], t[('trees', 'hh')]
        fm_c, fm_s = t[('crops', 'farm')], t[('stock', 'farm')]
        a['hh'] = {'sown': round(sum(hh_c.values()), 1), 'vegetables': round(hh_c.get('vegetables', 0), 1), 'potatoes': round(hh_c.get('potatoes', 0), 1),
                   'greenhouse': round(hh_l.get('greenhouse', 0), 1), 'orchard': round(hh_t.get('fruit', 0) + hh_t.get('grapes', 0), 1),
                   'cattle': int(hh_s.get('cattle', 0)), 'cows': int(hh_s.get('cows', 0)), 'sheep': int(hh_s.get('sheep', 0)), 'poultry': int(hh_s.get('poultry', 0))}
        a['farm'] = {'sown': round(sum(fm_c.values()), 1), 'cattle': int(fm_s.get('cattle', 0)), 'sheep': int(fm_s.get('sheep', 0))}
        d['agro'] = a
        for g in ('land', 'crops', 'trees', 'stock'):
            for k, v in a[g].items():
                tot[f'{g}.{k}'] += v
        for k, v in a['hh'].items():
            tot[f'hh.{k}'] += v
        for k, v in a['farm'].items():
            tot[f'farm.{k}'] += v
        for k in CROPS.values():
            tot[f'hhcrop.{k}'] += hh_c.get(k, 0)
    sown = sum(tot[f'crops.{k}'] for k in CROPS.values())
    meta = {'districts': n,
            'sown_ha': round(sown), 'perennial_ha': round(tot['land.perennial']), 'pasture_ha': round(tot['land.pasture']),
            'greenhouse_ha': round(tot['land.greenhouse']), 'unsown_ha': round(tot['land.unsown']),
            'crops_ha': {k: round(tot[f'crops.{k}']) for k in CROPS.values()},
            'hh_crop_share': {k: round(tot[f'hhcrop.{k}'] / tot[f'crops.{k}'], 4) for k in CROPS.values() if tot[f'crops.{k}']},
            'stock': {k: round(tot[f'stock.{k}']) for k in STOCK.values()},
            'hh_stock_share': {k: round(tot[f'hh.{k}'] / tot[f'stock.{k}'], 4) for k in ('cattle', 'cows', 'sheep', 'poultry')},
            'hh_sown_share': round(tot['hh.sown'] / sown, 4), 'farm_sown_share': round(tot['farm.sown'] / sown, 4),
            'note': 'Agricultural census 2026: land and crops for 2025, livestock as of 15 January 2026. hh = dehkan and household farms.'}
    data['meta']['agro'] = meta
    src = {'title': 'Сельскохозяйственная перепись 2026: таблицы Q1.2–Q4.7 по районам (земля и посевы 2025 г., скот на 15.01.2026)',
           'url': 'https://stat.uz/census2026/index.html', 'id': 'agro'}
    data['meta']['sources'] = [s for s in data['meta']['sources'] if s.get('id') != 'agro'] + [src]
    DST.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(n, 'districts;', json.dumps(meta, ensure_ascii=False))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()

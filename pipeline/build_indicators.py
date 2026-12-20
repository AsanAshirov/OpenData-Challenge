"""Build app/data/districts.json for the ShaharPulse demo from processed open data.
usage: python -I build_indicators.py <opendata_data_dir> <demo_dir>
Optional extra inputs (merged if present) in <demo_dir>/pipeline/out/: pop_history_long.csv,
preschool_by_district.csv, health_by_district.csv."""
import sys, csv, json, math, os, datetime
DATA, DEMO = sys.argv[1], sys.argv[2]
P = lambda *a: os.path.join(DATA, *a)
def rd(path):
    with open(path, encoding='utf-8-sig') as f:
        return [{k.strip(): (v.strip() if isinstance(v, str) else v) for k, v in r.items()} for r in csv.DictReader(f)]
def fl(x):
    try: return float(x)
    except (TypeError, ValueError): return None

cen = rd(P('processed', 'census2026_district_indicators_wide.csv'))
xw = {r['geo_id']: r['soato'] for r in rd(P('processed', 'census2026_soato_crosswalk_draft.csv')) if r.get('geo_id')}
sch = {r['geo_id']: r for r in rd(P('processed', 'schools_shifts_by_district.csv')) if r.get('geo_id')}
en = {r['geo_id']: r for r in rd(P('processed', 'district_energy_census_join.csv')) if r.get('geo_id')}

# outage log (partial: 10 regions, 43 districts, 2026-11-01..2026-12-05)
out = {}
for r in rd(P('raw', 'data_egov_uz_energy', '6b1be47d24304bd66c6d391c.csv')):
    s = r.get('Tuman SOATO kodi', '')
    a = out.setdefault(s, dict(incidents=0, object_hours=0.0, elektr=0, gaz=0, issiqlik=0, suv=0, schools=0, health=0))
    a['incidents'] += 1; a['object_hours'] += fl(r.get('Obyekt-soat')) or 0
    d = r.get('Yo‘nalish', '') or r.get("Yo'nalish", '')
    for k, key in (('elektr', 'elektr'), ('gaz', 'gaz'), ('issiqlik', 'issiqlik'), ('suv', 'suv')):
        if d.startswith(k): a[key] += 1
    t = r.get('Obyekt turi', '')
    if 'talim' in t: a['schools'] += 1
    if 'tibbiy' in t or 'sogliq' in t: a['health'] += 1

districts = []
for c in cen:
    g = c['geo_id']; n = lambda k: fl(c.get(k)) or 0
    a04, a59, a1014, a1519 = n('age_0_4'), n('age_5_9'), n('age_10_14'), n('age_15_19')
    pop = n('pop_total')
    kids36 = 0.4 * a04 + 0.4 * a59                 # ages 3-4 + 5-6, uniform within 5-year groups
    kids36_2030 = 0.8 * a04                         # approx: 4 single-year cohorts ~ 4/5 of current 0-4
    sa_now = n('est_school_age_7_17')
    sa_2030 = 0.4 * a04 + a59 + 0.8 * a1014         # those aged 3-13 now are 7-17 in 2030
    att = n('preschool_attendees_u7')
    d = dict(
        id=g, soato=xw.get(g, ''), region_ru=c['region_ru'], region_en=c['region_en'], region_uz=c['region_uz_latn'],
        name_ru=c['district_ru'], name_uz=c['district_uz_latn'], name_en=c['district_en'], type=c['district_type'],
        pop=round(pop), pop_urban_pct=round(100 * n('pop_urban') / pop, 1) if pop else None,
        age_0_4=round(a04), age_5_9=round(a59), age_10_14=round(a1014), age_15_19=round(a1519),
        kids_0_6=round(n('est_children_0_6')), kids_3_6=round(kids36), kids_3_6_2030=round(kids36_2030),
        school_age=round(sa_now), school_age_2030=round(sa_2030),
        share_7_17=round(sa_now / pop, 4) if pop else None, share_3_6=round(kids36 / pop, 4) if pop else None,
        preschool_attendees=round(att), preschool_cov=round(100 * att / kids36, 1) if kids36 else None,
        absent_work=round(n('absent_work')), absent_work_per_1000=fl(c.get('absent_for_work_per_1000')),
        temporarily_absent=round(n('temporarily_absent')),
        mahallas=round(n('mahallas_total')), people_per_mahalla=fl(c.get('people_per_mahalla')),
        dependency_ratio=fl(c.get('dependency_ratio')), higher_edu_pct=fl(c.get('pct_higher_edu_10plus')),
        cattle=round(n('cattle_head')), sheep_goats=round(n('sheep_goats_head')), poultry=round(n('poultry_head')),
        crops_ha=round(n('annual_crops_open_land_ha')), perennial_ha=round(n('perennial_crops_ha')),
    )
    s = sch.get(g)
    if s:
        st, s2, s3 = fl(s['students']) or 0, fl(s['students_shift2']) or 0, fl(s['students_shift3']) or 0
        s1 = st - s2 - s3
        ratio = sa_2030 / sa_now if sa_now else 1
        st30 = st * ratio
        d.update(schools=int(s['schools']), students=round(st), shift1=round(s1), shift2=round(s2), shift3=round(s3),
                 shift2plus_pct=fl(s['pct_students_shift2plus']), schools_multishift=int(s['schools_multishift']),
                 students_per_school=fl(s['students_per_school']),
                 school_load=round(100 * st / s1, 1) if s1 else None,
                 seat_gap_now=round(s2 + s3), students_2030=round(st30), seat_gap_2030=round(max(0, st30 - s1)),
                 school_load_2030=round(100 * st30 / s1, 1) if s1 else None)
    e = en.get(g)
    if e:
        g10 = fl(e['gas_coverage_2010_pct'])
        if g10 == 0 and (fl(e['gas_coverage_2024_pct']) or 0) > 10: g10 = None   # district created after 2010 (SIAT shows 0)
        d.update(gas_2010=g10, gas_2024=fl(e['gas_coverage_2024_pct']),
                 heating_2025=fl(e['heating_coverage_2025_pct']), no_gas_people=fl(e['est_people_without_piped_gas']))
    o = out.get(d['soato'])
    if o:
        d['outages'] = {k: (round(v, 1) if isinstance(v, float) else v) for k, v in o.items()}
    districts.append(d)

# optional merges from the services agent
def opt(name):
    p = os.path.join(DEMO, 'pipeline', 'out', name)
    return rd(p) if os.path.exists(p) else None
byid = {d['id']: d for d in districts}
ph = opt('pop_history_long.csv')   # SIAT, recalculated on census 2026 (1 January values)
if ph:
    for r in ph:
        d = byid.get(r.get('geo_id', '')); v, y = fl(r.get('value')), r.get('year', '')
        if not d or v is None or not y.isdigit(): continue
        ind = r.get('indicator', '')
        if ind == 'population_total': d.setdefault('pop_hist', {})[y] = round(v)
        elif ind in ('births', 'natural_increase', 'net_migration', 'deaths'): d.setdefault('demo_hist', {}).setdefault(ind, {})[y] = round(v)
for d in districts:
    h = d.get('pop_hist')
    if h and len(h) >= 3:
        ys = sorted(int(y) for y in h)
        start = ys[0]
        for a, b in zip(ys, ys[1:]):          # boundary changes: start after the last >15% jump
            if h[str(a)] and abs(h[str(b)] / h[str(a)] - 1) > 0.15: start = b
        y1 = ys[-1]; y0 = max(start, y1 - 5)
        d['series_start'] = start
        if y1 > y0 and h[str(y0)] > 0:
            d['growth_pct'] = round(100 * ((h[str(y1)] / h[str(y0)]) ** (1 / (y1 - y0)) - 1), 2)
            d['growth_window'] = f'{y0}–{y1}'
    dh = d.get('demo_hist')
    if dh:
        last = max(int(y) for y in dh.get('births', {'0': 0}))
        g = lambda k: dh.get(k, {}).get(str(last))
        d['demo_last'] = dict(year=last, births=g('births'), deaths=g('deaths'), natural_increase=g('natural_increase'), net_migration=g('net_migration'))
        d.pop('demo_hist')

hb = opt('health_by_district.csv')
PRIMARY = ('moh_registry_oilaviy_poliklinika', 'moh_registry_oilaviy_shifokorlik_punkti', 'moh_registry_kop_tarmoqli_markaziy_poliklinika', 'moh_registry_ambulator_poliklinika')
if hb:
    for r in hb:
        d = byid.get(r.get('geo_id', '')); v = fl(r.get('value'))
        if not d or v is None: continue
        ind, y = r.get('indicator', ''), r.get('year', '')
        if y == '2025' and ind in ('doctors', 'hospital_beds', 'outpatient_clinics', 'hospitals'): d[ind] = round(v)
        if y == '2026' and ind in PRIMARY: d['primary_care'] = d.get('primary_care', 0) + round(v)
        if y == '2026' and ind == 'moh_registry_jami': d['health_facilities'] = round(v)
        if y == '2026' and ind == 'moh_registry_population_denominator' and v > 0:
            d['moh_pop'] = round(v); d['census_vs_moh_pct'] = round(100 * (d['pop'] / v - 1), 1)
for d in districts:
    if d.get('doctors') is not None: d['doctors_per_10k'] = round(1e4 * d['doctors'] / d['pop'], 1)
    if d.get('hospital_beds') is not None: d['beds_per_10k'] = round(1e4 * d['hospital_beds'] / d['pop'], 1)
    if d.get('primary_care'): d['people_per_primary'] = round(d['pop'] / d['primary_care'])
    # health gap for the index: residents per primary-care facility (higher = worse)
    if d.get('people_per_primary'): d['health_gap'] = d['people_per_primary']

hs = opt('housing_by_area.csv')
if hs:
    for r in hs:
        if r.get('level') != 'district' or r.get('indicator') != 'housing_area_commissioned': continue
        d = byid.get(r.get('geo_id', '')); v = fl(r.get('value'))
        if d and v is not None: d.setdefault('housing_hist', {})[r['year']] = round(v)
    for d in districts:
        h = d.get('housing_hist')
        if h:
            last5 = [h.get(str(y)) for y in range(2021, 2026) if h.get(str(y)) is not None]
            d['housing_m2_2021_2025'] = sum(last5)
            d['housing_m2_per_person_5y'] = round(sum(last5) / d['pop'], 2)

pre = opt('preschool_by_district.csv')
if pre:
    for r in pre:
        d = byid.get(r.get('geo_id', ''))
        if d and r.get('orgs_quality') == 'ok' and fl(r.get('orgs')) is not None:
            d['kg_orgs'] = round(fl(r['orgs'])); d['kg_orgs_state'] = round(fl(r.get('orgs_state')) or 0)

nat = dict(pop=sum(d['pop'] for d in districts), students=sum(d.get('students', 0) for d in districts),
           shift2plus=sum(d.get('shift2', 0) + d.get('shift3', 0) for d in districts),
           schools=sum(d.get('schools', 0) for d in districts), schools_multishift=sum(d.get('schools_multishift', 0) for d in districts),
           no_gas_people=round(sum(d.get('no_gas_people') or 0 for d in districts)))
meta = dict(built=datetime.date.today().isoformat(), n=len(districts), national=nat, sources=[
    dict(id='census2026', title='Перепись населения 2026, районные таблицы (stat.uz/census2026)', url='https://stat.uz/census2026/'),
    dict(id='schools', title='Деятельность общеобразовательных школ, 11 136 школ (data.egov.uz 6b0ec11a)', url='https://data.egov.uz/apiData/MainData/GetByFile?id=6b0ec11aee49150f9939a627&fileType=4&tableType=2'),
    dict(id='gas', title='Обеспеченность жилья природным газом, % (SIAT 1243)', url='https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_1243.json'),
    dict(id='heating', title='Обеспеченность жилья отоплением, % (SIAT 3197)', url='https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_3197.json'),
    dict(id='pop', title='Численность населения по районам 2010–2026, пересчёт на перепись (SIAT 246); рождения, миграция (SIAT 223, 237, 238, 239)', url='https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_246.json'),
    dict(id='health', title='Медучреждения по районам: реестр Минздрава 2026 (data.egov.uz 6b1bd5ce); врачи и койки 2025 (SIAT 2846, 1432)', url='https://data.egov.uz/apiData/MainData/GetByFile?id=6b1bd5ce24304bd66c6d38e8&fileType=4&tableType=2'),
    dict(id='housing', title='Ввод жилья по районам 2010–2025, м² (SIAT 4549)', url='https://api.siat.stat.uz/media/uploads/sdmx/sdmx_data_4549.json'),
    dict(id='outages', title='Журнал аварий коммунальных сетей, 01.11–05.12.2026 (data.egov.uz 6b1be47d)', url='https://data.egov.uz/apiData/MainData/GetByFile?id=6b1be47d24304bd66c6d391c&fileType=4&tableType=2'),
])
dst = os.path.join(DEMO, 'app', 'data', 'districts.json')
with open(dst, 'w', encoding='utf-8') as f:
    json.dump(dict(meta=meta, districts=districts), f, ensure_ascii=False, separators=(',', ':'))
print('wrote', dst, os.path.getsize(dst), 'bytes;', len(districts), 'districts; national', nat)
print('with schools', sum(1 for d in districts if 'students' in d), 'gas', sum(1 for d in districts if d.get('gas_2024') is not None),
      'outages', sum(1 for d in districts if 'outages' in d), 'pop_hist', sum(1 for d in districts if 'pop_hist' in d))

"""Export the Tashkent layers of the demo as plain GeoJSON files that open in any GIS (GeoLibre, QGIS, kepler.gl).

Reads what build_tashkent.py wrote to app/data/tk and the census table app/data/districts.json,
writes app/open/*.geojson, app/open/index.json (the list the demo shows) and app/open/README.txt.

Run:  python -I -X utf8 pipeline/export_open.py
"""
import json, math, os, shutil, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TK = os.path.join(ROOT, 'app', 'data', 'tk')
OUT = os.path.join(ROOT, 'app', 'open')
SPEED = 80.0          # walking metres per minute, as in the demo
FLOW_MIN = 100        # street pieces with fewer children are left out of the export to keep the file small
KIND_RU = {'school': 'школа', 'kindergarten': 'детский сад', 'clinic': 'клиника или больница'}


def load(*p):
    with open(os.path.join(*p), encoding='utf-8') as f:
        return json.load(f)


def dump(name, features, title, about, fields):
    path = os.path.join(OUT, name)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'type': 'FeatureCollection', 'name': name[:-8], 'features': features}, f, ensure_ascii=False, separators=(',', ':'))
    return {'file': name, 'title': title, 'about': about, 'features': len(features), 'bytes': os.path.getsize(path), 'fields': fields}


# ---------- QGIS styles: a .qml next to a layer file is picked up by QGIS when the layer is opened ----------
RAMP = ['#f6efe1', '#f0c9b3', '#e59a7b', '#c24b2c', '#8f2f17']     # the access ramp of the demo, light to dark
KIND_COLOR = {'school': '#d9472b', 'kindergarten': '#00927c', 'clinic': '#2f5b9a'}


def rgba(h, a=255):
    h = h.lstrip('#')
    return f'{int(h[0:2], 16)},{int(h[2:4], 16)},{int(h[4:6], 16)},{a}'


def symbol(sid, kind, **opts):   # an option called 'name' is the marker shape
    cls = {'fill': 'SimpleFill', 'marker': 'SimpleMarker', 'line': 'SimpleLine'}[kind]
    o = ''.join(f'<Option name="{k}" type="QString" value="{v}"/>' for k, v in opts.items())
    return (f'<symbol name="{sid}" type="{kind}" alpha="1" clip_to_extent="1" force_rhr="0">'
            f'<layer class="{cls}" enabled="1" locked="0" pass="0"><Option type="Map">{o}</Option></layer></symbol>')


def qml(name, renderer):
    doc = ("<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>\n"
           f'<qgis version="3.34.0" styleCategories="Symbology">\n{renderer}\n</qgis>\n')
    with open(os.path.join(OUT, name[:-8] + '.qml'), 'w', encoding='utf-8') as f:
        f.write(doc)


def graduated(attr, bounds, labels, symbols):
    ranges = ''.join(f'<range lower="{bounds[i]}" upper="{bounds[i + 1]}" symbol="{i}" label="{labels[i]}" render="true"/>' for i in range(len(labels)))
    return (f'<renderer-v2 type="graduatedSymbol" attr="{attr}" graduatedMethod="GraduatedColor" symbollevels="0" enableorderby="0" forceraster="0">'
            f'<ranges>{ranges}</ranges><symbols>{"".join(symbols)}</symbols></renderer-v2>')


def categorized(attr, cats, symbols):
    c = ''.join(f'<category value="{v}" symbol="{i}" label="{lab}" render="true" type="string"/>' for i, (v, lab) in enumerate(cats))
    return (f'<renderer-v2 type="categorizedSymbol" attr="{attr}" symbollevels="0" enableorderby="0" forceraster="0">'
            f'<categories>{c}</categories><symbols>{"".join(symbols)}</symbols></renderer-v2>')


def single(sym):
    return f'<renderer-v2 type="singleSymbol" symbollevels="0" enableorderby="0" forceraster="0"><symbols>{sym}</symbols></renderer-v2>'


def styles():
    fill = lambda i, line='solid': symbol(i, 'fill', color=rgba(RAMP[i]), style='solid', outline_color=rgba('#1d1d1b'), outline_width='0.26', outline_style=line)
    qml('tashkent_districts.geojson', graduated('far_school_pct', [0, 10, 20, 30, 40, 100],
        ['до 10% жителей дальше 15 минут от школы', '10–20%', '20–30%', '30–40%', 'от 40%'], [fill(i) for i in range(5)]))
    qml('tashkent_cells_90m.geojson', graduated('min_school', [0, 5, 10, 15, 20, 1000],
        ['до 5 минут пешком до школы', '5–10', '10–15', '15–20', 'от 20 минут'], [fill(i, 'no') for i in range(5)]))
    kinds = [('school', 'Школы'), ('kindergarten', 'Детские сады'), ('clinic', 'Клиники и больницы')]
    qml('tashkent_facilities.geojson', categorized('kind', kinds, [
        symbol(i, 'marker', name='circle', color=rgba(KIND_COLOR[k]), size='2.2', outline_color=rgba('#ffffff'), outline_width='0.3', outline_style='solid')
        for i, (k, _) in enumerate(kinds)]))
    qml('tashkent_school_gaps.geojson', single(symbol(0, 'marker', name='square', color=rgba('#1d1d1b'), size='3.6',
        outline_color=rgba('#ffffff'), outline_width='0.4', outline_style='solid')))
    flow = [('#eba184', '0.26'), ('#d9472b', '0.6'), ('#8f2f17', '1.1'), ('#4a1309', '1.8')]
    qml('tashkent_school_flows.geojson', graduated('children', [0, 300, 1500, 5000, 1000000],
        ['до 300 детей на участке', '300–1 500', '1 500–5 000', 'от 5 000'],
        [symbol(i, 'line', line_color=rgba(c), line_width=w, line_style='solid', capstyle='round', joinstyle='round') for i, (c, w) in enumerate(flow)]))
    new = ['#f0c9b3', '#e59a7b', '#c24b2c', '#8f2f17']
    qml('tashkent_new_development.geojson', graduated('change_year', [2018, 2020, 2022, 2024, 2026], ['изменение началось в 2018–2019', '2020–2021', '2022–2023', '2024–2025'],
        [symbol(i, 'fill', color=rgba(c), style='solid', outline_color=rgba(c), outline_width='0.1', outline_style='no') for i, c in enumerate(new)]))
    qml('tashkent_parks.geojson', single(symbol(0, 'fill', color=rgba('#6f8a47', 150), style='solid', outline_color=rgba('#6f8a47'), outline_width='0.2', outline_style='solid')))


def pct(v):
    return None if v is None else round(100 * v, 1)


def minutes(m):
    return None if m is None or m < 0 else round(m / SPEED, 1)


def main():
    os.makedirs(OUT, exist_ok=True)
    city = load(TK, 'city.json')
    sites = load(TK, 'sites.json')
    cells = load(TK, 'cells.json')
    flows = load(TK, 'flows.json')
    census = load(ROOT, 'app', 'data', 'districts.json')
    census = census if isinstance(census, list) else census.get('districts', census)
    by_id = {d['id']: d for d in census}
    name = lambda i: by_id[i]['name_ru'] if i in by_id else None
    index = []

    # 1. districts with every indicator of the city view
    feats = []
    for f in load(TK, 'districts.geojson')['features']:
        i = f['properties']['geo_id']
        m, d, fl = city['districts'][i], by_id[i], city['flow']['by_district'].get(i, {})
        feats.append({'type': 'Feature', 'geometry': f['geometry'], 'properties': {
            'geo_id': i, 'district': d['name_ru'], 'district_uz': d.get('name_uz'),
            'pop_2026': d['pop'], 'kids_7_17': d.get('school_age'), 'kids_7_17_pct': pct(d.get('share_7_17')), 'growth_pct_year': d.get('growth_pct'),
            'far_school_pct': pct(1 - m['school'][2]), 'far_kindergarten_pct': pct(1 - m['kindergarten'][2]),
            'far_clinic_pct': pct(1 - m['clinic'][2]), 'far_park_pct': pct(1 - m['park'][2]),
            'school_median_min': m['school_median_min'], 'kindergarten_median_min': m['kindergarten_median_min'],
            'clinic_median_min': m['clinic_median_min'], 'park_median_min': m['park_median_min'],
            'park_300m_pct': pct(m['park_300']), 'all4_in_15min_pct': pct(m['m15'][4]), 'none_or_one_pct': pct(m['m15'][0] + m['m15'][1]),
            'kids_far_school': fl.get('far15'), 'kids_beyond_30min': fl.get('beyond30'),
            'schools_registry': d.get('schools'), 'students': d.get('students'), 'second_shift_pct': d.get('shift2plus_pct'),
            'students_per_school': d.get('students_per_school'), 'buildings_osm': m['buildings']}})
    index.append(dump('tashkent_districts.geojson', feats, 'Районы Ташкента с показателями',
                      '12 районов: население и дети по переписи 2026, доля жителей дальше 15 минут пешком от школы, сада, клиники и парка, вторая смена по реестру школ.',
                      {'pop_2026': 'жители, перепись 2026', 'kids_7_17': 'дети 7–17 лет, перепись', 'far_school_pct': 'жители дальше 15 минут пешком от школы, % (модель)',
                       'all4_in_15min_pct': 'жители, у которых школа, сад, клиника и парк в 15 минутах, %', 'kids_far_school': 'детям 7–17 лет идти в школу дальше 15 минут (модель)',
                       'second_shift_pct': 'ученики во второй смене, % (реестр школ)'}))

    # 2. schools, kindergartens, clinics
    feats = [{'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [s['lon'], s['lat']]}, 'properties': {
        'kind': s['k'], 'kind_ru': KIND_RU.get(s['k'], s['k']), 'subtype': s.get('sub'), 'name': s.get('n'), 'district': name(s.get('d')),
        'residents_nearest': s.get('pn'), 'residents_15min': s.get('p15'), 'kids_walk_here': s.get('kids') if s['k'] == 'school' else None,
        'osm_id': s.get('id')}} for s in sites]
    index.append(dump('tashkent_facilities.geojson', feats, 'Школы, детские сады, клиники',
                      'Точки OpenStreetMap. Для каждой: для скольких жителей она ближайшая, сколько из них в 15 минутах пешком; для школ — сколько детей 7–17 лет идут к ней в модели.',
                      {'kind': 'school / kindergarten / clinic', 'residents_nearest': 'жители, для которых точка ближайшая (модель)', 'residents_15min': 'из них в 15 минутах пешком',
                       'kids_walk_here': 'дети 7–17 лет, для которых школа ближайшая и не дальше 30 минут (модель)'}))

    # 3. where a school is missing
    feats = [{'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [p['lon'], p['lat']]}, 'properties': {
        'rank': i + 1, 'residents_gain': p['pop'], 'district': name(p.get('district'))}} for i, p in enumerate(city['school_sites'])]
    index.append(dump('tashkent_school_gaps.geojson', feats, 'Где не хватает школы',
                      'Точки, где новая школа даст 15-минутную доступность наибольшему числу жителей (жадный алгоритм максимального покрытия). Это места дефицита, не готовые участки.',
                      {'rank': 'порядок выбора', 'residents_gain': 'жители, которые окажутся в 15 минутах от школы (модель)'}))

    # 4. residents by 90 m cell
    half = cells['cell_m'] / 2.0
    feats = []
    for i, p in enumerate(cells['pop']):
        if p <= 0:
            continue
        lon, lat = cells['lon'][i], cells['lat'][i]
        dy, dx = half / 111320.0, half / (111320.0 * math.cos(math.radians(lat)))
        w, e, s, n = round(lon - dx, 5), round(lon + dx, 5), round(lat - dy, 5), round(lat + dy, 5)
        ds, dk, dc, dp = cells['ds'][i], cells['dk'][i], cells['dc'][i], cells['dp'][i]
        near = sum(1 for v in (ds, dk, dc, dp) if 0 <= v <= 15 * SPEED)
        feats.append({'type': 'Feature', 'geometry': {'type': 'Polygon', 'coordinates': [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}, 'properties': {
            'residents': p, 'min_school': minutes(ds), 'min_kindergarten': minutes(dk), 'min_clinic': minutes(dc), 'min_park': minutes(dp),
            'services_15min': near if ds >= 0 else None, 'district': name(cells['districts'][cells['di'][i]]),
            'change_2017_2025': round(cells['ch'][i] / 100.0, 2) if 'ch' in cells else None,
            'change_year': (2000 + cells['yr'][i]) if 'yr' in cells and cells['yr'][i] else None,
            'residents_satellite': cells['pe'][i] if 'pe' in cells else None,
            'heat_anomaly_c': round(cells['an'][i] / 10.0, 1) if 'an' in cells else None,
            'canopy_pct': cells['ca'][i] if 'ca' in cells else None}})
    index.append(dump('tashkent_cells_90m.geojson', feats, 'Жители по ячейкам 90 м',
                      'Население района по переписи 2026, распределённое по объёму жилых зданий (модель Centrum Heat), и минуты пешком по улицам до ближайшей школы, сада, клиники и парка.',
                      {'residents': 'жители в ячейке (модель)', 'min_school': 'минут пешком до школы, 80 м/мин; пусто — рядом нет улицы в OSM',
                       'services_15min': 'сколько из четырёх (школа, сад, клиника, парк) в 15 минутах, 0–4',
                       'change_2017_2025': 'насколько изменился спутниковый «отпечаток» AlphaEarth с 2017 по 2025 год, 0–1 (от 0,25 — сильное изменение)',
                       'change_year': 'год, когда началось изменение (пусто — не менялось)',
                       'residents_satellite': 'жители по регрессии на отпечатках AlphaEarth 2025 года (вторая, независимая оценка)',
                       'heat_anomaly_c': 'температура поверхности летом к медиане города, °C (Centrum Heat)', 'canopy_pct': 'доля ячейки под кронами деревьев, %'}))

    # 5. the way to school: children per street piece
    seg = flows['seg']
    feats = []
    for i in range(0, len(seg), 5):
        if seg[i + 4] < FLOW_MIN:
            continue
        feats.append({'type': 'Feature', 'geometry': {'type': 'LineString', 'coordinates': [[seg[i] / 1e5, seg[i + 1] / 1e5], [seg[i + 2] / 1e5, seg[i + 3] / 1e5]]},
                      'properties': {'children': seg[i + 4]}})
    index.append(dump('tashkent_school_flows.geojson', feats, 'Путь в школу: дети на участках улиц',
                      f'Модель: каждый ребёнок 7–17 лет идёт в ближайшую школу кратчайшим путём по улицам OSM. В файле участки, где проходит от {FLOW_MIN} детей.',
                      {'children': 'детей проходит по участку (модель, не подсчёт)'}))

    # 6. parks and green areas
    parks = load(TK, 'parks.geojson')['features']
    index.append(dump('tashkent_parks.geojson', parks, 'Парки и зелёные зоны',
                      'Полигоны OpenStreetMap с площадью и долей крон. В расчёт «до парка» входят зоны от 0,5 га без кладбищ.',
                      {'kind': 'тип по OSM', 'area_ha': 'площадь, га', 'canopy': 'доля площади под кронами деревьев (Centrum Heat)'}))

    # 7. built-up land that changed after 2017 (AlphaEarth, pipeline/aef_features.py)
    new_path = os.path.join(TK, 'aef_new.json')
    if os.path.exists(new_path):
        nw = load(new_path)
        half = nw['cell_m'] / 2.0
        feats = []
        for i, lon in enumerate(nw['lon']):
            lat = nw['lat'][i]
            dy, dx = half / 111320.0, half / (111320.0 * math.cos(math.radians(lat)))
            w, e, s, n = round(lon - dx, 5), round(lon + dx, 5), round(lat - dy, 5), round(lat + dy, 5)
            feats.append({'type': 'Feature', 'geometry': {'type': 'Polygon', 'coordinates': [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}, 'properties': {
                'change_year': nw['yr'][i], 'change_2017_2025': nw['ch'][i] if nw['ch'][i] <= 1 else round(nw['ch'][i] / 100.0, 2),
                'beyond_15min_school': nw['far'][i], 'residents_model': nw['pop'][i], 'district': name(cells['districts'][nw['di'][i]])}})
        index.append(dump('tashkent_new_development.geojson', feats, 'Новая застройка по спутнику, 2017–2025',
                          'Застроенные ячейки 90 м, где годовой спутниковый «отпечаток» AlphaEarth 2025 года сильно отличается от 2017-го. Слой видит, что поверхность изменилась, но не что построили.',
                          {'change_year': 'год, когда началось изменение', 'change_2017_2025': '1 − косинусное сходство отпечатков 2017 и 2025 годов',
                           'beyond_15min_school': '1 — до ближайшей школы дальше 15 минут пешком', 'residents_model': 'жители по модели расселения (новые кварталы она видит плохо)'}))

    rasters = []
    for fn, title, about in (
            ('tashkent_aef_change_2017_2025.tif', 'Растр: изменение поверхности 2017–2025',
             'GeoTIFF 20 м, EPSG:32642, один канал uint8: изменение отпечатка AlphaEarth ×100 (25 и выше — сильное изменение), 255 — нет данных.'),
            ('tashkent_aef_2025_rgb.tif', 'Растр: «портрет» города по AlphaEarth, 2025',
             'GeoTIFF 20 м, EPSG:32642, три канала: первые три главные компоненты 64-мерного отпечатка. Похожие цвета — похожая застройка и покров.')):
        fp = os.path.join(OUT, fn)
        if os.path.exists(fp):
            rasters.append({'file': fn, 'title': title, 'about': about, 'features': None, 'bytes': os.path.getsize(fp), 'fields': {}, 'raster': True})

    meta = {'generated': time.strftime('%Y-%m-%d'), 'crs': 'WGS 84 (EPSG:4326)', 'licence': 'ODbL 1.0 для слоёв из OpenStreetMap; агрегаты переписи — открытые данные stat.uz; слои AlphaEarth — CC BY 4.0 (The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind)',
            'files': [dict(x, style=x['file'][:-8] + '.qml') for x in index] + rasters, 'tiles': {'buildings': 'data/tk/tiles/{z}/{x}/{y}.pbf', 'zoom': [12, 14],
                                      'about': 'Здания и улицы — векторные тайлы MVT; у зданий высота и метры пешком до школы, сада, клиники, парка (ws, wk, wc, wp).'}}
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)

    styles()
    lines = ['ShaharPulse · открытые слои Ташкента', '=' * 36, '',
             f'Собрано {meta["generated"]} скриптом pipeline/export_open.py. Система координат: {meta["crs"]}.', '',
             'Как открыть в GeoLibre (бесплатная ГИС в браузере, https://web.geolibre.app):',
             '  перетащите файлы .geojson на карту, либо Add Data → Vector Layer.',
             '  3D: Style → 3D extrusion, поле высоты residents (ячейки) или children (улицы).',
             '',
             'Как открыть в QGIS:',
             '  перетащите файлы .geojson в окно QGIS. Рядом с каждым лежит стиль .qml с тем же именем:',
             '  QGIS применит его сам (цвета те же, что в демо). Скачайте .geojson и .qml в одну папку.',
             '  Здания и улицы: Слой → Добавить слой → Добавить слой векторных тайлов → Новое соединение,',
             '  адрес http://127.0.0.1:8765/data/tk/tiles/{z}/{x}/{y}.pbf, масштабы 12–14 (пока запущен сервер демо).',
             '  Стили .qml написаны по формату QGIS 3.x; если стиль не подхватился, слой всё равно откроется.',
             '  Растры .tif (EPSG:32642) открываются перетаскиванием. Для изменения 2017–2025: Свойства → Символика →',
             '  Одноканальное псевдоцветное, минимум 25, максимум 100. Стилей .qml для растров нет.', '']
    for x in index:
        lines += [f'{x["file"]}  ·  {x["features"]} объектов  ·  {x["bytes"] / 1e6:.1f} МБ', f'  {x["title"]}. {x["about"]}']
        lines += [f'    {k}: {v}' for k, v in x['fields'].items()] + ['']
    for x in rasters:
        lines += [f'{x["file"]}  ·  {x["bytes"] / 1e6:.1f} МБ', f'  {x["title"]}. {x["about"]}', '']
    lines += ['Источники: OpenStreetMap contributors (ODbL 1.0); перепись населения 2026 и реестр школ (stat.uz, data.egov.uz);',
              'высоты зданий, кроны и распределение жителей по зданиям — проект Centrum Heat;',
              'AlphaEarth Foundations Satellite Embedding (Google и Google DeepMind, CC BY 4.0), годовые отпечатки 2017–2025.',
              'Оценки «модель» — расчёт, а не учёт: школ в OSM меньше, чем в реестре, поэтому «дальше 15 минут» — оценка сверху.', '']
    with open(os.path.join(OUT, 'README.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))

    for x in index:
        print(f'{x["file"]:36s} {x["features"]:7d} features  {x["bytes"] / 1e6:6.2f} MB')
    return 0


if __name__ == '__main__':
    sys.exit(main())

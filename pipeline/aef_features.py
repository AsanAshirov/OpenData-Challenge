"""AlphaEarth for the whole of Tashkent: what nine years of satellite embeddings add to the census cells.

Input : pipeline/out/aef_city/emb_<2017..2025>.npy   annual embeddings, 64 bands int8, 40 m (aef_city.py)
        pipeline/out/aef_city20/emb_2017.npy, emb_2025.npy   the two end years at 20 m, if they were fetched
        raw/centrum_heat/grid90.json                  the 90 m lattice of the city: residents (model), buildings, canopy, heat
        app/data/tk/cells.json (build_tashkent.py)    the cells with residents, as the app loads them
        app/data/districts.json                       census by district
Output: app/data/tk/aef.json        figures by district and for the city, the year series, the model check
        app/data/tk/aef_new.json    the built cells whose surface changed after 2017, with the year of change
        app/data/tk/aef_cells.bin   one unit vector of 64 int8 per cell of cells.json (2025): "find similar places" in the browser
        app/data/tk/cells.json      gets ch (change 2017 -> 2025, 0-100), yr (year of change or 0), pe (residents by satellite), an (heat), ca (canopy)
        app/open/tashkent_aef_change_2017_2025.tif, tashkent_aef_2025_rgb.tif   rasters for QGIS and GeoLibre

What is measured and what is not. The embedding of a pixel describes how the place looks over a year. 1 - cosine similarity
between two years is high where the surface changed: new buildings, but also demolition, a new road, a cleared field.
A cell counts as changed when it has buildings today and the change is >= THRESH. It says nothing about what was built.

Run after build_tashkent.py:  python -I -X utf8 pipeline/aef_features.py
"""
import json, os, sys, time
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)                      # build_tashkent.py: the same street graph and the same rules for schools
import build_tashkent as B

SRC40 = os.path.join(ROOT, 'pipeline', 'out', 'aef_city')
SRC20 = os.path.join(ROOT, 'pipeline', 'out', 'aef_city20')
TK = os.path.join(ROOT, 'app', 'data', 'tk')
OPEN = os.path.join(ROOT, 'app', 'open')
THRESH = 0.25            # 1 - cosine similarity from which a cell counts as changed (the value used for the first, southern layer)
STABLE = 0.12            # below this the cell is taken as unchanged: the residents model is trained on such cells only
BUILT = 0.03             # share of the cell under buildings from which it counts as built-up
WALK15 = 1200            # metres: 15 minutes at 80 m a minute
MIN_CELLS = 100          # a district share is given only when at least this many changed cells stand behind it
CELL_HA = 0.81
ATTR = 'AlphaEarth Foundations Satellite Embedding V1 (annual, 2017-2025), Google and Google DeepMind, CC BY 4.0, via Source Cooperative tge-labs/aef'


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def deq(x):
    v = x.astype('float32') / 127.5
    return v * np.abs(v)                       # (v / 127.5) ** 2 * sign(v), the de-quantisation given with the dataset


def open_year(folder, year):
    a = np.load(os.path.join(folder, f'emb_{year}.npy'), mmap_mode='r')
    g = json.load(open(os.path.join(folder, f'emb_{year}.json'), encoding='utf-8'))
    return a, g


def norm_of(a):
    n = np.zeros(a.shape[1:], 'float32')
    for k in range(a.shape[0]):
        v = deq(a[k]); n += v * v
    n = np.sqrt(n); n[n == 0] = 1
    return n


def change(a, na, b, nb):
    """1 - cosine similarity per pixel, NaN where either year has no data."""
    dot = np.zeros(a.shape[1:], 'float32')
    for k in range(a.shape[0]):
        dot += deq(a[k]) * deq(b[k])
    c = 1 - dot / (na * nb)
    c[(np.asarray(a[0]) == -128) | (np.asarray(b[0]) == -128)] = np.nan
    return c


class Lattice:
    """The pixels of one raster grid that lie over each 90 m cell."""
    def __init__(self, g, x, y):
        self.g, res = g, g['res_m']
        h = max(1, int(round(45 / res)))                       # 40 m: 3 x 3 pixels, 20 m: 5 x 5
        col = np.clip(((x - g['west']) / res).astype(int), h, g['width'] - h - 1)
        row = np.clip(((g['north'] - y) / res).astype(int), h, g['height'] - h - 1)
        self.idx = [(row + dy, col + dx) for dy in range(-h, h + 1) for dx in range(-h, h + 1)]

    def mean(self, img):
        s = np.zeros(len(self.idx[0][0]), 'float64'); n = np.zeros_like(s)
        for r, c in self.idx:
            v = img[r, c]; ok = ~np.isnan(v)
            s[ok] += v[ok]; n[ok] += 1
        return np.where(n > 0, s / np.maximum(n, 1), np.nan)

    def embedding(self, a, na):
        e = np.zeros((len(self.idx[0][0]), a.shape[0]), 'float32')
        for k in range(a.shape[0]):
            v = deq(a[k]) / na
            for r, c in self.idx:
                e[:, k] += v[r, c]
        n = np.sqrt((e * e).sum(1)); n[n == 0] = 1
        return e / n[:, None]


def school_distance(lon, lat):
    """Walking metres from every cell to the nearest general school, as build_tashkent.py counts them. NaN = no street within 300 m."""
    G = B.build_graph()
    raw = json.loads((B.RAW / 'sites.geojson').read_text(encoding='utf-8'))['features']
    schools = []
    for f in raw:
        p = f['properties']
        if B.KINDS.get(p['kind']) == 'school' and B.keep_site(p['kind'], p.get('name') or ''):
            schools.append({'lon': f['geometry']['coordinates'][0], 'lat': f['geometry']['coordinates'][1]})
    d, _, ok = B.nearest_facility(G, schools)
    node, sn = B.snap(G, lon, lat)
    out = d[node] + sn
    out[(sn > B.SNAP_HOME) | ~np.isfinite(out)] = np.nan
    return out, len(schools)


def write_tif(path, arr, g, nodata=None, photometric=None):
    import rasterio
    from rasterio.transform import from_origin
    arr = arr if arr.ndim == 3 else arr[None]
    prof = {'driver': 'GTiff', 'height': arr.shape[1], 'width': arr.shape[2], 'count': arr.shape[0], 'dtype': arr.dtype.name, 'crs': 'EPSG:32642',
            'transform': from_origin(g['west'], g['north'], g['res_m'], g['res_m']), 'compress': 'deflate', 'tiled': True, 'blockxsize': 256, 'blockysize': 256}
    if nodata is not None: prof['nodata'] = nodata
    if photometric: prof['photometric'] = photometric
    with rasterio.open(path, 'w', **prof) as ds:
        ds.write(arr)
        ds.update_tags(SOURCE=ATTR, LICENSE='CC BY 4.0')


def main():
    from sklearn.decomposition import PCA
    from sklearn.ensemble import HistGradientBoostingRegressor
    from sklearn.metrics import mean_absolute_error, r2_score
    from sklearn.model_selection import GroupKFold
    from scipy.stats import spearmanr

    g90 = json.load(open(os.path.join(ROOT, 'raw', 'centrum_heat', 'grid90.json'), encoding='utf-8'))
    lon, lat = np.array(g90['lon']), np.array(g90['lat'])
    pop, bld = np.array(g90['population'], 'float64'), np.array(g90['building'], 'float64')
    canopy, heat = np.array(g90['canopy'], 'float64'), np.array(g90['anomaly'], 'float64')
    di = np.array(g90['district'])
    ids = [B.district_id(n) for n in g90['districts']]
    N = len(lon)
    x, y = B.TO_UTM.transform(lon, lat)
    cells = json.load(open(os.path.join(TK, 'cells.json'), encoding='utf-8'))
    keep = pop > 0
    assert keep.sum() == len(cells['lon']) and np.allclose(lon[keep], cells['lon'], atol=1e-5), 'cells.json is not the pop > 0 part of grid90.json'
    census = json.load(open(os.path.join(ROOT, 'app', 'data', 'districts.json'), encoding='utf-8'))
    census = {d['id']: d for d in (census if isinstance(census, list) else census.get('districts', census))}

    # --- the year series at 40 m
    years = sorted(int(f[4:8]) for f in os.listdir(SRC40) if f.startswith('emb_') and f.endswith('.npy'))
    assert years[0] == 2017 and years[-1] == 2025, years
    a17, g40 = open_year(SRC40, 2017); n17 = norm_of(a17)
    L40 = Lattice(g40, x, y)
    series = {}
    for yr in years[1:]:
        b, g = open_year(SRC40, yr)
        assert (g['west'], g['north'], g['width']) == (g40['west'], g40['north'], g40['width'])
        series[yr] = L40.mean(change(a17, n17, b, norm_of(b)))
    log('years', years, '| change 2017 -> 2025 at 40 m by cell: p50 %.3f p90 %.3f p99 %.3f' % tuple(np.nanpercentile(series[2025], [50, 90, 99])))

    # --- the end years: 20 m when they are there, else 40 m
    fine = os.path.exists(os.path.join(SRC20, 'emb_2017.npy')) and os.path.exists(os.path.join(SRC20, 'emb_2025.npy'))
    src = SRC20 if fine else SRC40
    a, gf = open_year(src, 2017); b, _ = open_year(src, 2025)
    na, nb = norm_of(a), norm_of(b)
    pix = change(a, na, b, nb)
    LF = Lattice(gf, x, y)
    ch = LF.mean(pix)
    emb = LF.embedding(b, nb)
    log('end years at', gf['res_m'], 'm; pixels over a cell:', len(LF.idx), '| change by cell p50 %.3f p90 %.3f p99 %.3f' % tuple(np.nanpercentile(ch, [50, 90, 99])))

    built = bld >= BUILT
    new = built & (np.nan_to_num(ch, nan=0) >= THRESH)
    log(f'cells {N}, built-up {int(built.sum())}, with residents {int(keep.sum())}, changed and built-up {int(new.sum())} ({int((new & ~keep).sum())} of them without residents in the model)')

    # --- the year of change: the first year from which the cell stays at least half-way to its 2025 state
    ys = years[1:]
    S = np.column_stack([np.nan_to_num(series[v], nan=0) for v in ys])
    half = S[:, -1:] / 2
    stays = np.flip(np.logical_and.accumulate(np.flip(S >= half, 1), 1), 1)        # true from this year to the end
    year_of = np.array(ys)[np.argmax(stays, 1)]
    year_of = np.where(new, year_of, 0)

    # --- distance to school for every cell (cells.json holds it for cells with residents only)
    ds, n_schools = school_distance(lon, lat)
    chk = np.array(cells['ds'], 'float64'); mine = np.where(np.isnan(ds[keep]), -1, np.round(ds[keep] / 10) * 10)
    log(f'schools {n_schools}; distance agrees with cells.json in {100 * (mine == chk).mean():.1f}% of cells')
    street = ~np.isnan(ds)
    far = street & (ds > WALK15)

    # --- residents from the embedding: learn "how many people live in a place that looks like this" on unchanged built-up cells
    stable = built & (np.nan_to_num(ch, nan=1) < STABLE)
    blk = np.floor(x / 1500).astype(np.int64) * 100000 + np.floor(y / 1500).astype(np.int64)      # 1.5 km blocks: neighbours never sit on both sides of a split
    Xs, ts = emb[stable], np.sqrt(pop[stable])
    mk = lambda: HistGradientBoostingRegressor(max_iter=300, learning_rate=0.08, max_leaf_nodes=31, l2_regularization=1.0, random_state=0)
    cv = np.zeros(len(ts))
    for tr, te in GroupKFold(5).split(Xs, ts, blk[stable]):
        cv[te] = mk().fit(Xs[tr], ts[tr]).predict(Xs[te])
    cv = np.clip(cv, 0, None) ** 2
    model = {'train_cells': int(stable.sum()), 'r2': round(float(r2_score(pop[stable], cv)), 3), 'mae': round(float(mean_absolute_error(pop[stable], cv)), 1),
             'mean': round(float(pop[stable].mean()), 1), 'sum_ratio': round(float(cv.sum() / pop[stable].sum()), 3), 'blocks_m': 1500, 'folds': 5}
    sat = np.clip(mk().fit(Xs, ts).predict(emb), 0, None) ** 2
    sat[~built] = 0
    log('residents by satellite, cross-check on blocks of 1.5 km:', model)

    # --- figures by district and for the city: by area, because the residents model barely sees new quarters
    def figures(m):
        b_, n_ = m & built, m & new
        f = {'built_cells': int(b_.sum()), 'cells_new': int(n_.sum()), 'ha_new': int(round(n_.sum() * CELL_HA)), 'share_new': round(float(n_.sum() / max(1, b_.sum())), 4),
             'far_new': round(float((n_ & far).sum() / (n_ & street).sum()), 4) if (n_ & street).sum() >= MIN_CELLS else None,
             'far_old': round(float((b_ & ~new & far).sum() / (b_ & ~new & street).sum()), 4) if (b_ & ~new & street).sum() else None,
             'pop_model': int(round(pop[n_].sum())), 'pop_sat': int(round(sat[n_].sum())),
             'by_year': {str(v): int(round((n_ & (year_of == v)).sum() * CELL_HA)) for v in ys}}
        return f
    stats = {ids[j]: figures(di == j) for j in range(len(ids))}
    city = figures(np.ones(N, bool))
    city['per_cell_model'] = [round(float(pop[new].mean()), 1), round(float(pop[built & ~new].mean()), 1)]
    for did, v in sorted(stats.items(), key=lambda kv: -kv[1]['ha_new']):
        log(f"{census[did]['name_ru']:26s} changed {v['ha_new']:5d} ha ({100 * v['share_new']:4.1f}% of built-up)  far from school: changed {v['far_new']}, rest {v['far_old']}  residents: model {v['pop_model']}, satellite {v['pop_sat']}  {v['by_year']}")
    log('city', json.dumps(city))

    # --- does the satellite agree with the census? growth of residents by district against the share of changed built-up land
    gr = [census[d].get('growth_pct') for d in ids]; sh = [stats[d]['share_new'] for d in ids]
    rho = spearmanr(gr, sh)
    top = lambda v: {ids[i] for i in np.argsort(v)[-4:]}
    agree = {'spearman': round(float(rho.statistic), 2), 'p': round(float(rho.pvalue), 3), 'top4_same': top(gr) == top(sh), 'top4': sorted(top(sh), key=lambda d: -stats[d]['share_new']),
             'window': census[ids[0]].get('growth_window')}
    log('census growth against satellite change:', agree)

    # --- outputs for the app
    kc = lambda v: [int(q) for q in v[keep]]
    cells['ch'] = [(-1 if np.isnan(v) else int(round(min(1.0, max(0.0, v)) * 100))) for v in ch[keep]]
    cells['yr'] = kc(np.where(year_of > 0, year_of - 2000, 0))
    cells['an'] = [(0 if np.isnan(v) else int(round(v * 10))) for v in heat[keep]]          # summer surface against the city median, tenths of a degree
    cells['ca'] = [int(round(100 * v)) for v in canopy[keep]]                                # tree canopy, per cent of the cell
    cells.pop('ty', None)
    cells['pe'] = kc(np.round(sat))
    json.dump(cells, open(os.path.join(TK, 'cells.json'), 'w', encoding='utf-8'), separators=(',', ':'))
    np.clip(np.round(emb[keep] * 127), -127, 127).astype('int8').tofile(os.path.join(TK, 'aef_cells.bin'))
    i = np.flatnonzero(new)
    json.dump({'cell_m': 90, 'lon': [round(float(v), 5) for v in lon[i]], 'lat': [round(float(v), 5) for v in lat[i]], 'yr': [int(v) for v in year_of[i]],
               'ch': [int(round(v * 100)) for v in ch[i]], 'di': [int(v) for v in di[i]], 'far': [int(v) for v in far[i]], 'pop': [int(round(v)) for v in pop[i]]},
              open(os.path.join(TK, 'aef_new.json'), 'w', encoding='utf-8'), separators=(',', ':'))
    meta = {'threshold': THRESH, 'built_share': BUILT, 'pixel_m': gf['res_m'], 'series_pixel_m': g40['res_m'], 'years': years, 'min_cells': MIN_CELLS,
            'city': city, 'districts': stats, 'census': agree, 'model': model, 'source': ATTR}
    json.dump(meta, open(os.path.join(TK, 'aef.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # --- rasters for QGIS and GeoLibre: the change itself and a three-colour picture of the 2025 embedding
    os.makedirs(OPEN, exist_ok=True)
    write_tif(os.path.join(OPEN, 'tashkent_aef_change_2017_2025.tif'), np.where(np.isnan(pix), 255, np.clip(np.round(pix * 100), 0, 200)).astype('uint8'), gf, nodata=255)
    step = max(1, int(np.sqrt(b.shape[1] * b.shape[2] / 60000)))
    sample = np.stack([deq(b[k][::step, ::step]) / nb[::step, ::step] for k in range(b.shape[0])], -1).reshape(-1, b.shape[0])
    pca = PCA(3, random_state=0).fit(sample)
    rgb = np.zeros((3,) + b.shape[1:], 'float32')
    for k in range(b.shape[0]):
        v = deq(b[k]) / nb - pca.mean_[k]
        for c in range(3): rgb[c] += v * pca.components_[c, k]
    for c in range(3):
        lo, hi = np.percentile(rgb[c], [2, 98]); rgb[c] = np.clip((rgb[c] - lo) / (hi - lo), 0, 1) * 255
    write_tif(os.path.join(OPEN, 'tashkent_aef_2025_rgb.tif'), rgb.astype('uint8'), gf, photometric='RGB')
    Image.fromarray(np.moveaxis(rgb.astype('uint8'), 0, -1)).save(os.path.join(ROOT, 'pipeline', 'out', 'aef_city', 'aef_2025_rgb_preview.png'))
    log('PCA of the 2025 embedding: variance kept by 3 components %.1f%%' % (100 * pca.explained_variance_ratio_.sum()))
    log('wrote aef.json, aef_new.json (%d cells), aef_cells.bin (%d x 64), cells.json, two GeoTIFFs' % (len(i), int(keep.sum())))
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())

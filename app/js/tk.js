// Whole Tashkent in 3D: 257 thousand buildings and the streets come as vector tiles (OpenStreetMap, built for our
// Centrum Heat project); every building carries the walking distance to the nearest school, kindergarten and clinic.
// From zoom 13 the tiles hold every building; the zoom 12 tiles hold the large and the tall ones.
// Parks, water, facilities, residents per 90 m cell and the district outlines are separate layers read from files.
import { POI_COLORS, addHatch } from './city.js';
import { metres } from './walk.js';

export const ACCESS = {
  school: { prop: 'ws', cell: 'ds', label: 'До школы', to: 'до школы', from: 'от школы' },
  kindergarten: { prop: 'wk', cell: 'dk', label: 'До детского сада', to: 'до детского сада', from: 'от детского сада' },
  clinic: { prop: 'wc', cell: 'dc', label: 'До клиники или больницы', to: 'до клиники или больницы', from: 'от клиники или больницы' },
  park: { prop: 'wp', cell: 'dp', label: 'До парка или зелёной зоны', to: 'до парка', from: 'от парка' },
};
// The analyses of the city, in groups. Each one recolours the buildings, the 90 m cells or the streets.
export const ANALYSES = [
  { group: 'Пешком по улицам', items: [['school', 'До школы'], ['kindergarten', 'До сада'], ['clinic', 'До клиники'], ['park', 'До парка'], ['m15', '15-минутный город']] },
  { group: 'Люди', items: [['flow', 'Путь в школу'], ['pop', 'Жители']] },
  { group: 'Среда и форма', items: [['heat', 'Жара'], ['height', 'Высота']] },
  { group: 'Спутник · AlphaEarth', items: [['new', 'Новая застройка'], ['like', 'Похожие места']] },
];
export const COLOR_MODES = Object.fromEntries(ANALYSES.flatMap(g => g.items));
// how many of school, kindergarten, clinic and park are within 15 minutes: 0 (dark) to 4 (light), the same hue as the minutes
export const M15_RAMP = ['#8f2f17', '#c24b2c', '#e59a7b', '#f0c9b3', '#f6efe1'];
// residents per hectare of a 90 m cell: one hue, light to dark; density is not good or bad, so not the red of the minutes
export const LIKE_RAMP = ['#e9e4da', '#f0c9b3', '#e59a7b', '#c24b2c', '#8f2f17'];   // the rest, then the closest 20, 10, 5 and 2 per cent of cells
export const LIKE_TOP = [0.2, 0.1, 0.05, 0.02];
export const NEW_RAMP = ['#f0c9b3', '#e59a7b', '#c24b2c', '#8f2f17'];   // the year a place began to change: 2018-19, 2020-21, 2022-23, 2024-25
export const NEW_STEPS = [2020, 2022, 2024];
export const POP_RAMP = ['#e8edf1', '#c2d0dd', '#8ea7c0', '#56779e', '#2a4a73'];
export const POP_LABELS = ['до 50', '50–100', '100–200', '200–400', 'от 400 чел./га'];
export const FLOW_STOPS = [[25, '#eba184'], [300, '#d9472b'], [1500, '#8f2f17'], [5000, '#4a1309']];
// minutes on foot: up to 5, 10, 15, 20, more. One hue, light to dark: darker = farther.
export const ACCESS_RAMP = ['#f6efe1', '#f0c9b3', '#e59a7b', '#c24b2c', '#8f2f17'];
export const ACCESS_LABELS = ['до 5', '5–10', '10–15', '15–20', 'от 20 мин'];
export const NO_DATA = '#d5d0c4';
export const HEAT_STOPS = [[-6, '#3f6fa8'], [-2, '#b9cbe0'], [0, '#efece4'], [2, '#e9b59d'], [5, '#c24b2c'], [8, '#7d2412']];
// the metres to a school can be overridden by a state of the feature: a new school put on the map (`ns`)
const walkVal = prop => (prop === 'ws' || prop === 'ds' ? ['coalesce', ['feature-state', 'ns'], ['get', prop], -1] : ['coalesce', ['get', prop], -1]);
const stepColor = prop => ['step', walkVal(prop), NO_DATA, 0, ACCESS_RAMP[0], 410, ACCESS_RAMP[1], 810, ACCESS_RAMP[2], 1210, ACCESS_RAMP[3], 1610, ACCESS_RAMP[4]];
const HEIGHT = ['coalesce', ['get', 'height_m'], 6];
const HEIGHT_COLOR = ['interpolate', ['linear'], HEIGHT, 4, '#e9e4da', 20, '#f7f5f0', 45, '#ffffff'];
const HEAT_COLOR = ['interpolate', ['linear'], ['coalesce', ['get', 'anomaly_c'], 0], ...HEAT_STOPS.flat()];
const KIND_COLOR = ['match', ['get', 'k'], 'school', POI_COLORS.school, 'kindergarten', POI_COLORS.kindergarten, POI_COLORS.clinic];
const within = p => ['case', ['all', ['>=', ['coalesce', ['get', p], -1], 0], ['<=', ['coalesce', ['get', p], 99999], 1200]], 1, 0];
// the colours of "how many of the chosen kinds are near": none (dark) to all of them (light), for two, three or four kinds
export const multiRamp = n => Array.from({ length: n + 1 }, (_, h) => M15_RAMP[Math.round(h * 4 / n)]);
const m15Color = props => {
  const cols = multiRamp(props.length), arms = cols.slice(0, -1).flatMap((c, h) => [h, c]);
  return ['case', ['<', ['coalesce', ['get', props[0]], -1], 0], NO_DATA, ['match', ['+', 0, ...props.map(within)], ...arms, cols[cols.length - 1]]];
};
const ALL4 = ['school', 'kindergarten', 'clinic', 'park'];
// the kinds ticked in the legend: with two or more of them "everything nearby" counts only these; their markers are the ones drawn
const multiKinds = () => (T.kinds && T.kinds.length > 1 ? T.kinds : ALL4);
const POP_COLOR = ['step', ['get', 'p'], POP_RAMP[0], 41, POP_RAMP[1], 81, POP_RAMP[2], 162, POP_RAMP[3], 324, POP_RAMP[4]];   // 0.81 ha per cell
const PALE = { height: 1, pop: 1, flow: 1, like: 1, new: 1 };          // analyses drawn on the ground: the buildings stay pale above them
// cells: tall columns from afar that sink into low blocks at district zoom; in the residents analysis they stay columns
const CELL_H = ['interpolate', ['linear'], ['zoom'], 11.6, ['*', ['get', 'p'], 2.2], 12.35, 3];
const CELL_OP = ['interpolate', ['linear'], ['zoom'], 12.8, 0.94, 13.05, 0];
const SM = ['coalesce', ['feature-state', 'sm'], 0];        // class of likeness to the chosen place, 0-4 (a state of the cell, not its data)
const LIKE_COLOR = ['match', SM, 4, LIKE_RAMP[4], 3, LIKE_RAMP[3], 2, LIKE_RAMP[2], 1, LIKE_RAMP[1], LIKE_RAMP[0]];
const CELL_H_LIKE = ['interpolate', ['linear'], ['zoom'], 10.5, ['+', 4, ['*', SM, SM, 30]], 14.5, ['+', 2, ['*', SM, SM, 4]]];
const NEW_COLOR = ['step', ['get', 'yr'], NEW_RAMP[0], NEW_STEPS[0], NEW_RAMP[1], NEW_STEPS[1], NEW_RAMP[2], NEW_STEPS[2], NEW_RAMP[3]];
const NEW_H = ['interpolate', ['linear'], ['zoom'], 10.5, 240, 12.3, 70, 13.2, 2.2];        // slabs from afar, a tint on the ground up close
const CELL_HEAT = ['interpolate', ['linear'], ['coalesce', ['get', 'a'], 0], ...HEAT_STOPS.flat()];
const CELL_H_POP = ['interpolate', ['linear'], ['zoom'], 11, ['*', ['get', 'p'], 2.2], 14.5, ['*', ['get', 'p'], 0.5]];
const D_FILL_OP = ['interpolate', ['linear'], ['zoom'], 10, 0.6, 11.8, 0.4, 12.45, 0];
const D_FILL_OP_FAINT = ['interpolate', ['linear'], ['zoom'], 10, 0.16, 11.8, 0.1, 12.45, 0];   // under the streets or the resident columns the district fill only hints
const POI_H = ['interpolate', ['linear'], ['zoom'], 13, 0, 13.8, 46];
const POI_R = ['interpolate', ['linear'], ['zoom'], 10, 1.7, 13.4, 4];
// in the way-to-school analysis a school stands as tall as the number of children who walk to it
const KIDS = ['coalesce', ['get', 'kids'], 0];
const POI_H_FLOW = ['interpolate', ['linear'], ['zoom'], 12.6, 0, 13.4, ['+', 16, ['*', 0.05, KIDS]]];
const POI_R_FLOW = ['interpolate', ['linear'], ['zoom'], 10, ['+', 0.8, ['/', ['sqrt', KIDS], 26]], 13.4, ['+', 2, ['/', ['sqrt', KIDS], 9]]];
const FLOW_W = ['interpolate', ['linear'], ['sqrt', ['get', 'f']], 5, 0.7, 30, 4, 80, 10];
const S2 = y => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${y}_3857/default/g/{z}/{y}/{x}.jpg`;
export const S2_YEARS = [2018, 2025];

export const T = { meta: null, sites: [], parks: null, water: null, outlines: null, cells: null, mode: 'school', kinds: ['school'], hover: null, labels: [] };
const getJSON = u => fetch(u, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
// The big layers go to the map as files (pipeline/build_map_layers.py): its worker fetches and parses them. An object
// handed to setData is first copied value by value on the page's thread, which froze the page for two seconds with the cells.
const file = f => new URL('data/tk/' + f, location.href).href;

export async function tkLoad() {
  if (T.meta) return T;
  const [meta, sites, parks, water, outlines] = await Promise.all(['city.json', 'sites.json', 'parks.geojson', 'water.geojson', 'districts.geojson'].map(f => getJSON('data/tk/' + f)));
  Object.assign(T, { meta, sites: sites || [], parks, water, outlines });
  T.sites.forEach((s, i) => { s.i = i; });
  return T;
}
let cellsPromise = null;
export function tkCells() {
  cellsPromise ||= getJSON('data/tk/cells.json').then(c => {
    T.cells = c;
    if (c) { const ix = []; for (let i = 0; i < c.pop.length; i++) if (c.pop[i] >= 3) ix.push(i); T.cellIdx = Int32Array.from(ix); }   // the cells that are drawn
    return c;
  });
  return cellsPromise;
}

const sq = (lon, lat, half) => {
  const dx = half / (111320 * Math.cos(lat * Math.PI / 180)), dy = half / 111320;
  return [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]];
};
const fc = features => ({ type: 'FeatureCollection', features });
const EMPTY = fc([]);
function bldColor(mode) {
  const c = PALE[mode] ? HEIGHT_COLOR : mode === 'heat' ? HEAT_COLOR : mode === 'm15' ? m15Color(multiKinds().map(q => ACCESS[q].prop)) : stepColor(ACCESS[mode].prop);
  return ['case', ['boolean', ['feature-state', 'sel'], false], '#1d1d1b', ['boolean', ['feature-state', 'hover'], false], '#57534a', c];
}

// districts: FeatureCollection of the 12 city districts with `far` = share of residents beyond 15 minutes, by kind
export function tkAddLayers(map, districts) {
  if (map.getSource('tk')) return;
  addHatch(map);
  const before = ['walk-x', 'dev-r-l', 'dev-x'].find(id => map.getLayer(id));
  const add = (layer) => map.addLayer(layer, before);
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  for (const [i, y] of S2_YEARS.entries()) {
    map.addSource('tk-s2' + i, { type: 'raster', tiles: [S2(y)], tileSize: 256, maxzoom: 15,
      attribution: i ? '' : `Sentinel-2 cloudless ${S2_YEARS.join(', ')} © EOX (CC BY-NC-SA 4.0)` });
    add({ id: 'tk-s2' + i, type: 'raster', source: 'tk-s2' + i, layout: { visibility: 'none' }, paint: { 'raster-opacity': i ? 0 : 1, 'raster-fade-duration': 0 } });
  }
  map.addSource('tk', { type: 'vector', tiles: [base + 'data/tk/tiles/{z}/{x}/{y}.pbf'], minzoom: 12, maxzoom: 14, bounds: T.meta.tile_bounds });
  // tiles that left the view keep their buffers in video memory: keep few of them (an internal field, so only if it is there)
  try { const tm = map.style.tileManagers.tk; tm._maxTileCacheSize = 10; tm.updateCacheSize(map.transform); } catch (e) { /* a memory saving only */ }
  map.addSource('tk-d', { type: 'geojson', data: districts, promoteId: 'geo_id' });
  add({ id: 'tk-d-fill', type: 'fill', source: 'tk-d', paint: {
    'fill-color': ['step', ['coalesce', ['feature-state', 'far'], -1], NO_DATA, 0, ACCESS_RAMP[0], 0.08, ACCESS_RAMP[1], 0.12, ACCESS_RAMP[2], 0.2, ACCESS_RAMP[3], 0.3, ACCESS_RAMP[4]],
    'fill-opacity': D_FILL_OP } });
  farState(map);
  if (T.parks) { map.addSource('tk-green', { type: 'geojson', data: file('parks.geojson') }); add({ id: 'tk-green', type: 'fill', source: 'tk-green', minzoom: 11, paint: { 'fill-pattern': 'hatch', 'fill-opacity': 0.9 } }); }
  if (T.water) {
    map.addSource('tk-water', { type: 'geojson', data: file('water.geojson') });
    add({ id: 'tk-water', type: 'line', source: 'tk-water', minzoom: 11, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#93b1cd',
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'kind'], ['river', 'canal'], 1.2, 0.3], 16, ['match', ['get', 'kind'], ['river', 'canal'], 9, 3]] } });
  }
  const main = ['primary', 'secondary', 'trunk'];
  add({ id: 'tk-st', type: 'line', source: 'tk', 'source-layer': 'streets', minzoom: 12, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8d99a6',
    'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['match', ['get', 'highway'], main, 1.3, 0.4], 16, ['match', ['get', 'highway'], main, 9, 'tertiary', 6, 3.2]] } });
  // children on their way to school: street pieces by the number of children (model), quiet pieces only up close
  map.addSource('tk-flow', { type: 'geojson', data: EMPTY, maxzoom: 14, buffer: 16, tolerance: 0.5 });
  add({ id: 'tk-flow', type: 'line', source: 'tk-flow', filter: ['>=', ['get', 'f'], ['step', ['zoom'], 150, 11.2, 80, 12.2, 40, 13, 25]],
    layout: { visibility: 'none', 'line-cap': 'round', 'line-sort-key': ['get', 'f'] },
    paint: { 'line-color': ['interpolate', ['linear'], ['get', 'f'], ...FLOW_STOPS.flat()],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['*', 0.55, FLOW_W], 13, FLOW_W, 16, ['*', 2.2, FLOW_W]] } });
  map.addSource('tk-cells', { type: 'geojson', data: file('cells.geojson'), promoteId: 'i' });
  // residents per 90 m cell: tall columns from afar; between zoom 12 and 13 they sink into low blocks that stand for the
  // small houses (the zoom 12 tiles carry only the large and the tall buildings); from zoom 13 every building is drawn
  add({ id: 'tk-cells', type: 'fill-extrusion', source: 'tk-cells', maxzoom: 13.05, paint: { 'fill-extrusion-color': stepColor('ds'),
    'fill-extrusion-height': CELL_H, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': CELL_OP } });
  map.addSource('tk-new', { type: 'geojson', data: EMPTY });
  add({ id: 'tk-new', type: 'fill-extrusion', source: 'tk-new', layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': NEW_COLOR, 'fill-extrusion-height': NEW_H, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.92 } });
  // cast shadows: the footprints moved away from the sun, longer for the taller buildings (lengths in metres, so the offset doubles with every zoom level).
  // Only from zoom 14 and only for buildings of three floors and more: at the district scale they would cost load time and not be seen.
  const mpp12 = 78271.517 * Math.cos(41.3 * Math.PI / 180) / 4096;
  [[9, 20, 12], [20, 40, 24], [40, 1e4, 42]].forEach(([lo, hi, len], i) => add({ id: 'tk-sh' + i, type: 'fill', source: 'tk', 'source-layer': 'buildings', minzoom: 14,
    filter: ['all', ['>=', HEIGHT, lo], ['<', HEIGHT, hi]], paint: { 'fill-color': '#1d1d1b', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, 0.17], 'fill-antialias': false, 'fill-translate-anchor': 'map',
      'fill-translate': ['interpolate', ['exponential', 2], ['zoom'], 12, ['literal', [SUN[0] * len / mpp12, -SUN[1] * len / mpp12]], 18, ['literal', [SUN[0] * len / mpp12 * 64, -SUN[1] * len / mpp12 * 64]]] } }));
  map.setLight({ anchor: 'map', position: [1.4, 210, 42], color: '#ffffff', intensity: 0.42 });
  add({ id: 'tk-bld', type: 'fill-extrusion', source: 'tk', 'source-layer': 'buildings', minzoom: 12, paint: { 'fill-extrusion-color': bldColor(T.mode),
    'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 12, 0, 12.45, HEIGHT], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } });
  add({ id: 'tk-d-line', type: 'line', source: 'tk-d', paint: { 'line-color': '#1d1d1b', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 1.8], 'line-dasharray': [4, 3], 'line-opacity': 0.75 } });
  add({ id: 'tk-d-focus', type: 'line', source: 'tk-d', filter: ['==', ['get', 'geo_id'], ''], paint: { 'line-color': '#1d1d1b', 'line-width': 2.8 } });
  // facilities: dots from afar, coloured prisms that stand above the roofs up close
  map.addSource('tk-poi', { type: 'geojson', data: file('poi.geojson'), promoteId: 'i' });
  map.addSource('tk-poi-sq', { type: 'geojson', data: file('poi_sq.geojson'), promoteId: 'i' });
  add({ id: 'tk-poi-c', type: 'circle', source: 'tk-poi', maxzoom: 13.4, paint: { 'circle-color': KIND_COLOR, 'circle-radius': POI_R,
    'circle-stroke-color': '#fff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 13.4, 1] } });
  add({ id: 'tk-poi-x', type: 'fill-extrusion', source: 'tk-poi-sq', minzoom: 12.6, paint: { 'fill-extrusion-color': KIND_COLOR, 'fill-extrusion-height': POI_H, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1 } });
  map.addSource('tk-walk', { type: 'geojson', data: EMPTY });
  add({ id: 'tk-walk', type: 'circle', source: 'tk-walk', layout: { visibility: 'none' }, paint: { 'circle-color': '#1d1d1b', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1, 13, 2.3, 16, 4.2],
    'circle-stroke-color': '#fff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 0.2, 13, 0.7] } });
  for (const id of ['tk-catch', 'tk-route', 'tk-mark', 'tk-prop']) map.addSource(id, { type: 'geojson', data: EMPTY });
  add({ id: 'tk-catch-x', type: 'fill-extrusion', source: 'tk-catch', paint: { 'fill-extrusion-color': ['match', ['get', 'band'], 0, '#8f2f17', 1, '#d9472b', '#eba184'], 'fill-extrusion-height': 2.4, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.95 } });
  add({ id: 'tk-route-x', type: 'fill-extrusion', source: 'tk-route', paint: { 'fill-extrusion-color': KIND_COLOR, 'fill-extrusion-height': 5, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.96 } });
  add({ id: 'tk-mark-x', type: 'fill-extrusion', source: 'tk-mark', paint: { 'fill-extrusion-color': ['coalesce', ['get', 'c'], '#1d1d1b'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1 } });
  add({ id: 'tk-prop-x', type: 'fill-extrusion', source: 'tk-prop', layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': '#1d1d1b', 'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 10, 900, 14, 260], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1 } });
  map.getSource('tk-prop').setData(fc((T.meta.school_sites || []).map((p, i) => ({ type: 'Feature', id: i, properties: { n: i + 1 }, geometry: { type: 'Polygon', coordinates: sq(p.lon, p.lat, 26) } }))));
}

export const TK_LAYERS = { bld: ['tk-sh0', 'tk-sh1', 'tk-sh2', 'tk-bld'], roads: ['tk-st'], green: ['tk-green'], water: ['tk-water'], poi: ['tk-poi-c', 'tk-poi-x'] };
const ALWAYS = ['tk-d-fill', 'tk-d-line', 'tk-d-focus', 'tk-cells', 'tk-catch-x', 'tk-route-x', 'tk-mark-x'];
export function tkShow(map, on, show = {}) {
  const vis = (id, v) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none'); };
  for (const [k, ids] of Object.entries(TK_LAYERS)) for (const id of ids) vis(id, on && show[k] !== false);
  for (const id of ALWAYS) vis(id, on);
  vis('tk-cells', on && show.cells !== false);
  vis('tk-prop-x', on && !!show.prop);
  if (!on) for (const i of S2_YEARS.keys()) vis('tk-s2' + i, false);
  T.shown = on;
  const flow = on && T.mode === 'flow';
  vis('tk-flow', flow); vis('tk-walk', flow); tkWalkers(map, flow);
  vis('tk-new', on && T.mode === 'new');
  for (const m of T.labels) m.getElement().style.display = on ? '' : 'none';
  for (const m of T.props || []) m.getElement().style.display = on && show.prop ? '' : 'none';
}
// numbered marks where a school is missing: a post is one pixel wide from afar, a mark is not
export function tkProposals(map, onClick) {
  if (T.props) return;
  T.props = (T.meta.school_sites || []).map((p, i) => {
    const el = document.createElement('button'); el.className = 'tk-prop'; el.type = 'button'; el.textContent = i + 1; el.title = 'Здесь не хватает школы';
    el.onclick = e => { e.stopPropagation(); onClick(i); };
    return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -4] }).setLngLat([p.lon, p.lat]).addTo(map);
  });
}
function poiFilter(map) {
  const f = T.mode === 'flow' ? ['==', ['get', 'k'], 'school'] : T.kinds ? ['in', ['get', 'k'], ['literal', T.kinds]] : null;
  for (const id of ['tk-poi-c', 'tk-poi-x']) if (map.getLayer(id)) map.setFilter(id, f);
}
// remember the ticked kinds; with a map, redraw only the markers (the colours follow at the next tkSetMode)
export function tkKinds(map, kinds) { T.kinds = kinds.slice(); if (map) poiFilter(map); }
export function tkSetMode(map, mode) {
  T.mode = mode;
  const set = (id, k, v) => { if (map.getLayer(id)) map.setPaintProperty(id, k, v); };
  set('tk-bld', 'fill-extrusion-color', bldColor(mode));
  if (map.getLayer('tk-cells')) {
    const pop = mode === 'pop', like = mode === 'like';
    set('tk-cells', 'fill-extrusion-color', ACCESS[mode] ? stepColor(ACCESS[mode].cell) : mode === 'm15' ? m15Color(multiKinds().map(q => ACCESS[q].cell)) : pop ? POP_COLOR : like ? LIKE_COLOR : mode === 'heat' ? CELL_HEAT : '#e4ded2');
    map.setLayerZoomRange('tk-cells', 0, pop || like ? 24 : 13.05);
    set('tk-cells', 'fill-extrusion-height', pop ? CELL_H_POP : like ? CELL_H_LIKE : CELL_H);
    set('tk-cells', 'fill-extrusion-opacity', pop || like ? 0.92 : mode === 'flow' || mode === 'new' ? 0 : CELL_OP);
  }
  // the district fill under the columns: five classes of the 12 district values of this analysis
  if (map.getSource('tk-d') && T.districts) {
    const key = 'far_' + (ACCESS[mode] || mode === 'm15' ? mode : 'school');
    farState(map, key);
    const v = T.districts.features.map(f => f.properties[key]).filter(x => x != null).sort((a, b) => a - b);
    if (v.length >= 10) {
      const q = k => v[Math.min(v.length - 1, Math.round(k * (v.length - 1)))], b = [q(0.2), q(0.4), q(0.6), q(0.8)].map((x, i) => x + i * 1e-6);
      set('tk-d-fill', 'fill-color', ['step', ['coalesce', ['feature-state', 'far'], -1], NO_DATA, 0, ACCESS_RAMP[0], b[0], ACCESS_RAMP[1], b[1], ACCESS_RAMP[2], b[2], ACCESS_RAMP[3], b[3], ACCESS_RAMP[4]]);
    }
  }
  set('tk-d-fill', 'fill-opacity', PALE[mode] || mode === 'heat' ? D_FILL_OP_FAINT : D_FILL_OP);
  // the way to school: only schools stay, as tall as the children who walk to them; streets and walkers come on
  const flow = mode === 'flow';
  poiFilter(map);
  set('tk-poi-x', 'fill-extrusion-height', flow ? POI_H_FLOW : POI_H);
  set('tk-poi-c', 'circle-radius', flow ? POI_R_FLOW : POI_R);
  for (const id of ['tk-flow', 'tk-walk']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', flow && T.shown ? 'visible' : 'none');
  if (map.getLayer('tk-new')) map.setLayoutProperty('tk-new', 'visibility', mode === 'new' && T.shown ? 'visible' : 'none');
  if (mode === 'new') tkAef().then(() => tkNewYear(map, T.newYear || 2025));
  if (flow) tkFlows(map).then(() => tkWalkers(map, T.mode === 'flow' && !!T.shown)); else tkWalkers(map, false);
}
// the value of the analysis for each of the 12 districts lives in the feature state, so a change of topic sends nothing to the worker
function farState(map, key = 'far') {
  if (T.districts && map.getSource('tk-d')) for (const f of T.districts.features) map.setFeatureState({ source: 'tk-d', id: f.properties.geo_id }, { far: f.properties[key] ?? -1 });
}
// children of 7-17 walking to the nearest school (model, pipeline/build_tashkent.py): street pieces and a sample of whole paths.
// Both are asked for when the analysis is first opened: the 72 thousand street pieces are a file the map's worker reads by itself.
let flowPromise = null;
export function tkFlows(map) {
  flowPromise ||= getJSON('data/tk/flow_trips.json').then(F => {
    if (!F) return null;
    tkSet(map, 'tk-flow', file('flow_streets.geojson'));
    const kx = 111320 * Math.cos(41.3 * Math.PI / 180), ky = 111320;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    T.trips = F.trips.map(t => {
      const c = [], cum = [0], box = [180, 90, -180, -90];
      for (let i = 0; i < t.length; i += 2) {
        const pt = [t[i] / 1e5, t[i + 1] / 1e5]; c.push(pt);
        if (c.length > 1) { const a = c[c.length - 2]; cum.push(cum[cum.length - 1] + Math.hypot((pt[0] - a[0]) * kx, (pt[1] - a[1]) * ky)); }
        box[0] = Math.min(box[0], pt[0]); box[1] = Math.min(box[1], pt[1]); box[2] = Math.max(box[2], pt[0]); box[3] = Math.max(box[3], pt[1]);
      }
      const L = cum[cum.length - 1];
      return { c, cum, L, box, off: rnd() * (L + WALK_GAP) };
    }).filter(t => t.L > 0);
    return F;
  });
  return flowPromise;
}
// one dot per sampled child, moving home -> school; time runs about 50 times faster than a walk
const WALK_ANIM = 65, WALK_GAP = 380;          // metres of path per second on screen; metres of "waiting" before the next start
let walkRaf = 0;
export function tkWalkers(map, on) {
  if (!on || !T.trips) { if (walkRaf) { cancelAnimationFrame(walkRaf); walkRaf = 0; } if (map.getSource('tk-walk') && !on) tkSet(map, 'tk-walk', EMPTY); return; }
  if (walkRaf) return;                           // already running
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t0 = performance.now(); let last = -1e9;
  const frame = now => {
    walkRaf = still ? 0 : requestAnimationFrame(frame);
    if (now - last < 66) return; last = now;
    const b = map.getBounds(), w = b.getWest(), e = b.getEast(), so = b.getSouth(), n = b.getNorth();
    const run = (now - t0) / 1000 * WALK_ANIM, dots = [];
    for (const t of T.trips) {
      if (t.box[2] < w || t.box[0] > e || t.box[3] < so || t.box[1] > n) continue;
      const pos = (run + t.off) % (t.L + WALK_GAP); if (pos >= t.L) continue;
      let i = 1; while (t.cum[i] < pos) i++;
      const k = (pos - t.cum[i - 1]) / ((t.cum[i] - t.cum[i - 1]) || 1), a = t.c[i - 1], q = t.c[i];
      dots.push([a[0] + (q[0] - a[0]) * k, a[1] + (q[1] - a[1]) * k]);
    }
    // one feature with all the dots: a thousand separate features cost the page several times more to hand over, 15 times a second
    tkSet(map, 'tk-walk', dots.length ? { type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: dots } } : EMPTY);
  };
  walkRaf = requestAnimationFrame(frame);
}
// the cells layer reads its own file (cells.geojson); the page keeps the arrays of cells.json for the figures of the panel
export async function tkAddCells() { return tkCells(); }
// AlphaEarth (pipeline/aef_features.py): the figures, the built-up cells that changed after 2017 with the year the change began,
// and one 64-number embedding per cell for the search of similar places
let aefPromise = null, binPromise = null;
export function tkAef() {
  aefPromise ||= Promise.all([getJSON('data/tk/aef.json'), getJSON('data/tk/aef_new.json')]).then(([meta, nw]) => { T.aefMeta = meta; T.aefNew = nw; T.newData = null; return T; });
  return aefPromise;
}
export function tkAefBin() {
  binPromise ||= fetch('data/tk/aef_cells.bin').then(r => (r.ok ? r.arrayBuffer() : null)).then(b => (T.aef = b ? new Int8Array(b) : null)).catch(() => (T.aef = null));
  return binPromise;
}
// show the changed cells whose change began in `year` or earlier
export function tkNewYear(map, year) {
  const n = T.aefNew, src = map.getSource('tk-new'); if (!n || !src) return;
  if (!T.newData) {
    T.newData = fc(n.lon.map((x, i) => ({ type: 'Feature', properties: { yr: n.yr[i] }, geometry: { type: 'Polygon', coordinates: sq(x, n.lat[i], 45) } })));
    src.setData(T.newData);
  }
  T.newYear = year;
  map.setFilter('tk-new', ['<=', ['get', 'yr'], year]);
}
// the cells whose embedding is closest to that of the cell under `at`; null clears the marks.
// The class of a cell is its feature state: only the marked cells change, the layer itself is not sent to the worker again.
export function tkSimilar(map, at) {
  const c = T.cells, E = T.aef, ix = T.cellIdx;
  if (!c || !ix || !map.getSource('tk-cells')) return null;
  const mark = (i, sm) => map.setFeatureState({ source: 'tk-cells', id: i }, { sm });
  const clear = () => { for (const i of T.likeIds || []) mark(i, 0); T.likeIds = null; };
  if (!at) { clear(); return null; }
  if (!E) return null;
  let best = -1, bd = 250;
  for (let i = 0; i < c.lon.length; i++) {
    if (Math.abs(c.lat[i] - at[1]) > 0.003 || Math.abs(c.lon[i] - at[0]) > 0.004) continue;
    const d = metres(at, [c.lon[i], c.lat[i]]); if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return null;
  const q = E.subarray(best * 64, best * 64 + 64), n = ix.length, score = new Float32Array(n);
  for (let k = 0; k < n; k++) { const o = ix[k] * 64; let v = 0; for (let j = 0; j < 64; j++) v += q[j] * E[o + j]; score[k] = v; }
  const sorted = Float32Array.from(score).sort(), cut = LIKE_TOP.map(t => sorted[Math.max(0, Math.floor(n * (1 - t)))]), top = [], ids = [];
  clear();
  for (let k = 0; k < n; k++) {
    const v = score[k], cls = v >= cut[3] ? 4 : v >= cut[2] ? 3 : v >= cut[1] ? 2 : v >= cut[0] ? 1 : 0;
    if (cls) { mark(ix[k], cls); ids.push(ix[k]); }
    if (cls >= 3) top.push(ix[k]);
  }
  T.likeIds = ids;
  return { i: best, at: [c.lon[best], c.lat[best]], top };
}
// residents (model) within r metres of a point
export function residentsAround(p, r = 300) {
  const c = T.cells; if (!c) return null;
  const dLat = r / 111320, dLon = r / (111320 * Math.cos(p[1] * Math.PI / 180));
  let s = 0;
  for (let i = 0; i < c.lon.length; i++) {
    if (Math.abs(c.lat[i] - p[1]) > dLat || Math.abs(c.lon[i] - p[0]) > dLon) continue;
    if (metres(p, [c.lon[i], c.lat[i]]) <= r) s += c.pop[i];
  }
  return s;
}
// district names as plain map lettering (the style has no glyphs, so these are HTML labels)
export function tkLabels(map, items, onClick) {
  for (const m of T.labels) m.remove(); T.labels = [];
  for (const it of items) {
    const el = document.createElement('button'); el.className = 'tk-label'; el.type = 'button';
    el.innerHTML = `${it.name}<small>${it.note}</small>`; el.onclick = e => { e.stopPropagation(); onClick(it.id); };
    T.labels.push(new maplibregl.Marker({ element: el }).setLngLat(it.at).addTo(map));
  }
  const upd = () => { const z = map.getZoom(); for (const m of T.labels) m.getElement().classList.toggle('far', z >= 12.2); };
  if (!T.labelsWired) { T.labelsWired = true; map.on('zoom', () => { if (T.labels.length) upd(); }); }
  upd();
}
export function tkHover(map, id) {
  if (T.hover === id) return;
  if (T.hover != null) map.setFeatureState({ source: 'tk', sourceLayer: 'buildings', id: T.hover }, { hover: false });
  T.hover = id;
  if (id != null) map.setFeatureState({ source: 'tk', sourceLayer: 'buildings', id }, { hover: true });
}
export function tkSelectBuilding(map, id) {
  if (T.selB != null) map.setFeatureState({ source: 'tk', sourceLayer: 'buildings', id: T.selB }, { sel: false });
  T.selB = id;
  if (id != null) map.setFeatureState({ source: 'tk', sourceLayer: 'buildings', id }, { sel: true });
}
// Buildings of the loaded tiles inside a box [w, s, e, n]: fn(id, lon, lat, metres to a school) once per building.
// It reads the tiles the map already holds and only the first corner of each outline, straight from the encoded geometry:
// going through querySourceFeatures would build GeoJSON for every building of every cached tile (a second or so).
export function tkBuildingsIn(map, box, fn) {
  const tm = map.style?.tileManagers?.tk; if (!tm?.getIds) return false;
  const [w, s, e, n] = box, lat = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t))) * 180 / Math.PI, seen = new Set();
  for (const key of tm.getIds()) {
    const tile = tm.getTileByID(key), fi = tile?.latestFeatureIndex; if (!fi) continue;
    const { x, y, z } = tile.tileID.canonical, z2 = 2 ** z;
    if ((x + 1) / z2 * 360 - 180 < w || x / z2 * 360 - 180 > e || lat(y / z2) < s || lat((y + 1) / z2) > n) continue;
    let L; try { L = fi.loadVTLayers().buildings; } catch (err) { continue; }
    if (!L) continue;
    for (let i = 0; i < L.length; i++) {
      const f = L.feature(i); if (f.id == null || seen.has(f.id)) continue;
      let px, py;
      if (f._pbf && f._geometry != null) { const pbf = f._pbf; pbf.pos = f._geometry; pbf.readVarint(); pbf.readVarint(); px = pbf.readSVarint(); py = pbf.readSVarint(); }
      else { const g = f.loadGeometry(); px = g[0][0].x; py = g[0][0].y; }
      const lon = (x + px / f.extent) / z2 * 360 - 180, la = lat((y + py / f.extent) / z2);
      if (lon < w || lon > e || la < s || la > n) continue;
      seen.add(f.id); fn(f.id, lon, la, f.properties.ws);
    }
  }
  return true;
}
export function tkSet(map, source, data) { const s = map.getSource(source); if (s) s.setData(data || EMPTY); }
// tall thin posts: a selected facility, the ends of the routes
export function tkPosts(map, posts) {
  tkSet(map, 'tk-mark', fc(posts.map(p => ({ type: 'Feature', properties: { h: p.h || 70, c: p.c || '#1d1d1b' }, geometry: { type: 'Polygon', coordinates: sq(p.lon, p.lat, p.half || 5) } }))));
}
// satellite mosaics of two years under the buildings; t = 0 shows the first year, 1 the second
export function tkSatellite(map, on, t = 0) {
  for (const i of S2_YEARS.keys()) if (map.getLayer('tk-s2' + i)) map.setLayoutProperty('tk-s2' + i, 'visibility', on ? 'visible' : 'none');
  if (map.getLayer('tk-s21')) map.setPaintProperty('tk-s21', 'raster-opacity', t);
  if (map.getLayer('tk-bld')) map.setPaintProperty('tk-bld', 'fill-extrusion-opacity', on ? 0.32 : 1);
  for (const id of ['tk-green', 'tk-d-fill', 'tk-cells', 'tk-st']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
}

// A square around `c` cut out of the city for the exploded diagram, from what the map has loaded (zoom 14 tiles) and the
// 90 m cells. Every plate is full: buildings with their shadows, facilities, streets, residents, minutes on foot, canopy.
const CANOPY_RAMP = ['#eef0e2', '#d3e0b8', '#a9c686', '#79a455', '#4a7a33'];   // share of the cell under tree crowns: to 5, 12, 20, 30 per cent and above
const walkColor = d => (d < 0 ? NO_DATA : ACCESS_RAMP[d < 410 ? 0 : d < 810 ? 1 : d < 1210 ? 2 : d < 1610 ? 3 : 4]);
export function cutWalk(c, metric = 'ds', R = 640) {
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(c.lat * Math.PI / 180)), C = T.cells, out = [];
  if (C) for (let i = 0; i < C.lon.length; i++) {
    if (Math.abs(C.lon[i] - c.lng) > (R + 44) * mLon || Math.abs(C.lat[i] - c.lat) > (R + 44) * mLat) continue;
    out.push({ type: 'Feature', properties: { c: walkColor(C[metric] ? C[metric][i] : -1) }, geometry: { type: 'Polygon', coordinates: sq(C.lon[i], C.lat[i], 45) } });
  }
  return fc(out);
}
const SUN = [0.5, 0.866];                                                       // the shadows fall to the north-north-east, as the light of the map does
// How many building outlines the tiles on screen hold inside the square: used to tell when the tiles have arrived.
export function cutCount(map, c, R = 640) {
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(c.lat * Math.PI / 180));
  const x0 = c.lng - R * mLon, x1 = c.lng + R * mLon, y0 = c.lat - R * mLat, y1 = c.lat + R * mLat;
  let n = 0;
  for (const f of map.querySourceFeatures('tk', { sourceLayer: 'buildings' })) {
    let p = f.geometry.coordinates; while (typeof p[0] !== 'number') p = p[0];
    if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1) n++;
  }
  return n;
}
export function buildCut(map, c, o = {}) {
  const R = o.R || 640, metric = o.metric || 'ds';
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(c.lat * Math.PI / 180));
  const box = [c.lng - R * mLon, c.lat - R * mLat, c.lng + R * mLon, c.lat + R * mLat];
  const hit = co => co[0] >= box[0] && co[0] <= box[2] && co[1] >= box[1] && co[1] <= box[3];
  const anyIn = g => { let ok = false; const walk = a => { if (typeof a[0] === 'number') { if (hit(a)) ok = true; } else for (const x of a) { if (ok) return; walk(x); } }; walk(g.coordinates); return ok; };
  const moved = (co, dx, dy) => (typeof co[0] === 'number' ? [co[0] + dx, co[1] + dy] : co.map(x => moved(x, dx, dy)));
  const poly = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates } });
  const seen = new Set(), bld = [], shade = [];
  for (const f of map.querySourceFeatures('tk', { sourceLayer: 'buildings' })) {
    if (seen.has(f.id) || !anyIn(f.geometry)) continue; seen.add(f.id);
    const h = f.properties.height_m || 6;
    bld.push({ type: 'Feature', properties: { h, c: '#ffffff' }, geometry: f.geometry });
    // a shadow is the footprint swept away from the sun: three copies along the way stand in for the sweep
    const len = Math.min(h, 70) * 0.85;
    for (const k of [1 / 3, 2 / 3, 1]) shade.push({ type: 'Feature', properties: { c: '#1d1d1b' }, geometry: { type: f.geometry.type, coordinates: moved(f.geometry.coordinates, SUN[0] * len * k * mLon, SUN[1] * len * k * mLat) } });
  }
  const quads = (line, half, props) => {
    const out = [];
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1], q = line[i]; if (!hit(p) && !hit(q)) continue;
      const dx = (q[0] - p[0]) / mLon, dy = (q[1] - p[1]) / mLat, L = Math.hypot(dx, dy) || 1, ox = -dy / L * half * mLon, oy = dx / L * half * mLat;
      out.push(poly([[[p[0] + ox, p[1] + oy], [q[0] + ox, q[1] + oy], [q[0] - ox, q[1] - oy], [p[0] - ox, p[1] - oy], [p[0] + ox, p[1] + oy]]], props));
      out.len = (out.len || 0) + L;
    }
    return out;
  };
  const lines = g => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
  const roads = [], seenSt = new Set(); let roadM = 0;
  for (const f of map.querySourceFeatures('tk', { sourceLayer: 'streets' })) {
    const key = JSON.stringify(f.geometry.coordinates[0]) + f.geometry.coordinates.length; if (seenSt.has(key)) continue; seenSt.add(key);
    const hw = f.properties.highway, main = hw === 'primary' || hw === 'secondary' || hw === 'trunk';
    const half = main ? 9 : hw === 'tertiary' ? 6 : 3.4, col = main ? '#4d5866' : hw === 'tertiary' ? '#7b8794' : '#a9b2bc';
    for (const L of lines(f.geometry)) { const q = quads(L, half, { c: col }); roads.push(...q); roadM += q.len || 0; }
  }
  const water = (T.water?.features || []).flatMap(f => lines(f.geometry).flatMap(L => quads(L, f.properties.kind === 'river' || f.properties.kind === 'canal' ? 7 : 3.5, { c: '#7da7d4' })));
  const park = (T.parks?.features || []).filter(f => anyIn(f.geometry)).map(f => ({ type: 'Feature', properties: { c: '#6f9a4d' }, geometry: f.geometry }));
  const disc = (lon, lat, r) => { const ring = []; for (let i = 0; i <= 20; i++) { const a = i / 20 * 2 * Math.PI; ring.push([lon + r * Math.cos(a) * mLon, lat + r * Math.sin(a) * mLat]); } return [ring]; };
  const poi = T.sites.filter(s => hit([s.lon, s.lat])).map(s => poly(disc(s.lon, s.lat, 30), { c: POI_COLORS[s.k] || POI_COLORS.clinic, kind: s.k }));
  // the cells: canopy, minutes on foot and residents of the same squares
  const green = [], walk = [], pop = [], C = T.cells, ex = 44 * mLon, ey = 44 * mLat;
  if (C) for (let i = 0; i < C.lon.length; i++) {
    const lon = C.lon[i], lat = C.lat[i]; if (lon < box[0] - ex || lon > box[2] + ex || lat < box[1] - ey || lat > box[3] + ey) continue;   // cells that reach into the square are cut at its edge later
    const ca = C.ca ? C.ca[i] : 0, d = C[metric] ? C[metric][i] : -1, p = C.pop[i];
    green.push(poly(sq(lon, lat, 45), { c: CANOPY_RAMP[ca < 5 ? 0 : ca < 12 ? 1 : ca < 20 ? 2 : ca < 30 ? 3 : 4] }));
    walk.push(poly(sq(lon, lat, 45), { c: walkColor(d) }));
    if (p >= 1) pop.push(poly(sq(lon, lat, 39), { c: POP_RAMP[p < 41 ? 0 : p < 81 ? 1 : p < 162 ? 2 : p < 324 ? 3 : 4], h: 5 + Math.min(p, 420) * 0.5 }));
  }
  return { green: fc(green), park: fc(park), water: fc(water), walk: fc(walk), pop: fc(pop), roads: fc(roads), poi: fc(poi), shade: fc(shade), bld: fc(bld),
    sat: S2(S2_YEARS[1]), meta: { bld: bld.length, road_km: roadM / 1000 } };
}

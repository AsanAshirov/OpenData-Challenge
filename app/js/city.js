// The exploded diagram: one square of the city pulled apart into plates, like a site-analysis model
// (the look of the Blender "pull them apart" diagrams), plus a new residential complex with walking rings.
export const POI_COLORS = { school: '#d9472b', kindergarten: '#00927c', clinic: '#2f5b9a' };
// Plates from the ground up. Every feature carries its colour `c`; `h` is the height of the layer above its plate
// (null: each feature has its own `h`). `key` is the box in the layer list that switches the layer; `part` layers have no label.
export const CITY_LAYERS = [
  { id: 'sat', level: 0 },                                   // the ground itself: a satellite image inside the square
  { id: 'green', level: 1, h: 2, key: 'green' },             // tree canopy by 90 m cell
  { id: 'park', level: 1, h: 3, key: 'green', part: true },
  { id: 'water', level: 1, h: 4, key: 'water', part: true },
  { id: 'walk', level: 2, h: 2, key: 'cells' },              // minutes on foot to the nearest school (or the topic on screen)
  { id: 'pop', level: 3, h: null, key: 'cells', late: true },   // residents as columns
  { id: 'roads', level: 4, h: 1.5, key: 'roads' },
  { id: 'poi', level: 4, h: 60, key: 'poi', part: true },    // schools, kindergartens and clinics stand on the street plate
  { id: 'shade', level: 5, h: 0.6, key: 'bld', part: true, late: true, opacity: 0.2 },   // shadows the buildings cast on their plate
  { id: 'bld', level: 5, h: null, key: 'bld', late: true },
];
const PLATES = CITY_LAYERS.filter(L => L.id !== 'sat');
export const CUT_R = 520;      // half the side of the square, metres
const TOP = 5, GAP = 290, PITCH = 71, BEARING = -34;
const PAPER = '#ebe7de', SHEET = '#fbfaf7', SHEET_TOP = '#d6d1c5';   // the card under the white buildings is a shade darker
const NOW = { duration: 0, delay: 0 };
export const WALK = [{ m: 400, t: '5 мин' }, { m: 800, t: '10 мин' }, { m: 1200, t: '15 мин' }]; // 80 m per minute
const EMPTY = { type: 'FeatureCollection', features: [] };

const state = { loaded: {}, exploded: 0, anim: null, markers: [], plateLabels: [], texts: {}, box: null, baseOp: null };

export function addHatch(map) {
  if (map.hasImage('hatch')) return;
  const n = 16, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'); g.fillStyle = '#e6ecd6'; g.fillRect(0, 0, n, n);
  g.strokeStyle = '#6f8a47'; g.lineWidth = 1.6;
  for (const o of [-n, 0, n]) { g.beginPath(); g.moveTo(o, n); g.lineTo(o + n, 0); g.stroke(); }
  map.addImage('hatch', g.getImageData(0, 0, n, n), { pixelRatio: 2 });
}

function heightExpr(L, t) {
  const base = L.level * GAP * t;
  return L.h == null ? ['+', base, ['coalesce', ['get', 'h'], 6]] : base + L.h;
}
// the mask that hides everything outside the square, the cards and one extrusion layer per plate; made once, above the city layers
function ensureDiagram(map) {
  if (map.getSource('xp-mask')) return;
  const before = ['walk-x', 'dev-r-l', 'dev-x'].find(id => map.getLayer(id));
  map.addSource('xp-mask', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'xp-mask', type: 'fill', source: 'xp-mask', layout: { visibility: 'none' }, paint: { 'fill-color': PAPER, 'fill-opacity': 0, 'fill-opacity-transition': NOW, 'fill-antialias': false } }, before);
  map.addSource('sheets', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'sheets-x', type: 'fill-extrusion', source: 'sheets', layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': ['to-color', ['get', 'c'], SHEET],
    'fill-extrusion-opacity': 0.97, 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'] } }, before);
  for (const L of PLATES) {
    const sid = `city-cut-${L.id}`;
    map.addSource(sid, { type: 'geojson', data: EMPTY });
    map.addLayer({ id: `${sid}-x`, type: 'fill-extrusion', source: sid, layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': ['to-color', ['get', 'c'], '#cfc9bc'],
      'fill-extrusion-opacity': L.opacity ?? 1, 'fill-extrusion-base': 0, 'fill-extrusion-height': heightExpr(L, 0), 'fill-extrusion-vertical-gradient': true,
      'fill-extrusion-base-transition': NOW, 'fill-extrusion-height-transition': NOW } }, before);
  }
}
// plates built on the fly (a cut-out anywhere in the city); replaces the data of an earlier cut
export function setCityFiles(map, area, files) {
  ensureDiagram(map);
  state.loaded[area] = files;
  for (const L of PLATES) map.getSource(`city-${area}-${L.id}`)?.setData(files[L.id] || EMPTY);
}
// replace the data of one plate (the topic changed while the plates are apart)
export function setPlate(map, area, id, data) {
  const files = state.loaded[area]; if (!files) return;
  files[id] = data;
  map.getSource(`city-${area}-${id}`)?.setData(state.box ? { type: 'FeatureCollection', features: data.features.map(f => clipFeature(f, state.box)).filter(Boolean) } : data);
}
// what the labels beside the plates say: { id: [title, line under it] }
export function setPlateTexts(texts) {
  state.texts = texts || {};
  for (const m of state.plateLabels) fillLabel(m.getElement(), m._plateId);
}
// the satellite image lies on the ground inside the square; the source is bounded, so only the tiles of the square are fetched
function setGround(map, box, url) {
  if (map.getLayer('xp-sat')) map.removeLayer('xp-sat');
  if (map.getSource('xp-sat')) map.removeSource('xp-sat');
  if (!box || !url) return;
  map.addSource('xp-sat', { type: 'raster', tiles: [url], tileSize: 256, maxzoom: 15, bounds: box, attribution: 'Sentinel-2 cloudless © EOX (CC BY-NC-SA 4.0)' });
  map.addLayer({ id: 'xp-sat', type: 'raster', source: 'xp-sat', paint: { 'raster-opacity': 0, 'raster-opacity-transition': NOW, 'raster-fade-duration': 0 } }, 'xp-mask');
}
function setMask(map, box) {
  const src = map.getSource('xp-mask'); if (!src) return;
  if (!box) return src.setData(EMPTY);
  const o = [box[0] - 2, box[1] - 2, box[2] + 2, box[3] + 2];
  src.setData({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [
    [[o[0], o[1]], [o[2], o[1]], [o[2], o[3]], [o[0], o[3]], [o[0], o[1]]],
    [[box[0], box[1]], [box[0], box[3]], [box[2], box[3]], [box[2], box[1]], [box[0], box[1]]]] } });
}
function setExplode(map, areas, t) {
  t = Math.max(0, t); // the easing overshoots slightly below 0 on collapse; a negative base is rejected
  for (const area of areas) for (const L of PLATES) {
    const id = `city-${area}-${L.id}-x`; if (L.late || !map.getLayer(id)) continue;
    map.setPaintProperty(id, 'fill-extrusion-base', L.level * GAP * t);
    map.setPaintProperty(id, 'fill-extrusion-height', heightExpr(L, t));
  }
  // the new residential complex rides on the buildings plate
  if (map.getLayer('dev-x')) {
    const b = TOP * GAP * t;
    map.setPaintProperty('dev-x', 'fill-extrusion-base', b);
    map.setPaintProperty('dev-x', 'fill-extrusion-height', ['+', b, ['get', 'h']]);
  }
  // the surroundings fade to paper and the satellite image comes up in the square
  const k = Math.min(1, t * 1.6);
  if (map.getLayer('xp-mask')) map.setPaintProperty('xp-mask', 'fill-opacity', k);
  if (map.getLayer('xp-sat')) map.setPaintProperty('xp-sat', 'raster-opacity', k);
  if (map.getLayer('base') && typeof state.baseOp === 'number') {
    map.setPaintProperty('base', 'raster-opacity', state.baseOp * (1 - k));
    map.setLayoutProperty('base', 'visibility', k >= 1 ? 'none' : 'visible');   // nothing of the far field is fetched while the plates are apart
  }
  state.exploded = t;
}
// Buildings and resident columns have a height of their own for every feature. Moving those every frame would rebuild the
// layer every frame, so they are set on their plates once and fade in when the plates arrive.
function placeLate(map, areas, t) {
  for (const area of areas) for (const L of PLATES) {
    const id = `city-${area}-${L.id}-x`; if (!L.late || !map.getLayer(id)) continue;
    map.setPaintProperty(id, 'fill-extrusion-base', L.level * GAP * t);
    map.setPaintProperty(id, 'fill-extrusion-height', heightExpr(L, t));
  }
}
function showLate(map, areas, on, ms) {
  for (const area of areas) for (const L of PLATES) {
    const id = `city-${area}-${L.id}-x`; if (!L.late || !map.getLayer(id)) continue;
    map.setPaintProperty(id, 'fill-extrusion-opacity-transition', { duration: ms, delay: 0 });
    map.setPaintProperty(id, 'fill-extrusion-opacity', on ? (L.opacity ?? 1) : 0);
  }
}
// Square cut-out around `center` (half-size CUT_R metres): only those features are shown while exploded.
function cutBox(center) {
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(center.lat * Math.PI / 180));
  return [center.lng - CUT_R * mLon, center.lat - CUT_R * mLat, center.lng + CUT_R * mLon, center.lat + CUT_R * mLat];
}
export function cutSquare(center) {
  const b = cutBox(center);
  return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
}
// Sutherland–Hodgman clip of a ring to an axis-aligned box [x0, y0, x1, y1]
function clipRing(ring, b) {
  let pts = ring;
  const edges = [[0, b[0], 1], [0, b[2], -1], [1, b[1], 1], [1, b[3], -1]]; // axis, value, keep side
  for (const [ax, v, sgn] of edges) {
    const out = [], inside = p => sgn * (p[ax] - v) >= 0;
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i], prev = pts[(i + pts.length - 1) % pts.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci !== pi) { const k = (v - prev[ax]) / (cur[ax] - prev[ax]); out.push(ax === 0 ? [v, prev[1] + k * (cur[1] - prev[1])] : [prev[0] + k * (cur[0] - prev[0]), v]); }
      if (ci) out.push(cur);
    }
    pts = out; if (!pts.length) return null;
  }
  if (pts.length < 3) return null;
  pts.push(pts[0]); return pts;
}
function clipFeature(f, b) {
  const g = f.geometry; if (!g) return null;
  const clipPoly = rings => { const o = clipRing(rings[0], b); if (!o) return null; return [o, ...rings.slice(1).map(r => clipRing(r, b)).filter(Boolean)]; };
  let coords;
  if (g.type === 'Polygon') coords = clipPoly(g.coordinates);
  else if (g.type === 'MultiPolygon') { coords = g.coordinates.map(clipPoly).filter(Boolean); if (!coords.length) coords = null; }
  else return null;
  return coords ? { ...f, geometry: { type: g.type, coordinates: coords } } : null;
}
function applyCut(map, areas, box) {
  for (const area of areas) {
    const files = state.loaded[area]; if (!files) continue;
    for (const L of PLATES) {
      const src = map.getSource(`city-${area}-${L.id}`), fc = files[L.id]; if (!src || !fc) continue;
      src.setData(box ? { type: 'FeatureCollection', features: fc.features.map(f => clipFeature(f, box)).filter(Boolean) } : fc);
    }
  }
}
// the cards under the plates: a thin slab per level above the ground
function setSheets(map, t) {
  const b = state.box, src = map.getSource('sheets'); if (!b || !src) return;
  const sq = [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]];
  const feats = [];
  for (let lv = 1; lv <= TOP; lv++) feats.push({ type: 'Feature', properties: { c: lv === TOP ? SHEET_TOP : SHEET, base: Math.max(0, lv * GAP * t - 5), top: lv * GAP * t }, geometry: { type: 'Polygon', coordinates: sq } });
  src.setData({ type: 'FeatureCollection', features: feats });
  map.setLayoutProperty('sheets-x', 'visibility', t > 0.02 ? 'visible' : 'none');
}
const lerp = (a, b, k) => a + (b - a) * k;
const lerpAngle = (a, b, k) => { let d = ((b - a + 540) % 360) - 180; return a + d * k; };
// the zoom at which the whole stack, with its labels, fits the map
function fitZoom(map, lat) {
  const el = map.getContainer(), p = PITCH * Math.PI / 180, wide = 1.42 * 2 * CUT_R;
  const tall = TOP * GAP * Math.sin(p) + wide * Math.cos(p) + 90;
  const mpp = Math.max(tall / (0.8 * el.clientHeight), wide / Math.max(260, el.clientWidth - 560));
  return Math.log2(78271.517 * Math.cos(lat * Math.PI / 180) / mpp);
}
// areas: array of area ids exploded together; center: {lng, lat} of the cut-out
export function toggleExplode(map, areas, on, center, onDone) {
  cancelAnimationFrame(state.anim);
  clearPlateLabels(map);
  ensureDiagram(map);
  const c = center || map.getCenter();
  if (on) {
    state.box = cutBox(c); applyCut(map, areas, state.box);
    setMask(map, state.box); setGround(map, state.box, state.loaded[areas[0]]?.sat);
    if (state.baseOp == null && map.getLayer('base')) { const op = map.getPaintProperty('base', 'raster-opacity'); state.baseOp = typeof op === 'number' ? op : null; map.setPaintProperty('base', 'raster-opacity-transition', NOW); }
    for (const id of ['xp-mask', 'sheets-x']) map.setLayoutProperty(id, 'visibility', 'visible');
    showLate(map, areas, false, 0); placeLate(map, areas, 1);
  } else showLate(map, areas, false, 160);
  if (map.setCenterClampedToGround) map.setCenterClampedToGround(false);
  // camera is driven frame by frame together with the plates: it pivots around the middle of the stack
  const cam0 = { c: map.getCenter(), z: map.getZoom(), p: map.getPitch(), b: map.getBearing(), e: map.getCenterElevation ? map.getCenterElevation() : 0 };
  const cam1 = on ? { c, z: fitZoom(map, c.lat), p: PITCH, b: BEARING, e: TOP / 2 * GAP } : { c: cam0.c, z: Math.max(cam0.z, 14.3), p: 58, b: cam0.b, e: 0 };
  const from = state.exploded, to = on ? 1 : 0, t0 = performance.now(), dur = 2200;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const t = from + (to - from) * e;
    setExplode(map, areas, t); setSheets(map, t);
    // walking rings and their pills stay on the ground: hide them while the plates are apart
    map.getContainer().classList.toggle('exploded', t > 0.15);
    if (map.getLayer('dev-r-l')) map.setPaintProperty('dev-r-l', 'line-opacity', 0.8 * Math.max(0, 1 - 3 * t));
    map.jumpTo({ center: [lerp(cam0.c.lng, cam1.c.lng, e), lerp(cam0.c.lat, cam1.c.lat, e)], zoom: lerp(cam0.z, cam1.z, e), pitch: lerp(cam0.p, cam1.p, e), bearing: lerpAngle(cam0.b, cam1.b, e) });
    if (map.setCenterElevation) map.setCenterElevation(lerp(cam0.e, cam1.e, e));
    if (k < 1) state.anim = requestAnimationFrame(step);
    else { if (on) { showLate(map, areas, true, 420); addPlateLabels(map); } else endDiagram(map, areas); onDone && onDone(); }
  };
  state.anim = requestAnimationFrame(step);
}
function endDiagram(map, areas) {
  applyCut(map, areas, null); state.box = null; placeLate(map, areas, 0);
  setGround(map, null); setMask(map, null);
  for (const id of ['xp-mask', 'sheets-x']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  if (map.getLayer('base')) { map.setLayoutProperty('base', 'visibility', 'visible'); if (typeof state.baseOp === 'number') map.setPaintProperty('base', 'raster-opacity', state.baseOp); }
  state.baseOp = null;
}
// screen position of a point lifted `alt` metres above the ground (uses MapLibre's pixel matrix)
function liftOffset(map, ll, altitude) {
  const tr = map.transform, M = tr && tr._pixelMatrix;
  const g = map.project([ll.lng, ll.lat]);
  // MapLibre projects markers at the camera's centre elevation, so heights are relative to it
  const alt = altitude - (map.getCenterElevation ? map.getCenterElevation() : 0);
  if (!M) return [0, -alt * 0.3];
  const ws = tr.worldSize, x = (ll.lng + 180) / 360 * ws;
  const y = (180 - 180 / Math.PI * Math.log(Math.tan(Math.PI / 4 + ll.lat * Math.PI / 360))) / 360 * ws;
  const r = [0, 1, 3].map(i => M[i] * x + M[4 + i] * y + M[8 + i] * alt + M[12 + i]);
  return [r[0] / r[2] - g.x, r[1] / r[2] - g.y];
}
function fillLabel(el, id) {
  const [title, sub] = state.texts[id] || [id, ''];
  el.innerHTML = '<i></i><div><b></b><small></small></div>';
  el.querySelector('b').textContent = title; el.querySelector('small').textContent = sub || '';
}
// a name and a figure beside every plate, on a leader line; they keep to the corner that is right-most on screen
function addPlateLabels(map) {
  const b = state.box; if (!b) return;
  const corners = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
  for (const L of CITY_LAYERS) {
    if (L.part) continue;
    const el = document.createElement('div'); el.className = 'plate-lbl'; fillLabel(el, L.id);
    const m = new maplibregl.Marker({ element: el, anchor: 'left' }).setLngLat(corners[0]).addTo(map);
    m._plateLevel = L.level; m._plateId = L.id; state.plateLabels.push(m);
  }
  const place = () => {
    const corner = corners.reduce((a, c) => (map.project(c).x > map.project(a).x ? c : a));
    for (const m of state.plateLabels) {
      const at = m.getLngLat();
      if (at.lng !== corner[0] || at.lat !== corner[1]) m.setLngLat(corner);
      const [dx, dy] = liftOffset(map, { lng: corner[0], lat: corner[1] }, m._plateLevel * GAP * state.exploded);
      m.setOffset([dx + 10, dy]);
    }
  };
  place(); state.placer = place; map.on('render', place);
}
function clearPlateLabels(map) {
  for (const m of state.plateLabels) m.remove(); state.plateLabels = [];
  if (map && state.placer) { map.off('render', state.placer); state.placer = null; }
}
// instant collapse without camera animation (used when leaving the 3D city)
export function resetExplode(map, areas) {
  cancelAnimationFrame(state.anim); clearPlateLabels(map);
  setExplode(map, areas, 0); setSheets(map, 0);
  map.getContainer().classList.remove('exploded');
  if (map.getLayer('dev-r-l')) map.setPaintProperty('dev-r-l', 'line-opacity', 0.8);
  endDiagram(map, areas);
  if (map.setCenterElevation) map.setCenterElevation(0);
}
export function showCity(map, area, visible, which = null) {
  for (const L of PLATES) {
    const id = `city-${area}-${L.id}-x`;
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible && (!which || which[L.key] !== false) ? 'visible' : 'none');
  }
  if (!visible) clearPlateLabels(map);
}

// New residential complex: towers around the clicked point + walking rings with time pills.
export function drawDevelopment(map, lngLat, apts, floors) {
  const towers = Math.max(1, Math.ceil(apts / 220)), cols = Math.ceil(Math.sqrt(towers));
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(lngLat.lat * Math.PI / 180));
  const side = 30, step = 62, feats = [];
  for (let i = 0; i < towers; i++) {
    const cx = (i % cols - (cols - 1) / 2) * step, cy = (Math.floor(i / cols) - (Math.ceil(towers / cols) - 1) / 2) * step;
    const x = lngLat.lng + cx * mLon, y = lngLat.lat + cy * mLat, dx = side / 2 * mLon, dy = side / 2 * mLat;
    feats.push({ type: 'Feature', properties: { h: floors * 3.2 }, geometry: { type: 'Polygon', coordinates: [[[x - dx, y - dy], [x + dx, y - dy], [x + dx, y + dy], [x - dx, y + dy], [x - dx, y - dy]]] } });
  }
  const rings = WALK.map(w => {
    const ring = [];
    for (let k = 0; k <= 96; k++) { const a = k / 96 * 2 * Math.PI; ring.push([lngLat.lng + w.m * Math.cos(a) * mLon, lngLat.lat + w.m * Math.sin(a) * mLat]); }
    return { type: 'Feature', properties: { m: w.m }, geometry: { type: 'LineString', coordinates: ring } };
  });
  const dev = { type: 'FeatureCollection', features: feats }, rad = { type: 'FeatureCollection', features: rings };
  if (map.getSource('dev')) { map.getSource('dev').setData(dev); map.getSource('dev-r').setData(rad); }
  else {
    map.addSource('dev', { type: 'geojson', data: dev });
    map.addSource('dev-r', { type: 'geojson', data: rad });
    map.addLayer({ id: 'dev-r-l', type: 'line', source: 'dev-r', paint: { 'line-color': '#1d1d1b', 'line-width': ['match', ['get', 'm'], 1200, 1.6, 1.1], 'line-dasharray': [3, 3], 'line-opacity': 0.8 } });
    map.addLayer({ id: 'dev-x', type: 'fill-extrusion', source: 'dev', paint: { 'fill-extrusion-color': '#d9472b', 'fill-extrusion-opacity': 0.97, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0 } });
  }
  for (const m of state.markers) m.remove(); state.markers = [];
  WALK.forEach((w, i) => {
    const el = document.createElement('div'); el.className = 'walk-pill' + (i === 2 ? ' acc' : ''); el.textContent = `${w.t} пешком`;
    state.markers.push(new maplibregl.Marker({ element: el }).setLngLat([lngLat.lng, lngLat.lat + w.m * mLat]).addTo(map));
  });
  const el = document.createElement('div'); el.className = 'walk-pill acc'; el.textContent = `ЖК · ${apts} кв.`;
  state.markers.push(new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 14] }).setLngLat([lngLat.lng, lngLat.lat]).addTo(map));
}
export function clearDevelopment(map) {
  for (const m of state.markers) m.remove(); state.markers = [];
  for (const id of ['dev-x', 'dev-r-l']) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of ['dev', 'dev-r']) if (map.getSource(id)) map.removeSource(id);
}

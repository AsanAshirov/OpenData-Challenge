import {
  loadAll, computeIndex, COMPONENTS, LAYERS, RAMP, NODATA, quantileBreaks, colorFor, priority, recommendations,
  simulate, SETTINGS, fmtInt, fmt1, fmtK, kinderGapPct, plural, sownHa, ruralPop,
} from './model.js';
import { hbars, groupedBars, lineForecast } from './charts.js';
import { waveLayer } from './wave.js';
import { readGeoFile, clearUploaded, uploaded } from './upload.js';
import { loadGraph, nearestNode, reach, reachQuads, reachablePois, poisWithin, nearestByKind, routeQuads, BANDS, WALK_SPEED } from './walk.js';
import { showCity, toggleExplode, resetExplode, drawDevelopment, clearDevelopment, setCityFiles, setPlate, setPlateTexts, cutSquare, CUT_R, POI_COLORS } from './city.js';
import {
  T, tkLoad, tkCells, tkAddLayers, tkAddCells, tkShow, tkProposals, tkSetMode, tkLabels, tkHover, tkSelectBuilding, tkSet, tkPosts, tkSatellite, buildCut, cutWalk, cutCount, residentsAround,
  tkFlows, tkAef, tkAefBin, tkNewYear, tkSimilar, tkKinds, tkBuildingsIn, multiRamp, LIKE_RAMP, NEW_RAMP, NEW_STEPS, ACCESS, ACCESS_RAMP, M15_RAMP, POP_RAMP, FLOW_STOPS, HEAT_STOPS, S2_YEARS,
} from './tk.js';
import { t, lang, setLang, nInt, n1, nK, pct, dName, dShort } from './i18n.js';

const $ = s => document.querySelector(s);
const panel = $('#panel');
const UZ_BOUNDS = [[55.9, 37.1], [73.3, 45.65]];
const TK_BOUNDS = [[69.12, 41.16], [69.48, 41.43]];
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const PAD = { top: 120, bottom: 40, left: 40, right: 40 };
const CITY_AREA = 'yangihayot', CITY_DISTRICT = 'toshkent_shahri/yangihayot_tuman', RURAL_DISTRICT = 'qashqadaryo_viloyati/kokdala_tuman';
const FILL_OPACITY = ['interpolate', ['linear'], ['zoom'], 5, 0.95, 8, 0.8, 11, 0.55, 13, 0.35];
// no cross-fade of the base tiles: under a tilted view there are hundreds of them, and keeping track of the fades took a third of every frame
const BASE_PAINT = { 'raster-opacity': 0.55, 'raster-saturation': -1, 'raster-contrast': -0.2, 'raster-brightness-min': 0.32, 'raster-fade-duration': 0 };
// Urban-planning norm, ShNQ 2.07.01-23 (Minstroy order 01/2-20 of 20.05.2024), annex 5, first stage: places per 1000 residents
const NORM = { school: [165, 280], kg: [70, 125] };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sign = v => (v > 0 ? '+' : '') + fmtInt(v);

const S = {
  mode: 'city', back: 'city', tool: null, draw: null, layer: 'index', weights: Object.fromEntries(COMPONENTS.map(c => [c.key, c.w])),
  sel: null, is3d: false, public: false,
  sim: { apts: 1500, floors: 16, year: 2028, schoolSeats: 0, kgSeats: 0, site: null },
  city: { exploded: false, areas: null, show: {}, placing: false, color: 'school', kinds: ['school'], focus: null, sel: null, pins: [], sat: false, satT: 0, playing: false },
  board: 'soc',
};
let D, map, breaks = [], comps = [];

init().catch(e => { panel.innerHTML = `<div class="empty">Не удалось загрузить данные: ${esc(e.message)}. Запустите демо через start_demo.bat (нужен локальный сервер).</div>`; console.error(e); });

async function init() {
  applyI18n();
  D = await loadAll();
  comps = computeIndex(D.districts, S.weights);
  readHash();
  if (S.mode === 'city' && S.sel && S.sel.startsWith('toshkent_shahri/')) S.city.focus = S.sel;
  // the city tiles are parsed on several threads; more than four only adds memory on a laptop
  if (maplibregl.setWorkerCount) maplibregl.setWorkerCount(Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)));
  map = new maplibregl.Map({
    container: 'map', bounds: S.mode === 'city' ? TK_BOUNDS : UZ_BOUNDS, fitBoundsOptions: { padding: S.mode === 'city' ? 20 : PAD }, maxPitch: 80,
    attributionControl: { compact: true },
    locale: { 'ScaleControl.Meters': t('u.m'), 'ScaleControl.Kilometers': t('u.km') },
    // smoothing of every edge costs a built-in graphics chip a third of its frames: it is on only where the chip can afford it
    // (?aa=1 or ?aa=0 in the address forces it). The picture for a printed page is drawn afresh, so no frame is kept.
    canvasContextAttributes: { antialias: smoothEdges() },
    style: {
      version: 8,
      sources: { base: { type: 'raster', tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors (ODbL) · границы: geoBoundaries / OCHA ROCCA (CC BY 3.0 IGO) + OSM',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'] } },
      layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#ebe7de' } },
        { id: 'base', type: 'raster', source: 'base', paint: BASE_PAINT }],
    },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  const scale = new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' });
  map.addControl(scale, 'bottom-right');
  // 'load' waits for every basemap tile from the network; the layers only need the style, so a slow or absent connection does not hold them back
  map.once('style.load', onMapLoad);
  // A window resized while its tab was hidden leaves the canvas at the old size.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) map.resize(); });
  window.addEventListener('resize', () => requestAnimationFrame(() => map.resize()));
  // Opened on the city, the map appears already in its first view: a fly-in while the layers are still arriving would stutter.
  S.city.cold = S.mode === 'city';
  if (S.city.cold) { const cv = map.getCanvas(); cv.style.opacity = '0'; cv.style.transition = 'opacity .45s ease'; setTimeout(() => { cv.style.opacity = '1'; }, 5000); }
  // The graphics context can be taken away (video memory ran out, the driver restarted). The map cannot put the layers and
  // their states back by itself, so the page opens again on the same place; a second loss within a minute shows a note instead.
  map.getCanvas().addEventListener('webglcontextlost', () => {
    const last = +sessionStorage.getItem('sp-ctx') || 0, now = Date.now();
    if (now - last > 60000) { sessionStorage.setItem('sp-ctx', now); location.reload(); }
    else panel.innerHTML = `<div class="empty">${t('gl.lost')}</div>`;
  });
  window.__sp = { map, S, get D() { return D; }, story: i => startStory(i), buildPrint, areaGeoJSON }; // debug handle
  wireTopbar();
}

// true where the graphics chip is strong enough to smooth the edges of 50 thousand buildings at full frame rate
function smoothEdges() {
  const q = new URLSearchParams(location.search).get('aa');
  if (q != null) return q !== '0';
  let name = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) { /* unknown chip: smooth */ }
  return !(/intel|swiftshader|llvmpipe|basic render|mali|adreno|powervr/i.test(name) && !/\barc\b/i.test(name));
}
// the picture of the map for a printed page: drawn afresh and read at once, so the map need not keep every frame it draws
function mapShot() { try { map.redraw(); return map.getCanvas().toDataURL('image/jpeg', 0.88); } catch { return ''; } }
// the country layers are hidden as a whole while the city is open: a hidden layer loads no tiles and answers no pointer queries
function countryLayers(on) {
  for (const id of ['d-sel', 'd-hover', 'd-line', 'r-line', 'd-fill', 'p-circ']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  if (!on && map.getLayer('d-x')) map.setLayoutProperty('d-x', 'visibility', 'none');
}

function onMapLoad() {
  map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.42, position: [1.3, 210, 35] });
  if (D.poly) {
    // the outlines are read by the map's worker from the file; the colour and the height of a district are its feature state,
    // so a change of indicator repaints 200 districts without sending the outlines anywhere
    map.addSource('d', { type: 'geojson', data: new URL('data/districts.geojson', location.href).href, promoteId: 'geo_id' });
    map.addLayer({ id: 'd-fill', type: 'fill', source: 'd', paint: { 'fill-color': ['coalesce', ['feature-state', 'c'], NODATA], 'fill-opacity': FILL_OPACITY } });
    map.addLayer({ id: 'd-x', type: 'fill-extrusion', source: 'd', layout: { visibility: 'none' },
      paint: { 'fill-extrusion-color': ['coalesce', ['feature-state', 'c'], NODATA], 'fill-extrusion-height': ['coalesce', ['feature-state', 'h'], 0], 'fill-extrusion-opacity': 0.95 } });
    map.addLayer({ id: 'd-line', type: 'line', source: 'd', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 10, 1.2] } });
    map.addLayer({ id: 'd-hover', type: 'line', source: 'd', filter: ['==', ['get', 'geo_id'], ''], paint: { 'line-color': '#1d1d1b', 'line-width': 1.4 } });
    map.addLayer({ id: 'd-sel', type: 'line', source: 'd', filter: ['==', ['get', 'geo_id'], ''], paint: { 'line-color': '#1d1d1b', 'line-width': 2.8 } });
  }
  if (D.reg) {
    map.addSource('r', { type: 'geojson', data: new URL('data/regions.geojson', location.href).href });
    map.addLayer({ id: 'r-line', type: 'line', source: 'r', paint: { 'line-color': '#1d1d1b', 'line-width': 1, 'line-opacity': 0.55 } });
  }
  if (D.pts) {
    const polyIds = new Set((D.poly?.features || []).map(f => f.properties.geo_id));
    D.ptsOnly = { type: 'FeatureCollection', features: D.pts.features.filter(f => !polyIds.has(f.properties.geo_id)) };
    map.addSource('p', { type: 'geojson', data: D.ptsOnly, promoteId: 'geo_id' });
    map.addLayer({ id: 'p-circ', type: 'circle', source: 'p', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 4, 10, 9],
      'circle-color': ['coalesce', ['feature-state', 'c'], NODATA], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } });
  }
  recolor();
  for (const id of ['d-fill', 'd-x', 'p-circ']) {
    if (!map.getLayer(id)) continue;
    map.on('mousemove', id, e => hover(e)); map.on('mouseleave', id, () => hover(null));
    map.on('click', id, e => { if (S.mode === 'city' || S.mode === 'sim' || S.city.placing) return; select(e.features[0].properties.geo_id, true); });
  }
  map.on('click', e => {
    morePop(false);
    if (S.mode === 'city' && S.tool) return toolClick(e);
    if (S.mode === 'sim' || S.city.placing) {
      S.sim.site = e.lngLat; S.city.placing = false;
      if (S.mode === 'city') { const id = districtAt([e.lngLat.lng, e.lngLat.lat]); if (id) S.sel = id; clearSel(); }
      placeSite(); render(); renderLegend(); return;
    }
    if (S.mode === 'city' && !S.city.exploded) cityClick(e);
  });
  map.on('dblclick', e => { if (S.mode === 'city' && S.tool) { e.preventDefault(); if (S.tool === 'area') finishArea(); else setTool(null); } });
  if (S.mode === 'city') countryLayers(false);   // the demo opens on Tashkent: the country layers stay out of sight until asked for
  Promise.resolve(setMode(S.mode, true)).then(() => { if (S.wantDash) { S.wantDash = false; openDash(); } });
}

/* ---------- map colouring ---------- */
function layerValue(d) { return LAYERS[S.layer].get(d); }
function recolor() {
  const vals = D.districts.map(layerValue).filter(v => v != null);
  breaks = quantileBreaks(vals);
  const vmax = Math.max(...vals), vmin = Math.min(...vals);
  const paint = (fc, source) => {
    if (!fc || !map?.getSource(source)) return;
    for (const f of fc.features) {
      const d = D.byId[f.properties.geo_id]; const v = d ? layerValue(d) : null;
      map.setFeatureState({ source, id: f.properties.geo_id }, { c: colorFor(v, breaks, LAYERS[S.layer].ramp),
        h: v == null ? 0 : 1500 + 85000 * Math.pow((v - vmin) / ((vmax - vmin) || 1), 1.8) });
    }
  };
  paint(D.poly, 'd'); paint(D.ptsOnly, 'p');
  renderLegend(); renderMapTitle();
}
function renderLegend() {
  if (S.mode === 'city') { $('#legend').innerHTML = cityLegend(); return; }
  const L = LAYERS[S.layer];
  $('#legend').innerHTML = `<div class="ttl">${esc(L.label)}</div>
    <div class="ramp">${(L.ramp || RAMP).map(c => `<i style="background:${c}"></i>`).join('')}</div>
    <div class="ticks"><span>до ${esc(L.fmt(breaks[0]))}</span><span>от ${esc(L.fmt(breaks[breaks.length - 1]))}</span></div>
    <div class="note">${esc(L.note.replace(/\.$/, ''))}. Шесть групп с равным числом районов; чем темнее, тем ${L.more ? 'больше' : 'хуже'}.</div>`;
}
function cityLegend() {
  const mode = S.city.color;
  const ramp = (cols, ticks) => `<div class="ramp">${cols.map(c => `<i style="background:${c}"></i>`).join('')}</div><div class="ticks">${ticks.map(x => `<span>${x}</span>`).join('')}</div>`;
  const grad = (stops, ticks) => `<div class="ramp"><i style="background:linear-gradient(90deg,${stops.map(x => x[1]).join(',')})"></i></div><div class="ticks">${ticks.map(x => `<span>${x}</span>`).join('')}</div>`;
  const top = ACCESS[mode] ? `<div class="ttl">${t('lg.walk')}</div>${ramp(ACCESS_RAMP, ['<5', '5+', '10+', '15+', '20+'])}`
    : mode === 'm15' ? `<div class="ttl">${t('lg.m15', { n: multiN() })}</div>${ramp(multiRamp(multiN()), Array.from({ length: multiN() + 1 }, (_, i) => String(i)))}`
    : mode === 'pop' ? `<div class="ttl">${t('lg.pop')}</div>${ramp(POP_RAMP, ['<50', '50+', '100+', '200+', '400+'])}`
    : mode === 'flow' ? `<div class="ttl">${t('lg.flow')}</div>${grad(FLOW_STOPS, ['25', '300', nInt(1500), nInt(5000) + '+'])}`
    : mode === 'heat' ? `<div class="ttl">${t('lg.heat')}</div>${grad(HEAT_STOPS, ['−6', '0', '+8'])}`
    : mode === 'new' ? `<div class="ttl">${t('lg.new')}</div>${ramp(NEW_RAMP, ['2018', '2020', '2022', '2024'])}`
    : `<div class="ttl">${t('lg.like')}</div>${ramp(LIKE_RAMP, ['', '20%', '10%', '5%', '2%'])}`;
  // the kinds are ticked here: in a walking topic the map and the report count the ticked ones, elsewhere only their markers follow
  if (mode === 'flow') return `${top}<div class="rows one"><span><i class="sw" style="background:${POI_COLORS.school}"></i>${t('lg.s')}</span></div>`;
  const walk = ACCESS[mode] || mode === 'm15';
  return `${top}<div class="rows one picks">${(walk ? KINDS4 : KINDS4.slice(0, 3)).map(q => `<label class="pick"><input type="checkbox" data-kind="${q}"${S.city.kinds.includes(q) ? ' checked' : ''}><i class="sw" style="background:${TOPIC_COLOR[q]}"></i>${t(LG_KEY[q])}</label>`).join('')}</div>`;
}
function renderMapTitle() {
  const d = S.sel && D.byId[S.sel];
  const t = S.mode === 'country' ? ['Карта страны · перепись 2026', LAYERS[S.layer].label]
    : S.mode === 'passport' && d ? [d.region_ru, d.name_ru]
    : S.mode === 'sim' && d ? ['Симулятор застройки', d.name_ru]
    : ['', ''];   // the Tashkent screen names the place in the report
  $('#mapTitle').innerHTML = t[1] ? `<div class="k">${esc(t[0])}</div><h2>${esc(t[1])}</h2>` : '';
  $('#mapTitle').classList.toggle('plate', S.mode === 'city'); // over the 3D city the title sits on a paper plate
}

function hover(e) {
  const tip = $('#tooltip');
  if (S.mode === 'city') return; // the city view has its own pointer handling
  if (!e || !e.features?.length) { tip.hidden = true; map.getLayer('d-hover') && map.setFilter('d-hover', ['==', ['get', 'geo_id'], '']); map.getCanvas().style.cursor = ''; return; }
  const id = e.features[0].properties.geo_id, d = D.byId[id]; if (!d) return;
  map.getCanvas().style.cursor = S.mode === 'sim' ? 'crosshair' : 'pointer';
  map.getLayer('d-hover') && map.setFilter('d-hover', ['==', ['get', 'geo_id'], id]);
  const L = LAYERS[S.layer], v = layerValue(d);
  tip.innerHTML = `<b>${esc(d.name_ru)}</b><span class="m">${esc(d.region_ru)}</span><br>${esc(L.label)}: <span class="v">${v == null ? 'нет данных' : esc(L.fmt(v))}</span>
    ${d._rank ? `<br><span class="m">Индекс срочности ${Math.round(d._index)} · место ${d._rank} из ${rankedCount()}</span>` : ''}`;
  tip.hidden = false;
  const r = $('#map').getBoundingClientRect();
  tip.style.left = Math.min(e.point.x + 14, r.width - 300) + 'px'; tip.style.top = Math.min(e.point.y + 14, r.height - 90) + 'px';
}
const rankedCount = () => D.districts.filter(x => x._rank).length;

/* ---------- modes ---------- */
function wireTopbar() {
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { stopStory(); if (b.dataset.mode === 'dash') openDash(); else { closeDash(); setMode(b.dataset.mode); } });
  // the analytics section talks to the map through window events
  window.addEventListener('sp:open-district', async e => { const id = e.detail?.id; closeDash(); if (S.mode !== 'city') await setMode('city'); if (id && D.byId[id]) focusDistrict(id); });
  window.addEventListener('sp:show-on-map', async e => { closeDash(); if (S.mode !== 'city') await setMode('city'); if (e.detail?.fc) showUser(e.detail.fc === uploaded.fc ? { ...uploaded, ...e.detail } : e.detail); });
  $('#fileUp').onchange = async () => { const f = $('#fileUp').files[0]; $('#fileUp').value = ''; if (f) await loadUserFile(f); };
  const mc = $('.map-card');
  mc.addEventListener('dragover', e => { if (S.mode === 'city' && [...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  mc.addEventListener('drop', e => { if (S.mode !== 'city' || !e.dataTransfer?.files?.length) return; e.preventDefault(); loadUserFile(e.dataTransfer.files[0]); });
  $('#publicMode').onchange = e => { S.public = e.target.checked; document.body.classList.toggle('public', S.public); if (S.public && S.mode === 'sim') setMode('passport'); else render(); };
  $('#btnSources').onclick = openSources;
  $('#btnBoard').onclick = openBoard;
  $('#btnStory').onclick = () => startStory(0);
  $('#btn3d').onclick = () => set3d(!S.is3d);
  $('#btnHome').onclick = () => {
    stopStory();
    if (S.mode === 'city') { if (S.city.exploded) collapseNow(); setTool(null, true); clearDraw(); focusDistrict(null); }
    else if (S.mode !== 'country') setMode('country');
    else map.fitBounds(UZ_BOUNDS, { padding: PAD, pitch: S.is3d ? 50 : 0, bearing: S.is3d ? -14 : 0 });
  };
  $('#btnData').onclick = openData;
  $('#btnMore').onclick = () => { topicPop(false); morePop(); };
  $('#btnTopic').onclick = () => { morePop(false); topicPop(); };
  $('#legend').addEventListener('change', e => { const q = e.target?.dataset?.kind; if (q) toggleKind(q); });
  $('#btnX3d').onclick = async () => { stopStory(); morePop(false); topicPop(false); setTool(null, true); await setExploded(!S.city.exploded); renderChrome(); renderCity(); renderLegend(); };
  $('#btnOrbit').onclick = () => { morePop(false); topicPop(false); if (S.city.orbiting) stopOrbit(); else orbit(); };
  document.addEventListener('pointerdown', e => {   // a click anywhere else closes the open list
    if (!$('#rail').hidden && !e.target.closest('#rail, #btnTopic')) topicPop(false);
    if (!$('#morePop').hidden && !e.target.closest('#morePop, #btnMore')) morePop(false);
  });
  $('#btnNew').onclick = () => { stopStory(); morePop(false); topicPop(false); if (S.city.exploded) collapseNow(); setTool(S.tool === 'school' ? null : 'school'); };
  $('#btnArea').onclick = () => {
    if (S.tool === 'area') { if (S.draw.pts.length >= 3) finishArea(); else setTool(null); return; }
    stopStory(); if (S.city.exploded) collapseNow();
    setTool('area');
  };
  document.querySelectorAll('#langs button').forEach(b => b.onclick = () => switchLang(b.dataset.lang));
  window.addEventListener('hashchange', () => { const m = S.mode, s = S.sel; readHash(); if (m !== S.mode || s !== S.sel) setMode(S.mode, true); });
  document.addEventListener('keydown', e => {
    if (!$('#story').hidden && !e.target.closest?.('input,select,textarea')) {
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); storyGo(+1); }
      if (e.key === 'ArrowLeft') storyGo(-1);
      if (e.key === 'Escape') stopStory();
    } else if (e.key === 'Escape') { morePop(false); topicPop(false); if (S.tool) setTool(null); }
  });
  $('#storyNext').onclick = () => storyGo(+1);
  $('#storyPrev').onclick = () => storyGo(-1);
  $('#storyClose').onclick = stopStory;
}
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('m') === 'dash') { S.wantDash = true; S.mode = S.mode || 'city'; }
  else if (h.get('m')) S.mode = h.get('m');
  if (h.get('d') && D.byId[h.get('d')]) S.sel = h.get('d');
  if (h.get('l') && LAYERS[h.get('l')]) S.layer = h.get('l');
}
function writeHash() {
  const h = new URLSearchParams({ m: S.dash ? 'dash' : S.mode }); if (S.sel && !S.dash) h.set('d', S.sel); if (S.layer !== 'index') h.set('l', S.layer);
  history.replaceState(null, '', '#' + h.toString());
}
function set3d(on) {
  S.is3d = on; $('#btn3d').setAttribute('aria-pressed', on);
  if (map.getLayer('d-x')) map.setLayoutProperty('d-x', 'visibility', on && S.mode !== 'city' ? 'visible' : 'none');
  if (S.mode === 'country') map.easeTo({ pitch: on ? 52 : 0, bearing: on ? -14 : 0, duration: 1000 });
}
async function setMode(m, force) {
  if (S.mode === m && !force) return;
  const prev = S.mode; S.mode = m;
  if (m === 'city' || m === 'country') S.back = m;
  if (m !== 'city' && map) { setTool(null, true); clearDraw(); morePop(false); stopYears(); }
  // coming from a passport or the simulator of a Tashkent district, the city opens on that district
  if (m === 'city' && prev !== 'city' && !S.city.manual) S.city.focus = prev !== 'country' && S.sel && S.sel.startsWith(TK_PREFIX) ? S.sel : null;
  if (m === 'city') await enterCity(); else if (prev === 'city' || force) leaveCity();
  if (m !== 'sim' && m !== 'city') clearDev();
  if (m === 'sim' && !S.sel) S.sel = CITY_DISTRICT;
  // two sections in the header; a district passport and the housing check belong to the one they were opened from
  if ((m === 'passport' || m === 'sim') && !(S.sel || '').startsWith(TK_PREFIX)) S.back = 'country';
  const tab = m === 'city' || m === 'country' ? m : S.back;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.mode === tab));
  document.body.dataset.mode = m;
  if ((m === 'passport' || m === 'sim') && S.sel) highlight(S.sel, true);
  if (m === 'country') { highlight(null); map.fitBounds(UZ_BOUNDS, { padding: PAD, pitch: S.is3d ? 50 : 0, bearing: S.is3d ? -14 : 0, duration: 1200 }); }
  writeHash(); render(); renderLegend();
}
function render() {
  panel.scrollTop = 0;
  if (S.mode === 'country') renderCountry();
  else if (S.mode === 'passport') S.sel ? renderPassport(D.byId[S.sel]) : renderPicker('Выберите район на карте или найдите по названию');
  else if (S.mode === 'sim') renderSim();
  else renderCity();
  renderChrome();
  if (S.mode !== 'city' && lang() !== 'ru') panel.insertAdjacentHTML('afterbegin', `<p class="src" style="margin:0 0 12px">${t('ru.only')}</p>`);
  renderMapTitle();
}
function select(id, fly) {
  S.sel = id; if (S.mode === 'country' || S.mode === 'city') S.mode = 'passport';
  setMode(S.mode, true); if (fly) highlight(id, true);
}
function featureOf(id) {
  return (D.poly?.features || []).find(x => x.properties.geo_id === id) || (D.pts?.features || []).find(x => x.properties.geo_id === id);
}
function highlight(id, fly) {
  if (map.getLayer('d-sel')) map.setFilter('d-sel', ['==', ['get', 'geo_id'], id || '']);
  if (!id || !fly) return;
  const f = featureOf(id); if (!f) return;
  if (f.geometry.type === 'Point') { map.flyTo({ center: f.geometry.coordinates, zoom: 10, pitch: 0, duration: 1400 }); return; }
  let a = [180, 90, -180, -90]; const walk = c => { if (typeof c[0] === 'number') a = [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])]; else c.forEach(walk); };
  walk(f.geometry.coordinates);
  map.fitBounds([[a[0], a[1]], [a[2], a[3]]], { padding: { top: 130, bottom: 60, left: 60, right: 60 }, maxZoom: 12.5, pitch: 0, bearing: 0, duration: 1400 });
}

/* ---------- 1. country ---------- */
function renderCountry() {
  const n = D.meta.national, L = LAYERS[S.layer], agro = L.group === 'agro', ag = D.meta.agro;
  const ranked = D.districts.filter(d => layerValue(d) != null).sort((a, b) => layerValue(b) - layerValue(a));
  const top = ranked.slice(0, 10), vmax = Math.max(...top.map(layerValue)) || 1;
  const seg = g => Object.entries(LAYERS).filter(([, v]) => (v.group || 'soc') === g).map(([k, v]) => `<button data-l="${k}" class="${k === S.layer ? 'on' : ''}">${esc(v.label)}</button>`).join('');
  const hero = agro && ag ? `
      <div class="tile"><div class="num">${fmt1(100 * ag.hh_stock_share.cattle)}%</div><div class="lbl">крупного рогатого скота держат семьи: дехканские и приусадебные хозяйства, ${fmtK(ag.hh_stock_share.cattle * ag.stock.cattle)} из ${fmtK(ag.stock.cattle)} голов</div></div>
      <div class="tile"><div class="num">${fmt1(100 * ag.hh_crop_share.potatoes)}%</div><div class="lbl">площади под картофелем и ${fmt1(100 * ag.hh_crop_share.vegetables)}% под овощами — у тех же хозяйств</div></div>
      <div class="tile"><div class="num">${fmtK(ag.sown_ha)} га</div><div class="lbl">посевов в 2025 году: зерновые ${fmt1(100 * ag.crops_ha.cereals / ag.sown_ha)}%, технические ${fmt1(100 * ag.crops_ha.industrial / ag.sown_ha)}%</div></div>
      <div class="tile"><div class="num">${fmt1(100 * ag.hh_crop_share.industrial)}%</div><div class="lbl">технических культур у семей: хлопок растят фермеры и предприятия</div></div>` : `
      <div class="tile hot"><div class="num">${fmt1(100 * n.shift2plus / n.students)}%</div><div class="lbl">школьников учатся во второй смене — ${fmtK(n.shift2plus)} детей</div></div>
      <div class="tile"><div class="num">${fmtInt(n.schools_multishift)} <small>из ${fmtInt(n.schools)}</small></div><div class="lbl">школ работают в две смены и больше</div></div>
      <div class="tile"><div class="num">≈ ${fmtK(n.no_gas_people)}</div><div class="lbl">человек живут в жилье без сетевого газа <span class="est">· оценка</span></div></div>
      <div class="tile"><div class="num">${fmtK(n.pop)}</div><div class="lbl">жителей по переписи 2026</div></div>`;
  panel.innerHTML = `
    <div class="kicker">Узбекистан · ${D.meta.n} районов и городов</div>
    <h1 class="p-title">${agro ? `Сельхозперепись: ${fmt1(100 * ag.hh_stock_share.cattle)}% скота и ${fmt1(100 * ag.hh_crop_share.potatoes)}% картофеля — у семей` : 'Где району уже не хватает школ, садов, поликлиник и газа'}</h1>
    <p class="p-sub">${agro ? 'Сельскохозяйственная перепись 2026 года по районам: земля и посевы за 2025 год, скот на 15 января 2026 года.' : 'Расчёт от переписи населения 2026 года и открытых данных ведомств.'}</p>
    <div class="hero">${hero}</div>
    <div class="sec" id="layerSeg"><h3>Показатель на карте</h3>
      <div class="seg-k">Школы, сады, медицина, газ</div><div class="seg">${seg('soc')}</div>
      <div class="seg-k">Сельское хозяйство · перепись 2026</div><div class="seg">${seg('agro')}</div>
    </div>
    ${S.layer === 'index' ? `<div class="sec gov-only"><details ${S.weightsOpen ? 'open' : ''}><summary>Из чего складывается индекс — веса можно менять</summary><div class="weights">
      ${comps.map(c => `<label>${esc(c.label)}<input type="range" min="0" max="50" step="5" value="${S.weights[c.key]}" data-w="${c.key}"><output>${S.weights[c.key]}</output></label>`).join('')}
      <div class="src">Каждый показатель переводится в место среди районов (0–100) и складывается с весами. Министерство может задать свои веса и увидеть, как меняется рейтинг.</div></div></details></div>` : ''}
    <div class="sec"><h3>${agro ? '10 районов с самым высоким значением' : '10 районов, где хуже всего'}</h3>
      <input class="search" id="q" placeholder="Найти район или город…" autocomplete="off"><ul class="search-results" id="qres"></ul>
      <ol class="rank">${top.map(d => `<li tabindex="0" data-id="${d.id}"><span class="nm">${esc(d.name_ru)}<small>${esc(d.region_ru)}</small></span><span class="val">${esc(L.fmt(layerValue(d)))}</span>
        <span class="bar-mini"><i style="width:${Math.max(3, 100 * layerValue(d) / vmax)}%${agro ? ';background:#5f873d' : ''}"></i></span></li>`).join('')}</ol>
    </div>
    <p class="src">${agro ? 'Источник: сельскохозяйственная перепись 2026, таблицы Q1.2–Q4.7 (stat.uz/census2026); жители — перепись населения 2026.' : 'Источники: перепись 2026 (stat.uz), реестр школ и реестр Минздрава (data.egov.uz), SIAT.'} Подробно — «Методика».</p>`;
  panel.querySelectorAll('#layerSeg button').forEach(b => b.onclick = () => { S.layer = b.dataset.l; recolor(); writeHash(); renderCountry(); });
  panel.querySelectorAll('[data-w]').forEach(inp => inp.oninput = () => {
    S.weights[inp.dataset.w] = +inp.value; inp.nextElementSibling.value = inp.value; S.weightsOpen = true;
    clearTimeout(S._wt); S._wt = setTimeout(() => { comps = computeIndex(D.districts, S.weights); recolor(); renderCountry(); }, 160);
  });
  wireRank(); wireSearch();
}
function wireRank() {
  panel.querySelectorAll('.rank li').forEach(li => { li.onclick = () => select(li.dataset.id, true); li.onkeydown = e => { if (e.key === 'Enter') select(li.dataset.id, true); }; });
}
function wireSearch(cb = id => select(id, true)) {
  const q = panel.querySelector('#q'), res = panel.querySelector('#qres'); if (!q) return;
  q.oninput = () => {
    const s = q.value.trim().toLowerCase().replace(/[ʻ'’`]/g, '');
    if (s.length < 2) { res.innerHTML = ''; return; }
    const hits = D.districts.filter(d => [d.name_ru, d.name_uz, d.name_en, d.region_ru].some(x => (x || '').toLowerCase().replace(/[ʻ'’`]/g, '').includes(s))).slice(0, 8);
    res.innerHTML = hits.map(d => `<li data-id="${d.id}">${esc(d.name_ru)} <span style="color:var(--ink-3)">· ${esc(d.region_ru)}</span></li>`).join('') || '<li style="color:var(--ink-3)">ничего не найдено</li>';
    res.querySelectorAll('li[data-id]').forEach(li => li.onclick = () => cb(li.dataset.id));
  };
}
function renderPicker(msg) {
  panel.innerHTML = `<div class="kicker">Паспорт района</div><h1 class="p-title">${esc(msg)}</h1><div class="sec"><input class="search" id="q" placeholder="Например: Янгихаёт, Кукдала, Термез" autocomplete="off"><ul class="search-results" id="qres"></ul></div>`;
  wireSearch(); panel.querySelector('#q').focus();
}

/* ---------- 2. passport ---------- */
function passportHTML(d, { print = false } = {}) {
  const n = D.meta.national, pr = priority(d), recs = recommendations(d, n);
  const kgPct = kinderGapPct(d);
  let forecast = '';
  if (d.pop_hist) {
    const hist = Object.entries(d.pop_hist).map(([y, v]) => [+y, v]).filter(p => p[0] < 2026 && p[0] >= (d.series_start || 0)).sort((a, b) => a[0] - b[0]);
    const g = (d.growth_pct ?? 0) / 100, proj = [[2026, d.pop, 'перепись 2026']];
    for (let y = 2027; y <= 2030; y++) proj.push([y, d.pop * Math.pow(1 + g, y - 2026)]);
    forecast = `<div class="sec"><h3>Население: история и прогноз до 2030</h3>${lineForecast(hist, proj)}
      <p class="src">Линия — численность на 1 января (SIAT, пересчитана на перепись), чёрная точка — перепись 2026, пунктир — прогноз при темпе ${fmt1(d.growth_pct)}% в год (${esc(d.growth_window || '')}).</p></div>`;
  }
  const out = d.outages;
  return `
  <div class="kicker">${esc(d.region_ru)}</div>
  <h1 class="p-title">${esc(d.name_ru)}</h1>
  <p class="p-sub">${esc(d.name_uz)} · паспорт района по переписи 2026</p>
  <span class="badge"><span class="dot" style="background:${pr.color}"></span>${esc(pr.label)}${d._rank ? ` · индекс ${Math.round(d._index)} · место ${d._rank} из ${rankedCount()}` : ''}</span>
  <div class="sec hero">
    <div class="tile"><div class="num">${fmtInt(d.pop)}</div><div class="lbl">жителей по переписи 2026</div></div>
    <div class="tile ${d.shift2plus_pct > 30 ? 'hot' : ''}"><div class="num">${fmt1(d.shift2plus_pct)}%</div><div class="lbl">школьников во второй смене · ${fmtInt(d.seat_gap_now)} детей</div></div>
    <div class="tile ${d.school_load_2030 > SETTINGS.yellow ? 'hot' : ''}"><div class="num">${Math.round(d.school_load)}% → ${Math.round(d.school_load_2030)}%</div><div class="lbl">загрузка школ сейчас → 2030 <span class="est">· к местам 1-й смены</span></div></div>
    <div class="tile ${kgPct > 25 ? 'hot' : ''}"><div class="num">${fmt1(d.preschool_cov)}%</div><div class="lbl">детей 3–6 лет ходят в сад <span class="est">· оценка</span></div></div>
    <div class="tile ${d.gas_2024 < 25 ? 'hot' : ''}"><div class="num">${fmt1(d.gas_2024)}%</div><div class="lbl">жилья с сетевым газом, 2024${d.gas_2010 != null ? ` · в 2010: ${fmt1(d.gas_2010)}%` : ''}</div></div>
    <div class="tile ${d.census_vs_moh_pct > 15 ? 'hot' : ''}"><div class="num">${d.census_vs_moh_pct != null ? (d.census_vs_moh_pct > 0 ? '+' : '') + fmt1(d.census_vs_moh_pct) + '%' : '—'}</div><div class="lbl">жителей по переписи против учёта Минздрава</div></div>
  </div>
  <div class="sec"><h3>Школы: места и ученики</h3>
    ${hbars([
      { label: 'Мест в 1-ю смену', value: d.shift1, color: '#bdb6a8' },
      { label: 'Учеников сейчас', value: d.students, color: '#d9704f' },
      { label: 'Учеников в 2030', value: d.students_2030, color: '#8f2f17', valueLabel: fmtInt(d.students_2030) + ' (прогноз)' },
    ], { refValue: d.shift1, refLabel: 'одна смена' })}
    <p class="src">${fmtInt(d.schools)} школ, ${fmtInt(d.schools_multishift)} из них в несколько смен. Прогноз: дети, которым по переписи сейчас 3–13 лет, в 2030 году будут школьниками.</p>
  </div>
  <div class="sec"><h3>Возрастной состав: район и страна</h3>
    <div class="leg"><span><i style="background:#d9472b"></i>${esc(d.name_ru)}</span><span><i style="background:#bdb6a8"></i>Узбекистан</span></div>
    ${groupedBars(['0–4', '5–9', '10–14', '15–19'], [
      { name: d.name_ru, color: '#d9472b', values: ['age_0_4', 'age_5_9', 'age_10_14', 'age_15_19'].map(k => d[k] / d.pop) },
      { name: 'Узбекистан', color: '#bdb6a8', values: n.age }])}
  </div>
  ${forecast}
  <div class="sec"><h3>Что нужно району</h3><ol class="rec">${recs.map(r => `<li class="${r.hot ? 'hot' : ''} ${r.low ? 'low' : ''}"><b>${esc(r.title)}</b>${esc(r.text)}</li>`).join('')}</ol></div>
  <div class="sec"><h3>Откуда рост и что строится</h3><div class="kv">
    <span>Рост населения в год (${esc(d.growth_window || '')})</span><span>${fmt1(d.growth_pct)}%</span>
    ${d.demo_last ? `<span>Рождений минус смертей, ${d.demo_last.year}</span><span>${sign(d.demo_last.natural_increase)}</span>
    <span>Переехали: прибыли минус выбыли, ${d.demo_last.year}</span><span>${sign(d.demo_last.net_migration)}</span>` : ''}
    <span>Введено жилья 2021–2025</span><span>${fmtInt(d.housing_m2_2021_2025)} м²</span>
  </div>${builtBlock(d)}</div>
  <div class="sec"><h3>Медицина</h3><div class="kv">
    <span>Семейные поликлиники и пункты, реестр 2026</span><span>${fmtInt(d.primary_care)}</span>
    <span>Жителей на одну <span class="est">· медиана ${fmtInt(n.primaryMedian)}</span></span><span>${fmtInt(d.people_per_primary)}</span>
    <span>Врачей на 10 тыс. жителей, 2025</span><span>${fmt1(d.doctors_per_10k)}</span>
    <span>Больничных коек на 10 тыс., 2025</span><span>${fmt1(d.beds_per_10k)}</span>
    ${d.moh_pop ? `<span>Учёт Минздрава → перепись</span><span>${fmtInt(d.moh_pop)} → ${fmtInt(d.pop)}</span>` : ''}
  </div></div>
  ${d.heat ? `<div class="sec"><h3>Жара и зелень · Landsat 2021–2026</h3><div class="kv">
    <span>Поверхность летом, медиана <span class="est">· около 11:00</span></span><span>${fmt1(d.heat.lst_median)} °C</span>
    <span>Территории в устойчивых очагах жары</span><span>${fmt1(100 * d.heat.hotspot_share)}%</span>
    <span>Кроны деревьев</span><span>${fmt1(100 * d.heat.canopy_share)}%</span>
    <span>Общественной зелени на жителя</span><span>${fmt1(d.heat.green_m2)} м²</span>
    <span>Жителей в 300 м от сквера или парка от 1 га</span><span>${fmt1(100 * d.heat.rule300)}%</span>
  </div><p class="src">Из нашего проекта Centrum Heat (Uzspace Hackathon 2026): температура поверхности по 11 летним снимкам Landsat 8/9, зелень — OSM. Для новых школ и садов это ещё и вопрос тени на площадках.</p></div>` : ''}
  <div class="sec"><h3>Газ, тепло, аварии</h3><div class="kv">
    <span>Жильё с сетевым газом, 2010 → 2024</span><span>${d.gas_2010 != null ? fmt1(d.gas_2010) + '% → ' : ''}${fmt1(d.gas_2024)}%</span>
    <span>Жильё с отоплением, 2025</span><span>${fmt1(d.heating_2025)}%</span>
    <span>Жителей без сетевого газа <span class="est">· оценка</span></span><span>${fmtInt(d.no_gas_people)}</span>
    ${out ? `<span>Аварии 01.11–05.12.2026</span><span>${out.incidents}: свет ${out.elektr}, газ ${out.gaz}, тепло ${out.issiqlik}, вода ${out.suv}</span>
    <span>Пострадали школы / медучреждения</span><span>${out.schools} / ${out.health}</span>` : `<span>Журнал аварий</span><span class="est">район не охвачен</span>`}
  </div></div>
  ${agroBlock(d)}
  <div class="sec"><h3>Миграция и махалли · перепись 2026</h3><div class="kv">
    <span>Уехали на заработки</span><span>${fmtInt(d.absent_work)} · ${fmtInt(d.absent_work_per_1000)} на 1000</span>
    <span>Махаллей · жителей на махаллю</span><span>${fmtInt(d.mahallas)} · ${fmtInt(d.people_per_mahalla)}</span>
  </div></div>
  ${print ? '' : `<div class="btns no-print">
    <button class="btn" id="bPdf">Обоснование в PDF</button>
    <button class="btn ink gov-only" id="bSim">Проверить застройку</button>
    <button class="btn sec-btn" id="bShare">Поделиться в Telegram</button>
    <button class="btn sec-btn" id="bBack">${S.back === 'city' ? '← Ташкент' : '← Все районы'}</button>
  </div>`}
  <p class="src">Перепись 2026 (stat.uz/census2026) · школы: data.egov.uz 6b0ec11a · Минздрав: data.egov.uz 6b1bd5ce · газ: SIAT 1243 · отопление: SIAT 3197 · население: SIAT 246 · аварии: data.egov.uz 6b1be47d. Оценки помечены.</p>`;
}
// Agricultural census 2026: what the district grows and keeps, and how much of it belongs to households
function agroBlock(d) {
  const a = d.agro, ag = D.meta.agro; if (!a) return '';
  const sown = sownHa(d), cattle = a.stock.cattle, rural = ruralPop(d);
  const CROP = { cereals: 'Зерновые и бобовые', industrial: 'Технические (хлопок)', vegetables: 'Овощи', potatoes: 'Картофель', melons: 'Бахчевые', fodder: 'Кормовые', flowers: 'Цветы', other: 'Прочие' };
  const share = (x, y) => (y ? fmt1(100 * x / y) + '%' : '—');
  if (sown < 100 && cattle < 500) {
    return `<div class="sec" id="agro"><h3>Сельское хозяйство · сельхозперепись 2026</h3><div class="kv">
      <span>Посевы, га</span><span>${fmtInt(sown)}</span><span>Крупный рогатый скот, голов</span><span>${fmtInt(cattle)}</span>
      <span>Птица, голов</span><span>${fmtInt(a.stock.poultry)}</span></div>
      <p class="src">Городской район: сельского хозяйства почти нет. Сельхозперепись 2026 (stat.uz/census2026).</p></div>`;
  }
  const crops = Object.entries(a.crops).filter(([, v]) => v >= Math.max(1, 0.01 * sown)).sort((x, y) => y[1] - x[1]).slice(0, 6)
    .map(([k, v]) => ({ label: CROP[k], value: v, color: '#89a85f', valueLabel: `${fmtInt(v)} га · ${share(v, sown)}` }));
  return `<div class="sec" id="agro"><h3>Сельское хозяйство · сельхозперепись 2026</h3>
    <div class="hero">
      <div class="tile"><div class="num">${fmtInt(cattle)}</div><div class="lbl">голов крупного рогатого скота · ${fmt1(100 * cattle / d.pop)} на 100 жителей</div></div>
      <div class="tile"><div class="num">${share(a.hh.cattle, cattle)}</div><div class="lbl">этого скота держат семьи <span class="est">· по стране ${fmt1(100 * ag.hh_stock_share.cattle)}%</span></div></div>
      <div class="tile"><div class="num">${fmtInt(sown)} га</div><div class="lbl">посевов в 2025 году · ${fmt1(100 * sown / d.pop)} сотки на жителя</div></div>
      <div class="tile"><div class="num">${rural >= 2000 ? fmt1(100 * a.hh.sown / rural) + ' сот.' : '—'}</div><div class="lbl">посевов у семей на одного сельского жителя</div></div>
    </div>
    ${crops.length ? `<h4 class="sub">Что сеют, га</h4>${hbars(crops)}` : ''}
    <div class="kv" style="margin-top:10px">
      <span>Посевы у семей <span class="est">· дехканские и приусадебные хозяйства</span></span><span>${fmtInt(a.hh.sown)} га · ${share(a.hh.sown, sown)}</span>
      <span>Посевы у фермерских хозяйств</span><span>${fmtInt(a.farm.sown)} га · ${share(a.farm.sown, sown)}</span>
      <span>Сады и виноградники</span><span>${fmtInt((a.trees.fruit || 0) + (a.trees.grapes || 0))} га</span>
      <span>Теплицы</span><span>${fmt1(a.land.greenhouse || 0)} га</span>
      <span>Пастбища и сенокосы</span><span>${fmtInt(a.land.pasture || 0)} га</span>
      <span>Не засеяно в 2025 году</span><span>${fmtInt(a.land.unsown || 0)} га</span>
      <span>Коровы, голов <span class="est">· у семей ${share(a.hh.cows, a.stock.cows)}</span></span><span>${fmtInt(a.stock.cows)}</span>
      <span>Овцы и козы, голов <span class="est">· у семей ${share(a.hh.sheep, a.stock.sheep)}</span></span><span>${fmtInt(a.stock.sheep)}</span>
      <span>Птица, голов <span class="est">· у семей ${share(a.hh.poultry, a.stock.poultry)}</span></span><span>${fmtInt(a.stock.poultry)}</span>
      <span>Лошади · пчелосемьи</span><span>${fmtInt(a.stock.horses)} · ${fmtInt(a.stock.bees)}</span>
    </div>
    <p class="src">Сельскохозяйственная перепись 2026 (stat.uz/census2026, таблицы Q1.2–Q4.7): земля и посевы за 2025 год, скот на 15 января 2026 года. Жители — перепись населения 2026.</p></div>`;
}
function renderPassport(d) {
  panel.innerHTML = passportHTML(d);
  $('#bPdf').onclick = () => printPassport(d);
  $('#bSim') && ($('#bSim').onclick = () => setMode('sim'));
  $('#bBack').onclick = () => setMode(S.back);
  $('#bShare').onclick = () => {
    const text = `${d.name_ru}: во второй смене учатся ${fmt1(d.shift2plus_pct)}% школьников, газ есть в ${fmt1(d.gas_2024)}% жилья. Данные переписи 2026 — ShaharPulse`;
    window.open(`https://t.me/share/url?url=${encodeURIComponent(location.href)}&text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
}
function printPassport(d, extra = '') {
  const img = mapShot();
  const today = new Date().toLocaleDateString('ru-RU');
  document.body.classList.remove('printing-board');
  $('#printArea').innerHTML = `<h1>Обоснование: ${esc(d.name_ru)}</h1>
    <div class="meta">${esc(d.region_ru)} · подготовлено ${today} · ShaharPulse, расчёт по переписи 2026 и открытым данным</div>
    ${img ? `<img class="snap" src="${img}" alt="Карта района">` : ''}${extra}${passportHTML(d, { print: true })}`;
  setTimeout(() => window.print(), 80);
}

/* ---------- 3. simulator ---------- */
function renderSim() {
  queueMicrotask(() => { const b = $('#simBack'); if (b) b.onclick = () => setMode('passport'); });
  const d = D.byId[S.sel]; if (!d) return renderPicker('Выберите район для застройки');
  const r = simulate(d, S.sim), st = SETTINGS;
  const V = { green: ['var(--good)', '✓', 'Можно согласовать', ''], yellow: ['var(--warning)', '!', 'Согласовать при условии', 'y'], red: ['var(--critical)', '✕', 'Не рекомендуется', ''] }[r.level];
  panel.innerHTML = `
    <div class="kicker">Застройка · ${esc(d.region_ru)}</div>
    <h1 class="p-title">Выдержит ли ${esc(d.name_ru)} новый жилой комплекс?</h1>
    <p class="p-sub">Параметры проекта → нагрузка на школы, сады и сети района. <button class="ghost" id="chg" style="padding:2px 10px;margin-left:4px">сменить район</button> <button class="ghost" id="simBack" style="padding:2px 10px">← паспорт района</button></p>
    <div id="chgBox" hidden><input class="search" id="q" placeholder="Найти район…"><ul class="search-results" id="qres"></ul></div>
    <div class="form">
      <label>Квартир<input type="number" min="10" step="50" id="sApts" value="${S.sim.apts}"></label>
      <label>Этажность<input type="number" min="1" max="60" id="sFl" value="${S.sim.floors}"></label>
      <label>Год сдачи<select id="sYr">${[2027, 2028, 2029, 2030].map(y => `<option ${y === S.sim.year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      <label>Участок<button class="btn sec-btn" id="sSite" type="button">${S.sim.site ? 'Переставить на карте' : 'Отметить на карте'}</button></label>
      <label>Школа в составе ЖК, мест<input type="number" min="0" step="50" id="sSch" value="${S.sim.schoolSeats}"></label>
      <label>Сад в составе ЖК, мест<input type="number" min="0" step="10" id="sKg" value="${S.sim.kgSeats}"></label>
    </div>
    <div class="sec verdict" style="border-color:${V[0]}">
      <div class="ic ${V[3]}" style="background:${V[0]}">${V[1]}</div>
      <div><h2>${V[2]}</h2>
        <p>${r.level === 'red' ? `В ${S.sim.year} году школы района будут загружены на ${Math.round(r.loadBefore)}% мест первой смены, после ЖК — на ${Math.round(r.loadAfter)}%. Без своей школы проект усиливает перегрузку.` :
          r.level === 'yellow' ? `Условие: ${esc(r.conditions.join(' и '))}, сдать одновременно с жильём.` : 'Школы и сады района справятся с новыми жителями.'}</p>
        ${r.level === 'red' && r.conditions.length ? `<p><b>Чтобы перейти в жёлтую зону:</b> ${esc(r.conditions.join(' и '))}.</p>` : ''}
      </div>
    </div>
    <div class="sec"><h3>Нагрузка от ЖК</h3><div class="kv">
      <span>Новых жителей</span><span>≈ ${fmtInt(r.residents)}</span>
      <span>Школьников 7–17 лет <span class="est">· ${fmt1(100 * d.share_7_17)}% по переписи района</span></span><span>≈ ${fmtInt(r.newSchool)}</span>
      <span>Детей 3–6 лет <span class="est">· ${fmt1(100 * d.share_3_6)}%</span></span><span>≈ ${fmtInt(r.newKids)}</span>
      <span>Мест в саду при охвате ${Math.round(st.kgTarget * 100)}%</span><span>≈ ${fmtInt(r.newKg)}</span>
      <span>Мест в школе по норме <span class="est">· ШНК 2.07.01-23: 165–280 на 1000 жителей</span></span><span>${fmtInt(NORM.school[0] * r.residents / 1000)}–${fmtInt(NORM.school[1] * r.residents / 1000)}</span>
      <span>Мест в саду по норме <span class="est">· 70–125 на 1000 жителей</span></span><span>${fmtInt(NORM.kg[0] * r.residents / 1000)}–${fmtInt(NORM.kg[1] * r.residents / 1000)}</span>
      <span>Электросеть <span class="est">· ${st.kwPerApt} кВт на квартиру</span></span><span>+${fmt1(r.mw)} МВт</span>
      <span>Жильё района с сетевым газом, 2024</span><span>${fmt1(d.gas_2024)}%</span>
    </div>${walkBlock()}</div>
    <div class="sec"><h3>Загрузка школ района в ${S.sim.year} году</h3>
      ${hbars([
        { label: 'Без ЖК', value: r.loadBefore, color: '#d9704f', valueLabel: Math.round(r.loadBefore) + '%' },
        { label: 'С ЖК', value: r.loadAfter, color: '#8f2f17', valueLabel: Math.round(r.loadAfter) + '%' },
      ], { refValue: st.yellow, refLabel: `${st.yellow}% — красная зона` })}
      <p class="src">100% — все ученики помещаются в первую смену. Сейчас во второй смене: ${fmtInt(d.seat_gap_now)} детей.</p>
    </div>
    <div class="sec"><details><summary>Нормативы и допущения — задаёт ведомство</summary><div class="form" id="norms">
      ${[['occupancy', 'Заселённость', 0.05], ['perApt', 'Жителей на квартиру', 0.1], ['kgTarget', 'Целевой охват садом', 0.05], ['kwPerApt', 'кВт на квартиру', 0.1], ['schoolSize', 'Мест в типовой школе', 100], ['kgSize', 'Мест в типовом саду', 10], ['green', 'Зелёная зона до, %', 5], ['yellow', 'Жёлтая зона до, %', 5]]
        .map(([k, l, s]) => `<label>${l}<input type="number" step="${s}" data-n="${k}" value="${st[k]}"></label>`).join('')}
    </div><p class="src">Доли детей берутся из переписи выбранного района. Остальное — допущения, их можно менять.</p></details></div>
    <div class="btns"><button class="btn" id="sPdf">Заключение в PDF</button><button class="btn sec-btn" id="sCity">Показать в 3D</button><button class="btn sec-btn" id="sPass">Паспорт района</button></div>`;
  const num = (id, k) => { const el = $(id); el.onchange = () => { S.sim[k] = +el.value; renderSim(); if (S.sim.site) placeSite(); }; };
  num('#sApts', 'apts'); num('#sFl', 'floors'); num('#sYr', 'year'); num('#sSch', 'schoolSeats'); num('#sKg', 'kgSeats');
  panel.querySelectorAll('[data-n]').forEach(el => el.onchange = () => { SETTINGS[el.dataset.n] = +el.value; renderSim(); });
  $('#sSite').onclick = () => { S.city.placing = true; $('#sSite').textContent = 'Кликните по карте…'; map.getCanvas().style.cursor = 'crosshair'; };
  $('#chg').onclick = () => { $('#chgBox').hidden = false; wireSearch(id => { S.sel = id; S.sim.site = null; clearDev(); highlight(id, true); writeHash(); renderSim(); renderMapTitle(); }); $('#q').focus(); };
  $('#sPdf').onclick = () => printPassport(d, simPrintBlock(d, r, V));
  $('#sPass').onclick = () => setMode('passport');
  $('#sCity').onclick = () => { if (!S.sim.site && S.sel === CITY_DISTRICT) S.sim.site = defaultSite(); setMode('city'); };
}
// What was commissioned in 2021-2025 (SIAT statistical reporting) against what the new homes need by the ShNQ norm
function builtNeed(d) {
  const B = d.built; if (!B || !B.apts) return null;
  const residents = B.apts * SETTINGS.occupancy * SETTINGS.perApt;
  return { B, residents, school: NORM.school[0] * residents / 1000, places: Math.round(1000 * (B.school_k || 0)) };
}
function builtBlock(d) {
  const x = builtNeed(d); if (!x) return '';
  const { B, residents, school, places } = x;
  const bad = B.apts >= 1000 && places < 0.25 * school;
  return `<div class="kv" style="margin-top:8px">
    <span>Новых квартир 2021–2025 <span class="est">· SIAT 4553</span></span><span>${fmtInt(B.apts)}</span>
    <span>В них жителей <span class="est">· ${SETTINGS.perApt} чел. × заселённость ${Math.round(100 * SETTINGS.occupancy)}%</span></span><span>≈ ${fmtInt(residents)}</span>
    <span>Нужно мест в школах по ШНК <span class="est">· от 165 на 1000</span></span><span>≥ ${fmtInt(school)}</span>
    <span>Введено мест в школах <span class="est">· SIAT 1907</span></span><span ${bad ? 'style="color:var(--accent-ink)"' : ''}>${fmtInt(places)}</span>
    <span>Введено поликлиник, посещений в смену</span><span>${fmtInt(B.clinic_visits)}</span>
    <span>Водопровод и газ, км</span><span>${fmt1(B.water_km)} / ${fmt1(B.gas_km)}</span>
  </div>${bad ? `<div class="built-alert"><b>${fmtInt(B.apts)} ${plural(B.apts, 'квартира', 'квартиры', 'квартир')} — и ${places ? 'всего ' + fmtInt(places) : 'ни одного'} ученического места.</b> Жильё сдают, а школы, поликлиники и сети отстают. ${D.meta.built ? `Ноль новых мест в школах за 5 лет — у ${D.meta.built.zero_school_districts.length} из ${D.districts.filter(x => x.built).length} районов.` : ''}</div>` : ''}
  <p class="src">Ввод в эксплуатацию по статистической отчётности (SIAT 4553, 1907, 1913, 1954, 1957). Школы, построенные вне отчётности (частные, ГЧП), сюда не входят.</p>`;
}
function simPrintBlock(d, r, V) {
  return `<h2 style="margin:2mm 0">Заключение: ${fmtInt(S.sim.apts)} квартир, ${S.sim.floors} этажей, сдача в ${S.sim.year}</h2>
    <p><b>${V[2]}.</b> ${r.conditions.length ? 'Условия: ' + esc(r.conditions.join('; ')) + '.' : ''}
    Новых жителей ≈ ${fmtInt(r.residents)}, школьников ≈ ${fmtInt(r.newSchool)}, детей 3–6 лет ≈ ${fmtInt(r.newKids)}.
    Загрузка школ района: ${Math.round(r.loadBefore)}% → ${Math.round(r.loadAfter)}% мест первой смены. Электросеть: +${fmt1(r.mw)} МВт (норматив).
    По ШНК 2.07.01-23 (прил. 5) на ${fmtInt(r.residents)} жителей нужно ${fmtInt(NORM.school[0] * r.residents / 1000)}–${fmtInt(NORM.school[1] * r.residents / 1000)} мест в школе и ${fmtInt(NORM.kg[0] * r.residents / 1000)}–${fmtInt(NORM.kg[1] * r.residents / 1000)} мест в детском саду.</p>
    ${S.walk && S.walk.crow ? `<p>Пешеходная доступность от участка (улицы и проходы OSM): школ в 15 минутах — ${S.walk.net.school[2]} (по прямой в 1,2 км — ${S.walk.crow.school}), детских садов — ${S.walk.net.kindergarten[2]} (по прямой — ${S.walk.crow.kindergarten}).</p>` : ''}`;
}
function placeSite() { if (!S.sim.site) return; drawDevelopment(map, S.sim.site, S.sim.apts, S.sim.floors); refreshWalk(); }
function clearDev() {
  clearDevelopment(map); S.walk = null;
  if (map.getLayer('walk-x')) map.removeLayer('walk-x');
  if (map.getSource('walk')) map.removeSource('walk');
}
// walking reach from the site over the street network of the city
async function refreshWalk() {
  const site = S.sim.site; if (!site) return;
  const [G] = await Promise.all([loadGraph(), tkLoad()]);
  if (S.sim.site !== site) return;
  const c = [site.lng, site.lat], s = nearestNode(G, c);
  if (s.i < 0 || s.d > 300) {
    S.walk = null; if (map.getLayer('walk-x')) map.setLayoutProperty('walk-x', 'visibility', 'none');
    if (S.mode === 'city' || S.mode === 'sim') render(); return;
  }
  const R = reach(G, s.i, 1200 - s.d);
  for (const u of R.seen) R.dist[u] += s.d;
  const quads = reachQuads(G, R);
  if (map.getSource('walk')) map.getSource('walk').setData(quads);
  else {
    map.addSource('walk', { type: 'geojson', data: quads });
    map.addLayer({ id: 'walk-x', type: 'fill-extrusion', source: 'walk', paint: {
      'fill-extrusion-color': ['match', ['get', 'band'], 0, BANDS[0].color, 1, BANDS[1].color, BANDS[2].color],
      'fill-extrusion-height': 2.6, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.95 } }, map.getLayer('dev-x') ? 'dev-x' : undefined);
  }
  map.setLayoutProperty('walk-x', 'visibility', S.city.exploded ? 'none' : 'visible');
  S.walk = { net: reachablePois(G, R, T.sites, c), crow: poisWithin(T.sites, c, 1200) };
  if (S.mode === 'city' || S.mode === 'sim') render();
  updateStoryCap();
}
function walkBlock() {
  const w = S.walk; if (!w || !w.crow) return '';
  const row = (k, label) => `<tr><td>${label}</td><td>${w.crow[k]}</td><td>${w.net[k][0]}</td><td>${w.net[k][1]}</td><td><b>${w.net[k][2]}</b></td></tr>`;
  return `<table class="walk-tbl"><thead><tr><th></th><th>по прямой<br>до 1,2 км</th><th>по улицам<br>5 мин</th><th><br>10 мин</th><th><br>15 мин</th></tr></thead>
    <tbody>${row('school', 'Школы')}${row('kindergarten', 'Детские сады')}${row('clinic', 'Клиники, больницы')}</tbody></table>
    <p class="src">Путь по улицам, тротуарам и дворовым проездам OSM, 80 м в минуту. Где в OSM нет проходов, оценка занижена. Объекты — OpenStreetMap, не официальный реестр.</p>`;
}
function defaultSite() {
  // densest built-up block of Yangihayot by building volume (OSM)
  return { lng: 69.2045, lat: 41.2165 };
}

/* ---------- 4. 3D city: the whole of Tashkent ---------- */
const TK_PREFIX = 'toshkent_shahri/';
// districts with hand-made plates (water and facility footprints) for the exploded view; elsewhere the cut is built from the tiles
const KIND_RU = { school: 'Школа', kindergarten: 'Детский сад', clinic: 'Клиника', hospital: 'Больница' };
const KIND_SHORT = { school: 'Школа', kindergarten: 'Сад', clinic: 'Клиника' };
const HEIGHT_SRC = { 'osm height': 'высота в OSM', 'osm levels': 'этажность в OSM', 'ghsl 100 m mean': 'GHSL, среднее по 100 м', 'default by type': 'по типу здания' };
const walkMin = m => (m == null || m < 0 ? t('sel.nostreet') : m >= 6000 ? t('sel.over75') : Math.max(1, Math.round(m / WALK_SPEED)) + ' ' + t('u.min'));
const pct1 = v => fmt1(100 * v) + '%';
const r100 = v => Math.round(v / 100) * 100;
const kindName = k => t('kind.' + k);
const siteName = s => s.n || `${kindName(s.sub)} · ${t('sel.noname')}`;
const rk = v => (v >= 1e4 ? nK(v) : nInt(v >= 1000 ? r100(v) : Math.round(v / 10) * 10));   // counts of a model are not exact to the person
const accessKind = () => (ACCESS[S.city.color] ? S.city.color : 'school');
const tkIds = () => D.districts.filter(d => d.id.startsWith(TK_PREFIX)).map(d => d.id);
const shortName = d => dShort(d);

function inRing(p, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function inGeom(p, g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some(poly => inRing(p, poly[0]) && !poly.slice(1).some(h => inRing(p, h)));
}
function districtAt(p) { const f = (S.city.dfc?.features || []).find(x => inGeom(p, x.geometry)); return f ? f.properties.geo_id : null; }
function geomBox(g) {
  let a = [180, 90, -180, -90];
  const walk = c => { if (typeof c[0] === 'number') a = [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])]; else c.forEach(walk); };
  walk(g.coordinates); return a;
}
// the 12 districts with the share of residents beyond 15 minutes on foot, by kind of facility
function tkDistricts() {
  if (S.city.dfc) return S.city.dfc;
  // outlines from OpenStreetMap (data/tk); the simplified country outlines are the fallback
  const src = T.outlines?.features?.length ? T.outlines.features : (D.poly?.features || []).filter(f => f.properties.geo_id.startsWith(TK_PREFIX));
  const feats = src.filter(f => D.byId[f.properties.geo_id]).map(f => {
    const m = T.meta.districts[f.properties.geo_id] || {}, p = { geo_id: f.properties.geo_id };
    for (const k of Object.keys(ACCESS)) p['far_' + k] = m[k] ? 1 - m[k][2] : null;
    p.far_m15 = m.m15 ? 1 - m.m15[4] : null;
    p.far = p.far_school;
    return { type: 'Feature', properties: p, geometry: f.geometry };
  });
  S.city.dfc = T.districts = { type: 'FeatureCollection', features: feats };
  return S.city.dfc;
}
// residents beyond 15 minutes: the share from the 90 m model applied to the census population of each district
function cityAgg(kind) {
  let far = 0, pop = 0;
  for (const id of tkIds()) { const m = T.meta.districts[id]; if (!m?.[kind]) continue; far += (1 - m[kind][2]) * D.byId[id].pop; pop += D.byId[id].pop; }
  return { far, pop, share: pop ? far / pop : 0 };
}
/* ---------- the Tashkent screen: topic -> place -> answer ---------- */
const TOPICS = [['g.walk', ['school', 'kindergarten', 'clinic', 'park', 'm15']], ['g.people', ['pop', 'flow']], ['g.sat', ['new', 'like']], ['g.env', ['heat']]];
const KINDS4 = ['school', 'kindergarten', 'clinic', 'park'];
const LG_KEY = { school: 'lg.s', kindergarten: 'lg.k', clinic: 'lg.c', park: 'lg.p' };
// how many kinds "everything nearby" counts: the ticked ones when two or three are ticked, otherwise all four
const multiKs = () => (S.city.kinds.length > 1 ? S.city.kinds : KINDS4);
const multiN = () => multiKs().length;
const topicName = (mode = S.city.color) => (mode === 'm15' && multiN() < 4 ? multiKs().map(q => t(LG_KEY[q])).join(' + ') : t('tp.' + mode));
const CELL_KEY = { school: 'ds', kindergarten: 'dk', clinic: 'dc', park: 'dp' };
const CELL_HA = 0.81;
const YEARS = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const signed1 = v => (v > 0.05 ? '+' : v < -0.05 ? '−' : '') + n1(Math.abs(v));
const yrClass = y => (y < NEW_STEPS[0] ? 0 : y < NEW_STEPS[1] ? 1 : y < NEW_STEPS[2] ? 2 : 3);
const wMedian = a => {
  if (!a.length) return null;
  a.sort((x, y) => x[0] - y[0]);
  let h = a.reduce((s, x) => s + x[1], 0) / 2;
  for (const x of a) { h -= x[1]; if (h <= 0) return x[0]; }
  return a[a.length - 1][0];
};
// census residents of a cell: its model residents times census / model of its district
function cellScale() {
  const c = T.cells; if (!c) return null;
  return (S.city.scale ||= c.districts.map(id => { const m = T.meta.districts[id], d = D.byId[id]; return m && d && m.pop_model ? d.pop / m.pop_model : 1; }));
}
// figures of a set of 90 m cells; `full` adds the walking figures, which only a drawn area needs (districts have them from the pipeline)
function cellStats(test, full) {
  const c = T.cells, k = cellScale(); if (!c) return null;
  const o = { n: 0, pop: 0, kids: 0, k36: 0, st: 0, m15: [0, 0, 0, 0, 0], p300: 0, far15k: 0, far30k: 0, hot: 0, an: 0, ca: 0, far: {}, std: {}, wd: {} };
  for (const q of KINDS4) { o.far[q] = 0; o.std[q] = 0; o.wd[q] = []; }
  for (let i = 0; i < c.pop.length; i++) {
    if (!c.pop[i] || !test(i)) continue;
    const di = c.di[i], d = D.byId[c.districts[di]], p = c.pop[i] * k[di], kd = p * (d?.share_7_17 || 0);
    o.n++; o.pop += p; o.kids += kd; o.k36 += p * (d?.share_3_6 || 0);
    if (c.an) { o.an += p * c.an[i] / 10; if (c.an[i] >= 20) o.hot += p; }
    if (c.ca) o.ca += c.ca[i];
    if (!full) continue;
    let have = 0;
    for (const q of KINDS4) {
      const v = c[CELL_KEY[q]] ? c[CELL_KEY[q]][i] : -1; if (v < 0) continue;
      o.std[q] += p; if (v > 1200) o.far[q] += p; else have++;
      o.wd[q].push([v, p]);
    }
    if (c.ds[i] >= 0) {
      o.st += p; o.m15[have] += p;
      if (c.dp && c.dp[i] >= 0 && c.dp[i] <= 300) o.p300 += p;
      if (c.ds[i] > 1200) o.far15k += kd;
      if (c.ds[i] > 2400) o.far30k += kd;
    }
  }
  return o;
}
// share of residents by how many of the kinds `ks` are within 15 minutes on foot: [none, one, ..., all of them]
function multiOf(sc, ks) {
  const c = T.cells, k = cellScale(); if (!c || !k) return null;
  const area = sc.kind === 'area', store = area ? (S.area.st.ms ||= {}) : (S.city.ms ||= {}), key = (sc.id || sc.kind) + '|' + ks.join();
  if (store[key] !== undefined) return store[key];
  const cols = ks.map(q => c[CELL_KEY[q]]), out = new Array(ks.length + 1).fill(0), test = area ? S.area.st.cellTest : null, di = sc.id ? c.districts.indexOf(sc.id) : -1;
  let st = 0;
  for (let i = 0; i < c.pop.length; i++) {
    if (!c.pop[i] || c.ds[i] < 0 || (di >= 0 && c.di[i] !== di) || (test && !test(i))) continue;
    const p = c.pop[i] * k[c.di[i]];
    let have = 0;
    for (const a of cols) if (a && a[i] >= 0 && a[i] <= 1200) have++;
    out[have] += p; st += p;
  }
  return (store[key] = st ? out.map(v => v / st) : null);
}
// the district value under the columns for "everything nearby": the pipeline's for all four kinds, the cells' for a narrower choice
function farMulti() {
  const ks = multiKs();
  for (const f of T.districts?.features || []) {
    const id = f.properties.geo_id, m = ks.length === 4 ? T.meta.districts[id]?.m15 : multiOf({ kind: 'district', id }, ks);
    f.properties.far_m15 = m ? 1 - m[m.length - 1] : null;
  }
}
function cellsOf(fid) {
  const c = T.cells; if (!c) return null;
  S.city.cs ||= {};
  return (S.city.cs[fid || 'city'] ||= cellStats(fid ? i => c.districts[c.di[i]] === fid : () => true));
}
const scopeOf = () => (S.area ? { kind: 'area' } : S.city.focus ? { kind: 'district', id: S.city.focus } : { kind: 'city' });
// One set of figures for the place named in the report. City and district: the figures of the pipeline (data/tk/city.json)
// on the census totals; heat and density come from the cells; a drawn area is summed from the cells (areaStats).
function scopeStats(sc) {
  if (sc.kind === 'area') return S.area.st;
  S.city.xs ||= {};
  const key = (sc.id || 'city') + (T.cells ? 1 : 0) + (T.aefMeta ? 1 : 0);
  if (S.city.xs[key]) return S.city.xs[key];
  const M = T.meta, ids = tkIds(), fid = sc.id || null, d = fid ? D.byId[fid] : null, m = fid ? M.districts[fid] : M.city;
  const sum = fn => ids.reduce((a, id) => a + (fn(D.byId[id], M.districts[id], id) || 0), 0);
  const pop = fid ? d.pop : sum(x => x.pop), cs = cellsOf(fid), F = M.flow, fd = fid ? F?.by_district?.[fid] : null;
  const A = T.aefMeta, an = A && (fid ? A.districts?.[fid] : A.city);
  const X = { kind: sc.kind, id: fid, pop, kids: fid ? d.school_age : sum(x => x.school_age), k36: fid ? d.kids_3_6 : sum(x => x.kids_3_6), far: {}, med: {}, n: {},
    m15: fid ? m.m15 : [0, 1, 2, 3, 4].map(k => sum((x, q) => q.m15[k] * x.pop) / pop), park300: m.park_300,
    density: cs && cs.n ? cs.pop / (cs.n * CELL_HA) : null,
    heat: cs && cs.pop && T.cells.an ? { hot: cs.hot / cs.pop, mean: cs.an / cs.pop, canopy: cs.ca / cs.n / 100 } : null,
    flow: F ? { kids: fd ? fd.kids : F.kids, far15: fd ? fd.far15 : F.kids - F.walk15, b30: fd ? fd.beyond30 : F.beyond30 } : null,
    fresh: an ? { ha: an.ha_new, share: an.share_new, farNew: an.far_new, farOld: an.far_old, byYear: an.by_year } : null };
  for (const q of KINDS4) {
    X.far[q] = fid ? 1 - m[q][2] : cityAgg(q).share; X.med[q] = m[q + '_median_min'];
    X.n[q] = q === 'park' ? (fid ? null : M.parks) : fid ? T.sites.filter(s => s.k === q && s.d === fid).length : M.facilities[q];
  }
  return (S.city.xs[key] = X);
}
// everything inside a drawn outline: residents of the 90 m cells, facilities of OpenStreetMap, land that changed after 2017
function areaStats(pts) {
  const ring = [...pts, pts[0]], o = pts[0], kx = 111320 * Math.cos(o[1] * Math.PI / 180), ky = 111320, c = T.cells;
  let a2 = 0, w = 180, e = -180, s = 90, n = -90;
  for (let i = 1; i < ring.length; i++) a2 += (ring[i - 1][0] - o[0]) * kx * (ring[i][1] - o[1]) * ky - (ring[i][0] - o[0]) * kx * (ring[i - 1][1] - o[1]) * ky;
  for (const p of pts) { w = Math.min(w, p[0]); e = Math.max(e, p[0]); s = Math.min(s, p[1]); n = Math.max(n, p[1]); }
  const inside = (x, y) => x >= w && x <= e && y >= s && y <= n && inRing([x, y], ring);
  const ha = Math.abs(a2) / 2e4, cs = (c && cellStats(i => inside(c.lon[i], c.lat[i]), true)) || { n: 0, pop: 0, kids: 0, k36: 0, st: 0, far: {}, std: {}, wd: {} };
  const X = { kind: 'area', ha, box: [w, s, e, n], pop: cs.pop, kids: cs.kids, k36: cs.k36, cells: cs.n, far: {}, med: {}, n: {},
    m15: cs.st ? cs.m15.map(v => v / cs.st) : null, park300: cs.st ? cs.p300 / cs.st : null,
    density: cs.n ? cs.pop / (cs.n * CELL_HA) : null,
    heat: cs.pop && c.an ? { hot: cs.hot / cs.pop, mean: cs.an / cs.pop, canopy: cs.ca / cs.n / 100 } : null,
    flow: { kids: cs.kids, far15: cs.far15k || 0, b30: cs.far30k || 0 }, fresh: null };
  if (c) X.cellTest = i => inside(c.lon[i], c.lat[i]);
  const first = g => (g.type === 'Polygon' ? g.coordinates[0][0] : g.coordinates[0][0][0]);
  for (const q of KINDS4) {
    X.far[q] = cs.std[q] ? cs.far[q] / cs.std[q] : null;
    const md = cs.wd[q] ? wMedian(cs.wd[q]) : null; X.med[q] = md == null ? null : md / WALK_SPEED;
    X.n[q] = q === 'park' ? (T.parks?.features || []).filter(f => { const p = first(f.geometry); return inside(p[0], p[1]); }).length : T.sites.filter(x => x.k === q && inside(x.lon, x.lat)).length;
  }
  const N = T.aefNew;
  if (N) {
    const by = {}; let cnt = 0, st = 0, far = 0;
    for (let i = 0; i < N.lon.length; i++) {
      if (!inside(N.lon[i], N.lat[i])) continue;
      cnt++; by[N.yr[i]] = (by[N.yr[i]] || 0) + CELL_HA;
      if (N.far[i] === 0 || N.far[i] === 1) { st++; far += N.far[i]; }
    }
    X.fresh = { ha: cnt * CELL_HA, share: ha ? Math.min(1, cnt * CELL_HA / ha) : 0, farNew: st >= 20 ? far / st : null, farOld: null, byYear: by, ofArea: true };
  }
  return X;
}
// one value per district for the topic, worst (or largest) first: the list in the report and the notes on the map
function topicRows(mode) {
  const ids = tkIds(), M = T.meta, A = T.aefMeta, L = S.city.like;
  const mk = fn => ids.map(id => ({ id, ...fn(D.byId[id], M.districts[id], id) }));
  let rows;
  if (ACCESS[mode]) rows = mk((x, q) => ({ v: 1 - q[mode][2], text: pct(1 - q[mode][2]), small: t('acc.row', { n: rk((1 - q[mode][2]) * x.pop) }) }));
  else if (mode === 'm15') {
    const ks = multiKs(), all = (q, id) => { const m = ks.length === 4 ? q.m15 : multiOf({ kind: 'district', id }, ks); return m ? m[m.length - 1] : 0; };
    return mk((x, q, id) => { const v = all(q, id); return { v, text: pct(v), small: t('acc.row', { n: rk(v * x.pop) }) }; }).sort((a, b) => a.v - b.v);
  }
  else if (mode === 'flow' && M.flow) rows = mk((x, q, id) => { const b = M.flow.by_district[id] || { kids: 1, far15: 0 }; return { v: b.far15, text: '≈ ' + rk(b.far15), small: t('flow.row', { p: pct(b.far15 / b.kids), n: nK(b.kids) }) }; });
  else if (mode === 'new' && A) rows = mk((x, q, id) => { const a = A.districts[id] || {}; return { v: a.ha_new || 0, text: `${nInt(a.ha_new || 0)} ${t('u.ha')}`, small: t('new.row', { p: pct(a.share_new || 0) }) }; });
  else if (mode === 'like' && L) rows = mk((x, q, id) => ({ v: L.by[id] || 0, text: '≈ ' + rk(L.by[id] || 0), small: t('like.row', { p: pct((L.by[id] || 0) / (L.pop || 1)) }) }));
  else if (mode === 'heat' && T.cells?.an) rows = mk((x, q, id) => { const c = cellsOf(id); return c && c.pop ? { v: c.an / c.pop, text: `${signed1(c.an / c.pop)} °C`, small: t('heat.row', { c: pct(c.ca / c.n / 100) }) } : { v: 0, text: '—', small: '' }; });
  else rows = mk(x => ({ v: x.pop, text: nK(x.pop), small: t('pop.row', { p: pct(x.share_7_17 || 0) }) }));
  return rows.sort((a, b) => b.v - a.v);
}
function yearBars(by) {
  const v = YEARS.map(y => by?.[y] || 0), mx = Math.max(...v, 1), cur = S.city.newYear || 2025;
  return `<div class="yrs" id="yrs"><div class="yt">${t('new.years')}<button type="button" id="yPlay">${t(S.city.playing ? 'new.stop' : 'new.play')}</button></div>
    <div class="bars">${YEARS.map((y, i) => `<div data-y="${y}" class="${y > cur ? 'off' : ''}" style="height:${Math.max(1.5, 80 * v[i] / mx)}%;background:${NEW_RAMP[yrClass(y)]}" title="${y}: ${nInt(v[i])} ${t('u.ha')}"><span>${nInt(v[i])}</span></div>`).join('')}</div>
    <div class="ax">${YEARS.map(y => `<span>${y}</span>`).join('')}</div><div class="now" id="yNow">${cur < 2025 ? t('new.upto', { y: cur }) : ''}</div></div>`;
}
function propBlock() {
  const ps = T.meta.school_sites || []; if (!ps.length) return '';
  const on = !!S.city.show.prop;
  return `<button class="r-toggle${on ? ' on' : ''}" id="cProp" type="button">${t('acc.prop')}<small>${t('acc.prop.n', { n: ps.length })}</small></button>`
    + (on ? `<ol class="rank" id="cPropList">${ps.map((p, i) => `<li tabindex="0" data-pi="${i}"><span class="nm">${esc(dShort(D.byId[p.district]))}<small>${t('acc.prop.row')}</small></span><span class="val">≈ ${nInt(r100(p.pop))}</span></li>`).join('')}</ol>` : '');
}
// the answer of the topic for the place: one big number, one line of words, up to four small figures
function topicBlock(mode, X, sc, C) {
  const tile = (num, lbl, cls = '') => `<div class="r-tile ${cls}"><b>${num}</b><span>${lbl}</span></div>`;
  const area = sc.kind === 'area', d = sc.id ? D.byId[sc.id] : null, cnt = v => (area ? '≈ ' + rk(v) : nK(v));
  let big = '—', lbl = '', tiles = [], extra = '', txt = false;
  if (ACCESS[mode]) {
    const far = X.far[mode];
    big = far == null ? '—' : pct(far); lbl = t('acc.big', { from: t('from.' + mode) });
    tiles = [tile(far == null ? '—' : '≈ ' + rk(far * X.pop), t('acc.t1'), 'hot'), tile(X.med[mode] == null ? '—' : `${n1(X.med[mode])} ${t('u.min')}`, t('acc.t2'))];
    if (X.n[mode] != null) tiles.push(tile(nInt(X.n[mode]), t('acc.n.' + mode)));
    if (mode === 'school' && d && d.shift2plus_pct != null) tiles.push(tile(`${n1(d.shift2plus_pct)}%`, t('acc.shift')));
    if (mode === 'school' && !area) extra = propBlock();
  } else if (mode === 'm15') {
    const ks = multiKs(), four = ks.length === 4, m = four ? X.m15 : multiOf(sc, ks), lack = ks.map(q => [q, X.far[q] ?? 0]).sort((a, b) => b[1] - a[1])[0];
    big = m ? pct(m[ks.length]) : '—'; lbl = four ? t('m15.big') : t('multi.big', { what: ks.map(q => t('tp.' + q).toLowerCase()).join(', ') });
    if (m) tiles = [four ? tile('≈ ' + rk((m[0] + m[1]) * X.pop), t('m15.t1'), 'hot') : tile('≈ ' + rk(m[0] * X.pop), t('multi.t1'), 'hot'), tile(pct(lack[1]), t('m15.t2', { what: t('tp.' + lack[0]).toLowerCase() }))];
    if (m && four) tiles.push(tile(X.park300 == null ? '—' : pct(X.park300), t('m15.t3')));
  } else if (mode === 'pop') {
    big = area ? '≈ ' + rk(X.pop) : nInt(X.pop); lbl = t(area ? 'pop.big.a' : 'pop.big');
    tiles = [tile(cnt(X.kids), t('pop.t1')), tile(cnt(X.k36), t('pop.t2')), tile(X.density ? nInt(X.density) : '…', t('pop.t3'))];
    if (d && d.growth_pct != null) tiles.push(tile(`${d.growth_pct > 0 ? '+' : ''}${n1(d.growth_pct)}%`, t('pop.t4'), d.growth_pct > 3 ? 'hot' : ''));
  } else if (mode === 'flow') {
    const f = X.flow; lbl = t('flow.big');
    if (f) {
      big = '≈ ' + rk(f.far15);
      tiles = [tile(cnt(f.kids), t('flow.t1')), tile('≈ ' + rk(f.b30), t('flow.t2'), 'hot')];
      if (sc.kind === 'city' && T.meta.flow) tiles.push(tile('≈ ' + nInt(r100(T.meta.flow.busiest)), t('flow.t3')));
      if (d) { const top = T.sites.filter(s => s.k === 'school' && s.d === sc.id).sort((a, b) => (b.kids || 0) - (a.kids || 0))[0]; if (top) tiles.push(tile('≈ ' + nInt(r100(top.kids || 0)), t('flow.t3d'))); }
    }
  } else if (mode === 'new') {
    const f = X.fresh; lbl = t('new.big'); big = '…';
    if (f) {
      big = `${nInt(f.ha)} ${t('u.ha')}`;
      tiles = [tile(pct(f.share), t(f.ofArea ? 'new.t1a' : 'new.t1'), 'hot'), tile(f.farNew == null ? '—' : pct(f.farNew), t('new.t2') + (f.farNew == null ? ' · ' + t('few') : ''))];
      if (f.farOld != null) tiles.push(tile(pct(f.farOld), t('new.t3')));
      extra = yearBars(f.byYear) + (sc.kind === 'city' && T.aefMeta?.census?.top4_same ? `<p class="r-note">${t('new.census')}</p>` : '');
    }
  } else if (mode === 'like') {
    const L = S.city.like;
    if (!L) { txt = true; big = t('like.none.big'); lbl = t('like.none.lbl'); }
    else {
      big = '≈ ' + rk(L.pop); lbl = t('like.big');
      tiles = [tile(L.far == null ? '—' : pct(L.far), t('like.t1', { c: pct(C.far.school) })), tile(pct(L.fresh), t('like.t2')), tile(`${nInt(L.n * CELL_HA)} ${t('u.ha')}`, t('like.t3'))];
      extra = `<button class="r-link" id="likeX" type="button">${t('like.reset')}</button>`;
    }
  } else if (mode === 'heat') {
    const h = X.heat; lbl = t('heat.big'); big = h ? pct(h.hot) : '…';
    if (h) tiles = [tile(pct(h.canopy), t('heat.t1')), tile(`${signed1(h.mean)} °C`, t('heat.t2'), h.mean > 0.5 ? 'hot' : '')];
    if (h && sc.kind === 'city') { const top = topicRows('heat')[0]; if (top) tiles.push(tile(esc(dShort(D.byId[top.id])), t('heat.t3'), 'sm')); }
  }
  return `<div class="r-topic"><div class="r-k"><i></i>${esc(topicName(mode))}</div><div class="r-big${txt ? ' txt' : ''}">${big}</div><div class="r-lbl">${lbl}</div>
    ${tiles.length ? `<div class="r-tiles${tiles.length % 2 === 0 ? ' two' : ''}">${tiles.join('')}</div>` : ''}${extra}</div>`;
}
function labelItems() {
  const note = Object.fromEntries(topicRows(S.city.color).map(r => [r.id, r.text]));
  return S.city.dfc.features.map(f => {
    const b = geomBox(f.geometry), d = D.byId[f.properties.geo_id];
    return { id: d.id, name: esc(dShort(d)), note: note[d.id] || '', at: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] };
  });
}
const relabel = () => { if (S.city.dfc && map.getSource('tk')) tkLabels(map, labelItems(), id => focusDistrict(id)); };
async function goCity(focus) { S.city.focus = focus || null; S.city.manual = true; try { await setMode('city', true); } finally { S.city.manual = false; } }
async function enterCity() {
  await tkLoad();
  if (!T.meta) { panel.innerHTML = `<div class="empty">${t('load.fail')}</div>`; return; }
  tkAddLayers(map, tkDistricts());
  if (!S.city.wired) wireCity();
  tkProposals(map, i => selectProposal(i));
  tkShow(map, true, S.city.show); bldLook();
  tkLabels(map, labelItems(), id => focusDistrict(id));
  map.setFilter('tk-d-focus', ['==', ['get', 'geo_id'], S.city.focus || '']);
  countryLayers(false);
  map.setPaintProperty('base', 'raster-opacity', 0.62);
  if (S.city.sat) tkSatellite(map, true, S.city.satT);
  tkAddCells(map).then(() => { if (S.mode === 'city') { relabel(); renderCity(); } });
  tkAef(); loadGraph();
  const cold = S.city.cold; S.city.cold = false;
  cityCamera(cold ? 0 : 2000);
  if (cold) requestAnimationFrame(() => requestAnimationFrame(() => { map.getCanvas().style.opacity = '1'; }));
  if (S.sim.site) placeSite();
}
function cityCamera(dur = 2000) {
  stopOrbit();
  if (S.sim.site) return map.flyTo({ center: [S.sim.site.lng, S.sim.site.lat], zoom: 14.15, pitch: 60, bearing: -28, duration: dur });
  if (S.city.focus) return fitDistrict(S.city.focus, dur);
  const b = T.meta.bounds;
  flyBox([[b[0], b[1]], [b[2], b[3]]], { top: 20, bottom: 90, left: 150, right: 10 }, { pitch: 50, bearing: -12, boost: 0.6, duration: dur });
}
// fitBounds under a pitched camera zooms out far more than needed: fit flat, come closer (the tilt shortens the view), then tilt
function flyBox(box, padding, o) {
  stopOrbit();
  const cam = map.cameraForBounds(box, { padding, bearing: o.bearing });
  map.flyTo({ center: cam.center, zoom: Math.max(o.minZoom ?? 0, Math.min(cam.zoom + (o.boost ?? 0.45), o.maxZoom ?? 22)), pitch: o.pitch, bearing: o.bearing, duration: o.duration });
}
function fitDistrict(id, dur = 1600) {
  const f = S.city.dfc.features.find(x => x.properties.geo_id === id); if (!f) return;
  const b = geomBox(f.geometry);
  flyBox([[b[0], b[1]], [b[2], b[3]]], { top: 60, bottom: 20, left: 120, right: 20 }, { pitch: 55, bearing: -20, minZoom: 13.05, maxZoom: 14.4, duration: dur });   // from zoom 13 the tiles hold every building
}
function leaveCity() {
  if (!map) return;
  if (S.city.exploded) { S.city.exploded = false; resetExplode(map, S.city.areas || []); }
  for (const a of S.city.areas || []) showCity(map, a, false);
  clearSel();
  if (S.city.like) clearLike();
  if (map.getSource('tk')) { tkHover(map, null); tkShow(map, false); }
  $('#tooltip').hidden = true; map.getCanvas().style.cursor = '';
  stopYears(false); if ($('#hint')) $('#hint').hidden = true;
  countryLayers(true);
  map.setPaintProperty('base', 'raster-opacity', BASE_PAINT['raster-opacity']);
  if (map.getLayer('d-x')) map.setLayoutProperty('d-x', 'visibility', S.is3d && S.mode === 'country' ? 'visible' : 'none');
}

/* pointer: what is under it, in the order facility, proposed site, building, district */
const CITY_HIT = ['tk-poi-x', 'tk-poi-c', 'tk-prop-x', 'tk-bld', 'tk-d-fill'];
function cityHit(point) {
  const layers = CITY_HIT.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  // from afar a building is a few pixels wide: if nothing lies exactly under the pointer, take what is within 5 px
  const at = pad => map.queryRenderedFeatures(pad ? [[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]] : [point.x, point.y], { layers });
  let fs = at(0);
  const pick = pre => fs.find(f => f.layer.id.startsWith(pre));
  const thing = () => pick('tk-poi') || pick('tk-prop') || pick('tk-bld');
  let f = thing();
  if (!f) { const d = pick('tk-d-fill'); fs = at(5); f = thing() || d || pick('tk-d-fill'); }
  return f || null;
}
function wireCity() {
  S.city.wired = true;
  for (const ev of ['mousedown', 'wheel', 'touchstart']) map.getCanvas().addEventListener(ev, stopOrbit, { passive: true });
  let raf = 0, last = null;
  // while the map is dragged or flies, nothing is looked up under the pointer: the lookups would take the frames of the move
  map.on('mousemove', e => { if (S.mode !== 'city' || map.isMoving()) return; last = e; raf ||= requestAnimationFrame(() => { raf = 0; cityHover(last); }); });
  map.on('movestart', () => { if (S.mode === 'city' && !$('#tooltip').hidden) cityHover(null); });
  map.getCanvas().addEventListener('mouseleave', () => { if (S.mode === 'city') cityHover(null); });
  map.on('zoomend', () => { if (S.mode === 'city') renderHint(); });
}
function cityHover(e) {
  const tip = $('#tooltip'), cv = map.getCanvas();
  if (S.mode !== 'city' || !e || S.city.exploded || S.city.placing || S.tool) { tkHover(map, null); tip.hidden = true; if (!S.city.placing && !S.tool) cv.style.cursor = ''; return; }
  const u = userHit(e.point);
  if (u) { tkHover(map, null); cv.style.cursor = 'pointer'; tip.innerHTML = userTip(u); tip.hidden = false; const r = map.getContainer().getBoundingClientRect(); tip.style.left = Math.min(e.point.x + 14, r.width - 300) + 'px'; tip.style.top = Math.min(e.point.y + 14, r.height - 90) + 'px'; return; }
  const f = cityHit(e.point), id = f?.layer.id || '', mode = S.city.color;
  tkHover(map, id === 'tk-bld' ? f.id : null);
  let html = '';
  if (mode === 'like') { if (f) html = `<b>${t('tp.like')}</b><span class="m">${t('tip.like')}</span>`; }
  else if (id.startsWith('tk-poi')) { const s = T.sites[f.properties.i]; html = `<b>${esc(siteName(s))}</b><span class="m">${kindName(s.sub)} · ${t('tip.zone')}</span>${mode === 'flow' && s.kids ? `<br>${t('tip.kids', { n: `<span class="v">${nInt(r100(s.kids))}</span>` })}` : ''}`; }
  else if (id === 'tk-prop-x') { const p = T.meta.school_sites[f.properties.n - 1]; html = `<b>${t('tip.prop')}</b><br><span class="v">≈ ${nInt(r100(p.pop))}</span> ${t('acc.prop.row')}`; }
  else if (id === 'tk-bld') {
    const p = f.properties, k = accessKind();
    const of = multiKs().map(q => ACCESS[q].prop), have = of.filter(q => p[q] != null && p[q] >= 0 && p[q] <= 1200).length;
    html = `<b>${t('tip.bld', { h: nInt(p.height_m) })}</b><span class="m">${t('tip.routes')}</span><br>` + (mode === 'm15' ? t('tip.in15', { n: `<span class="v">${have}</span>`, of: of.length }) : `${t('tp.' + k)}: <span class="v">${walkMin(p[ACCESS[k].prop])}</span>`);
  } else if (id === 'tk-d-fill' && map.getZoom() < 12.2) {
    const d = D.byId[f.properties.geo_id], row = topicRows(mode).find(r => r.id === d.id);
    html = `<b>${esc(dName(d))}</b><span class="m">${t('tip.res', { n: nInt(d.pop) })}</span>${row ? `<br>${esc(topicName(mode))}: <span class="v">${row.text}</span>` : ''}`;
  }
  cv.style.cursor = html ? 'pointer' : '';
  tip.hidden = !html; if (!html) return;
  tip.innerHTML = html;
  const r = $('#map').getBoundingClientRect();
  tip.style.left = Math.min(e.point.x + 14, r.width - 300) + 'px'; tip.style.top = Math.min(e.point.y + 14, r.height - 90) + 'px';
}
function cityClick(e) {
  if (S.city.color === 'like') return likeAt(e.lngLat);
  const f = cityHit(e.point), id = f?.layer.id || '';
  if (id.startsWith('tk-poi')) return selectSite(T.sites[f.properties.i]);
  if (id === 'tk-prop-x') return selectProposal(f.properties.n - 1);
  if (id === 'tk-bld') return selectBuilding(f, e.lngLat);
  if (id === 'tk-d-fill' && map.getZoom() < 12.2) return focusDistrict(f.properties.geo_id);
  clearSel(true);
}
function clearSel(rerender) {
  if (!S.city.sel) return;
  S.city.sel = null;
  if (W.obj) W.obj.clear();
  clearGain();
  if (map.getSource('tk')) { tkSelectBuilding(map, null); tkSet(map, 'tk-route'); tkSet(map, 'tk-catch'); tkSet(map, 'tk-mark'); }
  for (const m of S.city.pins) m.remove(); S.city.pins = [];
  if (rerender && S.mode === 'city') { renderCity(); renderLegend(); }
}
function pin(at, text, cls = '') {
  const el = document.createElement('div'); el.className = 'walk-pill ' + cls; el.textContent = text;
  return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -10] }).setLngLat(at).addTo(map);
}
// a building: routes to the nearest school, kindergarten and clinic along the street network
async function selectBuilding(f, ll) {
  clearSel();
  const c = [ll.lng, ll.lat], sel = S.city.sel = { type: 'b', id: f ? f.id : null, c, p: f ? { ...f.properties } : {}, district: districtAt(c) };
  tkSelectBuilding(map, sel.id); panel.scrollTop = 0; renderCity();
  const G = await loadGraph(); await tkCells();
  if (S.city.sel !== sel) return;
  sel.around = residentsAround(c, 300);
  const s = nearestNode(G, c);
  sel.routes = {};
  if (s.i >= 0 && s.d <= 300) {
    const R = reach(G, s.i, 2400);
    sel.routes = nearestByKind(G, R, T.sites, c, 2800);
    for (const b of Object.values(sel.routes)) { b.d += s.d; b.line.unshift(c); }
    const t0 = performance.now();
    const step = now => {
      if (S.city.sel !== sel) return;
      const k = Math.min(1, (now - t0) / 900);
      tkSet(map, 'tk-route', routeQuads(sel.routes, 1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    tkPosts(map, Object.values(sel.routes).map(b => ({ lon: b.site.lon, lat: b.site.lat, h: 120, half: 3.5 })));
    S.city.pins = Object.values(sel.routes).map(b => pin([b.site.lon, b.site.lat], `${kindName(b.site.k)} · ${walkMin(b.d)}`));
  }
  // come close enough to see the house, the three routes and where they end
  const ends = [c, ...Object.values(sel.routes).map(b => [b.site.lon, b.site.lat])];
  const box = [[Math.min(...ends.map(e => e[0])), Math.min(...ends.map(e => e[1]))], [Math.max(...ends.map(e => e[0])), Math.max(...ends.map(e => e[1]))]];
  // "in view" means clear of the title, the legend and the caption strip, not just inside the canvas
  const cv = map.getContainer().getBoundingClientRect();
  const seen = ends.every(e => { const q = map.project(e); return q.x > 230 && q.x < cv.width - 60 && q.y > 90 && q.y < cv.height - 150; });
  if (map.getZoom() < 14.2 || !seen) flyBox(box, { top: 90, bottom: 150, left: 210, right: 70 }, { pitch: 58, bearing: map.getBearing(), minZoom: 14, maxZoom: 16, boost: -0.3, duration: 1500 });
  renderCity(); renderLegend(); updateStoryCap();
}
// resolves when the camera has stopped and the tiles of the view are in (or after `max` ms)
function settled(max = 8000) {
  const t0 = performance.now();
  // only the city tiles matter here: sources of the country section that are not on screen never report as loaded
  const ok = () => { try { return map.isSourceLoaded('tk'); } catch (e) { return true; } };
  return new Promise(res => { const f = () => { if ((performance.now() - t0 > 400 && !map.isMoving() && ok()) || performance.now() - t0 > max) res(); else setTimeout(f, 120); }; f(); });
}
// the building under a point given in degrees (used by the guided demo)
async function selectAt(c) {
  await settled(12000);
  if (S.mode !== 'city') return;
  // the nearest building within 40 px of the point
  const p = map.project(c), mid = g => { const r = (g.type === 'Polygon' ? g.coordinates : g.coordinates[0])[0]; return r.reduce((a, q) => [a[0] + q[0] / r.length, a[1] + q[1] / r.length], [0, 0]); };
  let best = null, bd = Infinity;
  for (const f of map.queryRenderedFeatures([[p.x - 40, p.y - 40], [p.x + 40, p.y + 40]], { layers: ['tk-bld'] })) {
    const m = mid(f.geometry), q = map.project(m), d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = { f, m }; }
  }
  return selectBuilding(best ? best.f : null, best ? { lng: best.m[0], lat: best.m[1] } : { lng: c[0], lat: c[1] });
}
// a school, kindergarten or clinic: the streets within 5, 10 and 15 minutes of its entrance
async function selectSite(s) {
  clearSel();
  const sel = S.city.sel = { type: 's', s, district: s.d };
  tkPosts(map, [{ lon: s.lon, lat: s.lat, h: 130, half: 3.5 }]);
  panel.scrollTop = 0; renderCity();
  if (map.getZoom() < 13.9) map.flyTo({ center: [s.lon, s.lat], zoom: 14.1, pitch: 58, bearing: map.getBearing(), duration: 1500 });
  await drawCatch(sel, [s.lon, s.lat], 150);
}
async function selectProposal(i) {
  const p = T.meta.school_sites?.[i]; if (!p) return;
  clearSel();
  const sel = S.city.sel = { type: 'p', i, district: p.district };
  panel.scrollTop = 0; renderCity();
  stopOrbit(); map.flyTo({ center: [p.lon, p.lat], zoom: 14.1, pitch: 58, bearing: map.getBearing(), duration: 1600 });
  await drawCatch(sel, [p.lon, p.lat], 300);
}
// The 15-minute zone of a school runs out along the streets as a wave. For a school that is not there yet
// (a new one or one of the proposed places) the houses it brings within 15 minutes change colour as the wave reaches them.
const W = { obj: null };
function wave() {
  W.obj ||= waveLayer('tk-wave', () => S.mode === 'city' && !S.city.exploded);
  if (!map.getLayer('tk-wave')) map.addLayer(W.obj.layer, map.getLayer('tk-bld') ? 'tk-bld' : undefined);
  return W.obj;
}
function clearGain() {
  const g = S.city.nsState; if (!g) return;
  S.city.nsState = null;
  for (const id of g.b) map.removeFeatureState({ source: 'tk', sourceLayer: 'buildings', id }, 'ns');
  if (map.getSource('tk-cells')) for (const id of g.c) map.removeFeatureState({ source: 'tk-cells', id }, 'ns');
}
const still = (max = 3000) => new Promise(res => {
  if (!map.isMoving()) return setTimeout(res, 60);
  const tm = setTimeout(res, max);
  map.once('moveend', () => { clearTimeout(tm); setTimeout(res, 60); });
});
const boxAround = (c, m) => { const kx = 1 / (111320 * Math.cos(c[1] * Math.PI / 180)), ky = 1 / 111320; return [c[0] - m * kx, c[1] - m * ky, c[0] + m * kx, c[1] + m * ky]; };
// who a school at `c` would bring within 15 minutes: the 90 m cells by their street distance to it
function schoolGain(G, R, c) {
  const C = T.cells, k = cellScale(); if (!C || !k) return null;
  const [w, s, e, n] = boxAround(c, 1400), id = districtAt(c), di = id ? C.districts.indexOf(id) : -1, list = [];
  let zone = 0;
  for (let i = 0; i < C.pop.length; i++) {
    if (!C.pop[i] || C.ds[i] < 0 || C.lon[i] < w || C.lon[i] > e || C.lat[i] < s || C.lat[i] > n) continue;
    const nn = nearestNode(G, [C.lon[i], C.lat[i]]); if (nn.i < 0 || nn.d > 200) continue;
    const nd = R.dist[nn.i] + nn.d; if (!(nd <= 1200)) continue;
    const p = C.pop[i] * k[C.di[i]], far = C.ds[i] > 1200;
    zone += p;
    if (nd < C.ds[i]) list.push({ i, nd, p, gain: far, own: C.di[i] === di, kid: p * (D.byId[C.districts[C.di[i]]]?.share_7_17 || 0) });
  }
  list.sort((a, b) => a.nd - b.nd);
  const gained = list.filter(x => x.gain), sum = (a, f) => a.reduce((q, x) => q + f(x), 0);
  const g = sum(gained, x => x.p), dg = sum(gained.filter(x => x.own), x => x.p);
  return { list, gained: g, dGain: dg, kids: sum(gained, x => x.kid), zone, district: id };
}
// the street corners reached by the walk on a grid of 60 m cells: a house is joined to the nearest of them within 200 m
function reachedGrid(G, R) {
  const lat0 = G.ll[2 * R.seen[0] + 1] / 1e6, mx = 111320 * Math.cos(lat0 * Math.PI / 180), my = 111320, cs = 60, cx = cs / mx, cy = cs / my, grid = new Map();
  for (const u of R.seen) {
    const x = G.ll[2 * u] / 1e6, y = G.ll[2 * u + 1] / 1e6, key = Math.floor(x / cx) * 100003 + Math.floor(y / cy);
    let a = grid.get(key); if (!a) grid.set(key, a = []);
    a.push(x, y, R.dist[u]);
  }
  return p => {
    const gx = Math.floor(p[0] / cx), gy = Math.floor(p[1] / cy);
    let bd2 = 40000, best = Infinity;
    for (let r = 0; r <= 4; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.abs(i) !== r && Math.abs(j) !== r) continue;
        const a = grid.get((gx + i) * 100003 + gy + j); if (!a) continue;
        for (let k = 0; k < a.length; k += 3) { const dx = (a[k] - p[0]) * mx, dy = (a[k + 1] - p[1]) * my, d2 = dx * dx + dy * dy; if (d2 < bd2) { bd2 = d2; best = a[k + 2] + Math.sqrt(d2); } }
      }
      if (best < Infinity && bd2 <= (r * cs) * (r * cs)) break;   // nothing in a farther ring can be closer
    }
    return best;
  };
}
// the houses of the loaded tiles that a school at `c` brings closer: [metres, id]; `seen` keeps the ones already looked at
function bldGain(near, c, seen) {
  const out = [];
  tkBuildingsIn(map, boxAround(c, 1300), (id, lon, lat, ws) => {
    if (seen.has(id)) return; seen.add(id);
    const nd = near([lon, lat]);
    if (nd <= 1200 && !(ws != null && ws >= 0 && ws <= nd)) out.push([nd, id]);
  });
  return out;
}
async function drawCatch(sel, c, snap) {
  const G = await loadGraph(); if (S.city.sel !== sel) return;
  const gainOn = sel.type !== 's';
  if (gainOn) await tkCells();
  if (S.city.sel !== sel) return;
  const sn = nearestNode(G, c);
  if (sn.i < 0 || sn.d > snap) { if (sel.type === 'n') { sel.res = { far: true }; renderCity(); } return renderLegend(); }
  const off = Math.min(sn.d, 150), R = reach(G, sn.i, 1200 - off);
  for (const u of R.seen) R.dist[u] += off;
  const wv = wave(); wv.set(G, R, c);
  const g = gainOn ? schoolGain(G, R, c) : null;
  if (g && sel.type === 'n') { sel.res = { ...g, counting: true }; renderCity(); }
  await still(3200); if (S.city.sel !== sel) return;
  // while the wave runs only the counter follows it; the houses change colour in one go when it has spread:
  // every change of colour re-sends the colours of a whole tile to the graphics card, so it is done once, not every frame
  const cells = g ? g.list : [], st = S.city.nsState = { b: [], c: [] };
  let ci = 0, cum = 0;
  await wv.play(2400, 1200, r => {
    if (S.city.sel !== sel) return wv.stop();
    for (; ci < cells.length && cells[ci].nd <= r; ci++) if (cells[ci].gain) cum += cells[ci].p;
    const el = sel.type === 'n' && $('#nsGain'); if (el) el.textContent = '+' + nInt(r100(cum));
  });
  if (S.city.sel !== sel) return;
  if (g) {
    if (map.getSource('tk-cells')) for (const x of cells) { map.setFeatureState({ source: 'tk-cells', id: x.i }, { ns: x.nd }); st.c.push(x.i); }
    const near = reachedGrid(G, R), seen = new Set(), [w, s, e, n] = boxAround(c, 1300);
    const paint = () => { if (S.city.sel !== sel || S.city.nsState !== st) return; for (const [d, id] of bldGain(near, c, seen)) { map.setFeatureState({ source: 'tk', sourceLayer: 'buildings', id }, { ns: d }); st.b.push(id); } };
    paint();
    // houses of tiles that arrive later get their colour as their tile comes in
    let tm = 0;
    const lat = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t))) * 180 / Math.PI;
    const onTile = ev => {
      if (S.city.nsState !== st) return map.off('sourcedata', onTile);
      const id = ev.sourceId === 'tk' && ev.tile?.tileID?.canonical; if (!id || tm) return;
      const z2 = 2 ** id.z; if ((id.x + 1) / z2 * 360 - 180 < w || id.x / z2 * 360 - 180 > e || lat(id.y / z2) < s || lat((id.y + 1) / z2) > n) return;
      tm = setTimeout(() => { tm = 0; paint(); }, 400);
    };
    map.on('sourcedata', onTile); setTimeout(() => map.off('sourcedata', onTile), 30000);
  }
  if (sel.type === 'n') { sel.res.counting = false; renderCity(); }
  renderLegend();
}
// "new school": put a school anywhere and see whom it would bring within 15 minutes on foot
async function placeSchool(c) {
  stopStory(); stopOrbit();
  if (S.city.color !== 'school') await setCityColor('school');
  clearSel();
  const sel = S.city.sel = { type: 'n', c, district: districtAt(c) };
  tkPosts(map, [{ lon: c[0], lat: c[1], h: 150, half: 4, c: '#d9472b' }]);
  S.city.pins = [pin(c, t('ns.title'), 'plate')];
  panel.scrollTop = 0; renderCity(); renderLegend();
  // zoom 13.6 shows the whole zone and reads the zoom 13 tiles, which come in faster than the zoom 14 ones
  if (map.getZoom() < 13.4 || map.getPitch() < 40) map.flyTo({ center: c, zoom: 13.6, pitch: 56, bearing: map.getBearing(), duration: 1500 });
  await drawCatch(sel, c, 300);
}
function focusDistrict(id) {
  S.city.focus = id || null; if (id) S.sel = id;
  if (S.area || S.draw) { S.area = null; S.draw = null; drawTool(); }
  clearSel();
  map.setFilter('tk-d-focus', ['==', ['get', 'geo_id'], id || '']);
  cityCamera(1500); writeHash(); renderCity(); renderLegend(); panel.scrollTop = 0;
}
// set the topic without drawing anything (the guided tour sets it before it opens the city)
function cityTopic(mode, keep) {
  stopYears();
  // a walking topic names its kinds; "everything nearby" means all four unless the legend has just ticked a narrower set
  if (ACCESS[mode]) S.city.kinds = [mode];
  else if (mode === 'm15' && !(keep && S.city.kinds.length > 1)) S.city.kinds = [...KINDS4];
  tkKinds(null, S.city.kinds);
  if (S.city.like && mode !== 'like') clearLike();
  if (mode !== 'school' && S.city.show.prop) S.city.show.prop = false;
  S.city.color = mode;
}
// a tick in the legend: in a walking topic the topic becomes the ticked kinds, elsewhere only the markers change
async function toggleKind(q) {
  const walk = ACCESS[S.city.color] || S.city.color === 'm15', had = S.city.kinds.includes(q);
  const ks = KINDS4.filter(x => (x === q ? !had : S.city.kinds.includes(x)));
  if (walk && !ks.length) { renderLegend(); return flashHint(t('pick.one')); }
  S.city.kinds = ks;
  if (!walk) { tkKinds(map, ks); return renderLegend(); }
  stopStory();
  await setCityColor(ks.length === 1 ? ks[0] : 'm15', true);
}
async function setCityColor(mode, keep) {
  const hadProp = S.city.show.prop;
  cityTopic(mode, keep);
  if (mode === 'm15') { if (multiN() < 4) await tkCells(); farMulti(); }
  if (hadProp && !S.city.show.prop) { if (S.city.sel?.type === 'p') clearSel(); tkShow(map, true, S.city.show); }
  bldLook(); relabel(); renderChrome(); renderCity(); renderLegend();
  if (S.city.exploded) { tkShow(map, false); setPlate(map, 'cut', 'walk', cutWalk(S.city.center, plateMetric(), CUT_R)); if (S.city.cut) setPlateTexts(plateTexts(S.city.cut.st, S.city.cut.meta)); }
  if (mode === 'new') { await tkAef(); if (S.city.color !== 'new') return; tkNewYear(map, 2025); S.city.newYear = 2025; relabel(); renderCity(); }
  if (mode === 'like') { clearSel(true); await Promise.all([tkCells(), tkAefBin()]); if (S.city.color === 'like') renderCity(); }
}
// "similar places": the sample is the cell under the click, likeness is the cosine of the AlphaEarth embeddings
function clearLike() {
  S.city.like = null;
  if (S.city.likePin) { S.city.likePin.remove(); S.city.likePin = null; }
  if (map.getSource('tk-cells')) tkSimilar(map, null);
}
async function likeAt(ll) {
  await Promise.all([tkCells(), tkAefBin()]);
  if (S.city.color !== 'like') return;
  const r = tkSimilar(map, [ll.lng, ll.lat]); if (!r) return flashHint(t('like.miss'));
  if (S.city.likePin) S.city.likePin.remove();
  S.city.likePin = pin(r.at, t('like.sample'), 'plate');
  const c = T.cells, k = cellScale(), by = {}; let p = 0, st = 0, far = 0, nw = 0;
  for (const i of r.top) {
    const q = c.pop[i] * k[c.di[i]], id = c.districts[c.di[i]];
    p += q; by[id] = (by[id] || 0) + q;
    if (c.ds[i] >= 0) { st += q; if (c.ds[i] > BANDS[2].m) far += q; }
    if (c.ch && c.ch[i] >= 25) nw++;
  }
  S.city.like = { ...r, n: r.top.length, pop: p, far: st ? far / st : null, fresh: nw / (r.top.length || 1), by };
  relabel(); renderCity(); renderLegend(); panel.scrollTop = 0;
}

/* ---------- words on the page: header, topic list, map bar, the line that says what to click ---------- */
function applyI18n() {
  document.documentElement.lang = lang();
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('#langs button').forEach(b => b.classList.toggle('on', b.dataset.lang === lang()));
}
function renderRail() {
  const el = $('#rail'); if (!el) return;
  el.innerHTML = `<h4>${t('rail.title')}</h4>` + TOPICS.map(([g, ks]) => `<div class="g">${t(g)}</div>` + ks.map(k => `<button type="button" data-tp="${k}" class="${k === S.city.color && !(k === 'm15' && multiN() < 4) ? 'on' : ''}"><i style="background:${TOPIC_COLOR[k]}"></i>${t('tp.' + k)}</button>`).join('')).join('');
  el.querySelectorAll('[data-tp]').forEach(b => b.onclick = () => { stopStory(); topicPop(false); setCityColor(b.dataset.tp); });
}
function topicPop(show = $('#rail').hidden) {
  const el = $('#rail'), b = $('#btnTopic'); if (!el || !b) return;
  el.hidden = !show; b.setAttribute('aria-expanded', show);
}
// small line icons of the map buttons
const ICON = {
  ns: '<path d="M8 2.8v10.4M2.8 8h10.4"/>',
  area: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke-dasharray="2.6 2.1"/>',
  x3d: '<path d="M8 1.8 14 4.9 8 8 2 4.9Z"/><path d="M2 8.1 8 11.2l6-3.1"/><path d="M2 11.1 8 14.2l6-3.1"/>',
  orbit: '<path d="M13.4 8.2a5.4 5.4 0 1 1-1.7-4.1"/><path d="M13.6 2.2v2.9h-2.9"/>',
  home: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  more: '<circle cx="3.2" cy="8" r="1.05" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.05" fill="currentColor" stroke="none"/><circle cx="12.8" cy="8" r="1.05" fill="currentColor" stroke="none"/>',
  chev: '<path d="M4 6.2 8 10l4-3.8"/>',
};
const ico = k => `<svg class="ic" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const TOPIC_COLOR = { school: POI_COLORS.school, kindergarten: POI_COLORS.kindergarten, clinic: POI_COLORS.clinic, park: '#6f8a47', m15: '#8f2f17', pop: '#2a4a73', flow: '#d9472b', new: '#c24b2c', like: '#8f2f17', heat: '#c24b2c' };
let hintTimer = 0;
function renderHint(text) {
  const el = $('#hint'); if (!el) return;
  let k = '';
  if (S.mode !== 'city' || !T.meta || !$('#story').hidden) k = '';
  else if (S.tool === 'area') k = 'hint.area';
  else if (S.tool === 'measure') k = 'hint.measure';
  else if (S.tool === 'school') k = 'hint.ns';
  else if (S.city.placing) k = 'hint.place';
  else if (S.city.building) k = 'hint.building';
  else if (S.city.exploded) k = 'hint.exploded';
  else if (S.city.sel || S.area || S.sim.site) k = '';
  else if (S.city.color === 'like') k = S.city.like ? '' : 'hint.like';
  else k = map.getZoom() < 12.2 ? 'hint.city' : 'hint.district';
  const s = text || (k ? t(k) : '');
  el.hidden = !s; el.textContent = s;
}
function flashHint(text) { renderHint(text); clearTimeout(hintTimer); hintTimer = setTimeout(() => renderHint(), 2600); }
function renderChrome() {
  applyI18n();
  const city = S.mode === 'city', a = $('#btnArea'), drawing = S.tool === 'area';
  const lbl = (k, text) => `${ico(k)}<span>${esc(text)}</span>`;
  $('#btnHome').innerHTML = lbl('home', t(city ? 'bar.city' : 'hd.tab.country'));
  $('#btnMore').innerHTML = ico('more'); $('#btnMore').title = t('bar.more.tip'); $('#btnMore').setAttribute('aria-label', t('bar.more'));
  a.innerHTML = lbl('area', drawing ? t(S.draw && S.draw.pts.length >= 3 ? 'bar.done' : 'bar.cancel') : t('bar.area'));
  a.title = t('bar.area.tip'); a.setAttribute('aria-pressed', drawing);
  const x = $('#btnX3d'), o = $('#btnOrbit'), tp = $('#btnTopic');
  const nb = $('#btnNew'); nb.innerHTML = lbl('ns', t('bar.ns')); nb.title = t('bar.ns.tip'); nb.setAttribute('aria-pressed', S.tool === 'school');
  x.innerHTML = lbl('x3d', t(S.city.exploded ? 'bar.x3d.off' : 'bar.x3d')); x.title = t('bar.x3d.tip'); x.setAttribute('aria-pressed', !!S.city.exploded);
  o.innerHTML = lbl('orbit', t('bar.orbit')); o.title = t('bar.orbit.tip'); o.setAttribute('aria-pressed', !!S.city.orbiting);
  tp.innerHTML = `<i style="background:${TOPIC_COLOR[S.city.color] || '#1d1d1b'}"></i><small>${t('bar.topic')}</small><b>${esc(topicName())}</b>${ico('chev')}`; tp.title = t('bar.topic.tip');
  $('#storyPrev').setAttribute('aria-label', t('st.prev')); $('#storyClose').setAttribute('aria-label', t('act.close'));
  if (city && T.meta) { renderRail(); renderHint(); }
}
function switchLang(l) {
  if (l === lang()) return;
  setLang(l);
  S.city.xs = null;
  renderChrome();
  if (S.mode === 'city' && T.meta) { relabel(); if (S.city.likePin) S.city.likePin.getElement().textContent = t('like.sample'); }
  try { Object.assign(map._locale, { 'ScaleControl.Meters': t('u.m'), 'ScaleControl.Kilometers': t('u.km') }); map.fire('move'); } catch { /* the scale bar keeps its old unit */ }
  const sel = S.city.sel;
  if (sel?.type === 'b' && sel.routes) { for (const m of S.city.pins) m.remove(); S.city.pins = Object.values(sel.routes).map(b => pin([b.site.lon, b.site.lat], `${kindName(b.site.k)} · ${walkMin(b.d)}`)); }
  if (!$('#morePop').hidden) morePop(true);
  if (DASH.mod) DASH.mod.setDashLang(l);
  render(); renderLegend();
  if (storyI >= 0) { steps = storySteps(); storyLabels(); updateStoryCap(); }
}
// the rarely needed things live behind one button
function morePop(show = $('#morePop').hidden) {
  const el = $('#morePop'); if (!el) return;
  el.hidden = !show; $('#btnMore').setAttribute('aria-pressed', show);
  if (!show) return;
  { const r = $('#btnMore').getBoundingClientRect(), c = $('.map-card').getBoundingClientRect(); el.style.left = Math.max(14, Math.round(r.right - c.left - 268)) + 'px'; }
  const mi = (id, key, on, cls = '') => `<button type="button" class="mi${on ? ' on' : ''} ${cls}" id="${id}">${t(key)}</button>`;
  const LY = [['bld', '#f7f5f0'], ['roads', '#8d99a6'], ['green', '#6f8a47'], ['water', '#93b1cd'], ['poi', POI_COLORS.school], ['cells', ACCESS_RAMP[2]]];
  el.innerHTML = mi('mUpload', 'more.upload', !!S.city.user) + mi('mRuler', 'more.ruler', S.tool === 'measure')
    + mi('mSite', 'more.site', S.city.placing, 'gov-only')
    + mi('mSat', 'more.sat', S.city.sat)
    + (S.city.sat ? `<div class="sat"><span>${S2_YEARS[0]}</span><input type="range" id="mSatT" min="0" max="100" value="${Math.round(100 * S.city.satT)}" aria-label="${t('more.sat')}"><span>${S2_YEARS[1]}</span></div>` : '')
    + `<h4>${t('more.layers')}</h4><div class="layers-list">${LY.map(([k, col]) => `<label><input type="checkbox" data-cl="${k}" ${S.city.show[k] !== false ? 'checked' : ''}><i style="background:${col};border:1px solid #cfc9bc"></i>${t('ly.' + k)}</label>`).join('')}</div>`;
  const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
  on('#mRuler', () => { morePop(false); setTool(S.tool === 'measure' ? null : 'measure'); });
  on('#mUpload', () => { morePop(false); $('#fileUp').click(); });
  on('#mSite', () => { morePop(false); setTool(null, true); clearDraw(); S.city.placing = true; map.getCanvas().style.cursor = 'crosshair'; renderCity(); });
  on('#mSat', () => { S.city.sat = !S.city.sat; tkSatellite(map, S.city.sat, S.city.satT); if (!S.city.sat) tkShow(map, true, S.city.show); bldLook(); morePop(true); });
  const sl = $('#mSatT'); if (sl) sl.oninput = () => { S.city.satT = sl.value / 100; tkSatellite(map, true, S.city.satT); };
  el.querySelectorAll('[data-cl]').forEach(cb => cb.onchange = () => {
    S.city.show[cb.dataset.cl] = cb.checked;
    if (S.city.exploded) for (const a of S.city.areas || []) showCity(map, a, true, S.city.show); else tkShow(map, true, S.city.show);
  });
}

/* ---------- drawing on the map: the outline of an area (the main tool) and a ruler ---------- */
const distM = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] + b[1]) * Math.PI / 360), a[1] - b[1]) * 111320;
function toolLayers() {
  if (map.getSource('tool')) return;
  map.addSource('tool', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'tool-fill', type: 'fill', source: 'tool', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#1d1d1b', 'fill-opacity': 0.1 } });
  map.addLayer({ id: 'tool-line', type: 'line', source: 'tool', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#1d1d1b', 'line-width': 2.4, 'line-dasharray': [2, 1.4] } });
  map.addLayer({ id: 'tool-pt', type: 'circle', source: 'tool', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': ['case', ['boolean', ['get', 'first'], false], 6.5, 4], 'circle-color': '#ffffff', 'circle-stroke-color': '#1d1d1b', 'circle-stroke-width': 1.8 } });
}
function setTool(tl, quiet) {
  if (!map || (!tl && !S.tool)) return;
  S.tool = tl || null;
  if (tl) { stopOrbit(); stopYears(); clearSel(); S.city.placing = false; S.area = null; S.draw = { kind: tl, pts: [] }; toolLayers(); morePop(false); }
  else if (S.draw && !S.draw.done && (S.draw.kind === 'area' || S.draw.pts.length < 2)) S.draw = null;   // an outline left unfinished is dropped
  map.doubleClickZoom[tl ? 'disable' : 'enable']();
  map.getCanvas().style.cursor = tl ? 'crosshair' : '';
  drawTool(); renderChrome();
  if (!quiet && S.mode === 'city') { renderCity(); renderLegend(); panel.scrollTop = 0; }
}
function clearDraw() { S.draw = null; S.area = null; drawTool(); }
function drawTool() {
  const src = map && map.getSource('tool'); if (!src) return;
  const d = S.draw, f = [], feat = (type, coordinates, properties = {}) => f.push({ type: 'Feature', properties, geometry: { type, coordinates } });
  if (d) {
    if (!d.done) d.pts.forEach((p, i) => feat('Point', p, { first: i === 0 && d.kind === 'area' }));
    if (d.kind === 'area' && d.pts.length >= 3) feat('Polygon', [[...d.pts, d.pts[0]]]);
    else if (d.pts.length >= 2) feat('LineString', d.pts);
  }
  src.setData({ type: 'FeatureCollection', features: f });
}
function toolClick(e) {
  const d = S.draw; if (!d) return;
  if (d.kind === 'school') { setTool(null, true); return placeSchool([e.lngLat.lng, e.lngLat.lat]); }
  if (d.kind === 'area' && d.pts.length >= 3) { const a = map.project(d.pts[0]); if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 12) return finishArea(); }
  d.pts.push([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]);
  drawTool(); renderChrome(); renderCity();
}
// the outline is closed: count everything inside it and show the report
async function finishArea() {
  const d = S.draw; if (!d || d.kind !== 'area' || d.done) return;
  const pts = [];
  for (const p of d.pts) {   // a double click leaves two points on the same spot
    const a = pts[pts.length - 1];
    if (a) { const u = map.project(a), v = map.project(p); if (Math.hypot(u.x - v.x, u.y - v.y) < 6) continue; }
    pts.push(p);
  }
  d.pts = pts;
  if (pts.length < 3) { drawTool(); renderChrome(); renderCity(); return flashHint(t('area.need')); }
  d.done = true;
  await Promise.all([tkCells(), tkAef()]);
  if (S.draw !== d) return;
  S.area = { pts, st: areaStats(pts) };
  setTool(null, true);
  const b = S.area.st.box;
  flyBox([[b[0], b[1]], [b[2], b[3]]], { top: 70, bottom: 70, left: 230, right: 40 }, { pitch: 46, bearing: map.getBearing(), minZoom: 11.4, maxZoom: 15.2, boost: 0.1, duration: 1100 });
  renderCity(); renderLegend(); panel.scrollTop = 0;
}
function areaGeoJSON() {
  const a = S.area; if (!a) return '';
  const X = a.st, r = v => (v == null ? null : Math.round(v * 1000) / 1000);
  return JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {
    area_ha: r(X.ha), residents_model: Math.round(X.pop), children_7_17: Math.round(X.kids), children_3_6: Math.round(X.k36),
    schools: X.n.school, kindergartens: X.n.kindergarten, clinics: X.n.clinic,
    share_beyond_15min_school: r(X.far.school), share_beyond_15min_kindergarten: r(X.far.kindergarten), share_beyond_15min_clinic: r(X.far.clinic), share_beyond_15min_park: r(X.far.park),
    share_all_four_within_15min: X.m15 ? r(X.m15[4]) : null, changed_since_2017_ha: X.fresh ? r(X.fresh.ha) : null,
    summer_surface_vs_city_median_c: X.heat ? r(X.heat.mean) : null, canopy_share: X.heat ? r(X.heat.canopy) : null,
    source: 'ShaharPulse: census 2026, OpenStreetMap (ODbL), AlphaEarth Foundations (CC BY 4.0)' },
    geometry: { type: 'Polygon', coordinates: [[...a.pts, a.pts[0]]] } }] });
}
function downloadArea() {
  const s = areaGeoJSON(); if (!s) return;
  const u = URL.createObjectURL(new Blob([s], { type: 'application/geo+json' })), el = document.createElement('a');
  el.href = u; el.download = 'shaharpulse_area.geojson'; document.body.appendChild(el); el.click(); el.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1500);
}
// the report as it stands in the panel goes to paper with a picture of the map
function buildPrint() {
  const img = mapShot();
  const today = new Date().toLocaleDateString(lang() === 'en' ? 'en-GB' : 'ru-RU');
  document.body.classList.remove('printing-board');
  const el = $('#printArea');
  el.innerHTML = `<div class="meta">ShaharPulse · ${today} · ${t('src.line')}</div>${img ? `<img class="snap" src="${img}" alt="">` : ''}${panel.innerHTML}`;
  el.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
  el.querySelectorAll('details').forEach(x => { x.open = true; });
}
function printReport() { buildPrint(); setTimeout(() => window.print(), 80); }

/* ---------- cards of what is selected on the map ---------- */
const cardHead = (title, id, label) => `<div class="h"><b>${title}</b><button type="button" id="${id}">${label || t('act.close')}</button></div>`;
/* ---------- the user's own file on the map ---------- */
const USER_COLOR = '#6b4fa0';   // not a colour of the facilities or of the ramps
const USER_LAYERS = ['user-pg', 'user-ln', 'user-pt'];
async function loadUserFile(file) {
  try { const r = await readGeoFile(file); if (S.mode !== 'city') await setMode('city'); showUser(r); }
  catch (err) { flashHint(t('up.err.' + (err.code || 'format'))); }
}
function showUser(r) {
  S.city.user = { fc: r.fc, name: r.name || t('up.title'), n: r.n ?? r.fc.features.length, kinds: r.kinds || null, bbox: r.bbox || null };
  if (!map.getSource('user')) {
    map.addSource('user', { type: 'geojson', data: r.fc });
    map.addLayer({ id: 'user-pg', type: 'fill', source: 'user', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': USER_COLOR, 'fill-opacity': 0.28, 'fill-outline-color': USER_COLOR } });
    map.addLayer({ id: 'user-ln', type: 'line', source: 'user', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': USER_COLOR, 'line-width': 2.2 } });
    map.addLayer({ id: 'user-pt', type: 'circle', source: 'user', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': USER_COLOR, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3.5, 15, 7], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.4 } });
  } else map.getSource('user').setData(r.fc);
  for (const id of USER_LAYERS) map.setLayoutProperty(id, 'visibility', 'visible');
  const b = S.city.user.bbox;
  if (b && b[2] - b[0] < 3 && b[3] - b[1] < 3) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 110, bottom: 130, left: 240, right: 70 }, maxZoom: 14.5, pitch: map.getPitch(), duration: 1400 });
  renderCity(); renderLegend(); panel.scrollTop = 0;
}
function clearUser() {
  S.city.user = null; clearUploaded();
  if (map.getSource('user')) for (const id of USER_LAYERS) map.setLayoutProperty(id, 'visibility', 'none');
  renderCity();
}
function userHit(point) {
  if (!S.city.user || !map.getLayer('user-pt')) return null;
  return map.queryRenderedFeatures([[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]], { layers: USER_LAYERS })[0] || null;
}
function userTip(f) {
  const p = f.properties || {}, keys = Object.keys(p), nameKey = keys.find(k => /^(name|nom|nomi|название|title)$/i.test(k));
  const rows = keys.filter(k => k !== nameKey).slice(0, 4).map(k => `<br><span class="m">${esc(k)}:</span> ${esc(String(p[k]))}`).join('');
  return `<b>${esc(nameKey ? String(p[nameKey]) : S.city.user.name)}</b>${rows}`;
}
function userCard() {
  const u = S.city.user; if (!u) return '';
  const k = u.kinds;
  return `<div class="r-card">${cardHead(`${t('up.title')} · ${esc(u.name)}`, 'upX', t('up.remove'))}<div class="kv">
    <span>${t('up.n', { n: nInt(u.n) })}</span><span>${k ? t('up.kinds', { p: nInt(k.point), l: nInt(k.line), g: nInt(k.polygon) }) : ''}</span></div>
    <div class="m">${t('up.note')}</div><button class="r-link" id="upDash" type="button">${t('up.dash')} →</button></div>`;
}

/* ---------- the analytics section ---------- */
const DASH = { mod: null, mounting: null };
async function openDash() {
  stopStory(); stopOrbit(); setTool(null, true); morePop(false); topicPop(false); cityHover(null);
  const el = $('#dash');
  el.hidden = false; document.body.classList.add('dash-on');
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.mode === 'dash'));
  S.dash = true; writeHash();
  if (!DASH.mod) {
    DASH.mounting ||= import('./dash.js').then(async mod => { await mod.mountDash(el, { lang: lang() }); DASH.mod = mod; });
    await DASH.mounting;
  }
  if (S.dash) DASH.mod.showDash();
}
function closeDash() {
  if (!S.dash) return;
  S.dash = false;
  $('#dash').hidden = true; document.body.classList.remove('dash-on');
  if (DASH.mod) DASH.mod.hideDash();
  const tab = S.mode === 'city' || S.mode === 'country' ? S.mode : S.back;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.mode === tab));
  writeHash();
}
function rulerCard() {
  const d = S.draw; if (!d || d.kind !== 'measure') return '';
  let m = 0; for (let i = 1; i < d.pts.length; i++) m += distM(d.pts[i - 1], d.pts[i]);
  return `<div class="r-card">${cardHead(t('ruler'), 'drawX', t('act.clear'))}<div class="kv">
    <span>${t('ruler.line')}</span><span>${m ? (m >= 1000 ? `${n1(m / 1000)} ${t('u.km')}` : `${nInt(Math.round(m / 10) * 10)} ${t('u.m')}`) : '—'}</span>
    <span>${t('ruler.walk')}</span><span>${m ? `≈ ${Math.max(1, Math.round(m / WALK_SPEED))} ${t('u.min')}` : '—'}</span></div></div>`;
}
function walkTable() {
  const w = S.walk, row = (k, key) => `<tr><td>${t(key)}</td><td>${w.crow[k]}</td><td>${w.net[k][0]}</td><td>${w.net[k][1]}</td><td><b>${w.net[k][2]}</b></td></tr>`;
  return `<table class="walk-tbl"><thead><tr><th></th><th>${t('site.crow')}</th><th>${t('site.net')}<br>5 ${t('u.min')}</th><th><br>10 ${t('u.min')}</th><th><br>15 ${t('u.min')}</th></tr></thead>
    <tbody>${row('school', 'lg.schools')}${row('kindergarten', 'lg.kgs')}${row('clinic', 'lg.clinics')}</tbody></table>`;
}
function siteCard() {
  if (!S.sim.site) return '';
  const w = S.walk;
  return `<div class="r-card">${cardHead(t('site.title', { a: nInt(S.sim.apts), f: S.sim.floors }), 'cSiteOff', t('site.remove'))}
    ${w && w.crow ? `<div class="bigline">${t('site.big', { a: `<b>${w.crow.school}</b>`, b: `<b>${w.net.school[2]}</b>` })}</div>${walkTable()}` : `<div class="m">${t('site.wait')}</div>`}
    <button class="r-link gov-only" id="cSim" type="button">${t('site.load')} →</button></div>`;
}
function selCard() {
  const s = S.city.sel; if (!s) return '';
  const sw = c => `<i class="sw" style="background:${c}"></i>`;
  if (s.type === 'b') {
    const p = s.p, r = s.routes;
    const row = k => { const b = r && r[k]; return `<span>${sw(POI_COLORS[k])}${t('kind.' + k)}${b && b.site.n ? ': ' + esc(b.site.n) : ''}</span><span>${!r ? '…' : b ? `${walkMin(b.d)} · ${nInt(b.d)} ${t('u.m')}` : t('sel.beyond30')}</span>`; };
    const meta = p.height_m != null && s.around != null ? t('sel.meta', { h: nInt(p.height_m), f: Math.max(1, Math.round(p.height_m / 3.2)), p: nInt(Math.round(s.around / 10) * 10) }) : '';
    return `<div class="r-card">${cardHead(t(s.id == null ? 'sel.point' : 'sel.building'), 'selX')}<div class="kv">
      ${row('school')}${row('kindergarten')}${row('clinic')}
      ${p.wp != null && p.wp >= 0 ? `<span>${sw('#6f8a47')}${t('kind.park')}</span><span>${walkMin(p.wp)} · ${nInt(p.wp)} ${t('u.m')}</span>` : ''}
    </div>${meta ? `<div class="m">${meta}</div>` : ''}<button class="r-link gov-only" id="selSite" type="button">${t('sel.site')} →</button></div>`;
  }
  if (s.type === 's') {
    const x = s.s;
    return `<div class="r-card">${cardHead(esc(siteName(x)), 'selX')}<div class="kv">
      <span>${sw(POI_COLORS[x.k])}${kindName(x.sub)} · ${t('s.nearest')}</span><span>≈ ${nInt(r100(x.pn || 0))} ${t('u.ppl')}</span>
      <span>${t('s.in15')}</span><span>≈ ${nInt(r100(x.p15 || 0))} ${t('u.ppl')}</span>
      ${x.k === 'school' && x.kids ? `<span>${t('s.kids')}</span><span>≈ ${nInt(r100(x.kids))}</span>` : ''}
    </div><div class="m">${t('s.zone')}</div></div>`;
  }
  if (s.type === 'n') {
    const g = s.res, row = (a, b) => `<span>${a}</span><span>${b}</span>`;
    const again = `<button class="r-link" id="nsAgain" type="button">${t('ns.again')} →</button>`;
    if (!g) return `<div class="r-card">${cardHead(t('ns.title'), 'selX')}<div class="m">…</div></div>`;
    if (g.far) return `<div class="r-card">${cardHead(t('ns.title'), 'selX')}<div class="m">${t('ns.far')}</div>${again}</div>`;
    // the shares are the ones of the report (pipeline figures), lowered by the residents the school brings within 15 minutes
    const sh = (name, sc, gain) => { const X = scopeStats(sc), v = X.far.school; return v == null ? '' : row(esc(t('ns.share', { p: name })), `${pct(v)} → <b>${pct(Math.max(0, v - gain / X.pop))}</b>`); };
    return `<div class="r-card ns-card">${cardHead(t('ns.title'), 'selX')}
      <div class="bigline"><b id="nsGain">+${g.counting ? 0 : nInt(r100(g.gained))}</b> ${t('ns.gain')}</div>
      <div class="kv">${row(t('ns.kids'), '≈ ' + nInt(r100(g.kids)))}${row(t('ns.zone'), '≈ ' + nInt(r100(g.zone)) + ' ' + t('u.ppl'))}
      ${g.district ? sh(dShort(D.byId[g.district]), { kind: 'district', id: g.district }, g.dGain) : ''}${sh(t('hd.tab.city'), { kind: 'city' }, g.gained)}</div>
      ${!g.counting && g.gained < 50 ? `<div class="m">${t('ns.none')}</div>` : ''}<div class="m">${t('ns.note')}</div>${again}</div>`;
  }
  const p = T.meta.school_sites[s.i];
  return `<div class="r-card">${cardHead(t('p.title', { n: s.i + 1 }), 'selX')}
    <div class="bigline"><b>≈ ${nInt(r100(p.pop))}</b> ${t('u.ppl')} ${t('p.gain')}</div><div class="m">${t('p.note')}</div></div>`;
}

/* ---------- the report in the panel ---------- */
function verdict(X, C) {
  const worse = [], better = [];
  const cmp = (name, a, b, thr, up) => { if (a == null || b == null) return; const dl = (a - b) * (up ? 1 : -1); if (dl > thr) better.push(name); else if (dl < -thr) worse.push(name); };
  for (const q of KINDS4) cmp(t('tp.' + q), X.far[q] == null ? null : 1 - X.far[q], 1 - C.far[q], 0.05, true);
  if (X.heat && C.heat) { cmp(t('tp.heat'), X.heat.mean, C.heat.mean, 0.5, false); cmp(t('area.green'), X.heat.canopy, C.heat.canopy, 0.03, true); }
  if (!worse.length && !better.length) return `<div class="r-verdict">${t('area.same')}</div>`;
  return `<div class="r-verdict">${worse.length ? `<div class="bad"><b>${t('area.worse')}</b>${worse.join(' · ')}</div>` : ''}${better.length ? `<div><b>${t('area.better')}</b>${better.join(' · ')}</div>` : ''}</div>`;
}
function insideBlock(X) {
  const tile = (num, lbl) => `<div class="r-tile"><b>${num}</b><span>${lbl}</span></div>`;
  return `<div class="r-sec"><h3>${t('area.inside')}</h3><div class="r-tiles flat">
    ${tile('≈ ' + rk(X.kids), t('area.kids'))}${tile(X.density ? nInt(X.density) : '—', t('area.density'))}${tile(X.n.school && X.kids >= 50 ? '≈ ' + rk(X.kids / X.n.school) : '—', t('area.perSchool'))}
    ${tile(nInt(X.n.school), t('area.school'))}${tile(nInt(X.n.kindergarten), t('area.kg'))}${tile(nInt(X.n.clinic), t('area.clinic'))}
    ${tile(X.fresh ? `${nInt(X.fresh.ha)} ${t('u.ha')}` : '—', t('new.area'))}${tile(X.heat ? `${signed1(X.heat.mean)} °C` : '—', t('area.heat'))}${tile(X.heat ? pct(X.heat.canopy) : '—', t('area.canopy'))}
  </div></div>`;
}
function howBlock(mode, sc) {
  const pc = T.aefMeta?.city?.per_cell_model || [17, 73], reg = tkIds().reduce((n, id) => n + (D.byId[id].schools || 0), 0);
  const vars = { a: nInt(pc[0]), b: nInt(pc[1]), osm: nInt(T.meta.facilities.school), reg: nInt(reg) };
  return `<details class="r-how"><summary>${t('r.how')}</summary>${sc.kind === 'area' ? `<p>${t('how.area')}</p>` : ''}<p>${t(ACCESS[mode] ? 'how.acc' : 'how.' + mode, vars)}</p><p class="src">${t('src.line')}</p></details>`;
}
function renderCity() {
  if (!T.meta) { panel.innerHTML = `<div class="empty">${t('load.city')}</div>`; return; }
  renderRail(); renderHint();
  const mode = S.city.color, fid = S.city.focus, sc = scopeOf(), d = fid ? D.byId[fid] : null;
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  if (S.tool === 'area') {   // while the outline is being drawn the panel says only how to finish
    panel.innerHTML = `<div class="r-crumbs"></div><h1 class="r-title">${t('bar.area')}</h1><p class="r-meta">${t('hint.area')}</p>
      <div class="r-acts"><button class="btn ink" id="aDone" type="button" ${S.draw.pts.length >= 3 ? '' : 'disabled'}>${t('bar.done')}</button><button class="btn sec-btn" id="aCancel" type="button">${t('bar.cancel')}</button></div>`;
    on('#aDone', () => finishArea()); on('#aCancel', () => setTool(null));
    return;
  }
  const X = scopeStats(sc), C = scopeStats({ kind: 'city' }), area = sc.kind === 'area', empty = area && X.pop < 1;
  const back = area ? (d ? dName(d) : t('hd.tab.city')) : d ? t('hd.tab.city') : '';
  const title = area ? t(S.area.auto ? 'r.area.sq' : 'r.area') : d ? dName(d) : t('hd.tab.city');
  const meta = area ? t('r.meta.area', { ha: n1(X.ha), pop: rk(X.pop) }) : t(d ? 'r.meta.district' : 'r.meta.city', { pop: nInt(X.pop) });
  const ovRows = [...KINDS4.map(q => [q, X.far[q] == null ? null : 1 - X.far[q], 1 - C.far[q]]), ['m15', X.m15 ? X.m15[4] : null, C.m15[4]]];
  const ov = `<div class="r-sec"><h3>${t('r.ov')}<small>${t(sc.kind === 'city' ? 'r.ov.note1' : 'r.ov.note')}</small></h3>${ovRows.map(([q, v, cv]) => `<button type="button" class="ov-row${(mode === 'm15' && multiN() < 4 ? S.city.kinds.includes(q) : q === mode) ? ' on' : ''}" data-tp="${q}">
      <span class="ov-n">${t(q === 'm15' ? 'r.ov.all' : 'tp.' + q)}</span><span class="ov-bar"><i style="width:${v == null ? 0 : 100 * v}%"></i>${sc.kind === 'city' ? '' : `<u style="left:${100 * cv}%"></u>`}</span><span class="ov-v">${v == null ? '—' : pct(v)}</span></button>`).join('')}
      ${sc.kind === 'city' ? '' : verdict(X, C)}</div>`;
  const rows = area ? [] : topicRows(mode), vs = rows.map(r => r.v), lo = Math.min(0, ...vs), hi = Math.max(...vs, 0) || 1;
  const list = area ? '' : `<div class="r-sec"><h3>${t('r.list')}<small>${t('r.list.tip')}</small></h3><ol class="rank" id="cDist">${rows.map(r => `<li tabindex="0" data-fid="${r.id}" class="${r.id === fid ? 'cur' : ''}"><span class="nm">${esc(dName(D.byId[r.id]))}<small>${r.small || ''}</small></span><span class="val">${r.text}</span>
      <span class="bar-mini"><i style="width:${Math.max(3, 100 * (r.v - lo) / ((hi - lo) || 1))}%"></i></span></li>`).join('')}</ol></div>`;
  panel.innerHTML = `<div class="r-crumbs">${back ? `<button type="button" id="cAll">← ${esc(back)}</button>` : ''}</div>
    <h1 class="r-title">${esc(title)}</h1><p class="r-meta">${meta}</p>
    ${userCard()}${rulerCard()}${selCard()}${siteCard()}
    ${empty ? `<div class="empty" style="margin-top:16px">${t('area.empty')}</div>` : topicBlock(mode, X, sc, C) + ov}
    ${area ? insideBlock(X) : list}
    ${howBlock(mode, sc)}
    <div class="r-acts"><button class="btn sec-btn" id="aPrint" type="button">${t('act.print')}</button>${area ? `<button class="btn sec-btn" id="aGeo" type="button">${t('act.geojson')}</button><button class="btn sec-btn" id="aRedo" type="button">${t('act.redraw')}</button><button class="btn sec-btn" id="aClear" type="button">${t('act.clear')}</button>` : ''}</div>
    ${d && !area ? `<button class="r-link" id="cPass" type="button">${t('r.passport')} →</button>` : ''}`;
  panel.querySelectorAll('[data-tp]').forEach(b => b.onclick = () => setCityColor(b.dataset.tp));
  panel.querySelectorAll('[data-fid]').forEach(li => { li.onclick = () => focusDistrict(li.dataset.fid); li.onkeydown = e => { if (e.key === 'Enter') focusDistrict(li.dataset.fid); }; });
  panel.querySelectorAll('[data-pi]').forEach(li => { li.onclick = () => selectProposal(+li.dataset.pi); li.onkeydown = e => { if (e.key === 'Enter') selectProposal(+li.dataset.pi); }; });
  panel.querySelectorAll('#yrs .bars div').forEach(b => b.onclick = () => { stopYears(false); showYear(+b.dataset.y); });
  on('#cAll', () => { if (S.area) { clearDraw(); cityCamera(1200); renderCity(); renderLegend(); } else focusDistrict(null); });
  on('#selX', () => clearSel(true));
  on('#nsAgain', () => setTool('school'));
  on('#upX', () => clearUser());
  on('#upDash', () => openDash());
  on('#drawX', () => { setTool(null, true); clearDraw(); renderCity(); });
  on('#selSite', () => { const c = S.city.sel.c; S.sim.site = { lng: c[0], lat: c[1] }; const id = districtAt(c); if (id) S.sel = id; clearSel(); placeSite(); renderCity(); renderLegend(); });
  on('#cSiteOff', () => { S.sim.site = null; clearDev(); renderCity(); renderLegend(); });
  on('#cSim', () => setMode('sim'));
  on('#cProp', () => { S.city.show.prop = !S.city.show.prop; if (!S.city.show.prop && S.city.sel?.type === 'p') clearSel(); tkShow(map, true, S.city.show); renderCity(); renderLegend(); });
  on('#cPass', () => { S.sel = fid; setMode('passport'); });
  on('#likeX', () => { clearLike(); relabel(); renderCity(); renderLegend(); });
  on('#yPlay', playYears);
  on('#aPrint', printReport); on('#aGeo', downloadArea);
  on('#aRedo', () => setTool('area'));
  on('#aClear', () => { clearDraw(); renderCity(); renderLegend(); });
}
// new development year by year: the map and the bars show the land whose change began in that year or earlier
let yearTimer = 0;
function showYear(y) {
  S.city.newYear = y; tkNewYear(map, y);
  document.querySelectorAll('#yrs .bars div').forEach(b => b.classList.toggle('off', +b.dataset.y > y));
  const now = $('#yNow'); if (now) now.textContent = y < 2025 ? t('new.upto', { y }) : '';
  const b = $('#yPlay'); if (b) b.textContent = t(S.city.playing ? 'new.stop' : 'new.play');
}
function stopYears(reset = true) {
  if (yearTimer) clearInterval(yearTimer);
  yearTimer = 0; S.city.playing = false;
  if (reset && map && T.aefNew && S.city.newYear && S.city.newYear !== 2025) showYear(2025);
  else { const b = $('#yPlay'); if (b) b.textContent = t('new.play'); }
}
function playYears() {
  if (S.city.playing) return stopYears();
  let y = 2017; S.city.playing = true;
  const step = () => { y++; if (y >= 2025) { clearInterval(yearTimer); yearTimer = 0; S.city.playing = false; } showYear(Math.min(y, 2025)); };
  step(); yearTimer = setInterval(step, 950);
}
// The squares of new development and the satellite image lie on the ground under the buildings: while either is on, the buildings turn see-through.
function bldLook() {
  if (!map.getLayer('tk-bld')) return;
  tkSetMode(map, S.city.color);
  map.setPaintProperty('tk-bld', 'fill-extrusion-opacity', S.city.sat ? 0.32 : S.city.color === 'new' ? 0.45 : 1);
}
// Pull a 1 km square apart into six plates. The square is cut from the tiles and the cells, so it works anywhere in the city;
// the report on the right and the lines beside the plates give the figures of the same square.
const plateMetric = () => CELL_KEY[S.city.color] || 'ds';
function plateTexts(st, meta) {
  const kind = CELL_KEY[S.city.color] ? S.city.color : 'school', far = st.far[kind];
  return {
    bld: [t('pl.bld'), t('pl.bld.s', { n: nInt(meta.bld) })],
    roads: [t('pl.roads'), t('pl.roads.s', { km: n1(meta.road_km), s: st.n.school, k: st.n.kindergarten, c: st.n.clinic })],
    pop: [t('pl.pop'), t('pl.pop.s', { n: nInt(Math.round(st.pop / 100) * 100) })],
    walk: [t('pl.walk.' + kind), far == null ? '' : t('pl.walk.s', { p: pct(far) })],
    green: [t('pl.green'), st.heat ? t('pl.green.s', { p: pct(st.heat.canopy) }) : ''],
    sat: [t('pl.sat'), t('pl.sat.s')],
  };
}
// The buildings and streets of the square are read from the vector tiles on screen, so the tiles have to be there first:
// wait until the number of buildings found in the square has stopped growing.
async function tilesFor(c, max = 8000) {
  const t0 = performance.now(); let last = -1, same = 0;
  while (performance.now() - t0 < max) {
    await new Promise(r => setTimeout(r, 300));
    if (map.isMoving()) { same = 0; continue; }
    const n = cutCount(map, c);
    same = n === last ? same + 1 : 0; last = n;
    if (same >= 1 && map.isSourceLoaded('tk')) return;
  }
}
async function setExploded(on) {
  if (on === S.city.exploded || S.city.building) return;
  const c = explodeCenter();
  if (on) {
    clearSel(); stopOrbit(); stopYears();
    S.city.building = true; $('#btnX3d').setAttribute('aria-busy', 'true'); renderHint();
    // look straight down at the square first: only a few tiles are needed then, and they hold every building
    map.easeTo({ center: [c.lng, c.lat], zoom: Math.max(map.getZoom(), 14.4), pitch: 0, duration: 800 });
    await Promise.all([settled(12000), tkCells(), tkAef()]);
    await tilesFor(c);
    S.city.building = false; $('#btnX3d').removeAttribute('aria-busy');
    if (S.mode !== 'city' || S.city.exploded) return;
    const files = buildCut(map, c, { metric: plateMetric(), R: CUT_R });      // the same square as the report on the right
    setCityFiles(map, 'cut', files);
    const pts = cutSquare(c), st = areaStats(pts);
    S.city.cut = { st, meta: files.meta };
    if (!S.area) S.area = { pts, st, auto: true };      // the report on the right is the report of this square
    setPlateTexts(plateTexts(st, files.meta));
    S.city.exploded = true; S.city.areas = ['cut'];
    tkHover(map, null); $('#tooltip').hidden = true;
    tkShow(map, false); drawTool();
    showCity(map, 'cut', true, S.city.show);
    for (const id of ['walk-x', 'tool-fill', 'tool-line', 'tool-pt']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
    toggleExplode(map, ['cut'], true, c, () => { if (S.city.exploded) sway(); });
  } else {
    S.city.exploded = false; stopOrbit();
    if (S.area?.auto) S.area = null;
    toggleExplode(map, S.city.areas || [], false, c, () => { if (!S.city.exploded) afterCollapse(); });
  }
}
function afterCollapse() {
  for (const a of S.city.areas || []) showCity(map, a, false);
  if (S.mode !== 'city') return;
  tkShow(map, true, S.city.show);
  if (S.city.sat) tkSatellite(map, true, S.city.satT);
  for (const id of ['walk-x', 'tool-fill', 'tool-line', 'tool-pt']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  bldLook(); renderChrome();
}
function collapseNow() {
  if (!S.city.exploded) return;
  S.city.exploded = false; stopOrbit(); if (S.area?.auto) S.area = null;
  resetExplode(map, S.city.areas || []); afterCollapse();
}
function explodeCenter() {
  if (S.city.exploded && S.city.center) return S.city.center;
  const sel = S.city.sel;
  const ab = S.area && !S.area.auto ? S.area.st.box : null;
  const c = S.sim.site ? S.sim.site : sel?.type === 'b' ? { lng: sel.c[0], lat: sel.c[1] } : sel?.type === 's' ? { lng: sel.s.lon, lat: sel.s.lat }
    : ab ? { lng: (ab[0] + ab[2]) / 2, lat: (ab[1] + ab[3]) / 2 } : map.getCenter();
  S.city.center = { lng: c.lng, lat: c.lat };
  return S.city.center;
}
// one slow turn around the centre of the view; any other camera move, a drag or a second press stops it
let orbitRun = 0;
function orbitChip() { const b = $('#btnOrbit'); if (b) b.setAttribute('aria-pressed', !!S.city.orbiting); }
function stopOrbit() { orbitRun++; if (S.city.orbiting) { S.city.orbiting = false; orbitChip(); } }
function orbit() {
  const id = ++orbitRun, start = map.getBearing(), t0 = performance.now(), dur = 32000;
  S.city.orbiting = true; orbitChip();
  const step = now => {
    if (id !== orbitRun || S.mode !== 'city') return;
    const k = (now - t0) / dur;
    if (k >= 1) { S.city.orbiting = false; orbitChip(); return; }
    map.setBearing(start + 360 * k); requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function sway() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const id = ++orbitRun, start = map.getBearing(), t0 = performance.now();
  const step = now => {
    if (id !== orbitRun || S.mode !== 'city' || !S.city.exploded) return;
    map.setBearing(start + 14 * Math.sin((now - t0) / 1000 * 2 * Math.PI / 20)); requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- analysis board: six small maps of the same frame ---------- */
const BOARD = [
  { l: 'school', t: 'Школы: учатся во второй смене' },
  { l: 'kinder', t: 'Детские сады: нехватка мест к 2030' },
  { l: 'health', t: 'Поликлиники: жителей на одну' },
  { l: 'gas', t: 'Газ: жильё без сетевого газа' },
  { l: 'growth', t: 'Рост населения в год' },
  { l: 'census_gap', t: 'Перепись против учёта Минздрава' },
];
const BOARD_AGRO = [
  { l: 'agro_cattle', t: 'Скот: голов КРС на 100 жителей' },
  { l: 'agro_hh_share', t: 'Скот у семей: доля хозяйств населения' },
  { l: 'agro_sheep', t: 'Овцы и козы на 100 жителей' },
  { l: 'agro_sown', t: 'Посевы: соток на жителя' },
  { l: 'agro_hh_land', t: 'Огороды: соток на сельского жителя' },
  { l: 'agro_orchard', t: 'Сады и виноградники: соток на жителя' },
];
let boardPaths = null;
function projectPaths() {
  const lat0 = 41.3 * Math.PI / 180, k = Math.cos(lat0), W = 360;
  const [[x0, y0], [x1, y1]] = UZ_BOUNDS, sx = W / ((x1 - x0) * k), H = (y1 - y0) * sx;
  const P = ([lon, lat]) => `${((lon - x0) * k * sx).toFixed(1)},${((y1 - lat) * sx).toFixed(1)}`;
  const ring = r => 'M' + r.map(P).join('L') + 'Z';
  const poly = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(p => p.map(ring).join('')).join('');
  return { paths: (D.poly?.features || []).map(f => ({ id: f.properties.geo_id, d: poly(f.geometry) })), regs: (D.reg?.features || []).map(f => poly(f.geometry)), W, H: Math.round(H) };
}
function boardFact(L) {
  const rows = D.districts.filter(d => L.get(d) != null).sort((a, b) => L.get(b) - L.get(a));
  return (L.more ? 'Больше всего: ' : 'Хуже всего: ') + rows.slice(0, 3).map(d => `${esc(d.name_ru)} <b>${esc(L.fmt(L.get(d)).replace(/\.$/, ''))}</b>`).join(', ') + '.';
}
function openBoard() {
  boardPaths ||= projectPaths();
  const { paths, regs, W, H } = boardPaths, n = D.meta.national, agro = S.board === 'agro', ag = D.meta.agro;
  const cells = (agro ? BOARD_AGRO : BOARD).map((b, i) => {
    const L = LAYERS[b.l], vals = D.districts.map(L.get).filter(v => v != null), br = quantileBreaks(vals);
    const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(b.t)}">
      ${paths.map(p => { const d = D.byId[p.id], v = d ? L.get(d) : null; return `<path d="${p.d}" fill="${colorFor(v, br, L.ramp)}" stroke="#fff" stroke-width=".35"><title>${esc(d?.name_ru)}: ${v == null ? 'нет данных' : esc(L.fmt(v))}</title></path>`; }).join('')}
      ${regs.map(r => `<path d="${r}" fill="none" stroke="#1d1d1b" stroke-width=".6" stroke-opacity=".6"/>`).join('')}</svg>`;
    return `<div class="bcell"><div class="bt"><span class="no">${i + 1}</span><h3>${esc(b.t)}</h3></div>
      <div class="fact">${boardFact(L)}</div>${svg}
      <div class="bl"><span>до ${esc(L.fmt(br[0]))}</span><span class="ramp">${(L.ramp || RAMP).map(c => `<i style="background:${c}"></i>`).join('')}</span><span>от ${esc(L.fmt(br[br.length - 1]))}</span></div></div>`;
  }).join('');
  const el = $('#board');
  el.innerHTML = `<div class="board-head"><div>
      <div class="kicker">ShaharPulse · аналитический лист · ${agro ? 'сельхозперепись 2026' : 'перепись 2026'}</div>
      <h1>${agro ? 'Узбекистан: земля и скот по районам' : 'Узбекистан: где районам не хватает школ, садов, поликлиник и газа'}</h1>
      <div class="meta">${agro ? `${D.meta.n} районов и городов · ${fmt1(100 * ag.hh_stock_share.cattle)}% скота и ${fmt1(100 * ag.hh_crop_share.potatoes)}% картофеля — у семей · ${fmtK(ag.sown_ha)} га посевов · ${fmtK(ag.stock.cattle)} голов КРС`
        : `${D.meta.n} районов и городов · ${fmt1(100 * n.shift2plus / n.students)}% школьников во второй смене · ≈ ${fmtK(n.no_gas_people)} человек без сетевого газа · ${fmtK(n.pop)} жителей по переписи`}</div></div>
      <div class="acts"><button class="btn sec-btn" id="bdSwap">${agro ? 'Лист 1: инфраструктура' : 'Лист 2: сельское хозяйство'}</button><button class="btn" id="bdPrint">Печать / PDF</button><button class="btn sec-btn" id="bdClose">Закрыть</button></div></div>
    <div class="board-grid">${cells}</div>
    <div class="board-foot"><span>Шесть групп с равным числом районов; чем темнее, тем ${agro ? 'больше' : 'хуже'}.</span><span>${agro ? 'Сельхозперепись 2026, таблицы Q1.2–Q4.7 · жители — перепись населения 2026' : 'Перепись 2026 · data.egov.uz (школы, Минздрав) · SIAT (население, газ)'}</span><span>Границы: geoBoundaries / OCHA ROCCA (CC BY 3.0 IGO) + © OpenStreetMap (ODbL)</span></div>`;
  el.hidden = false; el.scrollTop = 0;
  $('#bdClose').onclick = () => { el.hidden = true; };
  $('#bdSwap').onclick = () => { S.board = agro ? 'soc' : 'agro'; openBoard(); };
  $('#bdPrint').onclick = () => { document.body.classList.add('printing-board'); setTimeout(() => { window.print(); document.body.classList.remove('printing-board'); }, 60); };
}

/* ---------- guided demo ---------- */
function storySteps() {
  const n = D.meta.national, y = D.byId[CITY_DISTRICT], k = D.byId[RURAL_DISTRICT], ag = D.meta.agro;
  const serg = D.byId['toshkent_shahri/sirgali_tuman'];
  const simR = simulate(y, { apts: 1500, floors: 16, year: 2028, schoolSeats: 0, kgSeats: 0 });
  const dropSite = () => { if (S.sim.site) { S.sim.site = null; clearDev(); } };
  const st = [
    { go: () => { S.layer = 'school'; recolor(); set3d(false); setMode('country', true); },
      cap: `Теперь вся страна, тот же вопрос по 208 районам. Во второй смене учатся <b>${fmtK(n.shift2plus)}</b> школьников, ${fmt1(100 * n.shift2plus / n.students)}% от всех. В несколько смен работают ${fmtInt(n.schools_multishift)} из ${fmtInt(n.schools)} школ. Карта по реестру школ data.egov.uz.` },
    { go: () => { S.layer = 'index'; recolor(); setMode('country', true); setTimeout(() => set3d(true), 500); },
      cap: 'Индекс срочности от 0 до 100: смены в школах, места в садах, поликлиники, газ и рост населения. Высота района на карте равна индексу. Веса настраиваются в панели справа.' },
    { go: () => { set3d(false); S.layer = 'census_gap'; recolor(); setMode('country', true); },
      cap: `Перепись против учёта. В Сергели по переписи живёт на <b>${fmt1(serg.census_vs_moh_pct)}%</b> больше людей, чем в знаменателе реестра Минздрава. Сеть поликлиник планируют по учтённому населению.` },
    { go: () => { S.sel = CITY_DISTRICT; S.layer = 'index'; recolor(); setMode('passport', true); setTimeout(() => document.querySelector('#panel .built-alert')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 900); },
      cap: y.built && y.built.apts
        ? `Янгихаёт, 2021–2025: введено <b>${fmtInt(y.built.apts)} ${plural(y.built.apts, 'квартира', 'квартиры', 'квартир')}</b> и <b>${fmtInt(1000 * (y.built.school_k || 0))}</b> ученических мест (SIAT). Загрузка школ ${Math.round(y.school_load)}%, к 2030 году ${Math.round(y.school_load_2030)}%. Паспорт района выгружается в PDF.`
        : `Янгихаёт: загрузка школ ${Math.round(y.school_load)}%, к 2030 году ${Math.round(y.school_load_2030)}%. Население растёт на ${fmt1(y.growth_pct)}% в год.` },
    { go: () => { S.sel = CITY_DISTRICT; Object.assign(S.sim, { apts: 1500, floors: 16, year: 2028, schoolSeats: 0, kgSeats: 0 }); setMode('sim', true); },
      cap: `Заявка на ЖК в 1 500 квартир: около ${fmtInt(simR.newSchool)} школьников и ${fmtInt(simR.newKids)} детей 3–6 лет. Без школы в составе комплекса вердикт <b>«не рекомендуется»</b>.` },
    { go: async () => { dropSite(); clearSel(); S.city.show.prop = false; cityTopic('school'); await goCity(null); updateStoryCap(); },
      cap: () => {
        if (!T.meta) return 'Загружается город…';
        const a = cityAgg('school'), worst = tkIds().map(id => [D.byId[id], 1 - T.meta.districts[id].school[2]]).sort((p, q) => q[1] - p[1])[0];
        return `Весь Ташкент: ${fmtInt(T.meta.city.buildings)} зданий. Цвет показывает, сколько минут идти пешком до ближайшей школы. Дальше 15 минут живут <b>≈ ${fmtK(a.far)}</b> человек, ${pct1(a.share)}; в районе ${esc(shortName(worst[0]))} — ${pct1(worst[1])}.`;
      } },
    { go: async () => {
        dropSite(); clearSel(); S.city.show.prop = false; cityTopic('school'); await goCity(CITY_DISTRICT);
        const c = defaultSite(); map.flyTo({ center: [c.lng, c.lat], zoom: 15, pitch: 58, bearing: -24, duration: 2200 });
        await selectAt([c.lng, c.lat]);
      },
      cap: () => {
        const r = S.city.sel?.type === 'b' && S.city.sel.routes;
        return r && r.school ? `Любое здание можно нажать. От этого дома в Янгихаёте до школы <b>${walkMin(r.school.d)}</b>${r.kindergarten ? `, до детского сада ${walkMin(r.kindergarten.d)}` : ''}${r.clinic ? `, до клиники ${walkMin(r.clinic.d)}` : ''}. Маршрут считается по сети улиц в браузере.`
          : 'Любое здание можно нажать: маршрут до ближайшей школы, детского сада и клиники считается по сети улиц.';
      } },
    { go: async () => {
        dropSite(); clearSel(); S.city.show.prop = false; cityTopic('flow'); await goCity(null);
        const at = T.meta?.flow?.busiest_at; if (at) { stopOrbit(); map.flyTo({ center: [at[0] - 0.004, at[1] - 0.004], zoom: 13.6, pitch: 55, bearing: -20, duration: 2600 }); }
        updateStoryCap();
      },
      cap: () => {
        const F = T.meta?.flow; if (!F) return 'Загружается город…';
        const dn = D.byId[districtAt(F.busiest_at)];
        return `Утро. ${fmtK(F.kids)} детей 7–17 лет идут в ближайшую школу — так, как они живут по переписи. ${fmtK(F.kids - F.walk15)} из них идти дальше 15 минут. По одной улице${dn ? ` (${esc(shortName(dn))})` : ''} в модели проходит <b>≈ ${fmtInt(r100(F.busiest))}</b> детей: школа одна на весь массив.`;
      } },
    { go: async () => { dropSite(); clearSel(); cityTopic('school'); await goCity(null); S.city.show.prop = true; tkShow(map, true, S.city.show); await selectProposal(0); renderLegend(); updateStoryCap(); },
      cap: () => {
        const ps = T.meta?.school_sites || []; if (!ps.length) return 'Подбираются точки…';
        return `Где не хватает школы. Алгоритм ставит ${ps.length} точек так, чтобы в 15 минутах от школы оказалось как можно больше людей. Первая точка — ${esc(D.byId[ps[0].district]?.name_ru || '')}: <b>≈ ${fmtInt(r100(ps[0].pop))}</b> жителей. Там же, где сдали жильё без школ.`;
      } },
    { go: async () => {
        dropSite(); clearSel(); cityTopic('new'); await goCity(CITY_DISTRICT); await tkAef(); tkNewYear(map, 2025); render(); renderLegend();
        const c = defaultSite(); map.flyTo({ center: [c.lng + 0.004, c.lat - 0.004], zoom: 13.55, pitch: 55, bearing: -24, duration: 2000 });
        updateStoryCap();
      },
      cap: () => {
        const a = T.aefMeta?.districts?.[CITY_DISTRICT];
        return a ? `Спутник AlphaEarth, 2017 и 2025 годы. Цветом — застройка, которая за это время изменилась. В Янгихаёте это <b>${fmtInt(a.ha_new)} га</b>, ${pct1(a.share_new)} застроенной территории района; ${a.far_new != null ? pct1(a.far_new) : '—'} этих мест дальше 15 минут пешком от школы. Жильё появилось раньше школ.` : 'Загружается спутниковый слой…';
      } },
    { go: async () => { clearSel(); cityTopic('school'); S.sim.site = defaultSite(); S.sel = CITY_DISTRICT; await goCity(CITY_DISTRICT); render(); renderLegend(); },
      cap: () => (S.walk && S.walk.crow
        ? `Участок того же ЖК. В радиусе 1,2 км ${S.walk.crow.school} ${plural(S.walk.crow.school, 'школа', 'школы', 'школ')}, но пешком за 15 минут доступны только <b>${S.walk.net.school[2]}</b>: маршруты упираются в железную дорогу и магистрали. Цветом показаны улицы в 5, 10 и 15 минутах.`
        : 'Участок того же ЖК. Считается пешеходная доступность по улицам…') },
    { exploded: true, go: async () => {
        const d = S.sim.site && districtAt([S.sim.site.lng, S.sim.site.lat]); if (d) S.city.focus = S.sel = d;   // the title names the district of the site, whatever was open before
        if (!S.city.exploded) await setExploded(true);
        renderChrome(); renderCity(); renderMapTitle(); },
      cap: 'Квадрат 1 км вокруг участка в шести слоях: здания, улицы со школами и садами, жители по переписи, минуты пешком до школы, зелень, спутниковый снимок. Так разбирается любое место города.' },
    { go: () => { S.sel = RURAL_DISTRICT; S.layer = 'agro_cattle'; recolor(); setMode('passport', true); setTimeout(() => document.querySelector('#panel #agro')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 900); },
      cap: `Сельская часть переписи. В Кукдале ${fmtInt(k.agro.stock.cattle)} голов крупного рогатого скота, <b>${fmt1(100 * k.agro.hh.cattle / k.agro.stock.cattle)}%</b> держат семьи. По стране так же: ${fmt1(100 * ag.hh_stock_share.cattle)}% скота и ${fmt1(100 * ag.hh_crop_share.potatoes)}% картофеля — в хозяйствах населения. Газ в районе есть в ${fmt1(k.gas_2024)}% жилья.` },
    { go: () => { S.layer = 'index'; S.board = 'soc'; recolor(); setMode('country', true); openBoard(); },
      cap: 'Аналитический лист: шесть показателей на одной странице A4, под каждым три района с худшими значениями. Второй лист — сельское хозяйство.' },
  ];
  // the same captions in Uzbek and English, in the order of `st`; the figures are the same expressions as above
  const worstD = () => tkIds().map(id => [D.byId[id], 1 - T.meta.districts[id].school[2]]).sort((p, q) => q[1] - p[1])[0];
  const routes = () => (S.city.sel?.type === 'b' && S.city.sel.routes && S.city.sel.routes.school ? S.city.sel.routes : null);
  const sat = () => T.aefMeta?.districts?.[CITY_DISTRICT];
  const shiftPct = fmt1(100 * n.shift2plus / n.students), hasBuilt = y.built && y.built.apts, seats = fmtInt(1000 * (y.built?.school_k || 0));
  const CAPS = {
    en: [
      () => `Now the whole country, the same question for 208 districts. <b>${fmtK(n.shift2plus)}</b> pupils study on a second shift, ${shiftPct}% of all. ${fmtInt(n.schools_multishift)} of ${fmtInt(n.schools)} schools run several shifts. The map uses the school registry of data.egov.uz.`,
      () => 'An urgency index from 0 to 100: school shifts, kindergarten places, clinics, gas and population growth. The height of a district on the map is its index. The weights are set in the panel on the right.',
      () => `Census against the registers. In Sergeli the census counts <b>${fmt1(serg.census_vs_moh_pct)}%</b> more people than the Ministry of Health register uses as its denominator. Clinics are planned for the registered population.`,
      () => (hasBuilt ? `Yangihayot, 2021–2025: <b>${fmtInt(y.built.apts)} flats</b> and <b>${seats}</b> school places were commissioned (SIAT). Schools are loaded to ${Math.round(y.school_load)}%, by 2030 to ${Math.round(y.school_load_2030)}%. The district passport exports to PDF.`
        : `Yangihayot: schools are loaded to ${Math.round(y.school_load)}%, by 2030 to ${Math.round(y.school_load_2030)}%. The population grows by ${fmt1(y.growth_pct)}% a year.`),
      () => `A housing project of 1,500 flats: about ${fmtInt(simR.newSchool)} schoolchildren and ${fmtInt(simR.newKids)} children aged 3–6. Without a school in the project the verdict is <b>“not recommended”</b>.`,
      () => { if (!T.meta) return t('load.city'); const a = cityAgg('school'), w = worstD(); return `All of Tashkent: ${fmtInt(T.meta.city.buildings)} buildings. Colour shows the minutes on foot to the nearest school. <b>≈ ${fmtK(a.far)}</b> people, ${pct1(a.share)}, live more than 15 minutes away; in ${esc(shortName(w[0]))} it is ${pct1(w[1])}.`; },
      () => { const r = routes(); return r ? `Any building can be clicked. From this house in Yangihayot it is <b>${walkMin(r.school.d)}</b> to a school${r.kindergarten ? `, ${walkMin(r.kindergarten.d)} to a kindergarten` : ''}${r.clinic ? `, ${walkMin(r.clinic.d)} to a clinic` : ''}. The route is computed on the street network in the browser.` : 'Any building can be clicked: the route to the nearest school, kindergarten and clinic is computed on the street network.'; },
      () => { const F = T.meta?.flow; if (!F) return t('load.city'); const dn = D.byId[districtAt(F.busiest_at)]; return `Morning. ${fmtK(F.kids)} children aged 7–17 walk to the nearest school from where the census finds them. ${fmtK(F.kids - F.walk15)} of them walk more than 15 minutes. In the model <b>≈ ${fmtInt(r100(F.busiest))}</b> children pass along one street${dn ? ` (${esc(shortName(dn))})` : ''}: one school serves the whole neighbourhood.`; },
      () => { const ps = T.meta?.school_sites || []; if (!ps.length) return '…'; return `Where a school is missing. The algorithm places ${ps.length} spots so that as many people as possible come within 15 minutes of a school. The first spot is in ${esc(dName(D.byId[ps[0].district]))}: <b>≈ ${fmtInt(r100(ps[0].pop))}</b> residents. It is where housing was built without schools.`; },
      () => { const a = sat(); return a ? `AlphaEarth satellite embeddings, 2017 and 2025. Colour marks the built-up land that changed in between. In Yangihayot that is <b>${fmtInt(a.ha_new)} ha</b>, ${pct1(a.share_new)} of the district’s built-up area; ${a.far_new != null ? pct1(a.far_new) : '—'} of these places are beyond a 15-minute walk from a school. Housing came before schools.` : '…'; },
      () => (S.walk && S.walk.crow ? `The plot of the same housing project. Within 1.2 km there are ${S.walk.crow.school} schools, but only <b>${S.walk.net.school[2]}</b> can be reached on foot in 15 minutes: the routes run into the railway and the main roads. Colour shows the streets within 5, 10 and 15 minutes.` : 'The plot of the same housing project. Working out the walking reach…'),
      () => 'A 1 km square around the plot in six layers: buildings, streets with schools and kindergartens, census residents, minutes on foot to a school, greenery, the satellite image. Any place in the city can be taken apart like this.',
      () => `The agricultural part of the census. Kukdala has ${fmtInt(k.agro.stock.cattle)} head of cattle, <b>${fmt1(100 * k.agro.hh.cattle / k.agro.stock.cattle)}%</b> of them kept by households. The country is the same: ${fmt1(100 * ag.hh_stock_share.cattle)}% of cattle and ${fmt1(100 * ag.hh_crop_share.potatoes)}% of potatoes are in household farms. Gas reaches ${fmt1(k.gas_2024)}% of homes in the district.`,
      () => 'The analysis sheet: six indicators on one A4 page, each with its three worst districts beneath. The second sheet is agriculture.',
    ],
    uz: [
      () => `Endi butun mamlakat, o‘sha savol 208 tuman bo‘yicha. Ikkinchi smenada <b>${fmtK(n.shift2plus)}</b> o‘quvchi o‘qiydi — barcha o‘quvchilarning ${shiftPct}%. ${fmtInt(n.schools)} ta maktabdan ${fmtInt(n.schools_multishift)} tasi bir necha smenada ishlaydi. Xarita data.egov.uz maktablar reyestri asosida.`,
      () => '0 dan 100 gacha shoshilinchlik indeksi: maktab smenalari, bog‘cha o‘rinlari, poliklinikalar, gaz va aholi o‘sishi. Xaritada tuman balandligi indeksga teng. Vaznlar o‘ngdagi panelda sozlanadi.',
      () => `Ro‘yxat va hisob farqi. Sirg‘alida ro‘yxat bo‘yicha Sog‘liqni saqlash vazirligi reyestridagidan <b>${fmt1(serg.census_vs_moh_pct)}%</b> ko‘p odam yashaydi. Poliklinikalar tarmog‘i hisobdagi aholi bo‘yicha rejalashtiriladi.`,
      () => (hasBuilt ? `Yangihayot, 2021–2025: <b>${fmtInt(y.built.apts)} ta xonadon</b> va <b>${seats}</b> o‘quvchi o‘rni foydalanishga topshirilgan (SIAT). Maktablar yuklamasi ${Math.round(y.school_load)}%, 2030-yilga borib ${Math.round(y.school_load_2030)}%. Tuman pasporti PDF ga yuklanadi.`
        : `Yangihayot: maktablar yuklamasi ${Math.round(y.school_load)}%, 2030-yilga borib ${Math.round(y.school_load_2030)}%. Aholi yiliga ${fmt1(y.growth_pct)}% ga o‘smoqda.`),
      () => `1 500 xonadonli turar joy majmuasi arizasi: taxminan ${fmtInt(simR.newSchool)} o‘quvchi va ${fmtInt(simR.newKids)} nafar 3–6 yoshli bola. Majmua tarkibida maktab bo‘lmasa, xulosa — <b>«tavsiya etilmaydi»</b>.`,
      () => { if (!T.meta) return t('load.city'); const a = cityAgg('school'), w = worstD(); return `Butun Toshkent: ${fmtInt(T.meta.city.buildings)} ta bino. Rang eng yaqin maktabgacha piyoda necha daqiqa ekanini ko‘rsatadi. <b>≈ ${fmtK(a.far)}</b> kishi, ya’ni ${pct1(a.share)}, maktabdan 15 daqiqadan uzoqda yashaydi; ${esc(shortName(w[0]))} tumanida — ${pct1(w[1])}.`; },
      () => { const r = routes(); return r ? `Istalgan binoni bosish mumkin. Yangihayotdagi bu uydan maktabgacha <b>${walkMin(r.school.d)}</b>${r.kindergarten ? `, bog‘chagacha ${walkMin(r.kindergarten.d)}` : ''}${r.clinic ? `, klinikagacha ${walkMin(r.clinic.d)}` : ''}. Yo‘l brauzerda ko‘chalar tarmog‘i bo‘yicha hisoblanadi.` : 'Istalgan binoni bosish mumkin: eng yaqin maktab, bog‘cha va klinikagacha yo‘l ko‘chalar tarmog‘i bo‘yicha hisoblanadi.'; },
      () => { const F = T.meta?.flow; if (!F) return t('load.city'); const dn = D.byId[districtAt(F.busiest_at)]; return `Ertalab. ${fmtK(F.kids)} nafar 7–17 yoshli bola ro‘yxat bo‘yicha yashash joyidan eng yaqin maktabga boradi. Ulardan ${fmtK(F.kids - F.walk15)} nafari 15 daqiqadan ko‘p yuradi. Modelda bitta ko‘chadan${dn ? ` (${esc(shortName(dn))})` : ''} <b>≈ ${fmtInt(r100(F.busiest))}</b> bola o‘tadi: butun mavzega bitta maktab.`; },
      () => { const ps = T.meta?.school_sites || []; if (!ps.length) return '…'; return `Maktab yetishmaydigan joylar. Algoritm ${ps.length} ta nuqtani shunday qo‘yadiki, imkon qadar ko‘p odam maktabdan 15 daqiqa ichida bo‘lsin. Birinchi nuqta — ${esc(dName(D.byId[ps[0].district]))}: <b>≈ ${fmtInt(r100(ps[0].pop))}</b> aholi. Bu — maktabsiz uy-joy topshirilgan joy.`; },
      () => { const a = sat(); return a ? `AlphaEarth sun’iy yo‘ldosh ma’lumotlari, 2017 va 2025-yillar. Rang bilan shu davrda o‘zgargan qurilish ko‘rsatilgan. Yangihayotda bu <b>${fmtInt(a.ha_new)} ga</b> — tuman qurilgan hududining ${pct1(a.share_new)}; bu joylarning ${a.far_new != null ? pct1(a.far_new) : '—'} qismi maktabdan piyoda 15 daqiqadan uzoqda. Uy-joy maktablardan oldin paydo bo‘lgan.` : '…'; },
      () => (S.walk && S.walk.crow ? `O‘sha turar joy majmuasining uchastkasi. 1,2 km radiusda ${S.walk.crow.school} ta maktab bor, lekin piyoda 15 daqiqada faqat <b>${S.walk.net.school[2]}</b> tasiga yetish mumkin: yo‘llar temir yo‘l va magistrallarga taqaladi. Rang bilan 5, 10 va 15 daqiqalik ko‘chalar ko‘rsatilgan.` : 'O‘sha turar joy majmuasining uchastkasi. Piyoda yetib borish hisoblanmoqda…'),
      () => 'Uchastka atrofidagi 1 km kvadrat olti qatlamda: binolar, maktab va bog‘chali ko‘chalar, ro‘yxat bo‘yicha aholi, maktabgacha piyoda daqiqalar, yashillik, sun’iy yo‘ldosh surati. Shaharning istalgan joyini shunday ajratish mumkin.',
      () => `Ro‘yxatning qishloq xo‘jaligi qismi. Ko‘kdalada ${fmtInt(k.agro.stock.cattle)} bosh yirik shoxli qoramol bor, shundan <b>${fmt1(100 * k.agro.hh.cattle / k.agro.stock.cattle)}%</b> ini oilalar boqadi. Mamlakat bo‘yicha ham shunday: qoramolning ${fmt1(100 * ag.hh_stock_share.cattle)}% i va kartoshkaning ${fmt1(100 * ag.hh_crop_share.potatoes)}% i aholi xo‘jaliklarida. Tumanda uy-joylarning ${fmt1(k.gas_2024)}% i gazlashtirilgan.`,
      () => 'Tahliliy varaq: bitta A4 sahifada oltita ko‘rsatkich, har birining ostida eng yomon uchta tuman. Ikkinchi varaq — qishloq xo‘jaligi.',
    ],
  };
  if (CAPS[lang()]) st.forEach((x, i) => { x.cap = CAPS[lang()][i]; });
  // order of the telling: Tashkent as a whole (5–9), one district and a housing project in it (3, 4, 10, 11), the country (0–2), the rural census, the sheet
  return [5, 6, 7, 8, 9, 3, 4, 10, 11, 0, 1, 2, 12, 13].map(i => st[i]);
}
let storyI = -1, steps = [];
function startStory(i) { if (map) { setTool(null, true); clearDraw(); morePop(false); } steps = storySteps(); $('#story').hidden = false; renderHint(); storyGoTo(i); }
function storyLabels() { $('#storyNext').textContent = storyI === steps.length - 1 ? t('st.done') : t('st.next'); }
function stopStory() { if ($('#story').hidden) return; $('#story').hidden = true; storyI = -1; renderHint(); }
async function storyGoTo(i) {
  if (i < 0 || i >= steps.length) return;
  stopOrbit();
  $('#board').hidden = true;
  if (S.city.exploded && !steps[i].exploded) collapseNow();
  storyI = i;
  $('#storyStep').innerHTML = `${String(i + 1).padStart(2, '0')}<small>/${steps.length}</small>`;
  updateStoryCap();
  storyLabels();
  await steps[i].go();
}
function updateStoryCap() {
  if (storyI < 0 || !steps[storyI]) return;
  const c = steps[storyI].cap; $('#storyCap').innerHTML = typeof c === 'function' ? c() : c;
}
function storyGo(dir) { if (storyI + dir >= steps.length) return stopStory(); storyGoTo(storyI + dir); }

/* ---------- open data ---------- */
async function openData() {
  const body = $('#sourcesBody'), dlg = $('#sourcesDlg');
  body.innerHTML = '<h2>Открытые слои Ташкента</h2><p>Загружается список файлов…</p>';
  if (!dlg.open) dlg.showModal();
  let ix;
  try { const r = await fetch('open/index.json'); if (!r.ok) throw new Error(r.status); ix = await r.json(); }
  catch { body.innerHTML = '<h2>Открытые слои Ташкента</h2><p>Файлы ещё не собраны. Запустите: <code>python pipeline/export_open.py</code></p>'; return; }
  const base = new URL('open/', location.href).href;
  const light = ix.files.filter(f => f.bytes < 2e6 && !f.raster);
  const gl = 'https://web.geolibre.app/?' + light.map(f => 'data=' + encodeURIComponent(base + f.file)).join('&');
  const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(location.hostname);
  const mb = b => (b >= 1e6 ? fmt1(b / 1e6) + ' МБ' : Math.max(1, Math.round(b / 1e3)) + ' КБ');
  body.innerHTML = `<h2>Открытые слои Ташкента</h2>
    <p>Всё, что посчитано для города, лежит в обычных файлах GeoJSON (${esc(ix.crs)}). Их можно открыть в любой ГИС и перепроверить расчёт.</p>
    <table class="files">${ix.files.map(f => `<tr><td><b>${esc(f.title)}</b>${esc(f.about)}</td><td class="n">${f.raster ? 'растр' : fmtInt(f.features) + ' об.'}<br>${mb(f.bytes)}</td><td class="n"><a href="open/${esc(f.file)}" download>скачать</a></td></tr>`).join('')}</table>
    <h2>Как открыть в GeoLibre</h2>
    <p><a href="https://web.geolibre.app" target="_blank" rel="noopener">GeoLibre</a> — свободная ГИС в браузере (лицензия MIT): стили, 3D, геообработка, SQL по слоям. Скачайте файлы и перетащите их на карту GeoLibre, либо «Add data → Vector layer». Объём в 3D: панель Style → 3D extrusion, поле <code>residents</code> у ячеек или <code>children</code> у улиц.</p>
    ${local
      ? '<p class="src">Демо сейчас открыто с этого компьютера, поэтому по ссылке GeoLibre слои не возьмёт: браузер не пускает сайты к локальному адресу. Когда демо лежит на открытом хостинге, здесь появляется кнопка «Открыть слои в GeoLibre».</p>'
      : `<p><a class="btn" href="${gl}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-block">Открыть слои в GeoLibre</a></p>`}
    <p class="src">${esc(ix.licence)}. Здания и улицы города — векторные тайлы MVT (<code>${esc(ix.tiles.buildings)}</code>, масштабы ${ix.tiles.zoom[0]}–${ix.tiles.zoom[1]}). Описание полей — <a href="open/README.txt" target="_blank" rel="noopener">README.txt</a>. Собрано ${esc(ix.generated)}.</p>`;
}

/* ---------- sources ---------- */
function openSources() {
  const m = D.meta;
  $('#sourcesBody').innerHTML = `<h2>Источники</h2>
    <ul>${m.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}
      <li>Границы районов: geoBoundaries / OCHA ROCCA 2020 (CC BY 3.0 IGO), дополнены и исправлены по OpenStreetMap (ODbL) — 208 из 208 районов.</li>
      <li>Подложка карты и 3D-город: © OpenStreetMap contributors (ODbL). Тайлы зданий, граф улиц, жители по ячейкам 90 м: проект Centrum Heat (github.com/AsanAshirov/Hackathon).</li></ul>
    <h2 style="margin-top:18px">Как считаем</h2>
    <ul>
      <li><b>Знаменатель — перепись 2026.</b> Население, возраст, дети и посещение садов — из районных таблиц переписи, а не из текущего учёта.</li>
      <li><b>Школы.</b> В реестре 11 136 школ есть число учеников по сменам. Места первой смены = ученики первой смены; нехватка мест для одной смены = ученики второй смены (и 1 032 ученика, отмеченные в реестре в третьей). Поля реестра не подписаны, значения смен восстановлены по сходящимся суммам (верно для 11 115 из 11 136 школ).</li>
      <li><b>Прогноз до 2030.</b> Школьники 7–17 лет в 2030 году — дети, которым по переписи сейчас 3–13 лет (5-летние группы делятся поровну). Миграция не учтена. Население — средний темп за 3–5 лет после последнего изменения границ.</li>
      <li><b>Детские сады.</b> Дети 3–6 лет — оценка из 5-летних групп. Места = дети, которые сейчас ходят в сад (перепись): мест по районам в открытых данных нет. Цель — охват 80%.</li>
      <li><b>Поликлиники.</b> Семейные поликлиники, семейные врачебные пункты и центральные многопрофильные поликлиники из реестра Минздрава 2026; жители — перепись.</li>
      <li><b>Перепись против учёта.</b> Население переписи против знаменателя, который использует реестр Минздрава. Часть расхождений — изменения границ районов.</li>
      <li><b>Газ.</b> Доля квартир и домов с природным газом (SIAT 1243). Жители без газа = население × (1 − доля), оценка.</li>
      <li><b>Индекс срочности.</b> Каждый показатель переводится в место среди районов (0–100) и складывается с весами, которые можно менять.</li>
      <li><b>Симулятор.</b> Жители = квартиры × заселённость × жителей на квартиру. Доли детей — из переписи района. Электросеть — по нормативу на квартиру. Все допущения видны и меняются. Для сверки показана норма ШНК 2.07.01-23 (приложение 5): 165–280 мест в школе и 70–125 мест в саду на 1 000 жителей.</li>
      <li><b>Пешеходная доступность.</b> Кратчайший путь от участка по улицам, тротуарам и дворовым проездам OpenStreetMap (алгоритм Дейкстры прямо в браузере), 80 м в минуту. Где проходы не нанесены в OSM, доступность занижена.</li>
      <li><b>Что построено за 2021–2025.</b> Ввод в эксплуатацию по статистической отчётности: квартиры (SIAT 4553), ученические места (1907), поликлиники (1913), сети (1954, 1957). Объекты вне отчётности сюда не входят.</li>
      <li><b>Новая застройка (спутник).</b> Годовые эмбеддинги AlphaEarth 2017–2025 годов (Google и Google DeepMind, CC BY 4.0): 64 числа на пиксель. Ячейка 90 м считается изменившейся, если 1 − косинусное сходство эмбеддингов 2017 и 2025 годов не меньше 0,25 (пиксель 20 м) и сейчас в ней стоят здания. Год — когда изменение началось; последние два года недосчитаны. Это детектор изменений, а не классификатор жилья: жителей в таких ячейках мы не считаем. «Похожие места» — 5% ячеек с самым близким эмбеддингом 2025 года.</li>
      <li><b>Анализ области.</b> Сумма по ячейкам 90 м, центр которых попал в контур: жители — перепись района, распределённая по объёму зданий; дети — доля возраста в районе по переписи; школы, сады и клиники — точки OpenStreetMap внутри контура.</li>
      <li><b>3D-город, весь Ташкент.</b> ${T.meta ? fmtInt(T.meta.city.buildings) : '257 тыс.'} зданий и улицы — векторные тайлы из нашего проекта Centrum Heat (OpenStreetMap; высота: этажность OSM, иначе GHSL или тип здания). Для каждого здания посчитан кратчайший путь по сети улиц до ближайшей школы, детского сада и клиники или больницы (OSM). Сеть: граф улиц города и тротуары, тропы и дворовые проезды, ${T.meta ? fmtInt(T.meta.graph.km) : '8 339'} км; скорость 80 м в минуту. Каждое здание нарисовано с масштаба 13; на масштабе 12–13 показаны здания от 250 м² или от 9 м высотой, остальная застройка — ячейками 90 м того же цвета.</li>
      <li><b>Жители дальше 15 минут.</b> Жители по ячейкам 90 м — модель Centrum Heat: население района, распределённое по объёму зданий. Доля жителей дальше 1 200 м пути умножается на население района по переписи 2026. Из точек OSM с тегом «школа» по названию убраны учебные и языковые центры, музыкальные и спортивные школы (${T.meta ? fmtInt(T.meta.facilities_left_out?.school || 0) : 93}). Школы в OSM нанесены не все, поэтому это оценка сверху.</li>
      <li><b>Где не хватает школы.</b> Жадный алгоритм максимального покрытия: каждая следующая точка выбирается там, где в 15 минутах пешком окажется больше всего жителей, которые сейчас живут дальше. Это места дефицита, а не готовые участки.</li>
      <li><b>Сельское хозяйство.</b> Сельскохозяйственная перепись 2026, таблицы Q1.2–Q4.7 по районам: земля и посевы за 2025 год, скот на 15 января 2026 года. «У семей» — дехканские и приусадебные хозяйства. Показатели на жителя делятся на население по переписи 2026; сотка = 0,01 га.</li>
      <li><b>Спутник 2018 и 2025.</b> Безоблачные годовые мозаики Sentinel-2 (EOX IT Services, CC BY-NC-SA 4.0), только для просмотра.</li>
      <li><b>Жара и зелень (12 районов Ташкента).</b> Из нашего проекта Centrum Heat: температура поверхности по 11 летним снимкам Landsat 8/9 2021–2026, зелень — OSM.</li>
    </ul>
    <h2 style="margin-top:18px">Сверка с официальными цифрами</h2>
    <ul>
      <li>Население по переписи: у нас 39,05 млн (сумма районов), Нацкомстат — 39,05 млн.</li>
      <li>Во второй смене: у нас 2,07 млн школьников, по данным 2025/26 — около 2,1 млн (anhor.uz).</li>
      <li>Нехватка мест в школах Ташкента: у нас 153,8 тыс. учеников во второй смене, официально — 141 тыс. мест (president.uz, 14.10.2026).</li>
      <li>Сергели: у нас перепись +34,8% к учёту Минздрава, официально «около 236 тысяч» против 181 тыс. на учёте, +30% (president.uz, 04.07.2026).</li>
    </ul>
    <p class="src">Данные собраны ${esc(m.built)}. Все цифры воспроизводимы скриптами в папке pipeline.</p>`;
  $('#sourcesDlg').showModal();
}

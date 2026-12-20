// Reading a user's own file: GeoJSON, or a CSV table with latitude and longitude columns.
// The file is read in the browser and is not sent anywhere.

const MAX_BYTES = 20e6, MAX_FEATURES = 50000, MAX_PROPS = 16, MAX_TEXT = 200;
const LAT = /^(lat|latitude|y|широта|shirota|kenglik)$/i, LON = /^(lon|lng|long|longitude|x|долгота|dolgota|uzunlik|uzoqlik)$/i;
const KIND = { Point: 'point', MultiPoint: 'point', LineString: 'line', MultiLineString: 'line', Polygon: 'polygon', MultiPolygon: 'polygon' };

// The file loaded last, shared by the map and the dashboard.
export const uploaded = { fc: null, name: '', n: 0, kinds: null, bbox: null, fields: [] };

function fail(code) { const e = new Error(code); e.code = code; return e; }

const okPos = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

// Every position of a geometry, whatever its nesting.
function eachPos(c, fn) { if (typeof c[0] === 'number') fn(c); else for (const x of c) if (Array.isArray(x)) eachPos(x, fn); }

function cleanProps(src) {
  const out = {}; let k = 0;
  if (src && typeof src === 'object') for (const key of Object.keys(src)) {
    const v = src[key];
    if (v == null || typeof v === 'object') continue;
    out[String(key).slice(0, 40)] = typeof v === 'string' ? v.slice(0, MAX_TEXT) : v;
    if (++k >= MAX_PROPS) break;
  }
  return out;
}

function fromGeoJSON(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { throw fail('format'); }
  const feats = [];
  let projected = 0;
  const addGeom = (g, props) => {
    if (!g || typeof g !== 'object') return;
    if (g.type === 'GeometryCollection') { for (const x of g.geometries || []) addGeom(x, props); return; }
    if (!KIND[g.type] || !Array.isArray(g.coordinates)) return;
    let good = true, any = false;
    try { eachPos(g.coordinates, p => { any = true; if (!okPos(p)) { good = false; if (Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) projected++; } }); } catch (e) { good = false; }
    if (good && any) feats.push({ type: 'Feature', properties: cleanProps(props), geometry: { type: g.type, coordinates: g.coordinates } });
  };
  const add = x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) add(y); return; }
    if (x.type === 'FeatureCollection') { for (const f of x.features || []) add(f); return; }
    if (x.type === 'Feature') { addGeom(x.geometry, x.properties); return; }
    addGeom(x, null);
  };
  add(j);
  if (!feats.length) throw fail(projected ? 'nocoords' : 'empty');
  return feats;
}

// One CSV line into cells; quotes may hold the delimiter and doubled quotes.
function splitLine(line, d) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

function fromCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw fail('format');
  const head = lines[0], d = [';', '\t', ','].map(c => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const cols = splitLine(head, d), iLat = cols.findIndex(c => LAT.test(c)), iLon = cols.findIndex(c => LON.test(c));
  if (iLat < 0 || iLon < 0) throw fail('nocoords');
  const num = s => Number(d === ',' ? s : String(s).replace(',', '.'));
  const feats = [];
  for (let r = 1; r < lines.length; r++) {
    const cells = splitLine(lines[r], d), p = [num(cells[iLon]), num(cells[iLat])];
    if (cells[iLon] === '' || cells[iLat] === '' || !okPos(p)) continue;
    const props = {};
    cols.forEach((c, i) => { if (i !== iLat && i !== iLon && c && cells[i] != null && cells[i] !== '') { const n = num(cells[i]); props[c] = Number.isFinite(n) && /^-?[\d.,]+$/.test(cells[i]) ? n : cells[i]; } });
    feats.push({ type: 'Feature', properties: cleanProps(props), geometry: { type: 'Point', coordinates: p } });
  }
  if (!feats.length) throw fail('nocoords');
  return feats;
}

// Text of a file → features in WGS84 with a short description of what is inside.
export function parseGeoText(text, fileName = '') {
  const body = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!body) throw fail('empty');
  const feats = body[0] === '{' || body[0] === '[' ? fromGeoJSON(body) : fromCSV(body);
  if (feats.length > MAX_FEATURES) throw fail('toobig');
  const kinds = { point: 0, line: 0, polygon: 0 }, bbox = [180, 90, -180, -90], fields = [];
  feats.forEach((f, i) => {
    f.id = i;
    kinds[KIND[f.geometry.type]]++;
    eachPos(f.geometry.coordinates, p => { if (p[0] < bbox[0]) bbox[0] = p[0]; if (p[1] < bbox[1]) bbox[1] = p[1]; if (p[0] > bbox[2]) bbox[2] = p[0]; if (p[1] > bbox[3]) bbox[3] = p[1]; });
    if (i < 50) for (const k of Object.keys(f.properties)) if (!fields.includes(k)) fields.push(k);
  });
  const name = (String(fileName).split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '').slice(0, 60);
  return { fc: { type: 'FeatureCollection', features: feats }, name, n: feats.length, kinds, bbox, fields };
}

// A File chosen by the user → the same description; remembers it and tells both screens.
export async function readGeoFile(file) {
  if (!file) throw fail('empty');
  if (file.size > MAX_BYTES) throw fail('toobig');
  const res = parseGeoText(await file.text(), file.name);
  Object.assign(uploaded, res);
  window.dispatchEvent(new CustomEvent('sp:uploaded', { detail: res }));
  return res;
}

export function clearUploaded() {
  Object.assign(uploaded, { fc: null, name: '', n: 0, kinds: null, bbox: null, fields: [] });
  window.dispatchEvent(new CustomEvent('sp:uploaded', { detail: null }));
}

// A representative point of a feature: the point itself, the middle vertex of a line, the mean of a ring.
export function anchorOf(f) {
  const g = f.geometry, c = g.coordinates;
  if (g.type === 'Point') return c;
  if (g.type === 'MultiPoint') return c[0];
  if (g.type === 'LineString') return c[c.length >> 1];
  if (g.type === 'MultiLineString') return c[0][c[0].length >> 1];
  const ring = g.type === 'Polygon' ? c[0] : c[0][0];
  let x = 0, y = 0;
  for (const p of ring) { x += p[0]; y += p[1]; }
  return [x / ring.length, y / ring.length];
}

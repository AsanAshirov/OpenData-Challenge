// Analytics dashboard of Tashkent: one small data file (data/tk/dash.json, built by pipeline/build_dash.py),
// hand-written SVG charts and a district model drawn on a 2D canvas. No map library, no WebGL, no chart library.
import { t, lang, setLang, nInt, n1, nK, pct, dShort } from './i18n.js';
import './dash-i18n.js';
import { readGeoFile, uploaded, clearUploaded, anchorOf } from './upload.js';

const RED = ['#f6efe1', '#f0c9b3', '#e59a7b', '#c24b2c', '#8f2f17'];      // the app's ramp for "worse is darker"
const BLUE = ['#e8edf1', '#c2d0dd', '#8ea7c0', '#56779e', '#2a4a73'];     // the app's ramp for residents
const NO_DATA = '#d5d0c4', INK = '#1d1d1b';
const OVC = { school: '#d9472b', kindergarten: '#00927c', clinic: '#2f5b9a', power: '#1d1d1b', parking: '#6f6a60', metro: '#1d1d1b', up: '#1d1d1b' };
const S1 = '#2f5b9a', S2 = '#c24b2c';                                      // two series on one chart: blue, then orange-red

let root = null, DD = null, G = [], OV = {}, UP = null, CELLS = null, ro = null, roTimer = 0, tipEl = null, upToken = 0;
const S = { sel: -1, ind: 'pop', year: 2026, playing: false, visible: false, on: { school: false, kindergarten: false, clinic: false, power: false, parking: false, metro: false, up: true } };
const M = { cv: null, ctx: null, w: 0, h: 0, dpr: 1, rot: -0.42, raf: 0, last: 0, hc: [], ht: [], col: [], sx: [], sy: [], hover: -1, R: 1, drag: null };

const $ = (s, el = root) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lastOf = a => { if (a) for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
const lastIdx = a => { if (a) for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return i; return -1; };
const p1 = v => (v == null ? '—' : n1(v) + '%');
const p0 = v => (v == null ? '—' : nInt(v) + '%');
const sgn = v => (v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + n1(Math.abs(v)));
const cur = () => (S.sel < 0 ? DD.city : DD.districts[S.sel]);
const nm = r => (r.id ? dShort(r) : t('dz.cityname'));
const full = r => (r.id ? r['name_' + lang()] || r.name_ru : t('dz.cityname'));
const mix = (a, b, f) => { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, '0')).join(''); };

// ---------------------------------------------------------------- indicators
function popAt(r, y) {
  const Y = DD.years.pop, y0 = Y[0], yN = Y[Y.length - 1];
  const val = k => (k <= yN ? r.pop_hist[k - y0] : r.fc.mid[k - yN - 1]);
  const a = Math.floor(y), f = y - a, va = val(a);
  if (va == null) return null;
  const vb = f ? val(a + 1) : null;
  return vb == null ? va : va + (vb - va) * f;
}
// for the census year itself the census count is shown, so the model and the bars agree with the tiles above
const popNow = (r, y) => (y === 2026 ? r.pop : popAt(r, y));
const IND = {
  pop: { g: 'people', ramp: BLUE, timed: true, sum: true, get: (r, y) => popNow(r, y), fmt: nInt },
  density: { g: 'people', ramp: BLUE, timed: true, get: (r, y) => { const v = popNow(r, y); return v == null ? null : v / r.area; }, fmt: nInt },
  kids: { g: 'people', ramp: BLUE, sum: true, get: r => r.kids717, fmt: nInt },
  growth: { g: 'people', ramp: BLUE, get: r => r.fc.rate, fmt: p1 },
  far_school: { g: 'walk', ramp: RED, get: r => 100 * r.far.school, fmt: p1 },
  far_kindergarten: { g: 'walk', ramp: RED, get: r => 100 * r.far.kindergarten, fmt: p1 },
  far_clinic: { g: 'walk', ramp: RED, get: r => 100 * r.far.clinic, fmt: p1 },
  far_park: { g: 'walk', ramp: RED, get: r => 100 * r.far.park, fmt: p1 },
  shift2: { g: 'school', ramp: RED, get: r => (r.shift2 == null ? null : 100 * r.shift2), fmt: p1 },
  load: { g: 'school', ramp: RED, get: r => r.load, fmt: p0 },
  load2030: { g: 'school', ramp: RED, get: r => r.load2030, fmt: p0 },
  new_ha: { g: 'env', ramp: RED, sum: true, get: r => r.new_ha, fmt: nInt },
  heat: { g: 'env', ramp: RED, get: r => r.heat, fmt: v => sgn(v) + ' °C' },
  gas: { g: 'env', ramp: BLUE, get: r => lastOf(r.gas), fmt: p1 },
  doctors: { g: 'env', ramp: BLUE, get: r => r.doctors10k, fmt: n1 },
};
const GROUPS = ['people', 'walk', 'school', 'env'];
const domCache = {};
function domain(key) {
  if (domCache[key]) return domCache[key];
  const ind = IND[key]; let lo = Infinity, hi = -Infinity;
  const ys = ind.timed ? [...DD.years.pop, ...DD.years.fc] : [0];
  for (const r of DD.districts) for (const y of ys) { const v = ind.get(r, y); if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  return (domCache[key] = { lo, hi: hi === lo ? lo + 1 : hi });
}
const classOf = (key, v) => { const d = domain(key); return clamp(Math.floor((v - d.lo) / (d.hi - d.lo) * 5), 0, 4); };

// ---------------------------------------------------------------- tooltip
function tip(text, x, y) {
  if (!tipEl) return;
  if (!text) { tipEl.classList.remove('on'); return; }
  tipEl.textContent = text; tipEl.classList.add('on');
  const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = clamp(x + 14, 6, innerWidth - w - 6) + 'px';
  tipEl.style.top = (y + h + 22 > innerHeight ? y - h - 12 : y + 16) + 'px';
}

// ---------------------------------------------------------------- small chart kit
function ticks(lo, hi, n = 4) {
  const span = hi - lo || Math.abs(hi) || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), q = raw / mag;
  const step = (q >= 5 ? 10 : q >= 2 ? 5 : q >= 1 ? 2 : 1) * mag, out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(+v.toFixed(8));
  return out;
}
const nodata = el => { el.innerHTML = `<div class="dz-empty">${t('dz.nodata')}</div>`; };

// lines over years; o: { years, series: [{ name, vals, color, dash }], band: { lo, hi, color }, split, h, fmt, tick, cap, mark }
function lineChart(el, o) {
  const w = el.clientWidth; if (!w) return;
  const h = o.h || 230, L = o.left || 54, R = 14, T = 12, B = 24, n = o.years.length;
  let lo = Infinity, hi = -Infinity;
  const scan = a => { if (a) for (const v of a) if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; } };
  o.series.forEach(s => scan(s.vals)); if (o.band) { scan(o.band.lo); scan(o.band.hi); }
  if (!isFinite(lo)) return nodata(el);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.1; lo -= pad; hi += pad;
  if (o.cap != null) hi = Math.min(hi, o.cap);
  if (o.floor != null) lo = Math.max(lo, o.floor);
  const tk = ticks(lo, hi, 4).filter(v => o.cap == null || v <= o.cap); lo = Math.min(lo, tk[0]); hi = Math.max(hi, tk[tk.length - 1]);
  const X = i => L + (n < 2 ? 0 : i / (n - 1)) * (w - L - R), Y = v => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const path = vals => { let d = '', pen = false; vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; }); return d; };
  const fmt = o.fmt || nInt, tick = o.tick || nK;
  let g = '';
  for (const v of tk) g += `<line class="dz-grid-l" x1="${L}" x2="${w - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="dz-ax" x="${L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${tick(v)}</text>`;
  const every = n > 12 ? 5 : n > 6 ? 2 : 1;
  o.years.forEach((y, i) => { if (y % every === 0) g += `<text class="dz-ax" x="${X(i).toFixed(1)}" y="${h - 5}" text-anchor="middle">${y}</text>`; });
  if (o.band) {
    const up = [], dn = [];
    o.band.hi.forEach((v, i) => { if (v != null && o.band.lo[i] != null) { up.push(X(i).toFixed(1) + ',' + Y(v).toFixed(1)); dn.unshift(X(i).toFixed(1) + ',' + Y(o.band.lo[i]).toFixed(1)); } });
    if (up.length > 1) g += `<polygon points="${up.concat(dn).join(' ')}" fill="${o.band.color}" opacity=".16"/>`;
  }
  if (o.split != null) g += `<line class="dz-split" x1="${X(o.split).toFixed(1)}" x2="${X(o.split).toFixed(1)}" y1="${T}" y2="${h - B}"/><text class="dz-ax" x="${(X(o.split) + 6).toFixed(1)}" y="${T + 9}">${t('dz.fc')}</text>`;
  for (const s of o.series) g += `<path d="${path(s.vals)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${s.dash ? ' stroke-dasharray="5 4"' : ''}/>`;
  g += `<line class="dz-mark" y1="${T}" y2="${h - B}" style="display:none"/><line class="dz-cross" y1="${T}" y2="${h - B}" style="display:none"/>`;
  o.series.forEach(s => { g += `<circle class="dz-dot" r="4" fill="${s.color}" stroke="#fff" stroke-width="1.5" style="display:none"/>`; });
  el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.label || '')}">${g}<rect x="${L}" y="${T}" width="${w - L - R}" height="${h - T - B}" fill="transparent"/></svg>`;
  const svg = el.firstChild, cross = svg.querySelector('.dz-cross'), dots = [...svg.querySelectorAll('.dz-dot')], mark = svg.querySelector('.dz-mark');
  svg.onmousemove = e => {
    const r = svg.getBoundingClientRect(), i = clamp(Math.round((e.clientX - r.left - L) / (w - L - R) * (n - 1)), 0, n - 1), x = X(i).toFixed(1);
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.style.display = '';
    const rows = [String(o.years[i]) + (o.split != null && i > o.split ? ' · ' + t('dz.fc') : '')];
    o.series.forEach((s, j) => { const v = s.vals[i]; if (v == null) { dots[j].style.display = 'none'; return; } dots[j].setAttribute('cx', x); dots[j].setAttribute('cy', Y(v).toFixed(1)); dots[j].style.display = ''; if (!(s.dash && o.split != null && i <= o.split)) rows.push(s.name + ': ' + fmt(v)); });
    if (o.band && o.band.lo[i] != null && o.split != null && i > o.split) rows.push(t('dz.pop.range', { a: fmt(o.band.lo[i]), b: fmt(o.band.hi[i]) }));
    tip(rows.length > 1 ? rows.join('\n') : '', e.clientX, e.clientY);
  };
  svg.onmouseleave = () => { cross.style.display = 'none'; dots.forEach(d => { d.style.display = 'none'; }); tip(''); };
  el._mark = y => { const i = y - o.years[0]; if (y == null || i < 0 || i > n - 1) { mark.style.display = 'none'; return; } const x = X(i).toFixed(1); mark.setAttribute('x1', x); mark.setAttribute('x2', x); mark.style.display = ''; };
  if (o.mark != null) el._mark(o.mark);
}

// columns per year; o: { years, vals, color, h, fmt, tick, name }
function colChart(el, o) {
  const w = el.clientWidth; if (!w) return;
  const vals = o.vals || [], ok = vals.filter(v => v != null); if (!ok.length) return nodata(el);
  const h = o.h || 110, L = o.left || 46, R = 6, T = 8, B = 20, n = o.years.length;
  let lo = Math.min(0, ...ok), hi = Math.max(0, ...ok); if (hi === lo) hi = lo + 1;
  const tk = ticks(lo, hi, 3); lo = Math.min(lo, tk[0]); hi = Math.max(hi, tk[tk.length - 1]);
  const bw = (w - L - R) / n, bar = Math.max(2, Math.min(34, bw * 0.7)), Y = v => T + (1 - (v - lo) / (hi - lo)) * (h - T - B), fmt = o.fmt || nInt, tick = o.tick || nK;
  let g = '';
  for (const v of tk) g += `<line class="${v === 0 ? 'dz-zero' : 'dz-grid-l'}" x1="${L}" x2="${w - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="dz-ax" x="${L - 7}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${tick(v)}</text>`;
  const every = n > 12 ? 5 : n > 8 ? 2 : 1;
  o.years.forEach((y, i) => {
    const x = L + i * bw + (bw - bar) / 2, v = vals[i];
    if (y % every === 0 || i === n - 1 && n > 12) g += `<text class="dz-ax" x="${(x + bar / 2).toFixed(1)}" y="${h - 5}" text-anchor="middle">${y}</text>`;
    if (v == null) return;
    const y0 = Y(0), y1 = Y(v), top = Math.min(y0, y1), hh = Math.max(1, Math.abs(y1 - y0));
    g += `<rect class="dz-col" x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bar.toFixed(1)}" height="${hh.toFixed(1)}" rx="2" fill="${o.color}" data-tip="${esc(y + '\n' + (o.name ? o.name + ': ' : '') + fmt(v))}"/>`;
  });
  el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.name || '')}">${g}</svg>`;
}

// horizontal bars; rows: [{ d, label, v, text, tip }]; o: { ref, refText, color, plain, wide }
function barsH(el, rows, o = {}) {
  const vs = rows.map(r => r.v).filter(v => v != null);
  if (!vs.length) return nodata(el);
  const lo = Math.min(0, ...vs), hi = Math.max(0, ...vs, o.ref ?? 0), span = hi - lo || 1, zero = (0 - lo) / span * 100;
  const refX = o.ref == null ? null : (o.ref - lo) / span * 100, wide = o.wide ? ' wide' : '';
  let h = refX == null ? '' : `<div class="dz-refcap${wide}"><span></span><div><span style="left:${refX.toFixed(2)}%">${esc(o.refText)}</span></div><span></span></div>`;
  for (const r of rows) {
    const a = r.v == null ? 0 : Math.min(zero, (r.v - lo) / span * 100), wd = r.v == null ? 0 : Math.abs((r.v - lo) / span * 100 - zero);
    const sel = r.d != null && r.d === S.sel;
    h += `<div class="dz-brow${wide}${o.plain ? ' plain' : ''}${sel ? ' sel' : ''}"${o.plain ? '' : ` data-d="${r.d}" role="button" tabindex="0"`} data-tip="${esc(r.tip || '')}">
      <span class="dz-bl">${esc(r.label)}</span>
      <span class="dz-bt">${r.v == null ? '' : `<i style="left:${a.toFixed(2)}%;width:${wd.toFixed(2)}%;background:${sel ? INK : r.color || o.color}"></i>`}${refX == null ? '' : `<b style="left:${refX.toFixed(2)}%"></b>`}</span>
      <span class="dz-bv">${esc(r.text)}</span></div>`;
  }
  el.innerHTML = h;
}

// ---------------------------------------------------------------- skeleton
const card = (id, cls, sub = true) => `<div class="dz-card ${cls}" id="${id}"><h3></h3>${sub ? '<p class="dz-s"></p>' : ''}<div class="dz-body"></div><p class="dz-src"></p></div>`;
function build() {
  const ds = DD.districts.map((d, i) => [i, dShort(d)]).sort((a, b) => a[1].localeCompare(b[1], lang()));
  const inds = GROUPS.map(g => `<optgroup label="${esc(t('dz.g.' + g))}">${Object.keys(IND).filter(k => IND[k].g === g).map(k => `<option value="${k}"${k === S.ind ? ' selected' : ''}>${esc(t('dz.i.' + k))}</option>`).join('')}</optgroup>`).join('');
  const chip = k => (['power', 'parking', 'metro'].includes(k) && !(DD.overlay[k] && DD.overlay[k].length) ? '' : `<button type="button" class="dz-chip" data-ov="${k}" aria-pressed="${S.on[k]}"${k === 'up' && !UP ? ' hidden' : ''}><i style="background:${OVC[k]}"></i>${esc(t('dz.l.' + k))}</button>`);
  const Y = DD.years, y0 = Y.pop[0], y1 = Y.fc[Y.fc.length - 1];
  root.innerHTML = `<div class="dz-wrap">
  <div class="dz-head">
    <div><h1>${esc(t('dz.title'))}</h1><p>${esc(t('dz.sub'))}</p></div>
    <div class="dz-ctl">
      <label for="dzSel">${esc(t('dz.place'))}</label>
      <select id="dzSel"><option value="-1">${esc(t('dz.city'))}</option>${ds.map(([i, n]) => `<option value="${i}"${i === S.sel ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <button type="button" class="dz-btn" data-act="reset"${S.sel < 0 ? ' hidden' : ''}>${esc(t('dz.reset'))}</button>
      <button type="button" class="dz-btn" data-act="open"${S.sel < 0 ? ' hidden' : ''}>${esc(t('dz.openmap'))}</button>
      <button type="button" class="dz-btn dark" data-act="upload" title="${esc(t('dz.upload.hint'))}">${esc(t('dz.upload'))}</button>
      <input type="file" id="dzFile" accept=".geojson,.json,.csv,.txt" hidden>
      <div class="dz-err" id="dzErr" role="alert"></div>
    </div>
  </div>
  <div class="dz-grid">
    ${[0, 1, 2, 3, 4, 5].map(i => `<div class="dz-card dz-kpi dz-c2" id="dzK${i}"></div>`).join('')}
    <div class="dz-card dz-c12" id="dzUp" hidden></div>
    <div class="dz-card dz-c7" id="dzMap">
      <div class="dz-maphead"><div><h3>${esc(t('dz.map.title'))}</h3><p>${esc(t('dz.map.sub'))}</p></div>
        <div class="dz-ctl"><label for="dzInd">${esc(t('dz.ind'))}</label><select id="dzInd">${inds}</select></div></div>
      <div class="dz-stage"><canvas id="dzCv" aria-label="${esc(t('dz.map.title'))}"></canvas><div class="dz-yearbig" id="dzYB"></div><div class="dz-scale" id="dzScale"></div></div>
      <div class="dz-time" id="dzTime"><button type="button" class="dz-btn" data-act="play" title="${esc(t('dz.play.tip'))}">${esc(t('dz.play'))}</button>
        <span class="dz-yl">${y0}</span><input type="range" id="dzYear" min="${y0}" max="${y1}" step="1" value="${Math.round(S.year)}" aria-label="${esc(t('dz.year'))}"><span class="dz-yl">${y1}</span></div>
      <div class="dz-chips"><span>${esc(t('dz.layers'))}</span>${['school', 'kindergarten', 'clinic', 'power', 'parking', 'metro', 'up'].map(chip).join('')}</div>
      <p class="dz-src">${esc(t('dz.map.src'))} ${esc(t('dz.yearnote'))}</p>
    </div>
    ${card('dzBars', 'dz-c5')}
    ${card('dzPop', 'dz-c7', false)}
    ${card('dzVital', 'dz-c5', false)}
    ${card('dzWalk', 'dz-c6')}
    ${card('dzLoad', 'dz-c6')}
    ${card('dzShift', 'dz-c4', false)}
    ${card('dzBuilt', 'dz-c4', false)}
    ${card('dzAge', 'dz-c4 dz-wide', false)}
    ${card('dzGas', 'dz-c4', false)}
    ${card('dzHealth', 'dz-c4', false)}
    ${card('dzOut', 'dz-c4 dz-wide')}
    ${card('dzOsm', 'dz-c7', false)}
    ${card('dzNew', 'dz-c5')}
  </div></div><div class="dz-tip" role="status"></div>`;
  tipEl = root.lastElementChild;
  initStage();
}
const head = (id, key, place, sub) => {
  const c = $('#' + id); c.firstElementChild.innerHTML = esc(t(key)) + (place ? ` <span style="color:var(--ink-3);font-weight:500">· ${esc(nm(cur()))}</span>` : '');
  const s = $('.dz-s', c); if (s && sub != null) s.textContent = sub;
  return [$('.dz-body', c), $('.dz-src', c)];
};

// ---------------------------------------------------------------- panels
function rKpis() {
  const r = cur(), c = DD.city, d = S.sel >= 0, of = (a, b) => (d && b ? t('dz.ofcity', { p: pct(a / b) }) : ''), vs = v => (d ? t('dz.vscity', { v }) : '');
  const tiles = [
    ['dz.k.pop', nInt(r.pop), '', of(r.pop, c.pop), t('dz.k.pop.n')],
    ['dz.k.dens', nInt(r.density), t('dz.perkm'), vs(nInt(c.density)), t('dz.k.dens.n', { a: n1(r.area) })],
    ['dz.k.kids', nK(r.kids717), '', of(r.kids717, c.kids717), t('dz.k.kids.n', { p: pct(r.share717) })],
    ['dz.k.far', pct(r.far.school), '', vs(pct(c.far.school)), t('dz.k.far.n', { n: nK(r.far.school * r.pop) })],
    ['dz.k.shift', pct(r.shift2), '', vs(pct(c.shift2)), t('dz.k.shift.n', { n: nInt((r.shift[1] || 0) + (r.shift[2] || 0)) })],
    ['dz.k.new', nInt(r.new_ha), t('dz.ha'), of(r.new_ha, c.new_ha), t('dz.k.new.n', { p: pct(r.new_share) })],
  ];
  tiles.forEach((x, i) => { $('#dzK' + i).innerHTML = `<div class="dz-kl">${esc(t(x[0]))}</div><div class="dz-kv">${esc(x[1])}${x[2] ? `<small>${esc(x[2])}</small>` : ''}</div><div class="dz-kc">${esc(x[3])}</div><div class="dz-kn">${esc(x[4])}</div>`; });
}

function rBars() {
  const ind = IND[S.ind], y = Math.round(S.year), c = DD.city, [body, src] = head('dzBars', 'dz.bars.title', false, t('dz.i.' + S.ind) + (ind.timed ? ' · ' + y + (y > 2026 ? ' · ' + t('dz.fc') : '') : ''));
  const tot = ind.sum ? ind.get(c, y) : null;
  const rows = DD.districts.map((r, i) => { const v = ind.get(r, y); return { d: i, label: dShort(r), v, text: v == null ? '—' : ind.fmt(v), tip: full(r) + '\n' + t('dz.i.' + S.ind) + ': ' + (v == null ? t('dz.nodata') : ind.fmt(v)) + (tot && v != null ? '\n' + t('dz.ofcity', { p: pct(v / tot) }) : '') }; })
    .sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity));
  const ref = ind.sum ? null : ind.get(c, y);
  barsH(body, rows, { ref, refText: ref == null ? '' : t('dz.cityval') + ' ' + ind.fmt(ref), color: ind.ramp[3], wide: true });
  src.textContent = t('dz.bars.sub');
}

function rPop() {
  const r = cur(), Y = DD.years, years = [...Y.pop, ...Y.fc], nh = Y.pop.length, nf = Y.fc.length, li = lastIdx(r.pop_hist), [body, src] = head('dzPop', 'dz.pop.title', true);
  const pad = n => Array(n).fill(null), lv = r.pop_hist[li];
  const act = [...r.pop_hist, ...pad(nf)], fc = [...pad(nh - 1), lv, ...r.fc.mid], lo = [...pad(nh - 1), lv, ...r.fc.lo], hi = [...pad(nh - 1), lv, ...r.fc.hi];
  body.innerHTML = `<div id="dzPopC"></div><div class="dz-legend"><span><i style="border-color:${S1}"></i>${esc(t('dz.fact'))} <b>${Y.pop[li]}: ${nInt(lv)}</b></span><span><i class="dash" style="border-color:${S1}"></i>${esc(t('dz.fc'))} <b>${Y.fc[nf - 1]}: ≈ ${nK(r.fc.mid[nf - 1])}</b></span><span><i class="band" style="background:${S1}"></i>${esc(t('dz.pop.range', { a: nK(r.fc.lo[nf - 1]), b: nK(r.fc.hi[nf - 1]) }))}</span></div>`;
  lineChart($('#dzPopC'), { years, h: 250, split: nh - 1, mark: IND[S.ind].timed ? Math.round(S.year) : null, label: t('dz.pop.title'),
    series: [{ name: t('dz.k.pop'), vals: act, color: S1 }, { name: t('dz.k.pop') + ' (' + t('dz.fc') + ')', vals: fc, color: S1, dash: true }], band: { lo, hi, color: S1 } });
  const f = r.fc;
  src.textContent = (r.id ? t('dz.pop.method', { a: f.window[0], b: f.window[1], r: n1(f.rate), lo: n1(f.rate_lo), hi: n1(f.rate_hi) }) : t('dz.pop.method.city'))
    + (r.series_start > Y.pop[0] ? ' ' + t('dz.pop.start', { y: r.series_start }) : '') + ' ' + t('dz.pop.src');
}

function rVital() {
  const r = cur(), Y = DD.years.vital, [body, src] = head('dzVital', 'dz.vital.title', true);
  const one = (k, key) => { const i = lastIdx(r[k]); return `<div class="dz-mini"><h4>${esc(t(key))}<span>${i < 0 ? '—' : Y[i] + ': ' + (k === 'mig' && r[k][i] > 0 ? '+' : '') + nInt(r[k][i])}</span></h4><div data-k="${k}"></div></div>`; };
  body.innerHTML = `<div class="dz-trio">${one('births', 'dz.vital.births')}${one('deaths', 'dz.vital.deaths')}${one('mig', 'dz.vital.mig')}</div>`;
  for (const [k, key] of [['births', 'dz.vital.births'], ['deaths', 'dz.vital.deaths'], ['mig', 'dz.vital.mig']]) colChart($(`[data-k="${k}"]`, body), { years: Y, vals: r[k], color: BLUE[3], h: 86, name: t(key) });
  src.textContent = t('dz.vital.src');
}

const WALK = [['school', 'dz.walk.school'], ['kindergarten', 'dz.walk.kindergarten'], ['clinic', 'dz.walk.clinic'], ['park', 'dz.walk.park'], ['any', 'dz.walk.any']];
function rWalk() {
  const [body, src] = head('dzWalk', 'dz.walk.title', false, t('dz.walk.sub'));
  const val = (r, k) => 100 * (k === 'any' ? r.far_any : r.far[k]), cls = v => (v < 10 ? 0 : v < 20 ? 1 : v < 30 ? 2 : v < 45 ? 3 : 4);
  const row = (r, i) => `<tr class="dz-mrow${i === S.sel ? ' sel' : ''}${i < 0 ? ' city' : ''}"${i < 0 ? '' : ` data-d="${i}" tabindex="0" role="button"`}><td>${esc(i < 0 ? t('dz.city') : dShort(r))}</td>${WALK.map(([k, key]) => { const v = val(r, k), c = cls(v); return `<td style="background:${RED[c]}"${c > 2 ? ' class="lt"' : ''} data-tip="${esc(full(r) + '\n' + t(key) + ': ' + p1(v) + '\n≈ ' + nK(v / 100 * r.pop) + ' ' + t('dz.people'))}">${n1(v)}</td>`; }).join('')}</tr>`;
  const rows = DD.districts.map((r, i) => [r, i]).sort((a, b) => b[0].far_any - a[0].far_any);
  body.innerHTML = `<table class="dz-mx"><thead><tr><th>${esc(t('dz.district'))}</th>${WALK.map(([, key]) => `<th>${esc(t(key))}, %</th>`).join('')}</tr></thead><tbody>${rows.map(([r, i]) => row(r, i)).join('')}${row(DD.city, -1)}</tbody></table>`;
  src.textContent = t('dz.walk.src');
}

function rLoad() {
  const [body, src] = head('dzLoad', 'dz.load.title', false, t('dz.load.sub'));
  const all = [...DD.districts.map((r, i) => [r, i]).sort((a, b) => (b[0].load ?? 0) - (a[0].load ?? 0)), [DD.city, -1]];
  const vs = all.flatMap(([r]) => [r.load, r.load2030]).filter(v => v != null), lo = Math.min(90, Math.floor(Math.min(...vs) / 10) * 10 - 5), hi = Math.ceil(Math.max(...vs) / 10) * 10 + 5, X = v => ((v - lo) / (hi - lo) * 100).toFixed(2);
  let h = `<div class="dz-refcap wide"><span></span><div><span style="left:${X(100)}%">100%</span></div><span></span></div>`;
  for (const [r, i] of all) {
    const a = r.load, b = r.load2030, ok = a != null && b != null;
    h += `<div class="dz-brow wide${i < 0 ? ' plain' : ''}${i === S.sel ? ' sel' : ''}"${i < 0 ? '' : ` data-d="${i}" role="button" tabindex="0"`} data-tip="${esc(full(r) + '\n' + t('dz.load.now') + ': ' + p1(a) + '\n' + t('dz.load.then') + ': ' + p1(b) + (r.seat_gap2030 > 0 ? '\n' + t('dz.load.gap', { n: nInt(r.seat_gap2030) }) : ''))}">
      <span class="dz-bl"${i < 0 ? ' style="font-weight:600"' : ''}>${esc(i < 0 ? t('dz.city') : dShort(r))}</span>
      <span class="dz-bt"><b style="left:${X(100)}%"></b>${ok ? `<s style="left:${X(Math.min(a, b))}%;width:${(Math.abs(b - a) / (hi - lo) * 100).toFixed(2)}%"></s><u style="left:${X(a)}%"></u><u class="b" style="left:${X(b)}%"></u>` : ''}</span>
      <span class="dz-bv">${ok ? nInt(a) + ' → ' + nInt(b) + '%' : '—'}</span></div>`;
  }
  body.innerHTML = h + `<div class="dz-legend"><span><i class="dot"></i>${esc(t('dz.load.now'))}</span><span><i class="dot b"></i>${esc(t('dz.load.then'))}</span></div>`;
  src.textContent = t('dz.load.src');
}

function rShift() {
  const r = cur(), [body, src] = head('dzShift', 'dz.shift.title', true), sh = r.shift || [], tot = (sh[0] || 0) + (sh[1] || 0) + (sh[2] || 0), col = [BLUE[3], RED[2], RED[4]];
  if (!tot) nodata(body);
  else body.innerHTML = `<div class="dz-stack" role="img" aria-label="${esc(t('dz.shift.title'))}">${sh.map((v, i) => (v ? `<i style="flex:${v} 0 0;background:${col[i]}" data-tip="${esc(t('dz.shift.' + (i + 1)) + '\n' + nInt(v) + ' · ' + pct(v / tot))}"></i>` : '')).join('')}</div>
    ${sh.map((v, i) => `<div class="dz-lrow"><span><i style="background:${col[i]}"></i>${esc(t('dz.shift.' + (i + 1)))}</span><span><b>${nInt(v || 0)}</b><small>${pct((v || 0) / tot)}</small></span></div>`).join('')}`;
  src.textContent = t('dz.shift.src', { n: nInt(r.schools), m: nInt(r.fac.school) });
}

function rBuilt() {
  const r = cur(), Y = DD.years.built, [body, src] = head('dzBuilt', 'dz.built.title', true), sum = a => (a || []).reduce((s, v) => s + (v || 0), 0);
  if (!Y.length) { nodata(body); return; }
  body.innerHTML = `<div class="dz-duo"><div class="dz-mini"><h4>${esc(t('dz.built.apts'))}</h4><div data-k="a"></div></div><div class="dz-mini"><h4>${esc(t('dz.built.seats'))}</h4><div data-k="s"></div></div></div>
    <p class="dz-note">${esc(t('dz.built.sum', { a: Y[0], b: Y[Y.length - 1], x: nInt(sum(r.apts)), y: nInt(sum(r.seats)) }))}</p>`;
  colChart($('[data-k="a"]', body), { years: Y, vals: r.apts, color: BLUE[3], h: 130, name: t('dz.built.apts') });
  colChart($('[data-k="s"]', body), { years: Y, vals: r.seats, color: S2, h: 130, name: t('dz.built.seats') });
  src.textContent = t('dz.built.src');
}

function rAge() {
  const r = cur(), [body, src] = head('dzAge', 'dz.age.title', true), a = r.ages;
  if (!a) nodata(body);
  else {
    const mx = Math.max(...a.male, ...a.female) || 1;
    let h = `<div class="dz-pyr"><div class="hd"><span>${esc(t('dz.age.m'))}</span><span>${esc(t('dz.age.years'))}</span><span>${esc(t('dz.age.f'))}</span></div>`;
    for (let i = DD.ages.length - 1; i >= 0; i--) h += `<div class="dz-prow" data-tip="${esc(DD.ages[i] + ' ' + t('dz.age.years') + '\n' + t('dz.age.m') + ': ' + nInt(a.male[i]) + '\n' + t('dz.age.f') + ': ' + nInt(a.female[i]))}"><div><i style="width:${(a.male[i] / mx * 100).toFixed(1)}%"></i></div><span>${DD.ages[i]}</span><div><i style="width:${(a.female[i] / mx * 100).toFixed(1)}%"></i></div></div>`;
    body.innerHTML = h + '</div>';
  }
  src.textContent = t('dz.age.src');
}

function rGas() {
  const r = cur(), Y = DD.years, [body, src] = head('dzGas', 'dz.gas.title', true);
  if (!Y.gas.length) { nodata(body); return; }
  const heat = Y.gas.map(y => { const i = Y.heating.indexOf(y); return i < 0 ? null : r.heating[i]; });
  body.innerHTML = `<div id="dzGasC"></div><div class="dz-legend"><span><i style="border-color:${S1}"></i>${esc(t('dz.gas.gas'))} <b>${p1(lastOf(r.gas))}</b></span><span><i style="border-color:${S2}"></i>${esc(t('dz.gas.heating'))} <b>${p1(lastOf(r.heating))}</b></span></div>
    ${r.no_gas != null ? `<p class="dz-note">${esc(t('dz.gas.note', { n: nK(r.no_gas) }))}</p>` : ''}`;
  lineChart($('#dzGasC'), { years: Y.gas, h: 190, left: 44, cap: 100, fmt: p1, tick: v => nInt(v) + '%', label: t('dz.gas.title'), series: [{ name: t('dz.gas.gas'), vals: r.gas, color: S1 }, { name: t('dz.gas.heating'), vals: heat, color: S2 }] });
  src.textContent = t('dz.gas.src') + (!r.id && DD.city.gas_weighted ? ' ' + t('dz.gas.w') : '');
}

function rHealth() {
  const r = cur(), Y = DD.years.health, [body, src] = head('dzHealth', 'dz.health.title', true);
  if (!Y.length) { nodata(body); return; }
  body.innerHTML = `<div class="dz-duo"><div class="dz-mini"><h4>${esc(t('dz.health.doctors'))}<span>${nInt(lastOf(r.doctors))}</span></h4><div data-k="d"></div></div><div class="dz-mini"><h4>${esc(t('dz.health.beds'))}<span>${nInt(lastOf(r.beds))}</span></h4><div data-k="b"></div></div></div>
    <p class="dz-note">${esc(t('dz.health.note', { a: n1(r.doctors10k), b: n1(r.beds10k) }))}</p>`;
  colChart($('[data-k="d"]', body), { years: Y, vals: r.doctors, color: BLUE[3], h: 150, name: t('dz.health.doctors') });
  colChart($('[data-k="b"]', body), { years: Y, vals: r.beds, color: BLUE[3], h: 150, name: t('dz.health.beds') });
  src.textContent = t('dz.health.src');
}

function rOut() {
  const r = cur(), o = r.outages, [body, src] = head('dzOut', 'dz.out.title', true, t('dz.out.sub', { p: DD.outage_period }));
  if (!o || !o.n) body.innerHTML = `<div class="dz-empty">${esc(t('dz.out.none'))}</div>`;
  else {
    barsH(body, ['elektr', 'gaz', 'issiqlik', 'suv'].map(k => ({ label: t('dz.out.' + k), v: o[k] || 0, text: nInt(o[k] || 0), tip: t('dz.out.' + k) + ': ' + nInt(o[k] || 0) })), { color: RED[3], plain: true });
    body.insertAdjacentHTML('beforeend', `<p class="dz-note">${esc(t('dz.out.total', { n: nInt(o.n), h: nInt(o.hours) }))}</p>`);
  }
  src.textContent = t('dz.out.src');
}

function rOsm() {
  const r = cur(), o = r.osm, c = $('#dzOsm'); c.hidden = !o; if (!o) return;
  const [body, src] = head('dzOsm', 'dz.osm.title', true), per = v => (r.pop ? `<small>${esc(t('dz.osm.per', { v: n1(v / r.pop * 1e4) }))}</small>` : '');
  const row = (key, v, extra = '', sub = false) => `<div class="dz-orow${sub ? ' sub' : ''}"><span>${esc(t(key))}</span><b>${typeof v === 'number' && !Number.isInteger(v) ? n1(v) : nInt(v)}${extra}</b></div>`;
  const pk = o.power_km, pw = Object.values(pk).reduce((s, v) => s + v, 0), VK = { 220: 'dz.osm.v220', 110: 'dz.osm.v110', 35: 'dz.osm.v35', low: 'dz.osm.vlow', na: 'dz.osm.vna' };
  body.innerHTML = `<div class="dz-osm">
    <div><h4>${esc(t('dz.osm.g.power'))}</h4>${row('dz.osm.power', +pw.toFixed(1))}${DD.v_classes.filter(k => pk[k] > 0).map(k => row(VK[k], pk[k], '', true)).join('')}${o.cable_km > 0 ? row('dz.osm.cable', o.cable_km) : ''}${row('dz.osm.subs', o.subs)}${row('dz.osm.plants', o.plants)}${o.pipe_km > 0 ? row('dz.osm.pipe', o.pipe_km) : ''}</div>
    <div><h4>${esc(t('dz.osm.g.move'))}</h4>${row('dz.osm.parking', o.parking, per(o.parking))}${row('dz.osm.parking_ha', o.parking_ha)}${row('dz.osm.bus_stop', o.bus_stop, per(o.bus_stop))}${row('dz.osm.metro', o.metro)}${row('dz.osm.rail', o.rail)}${row('dz.osm.fuel', o.fuel, per(o.fuel))}${row('dz.osm.charging', o.charging, per(o.charging))}</div>
    <div><h4>${esc(t('dz.osm.g.serv'))}</h4>${row('dz.osm.pharmacy', o.pharmacy, per(o.pharmacy))}${row('dz.osm.hospital', o.hospital, per(o.hospital))}${row('dz.osm.market', o.market, per(o.market))}</div></div>`;
  src.textContent = t('dz.osm.src');
}

function rNew() {
  const r = cur(), [body, src] = head('dzNew', 'dz.new.title', true, t('dz.new.sub'));
  body.innerHTML = '<div></div>';
  colChart(body.firstChild, { years: DD.years.aef, vals: r.new_by_year, color: RED[3], h: 190, fmt: v => n1(v) + ' ' + t('dz.ha'), tick: nInt, name: t('dz.k.new') });
  src.textContent = t('dz.new.src');
}

function rUp() {
  const c = $('#dzUp'), chipEl = $('.dz-chip[data-ov="up"]'); c.hidden = !UP; if (chipEl) chipEl.hidden = !UP;
  if (!UP) return;
  const k = UP.kinds || {}, rows = DD.districts.map((r, i) => ({ label: dShort(r), v: UP.byD[i], text: nInt(UP.byD[i]), tip: full(r) + ': ' + nInt(UP.byD[i]) })).sort((a, b) => b.v - a.v);
  c.innerHTML = `<h3>${esc(t('dz.up.title'))}</h3><div class="dz-body dz-up">
    <div><div class="nm">${esc(UP.name || '—')}</div><div class="big">${esc(t('dz.up.n', { n: nInt(UP.n) }))}</div><div class="dz-note" style="margin-top:4px">${esc(t('dz.up.kinds', { a: nInt(k.point || 0), b: nInt(k.line || 0), c: nInt(k.polygon || 0) }))}</div>
      <dl><dt>${esc(t('dz.up.inside'))}</dt><dd>${nInt(UP.inside)}</dd><dt>${esc(t('dz.up.outside'))}</dt><dd>${nInt(UP.n - UP.inside)}</dd>
      <dt>${esc(t('dz.up.near'))}</dt><dd id="dzNear">${UP.near == null ? esc(t(UP.near === null ? 'dz.up.wait' : 'dz.nodata')) : '≈ ' + nK(UP.near)}</dd></dl>
      <div class="dz-note" id="dzNearN">${UP.near ? esc(t('dz.up.near.n', { p: pct(UP.near / DD.city.pop) })) : ''}</div>
      ${UP.fields && UP.fields.length ? `<div class="dz-note">${esc(t('dz.up.fields'))}: ${esc(UP.fields.slice(0, 8).join(', '))}</div>` : ''}</div>
    <div><h4>${esc(t('dz.up.bydist'))}</h4><div id="dzUpB"></div></div>
    <div class="acts"><button type="button" class="dz-btn dark" data-act="upshow">${esc(t('dz.up.show'))}</button><button type="button" class="dz-btn" data-act="uprm">${esc(t('dz.up.remove'))}</button></div></div>`;
  barsH($('#dzUpB'), rows, { color: INK, plain: true });
}

const PANELS = { kpis: rKpis, bars: rBars, pop: rPop, vital: rVital, walk: rWalk, load: rLoad, shift: rShift, built: rBuilt, age: rAge, gas: rGas, health: rHealth, out: rOut, osm: rOsm, nw: rNew, up: rUp };
const SIZED = ['pop', 'vital', 'built', 'gas', 'health', 'nw'];
const draw1 = k => { try { PANELS[k](); } catch (e) { console.error('dash panel', k, e); } };
function renderAll() { Object.keys(PANELS).forEach(draw1); syncYear(); targets(true); invalidate(); }

// ---------------------------------------------------------------- state changes
function select(i) {
  S.sel = i === S.sel ? -1 : i;
  const sel = $('#dzSel'); if (sel) sel.value = String(S.sel);
  for (const a of ['reset', 'open']) { const b = $(`[data-act="${a}"]`); if (b) b.hidden = S.sel < 0; }
  ['kpis', 'bars', 'pop', 'vital', 'walk', 'load', 'shift', 'built', 'age', 'gas', 'health', 'out', 'osm', 'nw'].forEach(draw1);
  targets(); invalidate();
}
function setInd(k) {
  if (!IND[k]) return;
  S.ind = k; const s = $('#dzInd'); if (s && s.value !== k) s.value = k;
  if (!IND[k].timed) { stopPlay(); S.year = 2026; }
  draw1('bars'); syncYear(); targets(); rScale(); invalidate();
}
function stopPlay() { if (!S.playing) return; S.playing = false; const b = $('[data-act="play"]'); if (b) b.textContent = t('dz.play'); draw1('bars'); }
function togglePlay() {
  if (S.playing) return stopPlay();
  if (!IND[S.ind].timed) setInd('pop');
  const Y = DD.years; if (S.year >= Y.fc[Y.fc.length - 1] - 0.01) S.year = Y.pop[0];
  S.playing = true; M.last = 0; $('[data-act="play"]').textContent = t('dz.pause'); invalidate();
}
function syncYear() {
  const timed = IND[S.ind].timed, y = Math.round(S.year), Y = DD.years, tm = $('#dzTime'), yb = $('#dzYB'), sl = $('#dzYear');
  if (tm) tm.classList.toggle('off', !timed);
  if (sl && +sl.value !== y) sl.value = y;
  if (yb) yb.innerHTML = timed ? `<b>${y}</b>${y > Y.pop[Y.pop.length - 1] ? `<i>${esc(t('dz.fc'))}</i>` : ''}<span>${esc(nm(cur()))}: ${(y > 2026 ? '≈ ' : '') + nK(popAt(cur(), y))}</span>` : '';
  const pc = $('#dzPopC'); if (pc && pc._mark) pc._mark(timed ? y : null);
}
function rScale() {
  const el = $('#dzScale'); if (!el) return;
  const ind = IND[S.ind], d = domain(S.ind);
  el.innerHTML = `<div>${ind.ramp.map(c => `<i style="background:${c}"></i>`).join('')}</div><span><em style="font-style:normal">${esc(ind.fmt(d.lo))}</em><em style="font-style:normal">${esc(ind.fmt(d.hi))}</em></span>`;
}

// ---------------------------------------------------------------- district model on a canvas
function prepGeo() {
  const P = DD.proj, cx = P.width / 2, cy = P.height / 2; let far = 1;
  G = DD.districts.map(d => {
    let ring = d.poly.slice(); const a = ring[0], b = ring[ring.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) ring.pop();
    let area = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; }
    if (area < 0) ring.reverse();                                  // counter-clockwise: the outward normal of an edge (dx, dy) is (dy, -dx)
    const xs = ring.map(p => p[0] - cx), ys = ring.map(p => p[1] - cy);
    for (let i = 0; i < xs.length; i++) far = Math.max(far, Math.hypot(xs[i], ys[i]));
    return { xs, ys, n: xs.length, ax: d.at[0] - cx, ay: d.at[1] - cy, rx: new Float32Array(xs.length), ry: new Float32Array(xs.length), lo: 0, hi: 0,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  M.R = far; M.cx = cx; M.cy = cy;
  M.hc = G.map(() => 0); M.ht = G.map(() => 0); M.col = G.map(() => NO_DATA); M.sx = G.map(g => new Float32Array(g.n)); M.sy = G.map(g => new Float32Array(g.n));
  const pts = (a, step) => { const n = a ? a.length / step | 0 : 0, o = { n, x: new Float32Array(n), y: new Float32Array(n), d: new Int8Array(n) }; for (let i = 0; i < n; i++) { o.x[i] = a[i * step] - cx; o.y[i] = a[i * step + 1] - cy; o.d[i] = a[i * step + 2]; } return o; };
  const O = DD.overlay || {};
  OV = { school: pts(O.school, 3), kindergarten: pts(O.kindergarten, 3), clinic: pts(O.clinic, 3), subs: pts(O.subs, 3), parking: pts(O.parking, 3), metro: pts(O.metro, 3), up: null, power: null };
  if (O.power) {
    const x1 = [], y1 = [], x2 = [], y2 = [], dd = [], cc = [];
    for (const ln of O.power) for (let i = 2; i + 3 < ln.length; i += 2) {
      const ax = ln[i] - cx, ay = ln[i + 1] - cy, bx = ln[i + 2] - cx, by = ln[i + 3] - cy;
      x1.push(ax); y1.push(ay); x2.push(bx); y2.push(by); cc.push(ln[0]); dd.push(districtAt((ax + bx) / 2, (ay + by) / 2));
    }
    OV.power = { n: x1.length, x1, y1, x2, y2, d: dd, c: cc };
  }
}
function inPoly(x, y, xs, ys, n) { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((ys[i] > y) !== (ys[j] > y) && x < (xs[j] - xs[i]) * (y - ys[i]) / (ys[j] - ys[i]) + xs[i]) c = !c; return c; }
function districtAt(x, y) { for (let d = 0; d < G.length; d++) { const b = G[d].box; if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPoly(x, y, G[d].xs, G[d].ys, G[d].n)) return d; } return -1; }

function initStage() {
  const cv = $('#dzCv'); M.cv = cv; M.ctx = cv.getContext('2d'); M.w = 0;
  cv.addEventListener('pointerdown', e => { M.drag = { x: e.clientX, x0: e.clientX, y0: e.clientY, rot: M.rot, moved: false }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    const g = M.drag;
    if (g) { if (Math.abs(e.clientX - g.x0) + Math.abs(e.clientY - g.y0) > 4) { g.moved = true; cv.classList.add('drag'); tip(''); } if (g.moved) { M.rot = g.rot + (e.clientX - g.x0) * 0.008; invalidate(); } return; }
    const r = cv.getBoundingClientRect(), d = pick(e.clientX - r.left, e.clientY - r.top);
    if (d !== M.hover) { M.hover = d; invalidate(); }
    if (d < 0) return tip('');
    const ind = IND[S.ind], rec = DD.districts[d], v = ind.get(rec, S.year);
    tip(full(rec) + '\n' + t('dz.i.' + S.ind) + (ind.timed ? ' · ' + Math.round(S.year) : '') + ': ' + (v == null ? t('dz.nodata') : ind.fmt(v)), e.clientX, e.clientY);
  });
  const up = e => { const g = M.drag; M.drag = null; cv.classList.remove('drag'); if (g && !g.moved && e.type === 'pointerup') { const r = cv.getBoundingClientRect(), d = pick(e.clientX - r.left, e.clientY - r.top); if (d >= 0) select(d); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (M.hover >= 0) { M.hover = -1; invalidate(); } tip(''); });
}
function sizeStage() {
  const cv = M.cv; if (!cv) return false;
  const st = cv.parentElement, w = st.clientWidth, h = st.clientHeight; if (!w || !h) return false;
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  M.w = w; M.h = h; M.dpr = dpr; M.Hmax = Math.min(120, h * 0.27);
  return true;
}
// heights and colours the model should have now
function targets(snap) {
  if (!G.length) return;
  const ind = IND[S.ind], d = domain(S.ind), Hm = M.Hmax || 110;
  DD.districts.forEach((r, i) => {
    const v = ind.get(r, S.year);
    M.ht[i] = v == null ? 0 : Math.max(2, (d.lo < 0 ? 0.15 + 0.85 * (v - d.lo) / (d.hi - d.lo) : v / d.hi) * Hm);
    const c = v == null ? NO_DATA : ind.ramp[classOf(S.ind, v)];
    M.col[i] = S.sel >= 0 && S.sel !== i ? mix(c, '#f8f6f1', 0.6) : c;
    if (snap) M.hc[i] = M.ht[i];
  });
}
const invalidate = () => { if (!M.raf && S.visible) M.raf = requestAnimationFrame(frame); };
function frame(ts) {
  M.raf = 0; if (!S.visible || !M.cv) return;
  if (!M.w && !sizeStage()) return;
  let again = false;
  if (S.playing) {
    const dt = M.last ? Math.min(0.06, (ts - M.last) / 1000) : 0; M.last = ts;
    const end = DD.years.fc[DD.years.fc.length - 1], before = Math.round(S.year);
    S.year = Math.min(end, S.year + dt * 1.8);
    targets(true); if (Math.round(S.year) !== before || S.year >= end) syncYear();
    if (S.year >= end) stopPlay(); else again = true;
  } else for (let i = 0; i < M.hc.length; i++) { const dl = M.ht[i] - M.hc[i]; if (Math.abs(dl) > 0.4) { M.hc[i] += dl * 0.24; again = true; } else M.hc[i] = M.ht[i]; }
  paint();
  if (again) invalidate();
}
// keep the part of a polygon with y <= c (below) or y >= c
function clipY(xs, ys, c, below) {
  const ox = [], oy = [], n = xs.length;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1, y1 = ys[i], y2 = ys[j], in1 = below ? y1 <= c : y1 >= c, in2 = below ? y2 <= c : y2 >= c;
    if (in1) { ox.push(xs[i]); oy.push(y1); }
    if (in1 !== in2) { ox.push(xs[i] + (c - y1) / (y2 - y1) * (xs[j] - xs[i])); oy.push(c); }
  }
  return [ox, oy];
}
const NB = 44, TILT = 0.52;
// Painter's order that holds for any shapes: the ground is cut into depth bands drawn far to near; inside a band the walls go
// first and the tops follow from low to high (a higher flat face can hide a lower one, never the other way round).
function paint() {
  const { ctx, w, h, dpr } = M, cs = Math.cos(M.rot), sn = Math.sin(M.rot), R = M.R, Hm = M.Hmax;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const s = Math.min((w - 36) / (2 * R), (h - Hm - 34) / (2 * R * TILT)), ox = w / 2, oy = (h - (2 * R * TILT * s + Hm)) / 2 + Hm + R * TILT * s;
  const SX = x => ox + s * x, SY = y => oy - s * TILT * y;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  G.forEach((g, d) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < g.n; i++) { const x = g.xs[i] * cs - g.ys[i] * sn, y = g.xs[i] * sn + g.ys[i] * cs; g.rx[i] = x; g.ry[i] = y; if (y < lo) lo = y; if (y > hi) hi = y; M.sx[d][i] = SX(x); M.sy[d][i] = SY(y); }
    g.lo = lo; g.hi = hi;
    for (let i = 0; i < g.n; i++) i ? ctx.lineTo(M.sx[d][i], M.sy[d][i] + 2) : ctx.moveTo(M.sx[d][i], M.sy[d][i] + 2);
    ctx.closePath();
  });
  ctx.fillStyle = '#e6e0d3'; ctx.fill();
  // overlays into bands
  const dB = 2 * R / NB, band = y => clamp(Math.floor((R - y) / dB), 0, NB - 1), bk = {};
  const kinds = ['parking', 'school', 'kindergarten', 'clinic', 'metro', 'up'].filter(k => S.on[k] && OV[k] && OV[k].n);
  for (const k of kinds) { const o = OV[k], b = bk[k] = Array.from({ length: NB }, () => []); for (let i = 0; i < o.n; i++) b[band(o.x[i] * sn + o.y[i] * cs)].push(i); }
  if (S.on.power && OV.subs && OV.subs.n) { const o = OV.subs, b = bk.subs = Array.from({ length: NB }, () => []); for (let i = 0; i < o.n; i++) b[band(o.x[i] * sn + o.y[i] * cs)].push(i); }
  let pwr = null;
  if (S.on.power && OV.power) { const o = OV.power; pwr = Array.from({ length: NB }, () => []); for (let i = 0; i < o.n; i++) pwr[band((o.x1[i] + o.x2[i]) / 2 * sn + (o.y1[i] + o.y2[i]) / 2 * cs)].push(i); }
  const hOf = d => (d >= 0 ? M.hc[d] : 0);
  for (let b = 0; b < NB; b++) {
    const hi = R - b * dB, lo = hi - dB, pieces = [];
    for (let d = 0; d < G.length; d++) {
      const g = G[d]; if (g.lo >= hi || g.hi <= lo) continue;
      let px = g.rx, py = g.ry;
      if (g.hi > hi) [px, py] = clipY(px, py, hi, true);
      if (g.lo < lo && px.length) [px, py] = clipY(px, py, lo, false);
      if (px.length > 2) pieces.push({ d, px, py, n: px.length, hp: M.hc[d] });
    }
    // walls: only the edges of the real outline that face the viewer (they run left to right on a counter-clockwise ring)
    for (const p of pieces) {
      if (p.hp < 0.6) continue;
      const col = M.col[p.d];
      for (let side = 0; side < 2; side++) {
        ctx.beginPath(); let any = false;
        for (let i = 0; i < p.n; i++) {
          const j = i + 1 === p.n ? 0 : i + 1, x1 = p.px[i], y1 = p.py[i], x2 = p.px[j], y2 = p.py[j];
          if (x2 - x1 <= 1e-4 || (y1 === hi && y2 === hi) || (y1 === lo && y2 === lo) || (y2 - y1 < 0 ? 0 : 1) !== side) continue;
          const X1 = SX(x1), Y1 = SY(y1), X2 = SX(x2), Y2 = SY(y2);
          ctx.moveTo(X1, Y1); ctx.lineTo(X2, Y2); ctx.lineTo(X2, Y2 - p.hp); ctx.lineTo(X1, Y1 - p.hp); ctx.closePath(); any = true;
        }
        if (any) { const c = mix(col, INK, side ? 0.2 : 0.34); ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = 0.8; ctx.fill(); ctx.stroke(); }
      }
    }
    pieces.sort((a, c) => a.hp - c.hp);
    for (const p of pieces) {
      const col = M.col[p.d];
      ctx.beginPath(); for (let i = 0; i < p.n; i++) { const X = SX(p.px[i]), Y = SY(p.py[i]) - p.hp; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); } ctx.closePath();
      ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.fill(); ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < p.n; i++) {
        const j = i + 1 === p.n ? 0 : i + 1; if ((p.py[i] === hi && p.py[j] === hi) || (p.py[i] === lo && p.py[j] === lo)) continue;
        ctx.moveTo(SX(p.px[i]), SY(p.py[i]) - p.hp); ctx.lineTo(SX(p.px[j]), SY(p.py[j]) - p.hp);
      }
      const selq = p.d === S.sel, hov = p.d === M.hover;
      ctx.strokeStyle = selq ? INK : hov ? '#5f5b53' : 'rgba(255,255,255,.95)'; ctx.lineWidth = selq ? 1.8 : hov ? 1.3 : 1; ctx.stroke();
    }
    // objects that stand on the tops of this band
    if (pwr && pwr[b].length) {
      const o = OV.power;
      for (const wd of [1, 1.9]) { ctx.beginPath(); let any = false; for (const i of pwr[b]) { if ((o.c[i] < 2 ? 1.9 : 1) !== wd) continue; const hh = hOf(o.d[i]); ctx.moveTo(SX(o.x1[i] * cs - o.y1[i] * sn), SY(o.x1[i] * sn + o.y1[i] * cs) - hh); ctx.lineTo(SX(o.x2[i] * cs - o.y2[i] * sn), SY(o.x2[i] * sn + o.y2[i] * cs) - hh); any = true; } if (any) { ctx.strokeStyle = 'rgba(29,29,27,.82)'; ctx.lineWidth = wd; ctx.stroke(); } }
    }
    if (bk.subs && bk.subs[b].length) { const o = OV.subs; ctx.fillStyle = INK; ctx.beginPath(); for (const i of bk.subs[b]) { const X = SX(o.x[i] * cs - o.y[i] * sn), Y = SY(o.x[i] * sn + o.y[i] * cs) - hOf(o.d[i]); ctx.rect(X - 2, Y - 2, 4, 4); } ctx.fill(); }
    for (const k of kinds) {
      const list = bk[k][b]; if (!list.length) continue;
      const o = OV[k], many = o.n > 4000, r = k === 'parking' ? 1.5 : k === 'metro' ? 3.2 : 2.5;
      ctx.beginPath();
      for (const i of list) {
        const X = SX(o.x[i] * cs - o.y[i] * sn), Y = SY(o.x[i] * sn + o.y[i] * cs) - hOf(o.d[i]);
        if (k === 'up') { if (many) ctx.rect(X - 1.2, Y - 1.2, 2.4, 2.4); else { ctx.moveTo(X, Y - 4); ctx.lineTo(X + 4, Y); ctx.lineTo(X, Y + 4); ctx.lineTo(X - 4, Y); ctx.closePath(); } } else { ctx.moveTo(X + r, Y); ctx.arc(X, Y, r, 0, 6.2832); }
      }
      if (k === 'parking') { ctx.fillStyle = 'rgba(95,91,83,.75)'; ctx.fill(); continue; }
      if (!(k === 'up' && many)) { ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.6; ctx.stroke(); }
      ctx.fillStyle = OVC[k]; ctx.fill();
      if (k === 'metro') { ctx.beginPath(); for (const i of list) { const X = SX(o.x[i] * cs - o.y[i] * sn), Y = SY(o.x[i] * sn + o.y[i] * cs) - hOf(o.d[i]); ctx.moveTo(X + 1.2, Y); ctx.arc(X, Y, 1.2, 0, 6.2832); } ctx.fillStyle = '#fff'; ctx.fill(); }
    }
  }
  // names
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.fillStyle = INK;
  const small = w < 560;
  G.forEach((g, d) => {
    const X = SX(g.ax * cs - g.ay * sn), Y = SY(g.ax * sn + g.ay * cs) - M.hc[d];
    ctx.font = `${d === S.sel ? 700 : 600} ${small ? 10 : 11.5}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
    const label = dShort(DD.districts[d]); ctx.globalAlpha = S.sel >= 0 && S.sel !== d ? 0.55 : 1;
    ctx.strokeText(label, X, Y); ctx.fillText(label, X, Y);
  });
  ctx.globalAlpha = 1;
}
// the district whose top is under the pointer: among the tops that contain the point the highest one is the visible one
function pick(x, y) {
  let best = -1, bh = -1;
  for (let d = 0; d < G.length; d++) if (M.hc[d] > bh && inPoly(x, y + M.hc[d], M.sx[d], M.sy[d], G[d].n)) { best = d; bh = M.hc[d]; }
  return best;
}

// ---------------------------------------------------------------- the user's own file
function onUploaded(res) {
  const tok = ++upToken;
  if (!res || !res.fc) { UP = null; OV.up = null; rUp(); invalidate(); return; }
  const P = DD.proj, fs = res.fc.features, n = fs.length, o = { n, x: new Float32Array(n), y: new Float32Array(n), d: new Int8Array(n) }, byD = DD.districts.map(() => 0);
  let inside = 0;
  for (let i = 0; i < n; i++) {
    const a = anchorOf(fs[i]), x = (a[0] - P.w) * P.kx - M.cx, y = (a[1] - P.s) * P.ky - M.cy, d = districtAt(x, y);
    o.x[i] = x; o.y[i] = y; o.d[i] = d; if (d >= 0) { byD[d]++; inside++; }
  }
  OV.up = o; S.on.up = true;
  UP = { name: res.name, n, kinds: res.kinds, fields: res.fields, byD, inside, near: null };
  const ch = $('.dz-chip[data-ov="up"]'); if (ch) ch.setAttribute('aria-pressed', 'true');
  rUp(); invalidate();
  nearResidents(res.fc, tok).then(v => { if (tok !== upToken || !UP) return; UP.near = v; rUp(); }, () => { if (tok === upToken && UP) { UP.near = undefined; rUp(); } });
}
// residents of the 90 m cells that lie within 500 m of any vertex of the uploaded objects (census totals spread by the building model)
async function nearResidents(fc, tok) {
  if (!CELLS) CELLS = await (await fetch(new URL('../data/tk/cells.json', import.meta.url))).json();
  const P = DD.proj, grid = new Map(); let left = 300000;
  const add = c => { if (left-- <= 0) return; const x = (c[0] - P.w) * P.kx, y = (c[1] - P.s) * P.ky, key = Math.floor(x / 50) * 65536 + Math.floor(y / 50); let a = grid.get(key); if (!a) grid.set(key, a = []); if (a.length < 48) a.push(x, y); };
  const walk = c => { if (typeof c[0] === 'number') add(c); else for (const x of c) if (Array.isArray(x)) walk(x); };
  for (const f of fc.features) if (f.geometry && f.geometry.coordinates) walk(f.geometry.coordinates);
  const byId = {}; DD.districts.forEach(d => { byId[d.id] = d.pop_model ? d.pop / d.pop_model : 1; });
  const k = CELLS.districts.map(id => byId[id] || 1), N = CELLS.pop.length; let sum = 0;
  for (let i = 0; i < N; i++) {
    if (i % 9000 === 8999) { await new Promise(r => setTimeout(r)); if (tok !== upToken) return null; }
    const p = CELLS.pop[i]; if (!p) continue;
    const x = (CELLS.lon[i] - P.w) * P.kx, y = (CELLS.lat[i] - P.s) * P.ky, gx = Math.floor(x / 50), gy = Math.floor(y / 50); let hit = false;
    for (let u = -1; u <= 1 && !hit; u++) for (let v = -1; v <= 1 && !hit; v++) { const a = grid.get((gx + u) * 65536 + gy + v); if (a) for (let q = 0; q < a.length; q += 2) { const dx = a[q] - x, dy = a[q + 1] - y; if (dx * dx + dy * dy <= 2500) { hit = true; break; } } }
    if (hit) sum += p * k[CELLS.di[i]];
  }
  return sum;
}

// ---------------------------------------------------------------- events
function wire() {
  root.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'dzSel') { const v = +el.value; if (v !== S.sel) select(v < 0 ? S.sel : v); } else if (el.id === 'dzInd') setInd(el.value);
    else if (el.id === 'dzFile' && el.files[0]) {
      const err = $('#dzErr'); err.textContent = '';
      readGeoFile(el.files[0]).catch(x => { err.textContent = t('dz.up.e.' + (['empty', 'format', 'nocoords', 'toobig'].includes(x && x.code) ? x.code : 'other')); });
      el.value = '';
    }
  });
  root.addEventListener('input', e => { if (e.target.id !== 'dzYear') return; stopPlay(); S.year = +e.target.value; if (!IND[S.ind].timed) setInd('pop'); else { draw1('bars'); syncYear(); targets(); invalidate(); } });
  root.addEventListener('click', e => {
    const act = e.target.closest('[data-act]'), chip = e.target.closest('.dz-chip'), row = e.target.closest('[data-d]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'reset') select(S.sel); else if (a === 'play') togglePlay(); else if (a === 'upload') $('#dzFile').click();
      else if (a === 'open' && S.sel >= 0) window.dispatchEvent(new CustomEvent('sp:open-district', { detail: { id: DD.districts[S.sel].id } }));
      else if (a === 'upshow' && uploaded.fc) window.dispatchEvent(new CustomEvent('sp:show-on-map', { detail: { fc: uploaded.fc, name: uploaded.name } }));
      else if (a === 'uprm') clearUploaded();
    } else if (chip) { const k = chip.dataset.ov; S.on[k] = !S.on[k]; chip.setAttribute('aria-pressed', String(S.on[k])); invalidate(); } else if (row) select(+row.dataset.d);
  });
  root.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-d]')) { e.preventDefault(); select(+e.target.dataset.d); } });
  root.addEventListener('mousemove', e => { const svg = e.target.closest('svg'); if (e.target === M.cv || (svg && svg.onmousemove)) return; const el = e.target.closest('[data-tip]'); tip(el ? el.dataset.tip : '', e.clientX, e.clientY); });
  root.addEventListener('mouseleave', () => tip(''));
  root.addEventListener('scroll', () => tip(''), { passive: true });
  window.addEventListener('sp:uploaded', e => { if (DD) onUploaded(e.detail); });
  ro = new ResizeObserver(() => { clearTimeout(roTimer); roTimer = setTimeout(resized, 110); }); ro.observe(root);
}
let lastW = 0;
function resized() {
  if (!S.visible || !root || !root.clientWidth) return;
  const had = M.w; sizeStage(); if (!had) targets(true);
  if (root.clientWidth !== lastW) { lastW = root.clientWidth; SIZED.forEach(draw1); syncYear(); }
  invalidate();
}

// ---------------------------------------------------------------- public interface
export async function mountDash(el, opts = {}) {
  if (root) return;
  root = el; root.classList.add('dz');
  if (opts.lang && opts.lang !== lang()) setLang(opts.lang);
  try { const r = await fetch(new URL('../data/tk/dash.json', import.meta.url)); if (!r.ok) throw new Error(r.status); DD = await r.json(); } catch (e) { root.innerHTML = `<div class="dz-wrap"><div class="dz-empty">${esc(t('dz.fail'))}</div></div>`; root = null; return; }
  prepGeo(); S.visible = true; build(); wire(); sizeStage(); lastW = root.clientWidth; renderAll(); rScale();
  if (uploaded.fc) onUploaded(uploaded);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}
export function setDashLang(l) {
  if (l && l !== lang()) setLang(l);
  if (!root || !DD) return;
  const playing = S.playing; stopPlay(); build(); sizeStage(); renderAll(); rScale(); if (playing) togglePlay();
}
export function showDash() { if (!root || !DD) return; S.visible = true; resized(); invalidate(); }
export function hideDash() {
  S.visible = false; S.playing = false; M.drag = null;
  if (M.raf) { cancelAnimationFrame(M.raf); M.raf = 0; }
  clearTimeout(roTimer); tip('');
  const b = root && $('[data-act="play"]'); if (b) b.textContent = t('dz.play');
}

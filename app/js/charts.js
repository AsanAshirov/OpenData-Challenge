// Minimal SVG charts (no dependencies). Thin marks, recessive axes, direct labels, native tooltips.
import { fmtInt, fmt1 } from './model.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Horizontal bars, each row labelled; a reference line can mark capacity.
export function hbars(rows, { width = 380, labelW = 150, refValue = null, refLabel = '' } = {}) {
  const barH = 14, gap = 22, top = refValue != null ? 18 : 4;
  const h = top + rows.length * (barH + gap);
  const max = Math.max(...rows.map(r => r.value || 0), refValue || 0) || 1;
  const x0 = labelW, w = width - labelW - 118, sx = v => x0 + w * v / max;
  let s = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img">`;
  rows.forEach((r, i) => {
    const y = top + i * (barH + gap);
    s += `<text x="0" y="${y + barH - 2}">${esc(r.label)}</text>`;
    s += `<g><title>${esc(r.label)}: ${esc(r.valueLabel ?? fmtInt(r.value))}</title>`;
    s += `<rect x="${x0}" y="${y}" width="${Math.max(2, sx(r.value || 0) - x0)}" height="${barH}" rx="0" fill="${r.color}"/></g>`;
    s += `<text class="val" x="${sx(r.value || 0) + 6}" y="${y + barH - 2}">${esc(r.valueLabel ?? fmtInt(r.value))}</text>`;
  });
  if (refValue != null) {
    const x = sx(refValue);
    s += `<line x1="${x}" x2="${x}" y1="12" y2="${h - 6}" stroke="#1d1d1b" stroke-dasharray="3 3" stroke-width="1"/>`;
    s += `<text x="${x}" y="9" text-anchor="middle" style="fill:#1d1d1b;font-weight:600">${esc(refLabel)}</text>`;
  }
  return s + '</svg>';
}

// Grouped vertical bars: categories x 2 series (district vs country).
export function groupedBars(cats, series, { width = 380, height = 150, fmt = v => fmt1(v * 100) + '%' } = {}) {
  const padB = 22, padT = 16, gw = (width - 10) / cats.length, bw = Math.min(26, gw / (series.length + 1.2));
  const max = Math.max(...series.flatMap(s => s.values)) * 1.15;
  const sy = v => padT + (height - padT - padB) * (1 - v / max);
  let s = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img">`;
  s += `<line class="base" x1="0" x2="${width}" y1="${height - padB}" y2="${height - padB}"/>`;
  cats.forEach((c, i) => {
    const gx = 5 + i * gw + (gw - series.length * (bw + 2)) / 2;
    series.forEach((se, j) => {
      const v = se.values[i], x = gx + j * (bw + 2), y = sy(v);
      s += `<g><title>${esc(se.name)}, ${esc(c)}: ${esc(fmt(v))}</title><rect x="${x}" y="${y}" width="${bw}" height="${height - padB - y}" rx="0" fill="${se.color}"/></g>`;
      if (j === 0) s += `<text class="val" x="${x + bw / 2}" y="${y - 4}" text-anchor="middle">${esc(fmt(v))}</text>`;
    });
    s += `<text x="${5 + i * gw + gw / 2}" y="${height - 6}" text-anchor="middle">${esc(c)}</text>`;
  });
  return s + '</svg>';
}

// Line: history (solid) + projection (dashed) on one axis.
export function lineForecast(hist, proj, { width = 380, height = 160, color = '#d9472b' } = {}) {
  const all = [...hist, ...proj];
  if (all.length < 2) return '';
  const padL = 44, padR = 22, padT = 20, padB = 22;
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) * 0.96, y1 = Math.max(...ys) * 1.03;
  const sx = x => padL + (width - padL - padR) * (x - x0) / (x1 - x0 || 1);
  const sy = y => padT + (height - padT - padB) * (1 - (y - y0) / (y1 - y0 || 1));
  const path = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join('');
  let s = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img">`;
  for (let k = 0; k <= 3; k++) {
    const v = y0 + (y1 - y0) * k / 3, y = sy(v);
    s += `<line class="grid" x1="${padL}" x2="${width - padR}" y1="${y}" y2="${y}"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${fmtInt(v / 1000)}</text>`;
  }
  s += `<text x="${padL + 4}" y="${padT - 8}">тыс. чел.</text>`;
  const step = Math.ceil((x1 - x0) / 6);
  for (let x = x0; x <= x1; x += step) s += `<text x="${sx(x)}" y="${height - 6}" text-anchor="middle">${x}</text>`;
  if (hist.length > 1) s += `<path d="${path(hist)}" fill="none" stroke="${color}" stroke-width="2"/>`;
  if (proj.length) s += `<path d="${path([hist[hist.length - 1] || proj[0], ...proj])}" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="5 4"/>`;
  for (const p of all) s += `<g><title>${p[0]}: ${fmtInt(p[1])}${p[2] ? ' (' + p[2] + ')' : ''}</title><circle cx="${sx(p[0])}" cy="${sy(p[1])}" r="${p[2] ? 5 : 3}" fill="${p[2] ? '#1d1d1b' : color}" stroke="#ffffff" stroke-width="2"/></g>`;
  const last = all[all.length - 1];
  s += `<text class="val" x="${sx(last[0]) - 4}" y="${sy(last[1]) - 9}" text-anchor="end">${fmtInt(last[1])}</text>`;
  return s + '</svg>';
}

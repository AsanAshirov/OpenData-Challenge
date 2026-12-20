// Walking over the street network of Tashkent, in the browser.
// The graph (pipeline/build_tashkent.py) joins the city street graph with OSM footways, paths and courtyard
// service roads; it is stored as CSR arrays: nodes in microdegrees, offsets, neighbours, lengths in decimetres.
export const WALK_SPEED = 80; // metres per minute (≈ 4.8 km/h)
export const BANDS = [{ min: 5, m: 400, color: '#8f2f17' }, { min: 10, m: 800, color: '#d9472b' }, { min: 15, m: 1200, color: '#eba184' }];
const SNAP_SITE = 150; // a facility farther than this from any street is left out, as in the pipeline

export function metres(a, b) {
  const k = Math.PI / 180, x = (b[0] - a[0]) * k * Math.cos((a[1] + b[1]) / 2 * k), y = (b[1] - a[1]) * k;
  return 6371008.8 * Math.hypot(x, y);
}

let graphPromise = null;
export function loadGraph(base = 'data/tk/') {
  graphPromise ||= (async () => {
    const bin = async (f, T) => new T(await (await fetch(base + f, { cache: 'no-cache' })).arrayBuffer());
    const [ll, off, nbr, w] = await Promise.all([bin('graph_nodes.bin', Int32Array), bin('graph_off.bin', Uint32Array), bin('graph_nbr.bin', Uint32Array), bin('graph_w.bin', Uint16Array)]);
    const n = ll.length / 2, G = { n, ll, off, nbr, w };
    // lattice index for "nearest street node"
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { const x = ll[2 * i], y = ll[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const C = 2000, nx = Math.floor((x1 - x0) / C) + 1, ny = Math.floor((y1 - y0) / C) + 1; // 0.002° ≈ 170 × 220 m
    const start = new Uint32Array(nx * ny + 1), cellOf = new Uint32Array(n);
    for (let i = 0; i < n; i++) { const c = Math.floor((ll[2 * i] - x0) / C) + nx * Math.floor((ll[2 * i + 1] - y0) / C); cellOf[i] = c; start[c + 1]++; }
    for (let c = 0; c < nx * ny; c++) start[c + 1] += start[c];
    const fill = start.slice(0, nx * ny), items = new Uint32Array(n);
    for (let i = 0; i < n; i++) items[fill[cellOf[i]]++] = i;
    G.idx = { x0, y0, C, nx, ny, start, items };
    return G;
  })();
  return graphPromise;
}
export const nodeLL = (G, i) => [G.ll[2 * i] / 1e6, G.ll[2 * i + 1] / 1e6];

export function nearestNode(G, p) {
  const { x0, y0, C, nx, ny, start, items } = G.idx;
  const cx = Math.floor((p[0] * 1e6 - x0) / C), cy = Math.floor((p[1] * 1e6 - y0) / C);
  let best = -1, bd = Infinity;
  for (let r = 0; r <= 6; r++) {
    for (let y = cy - r; y <= cy + r; y++) {
      if (y < 0 || y >= ny) continue;
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || x >= nx || (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r)) continue;
        for (let k = start[x + nx * y]; k < start[x + nx * y + 1]; k++) { const i = items[k], d = metres(p, nodeLL(G, i)); if (d < bd) { bd = d; best = i; } }
      }
    }
    if (best >= 0 && bd <= r * 165) break; // nothing in a farther ring can be closer
  }
  return { i: best, d: bd };
}

// binary-heap Dijkstra from one node, stopping at `cap` metres; prev[] lets a route be traced back
export function reach(G, src, cap) {
  const dist = new Float32Array(G.n).fill(Infinity), prev = new Int32Array(G.n).fill(-1), seen = [];
  const heap = [[0, src]]; dist[src] = 0;
  const push = e => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[i] = heap[p]; i = p; } heap[i] = e; };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { let i = 0; const n = heap.length; for (;;) { let l = 2 * i + 1, r = l + 1, m = i;
      if (l < n && heap[l][0] < (m === i ? last[0] : heap[m][0])) m = l;
      if (r < n && heap[r][0] < (m === i ? last[0] : heap[m][0])) m = r;
      if (m === i) break; heap[i] = heap[m]; i = m; } heap[i] = last; }
    return top;
  };
  const { off, nbr, w } = G;
  while (heap.length) {
    const [d, u] = pop(); if (d > dist[u]) continue;
    seen.push(u);
    for (let k = off[u]; k < off[u + 1]; k++) { const v = nbr[k], nd = Math.fround(d + w[k] / 10); if (nd < dist[v] && nd <= cap) { dist[v] = nd; prev[v] = u; push([nd, v]); } }
  }
  return { dist, prev, seen };
}

const bandOf = d => (d <= 400 ? 0 : d <= 800 ? 1 : 2);
function quad(p, q, half, props) {
  const mLon = 1 / (111320 * Math.cos(p[1] * Math.PI / 180)), mLat = 1 / 111320;
  const dx = (q[0] - p[0]) / mLon, dy = (q[1] - p[1]) / mLat, L = Math.hypot(dx, dy) || 1;
  const ox = -dy / L * half * mLon, oy = dx / L * half * mLat;
  return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [[[p[0] + ox, p[1] + oy], [q[0] + ox, q[1] + oy], [q[0] - ox, q[1] - oy], [p[0] - ox, p[1] - oy], [p[0] + ox, p[1] + oy]]] } };
}

// reached street segments as thin quads (so they sit on top of the ground in 3D)
export function reachQuads(G, R, halfWidth = 5) {
  const feats = [], { dist } = R;
  for (const u of R.seen) {
    for (let k = G.off[u]; k < G.off[u + 1]; k++) {
      const v = G.nbr[k]; if (v < u || !(dist[v] < Infinity)) continue;
      feats.push(quad(nodeLL(G, u), nodeLL(G, v), halfWidth, { band: bandOf(Math.max(dist[u], dist[v])) }));
    }
  }
  return { type: 'FeatureCollection', features: feats };
}

// the street node of a facility, cached on the object
function siteNode(G, s) { return s._n || (s._n = nearestNode(G, [s.lon, s.lat])); }
const near = (s, c, r) => Math.abs(s.lat - c[1]) * 111320 <= r && Math.abs(s.lon - c[0]) * 111320 * Math.cos(c[1] * Math.PI / 180) <= r;

// facilities reachable on foot, cumulative counts within 5 / 10 / 15 minutes
export function reachablePois(G, R, sites, center, cap = 1200) {
  const out = { school: [0, 0, 0], kindergarten: [0, 0, 0], clinic: [0, 0, 0] };
  for (const s of sites) {
    if (!out[s.k] || !near(s, center, cap + 200)) continue;
    const sn = siteNode(G, s); if (sn.i < 0 || sn.d > SNAP_SITE) continue;
    const d = R.dist[sn.i] + sn.d; if (!(d <= cap)) continue;
    for (let b = bandOf(d); b < 3; b++) out[s.k][b]++;
  }
  return out;
}
// the same facilities counted by straight-line distance
export function poisWithin(sites, center, r = 1200) {
  const out = { school: 0, kindergarten: 0, clinic: 0 };
  for (const s of sites) if (out[s.k] != null && near(s, center, r) && metres(center, [s.lon, s.lat]) <= r) out[s.k]++;
  return out;
}

// nearest facility of every kind by the street network, with the route to it
export function nearestByKind(G, R, sites, center, cap) {
  const best = {};
  for (const s of sites) {
    if (!near(s, center, cap)) continue;
    const sn = siteNode(G, s); if (sn.i < 0 || sn.d > SNAP_SITE) continue;
    const d = R.dist[sn.i] + sn.d; if (!(d < Infinity)) continue;
    if (!best[s.k] || d < best[s.k].d) best[s.k] = { site: s, d, node: sn.i };
  }
  for (const b of Object.values(best)) {
    const line = [[b.site.lon, b.site.lat]];
    for (let u = b.node; u >= 0; u = R.prev[u]) line.push(nodeLL(G, u));
    b.line = line.reverse(); // from the start to the facility
  }
  return best;
}
// a route as quads; `share` (0..1) keeps only the first part of it, for drawing it step by step
export function routeQuads(routes, share = 1, halfWidth = 3.5) {
  const feats = [];
  for (const [k, b] of Object.entries(routes)) {
    const n = Math.max(1, Math.round((b.line.length - 1) * share));
    for (let i = 0; i < n && i + 1 < b.line.length; i++) feats.push(quad(b.line[i], b.line[i + 1], halfWidth, { k }));
  }
  return { type: 'FeatureCollection', features: feats };
}

// The 15-minute zone of a place as a wave running along the streets.
// The street pieces in reach go to the graphics card once, each corner with its walking distance; every frame
// only the radius changes, so the animation costs the page nothing and the card draws one buffer.
import { nodeLL } from './walk.js';

const VS = `
attribute vec3 a_pos;
attribute float a_d;
uniform mat4 u_matrix;
varying float v_d;
void main() { v_d = a_d; gl_Position = u_matrix * vec4(a_pos, 1.0); }`;
// up to 5 / 10 / 15 minutes: the colours of the walking bands; a light front where the wave is now
const FS = `
precision highp float;
varying float v_d;
uniform float u_r;
uniform float u_a;
void main() {
  if (v_d > u_r) discard;
  vec3 c = v_d <= 400.0 ? vec3(0.561, 0.184, 0.090) : v_d <= 800.0 ? vec3(0.851, 0.278, 0.169) : vec3(0.922, 0.631, 0.518);
  float front = clamp(1.0 - (u_r - v_d) / 160.0, 0.0, 1.0);
  c = mix(c, vec3(1.0, 0.97, 0.88), front * front);
  gl_FragColor = vec4(c * u_a, u_a);
}`;

export function waveLayer(id, visible = () => true) {
  let gl = null, map = null, prog = null, buf = null, loc = null, n = 0, origin = [0, 0, 0];
  let r = 0, raf = 0, data = null, pending = null;
  const M = new Float32Array(16);

  function compile() {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    loc = { p: gl.getAttribLocation(prog, 'a_pos'), d: gl.getAttribLocation(prog, 'a_d'), m: gl.getUniformLocation(prog, 'u_matrix'), r: gl.getUniformLocation(prog, 'u_r'), a: gl.getUniformLocation(prog, 'u_a') };
    buf = gl.createBuffer();
  }
  function upload() {
    if (!gl || !data) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    n = data.length / 4; data = null;
  }

  const layer = {
    id, type: 'custom', renderingMode: '3d',
    onAdd(m, g) { map = m; gl = g; compile(); upload(); },
    onRemove() { if (gl) { gl.deleteBuffer(buf); gl.deleteProgram(prog); } gl = null; },
    render(g, args) {
      if (!n || r <= 0 || !visible()) return;
      // the matrix moved to the centre of the zone in double precision, so the corners stay exact up close
      const P = args.defaultProjectionData.mainMatrix, [ox, oy, oz] = origin;
      for (let i = 0; i < 12; i++) M[i] = P[i];
      for (let i = 0; i < 4; i++) M[12 + i] = P[i] * ox + P[4 + i] * oy + P[8 + i] * oz + P[12 + i];
      g.useProgram(prog);
      g.uniformMatrix4fv(loc.m, false, M);
      g.uniform1f(loc.r, r); g.uniform1f(loc.a, 0.96);
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.enableVertexAttribArray(loc.p); g.vertexAttribPointer(loc.p, 3, g.FLOAT, false, 16, 0);
      g.enableVertexAttribArray(loc.d); g.vertexAttribPointer(loc.d, 1, g.FLOAT, false, 16, 12);
      g.drawArrays(g.TRIANGLES, 0, n);
      g.disableVertexAttribArray(loc.p); g.disableVertexAttribArray(loc.d);
    },
  };

  // the streets reached from the walk `R` (walk.js reach), as quads of half-width `half` metres, two metres above the ground
  function set(G, R, center, half = 7) {
    stop();
    const MC = window.maplibregl.MercatorCoordinate, o = MC.fromLngLat({ lng: center[0], lat: center[1] }, 3);
    origin = [o.x, o.y, o.z];
    const k = o.meterInMercatorCoordinateUnits(), hw = half * k, z = 0;
    const out = [], { dist } = R;
    const put = (x, y, d) => out.push(x, y, z, d);
    for (const u of R.seen) {
      const du = dist[u], pu = MC.fromLngLat(nodeLL(G, u));
      for (let e = G.off[u]; e < G.off[u + 1]; e++) {
        const v = G.nbr[e]; if (v < u || !(dist[v] < Infinity)) continue;
        const dv = dist[v], pv = MC.fromLngLat(nodeLL(G, v));
        const ax = pu.x - o.x, ay = pu.y - o.y, bx = pv.x - o.x, by = pv.y - o.y, L = Math.hypot(bx - ax, by - ay) || 1;
        const nx = -(by - ay) / L * hw, ny = (bx - ax) / L * hw;
        put(ax + nx, ay + ny, du); put(bx + nx, by + ny, dv); put(bx - nx, by - ny, dv);
        put(ax + nx, ay + ny, du); put(bx - nx, by - ny, dv); put(ax - nx, ay - ny, du);
      }
    }
    data = new Float32Array(out); r = 0;
    if (gl) upload(); else n = 0;
    map?.triggerRepaint();
  }
  // the radius grows from nothing to `to` metres in `ms`; `tick(r)` follows it; resolves when the wave has spread
  function play(ms = 2200, to = 1200, tick) {
    stop();
    return new Promise(res => {
      pending = res;
      const t0 = performance.now();
      const step = now => {
        const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 2.2);
        r = e * (to + 140);
        if (tick) tick(Math.min(r, to));
        map?.triggerRepaint();
        if (k < 1) raf = requestAnimationFrame(step); else { raf = 0; pending = null; res(); }
      };
      raf = requestAnimationFrame(step);
    });
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; if (pending) { const p = pending; pending = null; p(); } }
  function clear() { stop(); n = 0; r = 0; data = null; map?.triggerRepaint(); }
  function show(to = 1340) { stop(); r = to; map?.triggerRepaint(); }
  return { layer, set, play, stop, clear, show };
}

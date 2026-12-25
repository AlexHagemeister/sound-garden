// The ground: the meadow underfoot, the valley beyond it, and the hills and mountains behind.
import * as THREE from 'three';
import { GLSL, EYE, ground, noise2, fbm2 } from './common.js';

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export const WATER = -3.75;
/** 1 in the middle of the lake, which lies under the moon, falling to 0 well past its shores. */
const lakeAt = (x, d) => Math.exp(-(((x - d * 0.30) / (d * 0.27 + 4)) ** 2)) * (1 - smooth(165, 200, d)) * smooth(44, 60, d);
/** The land's height, as far as the last hills. */
export function landAt(x, z) {
  const d = Math.hypot(x, EYE.z - z);
  let h = ground(x, z);
  if (d > 40) {
    // the valley opens to the right, under the moon, where the lake lies
    const lake = lakeAt(x, d);
    const near = smooth(50, 96, d) * (1 - 0.6 * smooth(125, 175, d)) * (1 - 0.99 * smooth(0.10, 0.50, lake));
    h += near * (fbm2(x * 0.018 + 3.1, z * 0.018 + 8.2) * 25 - 2.6 + 3.0 * Math.sin(x * 0.024 + 2.2));
    h -= smooth(0.10, 0.5, lake) * 1.3;
    h += smooth(172, 240, d) * (fbm2(x * 0.009 + 1.7, z * 0.010) * 46 - 7);
    h -= smooth(236, 300, d) * 40;                       // and there it ends, below the feet of the mountains (createRange)
  }
  return h;
}

export function createLand(shared, { rows = 230, cols = 240 } = {}) {
  const pos = new Float32Array(rows * cols * 3), nor = new Float32Array(rows * cols * 3);
  const idx = new Uint32Array((rows - 1) * (cols - 1) * 6);
  for (let j = 0, n = 0; j < rows; j++) {
    const d = 0.6 * (320 / 0.6) ** (j / (rows - 1));
    for (let i = 0; i < cols; i++, n += 3) {
      const u = (i / (cols - 1) - 0.5) * 2, x = u * (4 + d * 1.3), z = EYE.z - d;
      const e = Math.max(0.05, d * 0.012), h = landAt(x, z);
      const hx = landAt(x + e, z) - h, hz = landAt(x, z + e) - h, l = Math.hypot(hx / e, 1, hz / e);
      pos[n] = x; pos[n + 1] = h; pos[n + 2] = z;
      nor[n] = -hx / e / l; nor[n + 1] = 1 / l; nor[n + 2] = -hz / e / l;
    }
  }
  for (let j = 0, n = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    idx[n++] = a; idx[n++] = b; idx[n++] = c; idx[n++] = b; idx[n++] = d; idx[n++] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...shared }, side: THREE.DoubleSide,
    vertexShader: /* glsl */`out vec3 vP, vN; void main() { vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: GLSL + /* glsl */`
in vec3 vP, vN; out vec4 o;
void main() {
  float d = length(vP - uEye);
  vec3 n = normalize(vN);
  float wood = smoothstep(46.0, 80.0, d);            // treetops, too far off to be trees
  vec2 turned = mat2(0.80, 0.60, -0.60, 0.80) * vP.xz;              // small patterns repeat, and from far off that reads as cloth: larger ones, set askew
  float a = texture(uNoise, vP.xz * 0.035).r, b = mix(texture(uNoise, vP.xz * 0.37).g, texture(uNoise, turned * 0.053).g, smoothstep(24.0, 60.0, d)), c2 = texture(uNoise, vP.xz * 0.0071 + 0.3).b;
  n = normalize(n + vec3(b - 0.5, 0.0, a - 0.5) * 0.5);
  vec3 alb = mix(vec3(0.010, 0.026, 0.017), vec3(0.030, 0.056, 0.034), a) * (0.6 + 0.7 * b);
  alb = mix(alb, vec3(0.012, 0.026, 0.024) * (0.6 + c2), smoothstep(40.0, 90.0, d));       // woods on the hills
  float tops = texture(uNoise, turned * vec2(0.047, 0.031)).b * 0.55 + texture(uNoise, vP.xz * vec2(0.021, 0.013) + 0.6).a * 0.45;
  alb *= mix(1.0, 0.25 + 1.7 * smoothstep(0.35, 0.75, tops), wood);
  vec4 glow = glowAt(vP);
  float moon = pow(sat(dot(n, uMoonDir) * 0.6 + 0.4), 2.0);
  float graze = pow(1.0 - sat(dot(n, normalize(uEye - vP))), 3.0);
  vec3 col = alb * (MOONLIGHT * (moon * 1.5 + graze * mix(0.9, 1.5, smoothstep(40.0, 90.0, d))) * (1.0 - 0.75 * glow.a) + vec3(0.12, 0.20, 0.36) * (0.4 + 0.6 * n.y));
  float under = smoothstep(26.0, 14.0, d);                 // the soil under the grass is all but black
  col *= 1.0 - 0.72 * under;
  col += alb * glow.rgb * mix(5.0, 1.6, under);
  col += uWaveCol * washAt(vP) * 0.10 * (0.4 + b);
  o = vec4(haze(col, vP), 1.0);
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  mesh.add(...createRange(shared, cols > 150));
  return mesh;
}

// ---- the mountains -------------------------------------------------------------------------------------
// They are laid out by hand, as ridgelines, and then worn down by water, which is what cuts real spurs and
// gullies. Everything is in a fan in front of the eye: `u` is how far across the picture (x over distance), so a
// peak stays where it was put, and `d` is how far off.
const FAN = { u: 0.86, d0: 256, d1: 486, mid: 390 };
// each peak: across, distance, height, and its spurs, each by where it runs to: metres across, metres towards us
const PEAKS = [
  [-0.80, 420, 66, [[-40, 90], [50, 100]]],
  [-0.565, 432, 72, [[-70, 80], [-4, 130], [62, 84]]],
  [-0.405, 418, 66, [[-34, 110], [36, 118], [82, 44]]],
  [-0.205, 408, 55, [[-56, 78], [6, 112]]],
  [-0.118, 392, 57, [[-30, 108], [30, 116], [80, 58]]],
  [0.092, 400, 62, [[-84, 56], [-36, 112], [18, 112]]],
  [0.238, 402, 75, [[-78, 74], [-34, 128], [18, 134], [70, 112], [118, 50]]],
  [0.505, 416, 46, [[-52, 72], [6, 104]]],
  [0.620, 388, 67, [[-86, 60], [-40, 112], [14, 122]]],
  [0.82, 390, 78, [[-50, 100], [10, 120]]],
];
const SADDLES = [50, 58, 40, 46, 36, 50, 38, 42, 60];     // how low the crest dips between each peak and the next

/** The ridgelines as short straight pieces: x, d, height at one end, then the other. */
function ridgelines() {
  const out = [];
  const line = (x0, d0, h0, x1, d1, h1, n, wander, bend, seed) => {
    let px = x0, pd = d0, ph = h0;
    const l = Math.hypot(x1 - x0, d1 - d0), ax = (x1 - x0) / l, ad = (d1 - d0) / l;
    for (let i = 1; i <= n; i++) {
      const t = i / n, free = t < 1 ? 1 : 0, off = (noise2(seed + i * 1.7, seed * 3.1) - 0.5) * wander * free;
      const x = x0 + (x1 - x0) * t - ad * off, d = d0 + (d1 - d0) * t + ax * off;
      const h = h1 + (h0 - h1) * (1 - t) ** bend + (noise2(seed * 1.3, seed + i * 2.3) - 0.42) * 15 * free;
      out.push(px, pd, ph, x, d, h); px = x; pd = d; ph = h;
    }
  };
  PEAKS.forEach(([u, d, h, spurs], i) => {
    const x = u * FAN.mid;
    spurs.forEach(([dx, dd], k) => line(x, d, h, x + dx, d - dd, -6, 5, 26, 1.6, i * 7.3 + k * 3.7 + 1));
    if (i === PEAKS.length - 1) return;
    const [u2, d2, h2] = PEAKS[i + 1], x2 = u2 * FAN.mid, m = 0.5 + 0.12 * Math.sin(i * 2.1), hm = SADDLES[i];
    const mx = x + (x2 - x) * m, md = d + (d2 - d) * m + 14 * Math.sin(i * 1.9 + 1);
    line(x, d, h, mx, md, hm, 4, 9, 1.5, i * 5.1 + 40);
    line(x2, d2, h2, mx, md, hm, 4, 9, 1.5, i * 5.1 + 60);
  });
  return new Float32Array(out);
}

/** Rain on the heights `h` for a while: each place drains to its lowest neighbour, and is cut down by the water it carries. */
function wear(h, w, n, cell, steps, bite, least, soften) {
  const N = w * n, to = new Int32Array(N), far = new Float32Array(N), first = new Int32Array(N + 1), from = new Int32Array(N), order = new Int32Array(N), area = new Float32Array(N), next = new Int32Array(N);
  const near = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]].map(([a, b, l]) => [b * w + a, 1 / (l * cell)]);
  for (let s = 0; s < steps; s++) {
    first.fill(0);
    for (let i = 0; i < N; i++) {
      const x = i % w; let best = 0; to[i] = i;
      if (i >= w && i < N - w && x && x < w - 1) for (let k = 0; k < 8; k++) { const q = (h[i] - h[i + near[k][0]]) * near[k][1]; if (q > best) { best = q; to[i] = i + near[k][0]; far[i] = near[k][1]; } }
      first[to[i] + 1]++;
    }
    for (let i = 0; i < N; i++) first[i + 1] += first[i];
    next.set(first.subarray(0, N));
    for (let i = 0; i < N; i++) from[next[to[i]]++] = i;
    let end = 0;                                        // from the outlets up, so what a place drains to always comes before it
    for (let i = 0; i < N; i++) if (to[i] === i) order[end++] = i;
    for (let at = 0; at < end; at++) { const i = order[at]; for (let k = first[i]; k < first[i + 1]; k++) if (from[k] !== i) order[end++] = from[k]; }
    area.fill(cell * cell);
    for (let k = end - 1; k >= 0; k--) { const i = order[k]; if (to[i] !== i) area[to[i]] += area[i]; }
    for (let k = 0; k < end; k++) { const i = order[k], r = to[i]; if (r !== i) { const f = bite * Math.max(0, Math.sqrt(area[i]) - least) * far[i]; h[i] = (h[i] + f * h[r]) / (1 + f); } }
    if (soften) for (let y = 1; y < n - 1; y++) for (let i = y * w + 1; i < y * w + w - 1; i++) h[i] += soften * (h[i - 1] + h[i + 1] + h[i - w] + h[i + w] - 4 * h[i]);
  }
}

function heights(w, n, fine) {
  const lines = ridgelines(), cell = 2 * FAN.u * FAN.mid / (w - 1);
  let h = new Float32Array(w * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < w; i++) {
    const x0 = (i / (w - 1) * 2 - 1) * FAN.u * FAN.mid, d0 = FAN.d0 + (FAN.d1 - FAN.d0) * j / (n - 1);
    const x = x0 + (fbm2(x0 * 0.021 + 5, d0 * 0.021, 3) - 0.44) * 24, d = d0 + (fbm2(x0 * 0.021 + 31, d0 * 0.021 + 7, 3) - 0.44) * 24;
    let top = -40;
    for (let k = 0; k < lines.length; k += 6) {
      const ax = lines[k], ad = lines[k + 1], bx = lines[k + 3] - ax, bd = lines[k + 4] - ad;
      const t = Math.max(0, Math.min(1, ((x - ax) * bx + (d - ad) * bd) / (bx * bx + bd * bd)));
      const ex = x - ax - bx * t, ed = d - ad - bd * t, r = Math.sqrt(ex * ex + ed * ed), v = lines[k + 2] + (lines[k + 5] - lines[k + 2]) * t - r * 1.12 + 6 / (1 + r * 0.3);
      if (v > top) top = v;
    }
    top = top > -8 ? top : -8 - 8 * (1 - Math.exp((top + 8) / 16));                 // the slopes run out into the valley floor
    h[j * w + i] = top + (fbm2(x0 * 0.04, d0 * 0.04 + 3, 4) - 0.47) * 13 * smooth(-12, 30, top);
  }
  wear(h, w, n, cell, 12, 0.030, 6, 0.012);
  if (fine) {
    const W = w * 2 - 1, M = n * 2 - 1, H = new Float32Array(W * M);
    for (let j = 0; j < M; j++) for (let i = 0; i < W; i++) {
      const a = (j >> 1) * w + (i >> 1), b = a + (i & 1), c = a + (j & 1) * w, e = c + (i & 1);
      H[j * W + i] = (h[a] + h[b] + h[c] + h[e]) / 4 + ((noise2(i * 0.31, j * 0.31) - 0.5) * 1.8 + (noise2(i * 0.13 + 9, j * 0.13) - 0.5) * 2.6) * smooth(-6, 40, h[a]);
    }
    h = H; w = W; n = M;
    wear(h, w, n, cell / 2, 6, 0.040, 3, 0.022);
  }
  return { h, w, n };
}

// Where the mountains' light comes from: the moon's side, but from in front of them. By the real moon, which
// stands behind, every face that looks our way would be dark.
const KEY = new THREE.Vector3(0.85, 0.45, 0.12).normalize();
/** The mountains, and a paler range beyond, which is the same one turned round and seen through more air. */
function createRange(shared, fine) {
  const { h, w, n } = heights(fine ? 281 : 141, fine ? 104 : 52, fine);
  const pos = new Float32Array(w * n * 3), nor = new Float32Array(w * n * 3), lit = new Float32Array(w * n * 2), seen = new Uint8Array(w * n);
  const deep = (FAN.d1 - FAN.d0) / (n - 1), wide = 2 * FAN.u * FAN.mid / (w - 1);
  for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < w; k++, i++) {
    const d = FAN.d0 + deep * j, u = (k / (w - 1) * 2 - 1) * FAN.u, l = k ? i - 1 : i, r = k < w - 1 ? i + 1 : i, a = j ? i - w : i, b = j < n - 1 ? i + w : i;
    let nx = -(h[r] - h[l]) / ((r - l) * wide), nz = (h[b] - h[a]) / ((b - a) / w * deep);
    const s = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
    pos[i * 3] = u * d; pos[i * 3 + 1] = h[i]; pos[i * 3 + 2] = EYE.z - d;
    nor[i * 3] = nx * s; nor[i * 3 + 1] = s; nor[i * 3 + 2] = nz * s;
    seen[i] = -nx * u + nz - h[i] / d > -0.12 ? 1 : 0;               // which slopes look our way at all
    // is there a ridge between here and the light, and is this a hollow or a crest?
    let block = -1;
    for (let q = 1; q < 11; q++) { const go = q * (q + 3) * 0.75, x = Math.round(k + go / wide), y = Math.max(0, Math.round(j - go * 0.14 / deep)); if (x >= w) break; block = Math.max(block, (h[y * w + x] - h[i]) / go); }
    lit[i * 2] = 1 - smooth(0.44, 0.62, block);
    const o = Math.max(1, Math.round(9 / wide)), v = Math.max(1, Math.round(9 / deep));
    lit[i * 2 + 1] = h[i] - (h[j * w + Math.max(0, k - o)] + h[j * w + Math.min(w - 1, k + o)] + h[Math.max(0, j - v) * w + k] + h[Math.min(n - 1, j + v) * w + k]) / 4;
  }
  const at = [new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(nor, 3), new THREE.BufferAttribute(lit, 2)];
  return [[1, 0], [3, 1]].map(([step, back]) => {
    const ix = new Uint32Array(Math.floor((w - 1) / step) * Math.floor((n - 1) / step) * 6);
    let c = 0;
    for (let j = 0; j + step < n; j += step) for (let k = 0; k + step < w; k += step) {
      const p = j * w + k, q = p + step, r = p + w * step, s = r + step;
      if (seen[p] | seen[q] | seen[r] | seen[s]) { ix[c] = p; ix[c + 1] = q; ix[c + 2] = r; ix[c + 3] = q; ix[c + 4] = s; ix[c + 5] = r; c += 6; }
    }
    const g = new THREE.BufferGeometry();
    ['position', 'normal', 'aLit'].forEach((name, i) => g.setAttribute(name, at[i]));
    g.setIndex(new THREE.BufferAttribute(ix.slice(0, c), 1));
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uBack: { value: back }, uKey: { value: KEY } },
      vertexShader: /* glsl */`uniform float uBack; in vec2 aLit; out vec3 vP, vN; out vec2 vL;
void main() {
  vP = position; vN = normal; vL = aLit;
  if (uBack > 0.5) { vP = vec3(60.0 - vP.x * 1.7, vP.y * 1.25, vP.z * 1.2 - 200.0); vN = normalize(vN * vec3(-0.75, 1.0, 1.0)); vL.x = 1.0; }
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
      fragmentShader: GLSL + /* glsl */`
in vec3 vP, vN; in vec2 vL; out vec4 o; uniform float uBack; uniform vec3 uKey;
void main() {
  vec3 n = normalize(vN), v = normalize(vP - uEye);
  float a = texture(uNoise, vec2(vP.x + vP.z * 0.3, vP.y * 1.3 - vP.z * 0.4) * 0.023).a - 0.5;       // a little roughness, no more: the shape does the talking
  n = normalize(n + vec3(a, 0.0, 0.0) * 0.22);
  float lit = sat(dot(n, uKey) * 1.15) * vL.x, crest = smoothstep(-2.5, 3.5, vL.y);
  // snow lies high up, where it isn't too steep, and deepest in the hollows; the rest is bare rock
  float snow = smoothstep(0.42, 0.60, n.y + a * 0.09 - vL.y * 0.016) * smoothstep(8.0, 36.0, vP.y + a * 8.0);
  vec3 alb = mix(vec3(0.022, 0.029, 0.042), vec3(0.135, 0.160, 0.200), snow);
  vec3 c = alb * (MOONLIGHT * 3.0 * lit * (0.65 + 0.5 * crest) + vec3(0.12, 0.20, 0.36) * (0.15 + 0.35 * n.y) * (0.45 + 0.55 * crest));
  c += uWaveCol * washAt(vP) * 0.03;
  c = haze(c, vP);
  // the feet stand in mist, and so does all of the far range
  vec3 mist = air(normalize(vec3(v.x, 0.03, v.z))) * 0.80;
  o = vec4(mix(c, mist, max(smoothstep(46.0, 2.0, vP.y + a * 10.0) * 0.85, uBack * 0.45)), 1.0);
}`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 12 + back;
    return mesh;
  });
}

/** The lake: still enough to hold the sky, with the moon broken up along it. */
export function createLake(shared, aurora) {
  const g = new THREE.PlaneGeometry(420, 200);
  g.rotateX(-Math.PI / 2);
  g.translate(60, WATER, -142);
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...shared, uAurora: { value: aurora }, uSize: { value: new THREE.Vector2(1, 1) }, uHorizon: { value: 0.5 } },
    vertexShader: /* glsl */`out vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: GLSL + /* glsl */`
in vec3 vP; out vec4 o; uniform sampler2D uAurora; uniform vec2 uSize; uniform float uHorizon;
void main() {
  vec3 v = normalize(vP - uEye);
  vec2 q = vP.xz * vec2(0.055, 0.16);
  float a = texture(uNoise, q + vec2(uTime * 0.006, uTime * 0.0105)).g - 0.5, b = texture(uNoise, q * 2.7 - vec2(uTime * 0.009, uTime * 0.015)).a - 0.5;
  float calm = smoothstep(0.35, 0.65, texture(uNoise, vP.xz * vec2(0.006, 0.018) + uTime * 0.0013).r);      // cat's paws: here ruffled, there glassy
  vec3 n = normalize(vec3((a + b) * 0.05, 1.0, (a - b) * 0.10) * vec3(0.4 + calm, 1.0, 0.4 + calm));
  vec3 r = reflect(v, n); r.y = abs(r.y);
  vec3 c = air(vec3(r.x, r.y + 0.035, r.z)) * 0.95;
  vec2 uv = gl_FragCoord.xy / uSize;
  uv.y = 2.0 * uHorizon - uv.y + r.y * 1.6 + 0.05;
  c += textureLod(uAurora, uv + vec2((a + b) * 0.012, (a - b) * 0.05), 0.0).rgb * 0.75;
  // the moon's road: narrow far off, breaking up nearer
  float side = (v.x / -v.z) - uMoonDir.x / -uMoonDir.z + (a * 0.9 + b * 0.5) * 0.045 * (0.4 + calm);
  float near = smoothstep(190.0, 60.0, -vP.z);
  float road = exp(-sq(side / (0.026 + 0.040 * near)));
  float glint = pow(sat(0.5 + a * 1.25 + b * 1.1), 5.0);
  c += vec3(0.95, 1.05, 1.20) * road * (0.22 + 9.0 * glint) + vec3(0.20, 0.27, 0.38) * exp(-sq(side / 0.11)) * 0.45;
  o = vec4(mix(haze(c, vP), c, 0.55), 1.0);            // half the haze it should have: the water is what the eye goes to
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  return mesh;
}

/** Conifers, thinly over the near hills and gathered in woods, so the hills have a size. */
export function createTrees(shared, { many = 2600, rng }) {
  const p = [], ix = [];
  const tiers = 7, sides = 7;
  for (let t = 0; t < tiers; t++) {                 // ragged skirts of branches, narrowing upwards
    const y0 = 0.07 + t / tiers * 0.86, r = 0.205 * (1 - t / tiers) ** 0.85 + 0.012, top = p.length / 3;
    p.push(0, y0 + 0.24 * (1 - 0.35 * t / tiers), 0);
    for (let i = 0; i <= sides * 2; i++) { const a = i / (sides * 2) * Math.PI * 2 + t * 0.7, k = i % 2 ? 0.58 : 1 + 0.18 * Math.sin(t * 5 + i * 2.7); p.push(Math.cos(a) * r * k, y0 - (i % 2 ? 0 : 0.045), Math.sin(a) * r * k); }
    for (let i = 0; i < sides * 2; i++) ix.push(top, top + 2 + i, top + 1 + i);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
  g.setIndex(ix);
  const at = new Float32Array(many * 4);
  let n = 0;
  for (let tries = 0; n < many && tries < many * 60; tries++) {
    const d = 47 + 135 * rng() ** 1.35, x = (rng() - 0.5) * d * 1.5, z = EYE.z - d;
    const wood = fbm2(x * 0.034 + 50, z * 0.034 + 50, 4);
    if (wood < 0.44 + 0.16 * rng()) continue;
    const y = landAt(x, z);
    if (y < WATER + 0.35 || (lakeAt(x, d) > 0.06 && rng() < 0.93)) continue;
    at.set([x, y - 0.2, z, (1.7 + 3.0 * rng() * rng() + 1.3 * rng()) * (0.7 + wood)], n++ * 4);
  }
  g.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4));
  g.instanceCount = n;
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared },
    vertexShader: GLSL + /* glsl */`in vec4 iAt; out vec3 vP; out vec3 vL;
void main() {
  float a = iAt.x * 7.1; mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec3 p = position; p.xz = R * p.xz * (0.8 + 0.5 * fract(iAt.x * 3.7));
  vec2 w = windAt(iAt.xyz); p.x += w.x * 0.035 * p.y * p.y;
  vL = vec3(p.x, position.y, p.z); vP = iAt.xyz + p * iAt.w * vec3(1.0, 1.0, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: GLSL + /* glsl */`in vec3 vP; in vec3 vL; out vec4 o;
void main() {
  vec3 n = normalize(vec3(vL.x, 0.12, vL.z) + 1e-4);
  float rim = pow(sat(dot(n, normalize(vec3(uMoonDir.x, 0.0, uMoonDir.z)))), 2.0);
  vec3 c = vec3(0.0045, 0.0105, 0.0125) * (0.5 + vL.y) + MOONLIGHT * vec3(0.050, 0.075, 0.085) * rim * (0.2 + 1.1 * vL.y);
  o = vec4(haze(c, vP), 1.0);
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return mesh;
}

/** Banks of mist lying between the hills, sliding slowly by. */
export function createBanks(shared) {
  const banks = [[-42, -3.0, -56, 74, 4.4], [-52, -1.6, -78, 104, 5.0], [-60, -0.6, -104, 190, 9], [-20, 2.2, -138, 240, 9], [72, -1.4, -178, 260, 4], [-30, -1, -182, 380, 17], [60, 3, -250, 560, 26]];
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const inter = new THREE.InstancedInterleavedBuffer(new Float32Array(banks.flat()), 5);
  g.setAttribute('iAt', new THREE.InterleavedBufferAttribute(inter, 3, 0));
  g.setAttribute('iSize', new THREE.InterleavedBufferAttribute(inter, 2, 3));
  g.instanceCount = banks.length;
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...shared }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    vertexShader: /* glsl */`in vec3 iAt; in vec2 iSize; out vec3 vP; out vec2 vQ; void main() { vQ = position.xy * 2.0; vP = iAt + vec3(position.xy * iSize, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: GLSL + /* glsl */`in vec3 vP; in vec2 vQ; out vec4 o;
void main() {
  float s = 1.0 / -vP.z;
  vec2 q = vec2(vP.x * s * 0.45 + uTime * 0.0006 * (1.0 + 60.0 * s) + vP.z * 0.13, vP.y * s * 1.9);
  float n = texture(uNoise, q).r * 0.62 + texture(uNoise, q * vec2(2.7, 2.2) + 0.3).g * 0.38;
  float torn = texture(uNoise, vec2(q.x * 0.8 + 0.6, vP.z * 0.031)).b * 1.5 + texture(uNoise, vec2(q.x * 3.1, 0.2 + vP.z * 0.017)).r * 0.55;      // how high it reaches here
  float hi = vQ.y + 1.35 - torn;
  float a = smoothstep(0.30, 0.80, n + 0.20 * (1.0 - vQ.y) - 0.10) * smoothstep(1.0, -0.45, hi) * smoothstep(1.0, 0.7, vQ.y) * smoothstep(-1.0, -0.6, vQ.y) * smoothstep(1.0, 0.65, abs(vQ.x)) * 0.74;
  vec3 d = normalize(vP - uEye); d.y = max(d.y, 0.015);
  float m = max(dot(d, uMoonDir), 0.0);
  vec3 c = air(d) * 1.50 + vec3(0.012, 0.022, 0.042) + vec3(0.13, 0.19, 0.29) * pow(m, 7.0) + uWaveCol * washAt(vP) * 0.2;
  o = vec4(c * a, a);
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 55;
  return mesh;
}

/** One old tree, leaning, on the meadow's left: bare enough to see the sky through, with small pale leaves. */
export const EMBERS = 48;
export function createOldTree(shared, { rng, leaves = 8000 }) {
  const foot = new THREE.Vector3(-7.6, 0, EYE.z - 21); foot.y = landAt(foot.x, foot.z) - 0.15;
  const p = [], nn = [], al = [], ix = [], tips = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  function limb(from, dir, len, r, depth) {
    const segs = depth < 2 ? 12 : depth < 4 ? 7 : 4, sides = depth < 2 ? 9 : depth < 4 ? 5 : 3;
    let at = from.clone(), d = dir.clone();
    const wob = V(rng() - 0.5, (rng() - 0.5) * 0.4, rng() - 0.5).multiplyScalar(0.55), start = p.length / 3, kids = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, w = r * (1 - 0.48 * t) * (depth ? 1 : 1 + 1.1 * Math.exp(-t * 9));
      const side = V(d.y, -d.x, 0.001).normalize(), up = V(0, 0, 0).crossVectors(d, side);
      for (let k = 0; k <= sides; k++) {
        const a = k / sides * Math.PI * 2, knot = 1 + (depth < 2 ? 0.16 * Math.sin(a * 3 + t * 9) + 0.08 * Math.sin(a * 7 - t * 23) : 0);
        const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        p.push(at.x + n.x * w * knot, at.y + n.y * w * knot, at.z + n.z * w * knot); nn.push(n.x, n.y, n.z); al.push(at.y);
      }
      if (i > segs * 0.35 && depth < 6) kids.push([at.clone(), d.clone(), t, w]);
      if (depth > 3) tips.push(at.clone());
      d.addScaledVector(wob, 1 / segs).addScaledVector(V(0.02, depth > 2 ? -0.03 : 0.05, 0), 1).normalize();
      wob.applyAxisAngle(V(0, 1, 0), 0.7);
      at = at.clone().addScaledVector(d, len / segs);
    }
    for (let i = 0; i < segs; i++) for (let k = 0; k < sides; k++) { const a = start + i * (sides + 1) + k, b = a + 1, c = a + sides + 1; ix.push(a, b, c, b, c + 1, c); }
    if (depth >= 6) return;
    const many = [3, 4, 3, 3, 2, 2][depth];
    for (let i = 0; i < many; i++) {
      const [o, od, t, w] = kids[Math.min(kids.length - 1, Math.floor((i + 0.6 + 0.4 * rng()) / many * kids.length))];
      const ang = i * 2.4 + rng() * 1.6 + depth, out = V(Math.cos(ang), 0.12 + 0.45 * rng(), Math.sin(ang) * 0.75).normalize();
      limb(o, od.clone().multiplyScalar(0.55).addScaledVector(out, 0.95).normalize(), len * (0.80 - 0.10 * rng()) * (1.1 - 0.25 * t), w * 0.70, depth + 1);
    }
  }
  limb(V(0, 0, 0), V(0.20, 1, 0.02).normalize(), 2.0, 0.27, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nn), 3));
  g.setIndex(ix);
  const uFoot = { value: foot };
  const sway = /* glsl */`vec3 lean(vec3 p) { vec2 w = windAt(uFoot + p * 0.3); float k = p.y * p.y; p.xz += w * k * 0.0050 + vec2(sin(uTime * 0.38 + p.x), cos(uTime * 0.31 + p.z)) * k * 0.0006; return p; }`;
  const bark = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uFoot },
    vertexShader: GLSL + `uniform vec3 uFoot; out vec3 vP, vN, vL; ${sway} void main() { vL = position; vP = uFoot + lean(position); vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: GLSL + /* glsl */`in vec3 vP, vN, vL; out vec4 o;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float b = texture(uNoise, vec2(atan(vN.z, vN.x) * 0.6, vL.y * 0.22)).g;
  vec3 alb = vec3(0.016, 0.019, 0.022) * (0.4 + 1.2 * b);
  float rim = pow(1.0 - sat(abs(dot(n, v))), 2.0) * sat(dot(n, uMoonDir) * 0.8 + 0.35);
  vec3 c = alb * vec3(0.10, 0.17, 0.32) + MOONLIGHT * (alb * sat(dot(n, uMoonDir)) * 2.0 + 0.10 * rim * (0.4 + b)) + alb * glowAt(vP).rgb * 3.0 * exp(-max(vL.y, 0.0));
  o = vec4(haze(c, vP), 1.0);
}`,
  });
  const group = new THREE.Group();
  const wood = new THREE.Mesh(g, bark);
  const lg = new THREE.InstancedBufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.27, 0.28, 0.07, 0.30, 0.58, 0.06, 0, 1, -0.10, -0.30, 0.58, 0.06, -0.27, 0.28, 0.07, 0, 0.45, -0.02]), 3));
  lg.setIndex([6, 0, 1, 6, 1, 2, 6, 2, 3, 6, 3, 4, 6, 4, 5, 6, 5, 0]);      // a small leaf, folded along its middle
  const at = new Float32Array(leaves * 4), way = new Float32Array(leaves * 4), out = new Float32Array(leaves * 4);
  // leaves grow in clumps, each round and lit as one: gather the twigs by where they are
  const CLUMP = 0.95, clumps = new Map(), key = t => [t.x, t.y * 1.25, t.z].map(v => Math.round(v / CLUMP)).join();
  for (const t of tips) { const k = key(t); if (!clumps.has(k)) clumps.set(k, { n: 0, c: V(0, 0, 0), slot: clumps.size % EMBERS }); const c = clumps.get(k); c.n++; c.c.add(t); }
  const crown = V(0, 0, 0); for (const t of tips) crown.addScaledVector(t, 1 / tips.length);
  for (const c of clumps.values()) c.c.divideScalar(c.n);
  for (let i = 0; i < leaves; i++) {
    const t = tips[Math.floor(rng() * tips.length)], r = 0.24 * rng();
    const a = rng() * 6.283, b = rng() * 2 - 1;
    at.set([t.x + Math.cos(a) * r, t.y + b * r * 0.8, t.z + Math.sin(a) * r, 0.050 + 0.050 * rng()], i * 4);
    way.set([rng() * 6.283, (rng() - 0.65) * 2.2, rng(), rng()], i * 4);
    const c = clumps.get(key(t)), n = V(at[i * 4], at[i * 4 + 1], at[i * 4 + 2]).sub(c.c).multiplyScalar(1.5).addScaledVector(V(at[i * 4], at[i * 4 + 1], at[i * 4 + 2]).sub(crown), 0.35);
    out.set([n.x, n.y + 0.05, n.z, c.slot], i * 4);
  }
  lg.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4));
  lg.setAttribute('iWay', new THREE.InstancedBufferAttribute(way, 4));
  lg.setAttribute('iOut', new THREE.InstancedBufferAttribute(out, 4));     // which way is out of its clump, and which note lights it
  lg.instanceCount = leaves;
  const leaf = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
    uniforms: { ...shared, uFoot, uEmber: { value: Array.from({ length: EMBERS }, () => new THREE.Vector4(0, 0, 0, -1e6)) }, uKeep: { value: 1 } },
    vertexShader: GLSL + /* glsl */`uniform vec3 uFoot; in vec4 iAt, iWay, iOut; out vec4 vOut; out vec3 vP, vN; out vec3 vK; out vec3 vLit;
uniform vec4 uEmber[${EMBERS}]; uniform float uKeep; ${sway}
void main() {
  vec3 p0 = lean(iAt.xyz); vec2 w = windAt(uFoot + iAt.xyz);
  float a = iWay.x, b = iWay.y + sin(uTime * (0.7 + 0.8 * iWay.z) + iWay.w * 40.0) * (0.09 + 0.35 * length(w));
  vec3 up = vec3(cos(a) * cos(b), sin(b), sin(a) * cos(b)), sd = normalize(vec3(-sin(a), 0.0, cos(a)) + 1e-4), n = cross(sd, up);
  vP = uFoot + p0 + (sd * position.x + up * position.y + n * position.z) * iAt.w; vN = n; vK = vec3(iWay.zw, position.y);
  // a note that flew here lights a clump of leaves in its colour; they keep some of it for the rest of the song
  vOut = vec4(normalize(iOut.xyz + 1e-4), smoothstep(0.05, 0.85, length(iOut.xyz)));
  vec4 e = uEmber[int(iOut.w + 0.5)];
  float t = uTime - e.w - iWay.z * 0.35;
  vLit = t > 0.0 ? e.rgb * (2.6 * exp(-t * 1.6) + (0.55 + 0.40 * uPulse) * exp(-t / 70.0) * uKeep) * smoothstep(0.0, 0.12, t) * (0.30 + 0.70 * sq(fract(iWay.z * 7.3))) : vec3(0.0);      // some leaves take much more of it than others
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: GLSL + /* glsl */`in vec3 vP, vN; in vec4 vOut; in vec3 vK; in vec3 vLit; out vec4 o;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float side = 0.35 * abs(dot(n, uMoonDir)) + 0.95 * sq(sat(dot(vOut.xyz, uMoonDir) * 0.62 + 0.38));      // a clump has a moonlit side and a dark one
  float deep = 0.22 + 0.78 * vOut.w;                                    // and it is darker inside
  float through = pow(sat(dot(-v, uMoonDir)), 3.0);
  vec3 alb = mix(vec3(0.020, 0.052, 0.048), vec3(0.060, 0.085, 0.090), vK.x);
  vec3 c = (alb * MOONLIGHT * side * (0.8 + 2.6 * through) + alb * vec3(0.10, 0.17, 0.32) * (0.6 + 0.4 * vOut.y)) * deep;
  c += uWaveCol * washAt(vP) * 0.35 * (0.2 + vK.y);
  c += vLit * (0.55 + 0.45 * vK.z) * deep;
  float spark = step(0.965, vK.y) * (0.5 + 0.5 * sin(uTime * (0.6 + vK.x) + vK.x * 60.0));
  c += vec3(0.35, 0.85, 0.80) * spark * (0.30 + 1.2 * uPulse * vK.x);           // a few of them glow
  o = vec4(haze(c, vP), 1.0);
}`,
  });
  const foliage = new THREE.Mesh(lg, leaf);
  for (const m of [wood, foliage]) { m.frustumCulled = false; m.renderOrder = 4; group.add(m); }
  // where its leaves are, for things that fly to them or fall from them
  const boughs = [...clumps.values()].filter(c => c.n > 5);
  /** A bough for a light to fly to: its middle goes in `out`, and its number (the uEmber that lights it) is returned. */
  const bough = out => { const c = boughs[Math.floor(rng() * boughs.length)]; out.copy(c.c).add(foot); return c.slot; };
  const somewhere = out => { const t = tips[Math.floor(rng() * tips.length)]; return out.copy(t).add(foot); };
  return { group, bough, somewhere, uniforms: leaf.uniforms };
}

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
  const m = new THREE.ShaderMaterial({ name: 'land',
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
      const x = i % w; let best = 0, dice = Math.imul(i, 1274126177) >>> 3; to[i] = i;       // the dice: without them water runs dead straight along the grid
      if (i >= w && i < N - w && x && x < w - 1) for (let k = 0; k < 8; k++) { const q = (h[i] - h[i + near[k][0]]) * near[k][1] * (0.7 + (dice >> k * 3 & 7) * 0.085); if (q > best) { best = q; to[i] = i + near[k][0]; far[i] = near[k][1]; } }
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

/** The mountains' heights on a grid of w by n: the ridgelines with slopes falling away from them, then rain; if `fine`, once more on a grid twice as close. */
function heights(w, n, fine) {
  const lines = ridgelines(), cell = 2 * FAN.u * FAN.mid / (w - 1);
  let h = new Float32Array(w * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < w; i++) {
    const x0 = (i / (w - 1) * 2 - 1) * FAN.u * FAN.mid, d0 = FAN.d0 + (FAN.d1 - FAN.d0) * j / (n - 1);
    const wind = (noise2(d0 * 0.062, x0 * 0.024 + 3) - 0.5) * 26 * smooth(402, 368, d0);      // valleys wind on their way down to us; the skyline stays put
    const x = x0 + wind + (fbm2(x0 * 0.021 + 5, d0 * 0.021, 3) - 0.44) * 24, d = d0 + (fbm2(x0 * 0.021 + 31, d0 * 0.021 + 7, 3) - 0.44) * 24;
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
    wear(h, w, n, cell / 2, 4, 0.045, 2.5, 0.016);
    wear(h, w, n, cell / 2, 2, 0.045, 2, 0);          // the last of it cuts without softening, so ridges end up sharp
  }
  return { h, w, n };
}

// Where the mountains' light comes from: the moon's side, but from in front of them. By the real moon, which
// stands behind, every face that looks our way would be dark.
const KEY = new THREE.Vector3(0.85, 0.45, 0.12).normalize();
/** The mountains, and a paler range beyond, which is the same one turned round and seen through more air. */
function createRange(shared, fine) {
  const { h, w, n } = heights(fine ? 281 : 141, fine ? 104 : 52, fine);
  const pos = new Float32Array(w * n * 3), nor = new Float32Array(w * n * 3), lit = new Float32Array(w * n * 4);
  const deep = (FAN.d1 - FAN.d0) / (n - 1), wide = 2 * FAN.u * FAN.mid / (w - 1);
  for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < w; k++, i++) {
    const d = FAN.d0 + deep * j, u = (k / (w - 1) * 2 - 1) * FAN.u, l = k ? i - 1 : i, r = k < w - 1 ? i + 1 : i, a = j ? i - w : i, b = j < n - 1 ? i + w : i;
    let nx = -(h[r] - h[l]) / ((r - l) * wide), nz = (h[b] - h[a]) / ((b - a) / w * deep);
    const s = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
    pos[i * 3] = u * d; pos[i * 3 + 1] = h[i]; pos[i * 3 + 2] = EYE.z - d;
    nor[i * 3] = nx * s; nor[i * 3 + 1] = s; nor[i * 3 + 2] = nz * s;
    // is there a ridge between here and the light, and is this a hollow or a crest?
    let block = -1;
    for (let q = 1; q < 11; q++) { const go = q * (q + 3) * 0.75, x = Math.round(k + go / wide), y = Math.max(0, Math.round(j - go * 0.14 / deep)); if (x >= w) break; block = Math.max(block, (h[y * w + x] - h[i]) / go); }
    const o = Math.max(1, Math.round(7 / wide)), v = Math.max(1, Math.round(7 / deep));
    const west = h[j * w + Math.max(0, k - o)], east = h[j * w + Math.min(w - 1, k + o)], front = h[Math.max(0, j - v) * w + k], behind = h[Math.min(n - 1, j + v) * w + k];
    lit.set([block, h[i] - (west + east + front + behind) / 4, (east - west) / 14, (front - behind) / 14], i * 4);      // and the lie of the slope at large, which small gullies follow
  }
  const at = [new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(nor, 3), new THREE.BufferAttribute(lit, 4)];
  return [[1, 0], [3, 1]].map(([step, back]) => {
    const ix = new Uint32Array(Math.floor((w - 1) / step) * Math.floor((n - 1) / step) * 6);
    let c = 0;
    for (let j = 0; j + step < n; j += step) for (let k = 0; k + step < w; k += step) {
      const p = j * w + k, q = p + step, r = p + w * step, s = r + step;
      ix[c] = p; ix[c + 1] = q; ix[c + 2] = r; ix[c + 3] = q; ix[c + 4] = s; ix[c + 5] = r; c += 6;          // all of it: leave out the slopes that look away, and as the camera wanders the sky shows through
    }
    const g = new THREE.BufferGeometry();
    ['position', 'normal', 'aLit'].forEach((name, i) => g.setAttribute(name, at[i]));
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    const m = new THREE.ShaderMaterial({ name: 'mountains',
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uBack: { value: back }, uKey: { value: KEY } },
      vertexShader: /* glsl */`uniform float uBack; in vec4 aLit; out vec3 vP, vN; out vec4 vL;
void main() {
  vP = position; vN = normal; vL = aLit;
  if (uBack > 0.5) { vP = vec3(60.0 - vP.x * 1.7, vP.y * 1.25, vP.z * 1.2 - 200.0); vN = normalize(vN * vec3(-0.75, 1.0, 1.0)); vL.x = 0.0; vL.z *= -1.0; }
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
      fragmentShader: GLSL + /* glsl */`
in vec3 vP, vN; in vec4 vL; out vec4 o; uniform float uBack; uniform vec3 uKey;
vec2 hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453) - 0.5; }
// Gullies running down a slope: waves laid across it, cell by cell, each cell turned to its own fall line.
// x is the height, 1 on a rib and -1 in a gully; yz is how it tilts.
vec3 gullies(vec2 p, vec2 across) {
  vec2 c = floor(p), f = p - c; vec3 sum = vec3(0.0); float all = 1e-4;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 q = vec2(i, j), r = f - q - 0.5 - hash2(c + q) * 0.9;
    float w = exp(-dot(r, r) * 2.6), a = dot(r, across) * 2.0 * PI;
    sum += vec3(cos(a), -sin(a) * across) * w; all += w;
  }
  return sum / all;
}
void main() {
  vec3 n = normalize(vN), v = normalize(vP - uEye);
  // everything small is worked out here, pixel by pixel: no grid is fine enough to give a ridge an edge from this far (drawn small, at low quality, it wouldn't show)
  vec2 tilt = n.xz / max(n.y, 0.2), fall = vL.zw; float rib = 0.0;
  float bare = smoothstep(4.0, 26.0, vP.y);
${fine ? /* glsl */`  float size = 0.075, deep = 0.85;
  if (bare > 0.0) for (int i = 0; i < ${back ? 1 : 3}; i++) {
    vec2 across = vec2(-fall.y, fall.x) / (length(fall) + 0.25);
    vec3 g = gullies(vP.xz * size + float(i) * 7.3, across);
    tilt -= g.yz * deep * bare; fall -= g.yz * deep * 0.8; rib += g.x * deep;
    size *= 2.1; deep *= 0.70;
  }` : ''}
  n = normalize(vec3(tilt.x, 1.0, tilt.y));
  // roughness is laid on as it is seen from the front: from above it would be drawn out down every cliff
  vec2 q = vec2(vP.x + vP.z * 0.3, vP.y - vP.z * 0.2);
  float a = texture(uNoise, q * 0.0125).a - 0.5, b = texture(uNoise, q * vec2(0.041, 0.055) + 0.4).a - 0.5;
  float lit = smoothstep(0.24, 0.52, dot(n, uKey) + b * 0.10) * (1.0 - smoothstep(0.50, 0.55, vL.x + a * 0.05));
  // snow lies high up, where it isn't too steep, and deepest in the gullies; ribs, crags and bands of cliff stand out of it
  float cliff = smoothstep(0.62, 0.80, texture(uNoise, vec2(q.x * 0.0035 + 0.2, (vP.y + vP.x * 0.16 + a * 9.0) * 0.045)).g);
  float hold = (n.y - 0.56) * 1.15 - rib * 0.55 - vL.y * 0.06 + a * 0.80 + b * 0.62 - cliff * 0.7 + smoothstep(6.0, 60.0, vP.y) * 0.75 - 0.21;
  float edge = max(fwidth(hold), 0.02);
  float snow = smoothstep(-edge, edge, hold);
  vec3 alb = mix(vec3(0.020, 0.026, 0.038) * (1.0 + b), vec3(0.135, 0.160, 0.200), snow);
${fine && !back ? /* glsl */`  // woods climb the lowest slopes, thinning out to single trees: specks, and by them the eye reads how big the rest is
  float woods = texture(uNoise, q * vec2(0.060, 0.034)).a - 0.5 + 0.55 * smoothstep(44.0, 14.0, vP.y + a * 40.0 + rib * 12.0) - 0.42;
  alb = mix(alb, vec3(0.010, 0.017, 0.022), smoothstep(0.0, 0.10, woods));` : ''}
  float open = 0.74 + 0.38 * clamp(rib, -1.0, 1.0) + 0.03 * clamp(vL.y, -4.0, 4.0);
  vec3 c = alb * (MOONLIGHT * 1.9 * lit * (0.45 + 0.4 * open) + vec3(0.12, 0.20, 0.36) * (0.06 + 2.1 * sq(sat(dot(n, vec3(0.12, 0.40, 0.90))))) * open);      // the sky's own light: a dark face still has its ribs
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
  const m = new THREE.ShaderMaterial({ name: 'lake',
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
  float dash = texture(uNoise, vec2(v.x / -v.z * 9.0 + uTime * 0.0035, vP.z * 0.10 + uTime * 0.008)).g - 0.5;      // each ripple turns a short piece of itself to the moon, not its whole length
  float glint = pow(sat(0.47 + a * 0.50 + b * 0.55 + dash * 1.75), 5.0);
  c += vec3(0.95, 1.05, 1.20) * road * (0.16 + 13.0 * glint) + vec3(0.20, 0.27, 0.38) * exp(-sq(side / 0.11)) * 0.45;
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
  const m = new THREE.ShaderMaterial({ name: 'trees',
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
  const m = new THREE.ShaderMaterial({ name: 'banks of mist',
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

/** One old tree, leaning, on the meadow's left: a few great limbs, each holding up rounded clumps of leaves. */
export const EMBERS = 48;
// the clumps, by hand, so that the crown has a shape: middle (from the foot, in metres) and size
const CLUMPS = [[-1.24, 2.40, 0.10, 0.60], [-0.74, 3.10, -0.15, 0.64], [0.16, 3.52, 0.00, 0.70], [1.04, 3.26, -0.10, 0.64], [1.66, 2.62, 0.10, 0.62], [0.20, 2.80, 0.50, 0.60], [-0.40, 2.62, -0.60, 0.56], [0.98, 2.56, 0.30, 0.46]];
const SLOTS = EMBERS / CLUMPS.length;                  // how many notes a clump can hold at once
export function createOldTree(shared, { rng, leaves = 8000 }) {
  let seed = 11;
  const own = () => (seed = seed * 16807 % 2147483647) / 2147483647;      // the same tree in every garden: its shape was looked at, not left to luck
  const foot = new THREE.Vector3(-7.6, 0, EYE.z - 21); foot.y = landAt(foot.x, foot.z) - 0.15;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // ---- the wood: each limb is one bend that sets off the way its parent was going, so none crosses another ----
  const p = [], nn = [], ix = []; let line = [];
  function limb(from, way, to, r0, r1, segs, sides, flare = 0) {
    const reach_ = from.distanceTo(to), bend = from.clone().addScaledVector(way, reach_ * 0.5), at = V(0, 0, 0), d = V(0, 0, 0), start = p.length / 3, twist = own() * 6;
    line = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
      at.set(a * from.x + b * bend.x + c * to.x, a * from.y + b * bend.y + c * to.y, a * from.z + b * bend.z + c * to.z);
      d.copy(bend).sub(from).multiplyScalar(1 - t).addScaledVector(V(0, 0, 0).copy(to).sub(bend), t).normalize();
      const gnarl = reach_ * 0.035 * Math.sin(Math.PI * t);
      at.x += gnarl * Math.sin(t * 9 + twist); at.z += gnarl * Math.cos(t * 7 + twist);
      line.push(at.clone());
      const side = Math.abs(d.z) > 0.9 ? V(1, 0, 0) : V(d.y, -d.x, 0).normalize(), up = V(0, 0, 0).crossVectors(d, side).normalize();
      const w = (r0 + (r1 - r0) * t ** 0.8) * (1 + flare * Math.exp(-t * 7));
      for (let k = 0; k <= sides; k++) {
        const g = k / sides * Math.PI * 2, knot = 1 + (sides > 6 ? 0.10 * Math.sin(g * 3 + t * 4 + twist) + 0.05 * Math.sin(g * 7 - t * 9) + flare * 0.16 * Math.exp(-t * 7) * Math.sin(g * 5 + 1) : 0);
        const n = side.clone().multiplyScalar(Math.cos(g)).addScaledVector(up, Math.sin(g));
        p.push(at.x + n.x * w * knot, at.y + n.y * w * knot, at.z + n.z * w * knot); const fine = Math.min(1, w / 0.03); nn.push(n.x * fine, n.y * fine, n.z * fine);      // a short normal marks a twig, too thin to catch the light
      }
    }
    for (let i = 0; i < segs; i++) for (let k = 0; k < sides; k++) { const a = start + i * (sides + 1) + k, b = a + 1, c = a + sides + 1; ix.push(a, b, c, b, c + 1, c); }
    return d.clone();                                   // the way it was going when it ended
  }
  const middle = CLUMPS.map(([x, y, z]) => V(x, y, z)), under = i => middle[i].clone().add(V(0, -CLUMPS[i][3] * 0.42, 0));
  /** How far out a clump reaches in a direction: round, flatter below, with bulges. */
  const swell = (i, x, y, z) => CLUMPS[i][3] * (0.80 + 0.42 * noise2(x * 1.9 + i * 7.7 + 20, y * 1.9 + z * 2.3 + 20)) * (y < 0 ? 1 - 0.30 * -y : 1);
  // the leaves hang in tufts, with sky between them, so that no clump is a ball; and a few stray twigs reach out past the rest
  const tufts = CLUMPS.flatMap((c, i) => Array.from({ length: 19 }, (_, k) => {
    const stray = k > 14, y = stray ? own() * 1.1 - 0.35 : 0.98 - 1.6 * (k + 0.5) / 15, f = k * 2.4 + own() * 0.9 + i, s = Math.sqrt(1 - y * y), x = Math.cos(f) * s, z = Math.sin(f) * s;
    const l = swell(i, x, y, z) * (stray ? 1.14 + 0.24 * own() : 0.66 + 0.32 * own());
    return { i, stray, way: V(x, y, z), at: middle[i].clone().add(V(x * l, y * l * 0.86, z * l)), r: c[3] * (stray ? 0.16 : 0.25 + 0.15 * own()) };
  }));
  const high = V(0.34, 1.42, 0), trunk = limb(V(0, 0, 0), V(-0.05, 1, 0).normalize(), high, 0.235, 0.125, 22, 14, 1.0);
  const fork = line[14], up = line[15].clone().sub(line[13]).normalize();         // the first limb goes off to the left, and the trunk parts again higher up
  for (const [root, going, knee, r, holds] of [[fork, up, V(-0.50, 1.62, 0.02), 0.112, [0, 1, 6]], [high, trunk, V(0.24, 2.05, 0.10), 0.085, [2, 5]], [high, trunk, V(0.92, 1.86, -0.02), 0.100, [4, 3, 7]]]) {
    const out = V(knee.x - root.x, 0, 0).multiplyScalar(1.1).add(going).normalize();
    const way = limb(root.clone().addScaledVector(going, -0.09), out, knee, r * 1.12, r * 0.78, 9, 9);
    for (const i of holds) {
      const end = under(i), on = limb(knee.clone().addScaledVector(way, -0.05), way, end, r * 0.70, r * 0.32, 9, 7);
      for (const t of tufts) if (t.i === i) limb(end.clone().addScaledVector(on, -0.02), on, t.at, r * (t.stray ? 0.16 : 0.24), 0.005, 5, 3);      // and inside the clump it breaks up into twigs, one to each tuft
    }
  }
  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
  wood.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nn), 3));
  wood.setIndex(ix);
  const uFoot = { value: foot };
  const sway = /* glsl */`vec3 lean(vec3 p) { vec2 w = windAt(uFoot + p * 0.3); float k = p.y * p.y; p.xz += w * k * 0.0050 + vec2(sin(uTime * 0.38 + p.x), cos(uTime * 0.31 + p.z)) * k * 0.0006; return p; }`;
  const bark = new THREE.ShaderMaterial({ name: 'old tree bark',
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uFoot },
    vertexShader: GLSL + `uniform vec3 uFoot; out vec3 vP, vN, vL; ${sway} void main() { vL = position; vP = uFoot + lean(position); vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: GLSL + /* glsl */`in vec3 vP, vN, vL; out vec4 o;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float b = texture(uNoise, vec2(atan(vN.z, vN.x) * 0.9, vL.y * 0.16)).g, f = texture(uNoise, vec2(atan(vN.z, vN.x) * 2.0, vL.y * 0.5)).a;
  vec3 alb = vec3(0.030, 0.034, 0.040) * (0.35 + 1.3 * b * f * 2.0);
  // the moon is behind and to the right: it only catches that edge of the wood, broken up by the bark
  float rim = pow(1.0 - sat(abs(dot(n, v))), 2.2) * smoothstep(0.15, 0.85, n.x) * (0.35 + 1.1 * f) * smoothstep(0.0, 0.9, vL.y) * smoothstep(0.3, 1.0, length(vN));
  vec3 c = alb * vec3(0.10, 0.17, 0.32) * (0.6 + 0.4 * n.x) + MOONLIGHT * (alb * smoothstep(0.1, 1.0, n.x) * 0.45 + 0.26 * rim) + alb * glowAt(vP).rgb * 3.0 * exp(-max(vL.y, 0.0));
  o = vec4(haze(c, vP), 1.0);
}`,
  });
  // ---- the leaves: sprig by sprig, in tufts, over a small dark heart that closes the middle of each clump to the sky ----
  const heart = [], heartOut = [], heartIx = [], crown = V(0.2, 2.65, 0);
  CLUMPS.forEach((_, i) => {
    const R = 9, S = 16, start = heart.length / 3;
    for (let a = 0; a <= R; a++) for (let b = 0; b <= S; b++) {
      const e = a / R * Math.PI, f = b / S * Math.PI * 2, x = Math.sin(e) * Math.cos(f), y = Math.cos(e), z = Math.sin(e) * Math.sin(f), r = swell(i, x, y, z) * (0.22 + 0.48 * noise2(x * 3.1 + i * 3.3 + 40, y * 3.1 + z * 2.7 + 40));
      heart.push(middle[i].x + x * r, middle[i].y + y * r * 0.82, middle[i].z + z * r); heartOut.push(x, y, z, i);
      if (a < R && b < S) { const k = start + a * (S + 1) + b; heartIx.push(k, k + 1, k + S + 1, k + 1, k + S + 2, k + S + 1); }
    }
  });
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(heart), 3));
  hg.setAttribute('aOut', new THREE.BufferAttribute(new Float32Array(heartOut), 4));
  hg.setIndex(heartIx);
  const lg = new THREE.InstancedBufferGeometry(), sprig = [], petals = [], sprigIx = [];
  for (let k = 0; k < 5; k++) {                         // five leaves on a sprig, each folded along its middle
    const a = [-1.15, 1.15, -0.55, 0.6, 0][k], y0 = [0.05, 0.25, 0.55, 0.7, 0.85][k], c = Math.cos(a), s = Math.sin(a), L = 0.95 - 0.06 * k, z = (k % 2 - 0.5) * 0.35;
    const pt = (x, y, lift) => sprig.push(x * c + y * s, y0 + y * c - x * s, lift + z * y);
    pt(0, 0, 0); pt(0.24, 0.50 * L, 0.10); pt(0, L, -0.06); pt(-0.24, 0.50 * L, 0.10);
    const petal = (x, y, lift) => { const g = k * 1.2566; petals.push(x * Math.cos(g) + y * Math.sin(g), y * Math.cos(g) - x * Math.sin(g), lift, y); };
    petal(0, 0, 0); petal(0.30, 0.66, 0.16); petal(0, 1, 0.24); petal(-0.30, 0.66, 0.16);       // the same five leaves, when they open as a flower
    sprigIx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  }
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sprig), 3));
  lg.setAttribute('aPetal', new THREE.BufferAttribute(new Float32Array(petals), 4));
  lg.setIndex(sprigIx);
  leaves = Math.round(leaves * 1.8);
  const at = new Float32Array(leaves * 4), way = new Float32Array(leaves * 4), out = new Float32Array(leaves * 4), tips = [];
  // where in its clump each note's light lands: on the side we see, and a little apart from the others
  const spots = Array.from({ length: EMBERS }, (_, k) => {
    const i = Math.floor(k / SLOTS), a = k % SLOTS / SLOTS * 6.283 + i, r = CLUMPS[i][3] * 0.55;
    return middle[i].clone().add(V(Math.cos(a) * r, Math.sin(a) * r * 0.7, r * 0.9));
  });
  const room = tufts.reduce((s, t) => s + t.r ** 2, 0), big = Math.min(2.4, Math.sqrt(9400 / leaves));
  const every = Math.max(2, Math.min(9, Math.round(leaves / 1000))), leafAt = V(0, 0, 0), leafOut = V(0, 0, 0);
  for (let k = 0; k < leaves; k++) {
    let j = 0; for (let q = own() * room; j < tufts.length - 1 && (q -= tufts[j].r ** 2) > 0;) j++;
    const t = tufts[j]; let y, f, s, tries = 0;
    do {
      y = 1 - 2 * own() ** 1.25; f = own() * 6.283; s = Math.sqrt(1 - y * y);
      const l = t.r * (0.30 + 0.85 * own() ** 0.8);
      leafAt.set(Math.cos(f) * s * l, y * l * 0.62, Math.sin(f) * s * l).add(t.at);
    } while (noise2(leafAt.x * 4.1 + 9, leafAt.y * 4.6 + 2) < 0.30 && tries++ < 6);       // holes right through the crown, as we look at it, for the sky to show
    leafOut.set(Math.cos(f) * s, y, Math.sin(f) * s).multiplyScalar(0.55).addScaledVector(t.way, 0.75).normalize();
    at.set([leafAt.x, leafAt.y, leafAt.z, (0.046 + 0.026 * own()) * big], k * 4);
    way.set([f + (own() - 0.5) * 2.4, Math.asin(y) * 0.5 - 0.25 + (own() - 0.5) * 1.3, own(), own()], k * 4);
    let from = t.i;
    if (k % every === 0 && leafOut.z > -0.25) {         // one that can flower: it belongs to a note's place near it, now and then one in the next clump
      let best = Infinity;
      spots.forEach((p, q) => { const far = p.distanceTo(leafAt) + own() * 0.85; if (far < best) { best = far; from = 100 + q; } });
    }
    out.set([leafOut.x, leafOut.y, leafOut.z, from], k * 4);
    if (k % 8 === 0) tips.push(leafAt.clone());
  }
  lg.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4));
  lg.setAttribute('iWay', new THREE.InstancedBufferAttribute(way, 4));
  lg.setAttribute('iOut', new THREE.InstancedBufferAttribute(out, 4));     // which way is out of its clump, and which clump; or, for one that can flower, 100 and the number of its light
  lg.instanceCount = leaves;
  const uniforms = { ...shared, uFoot, uEmber: { value: Array.from({ length: EMBERS }, () => new THREE.Vector4(0, 0, 0, -1e6)) }, uKeep: { value: 1 }, uSpot: { value: spots }, uCrown: { value: crown } };
  const crownLight = GLSL + /* glsl */`uniform vec3 uFoot, uCrown; uniform vec4 uEmber[${EMBERS}]; uniform vec3 uSpot[${EMBERS}]; uniform float uKeep; ${sway}
// A note that flew here opens some flowers (see the leaves, below). The leaves round about only catch a little of their light.
vec3 embers(vec3 p, float clump) {
  vec3 sum = vec3(0.0);
  for (int k = 0; k < ${SLOTS}; k++) {
    int i = int(clump + 0.5) * ${SLOTS} + k;
    vec4 e = uEmber[i];
    float far = length(p - uSpot[i]), t = uTime - e.w - far * 2.2;
    if (t <= 0.0 || t > 60.0) continue;
    sum += e.rgb * smoothstep(0.0, 2.0, t) * exp(-t / 6.0) * exp(-far * far * 5.0);
  }
  return sum * uKeep * (0.08 + 0.10 * uCrowd);                   // with nobody here, the meadow's own notes light it only faintly
}
// How a clump takes the moon: its upper right edge is lit, and it is dark below and where it faces the rest of the crown.
vec2 shape(vec3 n, vec3 p) {
  vec3 whole = normalize(p - uCrown + 1e-4), m = normalize(n + whole * 0.45);
  float moon = smoothstep(0.25, 1.0, dot(m, normalize(vec3(0.80, 0.55, -0.25))));
  return vec2(moon * moon * (0.55 + 0.45 * sat(dot(n, whole) + 0.5)), (0.30 + 0.70 * sat(0.5 + 0.5 * n.y)) * (0.55 + 0.45 * sat(dot(n, whole) + 0.4)));
}`;
  const crownColour = GLSL + /* glsl */`
vec3 crown(vec3 alb, vec2 shape, vec3 lit, vec3 p) {
  return alb * (MOONLIGHT * shape.x * 2.3 + vec3(0.13, 0.22, 0.40) * shape.y + uWaveCol * washAt(p) * 1.6 * shape.y) + lit * (0.05 + 1.05 * shape.y * shape.y) * 0.80;
}`;
  const inside = new THREE.ShaderMaterial({ name: 'old tree heart',
    glslVersion: THREE.GLSL3, uniforms, side: THREE.DoubleSide,
    vertexShader: crownLight + /* glsl */`in vec4 aOut; out vec3 vP, vLit; out vec2 vS;
void main() { vP = uFoot + lean(position); vS = shape(aOut.xyz, position); vLit = embers(position, aOut.w); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: crownColour + /* glsl */`in vec3 vP, vLit; in vec2 vS; out vec4 o;
void main() { o = vec4(haze(crown(vec3(0.010, 0.022, 0.024), vS, vLit * 0.10, vP), vP), 1.0); }`,
  });
  const leaf = new THREE.ShaderMaterial({ name: 'old tree leaves',
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms,
    vertexShader: crownLight + /* glsl */`in vec4 iAt, iWay, iOut, aPetal; out vec3 vP, vN, vLit; out vec4 vF; out vec2 vS; out float vK;
void main() {
  vec3 p0 = lean(iAt.xyz); vec2 w = windAt(uFoot + iAt.xyz);
  float a = iWay.x, b = iWay.y + sin(uTime * (0.5 + 0.5 * iWay.z) + iWay.w * 40.0) * (0.05 + 0.30 * length(w));
  vec3 up = vec3(cos(a) * cos(b), sin(b), sin(a) * cos(b)), sd = normalize(vec3(-sin(a), 0.0, cos(a)) + 1e-4), n = cross(sd, up);
  vec3 way = sd * position.x + up * position.y + n * position.z;
  vF = vec4(0.0); vLit = vec3(0.0);
  if (iOut.w < 99.0) vLit = embers(iAt.xyz, iOut.w);
  else {
    // One leaf in several is a bud. When its note lands it opens, those nearest the landing first; it glows for some
    // twenty seconds, each closing in its own time, and leaves a trace for the rest of the song.
    int i = int(iOut.w - 99.5); vec4 e = uEmber[i];
    float t = uTime - e.w - length(iAt.xyz - uSpot[i]) * 2.6 - iWay.w * 0.8;
    if (t > 0.0 && t < 400.0) {
      float rise = smoothstep(0.0, 1.6, t), shut = smoothstep(26.0, 11.0, t + iWay.z * 7.0), trace = 0.07 * exp(-t / 70.0);
      float open = rise * max(shut, 0.45 * exp(-t / 70.0)) * uKeep;
      vF.rgb = e.rgb * rise * (shut * (0.35 + 0.65 * exp(-t / 7.0)) + trace) * uKeep * (0.42 + 0.58 * uCrowd);      // uKeep takes it all out with the song
      vec3 face = normalize(iOut.xyz * 0.7 + normalize(uEye - uFoot) * 0.8), fs = normalize(cross(vec3(0.0, 1.0, 0.0), face)), fu = cross(face, fs);
      float g = iWay.x; vec2 r = mat2(cos(g), sin(g), -sin(g), cos(g)) * aPetal.xy;
      way = mix(way, (fs * r.x + fu * r.y + face * (aPetal.z + 0.8)) * (0.66 + 0.75 * iWay.z * iWay.z), open);
      vF.w = 1.0 - aPetal.w;
    }
  }
  vP = uFoot + p0 + way * iAt.w; vN = n; vK = iWay.z;
  vS = shape(iOut.xyz, iAt.xyz);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: crownColour + /* glsl */`in vec3 vP, vN, vLit; in vec4 vF; in vec2 vS; in float vK; out vec4 o;
void main() {
  float turn = 0.78 + 0.44 * abs(dot(normalize(vN), normalize(vec3(0.5, 0.5, 0.7))));      // leaves differ a little; the clump is what is lit
  vec3 alb = mix(vec3(0.026, 0.046, 0.050), vec3(0.050, 0.070, 0.082), vK);
  vec3 c = crown(alb, vS, vLit, vP) * turn;
  vec3 petal = max(vF.rgb, 0.0); float heart = sat(vF.w);      // on a petal smaller than a pixel these come from outside its edges
  c += petal * (0.55 + 4.5 * heart * heart) + dot(petal, vec3(0.33)) * 2.6 * heart * heart * heart;            // a flower is palest at its heart
  o = vec4(haze(c, vP), 1.0);
}`,
  });
  const group = new THREE.Group();
  for (const m of [new THREE.Mesh(wood, bark), new THREE.Mesh(hg, inside), new THREE.Mesh(lg, leaf)]) { m.frustumCulled = false; m.renderOrder = 4; group.add(m); }
  // where its leaves are, for things that fly to them or fall from them
  let turn = 0;
  /** A bough for a light to fly to: where it lands goes in `out`, and its number (the uEmber that lights it) is returned. The clumps take turns, and view.js sends lights seldom enough that a place's flowers have shut before it is needed again. */
  const bough = out => { const i = turn * 5 % CLUMPS.length, slot = i * SLOTS + Math.floor(turn / CLUMPS.length) % SLOTS; turn++; out.copy(spots[slot]).add(foot); return slot; };
  const somewhere = out => out.copy(tips[Math.floor(rng() * tips.length)]).add(foot);
  return { group, bough, somewhere, uniforms };
}

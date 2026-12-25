// What every part of the world shares: where things stand, the light, the air, and the
// shader code for them. The meadow's own numbers (x and z from 0 to 1) come from garden.js;
// this file says where that is in the 3D world.
import * as THREE from 'three';

export const FOV = 36;
export const EYE = new THREE.Vector3(0, 1.5, 6);
const HALF = Math.tan((FOV / 2) * Math.PI / 180);
export const PITCH = 0.068;               // the camera looks up a touch: ground below, two thirds sky
export const NEAR = 4.3, FAR = 17;        // how far from the eye the meadow's plants stand (z 1 and 0)
export const TALL = 3.3;                  // world height of what was one screen height in the old picture

/** Distance from the eye for a depth z (0 far, 1 near). Squared, so the near rows aren't crowded. */
export const distOf = z => NEAR + (FAR - NEAR) * (1 - z) ** 1.25;
/** World x of a fraction x across the picture, at that distance: the meadow widens as you look. */
export const wideAt = d => 2 * d * HALF * (16 / 9);
export function place(x, z, out = {}) {
  const d = distOf(z);
  out.x = (x - 0.5) * wideAt(d);
  out.z = EYE.z - d;
  out.y = ground(out.x, out.z);
  return out;
}

// ---- the land ---------------------------------------------------------------------------
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash2(i, j) { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function noise2(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const p = hash2(i, j), q = hash2(i + 1, j), r = hash2(i, j + 1), s = hash2(i + 1, j + 1);
  return p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b;
}
export function fbm2(x, y, oct = 5) { let s = 0, a = 0.5; for (let i = 0; i < oct; i++) { s += a * noise2(x, y); x = x * 2.03 + 17.1; y = y * 2.01 + 9.2; a *= 0.5; } return s; }

/** Height of the ground. The meadow rolls gently, then falls away into the valley before the hills. */
export function ground(x, z) {
  const d = EYE.z - z;
  let h = 0.16 * Math.sin(x * 0.31 + 0.8) * Math.cos(z * 0.23) + 0.1 * Math.sin(x * 0.77 + z * 0.41 + 2) + 0.05 * Math.sin(x * 1.9 - z * 1.3);
  h += smooth(9, 24, d) * (0.10 + 0.42 * Math.sin(x * 0.085 + 2.5));     // a low rise at the meadow's far side, dipping under the moon
  h -= smooth(12, 25, d) * 0.62 * Math.exp(-(((x - d * 0.33) / (d * 0.16 + 1.5)) ** 2));     // a dip under the moon, so the lake shows
  h -= smooth(25, 62, d) * 4.4;                                          // and beyond it, the valley
  return h;
}

// ---- textures made once at load --------------------------------------------------------------
/** Tiling noise, four different fields in one texture. */
export function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const grids = new Map();
  const grid = (n, c) => {
    const k = n * 8 + c;
    let g = grids.get(k);
    if (!g) { g = new Float32Array(n * n); for (let i = 0; i < n * n; i++) g[i] = hash2(i * 7 + c * 1013, n * 31 + c); grids.set(k, g); }
    return g;
  };
  for (let c = 0; c < 4; c++) {
    const f = new Float32Array(size * size);
    let amp = 0.5;
    for (let n = [4, 8, 6, 32][c]; n <= size / 2 && amp > 0.02; n *= 2, amp *= [0.5, 0.55, 0.6, 0.5][c]) {
      const g = grid(n, c), s = n / size;
      for (let y = 0; y < size; y++) {
        const v = y * s, j = Math.floor(v), fy = v - j, wy = fy * fy * (3 - 2 * fy), r0 = j * n, r1 = ((j + 1) % n) * n;
        for (let x = 0; x < size; x++) {
          const u = x * s, i = Math.floor(u), fx = u - i, wx = fx * fx * (3 - 2 * fx), i1 = (i + 1) % n;
          const a = g[r0 + i], b = g[r0 + i1], p = g[r1 + i], q = g[r1 + i1];
          f[y * size + x] += amp * (a + (b - a) * wx + (p - a) * wy + (a - b - p + q) * wx * wy);
        }
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < f.length; i++) data[i * 4 + c] = 255 * (f[i] - lo) / (hi - lo);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** The moon's face: seas, craters with lit rims, and bright rays thrown out from the young ones. */
export function moonTexture(size = 384) {
  const v = new Float32Array(size * size), H = size / 2;
  const at = (x, y) => { const X = Math.round(x), Y = Math.round(y); return X >= 0 && Y >= 0 && X < size && Y < size ? Y * size + X : -1; };
  const seas = [[-0.36, 0.42, 0.34], [-0.05, 0.36, 0.22], [0.22, 0.30, 0.24], [0.38, 0.08, 0.24], [0.58, 0.22, 0.13], [-0.55, 0.05, 0.40], [-0.30, -0.22, 0.24], [-0.62, 0.36, 0.22], [0.52, -0.10, 0.15]];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x - H) / H, w = (y - H) / H;
    let sea = 0;
    const wob = fbm2(u * 5 + 20, w * 5 + 20, 5) - 0.48;
    for (const [a, b, r] of seas) sea = Math.max(sea, 1 - smooth(r * 0.72, r * 1.08, Math.hypot(u - a, w - b) + wob * 0.34));
    const fine = fbm2(u * 14 + 5, w * 14 + 9, 5);
    v[y * size + x] = 0.80 + (fine - 0.48) * 0.34 - sea * (0.40 + 0.22 * (fbm2(u * 7 + 2, w * 7, 4) - 0.45));
  }
  for (let i = 0; i < 420; i++) {
    const r = (0.007 + 0.065 * hash2(i, 3) ** 5) * H, a = hash2(i, 1) * 6.283, d = Math.sqrt(hash2(i, 2)) * 0.97 * H, cx = H + Math.cos(a) * d, cy = H + Math.sin(a) * d;
    const deep = 0.10 + 0.16 * hash2(i, 5);
    for (let y = -r * 1.5; y <= r * 1.5; y++) for (let x = -r * 1.5; x <= r * 1.5; x++) {
      const k = at(cx + x, cy + y), q = Math.hypot(x, y) / r;
      if (k < 0 || q > 1.5) continue;
      v[k] += deep * (Math.exp(-(((q - 1) / 0.20) ** 2)) * (0.65 - 0.55 * (x - y) / (r * 1.4)) - 0.55 * (1 - smooth(0.6, 0.95, q)));
    }
  }
  for (const [a, b, n, far, k] of [[-0.10, -0.66, 15, 1.15, 0.30], [-0.36, 0.12, 9, 0.34, 0.22], [0.68, 0.10, 7, 0.22, 0.16]]) {
    for (let i = 0; i < n; i++) {
      const g = i / n * 6.283 + hash2(i, 40) * 0.5, L = far * (0.45 + 0.55 * hash2(i, 41));
      for (let s = 0; s < L * H; s += 0.5) { const t = s / (L * H), sp = (hash2(i, Math.floor(s) + 60) - 0.5) * (1 + 7 * t); const j = at(H + a * H + Math.cos(g) * s - Math.sin(g) * sp, H + b * H + Math.sin(g) * s + Math.cos(g) * sp); if (j >= 0) v[j] += k * 0.5 * (1 - t) ** 1.5; }
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < v.length; i++) { const b = Math.max(0, Math.min(255, v[i] * 215)); data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = b; data[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// ---- light and air: the uniforms every material points at ---------------------------------------
export const MOON_DIR = new THREE.Vector3(0.345, 0.283, -1).normalize();
// The square of ground the light map covers: x from -MAP.x to MAP.x, z from MAP.z0 (far) to MAP.z1 (near)
export const MAP = { x: 15, z0: -15, z1: 5.5 };

export function sharedUniforms() {
  return {
    uTime: { value: 0 },
    uNoise: { value: null },
    uLight: { value: null },               // what glows on the ground: rgb light, a the shade plants cast
    uPush: { value: null },                // how hard and which way the ground's waves push the grass
    uMoonDir: { value: MOON_DIR.clone() },
    uDawn: { value: 0 },
    uGust: { value: [new THREE.Vector3(1e3, 1, 0), new THREE.Vector3(1e3, 1, 0)] },   // since it set off, way, force
    uWave: { value: new THREE.Vector4(0, 0, 0, 0) },                                  // a wash of light on a chord change: how far it has come, strength
    uWaveCol: { value: new THREE.Color(0.5, 0.8, 1) },
    uPulse: { value: 0 },
    uCrowd: { value: 0 },                  // 0 when nobody is here, 1 with a few players: the meadow's own steps back for theirs
    uEye: { value: EYE.clone() },
    uPxAt: { value: 0.0006 },              // a pixel's width, a step away from the eye; set from the real drawing height
    uFar: { value: 1 },                    // 0 while the meadow is hidden
  };
}

export const GLSL = /* glsl */`
precision highp float;
uniform float uTime, uDawn, uPulse, uCrowd;
uniform sampler2D uNoise, uLight, uPush;
uniform vec3 uMoonDir, uEye, uWaveCol;
uniform vec3 uGust[2];
uniform vec4 uWave;
#define PI 3.14159265
const vec3 MOONLIGHT = vec3(0.62, 0.78, 1.12);
float sat(float v) { return clamp(v, 0.0, 1.0); }
float sq(float v) { return v * v; }       // pow() of a negative number is undefined, and one bad pixel becomes a great square of bloom
float hash1(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }

// The night air, looking along d: a deep blue that lifts towards the horizon and round the moon.
vec3 air(vec3 d) {
  float up = max(d.y, 0.0);
  float m = max(dot(d, uMoonDir), 0.0);
  vec3 zen = mix(vec3(0.0012, 0.0030, 0.0130), vec3(0.0050, 0.0045, 0.0200), uDawn);
  vec3 mid = mix(vec3(0.0042, 0.0125, 0.0420), vec3(0.0160, 0.0130, 0.0500), uDawn);
  vec3 low = mix(vec3(0.0170, 0.0440, 0.0950), vec3(0.0720, 0.0430, 0.0950), uDawn);
  vec3 c = mix(low, mid, smoothstep(0.0, 0.17, up));
  c = mix(c, zen, smoothstep(0.10, 0.50, up));
  c += vec3(0.050, 0.085, 0.150) * pow(m, 14.0) * 0.55 + vec3(0.21, 0.29, 0.42) * pow(m, 90.0) * 0.42;
  return c;
}
// Distance haze: thin over the meadow, lying thick in the valley.
float hazeAmount(vec3 p) {
  vec3 v = p - uEye;
  float d = length(v);
  float a = 0.0062, k = 0.17;
  float dy = v.y * k;
  float low = exp(-max(uEye.y, -20.0) * k) * (abs(dy) > 1e-3 ? (1.0 - exp(-dy)) / dy : 1.0);
  return 1.0 - exp(-d * a * low * 1.25 - d * 0.0009);
}
vec3 haze(vec3 col, vec3 p) {
  vec3 d = normalize(p - uEye);
  d.y = max(d.y, 0.015);
  return mix(col, air(d) * 1.12, hazeAmount(p));
}

// ---- wind: a breath that never stops, and slow swells that cross with a front -------------------------
vec2 windAt(vec3 p) {
  float n = texture(uNoise, p.xz * 0.021 + vec2(uTime * 0.0075, uTime * 0.0032)).r - 0.5;
  float f = texture(uNoise, p.xz * 0.11 + vec2(uTime * 0.022, -uTime * 0.012)).g - 0.5;
  vec2 w = vec2(n * 0.36 + f * 0.13, f * 0.10 + n * 0.10);
  float k = p.x / 24.0 + 0.5 + n * 0.35;
  for (int i = 0; i < 2; i++) {          // a swell of air: it leans things over slowly and lets them come slowly back
    float s = uGust[i].x - (uGust[i].y > 0.0 ? k : 1.0 - k) * 11.0;
    if (s < -3.0 || s > 9.0) continue;
    w += vec2(uGust[i].y, 0.22) * uGust[i].z * smoothstep(-3.0, 1.0, s) * smoothstep(9.0, 0.5, s) * (0.8 + f * 0.6);
  }
  return w;
}

// ---- light lying on the ground, painted each frame by lightmap.js -------------------------------
vec2 mapUv(vec3 p) { return vec2((p.x + ${MAP.x.toFixed(1)}) / ${(2 * MAP.x).toFixed(1)}, (p.z - ${MAP.z0.toFixed(1)}) / ${(MAP.z1 - MAP.z0).toFixed(1)}); }
float mapEdge(vec2 u) { vec2 e = smoothstep(vec2(0.0), vec2(0.03), u) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - u); return e.x * e.y; }
vec4 glowAt(vec3 p) { vec2 u = mapUv(p); return textureLod(uLight, u, 0.0) * vec4(1.35, 1.35, 1.35, 1.0) * mapEdge(u); }
vec2 pushAt(vec3 p) { vec2 u = mapUv(p); return textureLod(uPush, u, 0.0).rg * mapEdge(u); }
// A chord change washes over the land from the hills towards us.
float washAt(vec3 p) {
  float d = length(p.xz - uEye.xz) + (texture(uNoise, p.xz * 0.03).r - 0.5) * 16.0;
  float s = (d - uWave.x) / 4.5;                          // a wide, broken front: light passing over, not a stripe
  return 0.55 * uWave.y * exp(-s * s * (s > 0.0 ? 0.35 : 1.6));
}
`;

export const colour = (hex, k = 1) => { const c = new THREE.Color(hex); return c.multiplyScalar(k); };

// Tufts: a fountain of thin grass stalks, each bowed over by a feathery plume. The plumes come up furled and
// fluff out from the bottom; every grain has a small light in it, and long silky hairs catch the glow.
import { Shape, LEAFY } from './kit.js';
import { THREAD } from './puff.js';

const STALKS = 6, GRAINS = 30;

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < 9; k++) s.blade(2, 10, 1, 0, k, 0);
    for (let k = 0; k < STALKS; k++) {
      s.sheet(1, 14, (u, v) => [u * 2 - 1, v, 0, 0, v, k, 0, u, v]);
      for (let j = 0; j < GRAINS; j++) {
        s.sheet(1, 3, (u, v) => [u * 2 - 1, v, 0, 2, (j + 0.5) / GRAINS, k, j, u, v]);
        for (let i = 0; i < 4; i++) {           // its hairs
          const at = (x, y) => s.vert(x, y, i, 3, (j + 0.5) / GRAINS, k, j, x * 0.5 + 0.5, y);
          s.ix.push(at(-1, 0), at(1, 0), at(0, 1));
        }
      }
    }
    return s;
  },
  sway: 1.1,
  vert: THREAD + /* glsl */`
vec3 stalk(float k, float t, float g) {
  float a = (k + 0.7 * rnd(30.0 + k)) * 1.0472 + rnd(1.0) * 6.0, o = 0.26 + 0.42 * rnd(3.0 + k), h = 0.98 + 0.42 * rnd(6.0 + k), t2 = t * t;
  float nod = (0.30 + 0.16 * rnd(12.0 + k)) * g * g;                             // bows as the plume fills
  nod += 0.025 * sin(uTime * (1.3 + 0.5 * rnd(15.0 + k)) + k * 2.0) + 0.05 * iA.w * sin(uTime * 14.0 + k);
  return vec3(cos(a) * o * t2, h * (t - nod * t2 * t2), sin(a) * o * t2) * H * g;
}
void form(inout Pt q) {
  look();
  H = H * 1.05 + 0.16;
  float k = aP.z, t0 = age - 0.05 * k, g = pop(t0 / 0.8);
  if (PART(1)) {
  float gl = ease((age - 0.02 * k) / 0.6);
  q = leafAt(position.x, position.y, k * 2.4 + seed * 9.0, H * (0.75 + 0.5 * rnd(20.0 + k)) * gl, max(0.0050, px() * 0.7), 0.90, 0.4);
  vM = vec4(1.0, 0.0, 0.0, 0.2 + 0.8 * position.y); return;
  }
  if (PART(0)) {
  float t = position.y; vec3 c = stalk(k, t, g), T = stalk(k, t + 0.02, g) - c;
  q.p = c + beside(c, T) * position.x * max(0.0030 - 0.0018 * t, px() * 0.6); q.n = normalize(eyeAt - c + vec3(0.0, 0.0, 1e-4));
  vM = vec4(0.0, 1.0, t, 0.3 + 0.7 * t); return;
  }
  // the plume: grains set round the last part of the stalk, small at both ends
  float f = aP.y, j = aP.w, plume = 0.40 + 0.10 * rnd(18.0 + k), t = 1.0 - plume * (1.0 - f);
  vec3 c = stalk(k, t, g), T = normalize(stalk(k, t + 0.02, g) - c + vec3(0.0, 1e-5, 0.0));
  float fluff = pop((t0 - 0.45 - 0.45 * f) / 0.6), own = hash1(j * 2.7 + k * 13.0 + seed * 50.0);
  vec3 u = normalize(cross(T, vec3(0.31, 0.12, 0.94))), w = cross(T, u);
  float a = j * 2.39996, full = sin(PI * pow(f, 0.75) * 0.93 + 0.12);
  vec3 r = u * cos(a) + w * sin(a);
  float S = 0.55 + 0.7 * H;
  vec3 dir = normalize(T + r * (0.10 + 0.75 * fluff * (0.6 + 0.4 * full)) - vec3(0.0, 0.18 * fluff, 0.0));
  vec3 base = c + r * 0.006 * S * full * fluff;
  float len = 0.030 * S * (0.55 + 0.45 * full) * (0.8 + 0.4 * own) * sat(t0 * 3.0);
  if (PART(2)) {
  float v = position.y, wide = len * 0.135 * sin(PI * min(0.985, 0.06 + 0.94 * pow(v, 0.8)));
  q.p = base + dir * len * v + beside(base, dir) * position.x * wide; q.n = normalize(r * 0.35 + normalize(eyeAt - base));
  vM = vec4(2.0, sat(fluff), own, 1.0); return;
  }
  float h = position.z;
  vec3 hair = normalize(dir + (u * cos(a + h * 1.6) + w * sin(a + h * 1.6)) * 0.42 * fluff - vec3(0.0, 0.10 * h, 0.0));
  float reach_ = 0.092 * S * (0.35 + 0.65 * full) * (0.7 + 0.5 * hash1(j + h * 9.0 + k * 3.0)) * sat(fluff + 0.25);
  vec3 b0 = base + dir * len * (0.3 + 0.2 * h);
  float thick = max(0.0005, px() * 0.42);
  q.p = b0 + hair * reach_ * position.y + beside(b0, hair) * position.x * thick; q.n = normalize(r + hair);
  vM = vec4(3.0, sat(fluff), clamp(0.0005 / thick, 0.35, 1.0), 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  vec2 uv = clamp(vUv, 0.0, 1.0); float my = clamp(vM.y, 0.0, 3.0), mz = sat(vM.z);
  float live = my * (0.70 + 1.0 * uBeat);
  if (vM.x < 0.5) { alb = mix(green(0.6), vCol * 0.30, mz * mz); emit = vCol * 0.14 * mz * mz * mz * live; return; }
  if (vM.x < 1.5) { alb = green(0.15 + 0.6 * uv.y); thin = 0.9; gloss = 0.05; return; }
  float t = uv.y, x = abs(uv.x * 2.0 - 1.0);
  if (vM.x < 2.5) {       // a grain: a dark husk, split down the middle to show the light inside
  alb = mix(vCol * 0.16, vec3(0.16, 0.12, 0.08), 0.25) * (0.5 + 0.5 * t); gloss = 0.08; thin = 0.6;
  float slit = (1.0 - x * x) * smoothstep(1.05, 0.25, t);
  emit = mix(vCol, vec3(1.0, 0.92, 0.75), 0.16 * slit) * (0.02 + (0.35 + 1.5 * mz * mz) * slit * slit * slit) * live; return;
  }
  alb = mix(vCol, vec3(1.0), 0.12) * 0.40; thin = 1.0; gloss = 0.05;
  emit = mix(vCol, vec3(1.0), 0.10) * (0.12 + 0.55 * (1.0 - t) * (1.0 - t)) * live * mz;
}`,
};

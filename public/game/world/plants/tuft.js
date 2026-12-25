// Tufts: a fountain of fine grass, strung with light. Each stalk arches over into a loose plume of hair-thin threads, and
// every thread carries a drop of light at its end, as dew does. The plumes come up furled, then spill open and droop.
import { Shape, LEAFY, EMBER, TALL, grandOf } from './kit.js';
import { THREAD } from './puff.js';

const STALKS = 6, HAIRS = 22, BLADES = 6, BENDS = 5;

const tall = p => (0.20 + p.h * TALL * 2.4) * grandOf(p);

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < BLADES; k++) s.blade(2, 7, 1, 0, k, 0);
    for (let k = 0; k < STALKS; k++) {
      s.sheet(1, 16, (u, v) => [u * 2 - 1, v, 0, 0, v, k, 0, u, v]);
      for (let j = 0; j < HAIRS; j++) {
        const at = (x, y, part) => s.vert(x, y, 0, part, (j + 0.5) / HAIRS, k, j, x * 0.5 + 0.5, y);
        let a = at(-1, 0, 2), b = at(1, 0, 2);                                                 // the thread, drawn to a point
        for (let i = 1; i < BENDS; i++) { const c = at(-1, i / BENDS, 2), d = at(1, i / BENDS, 2); s.ix.push(a, c, b, b, c, d); a = c; b = d; }
        s.ix.push(a, at(0, 1, 2), b);
        const d = [[0, 0], [-0.62, 0.34], [0.62, 0.34], [-1, 0.68], [1, 0.68], [-0.55, 0.96], [0.55, 0.96]].map(([x, y]) => at(x, y, 3));      // the drop, turned to the eye and shaded as if it were round
        for (let i = 0; i < 5; i++) s.ix.push(d[i], d[i + 1], d[i + 2]);
      }
    }
    return s;
  },
  top: p => tall(p) * 0.92 + 0.16,
  show(p, o) { o.h = tall(p); o.r = 0.4; o.glow = 0.10; o.wide = 0.12; },
  sway: 1.1,
  vert: THREAD + /* glsl */`
out float vOwn;
// They fan out across the view, the middle ones tallest, and each bows further as its plume fills.
vec3 stalk(float k, float t, float g) {
  float a = (k - ${(STALKS - 1) / 2}) / ${(STALKS - 1) / 2} + 0.22 * (rnd(30.0 + k) - 0.5), way = a < 0.0 ? -1.0 : 1.0, t2 = t * t;
  float h = 1.62 - 0.52 * a * a + 0.24 * (rnd(6.0 + k) - 0.5), o = 0.44 * a + 0.12 * way, nod = (0.44 + 0.14 * rnd(12.0 + k)) * g * g;
  nod += 0.016 * sin(uTime * (0.4 + 0.2 * rnd(15.0 + k)) + k * 2.0) + 0.09 * sin(age * 4.0 - 0.5 * k) * exp(-age * 1.0) + 0.03 * iA.w * sin(uTime * 5.0 + k);
  return rotY(-iPos.w) * vec3(o * (0.25 * t + 0.75 * t2) + way * 0.34 * nod * t2 * t2, h * (t - nod * t2 * t2), 0.34 * (rnd(3.0 + k) - 0.4) * t2) * H * g;
}
void form(inout Pt q) {
  look();
  H = H * 0.92 + 0.16;
  vOwn = 0.0;
  float k = aP.z, t0 = age - 0.025 * k, g = pop(t0 / 0.45);
  if (PART(1)) {      // the blades: long, arching over to either side
  float gl = ease((age - 0.02 * k) / 0.45);
  q = leafAt(position.x, position.y, mod(k, 2.0) * PI + 1.3 * (rnd(28.0 + k) - 0.5), H * (0.70 + 0.40 * rnd(20.0 + k)) * gl, max(0.0080, px() * 1.0) * (0.3 + 0.7 * gl), 0.45 + 0.50 * rnd(26.0 + k), 0.4);
  mat3 us = rotY(-iPos.w); q.p = us * q.p; q.n = us * q.n;
  vM = vec4(1.0, 1.0, 0.0, 0.2 + 0.8 * position.y); return;
  }
  if (PART(0)) {
  float t = position.y; vec3 c = stalk(k, t, g), T = stalk(k, t + 0.02, g) - c;
  q.p = c + beside(c, T) * position.x * max(0.0046 - 0.0034 * t, px() * mix(0.95, 0.5, t)); q.n = nz(eyeAt - c + vec3(0.0, 0.0, 1e-4));
  vM = vec4(0.0, 1.0, t, 0.3 + 0.7 * t); return;
  }
  // the plume: threads leave the last part of the stalk all round it, longest near its foot, and hang by their own weight
  float f = aP.y, j = aP.w, own = hash1(j * 2.7 + k * 13.0 + seed * 50.0), t = 1.0 - (0.40 + 0.06 * rnd(18.0 + k)) * (1.0 - f);
  float open = pop((t0 - 0.14 - 0.16 * f) / 0.50), a = j * 2.39996 + k;
  vOwn = own;
  vec3 c = stalk(k, t, g), T = nz(stalk(k, t + 0.015, g) - stalk(k, t - 0.015, g) + vec3(0.0, 1e-5, 0.0));
  vec3 r = stand(T) * vec3(cos(a), 0.0, sin(a));
  float S = H * (0.80 + 0.3 * rnd(21.0 + k)), len = S * (0.25 - 0.12 * f) * (0.70 + 0.55 * own) * sat(0.25 + 0.75 * open) * sat(t0 * 5.0);
  vec3 dir = nz(T + r * (0.06 + 0.62 * open * (1.0 - 0.35 * f))) * len, fall = vec3(0.0, -0.42 * open * len, 0.0);
  dir += rotY(-iPos.w) * vec3(0.02 * len * sin(uTime * 0.5 + own * 30.0), 0.0, 0.0);
  float v = PART(2) ? position.y : 1.0;
  vec3 at = c + dir * v + fall * v * v, run = dir + 2.0 * fall * v;
  // far off a thread can't get finer than a pixel, so there are fewer of them and the plume stays airy
  float keep = step(own, max(0.0042 / px(), 0.55));
  if (PART(2)) {
  float thick = max(0.0011, px() * 0.5);
  q.p = mix(c, at, keep) + beside(at, run) * position.x * thick * keep; q.n = nz(eyeAt - at);
  vM = vec4(2.0, 1.0, clamp(0.0011 / thick, 0.55, 1.0), 1.0); return;
  }
  vec3 hang = nz(nz(run + vec3(0.0, -1e-5, 0.0)) + vec3(0.0, -0.8, 0.0));
  float full = sq(hash1(own * 91.0)), big = max(0.0066 * S * (0.7 + 1.0 * full), (1.05 + 0.6 * full) * px()) * sat(open) * keep;       // mostly fine ones, and a few that are heavy
  q.p = at + hang * (position.y * 3.0 - 0.2) * big + beside(at, hang) * position.x * big; q.n = nz(eyeAt - at);
  vM = vec4(3.0, 0.86 + 0.14 * sin(uTime * 0.7 + own * 40.0), f, 1.0);
}`,
  frag: LEAFY + EMBER + /* glsl */`
uniform float uBeat;
in float vOwn;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  vec2 uv = clamp(vUv, 0.0, 1.0); float my = clamp(vM.y, 0.0, 4.5), mz = sat(vM.z);
  float live = my * (0.80 + 0.6 * uBeat) * mix(1.0, 1.5, step(vLit.y, 0.8)), t = uv.y, x = abs(uv.x * 2.0 - 1.0);
  float calm = live / (0.72 + 0.30 * live);                          // as it arrives the drops blaze, and the rest keeps its colour
  gloss = 0.05;
  float round_ = 1.25 - 0.75 * x * x;                               // a strip is flat, so it is shaded as if it were a rod
  if (vM.x < 0.5) { alb = green(0.4); emit = ember(vCol, (0.03 + 0.75 * mz * mz * mz) * round_ * calm); return; }      // light runs up the stalk to the plume
  if (vM.x < 1.5) { alb = green(0.25 + 0.5 * t); thin = 0.9; emit = ember(vCol, (0.02 + 0.20 * t * t) * calm); return; }
  if (vM.x < 2.5) { alb = mix(vCol, vec3(1.0), 0.2) * 0.16; thin = 1.0; 
  // light runs along each thread as it does down a glass fibre, and now and then a slow glint goes with it to the drop
  float glint = exp(-sq((t - 1.6 * fract(uTime * 0.09 + vOwn) + 0.2) * 5.0));
  emit = ember(vCol, (0.12 + 2.3 * t * t * t + 1.2 * glint) * round_ * calm * mz); return;
  }
  // a drop: deep colour round its edge, and the light gathered low in it, as in dew with the moon behind
  float f = sat(1.0 - x * x - sq((t - 0.62) * 2.1));
  alb = vCol * 0.08; gloss = 0.0;
  emit = ember(mix(vCol, vec3(1.0, 0.96, 0.88), 0.30 * f * f), (0.85 + 5.8 * f * f) * (0.75 + 0.4 * mz) * mix(calm, live, 0.5 * f));
  emit /= 1.0 + 0.14 * max(emit.r, max(emit.g, emit.b));            // at its brightest it keeps its colour
}`,
};

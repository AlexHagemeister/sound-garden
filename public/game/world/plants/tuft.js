// Tufts: a fountain of arching grass. A fan of stalks, each bowed under a plump seed head packed with glowing grains, in
// a haze of fine bristles. The heads come up slim and furled, then the grains swell and the bristles spread.
import { Shape, LEAFY } from './kit.js';
import { THREAD } from './puff.js';

const STALKS = 6, GRAINS = 42, BRISTLES = 34, BLADES = 8;

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < BLADES; k++) s.blade(2, 9, 1, 0, k, 0);
    for (let k = 0; k < STALKS; k++) {
      s.sheet(1, 14, (u, v) => [u * 2 - 1, v, 0, 0, v, k, 0, u, v]);
      s.tube(5, 6, 4, k);                                                                      // the body of the head
      for (let j = 0; j < GRAINS; j++) {                                                       // a grain: a drop, turned to the eye and shaded as if it were round
        const at = (x, y) => s.vert(x, y, 0, 2, (j + 0.5) / GRAINS, k, j, x * 0.5 + 0.5, y), a = at(0, 0), b = at(-0.85, 0.25), c = at(0.85, 0.25), d = at(-0.70, 0.68), e = at(0.70, 0.68), f = at(0, 1);
        s.ix.push(a, b, c, b, d, c, c, d, e, d, f, e);
      }
      for (let j = 0; j < BRISTLES; j++) { const at = (x, y) => s.vert(x, y, 0, 3, (j + 0.5) / BRISTLES, k, j, x * 0.5 + 0.5, y); s.ix.push(at(-1, 0), at(1, 0), at(0, 1)); }
    }
    return s;
  },
  sway: 1.1,
  vert: THREAD + /* glsl */`
// They fan out across the view, the middle ones tallest, so every head stands clear of the next.
vec3 stalk(float k, float t, float g) {
  float a = (k - ${(STALKS - 1) / 2}) / ${(STALKS - 1) / 2} + 0.22 * (rnd(30.0 + k) - 0.5), way = a < 0.0 ? -1.0 : 1.0, t2 = t * t;
  float h = 1.30 - 0.42 * a * a + 0.16 * (rnd(6.0 + k) - 0.5), o = 0.62 * a + 0.10 * way, nod = (0.30 + 0.14 * rnd(12.0 + k)) * g * g;       // bows as the head fills
  nod += 0.020 * sin(uTime * (0.5 + 0.2 * rnd(15.0 + k)) + k * 2.0) + 0.10 * sin(age * 4.4 - 0.5 * k) * exp(-age * 1.1) + 0.03 * iA.w * sin(uTime * 5.0 + k);
  return rotY(-iPos.w) * vec3(o * (0.25 * t + 0.75 * t2) + way * 0.22 * nod * t2 * t2, h * (t - nod * t2 * t2), 0.34 * (rnd(3.0 + k) - 0.4) * t2) * H * g;
}
void form(inout Pt q) {
  look();
  H = H * 0.92 + 0.16;
  float k = aP.z, t0 = age - 0.025 * k, g = pop(t0 / 0.45);
  if (PART(1)) {      // the blades: long, arching over to either side
  float gl = ease((age - 0.02 * k) / 0.45);
  q = leafAt(position.x, position.y, mod(k, 2.0) * PI + 1.3 * (rnd(28.0 + k) - 0.5), H * (0.85 + 0.45 * rnd(20.0 + k)) * gl, max(0.0085, px() * 1.0) * (0.3 + 0.7 * gl), 0.45 + 0.50 * rnd(26.0 + k), 0.4);
  mat3 us = rotY(-iPos.w); q.p = us * q.p; q.n = us * q.n;
  vM = vec4(1.0, 1.0, 0.0, 0.2 + 0.8 * position.y); return;
  }
  if (PART(0)) {
  float t = position.y; vec3 c = stalk(k, t, g), T = stalk(k, t + 0.02, g) - c;
  q.p = c + beside(c, T) * position.x * max(0.0052 - 0.0022 * t, px() * 0.95); q.n = nz(eyeAt - c + vec3(0.0, 0.0, 1e-4));
  vM = vec4(0.0, 1.0, t, 0.3 + 0.7 * t); return;
  }
  // the head: a spindle over the last part of the stalk, fullest a third of the way up it
  float f = aP.y, j = aP.w, plume = 0.23 + 0.05 * rnd(18.0 + k), t = 1.0 - plume * (1.0 - f);
  float fluff = pop((t0 - 0.16 - 0.18 * f) / 0.42), own = hash1(j * 2.7 + k * 13.0 + seed * 50.0);
  vec3 c = stalk(k, t, g), T = nz(stalk(k, t + 0.015, g) - stalk(k, t - 0.015, g) + vec3(0.0, 1e-5, 0.0));
  float full = pow(sin(PI * pow(f * 0.94 + 0.03, 0.62)), 0.8), S = H * (0.75 + 0.3 * rnd(21.0 + k));
  float body = 0.024 * S * full * (0.45 + 0.55 * fluff);
  mat3 M = stand(T);
  if (PART(4)) { q.n = M * vec3(position.x, 0.0, position.z); q.p = c + q.n * max(body, px() * 1.1 * step(0.01, full)); vM = vec4(4.0, 0.4 + 0.6 * sat(fluff), f, 1.0); return; }
  float a = j * 2.39996 + k;
  vec3 r = M * vec3(cos(a), 0.0, sin(a)), base = c + r * body * 0.7;
  if (PART(2)) {
  float swell = sat(t0 * 4.0) * (0.55 + 0.45 * sat(fluff)) * (0.80 + 0.35 * own), len = max(0.043 * S * (0.45 + 0.55 * full), 2.6 * px()) * swell;
  vec3 dir = nz(T + r * (0.20 + 0.60 * fluff));
  q.p = base + dir * len * position.y + beside(base, dir) * position.x * max(0.0108 * S * (0.55 + 0.45 * full), 1.05 * px()) * swell;
  q.n = r; vM = vec4(2.0, sat(fluff), own, 1.0); return;
  }
  // bristles: fine, and only a few of them once they can't be drawn any finer
  vec3 hair = nz(T + r * (0.10 + 0.55 * fluff * (0.6 + 0.6 * own)) - vec3(0.0, 0.10, 0.0));
  float thick = max(0.0009, px() * 0.45), keep = step(own, max(0.0032 / px(), 0.40));
  q.p = base + (hair * 0.185 * S * (0.45 + 0.55 * full) * (0.7 + 0.5 * hash1(j + k * 3.0)) * sat(0.3 + fluff) * position.y + beside(base, hair) * position.x * thick) * keep; q.n = nz(r + hair);
  vM = vec4(3.0, sat(fluff), clamp(0.0009 / thick, 0.45, 1.0), 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  vec2 uv = clamp(vUv, 0.0, 1.0); float my = clamp(vM.y, 0.0, 3.0), mz = sat(vM.z);
  float live = my * (0.80 + 0.6 * uBeat) * mix(1.0, 1.5, step(vLit.y, 0.8)), t = uv.y, x = abs(uv.x * 2.0 - 1.0);
  float calm = live / (0.72 + 0.30 * live);                          // as it arrives the grains' hearts blaze, and the rest keeps its colour
  vec3 deep = shadeOf(vCol);
  if (vM.x < 0.5) { alb = green(0.8); gloss = 0.08; emit = mix(green(1.0) * 2.0, deep, mz) * (0.08 + 0.34 * mz * mz * mz) * calm; return; }
  if (vM.x < 1.5) { alb = green(0.25 + 0.75 * t) * (1.0 + 0.6 * smoothstep(0.25, 0.0, x)); thin = 0.9; gloss = 0.05; emit = deep * (0.03 + 0.13 * t * t) * calm; return; }
  if (vM.x > 3.5) { alb = deep * 0.08; gloss = 0.0; emit = deep * (0.12 + 0.30 * sat(dot(n, v))) * calm; return; }      // the glow between the grains
  if (vM.x < 2.5) {       // a grain: clear colour with its light at the heart, dark round the edge so each one shows
  float f = sat(1.0 - x * x - sq((t - 0.55) * 1.9));
  alb = deep * 0.12; gloss = 0.0; thin = 0.3;
  emit = mix(deep, mix(vCol, vec3(1.0, 0.96, 0.88), 0.12 * f * f), sat(f * 2.0)) * (0.08 + 2.7 * f * f) * (0.45 + 0.85 * mz) * mix(calm, live, 0.4 * f);
  emit /= 1.0 + 0.20 * max(emit.r, max(emit.g, emit.b)); return;            // at its brightest it keeps its colour
  }
  alb = mix(vCol, vec3(1.0), 0.12) * 0.12; thin = 1.0; gloss = 0.03;
  emit = mix(vCol, vec3(1.0), 0.10) * (0.35 + 1.0 * (1.0 - t) * (1.0 - t)) * calm * mz;
}`,
};

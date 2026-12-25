// Star flowers: one stem that parts into short branches, a leaf at every fork, and a loose dome of five-petalled stars
// held close together at the top. The highest opens first and the rest follow round it; the last stays in bud.
import { Shape, LEAFY, EMBER, TALL, grandOf } from './kit.js';

const STARS = 6;

const tall = p => (0.10 + p.h * TALL * 1.5) * grandOf(p);

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < STARS; k++) {
      s.tube(3, 12, 0, k);
      for (let j = 0; j < 5; j++) { s.blade(2, 8, 2, 0, k, j); s.blade(1, 1, 4, 0, k, j); }
      s.ball(7, 4, 3, 0, k, 0);
      s.blade(2, 6, 1, 0, k, 0);
    }
    for (let k = 0; k < 2; k++) s.blade(2, 6, 1, 0, STARS + k, 0);
    return s;
  },
  top: p => tall(p) * 1.02 + 0.17,
  show(p, o) { o.h = tall(p); o.a = p.r * TALL * 1.75 * grandOf(p); o.r = 0.42; o.glow = 0.24; o.wide = 0.06; },
  sway: 1.0,
  vert: /* glsl */`
flat out vec2 vWhich;       // which flower, and which petal
float fork(float k) { return k < 0.5 ? 0.9 : 0.34 + 0.060 * k; }                 // how far up the stem each branch leaves it
vec3 stem(float y) { return H * vec3(0.10 * (rnd(1.0) - 0.5) * y * y * 2.0 + 0.016 * sin(y * 6.0 + seed * 20.0) * y, y, 0.0); }
// A branch is the stem as far as its fork, then swings out and turns up.
vec3 spray(float k, float t) {
  float a = k * 1.2566 + rnd(2.0) * 6.0 + 0.5 * (rnd(24.0 + k) - 0.5), top_ = k < 0.5 ? 1.10 : 0.80 + 0.18 * rnd(8.0 + k), f = fork(k);
  float y = t * top_, on = sat((y - f) / (top_ - f)), far = k < 0.5 ? 0.0 : (0.27 + 0.13 * rnd(4.0 + k)) * H;
  return stem(y) + vec3(cos(a), 0.0, sin(a) * 0.8) * far * mix(1.0 - (1.0 - on) * (1.0 - on), on * on * (3.0 - 2.0 * on), 0.55) + vec3(0.0, -0.15 * far * sin(on * PI), 0.0);
}
void form(inout Pt q) {
  float k = aP.z;
  vWhich = vec2(k, aP.w);
  H = H * 1.02 + 0.17;                                                           // up out of the grass
  H *= 1.0 + 0.030 * sin(age * 5.0) * exp(-age * 1.2);
  float g = ease(age / 0.45);
  vec3 us = rotY(-iPos.w) * vec3(0.0, 0.0, 1.0);
  if (PART(1)) {      // a leaf under each fork, and two lower down
  float at = k > ${STARS}.0 - 0.5 ? 0.30 + 0.09 * (k - ${STARS}.0) : fork(k < 0.5 ? 1.0 : k) - 0.01 - 0.10 * step(k, 0.5), gl = pop((age - 0.10 - 0.25 * at) / 0.45) * step(at, g * 1.1);
  q = leafAt(position.x, position.y, k * 1.2566 + rnd(2.0) * 6.0 + 0.4, (0.15 + 0.07 * rnd(30.0 + k)) * (0.5 + 0.7 * H) * gl, max(0.020 * (0.6 + 0.6 * H), 1.3 * px()) * gl, 0.18 + 0.3 * rnd(36.0 + k), 0.45);
  q.p += stem(at); vM = vec4(1.0, 1.0, 0.8, 0.5 + 0.5 * position.y); return;
  }
  if (PART(0)) {
  float t = k < 0.5 ? aP.y : mix(fork(k) / 0.98 - 0.06, 1.0, aP.y);             // a branch is only drawn from its fork
  vec3 b = spray(k, t * g);
  q.n = stand(nz(spray(k, t * g + 0.02) - b + vec3(0.0, 1e-4, 0.0))) * vec3(position.x, 0.0, position.z); q.p = b + q.n * max(0.0066 - 0.0036 * t, 0.95 * px());
  vM = vec4(0.0, 1.0, t, 0.35 + 0.65 * t); return;
  }
  vec3 c = spray(k, g), T = nz(c - spray(k, g - 0.06) + vec3(0.0, 1e-4, 0.0));
  // they look up and out, and a little towards us
  mat3 R = stand(normalize(T + us * (0.75 + 0.55 * rnd(14.0 + k)) + (c - stem(g)) * 1.3 / H)) * rotY(rnd(16.0 + k) * 6.0);
  float bud = k > ${STARS}.0 - 1.5 ? 1.0 : 0.0;
  float t0 = 0.14 + 0.055 * k, open = pop((age - t0) / 0.42) * mix(1.0, 0.20, bud);
  float size = iB.x * (k < 0.5 ? 1.12 : 0.74 + 0.26 * rnd(18.0 + k)) * mix(1.0, 0.62, bud) * ease((age - t0 + 0.24) / 0.3) * (1.0 + 0.05 * uPulse);
  if (PART(3)) { q.p = c + R * ((position * vec3(0.125, 0.085, 0.125) + vec3(0.0, 0.06, 0.0)) * size); q.n = R * position; vM = vec4(3.0, 1.0 - 0.6 * bud, 0.0, 1.0); return; }
  float phi = aP.w * 1.2566 + (rnd(20.0 + k * 5.0 + aP.w) - 0.5) * 0.14;
  if (PART(4)) {      // a stamen between each pair of petals, tipped with light
  float a = phi + 0.628; vec3 o_ = vec3(cos(a), 0.0, sin(a)), sd = vec3(-o_.z, 0.0, o_.x);
  q.p = c + R * ((o_ * (0.07 + 0.22 * position.y) + vec3(0.0, 0.08 + 0.22 * position.y, 0.0)) * size * sat(open) + sd * position.x * max(0.011 * size, 0.5 * px()) * (0.25 + position.y));
  q.n = R * vec3(0.0, 1.0, 0.0); vM = vec4(4.0, 1.0 - bud, 0.0, 1.0); return;
  }
  // petals: a narrow foot, a full waist and a long point, folded to a keel down the middle and arched back
  float x = position.x, v = position.y;
  float w = 0.27 * size * mix(0.34, 1.0, smoothstep(0.0, 0.40, v)) * (1.0 - pow(max((v - 0.32) / 0.68, 0.0), 1.35));
  q = petalAt(x, v, phi, size * (0.92 + 0.16 * rnd(60.0 + k * 5.0 + aP.w)), w, mix(0.06, 1.06, open), mix(0.0, 0.66, open), 0.0);
  vec3 o_ = vec3(cos(phi), 0.0, sin(phi)), sd = vec3(-o_.z, 0.0, o_.x);
  q.p += vec3(0.0, abs(x) * w * 0.60, 0.0); q.n = normalize(q.n - sd * sign(x) * smoothstep(0.0, 0.2, abs(x)) * 0.75);
  q.p = c + R * q.p; q.n = R * q.n; vM = vec4(2.0, 0.35 + 0.65 * sat(open), 1.0, 1.0);
}`,
  frag: LEAFY + EMBER + /* glsl */`
uniform float uBeat;
flat in vec2 vWhich;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  float my = clamp(vM.y, 0.0, 4.5), mz = sat(vM.z), live = my * (0.80 + 0.6 * uBeat), calm = live / (0.72 + 0.30 * live), own = step(vLit.y, 0.8);          // calm: as it arrives the hearts blaze, and the petals keep their colour. own: the meadow's are paler and dimmer, so they need more
  if (vM.x < 0.5) { alb = green(0.5); emit = ember(vCol, (0.04 + 0.85 * mz * mz * mz) * (0.3 + 0.7 * sat(dot(n, v))) * calm); gloss = 0.1; return; }      // the stem takes a little of its flowers' light
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); float x = abs(vUv.x * 2.0 - 1.0); alb *= 0.7; emit = ember(vCol, (0.015 + 0.05 * sat(vUv.y) + 0.18 * smoothstep(0.16, 0.0, x)) * calm); gloss = 0.1; return; }
  if (vM.x > 3.5) { float t = sat(vUv.y); alb = vCol * 0.1; gloss = 0.0; emit = mix(vCol, vec3(1.0, 0.84, 0.55), 0.25 + 0.4 * t) * (1.5 + 2.6 * t * t) * live; return; }
  if (vM.x > 2.5) { alb = vCol * 0.05; gloss = 0.0; float f = sat(dot(n, v)); emit = mix(vCol, vec3(1.0, 0.84, 0.55), 0.10 + 0.65 * f * f) * (2.2 + 2.8 * f * f) * live; return; }
  float x = min(abs(vUv.x * 2.0 - 1.0), 1.0), t = sat(vUv.y), tone = hash1(vWhich.x + vWhich.y * 7.0 + 3.3);
  float cloud = texture(uNoise, vec2(vUv.x * 0.25, t * 0.35) + vWhich * 0.17).g;        // a petal is thicker in some places than others
  float soft = sat(1.4 - fwidth(vUv.x) * 8.0);
  float rib = smoothstep(0.13, 0.0, x), veins = smoothstep(0.6, 1.0, cos((x * 2.2 - t * 2.6) * 2.0 * PI)) * soft;
  alb = vCol * mix(0.10, 0.24, smoothstep(0.1, 0.8, t)) * (0.8 + 0.3 * tone) * (1.0 - 0.25 * veins);
  thin = 0.45; gloss = 0.30;
  // light wells up round the heart and runs out along the keel to the point; the two sides of the fold take it unequally,
  // so even from far off a star has five crisp rays
  float fold = smoothstep(0.30, 0.98, dot(n, normalize(vec3(-0.60, 0.55, 0.58)))), point_ = smoothstep(0.62, 1.0, t);
  emit = ember(vCol, ((0.10 + 0.44 * fold + 0.30 * veins * (1.0 - t) + 1.8 * point_ * point_ * (1.0 - x) + 0.5 * smoothstep(0.86, 1.0, x)) * calm + (7.5 * exp(-t * 4.6) + 1.5 * rib * (1.0 - 0.4 * t)) * mix(calm, live, 0.5)) * (0.70 + 0.35 * tone) * (0.55 + 0.9 * cloud) * (back ? 0.45 : 1.0));
  alb *= 1.0 + 1.3 * own; emit *= 1.0 + 0.9 * own;
  emit /= 1.0 + 0.20 * max(emit.r, max(emit.g, emit.b));            // at its brightest it keeps its colour
}`,
};

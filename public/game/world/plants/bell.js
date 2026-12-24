// Bellflowers: a slender stem that arches over, with narrow bells hung along it on hair-thin stalks. The lowest
// bell swells and opens first, then the next one up, each lit from its throat; the ones near the tip stay smallest.
import { Shape, LEAFY } from './kit.js';

const BELLS = 6;

export default {
  shape() {
    const s = new Shape();
    s.sheet(5, 24, (u, v) => { const a = u * Math.PI * 2; return [Math.cos(a), 0, Math.sin(a), 0, v ** 0.75, 0, 0, u, v]; });      // more rings where it bends
    for (let k = 0; k < 3; k++) s.blade(4, 7, 1, 0, k, 0);
    for (let k = 0; k < BELLS; k++) {
      // the cup, in two pieces that overlap: plain above, finer below where the lobes are. The shader gives it its form, so no two are alike.
      s.sheet(20, 4, (u, v) => [0, 0, 0, 2, 0, k, 0, u, 0.54 * v ** 1.35]);
      s.sheet(40, 3, (u, v) => [0, 0, 0, 2, 0, k, 0, u, [0.50, 0.73, 0.89, 1][Math.round(v * 3)]]);
      for (let j = 0; j < 5; j++) s.blade(1, 2, 5, 0, k, j);        // the green points that hold it
      s.tube(3, 4, 4, k);
      s.ball(5, 3, 3, 0, k, 0);
    }
    return s;
  },
  sway: 1.0,
  vert: /* glsl */`
out float vIn;       // how far this bell has opened
float px() { return 2.0 * distance(uEye, iPos.xyz) / (projectionMatrix[1][1] * 1080.0); }      // a pixel's width out here
vec3 nz(vec3 a) { return a / max(length(a), 1e-6); }
vec3 arch(float t) {
  float b = 0.24 + 0.42 * rnd(1.0), t2 = t * t;
  return H * vec3(b * t2 * (0.35 + 0.65 * t) - 0.07 * sin(t * 3.1), 1.34 * t - (0.42 + 0.16 * rnd(73.0)) * t2 * t2, (rnd(3.0) - 0.5) * 0.16 * t2 + 0.012 * sin(t * 9.0 + seed * 20.0) * t);
}
// The cup, hanging from its top: a rounded shoulder, a slim waist, then five pointed lobes that curl back.
vec3 cup(float a, float v, float open, float slim, float curl) {
  float l = pow(max(cos(a * 5.0) * 0.5 + 0.5, 0.0), 0.80), f = smoothstep(0.50, 1.0, v);
  float r = 0.31 * slim * sqrt(sat(v * 3.2 * (2.0 - sat(v * 3.2) * sat(v * 3.2)) * 0.5 + 0.004)) + 0.05 * sin(v * 5.0) + 0.05 * v;
  r *= 1.0 - 0.020 * (1.0 - l) * smoothstep(0.05, 0.4, v) * 3.0;
  r = mix(r * (1.0 - 0.86 * smoothstep(0.45, 1.0, v)), r + f * f * (0.05 + (0.15 + 0.20 * curl) * l), open);
  float y = -(v * 1.08 + f * 0.32 * l) + open * f * f * f * l * 0.24 * curl;
  float turn_ = a + (1.0 - open) * v * 1.1;                       // a bud is furled, and unwinds as it opens
  return vec3(cos(turn_) * r, y, sin(turn_) * r);
}
void form(inout Pt q) {
  float g = ease(age / 1.15);
  H *= 0.76 + 0.46 * rnd(72.0);                                   // a drift of them stands at every height
  mat3 across = rotY(-iPos.w + (rnd(70.0) - 0.5) * 1.5 + (rnd(71.0) > 0.5 ? PI : 0.0));    // arch across the view, so the bells hang clear of each other
  vIn = 1.0;
  if (PART(0)) {
  float t = aP.y * g;
  vec3 c = arch(t), T = nz(arch(t + 0.01) - c);
  q.n = stand(T) * vec3(position.x, 0.0, position.z);
  float r = (0.0062 * (1.0 - 0.72 * aP.y) + 0.0010) * (0.65 + 0.45 * H);
  q.p = across * (c + q.n * max(r, 0.62 * px())); q.n = across * q.n;
  vM = vec4(0.0, aP.y * aP.y, 0.2, 0.25 + 0.75 * sat(aP.y * 2.5));
  return;
  }
  if (PART(1)) {
  float gl = pop((age - 0.10 - aP.z * 0.10) / 0.9);
  q = leafAt(position.x, position.y, aP.z * 2.1 + rnd(4.0 + aP.z) * 1.3 + seed * 6.0, (0.24 + 0.20 * rnd(8.0 + aP.z)) * (0.6 + 0.5 * H) * gl, 0.022 * gl, 0.55 + 0.35 * rnd(12.0 + aP.z), 0.5);
  vM = vec4(1.0, 0.0, 0.8, 0.2 + 0.8 * position.y);
  return;
  }
  float n = max(iB.x, 1.0), k = aP.z, low = n > 1.5 ? k / (n - 1.0) : 1.0;       // 0 at the tip, 1 for the lowest bell
  float at = 0.995 - low * mix(0.36, 0.56, sat((n - 2.0) / 4.0)) - 0.02 * (rnd(44.0 + k) - 0.5);
  float t0 = 0.62 + (1.0 - low) * 0.62;                                          // the lowest first
  float swell = k < n ? pop((age - t0 + 0.22) / 0.55) : 0.0, open = pop((age - t0) / 0.75);
  open *= mix(0.72, 1.0, sat(low * 1.8 + 0.25));
  vIn = sat(open);
  vec3 c = arch(at * g);
  float side = mod(k, 2.0) * 2.0 - 1.0;
  float ring = sin(age * 12.0 - k * 1.3) * exp(-max(age - t0, 0.0) * 1.8) * 0.34 * step(t0, age) + sin(uTime * 13.0 + k) * iA.w * 0.22;
  float swing = sin(uTime * (1.2 + 0.5 * rnd(20.0 + k)) + k * 2.1 + seed * 30.0) * 0.07 + ring;
  float size = (0.090 + 0.052 * min(H, 1.5)) * mix(0.70, 1.10, low) * (0.90 + 0.2 * rnd(24.0 + k)) * swell;
  // each hangs from a thin stalk that leaves the stem outwards and droops
  vec3 away = vec3(-0.20 - 0.35 * low, 0.0, side * 1.0);
  float L = (0.045 + 0.030 * H) * (0.75 + 0.5 * rnd(26.0 + k)) * swell;
  vec3 hang = away * L * 0.75 + vec3(0.0, -L * 0.75, 0.0);
  mat3 R = rotY(rnd(30.0 + k) * 6.0);
  R = rotX(side * -0.22 + swing) * rotZ(-0.14 - 0.22 * low + swing * 0.5) * R;
  if (PART(4)) {
  float t = aP.y;
  vec3 b = away * L * 0.75 * (1.0 - (1.0 - t) * (1.0 - t)) + vec3(0.0, L * (0.35 * t - 1.10 * t * t), 0.0);
  q.n = stand(nz(away * 1.5 * (1.0 - t) + vec3(0.0, 0.35 - 2.2 * t, 0.0))) * vec3(position.x, 0.0, position.z); q.p = across * (c + b + q.n * max(0.0016, 0.5 * px()) * step(0.01, swell)); q.n = across * q.n;
  vM = vec4(0.0, 0.0, 0.2, 1.0); return;
  }
  vec3 top_ = c + hang;
  if (PART(3)) {      // the clapper: a drop of light on a thread, just inside the mouth
  q.p = top_ + R * (vec3(0.0, -0.98, 0.0) + position * vec3(0.075, 0.13, 0.075)) * size * step(0.2, open);
  q.p = across * q.p; q.n = across * R * position; vM = vec4(3.0, sat(open), 0.0, 1.0); return;
  }
  if (PART(5)) {
  float a = aP.w * 1.2566 + 0.628, v = position.y;
  vec3 o_ = vec3(cos(a), 0.0, sin(a)), sd = vec3(-o_.z, 0.0, o_.x);
  q.p = o_ * (0.05 + 0.33 * sqrt(v) + 0.03 * v * v) + vec3(0.0, 0.04 - 0.46 * v * v, 0.0) + sd * position.x * 0.085 * (1.0 - v);
  q.n = across * R * nz(o_ + vec3(0.0, 0.8, 0.0)); q.p = across * (top_ + R * q.p * size);
  vM = vec4(5.0, 0.0, 0.5, 1.0); return;
  }
  float slim = 0.86 + 0.26 * rnd(50.0), curl = 0.5 + 0.8 * rnd(51.0), a = aUv.x * 2.0 * PI, v = aUv.y;
  vec3 p0 = cup(a, v, open, slim, curl);
  float dv = v > 0.9 ? -0.03 : 0.03;
  vec3 N = cross(cup(a + 0.06, v, open, slim, curl) - cup(a - 0.06, v, open, slim, curl), (cup(a, v + dv, open, slim, curl) - p0) * sign(dv));
  N = v < 0.01 ? vec3(0.0, 1.0, 0.0) : nz(N);
  q.p = across * (top_ + R * p0 * size); q.n = across * R * N;
  vM = vec4(2.0, 1.0, 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
in float vIn;
// A darker shade of the player's colour. Darkened alone, a pale colour turns harsh, so it keeps a little grey light too;
// and amber leans to orange as it darkens, or it would go olive.
vec3 shadeOf(vec3 c) { float grey = dot(c, vec3(0.30, 0.55, 0.15)); c.g *= 1.0 - 0.16 * sat(c.r - c.b); return c * 0.84 + 0.13 * grey * vec3(1.0, 0.92, 0.95); }
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.75); emit = shadeOf(vCol) * 0.16 * vM.y; gloss = 0.05; return; }       // the stem takes a little of the bells' light
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); alb *= 0.7; gloss = 0.12; return; }
  if (vM.x > 4.5) { alb = green(0.8); gloss = 0.1; return; }
  if (vM.x > 2.5) { alb = vCol * 0.4; emit = mix(vCol, vec3(1.0, 0.86, 0.60), 0.45) * (2.6 + 2.0 * uBeat) * vM.y; return; }
  float u = vUv.x * 5.0, t = vUv.y, soft = fwidth(vUv.x) * 5.0;
  // a rib down each lobe, and fine veins that lean away from it
  float d = abs(fract(u + 0.5) - 0.5);
  float rib = smoothstep(0.045 + soft, 0.0, d);
  float lines = cos((d * (7.0 - 3.0 * t) - t * 0.8) * 2.0 * PI);
  float veins = smoothstep(0.55, 1.0, lines) * smoothstep(0.03, 0.10, d) * sat(1.3 - soft * 9.0);
  float grain = texture(uNoise, vec2(u * 0.4, t * 0.5) + vCol.rg).g;
  float face_ = abs(dot(n, v));
  vec3 deep = shadeOf(vCol);
  alb = deep * mix(0.10, 0.34, smoothstep(0.25, 1.0, t)) * (0.8 + 0.4 * grain) * (1.0 - 0.35 * max(rib, 0.6 * veins));
  alb = mix(green(0.7), alb, smoothstep(0.02, 0.22, t));
  thin = 0.35; gloss = 0.35;
  float beat = 0.75 + 0.7 * uBeat, q = 1.0 - t;
  if (back) {
  // inside: hottest up the throat, with darker freckles running down to the lip
  float spots = smoothstep(0.62, 0.74, texture(uNoise, vec2(u * 0.9, t * 1.6)).a) * smoothstep(0.35, 0.6, t);
  emit = mix(deep, vCol, 0.6) * (0.30 + 4.6 * exp(-t * t * 3.0)) * (1.0 - 0.6 * spots) * (1.0 - 0.35 * veins);
  } else {
  // outside: the light within shows through the wall where we look straight at it, and gathers towards the mouth
  float through_ = smoothstep(0.24, 0.80, t) * (1.0 - 0.50 * smoothstep(0.80, 1.0, t));
  emit = mix(deep, mix(vCol, vec3(1.0, 0.9, 0.75), 0.18), through_ * face_) * (0.02 + 3.0 * through_ * through_ * (0.10 + 0.88 * face_ * face_ * face_)) * (1.0 - 0.55 * rib - 0.30 * veins) * (0.75 + 0.5 * grain);
  }
  emit += vCol * 0.40 * smoothstep(0.93, 1.0, t);                    // the lip catches it
  float own = step(vLit.y, 0.8);                                     // the meadow's own are paler and dimmer, so they need more
  alb *= 1.0 + 1.3 * own;
  emit *= (1.0 + 0.9 * own) * beat * vM.y * (0.35 + 0.65 * vIn);
  emit /= 1.0 + 0.14 * max(emit.r, max(emit.g, emit.b));               // at its brightest it keeps its colour
}`,
};

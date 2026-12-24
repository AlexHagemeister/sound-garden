// Vines: a tendril that climbs the air while a pad is held, light welling up its stem. Behind the lit tip
// cupped leaves unfold, curling threads feel for a hold, and furled buds unwind into glowing trumpets as it goes.
// Let go, and the rest open, the largest always at the tip, so even a short touch leaves a flower. Where it has been is written to a small texture, one row for each vine.
import { Shape, LEAFY } from './kit.js';

const LEAVES = 22, FLOWERS = 11, THREADS = 7;

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 78, 0);
    for (let k = 0; k < LEAVES; k++) s.blade(4, 7, 1, (k * 3.5 + 2) / 80, k, 0);
    for (let k = 0; k < FLOWERS; k++) { s.sheet(20, 6, (u, v) => [0, 0, 0, 2, (k * 6.5 + 7) / 80, k, 0, u, v]); s.tube(3, 2, 3, k); }
    s.sheet(20, 8, (u, v) => [0, 0, 0, 2, 1, FLOWERS, 1, u, v]);     // the one at the tip
    for (let k = 0; k < THREADS; k++) s.tube(3, 14, 5, k);
    s.ball(7, 5, 4, 0, 0, 0);
    return s;
  },
  sway: 0.5,
  vert: /* glsl */`
uniform sampler2D uPaths;
out float vI;        // how far up the vine
out float vHeld;     // 1 while the pad is held
float px() { return 2.0 * distance(uEye, iPos.xyz) / (projectionMatrix[1][1] * 1080.0); }      // a pixel's width out here
vec3 nz(vec3 a) { return a / max(length(a), 1e-6); }
vec3 path(float i) {
  i = clamp(i, 0.0, iB.x);
  float a = floor(i + 0.5), f = i - a;                            // a soft curve through the points, so a sharp turn of the finger still bends
  int row = int(iB.w);
  vec3 p = texelFetch(uPaths, ivec2(int(max(a - 1.0, 0.0)), row), 0).xyz * 0.5 * (0.5 - f) * (0.5 - f)
    + texelFetch(uPaths, ivec2(int(a), row), 0).xyz * (0.75 - f * f)
    + texelFetch(uPaths, ivec2(int(min(a + 1.0, iB.x)), row), 0).xyz * 0.5 * (0.5 + f) * (0.5 + f);
  float s = i * 0.30 + seed * 20.0, r = 0.062 * smoothstep(0.0, 14.0, i);
  return p + vec3(cos(s) * r, 0.0, sin(s) * r * 1.5);
}
// A trumpet on its back: a slim tube flaring to a wide five-pleated mouth. Shut, it is furled like an umbrella.
vec3 trumpet(float a, float v, float open) {
  float l = cos(a * 5.0) * 0.5 + 0.5, f = smoothstep(0.35, 1.0, v);
  float r = 0.075 + 0.07 * v + f * f * (0.58 + 0.20 * pow(max(l, 0.0), 0.6)) * open + (1.0 - open) * 0.05 * sin(v * PI) * (0.4 + l);
  r *= 1.0 - (1.0 - open) * 0.85 * smoothstep(0.5, 1.0, v);
  r *= step(0.01, v);                                             // closed at the foot
  float y = v * mix(1.05, 0.80, open) - open * f * f * f * 0.16 * (0.4 + l);
  float w = a + (1.0 - open) * v * 4.0 + 0.25 * v;
  return vec3(cos(w) * r, y, sin(w) * r);
}
void form(inout Pt q) {
  float i = PART(0) ? aP.y * iB.x : aP.y * 80.0;
  if (PART(5) || PART(3)) i = aP.z * (PART(5) ? 10.0 : 6.5) + (PART(5) ? 5.0 : 7.0);
  bool last = PART(2) && aP.w > 0.5;
  if (PART(4) || last) i = iB.x;
  vI = i; vHeld = iB.y;
  float there = smoothstep(0.0, 5.0, iB.x - i);
  vec3 c = path(i), T = nz(path(i + 0.6) - path(i - 0.6) + vec3(0.0, 1e-4, 0.0));
  mat3 M = stand(T);
  float tip = exp(-max(iB.x - i, 0.0) * 0.10);
  if (PART(0)) {
  float r = 0.0050 + 0.0140 * sat((iB.x - i) / 45.0) * (1.0 + 0.18 * sin(i * 1.795));       // swollen at the nodes, thinning to the tip
  q.n = M * vec3(position.x, 0.0, position.z); q.p = c + q.n * max(r, 1.6 * px());
  vM = vec4(0.0, 0.55 * tip * iB.y + 0.30 + 0.25 * iB.y, 0.2, 0.4 + 0.6 * sat(i / 8.0)); return;
  }
  if (PART(4)) { q.p = c + T * 0.010 + M * (position * vec3(max(0.013, 2.0 * px()), max(0.024, 3.2 * px()), max(0.013, 2.0 * px()))) * iB.y * (1.0 + 0.35 * uPulse); q.n = M * position; vM = vec4(4.0, iB.y, 0.0, 1.0); return; }
  if (!last && iB.x < i + 0.5) { q.p = c; vM = vec4(0.0); return; }
  float g = pop(there), a = aP.z * 2.4 + seed * 7.0;
  vec3 us = rotY(-iPos.w) * vec3(0.0, 0.0, 1.0);
  if (PART(5)) {      // a thread that shoots out straight, then winds itself up
  float t = position.y + aUv.y, wind = ease(there) * 8.5, L = (0.10 + 0.05 * rnd(70.0 + aP.z)) * ease(there);
  a += 1.3;
  vec3 o_ = vec3(cos(a), 0.0, sin(a)), up = vec3(0.0, 1.0, 0.0);
  float s = max(t - 0.35, 0.0) / 0.65, th = s * s * wind, r = 0.020 * (1.0 - 0.65 * s) * step(0.001, s);
  vec3 b = o_ * (min(t, 0.35) * 2.0 * L + s * 0.030) + up * (L * 0.9 * t * (1.0 - 0.45 * t)) + (up * (cos(th) - 1.0) - o_ * -sin(th)) * r;
  q.n = nz(o_ * position.x + vec3(-o_.z, 0.0, o_.x) * position.z);
  q.p = c + b + q.n * max(0.0017 * (1.0 - 0.4 * t), 0.6 * px()); vM = vec4(5.0, 0.30 + 0.6 * tip * iB.y, 0.0, 1.0); return;
  }
  if (PART(1)) {      // heart-shaped, on a short stalk: folded shut at first, then it opens and droops
  float s = max((position.y * 7.0 - 1.0) / 6.0, 0.0), x = position.x, L = (0.058 + 0.036 * rnd(5.0 + aP.z)) * g * mix(1.0, 0.65, tip);
  vec3 o_ = nz(vec3(cos(a), 0.0, sin(a)) + us * 0.35), sd = vec3(-o_.z, 0.0, o_.x), up = vec3(0.0, 1.0, 0.0);
  float w = L * 0.60 * pow(max(sin(PI * min(pow(s, 0.58), 0.999)), 0.0), 0.62) + 0.0016 * g;
  float along = s - 0.52 * x * x * (1.0 - s) * (1.0 - s) * smoothstep(0.0, 0.10, s), fold_ = mix(1.5, 0.15, there), bowl = 0.75 * there;
  float down = 0.25 + 1.0 * s;
  q.p = c + (o_ * 0.55 + up * 0.55) * L * min(position.y * 7.0, 1.0) + (o_ * along * (1.0 - 0.15 * down) - up * (0.30 * s + 0.62 * s * s)) * L + sd * x * w * cos(fold_) + (up + o_ * 0.4) * w * (abs(x) * sin(fold_) + x * x * bowl);       // cupped, as if to hold water
  q.n = nz(up * 0.85 + o_ * (0.25 + 0.8 * s) - sd * (sign(x) * sin(fold_) * smoothstep(0.0, 0.4, abs(x)) + 1.5 * x * bowl));
  vM = vec4(1.0, 0.22 + tip * iB.y, 0.9, 1.0); return;
  }
  // blossom: each opens as the tip climbs on past it; let go, and any still shut open too, with the tip's own the largest
  float open = last ? pop(iB.z * 1.35) : max(pop((iB.x - i - 5.0) / 11.0), pop(iB.z * 1.35 - 0.12 - aP.z * 0.07) * g);
  float bud = last ? sat(iB.z * 6.0) : g * 0.55 * smoothstep(0.0, 14.0, iB.x - i) + 0.45 * sat(open);
  float size = (last ? 0.125 + 0.025 * rnd(39.0) : 0.062 + 0.036 * rnd(40.0 + aP.z)) * bud;
  vec3 look = last ? nz(vec3(0.0, 0.35, 0.0) + T * 0.25 + us) : nz(vec3(cos(a), 0.35, sin(a)) + us * 0.9);
  mat3 R = stand(look);
  vec3 foot = c + (last ? vec3(0.0) : look * 0.036 * bud - vec3(0.0, 0.004, 0.0));
  if (PART(3)) { q.n = R * vec3(position.x, 0.0, position.z); q.p = mix(c, foot + look * size * 0.03, aUv.y) + q.n * mix(0.0016, 0.070 * size, aUv.y * aUv.y); vM = vec4(0.0, 0.05, 0.2, 1.0); return; }
  open = sat(open) + max(open - 1.0, 0.0);
  float an = aUv.x * 2.0 * PI, v = aUv.y, dv = v > 0.9 ? -0.03 : 0.03;
  vec3 P = trumpet(an, v, open);
  vec3 N = nz(cross(trumpet(an, v + dv, open) * sign(dv) - P * sign(dv), trumpet(an + 0.06, v, open) - trumpet(an - 0.06, v, open)));
  if (v < 0.01) N = vec3(0.0, -1.0, 0.0);
  q.p = foot + R * P * size; q.n = R * N; vM = vec4(2.0, 0.25 + 0.75 * sat(open), 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
in float vI, vHeld;
// A darker shade of the player's colour. Darkened alone, a pale colour turns harsh, so it keeps a little grey light too;
// and amber leans to orange as it darkens, or it would go olive.
vec3 shadeOf(vec3 c) { float grey = dot(c, vec3(0.30, 0.55, 0.15)); c.g *= 1.0 - 0.16 * sat(c.r - c.b); return c * 0.84 + 0.13 * grey * vec3(1.0, 0.92, 0.95); }
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  vec3 deep = shadeOf(vCol);
  float beat = (0.75 + 0.7 * uBeat) * mix(1.0, 0.68 / max(vLit.x, 0.2), vHeld);      // a held note never dims, however long it is held
  if (vM.x < 0.5) {
  // sap: light wells up the stem in slow pulses, brightest down its middle, winding round it
  float f = abs(dot(n, v)), wave = 0.5 + 0.5 * cos(vI * 0.42 - uTime * 4.5), wind = 0.5 + 0.5 * cos(vUv.x * 2.0 * PI + vI * 0.8);
  alb = mix(green(0.5), deep * 0.25, 0.35); gloss = 0.30;
  emit = mix(deep, vCol, wave) * vM.y * (0.12 + f * f * (0.7 + 0.8 * wind) + 2.4 * f * f * wave * wave * wave * wave) * beat; return;
  }
  if (vM.x < 1.5) {
  leafSurface(alb, thin, gloss, n); alb = mix(alb, deep * 0.30, 0.45); gloss = 0.12;
  float x = abs(vUv.x * 2.0 - 1.0);
  emit = deep * vM.y * beat * (0.12 + 2.6 * smoothstep(0.16, 0.0, x) * (1.0 - 0.7 * vUv.y) + 0.9 * exp(-vUv.y * 4.0) + 0.6 * smoothstep(0.84, 1.0, x)); return;
  }
  if (vM.x > 4.5) { alb = green(0.8); emit = deep * vM.y * beat; gloss = 0.1; return; }
  if (vM.x > 3.5) { emit = mix(vCol, vec3(1.0), 0.15) * 4.0 * beat * vM.y; return; }
  // the trumpet: five bright pleats run out from a hot throat over a dark, veined face
  float u = vUv.x * 5.0, t = vUv.y, soft = fwidth(vUv.x) * 5.0;
  float d = abs(fract(u + 0.5) - 0.5), pleat = smoothstep(0.13 + 0.05 * t + soft, 0.02, d);
  float veins = smoothstep(0.65, 1.0, cos((d * 6.0 - t * 1.6) * 2.0 * PI)) * sat(1.3 - soft * 8.0);
  alb = deep * mix(0.18, 0.42, smoothstep(0.3, 1.0, t)) * (1.0 - 0.25 * veins);
  thin = 0.4; gloss = 0.28;
  float throat = exp(-max(t - 0.25, 0.0) * 5.0);
  if (back) emit = mix(deep, mix(vCol, vec3(1.0, 0.85, 0.55), 0.45), throat) * (0.20 + 5.0 * throat + 2.2 * pleat * (1.0 - 0.6 * t) + 0.14 * veins);
  else emit = deep * (0.08 + 1.6 * smoothstep(0.1, 0.5, t) * (1.0 - t)) * (1.0 + pleat);
  float own = step(vLit.y, 0.8);                                     // the meadow's own are paler and dimmer, so they need more
  alb *= 1.0 + 1.3 * own;
  emit = (1.0 + 0.9 * own) * (emit + vCol * 0.30 * smoothstep(0.93, 1.0, t)) * beat * vM.y;
}`,
};

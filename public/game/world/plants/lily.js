// Lantern lilies: six papery petals closed round a light on a slim stem. As they sing the tips fall back,
// and long lit stamens reach out.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 16, 0);
    for (let k = 0; k < 4; k++) s.blade(4, 10, 1, 0, k, 0);
    for (let k = 0; k < 3; k++) s.blade(2, 6, 5, 0, k, 0);
    for (let k = 0; k < 6; k++) s.blade(6, 13, 2, 0, k, k % 2);
    s.ball(10, 7, 3, 0, 0, 0);
    for (let k = 0; k < 6; k++) { s.tube(3, 6, 4, k); s.ball(5, 4, 6, 0, k, 0); }
    return s;
  },
  sway: 0.9,
  vert: /* glsl */`
out float vIn;       // which ring of petals: 0 outer, 1 inner
float px() { return 2.0 * distance(uEye, iPos.xyz) / (projectionMatrix[1][1] * 1080.0); }      // a pixel's width out here
vec3 nz(vec3 a) { return a / max(length(a), 1e-6); }
vec3 stalk(float t) { float b = (rnd(1.0) - 0.5) * 0.34; return vec3(H * (b * t * t + 0.022 * sin(t * 6.0 + seed * 9.0) * t), H * t, H * (rnd(2.0) - 0.5) * 0.10 * t * t); }
// A petal's surface, one unit tall: bowed out round the light, drawn in to a waist, the tip just turned out.
vec3 paper(float x, float v, float phi, float sing, float inner, float full) {
  float tip = smoothstep(0.26, 1.0, v), arc = tip * tip * sing;
  float rad = full * (1.0 - 0.22 * sing * v) * (sin(PI * pow(max(v, 0.0), 0.74)) * (0.94 - 0.08 * inner) + 0.10 * (1.0 - v)) + 0.035 * tip * tip * tip + 0.72 * arc;
  float y = v * 1.30 - 0.50 * arc * tip * tip;
  float w = (0.235 + 0.10 * sing * v) * pow(max(sin(PI * min(0.995, 0.06 + 0.935 * pow(max(v, 0.0), 0.66))), 0.0), 0.85);
  vec3 out_ = vec3(cos(phi), 0.0, sin(phi)), sd = vec3(-out_.z, 0.0, out_.x);
  float frill = 0.016 * sin(v * 19.0 + phi * 5.0) * x * x * x * tip;
  return out_ * (rad * (1.0 - 0.17 * x * x) - 0.016 * inner + frill) + sd * x * w + vec3(0.0, y - 0.02 * x * x * tip, 0.0);
}
void form(inout Pt q) {
  float g = ease(age / 0.8), small = 0.45 + 0.55 * smoothstep(0.08, 0.75, H);         // a sprout's flower is small too
  vIn = aP.w;
  if (PART(0)) {
  vec3 b = stalk(aP.y), T = nz(stalk(aP.y + 0.01) - b);
  q.n = stand(T) * vec3(position.x, 0.0, position.z);
  float r = (0.0086 - 0.0042 * aP.y) * (0.75 + 0.25 * H) + 0.0035 * smoothstep(0.95, 1.0, aP.y);
  q.p = b + q.n * max(r * g, 0.85 * px());
  vM = vec4(0.0, 0.0, 0.2, 0.25 + 0.75 * sat(aP.y * 2.5)); return;
  }
  if (PART(1)) {
  float gl = pop((age - aP.z * 0.14) / 1.2) * small;
  q = leafAt(position.x, position.y, aP.z * 1.57 + rnd(4.0) * 6.0 + rnd(20.0 + aP.z) * 0.8, (0.40 + 0.24 * rnd(5.0 + aP.z)) * gl, 0.048 * gl, 0.70 + 0.25 * rnd(15.0 + aP.z), 0.6);
  vM = vec4(1.0, 0.0, 0.8, 0.2 + 0.8 * position.y); return;
  }
  if (PART(5)) {      // slim leaves up the stem, shorter as they climb
  float at = 0.34 + 0.17 * aP.z, gl = pop((age - 0.4 - 0.15 * aP.z) / 0.8) * small;
  q = leafAt(position.x, position.y, aP.z * 2.4 + rnd(9.0) * 6.0, (0.20 - 0.04 * aP.z) * gl, 0.013 * gl, 0.85, 0.5);
  q.p += stalk(at); vM = vec4(1.0, 0.0, 0.8, 1.0); return;
  }
  vec3 c = stalk(1.0), T = nz(stalk(1.01) - c);
  mat3 R = stand(nz(T + vec3(0.12 * (rnd(16.0) - 0.5), 0.0, 0.12 * (rnd(17.0) - 0.5))));
  float sing = sat(iB.x), breathe = 0.03 * sin(uTime * 0.8 + seed * 20.0);
  float size = (0.165 + 0.05 * rnd(7.0)) * small * pop((age - 0.15) / 0.9) * (1.0 + 0.04 * uPulse);
  float fall = sat(sing * pop((age - 0.55) / 0.9) + breathe + 0.04), full = 0.285 + 0.07 * rnd(8.0);
  if (PART(3)) {
  q.p = c + R * ((vec3(0.0, 0.46, 0.0) + position * vec3(0.095, 0.20, 0.095) * (1.0 + 0.25 * sing)) * size); q.n = R * position;
  vM = vec4(3.0, 0.45 + sing, 0.0, 1.0); return;
  }
  if (PART(4) || PART(6)) {
  float a = aP.z * 1.0472 + 0.6 + 0.3 * rnd(60.0 + aP.z), t = PART(4) ? aP.y : 1.0, L = 0.75 + (0.50 + 0.18 * rnd(70.0 + aP.z)) * fall;
  float bow = t * t * (0.06 + 0.36 * fall);
  vec3 d = vec3(cos(a) * bow, 0.10 + L * t - 0.12 * t * t * fall, sin(a) * bow) * size;
  if (PART(4)) { q.n = R * vec3(position.x, 0.0, position.z); q.p = c + R * d + q.n * max(0.0014, 0.6 * px()) * sat(size * 20.0); vM = vec4(4.0, 0.30 + sing, 0.0, 1.0); return; }
  q.p = c + R * (d + rotY(-a) * rotZ(1.1) * (position * vec3(0.018, 0.040, 0.018)) * size); q.n = R * position;
  vM = vec4(5.0, (0.30 + sing), 0.0, 1.0); return;
  }
  float x = position.x, v = position.y, phi = aP.z * PI / 3.0 + 0.1 + (rnd(80.0 + aP.z) - 0.5) * 0.12, in_ = aP.w;
  float mine = sat(fall * (0.85 + 0.3 * rnd(84.0 + aP.z)));
  vec3 P = paper(x, v, phi, mine, in_, full);
  float dv = v > 0.9 ? -0.03 : 0.03;
  vec3 up_ = (paper(x, v + dv, phi, mine, in_, full) - P) * sign(dv), over = paper(x + 0.08, v, phi, mine, in_, full) - paper(x - 0.08, v, phi, mine, in_, full);
  vec3 N = nz(cross(up_, over + vec3(-sin(phi), 0.0, cos(phi)) * 1e-3));
  q.p = c + R * (P * size); q.n = R * N;
  vM = vec4(2.0, 0.55 + 0.8 * sing, 1.0, 1.0 - 0.25 * in_);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
in float vIn;
// A darker shade of the player's colour. Darkened alone, a pale colour turns harsh, so it keeps a little grey light too;
// and amber leans to orange as it darkens, or it would go olive.
vec3 shadeOf(vec3 c) { float grey = dot(c, vec3(0.30, 0.55, 0.15)); c.g *= 1.0 - 0.16 * sat(c.r - c.b); return c * 0.84 + 0.13 * grey * vec3(1.0, 0.92, 0.95); }
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.45); gloss = 0.12; return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); alb *= 0.65; gloss = 0.14; return; }
  vec3 warm = mix(vCol, vec3(1.0, 0.78, 0.45), 0.45), deep = shadeOf(vCol);
  float beat = 0.8 + 0.5 * uBeat;
  if (vM.x > 4.5) { alb = vec3(0.35, 0.16, 0.04); emit = mix(vCol, vec3(1.0, 0.66, 0.25), 0.7) * 2.2 * beat * vM.y; return; }
  if (vM.x > 3.5) { alb = vCol * 0.3; emit = mix(deep, warm, vUv.y) * (0.25 + 0.9 * vUv.y) * beat * vM.y; return; }
  if (vM.x > 2.5) { emit = mix(warm, vec3(2.2, 1.35, 0.65), step(vLit.y, 0.8)) * (1.2 + 3.2 * abs(dot(n, v))) * beat * vM.y; return; }
  float s = vUv.x * 2.0 - 1.0, x = abs(s), t = vUv.y;
  // paper: long veins that bow with the petal, joined by a fine net
  float soft = sat(1.5 - fwidth(vUv.x) * 16.0);
  float rib = smoothstep(0.07, 0.0, x);
  float veins = smoothstep(0.72, 1.0, cos(x * 7.0 * PI)) * soft;
  float net = smoothstep(0.80, 1.0, cos((t * 17.0 - x * 5.0 + 5.0 * texture(uNoise, vUv * vec2(0.8, 0.5) + vCol.gb).r) * PI * 2.0)) * sat(1.5 - fwidth(t) * 40.0);
  float mark = max(max(rib, 0.8 * veins), 0.32 * net * smoothstep(0.02, 0.15, x));
  float grain = texture(uNoise, vUv * vec2(0.6, 0.4) + vCol.rg * 3.0).g;
  alb = deep * mix(0.62, 0.34, smoothstep(0.2, 0.9, 1.0 - t)) * (0.75 + 0.5 * grain) * (1.0 - 0.5 * mark);
  thin = 0.45; gloss = 0.35;
  // the lamp hangs a little below the middle: hot where we look through one sheet at it, dark at foot, tip and edge
  float d = (t - 0.38) * 3.2, lamp = exp(-d * d), face_ = abs(dot(n, v));
  vec3 hue = mix(deep, warm, 0.75 * lamp * lamp * face_);
  if (back) emit = mix(deep, warm, 0.35 * lamp) * (0.18 + 1.5 * lamp) * (1.0 - 0.5 * mark);
  else emit = hue * (0.05 + 2.5 * lamp * (0.08 + 0.92 * face_ * face_ * face_)) * (1.0 - 0.62 * mark) * (0.72 + 0.55 * grain) * (1.0 - 0.45 * smoothstep(0.55, 1.0, x));
  emit += deep * 0.16 * smoothstep(0.55, 1.0, t);
  emit += vCol * 0.30 * smoothstep(0.90, 1.0, x) * smoothstep(0.35, 0.95, t);       // a lit hem
  float own = step(vLit.y, 0.8);                                     // the meadow's own are paler and dimmer, so they need more
  alb *= 1.0 + 0.5 * own;
  emit *= (1.0 + 0.9 * own) * beat * vM.y;
  emit += own * vec3(1.0, 0.50, 0.17) * lamp * (0.15 + 0.85 * face_ * face_) * (1.0 - 0.5 * mark) * 5.0 * beat * vM.y;       // and keep a warm coal lit inside
  emit /= 1.0 + 0.40 * max(emit.r, max(emit.g, emit.b));               // at its brightest it keeps its colour
}`,
};

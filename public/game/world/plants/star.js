// Star flowers: a low spray of small five-pointed stars on hair-thin branching stems, each with a spark at its heart.
// They open one after another from the middle outwards; the last one or two stay in bud.
import { Shape, LEAFY } from './kit.js';

const STARS = 7;

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < STARS; k++) {
      s.tube(3, 8, 0, k);
      for (let j = 0; j < 5; j++) { s.blade(2, 9, 2, 0, k, j); s.blade(1, 1, 4, 0, k, j); }
      s.ball(7, 4, 3, 0, k, 0);
    }
    for (let k = 0; k < 6; k++) s.blade(2, 6, 1, 0, k, 0);
    return s;
  },
  sway: 1.0,
  vert: /* glsl */`
out float vWhich;
float px() { return 2.0 * distance(uEye, iPos.xyz) / (projectionMatrix[1][1] * 1080.0); }      // a pixel's width out here
// Stems share a stalk to begin with, then part and arch outwards.
vec3 spray(float k, float t) {
  float a = k * 2.39996 + rnd(2.0) * 6.0, far = (k < 0.5 ? 0.10 : 0.38 + 0.42 * rnd(4.0 + k)) * H, up = H * (k < 0.5 ? 1.12 : 0.66 + 0.42 * rnd(8.0 + k));
  float part_ = smoothstep(0.18, 1.0, t);
  return vec3(cos(a) * far * part_ * (0.4 + 0.6 * t), up * (t * 1.14 - 0.14 * t * t * t), sin(a) * far * part_ * (0.4 + 0.6 * t)) + vec3(0.02 * H * sin(t * 6.0 + k), 0.0, 0.0) * t;
}
void form(inout Pt q) {
  float k = aP.z;
  vWhich = k;
  if (PART(1)) { float gl = pop((age - 0.05 * k) / 0.6); q = leafAt(position.x, position.y, k * 1.05 + seed * 9.0, (0.12 + 0.08 * rnd(30.0 + k)) * gl, max(0.0065, 0.6 * px()) * gl, 0.75, 0.4); vM = vec4(1.0, 0.0, 0.8, 0.2 + 0.8 * position.y); return; }
  float g = ease((age - 0.05 * k) / 0.6);
  if (PART(0)) {
  vec3 b = spray(k, aP.y * g);
  q.n = stand(normalize(spray(k, aP.y * g + 0.02) - b + vec3(0.0, 1e-4, 0.0))) * vec3(position.x, 0.0, position.z); q.p = b + q.n * max(0.0026 - 0.0014 * aP.y, 0.7 * px());
  vM = vec4(0.0, smoothstep(0.55, 1.0, aP.y) * g, 0.2, 0.3 + 0.7 * aP.y); return;
  }
  vec3 c = spray(k, g), T = normalize(c - spray(k, g - 0.06) + vec3(0.0, 1e-4, 0.0));
  // they look up and out, and a little towards us
  vec3 us = rotY(-iPos.w) * vec3(0.0, 0.0, 1.0);
  mat3 R = stand(normalize(T + us * (0.55 + 0.5 * rnd(14.0 + k)) + vec3(rnd(15.0 + k) - 0.5, 0.0, 0.0) * 0.6)) * rotY(rnd(16.0 + k) * 6.0);
  float bud = k > 4.5 && rnd(17.0 + k) > 0.35 ? 1.0 : 0.0;
  float t0 = 0.28 + 0.09 * k, open = pop((age - t0) / 0.6) * mix(1.0, 0.18, bud);
  float size = iB.x * (k < 0.5 ? 1.12 : 0.70 + 0.28 * rnd(18.0 + k)) * mix(1.0, 0.62, bud) * ease((age - t0 + 0.15) / 0.4) * (1.0 + 0.05 * uPulse);
  if (PART(3)) { q.p = c + R * ((position * vec3(0.095, 0.075, 0.095) + vec3(0.0, 0.05, 0.0)) * size); q.n = R * position; vM = vec4(3.0, 1.0 - 0.6 * bud, 0.0, 1.0); return; }
  float phi = aP.w * 1.2566 + (rnd(20.0 + k * 5.0 + aP.w) - 0.5) * 0.16;
  if (PART(4)) {      // a stamen between each pair of petals, tipped with light
  float a = phi + 0.628; vec3 o_ = vec3(cos(a), 0.0, sin(a)), sd = vec3(-o_.z, 0.0, o_.x);
  q.p = c + R * ((o_ * (0.05 + 0.20 * position.y) + vec3(0.0, 0.08 + 0.20 * position.y, 0.0)) * size * sat(open) + sd * position.x * max(0.010 * size, 0.5 * px()) * (0.4 + position.y));
  q.n = R * vec3(0.0, 1.0, 0.0); vM = vec4(4.0, 1.0 - bud, 0.0, 1.0); return;
  }
  // petals: a narrow foot, a full waist and a long point, keeled down the middle and arched back
  float x = position.x, v = position.y;
  float w = 0.235 * size * mix(0.30, 1.0, smoothstep(0.0, 0.42, v)) * (1.0 - pow(max((v - 0.36) / 0.64, 0.0), 1.45));
  q = petalAt(x, v, phi, size * (0.90 + 0.2 * rnd(60.0 + k * 5.0 + aP.w)), w, mix(0.06, 1.12, open), mix(0.0, 0.62, open), 0.0);
  vec3 o_ = vec3(cos(phi), 0.0, sin(phi)), sd = vec3(-o_.z, 0.0, o_.x);
  q.p += vec3(0.0, abs(x) * w * 0.42, 0.0); q.n = normalize(q.n - sd * x * 0.55);
  q.p = c + R * q.p; q.n = R * q.n; vM = vec4(2.0, 0.35 + 0.65 * sat(open), 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
in float vWhich;
// A darker shade of the player's colour. Darkened alone, a pale colour turns harsh, so it keeps a little grey light too;
// and amber leans to orange as it darkens, or it would go olive.
vec3 shadeOf(vec3 c) { float grey = dot(c, vec3(0.30, 0.55, 0.15)); c.g *= 1.0 - 0.16 * sat(c.r - c.b); return c * 0.84 + 0.13 * grey * vec3(1.0, 0.92, 0.95); }
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  float beat = 0.75 + 0.8 * uBeat;
  vec3 deep = shadeOf(vCol);
  if (vM.x < 0.5) { alb = green(0.8); emit = deep * 0.22 * beat * vM.y; gloss = 0.1; return; }      // the stem takes a little of its flower's light
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); alb *= 0.7; gloss = 0.1; return; }
  if (vM.x > 3.5) { alb = vCol * 0.4; emit = mix(vCol, vec3(1.0, 0.74, 0.35), 0.5) * (0.2 + 2.2 * vUv.y * vUv.y) * beat * vM.y; return; }
  if (vM.x > 2.5) { alb = vCol * 0.05; gloss = 0.0; float f = sat(dot(n, v)); emit = mix(vCol, vec3(1.0, 0.72, 0.30), 0.2 + 0.6 * f * f) * (0.5 + 3.2 * f * f * f) * beat * vM.y; return; }
  float x = abs(vUv.x * 2.0 - 1.0), t = vUv.y, tone = hash1(vWhich + 3.3);
  float soft = sat(1.4 - fwidth(vUv.x) * 8.0);
  float rib = smoothstep(0.16, 0.0, x), veins = smoothstep(0.6, 1.0, cos((x * 2.2 - t * 2.6) * 2.0 * PI)) * soft;
  alb = deep * mix(0.20, 0.50, smoothstep(0.1, 0.8, t)) * (0.8 + 0.3 * tone) * (1.0 - 0.25 * veins);
  thin = 0.45; gloss = 0.30;
  // the heart's light spills along the keel and fades out before the edge
  emit = deep * (0.10 + (4.2 * exp(-t * 3.4) + 1.2 * rib * (1.0 - t)) * (1.0 - 0.5 * x) + 0.12 * veins) * (back ? 0.5 : 1.0) * beat * vM.y;
  float own = step(vLit.y, 0.8);                                     // the meadow's own are paler and dimmer, so they need more
  alb *= 1.0 + 1.3 * own; emit *= 1.0 + 0.9 * own;
}`,
};

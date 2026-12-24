// Daisies: a tight bud that lifts, then two rings of fine petals fold back one after another from a seeded gold heart.
import { Shape, LEAFY } from './kit.js';

const OUTER = 14, INNER = 9;

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 11, 0);
    for (let k = 0; k < 3; k++) s.blade(4, 6, 1, 0, k, 0);
    for (let k = 0; k < 3; k++) s.blade(2, 6, 5, 0, k, 0);
    for (let k = 0; k < OUTER + INNER; k++) s.blade(4, 6, 2, 0, k < OUTER ? k : k - OUTER, k < OUTER ? 0 : 1);
    s.lathe(18, 6, 3, 0, 0, 0, v => [Math.sin(v * Math.PI * 0.5), Math.cos(v * Math.PI * 0.5)]);
    s.lathe(12, 3, 4, 0, 0, 0, v => [v, 0]);                        // the green cup under the petals
    return s;
  },
  sway: 1.1,
  vert: /* glsl */`
out vec2 vPet;       // which petal, and which ring
float px() { return 2.0 * distance(uEye, iPos.xyz) / (projectionMatrix[1][1] * 1080.0); }      // a pixel's width out here
vec3 stalk(float t) {
  vec2 lean = (vec2(rnd(1.0), rnd(2.0)) - vec2(0.5, 0.4)) * vec2(0.50, 0.26);
  return H * vec3(lean.x * t * t + 0.018 * sin(t * 7.0 + seed * 20.0) * t, t, lean.y * t * t);
}
void form(inout Pt q) {
  float g = ease(age / 0.95);
  vPet = vec2(aP.z, aP.w);
  mat3 face_ = rotY(-iPos.w);              // undo the plant's turn, so its flower can look our way
  vec3 c = stalk(g), T = normalize(stalk(g + 0.01) - c);
  if (PART(0)) {
  vec3 b = stalk(aP.y * g); T = normalize(stalk(aP.y * g + 0.01) - b);
  q.n = stand(T) * vec3(position.x, 0.0, position.z);
  float r = 0.0062 * (0.7 + 0.5 * H) * (1.0 - 0.45 * aP.y) * (1.0 + 0.5 * smoothstep(0.93, 1.0, aP.y));
  q.p = face_ * (b + q.n * max(r, 0.85 * px())); q.n = face_ * q.n;
  vM = vec4(0.0, 0.0, 0.2, 0.25 + 0.75 * sat(aP.y * 2.5)); return;
  }
  if (PART(1)) {      // toothed leaves in a loose rosette
  float gl = pop((age - 0.05 - aP.z * 0.1) / 0.8);
  q = leafAt(position.x, position.y, aP.z * 2.2 + rnd(4.0) * 6.0, (0.18 + 0.12 * rnd(5.0 + aP.z)) * gl, 0.030 * gl * (0.35 + 0.8 * position.y) * (1.0 + 0.4 * cos(position.y * 6.0 * PI)), 0.30, 0.4);
  vM = vec4(1.0, 0.0, 0.8, 0.2 + 0.8 * position.y); return;
  }
  if (PART(5)) {      // small leaves up the stem
  float at = 0.20 + 0.21 * aP.z + 0.06 * rnd(33.0 + aP.z), gl = pop((age - 0.35 - at) / 0.6) * step(at, g + 0.001);
  q = leafAt(position.x, position.y, aP.z * 2.6 + rnd(9.0) * 6.0, (0.12 - 0.02 * aP.z) * gl * (0.6 + 0.5 * H), 0.010 * gl, 0.75, 0.4);
  q.p = face_ * (q.p + stalk(at)); q.n = face_ * q.n; vM = vec4(1.0, 0.0, 0.8, 1.0); return;
  }
  // each flower looks up and its own way: most are seen three-quarters on, some from behind, and some never open fully
  float way = (rnd(6.0) - 0.5) * 2.9 + (rnd(8.0) > 0.86 ? PI : 0.0), shy = rnd(21.0) > 0.78 ? 0.52 : 1.0;
  vec3 look = normalize(vec3(sin(way), 0.45 + 0.95 * rnd(7.0), cos(way)));
  look = normalize(mix(T, look, smoothstep(0.35, 1.0, g)));
  mat3 R = face_ * stand(look);
  c = face_ * c;
  float size = (0.074 + 0.041 * iB.y) * (0.75 + 0.30 * H) * ease((age - 0.15) / 0.7);
  float openAll = sat((age - 0.5) / 0.9);
  if (PART(3)) {
  float dome = mix(0.20, 0.62, smoothstep(0.2, 1.0, openAll));
  q.p = c + R * (vec3(position.x, position.y * dome + 0.06, position.z) * size * 0.27 * mix(0.45, 1.0, openAll)); q.n = R * normalize(position * vec3(1.0, 1.7, 1.0));
  vM = vec4(3.0, 0.3 + 0.7 * openAll, 0.0, 1.0); return;
  }
  if (PART(4)) {
  float a = aUv.x * 2.0 * PI, v = aUv.y;
  q.p = c + R * (vec3(cos(a) * (0.05 + 0.25 * v), -0.15 + 0.20 * v * v, sin(a) * (0.05 + 0.25 * v)) * size * mix(0.5, 1.0, openAll)); q.n = R * normalize(vec3(cos(a), -0.9, sin(a)));
  vM = vec4(4.0, 0.0, 0.1, 1.0); return;
  }
  float inner = aP.w, k = aP.z, m = inner > 0.5 ? ${INNER}.0 : ${OUTER}.0, id = k + inner * 20.0;
  float phi = (k + (rnd(40.0 + id) - 0.5) * 0.30 + inner * 0.5) / m * 2.0 * PI;
  float open = pop((age - 0.45 - 0.30 * fract(k * 0.382) - 0.22 * inner) / 0.75);
  // rows crowd towards the tip, which is rounded with two small notches, as a daisy's is
  float s = position.y, x = position.x, v = 1.0 - pow(max(1.0 - s, 0.0), 1.5), tip = smoothstep(0.78, 1.0, v);
  float along = v - tip * (0.085 * x * x + 0.018 * (1.0 - cos(x * 4.0 * PI)));
  float wide = (0.112 - 0.016 * inner) * size * (0.36 + 0.64 * smoothstep(0.0, 0.62, v)) * (1.0 - 0.40 * tip * tip) * (0.85 + 0.3 * rnd(90.0 + id));
  float beat = 0.09 * uPulse;
  float flat_ = 1.38 - 0.34 * inner + 0.30 * (rnd(100.0 + id) - 0.5) + beat, curl = (rnd(80.0 + id) - 0.35) * 0.45;
  q = petalAt(x, along, phi, size * (1.0 - 0.24 * inner) * (0.88 + 0.22 * rnd(60.0 + id)), wide, mix(0.10, flat_ * shy, open), mix(-0.25, max(curl, 0.12 * inner), open), 0.55);
  float tw = (rnd(120.0 + id) - 0.5) * 0.7 * v;                                   // a slight twist along each
  q.p += vec3(0.0, x * wide * tw, 0.0);
  q.p = c + R * (q.p + vec3(cos(phi), 0.0, sin(phi)) * size * 0.275 * mix(0.45, 1.0, openAll) + vec3(0.0, 0.03 * inner * size, 0.0)); q.n = R * q.n;
  vM = vec4(2.0, sat(open), 1.0, 1.0 - 0.35 * (1.0 - inner) * (1.0 - v));
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
in vec2 vPet;
// A darker shade of the player's colour. Darkened alone, a pale colour turns harsh, so it keeps a little grey light too;
// and amber leans to orange as it darkens, or it would go olive.
vec3 shadeOf(vec3 c) { float grey = dot(c, vec3(0.30, 0.55, 0.15)); c.g *= 1.0 - 0.16 * sat(c.r - c.b); return c * 0.84 + 0.13 * grey * vec3(1.0, 0.92, 0.95); }
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.45); gloss = 0.12; return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); alb *= 0.7; gloss = 0.12; return; }
  float t = vUv.y, beat = 0.7 + 0.8 * uBeat;
  if (vM.x > 3.5) { alb = green(0.6) * (0.7 + 0.5 * step(0.5, fract(vUv.x * 13.0))); gloss = 0.1; return; }
  if (vM.x > 2.5) {
  if (back) { alb = green(0.2); return; }
  // seeds packed in two crossing spirals, unripe and dark in the middle, alight round the edge
  float a = vUv.x * 2.0 * PI, l = 7.5 * sqrt(t), fine = sat(1.4 - fwidth(t) * 14.0);
  float seeds = mix(0.45, smoothstep(0.25, 0.95, 0.5 + 0.25 * (cos(a * 21.0 + l * 3.4) + cos(a * 13.0 - l * 5.5))), fine);
  float ringed = smoothstep(0.15, 0.75, t);
  alb = mix(vec3(0.16, 0.05, 0.01), vec3(0.60, 0.30, 0.05), seeds);
  emit = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.62, 0.20), seeds) * (0.10 + 2.0 * seeds * seeds) * (0.25 + 0.95 * ringed) * (vLit.y < 0.8 ? 2.2 : 1.0) * beat * vM.y; return;
  }
  float x = abs(vUv.x * 2.0 - 1.0), id = hash1(vPet.x * 3.1 + vPet.y * 71.0 + 0.5);
  float soft = sat(1.4 - fwidth(vUv.x) * 9.0);
  float lines = mix(0.5, 0.5 + 0.5 * cos(x * 3.0 * PI + 0.5 * sin(t * 5.0)), soft);     // long pleats
  vec3 deep = shadeOf(vCol);
  alb = deep * mix(0.45, 0.95, smoothstep(0.1, 0.95, t)) * (0.78 + 0.22 * lines) * (0.80 + 0.3 * id) * (1.0 - 0.45 * smoothstep(0.72, 1.0, x));
  thin = 0.45; gloss = 0.22;
  // light runs out from the heart along the pleats and is spent before the tip
  float run = exp(-max(t - 0.08, 0.0) * 4.6);
  emit = deep * (0.50 + 3.8 * run * (0.55 + 0.45 * lines) * (1.0 - 0.45 * x) + 0.14 * smoothstep(0.8, 1.0, t)) * (0.85 + 0.3 * id) * (1.0 - 0.5 * smoothstep(0.75, 1.0, x)) * (back ? 0.75 : 1.0) * beat * vM.y;
  float own = step(vLit.y, 0.8);                                     // the meadow's own are paler and dimmer, so they need more
  alb *= 1.0 + 1.3 * own; emit *= 1.0 + 0.9 * own;
}`,
};

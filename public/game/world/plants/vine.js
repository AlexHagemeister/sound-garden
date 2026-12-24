// Vines: a tendril that climbs the air while a pad is held, leaves unfolding behind its lit tip, then blossom.
// Where it has been is written to a small texture, one row for each vine.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 78, 0);
    for (let k = 0; k < 26; k++) s.blade(2, 5, 1, (k + 1) * 3 / 80, k, 0);
    for (let k = 0; k < 9; k++) { for (let j = 0; j < 6; j++) s.blade(2, 4, 2, (k * 8 + 7) / 80, k, j); s.ball(6, 4, 3, (k * 8 + 7) / 80, k, 0); }
    s.ball(8, 6, 4, 0, 0, 0);
    return s;
  },
  sway: 0.5,
  vert: /* glsl */`
uniform sampler2D uPaths;
vec3 path(float i) {
  i = clamp(i, 0.0, iB.x);
  float a = floor(i), f = i - a;
  vec3 p = mix(texelFetch(uPaths, ivec2(int(a), int(iB.w)), 0).xyz, texelFetch(uPaths, ivec2(int(min(a + 1.0, iB.x)), int(iB.w)), 0).xyz, f);
  float s = i * 0.30 + seed * 20.0, r = 0.075 * smoothstep(0.0, 14.0, i);
  return p + vec3(cos(s) * r, 0.0, sin(s) * r * 1.5);
}
void form(inout Pt q) {
  float i = PART(0) ? aP.y * iB.x : aP.y * 80.0;
  if (PART(4)) i = iB.x;
  float there = smoothstep(0.0, 4.0, iB.x - i);
  vec3 c = path(i), T = normalize(path(i + 0.6) - path(i - 0.6) + vec3(0.0, 1e-4, 0.0));
  mat3 M = stand(T);
  float tip = exp(-(iB.x - i) * 0.16);
  if (PART(0)) { q.n = M * vec3(position.x, 0.0, position.z); q.p = c + q.n * (0.0040 + 0.0085 * sat((iB.x - i) / 40.0)); vM = vec4(0.0, tip * iB.y + 0.16, 0.2, 1.0); return; }
  if (PART(4)) { q.p = c + position * 0.034 * iB.y * (1.0 + 0.35 * uPulse); q.n = position; vM = vec4(4.0, iB.y, 0.0, 1.0); return; }
  if (iB.x < i + 0.5) { q.p = c; return; }
  float g = pop(there), a = aP.z * 2.4 + seed * 7.0;
  if (PART(1)) {
  q = leafAt(position.x, position.y, a, (0.10 + 0.05 * rnd(5.0 + aP.z)) * g, 0.031 * g, 0.30, 0.35);
  q.p += c; vM = vec4(1.0, tip, 0.9, 1.0); return;
  }
  float open = pop(iB.z * 1.6 - aP.z * 0.07) * g;
  mat3 R = stand(normalize(vec3(cos(a), 0.5, abs(sin(a)) + 0.5)));
  float size = (0.056 + 0.022 * rnd(40.0 + aP.z)) * open;
  c += vec3(cos(a), 0.2, sin(a)) * 0.022;
  if (PART(3)) { q.p = c + R * (position * size * 0.24); q.n = R * position; vM = vec4(3.0, open, 0.0, 1.0); return; }
  float v = position.y;
  q = petalAt(position.x, v, aP.w * 1.0472, size, 0.40 * size * pow(sin(PI * min(0.97, 0.08 + 0.85 * v)), 0.6), 1.0 * open, 0.5, 0.4);
  q.p = c + R * q.p; q.n = R * q.n; vM = vec4(2.0, open, 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = mix(green(0.8), vCol * 0.5, 0.3); emit = vCol * vM.y * (0.8 + 0.7 * uBeat); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); alb = mix(alb, vCol * 0.35, 0.35); emit = vCol * vM.y * 0.30; return; }
  if (vM.x > 3.5) { emit = mix(vCol, vec3(1.0), 0.45) * 4.0 * vM.y; return; }
  if (vM.x > 2.5) { alb = vec3(0.6); emit = mix(vCol, vec3(1.0, 0.9, 0.6), 0.6) * (0.9 + 1.4 * uBeat) * vM.y; return; }
  alb = mix(vCol, vec3(1.0), 0.28) * 0.6; emit = vCol * (0.12 + 0.36 * (1.0 - vUv.y)) * (0.7 + 0.9 * uBeat) * vM.y;
}`,
};

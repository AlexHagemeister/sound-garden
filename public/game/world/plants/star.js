// Star flowers: a low spray of small five-pointed flowers.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < 5; k++) {
      s.tube(3, 5, 0, k);
      for (let j = 0; j < 5; j++) s.blade(2, 4, 2, 0, k, j);
      s.ball(6, 4, 3, 0, k, 0);
    }
    for (let k = 0; k < 6; k++) s.blade(2, 5, 1, 0, k, 0);
    return s;
  },
  sway: 1.0,
  vert: /* glsl */`
void form(inout Pt q) {
  float k = aP.z;
  if (PART(1)) { float gl = pop((age - 0.05 * k) / 0.6); q = leafAt(position.x, position.y, k * 1.05 + seed * 9.0, (0.14 + 0.08 * rnd(30.0 + k)) * gl, 0.013 * gl, 0.4, 0.3); vM = vec4(1.0, 0.0, 0.8, 0.3 + 0.7 * position.y); return; }
  float g = ease((age - 0.06 * k) / 0.5), a = k * 1.2566 + rnd(2.0) * 6.0, out_ = (k < 0.5 ? 0.15 : 0.55 + 0.35 * rnd(4.0 + k)) * H, up = H * (k < 0.5 ? 1.12 : 0.62 + 0.4 * rnd(8.0 + k));
  float t = PART(0) ? aP.y * g : g;
  vec3 c = vec3(cos(a) * out_ * t * t, up * t, sin(a) * out_ * t * t);
  if (PART(0)) { q.n = vec3(position.x, 0.0, position.z); q.p = c + q.n * 0.0042; vM = vec4(0.0, 0.0, 0.2, 0.4 + 0.6 * aP.y); return; }
  mat3 R = stand(normalize(vec3(cos(a) * 0.5, 1.0, sin(a) * 0.5 + 0.45)));
  float open = pop((age - 0.25 - 0.07 * k) / 0.55), size = iB.x * (k < 0.5 ? 1.15 : 0.85) * open;
  if (PART(3)) { q.p = c + R * (position * size * 0.17); q.n = R * position; vM = vec4(3.0, open, 0.0, 1.0); return; }
  float v = position.y, w = 0.27 * size * (v < 0.4 ? mix(0.35, 1.0, v / 0.4) : 1.0 - pow((v - 0.4) / 0.6, 1.3));
  q = petalAt(position.x, v, aP.w * 1.2566, size, w, mix(0.1, 1.25, open), 0.35, -0.35);
  q.p = c + R * q.p; q.n = R * q.n; vM = vec4(2.0, open, 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.7); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); return; }
  if (vM.x > 2.5) { alb = vec3(0.8); emit = mix(vCol, vec3(1.0, 0.95, 0.75), 0.6) * (0.9 + 1.8 * uBeat) * vM.y; return; }
  float x = abs(vUv.x * 2.0 - 1.0);
  alb = mix(vCol, vec3(1.0), 0.30) * (0.55 + 0.25 * step(0.5, vUv.x)); gloss = 0.4;
  emit = mix(vCol, vec3(1.0), 0.12) * (0.10 + 0.55 * smoothstep(0.35, 0.0, x) * (1.0 - 0.6 * vUv.y)) * (0.7 + 1.2 * uBeat) * vM.y;
}`,
};

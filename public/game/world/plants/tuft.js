// Tufts: a spray of tall grass with lit seed heads.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < 11; k++) s.blade(2, 9, 1, 0, k, 0);
    for (let k = 0; k < 5; k++) { s.tube(3, 6, 0, k); for (let j = 0; j < 9; j++) s.ball(4, 3, 2, 0, k, j); }
    return s;
  },
  sway: 1.8,
  vert: /* glsl */`
vec3 stalk(float k, float t) { float a = k * 1.2566 + rnd(1.0) * 6.0, o = 0.36 + 0.3 * rnd(3.0 + k); return vec3(cos(a) * o * t * t, (1.25 + 0.4 * rnd(6.0 + k)) * (t - 0.16 * t * t * t), sin(a) * o * t * t) * H; }
void form(inout Pt q) {
  float k = aP.z, g = ease((age - 0.03 * k) / 0.6);
  if (PART(1)) { q = leafAt(position.x, position.y, k * 2.4 + seed * 9.0, H * (1.0 + 0.5 * rnd(20.0 + k)) * g, 0.0085, 0.86, 0.3); vM = vec4(1.0, 0.0, 0.8, 0.25 + 0.75 * position.y); return; }
  if (PART(0)) { q.n = vec3(position.x, 0.0, position.z); q.p = stalk(k, aP.y * g) + q.n * 0.0035; vM = vec4(0.0, 0.0, 0.2, 0.3 + 0.7 * aP.y); return; }
  float j = aP.w, t = 1.0 - j * 0.042, a = j * 2.4;
  float open = pop((age - 0.35 - 0.02 * j) / 0.4);
  q.p = stalk(k, t * g) + (vec3(cos(a) * 0.012, 0.0, sin(a) * 0.012) + position * vec3(0.0085, 0.015, 0.0085)) * open * (0.7 + H); q.n = position;
  vM = vec4(2.0, open, 0.6, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.8); return; }
  if (vM.x < 1.5) { alb = green(0.3 + 0.7 * vUv.y); thin = 0.9; return; }
  alb = mix(vCol, vec3(1.0, 0.9, 0.7), 0.35) * 0.6; emit = mix(vCol, vec3(1.0, 0.85, 0.55), 0.25) * (0.30 + 0.9 * uBeat) * vM.y;
}`,
};

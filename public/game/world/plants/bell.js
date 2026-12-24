// Bellflowers: a tall stem that arches over, bells opening one after another, each lit from inside.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    s.tube(6, 18, 0);
    for (let k = 0; k < 4; k++) s.blade(4, 8, 1, 0, k, 0);
    for (let k = 0; k < 6; k++) {
      s.lathe(20, 11, 2, 0, k, 0, (v, a) => {
        const flare = Math.max(0, (v - 0.72) / 0.28), lobe = Math.pow(Math.abs(Math.cos(a * 2.5)), 0.7);
        const r = 0.10 + 0.52 * Math.sin(Math.min(1, v * 1.5) * Math.PI / 2) ** 1.3 + 0.10 * v + 0.34 * flare ** 2 * (0.45 + 0.75 * lobe);
        return [v < 0.02 ? 0.02 : r, -v * 1.28 + 0.20 * flare ** 1.5 * (1 - lobe) * 1.1 + 0.05 * flare * flare];
      });
      s.tube(4, 3, 4, k, 0);
      for (let j = 0; j < 3; j++) s.ball(6, 4, 3, 0, k, j);
    }
    return s;
  },
  sway: 1.0,
  vert: /* glsl */`
vec3 arch(float t) { float b = 0.30 + 0.16 * rnd(1.0); return vec3(H * (b * pow(t, 2.7) + (rnd(2.0) - 0.5) * 0.16 * t), H * (1.22 * t - 0.42 * pow(t, 4.0)), H * (rnd(3.0) - 0.5) * 0.14 * t * t); }
void form(inout Pt q) {
  float g = ease(age / 1.25);
  if (PART(0)) {
  float t = aP.y * g;
  vec3 c = arch(t), T = normalize(arch(t + 0.01) - c);
  q.n = stand(T) * vec3(position.x, 0.0, position.z);
  q.p = c + q.n * (0.0125 * (1.0 - 0.62 * aP.y) + 0.002) * (0.6 + 0.5 * H);
  vM = vec4(0.0, 0.0, 0.2, 0.35 + 0.65 * sat(aP.y * 3.0));
  return;
  }
  if (PART(1)) {
  float gl = pop((age - 0.15 - aP.z * 0.08) / 0.9);
  q = leafAt(position.x, position.y, aP.z * 1.7 + rnd(4.0 + aP.z) * 1.3, (0.26 + 0.20 * rnd(8.0 + aP.z)) * (0.6 + 0.5 * H) * gl, 0.034 * gl, 0.45 + 0.4 * rnd(12.0 + aP.z), 0.35);
  vM = vec4(1.0, 0.0, 0.8, 0.3 + 0.7 * position.y);
  return;
  }
  float n = iB.x, k = aP.z;
  float at = 1.0 - k * (0.40 / max(n, 1.0)) - (k > 0.5 ? 0.015 : 0.0);
  float open = k < n ? pop((age - 0.75 - k * 0.13) / 0.6) : 0.0;
  vec3 c = arch(at * g);
  float side = mod(k, 2.0) * 2.0 - 1.0;
  float ring = sin(age * 13.0 - k) * exp(-age * 1.7) * 0.55 + sin(uTime * 13.0) * iA.w * 0.30;
  float swing = sin(uTime * (1.3 + 0.5 * rnd(20.0 + k)) + k * 2.1 + seed * 30.0) * 0.09 + ring;
  mat3 R = rotY(k * 2.4 + rnd(30.0 + k)) * rotX(0.20 * side + swing) * rotZ(-0.16 + swing * 0.6);
  float size = (0.074 + 0.030 * H) * (1.12 - 0.09 * k) * open;
  vec3 hang = vec3(0.012, -0.030 * (0.5 + H), side * 0.030 * (0.5 + H)) * open;
  if (PART(4)) { q.p = c + hang * aP.y + vec3(position.x, 0.0, position.z) * 0.0045 * open; q.n = vec3(position.x, 0.0, position.z); vM = vec4(0.0, 0.0, 0.2, 1.0); return; }
  if (PART(3)) {
  float a = aP.w * 2.1;
  q.p = c + hang + R * (vec3(cos(a) * 0.15, -0.92 - 0.10 * aP.w, sin(a) * 0.15) * size + position * 0.105 * size);
  q.n = R * position; vM = vec4(3.0, open, 0.0, 1.0); return;
  }
  q.p = c + hang + R * (position * size);
  float e = 0.03;
  vec2 rad = normalize(position.xz + 1e-5);
  q.n = R * normalize(vec3(rad.x, 0.38 + 0.55 * smoothstep(0.35, 0.0, aUv.y) - 0.6 * smoothstep(0.75, 1.0, aUv.y), rad.y));
  vM = vec4(2.0, open, 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.7); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); return; }
  if (vM.x > 2.5) { alb = vec3(0.8, 0.7, 0.4); emit = (mix(vCol, vec3(1.0, 0.85, 0.5), 0.6)) * (1.5 + 2.2 * uBeat) * vM.y; return; }
  float ribs = pow(abs(cos(vUv.x * PI * 5.0)), 10.0), t = vUv.y;
  alb = mix(mix(vCol, vec3(1.0), 0.10), vCol * vec3(0.55, 0.42, 0.75), smoothstep(0.55, 0.0, t) * 0.65) * (0.62 - 0.17 * ribs);
  alb = mix(green(0.9), alb, smoothstep(0.03, 0.16, t));
  thin = 1.0; gloss = 0.35;
  // the light inside shows through the wall, strongest low in the bell, and floods the inside
  float lamp = exp(-pow((t - 0.74) * 2.5, 2.0));
  float face_ = sat(abs(dot(n, v)));
  emit = vCol * (back ? 0.62 + 0.9 * lamp : (0.055 + 0.42 * lamp * (0.55 + 0.45 * face_)) * (1.0 - 0.5 * ribs)) * (0.75 + 0.9 * uBeat) * vM.y;
}`,
};

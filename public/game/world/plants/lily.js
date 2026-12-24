// Lantern lilies: six petals closed round a light, opening as they sing.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    s.tube(6, 16, 0);
    for (let k = 0; k < 3; k++) s.blade(6, 12, 1, 0, k, 0);
    for (let k = 0; k < 6; k++) s.blade(6, 11, 2, 0, k, k % 2);
    s.ball(12, 8, 3, 0, 0, 0);
    for (let k = 0; k < 5; k++) s.tube(3, 5, 4, k);
    return s;
  },
  sway: 0.9,
  vert: /* glsl */`
vec3 stalk(float t) { float b = (rnd(1.0) - 0.5) * 0.24; return vec3(H * (b * t * t + 0.02 * sin(t * 7.0 + seed * 9.0) * t), H * t, H * (rnd(2.0) - 0.5) * 0.10 * t * t); }
void form(inout Pt q) {
  float g = ease(age / 0.8);
  if (PART(0)) {
  vec3 b = stalk(aP.y), T = normalize(stalk(aP.y + 0.01) - b);
  q.n = stand(T) * vec3(position.x, 0.0, position.z);
  q.p = b + q.n * (0.0115 - 0.0045 * aP.y) * g;
  vM = vec4(0.0, 0.0, 0.2, 0.35 + 0.65 * sat(aP.y * 3.0)); return;
  }
  if (PART(1)) {
  float gl = pop((age - aP.z * 0.18) / 1.2);
  q = leafAt(position.x, position.y, aP.z * 2.1 + rnd(4.0) * 6.0, (0.50 + 0.22 * rnd(5.0 + aP.z)) * gl, 0.092 * gl, 0.72, 0.42);
  vM = vec4(1.0, 0.0, 0.8, 0.28 + 0.72 * position.y); return;
  }
  vec3 c = stalk(1.0), T = normalize(stalk(1.01) - c);
  mat3 R = stand(normalize(T + vec3(0.0, 0.0, 0.10)));
  float sing = iB.x, size = (0.175 + 0.05 * rnd(7.0)) * pop((age - 0.25) / 0.9) * (1.0 + 0.05 * uPulse);
  if (PART(3)) {
  q.p = c + R * (vec3(0.0, size * 0.52, 0.0) + position * size * (0.17 + 0.06 * sing) * vec3(1.0, 1.5, 1.0)); q.n = R * position;
  vM = vec4(3.0, 0.35 + sing, 0.0, 1.0); return;
  }
  if (PART(4)) {
  float a = aP.z * 1.2566, v = aP.y, L = size * (0.8 + 0.55 * sing);
  vec3 d = vec3(cos(a) * v * v * (0.10 + 0.30 * sing), v, sin(a) * v * v * (0.10 + 0.30 * sing)) * L;
  q.p = c + R * (d + vec3(position.x, 0.0, position.z) * 0.0042); q.n = R * vec3(position.x, 0.0, position.z);
  vM = vec4(4.0, 0.35 + sing, 0.0, 1.0); return;
  }
  // a lantern: petals bow out, then meet again at the top; singing, the tips fall open
  float v = position.y, phi = aP.z * PI / 3.0 + 0.1, inner = aP.w;
  float belly = sin(PI * pow(v, 0.80)) * (0.40 - 0.03 * inner) + 0.05 * (1.0 - v);
  float tip = smoothstep(0.45, 1.0, v);
  float rad = belly + tip * tip * (0.05 + 0.62 * sing), y = v * (1.18 - 0.34 * sing * tip);
  float w = (0.27 + 0.30 * sing * v) * pow(sin(PI * min(0.985, 0.05 + 0.93 * pow(v, 0.72))), 0.75);
  vec3 out_ = vec3(cos(phi), 0.0, sin(phi)), sd = vec3(-sin(phi), 0.0, cos(phi));
  float x = position.x;
  vec3 P = out_ * (rad * (1.0 - 0.20 * x * x) - 0.012 * inner) + sd * x * w + vec3(0.0, y, 0.0);
  float e = 0.02, v2 = v + e;
  float rad2 = sin(PI * pow(min(v2, 1.0), 0.80)) * (0.40 - 0.03 * inner) + 0.05 * (1.0 - v2) + pow(smoothstep(0.45, 1.0, v2), 2.0) * (0.05 + 0.62 * sing);
  vec3 Tn = normalize(out_ * (rad2 - rad) + vec3(0.0, v2 * (1.18 - 0.34 * sing * smoothstep(0.45, 1.0, v2)) - y, 0.0));
  q.p = c + R * (P * size);
  q.n = R * normalize(cross(sd, Tn) * -1.0 + sd * x * 0.75);
  vM = vec4(2.0, 0.30 + sing, 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.6); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); return; }
  vec3 warm = mix(vCol, vec3(1.0, 0.82, 0.52), 0.42);
  float glimmer = vLit.x;
  if (vM.x > 3.5) { alb = warm; emit = warm * (0.4 + 1.8 * smoothstep(0.8, 1.0, vUv.y)) * vM.y; return; }
  if (vM.x > 2.5) { alb = vec3(0.0); emit = warm * (0.4 + 2.4 * vM.y + 0.8 * uBeat * glimmer); return; }
  float x = abs(vUv.x * 2.0 - 1.0), t = vUv.y;
  float veins = pow(abs(cos(x * 8.5 + t * 1.2)), 8.0);
  alb = mix(vCol, vec3(1.0), 0.14) * (0.52 - 0.14 * veins);
  thin = 1.0; gloss = 0.45;
  float lamp = exp(-pow((t - 0.42) * 2.6, 2.0)), face_ = sat(abs(dot(n, v)));
  vec3 hue = mix(vCol, warm, lamp * 0.75);
  emit = hue * (back ? 0.42 + 0.75 * lamp : (0.05 + 0.62 * lamp * (0.35 + 0.65 * face_ * face_))) * (1.0 - 0.45 * veins) * (0.16 * glimmer + 1.05 * vM.y + 0.35 * uBeat * glimmer);
}`,
};

// Mushrooms: pop up squat, then settle; spots on the cap, light in the gills.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < 4; k++) {
      const cap = v => { const a = v * Math.PI * 0.54; return [Math.sin(a) ** 0.86, Math.cos(a) * 0.70 + 0.04]; };
      s.lathe(k ? 18 : 28, 10, 2, 0, k, 0, cap);
      const [er, ey] = cap(1);
      s.lathe(k ? 18 : 28, 5, 4, 0, k, 0, v => [er * (1 - v * 0.80), ey + 0.05 * Math.sin(v * Math.PI) + 0.10 * v]);
      s.lathe(10, 8, 0, 0, k, 0, v => [0.155 + 0.10 * (1 - v) ** 3 + 0.02 * v, v]);
      s.lathe(14, 2, 5, 0, k, 0, v => [0.17 + 0.17 * v, 0.70 - 0.085 * v * v - 0.02 * v]);
    }
    return s;
  },
  sway: 0.12,
  vert: /* glsl */`
void form(inout Pt q) {
  float k = aP.z, n = iB.x;
  float big = k < 0.5 ? 1.0 : 0.36 + 0.34 * rnd(3.0 + k), on = k < n ? 1.0 : 0.0;
  float a = age - k * 0.14, g = pop(a / 0.75) * on;
  float wob = sin(a * 15.0) * exp(-a * 3.6) * step(0.0, a) * 0.20 + iA.w * 0.10 * sin(uTime * 17.0);
  float R = iB.y * big, S = H * (0.55 + 0.6 * big);
  float ang = k * 2.3 + rnd(9.0) * 6.0;
  vec3 foot = k < 0.5 ? vec3(0.0) : vec3(cos(ang), 0.0, sin(ang)) * iB.y * (0.95 + 0.6 * rnd(14.0 + k));
  vec3 lean = k < 0.5 ? vec3((rnd(5.0) - 0.5) * 0.22, 1.0, (rnd(6.0) - 0.5) * 0.10) : normalize(vec3(cos(ang) * 0.30, 1.0, sin(ang) * 0.30));
  mat3 M = stand(normalize(lean));
  float tall = S * g * (1.0 + wob), wide = R * g * (1.0 - wob * 0.8);
  if (PART(0) || PART(5)) {
  float bend = position.y * position.y;
  q.p = foot + M * vec3(position.x * R * g * 0.95, position.y * tall, position.z * R * g * 0.95);
  q.n = M * normalize(vec3(position.x, PART(5) ? 0.12 : 0.02, position.z));
  vM = vec4(PART(5) ? 5.0 : 0.0, g, 0.4, 0.28 + 0.72 * smoothstep(0.0, 0.35, position.y)); return;
  }
  vec3 pc = position;
  float bumpy = 1.0 + 0.035 * sin(aUv.x * PI * 2.0 * 3.0 + seed * 20.0);
  q.p = foot + M * (vec3(pc.x * wide * bumpy, tall + (pc.y - 0.10) * wide * (0.88 + 0.35 * rnd(11.0)), pc.z * wide * bumpy));
  vec2 rad = normalize(position.xz + 1e-5);
  float va = aUv.y * PI * 0.54;
  q.n = PART(2) ? M * normalize(vec3(rad.x * sin(va), cos(va) * 1.35, rad.y * sin(va))) : M * vec3(0.0, -1.0, 0.0);
  vM = vec4(PART(2) ? 2.0 : 4.0, g, PART(2) ? 0.35 : 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5 || vM.x > 4.5) {
  float fib = texture(uNoise, vec2(vUv.x * 2.0, vUv.y * 0.3)).g;
  alb = mix(vec3(0.42, 0.37, 0.34), vCol, 0.14) * (0.55 + 0.5 * fib); thin = 0.4;
  emit = vCol * smoothstep(0.35, 1.0, vUv.y) * (vM.x > 4.5 ? 0.10 : 0.16) * (0.7 + uBeat) * vM.y; return;
  }
  if (vM.x > 3.5) {       // the gills
  float g = 0.5 + 0.5 * cos(vUv.x * PI * 2.0 * 46.0);
  alb = mix(vCol, vec3(1.0), 0.4) * (0.25 + 0.4 * g);
  emit = mix(vCol, vec3(1.0, 0.9, 0.8), 0.15) * (0.22 + 0.95 * g) * (0.35 + 0.65 * vUv.y) * (0.75 + 1.5 * uBeat) * vM.y; return;
  }
  // spots, scattered over the cap in rings
  float ringN = 4.0, y = vUv.y * ringN, row = floor(y), cnt = max(1.0, row * 5.0);
  vec2 cell = vec2(vUv.x * cnt + row * 0.37, y);
  vec2 id = vec2(floor(cell.x), row); float r1 = hash1(id.x * 7.3 + id.y * 31.7), r2 = hash1(id.x * 3.1 + id.y * 17.9 + 5.0);
  vec2 f = vec2(fract(cell.x) - 0.5 - (r1 - 0.5) * 0.4, fract(cell.y) - 0.5 - (r2 - 0.5) * 0.3);
  f.x *= max(1.0, row * 1.25) * 6.2832 / cnt * 0.95;
  float spot = row < 0.5 ? 0.0 : 1.0 - smoothstep(0.20, 0.27, length(f) / (0.55 + 0.75 * r2));
  float mott = texture(uNoise, vUv * vec2(1.0, 0.6)).r;
  alb = vCol * mix(0.62, 0.32, vUv.y) * (0.75 + 0.5 * mott);
  alb = mix(alb, vec3(0.80, 0.78, 0.74), spot * 0.9);
  gloss = mix(1.1, 0.2, spot); thin = 0.35;
  emit = vCol * (0.045 + 0.32 * pow(vUv.y, 5.0) + 0.10 * uBeat) * (1.0 - 0.4 * spot) * vM.y;
}`,
};

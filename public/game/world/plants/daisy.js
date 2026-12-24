// Daisies: a bud that opens, two rings of petals round a seeded middle.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 10, 0);
    for (let k = 0; k < 3; k++) s.blade(4, 6, 1, 0, k, 0);
    for (let k = 0; k < 3; k++) s.blade(2, 6, 5, 0, k, 0);
    for (let k = 0; k < 21; k++) s.blade(4, 6, 2, 0, k, k < 13 ? 0 : 1);
    s.lathe(16, 6, 3, 0, 0, 0, v => [Math.sin(v * Math.PI * 0.5), Math.cos(v * Math.PI * 0.5) * 0.55]);
    return s;
  },
  sway: 1.1,
  vert: /* glsl */`
vec3 stalk(float t) { return vec3(H * (rnd(1.0) - 0.5) * 0.42 * t * t, H * t, H * (rnd(2.0) - 0.4) * 0.26 * t * t); }
void form(inout Pt q) {
  float g = ease(age / 0.95);
  vec3 c = stalk(g), T = normalize(stalk(g + 0.01) - c);
  if (PART(0)) {
  vec3 b = stalk(aP.y * g); T = normalize(stalk(aP.y * g + 0.01) - b);
  q.n = stand(T) * vec3(position.x, 0.0, position.z);
  q.p = b + q.n * 0.0085 * (0.7 + 0.5 * H) * (1.0 - 0.35 * aP.y);
  vM = vec4(0.0, 0.0, 0.2, 0.35 + 0.65 * sat(aP.y * 3.0)); return;
  }
  if (PART(1)) {
  float gl = pop((age - 0.1 - aP.z * 0.1) / 0.8);
  q = leafAt(position.x, position.y, aP.z * 2.2 + rnd(4.0) * 6.0, (0.20 + 0.12 * rnd(5.0 + aP.z)) * gl, 0.036 * gl * (1.0 + 0.35 * sin(position.y * 24.0)), 0.25, 0.3);
  vM = vec4(1.0, 0.0, 0.8, 0.3 + 0.7 * position.y); return;
  }
  if (PART(5)) {      // small leaves up the stem
  float at = 0.25 + 0.2 * aP.z, gl = pop((age - 0.5 - at) / 0.6) * step(at, g);
  q = leafAt(position.x, position.y, aP.z * 2.6 + rnd(9.0) * 6.0, 0.13 * gl * (0.6 + 0.5 * H), 0.017 * gl, 0.6, 0.3);
  q.p += stalk(at); vM = vec4(1.0, 0.0, 0.8, 1.0); return;
  }
  // the flower looks up, a little towards us and a little its own way
  vec3 look = normalize(vec3((rnd(6.0) - 0.5) * 0.9, 0.95, 0.40 + 0.75 * rnd(7.0)));
  look = normalize(mix(T, look, smoothstep(0.4, 1.0, g)));
  mat3 R = stand(look);
  float open = pop((age - 0.55) / 0.75), size = (0.088 + 0.052 * iB.y) * (0.75 + 0.30 * H) * ease((age - 0.25) / 0.6);
  if (PART(3)) {
  q.p = c + R * (vec3(position.x, position.y, position.z) * size * 0.34); q.n = R * normalize(position * vec3(1.0, 1.8, 1.0));
  vM = vec4(3.0, open, 0.0, 1.0); return;
  }
  float inner = aP.w, k = inner > 0.5 ? aP.z - 13.0 : aP.z, m = inner > 0.5 ? 8.0 : 13.0;
  float phi = (k + (rnd(40.0 + aP.z) - 0.5) * 0.28 + inner * 0.5) / m * 2.0 * PI;
  float v = position.y, wide = (0.155 - 0.02 * inner) * size * pow(sin(PI * min(1.0, 0.10 + 0.80 * pow(v, 0.62))), 0.7);
  float beat = 0.10 * uPulse;
  q = petalAt(position.x, v, phi, size * (1.0 - 0.26 * inner) * (0.92 + 0.16 * rnd(60.0 + aP.z)), wide, mix(0.12, 1.32 - 0.35 * inner + beat, open), mix(0.0, 0.34 + 0.3 * rnd(80.0 + aP.z), open), 0.42);
  q.p = c + R * (q.p + vec3(cos(phi), 0.0, sin(phi)) * size * 0.16 + vec3(0.0, 0.02 * inner * size, 0.0)); q.n = R * q.n;
  vM = vec4(2.0, open, 1.0, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.7); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); return; }
  if (vM.x > 2.5) {
  vec2 s = vUv * vec2(26.0, 7.0); s.x += floor(s.y) * 0.5;
  float bump = 1.0 - length(fract(s) - 0.5) * 1.3;
  alb = mix(vec3(0.55, 0.24, 0.04), vec3(1.0, 0.72, 0.22), bump) * 0.8;
  emit = mix(vec3(1.0, 0.62, 0.20), vCol, 0.22) * (0.16 + 0.75 * sat(bump) * (0.6 + 1.2 * uBeat)) * vM.y; return;
  }
  float x = abs(vUv.x * 2.0 - 1.0), t = vUv.y;
  float lines = 0.5 + 0.5 * cos(x * 15.0);
  alb = mix(vCol, vec3(1.0), 0.16 + 0.34 * smoothstep(0.35, 1.0, t)) * (0.60 + 0.16 * lines);
  alb = mix(vCol * 0.40, alb, smoothstep(0.0, 0.32, t));
  thin = 1.0; gloss = 0.2;
  emit = vCol * (0.045 + 0.34 * smoothstep(0.55, 0.0, t) + 0.10 * t * t) * (0.7 + 1.1 * uBeat) * vM.y;
}`,
};

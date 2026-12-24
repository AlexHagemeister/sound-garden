// Ferns: a crown of fronds that uncurl, leaflet by leaflet, as the arp plays.
import { Shape, LEAFY } from './kit.js';

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < 6; k++) {
      s.tube(4, 26, 0, k);
      for (let i = 0; i < 26; i++) for (const side of [-1, 1]) s.sheet(2, 3, (u, v) => [u * 2 - 1, v, side, 2, (i + 1.5) / 28, k, i, u, v]);
    }
    return s;
  },
  sway: 0.8,
  vert: /* glsl */`
// Where a frond is at s along it, when it has uncurled as far as U: beyond U it is still a tight spiral.
void frond(float s, float U, float L, float lift, out vec3 p, out vec3 T) {
  vec2 c = vec2(0.0); float ds = s / 18.0, th = 0.0;
  for (int i = 0; i < 18; i++) {
  float a = (float(i) + 0.5) * ds;
  th = lift - 1.25 * a * a * (0.65 + 0.35 * U) - 15.0 * max(0.0, a - U) * (1.0 + 1.6 * max(0.0, a - U)) * 1.3;
  c += vec2(cos(th), sin(th)) * ds;
  }
  p = vec3(c.x, c.y, 0.0) * L; T = vec3(cos(th), sin(th), 0.0);
}
void form(inout Pt q) {
  float k = aP.z, lead = k < 0.5 ? 1.0 : 0.0;
  float U = lead > 0.5 ? iB.x : sat(iB.x * 1.25 - 0.10 * k) * smoothstep(0.0, 0.9, age - 0.10 * k);
  float L = H * (lead > 0.5 ? 1.18 : 0.62 + 0.32 * rnd(3.0 + k)) * ease((age + 0.15) / 0.9);
  float lift = 1.42 - (lead > 0.5 ? 0.10 : 0.28 + 0.38 * rnd(10.0 + k));
  float phi = lead > 0.5 ? (rnd(1.0) < 0.5 ? 0.25 : PI - 0.25) : k * 1.257 + rnd(20.0) * 6.0;
  mat3 R = rotY(-phi);
  vec3 c, T; float s = aP.y;
  frond(s, U, L, lift, c, T);
  vec3 N = vec3(-T.y, T.x, 0.0), B = vec3(0.0, 0.0, 1.0);
  float curl = smoothstep(U + 0.02, U + 0.16, s);
  if (PART(0)) {
  vec3 r = N * position.x + B * position.z;
  q.p = R * (c + r * (0.0095 * (1.0 - 0.75 * s) + 0.0055 * curl) * (0.6 + 0.6 * H)); q.n = R * r;
  vM = vec4(0.0, curl, 0.2, 0.3 + 0.7 * sat(s * 4.0)); return;
  }
  float i = aP.w, side = position.z;
  float len = L * 0.25 * pow(sin(PI * min(0.985, 0.13 + 0.85 * s)), 0.85) * (1.0 - 0.90 * curl) * smoothstep(0.0, 0.10, s);
  float v = position.y, x = position.x;
  float w = len * 0.078 * pow(sin(PI * min(0.98, 0.10 + 0.86 * v)), 0.7);
  vec3 out_ = normalize(B * side + T * 0.38 - N * (0.18 + 0.30 * v));
  vec3 across = normalize(T - out_ * dot(T, out_));
  vec3 nn = normalize(cross(out_, across)) * side;
  q.p = R * (c + out_ * len * v + across * x * w + nn * abs(x) * w * 0.4);
  q.n = R * normalize(nn * sign(nn.x * N.x + nn.y * N.y + 1e-4) - across * x * 0.5);
  float fresh = exp(-pow((s - U) * 9.0, 2.0));
  vM = vec4(2.0, fresh, 1.0, 0.35 + 0.65 * sat(s * 3.0 + v * 0.3));
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = mix(green(0.5), vCol * 0.4, 0.3); emit = vCol * vM.y * (0.30 + 0.5 * uBeat); return; }
  float x = abs(vUv.x * 2.0 - 1.0), t = vUv.y;
  alb = mix(vec3(0.030, 0.11, 0.055), vCol * 0.62, 0.52 + 0.25 * t) * (0.62 + 0.38 * smoothstep(0.0, 0.25, x));
  thin = 0.9; gloss = 0.3;
  emit = vCol * (0.028 + 0.17 * smoothstep(0.25, 0.0, x) * (1.0 - 0.5 * t) + 0.10 * t * t + vM.y * (0.34 + 0.55 * uBeat)) * (0.25 + vLit.x);
}`,
};

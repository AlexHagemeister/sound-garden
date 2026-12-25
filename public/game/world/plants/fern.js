// Ferns: a crown of fiddleheads that unroll into tapering fronds as the arp plays. Each leaflet is cut into
// small lobes. A player's fern is a dark leaf with the light in it: along the spine, out the midribs, and brightest at the
// tip of every leaflet and in the unrolled heads. The meadow's own stay quiet.
import { Shape, LEAFY, TALL } from './kit.js';

const FRONDS = 7, PAIRS = 24;

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < FRONDS; k++) {
      s.tube(3, 32, 0, k);
      for (let i = 0; i < PAIRS; i++) for (const side of [-1, 1]) s.sheet(2, 4, (u, v) => [u * 2 - 1, v, side, 2, 0.09 + 0.90 * (i + 0.25 + side * 0.25) / PAIRS, k, i, u, v]);
    }
    return s;
  },
  top: p => p.L * TALL * 0.9,
  show(p, o) { o.h = p.L * TALL * 1.12; o.a = p.count / p.max; o.glow = p.active ? 0.35 : 0.10; o.wide = 0.26; },
  sway: 0.8,
  vert: /* glsl */`
float crease;          // some fronds are bent over partway along
// Where a frond is at s along it when it has unrolled as far as U. Up to U it arches; past U it is a neat spiral.
void frond(float s, float U, float L, float lift, float drop, out vec3 p, out vec3 T) {
  float a = min(s, U), ds = a / 10.0; vec2 c = vec2(0.0);
  for (int i = 0; i < 10; i++) { float m = (float(i) + 0.5) * ds, th = lift - drop * m * m - crease * smoothstep(0.42, 0.62, m); c += vec2(cos(th), sin(th)) * ds; }
  float th = lift - drop * a * a - crease * smoothstep(0.42, 0.62, a);
  vec2 t = vec2(cos(th), sin(th));
  if (s > U) {
  float left = 1.0 - U, w = (s - U) / max(left, 1e-3), r0 = 0.105 * sqrt(left) * (0.35 + 0.65 * left);
  float g = w * (4.5 + 7.5 * sqrt(left)), r = r0 * (1.0 - 0.86 * w);
  vec2 n = vec2(t.y, -t.x);
  c += n * r0 + r * (t * sin(g) - n * cos(g));
  t = t * cos(g) + n * sin(g);
  }
  p = vec3(c, 0.0) * L; T = vec3(t, 0.0);
}
void form(inout Pt q) {
  float k = aP.z, lead = k < 0.5 ? 1.0 : 0.0;
  float late = lead > 0.5 ? 0.0 : 0.05 * k + 0.05 * rnd(40.0 + k);
  float full = 0.90 + 0.10 * rnd(44.0 + k);                                    // some keep a little curl at the tip for good
  float U = mix(0.22, full, sat(iB.x * (1.0 + late) - late * (1.0 - iB.x))) * ease((age + 0.05 - late) / 0.7);
  U = clamp(U, 0.02, 0.999);
  float L = H * (lead > 0.5 ? 1.16 : 0.66 + 0.40 * rnd(3.0 + k)) * (0.45 + 0.55 * smoothstep(0.1, 0.8, U)) * ease((age + 0.08 - late) / 0.8);
  L *= 1.0 + 0.05 * iA.w * sin(uTime * 6.0 + k);
  float lift = 1.50 - (lead > 0.5 ? 0.08 : 0.16 + 0.42 * rnd(10.0 + k)), drop = 1.25 + 0.85 * rnd(50.0 + k);
  float phi = lead > 0.5 ? (rnd(1.0) < 0.5 ? 0.25 : PI - 0.25) : (k + 0.55 * rnd(60.0 + k)) * 1.0472 + rnd(20.0) * 6.0;
  mat3 R = rotY(-phi);
  crease = (1.0 - lead) * step(0.72, rnd(130.0 + k)) * (0.6 + 0.6 * rnd(140.0 + k));
  // something has been nibbling the meadow's own: a leaflet gone here and there, now and then a whole tip
  float wild = step(1.0, iCol.a), cut = mix(1.0, 0.45 + 0.35 * rnd(150.0 + k), wild * step(0.70, rnd(160.0 + k)));
  vec3 c, T; float s = aP.y;
  if (PART(0)) { float body = mix(0.08, 0.80, U * U); s = s < body ? s / body * U : U + (s - body) / (1.0 - body) * (1.0 - U); }   // most of the stalk's points go where it is rolled
  if (PART(0)) s = min(s, cut);
  frond(s, U, L, lift, drop, c, T);
  vec3 N = vec3(-T.y, T.x, 0.0), B = vec3(0.0, 0.0, 1.0);
  c.z += 0.10 * L * (rnd(70.0 + k) - 0.5) * s * s * 2.0;                       // no frond lies quite in one plane
  float curl = smoothstep(U - 0.02, U + 0.10, s), near = (s - U) * 7.0, fresh = exp(-near * near) * (1.0 - 0.75 * smoothstep(0.80, 1.0, iB.x));
  if (PART(0)) {
  vec3 r = N * position.x + B * position.z;
  q.p = R * (c + N * 0.003 + r * max((0.0042 * (1.0 - 0.75 * s) + 0.0040 * curl * (1.0 - 0.6 * s)) * (0.5 + 0.6 * H), px() * 0.6)); q.n = R * r;
  vM = vec4(0.0, max(curl, fresh), s, 0.25 + 0.75 * sat(s * 4.0)); return;
  }
  float side = position.z, v = position.y, x = position.x;
  float open = 1.0 - smoothstep(U - 0.16, U + 0.02, s);                        // leaflets spread a little behind the unrolling
  float shape = smoothstep(0.05, 0.36, s) * pow(max(1.0 - s, 0.0), 0.72) * 1.42;
  float len = L * (0.175 + 0.065 * rnd(80.0)) * shape * mix(0.20, 1.0, open) * (0.84 + 0.30 * hash1(aP.w * 3.1 + side + k * 7.0));
  float bite = hash1(aP.w * 5.3 + side * 2.0 + k * 11.0 + seed * 31.0);
  len *= step(s, cut) * (1.0 - wild * 0.75 * step(0.93, bite));
  float w = min(L * 0.0148, len * 0.13) * (0.72 + 0.28 * smoothstep(0.0, 0.25, v)) * (1.0 - 0.97 * pow(v, 2.4)) * mix(0.55, 1.0, open);
  float ahead = mix(1.3, 0.30 + 0.75 * s, open);
  vec3 out_ = normalize(B * side + T * (ahead + 0.45 * v * v) - N * (0.10 + 0.34 * v * v - 0.22 * sin(PI * s)));
  vec3 across = normalize(T - out_ * dot(T, out_) + vec3(1e-4));
  vec3 nn = normalize(cross(out_, across)) * side;
  q.p = R * (c + out_ * len * v + across * x * w + nn * abs(x) * w * 0.35);
  q.n = R * normalize(nn * (dot(nn, N) < 0.0 ? -1.0 : 1.0) - across * x * 0.45);
  vM = vec4(2.0, max(fresh, 0.7 * curl), s, 0.30 + 0.70 * sat(s * 2.6 + v * 0.25));
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  vec2 uv = clamp(vUv, 0.0, 1.0); float my = clamp(vM.y, 0.0, 3.0), mz = sat(vM.z);
  float s = mz, live = 0.25 + vLit.x;
  float own = step(vLit.y, 0.8);                                     // 1 for the meadow's own
  float run = (s - fract(uTime * 0.16 + vCol.r * 3.0) * 1.5) * 6.0, pulse = exp(-run * run) * (0.35 + 0.9 * uBeat);   // light climbing the frond
  if (vM.x < 0.5) {
  alb = mix(vec3(0.03, 0.045, 0.03), vCol * 0.35, 0.45); gloss = 0.5; thin = 0.2;
  float f = abs(dot(n, v)); f *= f;
  emit = vCol * mix(0.30 + 1.9 * f, 0.28, own) * (1.0 + 1.2 * pulse) * live * smoothstep(-0.1, 0.35, s) + vCol * my * (0.15 + 1.1 * f) * (1.0 + 0.8 * uBeat); return;
  }
  // the outline, cut into lobes that lean towards the tip; too small to see, they smooth out
  float x = abs(uv.x * 2.0 - 1.0), t = uv.y;
  float ph = t * 9.0 - x * 0.85, seen = 1.0 - smoothstep(0.14, 0.42, fwidth(ph));
  float l = abs(fract(ph) - 0.5) * 2.0, lobe = sqrt(max(1.0 - l * l, 0.0));
  float rim = mix(0.80, mix(0.20, 1.0, lobe), seen);
  if (x > rim) discard;
  float rib = smoothstep(0.17 - 0.09 * t, 0.0, x), lit = exp(-5.0 * x * x) * (1.0 - t), vein = smoothstep(0.30, 0.0, l) * seen * smoothstep(1.0, 0.2, x);
  // moonlight is blue: lean the other way, and towards grey, or a lilac frond comes out violet
  vec3 skin = mix(vCol, vec3(dot(vCol, vec3(0.30, 0.55, 0.15))), 0.22) * vec3(1.40, 1.08, 0.80);
  vec3 deep = mix(vec3(0.004, 0.020, 0.012), skin * 0.10, 0.5), young = mix(skin, vec3(0.08, 0.20, 0.10), 0.15) * 0.52;
  alb = mix(deep, young, sat(0.05 + 0.55 * t * t + 0.55 * s * s)) * (0.55 + 0.45 * smoothstep(0.0, 0.35, x)) * (1.0 - 0.45 * smoothstep(rim - 0.35, rim, x) * seen);
  float along = 0.30 + 1.15 * smoothstep(0.05, 0.95, s) * (0.65 + 0.35 * t);                 // dark in the crown, light at the tips
  alb = mix(mix(alb, vec3(0.006, 0.026, 0.015), 0.55 * (1.0 - s)), alb, sat(s * 1.4)) * along;
  alb = mix(mix(alb, green(0.35 + 0.4 * t), 0.85) * 0.45, alb, own);
  if (back) alb *= 0.7;
  n = normalize(n + v * 0.7);                                                 // softens the moon's rim, so the colour stays
  thin = 0.95; gloss = 0.02;
  emit = mix(vCol, vec3(1.0), 0.12) * (0.006 + 0.42 * rib * rib * (1.0 - 0.75 * t) + 0.13 * vein * (0.4 + t) + 0.24 * t * t * t * t + 0.20 * s * s * s + 0.22 * pulse * (0.15 + rib)) * live * along;
  float tip = smoothstep(0.38, 1.0, t);
  emit += (1.0 - own) * vCol * (0.95 * rib * (1.0 - 0.75 * t) + 0.42 * lit + 0.16 * vein + 1.35 * tip * tip * (1.0 - 0.45 * x) + 0.02) * live * (0.35 + 0.65 * smoothstep(0.05, 0.5, s)) * (0.85 + 0.5 * uBeat);
  emit += vCol * my * (0.16 + 0.35 * rib + 0.45 * uBeat * rib);
  emit /= 1.0 + 0.28 * max(emit.r, max(emit.g, emit.b));                      // at its brightest it keeps its colour
}`,
};

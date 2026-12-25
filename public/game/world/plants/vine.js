// Vines: two thin green stems wound round each other climb the air while a pad is held, and nod over at the top. Behind
// the lit tip heart-shaped leaves unfold, curling threads feel for a hold, and furled buds unwind into glowing trumpets.
// All the player's colour is in the flowers.
// Let go, and the rest open, the largest always at the tip, so even a short touch leaves a flower. Where it has been is written to a small texture, one row for each vine.
import { Shape, LEAFY } from './kit.js';
import { VINE_POINTS } from '../limits.js';

const LEAVES = 20, FLOWERS = 13, THREADS = 6;
const FIRST = 4, APART = 4.2;          // where on the vine the flowers sit, in points along it: close enough that a short vine has a few

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 78, 0);
    s.tube(3, 66, 0, 1);                 // the thinner one, wound round it
    for (let k = 0; k < LEAVES; k++) s.blade(4, 7, 1, (k * 3.1 + 2.6) / 80, k, 0);
    for (let k = 0; k < FLOWERS; k++) { s.sheet(20, 6, (u, v) => [0, 0, 0, 2, (k * APART + FIRST) / 80, k, 0, u, v]); s.tube(3, 3, 3, k); }
    s.sheet(20, 8, (u, v) => [0, 0, 0, 2, 1, FLOWERS, 1, u, v]);     // the one at the tip
    for (let k = 0; k < THREADS; k++) s.tube(3, 14, 5, k);
    s.ball(7, 5, 4, 0, 0, 0);
    return s;
  },
  sway: 0.5,
  vert: /* glsl */`
uniform sampler2D uPaths;
out float vHeld;     // 1 while the pad is held
vec3 path(float i) {
  i = clamp(i, 0.0, iB.x);
  float a = floor(i + 0.5), f = i - a;                            // a soft curve through the points, so a sharp turn of the finger still bends
  int row = int(iB.w);
  vec3 p = texelFetch(uPaths, ivec2(int(max(a - 1.0, 0.0)), row), 0).xyz * 0.5 * (0.5 - f) * (0.5 - f)
    + texelFetch(uPaths, ivec2(int(a), row), 0).xyz * (0.75 - f * f)
    + texelFetch(uPaths, ivec2(int(min(a + 1.0, ${VINE_POINTS - 1}.0)), row), 0).xyz * 0.5 * (0.5 + f) * (0.5 + f);
  float s = i * 0.27 + seed * 20.0, r = 0.050 * smoothstep(0.0, 14.0, i) * smoothstep(0.0, 9.0, iB.x - i);
  // the young end is too soft to stand: it leans out and nods, and straightens as the vine climbs on past it
  float long_ = clamp(iB.x * 0.8, 1.0, 20.0), b = max(1.0 - (iB.x - i) / long_, 0.0), k = long_ / 20.0;
  vec3 aside = rotY(-iPos.w) * vec3(rnd(90.0) < 0.5 ? -1.0 : 1.0, 0.0, 0.35);
  return p + vec3(cos(s) * r, 0.0, sin(s) * r * 1.5) + (aside * 0.30 * b * b - vec3(0.0, 0.27 * b * b * b, 0.0)) * k;
}
// A trumpet on its back: a long slim tube flaring to a wide five-pleated mouth. Shut, it is furled like an umbrella.
vec3 trumpet(float a, float v, float open) {
  float l = cos(a * 5.0) * 0.5 + 0.5, f = smoothstep(0.30, 1.0, v);
  float r = 0.060 + 0.15 * v * v + f * f * (0.52 + 0.15 * pow(max(l, 0.0), 0.6)) * open + (1.0 - open) * 0.05 * sin(v * PI) * (0.4 + l);
  r *= 1.0 - (1.0 - open) * 0.85 * smoothstep(0.5, 1.0, v);
  r *= step(0.01, v);                                             // closed at the foot
  float y = v * 1.40 - open * f * f * f * f * 0.26 * (0.4 + l);
  float w = a + (1.0 - open) * v * 4.0 + 0.25 * v;
  return vec3(cos(w) * r, y, sin(w) * r);
}
void form(inout Pt q) {
  float i = PART(0) ? aP.y * iB.x : aP.y * 80.0;
  if (PART(5) || PART(3)) i = PART(5) ? aP.z * 10.0 + 5.0 : aP.z * ${APART.toFixed(1)} + ${FIRST.toFixed(1)};
  bool last = PART(2) && aP.w > 0.5;
  if (PART(4) || last) i = iB.x;
  vHeld = iB.y;
  float there = smoothstep(0.0, 5.0, iB.x - i);
  vec3 c = path(i), T = nz(path(i + 0.6) - path(i - 0.6) + vec3(0.0, 1e-4, 0.0));
  mat3 M = stand(T);
  float tip = exp(-max(iB.x - i, 0.0) * 0.10);
  if (PART(0)) {
  float two = aP.z, r = (0.0012 + 0.0056 * sat((iB.x - i) / 40.0) * (1.0 + 0.12 * sin(i * 1.795))) * mix(1.0, 0.62, two);       // swollen at the nodes, thinning to a thread
  float round_ = i * 0.62 + seed * 9.0, apart = two * (0.013 + 0.006 * sin(i * 0.37 + seed * 5.0)) * smoothstep(0.0, 10.0, iB.x - i);
  q.n = M * vec3(position.x, 0.0, position.z); q.p = c + M * vec3(cos(round_), 0.0, sin(round_)) * apart + q.n * max(r, 0.62 * px());
  vM = vec4(0.0, tip * iB.y, 0.2, 0.35 + 0.65 * sat(i / 8.0)); return;
  }
  if (PART(4)) {      // the growing point: a small furled bud with the light in it
  q.p = c + T * 0.014 + M * (position * vec3(max(0.0075, 1.3 * px()), max(0.021, 2.4 * px()), max(0.0075, 1.3 * px())) * vec3(1.0 - 0.35 * position.y, 1.0, 1.0 - 0.35 * position.y)) * iB.y * (1.0 + 0.25 * uPulse);
  q.n = M * position; vM = vec4(4.0, iB.y, 0.0, 1.0); return;
  }
  if (!last && iB.x < i + 0.5) { q.p = c; vM = vec4(0.0); return; }
  float g = pop(there), a = aP.z * 2.4 + seed * 7.0;
  vec3 us = rotY(-iPos.w) * vec3(0.0, 0.0, 1.0);
  if (PART(5)) {      // a thread that shoots out straight, then winds itself up
  float t = position.y + aUv.y, wind = ease(there) * 8.5, L = (0.10 + 0.05 * rnd(70.0 + aP.z)) * ease(there);
  a += 1.3;
  vec3 o_ = vec3(cos(a), 0.0, sin(a)), up = vec3(0.0, 1.0, 0.0);
  float s = max(t - 0.35, 0.0) / 0.65, th = s * s * wind, r = 0.020 * (1.0 - 0.65 * s) * step(0.001, s);
  vec3 b = o_ * (min(t, 0.35) * 2.0 * L + s * 0.030) + up * (L * 0.9 * t * (1.0 - 0.45 * t)) + (up * (cos(th) - 1.0) - o_ * -sin(th)) * r;
  q.n = nz(o_ * position.x + vec3(-o_.z, 0.0, o_.x) * position.z);
  q.p = c + b + q.n * max(0.0015 * (1.0 - 0.5 * t), 0.5 * px()); vM = vec4(5.0, 0.0, 0.0, 1.0); return;
  }
  if (PART(1)) {      // heart-shaped, on a short stalk: folded shut at first, then it opens and droops
  float s = max((position.y * 7.0 - 1.0) / 6.0, 0.0), x = position.x, L = (0.070 + 0.044 * rnd(5.0 + aP.z)) * g * mix(1.0, 0.50, tip);
  vec3 o_ = nz(vec3(cos(a), 0.0, sin(a)) - us * (0.55 + 0.6 * sat(dot(vec3(cos(a), 0.0, sin(a)), us)))), sd = vec3(-o_.z, 0.0, o_.x), up = vec3(0.0, 1.0, 0.0);
  float w = L * 0.60 * pow(max(sin(PI * min(pow(s, 0.58), 0.999)), 0.0), 0.62) + 0.0016 * g;
  float along = s - 0.52 * x * x * (1.0 - s) * (1.0 - s) * smoothstep(0.0, 0.10, s), fold_ = mix(1.5, 0.15, there), bowl = 0.75 * there;
  float down = 0.25 + 1.0 * s;
  q.p = c + (o_ * 0.55 + up * 0.55) * L * min(position.y * 7.0, 1.0) + (o_ * along * (1.0 - 0.15 * down) - up * (0.30 * s + 0.62 * s * s)) * L + sd * x * w * cos(fold_) + (up + o_ * 0.4) * w * (abs(x) * sin(fold_) + x * x * bowl);       // cupped, as if to hold water
  q.n = nz(up * 0.85 + o_ * (0.25 + 0.8 * s) - sd * (sign(x) * sin(fold_) * smoothstep(0.0, 0.4, abs(x)) + 1.5 * x * bowl));
  vM = vec4(1.0, 0.0, 0.9, 1.0); return;
  }
  // blossom: each opens as the tip climbs on past it; let go, and any still shut open too, with the tip's own the largest
  float open = last ? pop(iB.z * 1.35) : max(pop((iB.x - i - 3.0) / 7.0), pop(iB.z * 1.35 - 0.12 - aP.z * 0.07) * g);
  float bud = last ? sat(iB.z * 6.0) : g * 0.5 * smoothstep(0.0, 8.0, iB.x - i) + 0.5 * sat(open);
  float size = (last ? 0.125 + 0.020 * rnd(39.0) : 0.086 + 0.036 * rnd(40.0 + aP.z)) * bud;
  // they turn to us, first to one side and then the other, so we look down some throats and along other tubes
  float side = mod(aP.z, 2.0) * 2.0 - 1.0;
  vec3 look = rotY(-iPos.w) * nz(last ? vec3(0.25 * (rnd(41.0) - 0.5), 0.10, 1.0) : vec3(side * (0.45 + 0.75 * rnd(41.0 + aP.z)), 0.05 + 0.40 * rnd(60.0 + aP.z), 1.0));
  mat3 R = stand(look);
  float stalk_ = last ? 0.0 : (0.030 + 0.030 * rnd(80.0 + aP.z)) * bud;
  vec3 out_ = rotY(-iPos.w) * vec3(side, 0.35, 0.25), foot = c + out_ * stalk_;
  if (PART(3)) { float t = aUv.y; q.n = R * vec3(position.x, 0.0, position.z); q.p = mix(c, foot, t) - look * 0.35 * stalk_ * t * (1.0 - t) + look * size * 0.10 * t * t + q.n * max(mix(0.0014, 0.095 * size, t * t * t), 0.45 * px()) * step(0.01, bud); vM = vec4(5.0, 0.0, 0.2, 1.0); return; }
  open = sat(open) + max(open - 1.0, 0.0);
  float an = aUv.x * 2.0 * PI, v = aUv.y, dv = v > 0.9 ? -0.03 : 0.03;
  vec3 P = trumpet(an, v, open);
  vec3 N = nz(cross(trumpet(an, v + dv, open) * sign(dv) - P * sign(dv), trumpet(an + 0.06, v, open) - trumpet(an - 0.06, v, open)));
  if (v < 0.01) N = vec3(0.0, -1.0, 0.0);
  q.p = foot + R * P * size; q.n = R * N; // it flares as it opens, and settles as the tip climbs on, or in a few seconds once the vine is as long as it gets
  float fresh = last ? 0.0 : iB.y * sat(open) * exp(-max(iB.x - i - 6.0, 0.0) * 0.09 - max(age - 4.0, 0.0) * 0.6);
  vM = vec4(2.0, 0.25 + 0.75 * sat(open), fresh, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
in float vHeld;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  vec3 deep = shadeOf(vCol);
  float beat = (0.75 + 0.7 * uBeat) * mix(1.0, 0.68 / max(vLit.x, 0.2), vHeld);      // a held note never dims, however long it is held
  if (vM.x < 0.5) { alb = green(0.55); gloss = 0.12; emit = deep * vM.y * vM.y * 0.35 * beat; return; }       // only the growing tip takes a little light
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); alb *= 0.85; gloss = 0.14; return; }
  if (vM.x > 4.5) { alb = green(0.8); gloss = 0.1; return; }
  if (vM.x > 3.5) { float f = sat(dot(n, v)); alb = deep * 0.2; emit = vCol * (0.35 + 3.4 * f * f * f) * beat * vM.y; return; }
  // the trumpet: a hot throat deep in the tube, a dusky ring where it opens, and five bright pleats running out over the face
  float u = vUv.x * 5.0, t = vUv.y, soft = fwidth(vUv.x) * 5.0, face_ = abs(dot(n, v));
  float d = abs(fract(u + 0.5) - 0.5), pleat = smoothstep(0.10 + 0.05 * t + soft, 0.01, d);
  float veins = smoothstep(0.65, 1.0, cos((d * 6.0 - t * 1.6) * 2.0 * PI)) * sat(1.3 - soft * 8.0);
  float limb = smoothstep(0.35, 0.95, t), throat = exp(-t * t * 7.0), halo = exp(-max(t - 0.30, 0.0) * 5.5);
  alb = deep * mix(0.10, 0.26, limb) * (1.0 - 0.25 * veins);
  float fresh = sat(vM.z);
  thin = 0.4; gloss = 0.20;
  if (!gl_FrontFacing) emit = mix(deep, vCol, 0.35 + 0.65 * halo) * (0.13 + 0.12 * limb + 1.5 * halo * (0.35 + 0.65 * pleat) + 0.75 * pleat * (1.0 - 0.8 * limb)) * (1.0 - 0.35 * veins * limb)
    + mix(vCol, vec3(1.0, 0.88, 0.62), 0.55 * throat) * 5.0 * throat;
  else emit = mix(deep, vCol, 0.5) * (0.10 + 1.5 * exp(-sq((t - 0.42) * 4.0)) * (0.25 + 0.75 * face_ * face_) + 0.18 * limb) * (1.0 - 0.35 * veins) * smoothstep(0.03, 0.14, t);
  float own = step(vLit.y, 0.8);                                     // the meadow's own are paler and dimmer, so they need more
  alb *= 1.0 + 1.3 * own;
  emit = (1.0 + 0.9 * own) * (emit + vCol * 0.30 * smoothstep(0.90, 1.0, t)) * beat * vM.y * (1.0 + 2.2 * fresh);
  emit /= 1.0 + 0.24 * max(emit.r, max(emit.g, emit.b));               // at its brightest it keeps its colour
}`,
};

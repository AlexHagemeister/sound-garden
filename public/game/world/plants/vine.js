// Vines: two thin green stems wound round each other climb the air while a pad is held, and nod over at the top. Behind
// the lit tip heart-shaped leaves unfold, curling threads feel for a hold, and furled buds unwind into glowing trumpets.
// The light is the flowers': deep funnels, bright down the throat, turned every way. A little of it runs through the stem and leaves.
// The tip carries an open one from the first moment, so a player sees at once where their finger is. Let go, and the rest open but for the youngest. Where it has been is written to a small texture, one row for each vine.
import { Shape, LEAFY, TALL } from './kit.js';
import { VINE_POINTS } from '../limits.js';

const LEAVES = 20, FLOWERS = 13, THREADS = 5, LEAF = 10;      // LEAF: rows in a leaf, the first of them its stalk
const FIRST = 6, APART = 4.4;          // where on the vine the flowers sit, give or take, in points along it: close enough that a short vine has a few

export const RISE = TALL * 1.15;         // world height of a vine that climbs the whole picture

export default {
  shape() {
    const s = new Shape();
    // a trumpet in three pieces that overlap, each with only as many sides as it needs: a slim tube, a funnel, and a wide thin mouth
    const piece = (n, rows, t, k, last) => s.sheet(n, rows.length - 1, (u, v) => [0, 0, 0, 2, t, k, last, u, rows[Math.round(v * (rows.length - 1))]]);
    const trumpet = (t, k, last) => { piece(10, [0, 0.16, 0.36], t, k, last); piece(20, [0.28, 0.48, 0.66], t, k, last); piece(45, [0.64, 0.80, 0.93, 1], t, k, last); };
    s.tube(5, 62, 0);
    s.tube(3, 44, 0, 1);                 // the thinner one, wound round it
    for (let k = 0; k < LEAVES; k++) s.blade(4, LEAF, 1, (k * 3.1 + 2.6) / 80, k, 0);
    for (let k = 0; k < FLOWERS; k++) { trumpet(0, k, 0); s.tube(3, 3, 3, k); }
    trumpet(1, FLOWERS, 1);              // the one at the tip
    for (let k = 0; k < THREADS; k++) s.tube(3, 24, 5, k);
    s.ball(7, 5, 4, 0, 0, 0);
    return s;
  },
  top: p => p.pts[p.pts.length - 1][1] * RISE,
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
// A trumpet on its back: a slim tube that widens to a deep funnel and turns over at the lip. Five folds run out along it and
// stand proud at the edge, which is ruffled, each flower's in its own way. Shut, it is furled like an umbrella.
float ruffle;
vec3 trumpet(float a, float v, float open) {
  float l = cos(a * 5.0) * 0.5 + 0.5, v2 = v * v, v3 = v2 * v, edge_ = v3 * v3;
  float shut = (0.060 + 0.11 * sin(v * PI) * (0.6 + 0.4 * l)) * (1.0 - 0.90 * smoothstep(0.45, 1.0, v));
  float wide = 0.055 + 0.07 * v + 0.62 * pow(v, 2.7) * (1.0 + v3 * (0.05 * (l - 0.5) + 0.05 * sin(a * 2.0 + ruffle) + 0.03 * sin(a * 7.0 + ruffle * 2.3)));
  float r = mix(shut, wide, open) * step(0.01, v);                // closed at the foot
  float wave = 0.050 * sin(a * 3.0 + ruffle * 1.7) + 0.055 * sin(a * 7.0 - ruffle) + 0.090 * (l - 0.5);
  float y = 1.45 * v * (1.0 - 0.10 * v3 * open) + open * (wave * edge_ - 0.15 * edge_ * v3);
  float w = a + (1.0 - open) * v * 4.0 + 0.25 * v;
  return vec3(cos(w) * r, y, sin(w) * r);
}
// A thread: it reaches out and up, then winds itself into a loose spring that draws in towards its end.
vec3 thread(float t, float L, float wind, vec3 out_, vec3 side_) {
  float s = smoothstep(0.22, 0.60, t), th = wind * max(t - 0.22, 0.0) / 0.78, r = 0.019 * s * (1.0 - 0.62 * t) * min(wind, 1.0);
  vec3 axis = nz(out_ * 0.85 + vec3(0.0, 0.35, 0.0));
  return (out_ * t + vec3(0.0, 1.1 * t - 0.75 * t * t, 0.0)) * L * (1.0 - 0.30 * s * t) + (cross(axis, side_) * cos(th) + side_ * sin(th)) * r;
}
void form(inout Pt q) {
  float i = PART(0) ? aP.y * iB.x : aP.y * 80.0;
  bool last = PART(2) && aP.w > 0.5;
  if (PART(5)) i = aP.z * 10.0 + 5.0;
  if (PART(3) || PART(2)) i = aP.z * ${APART.toFixed(1)} + ${FIRST.toFixed(1)} + 2.2 * (rnd(160.0 + aP.z) - 0.5);
  if (PART(4) || last) i = iB.x;
  vHeld = iB.y;
  float there = smoothstep(0.0, 5.0, iB.x - i);
  vec3 c = path(i), T = nz(path(i + 0.6) - path(i - 0.6) + vec3(0.0, 1e-4, 0.0));
  mat3 M = stand(T);
  float tip = exp(-max(iB.x - i, 0.0) * 0.10);
  if (PART(0)) {
  float two = aP.z, r = (0.0020 + 0.0072 * sat((iB.x - i) / 40.0) * (1.0 + 0.12 * sin(i * 1.795))) * mix(1.0, 0.62, two);       // swollen at the nodes, thinning to a thread
  float round_ = i * 0.62 + seed * 9.0, apart = two * (0.013 + 0.006 * sin(i * 0.37 + seed * 5.0)) * smoothstep(0.0, 10.0, iB.x - i);
  q.n = M * vec3(position.x, 0.0, position.z); q.p = c + M * vec3(cos(round_), 0.0, sin(round_)) * apart + q.n * max(r, 0.85 * px());
  vM = vec4(0.0, 1.0, tip * iB.y, 0.35 + 0.65 * sat(i / 8.0)); return;
  }
  if (PART(4)) {      // the growing point: a small furled bud with the light in it
  q.p = c + T * 0.014 + M * (position * vec3(max(0.0075, 1.3 * px()), max(0.021, 2.4 * px()), max(0.0075, 1.3 * px())) * vec3(1.0 - 0.35 * position.y, 1.0, 1.0 - 0.35 * position.y)) * iB.y * (1.0 + 0.25 * uPulse);
  q.n = M * position; vM = vec4(4.0, iB.y, 0.0, 1.0); return;
  }
  if (!last && iB.x < i + 0.5) { q.p = c; vM = vec4(0.0); return; }
  float g = pop(there), a = aP.z * 2.4 + seed * 7.0;
  vec3 us = rotY(-iPos.w) * vec3(0.0, 0.0, 1.0);
  if (PART(5)) {      // a thread that shoots out straight, then winds itself up
  float t = pow(aUv.y, 0.85), grown = ease(there), L = (0.12 + 0.06 * rnd(70.0 + aP.z)) * grown, wind = grown * (12.0 + 5.0 * rnd(75.0 + aP.z));
  a += 1.3;
  vec3 o_ = vec3(cos(a), 0.0, sin(a)), sd = vec3(-o_.z, 0.0, o_.x), b = thread(t, L, wind, o_, sd);
  vec3 along = nz(thread(t + 0.01, L, wind, o_, sd) - b), x_ = nz(cross(along, nz(o_ + vec3(0.0, 0.4, 0.0)) + 0.01 * sd));
  q.n = x_ * position.x + cross(x_, along) * position.z;
  q.p = c + b + q.n * max(0.0020 * (1.0 - 0.60 * t), 0.5 * px()); vM = vec4(5.0, 0.4 + 0.6 * t, 0.0, 1.0); return;
  }
  if (PART(1)) {      // heart-shaped, hung from a short stalk with its face to the light: folded shut at first, then it opens and droops
  float s = max((position.y * ${LEAF}.0 - 1.0) / ${LEAF - 1}.0, 0.0), x = position.x, ax = abs(x), L = (0.088 + 0.050 * rnd(5.0 + aP.z)) * g * mix(1.0, 0.45, tip);
  vec3 o_ = vec3(cos(a), 0.0, sin(a)), up = vec3(0.0, 1.0, 0.0);
  o_ = nz(o_ - us * (0.35 + sat(dot(o_, us))));
  vec3 F = nz(us * (0.35 + 0.8 * rnd(100.0 + aP.z)) + up * (0.35 + 0.6 * rnd(120.0 + aP.z)) + o_ * 0.55), M_ = nz(o_ * (0.5 + 0.7 * rnd(110.0 + aP.z)) - up * 0.8);
  M_ = nz(M_ - F * dot(M_, F)); vec3 sd = cross(M_, F);
  // the outline: half of it goes round the lobe behind the stalk, the rest comes forward to a drawn-out point
  float r_ = PI * min(s * 2.0, 1.0), on = max(s * 2.0 - 1.0, 0.0);
  vec2 edge_ = s < 0.5 ? vec2(0.25 - 0.24 * cos(r_), -0.02 - 0.23 * sin(r_)) : vec2(0.49 * (1.0 - on * on) * (1.0 - 0.45 * on * on), -0.02 + 1.02 * on);
  float w = L * edge_.x + 0.0014 * g, along = mix(s * (0.5 + 0.5 * s), edge_.y, ax);
  float fold_ = mix(1.45, 0.42, there), arch = 0.42 * there, droop = 0.20 + 0.35 * rnd(130.0 + aP.z);
  float ripple = 0.10 * sin(s * 17.0 + sign(x) * 1.3 + aP.z) * ax * ax * there;
  vec3 stalk = (o_ * 0.6 + up * 0.55 - us * 0.12) * L * min(position.y * ${LEAF}.0, 1.0);
  q.p = c + stalk + (M_ * along * (1.0 - 0.10 * along * along) - F * droop * along * along) * L + sd * x * w * cos(fold_) + F * w * (ax * sin(fold_) - ax * ax * arch + ripple);
  q.n = nz(F + M_ * 2.0 * droop * along - sd * sign(x) * smoothstep(0.0, 0.25, ax) * (tan(min(fold_, 1.2)) - 2.0 * arch * ax));
  vM = vec4(1.0, g, 0.5, 0.55 + 0.45 * ax); return;
  }
  // blossom: each opens as the tip climbs on past it; let go, and any still shut open too, with the tip's own the largest
  // (the few nearest the tip stay furled, fewer on a short vine)
  float young = clamp(iB.x * 0.32, 3.0, 14.0);
  float open = last ? max(pop(iB.z * 1.35), 0.88 * (iB.z > 0.0 ? iB.y : pop((age - 0.12) / 0.55))) : max(pop((iB.x - i - 3.0) / 7.0), pop(iB.z * 1.35 - 0.12 - aP.z * 0.07) * g) * mix(0.14, 1.0, smoothstep(0.5 * young, young, iB.x - i));
  float bud = last ? max(sat(iB.z * 6.0), iB.z > 0.0 ? 1.0 : sat(age * 6.0)) : g * 0.5 * smoothstep(0.0, 8.0, iB.x - i) + 0.5 * sat(open);
  // three sizes of them, and they turn away from us by more or less, to one side and then the other: we look down some throats and along other tubes
  float kind = mod(aP.z + floor(rnd(91.0) * 3.0), 3.0), size = (last ? 0.180 : kind < 0.5 ? 0.190 : kind < 1.5 ? 0.130 : 0.094) * (0.92 + 0.16 * rnd(40.0 + aP.z)) * bud;
  float side = mod(aP.z, 2.0) * 2.0 - 1.0;
  size = mix(max(size, 0.130 * bud), size, sat(open));               // even the smallest starts as a bud that can be seen
  float off = last ? 0.45 : 0.36 + 0.86 * rnd(41.0 + aP.z), way = 1.1 * rnd(60.0 + aP.z) - 0.35;
  if (last) side = rnd(90.0) < 0.5 ? -1.0 : 1.0;
  vec3 look = rotY(-iPos.w) * vec3(side * cos(way) * sin(off), sin(way) * sin(off), cos(off));
  mat3 R = stand(look);
  float stalk_ = last ? 0.0 : (0.030 + 0.030 * rnd(80.0 + aP.z) + 0.030 * (1.0 - sat(open))) * bud;
  vec3 out_ = rotY(-iPos.w) * vec3(side, 0.35, 0.25), foot = c + out_ * stalk_ + vec3(0.0, max(0.48 - c.y, 0.0), 0.0) * 0.9 * bud * (last ? 0.0 : 1.0);      // the lowest reach up out of the grass
  if (PART(3)) { float t = aUv.y; q.n = R * vec3(position.x, 0.0, position.z); q.p = mix(c, foot, t) + out_ * 0.10 * t * (1.0 - t) * min(length(foot - c) * 5.0, 1.0) + look * size * 0.03 * t * t + q.n * max(mix(0.0014, 0.062 * size, t * t * t), 0.45 * px()) * step(0.01, bud); vM = vec4(5.0, 0.6, 0.2, 1.0); return; }
  ruffle = rnd(140.0 + aP.z) * 6.3;
  open = sat(open) + max(open - 1.0, 0.0);
  float an = aUv.x * 2.0 * PI, v = aUv.y, dv = v > 0.9 ? -0.03 : 0.03;
  vec3 P = trumpet(an, v, open);
  vec3 N = nz(cross(trumpet(an, v + dv, open) * sign(dv) - P * sign(dv), trumpet(an + 0.06, v, open) - trumpet(an - 0.06, v, open)));
  if (v < 0.01) N = vec3(0.0, -1.0, 0.0);
  q.p = foot + R * P * size; q.n = R * N; // it flares as it opens, and settles as the tip climbs on, or in a few seconds once the vine is as long as it gets
  float fresh = last ? iB.y * 0.6 : iB.y * sat(open) * exp(-max(iB.x - i - 6.0, 0.0) * 0.09 - max(age - 4.0, 0.0) * 0.6);
  vM = vec4(2.0, (0.45 + 0.55 * sat(open)) * (0.82 + 0.36 * rnd(150.0 + aP.z)), fresh, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
in float vHeld;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  vec3 deep = shadeOf(vCol);
  float beat = (0.75 + 0.7 * uBeat) * mix(1.0, 1.05 / max(vLit.x, 0.2), vHeld);      // a held note never dims, however long it is held
  if (vM.x < 0.5) { alb = green(0.65); gloss = 0.05; emit = mix(green(1.0) * 2.0, deep, 0.92) * (0.50 + 0.50 * vM.z * vM.z) * (0.4 + 0.6 * sat(dot(n, v))) * beat * vM.y; n = normalize(n + v * 0.4); return; }       // brightest at the growing tip
  if (vM.x < 1.5) {
  // the leaf: a pale rib and veins that sweep forward from it, the skin a little swollen between them; dull and dark beneath
  float x = abs(vUv.x * 2.0 - 1.0), s = sat((vUv.y * ${LEAF}.0 - 1.0) / ${LEAF - 1}.0), ph = s * 6.0 - x * 0.7, l = abs(fract(ph) - 0.5) * 2.0;
  float seen = 1.0 - smoothstep(0.15, 0.5, fwidth(ph)), rib = smoothstep(0.07, 0.0, x) * (1.0 - 0.5 * s), vein = smoothstep(0.80, 1.0, l) * smoothstep(1.0, 0.5, x) * seen;
  float skin = texture(uNoise, vec2(vUv.x * 0.9, s) + vCol.rg).g;
  alb = green(0.40 + 0.45 * s) * (0.80 + 0.55 * skin) * (1.0 + 1.1 * rib + 0.55 * vein - 0.25 * l * l * seen) * (1.0 - 0.25 * smoothstep(0.85, 1.0, x));
  thin = 0.85; gloss = 0.08;
  emit = mix(green(1.0) * 2.0, deep, 0.8) * (0.07 + 0.22 * max(rib, 0.6 * vein)) * (back ? 0.6 : 1.0) * beat * vM.y;      // the flowers' light in its veins
  if (back) { alb *= 0.55; thin = 0.20; gloss = 0.0; }
  n = normalize(n + v * (back ? 1.2 : 0.7));                             // seen edge on, the moon's rim would whiten the whole leaf
  return;
  }
  if (vM.x > 4.5) { alb = green(0.9) * 1.3; emit = mix(green(1.0) * 2.0, deep, 0.3) * 0.5 * vM.y; gloss = 0.1; return; }       // threads are young growth, pale enough to see
  if (vM.x > 3.5) { float f = sat(dot(n, v)); alb = deep * 0.2; emit = vCol * (0.35 + 3.4 * f * f * f) * beat * vM.y; return; }
  // the trumpet: light wells up from the tube, the walls darken as they widen, with five pale folds, and the thin edge catches it again
  float u = vUv.x * 5.0, t = vUv.y, soft = fwidth(vUv.x) * 5.0, face_ = abs(dot(n, v));
  float d = abs(fract(u + 0.5) - 0.5), far_ = smoothstep(0.34, 1.0, t), reach_ = mix(0.25, 0.004, sqrt(far_));
  float star = smoothstep(reach_ + 0.045 + soft, reach_ * 0.35, d) * (1.0 - 0.75 * sq(far_)), rib = smoothstep(0.022 + soft, 0.0, d);
  float veins = smoothstep(0.55, 1.0, cos((d * 9.0 - t * 1.4) * 2.0 * PI)) * sat(1.2 - soft * 9.0) * smoothstep(0.45, 0.75, t);
  float grain = texture(uNoise, vec2(vUv.x * 7.0, t * 0.45) + vCol.gb).g;
  float limb = smoothstep(0.50, 0.80, t), throat = exp(-sq(t / 0.38)), far = smoothstep(0.70, 1.0, t);
  vec3 rich = mix(deep, vCol * vCol / max(vCol.r, max(vCol.g, vCol.b)), 0.55);       // thin petals pass only their own colour, so it deepens
  alb = rich * mix(0.04, 0.19, limb) * (0.75 + 0.5 * grain) * (1.0 - 0.25 * veins);
  alb = mix(green(0.7), alb, smoothstep(0.02, 0.10, t));
  float fresh = sat(vM.z);
  thin = 0.75; gloss = 0.14;
  if (!gl_FrontFacing) {
  float skin = (0.10 + 0.24 * far) * (0.55 + 0.90 * grain) * (1.0 - 0.30 * veins) * (0.45 + 0.55 * face_);
  vec3 pale = mix(vCol, vec3(dot(vCol, vec3(0.3, 0.5, 0.2)) * 1.5), 0.30);                    // the same light, whiter and hotter, as the walls near the throat
  emit = mix(pale * 3.0, rich * 1.2, smoothstep(0.45, 0.95, t)) * skin + vCol * (star * 0.34 + 0.34 * rib * limb) + mix(vCol, vec3(1.0, 0.92, 0.72), 0.55 * throat * throat) * 6.0 * throat;
  } else {
  // from outside, the tube is a small lantern and the folds are drawn in shadow
  float lamp = exp(-sq((t - 0.40) * 4.2));
  emit = mix(rich, vCol, 0.5 + 0.5 * lamp) * 1.25 * (0.06 + 1.7 * lamp * (0.20 + 0.80 * face_ * face_) + 0.42 * limb * (0.4 + 0.6 * face_)) * (0.65 + 0.7 * grain) * (1.0 - 0.30 * veins) * (1.0 - 0.45 * star * limb) * smoothstep(0.03, 0.16, t);
  }
  float own = step(vLit.y, 0.8);                                     // the meadow's own are paler and dimmer, so they need more
  alb *= 1.0 + 1.3 * own;
  float live = beat * vM.y, calm = live / (0.72 + 0.30 * live);       // as it opens the throat blazes, and the walls keep their colour
  emit = (2.30 - 0.05 * own) * (emit + vCol * 0.90 * smoothstep(0.978, 1.0, t)) * mix(calm, live, throat) * (1.0 + 2.2 * fresh * (0.35 + 0.65 * throat));
  emit /= 1.0 + 0.20 * max(emit.r, max(emit.g, emit.b));               // at its brightest it keeps its colour
}`,
};

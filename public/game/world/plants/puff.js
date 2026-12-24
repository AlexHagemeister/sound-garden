// Puffballs: dandelion clocks. A bud rises, then every seed opens its parachute, from the top down.
// Some have lost a side to the wind, and now and then one of those lets a seed drift off.
import { Shape, LEAFY } from './kit.js';

// Threads: strips that always face the eye and never get thinner than about a pixel (used by the tufts too).
export const THREAD = /* glsl */`
vec3 eyeAt; float px;              // the eye as the plant sees it, before it is turned; and how wide a pixel is out here
void look() { eyeAt = (uEye - iPos.xyz) * rotY(iPos.w); px = 0.0006 * length(eyeAt); }
vec3 beside(vec3 p, vec3 along) { vec3 c = cross(along, eyeAt - p); return c / max(length(c), 1e-5); }
`;
const SEEDS = 148, HAIRS = 11;

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 10, 0);
    s.ball(8, 5, 3, 0, 0, 0);
    for (let k = 0; k < 8; k++) s.blade(1, 3, 4, 0, k, 0);
    // every seed: x is which side of the strip, y how far along it; the shader finds the rest from the seed's number
    for (let i = 0; i < SEEDS; i++) {
      const at = (side, y, part, b = 0) => s.vert(side, y, 0, part, (i + 0.5) / SEEDS, i, b, side * 0.5 + 0.5, y);
      s.ix.push(at(-1, 0, 1), at(1, 0, 1), at(0, 1, 1));                                        // the thread it hangs on
      const a = at(0, 0, 5), b = at(-1, 0.4, 5), c = at(1, 0.4, 5), d = at(0, 1, 5);
      s.ix.push(a, b, c, c, b, d);                                                             // the seed itself
      for (let j = 0; j < HAIRS; j++) { const b = j / HAIRS * Math.PI * 2; s.ix.push(at(-1, 0, 2, b), at(1, 0, 2, b), at(0, 1, 2, b)); }
    }
    return s;
  },
  sway: 0.9,
  vert: THREAD + /* glsl */`
void form(inout Pt q) {
  look();
  H = H * 1.15 + 0.17;                                                          // up out of the grass
  float g = pop(age / 0.6), bend = (rnd(1.0) - 0.5) * 0.45, crook = (rnd(2.0) - 0.5) * 0.12;
  vec3 c = vec3(H * bend * g, H * g, H * crook * g);
  vec3 up = normalize(vec3(bend * 1.7, 1.0, crook));
  if (PART(0)) {
  float t = aP.y; vec3 r = vec3(position.x, 0.0, position.z);
  q.p = vec3(c.x * t * t, c.y * t, c.z * sin(t * PI * 0.5) + 0.010 * sin(t * PI * 2.0) * g) + r * max(0.0046 - 0.0018 * t, px * 0.7);
  q.n = r; vM = vec4(0.0, 1.0, t, 0.25 + 0.75 * t); return;
  }
  float size = iB.x * 1.12 * (0.30 + 0.70 * ease((age - 0.25) / 0.5)) * (1.0 + 0.05 * uPulse + 0.16 * iA.w);
  float opening = age - 0.42;
  mat3 M = stand(up);
  if (PART(3)) { q.p = c + M * (position * vec3(1.0, 0.80, 1.0)) * size * 0.125 * sat(age * 4.0); q.n = M * position; vM = vec4(3.0, 1.0, 0.0, 1.0); return; }
  if (PART(4)) {      // the green bracts: round the bud, then folded back
  float fold = mix(0.15, 2.5, pop(opening / 0.7)), b = aP.z * 0.7854;
  q = petalAt(position.x, position.y, b, size * 0.42, size * 0.055 * (1.0 - position.y * position.y), fold, 0.7, 0.0);
  q.p = c + M * (q.p - vec3(0.0, size * 0.09, 0.0)); q.n = M * q.n; vM = vec4(4.0, 0.0, 0.0, 0.8); return;
  }
  // the seeds, spread evenly over a ball
  float i = aP.z, y = 1.0 - aP.y * 1.88, r = sqrt(max(1.0 - y * y, 0.0)), a = i * 2.39996 + uTime * 0.05 + seed * 6.0;
  vec3 d = vec3(cos(a) * r, y, sin(a) * r);
  vec3 u = normalize(cross(d, abs(d.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), w = cross(d, u);
  float own = hash1(i * 1.37 + seed * 91.0);
  float op = pop((opening - 0.30 * (1.0 - y) - 0.12 * own) / 0.55);
  float far = (0.93 + 0.14 * own) * (1.0 + 0.012 * sin(uTime * 2.3 + own * 40.0));
  // the ones the wind took: a bite out of one side
  float ba = rnd(4.0) * 6.28, bare = step(0.52, rnd(3.0));
  vec3 bite = normalize(vec3(cos(ba), 0.35, sin(ba)));
  float gone = bare * smoothstep(0.42, 0.62, dot(d, bite) + (own - 0.5) * 0.45);
  vec3 off = vec3(0.0); float keep = 1.0 - gone;
  if (gone > 0.5 && mod(i, 9.0) < 0.5) {                                          // one drifting off
  float t = fract(uTime * 0.055 + own), away = t * t;
  off = vec3(-0.9 * away, 0.35 * t + 0.03 * sin(t * 19.0 + own * 6.0), 0.12 * sin(t * 9.0)) * rotY(iPos.w) * step(4.0, age);
  keep = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.7, t) * step(4.0, age);
  }
  // Far off, hairs can't get finer than a pixel, so there are fewer of them: the ball stays see-through.
  float across_ = size / px, full = PART(2) ? across_ / 210.0 : across_ / 120.0;
  if (!PART(5)) keep *= step(hash1(i * 7.31 + aP.w * 13.7 + seed * 17.0), max(full, 0.10));
  vec3 along, base; float wide, len;
  if (PART(2)) {
  vec3 e = u * cos(aP.w + own * 6.0) + w * sin(aP.w + own * 6.0);
  base = d * 0.76; along = d * mix(0.24, 0.19 + 0.05 * own, op) + e * 0.185 * op; wide = 0.0034; vM = vec4(2.0, op, position.y, 1.0);
  } else if (PART(1)) { base = d * 0.13; along = d * 0.635; wide = 0.0040; vM = vec4(1.0, op, position.y, 1.0); }
  else { base = d * 0.12; along = d * 0.17; wide = 0.012; vM = vec4(5.0, op, position.y, 1.0); }
  vec3 at = M * (base * far) * size, run = M * along * size * far;
  float thick = max(size * wide, px * 0.40);
  q.p = c + off + (at + run * position.y) * keep + beside(c + off + at, run) * position.x * thick * keep;
  q.n = M * normalize(d + 0.4 * along); vM.w = clamp(size * wide / thick, 0.35, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  vec2 uv = clamp(vUv, 0.0, 1.0); float my = clamp(vM.y, 0.0, 3.0), mz = sat(vM.z), mw = sat(vM.w);
  float live = my * (0.75 + 0.8 * uBeat);
  if (vM.x < 0.5) { alb = mix(green(0.7), vCol * 0.25, 0.4 * mz); emit = vCol * 0.16 * mz * mz * mz * mz * live; gloss = 0.5; return; }
  if (vM.x > 4.5) { alb = vCol * vCol * 0.12; emit = vCol * 0.25 * uv.y * live; return; }
  if (vM.x > 3.5) { alb = green(0.6); thin = 0.8; return; }
  if (vM.x > 2.5) { alb = vCol * 0.2; float f = sat(dot(n, v)); emit = mix(vCol, vec3(1.0, 0.95, 0.85), 0.30 * f) * (0.5 + 3.0 * f * f) * live; return; }
  alb = mix(vCol, vec3(1.0), 0.40) * vec3(1.25, 1.05, 0.85) * 0.40; gloss = 0.05; thin = 0.9;
  if (vM.x < 1.5) { float t = 1.0 - uv.y; emit = vCol * (0.06 + 1.6 * t * t * t) * live; return; }      // threads carry the heart's light out
  float t = uv.y, hub = (1.0 - t) * (1.0 - t);
  emit = mix(vCol, vec3(1.0), 0.22 + 0.20 * hub) * (0.26 + 2.4 * hub * hub + 0.34 * t * t) * live * mw;
}`,
};

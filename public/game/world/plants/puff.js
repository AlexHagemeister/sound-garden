// Puffballs: dandelion clocks on a clear, pale stem. A closed brush of seeds rises, then bows open into a ball, from the
// top down. Every seed is a thread from the heart with a point of light at its end, under a parachute of fine hairs.
// Some have lost a side to the wind, and now and then one of those lets a seed drift off.
import { Shape, LEAFY } from './kit.js';

// Threads: strips that always face the eye and never get thinner than about a pixel (used by the tufts too).
export const THREAD = /* glsl */`
vec3 eyeAt;              // the eye as the plant sees it, before it is turned
void look() { eyeAt = (uEye - iPos.xyz) * rotY(iPos.w); }
vec3 beside(vec3 p, vec3 along) { vec3 c = cross(along, eyeAt - p); return c / max(length(c), 1e-5); }
`;
// Light in a plant, k bright. A little of it is deep in colour and a lot is clear, as with an ember: so yellow fades through
// gold and amber, and never goes mustard or olive. Yellow needs it most, and blue only a touch.
export const EMBER = /* glsl */`
vec3 ember(vec3 c, float k) { return c * pow(max(c / max(max(c.r, max(c.g, c.b)), 1e-3), vec3(0.02)), vec3((0.8 + 1.5 * max(min(c.r, c.g) - c.b, 0.0)) * exp(-1.1 * k))) * k; }
`;
const SEEDS = 104, HAIRS = 8;

export default {
  shape() {
    const s = new Shape();
    s.tube(5, 12, 0);
    s.ball(8, 5, 3, 0, 0, 0);
    for (let k = 0; k < 8; k++) s.blade(1, 3, 4, 0, k, 0);
    // every seed: x is which side of the strip, y how far along it; the shader finds the rest from the seed's number
    for (let i = 0; i < SEEDS; i++) {
      const at = (x, y, part, b = 0) => s.vert(x, y, 0, part, (i + 0.5) / SEEDS, i, b, x * 0.5 + 0.5, y);
      s.ix.push(at(0, 0, 1), at(-1, 1, 1), at(1, 1, 1));                                       // the thread it hangs on
      const rim = [0, 1, 2, 3, 4, 5, 6, 7].map(j => at(Math.cos(j * Math.PI / 4), Math.sin(j * Math.PI / 4), 5));
      for (let j = 1; j < 7; j++) s.ix.push(rim[0], rim[j], rim[j + 1]);                       // its light
      for (let j = 0; j < HAIRS; j++) { const b = j / HAIRS * Math.PI * 2; s.ix.push(at(-1, 0, 2, b), at(1, 0, 2, b), at(0, 1, 2, b)); }
    }
    return s;
  },
  sway: 0.9,
  vert: THREAD + /* glsl */`
void form(inout Pt q) {
  look();
  H = H * 1.15 + 0.20;                                                          // up out of the grass
  float g = pop(age / 0.42), nod = 0.16 * sin(age * 4.6) * exp(-age * 1.1);     // it comes up fast, then nods itself still
  float bend = (rnd(1.0) - 0.5) * 0.55 + nod, crook = (rnd(2.0) - 0.5) * 0.16;
  vec3 c = vec3(H * bend * g, H * g, H * crook * g);
  vec3 up = normalize(vec3(bend * 1.7, 1.0, crook));
  float size = min(iB.x * 1.05, H * 0.27);                                      // never so big that it hides its stem
  if (PART(0)) {
  float t = aP.y; vec3 r = vec3(position.x, 0.0, position.z);
  q.p = vec3(c.x * t * t, c.y * t, c.z * sin(t * PI * 0.5) + 0.012 * sin(t * PI * 2.0) * g) + r * max(0.0085 - 0.0030 * t, px() * 1.05);
  q.n = r; vM = vec4(0.0, 1.0, t, 0.25 + 0.75 * t); return;
  }
  size *= (0.45 + 0.55 * ease(age / 0.55)) * (1.0 + 0.04 * uPulse + 0.12 * iA.w);
  mat3 M = stand(up);
  if (PART(3)) { q.p = c + M * (position * vec3(1.0, 0.72, 1.0)) * size * 0.115 * sat(age * 5.0); q.n = M * position; vM = vec4(3.0, 1.0, 0.0, 1.0); return; }
  if (PART(4)) {      // the green bracts: round the closed brush, then folded back
  float fold = mix(0.15, 2.5, pop((age - 0.12) / 0.45)), b = aP.z * 0.7854;
  q = petalAt(position.x, position.y, b, size * 0.30, max(size * 0.040, 0.8 * px()) * (1.0 - position.y * position.y), fold, 0.7, 0.0);
  q.p = c + M * (q.p - vec3(0.0, size * 0.08, 0.0)); q.n = M * q.n; vM = vec4(4.0, 1.0, 0.0, 0.8); return;
  }
  // the seeds, spread evenly over a ball
  float i = aP.z, y = 1.0 - aP.y * 1.90, r = sqrt(max(1.0 - y * y, 0.0)), a = i * 2.39996 + uTime * 0.05 + seed * 6.0;
  float own = hash1(i * 1.37 + seed * 91.0);
  vec3 d = vec3(cos(a) * r, y, sin(a) * r), rest = d;
  float op = pop((age - 0.10 - 0.09 * (1.0 - y) - 0.06 * own) / 0.42);
  d = normalize(mix(normalize(d * 0.22 + vec3(0.0, 1.0, 0.0)), d, op));         // shut, they all point up, like a brush
  vec3 u = normalize(cross(d, abs(d.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), w = cross(d, u);
  float far = (0.95 + 0.08 * own) * (1.0 + 0.010 * sin(uTime * 0.9 + own * 40.0));
  // the ones the wind took: a bite out of one side
  float ba = rnd(4.0) * 6.28, bare = step(0.66, rnd(3.0));
  vec3 bite = normalize(vec3(cos(ba), 0.45, sin(ba)));
  float gone = bare * step(0.62, dot(rest, bite) + (own - 0.5) * 0.35);
  vec3 off = vec3(0.0); float keep = 1.0 - gone;
  if (gone > 0.5 && mod(i, 7.0) < 0.5) {                                          // one drifting off
  float t = fract(uTime * 0.03 + own), away = t * t;
  off = vec3(-0.9 * away, 0.35 * t + 0.03 * sin(t * 19.0 + own * 6.0), 0.12 * sin(t * 9.0)) * rotY(iPos.w) * step(4.0, age);
  keep = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.7, t) * step(4.0, age);
  }
  // Far off, hairs can't get finer than a pixel, so there are fewer of them: the ball stays see-through.
  float across_ = size / px();
  if (PART(2)) keep *= step(hash1(i * 7.31 + aP.w * 13.7 + seed * 17.0), max(across_ / 110.0, 0.10));
  else keep *= step(hash1(i * 3.17 + seed * 29.0), max(across_ / 26.0, 0.25));
  float near_ = smoothstep(-0.75, 0.55, dot(M * d, normalize(eyeAt - c)));        // the far side of the ball is dimmer, so it looks round
  float hub = 0.80 * far;
  if (PART(5)) {      // the light at the seed's end: a small disc turned to the eye and shaded as a ball
  vec3 at = c + off + M * d * hub * size, see = normalize(eyeAt - at), sd = beside(at, vec3(0.0, 1.0, 0.0));
  float big = max(size * 0.038 * (0.7 + 0.6 * own), px() * 1.65) * keep * sat(age * 5.0);
  q.p = at + (see + sd * position.x + cross(see, sd) * position.y) * big; q.n = see;
  vM = vec4(5.0, 0.30 + 0.70 * near_, 0.0, 1.0); return;
  }
  vec3 along, base; float wide;
  if (PART(2)) {
  vec3 e = u * cos(aP.w + own * 6.0) + w * sin(aP.w + own * 6.0);
  base = d * hub; along = d * mix(0.24, 0.13 + 0.06 * own, op) + e * 0.20 * op; wide = 0.0042; vM.x = 2.0;
  } else { base = d * 0.10; along = d * (hub - 0.10); wide = 0.0046; vM.x = 1.0; }
  vec3 at = M * base * size, run = M * along * size;
  float thick = max(size * wide, px() * (PART(2) ? 0.42 : 0.50));
  q.p = c + off + (at + run * position.y) * keep + beside(c + off + at, run) * position.x * thick * keep;
  q.n = M * normalize(d + 0.4 * along); vM.yzw = vec3(0.22 + 0.78 * near_, position.y, clamp(size * wide / thick, 0.45, 1.0));
}`,
  frag: LEAFY + EMBER + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  vec2 uv = clamp(vUv, 0.0, 1.0); float my = clamp(vM.y, 0.0, 3.0), mz = sat(vM.z), mw = sat(vM.w);
  float live = my * (0.80 + 0.6 * uBeat), calm = live / (0.72 + 0.30 * live);       // as it arrives the lights blaze, and the rest keeps its colour
  if (vM.x < 0.5) { alb = green(0.5 - 0.3 * mz); emit = ember(vCol, (0.04 + 0.95 * mz * mz * mz) * (0.25 + 0.75 * sat(dot(n, v))) * calm); gloss = 0.3; return; }      // a hollow stem lets the light run down it
  if (vM.x > 4.5) {
  vec2 e = clamp(vUv * vec2(2.0, 1.0) - vec2(1.0, 0.0), -1.0, 1.0); float f = sat(1.0 - 1.15 * dot(e, e));
  alb = vCol * 0.1; gloss = 0.0; emit = ember(mix(vCol, vec3(1.0, 0.96, 0.88), 0.32 * f * f), (0.90 + 6.4 * f * f) * live); emit /= 1.0 + 0.14 * max(emit.r, max(emit.g, emit.b)); return;
  }
  if (vM.x > 3.5) { alb = green(0.3); emit = ember(vCol, (0.03 + 0.25 * uv.y * uv.y) * calm); thin = 0.8; return; }
  if (vM.x > 2.5) { alb = vCol * 0.05; gloss = 0.0; float f = sat(dot(n, v)); emit = ember(mix(vCol, vec3(1.0, 0.9, 0.7), 0.25 * f), (0.45 + 3.2 * f * f * f) * live); return; }
  alb = mix(vCol, vec3(1.0), 0.2) * 0.16; gloss = 0.03; thin = 0.8;
  float t = uv.y;
  if (vM.x < 1.5) { emit = ember(vCol, (0.06 + 1.3 * exp(-t * 5.0) + 0.9 * t * t * t * t) * calm * mw); return; }      // threads, brighter at the heart and towards the light they carry
  emit = ember(vCol, (0.12 + 1.9 * (1.0 - t) * (1.0 - t)) * calm * mw);
}`,
};

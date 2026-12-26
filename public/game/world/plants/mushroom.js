// Mushrooms: a closed button shoots up on its stem, then the cap opens like an umbrella, too far, and settles.
// Four builds (bell, parasol, dome, shallow), no two the same. The meadow's own are smaller and softer. The cap is dark and moist, with the moon on it; the light
// is in the gills, spills down the pale stem, and shows through the thin edge of the cap as a glowing rim, so it reads from above too.
import { Shape, LEAFY, TALL } from './kit.js';

const tall = p => 0.09 + p.h * TALL * 1.45;

export default {
  shape() {
    const s = new Shape();
    for (let k = 0; k < 4; k++) {          // the big one, and up to three young ones round its foot
      const n = k ? 18 : 32;
      s.sheet(n, k ? 7 : 9, (u, v) => [u, v, 0, 2, 0, k, 0, u, v]);          // the cap, middle to edge
      s.sheet(n, k ? 5 : 7, (u, v) => [u, v, 0, 4, 0, k, 0, u, v]);          // its underside, edge to stem
      s.tube(k ? 7 : 10, k ? 6 : 8, 0, k);
    }
    s.sheet(16, 2, (u, v) => [u, v, 0, 5, 0, 0, 0, u, v]);                   // a torn skirt, for the builds that have one
    return s;
  },
  top: p => tall(p) * 1.55 + p.capW * TALL * 0.5,
  show(p, o) { o.h = tall(p); o.a = p.caps; o.b = p.capW * TALL * 0.98; o.r = 0.55 + p.capW * TALL * 1.6; o.glow = 0.62; o.wide = p.capW * TALL; },
  sway: 0.16,
  vert: /* glsl */`
float cH, cP, cUmbo, cLip, cWave;      // the cap's build: height, squareness, the point on top, how far the edge turns up, how wavy
float capY(float r) { float r2 = r * r; return cH * pow(max(1.0 - pow(max(r, 1e-4), cP), 0.0), 0.80) + cUmbo * exp(-r2 * 7.0) + cLip * r2 * r2; }
vec3 capAt(float r, float a) {
  float w = cWave * r * r * r, s = seed * 40.0;
  float out_ = r * (1.0 + w * 0.7 * sin(a * 3.0 + s));
  return vec3(cos(a) * out_, capY(r) + w * (sin(a * 4.0 + s * 1.7) + 0.6 * sin(a * 7.0 + s)), sin(a) * out_);
}
float underY(float r, float y) { float r4 = r * r * r * r, e = cLip; return min(e + (y - e) * mix(0.55, 1.0, r4), y - 0.10 * (1.0 - r4)); }
// Upright along up, without the sudden half turn a stem would show as it bows.
mat3 upright(vec3 up) { vec3 x = normalize(vec3(1.0, 0.0, 0.0) - up * up.x); return mat3(x, up, cross(x, up)); }
void form(inout Pt q) {
  float k = aP.z, young = step(0.5, k), on = step(k, iB.x - 0.5);
  float a = age - k * 0.16;
  float big = k < 0.5 ? 1.0 : 0.34 + 0.34 * rnd(3.0 + k);
  // which build
  float b = rnd(11.0) * 4.0, wide = 1.0, tallness = 1.0, skirt = 0.0;
  cWave = 0.006 + 0.010 * rnd(12.0);
  float wild = step(1.0, iCol.a);
  if (b < 1.15)      { cH = 0.98; cP = 2.15; cUmbo = 0.0; cLip = 0.05; wide = 0.70; tallness = 1.42; }
  else if (b < 2.1)  { cH = 0.44; cP = 2.3;  cUmbo = 0.05; cLip = 0.0;  wide = 0.98; tallness = 1.46; skirt = 1.0; }
  else if (b < 3.0)  { cH = 0.68; cP = 2.7;  cUmbo = 0.0;  cLip = 0.0;  wide = 0.84; tallness = 1.24; skirt = step(0.5, rnd(13.0)); }
  else               { cH = 0.38; cP = 2.2;  cUmbo = 0.0; cLip = 0.05; wide = 0.86; tallness = 1.36; cWave += 0.006; }
  cH *= 0.85 + 0.35 * rnd(15.0 + k); tallness *= 0.88 + 0.26 * rnd(19.0 + k);
  wide *= mix(1.0, 0.70, wild); tallness *= mix(1.0, 0.88, wild);
  // growing: the stem first, then the cap swings open, past its shape and back
  float rise = pop(a / 0.62) * on;
  float t = sat((a - 0.26) / 1.1), swing = 1.0 - exp(-6.0 * t) * cos(t * 11.0) * (1.0 - t);
  float o = swing * (1.0 - young * 0.42 * rnd(23.0 + k));
  o += 0.10 * iA.w * sin(uTime * 7.0);                                    // played again, it bounces
  cP = mix(2.4, cP, sat(o)); cH = mix(1.55, cH, o); cUmbo *= o; cLip *= o;
  float R = iB.y * big * wide * rise * mix(0.36, 1.0, o), S = H * (0.50 + 0.62 * big) * tallness * rise;
  // where it stands, and the bow of its stem
  float ang = k * 2.3 + rnd(9.0) * 6.0;
  vec3 dir = vec3(cos(ang), 0.0, sin(ang));
  vec3 foot = dir * young * iB.y * wide * (0.62 + 0.95 * big + 0.30 * rnd(14.0 + k));      // clear of the big cap by its own width
  float bow = mix(0.06 + 0.10 * rnd(5.0), 0.24, young), kink = (rnd(6.0 + k) - 0.5) * 0.10;
  float y = PART(0) ? aP.y : PART(5) ? 0.74 : 1.0;
  vec3 c = foot + S * (dir * (bow * y * y + kink * sin(y * PI)) + vec3(0.0, y - 0.10 * bow * y * y, 0.0));
  vec3 up = normalize(dir * (2.0 * bow * y + kink * PI * cos(y * PI)) + vec3(0.0, 1.0, 0.0));
  float thick = iB.y * wide * big * rise * (0.038 + 0.024 * rnd(7.0)) + 0.0035 * rise;
  if (PART(0)) {
  float e = 1.0 - y, e4 = e * e * e * e;
  mat3 M = upright(up);
  q.p = c + M * position * thick * (1.0 + 0.9 * e4 + 0.35 * smoothstep(0.90, 1.0, y)); q.n = M * vec3(position.x, 0.05, position.z);
  vM = vec4(0.0, on, 0.0, 0.25 + 0.75 * smoothstep(0.0, 0.4, y)); return;
  }
  float u = position.x * PI * 2.0;
  if (PART(5)) {
  mat3 M = upright(up);
  float fall = position.y, torn = 0.20 * sin(u * 5.0 + seed * 30.0) + 0.12 * sin(u * 9.0);
  float r = thick * (1.0 + 1.9 * fall * smoothstep(0.35, 1.0, t)) * skirt, d = iB.y * 0.20 * fall * fall * (1.0 + torn);
  q.p = c + M * vec3(cos(u) * r, -d, sin(u) * r); q.n = M * normalize(vec3(cos(u), 0.7, sin(u)));
  vM = vec4(5.0, on, 0.0, 0.9); return;
  }
  mat3 M = upright(normalize(mix(vec3(0.0, 1.0, 0.0), up, 0.45) + vec3(0.0, 0.0, 0.08 * (rnd(33.0 + k) - 0.5))));
  float r = PART(2) ? sin(position.y * PI * 0.5) : mix(1.0, 0.07, position.y);
  vec3 p = capAt(r, u);
  float seat = underY(0.07, capY(0.07));
  float r1 = r < 0.5 ? r + 0.02 : r - 0.02;                                  // a step in, and a step round, for the normal
  vec3 dr = (capAt(r1, u) - p) * (r < 0.5 ? 1.0 : -1.0), da = vec3(-sin(u), 0.0, cos(u));
  vec3 n = normalize(cross(da, dr) + vec3(0.0, 1e-4, 0.0));
  if (PART(4)) { p.y = underY(r, p.y); n = normalize(vec3(-cos(u) * 0.35, -1.0, -sin(u) * 0.35)); }
  q.p = c + M * (p - vec3(0.0, seat, 0.0)) * R; q.n = M * n;
  vM = vec4(PART(4) ? 4.0 : (b >= 2.1 && b < 3.0 ? 3.0 : 2.0), on, iA.w, 1.0);
}`,
  frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  // on a sliver smaller than a pixel these can come out far past their ends, and would blaze: hold them in range
  vec2 uv = clamp(vUv, 0.0, 1.0); float my = clamp(vM.y, 0.0, 3.0), mz = sat(vM.z);
  float live = my * (0.85 + 0.6 * uBeat);
  if (vM.x < 0.5) {       // the stem: silky fibres, lit from above by the gills
  float fib = texture(uNoise, vec2(uv.x * 3.0, uv.y * 0.25 + 0.3)).g;
  alb = mix(vec3(0.34, 0.31, 0.28), vCol, 0.16) * (0.35 + 0.75 * fib) * (0.14 + 0.62 * uv.y); thin = 0.5; gloss = 0.12;
  float top = uv.y * uv.y * uv.y, f = abs(dot(n, v));                        // the gills' light, falling off down the stem
  emit = mix(vCol, vec3(1.0, 0.94, 0.86), 0.38) * (0.02 + 0.42 * top + 2.6 * top * top * top) * (0.12 + 0.88 * f * f) * (0.55 + 0.7 * fib) * live;
  emit /= 1.0 + 0.55 * max(emit.r, max(emit.g, emit.b)); return;
  }
  if (vM.x > 4.5) { alb = mix(vec3(0.16), vCol, 0.35) * (0.25 + 0.6 * uv.y) * (0.6 + 0.4 * cos(uv.x * PI * 44.0)); thin = 0.6; gloss = 0.05; emit = vCol * (0.05 + 0.22 * uv.y * uv.y) * live; return; }
  float turns = uv.x * 88.0, fine = 1.0 - smoothstep(0.10, 0.42, fwidth(turns));
  float line = 0.5 + 0.5 * cos(turns * PI * 2.0);
  if (vM.x > 3.5) {       // the gills: bright plates with dark between, hottest by the stem; short ones fill in at the edge
  float in_ = uv.y;
  float half_ = 0.5 + 0.5 * cos(turns * PI);
  float g = mix(0.5, mix(line, half_ * half_, smoothstep(0.35, 0.65, in_)), fine);
  alb = vCol * (0.03 + 0.25 * g); thin = 0.6; gloss = 0.1;
  float heat = 0.90 + 7.5 * in_ * in_;
  emit = mix(vCol, vec3(1.0, 0.95, 0.9), 0.10 * g + 0.22 * in_ * in_ * in_) * (0.10 + 1.05 * g * g) * heat * live; return;
  }
  // the cap: dark and moist, the colour deep in it, a cool sheen from the moon, and the gills' light in its thin edge
  float r = sin(uv.y * PI * 0.5), r2 = r * r, r4 = r2 * r2;
  float silk = texture(uNoise, vec2(uv.x * 9.0, r * 0.35)).g, blot = texture(uNoise, vec2(uv.x * 2.0, r * 0.6)).r;
  float stripe = mix(0.5, line, fine), groove = smoothstep(0.45, 1.0, uv.y), own = step(vLit.y, 0.8);
  vec3 deep = shadeOf(vCol);
  alb = deep * mix(0.12, 0.24, smoothstep(0.25, 0.95, r + (blot - 0.5) * 0.35)) * (0.70 + 0.60 * silk);
  alb *= 1.0 - 0.16 * smoothstep(0.55, 0.95, r) * (1.0 - stripe);
  gloss = 0.16 * (1.0 - 0.6 * r4); thin = 0.15 + 0.5 * r4;
  // the edge is thin: faint furrows run in from it where the gills hang beneath, and their light soaks up into it
  n = normalize(n + groove * fine * 0.34 * sin(turns * PI * 2.0) * normalize(cross(n, vec3(0.0, 1.0, 0.0)) + 1e-4));
  float rim = 0.62 * smoothstep(0.945, 0.985, uv.y) + 0.30 * exp((uv.y - 1.0) * 14.0), under = smoothstep(0.35, 1.0, uv.y);      // (by the way along the cap, as its side falls steeply)
  float body = live / (1.0 + 1.6 * live);                                     // just played, the rim and gills blaze and the cap stays dark
  float amber = sat(vCol.r - vCol.b) * sat(vCol.g * 2.5);                      // dark amber is brown, so a yellow or orange cap keeps more light in it
  emit = deep * (0.04 + 0.95 * under * under * under * (0.62 + 0.76 * stripe) * (0.7 + 0.6 * silk)) * body;
  emit += vCol * amber * (0.20 + 0.95 * under * under) * (0.8 + 0.4 * silk) * body;
  emit += mix(vCol, vec3(1.0, 0.95, 0.9), 0.12) * rim * (2.3 + 0.5 * stripe) * live;
  vec3 wet = normalize(n + vec3(silk - 0.5, 0.0, blot - 0.5) * 0.16), h = normalize(v + uMoonDir + vec3(0.0, 0.9, 0.0));
  float sheen = sq(sq(sat(dot(n, h)))), glint = sat(dot(wet, h)); glint = sq(sq(sq(glint))); glint = sq(sq(glint));
  emit += vec3(0.46, 0.62, 0.95) * (0.016 * sheen * (0.6 + 0.8 * silk) + 0.30 * glint) * (1.0 - rim);
  emit += deep * own * (0.03 + 0.10 * r2);                                   // the meadow's own: a little lamplight all through
  float ring = (r - 1.25 * (1.0 - mz)) * 5.0;                              // played again, light runs out from crown to edge
  emit += vCol * exp(-ring * ring) * mz * 0.8;
  emit /= 1.0 + 0.24 * max(emit.r, max(emit.g, emit.b));                      // at its brightest it keeps its colour
  if (vM.x > 2.5) {       // a few pale flakes left on the crown of the domed ones
  float y = r * 4.6, row = floor(y), cnt = max(1.0, row * 5.0);
  float cx = uv.x * cnt + row * 0.37, id = mod(floor(cx), cnt);
  float r1 = hash1(id * 7.3 + row * 31.7), rr = hash1(id * 3.1 + row * 17.9 + 5.0);
  vec2 f = vec2((fract(cx) - 0.5 - (r1 - 0.5) * 0.4) * 6.2832 * max(row + 0.5, 0.5) / cnt, fract(y) - 0.5 - (rr - 0.5) * 0.3);
  float ragged = (texture(uNoise, vec2(uv.x * 5.0, r * 2.2)).a - 0.5) * 0.30;
  float flake = (1.0 - smoothstep(0.0, 0.07, length(f) - (0.06 + 0.17 * rr) + ragged)) * step(0.5, row) * step(0.42 + 0.10 * row, r1);
  alb = mix(alb, vec3(0.60, 0.52, 0.46) * (0.6 + 0.6 * silk), flake * 0.85); emit *= 1.0 - 0.6 * flake; gloss *= 1.0 - flake;
  }
}`,
};

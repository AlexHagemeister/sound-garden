// The plants. Each kind is one shape, built once, and drawn for every plant of its kind at once. All the
// growing happens in the shader: a plant is only a few numbers (where, how tall, how old, what colour), so a
// note never has to build anything.
import * as THREE from 'three';
import { GLSL } from './common.js';

const MAX = 340;                 // of one kind at once; garden.js keeps far fewer than this

// ---- building shapes ---------------------------------------------------------------------------
// Every vertex carries where it is on its own part (position), and aP = which part, how far along the
// stem that part sits, which copy it is, and one spare number. The kind's shader puts it in place.
class Shape {
  p = []; n = []; a = []; uv = []; ix = [];
  vert(x, y, z, part, t, k, w, u, v) { this.p.push(x, y, z); this.n.push(0, 0, 0); this.a.push(part, t, k, w); this.uv.push(u, v); return this.p.length / 3 - 1; }
  sheet(nu, nv, at) {              // a grid of (nu+1) × (nv+1) points
    const s = this.p.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) this.vert(...at(i / nu, j / nv));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = s + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; this.ix.push(a, c, b, b, c, d); }
    return this;
  }
  /** Turned on a lathe: profile gives [radius, height] for v from 0 to 1. */
  lathe(nu, nv, part, t, k, w, profile) {
    return this.sheet(nu, nv, (u, v) => { const a = u * Math.PI * 2, [r, y] = profile(v, a); return [Math.cos(a) * r, y, Math.sin(a) * r, part, t, k, w, u, v]; });
  }
  tube(nu, nv, part, k = 0, w = 0) { return this.sheet(nu, nv, (u, v) => { const a = u * Math.PI * 2; return [Math.cos(a), 0, Math.sin(a), part, v, k, w, u, v]; }); }
  /** A flat petal or leaf: x across (-1..1), y along (0..1); the shader gives it its form. */
  blade(nu, nv, part, t, k, w) { return this.sheet(nu, nv, (u, v) => [u * 2 - 1, v, 0, part, t, k, w, u, v]); }
  ball(nu, nv, part, t, k, w, r = 1) { return this.lathe(nu, nv, part, t, k, w, v => [Math.sin(v * Math.PI) * r, -Math.cos(v * Math.PI) * r]); }
  geometry() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('aP', new THREE.BufferAttribute(new Float32Array(this.a), 4));
    g.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(this.ix);
    return g;
  }
}

// ---- shader pieces every kind uses ----------------------------------------------------------------
const VERT = /* glsl */`
in vec4 aP; in vec2 aUv;
in vec4 iPos;     // foot, turn
in vec4 iCol;     // colour, seed
in vec4 iA;       // height, age in seconds, how much of it is left (1 to 0), flash
in vec4 iB;       // the kind's own numbers
out vec3 vP, vN, vCol; out vec2 vUv; out vec4 vM; out vec2 vLit;   // vLit: how alight it is, how pale; vM: material, glow, how thin it is, shade
#define PART(n) (abs(aP.x - float(n)) < 0.5)
float seed, H, age;
float rnd(float n) { return hash1(seed * 57.0 + n * 3.7); }
float ease(float t) { t = sat(t); return 1.0 - pow(1.0 - t, 3.0); }
float pop(float t) { t = sat(t) - 1.0; return t * t * (2.7 * t + 1.7) + 1.0; }      // grows a touch past its size and settles
mat3 stand(vec3 up) { vec3 x = normalize(cross(abs(up.y) > 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0), up)); return mat3(x, up, cross(x, up)); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
struct Pt { vec3 p; vec3 n; };
// A leaf from the ground, arching over: turned to phi, len long, wide across. lift: how upright.
Pt leafAt(float across, float v, float phi, float len, float wide, float lift, float fold) {
  vec3 out_ = vec3(cos(phi), 0.0, sin(phi)), sideways = vec3(-sin(phi), 0.0, cos(phi));
  float r = mix(0.45, 0.95, 1.0 - lift), u = mix(0.65, 1.12, lift);
  vec3 c = out_ * len * r * (0.35 * v + 0.65 * v * v) + vec3(0.0, len * u * (v - 0.48 * v * v), 0.0);
  vec3 T = normalize(out_ * r * (0.35 + 1.3 * v) + vec3(0.0, u * (1.0 - 0.96 * v), 0.0));
  float w = wide * pow(sin(PI * pow(v * 0.97 + 0.015, 0.72)), 0.85);
  vec3 N = normalize(cross(sideways, T));
  Pt o; o.p = c + sideways * across * w + N * abs(across) * w * fold;
  o.n = normalize(N - sideways * sign(across) * fold * smoothstep(0.0, 0.3, abs(across)));
  return o;
}
// A petal from a flower's middle: opened by \`open\` (0 closed upright, PI/2 flat), curling further by curl.
Pt petalAt(float across, float v, float phi, float len, float w, float open, float curl, float cup) {
  float a = open + curl * v;
  float am = open + curl * v * 0.5;
  vec3 out_ = vec3(cos(phi), 0.0, sin(phi)), sideways = vec3(-sin(phi), 0.0, cos(phi));
  vec3 along = out_ * sin(am) + vec3(0.0, cos(am), 0.0);
  vec3 N = normalize(out_ * -cos(a) + vec3(0.0, sin(a), 0.0));
  Pt o; o.p = along * v * len + sideways * across * w + N * across * across * w * cup;
  o.n = normalize(N - sideways * across * cup * 1.4);
  return o;
}
`;
const MAIN = /* glsl */`
void main() {
  float wild = step(1.0, iCol.a);                 // nobody's plant: the meadow's own
  seed = fract(iCol.a); H = iA.x; age = iA.y;
  vCol = iCol.rgb; vUv = aUv; vM = vec4(0.0, 0.0, 0.0, 1.0);
  Pt q; q.p = vec3(0.0); q.n = vec3(0.0, 1.0, 0.0);
  form(q);
  float gone = iA.z, fold = ease(gone * 1.6);
  q.p *= mix(0.02, 1.0, fold);
  mat3 turn = rotY(iPos.w);
  vec3 p = turn * q.p, n = turn * q.n;
  float reach = max(H, 0.12), up = max(p.y, 0.0) / reach;
  vec2 w = windAt(iPos.xyz) * 0.34 + pushAt(iPos.xyz) * 0.30;
  w += 0.018 * vec2(sin(uTime * 0.9 + seed * 40.0), cos(uTime * 0.7 + seed * 23.0));
  w *= SWAY;
  p.xz += w * up * up * reach;
  p.y -= dot(w, w) * up * up * reach * 0.4;
  vP = p + iPos.xyz; vN = n;
  // Just played, a plant blazes; in a few seconds it settles to embers. The meadow's own only glimmer.
  float lit = mix(0.40 + 0.75 * exp(-age * 0.42), 0.20 + 0.55 * exp(-age * 0.6), wild) + 0.85 * iA.w;
  vM.y *= gone * lit; vLit = vec2(lit, mix(1.0, 0.62, wild));
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const FRAG = GLSL + /* glsl */`
in vec3 vP, vN, vCol; in vec2 vUv; in vec4 vM; in vec2 vLit; out vec4 o;
uniform float uDim;
SURFACE
void main() {
  vec3 v = normalize(uEye - vP), n = normalize(vN);
  bool back = dot(n, v) < 0.0;
  if (back) n = -n;
  vec3 alb = vec3(0.0), emit = vec3(0.0); float thin = vM.z, gloss = 0.25;
  surface(alb, emit, thin, gloss, n, v, back);
  alb *= 0.50 * vLit.y;
  vec4 g = glowAt(vP);
  float high = sat((vP.y + 0.1) * 1.4);
  float shade = 1.0 - 0.45 * g.a * (1.0 - high);
  float moon = pow(sat(dot(n, uMoonDir) * 0.62 + 0.38), 1.6);
  float through = pow(sat(dot(-n, uMoonDir) * 0.6 + 0.4), 2.0) * thin * (0.7 + 1.5 * pow(sat(dot(-v, uMoonDir)), 4.0));
  vec3 h = normalize(v + uMoonDir);
  float spec = pow(sat(dot(n, h)), 34.0) * gloss;
  float rim = pow(1.0 - sat(dot(n, v)), 2.6) * sat(dot(n, uMoonDir) * 0.9 + 0.55);
  float occ = vM.w;
  vec3 c = alb * MOONLIGHT * (moon * 1.25 + through * 1.9) * shade * occ;
  c += alb * vec3(0.10, 0.17, 0.32) * (0.50 + 0.50 * n.y) * occ;
  c += (alb + 0.02) * g.rgb * 1.5 * exp(-max(vP.y, 0.0) * 1.7) * (0.55 - 0.45 * n.y);        // light coming up off the grass
  c += MOONLIGHT * (spec * 0.55 + rim * 0.34 * (0.5 + gloss)) * shade * occ;
  c += emit;
  c += uWaveCol * washAt(vP) * 0.16 * (alb * 2.0 + 0.12);
  o = vec4(haze(c * uDim, vP), 1.0);
}`;
const LEAFY = /* glsl */`
vec3 green(float t) { return mix(vec3(0.010, 0.040, 0.022), mix(vec3(0.045, 0.125, 0.062), vCol, 0.08), t); }
void leafSurface(inout vec3 alb, inout float thin, inout float gloss, inout vec3 n) {
  float x = abs(vUv.x * 2.0 - 1.0);
  float rib = smoothstep(0.10, 0.0, x), vein = smoothstep(0.80, 1.0, sin((vUv.y * 13.0 - x * 2.6) * PI * 2.0) * 0.5 + 0.5) * smoothstep(0.02, 0.2, x);
  alb = green(0.45 + 0.55 * vUv.y) * (1.0 + 0.7 * rib + 0.28 * vein);
  thin = 0.8; gloss = 0.5;
}
`;

// ---- the kinds ---------------------------------------------------------------------------------------
const KINDS = {
  // Bellflowers: a tall stem that arches over, bells opening one after another, each lit from inside.
  bell: {
    shape() {
      const s = new Shape();
      s.tube(6, 18, 0);
      for (let k = 0; k < 4; k++) s.blade(4, 8, 1, 0, k, 0);
      for (let k = 0; k < 6; k++) {
        s.lathe(20, 11, 2, 0, k, 0, (v, a) => {
          const flare = Math.max(0, (v - 0.72) / 0.28), lobe = Math.pow(Math.abs(Math.cos(a * 2.5)), 0.7);
          const r = 0.10 + 0.52 * Math.sin(Math.min(1, v * 1.5) * Math.PI / 2) ** 1.3 + 0.10 * v + 0.34 * flare ** 2 * (0.45 + 0.75 * lobe);
          return [v < 0.02 ? 0.02 : r, -v * 1.28 + 0.20 * flare ** 1.5 * (1 - lobe) * 1.1 + 0.05 * flare * flare];
        });
        s.tube(4, 3, 4, k, 0);
        for (let j = 0; j < 3; j++) s.ball(6, 4, 3, 0, k, j);
      }
      return s;
    },
    sway: 1.0,
    vert: /* glsl */`
vec3 arch(float t) { float b = 0.30 + 0.16 * rnd(1.0); return vec3(H * (b * pow(t, 2.7) + (rnd(2.0) - 0.5) * 0.16 * t), H * (1.22 * t - 0.42 * pow(t, 4.0)), H * (rnd(3.0) - 0.5) * 0.14 * t * t); }
void form(inout Pt q) {
  float g = ease(age / 1.25);
  if (PART(0)) {
    float t = aP.y * g;
    vec3 c = arch(t), T = normalize(arch(t + 0.01) - c);
    q.n = stand(T) * vec3(position.x, 0.0, position.z);
    q.p = c + q.n * (0.0125 * (1.0 - 0.62 * aP.y) + 0.002) * (0.6 + 0.5 * H);
    vM = vec4(0.0, 0.0, 0.2, 0.35 + 0.65 * sat(aP.y * 3.0));
    return;
  }
  if (PART(1)) {
    float gl = pop((age - 0.15 - aP.z * 0.08) / 0.9);
    q = leafAt(position.x, position.y, aP.z * 1.7 + rnd(4.0 + aP.z) * 1.3, (0.26 + 0.20 * rnd(8.0 + aP.z)) * (0.6 + 0.5 * H) * gl, 0.034 * gl, 0.45 + 0.4 * rnd(12.0 + aP.z), 0.35);
    vM = vec4(1.0, 0.0, 0.8, 0.3 + 0.7 * position.y);
    return;
  }
  float n = iB.x, k = aP.z;
  float at = 1.0 - k * (0.40 / max(n, 1.0)) - (k > 0.5 ? 0.015 : 0.0);
  float open = k < n ? pop((age - 0.75 - k * 0.13) / 0.6) : 0.0;
  vec3 c = arch(at * g);
  float side = mod(k, 2.0) * 2.0 - 1.0;
  float ring = sin(age * 13.0 - k) * exp(-age * 1.7) * 0.55 + sin(uTime * 13.0) * iA.w * 0.30;
  float swing = sin(uTime * (1.3 + 0.5 * rnd(20.0 + k)) + k * 2.1 + seed * 30.0) * 0.09 + ring;
  mat3 R = rotY(k * 2.4 + rnd(30.0 + k)) * rotX(0.20 * side + swing) * rotZ(-0.16 + swing * 0.6);
  float size = (0.074 + 0.030 * H) * (1.12 - 0.09 * k) * open;
  vec3 hang = vec3(0.012, -0.030 * (0.5 + H), side * 0.030 * (0.5 + H)) * open;
  if (PART(4)) { q.p = c + hang * aP.y + vec3(position.x, 0.0, position.z) * 0.0045 * open; q.n = vec3(position.x, 0.0, position.z); vM = vec4(0.0, 0.0, 0.2, 1.0); return; }
  if (PART(3)) {
    float a = aP.w * 2.1;
    q.p = c + hang + R * (vec3(cos(a) * 0.15, -0.92 - 0.10 * aP.w, sin(a) * 0.15) * size + position * 0.105 * size);
    q.n = R * position; vM = vec4(3.0, open, 0.0, 1.0); return;
  }
  q.p = c + hang + R * (position * size);
  float e = 0.03;
  vec2 rad = normalize(position.xz + 1e-5);
  q.n = R * normalize(vec3(rad.x, 0.38 + 0.55 * smoothstep(0.35, 0.0, aUv.y) - 0.6 * smoothstep(0.75, 1.0, aUv.y), rad.y));
  vM = vec4(2.0, open, 1.0, 1.0);
}`,
    frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.7); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); return; }
  if (vM.x > 2.5) { alb = vec3(0.8, 0.7, 0.4); emit = (mix(vCol, vec3(1.0, 0.85, 0.5), 0.6)) * (1.5 + 2.2 * uBeat) * vM.y; return; }
  float ribs = pow(abs(cos(vUv.x * PI * 5.0)), 10.0), t = vUv.y;
  alb = mix(mix(vCol, vec3(1.0), 0.10), vCol * vec3(0.55, 0.42, 0.75), smoothstep(0.55, 0.0, t) * 0.65) * (0.62 - 0.17 * ribs);
  alb = mix(green(0.9), alb, smoothstep(0.03, 0.16, t));
  thin = 1.0; gloss = 0.35;
  // the light inside shows through the wall, strongest low in the bell, and floods the inside
  float lamp = exp(-pow((t - 0.74) * 2.5, 2.0));
  float face_ = sat(abs(dot(n, v)));
  emit = vCol * (back ? 0.62 + 0.9 * lamp : (0.055 + 0.42 * lamp * (0.55 + 0.45 * face_)) * (1.0 - 0.5 * ribs)) * (0.75 + 0.9 * uBeat) * vM.y;
}`,
  },

  // Daisies: a bud that opens, two rings of petals round a seeded middle.
  daisy: {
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
  },

  // Mushrooms: pop up squat, then settle; spots on the cap, light in the gills.
  mushroom: {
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
  },

  // Lantern lilies: six petals closed round a light, opening as they sing.
  lily: {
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
  },

  // Ferns: a crown of fronds that uncurl, leaflet by leaflet, as the arp plays.
  fern: {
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
  },

  // Puffballs: dandelion clocks, a ball of fine glowing seeds.
  puff: {
    shape() {
      const s = new Shape();
      s.tube(4, 6, 0);
      s.ball(8, 6, 3, 0, 0, 0);
      const n = 90;
      for (let i = 0; i < n; i++) {
        const y = 1 - (i + 0.5) / n * 1.86, r = Math.sqrt(1 - y * y), a = i * 2.39996;
        const d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), w = new THREE.Vector3().crossVectors(d, u);
        const put = (o, along, v) => { const p = d.clone().multiplyScalar(along).add(o); return s.vert(p.x, p.y, p.z, 2, 0, i / n, 0, 0, v); };
        const q0 = put(u.clone().multiplyScalar(0.008), 0.15, 0), q1 = put(u.clone().multiplyScalar(-0.008), 0.15, 0), q2 = put(new THREE.Vector3(), 0.86, 0.6);
        s.ix.push(q0, q1, q2);
        for (let j = 0; j < 6; j++) {           // the little parachute
          const b = j / 6 * Math.PI * 2, e = u.clone().multiplyScalar(Math.cos(b)).addScaledVector(w, Math.sin(b)), f = u.clone().multiplyScalar(-Math.sin(b)).addScaledVector(w, Math.cos(b));
          const a0 = put(f.clone().multiplyScalar(0.016), 0.85, 0.7), a1 = put(f.clone().multiplyScalar(-0.016), 0.85, 0.7), a2 = put(e.multiplyScalar(0.155), 1.0, 1);
          s.ix.push(a0, a1, a2);
        }
      }
      return s;
    },
    sway: 1.3,
    vert: /* glsl */`
void form(inout Pt q) {
  float g = ease(age / 0.45);
  vec3 c = vec3(H * (rnd(1.0) - 0.5) * 0.35 * g * g, H * g, 0.0);
  if (PART(0)) { float t = aP.y; q.n = vec3(position.x, 0.0, position.z); q.p = vec3(c.x * t * t, c.y * t, 0.0) + q.n * 0.0052; vM = vec4(0.0, 0.0, 0.2, 0.4 + 0.6 * t); return; }
  float size = iB.x * pop((age - 0.12) / 0.6) * (1.0 + 0.10 * uPulse + 0.25 * iA.w);
  if (PART(3)) { q.p = c + position * size * 0.17; q.n = position; vM = vec4(3.0, 1.0, 0.0, 1.0); return; }
  q.p = c + rotY(uTime * 0.1 + seed * 6.0) * position * size * (0.96 + 0.06 * sin(uTime * 2.0 + aP.z * 50.0)); q.n = normalize(position); vM = vec4(2.0, aUv.y, 1.0, 1.0);
}`,
    frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.7); return; }
  if (vM.x > 2.5) { alb = vCol * 0.4; emit = vCol * (0.7 + 1.6 * uBeat) * vM.y; return; }
  alb = mix(vCol, vec3(1.0), 0.45) * 0.7; gloss = 0.1;
  emit = mix(vCol, vec3(1.0), 0.18) * (0.10 + 0.55 * smoothstep(0.6, 1.0, vUv.y)) * (0.65 + 0.9 * uBeat) * vM.y;
}`,
  },

  // Star flowers: a low spray of small five-pointed flowers.
  star: {
    shape() {
      const s = new Shape();
      for (let k = 0; k < 5; k++) {
        s.tube(3, 5, 0, k);
        for (let j = 0; j < 5; j++) s.blade(2, 4, 2, 0, k, j);
        s.ball(6, 4, 3, 0, k, 0);
      }
      for (let k = 0; k < 6; k++) s.blade(2, 5, 1, 0, k, 0);
      return s;
    },
    sway: 1.0,
    vert: /* glsl */`
void form(inout Pt q) {
  float k = aP.z;
  if (PART(1)) { float gl = pop((age - 0.05 * k) / 0.6); q = leafAt(position.x, position.y, k * 1.05 + seed * 9.0, (0.14 + 0.08 * rnd(30.0 + k)) * gl, 0.013 * gl, 0.4, 0.3); vM = vec4(1.0, 0.0, 0.8, 0.3 + 0.7 * position.y); return; }
  float g = ease((age - 0.06 * k) / 0.5), a = k * 1.2566 + rnd(2.0) * 6.0, out_ = (k < 0.5 ? 0.15 : 0.55 + 0.35 * rnd(4.0 + k)) * H, up = H * (k < 0.5 ? 1.12 : 0.62 + 0.4 * rnd(8.0 + k));
  float t = PART(0) ? aP.y * g : g;
  vec3 c = vec3(cos(a) * out_ * t * t, up * t, sin(a) * out_ * t * t);
  if (PART(0)) { q.n = vec3(position.x, 0.0, position.z); q.p = c + q.n * 0.0042; vM = vec4(0.0, 0.0, 0.2, 0.4 + 0.6 * aP.y); return; }
  mat3 R = stand(normalize(vec3(cos(a) * 0.5, 1.0, sin(a) * 0.5 + 0.45)));
  float open = pop((age - 0.25 - 0.07 * k) / 0.55), size = iB.x * (k < 0.5 ? 1.15 : 0.85) * open;
  if (PART(3)) { q.p = c + R * (position * size * 0.17); q.n = R * position; vM = vec4(3.0, open, 0.0, 1.0); return; }
  float v = position.y, w = 0.27 * size * (v < 0.4 ? mix(0.35, 1.0, v / 0.4) : 1.0 - pow((v - 0.4) / 0.6, 1.3));
  q = petalAt(position.x, v, aP.w * 1.2566, size, w, mix(0.1, 1.25, open), 0.35, -0.35);
  q.p = c + R * q.p; q.n = R * q.n; vM = vec4(2.0, open, 1.0, 1.0);
}`,
    frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.7); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); return; }
  if (vM.x > 2.5) { alb = vec3(0.8); emit = mix(vCol, vec3(1.0, 0.95, 0.75), 0.6) * (0.9 + 1.8 * uBeat) * vM.y; return; }
  float x = abs(vUv.x * 2.0 - 1.0);
  alb = mix(vCol, vec3(1.0), 0.30) * (0.55 + 0.25 * step(0.5, vUv.x)); gloss = 0.4;
  emit = mix(vCol, vec3(1.0), 0.12) * (0.10 + 0.55 * smoothstep(0.35, 0.0, x) * (1.0 - 0.6 * vUv.y)) * (0.7 + 1.2 * uBeat) * vM.y;
}`,
  },

  // Tufts: a spray of tall grass with lit seed heads.
  tuft: {
    shape() {
      const s = new Shape();
      for (let k = 0; k < 11; k++) s.blade(2, 9, 1, 0, k, 0);
      for (let k = 0; k < 5; k++) { s.tube(3, 6, 0, k); for (let j = 0; j < 9; j++) s.ball(4, 3, 2, 0, k, j); }
      return s;
    },
    sway: 1.8,
    vert: /* glsl */`
vec3 stalk(float k, float t) { float a = k * 1.2566 + rnd(1.0) * 6.0, o = 0.36 + 0.3 * rnd(3.0 + k); return vec3(cos(a) * o * t * t, (1.25 + 0.4 * rnd(6.0 + k)) * (t - 0.16 * t * t * t), sin(a) * o * t * t) * H; }
void form(inout Pt q) {
  float k = aP.z, g = ease((age - 0.03 * k) / 0.6);
  if (PART(1)) { q = leafAt(position.x, position.y, k * 2.4 + seed * 9.0, H * (1.0 + 0.5 * rnd(20.0 + k)) * g, 0.0085, 0.86, 0.3); vM = vec4(1.0, 0.0, 0.8, 0.25 + 0.75 * position.y); return; }
  if (PART(0)) { q.n = vec3(position.x, 0.0, position.z); q.p = stalk(k, aP.y * g) + q.n * 0.0035; vM = vec4(0.0, 0.0, 0.2, 0.3 + 0.7 * aP.y); return; }
  float j = aP.w, t = 1.0 - j * 0.042, a = j * 2.4;
  float open = pop((age - 0.35 - 0.02 * j) / 0.4);
  q.p = stalk(k, t * g) + (vec3(cos(a) * 0.012, 0.0, sin(a) * 0.012) + position * vec3(0.0085, 0.015, 0.0085)) * open * (0.7 + H); q.n = position;
  vM = vec4(2.0, open, 0.6, 1.0);
}`,
    frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = green(0.8); return; }
  if (vM.x < 1.5) { alb = green(0.3 + 0.7 * vUv.y); thin = 0.9; return; }
  alb = mix(vCol, vec3(1.0, 0.9, 0.7), 0.35) * 0.6; emit = mix(vCol, vec3(1.0, 0.85, 0.55), 0.25) * (0.30 + 0.9 * uBeat) * vM.y;
}`,
  },

  // Vines: a tendril that climbs the air while a pad is held, leaves unfolding behind its lit tip, then blossom.
  // Where it has been is written to a small texture, one row for each vine.
  vine: {
    shape() {
      const s = new Shape();
      s.tube(5, 78, 0);
      for (let k = 0; k < 26; k++) s.blade(2, 5, 1, (k + 1) * 3 / 80, k, 0);
      for (let k = 0; k < 9; k++) { for (let j = 0; j < 6; j++) s.blade(2, 4, 2, (k * 8 + 7) / 80, k, j); s.ball(6, 4, 3, (k * 8 + 7) / 80, k, 0); }
      s.ball(8, 6, 4, 0, 0, 0);
      return s;
    },
    sway: 0.5,
    vert: /* glsl */`
uniform sampler2D uPaths;
vec3 path(float i) {
  i = clamp(i, 0.0, iB.x);
  float a = floor(i), f = i - a;
  vec3 p = mix(texelFetch(uPaths, ivec2(int(a), int(iB.w)), 0).xyz, texelFetch(uPaths, ivec2(int(min(a + 1.0, iB.x)), int(iB.w)), 0).xyz, f);
  float s = i * 0.30 + seed * 20.0, r = 0.075 * smoothstep(0.0, 14.0, i);
  return p + vec3(cos(s) * r, 0.0, sin(s) * r * 1.5);
}
void form(inout Pt q) {
  float i = PART(0) ? aP.y * iB.x : aP.y * 80.0;
  if (PART(4)) i = iB.x;
  float there = smoothstep(0.0, 4.0, iB.x - i);
  vec3 c = path(i), T = normalize(path(i + 0.6) - path(i - 0.6) + vec3(0.0, 1e-4, 0.0));
  mat3 M = stand(T);
  float tip = exp(-(iB.x - i) * 0.16);
  if (PART(0)) { q.n = M * vec3(position.x, 0.0, position.z); q.p = c + q.n * (0.0040 + 0.0085 * sat((iB.x - i) / 40.0)); vM = vec4(0.0, tip * iB.y + 0.16, 0.2, 1.0); return; }
  if (PART(4)) { q.p = c + position * 0.034 * iB.y * (1.0 + 0.35 * uPulse); q.n = position; vM = vec4(4.0, iB.y, 0.0, 1.0); return; }
  if (iB.x < i + 0.5) { q.p = c; return; }
  float g = pop(there), a = aP.z * 2.4 + seed * 7.0;
  if (PART(1)) {
    q = leafAt(position.x, position.y, a, (0.10 + 0.05 * rnd(5.0 + aP.z)) * g, 0.031 * g, 0.30, 0.35);
    q.p += c; vM = vec4(1.0, tip, 0.9, 1.0); return;
  }
  float open = pop(iB.z * 1.6 - aP.z * 0.07) * g;
  mat3 R = stand(normalize(vec3(cos(a), 0.5, abs(sin(a)) + 0.5)));
  float size = (0.056 + 0.022 * rnd(40.0 + aP.z)) * open;
  c += vec3(cos(a), 0.2, sin(a)) * 0.022;
  if (PART(3)) { q.p = c + R * (position * size * 0.24); q.n = R * position; vM = vec4(3.0, open, 0.0, 1.0); return; }
  float v = position.y;
  q = petalAt(position.x, v, aP.w * 1.0472, size, 0.40 * size * pow(sin(PI * min(0.97, 0.08 + 0.85 * v)), 0.6), 1.0 * open, 0.5, 0.4);
  q.p = c + R * q.p; q.n = R * q.n; vM = vec4(2.0, open, 1.0, 1.0);
}`,
    frag: LEAFY + /* glsl */`
uniform float uBeat;
void surface(inout vec3 alb, inout vec3 emit, inout float thin, inout float gloss, inout vec3 n, vec3 v, bool back) {
  if (vM.x < 0.5) { alb = mix(green(0.8), vCol * 0.5, 0.3); emit = vCol * vM.y * (0.8 + 0.7 * uBeat); return; }
  if (vM.x < 1.5) { leafSurface(alb, thin, gloss, n); alb = mix(alb, vCol * 0.35, 0.35); emit = vCol * vM.y * 0.30; return; }
  if (vM.x > 3.5) { emit = mix(vCol, vec3(1.0), 0.45) * 4.0 * vM.y; return; }
  if (vM.x > 2.5) { alb = vec3(0.6); emit = mix(vCol, vec3(1.0, 0.9, 0.6), 0.6) * (0.9 + 1.4 * uBeat) * vM.y; return; }
  alb = mix(vCol, vec3(1.0), 0.28) * 0.6; emit = vCol * (0.12 + 0.36 * (1.0 - vUv.y)) * (0.7 + 0.9 * uBeat) * vM.y;
}`,
  },
};

export const VINE_POINTS = 80, VINE_ROWS = 48;

export function createPlants(shared, { dim }) {
  const group = new THREE.Group();
  const kinds = {};
  const paths = new THREE.DataTexture(new Float32Array(VINE_POINTS * VINE_ROWS * 4), VINE_POINTS, VINE_ROWS, THREE.RGBAFormat, THREE.FloatType);
  paths.needsUpdate = true;
  const extra = { uBeat: { value: 0 }, uDim: { value: dim }, uPaths: { value: paths } };
  for (const [name, k] of Object.entries(KINDS)) {
    const g = k.shape().geometry();
    const at = {};
    for (const a of ['iPos', 'iCol', 'iA', 'iB']) { at[a] = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(a, at[a]); }
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      name, glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, ...extra },
      vertexShader: GLSL + VERT + k.vert + MAIN.replace('SWAY', k.sway.toFixed(2)), fragmentShader: FRAG.replace('SURFACE', k.frag),
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    kinds[name] = { g, at, mesh, n: 0, triangles: g.index.count / 3 };
  }
  return {
    group, kinds, extra, paths,
    begin() { for (const k of Object.values(kinds)) k.n = 0; },
    put(type, x, y, z, turn, col, seed, h, age, left, flash, b0, b1, b2, b3) {
      const k = kinds[type];
      if (!k || k.n >= MAX) return;
      const i = k.n++ * 4, { iPos, iCol, iA, iB } = k.at;
      iPos.array[i] = x; iPos.array[i + 1] = y; iPos.array[i + 2] = z; iPos.array[i + 3] = turn;
      iCol.array[i] = col.r; iCol.array[i + 1] = col.g; iCol.array[i + 2] = col.b; iCol.array[i + 3] = seed;
      iA.array[i] = h; iA.array[i + 1] = age; iA.array[i + 2] = left; iA.array[i + 3] = flash;
      iB.array[i] = b0; iB.array[i + 1] = b1; iB.array[i + 2] = b2; iB.array[i + 3] = b3;
    },
    end() {
      for (const k of Object.values(kinds)) {
        k.g.instanceCount = k.n;
        k.mesh.visible = k.n > 0;
        if (k.n) for (const a of Object.values(k.at)) { a.clearUpdateRanges(); a.addUpdateRange(0, k.n * 4); a.needsUpdate = true; }
      }
    },
  };
}

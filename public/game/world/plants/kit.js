// What every kind of plant is built with: a shape builder, and the shader pieces its two shaders may use.
import * as THREE from 'three';
import { GLSL, TALL } from '../common.js';

export { TALL };

// ---- building shapes ---------------------------------------------------------------------------
// Every vertex carries where it is on its own part (position), and aP = which part, how far along the
// stem that part sits, which copy it is, and one spare number. The kind's shader puts it in place.
export class Shape {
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

// Each kind says two things about a plant p, next to the shader that has to agree with them:
//   top(p)     how high it stands in the world: names, arriving light and shade go by it
//   show(p, o) what to draw: o.h, o.a and o.b are the shader's H, iB.x and iB.y; o.glow is the light it lays on the
//              grass, o.r how far that reaches, o.wide how broad a shade it casts
export const wildOf = p => (p.ambient ? 0.78 : 1);      // the meadow's own keep lower than what people play
export const grandOf = p => (p.ambient ? 1 : 2.1);      // the drums' plants are small ones: a player's stand out from the meadow's

// Light in a plant, k bright. A little of it is deep in colour and a lot is clear, as with an ember: so yellow fades through
// gold and amber, and never goes mustard or olive. Yellow needs it most, and blue only a touch.
export const EMBER = /* glsl */`
vec3 ember(vec3 c, float k) { return c * pow(max(c / max(max(c.r, max(c.g, c.b)), 1e-3), vec3(0.02)), vec3((0.8 + 1.5 * max(min(c.r, c.g) - c.b, 0.0)) * exp(-1.1 * k))) * k; }
`;

// ---- shader pieces every kind uses ----------------------------------------------------------------
export const VERT = /* glsl */`
in vec4 aP; in vec2 aUv;
in vec4 iPos;     // foot, turn
in vec4 iCol;     // colour, seed
in vec4 iA;       // height, age in seconds, how much of it is left (1 to 0), flash
in vec4 iB;       // the kind's own numbers
centroid out vec3 vP, vN; out vec3 vCol; centroid out vec2 vUv; out vec4 vM; out vec2 vLit;   // vLit: how alight it is, how pale; vM: material, glow, how thin it is, shade
#define PART(n) (abs(aP.x - float(n)) < 0.5)
uniform float uPxAt;
float seed, H, age;
float px() { return uPxAt * distance(uEye, iPos.xyz); }      // a pixel's width out here
vec3 nz(vec3 a) { return a / max(length(a), 1e-6); }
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
export const MAIN = /* glsl */`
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
  w += 0.018 * vec2(sin(uTime * 0.42 + seed * 40.0), cos(uTime * 0.33 + seed * 23.0));
  w *= SWAY;
  p.xz += w * up * up * reach;
  p.y -= dot(w, w) * up * up * reach * 0.4;
  vP = p + iPos.xyz; vN = n;
  // Just played, a plant blazes; in a few seconds it settles to embers. The meadow's own only glimmer.
  float lit = mix(0.56 + 2.7 * exp(-age * 0.45), (0.36 + 0.45 * exp(-age * 0.6)) * (1.0 - 0.70 * uCrowd), wild) + 0.85 * iA.w;
  vM.y *= gone * lit * mix(1.45, 0.95, wild);      // a dark night, and light belongs to what people play
  vLit = vec2(lit, mix(1.0, 0.70 - 0.28 * uCrowd, wild));
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
export const FRAG = GLSL + /* glsl */`
centroid in vec3 vP, vN; in vec3 vCol; centroid in vec2 vUv; in vec4 vM; in vec2 vLit; out vec4 o;
uniform float uDim;
SURFACE
void main() {
  vec3 v = normalize(uEye - vP), n = normalize(vN);
  float fine = exp(-2.2 * length(fwidth(n)));             // near 0 on a thing so thin that one pixel holds its whole roundness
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
  // the moon stands behind the meadow, so it draws one cool edge: along the side of a thing that is nearest to it
  vec3 side = uMoonDir - v * dot(uMoonDir, v); side /= max(length(side), 1e-3);
  float edge = 1.0 - sat(dot(n, v)), rim = edge * edge * edge * smoothstep(-0.05, 0.85, dot(n, side));
  float occ = vM.w;
  vec3 c = alb * MOONLIGHT * (moon * 1.25 + through * 1.9) * shade * occ;
  c += alb * vec3(0.10, 0.17, 0.32) * (0.50 + 0.50 * n.y) * occ;
  c += (alb + 0.02) * g.rgb * 1.5 * exp(-max(vP.y, 0.0) * 1.7) * (0.55 - 0.45 * n.y);        // light coming up off the grass
  c += MOONLIGHT * min(spec * 0.55 + rim * 0.95 * (0.30 + gloss), 0.6) * fine * shade * occ;
  c += emit;
  c += uWaveCol * washAt(vP) * 0.16 * (alb * 2.0 + 0.12);
  o = vec4(haze(c * uDim, vP), 1.0);
}`;
export const LEAFY = /* glsl */`
// A darker shade of the player's colour. Darkened alone, a pale colour turns harsh, so it keeps a little grey light too;
// and amber leans to orange as it darkens, or it would go olive.
vec3 shadeOf(vec3 c) { float grey = dot(c, vec3(0.30, 0.55, 0.15)); c.g *= 1.0 - 0.16 * sat(c.r - c.b); return c * 0.84 + 0.13 * grey * vec3(1.0, 0.92, 0.95); }
vec3 green(float t) { return mix(vec3(0.010, 0.040, 0.022), mix(vec3(0.045, 0.125, 0.062), vCol, 0.08), t); }
void leafSurface(inout vec3 alb, inout float thin, inout float gloss, inout vec3 n) {
  float x = abs(vUv.x * 2.0 - 1.0);
  float rib = smoothstep(0.10, 0.0, x), vein = smoothstep(0.80, 1.0, sin((vUv.y * 13.0 - x * 2.6) * PI * 2.0) * 0.5 + 0.5) * smoothstep(0.02, 0.2, x);
  alb = green(0.45 + 0.55 * vUv.y) * (1.0 + 0.7 * rib + 0.28 * vein);
  thin = 0.8; gloss = 0.5;
}
`;


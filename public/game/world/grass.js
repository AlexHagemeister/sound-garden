// The grass: every blade is its own leaning strip, bent by the wind, by the ground's waves, and lit
// by the moon behind it and by whatever glows near its foot.
import * as THREE from 'three';
import { GLSL, EYE, FOV, ground, noise2, fbm2 } from './common.js';

const HALF = Math.tan((FOV / 2) * Math.PI / 180) * (16 / 9);

/** One blade, `segs` pieces tall: x from -1 to 1 across, y from 0 to 1 up. */
function bladeShape(segs) {
  const p = [], ix = [];
  for (let i = 0; i < segs; i++) p.push(-1, i / segs, 0, 1, i / segs, 0);
  p.push(0, 1, 0);
  for (let i = 0; i < segs - 1; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const a = (segs - 1) * 2;
  ix.push(a, a + 1, a + 2);
  return { p: new Float32Array(p), ix };
}

export function createGrass(shared, { rng, bands }) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uGrow: { value: 0.3 }, uPxAt: { value: 0.0006 } },
    vertexShader: GLSL + /* glsl */`
in vec4 iPos;      // foot x y z, facing
in vec4 iForm;     // height, half width, lean, tone
uniform float uGrow, uPxAt;
out vec3 vCol; out float vT; out vec3 vP; out vec3 vN; out vec4 vGlow; out float vSide; out float vTone;
void main() {
  float t = position.y, side = position.x;
  vec3 foot = iPos.xyz;
  float d = distance(foot, uEye);
  float h = iForm.x * (0.72 + 0.42 * uGrow);
  vec2 face = vec2(cos(iPos.w), sin(iPos.w));
  vec2 wind = windAt(foot);
  vec2 push = pushAt(foot);
  float flut = sin(uTime * (3.1 + iForm.w * 2.0) + iPos.w * 7.0 + foot.x * 1.7) * (0.035 + 0.10 * length(wind));
  vec2 bend = vec2(-face.y, face.x) * (iForm.z + flut) + wind * 0.95 + push * 1.25;
  float b = length(bend);
  bend *= 1.35 / (1.0 + 0.55 * b);
  b = length(bend);
  // the tip travels along an arc, so a bent blade keeps its length
  vec3 p = foot;
  float s = t * t * (1.6 - 0.6 * t);
  p.xz += bend * h * s * 0.92;
  p.y += h * (t - 0.36 * min(b * b, 1.6) * t * t * (1.2 - 0.35 * t));
  float w = max(iForm.y, uPxAt * d * 0.75) * (1.0 - pow(t, 2.4)) * (0.75 + 0.5 * sqrt(t) * (1.0 - t));
  p.xz += face * side * w;
  vec3 up = normalize(vec3(bend.x * 1.6 * t, 1.0 - 0.6 * b * t, bend.y * 1.6 * t));
  vec3 n = normalize(cross(vec3(face.x, 0.0, face.y), up));
  if (dot(n, uEye - p) < 0.0) n = -n;
  vN = normalize(n + vec3(face.x, 0.0, face.y) * side * 0.55);
  vT = t; vP = p; vSide = side; vTone = iForm.w;
  vGlow = glowAt(foot + vec3(bend.x, 0.0, bend.y) * h * t * 0.4);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: GLSL + /* glsl */`
in vec3 vCol; in float vT; in vec3 vP; in vec3 vN; in vec4 vGlow; in float vSide; in float vTone; out vec4 o;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float patch_ = texture(uNoise, vP.xz * 0.045 + 0.2).r;
  vec3 root = vec3(0.004, 0.014, 0.012), tip = mix(vec3(0.030, 0.085, 0.050), vec3(0.070, 0.105, 0.060), vTone);
  tip = mix(tip, vec3(0.040, 0.075, 0.075), patch_ * 0.7);
  vec3 alb = mix(root, tip, smoothstep(0.0, 1.0, vT * (0.8 + 0.4 * patch_)));
  alb *= 1.0 - 0.22 * smoothstep(0.25, 0.0, abs(vSide));                 // the crease down the middle
  float shade = 1.0 - 0.80 * vGlow.a * (1.0 - 0.5 * vT);
  float moon = sat(dot(n, uMoonDir) * 0.5 + 0.5);
  float through = pow(sat(dot(-v, uMoonDir)), 3.0) * vT;                 // moonlight coming through the blade
  float occ = 0.07 + 0.93 * vT * vT;
  // a road of moonlight runs over the grass towards the moon
  float off = (-v.x / max(v.z, 0.05)) - uMoonDir.x / -uMoonDir.z;
  float road = exp(-off * off * 26.0) * (0.45 + 0.9 * patch_);
  vec3 h = normalize(v + uMoonDir);
  float glint = pow(sat(abs(dot(n, h))), 18.0) * vT * vT;
  vec3 col = alb * MOONLIGHT * (moon * moon * 1.0 + through * (2.0 + 4.5 * road)) * occ * shade;
  col += alb * vec3(0.16, 0.27, 0.46) * occ * (0.55 + 0.45 * n.y);
  col += vec3(0.10, 0.14, 0.20) * glint * shade * (0.35 + 3.0 * road);
  col += vec3(0.030, 0.046, 0.066) * road * pow(vT, 3.0) * shade * (0.3 + vTone);
  float tipped = vT * vT * vT;
  vec3 petalLight = vGlow.rgb / (1.0 + 0.55 * max(vGlow.r, max(vGlow.g, vGlow.b)));
  col += (alb * (0.8 + 4.6 * tipped) + 0.060 * tipped) * petalLight;      // lit by the flowers
  col += uWaveCol * washAt(vP) * (0.03 + 0.30 * vT * vT) * (0.4 + patch_);
  o = vec4(haze(col, vP), 1.0);
}`,
  });
  let blades = 0;
  for (const { from, to, n, segs, tall, wide } of bands) {
    const shape = bladeShape(segs);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(shape.p, 3));
    g.setIndex(shape.ix);
    const P = new Float32Array(n * 4), F = new Float32Array(n * 4);
    let k = 0;
    while (k < n) {
      // a clump: a few blades fanned out from nearly one foot
      const d = from + (to - from) * rng() ** 0.8;
      const cx = (rng() - 0.5) * 2 * (HALF * d * 1.24 + 0.7), cz = EYE.z - d;
      const thick = fbm2(cx * 0.55 + 40, cz * 0.55 + 40, 3);
      if (rng() > 0.35 + thick * 1.1) continue;
      const many = 2 + Math.floor(rng() * 6), high = 0.55 + 0.9 * noise2(cx * 0.9 + 9, cz * 0.9 + 3) * (0.6 + thick);
      const face = rng() * Math.PI, tone = rng();
      for (let i = 0; i < many && k < n; i++, k++) {
        const a = rng() * Math.PI * 2, r = 0.045 * Math.sqrt(rng()) * (1 + d * 0.05), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        P.set([x, ground(x, z) - 0.015, z, face + (rng() - 0.5) * 2.2], k * 4);
        F.set([tall * high * (0.55 + 0.75 * rng()), wide * (0.65 + 0.7 * rng()), (rng() - 0.35) * 0.75, Math.min(1, Math.max(0, tone * 0.7 + rng() * 0.3))], k * 4);
      }
    }
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4));
    g.setAttribute('iForm', new THREE.InstancedBufferAttribute(F, 4));
    g.instanceCount = n;
    const m = new THREE.Mesh(g, material);
    m.frustumCulled = false;
    m.renderOrder = 5;
    group.add(m);
    blades += n;
  }
  return { group, material, blades };
}

/** Wildflowers no bigger than a fingernail, thick in some places and missing in others: the meadow's own stars. */
export function createFlorets(shared, { rng, many }) {
  const p = [], ix = [];
  for (let k = 0; k < 5; k++) {                       // five petals, each a kite, round a middle
    const a = k / 5 * Math.PI * 2, b = p.length / 3, at = (r, t, y) => p.push(Math.cos(a + t) * r, y, Math.sin(a + t) * r);
    at(0.08, 0, 0); at(0.62, 0.42, 0.16); at(1, 0, 0.10); at(0.62, -0.42, 0.16);
    ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
  g.setIndex(ix);
  const P = new Float32Array(many * 4), F = new Float32Array(many * 4);
  for (let n = 0; n < many;) {
    const d = 2 + 26 * rng() ** 0.85, x = (rng() - 0.5) * 2 * (HALF * d * 1.2 + 0.7), z = EYE.z - d;
    if (fbm2(x * 0.30 + 80, z * 0.30 + 11, 3) < 0.44 + 0.20 * rng()) continue;
    P.set([x, ground(x, z), z, rng() * 6.283], n * 4);
    F.set([0.17 + 0.17 * rng(), 0.013 + 0.012 * rng(), rng(), rng()], n++ * 4);
  }
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 4));
  g.setAttribute('iForm', new THREE.InstancedBufferAttribute(F, 4));
  g.instanceCount = many;
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uPxAt: { value: 0.0006 } },
    vertexShader: GLSL + /* glsl */`in vec4 iPos, iForm; uniform float uPxAt; out vec3 vP; out vec3 vK; out vec4 vGlow;
void main() {
  float d = distance(iPos.xyz, uEye), h = iForm.x;
  vec2 bend = windAt(iPos.xyz) * 0.95 + pushAt(iPos.xyz) * 1.2 + (iForm.zw - 0.5) * 0.7;
  float size = max(iForm.y, uPxAt * d * 1.15), c = cos(iPos.w), s = sin(iPos.w);
  vec3 q = position * size; q.xz = mat2(c, s, -s, c) * q.xz;
  vec3 up = normalize(vec3(bend.x * 0.8, 1.0, bend.y * 0.8 + 0.75));     // they look up and a little our way
  vec3 a = normalize(cross(up, vec3(0.0, 0.0, 1.0))), b = cross(a, up);
  vP = iPos.xyz + vec3(bend.x * h * 0.9, h, bend.y * h * 0.9) + a * q.x + up * q.y + b * q.z;
  vK = vec3(iForm.z, length(position.xz), iForm.w); vGlow = glowAt(iPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: GLSL + /* glsl */`in vec3 vP; in vec3 vK; in vec4 vGlow; out vec4 o;
void main() {
  vec3 tint = vK.x < 0.55 ? vec3(0.50, 0.60, 0.78) : vK.x < 0.8 ? vec3(0.42, 0.34, 0.78) : vec3(0.80, 0.62, 0.30);
  vec3 c = tint * (0.10 + 0.20 * vK.y) * (0.6 + 0.6 * vK.z);
  c += vec3(0.9, 0.7, 0.3) * 0.25 * smoothstep(0.35, 0.05, vK.y);
  c += tint * vGlow.rgb * 0.55 + uWaveCol * washAt(vP) * 0.30;
  o = vec4(haze(c, vP), 1.0);
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

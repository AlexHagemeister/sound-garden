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
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uGrow: { value: 0.3 } },
    vertexShader: GLSL + /* glsl */`
in vec4 iPos;      // foot x y z, facing
in vec4 iForm;     // height, half width, lean, tone
uniform float uGrow, uPxAt;
out float vT; out vec3 vP; out vec3 vN; out vec4 vGlow; out float vSide; out float vTone;
void main() {
  float t = position.y, side = position.x;
  vec3 foot = iPos.xyz;
  vec4 seen = projectionMatrix * viewMatrix * vec4(foot, 1.0);
  if (abs(seen.x) > seen.w + 0.9 * projectionMatrix[0][0]) {       // out of the picture, even leaning: don't work it out
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vT = vSide = vTone = 0.0; vP = foot; vN = vec3(0.0, 1.0, 0.0); vGlow = vec4(0.0);
    return;
  }
  float d = distance(foot, uEye);
  float h = iForm.x * (0.72 + 0.42 * uGrow);
  vec2 face = vec2(cos(iPos.w), sin(iPos.w));
  vec2 wind = windAt(foot);
  vec2 push = pushAt(foot);
  float flut = sin(uTime * (0.85 + iForm.w * 0.6) + iPos.w * 7.0 + foot.x * 1.7) * (0.022 + 0.08 * length(wind));
  vec2 bend = vec2(-face.y, face.x) * (iForm.z + flut) + wind * 0.70 + push * 1.25;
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
in float vT; in vec3 vP; in vec3 vN; in vec4 vGlow; in float vSide; in float vTone; out vec4 o;
void main() {
  float up = sat(vT); vec4 lit = vec4(max(vGlow.rgb, 0.0), sat(vGlow.a));      // on a blade thinner than a pixel these come from outside its edges
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float patch_ = texture(uNoise, vP.xz * 0.045 + 0.2).r;
  vec3 root = vec3(0.004, 0.014, 0.012), tip = mix(vec3(0.030, 0.085, 0.050), vec3(0.070, 0.105, 0.060), vTone);
  tip = mix(tip, vec3(0.040, 0.075, 0.075), patch_ * 0.7);
  vec3 alb = mix(root, tip, smoothstep(0.0, 1.0, up * (0.8 + 0.4 * patch_)));
  alb *= 1.0 - 0.22 * smoothstep(0.25, 0.0, abs(vSide));                 // the crease down the middle
  float shade = 1.0 - 0.80 * lit.a * (1.0 - 0.5 * up);
  float moon = sat(dot(n, uMoonDir) * 0.5 + 0.5);
  float through = pow(sat(dot(-v, uMoonDir)), 3.0) * up;                 // moonlight coming through the blade
  float occ = 0.07 + 0.93 * up * up;
  // a road of moonlight runs over the grass towards the moon
  float off = (-v.x / max(v.z, 0.05)) - uMoonDir.x / -uMoonDir.z;
  float road = exp(-off * off * 26.0) * (0.45 + 0.9 * patch_);
  vec3 h = normalize(v + uMoonDir);
  float glint = pow(sat(abs(dot(n, h))), 18.0) * up * up;
  vec3 col = alb * MOONLIGHT * (moon * moon * 1.0 + through * (2.0 + 4.5 * road)) * occ * shade;
  col += alb * vec3(0.16, 0.27, 0.46) * occ * (0.55 + 0.45 * n.y) * (1.45 - 0.45 * uCrowd);      // with nobody's plants to light it, a little more of the sky does
  col += vec3(0.10, 0.14, 0.20) * glint * shade * (0.35 + 3.0 * road);
  col += vec3(0.030, 0.046, 0.066) * road * pow(up, 3.0) * shade * (0.3 + vTone);
  float tipped = up * up * up;
  float most = max(lit.r, max(lit.g, lit.b));
  vec3 petalLight = lit.rgb / (1.0 + 0.55 * most) * most / (most + 0.32);      // strong at a plant's foot, soon gone: the night stays between them
  col += (alb * (0.45 + 3.9 * tipped) + 0.050 * tipped) * petalLight;      // lit by the flowers
  col += uWaveCol * washAt(vP) * (0.03 + 0.30 * up * up) * (0.4 + patch_);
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

/**
 * Wildflowers no bigger than a fingernail, thick in some places and missing in others: the meadow's own stars.
 * Three kinds, each keeping to its own patches: an open five-petal, a little nodding cup, and a head of tiny blossoms.
 * Near ones have round, softly cupped petals; far ones, a few pixels wide, are only an outline with five round lobes.
 */
export function createFlorets(shared, { rng, many }) {
  const NEAR_TO = 10.5, PETALS = 7;
  // x across, y along, z which petal; aPart 0 petal, 1 heart, 2 stalk
  const near = { p: [], a: [], ix: [] }, far = { p: [], a: [], ix: [] };
  const vert = (to, x, y, z, part) => { to.p.push(x, y, z); to.a.push(part); return to.a.length - 1; };
  for (let k = 0; k < PETALS; k++) {
    const s = near.a.length;
    for (const v of [0, 0.36, 0.66, 0.89, 1]) for (let i = 0; i <= 2; i++) vert(near, i - 1, v, k, 0);      // closest where the end turns
    for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) { const a = s + j * 3 + i; near.ix.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  }
  const heart = vert(near, 0, 1, 0, 1);
  for (let i = 0; i < 6; i++) vert(near, Math.cos(i / 6 * Math.PI * 2), 0, Math.sin(i / 6 * Math.PI * 2), 1);
  for (let i = 0; i < 6; i++) near.ix.push(heart, heart + 1 + i, heart + 1 + (i + 1) % 6);
  const st = vert(near, -1, 0, 0, 2); vert(near, 1, 0, 0, 2); vert(near, -1, 1, 0, 2); vert(near, 1, 1, 0, 2);
  near.ix.push(st, st + 1, st + 2, st + 1, st + 3, st + 2);
  const mid = vert(far, 0, 0.10, 0, 3);
  for (let i = 0; i < 15; i++) { const a = (Math.floor(i / 3) + [0, 0.30, 0.70][i % 3]) / 5 * Math.PI * 2, r = i % 3 ? 1 : 0.60; vert(far, Math.cos(a) * r, 0.16, Math.sin(a) * r, 3); }
  for (let i = 0; i < 15; i++) far.ix.push(mid, mid + 1 + i, mid + 1 + (i + 1) % 15);

  const put = { near: { P: [], F: [] }, far: { P: [], F: [] } };
  for (let n = 0; n < many * 2; n++) {                // a try on bare ground plants nothing
    const d = 3.5 + 24.5 * rng() ** 0.85, x = (rng() - 0.5) * 2 * (HALF * d * 1.2 + 0.7), z = EYE.z - d;
    const thick = fbm2(x * 0.30 + 80, z * 0.30 + 11, 3), kind = fbm2(x * 0.45 + 7, z * 0.45 + 140, 2) + (rng() - 0.5) * 0.16;
    if (thick < 0.46 + 0.20 * rng()) continue;
    const to = d < NEAR_TO ? put.near : put.far;
    to.P.push(x, ground(x, z), z, rng() * 6.283);
    to.F.push(0.13 + 0.19 * rng(), 0.014 + 0.010 * rng(), rng(), (kind < 0.37 ? 0 : kind < 0.45 ? 1 : 2) + rng() * 0.98);
  }
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared },
    vertexShader: GLSL + /* glsl */`in vec4 iPos, iForm; in float aPart; uniform float uPxAt;
out vec3 vP, vN; out vec2 vAt; flat out vec3 vK; out vec4 vGlow;      // vAt: across and along a petal; vK: part, kind, its own number
mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
void main() {
  float d = distance(iPos.xyz, uEye), h = iForm.x, kind = floor(iForm.w), own = fract(iForm.w) / 0.98, other = iForm.z;
  if (kind > 1.5) h = h * 1.15 + 0.03;
  vec2 bend = windAt(iPos.xyz) * 0.95 + pushAt(iPos.xyz) * 1.2 + (vec2(other, own) - 0.5) * 0.9;
  float size = max(iForm.y * (kind < 0.5 ? 1.0 : kind < 1.5 ? 0.86 : 1.15), uPxAt * d * 1.15);
  vec3 foot = iPos.xyz, top_ = foot + vec3(bend.x * h * 0.9, h, bend.y * h * 0.9);
  // open flowers look up, each its own way and a little ours; cups hang over
  vec3 up = normalize(vec3(bend.x * 0.9 + (own - 0.5) * 1.3, 1.0, bend.y * 0.9 + 0.35 + 0.7 * other));
  if (kind > 0.5 && kind < 1.5) up = normalize(vec3((own - 0.5) * 1.6, 0.30 - 0.5 * other, 0.75));
  vec3 a = normalize(cross(up, vec3(0.0, 0.0, 1.0)) + vec3(1e-4, 0.0, 0.0)), b = cross(a, up);
  mat3 M = mat3(a, up, b) * turnY(iPos.w);
  vec3 q = vec3(0.0), n = vec3(0.0, 1.0, 0.0);
  vAt = vec2(position.x, position.y); vP = top_;
  if (aPart > 2.5) { q = position * size; vAt = vec2(0.0, length(position.xz)); }
  else if (aPart > 1.5) {      // the stalk
  float t = position.y;
  vP = foot + vec3(bend.x * h * 0.9 * t * t, h * t, bend.y * h * 0.9 * t * t) + vec3(position.x * max(0.0014, uPxAt * d * 0.45), 0.0, 0.0);
  n = vec3(0.0, 0.3, 1.0);
  } else if (aPart > 0.5) {      // the heart
  float r = kind < 0.5 ? 0.15 : kind < 1.5 ? 0.12 : 0.0;
  q = position * vec3(r, r * 0.8, r) * size + vec3(0.0, kind < 0.5 ? 0.05 : 0.22, 0.0) * size; n = normalize(position + vec3(0.0, 0.3, 0.0));
  } else {
  float x = position.x, v = position.y, k = position.z, wob = hash1(k * 3.1 + own * 40.0);
  float end_ = max(v - 0.60, 0.0) / 0.42, wide = mix(0.20, 1.0, smoothstep(0.0, 0.60, v)) * sqrt(1.0 - 0.94 * end_ * end_);      // narrow foot, round end
  float round_ = v - (0.10 * x * x + 0.13 * (1.0 - x * x) * step(0.45, fract(own * 5.0)) * step(kind, 0.5)) * smoothstep(0.80, 1.0, v);      // and some are notched, like a primrose
  if (kind < 1.5) {
    if (k > 4.5) { x = 0.0; round_ = 0.0; }                                 // these have five; the spare two shrink to nothing
    float phi = (k + 0.18 * (wob - 0.5)) * 1.25664, open = kind < 0.5 ? 1.12 + 0.30 * (wob - 0.5) : 0.42, lip = kind < 0.5 ? 0.50 : 0.95 * v;
    vec3 o_ = vec3(cos(phi), 0.0, sin(phi)), sd = vec3(-o_.z, 0.0, o_.x);
    float an = open + lip * v - (kind < 0.5 ? 0.35 : 0.0) * (1.0 - v);
    vec3 N = normalize(vec3(0.0, sin(an), 0.0) - o_ * cos(an));
    float w = wide * (kind < 0.5 ? 0.43 : 0.47);
    q = (o_ * (0.10 + round_ * sin(open + 0.5 * lip * v)) + vec3(0.0, round_ * cos(open + 0.5 * lip * v), 0.0) + sd * x * w + N * (x * x * w * 0.34 + 0.05 * sin(v * 5.0 + wob * 9.0) * x)) * size * (0.88 + 0.24 * wob);
    n = normalize(N - sd * x * 0.55);
  } else {                                                                  // a shallow dome of seven tiny blossoms
    float phi = k * 1.0472 + own * 6.0, out_ = k > 5.5 ? 0.0 : 0.66 + 0.22 * wob;
    vec3 mid = vec3(cos(phi) * out_, 0.34 - 0.34 * out_ * out_, sin(phi) * out_);
    float s = (v - 0.5) * 2.0, w = sqrt(max(1.0 - s * s * 0.70, 0.0));
    q = (mid + (turnY(wob * 6.0) * vec3(x * w, 0.0, s) + vec3(0.0, 0.30 * (x * x + s * s), 0.0)) * 0.40) * size;
    n = normalize(mid + vec3(0.0, 0.7, 0.0) - vec3(x, 0.0, s) * 0.5); vAt.x = x * w;
  }
  }
  if (aPart < 1.5 || aPart > 2.5) { vP += M * q; n = M * n; }
  vN = n; vK = vec3(aPart, kind, own); vGlow = glowAt(foot);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: GLSL + /* glsl */`in vec3 vP, vN; in vec2 vAt; flat in vec3 vK; in vec4 vGlow; out vec4 o;
void main() {
  float x = clamp(abs(vAt.x), 0.0, 1.0), t = clamp(vAt.y, 0.0, 1.0);
  vec3 v = normalize(uEye - vP), n = vN / max(length(vN), 1e-5);
  if (dot(n, v) < 0.0) n = -n;
  vec3 tint = vK.y < 0.5 ? mix(vec3(0.62, 0.72, 0.92), vec3(0.72, 0.60, 0.92), step(0.62, vK.z)) : vK.y < 1.5 ? mix(vec3(0.38, 0.36, 0.86), vec3(0.52, 0.34, 0.80), vK.z) : mix(vec3(0.78, 0.84, 0.88), vec3(0.88, 0.80, 0.52), step(0.80, vK.z));
  tint *= 0.78 + 0.44 * fract(vK.z * 7.3);                                  // no two quite alike
  vec3 warm = vec3(1.0, 0.70, 0.32);
  float moon = sat(dot(n, uMoonDir) * 0.45 + 0.55), low = smoothstep(0.02, 0.22, vP.y);
  vec3 c;
  if (vK.x > 2.5) c = tint * (0.17 + 0.20 * t) * (0.7 + 0.5 * vK.z) + warm * 0.16 * smoothstep(0.55, 0.0, t) * step(vK.y, 0.5);
  else if (vK.x > 1.5) c = vec3(0.012, 0.030, 0.020);
  else if (vK.x > 0.5) c = warm * (0.10 + 0.34 * n.y * n.y);
  else if (vK.y > 1.5) {      // one of the little blossoms in a head: four round petals about a dark eye
  vec2 q = vec2(vAt.x, t * 2.0 - 1.0); float r = length(q), lobes = abs(q.x * q.y) * 2.0 / max(r * r, 1e-4), edge = 1.0 - 0.42 * lobes * lobes;
  if (r > edge) discard;
  c = tint * (0.07 + 0.40 * moon) * (0.45 + 0.55 * smoothstep(0.05, 0.60, r)) * (1.0 - 0.45 * lobes * lobes * r) * (1.0 - 0.45 * smoothstep(edge - 0.22, edge, r)) + warm * 0.13 * smoothstep(0.22, 0.05, r);
  } else {
  // thin petals: a deeper foot, faint lines running up out of it, and an edge that lets a little more light by
  float lines = 0.5 + 0.5 * cos(vAt.x * 15.0 * (1.0 - 0.35 * t)), seen = 1.0 - smoothstep(0.25, 0.9, fwidth(vAt.x) * 6.0);
  c = tint * (0.06 + 0.44 * moon * moon) * mix(0.42, 1.0, smoothstep(0.05, 0.75, t)) * (1.0 - 0.22 * lines * seen * smoothstep(1.0, 0.4, t)) * (0.86 + 0.22 * x * x) + warm * 0.10 * exp(-t * 8.0);
  }
  c *= 0.55 + 0.70 * low;                                                   // sunk in the grass, they darken
  c += (tint * 0.5 + 0.05) * vGlow.rgb * 0.75 * step(vK.x, 1.5) + tint * vGlow.rgb * 0.45 * step(2.5, vK.x) + uWaveCol * washAt(vP) * 0.24 * step(0.02, tint.r - step(1.5, vK.x) * step(vK.x, 2.5));
  o = vec4(haze(c, vP), 1.0);
}`,
  });
  const group = new THREE.Group();
  for (const [shape, { P, F }] of [[near, put.near], [far, put.far]]) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(shape.p), 3));
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(shape.a), 1));
    g.setIndex(shape.ix);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(P), 4));
    g.setAttribute('iForm', new THREE.InstancedBufferAttribute(new Float32Array(F), 4));
    g.instanceCount = P.length / 4;
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    group.add(mesh);
  }
  return group;
}

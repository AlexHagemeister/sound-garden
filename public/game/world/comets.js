// The light of a note on its way: it leaves the plant, winds up into the sky or across to the old tree, and
// draws a tail behind it. Each is one ribbon, written once; the shader works out the rest from its age.
import * as THREE from 'three';
import { GLSL } from './common.js';

const STEPS = 40;

export function createComets(shared, { max = 640 }) {
  const g = new THREE.InstancedBufferGeometry();
  const at = [], index = [];
  for (let i = 0; i <= STEPS; i++) at.push(i / STEPS, -1, 0, i / STEPS, 1, 0);      // how far back along the tail, which side
  for (let i = 0; i < STEPS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.instanceCount = max;
  const make = () => new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const from = make(), to = make(), col = make();
  for (let i = 0; i < max; i++) { from.array[i * 4 + 3] = -1e6; to.array[i * 4 + 3] = 1; }
  g.setAttribute('aFrom', from); g.setAttribute('aTo', to); g.setAttribute('aCol', col);
  const px = { value: 1080 };
  const m = new THREE.ShaderMaterial({ name: 'comets',
    glslVersion: THREE.GLSL3, uniforms: { ...shared, uPxH: px }, side: THREE.DoubleSide,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: GLSL + /* glsl */`
in vec4 aFrom, aTo, aCol;           // where and when it left; where it is going and how long it takes; colour, chance
uniform float uPxH; out vec3 vC; out vec2 vAt_; out float vSeed, vTip;
vec3 way(float k) {
  float e = k * k * (1.6 - 0.6 * k), turn = k * 8.0 + aCol.a * 6.28;
  vec3 p = mix(aFrom.xyz, aTo.xyz, vec3(e * e, e, e * e));
  p.y += aTo.y < 6.0 ? 2.1 * sin(PI * e) : 0.0;      // up and over to the tree
  return p + (vec3(cos(turn), 0.25 * sin(turn * 0.7), sin(turn)) - vec3(cos(aCol.a * 6.28), 0.25 * sin(aCol.a * 4.4), sin(aCol.a * 6.28))) * 0.62 * k * (1.0 - k * k);
}
void main() {
  float k = (uTime - aFrom.w) / aTo.w, tail = 0.150 * smoothstep(0.0, 0.35, k);
  if (k <= 0.0 || k >= 1.10) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec3(0.0); vAt_ = vec2(0.0); vSeed = vTip = 0.0; return; }
  float here = clamp(k - position.x * tail, 0.0, 1.0);
  vec3 p = way(here), d = way(min(here + 0.004, 1.004)) - way(here - 0.004);
  vec4 v = viewMatrix * vec4(p, 1.0);
  vec3 dir = (viewMatrix * vec4(d, 0.0)).xyz;
  vec2 side = normalize(vec2(-dir.y, dir.x) + 1e-6);
  float pix = max(-v.z, 0.4) / (uPxH * projectionMatrix[1][1]);           // how big a pixel is out there
  float wide = 0.060 * (1.0 - 0.75 * position.x), least = pix * 2.2;
  v.xy += side * position.y * max(wide, least);
  // the head is round: the ribbon starts one half width ahead of it, and vTip says how far back from there a point is
  if (position.x == 0.0) { v.xy += normalize(dir.xy + 1e-6) * max(wide, least); vTip = 0.0; }
  else vTip = 1.0 + length((viewMatrix * vec4(way(clamp(k, 0.0, 1.0)), 1.0)).xy - (viewMatrix * vec4(p, 1.0)).xy) / max(0.060, least);
  gl_Position = projectionMatrix * v;
  float fade = smoothstep(0.0, 0.04, k) * (1.0 - smoothstep(0.90, 1.0, here)) * (1.0 - smoothstep(1.0, 1.10, k));
  float thin = 1.0 - position.x;
  fade *= aTo.y > 6.0 ? 1.0 - 0.70 * smoothstep(4.0, 8.5, p.y) : 1.0;            // it thins out as it nears the ridge; the aurora takes over
  vC = aCol.rgb * 1.35 * fade * thin * thin * min(1.0, wide / least + 0.25);
  vAt_ = vec2(position.x, position.y); vSeed = aCol.a * 57.0 + here * 34.0;
}`,
    fragmentShader: /* glsl */`precision highp float;
in vec3 vC; in vec2 vAt_; in float vSeed, vTip; out vec4 o;
void main() {
  vec2 vAt = clamp(vAt_, vec2(0.0, -1.0), vec2(1.0));       // a sliver thinner than a pixel reads far outside its own edges
  float r = min(length(vec2(vAt.y, clamp(1.0 - vTip, 0.0, 1.0))), 1.0), core = exp(-r * r * 14.0), halo = (1.0 - r) * (1.0 - r);
  float head = exp(-vAt.x * 11.0);
  float broken = mix(1.0, 0.35 + 0.65 * smoothstep(-0.5, 0.7, sin(vSeed) + 0.6 * sin(vSeed * 2.7 + 1.0)), smoothstep(0.08, 0.5, vAt.x));   // the tail comes apart into embers
  o = vec4(vC * (core * (0.9 + 3.2 * head) + halo * 0.28) * broken + vec3(1.0) * dot(vC, vec3(0.33)) * core * head * 1.6, 1.0);
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = 62;
  let head = 0, first = -1, count = 0, all = false;
  const until = new Float32Array(max);
  return {
    mesh, px,
    send(a, b, life, c, bright, born, chance) {
      const i = head, j = i * 4;
      from.array[j] = a.x; from.array[j + 1] = a.y; from.array[j + 2] = a.z; from.array[j + 3] = born;
      to.array[j] = b.x; to.array[j + 1] = b.y; to.array[j + 2] = b.z; to.array[j + 3] = life;
      col.array[j] = c.r * bright; col.array[j + 1] = c.g * bright; col.array[j + 2] = c.b * bright; col.array[j + 3] = chance;
      until[i] = born + life * 1.10;
      if (first < 0) first = i;
      count++;
      head = (head + 1) % max;
    },
    flush() {
      if (first < 0) return;
      const whole = all || first + count > max;
      all = false;
      for (const a of [from, to, col]) { a.clearUpdateRanges(); if (!whole) a.addUpdateRange(first * 4, count * 4); a.needsUpdate = true; }
      first = -1; count = 0;
    },
    /** The clock has been set back by `by` seconds: everything in the air stays where it is. */
    shift(by) { for (let i = 0; i < max; i++) { from.array[i * 4 + 3] -= by; until[i] -= by; } all = true; from.clearUpdateRanges(); from.needsUpdate = true; },
    alive(now) { let n = 0; for (const u of until) if (u > now) n++; return n; },
  };
}

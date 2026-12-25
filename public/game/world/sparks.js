// Everything small that flies: pollen thrown up by drums, seeds drifting off the lilies, and the fireflies. A spark is written once, when it is thrown; from then on the
// shader works out where it is from its age.
import * as THREE from 'three';
import { GLSL, EYE } from './common.js';

const FRAG = /* glsl */`
in vec4 vC; in float vSoft; out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q);
  if (r > 1.0) discard;
  float core = exp(-r * 22.0), halo = (1.0 - r) * (1.0 - r);
  o = vec4(vC.rgb * (core * 3.6 + halo * vSoft * 1.45) * vC.a, 1.0);
}`;
const additive = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

export const POLLEN = 0, SEED = 1, RISE = 2, SPROUT = 3, FLARE = 4;

export function createSparks(shared, { max = 8192, flies = 170, rng }) {
  const px = { value: 1080 };
  const g = new THREE.BufferGeometry();
  const at = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const vel = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const col = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const kind = new THREE.BufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < max; i++) at.array[i * 4 + 3] = -1e6;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  g.setAttribute('aAt', at); g.setAttribute('aVel', vel); g.setAttribute('aCol', col); g.setAttribute('aKind', kind);
  const m = new THREE.ShaderMaterial({ name: 'sparks',
    glslVersion: THREE.GLSL3, uniforms: { ...shared, uPxH: px }, ...additive,
    vertexShader: GLSL + /* glsl */`
in vec4 aAt, aVel, aCol; in vec2 aKind;     // where and when; which way and how long; colour and size; kind, chance
uniform float uPxH; out vec4 vC; out float vSoft;
void main() {
  float t = uTime - aAt.w, k = t / aVel.w;
  if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec4(0.0); vSoft = 0.0; return; }
  vec3 p = aAt.xyz; float a = 1.0, size = aCol.a; vSoft = 0.22;
  float ph = aKind.y * 6.28, hot = 0.0;
  if (aKind.x < 0.5) {            // pollen: thrown, slowed by the air, falling
    float s = (1.0 - exp(-2.2 * t)) / 2.2;
    p += aVel.xyz * s; p.y -= 0.30 * t * t * 0.5;
    p.xz += windAt(p).xy * t * 0.35;
    a = min(1.0, t * 14.0) * (1.0 - k) * (0.65 + 0.35 * sin(t * 7.0 + ph));
  } else if (aKind.x > 3.5) {     // a plant arrives: a white-hot point of light that climbs its stem, spending itself on the way
    p.y += aVel.y * (1.0 - exp(-t * 2.6)) / (1.0 - exp(-2.6 * aVel.w));
    a = min(1.0, t * 6.0) * sq(1.0 - k); size *= 1.0 - 0.75 * smoothstep(0.0, 0.55, k); vSoft = 0.12; hot = 1.0;
  } else if (aKind.x > 2.5) {     // and motes of its colour wind up round it from the grass (aVel: how wide, how high)
    float e = 1.0 - sq(1.0 - k), turn = ph + t * (1.5 + 0.7 * fract(ph * 3.7));
    p += vec3(cos(turn), 0.0, sin(turn)) * aVel.x * (1.0 - 0.45 * e + 0.5 * k * k);
    p.y += aVel.y * e;
    a = smoothstep(0.0, 0.08, k) * smoothstep(1.0, 0.45, k) * (0.62 + 0.38 * sin(t * 5.0 + ph * 5.0)); vSoft = 0.30;
  } else if (aKind.x > 1.5) {     // the end of a song: up off the meadow, gathering into one river that bends towards the moon
    float e = k * k * (3.0 - 2.0 * k), lane = (aKind.y - 0.5) * (1.0 + 3.0 * e) + 0.6 * sin(k * 7.0 + ph * 3.0);
    vec3 mid = vec3(-1.5 + lane * 1.4, 4.4 + 1.4 * sin(ph * 5.0), -11.0 + lane), end = uEye + normalize(uMoonDir) * 58.0 + vec3(lane * 1.6, lane * 0.9, 0.0);
    p = mix(mix(p, mid, e), mix(mid, end, e), e);
    p.x += sin(t * 1.3 + ph * 2.0) * 0.25 * k; p.y += cos(t * 1.1 + ph * 4.0) * 0.18 * k;
    a = smoothstep(0.0, 0.05, k) * smoothstep(1.0, 0.80, k) * (0.65 + 0.35 * sin(t * 3.0 + ph * 7.0)); size *= 1.0 + 2.6 * e;
  } else {                       // a seed: drifts up and away, turning
    p += aVel.xyz * t; p.x += sin(t * 1.5 + ph) * 0.10 * t * 0.5; p.z += cos(t * 1.2 + ph) * 0.07 * t * 0.5;
    p.xz += windAt(p).xy * t * 0.22;
    a = smoothstep(0.0, 0.14, k) * smoothstep(1.0, 0.45, k) * (0.6 + 0.4 * sin(t * 3.4 + ph));
  }
  vec4 v = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * v;
  float s = size * uPxH * projectionMatrix[1][1] / max(-v.z, 0.4);
  gl_PointSize = clamp(s, 2.0, aKind.x > 3.5 ? 420.0 : 160.0);
  vC = vec4(mix(aCol.rgb, vec3(dot(aCol.rgb, vec3(0.6))), 0.30 * hot), a * min(1.0, s * s / 4.0));
}`,
    fragmentShader: 'precision highp float;' + FRAG,
  });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false; points.renderOrder = 60;

  // fireflies: each wanders its own small orbit over the grass and blinks in its own time
  const fg = new THREE.BufferGeometry();
  const fp = new Float32Array(flies * 3), fr = new Float32Array(flies * 4);
  for (let i = 0; i < flies; i++) {
    const d = 2.6 + 19 * rng() ** 1.3;
    fp.set([(rng() - 0.5) * d * 1.35, 0.15 + 1.25 * rng() ** 1.6, EYE.z - d], i * 3);
    fr.set([rng(), rng(), rng(), i / flies], i * 4);
  }
  fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  fg.setAttribute('aR', new THREE.BufferAttribute(fr, 4));
  const fm = new THREE.ShaderMaterial({ name: 'fireflies',
    glslVersion: THREE.GLSL3, uniforms: { ...shared, uPxH: px, uMany: { value: 0.3 }, uKick: { value: 0 } }, ...additive,
    vertexShader: GLSL + /* glsl */`
in vec4 aR; uniform float uPxH, uMany, uKick; out vec4 vC; out float vSoft;
void main() {
  float t = uTime * (0.20 + 0.28 * aR.x) + aR.y * 90.0;
  vec3 p = position + vec3(sin(t * 0.7) * 0.7 + sin(t * 1.9 + 2.0) * 0.22, sin(t * 0.9 + aR.z * 7.0) * 0.20 + sin(t * 2.3) * 0.06, cos(t * 0.6 + 1.0) * 0.6);
  p.xz += windAt(p).xy * 0.35;
  float blink = pow(max(0.0, sin(uTime * (0.35 + aR.x * 0.55) + aR.z * 40.0)), 3.0);
  float on = smoothstep(uMany + 0.05, uMany - 0.05, aR.w);
  vec4 v = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * v;
  float s = 0.075 * (0.8 + 0.5 * blink + 0.3 * uPulse) * uPxH * projectionMatrix[1][1] / max(-v.z, 0.5);
  float near = smoothstep(5.0, 2.5, -v.z);                 // one right by the eye stays small and dim, or it would pass for something played
  gl_PointSize = clamp(s * (1.0 - 0.5 * near), 2.0, 90.0) * step(0.01, on);
  vC = vec4(vec3(0.72, 1.0, 0.28), on * (0.05 + blink * 0.95 + uKick * 0.25) * min(1.0, s * s / 6.0) * (1.0 - 0.5 * near)); vSoft = 0.18;
}`,
    fragmentShader: 'precision highp float;' + FRAG,
  });
  const fireflies = new THREE.Points(fg, fm);
  fireflies.frustumCulled = false; fireflies.renderOrder = 61;

  let head = 0, first = -1, count = 0, all = false;
  const until = new Float32Array(max);
  return {
    points, fireflies, px, flies: fm.uniforms,
    throw_(k, x, y, z, vx, vy, vz, life, c, bright, size, born) {
      const i = head, j = i * 4;
      at.array[j] = x; at.array[j + 1] = y; at.array[j + 2] = z; at.array[j + 3] = born;
      vel.array[j] = vx; vel.array[j + 1] = vy; vel.array[j + 2] = vz; vel.array[j + 3] = life;
      col.array[j] = c.r * bright; col.array[j + 1] = c.g * bright; col.array[j + 2] = c.b * bright; col.array[j + 3] = size;
      kind.array[i * 2] = k; kind.array[i * 2 + 1] = rng();
      until[i] = born + life;
      if (first < 0) first = i;
      count++;
      head = (head + 1) % max;
    },
    flush() {
      if (first < 0) return;
      const whole = all || first + count > max;
      all = false;
      for (const a of [at, vel, col, kind]) { a.clearUpdateRanges(); if (!whole) a.addUpdateRange(first * a.itemSize, count * a.itemSize); a.needsUpdate = true; }
      first = -1; count = 0;
    },
    /** The clock has been set back by `by` seconds: everything in the air stays where it is. */
    shift(by) { for (let i = 0; i < max; i++) { at.array[i * 4 + 3] -= by; until[i] -= by; } at.clearUpdateRanges(); at.needsUpdate = true; all = true; },
    alive(now) { let n = 0; for (const u of until) if (u > now) n++; return n; },
  };
}

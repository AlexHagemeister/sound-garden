// A skein of geese that crosses the sky now and then, dark against the aurora and the moon. Nobody plays them.
import * as THREE from 'three';
import { GLSL } from './common.js';

export function createBirds(shared, { rng, many = 11 }) {
  const g = new THREE.InstancedBufferGeometry();
  // one bird, flying towards +x, wings along z: a long neck, a body, and wings in two joints (aWing: how far along the wing)
  const p = [], ix = [];
  const wing = [];
  const v = (x, y, z, w) => { p.push(x, y, z); wing.push(w); return wing.length - 1; };
  const nose = v(0.62, 0.05, 0, 0), a = v(0.12, 0.05, 0.055, 0), b = v(0.12, 0.05, -0.055, 0), u = v(0.05, 0.10, 0, 0), l = v(0.05, -0.07, 0, 0), tail = v(-0.42, 0.02, 0, 0);
  ix.push(nose, a, u, nose, u, b, nose, l, a, nose, b, l, tail, u, a, tail, b, u, tail, a, l, tail, l, b);
  for (const s of [1, -1]) {
    const r0 = v(0.15, 0.03, 0.04 * s, 0), r1 = v(-0.14, 0.03, 0.04 * s, 0), m0 = v(0.17, 0.03, 0.42 * s, 0.5), m1 = v(-0.12, 0.03, 0.42 * s, 0.5), t = v(-0.10, 0.03, 0.95 * s, 1);
    ix.push(r0, r1, m0, m0, r1, m1, m0, m1, t);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setIndex(ix);
  const at = new Float32Array(many * 4);
  for (let i = 0; i < many; i++) {                 // a ragged V with one long arm
    const arm = i % 3 === 2 ? -1 : 1, n = arm < 0 ? (i + 1) / 3 : Math.ceil(i * 2 / 3);
    at.set([-n * 1.25 + (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.35, arm * n * 1.05 + (rng() - 0.5) * 0.4, rng()], i * 4);
  }
  g.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4));
  g.instanceCount = many;
  const m = new THREE.ShaderMaterial({ name: 'birds',
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uFrom: { value: new THREE.Vector4(0, -200, 0, 1) } },
    vertexShader: GLSL + /* glsl */`
in vec4 iAt; in float aWing; uniform vec4 uFrom; out vec3 vP;      // where the first bird is, and which way they fly
void main() {
  vec3 p = position; float w = aWing;
  float t = uTime * 3.8 + iAt.w * 6.0 - iAt.x * 0.4, beat = sin(t), lag = sin(t - 1.0);
  p.y += w * 0.55 * beat * (0.75 + 0.25 * w) + w * w * 0.22 * lag;
  p.z *= 1.0 - 0.14 * w * abs(beat);
  p.y += -0.03 * beat;
  vec4 seen = projectionMatrix * viewMatrix * vec4(uFrom.xyz + iAt.xyz * vec3(uFrom.w, 1.0, 1.0), 1.0);
  p *= smoothstep(-0.92, -0.70, seen.x / seen.w);          // they come out of the distance beside the players' names, not through them
  p += iAt.xyz + vec3(0.0, 0.18 * sin(uTime * 0.5 + iAt.w * 9.0), 0.0);
  p.x *= uFrom.w;
  vP = uFrom.xyz + p;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: GLSL + /* glsl */`
in vec3 vP; out vec4 o;
void main() { vec3 d = normalize(vP - uEye); o = vec4(air(d) * 0.30 + vec3(0.004, 0.007, 0.014), 1.0); }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = 12;
  let began = -1e3, way = 1, high = 17, next = 14 + rng() * 10;
  const TIME = 52, FAR = 62;
  return {
    mesh,
    /** Where they are now; a new skein sets out every minute or two. */
    fly(now) {
      if (now > next) { began = now; way = rng() < 0.6 ? 1 : -1; high = 14.5 + rng() * 4; next = now + TIME + 45 + rng() * 60; }
      const k = (now - began) / TIME, there = k >= 0 && k <= 1;
      if (there) m.uniforms.uFrom.value.set(way * (-56 + 124 * k), high + 2.5 * k, -FAR, way);
      else m.uniforms.uFrom.value.set(0, -200, 0, 1);
    },
  };
}

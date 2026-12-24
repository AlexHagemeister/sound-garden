// The nearest grass: a few dark, soft blades and seed heads leaning into the bottom corners, close to the eye and
// out of its focus. They are laid over the finished picture, so neither mist nor bloom touches them.
import * as THREE from 'three';
import { GLSL } from './common.js';

export function createForeground(shared, { rng, many = 46 }) {
  const SEG = 10, p = [], ix = [];
  for (let i = 0; i <= SEG; i++) p.push(-1, i / SEG, 0, 1, i / SEG, 0);
  for (let i = 0; i < SEG; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(ix);
  const at = new Float32Array(many * 4), b = new Float32Array(many * 4);
  const all = Array.from({ length: many }, (_, i) => {
    const side = i % 5 < 3 ? -1 : 1, near = rng() ** 1.4;        // more of it on the left; the right has the code to scan
    return { far: 2.0 - 0.95 * rng(), x: side * (1.14 - 0.46 * near), tall: (0.12 + 0.20 * rng()) * (1.15 - 0.80 * near) * (side > 0 ? 0.75 : 1), lean: -side * (0.02 + 0.12 * rng()) + (rng() - 0.5) * 0.10, wide: 0.0045 + 0.0075 * rng(), head: rng() < 0.22 ? 1 : 0, chance: rng() };
  }).sort((q, r) => r.far - q.far);
  all.forEach((q, i) => { at.set([q.x, q.far, q.tall, q.lean], i * 4); b.set([q.wide, q.head, q.chance, 0], i * 4); });
  g.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4));
  g.instanceCount = many;
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
    uniforms: { ...shared, uTan: { value: new THREE.Vector2(0.58, 0.32) }, uDrift: { value: new THREE.Vector3() }, uShow: { value: 1 } },
    vertexShader: GLSL + /* glsl */`
in vec4 iAt, iB; uniform vec2 uTan; uniform vec3 uDrift; out vec2 vQ; out vec3 vK; out float vSoft;
void main() {
  // in the eye's own space: x as a share of the view's half width, rising from just under the bottom edge
  float far = iAt.y, y = position.y;
  vec3 foot = vec3(iAt.x * uTan.x * far - uDrift.x, -uTan.y * far * 1.12 - uDrift.y, -far);
  vec2 w = windAt(vec3(foot.x * 3.0, 0.0, 2.0 + iB.z * 4.0));
  float bend = iAt.w + w.x * 0.10 + 0.012 * sin(uTime * (0.9 + iB.z) + iB.z * 40.0);
  vec3 c = foot + vec3(bend * y * y, iAt.z * far * (y - 0.18 * abs(bend) * y * y), 0.0);
  vec2 d = normalize(vec2(2.0 * bend * y, iAt.z * far));
  float blur = 0.0036 * (2.6 - far);                       // the closer, the softer
  float body = iB.x * (1.0 - y * y * 0.92);
  if (iB.y > 0.5) body = 0.0018 + 0.0085 * smoothstep(0.70, 0.80, y) * smoothstep(1.02, 0.86, y);     // a seed head on a stalk
  c.xy += vec2(d.y, -d.x) * position.x * (body + blur);
  vQ = vec2(position.x, y); vK = vec3(iB.yz, far); vSoft = blur / (body + blur);
  gl_Position = projectionMatrix * vec4(c, 1.0);
}`,
    fragmentShader: /* glsl */`precision highp float;
in vec2 vQ; in vec3 vK; in float vSoft; out vec4 o; uniform float uShow, uPulse;
void main() {
  float e = abs(vQ.x), a = smoothstep(1.0, max(0.0, 1.0 - 2.0 * vSoft), e) * (1.0 - 0.35 * vSoft) * smoothstep(1.0, 0.93, vQ.y);
  float rim = smoothstep(0.1, 1.0, vQ.x) * smoothstep(0.15, 1.0, vQ.y);        // moonlight along its right side
  vec3 c = mix(vec3(0.010, 0.020, 0.036), vec3(0.018, 0.042, 0.052), vK.y) + vec3(0.10, 0.15, 0.22) * rim;
  o = vec4(c * uShow, a * 0.94);
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return { scene, uniforms: m.uniforms };
}

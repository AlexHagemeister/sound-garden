// Puffballs: dandelion clocks, a ball of fine glowing seeds.
import * as THREE from 'three';
import { Shape, LEAFY } from './kit.js';

export default {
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
};

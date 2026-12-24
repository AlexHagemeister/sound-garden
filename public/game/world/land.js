// The ground: the meadow underfoot, the valley beyond it, and the hills and mountains behind.
import * as THREE from 'three';
import { GLSL, EYE, ground, fbm2 } from './common.js';

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const ridge = (x, y) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { const n = 1 - Math.abs(2 * fbm2(x, y, 2) / 0.75 - 1); s += a * n * n; x = x * 2.1 + 5.2; y = y * 2.1 + 1.3; a *= 0.5; } return s; };

/** The whole land's height, hills and all. */
export function landAt(x, z) {
  const d = Math.hypot(x, EYE.z - z);
  let h = ground(x, z);
  if (d > 40) {
    const near = smooth(48, 92, d) * (1 - 0.6 * smooth(120, 170, d));
    h += near * (fbm2(x * 0.016 + 3.1, z * 0.016 + 8.2) * 23 - 3.5 + 3.5 * Math.sin(x * 0.021 + 2.2));
    h += smooth(120, 215, d) * (fbm2(x * 0.008 + 1.7, z * 0.009) * 40 - 5);
    h += smooth(230, 400, d) * (ridge(x * 0.0032 + 0.4, z * 0.0032 + 2.6) * 78 - 14);
  }
  return h;
}

export function createLand(shared, { rows = 230, cols = 240 } = {}) {
  const pos = new Float32Array(rows * cols * 3), nor = new Float32Array(rows * cols * 3);
  const idx = new Uint32Array((rows - 1) * (cols - 1) * 6);
  for (let j = 0, n = 0; j < rows; j++) {
    const d = 0.6 * (640 / 0.6) ** (j / (rows - 1));
    for (let i = 0; i < cols; i++, n += 3) {
      const u = (i / (cols - 1) - 0.5) * 2, x = u * (3 + d * 0.95), z = EYE.z - d;
      const e = Math.max(0.05, d * 0.012), h = landAt(x, z);
      const hx = landAt(x + e, z) - h, hz = landAt(x, z + e) - h, l = Math.hypot(hx / e, 1, hz / e);
      pos[n] = x; pos[n + 1] = h; pos[n + 2] = z;
      nor[n] = -hx / e / l; nor[n + 1] = 1 / l; nor[n + 2] = -hz / e / l;
    }
  }
  for (let j = 0, n = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    idx[n++] = a; idx[n++] = b; idx[n++] = c; idx[n++] = b; idx[n++] = d; idx[n++] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...shared }, side: THREE.DoubleSide,
    vertexShader: /* glsl */`out vec3 vP, vN; void main() { vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: GLSL + /* glsl */`
in vec3 vP, vN; out vec4 o;
void main() {
  float d = length(vP - uEye);
  vec3 n = normalize(vN);
  float a = texture(uNoise, vP.xz * 0.035).r, b = texture(uNoise, vP.xz * 0.37).g, c2 = texture(uNoise, vP.xz * 0.0071 + 0.3).b;
  n = normalize(n + vec3(b - 0.5, 0.0, a - 0.5) * 0.5);
  vec3 alb = mix(vec3(0.010, 0.026, 0.017), vec3(0.030, 0.056, 0.034), a) * (0.6 + 0.7 * b);
  alb = mix(alb, vec3(0.012, 0.026, 0.024) * (0.6 + c2), smoothstep(40.0, 90.0, d));       // woods on the hills
  alb = mix(alb, vec3(0.055, 0.066, 0.085), smoothstep(260.0, 330.0, d) * smoothstep(0.55, 0.85, n.y + 0.4 * b));   // bare rock and snow far off
  vec4 glow = glowAt(vP);
  float moon = pow(sat(dot(n, uMoonDir) * 0.6 + 0.4), 2.0);
  float graze = pow(1.0 - sat(dot(n, normalize(uEye - vP))), 3.0);
  vec3 col = alb * (MOONLIGHT * (moon * 1.5 + graze * 0.9) * (1.0 - 0.75 * glow.a) + vec3(0.12, 0.20, 0.36) * (0.4 + 0.6 * n.y));
  col += alb * glow.rgb * 9.0;
  col += uWaveCol * washAt(vP) * 0.10 * (0.4 + b);
  o = vec4(haze(col, vP), 1.0);
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

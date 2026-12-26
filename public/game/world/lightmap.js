// A small picture of the meadow from straight above, painted afresh each frame: where plants glow, where
// notes have just landed, the rings that run out from drums, and the soft shade plants cast away from the
// moon. The grass, the ground, the plants and the mist all read it, so one flower lights everything round it.
import * as THREE from 'three';
import { MAP, MOON_DIR } from './common.js';
import { LIGHTS as MAX } from './limits.js';

export function createLightMap(shared, { width = 512, height = 352 } = {}) {
  const opts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
  const light = new THREE.WebGLRenderTarget(width, height, opts);
  const push = new THREE.WebGLRenderTarget(width >> 1, height >> 1, { ...opts });
  shared.uLight.value = light.texture;
  shared.uPush.value = push.texture;
  const cam = new THREE.Camera();
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);     // x, z, half length, half width
  const col = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);    // rgb light, shade
  const kind = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);   // 0 pool / 1 ring / 2 shade, turn, ring width, push
  g.setAttribute('iAt', at); g.setAttribute('iCol', col); g.setAttribute('iKind', kind);
  g.instanceCount = 0;
  const vert = /* glsl */`
in vec4 iAt, iCol, iKind; out vec2 vQ; out vec4 vC; out vec4 vK;
void main() {
  vQ = position.xy; vC = iCol; vK = iKind;
  vec2 q = position.xy * iAt.zw; float c = cos(iKind.y), s = sin(iKind.y);
  vec2 p = iAt.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  gl_Position = vec4(p.x / ${MAP.x.toFixed(1)}, (p.y - ${MAP.z0.toFixed(1)}) / ${(MAP.z1 - MAP.z0).toFixed(1)} * 2.0 - 1.0, 0.0, 1.0);
}`;
  const base = {
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, vertexShader: vert,
  };
  const paint = new THREE.ShaderMaterial({ ...base, name: 'light on the grass', fragmentShader: /* glsl */`
in vec2 vQ; in vec4 vC; in vec4 vK; out vec4 o;
void main() {
  float r = length(vQ); if (r > 1.0) discard;
  float f = 1.0 - r * r;
  if (vK.x < 0.5) { f = f * f * (0.35 + 0.65 * f * f * f); o = vec4(vC.rgb * f, vC.a * f); }
  else if (vK.x < 1.5) { float e = (r - 1.0 + vK.z * 1.6) / vK.z; f = exp(-e * e * (e > 0.0 ? 5.0 : 1.3)) * f * 2.0; o = vec4(vC.rgb * f, 0.0); }
  else { float k = vQ.x * 0.5 + 0.5; f = (1.0 - vQ.y * vQ.y) * smoothstep(0.0, 0.10, k) * (1.0 - k); o = vec4(0.0, 0.0, 0.0, vC.a * max(f, 0.0)); }
}` });
  const shove = new THREE.ShaderMaterial({ ...base, name: 'pushed grass', fragmentShader: /* glsl */`
in vec2 vQ; in vec4 vK; out vec4 o;
void main() {
  float r = length(vQ); if (r > 1.0 || vK.w == 0.0) discard;
  float e = (r - 1.0 + vK.z * 1.6) / vK.z;
  float f = vK.x < 0.5 ? (1.0 - r) * r * 4.0 : exp(-e * e * 1.6);
  o = vec4(vQ / max(r, 0.01) * f * vK.w, 0.0, 1.0);
}` });
  const sceneA = new THREE.Scene(), sceneB = new THREE.Scene();
  for (const [sc, m] of [[sceneA, paint], [sceneB, shove]]) { const q = new THREE.Mesh(g, m); q.frustumCulled = false; sc.add(q); }
  const away = Math.atan2(-MOON_DIR.z, -MOON_DIR.x);      // shade falls away from the moon

  let n = 0, over = false;
  const put = (x, z, a, b, r, gr, bl, shade, k, turn, ring, pushBy) => {
    if (n >= MAX) { if (!over) console.warn('no room for more light on the grass'); over = true; return; }      // (limits.js)
    const i = n++ * 4;
    at.array[i] = x; at.array[i + 1] = z; at.array[i + 2] = a; at.array[i + 3] = b;
    col.array[i] = r; col.array[i + 1] = gr; col.array[i + 2] = bl; col.array[i + 3] = shade;
    kind.array[i] = k; kind.array[i + 1] = turn; kind.array[i + 2] = ring; kind.array[i + 3] = pushBy;
  };
  return {
    away, cam, scenes: [sceneA, sceneB],
    begin() { n = 0; },
    pool(x, z, r, c, k, shade = 0, pushBy = 0) { put(x, z, r, r, c.r * k, c.g * k, c.b * k, shade, 0, 0, 0.3, pushBy); },
    ring(x, z, r, width, c, k, pushBy) { put(x, z, r, r, c.r * k, c.g * k, c.b * k, 0, 1, 0, Math.min(0.6, width / r), pushBy); },
    /** The long soft shade of something `tall`, starting at its foot. */
    shade(x, z, tall, wide, k) { const L = tall * 1.25; put(x + Math.cos(away) * L * 0.9, z + Math.sin(away) * L * 0.9, L, wide, 0, 0, 0, k, 2, away, 0, 0); },
    paint(renderer) {
      g.instanceCount = n;
      for (const a of [at, col, kind]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(4, n * 4)); a.needsUpdate = true; }
      renderer.setRenderTarget(light); renderer.setClearColor(0, 0); renderer.clear(true, false, false);
      renderer.render(sceneA, cam);
      renderer.setRenderTarget(push); renderer.clear(true, false, false);
      renderer.render(sceneB, cam);
    },
  };
}

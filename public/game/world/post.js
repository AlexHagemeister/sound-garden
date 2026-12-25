// From the drawn scene to the screen: mist with light in it, bloom, and the final grade.
import * as THREE from 'three';
import { GLSL } from './common.js';

const VERT = /* glsl */`out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createPost(shared, { mist = true, bloom = 6, samples = 4 }) {
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const cam = new THREE.Camera(), scene = new THREE.Scene(), quad = new THREE.Mesh(tri);
  quad.frustumCulled = false; scene.add(quad);
  const make = (name, uniforms, frag, more = {}) => new THREE.ShaderMaterial({ name, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms, vertexShader: VERT, fragmentShader: 'precision highp float;\n' + frag, ...more });
  const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };

  const main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  main.depthTexture.minFilter = main.depthTexture.magFilter = THREE.NearestFilter;
  const fog = new THREE.WebGLRenderTarget(4, 4, half);
  const mips = Array.from({ length: bloom }, () => new THREE.WebGLRenderTarget(4, 4, half));
  const ups = Array.from({ length: Math.max(0, bloom - 1) }, () => new THREE.WebGLRenderTarget(4, 4, half));

  const mistMat = make('mist', {
    ...shared, uDepth: { value: main.depthTexture }, uInvView: { value: new THREE.Matrix4() }, uTan: { value: new THREE.Vector2() }, uClip: { value: new THREE.Vector2() }, uThick: { value: 1 },
  }, GLSL + /* glsl */`
in vec2 vUv; out vec4 o;
uniform sampler2D uDepth; uniform mat4 uInvView; uniform vec2 uTan, uClip; uniform float uThick;
void main() {
  float z = textureLod(uDepth, vUv, 0.0).r;
  float eyeZ = uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x));
  vec3 ray = (uInvView * vec4((vUv * 2.0 - 1.0) * uTan, -1.0, 0.0)).xyz;
  float len = length(ray); vec3 d = ray / len;
  float far = min(eyeZ * len, 46.0);
  // only the air below head height and a little over holds mist
  float top = 2.6; float t0 = 1.2;
  if (uEye.y + d.y * far > top && d.y > 0.0) far = min(far, (top - uEye.y) / d.y);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 60.0), 64.0), vec2(0.06711056, 0.00583715))));
  float phase = 0.35 + 1.5 * pow(max(dot(d, uMoonDir), 0.0), 5.0);
  vec3 sum = vec3(0.0); float through = 1.0;
  const float N = 14.0;
  float prev = t0;
  for (float i = 0.0; i < N; i++) {
    float e = (i + 1.0) / N, t1 = t0 + (far - t0) * e * e;
    float t = mix(prev, t1, jit), dt = t1 - prev; prev = t1;
    if (dt <= 0.0) break;
    vec3 p = uEye + d * t;
    float dist = uEye.z - p.z;
    float floor_ = smoothstep(9.0, 24.0, dist) * 0.25 - smoothstep(25.0, 62.0, dist) * 4.4;
    float y = p.y - floor_;
    vec2 q = p.xz * 0.038 + vec2(uTime * 0.0032, uTime * 0.0011);
    float n = textureLod(uNoise, q, 0.0).r * 0.65 + textureLod(uNoise, q * 3.1 + vec2(uTime * 0.004, y * 0.09), 0.0).g * 0.35;
    float wisp = smoothstep(0.42, 0.78, n);
    float dens = (0.008 + 0.100 * wisp) * (1.0 - 0.80 * smoothstep(22.0, 40.0, dist)) * exp(-max(y, 0.0) * 1.75) * smoothstep(1.0, 7.0, t) * uThick;
    vec4 g = glowAt(p);
    vec3 lit = MOONLIGHT * phase * 0.32 + vec3(0.05, 0.09, 0.17) + g.rgb * 1.1 * exp(-max(y, 0.0) * 1.3) + uWaveCol * washAt(p) * 0.55;
    float a = 1.0 - exp(-dens * dt);
    sum += through * a * lit; through *= 1.0 - a;
  }
  o = vec4(sum, through);
}`);
  const down = make('bloom, down', { uSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, /* glsl */`
in vec2 vUv; out vec4 o; uniform sampler2D uSrc; uniform vec2 uPx; uniform float uFirst;
vec3 s(float x, float y) { vec3 c = textureLod(uSrc, vUv + vec2(x, y) * uPx, 0.0).rgb; return uFirst > 0.5 ? clamp(c, 0.0, 24.0) : c; }
float w(vec3 c) { return uFirst > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b))) : 1.0; }
void main() {
  vec3 a = (s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0)) * 0.25;
  vec3 e = s(0.0, 0.0), t = s(0.0, 2.0), b = s(0.0, -2.0), l = s(-2.0, 0.0), r = s(2.0, 0.0);
  vec3 tl = s(-2.0, 2.0), tr = s(2.0, 2.0), bl = s(-2.0, -2.0), br = s(2.0, -2.0);
  vec3 q0 = a, q1 = (tl + t + l + e) * 0.25, q2 = (tr + t + r + e) * 0.25, q3 = (bl + b + l + e) * 0.25, q4 = (br + b + r + e) * 0.25;
  float w0 = 0.5 * w(q0), w1 = 0.125 * w(q1), w2 = 0.125 * w(q2), w3 = 0.125 * w(q3), w4 = 0.125 * w(q4);
  o = vec4((q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.0);
}`);
  const up = make('bloom, up', { uSrc: { value: null }, uBase: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 0.7 } }, /* glsl */`
in vec2 vUv; out vec4 o; uniform sampler2D uSrc, uBase; uniform vec2 uPx; uniform float uK;
vec3 s(float x, float y) { return textureLod(uSrc, vUv + vec2(x, y) * uPx, 0.0).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 4.0 + (s(1.0, 0.0) + s(-1.0, 0.0) + s(0.0, 1.0) + s(0.0, -1.0)) * 2.0 + s(1.0, 1.0) + s(-1.0, 1.0) + s(1.0, -1.0) + s(-1.0, -1.0);
  o = vec4(mix(textureLod(uBase, vUv, 0.0).rgb, c / 16.0, uK), 1.0);
}`);
  const final = make('final grade', {
    uScene: { value: main.texture }, uFog: { value: fog.texture }, uBloom: { value: null }, uFogPx: { value: new THREE.Vector2() }, uDepth: { value: main.depthTexture }, uClip: mistMat.uniforms.uClip, uMist: { value: mist ? 1 : 0 },
    uBloomK: { value: bloom ? 0.13 : 0 }, uExposure: { value: 1.02 }, uShow: { value: 1 }, uTime: shared.uTime, uAspect: { value: 1.78 },
  }, /* glsl */`
in vec2 vUv; out vec4 o;
uniform sampler2D uScene, uFog, uBloom, uDepth; uniform vec2 uFogPx, uClip;
float far_(vec2 uv) { return uClip.x * uClip.y / (uClip.y - textureLod(uDepth, uv, 0.0).r * (uClip.y - uClip.x)); } uniform float uMist, uBloomK, uExposure, uShow, uTime, uAspect;
// the ACES film curve (Stephen Hill's fit): bright colours run to white the way they do on film
vec3 film(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
float grain(vec2 p) { vec3 a = fract(vec3(p.xyx) * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
void main() {
  vec3 c = max(textureLod(uScene, vUv, 0.0).rgb, 0.0);
  if (uMist > 0.5) {
    // the mist is worked out for one pixel in nine: each takes it from the neighbours that are as far away as it
    // is, or the mist behind a thin stem would be laid over the stem
    float here = 1.0 / far_(vUv), all = 0.0; vec4 f = vec4(0.0);
    vec2 mid = (floor(vUv / uFogPx) + 0.5) * uFogPx;
    for (float y = -1.0; y < 1.5; y++) for (float x = -1.0; x < 1.5; x++) {
      vec2 at = mid + vec2(x, y) * uFogPx, off = (at - vUv) / uFogPx;
      float k = exp(-dot(off, off) * 0.9) / (0.004 + abs(1.0 / far_(at) - here) * 2.0);
      f += textureLod(uFog, at, 0.0) * k; all += k;
    }
    f /= all;
    c = c * f.a + f.rgb;
  }
  if (uBloomK > 0.0) c = mix(c, textureLod(uBloom, vUv, 0.0).rgb, uBloomK);
  vec2 q = (vUv - 0.5) * vec2(uAspect / 1.78, 1.0);
  c *= 1.0 - 0.62 * smoothstep(0.25, 0.95, length(q * vec2(1.05, 1.15)));
  c = film(c * uExposure * uShow);
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.10);
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float n = grain(gl_FragCoord.xy + fract(floor(uTime * 12.0) * 0.713) * 311.0) + grain(gl_FragCoord.xy + fract(floor(uTime * 12.0) * 0.57) * 173.0 + 57.0) - 1.0;
  o = vec4(c + n * (1.1 / 255.0 + 0.010 * (1.0 - c) * smoothstep(0.0, 0.2, c)), 1.0);
}`);
  let W = 0, H = 0;
  const pass = (r, m, to) => { quad.material = m; r.setRenderTarget(to); r.render(scene, cam); };
  return {
    main, final, mistMat,
    materials: [mistMat, down, up, final], quad, scene, cam,
    size(w, h) {
      if (w === W && h === H) return;
      W = w; H = h;
      main.setSize(w, h);
      fog.setSize(Math.ceil(w / 3), Math.ceil(h / 3));
      final.uniforms.uFogPx.value.set(1 / fog.width, 1 / fog.height);
      mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
      ups.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
      final.uniforms.uAspect.value = w / h;
    },
    run(r, camera) {
      if (mist) {
        const u = mistMat.uniforms;
        u.uInvView.value.copy(camera.matrixWorld);
        u.uTan.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
        u.uClip.value.set(camera.near, camera.far);
        pass(r, mistMat, fog);
      }
      let src = main;
      mips.forEach((m, i) => {
        down.uniforms.uSrc.value = src.texture; down.uniforms.uPx.value.set(1 / src.width, 1 / src.height); down.uniforms.uFirst.value = i ? 0 : 1;
        pass(r, down, m); src = m;
      });
      for (let i = ups.length - 1; i >= 0; i--) {
        up.uniforms.uSrc.value = src.texture; up.uniforms.uBase.value = mips[i].texture; up.uniforms.uPx.value.set(1 / src.width, 1 / src.height);
        pass(r, up, ups[i]); src = ups[i];
      }
      final.uniforms.uBloom.value = bloom ? src.texture : null;
      pass(r, final, null);
    },
  };
}

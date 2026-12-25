// The night sky: stars, the Milky Way, the moon, thin cloud, and the aurora. The aurora is worked
// out at a third of the size first (it is soft, and dear), then laid into the sky.
import * as THREE from 'three';
import { GLSL, moonTexture } from './common.js';

export const CURTAINS = 12;

const dirVert = /* glsl */`
out vec3 vDir; out vec2 vUv;
uniform mat4 uInvView; uniform vec2 uTan;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vDir = (uInvView * vec4(position.xy * uTan, -1.0, 0.0)).xyz;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

export function createSky(shared, { steps = 18 } = {}) {
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const view = { uInvView: { value: new THREE.Matrix4() }, uTan: { value: new THREE.Vector2() } };

  const aurora = new THREE.ShaderMaterial({ name: 'aurora',
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    uniforms: {
      ...shared, ...view,
      uCurtain: { value: Array.from({ length: CURTAINS }, () => new THREE.Vector4()) },   // rgb, strength
      uCurtainAt: { value: new Float32Array(CURTAINS) },                                  // where across the sky
      uGlow: { value: 0.5 },
      uWhen: { value: 0 },                                                                // the time by its own clock, which starts somewhere else each night
    },
    vertexShader: dirVert,
    fragmentShader: GLSL + /* glsl */`
in vec3 vDir; in vec2 vUv; out vec4 o;
uniform vec4 uCurtain[${CURTAINS}]; uniform float uCurtainAt[${CURTAINS}]; uniform float uGlow, uWhen;
float n1(vec2 p) { return textureLod(uNoise, p, 0.0).r; }
float erfish(float x) { return x / sqrt(0.7854 + x * x); }       // near enough to the error function
// The curtain's footprint seen from above: how far in front of or behind it a point is. It hangs across the
// sky in long folds that slowly travel.
float footprint(vec2 q, float which) {
  float t = uWhen;
  float big = n1(q * vec2(0.0150, 0.0190) + vec2(which * 0.37 + 0.11, t * 0.00065 + which * 0.21)) - 0.5;
  float fold = n1(q * vec2(0.040, 0.034) + vec2(0.5 - t * 0.0010, t * 0.0013 + which * 0.13)) - 0.5;
  float crease = n1(q * vec2(0.13, 0.11) + vec2(t * 0.0028, 0.8 - t * 0.0021 + which * 0.29)) - 0.5;
  return q.y * 0.42 - q.x * (0.26 - 0.08 * which) + big * 26.0 + fold * 9.0 + crease * 1.6;     // it folds back on itself, and recedes towards the moon
}
void main() {
  vec3 d = normalize(vDir);
  if (d.y < -0.01) { o = vec4(0.0); return; }
  vec3 sum = vec3(0.0);
  float az = d.x / max(-d.z, 0.2) * 0.86 + 0.5;
  vec3 tint = vec3(0.0); float held = 0.0, owns = 0.0;
  for (int i = 0; i < ${CURTAINS}; i++) {
    float w = (az - uCurtainAt[i]) / 0.24;
    w = uCurtain[i].a * exp(-w * w);
    float own = w * w * w + 1e-5 * w;                    // the strongest here all but wins: colours side by side, never stirred to cream
    tint += uCurtain[i].rgb * own; owns += own; held += w;
  }
  vec3 low = vec3(0.05, 0.95, 0.50), mid = vec3(0.04, 0.55, 0.72), top = vec3(0.42, 0.16, 0.80);
  if (held > 0.001) {
    vec3 c = tint / owns; float k = 0.86 * (1.0 - exp(-held * 2.2));
    low = mix(low, c, k); mid = mix(mid, c * 0.75 + vec3(0.02, 0.05, 0.12), k); top = mix(top, c * 0.45 + vec3(0.10, 0.04, 0.24), k);
  }
  // Two curtains, one behind the other. The ray is walked through each one's folds; between steps the sheet's
  // thickness is summed exactly, so it stays a thin sheet, and glows most where a fold is seen edge on.
  const float N = ${steps.toFixed(1)};
  float inv = 1.0 / max(-d.z, 0.18);
  for (float w = 0.0; w < 2.0; w++) {
    float zc = 17.0 + w * 14.0, span = 12.0, wide = 0.72 + 0.36 * w;
    float z0 = zc - span, f0 = 0.0;
    for (float i = 0.0; i <= N; i++) {
      float z = zc - span + 2.0 * span * i / N;
      float x = d.x * inv * z;
      x = 9.0 + (x - 9.0) * (1.0 + 0.022 * d.y * inv * z);                 // the sheet leans with its rays, so a fold's edge does too
      float f = footprint(vec2(x + w * 37.0, z - zc), w);
      if (i > 0.0) {
        float dz = 2.0 * span / N; float df = f - f0;
        float zm = z - dz * (abs(f) + 0.35) / (abs(f) + abs(f0) + 0.70), zm_ = zm;      // where the ray meets the sheet, or, passing by, comes nearest; the middle where it only grazes a fold, or the light would tear there
        float cover = abs(df) > 1e-4 ? (erfish(f / wide) - erfish(f0 / wide)) / df : 1.1284 / wide * exp(-f * f / (wide * wide));
        float xm = d.x * inv * zm;
        float soft = (exp(-f * f * 0.022) + exp(-f0 * f0 * 0.022)) * 0.026;     // a veil of light spilling round it
        float edge_ = (zm_ - zc) / span; float inside = smoothstep(1.0, 0.70, abs(edge_)), amount = max(cover, 0.0) * wide * 0.34 * inside; soft *= inside;
        if (amount + soft > 0.002) {
          float y = d.y * inv * zm;
          float hem = zm * 0.085 + 2.35 + 1.0 * (n1(vec2(xm * 0.017 + 0.4 + w * 0.3, uWhen * 0.0009)) - 0.5) * 2.0;
          float al = (xm - 9.0) / (1.0 + 0.030 * max(y - hem, 0.0)) * 0.8 + zm * 0.6;      // rays lean together towards a point overhead
          float ray = smoothstep(0.22, 0.85, n1(vec2(al * 0.105 + w * 0.7, uWhen * 0.0042))), fine = n1(vec2(al * 0.52, 0.35 + uWhen * 0.0075));
          hem += 0.8 * (n1(vec2(al * 0.030 + 0.2, w * 0.4 + uWhen * 0.0021)) - 0.5) - 0.55 * (fine - 0.5) * ray - 0.30 * ray;      // no ray ends just where its neighbour does
          float reach_ = (0.75 + 4.6 * ray * ray + 1.6 * fine * ray) * (1.0 + 0.55 * min(held, 1.0));
          float h = (y - hem) / reach_;
          float up_ = smoothstep(-0.42, 0.16, (y - hem) / 1.3) * exp(-max(h, 0.0) * 1.7) * (1.0 + 1.1 * exp(-sq((y - hem) * 3.2)));
          float veil = smoothstep(-3.2, 2.2, y - hem) * exp(-max(h, 0.0) * 1.1);
          float patch_ = smoothstep(0.36, 0.72, n1(vec2(xm * 0.0105 - uWhen * 0.0011, 0.63 + w * 0.2)));
          vec3 c = mix(low, mid, smoothstep(0.15, 1.0, h));
          c = mix(c, top, smoothstep(0.75, 2.2, h));
          c += vec3(0.55, 0.10, 0.42) * smoothstep(0.10, -0.06, h) * 0.55;      // the pink lower hem
          sum += c * (amount * up_ * (0.16 + 0.85 * ray * ray + 0.75 * fine * fine * (0.35 + ray)) * 2.1 + soft * veil * 0.45) * (0.04 + 1.15 * patch_) * (1.0 - 0.45 * w) * 2.0 * span / N;
        }
      }
      f0 = f;
    }
  }
  sum *= 0.62;
  float el = smoothstep(0.015, 0.10, d.y);
  float moonward = 1.0 - 0.55 * smoothstep(0.90, 1.0, dot(d, uMoonDir));   // washed out round the moon
  o = vec4(0.0); vec3 lit = sum * el * moonward * (uGlow + 0.28 * (1.0 - exp(-held * 1.2)));
  o = vec4(lit / (1.0 + 0.55 * max(lit.r, max(lit.g, lit.b))), 1.0);      // never so bright that its colour is lost
}`,
  });

  const sky = new THREE.ShaderMaterial({ name: 'sky',
    glslVersion: THREE.GLSL3, depthWrite: false, depthFunc: THREE.LessEqualDepth,
    uniforms: { ...shared, ...view, uAurora: { value: null }, uRing: { value: new THREE.Vector4() }, uPx: { value: 0.0006 }, uMoonMap: { value: moonTexture() }, uMeteor: { value: new THREE.Vector4(0, 0, 0, 9) }, uMeteorWay: { value: new THREE.Vector2(1, -0.4) } },
    vertexShader: dirVert,
    fragmentShader: GLSL + /* glsl */`
in vec3 vDir; in vec2 vUv; out vec4 o;
uniform sampler2D uAurora, uMoonMap; uniform mat4 uInvView; uniform vec4 uRing, uMeteor; uniform vec2 uMeteorWay; uniform float uPx;
const float MOON_R = 0.037;
vec2 h22(vec2 p) { vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
vec3 stars(vec2 p, float scale, float some, float bright) {
  vec2 g = p * scale, id = floor(g);
  vec2 r = h22(id), r2 = h22(id + 71.3);
  if (r2.x > some) return vec3(0.0);
  float dist = length((fract(g) - 0.15 - 0.7 * r) / scale);
  float mag = pow(r2.y, 7.0);
  float size = uPx * (0.55 + 0.72 * mag);
  float tw = 0.72 + 0.28 * sin(uTime * (0.4 + 1.2 * r.x) + r.y * 40.0) * sin(uTime * 0.8 + r2.y * 30.0);
  vec3 c = mix(vec3(0.72, 0.84, 1.15), vec3(1.15, 0.92, 0.72), smoothstep(0.7, 1.0, r.y));
  return c * exp(-dist * dist / (size * size)) * (0.13 + 3.6 * mag) * bright * tw;
}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = air(vec3(d.x, max(d.y, 0.0), d.z));
  float up = smoothstep(0.0, 0.22, d.y);
  vec2 p = d.xy / max(-d.z, 0.15);
  // the Milky Way, leaning over the meadow from low left to high right
  vec2 mw = mat2(0.82, 0.57, -0.57, 0.82) * (p - vec2(-0.22, 0.42));
  float dust = texture(uNoise, mw * vec2(0.55, 0.9) + 0.2).r, fine = texture(uNoise, mw * vec2(1.7, 2.6)).g;
  float band = exp(-sq(mw.y * 4.1 + (dust - 0.5) * 0.9));
  float lane = smoothstep(0.35, 0.75, texture(uNoise, mw * vec2(0.8, 2.1) + 0.55).b) * exp(-sq(mw.y * 9.0 + 0.2));
  float washed = (1.0 - 0.9 * smoothstep(0.86, 0.995, dot(d, uMoonDir))) * (1.0 - 0.55 * uDawn);
  c += (vec3(0.030, 0.036, 0.062) + vec3(0.030, 0.018, 0.030) * fine) * band * (0.35 + 0.95 * dust * fine * 1.6) * (1.0 - 0.72 * lane) * up * washed;
  c += (stars(p, 24.0, 0.20, 1.0) + stars(p + 3.7, 58.0, 0.26 + 0.45 * band, 0.42) + stars(p + 9.1, 130.0, 0.14 + 0.62 * band, 0.20)) * up * washed;
  // a shooting star (uMeteor: where it starts, how long it runs, how far through it is)
  if (uMeteor.w < 1.0) {
    vec2 q = p - uMeteor.xy; float along = dot(q, uMeteorWay), off = abs(dot(q, vec2(-uMeteorWay.y, uMeteorWay.x)));
    float head = uMeteor.z * (1.0 - sq(1.0 - uMeteor.w)), tail = head - along;
    float life = smoothstep(0.0, 0.1, uMeteor.w) * smoothstep(1.0, 0.55, uMeteor.w);
    c += vec3(0.85, 0.95, 1.2) * life * step(0.0, along) * step(0.0, tail) * exp(-tail * 5.5 / uMeteor.z) * exp(-sq(off / (uPx * mix(1.6, 0.6, sat(tail / uMeteor.z))))) * smoothstep(0.0, uMeteor.z * 0.35, along) * smoothstep(0.0, uPx * 3.0, tail) * 3.2;
  }
  // aurora
  vec3 au = texture(uAurora, vUv).rgb;
  c += au;
  // thin cloud, silvered where the moon is behind it
  vec2 cp = d.xz / (d.y + 0.16);
  float cl = texture(uNoise, cp * 0.055 + vec2(uTime * 0.0012, 0.0)).r * 0.62 + texture(uNoise, cp * vec2(0.19, 0.13) + vec2(uTime * 0.0021, 0.3)).r * 0.38;
  cl = smoothstep(0.50, 0.86, cl) * smoothstep(0.02, 0.2, d.y);
  float md = max(dot(d, uMoonDir), 0.0);
  vec3 lit = vec3(0.007, 0.011, 0.024) + vec3(0.10, 0.14, 0.21) * pow(md, 14.0) * 0.6 + vec3(0.8, 0.95, 1.2) * pow(md, 90.0) * 0.5;
  c = mix(c, c * 0.45 + lit, cl * 0.75);
  // the moon
  vec3 there = uMoonDir * mat3(uInvView), here = d * mat3(uInvView);      // as the camera sees them
  vec2 m = (here.xy / -here.z - there.xy / -there.z) * -there.z / (MOON_R * 1.06);      // measured on the picture, so it is round wherever the lens puts it
  float r = length(m);
  if (md > 0.5) {
    float edge = 1.0 - smoothstep(1.0 - 1.4 * uPx / MOON_R, 1.0, r);
    vec3 n = vec3(m, sqrt(max(0.0, 1.0 - r * r)));
    float tilt = 0.42; vec2 su = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * m;
    float g = texture(uMoonMap, su * 0.5 + 0.5).r;
    vec3 face = mix(vec3(0.52, 0.62, 0.78), vec3(1.06, 1.03, 0.97), smoothstep(0.18, 0.80, g)) * (0.48 + 0.72 * g);
    face *= 0.70 + 0.30 * sqrt(max(0.0, 1.0 - r * r));
    c = mix(c, face * 2.7 * (1.0 - 0.35 * cl), edge);
    c += vec3(0.42, 0.55, 0.80) * (0.55 * exp(-max(r - 1.0, 0.0) * 3.2) + 0.17 * exp(-max(r - 1.0, 0.0) * 0.8)) * (1.0 - edge);
    c += vec3(0.30, 0.40, 0.66) * 0.045 * exp(-sq((r - 6.4) * 1.1));                  // a faint ice halo
    // while the drums rest, a ring of light fills round it (uRing: how full, how strong, how far opened)
    if (uRing.y > 0.001) {
      float rr = 1.55 + uRing.z * 2.6, w = 0.075 + uRing.z * 0.10;
      float rough = texture(uNoise, vec2(atan(m.x, m.y) * 0.31, r * 0.11 - uTime * 0.01)).r;
      w *= 0.35 + 0.9 * rough;
      float line = exp(-sq((r - rr - (rough - 0.5) * 0.10) / w)) * (0.45 + 0.9 * rough), soft = exp(-sq((r - rr) / (w * 5.0)));
      float a = fract(atan(m.x, m.y) / (2.0 * PI));
      float full = max(step(0.999, uRing.x), 1.0 - smoothstep(uRing.x - 0.03, uRing.x + 0.004, a)) * smoothstep(0.0, 0.045, a + step(0.999, uRing.x));
      c += vec3(0.72, 0.88, 1.25) * uRing.y * (line * (0.10 + full * 1.7) + exp(-(sq((r - rr) / 0.09) + sq(min(abs(a - uRing.x), 1.0 - abs(a - uRing.x)) * 2.0 * PI * rr / 0.09))) * 3.0 * step(uRing.x, 0.999) + soft * 0.24 * uRing.x);
    }
  }
  o = vec4(c, 1.0);
}`,
  });
  const mesh = new THREE.Mesh(tri, sky);
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;            // after the ground, so only the sky that shows is worked out
  const auroraScene = new THREE.Scene();
  const am = new THREE.Mesh(tri, aurora);
  am.frustumCulled = false;
  auroraScene.add(am);
  return { mesh, sky, aurora, auroraScene, view };
}

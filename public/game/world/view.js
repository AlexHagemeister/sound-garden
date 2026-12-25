// The picture: draws the garden (garden.js) as a 3D meadow at night. garden.js says what grows where and
// when; this file turns that into light, plants and weather each frame.
//
// The music shares this thread and is only scheduled 0.2 s ahead, so nothing here may take long once it is
// playing: every shape, texture and shader is made in createView, or in warm() a piece at a time before the
// picture is shown, and after that a note only ever writes numbers into buffers that exist already.
import * as THREE from 'three';
import { FOV, EYE, PITCH, TALL, MOON_DIR, place, distOf, wideAt, noiseTexture, sharedUniforms } from './common.js';
import { createSky, CURTAINS } from './sky.js';
import { createLand, createLake, createTrees, createBanks, createOldTree, EMBERS } from './land.js';
import { createGrass, createFlorets } from './grass.js';
import { createLightMap } from './lightmap.js';
import { createPlants } from './plants.js';
import { VINES, VINE_POINTS, ARRIVING } from './limits.js';
import { createSparks, POLLEN, SEED, RISE, SPROUT, FLARE } from './sparks.js';
import { createComets } from './comets.js';
import { createBirds } from './birds.js';
import { createSteady } from './steady.js';
import { createForeground } from './foreground.js';
import { createPost } from './post.js';

// pixels: the most the scene is drawn at (a bigger window is scaled up). fps: how often at most, where the processor draws it.
const QUALITY = {
  high: { pixels: 1920 * 1080 * 1.5, samples: 4, mist: true, bloom: 6, aurora: 3, steps: 28, grass: 1, land: [250, 260], trees: 2600, light: [512, 352] },
  // no graphics card: the processor draws, on the machine that has the music to keep, so it is a sketch of the scene
  low: { pixels: 480 * 270, fps: 12, samples: 0, mist: false, bloom: 3, aurora: 6, steps: 6, grass: 0.012, land: [90, 80], trees: 200, light: [128, 88] },
};
const WIDEST = 2.1;                                    // width over height
const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i;

/** The picture, on `canvas`. Null if this browser can't draw it; the music and the words carry on without. */
export function createView(canvas, { quality = null, dim = 0.25, rng = Math.random } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  } catch (e) { console.warn('no 3D picture here:', e.message); return null; }
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const mode = QUALITY[quality] ? quality : SOFTWARE.test(card) ? 'low' : 'high';
  const Q = QUALITY[mode];
  renderer.autoClear = false;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;     // post.js does the grade and the encoding itself
  renderer.setPixelRatio(1);

  const shared = sharedUniforms();
  shared.uNoise.value = noiseTexture();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.12, 900);
  const sky = createSky(shared, { steps: Q.steps });
  const auroraTo = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  sky.sky.uniforms.uAurora.value = auroraTo.texture;
  const land = createLand(shared, { rows: Q.land[0], cols: Q.land[1] });
  const lake = createLake(shared, auroraTo.texture), banks = createBanks(shared);
  const trees = createTrees(shared, { many: Q.trees, rng });
  const oldTree = createOldTree(shared, { rng, leaves: Q.trees * 2 });
  const n = k => Math.round(k * Q.grass);
  const grass = createGrass(shared, { rng, bands: [
    { from: 1.35, to: 3.4, n: n(9000), segs: 6, tall: 0.33, wide: 0.0048 },
    { from: 3.2, to: 8.5, n: n(46000), segs: 4, tall: 0.29, wide: 0.0052 },
    { from: 8, to: 18, n: n(62000), segs: 3, tall: 0.32, wide: 0.0068 },
    { from: 17, to: 44, n: n(52000), segs: 2, tall: 0.42, wide: 0.0120 },
  ] });
  const florets = createFlorets(shared, { rng, many: n(5200) });
  const light = createLightMap(shared, { width: Q.light[0], height: Q.light[1] });
  const plants = createPlants(shared, { dim: (1 - dim) / 0.75 });
  const sparks = createSparks(shared, { rng }), comets = createComets(shared, {}), birds = createBirds(shared, { rng }), fore = createForeground(shared, { rng });
  const post = createPost(shared, { mist: Q.mist, bloom: Q.bloom, samples: Q.samples });
  scene.add(land, lake, trees, oldTree.group, banks, grass.group, florets, plants.group, sky.mesh, sparks.points, sparks.fireflies, comets.mesh, birds.mesh);

  // ---- small helpers ----------------------------------------------------------------------------
  const colours = new Map();
  const col = hex => { let c = colours.get(hex); if (!c) { c = new THREE.Color(hex); colours.set(hex, c); } return c; };
  // what a petal is made of: the player's colour with a little of the white of its light in it, since a deep
  // colour in moonlight sinks towards the pure hue and stops looking like theirs
  const petals = new Map();
  const petal = hex => { let c = petals.get(hex); if (!c) { c = col(hex).clone(); const l = 0.3 * c.r + 0.5 * c.g + 0.2 * c.b; c.lerp(new THREE.Color(l, l, l).multiplyScalar(1.35), 0.20); petals.set(hex, c); } return c; };
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const spotOf = new WeakMap();                     // plant → where it stands in the world
  const standing = p => { let s = spotOf.get(p); if (!s) { s = place(p.x, p.z); s.turn = p.seed * 6.283; s.wide = wideAt(distOf(p.z)); spotOf.set(p, s); } return s; };
  const at = {};
  const rows = new Array(VINES).fill(null);     // which vine has each row of the path texture

  let W = 0, H = 0, scale = 1;
  let asked = '', askedAt = 0;
  // While a window is being dragged the picture just stretches: remaking everything it is drawn on, once a
  // frame, would stall the music. It is remade when the size has held still a moment.
  function settle(now) {
    const want = `${innerWidth} ${innerHeight} ${window.devicePixelRatio} ${scale}`;
    if (want !== asked) { asked = want; askedAt = now; }
    if (now - askedAt > 0.3) fit();
  }
  function fit() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(2, innerWidth * dpr), h = Math.max(2, innerHeight * dpr);
    const k = Math.min(1, Math.sqrt(Q.pixels / (w * h))) * scale;
    const nw = Math.max(2, Math.round(w * k)), nh = Math.max(2, Math.round(h * k));
    if (nw === W && nh === H) return;
    W = nw; H = nh;
    renderer.setSize(W, H, false);
    post.size(W, H);
    auroraTo.setSize(Math.ceil(W / Q.aurora), Math.ceil(H / Q.aurora));
    camera.aspect = W / H;
    // a window narrower than 16:9 keeps the meadow's width by looking wider; a wider one sees more, up to WIDEST,
    // where the grass ends; past that it looks closer instead
    camera.fov = 2 * Math.atan(Math.tan(FOV * Math.PI / 360) * Math.max(1, Math.min(1.5, (16 / 9) / camera.aspect)) * Math.min(1, WIDEST / camera.aspect)) * 180 / Math.PI;
    camera.updateProjectionMatrix();
    sparks.px.value = comets.px.value = H / 2;
    const px = 2 * Math.tan(camera.fov * Math.PI / 360) / H;
    sky.sky.uniforms.uPx.value = Math.max(px, 0.0005);
    shared.uPxAt.value = px;
  }

  // ---- the camera ----------------------------------------------------------------------------------
  let held = null;                                  // { eye, at }: held somewhere, for a close look (tools)
  const aim = new THREE.Vector3();
  // Each song is watched from a slightly different place. As one ends the camera lifts and looks up after the
  // rising lights; while the drums rest it comes down again to where it will watch the next one from.
  const lift = { v: 0, to: 0, at: -99 }, stand = { x: 0, z: 0, yaw: 0 }, next = { x: 0, z: 0, yaw: 0 };
  const PLACES = [[0, 0, 0], [0.70, 0.25, -0.060], [-0.70, 0.10, 0.060], [0.15, -0.20, -0.030], [-0.4, 0.35, 0.010]];
  let placed = -1;
  function moveCamera(t, s, dt) {
    if (placed !== song) { [next.x, next.z, next.yaw] = PLACES[song % PLACES.length]; if (placed < 0) Object.assign(stand, next); placed = song; }
    if (leaving) lift.at = leaving + 1.4;                   // the camera waits to see the lights leave, then looks up after them
    lift.to = t > lift.at && t < lift.at + 3 ? 1 : s.fading ? 0 :
      s.rest && t < s.rest.to ? 0.55 * (1 - clamp01((t - s.rest.from) / (s.rest.to - s.rest.from))) : 0;
    lift.v += (lift.to - lift.v) * (1 - Math.exp(-dt * 0.75));
    const ease = 1 - Math.exp(-dt * 0.22);
    for (const k in stand) stand[k] += (next[k] - stand[k]) * ease;
    if (held) { camera.position.fromArray(held.eye); aim.fromArray(held.at); }
    else {
      camera.position.set(EYE.x + stand.x + 0.60 * Math.sin(t * 0.032), EYE.y + 0.30 * lift.v + 0.09 * Math.sin(t * 0.037 + 1), EYE.z + stand.z + 0.35 * Math.sin(t * 0.027 + 2) - 0.25 * lift.v);
      const yaw = stand.yaw + 0.022 * Math.sin(t * 0.032 + 3.4), pitch = PITCH + 0.075 * lift.v + 0.006 * Math.sin(t * 0.03);
      aim.set(camera.position.x + Math.sin(yaw), camera.position.y + pitch, camera.position.z - Math.cos(yaw));
    }
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    shared.uEye.value.copy(camera.position);
  }

  // ---- things thrown (called by the garden as they happen) --------------------------------------------
  let clock = 0, epoch = 0, skyClock = rng() * 3000;
  const burst = (x, z, hex, many) => {
    const p = place(x, z, at), c = col(hex), far = Math.max(1, (camera.position.z - p.z) / 4.2);
    sparks.throw_(FLARE, p.x, p.y + 0.16, p.z, 0, 0, 0, 0.9, c, 0.10 + 0.018 * many, (0.5 + 0.03 * many) * far, clock);
    for (let i = 0; i < many; i++) {
      const a = rng() * Math.PI * 2, out = 0.20 + rng() * 0.50, up = 0.6 + rng() * 1.1;
      sparks.throw_(POLLEN, p.x, p.y + 0.18, p.z, Math.cos(a) * out, up, Math.sin(a) * out, 1.4 + rng() * 1.4, c, 2.0, (0.030 + rng() * 0.030) * far, clock);
    }
  };
  const seed = p => {
    if (p.aside > 0.5) return;                      // it is folded away
    const s = standing(p), c = col(p.color);
    sparks.throw_(SEED, s.x + (rng() - 0.5) * 0.12, s.y + lilyTall(p) + 0.16, s.z, (rng() - 0.5) * 0.10, 0.16 + rng() * 0.20, (rng() - 0.5) * 0.08, 3.5 + rng() * 3, c, 1.5, 0.030 + rng() * 0.030, clock);
  };
  /**
   * A player's plant arrives: a bloom of light where it stands, and motes of its colour winding up round it as it
   * grows. This is how someone finds the plant their finger made, so it is the brightest thing in the meadow.
   * `much` is less for a plant that only sounds again. Someone playing fast gets a gentler light for each note, so a
   * full room stays a calm one.
   */
  const heat = new Map();                           // colour → { v: how much of its light is about already, at }
  const arrive = (p, much) => {
    const h = heat.get(p.color) ?? { v: 0, at: clock };
    h.v *= Math.exp(-Math.max(0, clock - h.at) / 2.5); h.at = clock;
    much /= 1 + 0.75 * h.v; h.v += much; heat.set(p.color, h); p.much = Math.max(p.much ?? 0, much);
    const s = standing(p), c = col(p.color), tall = p.type === 'lily' ? p.hT * TALL * 1.12 + 0.3 : p.type === 'vine' ? 0.8 : topOf(p);
    const far = Math.max(1, (camera.position.z - s.z) / 4.2);          // further off it is made larger, so it is seen as well
    const big = (0.9 + 1.0 * Math.min(1, tall / 1.4)) * far, wide = 0.20 + 0.12 * big;
    sparks.throw_(FLARE, s.x, s.y + 0.04, s.z + 0.05, 0, tall * 0.9, 0, 1.5 + 0.6 * much, c, 0.85 * much, big * 0.26 * (0.5 + 0.5 * Math.min(1, much)), clock);      // a smaller one in a full room, so it costs little
    for (let i = Math.round(30 * much); i > 0; i--) {
      sparks.throw_(SPROUT, s.x, s.y + 0.03, s.z, wide * (0.6 + 0.9 * rng()), tall * (0.7 + 0.6 * rng()) + 0.35 * rng() * far, 0, 2.2 + 2.6 * rng(), c, 2.8, (0.030 + 0.045 * rng() * rng()) * far, clock + rng() * 0.9);
    }
  };
  const blown = (x, z, way, hex) => {
    const p = place(x, z, at);
    sparks.throw_(SEED, p.x, p.y + 0.15 + rng() * 0.5, p.z, way * (0.22 + rng() * 0.25), 0.05 + rng() * 0.12, 0.04, 4.5 + rng() * 3, col(hex), 0.7, 0.020 + rng() * 0.016, clock);
  };
  /**
   * A note's light leaves its plant and flies: most climb into the sky and brighten the aurora there in the
   * player's colour, and now and then one goes to the old tree and opens some of its flowers: as often for a
   * player of a few long notes as for one of many, so the tree is everyone's.
   */
  const sky_ = new Map();                           // colour → { at: where across the sky, v: how strongly it glows }
  const arrivals = [];                              // lights on their way: { when, go }
  const spot = new THREE.Vector3(), from_ = new THREE.Vector3();
  let treeAt = -9;                                 // when anyone last did: its 48 places must last till their flowers shut
  const toldTree = new Map();                       // colour → when it last sent a light to the tree
  const flewAt = new Map();                         // colour → when it last sent any light up
  let playing = 0;
  const mote = (p, bright) => {
    const s = standing(p), c = col(p.color), top = s.y + topOf(p) * 0.92, toTree = clock - (toldTree.get(p.color) ?? -9) > 4 && clock - treeAt > 0.55, chance = rng();
    if (clock - (flewAt.get(p.color) ?? -9) < 1.1 || (arrivals.length >= 6 && !toTree)) return;      // fast playing sends one light for a handful of notes, and a few in the sky are enough
    flewAt.set(p.color, clock);
    if (p.ambient) { if (playing >= 1) return; bright *= 0.45; }      // the meadow's own lights leave the sky to the players'
    let life = 4.0, slot = 0;
    if (toTree) { toldTree.set(p.color, treeAt = clock); slot = oldTree.bough(spot); life = 3.2 + 0.045 * Math.hypot(spot.x - s.x, spot.z - s.z); }
    else spot.set(s.x * 1.7 + (rng() - 0.5) * 3, 9 + rng() * 2, s.z - 13 - rng() * 6);
    from_.set(s.x, top, s.z);
    comets.send(from_, spot, life, c, bright * 1.5 / (1 + (arrivals.length / 6) ** 1.5), clock, chance);   // a busy sky stays a quiet one
    arrivals.push({ when: clock + life * 0.93, go: toTree
      ? () => { oldTree.uniforms.uEmber.value[slot].set(c.r, c.g, c.b, clock); }
      : () => { const g = sky_.get(p.color) ?? { at: 0.5, v: 0 }; g.at += (clamp01(0.5 + (s.x * 1.7) / 26) - g.at) * (g.v > 0.02 ? 0.3 : 1); g.v = Math.min(0.55, g.v + 0.20 * bright); sky_.set(p.color, g); } });
  };
  const wildOf = p => (p.ambient ? 0.78 : 1);        // the meadow's own keep lower than what people play
  const bellTall = p => (0.36 + p.h * TALL * 1.0) * wildOf(p), daisyTall = p => (0.24 + p.h * TALL * 0.92) * wildOf(p), lilyTall = p => p.hC * TALL * 1.12 + 0.22 * Math.min(1, p.hC * 8);
  const grandOf = p => (p.ambient ? 1 : 2.1);      // the drums' plants are small ones: a player's stand out from the meadow's
  const topOf = p => {
    switch (p.type) {
      case 'bell': return bellTall(p) * 0.85;
      case 'daisy': return daisyTall(p);
      case 'lily': return lilyTall(p) + 0.15;
      case 'fern': return p.L * TALL * 0.9;
      case 'vine': return p.pts[p.pts.length - 1][1] * TALL * 1.15;
      case 'mushroom': return (0.09 + p.h * TALL * 1.45) * 1.55 + p.capW * TALL * 0.5;       // (their shaders make these three taller than they are told)
      case 'puff': return (0.12 + p.h * TALL * 2.8 + p.r * TALL * 2.0) * grandOf(p) * 1.15 + 0.20;
      case 'star': return (0.10 + p.h * TALL * 1.5) * grandOf(p) + 0.20;
      default: return (0.20 + p.h * TALL * 2.0) * grandOf(p);
    }
  };

  // ---- one frame --------------------------------------------------------------------------------------
  let leaving = 0, leavingWas = false, song = 0;   // when the meadow began to go, and which song this is
  const fromTree = new THREE.Color();
  const opened = performance.now() / 1000;
  let meteorAt = -1e3, nextMeteor = opened + 25;
  function meteor(now) {
    const u = sky.sky.uniforms, a = -0.18 - rng() * 0.5, way = rng() < 0.5 ? 1 : -1;
    u.uMeteor.value.set(way > 0 ? -0.55 + rng() * 0.6 : 0.35 - rng() * 0.5, 0.26 + rng() * 0.12, 0.24 + rng() * 0.22, 0);
    u.uMeteorWay.value.set(way * Math.cos(a), Math.sin(a));
    meteorAt = now;
    nextMeteor = now + 24 + rng() * 40;
  }
  const seenLights = new WeakSet();
  // each chord's root has its own tint of moonlight
  const TINTS = [[0.45, 0.80, 1.10], [0.95, 0.66, 0.42], [0.50, 0.95, 0.72], [0.80, 0.55, 1.05], [0.95, 0.52, 0.66], [0.40, 0.92, 0.95], [0.92, 0.86, 0.55]].map(c => new THREE.Color(...c));
  const chordColour = name => TINTS['CDEFGAB'.indexOf(name?.[0])] ?? TINTS[0];
  let before = 0, chordWas = 0, glowNow = 0, washAtTime = -1e3, washBig = 1;
  const white = new THREE.Color(0.75, 0.88, 1.15);

  function plantInto(p, now, s, show) {
    const c = col(p.color), age = Math.min(90, now - p.born);
    const flash = p.flash ? clamp01(1 - (now - p.flash) / 0.7) : 0;
    const left = p.alpha * show * (1 - (p.aside ?? 0)), S = s.pulse * (0.35 + 0.65 * Math.exp(-age / 10));
    const w = standing(p);
    if (!p.ambient && !p.arrived) { p.arrived = true; if (age < 1.5 && !s.fading) arrive(p, 1); }
    const fresh = Math.max(flash, clamp01(1 - age / 2.2));
    const ember = p.ambient ? 0.42 - 0.24 * shared.uCrowd.value : 0.62 + 0.38 * Math.exp(-age * 0.35);
    const grand = grandOf(p);
    let glow = 0.30, r = 0.7, wide = 0.10, tall = topOf(p);
    const put = (h, a, b, e, d) => plants.put(p.type, w.x, w.y - 0.012, w.z, w.turn, petal(p.color), p.seed * 0.999 + (p.ambient ? 1 : 0), h, age, left, flash, a, b, e, d);
    switch (p.type) {
      case 'bell': put(bellTall(p), Math.round(p.bells * 1.5 + 1.5), 0, 0, 0); r = 0.75 + 0.35 * p.h * TALL; glow = 0.34; break;
      case 'daisy': put(daisyTall(p), 0, p.size * wildOf(p), 0, 0); r = 0.62; glow = 0.20; break;
      case 'mushroom': put(0.09 + p.h * TALL * 1.45, p.cluster.length + 1, p.capW * TALL * 0.98, 0, 0); r = 0.55 + p.capW * TALL * 1.6; glow = 0.62; wide = p.capW * TALL; break;
      case 'lily': put(lilyTall(p), p.sing, 0, 0, 0); r = 0.9 + 0.5 * p.sing; glow = 0.22 + 0.60 * p.sing; wide = 0.13; break;
      case 'fern': put(p.L * TALL * 1.12, p.count / p.max, 0, 0, 0); r = 0.7; glow = 0.10 + 0.25 * (p.active ? 1 : 0); wide = 0.26; break;
      case 'puff': put((0.12 + p.h * TALL * 2.8) * grand, p.r * TALL * 3.3 * grand, 0, 0, 0); r = 0.42; glow = 0.26; wide = 0.05; break;
      case 'star': put((0.10 + p.h * TALL * 1.5) * grand, p.r * TALL * 1.75 * grand, 0, 0, 0); r = 0.42; glow = 0.24; wide = 0.06; break;
      case 'tuft': put((0.20 + p.h * TALL * 2.4) * grand, 0, 0, 0, 0); r = 0.4; glow = 0.10; wide = 0.12; break;
      case 'vine': {
        const row = vineRow(p, w, now);
        if (row < 0) return;
        const lit = p.growing ? 1 : clamp01(1 - (now - (p.bloomAt ?? now)) / 2.5);
        // the tip climbs smoothly between points: always a little behind the newest, so there is one to bend towards
        const end_ = p.pts.length - 1.5, tip = Math.max(0, p.growing ? end_ - 1 + Math.min(1, (p.acc ?? 0) / 0.008) : end_);
        w.tip = p.growing || w.tip == null ? tip : w.tip + (tip - w.tip) * 0.12;
        put(1, w.tip, lit, p.growing || p.bloomAt == null ? 0 : Math.max(1e-3, (now - p.bloomAt) / 1.6), row);
        r = 1.0; glow = 0.34 + 0.40 * lit; wide = 0.08;
        const end = p.pts[p.pts.length - 1];
        light.pool(w.x + (end[0] - p.x) * w.wide, w.z, 0.9, c, 0.40 * lit * left * Math.max(0.35, 1 - end[1] * 1.4));
        break;
      }
    }
    const up = p.type === 'vine' && !p.growing ? 1 : Math.min(1, age / 0.5);     // (letting go of a vine counts as its birth)
    light.pool(w.x, w.z, r * (0.8 + 0.2 * up), c, (glow * ember * (p.ambient ? 1 : 1.15) + 0.30 * S * ember + 0.35 * fresh) * left * up, 0.30 * left * up);
    // a player's plant comes up in light that runs out through the grass from its foot
    if (!p.ambient && age < ARRIVING) light.pool(w.x, w.z, 0.35 + 2.9 * (1 - Math.exp(-age * 1.6)), c, 2.8 * (p.much ?? 0) * (1 - age / ARRIVING) ** 2 * Math.min(1, age * 6) * left);
    light.shade(w.x, w.z, tall * up, wide * 1.5, 0.55 * left);
  }

  function vineRow(p, w, now) {
    let row = rows.indexOf(p);
    if (row < 0) { row = rows.indexOf(null); if (row < 0) return -1; rows[row] = p; p.sent = 0; }
    p.kept = now;
    if (p.sent !== p.pts.length) {
      const a = plants.paths.image.data;
      for (let i = p.sent; i < Math.min(p.pts.length, VINE_POINTS); i++) {
        const k = (row * VINE_POINTS + i) * 4;
        a[k] = (p.pts[i][0] - p.x) * w.wide; a[k + 1] = p.pts[i][1] * TALL * 1.15; a[k + 2] = 0.10 * Math.sin(i * 0.11 + p.seed * 9);
      }
      plants.paths.addUpdateRange((row * VINE_POINTS + p.sent) * 4, (Math.min(p.pts.length, VINE_POINTS) - p.sent) * 4);
      p.sent = p.pts.length;
      plants.paths.needsUpdate = true;
    }
    return row;
  }

  function update(s, now) {
    // the shaders' clock: their numbers lose their fineness after an hour or two, so it starts again from
    // nothing between songs, while there is no meadow to be seen jumping (the sky does, once in 50 minutes)
    if (now - epoch > 3000 && s.show < 0.06) {
      const by = now - epoch;
      epoch = now;
      sparks.shift(by); comets.shift(by);
      for (const a of arrivals) a.when -= by;
      toldTree.clear(); treeAt = -9; heat.clear(); flewAt.clear();
      for (const e of oldTree.uniforms.uEmber.value) e.w -= by;
    }
    const t = clock = now - epoch;
    shared.uTime.value = t;
    shared.uDawn.value = s.dawn;
    shared.uPulse.value = s.pulse;
    s.gusts.forEach((g, i) => shared.uGust.value[i].set(g.since, g.way, g.force));
    plants.extra.uBeat.value = s.pulse;
    grass.material.uniforms.uGrow.value = s.growth;
    sparks.flies.uMany.value = 0.26 + 0.74 * s.growth;
    sparks.flies.uKick.value = s.kick;

    // a chord change washes light over the land; when the drums come back, a brighter one
    if (s.chordGlow > chordWas + 0.2) { washAtTime = now; washBig = 1; shared.uWaveCol.value.copy(chordColour(s.chord)); }
    chordWas = s.chordGlow;
    if (s.rest && now >= s.rest.to && washBig !== 2) { washAtTime = now; washBig = 2; shared.uWaveCol.value.set(0.85, 0.95, 1.15); }
    if (!s.rest && washBig === 2 && now - washAtTime > 4) washBig = 1;
    const wk = (now - washAtTime) / (washBig === 2 ? 3.0 : 4.6);
    shared.uWave.value.set(34 * (1 - wk) - 3, wk >= 0 && wk < 1 ? (washBig === 2 ? 1.5 : 0.85) * Math.min(1, wk * 6) * (1 - wk * 0.35) : 0, 0, 0);

    // the aurora: always breathing, and a curtain for each player holding pads, choir or arp
    const dt = Math.min(0.1, Math.max(0, now - before));
    const cu = sky.aurora.uniforms;
    cu.uGlow.value = 0.25 + 0.05 * Math.sin(now * 0.15) + 0.17 * (glowNow += (s.chordGlow - glowNow) * (1 - Math.exp(-dt * 2.5)));
    shared.uCrowd.value += (Math.min(1, s.players.size / 3) - shared.uCrowd.value) * (1 - Math.exp(-dt * 0.4));
    skyClock += dt * (0.55 + 9 * lift.v);                 // the aurora hurries between songs, and hangs differently over each
    cu.uWhen.value = skyClock;
    before = now;
    for (let i = arrivals.length - 1; i >= 0; i--) if (arrivals[i].when <= clock) arrivals.splice(i, 1)[0].go();
    let k = 0;
    const put = (c, v, x) => {
      if (k >= CURTAINS) return;
      const r = Math.max(c.r, 1e-3), warm = clamp01(2.5 * (c.r - c.g) / r - 1) * clamp01(2 * (c.g - c.b) / r);      // faint orange light on a dark sky looks brown, so it leans to rose
      cu.uCurtain.value[k].set(c.r, c.g * (1 - warm), c.b + 0.5 * warm * c.r, v); cu.uCurtainAt.value[k++] = x;
    };
    const holding = [...s.players.values()].filter(p => (p.aur ?? 0) > 0.01).sort((a, b) => b.aur - a.aur);
    const share = Math.min(1, 1.7 / Math.sqrt(holding.length || 1));
    for (const p of holding) put(col(p.color), p.aur * share, p.home);
    for (const [hex, g] of sky_) { g.v *= Math.exp(-dt * 0.55); if (g.v < 0.01) sky_.delete(hex); else put(col(hex), g.v, g.at); }
    for (; k < CURTAINS; k++) cu.uCurtain.value[k].w = 0;

    // the end of a song: as the meadow fades, each plant goes up as light, and the old tree lets go of what it kept
    if (s.fading) {
      if (!leaving) { leaving = now; song++; meteor(now); }
      const k = (now - leaving) / 2.6;
      for (const p of s.plants) {
        if (p.type === 'tuft' || p.gone === song || p.aside > 0.5 || k < p.seed) continue;
        p.gone = song;
        const w = standing(p), c = col(p.color), tall = topOf(p);
        const n = Math.min(34, Math.ceil(2600 / s.plants.length));
        for (let i = 0; i < n; i++) {              // three sizes: a few embers, some sparks, mostly dust
          const big = rng(), size = big > 0.93 ? 0.10 : big > 0.7 ? 0.055 : 0.030;
          sparks.throw_(RISE, w.x + (rng() - 0.5) * 0.4, w.y + tall * rng(), w.z + (rng() - 0.5) * 0.4, 0, 0, 0, 5.5 + rng() * 4, c, (p.ambient ? 1.1 : 1.7) * (0.6 + 0.6 * rng()), size, clock + rng() * 0.9);
        }
      }
      const lit = oldTree.uniforms.uEmber.value;
      for (let i = 0; i < 3; i++) {
        const e = lit[Math.floor(rng() * EMBERS)];
        if (clock - e.w > 200) continue;
        oldTree.somewhere(spot);
        sparks.throw_(SEED, spot.x, spot.y, spot.z, 0.25 + rng() * 0.5, -0.10 - rng() * 0.25, 0.3 + rng() * 0.4, 5 + rng() * 3, fromTree.setRGB(e.x, e.y, e.z), 1.6, 0.04 + rng() * 0.04, clock);
      }
    } else leaving = 0;
    oldTree.uniforms.uKeep.value += ((s.fading ? 0 : 1) - oldTree.uniforms.uKeep.value) * Math.min(1, dt * (s.fading ? 1.1 : 9));
    if (!s.fading && leavingWas) for (const e of oldTree.uniforms.uEmber.value) e.w = -1e6;
    leavingWas = s.fading;
    if (now > nextMeteor) meteor(now);
    birds.fly(now - opened);
    const m = sky.sky.uniforms.uMeteor.value;
    m.w = Math.min(9, (now - meteorAt) / 0.95);

    // the ring round the moon while the drums rest
    const ring = sky.sky.uniforms.uRing.value;
    if (s.rest && now > s.rest.from) {
      const full = clamp01((now - s.rest.from) / (s.rest.to - s.rest.from)), after = Math.max(0, now - s.rest.to);
      ring.set(full, after ? Math.max(0, 1 - after / 0.9) : clamp01((now - s.rest.from) / 0.6), after, 0);
    } else ring.set(0, 0, 0, 0);

    // the garden itself
    playing = s.players.size;
    light.begin();
    plants.begin();
    // what is being played now goes first, so if there were ever too much to light, that isn't what is missed
    for (const pl of s.players.values()) { place(pl.home, 0.45, at); light.pool(at.x, at.z, 2.4, col(pl.color), 0.035 + 0.05 * s.pulse); }
    for (const l of s.lights) {                       // a note just landed: a flare on the grass and a ring running out
      const w = standing(l.p), c = col(l.color), a = (1 - l.t / 1.9) ** 2 * l.a;
      light.pool(w.x, w.z, 1.25, c, 1.45 * a, 0, 0.16 * a);
      light.ring(w.x, w.z, 0.35 + l.t * 1.25, 0.34, c, 0.60 * a, 0.20 * a);
      if (!seenLights.has(l)) { seenLights.add(l); if (!s.fading) { mote(l.p, l.a); if (l.p.arrived && now - l.p.born > 0.5) arrive(l.p, 0.35); } }
    }
    for (const r of s.ripples) {
      const q = r.t / 2.2, a = (1 - q) ** 1.5;
      place(r.x, Math.min(1, r.z), at);
      light.ring(at.x, at.z, 0.25 + 4.8 * r.size * (1 - (1 - q) ** 2), 0.30 + 0.45 * q, col(r.color), 1.9 * a * (0.5 + 0.5 * r.size), 0.35 * a * r.size);
    }
    if (s.kick > 0.02) { place(0.5, 0.8, at); light.pool(at.x, at.z, 9, white, s.kick * 0.022); }
    const show = s.show;
    // the meadow's own plants fold away where a player's stand, and right in front, where they'd be larger than
    // anything played, and come back when those have gone
    const theirs = s.plants.filter(p => !p.ambient && p.alpha > 0.5);
    for (const p of s.plants) if (p.ambient) {
      const to = playing && p.z > 0.76 || theirs.some(q => ((q.x - p.x) * 5) ** 2 + ((q.z - p.z) * 1.6) ** 2 < 0.15) ? 1 : 0;
      p.aside ??= to;                               // one that comes up folded never shows
      p.aside += (to - p.aside) * (1 - Math.exp(-dt * 1.1));
    }
    for (let i = s.plants.length - 1; i >= 0; i--) plantInto(s.plants[i], now, s, show);      // near ones first, for the same reason
    for (let i = 0; i < rows.length; i++) if (rows[i] && rows[i].kept !== now) rows[i] = null;
    plants.end();
    sparks.flush();
    comets.flush();
    moveCamera(now, s, dt);
  }

  function render() {
    renderer.info.reset();
    light.paint(renderer);
    for (const u of [sky.view]) {
      u.uInvView.value.copy(camera.matrixWorld);
      u.uTan.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
    }
    const lu = lake.material.uniforms;
    lu.uSize.value.set(W, H);
    aim.set(camera.position.x, camera.position.y, camera.position.z - 1e4).project(camera);
    lu.uHorizon.value = aim.y * 0.5 + 0.5;
    renderer.setRenderTarget(auroraTo);
    renderer.render(sky.auroraScene, camera);
    renderer.setRenderTarget(post.main);
    renderer.setClearColor(0, 1);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    post.run(renderer, camera);
    if (!held) {                                    // the nearest blades, over the finished picture
      const f = fore.uniforms;
      f.uTan.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
      f.uDrift.value.set((camera.position.x - EYE.x) * 0.22, (camera.position.y - EYE.y) * 0.5, 0);
      f.uShow.value = post.final.uniforms.uShow.value;
      renderer.render(fore.scene, camera);
    }
  }
  renderer.info.autoReset = false;

  // ---- getting ready: shaders are compiled off this thread where the browser can, then everything is drawn
  // once, a piece a frame, so the first real note finds it all in place ------------------------------------
  let ready = false, compiled = false, step = 0, shown = 0;
  fit();
  camera.updateMatrixWorld();
  const everything = new THREE.Scene();
  for (const m of post.materials) { const q = new THREE.Mesh(post.quad.geometry, m); q.frustumCulled = false; everything.add(q); }
  const kinds = Object.values(plants.kinds);
  const world = [land, lake, trees, oldTree.group, banks, grass.group, florets, sky.mesh, sparks.points, sparks.fireflies, comets.mesh, birds.mesh];
  function prepare() {
    ready = compiled = false;
    step = 0;
    rows.fill(null);                               // every vine sends its whole path again
    for (const m of world) m.visible = true;
    for (const k of kinds) k.mesh.visible = true;
    Promise.all([renderer.compileAsync(scene, camera), renderer.compileAsync(sky.auroraScene, camera), renderer.compileAsync(everything, post.cam), renderer.compileAsync(fore.scene, camera)])
      .catch(e => console.warn('compile', e)).then(() => { compiled = true; });
  }
  prepare();
  const tiny = post.main.clone();
  tiny.setSize(16, 9);
  function warm(s, now) {
    if (!compiled) return;
    const parts = [...world, ...kinds.map(k => k.mesh)];
    update(s, now);
    if (step < parts.length) {
      for (const p of world) p.visible = false;
      for (const k of kinds) k.mesh.visible = false;
      parts[step].visible = true;
      const kind = kinds.find(k => k.mesh === parts[step]);
      if (kind) { kind.g.instanceCount = Math.max(1, kind.n); }
      renderer.setRenderTarget(tiny);                // the same kind of target as the real one, so nothing is left to set up, but quick to fill
      renderer.render(scene, camera);
      step++;
      return;
    }
    for (const p of world) p.visible = true;
    post.final.uniforms.uShow.value = 0;
    render();
    ready = true;
    shown = now;
  }

  const steady = createSteady();
  let last = -1, frames = 0, lastScene = null, called = 0, every = 1 / 60, passed = 0;
  const now_ = () => performance.now() / 1000;
  let lost = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; console.warn('the 3D picture was lost'); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; prepare(); });      // everything has to be made again, a piece at a time

  // Where the processor draws, a frame can take every core it has, and the music needs one. So the next waits until the
  // last is really finished, and then as long again as it took: half the time is always free.
  let fence = null, restTo = 0;
  function resting(now) {
    if (fence) {
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return now - last < 3;      // (one that never says so doesn't stop the picture)
      gl.deleteSync(fence); fence = null;
      restTo = now + Math.min(1, now - last);
    }
    return now < restTo;
  }

  return {
    burst, seed, blown, mode, card, renderer, scene, camera, post, shared, plants, grass, sky,
    draw(s, now) {
      if (lost || !innerWidth || !innerHeight) return;
      if (mode === 'low') { if (ready && (resting(now) || now - last < 1 / Q.fps - 0.002)) return; }
      else {      // a fast display needn't make the card work for frames nobody can tell apart: 120 a second draws every other one
        every += (Math.min(0.05, now - called) - every) * 0.02; called = now;
        if (ready && ++passed < Math.floor(0.0175 / every)) return;
        passed = 0;
      }
      last = now; lastScene = s;
      if (!ready) return warm(s, now);
      settle(now);
      post.final.uniforms.uShow.value = clamp01((now - shown) / 2.2) ** 1.5;
      update(s, now);
      render();
      frames++;
      if (mode === 'low') { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
      if (mode === 'high' && quality !== 'high') scale = steady(now);      // asked for by name, it stays at its full size
    },
    get ready() { return ready; },
    get frames() { return frames; },
    get particles() { return sparks.alive(clock) + comets.alive(clock); },
    get size() { return [W, H]; },
    /** Where the top of a plant is in the picture: across and down, 0 to 1. Null if it is out of it. */
    where(p) {
      const s = standing(p);
      spot.set(s.x, s.y + topOf(p) + 0.16, s.z).project(camera);
      return Math.abs(spot.x) < 0.97 && spot.z < 1 ? [spot.x * 0.5 + 0.5, 0.5 - spot.y * 0.5] : null;
    },
    /** Hold the camera at `eye` looking at `to` (arrays), or let it go with null. */
    hold(eye, to) { held = eye ? { eye, at: to } : null; },
    /** Hold the camera close to the nearest plant of a kind, `far` away. */
    closeUp(type, far = 1.5) {
      const p = lastScene?.plants.filter(q => q.type === type && now_() - q.born > 1).sort((a, b) => b.z - a.z)[0];
      if (!p) return false;
      const s = standing(p), t = topOf(p);
      held = { eye: [s.x - far * 0.35, s.y + t * 0.75 + 0.12, s.z + far], at: [s.x, s.y + t * 0.62, s.z] };
      return true;
    },
  };
}

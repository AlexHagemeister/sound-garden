// The garden: a moonlit meadow that grows from the music. Each instrument
// grows its own plant in the player's colour; everything pulses on the beat.
//
//   bells → bellflowers · pluck → daisies · bass → mushrooms · pads → vines (grow while held)
//   choir → lantern lilies that shed glowing seeds · arp → ferns, a leaflet per note
//   drums → ripples, pollen bursts, puffballs, star flowers and grass tufts
//
// Positions are stored as fractions of the screen so a resize just works.
// Players' plants live a short while once grown, then fold away, so new notes always
// show. The ambient meadow's plants stay: once old, each is kept as a small picture
// and drawn from that, in its own place among the rest, leaning from the foot to sway.
// Depth: everything is solid and drawn far → near, grass and plants together, and
// what's further back is tinted towards the night. Each shape has a side facing the moon.
// The ground and its short turf are painted once for each window size; only the taller grass sways.
// Now and then a gust crosses and everything leans with it. A note lights the ground where its plant grows.
// Filled shapes are much cheaper than strokes here, so fine lines are thin fills.
// Every few minutes the garden fades out and starts again from its first meadow.
import { INST } from './shared.js';

const MOON = ['#a9e8ff', '#cbb8ff', '#e6f0ff', '#a6ffd9', '#ffd6f0'];
const FIREFLY = '#e4ff9a';
const MAX_LIVE = 200;
const PLANT_LIFE = 10;                  // seconds a player's plant stays once grown (or let go)
const PLANT_FADE = 4;                   // seconds it takes to fade away after that
const SEED_PLANTS = 26;                 // the ambient meadow a fresh garden starts with
const FADE = 3;                         // seconds to fade out, and again to fade back in
const MEADOW = ['daisy', 'daisy', 'bell', 'bell', 'mushroom', 'fern', 'lily', 'tuft', 'tuft', 'puff', 'star'];   // what grows there, by how common
const WAVE = 1.8;                       // seconds the light takes to cross the meadow when the drums come back
const MOON_X = 0.8;                     // where the moon hangs, across the screen
const HAZE = '#17223f';                 // the night air: plants further back are tinted towards it, never see-through
const NIGHT = '#0a1226';               // what every plant is dimmed towards, so it sits in the dark instead of sticking out
const DIM = 0.25;                      // how much (0..1). Glows aren't dimmed: they're what lights the garden up
const SLICES = 24;                      // the meadow is drawn back to front in this many strips of grass, plants between them
const GUST_EVERY = 17;                  // seconds between gusts of wind, give or take
const GUST_CROSS = 5;                   // seconds one takes to cross the meadow
const LIGHT = 1.1;                      // seconds a note's light stays on the grass
const MAX_OLD = 260;                    // old meadow plants kept; past that the oldest fold away. More than one song grows

export function createGarden(c, { rng = Math.random, clearEvery = 300, dim = DIM, wind = 1 } = {}) {
  if (clearEvery > 0) clearEvery = Math.max(clearEvery, 2 * FADE);   // never shorter than its own fade
  const ctx = c.ctx;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const speck = i => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };   // a fixed scatter, 0..1
  const plants = [];
  const particles = [];
  const ripples = [];
  const lights = [];                    // notes just landed, lighting the grass around them: { p (the plant), x, z, color, a, t }
  const air = new Float32Array(65);     // how far the wind leans things over right now, across the screen
  const pending = [];
  const players = new Map();            // pid → { name, color, inst, home, vine, lily, fern }
  const stars = Array.from({ length: 170 }, () => ({ x: rng(), y: rng() * 0.62, r: 0.4 + rng() * 1.3, ph: rng() * 7, sp: 0.5 + rng() * 2 }));
  const grass = Array.from({ length: 260 }, () => ({ x: rng(), z: rng(), h: 0.012 + rng() * 0.03, ph: rng() * 7, lean: (rng() - 0.5) * 0.6 }))
    .flatMap((b, i) => {                   // most stand in clumps, fanned out from one foot, with a few strays between
      const n = i % 4 ? 3 + i % 5 : 1;
      return Array.from({ length: n }, (_, k) => {
        const out = n > 1 ? (k / (n - 1) - 0.5) * 2 : 0, j = speck(i * 9 + k);
        return { x: b.x + out * 0.004 + (j - 0.5) * 0.003, z: clamp(b.z + (speck(i * 7 + k * 3) - 0.5) * 0.02, 0, 0.999), h: b.h * (1.25 - 0.45 * Math.abs(out)) * (0.75 + 0.5 * j), ph: b.ph + k * 0.3, lean: b.lean * 0.5 + out * 0.5, lit: j > 0.66 };
      });
    }).sort((a, b) => a.z - b.z);
  // the nearest grass of all, along the bottom edge: tall, dark and out of the light
  const fringe = Array.from({ length: 90 }, (_, i) => {
    const x = (i + speck(i) * 1.6) / 90, tall = 0.5 + 0.5 * Math.sin(x * 19 + 1) * Math.sin(x * 7.3);
    return { x, h: 0.035 + 0.075 * tall * (0.5 + speck(i + 300)), ph: speck(i + 600) * 7, lean: (speck(i + 900) - 0.5) * 0.9, w: 0.7 + 0.6 * speck(i + 1200) };
  });
  const grassIn = Array.from({ length: SLICES }, (_, i) =>
    [false, true].map(lit => grass.filter(b => Math.floor(b.z * SLICES) === i && b.lit === lit)));   // strips, far → near, each in two tones
  const flies = Array.from({ length: 70 }, (_, i) => ({ i, x: rng(), y: 0.55 + rng() * 0.38, ph: rng() * 50, sp: 0.4 + rng() * 0.8 }));
  let pulse = 0, kick = 0, chordGlow = 0;
  let beat = 0, chord = '', nextChord = '', keyName = '', bpm = 0, progression = '';
  let growth = 0;                       // 0..1: how far the garden has come
  let notes = 0;
  let started = 0;
  let progress = null;                  // 0..1 through the piece's run, from the engine clock
  let showHud = true;
  let old = 0;                          // how many of the plants are kept as pictures
  let size = '';                        // the canvas size those pictures were made for
  let since = 0;                        // when this garden began growing (reset by each clear)
  let clearAt = 0;                      // when the fade-out before the next clear starts
  let land = null;                      // { canvas, ctx }: the bare ground, painted once for each size
  let veil = null;                      // { canvas, ctx }: the whole meadow is drawn here while it fades as one
  let fade = 0;                         // while > 0: seconds into a clear (fade out, wipe, fade in)
  let rest = null;                      // { from, to } while a new song's drum loops rest (ring round the moon, sprouting meadow), then the wave

  // ---- geometry -------------------------------------------------------------
  const W = () => c.width, H = () => c.height;
  const baseY = z => H() * (0.68 + 0.27 * z);
  const scaleZ = z => 0.55 + 0.75 * z;
  const homeOf = index => 0.1 + 0.8 * ((0.5 + index * 0.618034) % 1);
  const ease = t => 1 - (1 - clamp(t, 0, 1)) ** 3;
  const gauss = () => (rng() + rng() + rng() - 1.5) / 1.5;

  // ---- colour ---------------------------------------------------------------------
  const rgbCache = new Map();
  function rgb(hex) {
    let v = rgbCache.get(hex);
    if (!v) {
      const h = hex.replace('#', '');
      const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
      v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      rgbCache.set(hex, v);
    }
    return v;
  }
  const mixCache = new Map();
  function mix(a, b, t) {
    const key = `${a}${b}${t}`;
    let s = mixCache.get(key);
    if (!s) {
      const A = rgb(a), B = rgb(b);
      const m = A.map((x, i) => Math.round(x + (B[i] - x) * t));
      s = `rgb(${m[0]},${m[1]},${m[2]})`;
      if (mixCache.size > 4000) mixCache.clear();
      mixCache.set(key, s);
    }
    return s;
  }
  const blend = (a, b, t) => {
    const A = rgb(a), B = rgb(b);
    return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * t).toString(16).padStart(2, '0')).join('');
  };
  // Every colour a plant is drawn with, worked out once as it's planted. Solid, so near things
  // cover far ones; distance is haze, and each plant is a touch lighter or darker than its neighbours.
  function paint(p) {
    const far = clamp((1 - p.z) * 0.62 + (p.ambient ? 0.12 : 0), 0, 0.7);
    const tone = (p.seed - 0.5) * 0.3;
    const base = tone > 0 ? blend(p.color, '#ffffff', tone) : blend(p.color, '#1a1036', -tone);
    const c = (to, t) => blend(blend(blend(base, to, t), HAZE, far), NIGHT, dim);
    return {
      stem: c('#0b2a1c', 0.66), stemLit: c('#3f7a5c', 0.5),
      leaf: c('#2a7350', 0.62), leafDark: c('#0c3226', 0.74), vein: c('#4f9a72', 0.6),
      lit: c('#ffffff', 0.36), body: c('#ffffff', 0.08), dark: c('#1c0f3a', 0.34), deep: c('#12082a', 0.62),
      core: c('#fff4c8', 0.78), coreDark: c('#7a4a20', 0.5), pale: c('#cfc8bd', 0.55), paleDark: c('#3a3048', 0.6),
      spot: c('#ffffff', 0.8), tip: c('#ffffff', 0.2),
      glow: (0.55 + 0.45 * p.z) * (p.ambient ? 0.7 : 1),
      side: p.x < MOON_X ? 1 : -1,       // which way the moon is
    };
  }
  const grassColor = Array.from({ length: SLICES }, (_, i) => [0, 0.22].map(lit => blend(blend('#142c36', '#173a2c', i / (SLICES - 1)), '#7fb5a0', lit)));
  const sprites = new Map();
  function sprite(color) {
    let s = sprites.get(color);
    if (s) return s;
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d');
    const [r, gg, b] = rgb(color);
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, `rgba(${r},${gg},${b},1)`);
    grd.addColorStop(0.18, `rgba(${r},${gg},${b},0.6)`);
    grd.addColorStop(0.45, `rgba(${r},${gg},${b},0.16)`);
    grd.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
    return s;
  }
  function glow(g, x, y, r, color, a, ry = r) {
    if (a <= 0.01 || r <= 0.5) return;
    g.globalAlpha = Math.min(1, a);
    g.drawImage(sprite(color), x - r, y - ry, r * 2, ry * 2);
  }

  // ---- plants -------------------------------------------------------------------------
  function addPlant(type, { pid = null, color, x, z, pitch = 0.5, preGrown = false, at }) {
    const now = at ?? performance.now() / 1000;
    const p = {
      type, pid, color, x: clamp(x, 0.02, 0.98), z, pitch, seed: rng(), lean: (rng() - 0.5) * 1.6,
      born: preGrown ? now - 40 : now, grow: 1.1, ambient: pid == null,
    };
    p.paint = paint(p);
    if (type === 'bell') { p.h = 0.1 + 0.24 * pitch; p.bells = 1 + Math.floor(rng() * 3); p.grow = 1.3; }
    else if (type === 'daisy') { p.h = 0.07 + 0.2 * pitch; p.petals = 7 + Math.floor(rng() * 5); p.size = 0.6 + rng() * 0.6; }
    else if (type === 'mushroom') {
      p.h = 0.025 + 0.04 * (1 - pitch); p.capW = 0.03 + 0.045 * (1 - pitch); p.grow = 0.9;
      p.cluster = Array.from({ length: 1 + Math.floor(rng() * 3) }, (_, i) => ({ dx: i ? (rng() - 0.5) * 0.05 : 0, k: i ? 0.45 + rng() * 0.35 : 1 }));
    } else if (type === 'puff') { p.h = 0.008 + rng() * 0.018; p.r = 0.005 + rng() * 0.006; p.grow = 0.5; }
    else if (type === 'star') { p.h = 0.02 + rng() * 0.035; p.r = 0.007 + rng() * 0.005; p.grow = 0.6; }
    else if (type === 'tuft') { p.h = 0.015 + rng() * 0.025; p.blades = 3 + Math.floor(rng() * 3); p.grow = 0.5; }
    else if (type === 'lily') { p.hT = 0.15 + 0.3 * pitch; p.hC = preGrown ? p.hT : 0.02; p.sing = preGrown ? 0 : 1; p.held = false; p.grow = 1.5; }
    else if (type === 'fern') { p.L = 0.16 + rng() * 0.1; p.max = 24; p.count = preGrown ? 24 : 0; p.active = !preGrown; p.lastAdd = now; }
    else if (type === 'vine') {
      p.pts = [[p.x, 0]];                 // [x fraction, height fraction above base]
      p.leaves = []; p.growing = true; p.bloom = 0; p.tx = p.x; p.len = 0; p.grow = 0.01;
    }
    if (preGrown && type === 'vine') { p.growing = false; }
    // keep the list sorted far → near
    let i = plants.length;
    while (i > 0 && plants[i - 1].z > z) i--;
    plants.splice(i, 0, p);
    return p;
  }

  function spot(pid) {
    const pl = pid != null ? players.get(pid) : null;
    if (pl) pl.home = clamp(pl.home + (rng() - 0.5) * 0.012, 0.06, 0.94);   // patches wander, so the garden fills
    const x = pl ? pl.home + gauss() * 0.11 : 0.03 + rng() * 0.94;
    const z = 0.12 + rng() * 0.88;
    const color = pl ? pl.color : MOON[Math.floor(rng() * MOON.length)];
    return { x, z, color };
  }

  // ---- wind ------------------------------------------------------------------------------
  // Now and then a gust crosses, one way or the other: things lean over as its front arrives, then rock back.
  function gustAt(n) {
    return { from: (n + 0.25 + 0.5 * speck(n * 3 + 1)) * GUST_EVERY, way: speck(n * 5 + 2) < 0.7 ? -1 : 1, force: (0.7 + 0.3 * speck(n * 7 + 3)) * wind };
  }
  function blow(now) {
    air.fill(0);
    const n = Math.floor(now / GUST_EVERY);
    for (const g of [gustAt(n - 1), gustAt(n)]) {
      for (let i = 0; i < air.length; i++) {
        const k = i / (air.length - 1), since = now - g.from - (g.way > 0 ? k : 1 - k) * GUST_CROSS;   // since its front got here
        if (since < -0.9 || since > 6) continue;
        const rise = since < 0 ? (1 + since / 0.9) ** 2 * (1 - 2 * since / 0.9) : 1;
        air[i] += g.way * g.force * rise * (since < 0 ? 1 : Math.exp(-since * 0.75) * (0.75 + 0.25 * Math.cos(since * 5)));
      }
    }
  }
  const windAt = x => air[Math.round(clamp(x, 0, 1) * 64)];
  // How far a plant leans, as a share of its height: always a little, more in a gust.
  const swayOf = (p, now) => Math.sin(now * 0.8 + p.seed * 10 + p.x * 3) * 0.02 + windAt(p.x) * (0.2 + 0.05 * Math.sin(now * 6 + p.seed * 20));

  // ---- events from the band ------------------------------------------------------------
  // a new song: start fading FADE early, so the wipe lands on its first beat
  function event(ev) { pending.push(ev.kind === 'song' ? { ...ev, at: ev.at - FADE, starts: ev.at } : ev); }

  function apply(ev, now) {
    if (ev.kind === 'beat') { beat = ev.beat; pulse = ev.beat === 0 ? 1 : 0.6; return; }
    if (ev.kind === 'song') {                  // a new song: the garden starts over with it
      if (!fade) fade = 1e-6;
      rest = ev.rest > 0 ? { from: ev.starts, to: ev.starts + ev.rest } : null;
      return;
    }
    if (ev.kind === 'sprout') { sprout(ev.type, now); return; }
    if (ev.kind === 'chord') { chord = ev.chord; nextChord = ev.next; keyName = ev.key ?? keyName; bpm = ev.bpm ?? bpm; progression = ev.progression ?? progression; chordGlow = 1; return; }
    const pl = ev.pid != null ? players.get(ev.pid) : null;
    // what a player is on now: their notes say, but not their drum loop playing on its own (loop)
    if (pl && ev.inst && !ev.loop) pl.inst = ev.inst;
    if (ev.kind === 'note') {
      notes++;
      const s = spot(ev.pid);
      if (ev.x != null) s.x = ev.x;
      let grown = null;                        // the plant this note grew, or grew a bit more
      if (ev.inst === 'bells') grown = addPlant('bell', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
      else if (ev.inst === 'pluck') grown = addPlant('daisy', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
      else if (ev.inst === 'bass') {
        // a new mushroom now and then; in between, the last one glows again
        if (pl?.shroom && now - pl.shroom.born < 2.6) { grown = pl.shroom; grown.flash = now; ripple(pl.shroom.x, pl.shroom.z, s.color, 0.6); }
        else {
          const m = addPlant('mushroom', { ...s, z: 0.55 + rng() * 0.45, pid: ev.pid, pitch: ev.pitch, at: now });
          if (pl) pl.shroom = m;
          ripple(m.x, m.z, s.color, 0.6);
          grown = m;
        }
      }
      else if (ev.inst === 'choir') {
        const lily = addPlant('lily', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
        lily.until = now + 2.6;
        grown = lily;
      } else if (ev.inst === 'arp') { arpNote(pl, ev, now); grown = pl?.fern; }
      if (grown) light(grown, pl ? 1 : 0.55);
    } else if (ev.kind === 'drum') {
      notes += 0.5;
      const s = spot(ev.pid);
      const d = ev.drum;
      if (d === 'kick') { ripple(s.x, 0.7 + rng() * 0.3, s.color, 1); kick = 1; if (rng() < 0.25) addPlant('puff', { ...s, pid: ev.pid, at: now }); }
      else if (d === 'snare' || d === 'clap') { burst(s.x, s.z, s.color, 14); if (rng() < 0.3) addPlant('star', { ...s, pid: ev.pid, at: now }); }
      else if (d === 'lowtom' || d === 'hightom') { ripple(s.x, s.z, s.color, 0.5); if (rng() < 0.55) addPlant('puff', { ...s, pid: ev.pid, at: now }); }
      else { burst(s.x, s.z, s.color, 3); if (rng() < 0.35) addPlant('tuft', { ...s, pid: ev.pid, at: now }); }
    } else if (ev.kind === 'hold' && pl) {
      hold(pl, ev, now);
    }
  }

  function hold(pl, ev, now) {
    if (ev.ph === 's' || ev.ph === 'm') pl.aurT = ev.inst === 'arp' ? 0.55 : 1;
    else if (ev.ph === 'e') pl.aurT = 0;
    if (ev.inst === 'pads') {
      if (ev.ph === 's') {
        if (pl.vine) finishVine(pl.vine, now);
        const s = spot(pl.id);
        pl.vine = addPlant('vine', { ...s, z: 0.35 + rng() * 0.6, pid: pl.id, at: now });
        pl.vine.tx = clamp(pl.home + (ev.x - 0.5) * 0.3, 0.03, 0.97);
        pl.vine.speed = 0.05 + ev.y * 0.07;
      } else if (ev.ph === 'm' && pl.vine) {
        pl.vine.tx = clamp(pl.home + (ev.x - 0.5) * 0.3, 0.03, 0.97);
        pl.vine.speed = 0.05 + ev.y * 0.07;
      } else if (ev.ph === 'e' && pl.vine) { finishVine(pl.vine, now); pl.vine = null; }
    } else if (ev.inst === 'choir') {
      if (ev.ph === 's') {
        if (pl.lily) pl.lily.held = false;
        const s = spot(pl.id);
        pl.lily = addPlant('lily', { ...s, pid: pl.id, pitch: ev.y, at: now });
        pl.lily.held = true;
      } else if (ev.ph === 'm' && pl.lily) {
        pl.lily.hT = 0.15 + 0.3 * ev.y;
      } else if (ev.ph === 'e' && pl.lily) { pl.lily.held = false; pl.lily = null; }
    } else if (ev.inst === 'arp') {
      if (ev.ph === 's') {
        if (pl.fern) pl.fern.active = false;
        pl.fern = addPlant('fern', { ...spot(pl.id), pid: pl.id, at: now });
      } else if (ev.ph === 'e' && pl.fern) { pl.fern.active = false; pl.fern = null; }
    }
  }

  function arpNote(pl, ev, now) {
    if (!pl) return;
    if (!pl.fern || pl.fern.count >= pl.fern.max || !pl.fern.active) {   // a quiet fern has started its fade
      if (pl.fern) pl.fern.active = false;
      pl.fern = addPlant('fern', { ...spot(pl.id), pid: pl.id, at: now });
    }
    pl.fern.count++;
    pl.fern.lastAdd = now;
  }

  function finishVine(v, now) {
    v.growing = false;
    v.bloomAt = now;
    v.born = now - v.grow;                 // counts as grown from here
  }

  // Light the ground at a plant's foot. A plant still lit from its last note brightens again, with no second light.
  function light(p, a) {
    const i = lights.findIndex(l => l.p === p);
    if (i >= 0) lights.splice(i, 1);
    lights.push({ p, x: p.x, z: p.z, color: p.color, a, t: i >= 0 ? 0.05 : 0 });
    if (lights.length > 24) lights.shift();
  }
  function ripple(x, z, color, size) { ripples.push({ x, z, color, size, t: 0 }); if (ripples.length > 40) ripples.shift(); }
  function burst(x, z, color, n) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (rng() - 0.5) * 2.2;
      const sp = 0.05 + rng() * 0.18;
      particles.push({ x, y: baseYf(z) - 0.01, vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp, life: 0, max: 0.8 + rng() * 0.9, color, size: 0.004 + rng() * 0.005, kind: 'pollen' });
    }
    if (particles.length > 500) particles.splice(0, particles.length - 500);
  }
  const baseYf = z => 0.68 + 0.27 * z;

  // ---- per-frame update ------------------------------------------------------------------
  function update(now, dt) {
    const fit = `${c.canvas.width} ${c.canvas.height} ${c.dpr}`;
    if (fit !== size) { plants.forEach(dropPicture); size = fit; }   // a new size: old plants are drawn live till they're pictured again
    if (!started) { started = now; since = now; clearAt = now + clearEvery; growth = 0.12; }
    if (clearEvery > 0 && !fade && now >= clearAt) { fade = 1e-6; clearAt = now + clearEvery; }   // from now, so a sleep or hidden tab clears once
    if (fade) {
      const was = fade;
      fade += dt;
      if (was < FADE && fade >= FADE) {
        wipe(now);
      }
      if (fade >= 2 * FADE) fade = 0;
    }
    if (rest && now >= rest.to) {              // the drums are back: light rolls out from under the moon
      const front = (now - rest.to) / WAVE, before = front - dt / WAVE;
      for (const p of plants) { const d = waveAt(p.x); if (d > before && d <= front) p.flash = now; }
      if (front > 1) rest = null;
    }
    let keep = 0;
    for (const ev of pending) {                 // due events in the order they were made
      if (ev.at <= now) apply(ev, now);
      else pending[keep++] = ev;
    }
    pending.length = keep;
    pulse *= Math.exp(-dt * 5);
    kick *= Math.exp(-dt * 7);
    chordGlow *= Math.exp(-dt * 0.5);
    for (const pl of players.values()) {
      const d = (pl.aurT ?? 0) - (pl.aur ?? 0);
      pl.aur = (pl.aur ?? 0) + d * Math.min(1, dt * (d > 0 ? 1.6 : 0.45));
    }
    const elapsed = now - since;
    const target = clamp(0.12 + elapsed / 150 + notes / 500, 0, 1);
    growth += (target - growth) * Math.min(1, dt * 0.5);   // eased, so a clear shrinks the grass gently

    for (const p of plants) {
      if (p.pic) continue;
      if (p.type === 'vine' && p.growing) growVine(p, dt, now);
      else if (p.type === 'lily') {
        p.hC += (p.hT - p.hC) * Math.min(1, dt * 2.2);
        const singing = p.held || (p.until && now < p.until);
        p.sing += ((singing ? 1 : 0.15) - p.sing) * Math.min(1, dt * 3);
        if (singing && rng() < dt * 7) seed(p);
      } else if (p.type === 'fern' && p.unroll) {
        p.count = Math.min(p.max, Math.floor(((now - p.born) / 2.5) * p.max));
        if (p.count === p.max) p.unroll = false;
      } else if (p.type === 'fern' && p.active && now - p.lastAdd > 4) p.active = false;
    }
    blow(now);
    for (const g of [gustAt(Math.floor(now / GUST_EVERY)), gustAt(Math.floor(now / GUST_EVERY) - 1)]) {   // a gust carries pollen along with it
      const k = (now - g.from) / GUST_CROSS;
      if (k > 0 && k < 1 && rng() < dt * 9 * g.force) {
        const z = rng(), x = g.way > 0 ? k : 1 - k;
        particles.push({ x: x + (rng() - 0.5) * 0.08, y: baseYf(z) - 0.02 - rng() * 0.14, vx: g.way * (0.12 + rng() * 0.12), vy: -0.015 - rng() * 0.03, life: 0, max: 2 + rng() * 2, color: MOON[Math.floor(rng() * MOON.length)], size: 0.002 + rng() * 0.002, kind: 'seed', ph: rng() * 7 });
      }
    }
    for (const l of lights) l.t += dt;
    while (lights.length && lights[0].t > LIGHT) lights.shift();
    for (const r of ripples) r.t += dt;
    while (ripples.length && ripples[0].t > 1.2) ripples.shift();
    for (const q of particles) {
      q.life += dt;
      q.x += q.vx * dt * (H() / W());
      q.y += q.vy * dt;
      q.x += windAt(q.x) * 0.05 * dt;
      if (q.kind === 'pollen') { q.vy += 0.12 * dt; q.vx *= 1 - dt * 0.8; }
      else { q.x += Math.sin(q.life * 2 + q.ph) * 0.004 * dt * 10; }
    }
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life > particles[i].max) particles.splice(i, 1);

    // players' plants: once settled they live PLANT_LIFE, then fade over PLANT_FADE and go
    let mine = 0;                              // players' plants not yet fading
    for (const p of plants) {
      if (p.ambient && p.fadeAt == null) continue;
      if (!p.ambient) mine++;
      if (p.fadeAt == null && settled(p, now)) p.fadeAt = now + PLANT_LIFE;
      p.alpha = p.fadeAt == null ? 1 : clamp(1 - (now - p.fadeAt) / PLANT_FADE, 0, 1);
      if (!p.ambient && p.fadeAt != null && p.fadeAt <= now) mine--;   // already going: doesn't count against the cap
    }
    if (mine > MAX_LIVE) {                     // a very busy room: the oldest start fading now
      const oldest = plants.filter(p => !p.ambient && p.fadeAt != null && p.fadeAt > now).sort((a, b) => a.fadeAt - b.fadeAt);
      for (const p of oldest.slice(0, mine - MAX_LIVE)) p.fadeAt = now;
    }
    for (let i = plants.length - 1; i >= 0; i--) if (plants[i].alpha === 0) plants.splice(i, 1);

    // the meadow's old plants become pictures, a few per frame, so there's little to draw live
    const live = plants.length - old;
    let made = 0;
    for (const p of plants) {
      if (made === 6) break;
      if (p.pic || !p.ambient || p.fadeAt != null || !settled(p, now)) continue;
      const age = now - p.born - p.grow;       // mid-gust it would be seen to change, so that waits a few seconds
      if (age > 20 || (age > 14 && Math.abs(windAt(p.x)) < 0.05) || live > MAX_LIVE) { takePicture(p, now); made++; }
    }
    if (old > MAX_OLD) {                       // an endless song: the oldest folds away like a player's plant
      const p = plants.reduce((a, b) => (b.pic && (!a || b.born < a.born) ? b : a), null);
      dropPicture(p);
      p.fadeAt = now;
    }
  }

  // Back to the first meadow: every plant, seed and ripple goes, and the count
  // starts again. Players keep their place and colour, and anyone mid-hold
  // gets a fresh vine or lily so their hold keeps showing.
  function wipe(now) {
    const held = [...players.values()].map(pl => ({
      pl,
      vine: pl.vine?.growing ? { tx: pl.vine.tx, speed: pl.vine.speed } : null,
      lily: pl.lily?.held ? { hT: pl.lily.hT } : null,
    }));
    plants.forEach(dropPicture);
    plants.length = 0;
    particles.length = 0;
    ripples.length = 0;
    lights.length = 0;
    for (const { pl, vine, lily } of held) {
      pl.vine = pl.lily = pl.fern = pl.shroom = null;
      if (vine) Object.assign(pl.vine = addPlant('vine', { ...spot(pl.id), z: 0.35 + rng() * 0.6, pid: pl.id, at: now }), vine);
      if (lily) Object.assign(pl.lily = addPlant('lily', { ...spot(pl.id), pid: pl.id, pitch: (lily.hT - 0.15) / 0.3, at: now }), lily, { held: true });
    }
    notes = 0;
    since = now;
    // with a rest, the new meadow comes up plant by plant and is all there when the drums return
    const span = rest ? rest.to - now - 1.5 : 0;
    if (span > 0) {
      for (let i = 0; i < SEED_PLANTS; i++) pending.push({ kind: 'sprout', type: MEADOW[Math.floor(rng() * MEADOW.length)], at: now + (span * (i + rng())) / SEED_PLANTS });
      fade = 0;                                // nothing to fade back in: it grows from bare ground
    } else seedGarden(SEED_PLANTS, now);
  }

  /** One meadow plant, growing up from the ground now. */
  function sprout(type, now) {
    const s = spot(null);
    const p = addPlant(type, { ...s, pitch: rng(), at: now });
    if (type === 'fern') { p.active = false; p.unroll = true; }   // an arp's fern grows a leaf a note; this one unrolls by itself
    ripple(s.x, s.z, s.color, 0.35);
  }

  /** How far through the wave (0..1) the light reaches x, spreading both ways from under the moon. */
  const waveAt = x => Math.abs(x - MOON_X) / MOON_X;

  function settled(p, now) {
    if (p.type === 'vine') return !p.growing && now - (p.bloomAt ?? 0) > 2;
    if (p.type === 'lily') return !p.held && !(p.until && now < p.until + 2) && Math.abs(p.hT - p.hC) < 0.002;
    if (p.type === 'fern') return !p.active && !p.unroll;
    return now - p.born > p.grow + 1;
  }

  function growVine(v, dt, now) {
    if (v.len > 0.48) return;
    v.acc = (v.acc ?? 0) + v.speed * dt;
    if (v.acc < 0.008) return;
    const last = v.pts[v.pts.length - 1];
    const age = now - v.born;
    const ny = last[1] + v.acc;
    v.acc = 0;
    const nx = last[0] + clamp(v.tx - last[0], -0.005, 0.005) + Math.sin(age * 2.4 + v.seed * 9) * 0.0035;
    v.len += Math.hypot((nx - last[0]) * W() / H(), ny - last[1]);
    v.pts.push([nx, ny]);
    if (v.pts.length % 3 === 0) v.leaves.push({ i: v.pts.length - 1, side: v.leaves.length % 2 ? 1 : -1, born: now, size: 0.7 + rng() * 0.5 });
  }

  function seed(p) {
    const x = p.x, y = baseYf(p.z) - p.hC * scaleZ(p.z) - 0.015;
    particles.push({ x: x + (rng() - 0.5) * 0.01, y, vx: (rng() - 0.5) * 0.02, vy: -0.03 - rng() * 0.05, life: 0, max: 3 + rng() * 2.5, color: p.color, size: 0.004 + rng() * 0.004, kind: 'seed', ph: rng() * 7 });
  }

  // ---- drawing -------------------------------------------------------------------------
  // An old meadow plant is drawn once onto a canvas just big enough for it, then copied from there.
  function takePicture(p, now) {
    const [left, right, up, down] = reach(p), k = c.dpr;
    const x = Math.floor((p.x * W() - left) * k), y = Math.floor((baseY(p.z) - up) * k);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((left + right) * k) + 1; canvas.height = Math.ceil((up + down) * k) + 1;
    const g = canvas.getContext('2d');
    g.setTransform(k, 0, 0, k, -x, -y);
    drawPlant(g, p, now, 0, true);
    p.pic = { canvas, x, y };
    old++;
  }
  function dropPicture(p) {
    if (!p.pic) return;
    p.pic.canvas.width = p.pic.canvas.height = 0;   // frees its memory now, not at some later clean-up
    p.pic = null;
    old--;
  }
  // How far a full-grown meadow plant and its glow stretch from its foot: left, right, up, down.
  // Kept tight, since empty picture costs as much to copy as plant.
  function reach(p) {
    const u = H() * scaleZ(p.z), h = (p.h ?? 0) * u, foot = [0.034 * u, 0.012 * H()];
    const box = (side, up, down = 0, lean = 0) => [Math.max(side - Math.min(0, lean), foot[0]) + 2, Math.max(side + Math.max(0, lean), foot[0]) + 2, up + 2, Math.max(down, foot[1]) + 2];
    switch (p.type) {
      case 'bell': return box(u * 0.045, h * 0.95 + u * 0.03, u * 0.06 - h * 0.6, p.lean * h * 0.45);
      case 'daisy': return box(Math.max(u * 0.06 * p.size, h * 0.15), h + u * 0.06 * p.size, u * 0.06 * p.size - h, p.lean * h * 0.18);
      case 'mushroom': return box((p.cluster.length > 1 ? u * 0.025 : 0) + p.capW * u * 1.1, h + p.capW * u * 1.1, p.capW * u * 1.1);
      case 'lily': return box(Math.max(p.hC * u * 0.2, u * 0.085), p.hC * u + u * 0.1, u * 0.085 - p.hC * u);
      case 'fern': return box(p.L * u * 0.18, p.L * u * 1.2, 0, p.lean * p.L * u * 0.55);
      case 'puff': return box(p.r * u * 3.3, h + p.r * u * 3.3, p.r * u * 3.3 - h);
      case 'star': return box(p.r * u * 3.1, h + p.r * u * 3.1, p.r * u * 3.1 - h);
      default: return box(h * 0.7 + u * 0.008, h + u * 0.008);      // tuft
    }
  }

  function layer() {                           // a screen-sized canvas
    const canvas = document.createElement('canvas');
    canvas.width = c.canvas.width; canvas.height = c.canvas.height;
    return { canvas, ctx: canvas.getContext('2d') };
  }
  const fits = l => l && l.canvas.width === c.canvas.width && l.canvas.height === c.canvas.height;

  function drawPlant(g, p, now, pul, still = false) {
    const Wd = W(), Hd = H();
    const s = scaleZ(p.z);
    const bx = p.x * Wd, by = baseY(p.z);
    const age = now - p.born;
    const gr = ease(age / p.grow);
    const fresh = still ? 0 : Math.max(0, 1 - age / 0.6, p.flash ? 1 - (now - p.flash) / 0.5 : 0);
    const beatAmp = still ? 0 : pul * (0.35 + 0.65 * Math.exp(-age / 10));
    const sway = still ? 0 : swayOf(p, now);
    const P = p.paint, side = P.side;
    // a player's plant leaves by folding back into the ground, solid until the very end
    const going = still ? 1 : p.alpha ?? 1;
    const A = Math.min(1, going / 0.4);
    const lum = P.glow * A;
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = A;
    g.lineCap = 'round';
    const fold = going < 1;
    if (fold) {
      const k = 1 - (1 - going) ** 2 * 0.9;
      g.save(); g.translate(bx, by); g.scale(k ** 0.6, k); g.translate(-bx, -by);
    }
    // light behind a bloom, and a soft dark edge between it and whatever stands behind it
    const back = (x, y, r, gl, a) => {
      glow(g, x, y, r * 1.75, '#050814', 0.55 * A);
      g.globalCompositeOperation = 'lighter';
      glow(g, x, y, gl, p.color, a * lum);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = A;
    };
    // a note just landed: light washes over the front too
    const front = (x, y, r) => {
      if (fresh <= 0) return;
      g.globalCompositeOperation = 'lighter';
      glow(g, x, y, r, p.color, fresh * 0.8 * lum);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = A;
    };
    const stem = (w, path) => {
      g.strokeStyle = P.stem; g.lineWidth = w; path(0);
      if (w > 1.8) { g.strokeStyle = P.stemLit; g.lineWidth = w * 0.4; path(side * w * 0.22); }
    };

    // a soft shadow at its foot, on the side away from the moon, and its own light on the ground there
    const foot = Hd * s * (p.type === 'mushroom' ? p.capW * 0.75 : 0.024) * gr;
    glow(g, bx - side * foot * 0.35, by + foot * 0.06, foot, '#01040a', 0.7 * A, foot * 0.26);
    g.globalCompositeOperation = 'lighter';
    glow(g, bx, by, Hd * 0.034 * s * gr, p.color, (0.2 + 0.15 * beatAmp) * lum, Hd * 0.009 * s);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = A;

    switch (p.type) {
      case 'bell': {
        const hp = p.h * Hd * s;
        const gs = Math.min(1, gr / 0.7);
        const x1 = bx + p.lean * hp * 0.45 + sway * hp, y1 = by - hp * 0.8;
        const cx = bx + p.lean * hp * 0.05 + sway * hp * 0.5, cy = by - hp * 1.15;
        stem(Math.max(1, 2 * s), o => quadPart(g, bx + o, by, cx + o, cy, x1 + o, y1, gs));
        const open = ease((gr - 0.55) / 0.45);
        if (open <= 0) break;
        for (let k = p.bells - 1; k >= 0; k--) {
          const t = 1 - k * 0.2;
          const [mx, qy] = quadAt(bx, by, cx, cy, x1, y1, t);
          const r = Hd * 0.015 * s * (1 - k * 0.12) * open * (1 + 0.18 * beatAmp);
          const my = qy + r * 0.8;
          back(mx, my + r * 0.7, r, r * (2.8 + 3 * fresh), 0.4 + 0.45 * beatAmp + fresh);
          g.fillStyle = P.stem;
          const sw = Math.max(0.8, s);
          g.fillRect(mx - sw / 2, qy, sw, r * 0.7);
          // the inside of the bell, seen under its hem
          g.fillStyle = P.deep;
          g.beginPath(); g.ellipse(mx, my + r * 1.1, r * 0.84, r * 0.2, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = P.core;
          g.beginPath(); g.arc(mx, my + r * 1.16, r * 0.15, 0, Math.PI * 2); g.fill();
          g.fillStyle = P.dark;
          bellShape(g, mx, my, r, -1, 1);
          g.fillStyle = P.body;
          bellShape(g, mx, my, r, side > 0 ? -0.35 : -1, side > 0 ? 1 : 0.35);
          g.fillStyle = P.lit;
          bellShape(g, mx, my, r, side > 0 ? 0.35 : -0.78, side > 0 ? 0.78 : -0.35);
          front(mx, my + r * 0.6, r * 4);
        }
        break;
      }
      case 'daisy': {
        const hp = p.h * Hd * s;
        const gs = Math.min(1, gr / 0.6);
        const tx = bx + p.lean * hp * 0.18 + sway * hp, ty = by - hp;
        const cx = bx + p.lean * hp * 0.02, cy = by - hp * 0.5;
        stem(Math.max(1, 1.8 * s), o => quadPart(g, bx + o, by, cx + o, cy, tx + o, ty, gs));
        if (gs > 0.4) {
          const [lx, ly] = quadAt(bx, by, cx, cy, tx, ty, 0.3);
          const L = hp * 0.13 * ease((gs - 0.4) / 0.6);
          leaf(g, P, lx, ly, L, -0.9 + p.lean * 0.2);
          leaf(g, P, lx, ly, L * 0.8, Math.PI + 0.9 + p.lean * 0.2);
        }
        const open = ease((gr - 0.5) / 0.5);
        if (open <= 0) break;
        const r = Hd * 0.019 * s * p.size * open * (1 + 0.15 * beatAmp);
        back(tx, ty, r, r * (3 + 3 * fresh), 0.3 + 0.35 * beatAmp + fresh);
        petals(g, P, tx, ty, r, p.petals, p.seed * 6, 0.62, 0.6, 0.2, 0.8);
        core(g, P, tx, ty, r * 0.28);
        front(tx, ty, r * 3);
        break;
      }
      case 'mushroom': {
        for (let i = 0; i < p.cluster.length; i++) {
          const m = p.cluster[i];
          const x = bx + m.dx * Hd * s;
          const sh = p.h * Hd * s * m.k * ease(gr / 0.5);
          const cw = p.capW * Hd * s * m.k * ease((gr - 0.25) / 0.75) * (1 + 0.1 * beatAmp);
          const top = by - sh;
          const sw = Math.max(1.5, cw * 0.14 + 2 * s);
          if (cw > 1) back(x, top, cw * 0.42, cw * (1.1 + fresh), 0.35 + 0.4 * beatAmp + fresh);
          const stalk = (l, r) => {
            g.beginPath();
            g.moveTo(x + sw * 0.6 * l, by);
            g.quadraticCurveTo(x + sw * 0.35 * l, by - sh * 0.5, x + sw * 0.4 * l, top);
            g.lineTo(x + sw * 0.4 * r, top);
            g.quadraticCurveTo(x + sw * 0.35 * r, by - sh * 0.5, x + sw * 0.6 * r, by);
            g.fill();
          };
          g.fillStyle = P.paleDark; stalk(-1, 1);
          g.fillStyle = P.pale; side > 0 ? stalk(-0.2, 1) : stalk(-1, 0.2);
          if (cw <= 1) continue;
          // the cap's shadow on its stalk
          g.fillStyle = P.deep;
          g.beginPath(); g.ellipse(x, top + cw * 0.05, cw * 0.36, cw * 0.1, 0, 0, Math.PI * 2); g.fill();
          const grd = g.createLinearGradient(x + side * cw * 0.2, top - cw * 0.36, x - side * cw * 0.16, top + cw * 0.06);
          grd.addColorStop(0, P.lit);
          grd.addColorStop(0.45, P.body);
          grd.addColorStop(1, P.deep);
          g.fillStyle = grd;
          g.beginPath();
          g.ellipse(x, top, cw * 0.5, cw * 0.34, 0, Math.PI, Math.PI * 2);
          g.ellipse(x, top, cw * 0.5, cw * 0.075, 0, 0, Math.PI);
          g.fill();
          g.fillStyle = P.spot;
          g.beginPath();
          for (let k = 0; k < 3; k++) {
            const a = Math.PI * (1.2 + k * 0.3 + p.seed * 0.1);
            const sx = x + Math.cos(a) * cw * 0.3, sy = top + Math.sin(a) * cw * 0.2;
            g.moveTo(sx + cw * 0.05, sy);
            g.ellipse(sx, sy, cw * 0.05, cw * 0.038, 0, 0, Math.PI * 2);
          }
          g.fill();
          front(x, top, cw * 1.3);
        }
        break;
      }
      case 'puff': {
        const sh = p.h * Hd * s * gr;
        const r = p.r * Hd * s * gr * (1 + 0.25 * beatAmp);
        const x = bx + sway * sh, y = by - sh;
        g.strokeStyle = P.stem;
        g.lineWidth = Math.max(0.8, s);
        g.beginPath(); g.moveTo(bx, by); g.lineTo(x, y); g.stroke();
        back(x, y, r, r * (3.2 + 3 * fresh), 0.45 + 0.4 * beatAmp + fresh);
        ball(g, P, x, y, r);
        front(x, y, r * 4);
        break;
      }
      case 'star': {
        const sh = p.h * Hd * s * Math.min(1, gr * 1.4);
        const r = p.r * Hd * s * ease((gr - 0.3) / 0.7) * (1 + 0.3 * beatAmp);
        const tx = bx + sway * sh, ty = by - sh;
        g.strokeStyle = P.stem;
        g.lineWidth = Math.max(0.8, s);
        g.beginPath(); g.moveTo(bx, by); g.lineTo(tx, ty); g.stroke();
        if (r > 0.5) {
          back(tx, ty, r * 0.7, r * (3 + 3 * fresh), 0.45 + 0.45 * beatAmp + fresh);
          for (const half of [0, 1]) {         // each point is folded down its middle: one face lit, one not
            g.fillStyle = half ? P.body : P.spot;
            g.beginPath();
            for (let i = 0; i < 4; i++) {
              const a = (i / 4) * Math.PI * 2 + p.seed, b = a + (half ? 1 : -1) * Math.PI / 4;
              g.moveTo(tx, ty);
              g.lineTo(tx + Math.cos(a) * r, ty + Math.sin(a) * r);
              g.lineTo(tx + Math.cos(b) * r * 0.3, ty + Math.sin(b) * r * 0.3);
              g.closePath();
            }
            g.fill();
          }
          front(tx, ty, r * 4);
        }
        break;
      }
      case 'tuft': {
        const hp = p.h * Hd * s * gr;
        g.strokeStyle = P.leaf;
        g.lineWidth = Math.max(0.8, 1.4 * s);
        const tips = [];
        g.beginPath();
        for (let i = 0; i < p.blades; i++) {
          const a = (i / (p.blades - 1 || 1) - 0.5) * 1.1 + p.lean * 0.2;
          const tx = bx + Math.sin(a) * hp * 0.7 + sway * hp, ty = by - Math.cos(a) * hp * (1 - Math.abs(a) * 0.2);
          g.moveTo(bx + i - p.blades / 2, by); g.quadraticCurveTo(bx, by - hp * 0.5, tx, ty);
          tips.push(tx, ty);
        }
        g.stroke();
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < tips.length; i += 2) glow(g, tips[i], tips[i + 1], Hd * 0.006 * s * (1 + 2 * fresh + beatAmp), p.color, (0.6 + fresh) * lum);
        break;
      }
      case 'lily': {
        const hp = p.hC * Hd * s;
        const tx = bx + sway * hp * 0.8, ty = by - hp;
        stem(Math.max(1, 1.6 * s), o => { g.beginPath(); g.moveTo(bx + o, by); g.quadraticCurveTo(bx + o + p.lean * hp * 0.1, by - hp * 0.5, tx + o, ty); g.stroke(); });
        leaf(g, P, bx, by, hp * 0.24, Math.PI + 1.3);
        leaf(g, P, bx, by, hp * 0.3, -1.25 + p.lean * 0.1);
        const r = Hd * 0.017 * s * (1 + 0.08 * beatAmp + 0.15 * p.sing);
        back(tx, ty - r * 0.7, r, r * (4 + 4 * p.sing), 0.3 + 0.55 * p.sing + 0.25 * beatAmp);
        const bud = (l, w) => {                // a petal of the bud, from its left edge l to its right edge w
          g.beginPath();
          g.moveTo(tx, ty + r * 0.2);
          g.bezierCurveTo(tx + r * 1.2 * w, ty, tx + r * 0.7 * w, ty - r * 1.5, tx, ty - r * 1.9);
          g.bezierCurveTo(tx + r * 0.7 * l, ty - r * 1.5, tx + r * 1.2 * l, ty, tx, ty + r * 0.2);
          g.fill();
        };
        g.fillStyle = P.dark; bud(-1, 1);
        g.fillStyle = P.body; side > 0 ? bud(-0.4, 1) : bud(-1, 0.4);
        g.fillStyle = P.lit; bud(-0.4, 0.4);
        if (p.sing > 0.16) {                   // lit from within while it sings
          g.globalCompositeOperation = 'lighter';
          glow(g, tx, ty - r * 0.6, r * 1.5, p.color, 0.8 * (p.sing - 0.15) * lum);
        }
        break;
      }
      case 'fern': {
        const L = p.L * Hd * s;
        const x1 = bx + p.lean * L * 0.55 + sway * L, y1 = by - L * 0.85;
        const cx = bx + p.lean * L * 0.1, cy = by - L * 1.2;
        const reveal = Math.min(1, (p.count + 1.5) / (p.max + 1.5));
        stem(Math.max(1, 1.8 * s), o => quadPart(g, bx + o, by, cx + o, cy, x1 + o, y1, reveal));
        // one side of the frond faces the moon; each side's leaflets go in two fills, not two each
        const ls = [[], []];
        for (let i = 0; i < p.count; i++) {
          const t = (i + 1) / (p.max + 1.5);
          const [qx, qy] = quadAt(bx, by, cx, cy, x1, y1, t);
          const [dx, dy] = quadTan(bx, by, cx, cy, x1, y1, t);
          const a = Math.atan2(dy, dx), len = L * 0.16 * (1 - t * 0.55);
          if (len >= 0.8) { ls[0].push([qx, qy, len, a - 1.1]); ls[1].push([qx, qy, len, a + 1.1]); }
        }
        for (const k of side > 0 ? [0, 1] : [1, 0]) {
          const lit = (k === 1) === (side > 0), under = lit ? P.body : P.deep, over = lit ? P.lit : P.dark;
          const fillAll = (some) => {
            g.fillStyle = under; g.beginPath(); for (const l of some) leafPath(g, ...l, 0); g.fill();
            g.fillStyle = over; g.beginPath(); for (const l of some) leafPath(g, ...l, side); g.fill();
          };
          fillAll(ls[k].slice(0, 13));
          for (const l of ls[k].slice(13)) fillAll([l]);   // they crowd together at the curl, so there each lies on the last
        }
        if (p.count && !still && now - p.lastAdd < 0.4) {
          const [qx, qy, len] = ls[0][ls[0].length - 1] ?? [bx, by, 0];
          g.globalCompositeOperation = 'lighter';
          glow(g, qx, qy, len * 2.2, p.color, 0.9 * lum);
          g.globalCompositeOperation = 'source-over';
        }
        if (p.active || reveal < 1) {
          // the fiddlehead curl at the growing tip
          const [qx, qy] = quadAt(bx, by, cx, cy, x1, y1, reveal);
          g.globalAlpha = A;
          g.strokeStyle = P.tip;
          g.lineWidth = Math.max(1, 1.5 * s);
          g.beginPath();
          const r0 = L * 0.05;
          for (let k = 0; k <= 20; k++) {
            const a = k * 0.5 + (p.lean > 0 ? 0 : Math.PI);
            const rr = r0 * (1 - k / 22);
            const px = qx + Math.cos(a) * rr * (p.lean > 0 ? 1 : -1), py = qy - r0 + Math.sin(a) * rr;
            k ? g.lineTo(px, py) : g.moveTo(px, py);
          }
          g.stroke();
          if (!still) {
            g.globalCompositeOperation = 'lighter';
            glow(g, qx, qy - r0, L * 0.12, p.color, (0.4 + 0.5 * beatAmp) * lum);
          }
        }
        break;
      }
      case 'vine': {
        if (p.pts.length < 2) break;
        const pts = p.pts.map(([x, h]) => [x * Wd, by - h * Hd * s]);
        const swayAt = (i) => (still ? 0 : Math.sin(now * 0.9 + i * 0.15 + p.seed * 7) * (i / pts.length) * Hd * 0.006 + windAt(p.x) * (i / pts.length) ** 2 * (by - pts[pts.length - 1][1]) * 0.22);
        stem(Math.max(1.2, 2.6 * s), o => {
          g.beginPath();
          g.moveTo(pts[0][0] + o, pts[0][1]);
          for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0] + swayAt(i) + o, pts[i][1]);
          g.stroke();
        });
        for (const lf of p.leaves) {
          const a = pts[lf.i], b = pts[Math.max(0, lf.i - 1)];
          if (!a) continue;
          const ang = Math.atan2(a[1] - b[1], a[0] - b[0]) + lf.side * 1.0;
          const L = Hd * 0.018 * s * lf.size * (still ? 1 : ease((now - lf.born) / 0.6));
          leaf(g, P, a[0] + swayAt(lf.i), a[1], L, ang);
        }
        const tip = pts[pts.length - 1];
        const tx = tip[0] + swayAt(pts.length - 1), ty = tip[1];
        if (p.growing && !still) {
          g.globalCompositeOperation = 'lighter';
          glow(g, tx, ty, Hd * 0.03 * s * (1 + 0.4 * beatAmp), p.color, 0.8 * lum);
        }
        if (p.bloomAt) {
          const open = still ? 1 : ease((now - p.bloomAt) / 0.9);
          const r = Hd * 0.02 * s * open * (1 + 0.15 * beatAmp);
          back(tx, ty, r, r * 3.5, 0.4 + 0.4 * beatAmp);
          petals(g, P, tx, ty, r, 5, p.seed * 3, 0.55, 0.55, 0.33, 1);
          core(g, P, tx, ty, r * 0.25);
        }
        break;
      }
    }
    if (fold) g.restore();
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  // ---- parts: two flat tones, the lighter one facing the moon ---------------------------
  // The slice of a bell between l and w (-1 its left edge, 1 its right).
  function bellShape(g, x, y, r, l, w) {
    const hem = k => y + r * (1 + 0.15 * k * k);
    g.beginPath();
    g.moveTo(x, y - r * 0.25);
    g.quadraticCurveTo(x + r * 0.95 * w, y, x + r * 0.85 * w, hem(w));
    g.quadraticCurveTo(x + r * 0.425 * (l + w), y + r * (1 - 0.15 * Math.abs(w - l) / 2), x + r * 0.85 * l, hem(l));
    g.quadraticCurveTo(x + r * 0.95 * l, y, x, y - r * 0.25);
    g.fill();
  }
  // A ring of petals: those turned to the moon are lighter, and each has a crease down it.
  function petals(g, P, x, y, r, n, turn, at, long, wide, squash) {
    for (const tone of ['dark', 'body', 'lit']) {       // one fill a tone, not one a petal
      g.fillStyle = P[tone];
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + turn, ca = Math.cos(a), sa = Math.sin(a);
        const face = ca * 0.6 * P.side - sa * 0.8;
        if (tone !== (face > 0.35 ? 'lit' : face > -0.45 ? 'body' : 'dark')) continue;
        const px = x + ca * r * at, py = y + sa * r * at * squash;
        g.moveTo(px + ca * r * long, py + sa * r * long);
        g.ellipse(px, py, r * long, r * wide, a, 0, Math.PI * 2);
      }
      g.fill();
    }
    if (r < 6) return;
    g.fillStyle = P.dark;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + turn, ca = Math.cos(a) * r, sa = Math.sin(a) * r * squash;
      sliver(g, x + ca * 0.3, y + sa * 0.3, x + ca * 0.9, y + sa * 0.9, r * 0.07);
    }
    g.fill();
  }
  function core(g, P, x, y, r) {
    g.fillStyle = P.coreDark;
    g.beginPath(); g.arc(x, y + r * 0.12, r * 1.12, 0, Math.PI * 2); g.fill();
    g.fillStyle = P.core;
    g.beginPath(); g.arc(x + P.side * r * 0.1, y - r * 0.1, r * 0.88, 0, Math.PI * 2); g.fill();
  }
  function ball(g, P, x, y, r) {
    g.fillStyle = P.dark;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = P.lit;
    g.beginPath(); g.arc(x + P.side * r * 0.14, y - r * 0.14, r * 0.78, 0, Math.PI * 2); g.fill();
    g.fillStyle = P.spot;
    g.beginPath(); g.arc(x + P.side * r * 0.32, y - r * 0.34, r * 0.28, 0, Math.PI * 2); g.fill();
  }
  // A leaf folded down its middle: one half lit, a midrib, and side veins once it's big enough to see them.
  function leaf(g, P, x, y, len, ang) {
    if (len < 0.8) return;
    g.fillStyle = P.leafDark; g.beginPath(); leafPath(g, x, y, len, ang, 0); g.fill();
    g.fillStyle = P.leaf; g.beginPath(); leafPath(g, x, y, len, ang, P.side); g.fill();
    if (len < 9) return;
    const c0 = Math.cos(ang), s0 = Math.sin(ang);
    g.fillStyle = P.vein;
    const w = Math.max(0.9, len * 0.02);
    g.beginPath();
    sliver(g, x, y, x + c0 * len * 0.95, y + s0 * len * 0.95, w);
    if (len > 30) {
      for (let k = 1; k < 6; k++) {
        const t = k / 7, o = len * 0.46 * t * (1 - t), u = t + 0.1;
        const vx = x + c0 * len * t, vy = y + s0 * len * t, ex = x + c0 * len * u, ey = y + s0 * len * u;
        sliver(g, vx, vy, ex - s0 * o, ey + c0 * o, w * 0.8);
        sliver(g, vx, vy, ex + s0 * o, ey - c0 * o, w * 0.8);
      }
    }
    g.fill();
  }
  // Adds a thin line to the path, w wide at its start and tapering to nothing. Filled: far cheaper than a stroke.
  function sliver(g, x0, y0, x1, y1, w) {
    const d = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = (y0 - y1) / d * w / 2, ny = (x1 - x0) / d * w / 2;
    g.moveTo(x0 + nx, y0 + ny); g.lineTo(x1, y1); g.lineTo(x0 - nx, y0 - ny);
  }
  // Adds a leaf to the path: the whole of it (side 0), or the half facing the moon.
  function leafPath(g, x, y, len, ang, side) {
    const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
    const nx = -Math.sin(ang) * len * 0.32, ny = Math.cos(ang) * len * 0.32;
    const mx = (x + ex) / 2, my = (y + ey) / 2;
    const up = nx * 0.5 * side - ny * 0.85 > 0 ? 1 : -1;
    g.moveTo(x, y);
    g.quadraticCurveTo(mx + nx * up, my + ny * up, ex, ey);
    if (side) g.lineTo(x, y);
    else g.quadraticCurveTo(mx - nx * up, my - ny * up, x, y);
  }

  function quadAt(x0, y0, cx, cy, x1, y1, t) {
    const u = 1 - t;
    return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1];
  }
  function quadTan(x0, y0, cx, cy, x1, y1, t) {
    return [2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx), 2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy)];
  }
  // Stroke the first fraction t of a quadratic curve (de Casteljau split).
  function quadPart(g, x0, y0, cx, cy, x1, y1, t) {
    if (t <= 0) return;
    const ax = x0 + (cx - x0) * t, ay = y0 + (cy - y0) * t;
    const [ex, ey] = quadAt(x0, y0, cx, cy, x1, y1, t);
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(ax, ay, ex, ey);
    g.stroke();
  }

  // ---- the scene -------------------------------------------------------------------------------
  function lerpHex(a, b, t) { return mix(a, b, Math.round(clamp(t, 0, 1) * 100) / 100); }

  function draw(now) {
    const Wd = W(), Hd = H();
    if (!c.canvas.width || !c.canvas.height) return;   // a window with no room: nothing to draw on, and copying from nothing throws
    ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const prog = clamp(progress ?? (now - started) / 90, 0, 1);
    const horizonY = Hd * 0.64;

    // sky, warming from night towards a violet pre-dawn over the run
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, lerpHex('#04061a', '#0a0a2a', prog));
    sky.addColorStop(0.55, lerpHex('#0b1638', '#251a4a', prog));
    sky.addColorStop(1, lerpHex('#1b2d5c', '#7a4a78', prog));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, Wd, Hd * 0.7);             // on down behind the hills, which let it through

    // stars
    ctx.fillStyle = '#ffffff';
    for (const st of stars) {
      const tw = 0.45 + 0.55 * Math.sin(now * st.sp + st.ph) ** 2;
      ctx.globalAlpha = tw * (1 - prog * 0.5) * (0.4 + 0.6 * (1 - st.y / 0.62));
      ctx.fillRect(st.x * Wd, st.y * Hd, st.r, st.r);
    }
    ctx.globalAlpha = 1;

    // moon
    ctx.globalCompositeOperation = 'lighter';
    const mx = Wd * MOON_X, my = Hd * 0.17, mr = Hd * 0.04;
    glow(ctx, mx, my, mr * 7, '#6b7fd6', 0.35 + 0.08 * pulse);
    glow(ctx, mx, my, mr * 2.4, '#e9ecff', 0.5);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#eef0ff';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(160,170,220,0.35)';
    ctx.beginPath(); ctx.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + mr * 0.35, my + mr * 0.3, mr * 0.14, 0, Math.PI * 2); ctx.fill();

    if (rest) drawCountdown(now, mx, my, mr);

    drawAurora(now, Wd, Hd);

    // horizon glow and hills
    ctx.globalCompositeOperation = 'lighter';
    haze(Wd * 0.5, horizonY, Wd * 0.75, 0.5 + 0.1 * pulse, Hd * 0.12, prog);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.42;
    hills(Wd, Hd, horizonY - Hd * 0.045, Hd * 0.04, 0.0021, 1.3, lerpHex('#101b3d', '#24204a', prog));
    hills(Wd, Hd, horizonY - Hd * 0.01, Hd * 0.03, 0.0037, 4.1, lerpHex('#0a1229', '#171631', prog));

    // ground, with mist lying along its far edge
    ctx.globalAlpha = 1;
    if (!fits(land)) land = paintLand();
    ctx.drawImage(land.canvas, 0, 0, Wd, Hd);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {                // each drifts well past the edge before it comes round again
      const x = ((i * 0.286 + now * 0.004 * (1 + i % 3 * 0.5)) % 2) - 0.5;
      haze(x * Wd, Hd * (0.664 + 0.006 * Math.sin(i * 2.4)), Wd * (0.32 + 0.06 * (i % 3)), 0.32 + 0.06 * Math.sin(now * 0.2 + i * 2), Hd * 0.05, prog);
    }
    // a soft light pool under each player's patch, and a pulse on the kick
    for (const pl of players.values()) glow(ctx, pl.home * Wd, Hd * 0.84, Wd * 0.09, pl.color, 0.12 + 0.12 * pulse, Hd * 0.06);
    if (kick > 0.02) glow(ctx, Wd * 0.5, Hd * 0.9, Wd * 0.6, '#3a5a8a', kick * 0.18, Hd * 0.12);
    if (rest && now > rest.to) {               // the wave: a soft wall of light moving out both ways
      const k = (now - rest.to) / WAVE;
      for (const side of [-1, 1]) {
        const x = MOON_X + side * k * MOON_X;
        if (x > -0.2 && x < 1.2) glow(ctx, x * Wd, Hd * 0.82, Wd * 0.13, '#cfe0ff', 0.5 * (1 - k), Hd * 0.2);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // notes light the ground where they land, and a gust shows as a faint sheen running over the grass
    ctx.globalCompositeOperation = 'lighter';
    for (const l of lights) glow(ctx, l.x * Wd, baseY(l.z), Hd * 0.2 * scaleZ(l.z), l.color, 0.5 * l.a * lightOf(l), Hd * 0.05 * scaleZ(l.z));
    for (let i = 2; i < air.length; i += 4) glow(ctx, i / 64 * Wd, Hd * 0.8, Wd * 0.07, '#9fc4d8', Math.abs(air[i]) * 0.16, Hd * 0.14);

    // ripples on the ground, under the plants
    ctx.globalCompositeOperation = 'lighter';
    for (const r of ripples) {
      const k = r.t / 1.2;
      const rx = Hd * 0.13 * r.size * scaleZ(r.z) * ease(k * 1.4);
      ctx.globalAlpha = (1 - k) * 0.95;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, 3 * (1 - k));
      ctx.beginPath();
      ctx.ellipse(r.x * Wd, baseY(r.z), rx, rx * 0.16, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // during a clear the meadow fades out as one picture, is wiped, then the fresh one fades in
    const show = fade ? clamp(Math.abs(fade - FADE) / FADE, 0, 1) : 1;
    if (show < 1) {
      for (let i = 0; i < SLICES; i++) drawGrass(ctx, now, i);
      if (!fits(veil)) veil = layer();
      const g = veil.ctx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, veil.canvas.width, veil.canvas.height);
      g.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
      drawMeadow(g, now);
      ctx.globalAlpha = show;
      ctx.drawImage(veil.canvas, 0, 0, Wd, Hd);
      ctx.globalAlpha = 1;
    } else drawMeadow(ctx, now);

    drawFringe(ctx, now);

    ctx.globalCompositeOperation = 'lighter';
    // pollen and seeds
    for (const q of particles) {
      const a = Math.min(1, q.life * 4) * (1 - q.life / q.max);
      glow(ctx, q.x * Wd, q.y * Hd, q.size * Hd * 2.2, q.color, a);
    }
    // fireflies: more of them as the garden grows
    const nFlies = Math.floor(18 + growth * 52);
    for (let i = 0; i < nFlies; i++) {
      const f = flies[i];
      const t = now * f.sp * 0.1 + f.ph;
      const x = (f.x + Math.sin(t * 1.3) * 0.04 + Math.sin(t * 0.37) * 0.06 + 1) % 1;
      const y = f.y + Math.sin(t * 1.7 + f.i) * 0.03;
      const blink = Math.max(0, Math.sin(now * (0.6 + f.sp) + f.ph * 3)) ** 3;
      glow(ctx, x * Wd, y * Hd, Hd * 0.012 * (0.6 + 0.6 * pulse), FIREFLY, 0.15 + blink * 0.7);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (showHud) hud(Wd, Hd, now);
  }

  const lightOf = l => Math.min(1, l.t / 0.05) * (1 - l.t / LIGHT) ** 2;   // a note's light: there at once, then dying away

  // Soft light in the night's colour, which turns to the dawn's over the run.
  function haze(x, y, r, a, ry, prog) {
    glow(ctx, x, y, r, '#24346e', a * (1 - prog), ry);
    glow(ctx, x, y, r, '#8a4a7a', a * prog, ry);
  }

  // The bare ground: a gently rolling edge, moonlight lying on it, and short turf all over.
  function paintLand() {
    const l = layer(), g = l.ctx, Wd = W(), Hd = H();
    g.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    const edge = x => Hd * (0.655 + 0.007 * Math.sin(x / Hd * 2.3 + 0.8) + 0.004 * Math.sin(x / Hd * 5.9 + 2));
    const grd = g.createLinearGradient(0, Hd * 0.645, 0, Hd);
    grd.addColorStop(0, '#142338');
    grd.addColorStop(0.12, '#0f1e2b');
    grd.addColorStop(0.45, '#0a1a1c');
    grd.addColorStop(1, '#040a0c');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, Hd);
    for (let x = 0; x <= Wd + 8; x += 8) g.lineTo(x, edge(x));
    g.lineTo(Wd, Hd);
    g.fill();
    g.globalCompositeOperation = 'source-atop';      // light only where there's ground
    for (const k of [0.4, 0.7, 1.1]) glow(g, Wd * MOON_X, Hd * 0.72, Wd * 0.75 * k, '#5f7fb8', 0.15, Hd * 0.26 * k);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    const rows = 60;
    for (let i = 0; i < rows; i++) {                 // far to near, in three shades by how much moon reaches them
      const z = i / rows, y0 = Hd * (0.652 + 0.35 * z ** 1.25), n = Math.round(Math.min(Wd / Hd, 6) * (190 - 110 * z));
      const size = Hd * (0.004 + 0.016 * z), w = Hd * (0.0005 + 0.0011 * z);
      for (const lit of [0, 1, 2]) {
        g.fillStyle = blend(blend('#12283a', '#0f2a1f', Math.min(1, z * 2.2)), '#6f9bb0', lit * 0.13 * (1 - z * 0.6));
        g.beginPath();
        for (let k = 0; k < n; k++) {
          const a = speck(i * 331 + k), b2 = speck(i * 733 + k * 3), x = (k + a) / n * Wd;
          const u = x / Hd, patch = Math.sin(u * 7 + z * 9) * Math.sin(u * 3.1 - z * 14) + 0.5 * Math.sin(u * 17 + z * 31);   // thick here, thin there
          if (a * 1.6 - 0.9 > patch) continue;
          if (lit !== clamp(Math.floor(1.9 - Math.abs(x / Wd - MOON_X) * 3.2 + b2 * 0.8 + patch * 0.5), 0, 2)) continue;
          const y = Math.max(y0 + (b2 - 0.5) * size * 1.6, edge(x) + 1), h = size * (0.6 + 0.8 * b2), to = x + (a - 0.5) * h * 1.1;
          g.moveTo(x - w, y); g.quadraticCurveTo(x - w * 0.5, y - h * 0.6, to, y - h); g.quadraticCurveTo(x + w, y - h * 0.5, x + w, y);
        }
        g.fill();
      }
    }
    g.globalCompositeOperation = 'source-atop';      // and a little more light over the turf, under the moon
    for (const k of [0.5, 1]) glow(g, Wd * MOON_X, Hd * 0.76, Wd * 0.7 * k, '#7f9fd8', 0.11, Hd * 0.3 * k);
    return l;
  }

  // While the drum loops rest, a ring fills round the moon; it closes on the beat they return.
  function drawCountdown(now, mx, my, mr) {
    const k = (now - rest.from) / (rest.to - rest.from);
    if (k <= 0) return;
    const after = Math.max(0, now - rest.to);          // closed: it opens outward and goes
    const a = after ? Math.max(0, 1 - after / 0.9) : Math.min(1, (now - rest.from) / 0.6);
    const r = mr * (1.75 + after * 2.2);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    glow(ctx, mx, my, mr * (3 + 3 * Math.min(1, k)), '#cfe0ff', a * 0.35 * Math.min(1, k));
    ctx.lineWidth = Math.max(2, mr * 0.12);
    ctx.strokeStyle = '#cfe0ff';
    ctx.globalAlpha = a * 0.16;
    ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = a * 0.9;
    ctx.beginPath(); ctx.arc(mx, my, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, k)); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // Aurora curtains: a faint one always breathing with the chords, and one in each
  // player's colour while they hold pads, choir or arp.
  const curtains = new Map();
  function curtain(color) {
    let cv = curtains.get(color);
    if (cv) return cv;
    cv = document.createElement('canvas');
    cv.width = 2; cv.height = 128;
    const g = cv.getContext('2d');
    const [r, gg, b] = rgb(color);
    const grd = g.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0, `rgba(${r},${gg},${b},0)`);
    grd.addColorStop(0.7, `rgba(${r},${gg},${b},0.45)`);
    grd.addColorStop(0.9, `rgba(${r},${gg},${b},1)`);
    grd.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 2, 128);
    curtains.set(color, cv);
    return cv;
  }
  function drawAurora(now, Wd, Hd) {
    const bands = [{ color: '#58e0c0', a: 0.09 + 0.04 * Math.sin(now * 0.23) + chordGlow * 0.1, ph: 0.7, y: 0.36 }];
    for (const pl of players.values()) {
      if ((pl.aur ?? 0) > 0.01) bands.push({ color: pl.color, a: pl.aur * 0.32, ph: pl.home * 13, y: 0.24 + pl.home * 0.16 });
    }
    // many players holding at once share the sky rather than whiting it out
    for (let i = 1, k = Math.min(1, 1.7 / Math.sqrt(bands.length)); i < bands.length; i++) bands[i].a *= k;
    ctx.globalCompositeOperation = 'lighter';
    const step = Math.max(4, Math.round(Wd / 220));
    for (const b of bands) {
      const sp = curtain(b.color);
      const thick = Hd * 0.16;
      for (let x = 0; x < Wd; x += step) {
        const k = x / Wd;
        const yc = Hd * b.y + Math.sin(k * 5.1 + now * 0.31 + b.ph) * Hd * 0.045 + Math.sin(k * 11.3 - now * 0.17 + b.ph * 2) * Hd * 0.018;
        const ray = 0.35 + 0.65 * Math.sin(k * 37 + now * 0.9 + b.ph) ** 2;
        const edge = Math.min(1, k * 6, (1 - k) * 6);
        ctx.globalAlpha = Math.min(1, b.a * ray * edge * (1 + 0.25 * pulse));
        ctx.drawImage(sp, x, yc - thick * ray, step + 1, thick * (0.4 + ray) * 1.05);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function hills(Wd, Hd, y, amp, freq, ph, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, Hd);
    for (let x = 0; x <= Wd + 20; x += 20) {
      const k = x / Hd;
      ctx.lineTo(x, y - amp * (Math.sin(k * freq * 1000 + ph) * 0.6 + Math.sin(k * freq * 2300 + ph * 2) * 0.3 + 0.5));
    }
    ctx.lineTo(Wd, Hd);
    ctx.closePath();
    ctx.fill();
  }

  // The meadow, far to near: a strip of grass, then the plants standing just in front of it.
  function drawMeadow(g, now) {
    let k = 0;
    for (let i = 0; i < SLICES; i++) {
      drawGrass(g, now, i);
      for (; k < plants.length && (plants[k].z * SLICES < i + 1 || i === SLICES - 1); k++) {
        const p = plants[k];
        if (!p.pic) { drawPlant(g, p, now, pulse); continue; }
        const lean = p.type === 'mushroom' ? 0 : -swayOf(p, now);       // the picture leans from its foot
        g.setTransform(1, 0, lean, 1, -lean * baseY(p.z) * c.dpr, 0);
        g.drawImage(p.pic.canvas, p.pic.x, p.pic.y);
        g.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
      }
    }
  }

  function drawFringe(g, now) {
    const Wd = W(), Hd = H(), hk = 0.6 + 0.4 * growth;
    g.globalAlpha = 1;
    g.fillStyle = '#071216';
    g.beginPath();
    for (const b of fringe) {
      const x = b.x * Wd, y = Hd * 1.005, h = b.h * Hd * hk, w = Hd * 0.0032 * b.w;
      const sw = (Math.sin(now * 0.9 + b.ph + b.x * 4) * 0.1 + b.lean + windAt(b.x) * 0.7) * h;
      g.moveTo(x - w, y); g.quadraticCurveTo(x + sw * 0.25 - w, y - h * 0.6, x + sw, y - h); g.quadraticCurveTo(x + sw * 0.25 + w, y - h * 0.6, x + w, y);
    }
    g.fill();
  }

  const bend = (b, now) => Math.sin(now * 1.1 + b.ph + b.x * 4) * 0.25 + b.lean + windAt(b.x) * (1.25 + 0.2 * Math.sin(now * 8 + b.ph));
  function blade(g, x, y, w, h, sw) {              // sw: how far its tip is to the side
    const top = y - h * (1 - Math.min(0.35, Math.abs(sw / h) * 0.12));
    g.moveTo(x - w, y);
    g.quadraticCurveTo(x + sw * 0.3 - w, y - h * 0.6, x + sw, top);
    g.quadraticCurveTo(x + sw * 0.3 + w, y - h * 0.6, x + w, y);
  }

  function drawGrass(g, now, i) {
    const Wd = W(), Hd = H();
    const hk = 0.55 + 0.75 * growth;
    g.globalAlpha = 1;
    const w = (1 + 1.1 * (i / SLICES)) * (Hd / 1080) * 1.1;   // half a blade's width at its foot
    for (const tone of [0, 1]) {
      g.fillStyle = grassColor[i][tone];
      g.beginPath();
      for (const gb of grassIn[i][tone]) {
        const x = gb.x * Wd, y = baseY(gb.z);
        const h = gb.h * Hd * scaleZ(gb.z) * hk;
        blade(g, x, y, w, h, bend(gb, now) * h);
      }
      g.fill();
    }
    // blades near a note that just landed catch its colour
    for (const l of lights) {
      if (Math.abs(l.z * SLICES - i - 0.5) > 2.6) continue;
      const a = lightOf(l) * l.a, far = 0.13 * scaleZ(l.z);
      if (a < 0.03) continue;
      g.fillStyle = l.color;
      for (const ring of [1, 0.5]) {                 // brighter close in
        g.globalAlpha = a * 0.5;
        g.beginPath();
        for (const blades of grassIn[i]) for (const gb of blades) {
          if (Math.abs(gb.x - l.x) * Wd / Hd > far * ring) continue;
          const h = gb.h * Hd * scaleZ(gb.z) * hk;
          blade(g, gb.x * Wd, baseY(gb.z), w, h, bend(gb, now) * h);
        }
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }

  // Top-left: who's playing what. Top-centre: the chord and the beat.
  function hud(Wd, Hd, now) {
    const u = Hd / 1080;
    ctx.textBaseline = 'middle';
    // chord
    ctx.textAlign = 'center';
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#eef2ff';
    ctx.font = `600 ${Math.round(40 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    if (chord) ctx.fillText(chord, Wd / 2, 52 * u);
    ctx.globalAlpha = 0.5;
    ctx.font = `500 ${Math.round(18 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    ctx.fillText([progression, keyName, bpm && `${bpm} bpm`, nextChord && `next ${nextChord}`].filter(Boolean).join(' · '), Wd / 2, 88 * u);
    for (let i = 0; i < 4; i++) {
      const on = i === beat;
      ctx.globalAlpha = on ? 0.55 + 0.45 * pulse : 0.22;
      ctx.fillStyle = on ? '#ffffff' : '#9aa8d8';
      ctx.beginPath();
      ctx.arc(Wd / 2 + (i - 1.5) * 22 * u, 112 * u, (on ? 5 + 2 * pulse : 4) * u, 0, Math.PI * 2);
      ctx.fill();
    }
    // players
    ctx.textAlign = 'left';
    const list = [...players.values()];
    const row = 30 * u;
    let y = 40 * u;
    if (!list.length) {
      ctx.globalAlpha = 0.55 + 0.15 * Math.sin(now * 1.5);
      ctx.fillStyle = '#dfe6ff';
      ctx.font = `500 ${Math.round(20 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
      ctx.fillText('📱 Join on your phone and play an instrument', 32 * u, y);
    }
    ctx.font = `600 ${Math.round(19 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    for (const pl of list.slice(0, 16)) {
      const inst = INST[pl.inst];
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = pl.color;
      ctx.beginPath(); ctx.arc(40 * u, y, 8 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f2f4ff';
      ctx.fillText(pl.name.slice(0, 16), 58 * u, y);
      const w = ctx.measureText(pl.name.slice(0, 16)).width;
      ctx.globalAlpha = 0.6;
      ctx.fillText(inst ? `${inst.emoji} ${inst.name}` : '', 58 * u + w + 12 * u, y);
      y += row;
    }
    ctx.globalAlpha = 1;
  }

  // ---- public ------------------------------------------------------------------------------
  function seedGarden(n = SEED_PLANTS, now = performance.now() / 1000) {
    for (let i = 0; i < n; i++) {
      const t = MEADOW[Math.floor(rng() * MEADOW.length)];
      addPlant(t, { x: 0.03 + rng() * 0.94, z: 0.1 + rng() * 0.9, color: MOON[Math.floor(rng() * MOON.length)], pitch: rng(), preGrown: true, at: now });
    }
  }

  return {
    event, update, draw, seedGarden,
    addPlayer(p, inst) {
      players.set(p.id, { id: p.id, name: p.name, color: p.color, inst, home: homeOf(p.index), vine: null, lily: null, fern: null });
    },
    removePlayer(id) {
      const pl = players.get(id);
      if (!pl) return;
      if (pl.vine) finishVine(pl.vine, performance.now() / 1000);
      if (pl.lily) pl.lily.held = false;
      if (pl.fern) pl.fern.active = false;
      players.delete(id);
    },
    setInstrument(id, inst) { const pl = players.get(id); if (pl) pl.inst = inst; },
    renamePlayer(id, name) { const pl = players.get(id); if (pl) pl.name = String(name).slice(0, 16); },
    set progress(v) { progress = v; },
    set hud(v) { showHud = v; },
    // where things stand, as screen fractions (for the tests)
    get feet() { return plants.map(({ type, x, z }) => ({ type, x, z })); },
    get lit() { return lights.map(({ x, z }) => ({ x, z })); },
    get stats() { return { live: plants.length - old, baked: old, particles: particles.length, notes, growth }; },
  };
}

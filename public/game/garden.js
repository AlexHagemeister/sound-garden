// The garden: a moonlit meadow that grows from the music. Each instrument
// grows its own plant in the player's colour; everything pulses on the beat.
//
//   bells → bellflowers · pluck → daisies · bass → mushrooms · pads → vines (grow while held)
//   choir, lead → lantern lilies that shed glowing seeds · arp → ferns, a leaflet per note
//   drums → ripples, pollen bursts, puffballs, star flowers and grass tufts
//
// This file is what lives in the garden and when: what each note grows, how long it stays,
// how one song's meadow gives way to the next. The words on top are words.js's. It draws no plants and needs no graphics card, so the tests run it in Node.
// The picture is world/view.js, handed in as `view`: each frame it is given the garden as it
// stands, and sparks and pollen as they are thrown.
//
// Places are fractions: x across the picture, z from 0 (far) to 1 (near), and a little past it for the few that come right up close.
// Players' plants live a short while once grown, then fold away, so new notes always
// show. The ambient meadow's plants stay (`old` once settled), and gather through a song, up to MAX_OLD.
// Every few minutes the garden fades out and starts again from its first meadow.
import { createWords } from './words.js';

const MOON = ['#a9e8ff', '#cbb8ff', '#e6f0ff', '#a6ffd9', '#ffd6f0'];
const MAX_LIVE = 200;
const PLANT_LIFE = 10;                  // seconds a player's plant stays once grown (or let go)
const DRUM_LIFE = 5;                    // the same for a drum's: they come thick and fast, and would run together
const PLANT_FADE = 4;                   // seconds it takes to fade away after that
const VINE_LEAST = 14;                  // points a vine grows to, however short the touch
const SEED_PLANTS = 26;                 // the ambient meadow a fresh garden starts with
const FADE = 3;                         // seconds to fade out, and again to fade back in
const MEADOW = ['daisy', 'daisy', 'bell', 'bell', 'mushroom', 'fern', 'lily', 'tuft', 'tuft', 'puff', 'star'];   // what grows there, by how common
// The band plays on while the screen is hidden. What was played then isn't grown when it's back: half an hour of it at
// once would stall the music.
const STALE = 2;                        // seconds
const NAMED = 7;                        // seconds without a plant after which the next one shows its player's name
const TALL_EVERY = 3.5;                 // seconds between a player's full-height flowers
const DRUM_PLANTS = new Set(['puff', 'star', 'tuft']);
const PLAYED = new Set(['note', 'drum', 'hold']);
const WAVE = 1.8;                       // seconds the light takes to cross the meadow when the drums come back
const MOON_X = 0.8;                     // where the moon hangs, across the screen (world/common.js puts it there)
const GUST_EVERY = 31;                  // seconds between gusts of wind, give or take
const GUST_CROSS = 11;                  // seconds one takes to cross the meadow
export const LIGHT = 1.9;                     // seconds a note's light stays on the grass
export const RIPPLE = 2.2;              // seconds a ring takes to run out over the grass (world/view.js draws both by these)
const FAR_ENOUGH = 0.87;                // how near to us people's plants mostly stand
const CLOSE = { low: [0.94, 1], tall: [1.04, 1.22] }, CLOSE_ODDS = 0.12, CLOSE_MOST = 3;   // and the few that come up closer: where, how often, how many at once
const TALL = new Set(['bells', 'pluck', 'choir', 'lead']);   // whose flowers are tall enough to be seen that near, where the ground is below the picture
const MAX_OLD = 80;                     // old meadow plants kept; past that the oldest fold away, so there is always open grass between them

export function createGarden(c, { rng = Math.random, clearEvery = 300, wind = 1, view = null } = {}) {
  if (clearEvery > 0) clearEvery = Math.max(clearEvery, 2 * FADE);   // never shorter than its own fade
  const ctx = c.ctx;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const speck = i => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };   // a fixed scatter, 0..1
  const plants = [];
  const ripples = [];
  const lights = [];                    // notes just landed, lighting the grass around them: { p (the plant), x, z, color, a, t }
  const pending = [];
  let updated = -Infinity;              // when the last frame was
  const players = new Map();            // pid → { name, color, inst, home (where in the sky their aurora hangs), vine, lily, fern }
  let pulse = 0, kick = 0, chordGlow = 0;
  let beat = 0, chord = '', nextChord = '', keyName = '', bpm = 0, progression = '';
  let growth = 0;                       // 0..1: how far the garden has come
  let notes = 0;
  let started = 0;
  let progress = null;                  // 0..1 through the piece's run, from the engine clock
  let showHud = true;
  let since = 0;                        // when this garden began growing (reset by each clear)
  let clearAt = 0;                      // when the fade-out before the next clear starts
  let fade = 0;                         // while > 0: seconds into a clear (fade out, wipe, fade in)
  let rest = null;                      // { from, to } while a new song's drum loops rest (ring round the moon, sprouting meadow), then the wave

  // ---- geometry -------------------------------------------------------------
  const homeOf = index => 0.09 + 0.77 * ((0.5 + index * 0.618034) % 1);
  const gauss = () => (rng() + rng() + rng() - 1.5) / 1.5;

  // ---- plants -------------------------------------------------------------------------
  const drifts = Array.from({ length: 6 }, (_, i) => ({ x: (i + 0.2 + 0.6 * rng()) / 6, z: 0.12 + 0.72 * rng(), wide: 0.05 + 0.06 * rng(), deep: 0.10 + 0.16 * rng() }));
  function addPlant(type, { pid = null, color, x, z, pitch = 0.5, preGrown = false, loop = false, at }) {
    const now = at ?? performance.now() / 1000;
    const p = {
      type, pid, color, x: clamp(x, 0.02, 0.98), z, pitch, seed: rng(),
      born: preGrown ? now - 40 : now, grow: 1.1, ambient: pid == null, old: false, alpha: 1,
    };
    if (type === 'bell') { p.h = 0.1 + 0.24 * pitch; p.bells = 1 + Math.floor(rng() * 3); p.grow = 1.3; }
    else if (type === 'daisy') { p.h = 0.07 + 0.2 * pitch; p.size = 0.6 + rng() * 0.6; }
    else if (type === 'mushroom') {
      p.h = 0.045 + 0.06 * (1 - pitch); p.capW = 0.045 + 0.055 * (1 - pitch); p.grow = 0.9;
      p.caps = 2 + Math.floor(rng() * 3);
    } else if (type === 'puff') { p.h = 0.008 + rng() * 0.018; p.r = 0.005 + rng() * 0.006; p.grow = 0.5; }
    else if (type === 'star') { p.h = 0.02 + rng() * 0.035; p.r = 0.007 + rng() * 0.005; p.grow = 0.6; }
    else if (type === 'tuft') { p.h = 0.015 + rng() * 0.025; p.grow = 0.5; }
    else if (type === 'lily') { p.hT = 0.15 + 0.3 * pitch; p.hC = preGrown ? p.hT : 0.02; p.sing = preGrown ? 0 : 1; p.held = false; p.grow = 1.5; }
    else if (type === 'fern') { p.L = 0.16 + rng() * 0.1; p.max = 24; p.count = preGrown ? 24 : 0; p.active = !preGrown; p.lastAdd = now; }
    else if (type === 'vine') {
      p.pts = [[p.x, 0]];                 // [x fraction, height fraction above base]
      p.growing = true; p.tx = p.x; p.len = 0; p.grow = 0.01;
    }
    if (preGrown && type === 'vine') { p.growing = false; }
    // someone's first plant, or the first after a pause, carries their name for a moment
    const pl = pid != null ? players.get(pid) : null;
    if (pl && (type === 'bell' || type === 'daisy' || type === 'lily')) {     // a tall one now and then with smaller ones round it, so a bed has a shape and isn't a heap
      if (z > 1) { if (p.hT) p.hT *= p.scale = 1.15; else p.h = Math.max(p.h, 0.24) * 1.35; if (p.size) p.size = 1.3; }      // right up close, only a tall one reaches into the picture
      else if (now - (pl.tallAt ?? -99) > TALL_EVERY) { pl.tallAt = now; if (p.hT) p.hT *= p.scale = 1.15; else p.h = Math.max(p.h, 0.20) * 1.35; if (p.size) p.size = Math.max(p.size, 0.9) * 1.5; }
      else { const k = 0.45 + 0.35 * rng(); if (p.hT) p.hT *= p.scale = k; else p.h *= k; if (p.size) p.size *= 0.65 + 0.35 * k; }
    }
    if (pl && !loop) { if (now - (pl.grewAt ?? -99) > NAMED) pl.tag = { p, at: now }; pl.grewAt = now; }
    // keep the list sorted far → near
    let i = plants.length;
    while (i > 0 && plants[i - 1].z > z) i--;
    plants.splice(i, 0, p);
    return p;
  }

  /** Where the next plant goes, `from` to `to` of the way towards us. A player's go anywhere in the field, so nobody's crowd one place (Alex's word). */
  function spot(pid, from = 0.10, to = 1, inst = null) {
    const pl = pid != null ? players.get(pid) : null;
    if (!pl) return { ...(from > 0.10 ? roomy(() => ({ ...wander(), z: from + rng() * (Math.min(to, 0.90) - from) })) : wild()), color: MOON[Math.floor(rng() * MOON.length)] };
    from = Math.max(from, 0.34); to = Math.min(to, rest && updated < rest.to ? 0.68 : FAR_ENOUGH);                // near enough to see which one is yours, and not cut off by the edge
    // now and then one comes up close, for depth, never so many that they hide the field, and not while the camera is lifted for a new song
    if (to === FAR_ENOUGH && rng() < CLOSE_ODDS && plants.filter(p => !p.ambient && p.z > FAR_ENOUGH).length < CLOSE_MOST) [from, to] = CLOSE[TALL.has(inst) ? 'tall' : 'low'];
    const place = roomy(() => {
      const z = from + rng() * (to - from), lo = 0.08 + 0.06 * z + 0.3 * Math.max(0, z - 1), hi = 0.94 - 0.13 * z;      // (the QR code covers the near right corner)
      return { x: lo + rng() * (hi - lo), z };
    }, pid);
    return { ...place, color: pl.color };
  }
  // Of a few places, the one with the most room round it, so a crowd stays separate plants, and with the same player's own the furthest off. A lane of open grass is
  // left through the meadow, from the middle of the near edge to the lake, for the eye to walk down.
  function roomy(pick, pid = null) {
    let best = null, most = -1;
    for (let i = 0; i < 6; i++) {
      const s = pick(), lane = 0.635 + 0.10 * (1 - s.z), wide = 0.035 + 0.030 * s.z, off = s.x - lane;
      if (Math.abs(off) < wide) s.x = lane + (off < 0 ? -1 : 1) * (wide + 0.02 * rng());
      s.x = clamp(s.x, 0.03, 0.97);
      let room = 1;
      for (const p of plants) room = Math.min(room, (((p.x - s.x) * 5) ** 2 + ((p.z - s.z) * 1.6) ** 2) * (pid != null && p.pid === pid ? 0.25 : 1));
      if (room > most) { most = room; best = s; }
    }
    return best;
  }
  // The meadow's own plants stand in drifts, with open grass between, and a stray here and there.
  function wild() { return roomy(wander); }
  function wander() {
    if (rng() < 0.18) return { x: 0.03 + rng() * 0.94, z: 0.1 + rng() * 0.82 };
    const d = drifts[Math.floor(rng() * drifts.length)];
    return { x: clamp(d.x + gauss() * d.wide, 0.03, 0.97), z: clamp(d.z + gauss() * d.deep, 0.05, 0.92) };
  }

  // ---- wind ------------------------------------------------------------------------------
  // Now and then a slow swell of air crosses, one way or the other: things lean a little, then come back.
  // The view works out how far each blade leans from when each gust set off.
  function gustAt(n) {
    return { from: (n + 0.25 + 0.5 * speck(n * 3 + 1)) * GUST_EVERY, way: speck(n * 5 + 2) < 0.7 ? -1 : 1, force: (0.20 + 0.12 * speck(n * 7 + 3)) * wind };
  }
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
    if (pl) pl.played = now;
    if (ev.kind === 'note') {
      notes++;
      const s = spot(ev.pid, undefined, undefined, ev.inst);
      if (ev.x != null) s.x = ev.x;
      let grown = null;                        // the plant this note grew, or grew a bit more
      if (ev.inst === 'bells') grown = addPlant('bell', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
      else if (ev.inst === 'pluck') grown = addPlant('daisy', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
      else if (ev.inst === 'bass') {
        // a new mushroom now and then; in between, the last one glows again
        if (pl?.shroom && now - pl.shroom.born < 2.6) { grown = pl.shroom; grown.flash = now; ripple(pl.shroom.x, pl.shroom.z, s.color, 0.6); }
        else {
          const m = addPlant('mushroom', { ...spot(ev.pid, 0.55), ...(ev.x != null && { x: ev.x }), pid: ev.pid, pitch: ev.pitch, at: now });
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
      else if (ev.inst === 'lead' && pl) {       // its lily is already there, held: each new note throws light from it
        grown = pl.lily ?? addPlant('lily', { ...s, pid: pl.id, pitch: ev.pitch, at: now });
        burst(grown.x, grown.z, grown.color, 5);
      }
      if (grown) light(grown, pl ? 1 : 0.55);
    } else if (ev.kind === 'drum') {
      notes += 0.5;
      const s = spot(ev.pid, 0.55);
      const d = ev.drum;
      // a hit after a pause always grows something, so a player sees what they did; in a stream of hits only some do
      const fresh = pl && !ev.loop && now - (pl.sown ?? -9) > 0.8;
      const grow = (type, chance) => { if (rng() < chance || fresh) { addPlant(type, { ...s, pid: ev.pid, loop: ev.loop, at: now }); if (pl && !ev.loop) pl.sown = now; } };
      if (d === 'kick') { ripple(s.x, s.z, s.color, 1); kick = 1; burst(s.x, s.z, s.color, 8); grow('puff', 0.25); }
      else if (d === 'snare' || d === 'clap') { burst(s.x, s.z, s.color, 18); grow('star', 0.3); }
      else if (d === 'lowtom' || d === 'hightom') { ripple(s.x, s.z, s.color, 0.5); burst(s.x, s.z, s.color, 8); grow('puff', 0.55); }
      else { burst(s.x, s.z, s.color, 6); grow('tuft', 0.35); }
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
        pl.vine = addPlant('vine', { ...spot(pl.id, 0.35, 0.95), pid: pl.id, at: now });
        pl.vine.tx = clamp(pl.vine.x + (ev.x - 0.5) * 0.3, 0.03, 0.97);
        pl.vine.speed = 0.05 + ev.y * 0.07;
      } else if (ev.ph === 'm' && pl.vine) {
        pl.vine.tx = clamp(pl.vine.x + (ev.x - 0.5) * 0.3, 0.03, 0.97);
        pl.vine.speed = 0.05 + ev.y * 0.07;
      } else if (ev.ph === 'e' && pl.vine) { finishVine(pl.vine, now); pl.vine = null; }
    } else if (ev.inst === 'choir' || ev.inst === 'lead') {
      if (ev.ph === 's') {
        if (pl.lily) pl.lily.held = false;
        const s = spot(pl.id, undefined, undefined, ev.inst);
        pl.lily = addPlant('lily', { ...s, pid: pl.id, pitch: ev.y, at: now });
        pl.lily.held = true;
      } else if (ev.ph === 'm' && pl.lily) {
        pl.lily.hT = (0.15 + 0.3 * ev.y) * pl.lily.scale;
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

  // Let go of a vine: it stops climbing and blossoms. After a short touch it first shoots up to a height that shows.
  function finishVine(v, now) {
    if (v.pts.length < VINE_LEAST) { v.speed = 0.35; v.letGo = true; return; }
    v.growing = false;
    v.bloomAt = now;
    v.born = now - v.grow;                 // counts as grown from here
  }

  // Light the ground at a plant's foot. A plant still lit from its last note brightens again, with no second light.
  function light(p, a) {
    const i = lights.findIndex(l => l.p === p);
    if (i >= 0) lights.splice(i, 1);
    lights.push({ p, x: p.x, z: p.z, color: p.color, a, t: i >= 0 ? 0.05 : 0 });
    if (lights.length > 80) lights.shift();          // enough for the fullest room: one dropped while bright would flicker
  }
  function ripple(x, z, color, size) { ripples.push({ x, z, color, size, t: 0 }); if (ripples.length > 40) ripples.shift(); }
  function burst(x, z, color, n) { view?.burst(x, z, color, n); }

  // ---- per-frame update ------------------------------------------------------------------
  function update(now, dt) {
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
    const away = now - updated > STALE;         // the screen was hidden until just now
    updated = now;
    let keep = 0;
    for (const ev of pending) {                 // due events in the order they were made
      if (ev.at > now) pending[keep++] = ev;
      else if (!away || now - ev.at < STALE || !PLAYED.has(ev.kind) || ev.ph === 'e') apply(ev, now);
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
      if (p.old) continue;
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
    for (const g of gustsAt(now)) {            // a gust carries pollen along with it
      const k = g.since / GUST_CROSS;
      if (k > 0 && k < 1 && rng() < dt * 9 * g.force) view?.blown(g.way > 0 ? k : 1 - k, rng(), g.way, MOON[Math.floor(rng() * MOON.length)]);
    }
    for (const l of lights) l.t += dt;
    while (lights.length && lights[0].t > LIGHT) lights.shift();
    for (const r of ripples) r.t += dt;
    while (ripples.length && ripples[0].t > RIPPLE) ripples.shift();
    // players' plants: once settled they live PLANT_LIFE (DRUM_LIFE for a drum's), then fade over PLANT_FADE and go
    let mine = 0;                              // players' plants not yet fading
    for (const p of plants) {
      if (p.ambient && p.fadeAt == null) continue;
      if (!p.ambient) mine++;
      if (p.fadeAt == null && settled(p, now)) p.fadeAt = now + (DRUM_PLANTS.has(p.type) ? DRUM_LIFE : PLANT_LIFE);
      p.alpha = p.fadeAt == null ? 1 : clamp(1 - (now - p.fadeAt) / PLANT_FADE, 0, 1);
      if (!p.ambient && p.fadeAt != null && p.fadeAt <= now) mine--;   // already going: doesn't count against the cap
    }
    if (mine > MAX_LIVE) {                     // a very busy room: the oldest start fading now
      const oldest = plants.filter(p => !p.ambient && p.fadeAt != null && p.fadeAt > now).sort((a, b) => a.fadeAt - b.fadeAt);
      for (const p of oldest.slice(0, mine - MAX_LIVE)) p.fadeAt = now;
    }
    for (let i = plants.length - 1; i >= 0; i--) if (plants[i].alpha === 0) plants.splice(i, 1);

    // the meadow's plants have settled in once grown: from here they count as the background
    for (const p of plants) if (!p.old && p.ambient && p.fadeAt == null && settled(p, now)) p.old = true;
    if (plants.reduce((n, p) => n + p.old, 0) > MAX_OLD) {   // the oldest folds away like a player's plant
      const p = plants.reduce((a, b) => (b.old && (!a || b.born < a.born) ? b : a), null);
      p.old = false;
      p.fadeAt = now;
    }
  }

  // Back to the first meadow: every plant, seed and ripple goes, and the count
  // starts again. Players keep their place and colour, and anyone mid-hold
  // gets a fresh vine or lily so their hold keeps showing.
  function wipe(now) {
    const held = [...players.values()].map(pl => ({
      pl,
      vine: pl.vine?.growing ? { lean: pl.vine.tx - pl.vine.x, speed: pl.vine.speed } : null,
      lily: pl.lily?.held ? { hT: pl.lily.hT, scale: pl.lily.scale } : null,
    }));
    plants.length = 0;
    ripples.length = 0;
    lights.length = 0;
    for (const { pl, vine, lily } of held) {
      pl.vine = pl.lily = pl.fern = pl.shroom = pl.tag = null;
      if (vine) { const v = pl.vine = addPlant('vine', { ...spot(pl.id, 0.35, 0.95), pid: pl.id, at: now }); v.tx = v.x + vine.lean; v.speed = vine.speed; }
      if (lily) Object.assign(pl.lily = addPlant('lily', { ...spot(pl.id, undefined, undefined, 'choir'), pid: pl.id, pitch: (lily.hT - 0.15) / 0.3, at: now }), lily, { held: true });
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
    if (v.letGo && v.pts.length >= VINE_LEAST) return finishVine(v, now);
    if (v.len > 0.48) return;
    v.acc = (v.acc ?? 0) + (v.pts.length < VINE_LEAST ? Math.max(v.speed, 0.26) : v.speed) * dt;      // up at once to a height that shows, then as the finger says
    if (v.acc < 0.008) return;
    const last = v.pts[v.pts.length - 1];
    const age = now - v.born;
    const ny = last[1] + v.acc;
    v.acc = 0;
    const nx = last[0] + clamp(v.tx - last[0], -0.005, 0.005) + Math.sin(age * 2.4 + v.seed * 9) * 0.0035;
    v.len += Math.hypot((nx - last[0]) * 16 / 9, ny - last[1]);
    v.pts.push([nx, ny]);
  }

  /** A singing lily sheds a glowing seed. */
  function seed(p) { view?.seed(p); }

  const gustsAt = now => [0, -1].map(k => {
    const g = gustAt(Math.floor(now / GUST_EVERY) + k);
    return { since: now - g.from, way: g.way, force: g.force };
  });

  // ---- drawing -------------------------------------------------------------------------
  const words = createWords(ctx);
  const scene = { plants, lights, ripples, players };
  let failed = false, told = false;                 // the last frame of the picture failed; and we have said so
  // Resizing the window wipes the words, so the next frame has to write them again, whether or not the picture is drawn.
  let wiped = false;
  globalThis.addEventListener?.('resize', () => { wiped = true; });
  let stirred = -99;                       // when a song was last changing
  /** Has anyone made a sound lately, or is still holding one? */
  function anyonePlaying(now) {
    for (const p of players.values()) if (now - (p.played ?? -99) < 8 || p.vine || p.lily?.held || p.fern?.active) return true;
    return false;
  }
  function draw(now) {
    const Wd = c.width, Hd = c.height;
    if (fade || (rest && now < rest.to)) stirred = now;
    if (view) {
      Object.assign(scene, {
        pulse, kick, chord, chordGlow, growth, rest, gusts: gustsAt(now), fading: fade > 0 && fade < FADE,
        dawn: clamp(progress ?? (now - started) / 90, 0, 1),
        quiet: now - stirred > 8 && !anyonePlaying(now),
        show: fade ? clamp(Math.abs(fade - FADE) / FADE, 0, 1) : 1,   // the whole meadow goes and comes as one
      });
      // if the picture fails, the words go on without it
      try { if (view.draw(scene, now) === false && !wiped) return; failed = false; } catch (e) { if (!told) console.error('the picture failed', e); failed = told = true; }
    }
    wiped = false;
    if (!c.canvas.width || !c.canvas.height) return;   // a window with no room: nothing to draw on
    ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, Wd, Hd);
    if (showHud) words(Wd, Hd, now, { chord, beat, pulse, players, where: failed ? null : view?.where, trouble: !view || failed || view.broken, about: [progression, keyName, bpm && `${bpm} bpm`, nextChord && `next ${nextChord}`].filter(Boolean).join('  ·  ') });
  }

  // ---- public ------------------------------------------------------------------------------
  function seedGarden(n = SEED_PLANTS, now = performance.now() / 1000) {
    for (let i = 0; i < n; i++) {
      const t = MEADOW[Math.floor(rng() * MEADOW.length)];
      addPlant(t, { ...wild(), color: MOON[Math.floor(rng() * MOON.length)], pitch: rng(), preGrown: true, at: now });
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
    setInstrument(id, inst) { const pl = players.get(id); if (pl && pl.inst !== inst) { pl.inst = inst; pl.grewAt = null; } },     // a new instrument's first plant carries their name again
    renamePlayer(id, name) { const pl = players.get(id); if (pl) pl.name = String(name).slice(0, 16); },
    set progress(v) { progress = v; },
    set hud(v) { showHud = v; },
    // where things stand, as screen fractions (for the tests)
    get feet() { return plants.map(({ type, pid, x, z }) => ({ type, pid, x, z })); },
    get lit() { return lights.map(({ x, z }) => ({ x, z })); },
    get stats() { return { live: plants.filter(p => !p.old).length, baked: plants.filter(p => p.old).length, particles: view?.particles ?? 0, notes, growth }; },
  };
}

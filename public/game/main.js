// Sound Garden: every phone is an instrument, the projector is the band and the garden.
import vn from '/sdk/vibenight.js';
import { INST } from './shared.js';
import { createEngine } from './audio.js';
import { loadKits } from './kits.js';
import { createBand } from './band.js';
import { createConductor, readSong, readTransition, seeded } from './song.js';
import { createGarden } from './garden.js';
import { createView } from './world/view.js';

const params = new URLSearchParams(location.search);
// two canvases: the 3D meadow underneath, and the words (who's playing, the chord) on a clear one over it
const c = vn.canvas({ background: 'transparent' });
document.documentElement.style.background = document.body.style.background = '#03050f';
const picture = document.createElement('canvas');
Object.assign(picture.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', display: 'block' });
document.body.prepend(picture);
const ac = vn.audio();
// The song cycle: SONG in song.js, with anything the URL sets (?clear=, ?tempos=, ?key= …).
// ?seed=<n> makes the random choices repeatable.
const song = createConductor(readSong(params), params.has('seed') ? seeded(params.get('seed')) : Math.random);
// Between songs: TRANSITION in song.js, with ?transition=none, ?breath=, ?rise=, ?riseLevel= and ?change=
const transition = readTransition(params);
const engine = createEngine(ac, { bpm: song.loopAt(0).bpm });

// Each song has another drum kit: one of the sampled machines, or the garden's own drums. ?kit=TR-808 (or a few: DMX,garden) picks.
// A song that begins before they are loaded stays on the garden's drums. A load that fails (the public site restarting) is tried again.
let kits = [];
const load = (again = [3, 15]) => loadKits(ac).catch(async e => {
  if (!again.length) throw e;
  await new Promise(done => setTimeout(done, again[0] * 1000));
  return load(again.slice(1));
});
load().then(loaded => {
  for (const [name, kit] of loaded) engine.kits.set(name, kit);
  const all = ['garden', ...loaded.keys()], asked = (params.get('kit') ?? '').toLowerCase().split(',').map(k => k.trim()), some = all.filter(k => asked.includes(k.toLowerCase()));
  kits = some.length ? some : all;
}).catch(e => console.warn('no drum kits:', e));

// Song time runs on the performance clock; audio is scheduled by mapping it onto
// the AudioContext clock (smoothed, because currentTime moves in render quanta).
let offset = null;
function syncClock() {
  if (ac.state !== 'running') { offset = null; return; }
  const m = ac.currentTime - performance.now() / 1000;
  if (offset == null || Math.abs(m - offset) > 0.05) offset = m;
  else offset += (m - offset) * 0.05;
}
const clock = {
  now: () => performance.now() / 1000,
  toAudio: t => (offset == null ? null : Math.max(ac.currentTime, t + offset)),
};

// The garden starts over when a new song does (?clear=<seconds> sets how long a song is,
// read by readSong), so it keeps no clock of its own.
// ?dim=<0 to 0.8> tries a different brightness for the plants (0.25 as usual; higher is darker).
const dim = parseFloat(params.get('dim'));
// ?wind=<0 to 2> sets how far the swells of air lean things (1 as usual, 0 for a still night).
const wind = parseFloat(params.get('wind'));
// ?quality=high|low picks how much is drawn; left out, a machine with no graphics card gets low.
let view = null;                // without a picture the music, the words and the joining go on
try { view = createView(picture, { quality: params.get('quality'), dim: dim >= 0 && dim <= 0.8 ? dim : undefined }); } catch (e) { console.error('no 3D picture:', e); }
const garden = createGarden(c, { clearEvery: 0, wind: wind >= 0 && wind <= 2 ? wind : undefined, view });
garden.seedGarden();

let restoring = false;          // a loop is being given back: nobody tapped it, so nothing grows
const band = createBand({
  engine, clock, song, rng: params.has('seed') ? seeded(params.get('seed')) : Math.random,
  restBars: transition.bars, riseBars: transition.rise, riseLevel: transition.riseLevel, changes: transition.changes, kits: () => kits,
  onVisual: ev => { if (!restoring) garden.event(ev); },
  onChord: ch => garden.event({ kind: 'chord', ...ch }),
  onSong: sg => garden.event({ kind: 'song', ...sg }),
  onBeat: b => {
    garden.event({ kind: 'beat', ...b });
    // at: when this beat leaves the speakers (epoch ms, this machine). The beat is
    // scheduled ahead, so phones can wait and light it on time instead of early.
    const at = Math.round(performance.timeOrigin + b.at * 1000 + (ac.outputLatency || ac.baseLatency || 0) * 1000);
    // live: the sound is on, so phones pulse with it (before the first click, beats tick in silence)
    if (vn.players.length) vn.toPhone('*', { k: 'beat', b: b.beat, chord: b.chord, next: b.next, prog: b.progression, bpm: b.bpm, bar: b.bar, rest: b.rest, roots: b.roots, homes: b.homes, minors: b.minors, majors: b.majors, fits: b.fits, at, live: ac.state === 'running' });
  },
});

// ---- players --------------------------------------------------------------------
const STARTERS = ['bells', 'pads', 'drums', 'pluck', 'bass', 'choir', 'arp', 'lead'];
const KEEP = 20 * 60;           // seconds a drum loop waits for its player: a locked phone leaves, and comes back when it wakes
const loops = new Map();        // player id → { pattern, at }, for those who have left
vn.onJoin(p => {
  const inst = STARTERS[(p.index ?? 0) % STARTERS.length];
  band.addPlayer(p, inst);
  garden.addPlayer(p, inst);
  vn.toPhone(p.id, { k: 'hi', i: inst });
  const was = loops.get(p.id);
  loops.delete(p.id);
  restoring = true;
  if (was && clock.now() - was.at < KEEP) was.pattern.forEach((bits, s) => { for (let d = 0; bits >> d; d++) if (bits >> d & 1) band.seqSet(p.id, s, d, true); });
  restoring = false;
  // tell the phone what its loop is now: it may still show one from before this screen was reloaded
  vn.toPhone(p.id, { k: 'pat', p: band.pattern(p.id) });
});
vn.onLeave(p => {
  const now = clock.now(), pattern = band.pattern(p.id);
  for (const [id, l] of loops) if (now - l.at > KEEP) loops.delete(id);
  if (pattern.some(Boolean)) loops.set(p.id, { pattern, at: now });
  band.removePlayer(p.id);
  garden.removePlayer(p.id);
});

let ended = false;
vn.onInput((p, input) => {
  if (ended) return;
  if (input.type === 'custom') {
    const d = input.data;
    if (!d || typeof d !== 'object' || typeof d.i !== 'string' || !INST[d.i]) return;
    if (d.k === 'inst') { band.setInstrument(p.id, d.i); garden.setInstrument(p.id, d.i); }
    else if (d.k === 'n') band.tap(p.id, d.i, Math.floor(Number(d.p)), { hold: d.h === 1, scale: d.sc === 1 });
    else if (d.k === 'on' && d.i === 'bass') band.bassStill(p.id, d.p);
    else if (d.k === 'back' && d.i === 'bass') band.bassBack(p.id, Math.floor(Number(d.p)), d.sc === 1);
    else if (d.k === 'up' && d.i === 'bass') band.bassUp(p.id, d.p);
    else if (d.k === 'xy' && (d.ph === 's' || d.ph === 'm' || d.ph === 'e')) band.xy(p.id, d.i, d.ph, Number(d.x), Number(d.y), { sound: d.v, all: d.f === 1 });
    else if (d.k === 'seq' && d.i === 'drums') {
      // the drum sequencer: set a step, clear, or just ask; the phone always gets the pattern back
      if (d.clear) band.seqClear(p.id);
      else if (d.s != null) band.seqSet(p.id, Number(d.s), Number(d.d), d.on === 1 || d.on === true);
      vn.toPhone(p.id, { k: 'pat', p: band.pattern(p.id) });
    }
  } else if (input.type === 'touch') {
    // Opened standalone, the mouse is a touchpad: play the player's instrument with it.
    const pl = band.players.get(p.id);
    const inst = INST[pl?.inst ?? 'bells'];
    if (inst.mode === 'grid') {
      if (input.phase !== 'start') return;
      const col = Math.min(inst.cols - 1, Math.floor(input.x * inst.cols));
      const row = Math.min(inst.rows - 1, Math.floor((1 - input.y) * inst.rows));
      band.tap(p.id, inst.id, row * inst.cols + col);
    } else {
      band.xy(p.id, inst.id, { start: 's', move: 'm', end: 'e' }[input.phase] ?? 'm', input.x, 1 - input.y);
    }
  } else if (input.type === 'pad' && !vn.inEngine) {
    // standalone: Z / Space cycles the keyboard player's instrument
    if (input.a && !lastA) {
      const pl = band.players.get(p.id);
      const id = STARTERS[(STARTERS.indexOf(pl?.inst) + 1) % STARTERS.length];
      band.setInstrument(p.id, id);
      garden.setInstrument(p.id, id);
    }
    lastA = input.a;
  }
});
let lastA = false;

vn.onEnd(() => {
  // Let the music ring out and fade; the picture stays (the engine crossfades to the next piece).
  ended = true;
  band.stop();
  engine.fadeOut(ac.currentTime);
});

// ---- go -----------------------------------------------------------------------------
engine.master.gain.setValueAtTime(0, ac.currentTime);
engine.master.gain.linearRampToValueAtTime(0.72, ac.currentTime + 1.5);
syncClock();
band.start();
setInterval(() => { syncClock(); band.tick(); }, 25);

let firstFrame = 0;
let drawFailed = false;
vn.loop(dt => {
  syncClock();
  band.tick();
  const now = clock.now();
  firstFrame ||= now;
  const left = vn.timeLeft();
  if (Number.isFinite(left)) {
    const elapsed = now - firstFrame;
    garden.progress = elapsed / Math.max(1, elapsed + left);
  }
  // One bad frame must not end the night: vn.loop stops for good if this throws.
  try {
    garden.update(now, dt);
    garden.draw(now);
  } catch (e) {
    if (!drawFailed) console.error('garden frame failed', e);   // once, not 60 times a second
    drawFailed = true;
  }
});

if (params.has('demo')) import('./demo.js').then(m => m.startDemo({ band, garden, vn }));
window.__sg = { engine, band, garden, view, ac, clock };

// Standalone server: the browser keeps sound off until someone clicks or presses
// a key on the screen, and that has to land in this frame to count.
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (ac.state !== 'running') ac.resume(); }, true);

vn.ready();

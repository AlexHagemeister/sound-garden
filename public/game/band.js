// The band: turns phone input into quantised, in-key notes, keeps the chord
// progression and the ambient bed going, and tells the garden what bloomed.
//
// Time here is "song time" in seconds on the performance clock (clock.now()).
// clock.toAudio(t) converts to AudioContext time, or returns null when audio
// isn't running (then the band still drives the visuals, silently).
import { INST, padCount } from './shared.js';
import {
  STEPS_PER_BEAT, STEPS_PER_BAR, STEPS_PER_CHORD,
  scaleNote, bassNote, voicing, chordNotes, notesIn,
} from './music.js';
import { createConductor, FIXED, seeded } from './song.js';
import { createAmbience } from './ambience.js';

const LOOKAHEAD = 0.2;          // seconds of music scheduled ahead
const HOLD_TIMEOUT = 2.6;       // a held surface with no word from the phone for this long is let go
const DRUMS = ['kick', 'snare', 'clap', 'hat', 'open', 'shaker', 'lowtom', 'hightom', 'rim'];
// The drum sequencer: each player's pattern is a two-bar loop of eighth notes, one bitmask
// of DRUMS per step. It starts over with every chord (two bars), so it lines up with them.
export const SEQ_STEPS = 16;
const SEQ_DIV = 2;              // grid steps (sixteenths) per pattern step
const MAX_PER_STEP = 3;         // notes one player can start on one step, tapped or sequenced
const bitCount = b => { let c = 0; for (; b; b &= b - 1) c++; return c; };
const RANGES = {                // MIDI range per instrument, for pitch → plant height
  bells: [64, 100], pluck: [55, 88], bass: [28, 58], pads: [50, 76], choir: [55, 84], arp: [48, 88], lead: [55, 84],
};

// song: the conductor (song.js) that says which chord, key and tempo each step has. The
// default is one song forever, the original fixed groove.
// restBars: drum loops rest for this many bars at the start of each new song (live taps still play).
// riseBars: a noise swells over each song's last bars, peaks on the next one's first beat and is gone
// by the time the drum loops are back. riseLevel: how loud. changes: what else happens there (song.js), shuffled.
// kits: the names of the drum kits there are by now. Each song has one of them, shuffled; with none, the drums are the garden's own.
// onSong({ at, step, bpm, key, progression, index, rest }): a new song starts at song time `at`, grid step
// `step`; `rest` is how long the drum loops rest from there, in seconds.
export function createBand({ engine, clock, rng = Math.random, song = createConductor(FIXED), restBars = 0, riseBars = 0, riseLevel = 1, changes = ['breeze'], kits = () => [], onVisual = () => {}, onBeat = () => {}, onChord = () => {}, onSong = () => {} }) {
  const players = new Map();      // id → { id, color, pan, inst, held, lastNote: Map(pad → step) }
  // The grid's tempo can change where a loop starts. Each stretch of one tempo is a
  // segment: from grid step `step`, at song time `t0`, one sixteenth every `six` seconds.
  // The one before is kept, for times just before the change that were planned under it.
  const sixOf = bpm => 60 / bpm / STEPS_PER_BEAT;
  let seg = { step: 0, t0: 0, six: sixOf(song.loopAt(0).bpm), bpm: song.loopAt(0).bpm };
  let prevSeg = null;
  let announced = 0;              // the newest song onSong has told about
  let nextStep = 0;
  let running = false;
  let lastPlayerNote = -Infinity;
  let bed = null;
  let stopped = false;
  const ambience = createAmbience(rng);

  /** Bars until the drum loops come back, counting the one step n is in; 0 when they aren't resting. */
  const restAt = n => {
    const loop = song.loopAt(n);
    return loop.newSong ? Math.max(0, Math.ceil(restIn(loop) - (n - loop.start) / STEPS_PER_BAR)) : 0;
  };
  // a short song still gets its loops: they're back for at least the last two bars of its first loop
  const restIn = loop => Math.min(restBars, loop.len / STEPS_PER_BAR - 2);

  const segFor = n => (prevSeg && n < seg.step ? prevSeg : seg);
  const stepTime = n => { const g = segFor(n); return g.t0 + (n - g.step) * g.six; };
  /** Where song time t falls on the grid, in (fractional) steps. */
  const stepAt = t => { const g = prevSeg && t < seg.t0 ? prevSeg : seg; return g.step + (t - g.t0) / g.six; };
  const sixteenth = () => seg.six;
  const audioAt = t => (stopped ? null : clock.toAudio(t));
  const quiet = () => clock.now() - lastPlayerNote > 7;
  const pitch01 = (inst, m) => { const [lo, hi] = RANGES[inst]; return Math.max(0, Math.min(1, (m - lo) / (hi - lo))); };

  /** The first grid step at or after time `after`, on a grid of `div` steps. */
  function gridStep(after, div = 1) {
    let n = Math.ceil(stepAt(after) / div) * div;
    if (n < 0) n = 0;
    return n;
  }

  function start(at = clock.now() + 0.15) {
    const bpm = song.loopAt(0).bpm;
    seg = { step: 0, t0: at, six: sixOf(bpm), bpm };
    prevSeg = null;
    announced = 0;
    nextStep = 0;
    running = true;
  }

  // ---- scheduling ------------------------------------------------------------
  function tick() {
    if (!running) return;
    const now = clock.now();
    // fell far behind (tab hidden, long stall): skip ahead instead of a burst of notes
    if (stepTime(nextStep) < now - 0.5) {
      nextStep = gridStep(now);
      const bpm = song.loopAt(nextStep).bpm;   // skipped over a tempo change: catch up
      if (bpm !== seg.bpm) changeTempo(nextStep, bpm);   // (the loop below announces a skipped song)
      for (const pl of players.values()) if (pl.bass && pl.bass.step < nextStep) retuneBass(pl, nextStep, audioAt(stepTime(nextStep)));   // and a skipped chord
      for (const pl of players.values()) retune(pl, nextStep, audioAt(stepTime(nextStep)));
    }
    while (stepTime(nextStep) < now + LOOKAHEAD) {
      const loop = song.loopAt(nextStep);
      if (loop.start === nextStep && loop.bpm !== seg.bpm) changeTempo(nextStep, loop.bpm);
      announceSongs(loop);
      scheduleStep(nextStep, stepTime(nextStep));
      nextStep++;
    }
    for (const pl of players.values()) {
      if (pl.held && now - pl.held.lastMove > HOLD_TIMEOUT) letGo(pl, now);
      if (pl.bass && now - pl.bass.last > HOLD_TIMEOUT) letGoBass(pl, now);
    }
    // audio came up mid-chord (e.g. after the first click when opened standalone): start the bed now
    if (!bed && !stopped) {
      const n = gridStep(now + 0.05);
      const at = audioAt(stepTime(n));
      if (at != null) bed = engine.padVoice(voicing(song.chordAt(n), 60, 4), at, { dest: engine.strips.bed, bright: 0.32, level: 0.85, attack: 2.4 });
    }
  }

  /**
   * Say when a new song starts, a loop ahead: the tempo holds until then, so its time is
   * known exactly, and the garden can start fading early. A song skipped over by a stall
   * is announced as soon as the band catches up.
   */
  function announceSongs(loop) {
    const following = song.loopAt(loop.start + loop.len);
    for (const l of [loop, following]) {
      if (l.song <= announced) continue;
      announced = l.song;
      onSong({ at: stepTime(l.start), step: l.start, bpm: l.bpm, key: song.keyName(l), progression: song.title(l), index: l.song, rest: restIn(l) * STEPS_PER_BAR * sixOf(l.bpm) });
    }
  }

  /**
   * Make the grid's tempo right up to LOOKAHEAD from now, without playing anything, so a tap
   * placed before the next tick lands on the new grid even if the scheduler is running late.
   */
  function tempoUpTo(now) {
    let n = nextStep;
    for (;;) {
      const loop = song.loopAt(n);
      const s = loop.start === n ? n : loop.start + loop.len;   // the next loop start at or after n
      if (stepTime(s) >= now + LOOKAHEAD) return;
      const bpm = song.loopAt(s).bpm;
      if (bpm !== seg.bpm) changeTempo(s, bpm);
      n = s + 1;
    }
  }

  /** From grid step n on, play at `bpm`. */
  function changeTempo(n, bpm) {
    const t = stepTime(n);
    prevSeg = seg;
    seg = { step: n, t0: t, six: sixOf(bpm), bpm };
    const at = audioAt(t);
    if (at != null) engine.setTempo?.(bpm, at);
  }

  function scheduleStep(n, t) {
    const at = audioAt(t);
    const chord = song.chordAt(n);
    if (n % STEPS_PER_CHORD === 0) changeChord(n, t, at, chord);
    if (n % STEPS_PER_BEAT === 0) {
      onBeat({ at: t, beat: (n / STEPS_PER_BEAT) % 4, bar: Math.floor(n / STEPS_PER_BAR), chord: chord.name, next: song.nextChordAt(n).name, progression: song.title(song.loopAt(n)), bpm: segFor(n).bpm, rest: restAt(n), roots: bassRoots(n), homes: padsOn([chord.root], INST.lead.zones, i => leadNote(n, i)), ...allNotes(n) });
    }
    if (riseBars) { rise(n, at); chimes(n, t, at); }
    // a bass note still held shows it, once a beat
    if (n % STEPS_PER_BEAT === 0) {
      for (const pl of players.values()) {
        const b = pl.bass;
        if (b && n > b.step) onVisual({ kind: 'note', inst: 'bass', pid: pl.id, color: pl.color, pitch: pitch01('bass', b.m), at: t });
      }
    }
    // arpeggiators
    for (const pl of players.values()) {
      const h = pl.held;
      if (!h || h.inst !== 'arp' || n < h.startStep) continue;
      const div = h.x < 0.34 ? 4 : h.x < 0.67 ? 2 : 1;          // quarters, eighths or sixteenths
      if ((n - h.startStep) % div) continue;
      const base = Math.round(48 + h.y * 26);
      const tones = chordNotes(chord, base, base + 19);
      if (!tones.length) continue;
      const k = h.arpIdx++;
      const cycle = tones.length * 2 - 2 || 1;                     // up and down
      const pos = k % cycle;
      const m = tones[pos < tones.length ? pos : cycle - pos];
      if (at != null) engine.lead(m, at, { pan: pl.pan, bright: 0.25 + h.x * 0.75, len: sixteenth() * div * 0.7, vel: k % 4 === 0 ? 1 : 0.8 });
      onVisual({ kind: 'note', inst: 'arp', pid: pl.id, color: pl.color, pitch: pitch01('arp', m), at: t });
    }
    // drum patterns: on the grid, so they're exactly in time whatever the tempo. They rest while a new song settles in.
    if (n % SEQ_DIV === 0) {
      const s = (n / SEQ_DIV) % SEQ_STEPS;
      const resting = restAt(n) > 0;
      const sounded = new Set();   // the same drum from two loops at once sounds once, not twice as loud
      for (const pl of players.values()) {
        const bits = pl.pattern?.[s];
        if (!bits) continue;
        lastPlayerNote = Math.max(lastPlayerNote, t);   // a resting loop still counts as playing, so the ambience stays back
        if (resting) continue;
        // a plant on the first hit of each bar, not every hit: a loop plays forever
        const barStart = s - (s % (SEQ_STEPS / 2));
        const firstInBar = pl.pattern.slice(barStart, s).every(b => !b);
        for (let d = 0; d < DRUMS.length; d++) {
          if (!(bits & (1 << d))) continue;
          if (at != null && !sounded.has(d)) engine.drum(DRUMS[d], at, { pan: pl.pan * 0.3, kit: kitAt(n) });
          sounded.add(d);
          // loop: it's their loop playing, so it doesn't say which instrument they're on now
          if (firstInBar) onVisual({ kind: 'drum', inst: 'drums', drum: DRUMS[d], pid: pl.id, color: pl.color, at: t, loop: true });
        }
      }
    }
    ambient(n, t, at, chord);
  }

  // How loud the noise is under each: they have more to say than it does.
  const NOISE = { breeze: 1, dive: 0.25, lift: 0.85, wash: 0.4, chimes: 0.45 };
  let turn = null;                                 // { kind, start } of the one under way
  const nextChange = shuffled(() => changes), nextKit = shuffled(kits, seeded(rng() * 2 ** 31));   // (the kits' own luck: when they load and who drums must not change the rest of a ?seed run)
  /** Draws from a list: each once before any again, and never the same twice in a row (nor `last`, if something else came between). */
  function shuffled(list, rng_ = rng) {
    let bag = [], drawn;
    return (last = drawn) => {
      if (!bag.length) {
        bag = [...list()];
        for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rng_() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
        if (bag.length > 1 && bag.at(-1) === last) bag.unshift(bag.pop());   // (taken from the end)
      }
      return drawn = bag.pop();
    };
  }
  const songKits = new Map();                      // song → its kit: the one sounding and the next, which overlap by the time scheduled ahead
  /**
   * The drum kit of the song step n is in. Until the kits are in it is the garden's. If they come in a song's first bars it takes one
   * then; later it stays as it is, so that the drums don't change in the middle, unless it is a song without end.
   */
  function kitAt(n) {
    const { song: k, start, newSong } = song.loopAt(n);
    if (!songKits.has(k)) {
      const early = (newSong || start === 0) && n - start < 4 * STEPS_PER_BAR;
      if (!kits().length && (early || !song.settings.seconds)) return 'garden';
      songKits.set(k, nextKit(songKits.get(k - 1)) ?? 'garden');
      if (songKits.size > 2) songKits.delete(songKits.keys().next().value);
    }
    return songKits.get(k);
  }
  /**
   * Bells over the last four bars, quicker and higher: quarters, eighths, eighths from further up, then sixteenths, in the scale of
   * each chord. They land on the new song's root, and drift back down through its first bars, slower and softer.
   */
  function chimes(n, t, at) {
    if (turn?.kind !== 'chimes') return;
    const k = n - turn.start, chord = song.chordAt(n), s = ((k % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
    let m, vel;
    if (k < 0) {
      const bar = 4 + Math.floor(k / STEPS_PER_BAR), every = [4, 2, 2, 1][bar];
      if (bar < 0 || s % every) return;
      m = scaleNote(chord, 55, [0, 1, 4, 1][bar] + s / every);
      vel = 0.2 + 0.4 * (64 + k) / 64;
    } else {
      const bar = Math.floor(k / STEPS_PER_BAR), every = [4, 8, 8, 16][bar];
      if (bar > 3 || s % every) return;
      m = k ? scaleNote(chord, 55, 13 - [0, 4, 6, 8][bar] - s / every) : notesIn([chord.root], 79, 90)[0];
      vel = k ? 0.5 - 0.1 * bar : 0.75;
    }
    const x = 0.5 + 0.36 * Math.sin(k / 9);
    if (at != null) engine.bell(m, at, { vel, pan: (x - 0.5) * 1.4 });
    onVisual({ kind: 'note', inst: 'bells', pid: null, pitch: pitch01('bells', m), at: t, x });
  }

  /** Start the change into a new song if step n is riseBars before it, or, in a song too short for that, a bar after the last one's drums are back. */
  function rise(n, at) {
    const loop = song.loopAt(n), next = song.loopAt(loop.start + loop.len), settled = loop.newSong ? loop.start + (restIn(loop) + 1) * STEPS_PER_BAR : 0;
    if (!next.newSong || n !== Math.max(next.start - riseBars * STEPS_PER_BAR, settled)) return;
    const wash = (restIn(next) || 2) * STEPS_PER_BAR * sixOf(next.bpm);   // with no rest to fill, two bars
    turn = { kind: nextChange() ?? 'breeze', start: next.start };
    if (at == null) return;
    const peak = audioAt(stepTime(next.start));
    const drop = peak + restIn(next) * STEPS_PER_BAR * sixOf(next.bpm);   // when the drums are back: what lands, lands there
    engine.sweep(at, turn.kind === 'lift' ? drop : peak, wash, { level: riseLevel * (NOISE[turn.kind] ?? 1) });
    engine.change?.(turn.kind, at, peak, drop, sixOf(next.bpm) * STEPS_PER_BEAT / 2);
  }

  function changeChord(n, t, at, chord) {
    const loop = song.loopAt(n);
    onChord({ at: t, chord: chord.name, next: song.nextChordAt(n).name, index: Math.floor(n / STEPS_PER_CHORD), key: song.keyName(loop), bpm: loop.bpm, progression: song.title(loop) });
    if (at != null) {
      const old = bed;
      bed = engine.padVoice(voicing(chord, 60, 4), at, { dest: engine.strips.bed, bright: 0.32, level: 0.85, attack: n === 0 ? 2.4 : 1.4, pan: 0 });
      old?.release(at + 0.2, 0.9);
      const root = bassNote(chord, 0);
      engine.drone(root < 32 ? root + 12 : root, at, STEPS_PER_CHORD * sixteenth());   // the hum sits a little above the lowest bass
    }
    // held pads and choir follow the chord
    for (const pl of players.values()) {
      const h = pl.held;
      if (h?.voice && h.startStep <= n) retune(pl, n, at);
      if (pl.bass && pl.bass.step < n) retuneBass(pl, n, at);
    }
  }

  // The garden's own music (ambience.js), so it is lovely with nobody playing.
  function ambient(n, t, at, chord) {
    for (const { inst, m, under, vel, pan, x, drum, show, beats } of ambience.notesAt(n, song.loopAt(n), chord, quiet())) {
      if (inst === 'drums') {
        if (restAt(n) > 0) continue;               // its drums rest with everyone's
        if (at != null) engine.drum(drum, at, { vel, pan, kit: kitAt(n) });
        if (show) onVisual({ kind: 'drum', inst, drum, pid: null, at: t });
        continue;
      }
      if (at != null) {
        if (inst === 'bass') engine.bass(m, at, { vel, owner: 'garden', len: beats * STEPS_PER_BEAT * sixteenth() });
        else if (inst === 'arp') engine.lead(m, at, { vel, pan, bright: 0.2, len: sixteenth() * 1.4 });
        else if (inst === 'choir') engine.choirVoice(m, under, at, { vowel: 0.2, level: vel, attack: 0.7, pan }).release(at + sixteenth() * 20, 0.9);
        else (inst === 'bells' ? engine.bell : engine.pluck)(m, at, { vel, pan });
      }
      onVisual({ kind: 'note', inst, pid: null, pitch: pitch01(inst, m), at: t, x });
    }
  }

  // ---- players --------------------------------------------------------------------
  function addPlayer(p, inst) {
    if (players.has(p.id)) return players.get(p.id);
    const pl = { id: p.id, color: p.color, inst, pan: ((p.index * 0.618) % 1) * 1.2 - 0.6, held: null, lastNote: new Map() };
    players.set(p.id, pl);
    return pl;
  }

  /** Turn drum d on or off at pattern step s. The loop keeps playing on another instrument. */
  function seqSet(id, s, d, on) {
    const pl = players.get(id);
    if (!pl || !Number.isInteger(s) || s < 0 || s >= SEQ_STEPS || !Number.isInteger(d) || d < 0 || d >= DRUMS.length) return;
    pl.pattern ??= new Array(SEQ_STEPS).fill(0);
    const bit = 1 << d;
    // three drums a step at most, the same cap as taps
    if (on && !(pl.pattern[s] & bit) && bitCount(pl.pattern[s]) >= MAX_PER_STEP) return;
    pl.pattern[s] = on ? pl.pattern[s] | bit : pl.pattern[s] & ~bit;
    if (on) {
      const now = clock.now();
      lastPlayerNote = now;
      onVisual({ kind: 'drum', inst: 'drums', drum: DRUMS[d], pid: id, color: pl.color, at: now });
    }
    if (pl.pattern.every(b => !b)) pl.pattern = null;
  }

  function seqClear(id) {
    const pl = players.get(id);
    if (pl) pl.pattern = null;
  }

  /** A player's pattern: SEQ_STEPS bitmasks of DRUMS (all 0 when empty). */
  const pattern = id => [...(players.get(id)?.pattern ?? new Array(SEQ_STEPS).fill(0))];

  function removePlayer(id) {
    const pl = players.get(id);
    if (!pl) return;
    letGo(pl, clock.now());
    letGoBass(pl, clock.now());
    players.delete(id);
  }

  function setInstrument(id, inst) {
    const pl = players.get(id);
    if (!pl || !INST[inst]) return;
    if (pl.held && pl.held.inst !== inst) letGo(pl, clock.now());
    if (inst !== 'bass') letGoBass(pl, clock.now());
    pl.inst = inst;
  }

  /**
   * The note bass pad `pad` plays at step n, always one of the five that fit the chord. Each player chooses: counted from the
   * chord's root, so pad 0 is always home, or with `scale` from the bottom of the bass up, as the bells do: then a pad hardly
   * moves when the chord changes, which is what a tune needs.
   */
  const bassPad = (n, pad, scale) => (scale ? scaleNote(song.chordAt(n), 28, pad) : bassNote(song.chordAt(n), pad));
  /**
   * The note of the lead's zone `zone` at step n: laid out as the bells are, a little lower. all: on the whole seven-note scale,
   * from the key's minor root up. That one never moves in the middle of a song, whatever the chord (Alex's word), not even for
   * the last chord, which may lead to a new key: it takes everything from the song's own key, and `fits` says what suits the chord.
   */
  const homeAt = n => song.chordAt(song.loopAt(n).start);
  function leadNote(n, zone, all) {
    if (!all) return scaleNote(song.chordAt(n), 57, zone);
    const { minor, seven } = homeAt(n);
    return scaleNote(null, 55 + ((minor - 55) % 12 + 12) % 12, zone, seven);
  }
  /** Which of `count` pads play one of these pitch classes, as bits: the phone lights them. */
  function padsOn(pcs, count, noteOf) {
    let bits = 0;
    for (let i = 0; i < count; i++) if (pcs.includes(noteOf(i) % 12)) bits |= 1 << i;
    return bits;
  }
  const bassRoots = n => padsOn([song.chordAt(n).root], padCount(INST.bass), i => bassPad(n, i, true));   // (as Scale lays them out)
  /** What the phone has to know of the zones on the whole scale. */
  function allNotes(n) {
    const { minor } = homeAt(n), on = pcs => padsOn(pcs, INST.lead.zones, i => leadNote(n, i, true));
    return { minors: on([minor]), majors: on([(minor + 3) % 12]), fits: on(song.chordAt(n).scale) };
  }

  /** A held bass note follows its pad when the chord or key moves it. */
  function retuneBass(pl, n, at) {
    const b = pl.bass, m = bassPad(n, b.pad, b.scale);
    if (m === b.m) return;
    b.m = m;
    if (at != null) b.voice?.setNote(m, at);
  }
  /** Bass note `b` was just sent somewhere: if a chord change at step n or later is scheduled already, send it on from there. */
  function thenChange(b, n) {
    const change = Math.ceil(n / STEPS_PER_CHORD) * STEPS_PER_CHORD;
    if (change >= nextStep) return;                // still to come: changeChord will do it
    b.m = bassPad(change, b.pad, b.scale);
    const at = audioAt(stepTime(change));
    if (at != null) b.voice?.setNote(b.m, at);
  }
  /** The finger is still on bass pad `pad`. */
  function bassStill(id, pad) {
    const pl = players.get(id);
    if (pl?.bass?.pad !== pad) return;
    pl.bass.last = lastPlayerNote = clock.now();
  }
  /** The finger has left bass pad `pad`. */
  function bassUp(id, pad) {
    const pl = players.get(id);
    if (pl?.bass?.pad === pad) letGoBass(pl, clock.now());
  }
  /**
   * The finger on the sounding pad has lifted, but an earlier one is still down on `pad`: the note slides back there on the
   * next sixteenth, with no attack of its own.
   */
  function bassBack(id, pad, scale = false) {
    const pl = players.get(id), b = pl?.bass;
    if (!b || !(pad >= 0 && pad < padCount(INST.bass))) return;
    const now = clock.now();
    if (running) tempoUpTo(now);
    lastPlayerNote = now;
    const waiting = b.from && stepTime(b.step) > now + 0.03;   // a slide back that hasn't sounded yet: this one takes its place
    const n = waiting ? b.step : Math.max(gridStep(now + 0.03), b.step + 1), at = audioAt(stepTime(n)), m = bassPad(n, pad, scale);
    pl.bass = { pad, scale, m, step: n, voice: b.voice, last: now, least: 0, from: waiting ? b.from : { ...b, from: null } };
    if (at != null) b.voice?.setNote(m, at, 0.035);
    thenChange(pl.bass, n + 1);
    if (!waiting) onVisual({ kind: 'note', inst: 'bass', pid: id, color: pl.color, pitch: pitch01('bass', m), at: stepTime(n) });
  }
  function letGoBass(pl, now) {
    let b = pl.bass;
    if (!b) return;
    pl.bass = null;
    // both fingers lifted almost together: it never slid back, so the last note ends as itself
    if (b.from && now < stepTime(b.step)) {
      b.voice?.stay(audioAt(stepTime(b.step)) ?? 0);
      thenChange(b.from, b.step);
      b = b.from;
    }
    // however short the touch, it sounds for about a beat
    b.voice?.release(clock.toAudio(Math.max(now, stepTime(b.step) + b.least)) ?? engine.ac.currentTime);
  }

  /**
   * A grid pad tap: quantised to the next sixteenth. hold (bass): it sounds until bassUp, and bassStill has to say now and
   * then that the finger is still there. scale (bass): see bassPad.
   */
  function tap(id, inst, pad, { hold = false, scale = false } = {}) {
    const pl = players.get(id);
    const def = INST[inst];
    if (!pl || !def || def.mode !== 'grid' || !(pad >= 0 && pad < padCount(def))) return;
    pl.inst = inst;
    const now = clock.now();
    if (running) tempoUpTo(now);
    lastPlayerNote = now;
    let n = gridStep(now + 0.03);
    // no machine-gunning: the same pad once per step, at most three notes per step
    const key = `${inst}:${pad}`;
    hold &&= inst === 'bass';
    if (pl.lastNote.get(key) === n && !hold) return;
    let count = 0;
    for (const v of pl.lastNote.values()) if (v === n) count++;
    if (hold) {
      // however many pads a finger crosses in one step, the last has to be the one that sounds: past the cap, the note
      // already there moves to it, so no phone can start a flood of them
      pl.pressed = { n, count: pl.pressed?.n === n ? pl.pressed.count + 1 : 1 };
      if (pl.pressed.count > MAX_PER_STEP) {
        const b = pl.bass;
        if (!b) return;
        b.m = bassPad(b.step, pad, scale);
        Object.assign(b, { pad, scale, last: now });
        const at = audioAt(stepTime(b.step));
        if (at != null) b.voice?.setNote(b.m, at, 0.003);
        thenChange(b, b.step + 1);
        return;
      }
    } else if (count >= MAX_PER_STEP) return;
    pl.lastNote.set(key, n);
    if (pl.lastNote.size > 40) pl.lastNote.clear();

    const t = stepTime(n);
    const at = audioAt(t);
    const chord = song.chordAt(n);
    let m = null;
    if (inst === 'drums') {
      if (at != null) engine.drum(DRUMS[pad], at, { pan: pl.pan * 0.3, kit: kitAt(n) });
      onVisual({ kind: 'drum', inst, drum: DRUMS[pad], pid: id, color: pl.color, at: t });
      return;
    }
    if (inst === 'bells') { m = scaleNote(chord, 64, pad); if (at != null) engine.bell(m, at, { pan: pl.pan }); }
    else if (inst === 'pluck') { m = scaleNote(chord, 55, pad); if (at != null) engine.pluck(m, at, { pan: pl.pan }); }
    else if (inst === 'bass') {
      m = bassPad(n, pad, scale);
      const beat = segFor(n).six * STEPS_PER_BEAT;
      const voice = at != null ? engine.bass(m, at, { owner: id, len: hold ? null : beat * 0.95 }) : null;   // it cuts this player's last one short
      if (!voice) pl.bass?.voice?.release(engine.ac.currentTime);   // no room for the new one, or no sound: the old one still has to stop
      pl.bass = hold ? { pad, scale, m, step: n, voice, last: now, least: beat * 0.95 } : null;
      if (hold) thenChange(pl.bass, n + 1);
    }
    onVisual({ kind: 'note', inst, pid: id, color: pl.color, pitch: pitch01(inst, m), at: t });
  }

  /** An XY surface: s(tart) / m(ove) / e(nd); x, y in 0..1 with y = 1 at the top. The lead starts with a sound, and on the whole scale with `all`. */
  function xy(id, inst, ph, x, y, { sound, all = false } = {}) {
    const pl = players.get(id);
    const def = INST[inst];
    if (!pl || !def || def.mode !== 'xy') return;
    const now = clock.now();
    if (running) tempoUpTo(now);
    x = clamp01(x); y = clamp01(y);
    if (ph === 'e') { if (pl.held?.inst === inst) letGo(pl, now); return; }
    lastPlayerNote = now;
    if (pl.held && pl.held.inst !== inst) letGo(pl, now);
    pl.inst = inst;
    let h = pl.held;
    if (h && inst === 'lead' && sound != null && (leadSound(sound) !== h.sound || all !== h.all)) { letGo(pl, now); h = null; }   // another sound or scale: from here on
    if (!h && inst === 'lead') return startLead(pl, now, x, y, { sound, all });
    if (!h) {
      const n = gridStep(now + 0.03, 2);
      h = pl.held = { inst, x, y, startStep: n, lastMove: now, arpIdx: 0, voice: null, notesKey: '' };
      if (inst !== 'arp') startVoice(pl, n);
      onVisual({ kind: 'hold', ph: 's', inst, pid: id, color: pl.color, x, y, at: stepTime(n) });
      return;
    }
    h.lastMove = now;
    h.x = x; h.y = y;
    if (inst === 'lead') moveLead(pl, now);
    else if (h.voice) {
      const n = Math.max(h.startStep, gridStep(now + 0.03, 2));
      const at = audioAt(stepTime(n));
      if (at != null) {
        if (inst === 'pads') h.voice.setBright(x, audioAt(now + 0.02) ?? at);
        else h.voice.setVowel(x, audioAt(now + 0.02) ?? at);
      }
      retune(pl, n, at);
    }
    onVisual({ kind: 'hold', ph: 'm', inst, pid: id, color: pl.color, x, y, at: Math.max(now, stepTime(h.startStep)) });
  }

  // ---- the lead: one sustained note, which goes where the finger does, on the sixteenths like everything else. A slide can cross
  // several zones in one sixteenth. None is lost: those that find it taken fill in after it, on 32nds, and closer still if they
  // fall behind the finger, so a quick slide is a run in time.
  const zoneAt = h => Math.min(INST.lead.zones - 1, Math.floor(h.y * INST.lead.zones));
  const leadSound = id => (INST.lead.sounds.find(s => s.id === id) ?? INST.lead.sounds[0]).id;
  function startLead(pl, now, x, y, { sound, all }) {
    const n = gridStep(now + 0.03), at = audioAt(stepTime(n));
    // pos: the grid step its newest note is on; a run puts notes between the steps
    const h = pl.held = { inst: 'lead', x, y, all, sound: leadSound(sound), startStep: n, pos: n, lastMove: now, voice: null };
    h.zone = zoneAt(h);
    if (at != null) h.voice = engine.sing(leadNote(n, h.zone, all), at, { sound: h.sound, tone: x, pan: pl.pan, owner: pl.id });
    leadThenChange(h);
    onVisual({ kind: 'hold', ph: 's', inst: 'lead', pid: pl.id, color: pl.color, x, y, at: stepTime(n) });
  }
  function moveLead(pl, now) {
    const h = pl.held, zone = zoneAt(h), tone = audioAt(now + 0.02);
    if (tone != null) h.voice?.setTone(h.x, tone);
    if (zone === h.zone) return;
    h.zone = zone;
    const next = gridStep(now + 0.03), behind = h.pos - stepAt(now);
    if (next > h.pos) h.pos = next;
    else if (behind < 3.5) h.pos += behind < 1.5 ? 0.5 : behind < 2.5 ? 0.25 : 0.125;
    // (further behind than that, it takes the last one's place)
    const t = stepTime(h.pos), at = audioAt(t), m = leadNote(h.pos, zone, h.all);
    if (at != null) h.voice?.setNote(m, at);
    leadThenChange(h);
    if (h.shown === Math.floor(h.pos)) return;     // however fast the slide, one light a step
    h.shown = Math.floor(h.pos);
    onVisual({ kind: 'note', inst: 'lead', pid: pl.id, color: pl.color, pitch: pitch01('lead', m), at: t });
  }
  /** The lead was just sent somewhere: if the next chord change after that is scheduled already, send it on from there. */
  function leadThenChange(h) {
    const change = (Math.floor(h.pos / STEPS_PER_CHORD) + 1) * STEPS_PER_CHORD, at = change < nextStep ? audioAt(stepTime(change)) : null;
    if (at != null) h.voice?.setNote(leadNote(change, h.zone, h.all), at, true);
  }

  function heldNotes(h, chord) {
    if (h.inst === 'pads') return voicing(chord, Math.round(50 + h.y * 24), 4);
    const tones = chordNotes(chord, 57, 84);
    const m = tones[Math.min(tones.length - 1, Math.floor(h.y * tones.length))];
    const below = chordNotes(chord, m - 9, m - 3);
    return [m, below.length ? below[below.length - 1] : m - 12];
  }

  function startVoice(pl, n) {
    const h = pl.held;
    const t = stepTime(n);
    const at = audioAt(t);
    const notes = heldNotes(h, song.chordAt(n));
    h.notesKey = notes.join(',');
    if (at == null) return;
    h.voice = h.inst === 'pads'
      ? engine.padVoice(notes, at, { pan: pl.pan, bright: h.x })
      : engine.choirVoice(notes[0], notes[1], at, { pan: pl.pan, vowel: h.x });
    // if a chord change was already scheduled after this start, catch up with it
    const nextChange = Math.ceil((n + 1) / STEPS_PER_CHORD) * STEPS_PER_CHORD;
    if (nextChange < nextStep) retune(pl, nextChange, audioAt(stepTime(nextChange)));
  }

  function retune(pl, n, at) {
    const h = pl.held;
    if (!h?.voice) return;
    if (h.inst === 'lead') { if (at != null && h.pos < n) h.voice.setNote(leadNote(n, h.zone, h.all), at, true); return; }
    const notes = heldNotes(h, song.chordAt(n));
    const key = notes.join(',');
    if (key === h.notesKey) return;
    h.notesKey = key;
    if (at != null) h.voice.setNotes(notes, at, h.inst === 'pads' ? 0.09 : 0.05);
  }

  function letGo(pl, now) {
    const h = pl.held;
    if (!h) return;
    pl.held = null;
    if (h.voice) h.voice.release(clock.toAudio(Math.max(now, stepTime(h.startStep) + (h.inst === 'lead' ? 0.2 : 0.05), h.inst === 'lead' ? stepTime(h.pos) + 0.06 : 0)) ?? engine.ac.currentTime);
    // never before its start, which was quantised into the future
    onVisual({ kind: 'hold', ph: 'e', inst: h.inst, pid: pl.id, color: pl.color, at: Math.max(now, stepTime(h.startStep)) });
  }

  /** The piece is ending: no new notes, let held voices go (the engine fades the rest). */
  function stop() {
    const now = clock.now();
    for (const pl of players.values()) { letGo(pl, now); letGoBass(pl, now); }
    const at = clock.toAudio(now);
    if (bed && at != null) bed.release(at, 0.8);
    stopped = true;
    running = false;
  }

  return {
    start, tick, stop, addPlayer, removePlayer, setInstrument, tap, bassStill, bassUp, bassBack, bassRoots, xy, seqSet, seqClear, pattern,
    get players() { return players; },
    get step() { return Math.max(0, Math.floor(stepAt(clock.now()))); },
    get bpm() { return seg.bpm; },
    /** Where song time t falls on the grid (fractional steps), and the chord at a step. */
    stepAt,
    chordAt: n => song.chordAt(n),
    get quiet() { return quiet(); },
  };
}

const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));

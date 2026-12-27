// The song cycle: each new song brings a new tempo, key and chord progression, all on its
// first beat, and holds them to its end. Each steps round its own circle (7 tempos, 12
// keys, 5 progressions), so it's 420 songs before the same three meet again.
//
// All the knobs are in SONG below. Each can also be set from the screen page's URL
// (see readSong), so a rule can be tried without touching code.
//
// Time here is counted in grid steps (sixteenth notes), which is what the band plays
// on. Changes land only where a loop of the progression starts over.
import { PROGRESSIONS, HOME, STEPS_PER_BEAT, STEPS_PER_CHORD, spell, transpose } from './music.js';

// A cycle steps through `values`, starting at `start`, `step` places at a time (wrapping
// round), or picks at random (never the same twice running) with order 'random'. Its
// clock says when it moves: every `every` songs, or every `every` loops of the progression
// (which changes it inside a song). every 0: never.
export const SONG = {
  // A song lasts this long (seconds), then a new one starts where the loop next ends,
  // and the garden starts over with it. 0: one song forever.
  seconds: 180,
  cycles: {
    // +2 places: a slow climb (80, 100, 120, 140), then a drop (90, 110, 130, back to 80)
    tempo: { values: [80, 90, 100, 110, 120, 130, 140], start: 90, step: 2, clock: 'song', every: 1, order: 'step' },
    // pitch classes, C = 0. +5 semitones goes down the circle of fifths (D, G, C, F …);
    // 7 goes up it (D, A, E …).
    key: { values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], start: 2, step: 5, clock: 'song', every: 1, order: 'step' },
    // dark and bright take turns
    progression: { values: ['drift', 'sky', 'lament', 'dorian', 'pendulum'], start: 'drift', step: 1, clock: 'song', every: 1, order: 'step' },
  },
};

// What happens where one song becomes the next.
//   breath: the drum loops rest for the new song's first `bars` bars, so its chords and
//           tempo can settle before the beat comes back (on beat 1 of a bar). A soft noise
//           swells over the old song's last `rise` bars, peaks on the new song's first beat,
//           and washes out while the drums rest. `riseLevel` is how loud it is.
//   changes: what else happens over those bars. They are shuffled, never the same twice in a row.
//     breeze: only the noise. dive: the music sinks under water and comes up in the new song. lift: its low end falls away, and
//     lands again when the drums do. wash: the band dissolves into reverb and echo. chimes: a run of bells climbs into the new song.
export const CHANGES = ['breeze', 'dive', 'lift', 'wash', 'chimes'];
export const TRANSITION = { type: 'breath', bars: 4, rise: 8, riseLevel: 0.3, changes: CHANGES };

/**
 * TRANSITION with anything the URL sets: ?transition=none|breath, ?breath=<bars> and ?rise=<bars>
 * (1 to 8, the shortest loop; 0 is none), ?riseLevel=<0 to 2>, ?change=dive (one of CHANGES, or a few: dive,lift).
 */
export function readTransition(params, base = TRANSITION) {
  const type = ['none', 'breath'].includes(params.get('transition')) ? params.get('transition') : base.type;
  const num = (name, fallback, max, whole) => {
    const raw = params.get(name);
    const n = Number(raw);
    return raw?.trim() && n >= 0 && n <= max && (!whole || Number.isInteger(n)) ? n : fallback;
  };
  const asked = (params.get('change') ?? '').split(',').filter(c => CHANGES.includes(c));
  if (type === 'none') return { type, bars: 0, rise: 0, riseLevel: 0, changes: [] };
  return { type, bars: num('breath', base.bars, 8, true), rise: num('rise', base.rise, 8, true), riseLevel: num('riseLevel', base.riseLevel, 2), changes: asked.length ? asked : base.changes };
}

/** One song forever: the original fixed groove (D minor, Drift, 90 bpm). */
export const FIXED = pin({ tempo: 90, key: HOME, progression: 'drift' });

/** SONG with each named cycle held on one value. */
export function pin(values, base = SONG) {
  const cycles = { ...base.cycles };
  for (const [name, v] of Object.entries(values)) cycles[name] = { ...cycles[name], values: [v], start: v };
  return { ...base, seconds: 0, cycles };
}

function makeCycle({ values, start, step = 1, order = 'step' }, rng) {
  let i = Math.max(0, values.indexOf(start));
  return {
    get value() { return values[i]; },
    next() {
      const n = values.length;
      if (n < 2) return;
      if (order === 'random') { const j = Math.floor(rng() * (n - 1)); i = j >= i ? j + 1 : j; }
      else i = (((i + step) % n) + n) % n;
    },
  };
}

/**
 * The conductor: for any grid step, the loop it falls in (key, progression, tempo, song)
 * and the chord sounding. Loops are worked out in order as they're needed, one ahead,
 * so the last chord of each can lead into the next one's key.
 */
export function createConductor(settings = FIXED, rng = Math.random) {
  const cycles = Object.fromEntries(Object.entries(settings.cycles).map(([k, c]) => [k, makeCycle(c, rng)]));
  const loops = [];

  function decide() {
    const L = loops.length;
    const prev = loops[L - 1];
    const start = prev ? prev.start + prev.len : 0;
    const newSong = !!prev && start >= prev.songEnd;
    const song = prev ? prev.song + (newSong ? 1 : 0) : 0;
    if (prev) {
      for (const [name, c] of Object.entries(settings.cycles)) {
        const every = c.every ?? 1;
        if (!(every > 0)) continue;
        if (c.clock === 'song' ? newSong && song % every === 0 : L % every === 0) cycles[name].next();
      }
    }
    const progression = cycles.progression.value;
    const bpm = cycles.tempo.value;
    // a song ends at the first loop start at least `seconds` in, at this song's tempo
    const songEnd = !prev || newSong
      ? (settings.seconds > 0 ? start + Math.ceil((settings.seconds * bpm * STEPS_PER_BEAT) / 60) : Infinity)
      : prev.songEnd;
    loops.push({
      index: L, start, len: PROGRESSIONS[progression].chords.length * STEPS_PER_CHORD,
      key: cycles.key.value, progression, mode: PROGRESSIONS[progression].mode, bpm, song, newSong, songEnd, chords: null,
    });
  }

  function chordsOf(loop) {
    if (!loop.chords) {
      while (loops.length <= loop.index + 1) decide();
      const next = loops[loop.index + 1];
      const src = PROGRESSIONS[loop.progression].chords;
      loop.chords = src.map((c, i) => transpose(c, i === src.length - 1 ? next.key : loop.key));
    }
    return loop.chords;
  }

  /** The loop step n falls in. */
  function loopAt(n) {
    n = Math.max(0, Math.floor(n));
    if (!loops.length) decide();
    while (loops[loops.length - 1].start + loops[loops.length - 1].len <= n) decide();
    let i = loops.length - 1;
    while (loops[i].start > n) i--;
    return loops[i];
  }

  function chordAt(n) {
    const loop = loopAt(n);
    return chordsOf(loop)[Math.floor((Math.max(0, Math.floor(n)) - loop.start) / STEPS_PER_CHORD)];
  }

  return {
    loopAt,
    chordAt,
    /** The chord after the one sounding at step n. */
    nextChordAt: n => chordAt((Math.floor(Math.max(0, n) / STEPS_PER_CHORD) + 1) * STEPS_PER_CHORD),
    /** e.g. "G minor" */
    keyName: loop => `${spell(loop.key, loop.key)} ${loop.mode}`,
    /** e.g. "Sky" */
    title: loop => PROGRESSIONS[loop.progression].title,
    get settings() { return settings; },
  };
}

/** A repeatable random number generator (mulberry32), for ?seed= and the tests. */
export function seeded(seed) {
  let a = Math.floor(Math.abs(Number(seed) || 1)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "D", "Bb", "F♯", "E♭" (or "F#", which a URL needs as F%23) → pitch class, or null. */
export function keyFromName(s) {
  const m = /^([A-Ga-g])([b♭#♯]?)$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const acc = { b: -1, '♭': -1, '#': 1, '♯': 1 }[m[2]] ?? 0;
  return (LETTERS[m[1].toUpperCase()] + acc + 12) % 12;
}

/**
 * SONG with anything the URL sets. For each cycle (tempo, key, progression):
 *   ?tempo=100              where it starts       ?tempos=80,100,120   the values to cycle
 *   ?tempoStep=3            places per move       ?tempoEvery=2        how many loops/songs per move (0 never)
 *   ?tempoClock=loop|song   what it counts        ?tempoOrder=random   pick at random instead of stepping
 * keys by name (?key=G, ?keys=D,Bb,G, sharps as ♯ or %23: ?key=F%23), progressions by name
 * (?progression=sky, ?progressions=sky,lament).
 * ?clear=<seconds> is how long a song lasts (0: one song forever).
 * Anything that doesn't parse is ignored.
 */
export function readSong(params, base = SONG) {
  const cycles = {};
  const parsers = {
    tempo: v => { const n = Number(v); return n >= 30 && n <= 240 ? n : null; },
    key: keyFromName,
    progression: v => (Object.hasOwn(PROGRESSIONS, v) ? v : null),
  };
  for (const [name, c] of Object.entries(base.cycles)) {
    const parse = parsers[name] ?? (v => v);
    const next = { ...c };
    const list = params.get(`${name}s`);
    if (list != null) {
      const vals = list.split(',').map(v => parse(v.trim())).filter(v => v != null);
      // a list of your own steps one place at a time, in your order (?…Step= still overrides)
      if (vals.length) { next.values = vals; if (!vals.includes(next.start)) next.start = vals[0]; next.step = 1; }
    }
    const start = params.get(name);
    if (start != null) {
      const v = parse(start.trim());
      if (v != null) {
        // a start that isn't in the list joins it, in order if the list is numbers (?tempo=95)
        if (!next.values.includes(v)) next.values = [...next.values, v].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : 0));
        next.start = v;
      }
    }
    const int = k => { const raw = params.get(name + k); const n = Number(raw); return raw?.trim() && Number.isInteger(n) ? n : null; };
    if (int('Step') != null) next.step = int('Step');
    if (int('Every') != null && int('Every') >= 0) next.every = int('Every');
    const clock = params.get(`${name}Clock`);
    if (clock === 'loop' || clock === 'song') next.clock = clock;
    const order = params.get(`${name}Order`);
    if (order === 'step' || order === 'random') next.order = order;
    cycles[name] = next;
  }
  const raw = params.get('clear');
  const sec = Number(raw);
  const seconds = raw?.trim() && Number.isFinite(sec) && sec >= 0 ? sec : base.seconds;
  return { ...base, seconds, cycles };
}

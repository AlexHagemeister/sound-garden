// Harmony: slow progressions, two bars per chord. Each chord has a five-note
// "safe" scale, so any pad anyone taps fits whatever is sounding. Which
// progression plays, and in which key, is song.js's job.
// Pitch classes: C=0 … B=11.

export const STEPS_PER_BEAT = 4;          // 16th-note grid
export const STEPS_PER_BAR = 16;
export const BARS_PER_CHORD = 2;
export const STEPS_PER_CHORD = STEPS_PER_BAR * BARS_PER_CHORD;

// Note names for display. A key spells its notes the way its key signature does: the minor
// keys A, E, B, F♯, C♯ and G♯ with sharps, the rest (D, G, C, F, B♭, E♭) with flats.
export const HOME = 2;   // the progressions are written in D
export const NOTE_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const SHARP_KEYS = new Set([9, 4, 11, 6, 1, 8]);
/** The name of pitch class `pc` in the key whose home note is `key`. */
export const spell = (pc, key) => (SHARP_KEYS.has(key) ? SHARP_NAMES : NOTE_NAMES)[pc];

// A chord: its root, its quality (for the name), its tones (what pads, choir and arp
// may voice) and its safe scale (the five notes taps land on).
const chord = (root, q, tones, scale, key = HOME) => ({ name: spell(root, key) + q, root, q, tones, scale });

// The progressions, all written with D as home. song.js moves them to other keys. Every
// one ends on A7sus4, the chord that leads home to D: when the key changes, that last
// chord is moved to lead into the new key instead, so the change sounds led into.
// To add one: give it a key, a title and a mode (both shown on screen and phones), and chords
// that end on the V7sus4.
const A7SUS4 = chord(9, '7sus4', [9, 2, 4, 7], [9, 0, 2, 4, 7]);
export const PROGRESSIONS = {
  drift: { title: 'Drift', mode: 'minor', chords: [        // wistful, wandering (the original)
    chord(2, 'm9', [2, 5, 9, 0, 4], [2, 4, 5, 9, 0]),
    chord(10, 'maj9', [10, 2, 5, 9, 0], [10, 0, 2, 5, 9]),
    chord(5, 'maj9', [5, 9, 0, 4, 7], [5, 7, 9, 0, 2]),
    chord(0, 'add9', [0, 4, 7, 2, 9], [0, 2, 4, 7, 9]),
    chord(2, 'm9', [2, 5, 9, 0, 4], [2, 4, 5, 9, 0]),
    chord(7, 'm9', [7, 10, 2, 5, 9], [7, 9, 10, 2, 5]),
    chord(10, '6/9', [10, 2, 5, 7, 0], [10, 0, 2, 5, 7]),
    A7SUS4,
  ] },
  sky: { title: 'Sky', mode: 'Lydian', chords: [         // bright, floating
    chord(2, 'maj9', [2, 6, 9, 1, 4], [2, 4, 6, 9, 11]),
    chord(4, '6/9', [4, 8, 11, 1, 6], [4, 6, 8, 11, 1]),
    chord(2, 'maj9', [2, 6, 9, 1, 4], [2, 4, 6, 9, 11]),
    chord(4, '6/9', [4, 8, 11, 1, 6], [4, 6, 8, 11, 1]),
    chord(11, 'm9', [11, 2, 6, 9, 1], [11, 1, 2, 6, 9]),
    chord(9, '7sus4', [9, 2, 4, 7], [9, 11, 2, 4, 7]),   // no C here: Sky has C♯
  ] },
  lament: { title: 'Lament', mode: 'minor', chords: [       // hypnotic, the falling bass
    chord(2, 'm9', [2, 5, 9, 0, 4], [2, 4, 5, 9, 0]),
    chord(0, 'add9', [0, 4, 7, 2, 9], [0, 2, 4, 7, 9]),
    chord(10, 'maj9', [10, 2, 5, 9, 0], [10, 0, 2, 5, 9]),
    A7SUS4,
  ] },
  dorian: { title: 'Dorian', mode: 'Dorian', chords: [      // warm minor, hopeful
    chord(2, 'm9', [2, 5, 9, 0, 4], [2, 4, 5, 9, 0]),
    chord(7, '6/9', [7, 11, 2, 4, 9], [7, 9, 11, 2, 4]),
    chord(2, 'm9', [2, 5, 9, 0, 4], [2, 4, 5, 9, 0]),
    chord(7, '6/9', [7, 11, 2, 4, 9], [7, 9, 11, 2, 4]),
    chord(5, 'maj9', [5, 9, 0, 4, 7], [5, 7, 9, 0, 2]),
    chord(0, 'add9', [0, 4, 7, 2, 9], [0, 2, 4, 7, 9]),
    chord(4, 'm7', [4, 7, 11, 2], [4, 7, 9, 11, 2]),
    A7SUS4,
  ] },
  pendulum: { title: 'Pendulum', mode: 'minor', chords: [     // minimal, rocking
    chord(2, 'm9', [2, 5, 9, 0, 4], [2, 4, 5, 9, 0]),
    chord(7, 'm9', [7, 10, 2, 5, 9], [7, 9, 10, 2, 5]),
    chord(2, 'm9', [2, 5, 9, 0, 4], [2, 4, 5, 9, 0]),
    chord(10, 'maj9', [10, 2, 5, 9, 0], [10, 0, 2, 5, 9]),
    A7SUS4,
  ] },
};

/** A chord moved from D to the key whose home note is `key`, named as that key spells it; cached. */
const moved = new Map();
export function transpose(c, key) {
  const s = (((key - HOME) % 12) + 12) % 12;
  if (!s) return c;
  let byChord = moved.get(c);
  if (!byChord) moved.set(c, byChord = new Map());
  let t = byChord.get(key);
  if (!t) {
    const up = pc => (pc + s) % 12;
    byChord.set(key, t = { ...chord(up(c.root), c.q, c.tones.map(up), c.scale.map(up), key), seven: c.seven?.map(up), minor: up(c.minor) });
  }
  return t;
}

// The seven notes of each mode, home on D. Every chord also knows the seven notes that go with it (`seven`): its mode's, except
// that a note of the chord's own from outside the mode takes the place of its neighbour. `minor` is where those seven are home as a
// minor scale; three semitones up they are home as a major one.
const MODES = { minor: [2, 4, 5, 7, 9, 10, 0], Dorian: [2, 4, 5, 7, 9, 11, 0], Lydian: [2, 4, 6, 8, 9, 11, 1] };
for (const p of Object.values(PROGRESSIONS)) {
  const minor = p.mode === 'Lydian' ? 11 : 2;
  p.chords = p.chords.map(c => {                   // a copy: one chord can be in progressions of different modes
    const mine = [...new Set([...c.tones, ...c.scale])], seven = new Set(MODES[p.mode]);
    for (const pc of mine) {
      if (seven.has(pc)) continue;
      const next = [(pc + 1) % 12, (pc + 11) % 12].find(n => seven.has(n) && !mine.includes(n));
      seven.delete(next);
      seven.add(pc);
    }
    return { ...c, seven: [...seven], minor };
  });
}

// The original fixed loop, still used by anything that doesn't need the song cycle.
export const CHORDS = PROGRESSIONS.drift.chords;

export const chordAt = step => CHORDS[Math.floor(step / STEPS_PER_CHORD) % CHORDS.length];
export const nextChordAt = step => CHORDS[(Math.floor(step / STEPS_PER_CHORD) + 1) % CHORDS.length];

export const mtof = m => 440 * 2 ** ((m - 69) / 12);

/** Every MIDI note from lo to hi (inclusive) whose pitch class is in pcs. */
export function notesIn(pcs, lo, hi) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (pcs.includes(((m % 12) + 12) % 12)) out.push(m);
  return out;
}

/** Grid pad i for a melodic instrument: the i-th note from `base` up, of the safe scale unless told another. */
export function scaleNote(chord, base, i, scale = chord.scale) {
  const list = notesIn(scale, base, base + 48);
  return list[Math.max(0, Math.min(list.length - 1, i))];
}

/** Bass pad i: safe-scale notes starting on the chord root, so pad 0 is always the root. */
export function bassNote(chord, i) {
  const root = 36 + chord.root;                           // C2..B2
  const r = root > 39 ? root - 12 : root;                 // keep it low: E1..D#2, 41 to 78 Hz
  return notesIn(chord.scale, r, r + 36)[i] ?? r;
}

/** A close, lush voicing of the chord's colour tones around `center` (MIDI). */
export function voicing(chord, center, count = 4) {
  const tones = chord.tones.slice(1, 1 + count);          // leave the root to the bass
  while (tones.length < count) tones.push(chord.tones[tones.length % chord.tones.length]);
  return tones.map(pc => center - 6 + ((pc - (center - 6)) % 12 + 12) % 12).sort((a, b) => a - b);
}

/** Chord tones (all of them) between lo and hi, for choir and arp. */
export const chordNotes = (chord, lo, hi) => notesIn(chord.tones, lo, hi);

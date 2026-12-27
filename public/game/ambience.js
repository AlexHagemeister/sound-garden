// What the garden plays by itself. Each song has a tune of its own: a short phrase, made once and then kept, so
// that it is heard as a tune. It is said, said again over the next chord, answered lower down by another voice,
// and then there is a rest. The notes are places on the chord's five-note scale, so the same phrase bends to fit
// every chord. When people play, it leaves the tune to them and only marks the chords.
import { STEPS_PER_CHORD, STEPS_PER_BAR, scaleNote, bassNote, notesIn, chordNotes } from './music.js';

// Where a phrase's notes fall, in sixteenths from the start of a chord (32 to a chord), and how it moves, in places on
// the scale from where it starts. All of them end by the middle of the second bar, to leave air before the next.
const RHYTHMS = [[0, 6, 8, 14, 16], [0, 4, 6, 12, 20], [4, 8, 14, 16, 22], [0, 6, 12, 16, 20], [0, 8, 14, 16, 22]];
const SHAPES = [[0, 1, 2, 4, 3], [4, 3, 2, 0, 1], [0, 2, 1, 3, 2], [2, 4, 3, 1, 0], [0, 2, 4, 3, 1], [3, 2, 4, 2, 1]];
const LOUD = [0.62, 0.68, 0.76, 0.7, 0.6];         // it leans into its middle, like a breath
// A soft hand percussion under it, one pattern a song: where the shaker leans, and where a low drum and a wooden click fall,
// in sixteenths over the chord's two bars. No kick: that would pump the pads, and is for people to bring.
const GROOVES = [
  { lean: [4, 12], drum: [0, 10, 16, 26], click: [12, 28] },
  { lean: [6, 14], drum: [0, 6, 16, 22], click: [12, 27] },
  { lean: [2, 10], drum: [0, 16, 24, 30], click: [6, 14, 22] },
  { lean: [4, 14], drum: [0, 14, 16], click: [8, 24, 30] },
];
const BASS = [[0], [0, 22], [0, 12], [0, 28]];     // and where a bass note falls
const pick = (list, r) => list[Math.floor(r * list.length)];

// What happens over each chord of a loop, four at a time: the phrase, the phrase again with a new ending, the answer, a rest.
const FORM = ['say', 'again', 'answer', 'rest'];

/** notesAt(...) says what sounds at grid step n: [{ inst, m, vel, pan, x, tune }], or for the percussion { inst: 'drums', drum, vel, pan, show }; tune: part of the phrase, not of the chord under it. */
export function createAmbience(rng = Math.random) {
  let tune = null;                                 // this song's: { song, rhythm, shape, from }, where `from` is the scale place it starts at
  let playing = false;                             // is the phrase over this chord being played? decided as the chord starts

  const compose = song => ({ song, rhythm: pick(RHYTHMS, rng()), shape: pick(SHAPES, rng()), from: 2 + Math.floor(rng() * 3), groove: pick(GROOVES, rng()), bass: pick(BASS, rng()) });

  /** The scale place nearest `i` whose note is the chord's root or fifth: somewhere a phrase can come to rest. */
  function home(chord, base, i) {
    const rests = [chord.root, (chord.root + 7) % 12];
    for (const d of [0, -1, 1, -2, 2]) if (rests.includes(scaleNote(chord, base, i + d) % 12)) return i + d;
    return i;
  }

  function phrase(part, s, chord, lead) {
    if (part === 'rest') return [];
    // the bells and the pluck take turns, a loop each, to lead; the other one answers
    const answer = part === 'answer', inst = lead !== answer ? 'bells' : 'pluck', base = inst === 'bells' ? 64 : 55;
    let k = tune.rhythm.indexOf(s);
    if (answer) {                                  // the phrase's last three notes, a bar late
      k = tune.rhythm.slice(2).map(r => r - tune.rhythm[2] + 8).indexOf(s);
      if (k >= 0) k += 2;
    }
    if (k < 0) return [];
    const last = k === tune.shape.length - 1;
    let i = tune.from + tune.shape[k] + (part === 'again' && k === 3 ? 1 : 0) - (answer ? 1 : 0);
    if (last && part !== 'say') i = home(chord, base, i);   // the first time it is left open, like a question
    // a phrase crosses the meadow as it goes, and its answer comes from the other side
    const across = (k - 2) * 0.09, x = (answer ? 0.7 : 0.3) + (answer ? -across : across);
    return [{ inst, m: scaleNote(chord, base, i), vel: LOUD[k] * (answer ? 0.85 : 1), pan: (x - 0.5) * 1.2, x, tune: true }];
  }

  // It gathers over the four chords: the shaker alone, then the drum, then the click, and with the tune at rest a run on the arp.
  function groove(c, s, chord) {
    const part = c % 4, { lean, drum, click } = tune.groove, out = [];
    if (s % 2 === 0) out.push({ inst: 'drums', drum: 'shaker', vel: lean.includes(s % STEPS_PER_BAR) ? 0.42 : 0.2, pan: 0.3 });
    if (part >= 1 && drum.includes(s)) out.push({ inst: 'drums', drum: 'lowtom', vel: s === 0 ? 0.42 : 0.28, pan: 0.2, show: s === 0 });
    if (part >= 2 && click.includes(s)) out.push({ inst: 'drums', drum: 'rim', vel: 0.24, pan: -0.35 });
    if (part >= 1 && tune.bass.includes(s)) out.push({ inst: 'bass', m: bassNote(chord, 0), vel: s ? 0.4 : 0.5, pan: 0, x: 0.5, beats: s ? 1 : 2.5 });
    if (part === 3 && s >= 8 && s < 24 && s % 2 === 0) {
      const run = chordNotes(chord, 60, 84), k = (s - 8) / 2;
      out.push({ inst: 'arp', m: run[Math.min(k, run.length - 1)], vel: 0.35 + 0.25 * Math.sin((k / 7) * Math.PI), pan: -0.4 + k * 0.11, x: 0.3 + k * 0.05 });
    }
    return out;
  }

  /**
   * n: the grid step; loop, chord: the song's (song.js); quiet: nobody is playing.
   */
  function notesAt(n, loop, chord, quiet) {
    if (tune?.song !== loop.song) tune = compose(loop.song);
    const at = n - loop.start, s = at % STEPS_PER_CHORD, c = Math.floor(at / STEPS_PER_CHORD), chords = loop.len / STEPS_PER_CHORD;
    if (s === 0) playing = quiet;                  // never breaks in halfway through a phrase, nor stops there
    const out = [];
    // the chord, touched from the bottom: root, fifth, and one more. With people playing, only its root, and not every time
    if (quiet || c % 2 === 0) {
      const low = notesIn([chord.root], 43, 54)[0];
      const roll = playing && FORM[c % 4] === 'answer' ? [low, low + 7]   // the pluck may be answering: leave it room
        : quiet ? [low, low + 7, chordNotes(chord, low + 12, low + 19)[1]] : [low];
      const k = s / 4;
      if (Number.isInteger(k) && roll[k] != null && chord.scale.includes(roll[k] % 12)) out.push({ inst: 'pluck', m: roll[k], vel: [0.55, 0.4, 0.36][k], pan: -0.2 + k * 0.2, x: 0.42 + k * 0.08 });
    }
    if (quiet) out.push(...groove(c, s, chord));    // gone the moment someone plays
    if (playing) out.push(...phrase(FORM[c % 4], s, chord, loop.index % 2 === 0));
    // the choir breathes in where the loop begins, and halfway through it
    if (s === 0 && n > 0 && (c === 0 || (quiet && c === chords / 2))) {
      const tones = chordNotes(chord, 65, 76), m = tones[Math.floor(tones.length / 2)];
      out.push({ inst: 'choir', m, under: chordNotes(chord, m - 9, m - 3).pop() ?? m - 12, vel: quiet ? 0.5 : 0.35, pan: c === 0 ? -0.25 : 0.25, x: c === 0 ? 0.35 : 0.65 });
    }
    return out;
  }

  return { notesAt };
}

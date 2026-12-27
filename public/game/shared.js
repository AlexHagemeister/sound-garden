// Shared by the projector piece and the phone controller: the instruments and
// the messages between them.
//
// phone → piece (vnc.send):
//   { k: 'inst', i }                       picked an instrument
//   { k: 'n', i, p }                       tapped grid pad p of instrument i
//   { k: 'n', i: 'bass', p, h: 1, sc }     the same, held: it sounds until 'up'. sc: 1 when its pads are laid out like the bells', not from the chord's root
//   { k: 'on'|'up', i: 'bass', p }         that finger is still there (every 0.7 s) / has left
//   { k: 'back', i: 'bass', p, sc }        the newest finger has left, but an earlier one is still on pad p: slide back to it
//   { k: 'xy', i, ph: 's'|'m'|'e', x, y }  XY surface: start / move / end, x and y in 0..1 (y up = 1). On the lead, v: the id of the sound chosen; f: 1 for the whole scale.
//                                          Every message says them, so a note that starts again (a gap in the Wi-Fi, a reloaded screen) or a switch flipped mid-note is right
//   { k: 'seq', i: 'drums', s, d, on }     drum sequencer: drum d (index into the drums' labels) on/off at step s (0..15)
//   { k: 'seq', i: 'drums', clear: 1 }     clear my pattern;  { k: 'seq', i: 'drums' } just ask for it
// piece → phone (vn.toPhone):
//   { k: 'hi', i }                         your starting instrument
//   { k: 'beat', b, chord, next, prog, bpm, bar, rest, at, live } every beat: beat in bar (0..3), current and next chord names,
//                                          the progression's title, the tempo, the bar number,
//                                          bars until the drum loops come back (0: they're playing),
//                                          when it sounds (epoch ms, this machine), whether the sound is on
//                                          roots: which of the bass's pads, laid out like the bells', are the chord's root, as bits; homes: the same for the lead's zones,
//                                          with the whole scale: minors and majors, its zones that are the key's minor and major
//                                          root, and fits, those among the five that fit the chord
//                                          (screen.html adds st, the same moment on the server's clock)
//   { k: 'pat', p }                        my drum pattern: 16 steps, each a bitmask of the drums' labels

// Tempo, key and chords live in song.js (the knobs) and music.js (the progressions).

// mode 'grid': cols × rows pads, pad 0 bottom-left, rising to the right then up.
// mode 'xy': a held surface; x and y shape the sound while you hold.
export const INSTRUMENTS = [
  { id: 'bells', name: 'Bells', emoji: '🔔', mode: 'grid', cols: 3, rows: 4, plant: 'bellflowers', tip: 'tap or slide' },
  { id: 'pads', name: 'Pads', emoji: '☁️', mode: 'xy', plant: 'vines', tip: 'hold and move' },
  { id: 'drums', name: 'Drums', emoji: '🥁', mode: 'grid', cols: 3, rows: 3, plant: 'puffballs, stars & grass', tip: 'tap or slide',
    labels: ['Kick', 'Snare', 'Clap', 'Hat', 'Open hat', 'Shaker', 'Low tom', 'High tom', 'Rim'] },
  { id: 'pluck', name: 'Pluck', emoji: '🌼', mode: 'grid', cols: 3, rows: 4, plant: 'daisies', tip: 'tap or slide' },
  { id: 'bass', name: 'Bass', emoji: '🍄', mode: 'grid', cols: 2, rows: 4, plant: 'mushrooms', tip: 'tap or hold' },
  { id: 'choir', name: 'Choir', emoji: '🌙', mode: 'xy', plant: 'lantern lilies', tip: 'hold and move' },
  { id: 'arp', name: 'Arp', emoji: '✨', mode: 'xy', plant: 'ferns', tip: 'hold and move' },
  // zones: its surface is cut into this many notes, bottom to top, which the phone draws. Its All notes switch gives them
  // the whole seven-note scale, from the key's minor root, so the major one is two zones up. sounds: what it can sound like, and what
  // left and right do to it.
  { id: 'lead', name: 'Lead', emoji: '🎶', mode: 'xy', zones: 10, plant: 'lantern lilies', tip: 'slide to play a tune',
    sounds: [{ id: 'synth', name: 'Synth', ends: ['soft', 'bright'] }, { id: 'glass', name: 'Glass', ends: ['soft', 'bright'] }, { id: 'fuzz', name: 'Fuzz', ends: ['steady', 'vibrato'] }] },
];

export const INST = Object.fromEntries(INSTRUMENTS.map(i => [i.id, i]));
export const padCount = inst => (inst.mode === 'grid' ? inst.cols * inst.rows : 0);

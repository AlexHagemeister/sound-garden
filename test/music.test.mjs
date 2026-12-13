// The harmony's promise: whatever anyone taps fits whatever is sounding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHORDS, STEPS_PER_CHORD, chordAt, nextChordAt, notesIn, scaleNote, bassNote, voicing, chordNotes, mtof } from '../public/game/music.js';

const pc = m => ((m % 12) + 12) % 12;

// Note: a chord's tones can include a colour note its tap scale leaves out (Fmaj9's E),
// on purpose: held pads may voice it, taps stay on the five safest notes.

test('melodic pads on every chord land in the safe scale', () => {
  for (const c of CHORDS) {
    for (const base of [50, 55, 60, 64]) {
      for (let i = 0; i < 12; i++) assert.ok(c.scale.includes(pc(scaleNote(c, base, i))), `${c.name} base ${base} pad ${i}`);
    }
  }
});

test('melodic pads rise with the pad number', () => {
  for (const c of CHORDS) {
    const notes = Array.from({ length: 12 }, (_, i) => scaleNote(c, 64, i));
    for (let i = 1; i < notes.length; i++) assert.ok(notes[i] > notes[i - 1], `${c.name}: pad ${i} not above pad ${i - 1}`);
  }
});

test('bass pad 0 is the chord root, low, and every bass pad is in the scale', () => {
  for (const c of CHORDS) {
    const root = bassNote(c, 0);
    assert.equal(pc(root), c.root, c.name);
    assert.ok(root >= 32 && root <= 43, `${c.name}: root ${root} out of the low range`);
    for (let i = 0; i < 8; i++) assert.ok(c.scale.includes(pc(bassNote(c, i))), `${c.name} bass pad ${i}`);
  }
});

test('voicings and chord notes use only chord tones', () => {
  for (const c of CHORDS) {
    for (const center of [50, 60, 74]) {
      const v = voicing(c, center, 4);
      assert.equal(v.length, 4);
      for (const m of v) assert.ok(c.tones.includes(pc(m)), `${c.name} voicing ${m}`);
      assert.deepEqual(v, [...v].sort((a, b) => a - b));
    }
    for (const m of chordNotes(c, 48, 84)) assert.ok(c.tones.includes(pc(m)));
  }
});

test('the progression steps one chord per two bars and wraps', () => {
  assert.equal(chordAt(0), CHORDS[0]);
  assert.equal(chordAt(STEPS_PER_CHORD - 1), CHORDS[0]);
  assert.equal(chordAt(STEPS_PER_CHORD), CHORDS[1]);
  assert.equal(chordAt(STEPS_PER_CHORD * CHORDS.length), CHORDS[0]);
  assert.equal(nextChordAt(STEPS_PER_CHORD * (CHORDS.length - 1)), CHORDS[0]);
});

test('notesIn and mtof', () => {
  assert.deepEqual(notesIn([0], 48, 72), [48, 60, 72]);
  assert.equal(mtof(69), 440);
  assert.ok(Math.abs(mtof(57) - 220) < 1e-9);
});

// What the garden plays by itself: a tune, not chance notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAmbience } from '../public/game/ambience.js';
import { createConductor, readSong, seeded } from '../public/game/song.js';
import { STEPS_PER_CHORD } from '../public/game/music.js';

/** Play `chords` chords; quiet(n) says whether nobody is playing at step n. One list of notes for each chord. */
function play({ seed = 1, chords = 40, quiet = () => true, query = 'clear=20' } = {}) {
  const song = createConductor(readSong(new URLSearchParams(query)), seeded(seed)), ambience = createAmbience(seeded(seed));
  const out = [];
  for (let n = 0; n < chords * STEPS_PER_CHORD; n++) {
    const loop = song.loopAt(n), chord = song.chordAt(n), s = n % STEPS_PER_CHORD;
    if (s === 0) out.push({ song: loop.song, place: (n - loop.start) / STEPS_PER_CHORD, notes: [] });
    for (const e of ambience.notesAt(n, loop, chord, quiet(n))) out.at(-1).notes.push({ ...e, s, chord });
  }
  return out;
}
const tune = c => c.notes.filter(e => e.tune);

test('every note the garden plays fits the chord sounding, in every song', () => {
  let count = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const c of play({ seed, chords: 120, query: 'clear=5' })) {
      for (const e of c.notes) {
        if (e.inst === 'drums') continue;
        for (const m of e.inst === 'choir' ? [e.m, e.under] : [e.m]) assert.ok([...e.chord.scale, ...e.chord.tones].includes(m % 12), `${e.inst} ${m} over ${e.chord.name}`);
        count++;
      }
    }
  }
  assert.ok(count > 2000);
});

test('a song has one tune: said, said again in the same rhythm, answered, then left to rest', () => {
  for (const seed of [1, 2, 3, 4]) {
    const all = play({ seed }), rhythm = c => tune(c).map(e => e.s).join();
    const said = new Map();
    for (const c of all) {
      const place = c.place % 4;
      if (place === 3) assert.equal(tune(c).length, 0, 'a rest');
      else assert.ok(tune(c).length >= 3);
      if (place > 1) continue;
      if (!said.has(c.song)) said.set(c.song, rhythm(c));
      assert.equal(rhythm(c), said.get(c.song), 'the same phrase all song');
    }
    assert.ok(new Set(said.values()).size > 1, 'and another in another song');
  }
});

test('while people play it leaves the tune to them, and comes back at the start of a phrase, not inside one', () => {
  const from = 5 * STEPS_PER_CHORD + 7, to = 12 * STEPS_PER_CHORD + 5;
  const all = play({ quiet: n => n < from || n >= to, query: 'clear=0', chords: 20 });
  assert.ok(tune(all[5]).length === 5, 'the phrase under way is finished');
  for (let c = 6; c <= 12; c++) {
    assert.equal(tune(all[c]).length, 0, `chord ${c}`);
    assert.ok(all[c].notes.filter(e => e.inst === 'pluck').length <= (c === 12 ? 3 : 1), 'only the root');
  }
  assert.ok(tune(all[13]).length === 5);
});

test('a song keeps one groove, which gathers over four chords, and stops the moment someone plays', () => {
  const drums = c => c.notes.filter(e => e.inst === 'drums').map(e => `${e.drum}${e.s}`).join();
  const all = play({ query: 'clear=0', chords: 16 });
  for (let c = 4; c < 16; c++) assert.equal(drums(all[c]), drums(all[c % 4]), `chord ${c}`);
  const under = c => c.notes.filter(e => ['drums', 'bass'].includes(e.inst)).length;
  assert.ok(under(all[0]) < under(all[1]) && under(all[1]) < under(all[2]));
  const from = 2 * STEPS_PER_CHORD + 9;
  const cut = play({ query: 'clear=0', chords: 6, quiet: n => n < from });
  assert.ok(cut[2].notes.some(e => e.inst === 'drums' && e.s < 9));
  assert.ok(!cut[2].notes.some(e => ['drums', 'bass', 'arp'].includes(e.inst) && e.s >= 9));
  for (const c of cut.slice(3)) assert.equal(drums(c), '');
});

test('its percussion is only the small, soft sounds: no kick, snare or toms, which are for people to bring', () => {
  const heard = new Set();
  for (const seed of [1, 2, 3, 4, 5]) for (const c of play({ seed, query: 'clear=5' })) for (const e of c.notes) if (e.inst === 'drums') heard.add(e.drum);
  assert.deepEqual([...heard].sort(), ['rim', 'shaker']);
});

// The song cycle's promises: each new song brings a new key, progression and tempo, all on
// the same beat, and nothing changes inside a song. Every chord stays playable in every key,
// and a key change is led into by its own V chord.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONG, FIXED, createConductor, readSong, readTransition, seeded, keyFromName } from '../public/game/song.js';
import { PROGRESSIONS, STEPS_PER_CHORD, scaleNote, bassNote, voicing, chordNotes } from '../public/game/music.js';

const pc = m => ((m % 12) + 12) % 12;
// the rule before songs changed all at once, still there from the URL: key and progression count loops
const BY_LOOP = 'keyClock=loop&keyEvery=2&progressionClock=loop&progressionEvery=3';
const byLoop = (more = '') => createConductor(readSong(new URLSearchParams(`${BY_LOOP}&${more}`)));
const loops = (song, count) => { const out = []; let n = 0; for (let i = 0; i < count; i++) { const l = song.loopAt(n); out.push(l); n = l.start + l.len; } return out; };

test('key, progression and tempo change together, only when a new song starts', () => {
  const ls = loops(createConductor(SONG), 80);
  assert.ok(ls.filter(l => l.newSong).length >= 5, 'too few songs to tell');
  for (let i = 1; i < ls.length; i++) {
    for (const what of ['key', 'progression', 'bpm']) {
      assert.equal(ls[i][what] !== ls[i - 1][what], ls[i].newSong, `loop ${i} (${ls[i].newSong ? 'a new song' : 'mid-song'}): ${what} ${ls[i - 1][what]} to ${ls[i][what]}`);
    }
  }
});

test('every chord of every progression, in every key, keeps taps and held notes in its scale and tones', () => {
  // walk enough loops to see every progression's chords in all twelve keys
  const seen = new Set();
  for (const name of Object.keys(PROGRESSIONS)) {
    const s = createConductor(readSong(new URLSearchParams(`progressions=${name}&keyStep=1&keyClock=loop&clear=0`)));
    for (const loop of loops(s, 13)) {
      for (let k = 0; k < loop.len / STEPS_PER_CHORD; k++) {
        const c = s.chordAt(loop.start + k * STEPS_PER_CHORD);
        seen.add(`${name}:${c.name}`);
        assert.equal(c.scale.length, 5, `${c.name}: a safe scale of five`);
        assert.ok(c.scale.includes(c.root) && c.tones.includes(c.root), `${c.name}: root in its scale and tones`);
        for (const base of [50, 55, 60, 64]) for (let i = 0; i < 12; i++) assert.ok(c.scale.includes(pc(scaleNote(c, base, i))), `${c.name} pad ${i}`);
        for (let i = 0; i < 8; i++) assert.ok(c.scale.includes(pc(bassNote(c, i))), `${c.name} bass pad ${i}`);
        const at = s.scaleAt(loop.start + k * STEPS_PER_CHORD).pcs;
        assert.equal(new Set(at).size, 7);
        for (const x of c.scale) assert.ok(at.includes(x), `${c.name}: the key's scale is missing ${x}`);
        const root = bassNote(c, 0);
        assert.ok(root >= 28 && root <= 39, `${c.name}: bass root ${root} stays low in every key`);
        for (const m of voicing(c, 60, 4)) assert.ok(c.tones.includes(pc(m)), `${c.name} voicing`);
        for (const m of chordNotes(c, 48, 84)) assert.ok(c.tones.includes(pc(m)), `${c.name} chord notes`);
      }
    }
  }
  assert.ok(seen.size > 60, `only ${seen.size} chords seen`);
});

test('a key change is led into: each loop ends on the V7sus4 of the key that comes next', () => {
  for (const song of [createConductor({ ...SONG, seconds: 1 }), byLoop('clear=0')]) {   // songs of one loop, then a change inside a song
    const ls = loops(song, 40);
    let changes = 0;
    for (let i = 0; i < ls.length - 1; i++) {
      const last = song.chordAt(ls[i].start + ls[i].len - 1);
      assert.equal(last.q, '7sus4', `loop ${i} ends on ${last.name}`);
      assert.equal(last.root, (ls[i + 1].key + 7) % 12, `loop ${i}: ${last.name} doesn't lead into the next key`);
      if (ls[i].key !== ls[i + 1].key) changes++;
    }
    assert.ok(changes > 10, `only ${changes} key changes`);
  }
});

test('keys walk down the circle of fifths, one step every song, through all twelve', () => {
  const keys = loops(createConductor({ ...SONG, seconds: 1 }), 12).map(l => l.key);
  assert.deepEqual(keys.slice(0, 4), [2, 7, 0, 5], 'D, G, C, F');
  assert.equal(new Set(keys).size, 12);
});

test('progressions take turns, one every song, in order', () => {
  const names = loops(createConductor({ ...SONG, seconds: 1 }), 11).map(l => l.progression);
  const order = SONG.cycles.progression.values;
  names.forEach((p, i) => assert.equal(p, order[i % order.length], `song ${i}`));
});

test('the URL can still count loops: a new key every two, a new progression every three', () => {
  const ls = loops(byLoop('clear=0'), 16);
  const order = SONG.cycles.progression.values;
  assert.deepEqual(ls.slice(0, 8).map(l => l.key), [2, 2, 7, 7, 0, 0, 5, 5], 'D, G, C, F');
  ls.forEach((l, i) => assert.equal(l.progression, order[Math.floor(i / 3) % order.length], `loop ${i}`));
});

test('a song ends where a loop does, at least the song length in, and steps the tempo', () => {
  const song = createConductor(SONG);
  const ls = loops(song, 80);
  const songs = ls.filter(l => l.newSong);
  assert.ok(songs.length >= 4, `only ${songs.length} songs in 80 loops`);
  assert.deepEqual([ls[0].bpm, ...songs.slice(0, 5).map(l => l.bpm)], [90, 110, 130, 80, 100, 120], '+2 places, wrapping');
  for (let i = 1; i < ls.length; i++) {
    if (ls[i].bpm !== ls[i - 1].bpm) assert.ok(ls[i].newSong, `loop ${i}: tempo changed mid-song`);
  }
  // each song lasts at least SONG.seconds, and less than one more loop
  let prev = ls[0];
  for (const s of songs) {
    const steps = s.start - prev.start;
    const seconds = (steps * 60) / (prev.bpm * 4);
    const longest = (Math.max(...Object.values(PROGRESSIONS).map(p => p.chords.length)) * STEPS_PER_CHORD * 60) / (prev.bpm * 4);
    assert.ok(seconds >= SONG.seconds && seconds < SONG.seconds + longest, `song ${s.song} lasted ${seconds} s`);
    prev = s;
  }
});

test('the fixed groove never changes, and pinned cycles hold', () => {
  const fixed = loops(createConductor(FIXED), 30);
  for (const l of fixed) assert.deepEqual([l.key, l.progression, l.bpm, l.song], [2, 'drift', 90, 0]);
  const pinned = loops(createConductor(readSong(new URLSearchParams('progressions=sky&keyEvery=0&tempos=120&clear=30'))), 30);
  for (const l of pinned) assert.deepEqual([l.key, l.progression, l.bpm], [2, 'sky', 120]);
  assert.ok(pinned.some(l => l.newSong), 'songs still turn over');
});

test('random order is repeatable with a seed and never picks the same twice running', () => {
  const s = new URLSearchParams('progressionOrder=random&progressionClock=loop&keyOrder=random&keyClock=loop&clear=0');
  const a = loops(createConductor(readSong(s), seeded(7)), 40);
  const b = loops(createConductor(readSong(s), seeded(7)), 40);
  assert.deepEqual(a.map(l => [l.key, l.progression]), b.map(l => [l.key, l.progression]));
  for (let i = 1; i < a.length; i++) {
    assert.notEqual(a[i].key, a[i - 1].key);
    assert.notEqual(a[i].progression, a[i - 1].progression);
  }
});

test('URL settings: lists, starts, steps, clocks, and junk ignored', () => {
  const s = readSong(new URLSearchParams('tempos=80,140&tempo=140&keys=D,Bb,F%23&key=Bb&progression=lament&progressionClock=loop&tempoEvery=2&clear=60'));
  assert.deepEqual(s.cycles.tempo.values, [80, 140]);
  assert.equal(s.cycles.tempo.start, 140);
  assert.equal(s.cycles.tempo.every, 2);
  assert.deepEqual(s.cycles.key.values, [2, 10, 6]);
  assert.equal(s.cycles.key.start, 10);
  assert.equal(s.cycles.key.step, 1, 'your own list steps one at a time');
  assert.equal(s.cycles.progression.start, 'lament');
  assert.equal(s.cycles.progression.clock, 'loop');
  assert.equal(s.seconds, 60);
  const junk = readSong(new URLSearchParams('tempos=fast&tempo=9999&key=H&progression=polka&keyStep=x&keyEvery=-1&tempoClock=moon&clear=soon'));
  assert.deepEqual(junk, SONG);
  assert.equal(keyFromName('E♭'), 3);
  assert.equal(keyFromName('c#'), 1);
  assert.equal(keyFromName('X'), null);
});

test('keys are spelled the way their key signatures spell them', () => {
  const song = createConductor(readSong(new URLSearchParams('keyClock=loop&progressionEvery=0&clear=0')));
  const ls = loops(song, 12);
  assert.deepEqual(ls.map(l => song.keyName(l)), [
    'D minor', 'G minor', 'C minor', 'F minor', 'B♭ minor', 'E♭ minor',
    'G♯ minor', 'C♯ minor', 'F♯ minor', 'B minor', 'E minor', 'A minor',
  ]);
  // the chord leading into F♯ minor is C♯7sus4, and F♯ minor's chords use sharps
  const intoFsharp = ls[7];
  assert.equal(song.chordAt(intoFsharp.start + intoFsharp.len - 1).name, 'C♯7sus4');
  assert.equal(song.chordAt(ls[8].start + STEPS_PER_CHORD).name, 'Dmaj9');   // Drift's VI in F♯ minor
  assert.equal(song.chordAt(ls[6].start + STEPS_PER_CHORD).name, 'Emaj9');   // and in G♯ minor
});

test('a start tempo that is not in the list joins it in order', () => {
  const s = readSong(new URLSearchParams('tempo=95'));
  assert.deepEqual(s.cycles.tempo.values, [80, 90, 95, 100, 110, 120, 130, 140]);
  const song = createConductor({ ...s, seconds: 1 });
  assert.deepEqual(loops(song, 3).map(l => l.bpm), [95, 110, 130]);
});

test('the transition can be set from the URL, and nonsense is ignored', () => {
  const read = q => readTransition(new URLSearchParams(q)).bars;
  assert.ok(read('') > 0, 'on by default');
  assert.equal(read('transition=none'), 0);
  assert.equal(read('breath=0'), 0);
  assert.equal(read('breath=2'), 2);
  for (const q of ['breath=', 'breath=x', 'breath=-1', 'breath=1.5', 'breath=99', 'transition=kazoo']) assert.equal(read(q), read(''), q);
  const all = q => readTransition(new URLSearchParams(q));
  assert.equal(all('rise=2').rise, 2);
  assert.equal(all('rise=0').rise, 0);
  assert.equal(all('riseLevel=1.5').riseLevel, 1.5);
  assert.equal(all('transition=none').rise, 0, 'none means no noise either');
  for (const q of ['rise=x', 'rise=9', 'rise=-1', 'riseLevel=3', 'riseLevel=', 'riseLevel=loud']) assert.deepEqual(all(q), all(''), q);
});

// The band: taps are quantised kindly and stay in key; the groove keeps time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBand } from '../public/game/band.js';
import { INST } from '../public/game/shared.js';
import { FIXED, CHANGES, createConductor, readSong } from '../public/game/song.js';
import { STEPS_PER_CHORD, STEPS_PER_BEAT, CHORDS, chordAt, scaleNote, PROGRESSIONS } from '../public/game/music.js';

const S = 60 / FIXED.cycles.tempo.start / STEPS_PER_BEAT;   // one sixteenth at the fixed groove's tempo, seconds
const pc = m => ((m % 12) + 12) % 12;

// A fake audio engine that records every call. Voices record their own calls too.
function fakeEngine() {
  const calls = [];
  const voice = kind => (notes, at) => {
    const v = { kind, notes, at, setNotes(n, t) { calls.push({ fn: `${kind}.setNotes`, m: n, at: t }); }, setBright() {}, setVowel() {}, release() {} };
    calls.push({ fn: kind, m: notes, at });
    return v;
  };
  const engine = {
    ac: { currentTime: 0 },
    strips: { bed: {} },
    padVoice: voice('padVoice'),
    richPad: voice('richPad'),
    choirVoice: (m, h, at) => { calls.push({ fn: 'choirVoice', m: [m, h], at }); return { setNotes(n, t) { calls.push({ fn: 'choirVoice.setNotes', m: n, at: t }); }, setVowel() {}, release() {} }; },
  };
  for (const fn of ['bell', 'pluck', 'bass', 'lead', 'drone', 'drum']) engine[fn] = (m, at, o) => calls.push({ fn, m, at, kit: o?.kit });
  engine.bass = (m, at, o) => {
    const c = { fn: 'bass', m, at, len: o.len, end: null };
    calls.push(c);
    return { release: t => { c.end = t; }, setNote: (m, at) => calls.push({ fn: 'bass.setNote', m, at }), stay: at => calls.push({ fn: 'bass.stay', at }) };
  };
  engine.sing = (m, at, o) => {
    const c = { fn: 'sing', m, at, sound: o.sound, tone: o.tone, end: null };
    calls.push(c);
    return { release: t => { c.end = t; }, setNote: (m, at, carried) => calls.push({ fn: 'sing.setNote', m, at, carried }), setTone: x => { c.tone = x; } };
  };
  engine.change = (kind, at, peak, drop) => calls.push({ fn: 'change', m: kind, at, peak, drop });
  engine.sweep = (at, peak, wash, o) => calls.push({ fn: 'sweep', at, peak, wash, level: o.level });
  return { engine, calls };
}

function setup({ start = 0, seed = 42, song, restBars, riseBars, riseLevel, changes, kits } = {}) {
  let now = start;
  const clock = { now: () => now, toAudio: t => t };
  const { engine, calls } = fakeEngine();
  const beats = [];
  // seeded rng so ambient runs are the same every time
  const rng = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const songs = [], seen = [];
  const band = createBand({ onVisual: v => seen.push(v), engine, clock, rng, song, restBars, riseBars, riseLevel, changes, kits, onBeat: b => beats.push(b), onSong: x => songs.push(x) });
  band.start(start);
  band.addPlayer({ id: 'p1', color: '#fff', index: 0 }, 'bells');
  return { band, engine, calls, beats, songs, seen, set: t => { now = t; } };
}

const stepOf = at => Math.round(at / S);

test('a tap sounds on the first sixteenth at least 30 ms ahead', () => {
  for (const offset of [0, 0.001, 0.02, 0.029, 0.031, 0.1, S - 0.001]) {
    const { band, calls, set } = setup();
    const now = 10 * S + offset;
    set(now);
    band.tap('p1', 'bells', 0);
    const { at } = calls.find(c => c.fn === 'bell');
    assert.ok(at >= now + 0.03 - 1e-9, `offset ${offset}: sounded ${at - now}s after the tap, under 30 ms`);
    assert.ok(at < now + 0.03 + S, `offset ${offset}: waited past the next step`);
    assert.ok(Math.abs(at / S - stepOf(at)) < 1e-9, 'not on the grid');
  }
});

test('bass plays sixteenths: a tap lands on the first step at least 30 ms ahead', () => {
  for (const offset of [0, 0.05, 0.12, 0.2, 0.3]) {
    const { band, calls, set } = setup();
    set(11 * S + offset);
    band.tap('p1', 'bass', 0);
    const { at } = calls.find(c => c.fn === 'bass');
    const wait = at - (11 * S + offset);
    assert.ok(Math.abs(at / S - stepOf(at)) < 1e-9, 'not on the grid');
    assert.ok(wait >= 0.03 - 1e-9 && wait < 0.03 + S + 1e-9, `offset ${offset}: waited ${wait} s`);
  }
});

test('a held bass note sounds until the finger lifts, and for about a beat however short the touch', () => {
  const { band, calls, set } = setup();
  const run = (from, to, still) => { for (let t = from; t < to; t += 0.1) { set(t); band.tick(); if (still) band.bassStill('p1', 2); } };
  set(1); band.tick();
  band.tap('p1', 'bass', 2, { hold: true });
  const note = calls.find(c => c.fn === 'bass');
  run(1, 9, true);
  assert.equal(note.end, null, 'still held after 8 s');
  band.bassUp('p1', 5);
  assert.equal(note.end, null, 'another pad lifting is not this one');
  set(9); band.bassUp('p1', 2);
  assert.equal(note.end, 9);
  // a quick touch
  band.tap('p1', 'bass', 0, { hold: true });
  band.bassUp('p1', 0);
  const quick = calls.filter(c => c.fn === 'bass').at(-1);
  assert.ok(quick.end - quick.at > S * 3.5 && quick.end - quick.at < S * 4.1, `lasted ${quick.end - quick.at} s`);
});

test('lifting the newer of two bass pads slides back to the one still held, on the grid, with no new attack', () => {
  const { band, calls, set } = setup();
  const last = fn => calls.filter(c => c.fn === fn).at(-1);
  set(1); band.tick();
  band.tap('p1', 'bass', 0, { hold: true });
  const low = last('bass').m;
  set(1.6); band.tick();
  band.tap('p1', 'bass', 3, { hold: true });
  const top = last('bass'), attacks = calls.filter(c => c.fn === 'bass').length;
  set(2.05); band.tick();
  band.bassBack('p1', 0);
  const back = last('bass.setNote');
  assert.equal(back.m, low);
  assert.ok(back.at >= 2.08 - 1e-9 && back.at < 2.08 + S + 1e-9 && Math.abs(back.at / S - stepOf(back.at)) < 1e-9, `slid back at ${back.at}`);
  set(3); band.tick();
  assert.equal(calls.filter(c => c.fn === 'bass').length, attacks, 'no new attack');
  assert.equal(top.end, null);
  band.bassUp('p1', 0);
  assert.equal(top.end, 3);
});

test('two bass fingers lifted together: the last note ends as itself, with no blip of the other', () => {
  const { band, calls, set } = setup();
  set(1); band.tick();
  band.tap('p1', 'bass', 0, { hold: true });
  set(1.5); band.tick();
  band.tap('p1', 'bass', 3, { hold: true });
  const top = calls.filter(c => c.fn === 'bass').at(-1);
  set(1.6); band.bassBack('p1', 0);
  const back = calls.filter(c => c.fn === 'bass.setNote').at(-1);
  set(1.61); band.bassUp('p1', 0);
  assert.equal(calls.find(c => c.fn === 'bass.stay')?.at, back.at);
  assert.ok(top.end - top.at > S * 3.5, 'and rings for its beat');
});

test('sliding back just before a chord change still lands in the new chord', () => {
  const { band, calls, set } = setup();
  const change = STEPS_PER_CHORD * S;
  set(change - 1); band.tick();
  band.tap('p1', 'bass', 0, { hold: true });
  set(change - 0.8); band.tick();
  band.tap('p1', 'bass', 3, { hold: true });
  set(change - 0.19); band.tick();                 // the new chord is scheduled already
  band.bassBack('p1', 0);
  set(change + 0.1); band.tick();
  const end = calls.filter(c => c.fn === 'bass.setNote').at(-1);
  assert.equal(pc(end.m), chordAt(STEPS_PER_CHORD).root);
  assert.ok(Math.abs(end.at - change) < 1e-9);
});

test('a held bass note is let go when the synth has no room for the next one, or the sound stops', () => {
  const { band, calls, set, engine } = setup();
  set(1); band.tick();
  band.tap('p1', 'bass', 0, { hold: true });
  const first = calls.find(c => c.fn === 'bass');
  engine.bass = () => null;
  set(1.5); band.tick();
  band.tap('p1', 'bass', 3, { hold: true });
  assert.notEqual(first.end, null);
});

test('one phone cannot flood the bass, however many held taps or slides back it sends', () => {
  const { band, calls, set, seen } = setup();
  set(1); band.tick();
  seen.length = 0;
  for (let i = 0; i < 200; i++) { band.tap('p1', 'bass', i % 8, { hold: true }); if (i % 3 === 0) band.bassBack('p1', (i + 1) % 8); }
  assert.ok(calls.filter(c => c.fn === 'bass').length <= 3, 'voices');
  assert.ok(seen.filter(v => v.pid === 'p1').length <= 5, 'plants');
  const furthest = Math.max(...calls.filter(c => c.fn.startsWith('bass')).map(c => c.at));
  assert.ok(furthest < 1 + 0.03 + 3 * S, `a note was put off to ${furthest}`);
});

test('a stall that skips a chord change leaves a held bass note in the new chord', () => {
  const { band, calls, set } = setup();
  const change = STEPS_PER_CHORD * S;
  set(change - 0.5); band.tick();
  band.tap('p1', 'bass', 0, { hold: true });
  set(change + 0.9); band.bassStill('p1', 0); band.tick();
  assert.equal(pc(calls.filter(c => c.fn === 'bass.setNote').at(-1).m), chordAt(STEPS_PER_CHORD).root);
});

test('a stall that skips a chord change leaves a held lead in the new chord', () => {
  const change = STEPS_PER_CHORD * S;
  for (let k = 0; k < INST.lead.zones; k++) {
    const { band, calls, set } = setup();
    set(change - 0.5); band.tick();
    band.xy('p1', 'lead', 's', 0.5, zoneY(k));
    set(change + 0.9); band.tick();
    assert.equal(sung(calls, change + 1.2), scaleNote(chordAt(STEPS_PER_CHORD), 57, k));
  }
});

test('two bass fingers lifted together just before a chord change: the last note still follows the chord', () => {
  const { band, calls, set } = setup();
  const change = STEPS_PER_CHORD * S;
  set(change - 1); band.tick();
  band.tap('p1', 'bass', 0, { hold: true });
  set(change - 0.8); band.tick();
  band.tap('p1', 'bass', 3, { hold: true });
  set(change - 0.19); band.tick();                 // the new chord is scheduled already
  const planned = calls.filter(c => c.fn === 'bass.setNote').at(-1);
  band.bassBack('p1', 0);
  band.bassUp('p1', 0);
  const end = calls.filter(c => c.fn.startsWith('bass.')).at(-1);
  assert.deepEqual([end.fn, end.m], ['bass.setNote', planned.m]);
  assert.ok(Math.abs(end.at - change) < 1e-9);
});

test('a fast swipe across the bass just before a chord change still follows it', () => {
  const { band, calls, set } = setup();
  const change = STEPS_PER_CHORD * S;
  set(change - 0.198); band.tick();                // the new chord is scheduled already, and one step is left before it
  for (let p = 0; p < 6; p++) band.tap('p1', 'bass', p, { hold: true });
  const last = calls.filter(c => c.fn === 'bass.setNote').at(-1);
  assert.ok(Math.abs(last.at - change) < 1e-9, `the last thing it was told is for ${last.at}`);
  assert.ok(chordAt(STEPS_PER_CHORD).scale.includes(pc(last.m)));
});

test('a bass note tapped onto a chord change during a stall is in the new chord', () => {
  const { band, calls, set } = setup();
  const change = STEPS_PER_CHORD * S;
  set(change - 3); band.tick();
  set(change - 0.18);                              // no tick for a while; the tap lands on the change
  band.tap('p1', 'bass', 0, { hold: true });
  set(change - 0.17); band.tick();
  set(change + 0.5); band.bassStill('p1', 0); band.tick();
  const heard = calls.filter(c => c.fn === 'bass' || c.fn === 'bass.setNote').at(-1);
  assert.equal(pc(heard.m), chordAt(STEPS_PER_CHORD).root);
});

test('a held bass note never hangs: it ends if the phone goes quiet, leaves, or picks something else', () => {
  const ways = {
    quiet: ({ band, set }) => { for (let t = 1; t < 5; t += 0.1) { set(t); band.tick(); } },
    leaves: ({ band }) => band.removePlayer('p1'),
    changes: ({ band }) => band.setInstrument('p1', 'bells'),
    ends: ({ band }) => band.stop(),
  };
  for (const [way, go] of Object.entries(ways)) {
    const s = setup();
    s.set(1); s.band.tick();
    s.band.tap('p1', 'bass', 0, { hold: true });
    go(s);
    assert.notEqual(s.calls.find(c => c.fn === 'bass').end, null, way);
  }
});

test('sliding across the bass, however fast, leaves the last pad sounding', () => {
  const { band, calls, set } = setup();
  set(1); band.tick();
  for (let p = 0; p < 6; p++) band.tap('p1', 'bass', p, { hold: true });
  band.bassUp('p1', 4);
  const last = calls.filter(c => c.fn === 'bass').at(-1);
  assert.equal(last.end, null);
  band.bassUp('p1', 5);
  assert.notEqual(last.end, null);
});

test('every bass pad fits the chord, laid out from its root or on a scale whose pads hardly move', () => {
  for (const scale of [true, false]) {
    const { band, calls, set } = setup();
    const got = [];
    for (let k = 0; k < CHORDS.length; k++) {
      const n = k * STEPS_PER_CHORD + 8;
      set(n * S - 0.05); band.tick();
      calls.length = 0;
      const row = [];
      for (let p = 0; p < 8; p++) { band.addPlayer({ id: `q${p}`, color: '#fff', index: p }, 'bass'); band.tap(`q${p}`, 'bass', p, { hold: true, scale }); row.push(calls.filter(c => c.fn === 'bass').at(-1).m); }
      got.push(row);
      for (let i = 1; i < 8; i++) assert.ok(row[i] > row[i - 1], 'pads rise');
      const root = CHORDS[k].root, lit = row.filter((m, i) => band.bassRoots(n) >> i & 1);
      if (scale) assert.ok(lit.length && lit.every(m => pc(m) === root), 'the lit pads are the root');
      else assert.equal(pc(row[0]), root);
      for (const m of row) assert.ok(CHORDS[k].scale.includes(pc(m)), `${m} does not fit`);
    }
    const moves = Math.max(...got.slice(1).flatMap((r, k) => r.map((m, i) => Math.abs(m - got[k][i]))));
    assert.ok(scale ? moves <= 4 : moves >= 5, `a pad moved ${moves} semitones at a chord change`);
  }
});

test('a held bass note stays in key through every song, either way', () => {
  for (const scale of [true, false]) {
    const song = createConductor(readSong(new URLSearchParams('clear=10')), () => 0.5);
    const { band, calls, set } = setup({ song });
    set(1); band.tick();
    band.tap('p1', 'bass', 2, { hold: true, scale });
    let moves = 0;
    for (let t = 1; t < 200; t += 0.1) {
      const seen = calls.length;
      set(t); band.tick(); band.bassStill('p1', 2);
      for (const c of calls.slice(seen).filter(c => c.fn === 'bass.setNote')) {
        const n = Math.round(band.stepAt(c.at)), pcs = song.chordAt(n).scale;
        assert.ok(pcs.includes(pc(c.m)), `${c.m} at ${c.at.toFixed(2)} s is not in the key`);
        moves++;
      }
    }
    assert.ok(moves > 3, `${scale ? 'scale' : 'chord'}: it moved ${moves} times`);
  }
});

test('tapped notes on every chord, every instrument, every pad, are in key', () => {
  for (let k = 0; k < CHORDS.length; k++) {
    for (const [inst, pads] of [['bells', 12], ['pluck', 12], ['bass', 8]]) {
      for (let pad = 0; pad < pads; pad++) {
        const { band, calls, set } = setup();
        set(k * STEPS_PER_CHORD * S + 4 * S);
        band.tap('p1', inst, pad);
        const c = calls.find(x => x.fn === { bells: 'bell', pluck: 'pluck', bass: 'bass' }[inst]);
        const chord = chordAt(stepOf(c.at));
        assert.ok(chord.scale.includes(pc(c.m)), `${chord.name} ${inst} pad ${pad}: ${c.m}`);
        if (inst === 'bass' && pad === 0) assert.equal(pc(c.m), chord.root);
      }
    }
  }
});

test('no machine-gunning: one note per pad per step, three notes per step at most', () => {
  const { band, calls, set } = setup();
  set(20 * S);
  band.tap('p1', 'bells', 3);
  band.tap('p1', 'bells', 3);
  assert.equal(calls.filter(c => c.fn === 'bell').length, 1, 'same pad twice in a step');
  band.tap('p1', 'bells', 4);
  band.tap('p1', 'bells', 5);
  band.tap('p1', 'bells', 6);
  assert.equal(calls.filter(c => c.fn === 'bell').length, 3, 'a fourth note in one step');
});

test('unknown players, instruments and pads are ignored', () => {
  const { band, calls, set } = setup();
  set(5 * S);
  band.tap('nobody', 'bells', 0);
  band.tap('p1', 'kazoo', 0);
  band.tap('p1', 'bells', 99);
  band.tap('p1', 'bells', -1);
  band.tap('p1', 'pads', 0);   // an xy instrument has no pads
  assert.equal(calls.filter(c => ['bell', 'pluck', 'bass'].includes(c.fn)).length, 0);
});

test('a whole progression of ambient music and held instruments stays in key', () => {
  const { band, calls, beats, set } = setup();
  band.addPlayer({ id: 'p2', color: '#fff', index: 1 }, 'pads');
  band.addPlayer({ id: 'p3', color: '#fff', index: 2 }, 'arp');
  band.addPlayer({ id: 'p4', color: '#fff', index: 3 }, 'choir');
  band.addPlayer({ id: 'p7', color: '#fff', index: 6 }, 'lead');
  const total = CHORDS.length * STEPS_PER_CHORD;
  for (let n = 0; n <= total; n++) {
    const t = n * S;
    set(t);
    // keep the held instruments moving so they aren't timed out; re-grab every 64 steps
    for (const [id, inst] of [['p2', 'pads'], ['p3', 'arp'], ['p4', 'choir'], ['p7', 'lead']]) {
      const y = (n % 97) / 97;
      band.xy(id, inst, n % 64 === 63 ? 'e' : n % 64 === 0 ? 's' : 'm', (n % 41) / 41, y);
    }
    band.tick();
  }
  const melodic = calls.filter(c => ['bell', 'pluck', 'bass', 'lead', 'drone'].includes(c.fn));
  assert.ok(melodic.length > 50, `only ${melodic.length} notes played`);
  for (const c of calls) {
    if (c.fn === 'drum') continue;
    const chord = chordAt(stepOf(c.at));
    const notes = Array.isArray(c.m) ? c.m : [c.m];
    const allowed = c.fn === 'padVoice' || c.fn === 'richPad' || c.fn.startsWith('choirVoice') || c.fn.endsWith('setNotes') || c.fn === 'lead' ? chord.tones : chord.scale;
    for (const m of notes) assert.ok(allowed.includes(pc(m)), `${c.fn} ${m} at step ${stepOf(c.at)} not in ${chord.name}`);
  }
  // one beat per quarter, counting 0..3
  assert.equal(beats.length, total / STEPS_PER_BEAT + 1);
  beats.forEach((b, i) => assert.equal(b.beat, i % 4));
});

// The song cycle: tempo, key and progression change as it plays. 20-second songs, so a
// few minutes of play crosses several tempo changes.
test('through key, progression and tempo changes, every note is in key and on the grid', () => {
  const song = createConductor(readSong(new URLSearchParams('clear=20')));
  const { band, calls, beats, songs, set } = setup({ song });
  for (const [id, inst] of [['p2', 'pads'], ['p3', 'arp'], ['p4', 'choir'], ['p7', 'lead'], ['p5', 'drums'], ['p6', 'bass']]) band.addPlayer({ id, color: '#fff', index: 1 }, inst);
  const taps = [];
  const END = 240;
  for (let t = 0, i = 0; t < END; t += 0.025, i++) {
    set(t);
    // a tap now and then, at moments that don't line up with the grid
    if (i % 7 === 0) { const before = calls.length; band.tap('p1', 'bells', i % 12); band.tap('p6', 'bass', i % 8); taps.push({ t, from: before, to: calls.length }); }
    if (i % 11 === 0) band.tap('p5', 'drums', i % 9);
    for (const [id, inst] of [['p2', 'pads'], ['p3', 'arp'], ['p4', 'choir'], ['p7', 'lead']]) {
      band.xy(id, inst, i % 300 === 299 ? 'e' : i % 300 === 0 ? 's' : 'm', (i % 41) / 41, (i % 97) / 97);
    }
    band.tick();
  }
  assert.ok(songs.length >= 5, `only ${songs.length} new songs in ${END} s`);
  assert.ok(new Set(songs.map(x => x.bpm)).size >= 4, 'the tempo moved');

  // the grid as it was when each note played: one stretch per song, from its own tempo
  const segs = [{ at: 0, step: 0, bpm: 90 }, ...songs];
  const stepAt = at => { let g = segs[0]; for (const x of segs) if (x.at <= at + 1e-9) g = x; return g.step + ((at - g.at) * g.bpm * STEPS_PER_BEAT) / 60; };
  const stepOfAt = at => stepAt(at) + 1e-6;
  const onGrid = at => Math.abs(stepAt(at) - Math.round(stepAt(at))) < 1e-6;
  let melodic = 0;
  for (const c of calls) {
    if (c.fn === 'drum') continue;
    const chord = band.chordAt(Math.floor(stepOfAt(c.at)));
    const notes = Array.isArray(c.m) ? c.m : [c.m];
    const allowed = c.fn === 'padVoice' || c.fn === 'richPad' || c.fn.startsWith('choirVoice') || c.fn.endsWith('setNotes') || c.fn === 'lead' ? chord.tones : chord.scale;
    for (const m of notes) assert.ok(allowed.includes(pc(m)), `${c.fn} ${m} at ${c.at.toFixed(3)} s not in ${chord.name}`);
    melodic++;
  }
  assert.ok(melodic > 500, `only ${melodic} notes`);
  // taps: on the grid, at least 30 ms ahead, and no more than one step late
  for (const { t, from, to } of taps) {
    for (const c of calls.slice(from, to)) {
      assert.ok(onGrid(c.at), `tap at ${t.toFixed(3)} s sounded off the grid at ${c.at}`);
      assert.ok(c.at >= t + 0.03 - 1e-9, `tap at ${t.toFixed(3)} s sounded under 30 ms later`);
      const wait = c.at - t;
      assert.ok(wait < 0.03 + 60 / 80 / 4 + 1e-9, `tap at ${t.toFixed(3)} s waited ${wait} s`);
    }
  }
  // beats: one per quarter at the tempo sounding, counting 0..3, never two at once
  beats.forEach((b, i) => assert.equal(b.beat, i % 4, `beat ${i}`));
  for (let i = 1; i < beats.length; i++) {
    const gap = beats[i].at - beats[i - 1].at;
    const bpms = new Set([band.bpm, ...songs.map(x => x.bpm), 90]);
    assert.ok([...bpms].some(b => Math.abs(gap - 60 / b) < 1e-6), `beat ${i}: gap ${gap} s is no tempo's beat`);
  }
  // each new song starts on a beat 1, where a loop starts
  // (songs are announced a loop ahead, so the last may start after the run ends)
  for (const x of songs.filter(x => x.at < END - 1)) assert.ok(beats.some(b => Math.abs(b.at - x.at) < 1e-9 && b.beat === 0), `song at ${x.at} not on a downbeat`);
});

// A song that changes tempo at its first loop end (Drift at 90, 8 chords = 256 steps), then
// at 140. Where that change lands, in seconds.
function tempoChange() {
  const song = createConductor(readSong(new URLSearchParams('tempos=90,140&clear=1&keyEvery=0&progressionEvery=0')));
  const T = 256 * (60 / 90 / STEPS_PER_BEAT);
  return { song, T };
}

test('a tap just after a tempo change lands on the new grid, even if the scheduler ran late', () => {
  const { song, T } = tempoChange();
  const { band, calls, set } = setup({ song });
  for (let t = 0; t < T - 0.4; t += 0.025) { set(t); band.tick(); }   // the last tick comes 0.4 s early …
  set(T + 0.01);                                                    // … and the next is late: a tap first
  band.tap('p1', 'bells', 0);
  const { at } = calls.find(c => c.fn === 'bell' && c.at > T - 0.1);
  const six = 60 / 140 / STEPS_PER_BEAT;
  const steps = (at - T) / six;
  assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `sounded ${steps.toFixed(3)} new-tempo steps after the change, off the grid`);
  assert.ok(at >= T + 0.01 + 0.03 - 1e-9 && at < T + 0.04 + six, 'not the first step 30 ms ahead');
});

test('a new song still starts (and the garden with it) when a stalled tab skips past its start', () => {
  // 45 s songs: the second song starts at the third loop (step 512) and is announced at the second (256)
  const song = createConductor(readSong(new URLSearchParams('tempos=90,140&clear=45&keyEvery=0&progressionEvery=0')));
  const six = 60 / 90 / STEPS_PER_BEAT;
  const { band, songs, set } = setup({ song });
  for (let t = 0; t < 256 * six - 1; t += 0.025) { set(t); band.tick(); }
  set(512 * six + 2); band.tick();   // the tab was hidden over both
  const at = songs.find(x => x.step === 512);
  assert.ok(at, 'no new song');
  assert.equal(at.bpm, 140);
  assert.equal(band.bpm, 140);
});

// ---- the drum sequencer ------------------------------------------------------------------
test('a drum pattern plays on the grid, eighth notes, starting over with every chord', () => {
  const { band, calls, set } = setup();
  band.seqSet('p1', 0, 0, true);     // kick on the first step
  band.seqSet('p1', 3, 3, true);     // hat on the fourth eighth
  band.seqSet('p1', 15, 1, true);    // snare on the last
  for (let t = 0; t < STEPS_PER_CHORD * 3 * S; t += 0.025) { set(t); band.tick(); }
  const hits = calls.filter(c => c.fn === 'drum').map(c => ({ drum: c.m, step: c.at / S }));
  for (const h of hits) assert.ok(Math.abs(h.step - Math.round(h.step)) < 1e-6, `${h.drum} off the grid at ${h.step}`);
  const at = drum => hits.filter(h => h.drum === drum).map(h => Math.round(h.step) % STEPS_PER_CHORD);
  assert.deepEqual([...new Set(at('kick'))], [0]);
  assert.deepEqual([...new Set(at('hat'))], [6]);
  assert.deepEqual([...new Set(at('snare'))], [30]);
  assert.ok(at('kick').length >= 3, 'the loop repeats');
});

test('a pattern follows a tempo change, keeps playing on another instrument, and ends when the player leaves', () => {
  const song = createConductor(readSong(new URLSearchParams('tempos=90,140&clear=1&keyEvery=0&progressionEvery=0')));
  const { band, calls, songs, set } = setup({ song });
  band.seqSet('p1', 0, 0, true);
  band.seqSet('p1', 8, 0, true);
  band.setInstrument('p1', 'pads');   // off to play something else
  const T = 256 * S;                  // where 90 becomes 140
  for (let t = 0; t < T + 6; t += 0.025) { set(t); band.tick(); }
  const six140 = 60 / 140 / STEPS_PER_BEAT;
  const after = calls.filter(c => c.fn === 'drum' && c.at >= T - 1e-9).map(c => (c.at - T) / six140);
  assert.ok(after.length >= 4, 'stopped playing after the tempo change');
  for (const s of after) assert.ok(Math.abs(s - Math.round(s)) < 1e-6 && Math.round(s) % 16 === 0, `kick at ${s} new-tempo steps, not on a bar`);
  assert.ok(songs.length >= 1);
  band.removePlayer('p1');
  const n = calls.filter(c => c.fn === 'drum').length;
  for (let t = T + 6; t < T + 10; t += 0.025) { set(t); band.tick(); }
  assert.equal(calls.filter(c => c.fn === 'drum').length, n, 'a gone player kept drumming');
});

test('the sequencer ignores bad steps and drums, and clears', () => {
  const { band } = setup();
  for (const [s, d] of [[-1, 0], [16, 0], [0, 9], [0, -1], [1.5, 0], [0, NaN]]) band.seqSet('p1', s, d, true);
  band.seqSet('nobody', 0, 0, true);
  assert.deepEqual(band.pattern('p1'), new Array(16).fill(0));
  band.seqSet('p1', 2, 4, true);
  band.seqSet('p1', 2, 0, true);
  band.seqSet('p1', 2, 4, false);
  assert.equal(band.pattern('p1')[2], 1);
  band.seqClear('p1');
  assert.deepEqual(band.pattern('p1'), new Array(16).fill(0));
});

test('the sequencer keeps the three-notes-a-step cap, and the same drum from two loops sounds once', () => {
  const { band, calls, set } = setup();
  band.addPlayer({ id: 'p2', color: '#fff', index: 1 }, 'drums');
  for (const d of [0, 1, 3, 4, 2]) band.seqSet('p1', 0, d, true);   // five drums on one step
  assert.equal(band.pattern('p1')[0].toString(2).split('1').length - 1, 3, 'a fourth drum on a step was taken');
  band.seqSet('p2', 0, 0, true);                                    // a second kick on the same step
  for (let t = 0; t < STEPS_PER_CHORD * S; t += 0.025) { set(t); band.tick(); }
  const first = calls.filter(c => c.fn === 'drum' && Math.abs(c.at) < 1e-9).map(c => c.m);
  assert.equal(first.filter(m => m === 'kick').length, 1, 'two loops\' kicks stacked on one step');
  assert.ok(first.length <= 3, `${first.length} drums on one step`);
});

test('a looping pattern grows plants even with nothing on the bars\' first steps, and only as its own loop', () => {
  const visuals = [];
  const { engine } = (() => { const calls = []; const e = { ac: { currentTime: 0 }, strips: { bed: {} }, padVoice: () => ({ release() {}, setNotes() {} }), choirVoice: () => ({ release() {}, setNotes() {}, setVowel() {} }) };
    for (const fn of ['bell', 'pluck', 'bass', 'lead', 'drone', 'drum']) e[fn] = () => calls.push(fn); return { engine: e }; })();
  let now = 0;
  const band = createBand({ engine, clock: { now: () => now, toAudio: t => t }, rng: () => 0.99, onVisual: v => visuals.push(v) });
  band.start(0);
  band.addPlayer({ id: 'p1', color: '#fff', index: 0 }, 'bells');
  band.seqSet('p1', 3, 3, true);   // an off-beat hat, nothing on step 0 or 8
  visuals.length = 0;
  for (; now < STEPS_PER_CHORD * 2 * S; now += 0.025) band.tick();
  const loopPlants = visuals.filter(v => v.kind === 'drum' && v.pid === 'p1');
  assert.ok(loopPlants.length >= 2, 'the loop grew nothing');
  assert.ok(loopPlants.every(v => v.loop), 'a loop\'s plants should say they come from the loop');
});

// ---- breath: drum loops rest while a new song settles in ---------------------------------
// The first song is Drift at 90 (256 steps); the next starts at T, at 140.
const RESTS = [1, 2, 4];
const bar140 = 4 * (60 / 140);
const kicks = calls => calls.filter(c => c.fn === 'drum' && c.m === 'kick').map(c => c.at);

for (const restBars of RESTS) {
  test(`at a new song the drum loops rest exactly ${restBars} bar(s), then come back on the beat at the new tempo`, () => {
    const { song, T } = tempoChange();
    const { band, calls, beats, songs, set } = setup({ song, restBars });
    for (let s = 0; s < 16; s += 2) band.seqSet('p1', s, 0, true);   // a kick on every beat
    for (let t = 0; t < T + (restBars + 2) * bar140; t += 0.025) { set(t); band.tick(); }
    const all = kicks(calls);
    const back = T + restBars * bar140;
    assert.ok(all.some(at => Math.abs(at - (T - 60 / 90)) < 1e-6), 'the old song lost its last beat');
    assert.deepEqual(all.filter(at => at > T - 1e-6 && at < back - 1e-6), [], 'a loop played during the rest');
    const after = all.filter(at => at >= back - 1e-6);
    assert.ok(Math.abs(after[0] - back) < 1e-6, `came back at ${after[0]}, not ${back}`);
    assert.ok(Math.abs(after[1] - after[0] - 60 / 140) < 1e-6, 'not at the new tempo');
    // the countdown the phones show: whole bars left, down to 0 on the beat the loops return
    const counts = beats.filter(b => b.at >= T - 1e-6 && b.at <= back + 1e-6).map(b => b.rest);
    assert.deepEqual(counts, [...Array.from({ length: restBars * 4 }, (_, i) => restBars - Math.floor(i / 4)), 0]);
    assert.ok(Math.abs(songs[0].at + songs[0].rest - back) < 1e-6, 'the screen is told a different end');
  });
}

test('after a four-bar rest a loop starts over from its own first step', () => {
  const { song, T } = tempoChange();
  const { band, calls, set } = setup({ song, restBars: 4 });
  band.seqSet('p1', 0, 0, true);
  band.seqSet('p1', 8, 1, true);     // snare opens the second bar
  for (let t = 0; t < T + 6 * bar140; t += 0.025) { set(t); band.tick(); }
  const first = calls.filter(c => c.fn === 'drum' && ['kick', 'snare'].includes(c.m) && c.at >= T - 1e-6)[0];
  assert.equal(first.m, 'kick');
});

test('during the rest live drum taps still sound, and loops can be edited and are kept', () => {
  const { song, T } = tempoChange();
  const { band, calls, set } = setup({ song, restBars: 4 });
  band.seqSet('p1', 0, 0, true);
  for (let t = 0; t < T + bar140; t += 0.025) { set(t); band.tick(); }
  const n = calls.length;
  band.tap('p1', 'drums', 1);
  assert.equal(calls.slice(n).filter(c => c.fn === 'drum' && c.m === 'snare').length, 1, 'a live tap was swallowed');
  band.seqSet('p1', 4, 2, true);
  assert.deepEqual([band.pattern('p1')[0], band.pattern('p1')[4]], [1, 4]);
  for (let t = T + bar140; t < T + 6 * bar140; t += 0.025) { set(t); band.tick(); }
  const clap = calls.find(c => c.fn === 'drum' && c.m === 'clap');
  assert.ok(Math.abs(clap.at - (T + 4.5 * bar140)) < 1e-6, 'the edit is not in the loop that came back');
});

test('loops do not rest at the very first song, or when the key or progression changes inside a song', () => {
  const song = createConductor(readSong(new URLSearchParams('clear=0&keyClock=loop&progressionClock=loop')));
  const { band, calls, beats, set } = setup({ song, restBars: 4 });
  for (let s = 0; s < 16; s += 2) band.seqSet('p1', s, 0, true);
  const END = 100;                   // crosses two loop starts at 90 bpm
  for (let t = 0; t < END; t += 0.025) { set(t); band.tick(); }
  assert.ok(new Set(beats.map(b => b.progression)).size >= 2, 'no progression change in the run');
  const all = kicks(calls);
  assert.equal(all[0], 0);
  for (let i = 1; i < all.length; i++) assert.ok(Math.abs(all[i] - all[i - 1] - 60 / 90) < 1e-6, `a gap at ${all[i]}`);
});

test('a long rest never swallows a short song: the loops always get its last two bars', () => {
  // Lament is 8 bars, and with clear=1 every song is one loop of it
  const song = createConductor(readSong(new URLSearchParams('clear=1&progressions=lament&tempos=140&keyEvery=0')));
  const { band, calls, songs, set } = setup({ song, restBars: 8 });
  for (let s = 0; s < 16; s += 2) band.seqSet('p1', s, 0, true);
  for (let t = 0; t < 24 * bar140; t += 0.025) { set(t); band.tick(); }
  for (const start of [8, 16]) {
    const inSong = kicks(calls).filter(at => at >= start * bar140 - 1e-6 && at < (start + 8) * bar140 - 1e-6);
    assert.equal(inSong.length, 8, `the song at bar ${start} had ${inSong.length} kicks`);
    assert.ok(Math.abs(inSong[0] - (start + 6) * bar140) < 1e-6);
  }
  assert.ok(Math.abs(songs[0].rest - 6 * bar140) < 1e-6, 'the screen is told a different end');
});

test("the garden's own tune stays back while a loop rests: it doesn't fill the gap", () => {
  const inRest = (loop, fn) => {
    const { song, T } = tempoChange();
    const { band, calls, songs, set } = setup({ song, restBars: 8 });
    if (loop) band.seqSet('p1', 0, 0, true);
    for (let t = 0; t < T + 8 * bar140; t += 0.025) { set(t); band.tick(); }
    return calls.filter(c => c.fn === fn && c.at >= T - 1e-6 && c.at < T + songs[0].rest - 1e-6).length;
  };
  assert.ok(inRest(false, 'bell') > 0, 'an empty room has its tune (or this test proves nothing)');
  assert.equal(inRest(true, 'bell'), 0);
  assert.equal(inRest(true, 'drum'), 0);
  assert.equal(inRest(false, 'drum'), 0, 'and its own percussion rests too, with nobody there');
});

// ---- the noise that rises into a new song and washes out over the rest --------------------
test('the noise rises over the old song\'s last bars, peaks on the new one\'s first beat, and is gone when the drums return', () => {
  for (const riseBars of [1, 2, 4, 8]) {
    const { song, T } = tempoChange();
    const { band, calls, songs, set } = setup({ song, restBars: 4, riseBars, riseLevel: 0.5 });
    for (let t = 0; t < T + 6 * bar140; t += 0.025) { set(t); band.tick(); }
    const sweeps = calls.filter(c => c.fn === 'sweep');
    assert.equal(sweeps.length, 1, 'once per song change');
    const [s] = sweeps;
    assert.ok(Math.abs(s.peak - T) < 1e-6 && Math.abs(s.peak - songs[0].at) < 1e-6, `peaked at ${s.peak}, not ${T}`);
    assert.ok(Math.abs(s.at - (T - riseBars * 4 * (60 / 90))) < 1e-6, `rose from ${s.at}`);
    assert.ok(Math.abs(s.wash - 4 * bar140) < 1e-6, `washed out over ${s.wash}`);
    assert.equal(s.level, 0.5);
  }
});

test('no noise inside a song, or when it is turned off', () => {
  const inside = setup({ song: createConductor(readSong(new URLSearchParams('clear=0&keyClock=loop&progressionClock=loop'))), restBars: 4, riseBars: 4 });
  for (let t = 0; t < 100; t += 0.025) { inside.set(t); inside.band.tick(); }
  const { song, T } = tempoChange();
  const off = setup({ song, restBars: 4, riseBars: 0 });
  for (let t = 0; t < T + 2; t += 0.025) { off.set(t); off.band.tick(); }
  assert.equal([...inside.calls, ...off.calls].filter(c => c.fn === 'sweep').length, 0);
});

test('song changes are shuffled: every kind comes round, never the same twice in a row, each peaking on the new song', () => {
  const song = createConductor(readSong(new URLSearchParams('clear=1&progressions=lament&tempos=120,140')));
  const { band, calls, songs, set } = setup({ song, restBars: 4, riseBars: 2, changes: CHANGES });
  for (let t = 0; t < 600; t += 0.05) { set(t); band.tick(); }
  const made = calls.filter(c => c.fn === 'change'), kinds = made.map(c => c.m);
  assert.ok(kinds.length >= 25);
  for (let i = 0; i + 5 <= kinds.length; i += 5) assert.equal(new Set(kinds.slice(i, i + 5)).size, 5, 'each once before any again');
  for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1]);
  assert.ok(new Set([0, 5, 10, 15, 20].map(i => kinds.slice(i, i + 5).join())).size > 1, 'in a new order');
  made.forEach((c, i) => {
    assert.ok(Math.abs(c.peak - songs[i].at) < 1e-6);
    assert.ok(Math.abs(c.drop - songs[i].at - songs[i].rest) < 1e-6, 'what drops, drops with the drums');
    const noise = calls.filter(x => x.fn === 'sweep')[i];
    assert.ok(Math.abs(noise.peak - (c.m === 'lift' ? c.drop : c.peak)) < 1e-6);
  });
});

test('in songs of one loop, a change leaves the last one its release: the drums have been back a bar before the next build', () => {
  for (const progression of ['lament', 'sky', 'pendulum']) for (const restBars of [0, 1, 4, 8]) {
    const song = createConductor(readSong(new URLSearchParams(`clear=1&progressions=${progression}&tempos=120,140`)));
    const { band, calls, songs, set } = setup({ song, restBars, riseBars: 8, changes: CHANGES });
    for (let t = 0; t < 200; t += 0.05) { set(t); band.tick(); }
    const made = calls.filter(c => c.fn === 'change');
    assert.ok(made.length >= 6);
    made.forEach((c, i) => {
      assert.ok(Math.abs(c.peak - songs[i].at) < 1e-6, 'and each still peaks on its song');
      if (i) assert.ok(c.at >= made[i - 1].drop + 4 * 60 / 140 - 1e-6, `${progression}, ${restBars} bars: ${(c.at - made[i - 1].drop).toFixed(2)} s after the last`);
    });
  }
});

test('every song has a drum kit of its own, shuffled, and it changes on the song\'s first beat, for taps too', () => {
  const song = createConductor(readSong(new URLSearchParams('clear=1&progressions=lament&tempos=120,140')));
  const all = ['garden', 'a', 'b', 'c'];
  const { band, calls, songs, set } = setup({ song, restBars: 1, kits: () => all });
  for (let s = 0; s < 16; s += 2) band.seqSet('p1', s, 0, true);
  let taps = 0;
  for (let t = 0; t < 300; t += 0.05) { set(t); band.tick(); if (++taps % 7 === 0) band.tap('p1', 'drums', 3); }
  const starts = [0, ...songs.map(s => s.at)], hits = calls.filter(c => c.fn === 'drum');
  const kits = starts.slice(0, -1).map((from, i) => {
    const here = new Set(hits.filter(h => h.at >= from - 1e-6 && h.at < starts[i + 1] - 1e-6).map(h => h.kit));
    assert.equal(here.size, 1, `song ${i}: ${[...here]}`);
    return [...here][0];
  });
  assert.ok(kits.length >= 12);
  for (let i = 0; i + 4 <= kits.length; i += 4) assert.equal(new Set(kits.slice(i, i + 4)).size, 4, 'each once before any again');
  for (let i = 1; i < kits.length; i++) assert.notEqual(kits[i], kits[i - 1]);
});

test('with no sampled kits the drums are the garden\'s, and kits that load late wait for the next song', () => {
  let there = [];
  const { song, T } = tempoChange();
  const { band, calls, set } = setup({ song, kits: () => there });
  const kits = () => calls.filter(c => c.fn === 'drum' && c.m === 'rim').map(c => c.kit);
  for (let t = 0; t < T + 2; t += 0.05) {
    set(t); band.tick();
    if (t > 20) there = ['a'];
    if (Math.round(t / 0.05) % 100 === 0) band.tap('p1', 'drums', 8);
  }
  assert.deepEqual([...new Set(kits().slice(0, -1))], ['garden']);
  set(T + 2.5); band.tap('p1', 'drums', 8);
  assert.equal(kits().at(-1), 'a');
});

test('kits that are in within a song\'s first bars play in it, and in a song without end whenever they are in', () => {
  for (const [url, from] of [['clear=0', 0.5], ['clear=180', 0.5], ['clear=0', 60]]) {
    const all = ['garden', 'a', 'b'];
    let now = 0;
    const { band, calls, set } = setup({ song: createConductor(readSong(new URLSearchParams(url))), kits: () => (now >= from ? all : []) });
    for (; now < 80; now += 0.05) { set(now); band.tick(); if (Math.round(now * 20) % 10 === 0) band.tap('p1', 'drums', 8); }
    const kits = calls.filter(c => c.fn === 'drum' && c.at > from + 0.5).map(c => c.kit);
    assert.equal(new Set(kits).size, 1);
    assert.ok(all.includes(kits[0]));
    all.shift();                                     // and with no garden among them, as with ?kit=a
    now = 0;
    const held = setup({ song: createConductor(readSong(new URLSearchParams(url))), kits: () => (now >= from ? all : []) });
    for (; now < 80; now += 0.05) { held.set(now); held.band.tick(); if (Math.round(now * 20) % 10 === 0) held.band.tap('p1', 'drums', 8); }
    assert.notEqual(held.calls.filter(c => c.fn === 'drum').at(-1).kit, 'garden', `${url}, in after ${from} s`);
  }
});

test('a song left on the garden\'s drums is not followed by another on them', () => {
  for (let n = 0; n < 30; n++) {
    const { song, T } = tempoChange();
    let now = 0;
    const { band, calls, set } = setup({ song, kits: () => (now > 20 ? ['garden', 'a', 'b'] : []), start: 0, seed: n * 977 + 1 });
    for (; now < T + 1; now += 0.05) { set(now); band.tick(); if (Math.round(now * 20) % 20 === 0) band.tap('p1', 'drums', 8); }
    assert.notEqual(calls.filter(c => c.fn === 'drum').at(-1).kit, 'garden');
  }
});

test('the quiet garden plays the song\'s kit too', () => {
  const { band, calls, set } = setup({ kits: () => ['a'] });
  for (let t = 0; t < 60; t += 0.05) { set(t); band.tick(); }
  const hits = calls.filter(c => c.fn === 'drum');
  assert.ok(hits.length > 10 && hits.every(c => c.kit === 'a'));
});

test('a repeated run makes the same song changes, whenever the kits are in', () => {
  const run = (from, drumming) => {
    const { band, calls, set } = setup({ song: createConductor(readSong(new URLSearchParams('clear=1&progressions=lament&tempos=140'))), riseBars: 4, changes: CHANGES, kits: () => (now >= from ? ['a', 'b', 'c'] : []) });
    let now = 0;
    for (; now < 150; now += 0.05) { set(now); band.tick(); if (drumming && Math.round(now * 20) % 30 === 0) band.tap('p1', 'drums', 0); }
    return calls.filter(c => c.fn === 'change').map(c => c.m).join();
  };
  assert.equal(run(0, true), run(40, true));
});

test('the chimes quicken towards the new song, land on its root, and thin out after it, in key all the way', () => {
  const { song, T } = tempoChange();
  const run = changes => { const s = setup({ song, restBars: 4, riseBars: 8, changes }); s.band.seqSet('p1', 0, 0, true); for (let t = 0; t < T + 6 * bar140; t += 0.025) { s.set(t); s.band.tick(); } return s.calls.filter(c => c.fn === 'bell' && c.at > T - 20); };
  assert.equal(run(['dive']).length, 0, 'only when it is their turn');
  const bells = run(['chimes']), step = c => Math.round(c.at < T - 1e-6 ? 256 + (c.at - T) / (15 / 90) : 256 + (c.at - T) / (15 / 140));
  for (const b of bells) assert.ok(song.chordAt(step(b)).scale.includes(b.m % 12), `${b.m} at step ${step(b)}`);
  const land = bells.findIndex(b => Math.abs(b.at - T) < 1e-6);
  assert.equal(bells[land].m % 12, song.chordAt(256).root);
  const inBar = k => bells.filter(b => Math.floor((step(b) - 256) / 16) === k).length;
  const before = [-4, -3, -2, -1].map(inBar), after = [0, 1, 2, 3].map(inBar);
  before.reduce((a, b) => { assert.ok(b >= a, `${before}`); return b; });
  after.reduce((a, b) => { assert.ok(b <= a, `${after}`); return b; });
  assert.ok(before[3] > 2 * before[0] && inBar(4) === 0 && inBar(-5) === 0);
});

// ---- the lead: one note at a time, sung on zones
const zoneY = k => (k + 0.5) / INST.lead.zones;
/** What the lead sounds at time t: the last thing said for that moment or before it wins, and whatever it replaced is forgotten, as in audio.js. */
function sung(calls, t) {
  let plan = [];
  for (const c of calls) {
    if (c.fn === 'sing') plan = [c];
    else if (c.fn === 'sing.setNote') plan = [...plan.filter(p => p.at < c.at - 0.01), c];
  }
  return plan.filter(p => p.at <= t + 1e-9).at(-1)?.m;
}

test('each zone of the lead is a place on the chord\'s five-note scale, from the bottom up, on the next sixteenth', () => {
  for (let k = 0; k < INST.lead.zones; k++) {
    const { band, calls, set } = setup();
    set(9 * S + 0.01);
    band.xy('p1', 'lead', 's', 0.5, zoneY(k));
    const c = calls.find(c => c.fn === 'sing');
    assert.equal(c.m, scaleNote(chordAt(0), 57, k));
    assert.ok(Math.abs(c.at - 10 * S) < 1e-9);
  }
});

test('a drag at any pace plays every zone it crosses, in order and in time, even when the network delivers it in lumps', () => {
  const z = INST.lead.zones, up = [...Array(z).keys()].map(k => scaleNote(chordAt(0), 57, k));
  for (const [each, lump] of [[0.4, 1], [0.2, 1], [0.1, 1], [0.05, 1], [0.1, 2], [0.06, 3], [0.005, 1]]) {
    const { band, calls, set } = setup();
    let end = 1;
    set(1); band.tick(); band.xy('p1', 'lead', 's', 0.5, zoneY(0));
    for (let k = 1; k < z; k++) { set(end = 1 + each * Math.ceil(k / lump) * lump); band.xy('p1', 'lead', 'm', 0.5, zoneY(k)); }
    // what is sounding, looked at every few milliseconds
    const heard = [], what = `${each} s a zone, ${lump} at a time`;
    for (let t = 1; t < 5; t += 0.004) { const m = sung(calls, t); if (m != null && m !== heard.at(-1)) heard.push(m); }
    assert.deepEqual(heard, up, what);
    const moves = calls.filter(c => c.fn === 'sing.setNote').map(c => c.at / S), fine = each > S ? 1 : 8;
    for (const p of moves) assert.ok(Math.abs(p * fine - Math.round(p * fine)) < 1e-6, `${what}: a note at step ${p}`);
    assert.ok(moves.at(-1) * S - end < 4 * S, `${what}: the last came ${moves.at(-1) * S - end} s after the finger`);
  }
});

test('moving within a zone starts and moves nothing, and a flood of zones cannot fall behind: the last one sounds soon', () => {
  const { band, calls, set } = setup();
  set(1);
  band.xy('p1', 'lead', 's', 0.2, zoneY(2));
  set(1.3);
  band.xy('p1', 'lead', 'm', 0.9, zoneY(2) + 0.02);
  assert.equal(calls.filter(c => c.fn === 'sing.setNote').length, 0);
  assert.equal(calls.find(c => c.fn === 'sing').tone, 0.9);
  for (let i = 0; i < 500; i++) band.xy('p1', 'lead', 'm', 0.9, zoneY(i % 9));
  band.xy('p1', 'lead', 'm', 0.9, zoneY(5));
  assert.equal(calls.filter(c => c.fn === 'sing').length, 1, 'one voice');
  assert.ok(!calls.filter(c => c.fn === 'sing.setNote').at(-1).carried);
  assert.equal(sung(calls, 1.3 + 4.5 * S), scaleNote(chordAt(0), 57, 5));
});

test('a quick swipe that has already lifted still plays its last note', () => {
  const { band, calls, set } = setup();
  set(1); band.xy('p1', 'lead', 's', 0.5, zoneY(0));
  set(1.3); for (const k of [1, 2, 3]) band.xy('p1', 'lead', 'm', 0.5, zoneY(k));
  band.xy('p1', 'lead', 'e', 0, 0);
  assert.ok(calls.find(c => c.fn === 'sing').end >= calls.filter(c => c.fn === 'sing.setNote').at(-1).at + 0.04);
});

test('however a slide falls round a chord change, the lead ends on the zone under the finger, in the new chord', () => {
  // a zone whose note the new chord moves, or this proves nothing
  // at a quick tempo, where a slide often lands on a step before a change that is scheduled already
  const at140 = () => createConductor(readSong(new URLSearchParams('tempo=140&tempoEvery=0&keyEvery=0&clear=0')));
  const song = at140(), chordAt = n => song.chordAt(n), six = 60 / 140 / STEPS_PER_BEAT;
  const C = STEPS_PER_CHORD, k = [...Array(INST.lead.zones).keys()].find(k => scaleNote(chordAt(0), 57, k) !== scaleNote(chordAt(C), 57, k));
  assert.ok(k >= 0);
  for (let before = -0.3; before < 0.3; before += 0.0137) {
    const { band, calls, set } = setup({ song: at140() });
    const T = C * six, moves = [[T + before, k + 1], [T + before + 0.02, k + 2], [T + before + 0.04, k]];
    set(T - 1); band.tick(); band.xy('p1', 'lead', 's', 0.5, zoneY(0));
    for (let t = T - 1; t < T + 1; t += 0.01) {
      set(t); band.tick();
      while (moves[0]?.[0] <= t) band.xy('p1', 'lead', 'm', 0.5, zoneY(moves.shift()[1]));
      if (calls.length > 4000) break;
    }
    assert.equal(sung(calls, T + 0.9), scaleNote(chordAt(C), 57, k), `slid ${before.toFixed(3)} s from the change`);
  }
});

test('one move just before a chord change, whenever it comes, ends in the new chord', () => {
  // at a quick tempo, where a move often lands on a step before a change that is scheduled already
  const at140 = () => createConductor(readSong(new URLSearchParams('tempo=140&tempoEvery=0&keyEvery=0&clear=0')));
  const song = at140(), C = STEPS_PER_CHORD, T = C * (60 / 140 / STEPS_PER_BEAT), note = (n, k) => scaleNote(song.chordAt(n), 57, k);
  const k = [...Array(INST.lead.zones).keys()].find(k => note(0, k) !== note(C, k));
  for (let before = 0.4; before > 0; before -= 0.0137) {
    const { band, calls, set } = setup({ song: at140() });
    set(T - 1); band.xy('p1', 'lead', 's', 0.5, zoneY(k + 1));
    let moved = false;
    for (let t = T - 1; t < T + 0.5; t += 0.01) {
      set(t); band.tick();
      if (!moved && t >= T - before) { moved = true; band.xy('p1', 'lead', 'm', 0.5, zoneY(k)); }
    }
    assert.equal(sung(calls, T + 0.4), note(C, k), `moved ${before.toFixed(3)} s before`);
  }
});

test('a held lead takes another sound or scale at once, and one that starts again mid-hold keeps its own', () => {
  const { band, calls, set } = setup(), sings = () => calls.filter(c => c.fn === 'sing');
  const say = (ph, o) => band.xy('p1', 'lead', ph, 0.5, zoneY(4), o);
  set(1); say('s', { sound: 'fuzz', all: true });
  set(1.5); say('m', { sound: 'fuzz', all: true });
  say('m');
  assert.equal(sings().length, 1, 'the same again is the same note, and so is a move that names no sound');
  set(5); band.tick();                              // the phone went quiet: let go
  assert.ok(sings()[0].end > 0);
  say('m', { sound: 'fuzz', all: true });
  assert.deepEqual([sings()[1].sound, sings()[1].m], ['fuzz', sings()[0].m]);
  set(5.5); say('m', { sound: 'glass', all: true });
  assert.deepEqual([sings()[2].sound, sings()[2].m], ['glass', sings()[1].m]);
  set(6); say('m', { sound: 'glass', all: false });
  assert.equal(sings()[3].m, scaleNote(chordAt(band.step), 57, 4));
  for (const odd of [7, {}, 'kazoo', null]) { set(6.2); say('m', { sound: odd }); set(6.4); say('m', { sound: odd }); }
  assert.equal(sings().length, 5, 'nonsense is the first sound, once');
});

test('a lead held still follows its zone into the next chord', () => {
  const C = STEPS_PER_CHORD;
  for (let k = 0; k < INST.lead.zones; k++) {
    const { band, calls, set } = setup();
    set(C * S - 1); band.xy('p1', 'lead', 's', 0.5, zoneY(k));
    for (let t = C * S - 1; t < C * S + 0.5; t += 0.02) { set(t); band.tick(); }
    assert.ok(calls.filter(c => c.fn === 'sing.setNote').every(c => c.carried), 'the chord moved it, not the finger');
    assert.equal(sung(calls, C * S - 0.02), scaleNote(chordAt(0), 57, k));
    assert.equal(sung(calls, C * S + 0.02), scaleNote(chordAt(C), 57, k));
  }
});

test('the lead stops when the finger lifts, the player leaves, picks something else, goes quiet, or the piece ends; a quick touch still sounds', () => {
  const ways = {
    lift: ({ band }) => band.xy('p1', 'lead', 'e', 0, 0), leave: ({ band }) => band.removePlayer('p1'),
    pick: ({ band }) => band.setInstrument('p1', 'bells'), end: ({ band }) => band.stop(),
    silence: ({ band, set }) => { set(5); band.tick(); },
  };
  for (const [name, go] of Object.entries(ways)) {
    const s = setup();
    s.set(1); s.band.xy('p1', 'lead', 's', 0.5, 0.5);
    s.set(1.02); go(s);
    const c = s.calls.find(c => c.fn === 'sing');
    assert.ok(c.end >= c.at + 0.15 && c.end < 5.1, `${name}: ended ${c.end}, began ${c.at}`);
  }
});

test('the lead has the sound that was chosen, and the first one when asked for nonsense', () => {
  const [first, second] = INST.lead.sounds;
  for (const [asked, got] of [[second.id, second.id], [undefined, first.id], ['constructor', first.id], [7, first.id]]) {
    const { band, calls } = setup();
    band.xy('p1', 'lead', 's', 0.5, 0.5, { sound: asked });
    assert.equal(calls.find(c => c.fn === 'sing').sound, got);
  }
});

test('with all notes the lead has the seven of the scale, from the minor root with the major one two zones up, and says which fit the chord', () => {
  for (const progression of Object.keys(PROGRESSIONS)) {
    const song = createConductor(readSong(new URLSearchParams(`progressions=${progression}`))), n = INST.lead.zones, chord = song.chordAt(0);
    const { band, calls, beats, set } = setup({ song }), got = [];
    for (let k = 0; k < n; k++) { band.xy('p1', 'lead', 's', 0.5, (k + 0.5) / n, { all: true }); got.push(calls.filter(c => c.fn === 'sing').at(-1).m); band.xy('p1', 'lead', 'e', 0, 0); }
    set(0.1); band.tick();
    assert.equal(new Set(got.map(pc)).size, 7);
    for (const p of [...chord.tones, ...chord.scale]) assert.ok(got.map(pc).includes(p), `${progression}: ${p}`);
    // the first three notes of a minor scale, and of a major one from two zones up (Lydian and Dorian differ only further along)
    assert.deepEqual([1, 2, 7].map(k => got[k] - got[0]), [2, 3, 12]);
    assert.deepEqual([3, 4].map(k => got[k] - got[2]), [2, 4]);
    got.forEach((m, k) => {
      assert.equal(!!(beats[0].fits >> k & 1), chord.scale.includes(pc(m)));
      assert.equal(!!(beats[0].minors >> k & 1), k % 7 === 0);
      assert.equal(!!(beats[0].majors >> k & 1), k % 7 === 2);
    });
  }
});

test('with all notes no zone changes its note, or its name, until the next song', () => {
  for (const progression of Object.keys(PROGRESSIONS)) {
    // songs of a few loops, each in a new key: the last chord of each is already on its way there
    const song = createConductor(readSong(new URLSearchParams(`progressions=${progression}&clear=60`))), z = INST.lead.zones;
    const { band, calls, beats, set } = setup({ song }), zones = new Map(), seen = new Map();
    let now = 0;
    for (let i = 0; now < 200; i++) {
      now = i * 0.05; set(now); band.tick();
      const k = i % z, had = calls.length;
      band.xy('p1', 'lead', 's', 0.5, (k + 0.5) / z, { all: true });
      const c = calls.slice(had).find(c => c.fn === 'sing'), on = song.loopAt(Math.floor(band.stepAt(c.at) + 1e-6)).song;
      band.xy('p1', 'lead', 'e', 0, 0);
      const key = `${on}:${k}`;
      assert.equal(c.m, zones.get(key) ?? c.m, `${progression}, song ${on}, zone ${k}`);
      zones.set(key, c.m);
    }
    for (const b of beats) {
      const on = song.loopAt(b.bar * 16 + b.beat * 4).song, said = `${b.minors},${b.majors}`;
      assert.equal(said, seen.get(on) ?? said);
      seen.set(on, said);
    }
    assert.ok(seen.size >= 3, 'through a few key changes');
    assert.ok(new Set([...zones].filter(([k]) => k.endsWith(':0')).map(([, m]) => m)).size > 1, 'and each song has its own');
  }
});

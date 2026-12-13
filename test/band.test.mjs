// The band: taps are quantised kindly and stay in key; the groove keeps time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBand } from '../public/game/band.js';
import { BPM } from '../public/game/shared.js';
import { STEPS_PER_CHORD, STEPS_PER_BEAT, CHORDS, chordAt } from '../public/game/music.js';

const S = 60 / BPM / STEPS_PER_BEAT;   // one sixteenth, seconds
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
    choirVoice: (m, h, at) => { calls.push({ fn: 'choirVoice', m: [m, h], at }); return { setNotes(n, t) { calls.push({ fn: 'choirVoice.setNotes', m: n, at: t }); }, setVowel() {}, release() {} }; },
  };
  for (const fn of ['bell', 'pluck', 'bass', 'lead', 'drone', 'drum']) engine[fn] = (m, at) => calls.push({ fn, m, at });
  return { engine, calls };
}

function setup({ start = 0 } = {}) {
  let now = start;
  const clock = { now: () => now, toAudio: t => t };
  const { engine, calls } = fakeEngine();
  const beats = [];
  // seeded rng so ambient runs are the same every time
  let seed = 42;
  const rng = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const band = createBand({ engine, clock, rng, onBeat: b => beats.push(b) });
  band.start(start);
  band.addPlayer({ id: 'p1', color: '#fff', index: 0 }, 'bells');
  return { band, calls, beats, set: t => { now = t; } };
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

test('bass snaps to eighths', () => {
  for (const offset of [0, 0.05, 0.12, 0.2, 0.3]) {
    const { band, calls, set } = setup();
    set(11 * S + offset);
    band.tap('p1', 'bass', 0);
    const { at } = calls.find(c => c.fn === 'bass');
    assert.equal(stepOf(at) % 2, 0, `offset ${offset}: step ${stepOf(at)} is not an eighth`);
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
  const total = CHORDS.length * STEPS_PER_CHORD;
  for (let n = 0; n <= total; n++) {
    const t = n * S;
    set(t);
    // keep the held instruments moving so they aren't timed out; re-grab every 64 steps
    for (const [id, inst] of [['p2', 'pads'], ['p3', 'arp'], ['p4', 'choir']]) {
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
    const allowed = c.fn === 'padVoice' || c.fn.startsWith('choirVoice') || c.fn.endsWith('setNotes') || c.fn === 'lead' ? chord.tones : chord.scale;
    for (const m of notes) assert.ok(allowed.includes(pc(m)), `${c.fn} ${m} at step ${stepOf(c.at)} not in ${chord.name}`);
  }
  // one beat per quarter, counting 0..3
  assert.equal(beats.length, total / STEPS_PER_BEAT + 1);
  beats.forEach((b, i) => assert.equal(b.beat, i % 4));
});

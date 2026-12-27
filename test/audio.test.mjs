// The synth, on a pretend AudioContext that keeps each parameter's plan, so a test can ask what would be sounding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../public/game/audio.js';
import { mtof } from '../public/game/music.js';

function param(value = 0) {
  const plan = [];
  const add = kind => (v, at, tau) => { plan.push({ kind, v, at, tau }); plan.sort((a, b) => a.at - b.at); };   // a stable sort: at one moment, the last said wins
  return {
    value, plan, setValueAtTime: add('set'), setTargetAtTime: add('target'), linearRampToValueAtTime: add('ramp'), exponentialRampToValueAtTime: add('ramp'),
    cancelScheduledValues(at) { if (!(at >= 0 && at < Infinity)) throw new RangeError(`Time must be a finite non-negative number: ${at}`); for (let i = plan.length - 1; i >= 0; i--) if (plan[i].at >= at) plan.splice(i, 1); },
    /** Where it is heading at time t. */
    goal: t => plan.filter(e => e.at <= t).at(-1)?.v ?? value,
  };
}
function fakeContext() {
  const oscs = [];
  const node = () => {
    const n = { connect: to => to, disconnect() {}, start(t) { n.from = t; }, stop(t) { n.until = t; }, port: null };
    for (const p of ['gain', 'frequency', 'detune', 'Q', 'pan', 'delayTime', 'threshold', 'knee', 'ratio', 'attack', 'release']) n[p] = param();
    return n;
  };
  const ac = { sampleRate: 800, currentTime: 0, destination: node(), createBuffer: (ch, len) => { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { getChannelData: c => d[c] }; } };
  for (const k of ['Gain', 'BiquadFilter', 'StereoPanner', 'DynamicsCompressor', 'WaveShaper', 'Analyser', 'Convolver', 'Delay', 'ChannelMerger', 'BufferSource']) ac[`create${k}`] = node;
  ac.createOscillator = () => { const o = node(); oscs.push(o); return o; };
  return { ac, oscs };
}
const near = (o, midi, t) => Math.abs(o.frequency.goal(t) - mtof(midi)) < 0.01;

test('a bass note takes the place of the same player\'s last one even when there is no room for another sound', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac);
  const from = oscs.length;
  engine.bass(38, 1, { len: null, owner: 'p' });
  const first = oscs.slice(from);
  while (engine.live < 110) engine.bell(70, 1);
  engine.bell(70, 1);
  assert.equal(engine.live, 110, 'the room is full');
  const before = oscs.length;
  assert.ok(engine.bass(45, 2, { len: null, owner: 'p' }), 'the new note sounds');
  assert.ok(first.every(o => o.until > 2 && o.until < 2.2), 'the old one stops');
  assert.equal(engine.bass(45, 2, { len: null, owner: 'someone else' }), null);
  assert.equal(oscs.length, before + 4);
});

test('of two notes a held bass is sent to at the same step, the last said wins, though the clock puts it a hair earlier', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac);
  const from = oscs.length;
  const v = engine.bass(38, 1, { len: null, owner: 'p' }), body = oscs[from + 1];
  v.setNote(45, 3);
  v.setNote(41, 3 - 0.0002);
  assert.ok(near(body, 41, 4), `heading for ${body.frequency.goal(4)} Hz`);
  assert.ok(near(body, 38, 2.9) || body.frequency.goal(2.9) === 0, 'and not before its time');
});

test('a slide the bass is told to forget is forgotten, though the clock now puts it a hair later', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac);
  const from = oscs.length;
  const v = engine.bass(38, 1, { len: null, owner: 'p' }), body = oscs[from + 1];
  v.setNote(45, 3);
  v.stay(3 + 0.0002);
  assert.ok(!near(body, 45, 4), 'it still slid');
});

test('a held bass can be told to forget its slide, and to stop, while the sound is suspended and there is no time to go by', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac);
  const from = oscs.length;
  const v = engine.bass(38, 1, { len: null, owner: 'p' });
  v.stay(0);
  v.release(0);
  assert.ok(oscs.slice(from).every(o => o.until < 1));
});

test('the lead has one voice for each player, and of two notes it is sent to at the same step the last said wins', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac);
  for (const sound of ['synth', 'glass', 'fuzz']) {
    const from = oscs.length;
    const v = engine.sing(60, 1, { owner: sound, sound });
    const first = oscs.slice(from), tuned = first.find(o => near(o, 60, 1) || Math.abs(o.frequency.value - mtof(60)) < 0.01);
    assert.ok(tuned, sound);
    v.setNote(67, 3);
    v.setNote(64, 3 - 0.0002);
    assert.ok(near(tuned, 64, 4), sound);
    v.release(5);
    engine.sing(62, 4, { owner: sound, sound });
    assert.ok(first.every(o => o.until > 4 && o.until < 5), `${sound}: the first voice gives way`);
  }
});

test('a lead let go while the sound is held up does not throw', () => {
  const { ac } = fakeContext(), engine = createEngine(ac);
  const v = engine.sing(60, 0, { owner: 'p' });
  v.setNote(62, 0); v.setTone(1, 0); v.release(0); v.release(0);
});

test('in a crowd each lead has fewer layers, so thirty of them do not cost thirty full ones', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac), cost = [];
  for (let i = 0; i < 30; i++) { const was = oscs.length; engine.sing(60, 1, { owner: i, sound: 'synth' }); cost.push(oscs.length - was); }
  assert.ok(cost[29] < cost[0] / 2, `${cost[0]} oscillators alone, ${cost[29]} in a crowd`);
});

test('on Fuzz, left is a steady note and right is a strong vibrato; its drive stays put', () => {
  const { ac } = fakeContext(), gains = [], made = ac.createGain;
  ac.createGain = () => { const g = made(); gains.push(g.gain); return g; };
  const engine = createEngine(ac), from = gains.length, v = engine.sing(60, 0, { sound: 'fuzz', tone: 0, owner: 'p' });
  const at = t => gains.slice(from).map(g => g.goal(t));
  const left = at(5);
  v.setTone(1, 6);
  const right = at(9), moved = right.map((g, i) => g - left[i]).filter(Boolean);
  assert.equal(moved.length, 1, 'one thing moves');
  assert.ok(moved[0] >= 50, `${moved[0]} cents`);
});

test('on Fuzz every note a player goes to starts afresh, but not one the chord moves; on Synth a slide has no attack', () => {
  const struck = (sound, carried) => {
    const { ac } = fakeContext(), gains = [], made = ac.createGain;
    ac.createGain = () => { const g = made(); gains.push(g.gain); return g; };
    const v = createEngine(ac).sing(60, 0, { sound, owner: 'p' });
    v.setNote(64, 5, carried);
    // silenced for a moment, then back as it was
    return gains.some(g => g.goal(4.9) > 0 && g.goal(4.995) === 0 && g.goal(6) === g.goal(4.9));
  };
  assert.deepEqual([struck('fuzz', false), struck('fuzz', true), struck('synth', false)], [true, false, false]);
});

test('on Fuzz the vibrato comes in gradually on every note, dragged to or not, and a finger that moves meanwhile does not rush it', () => {
  const { ac } = fakeContext(), gains = [], made = ac.createGain;
  ac.createGain = () => { const g = made(); gains.push(g.gain); return g; };
  const v = createEngine(ac).sing(60, 0, { sound: 'fuzz', tone: 1, owner: 'p' }), shake = gains.find(g => g.goal(2) >= 50);
  assert.equal(shake.goal(0.1), 0, 'a first touch starts steady');
  v.setNote(64, 5);
  v.setTone(0.9, 4.9); v.setTone(1, 5.1);
  assert.ok(shake.goal(4.8) >= 50);
  assert.equal(shake.goal(5.2), 0, 'and so does the note dragged to');
  assert.ok(shake.goal(5.4) >= 50, 'then it comes in');
  v.setNote(62, 8, true);
  assert.ok(shake.goal(8.1) >= 50, 'a chord that moves a held note leaves it be');
  // a run: steady all the way, until it stops
  for (let k = 0; k < 8; k++) { v.setNote(65 + k, 10 + k * 0.1); v.setTone(1, 10 + k * 0.1); }
  for (let t = 10.02; t < 10.95; t += 0.05) assert.equal(shake.goal(t), 0, `at ${t}`);
  assert.ok(shake.goal(11.1) >= 50);
});

test('the noise between songs is heard climbing before the change, and fades from it in one go', () => {
  const { ac } = fakeContext(), gains = [], made = ac.createGain;
  ac.createGain = () => { const g = made(); gains.push(g.gain); return g; };
  const engine = createEngine(ac), from = gains.length;
  engine.sweep(10, 15, 10, { level: 1 });
  const { plan } = gains[from], top = Math.max(...plan.map(e => e.v));
  assert.equal(plan.find(e => e.v === top).at, 15, 'loudest on the change');
  assert.ok(plan.some(e => e.at < 12 && e.v > 0), 'climbing well before it');
  assert.deepEqual(plan.filter(e => e.at >= 15).map(e => [e.at, e.v]), [[15, top], [15, 0]], 'and from there one fade, to nothing');
});

test('on Fuzz a run too quick to hear apart still strikes every note', () => {
  const { ac } = fakeContext(), gains = [], made = ac.createGain;
  ac.createGain = () => { const g = made(); gains.push(g.gain); return g; };
  const engine = createEngine(ac), from = gains.length, v = engine.sing(60, 0, { sound: 'fuzz', owner: 'p' }), runs = [0, 1, 2, 3, 4, 5].map(k => 5 + k * 0.013);
  runs.forEach((at, k) => v.setNote(62 + k, at));
  const amp = gains.slice(from).find(g => g.plan.length && runs.some(at => g.goal(at - 0.001) === 0));   // the one that is silenced before a note
  for (const at of runs) assert.ok(amp.goal(at + 0.004) > 0, `silent at ${at}`);
});

test('whatever a song change does to the band, all of it is put back as it was', () => {
  const kinds = ['Gain', 'BiquadFilter'];
  for (const kind of ['breeze', 'dive', 'lift', 'wash', 'chimes', 'nonsense', 'constructor']) {
    const { ac } = fakeContext(), params = [];
    for (const k of kinds) { const made = ac[`create${k}`]; ac[`create${k}`] = () => { const n = made(); for (const p of ['gain', 'frequency', 'Q']) params.push(n[p]); return n; }; }
    const engine = createEngine(ac), was = params.map(p => p.value);
    engine.change(kind, 10, 15, 23, 0.25);
    if (kind === 'lift') {
      // the low end is out from the new song's first beat until the drums are back, and not a moment longer
      const thin = params.find((p, i) => was[i] === 16);
      for (const t of [15.1, 19, 22.9]) assert.ok(thin.goal(t) > 100, `at ${t}`);
      assert.equal(thin.goal(23), 16);
    }
    const moved = params.filter(p => new Set(p.plan.map(e => e.v)).size > 1).length;
    assert.equal(moved > 0, ['dive', 'lift', 'wash'].includes(kind), kind);
    params.forEach((p, i) => { if (p.plan.length) assert.equal(p.goal(24), was[i], `${kind}: ${p.goal(24)}, not ${was[i]}`); });
    engine.change(kind, 30, 35, 35, 0.25);         // with no rest, the drums are back on the change itself
    params.forEach((p, i) => { if (p.plan.length) assert.equal(p.goal(44), was[i], `${kind}, no rest: ${p.goal(44)}, not ${was[i]}`); });
  }
});

test('a sampled kit plays its own drums at its own level, a closed hat shuts its open one, and what it lacks is the garden\'s', () => {
  const { ac } = fakeContext(), sources = [], made = ac.createBufferSource;
  ac.createBufferSource = () => { const s = made(); sources.push(s); return s; };
  const gains = [], g = ac.createGain;
  ac.createGain = () => { const n = g(); gains.push(n.gain); return n; };
  const engine = createEngine(ac), buffer = {};
  engine.kits.set('x', { open: { buffer, gain: 0.5 }, hat: { buffer, gain: 0.25 } });
  const from = gains.length, live = engine.live;
  engine.drum('open', 2, { kit: 'x' });
  const open = gains.at(-1);
  assert.equal(open.value, 0.5);
  engine.drum('hat', 1, { kit: 'x' });              // a tap scheduled for before it leaves it be
  assert.equal(open.plan.length, 0);
  engine.drum('open', 4, { kit: 'x' });
  const second = gains.at(-1);
  engine.drum('hat', 5, { kit: 'x', vel: 0.5 });
  assert.equal(second.plan.at(-1).v, 0);
  assert.equal(second.plan.at(-1).at, 5);
  assert.equal(gains.at(-1).value, 0.125);
  assert.equal(sources.filter(s => s.buffer === buffer).length, 4);
  sources.filter(s => s.buffer === buffer).forEach(s => s.onended());
  assert.equal(engine.live, live, 'and leaves nothing behind');
  const ducked = gains.filter(g => g.plan.length).length;
  engine.kits.get('x').kick = { buffer, gain: 1 };
  engine.drum('kick', 5.5, { kit: 'x' });
  assert.ok(gains.filter(g => g.plan.length).length > ducked, 'its kick makes room for itself');
  sources.at(-1).onended();
  engine.drum('snare', 6, { kit: 'x' }); engine.drum('snare', 7, { kit: 'nobody' });
  assert.equal(engine.live, live + 4, 'noise and body, twice');
});

test('the next closed hat shuts every open one, in whatever order loops and taps are said', () => {
  // each: what is hit and when, in the order it is said; and when each open hat should be shut
  for (const [hits, shut] of [
    [[['open', 2], ['hat', 1], ['hat', 3]], [3]],                       // a tap before an open hat a loop has scheduled
    [[['open', 2], ['hat', 2], ['hat', 3]], [3]],                       // and on it
    [[['open', 2], ['open', 2], ['hat', 3]], [3, 3]],                   // two players open together
    [[['hat', 3], ['open', 2]], [3]],                                   // an open tap before a closed hat already scheduled
    [[['open', 2], ['hat', 4], ['hat', 3]], [3]],                       // shut sooner than was planned
    [[['open', 2], ['hat', 3], ['hat', 4]], [3]],                       // and not later
    [[['open', 2], ['open', 3]], [3, Infinity]],
  ]) {
    const { ac } = fakeContext(), gains = [], made = ac.createGain;
    ac.createGain = () => { const g = made(); gains.push(g.gain); return g; };
    const engine = createEngine(ac), opens = [];
    engine.kits.set('x', { open: { buffer: {}, gain: 0.5 }, hat: { buffer: {}, gain: 0.5 } });
    for (const [drum, at] of hits) { engine.drum(drum, at, { kit: 'x' }); if (drum === 'open') opens.push(gains.at(-1)); }
    assert.deepEqual(opens.map(g => g.plan.find(e => e.v === 0)?.at ?? Infinity), shut, JSON.stringify(hits));
  }
});

test('a kick, sampled or not, ducks what hangs in the air, and all of it comes back within a beat', () => {
  for (const kit of [null, 'k']) {
    const { ac } = fakeContext(), gains = [], make = ac.createGain;
    ac.createGain = () => { const g = make(); gains.push(g); return g; };
    const engine = createEngine(ac, { bpm: 120 });
    engine.kits.set('k', { kick: { buffer: {}, gain: 1 } });
    const before = gains.length;                   // the room's own; what a drum adds comes after
    engine.drum('snare', 1, { kit });
    assert.ok(gains.slice(0, before).every(g => !g.gain.plan.length), 'a snare ducks nothing');
    engine.drum('kick', 2, { kit });
    const ducked = gains.slice(0, before).filter(g => g.gain.plan.length);
    assert.ok(ducked.length >= 5, 'pads, reverb and echoes, arp, lead, and the sub');
    for (const g of ducked) {
      assert.ok(g.gain.goal(2.01) < 0.6, 'down');
      assert.equal(g.gain.goal(2.1), 1, 'and on its way back');
      assert.ok(g.gain.plan.at(-1).tau < 0.5 / 3, 'nearly there a beat later');
    }
  }
});

test('a held pad follows the chord in every layer, and lets go of everything', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac), from = oscs.length;
  const was = [50, 57, 60, 64], next = [52, 59, 62, 66];
  const v = engine.richPad(was, 1), mine = oscs.slice(from), notes = mine.filter(o => o.frequency.value > 20);
  const parts = notes.map(o => was.flatMap((m, i) => [0.5, 1, 2].map(x => [i, x])).find(([i, x]) => Math.abs(o.frequency.value - mtof(was[i]) * x) < 0.01));
  v.setNotes(next, 3);
  assert.ok(notes.length > 12);
  notes.forEach((o, k) => { const [i, x] = parts[k]; assert.ok(Math.abs(o.frequency.goal(4) - mtof(next[i]) * x) < 0.01, `layer ${k}, ${x} times note ${i}: ${o.frequency.goal(4)} Hz`); });
  v.release(5);
  assert.ok(mine.every(o => o.until > 5 && o.until < 14), 'nothing is left running');
});

test('the pad keeps its full sound however fast one person plays it, and only a crowd is played plainly', () => {
  const { ac, oscs } = fakeContext(), engine = createEngine(ac), notes = [50, 57, 60, 64];
  const press = t => { ac.currentTime = t; for (const o of oscs) if (o.until <= t && o.onended) { o.onended(); o.onended = null; } const was = oscs.length, v = engine.richPad(notes, t); return { v, cost: oscs.length - was }; };
  const full = press(0);
  full.v.release(0.4);
  let t = 0;
  for (let i = 0; i < 60; i++) { const { v, cost } = press(t += 0.6); assert.equal(cost, full.cost, `press ${i} sounds like the rest`); v.release(t + 0.5); }
  t += 20;                                         // the last of those have died away
  const crowd = Array.from({ length: 30 }, () => press(t += 0.01));
  assert.ok(crowd[4].cost === full.cost && crowd.at(-1).cost < full.cost / 2, 'thirty do not cost thirty full ones');
  for (const { v } of crowd) v.release(t);
  assert.equal(press(t + 20).cost, full.cost, 'and when they have gone it is all back');
});

// The garden starts over every few minutes, so a busy room never ends in a mess.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createGarden } from '../public/game/garden.js';

// A 2D context that accepts every call and draws nothing.
function fakeCtx() {
  const target = { measureText: () => ({ width: 0 }) };
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      return () => ({ addColorStop() {} });
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
const fakeCanvas = () => ({ width: 1920, height: 1080, getContext: () => fakeCtx() });
globalThis.document = { createElement: () => fakeCanvas() };
after(() => { delete globalThis.document; });

function seeded(seed = 7) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function setup(clearEvery) {
  const c = { ctx: fakeCtx(), width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() };
  const garden = createGarden(c, { rng: seeded(), clearEvery });
  garden.seedGarden(26, 0);
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'bells');
  let now = 0;
  const run = seconds => {                 // 30 frames a second, drawing every frame
    for (const end = now + seconds; now < end;) {
      now += 1 / 30;
      garden.update(now, 1 / 30);
      garden.draw(now);
    }
  };
  const play = (n, ahead = 0) => { for (let i = 0; i < n; i++) garden.event({ kind: 'note', pid: 'p1', inst: 'bells', pitch: 0.5, at: now + ahead }); };
  const hold = (inst, ph) => garden.event({ kind: 'hold', pid: 'p1', inst, ph, x: 0.5, y: 0.5, at: now });
  const sing = () => garden.event({ kind: 'note', pid: null, inst: 'bells', pitch: 0.5, at: now });   // the quiet band's own note
  const jump = seconds => { now += seconds; };   // the tab was hidden or the laptop slept
  return { garden, run, play, sing, hold, jump, get now() { return now; } };
}

test('the garden starts over after its interval, fading out and back in', () => {
  const { garden, run, play } = setup(60);
  run(1);
  play(40);
  run(1);
  assert.equal(garden.stats.notes, 40);
  run(57);                                   // just before the clear: everything played is still there
  assert.equal(garden.stats.notes, 40);
  run(7);                                    // past the fade out, the wipe, and the fade in
  assert.equal(garden.stats.notes, 0);
  assert.ok(garden.stats.growth < 0.5, 'the meadow is young again');
});

test('players keep playing through a clear, and their notes count from zero', () => {
  const { garden, run, play } = setup(10);
  run(1);
  play(5);
  run(15);
  assert.equal(garden.stats.notes, 0);
  play(3);
  run(0.5);
  assert.equal(garden.stats.notes, 3);
});

test('clearEvery 0 never clears', () => {
  const { garden, run, play } = setup(0);
  run(1);
  play(12);
  run(400);
  assert.equal(garden.stats.notes, 12);
});

test('what players grew is gone after a clear', () => {
  const { garden, run, play } = setup(10);
  run(1);
  play(40);
  run(5);
  assert.ok(garden.stats.live >= 40, 'the bellflowers are growing');
  run(10);                                   // past the clear; the fresh meadow settles into the background
  assert.ok(garden.stats.live <= 1, `only the meadow is left (live ${garden.stats.live})`);
});

for (const inst of ['pads', 'choir']) {
  test(`a ${inst} hold across the clear keeps showing`, () => {
    const { garden, run, hold } = setup(10);
    run(1);
    hold(inst, 's');
    run(12.5);                               // the wipe lands at about t = 13
    hold(inst, 'm');
    run(2);
    assert.equal(garden.stats.live, 1, 'a fresh plant for the hold');
    hold(inst, 'e');
    run(20);
    assert.equal(garden.stats.live, 0, 'and it settles once let go');
  });
}

test('a note scheduled just before the clear still grows after it', () => {
  const { garden, run, play } = setup(10);
  run(12.9);
  play(1, 0.2);                              // the band schedules notes about 0.2 s ahead
  run(1);
  assert.equal(garden.stats.notes, 1);
});

test('after the screen sleeps, the garden clears once, not once per missed interval', () => {
  const { garden, run, play, jump } = setup(300);
  run(20);
  jump(1200);
  run(8);                                    // one clear: fade out, wipe, fade in
  play(5);
  run(60);
  assert.equal(garden.stats.notes, 5, 'no second clear right after the first');
});

test("players' plants fade away a while after they grow, and the meadow stays", () => {
  const { garden, run, play } = setup(0);
  run(1);
  const meadow = garden.stats.baked;
  assert.ok(meadow > 0, 'the starting meadow settles into the background');
  play(30);
  run(3);
  assert.equal(garden.stats.live, 30, 'every note grew a plant');
  run(8);
  assert.equal(garden.stats.live, 30, 'still there a few seconds later');
  run(8);                                    // past their life and their fade
  assert.equal(garden.stats.live, 0, 'gone from the ground');
  assert.equal(garden.stats.baked, meadow, 'and not kept in the background either');
});

test('a song that never ends keeps a full meadow without piling up', () => {
  const { garden, run, sing } = setup(0);
  let most = 0;
  for (let i = 0; i < 600; i++) { sing(); run(1); most = Math.max(most, garden.stats.live + garden.stats.baked); }
  assert.ok(garden.stats.baked > 60, `still a full meadow (${garden.stats.baked})`);
  assert.ok(most < 100, `at most ${most} plants at once`);
});

test("a drum's plant makes way sooner than a flower grown at the same moment", () => {
  const { garden, run } = setup(0);
  const mine = () => garden.feet.slice(0).filter(f => f.pid === 'p1').map(f => f.type).sort().join();
  run(1);
  garden.event({ kind: 'drum', pid: 'p1', inst: 'drums', drum: 'kick', at: 0 });
  garden.event({ kind: 'note', pid: 'p1', inst: 'bells', pitch: 0.5, at: 0 });
  run(3);
  assert.equal(mine(), 'bell,puff');
  run(9);
  assert.equal(mine(), 'bell');
});

test('while the camera is lifted for a new song, what people play comes up where it can be seen', () => {
  const { garden, run } = setup(0);
  run(1);
  garden.event({ kind: 'song', at: 4, rest: 8 });            // the old meadow goes, and the drums rest till 12 s
  run(6);
  for (let i = 0; i < 40; i++) garden.event({ kind: 'note', pid: 'p1', inst: 'bells', pitch: 0.5, at: 0 });
  run(0.2);
  const near = Math.max(...garden.feet.filter(f => f.pid === 'p1').map(f => f.z));
  assert.ok(near < 0.7, `the nearest came up ${near.toFixed(2)} of the way towards us`);
});

test('the picture is told to rest only when nobody is playing and no song is changing', () => {
  let quiet = null;
  const view = { burst() {}, seed() {}, blown() {}, draw(s) { quiet = s.quiet; } };
  const garden = createGarden({ ctx: fakeCtx(), width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() }, { rng: seeded(), clearEvery: 0, view });
  let now = 0;
  const run = s => { for (const end = now + s; now < end;) { now += 1 / 30; garden.update(now, 1 / 30); garden.draw(now); } };
  const hold = ph => garden.event({ kind: 'hold', pid: 'p1', inst: 'choir', ph, x: 0.5, y: 0.5, at: now });
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'bells');
  run(1); assert.equal(quiet, true, 'someone has joined, but not played');
  garden.event({ kind: 'note', pid: null, inst: 'bells', pitch: 0.5, at: now });
  run(1); assert.equal(quiet, true, "the garden's own notes don't count");
  garden.event({ kind: 'note', pid: 'p1', inst: 'bells', pitch: 0.5, at: now });
  run(0.1); assert.equal(quiet, false, 'a touch');
  run(20); assert.equal(quiet, true, 'and they stopped');
  hold('s'); run(30); assert.equal(quiet, false, 'a finger held still for half a minute is still playing');
  hold('e'); run(20); assert.equal(quiet, true);
  garden.event({ kind: 'song', at: now + 4, rest: 8 });
  run(6); assert.equal(quiet, false, 'the song is changing');
  run(20); assert.equal(quiet, true);
});

test('the words come back at once after the window is resized, even when the picture sits a frame out', () => {
  let resized, wrote = 0;
  globalThis.addEventListener = (kind, f) => { if (kind === 'resize') resized = f; };
  const ctx = new Proxy({ measureText: () => ({ width: 0 }) }, { get: (t, k) => t[k] ?? (k === 'fillText' ? () => { wrote++; } : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
  const view = { burst() {}, seed() {}, blown() {}, draw: () => false };
  const garden = createGarden({ ctx, width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() }, { rng: seeded(), clearEvery: 0, view });
  delete globalThis.addEventListener;
  garden.update(1, 1 / 30); garden.draw(1);
  assert.equal(wrote, 0, 'nothing to do: what is on the screen stands');
  resized(); garden.draw(1.02);
  assert.ok(wrote > 0);
});

test('an arp player who pauses and plays again grows a fresh fern', () => {
  const { garden, run } = setup(0);
  const arp = () => garden.event({ kind: 'note', pid: 'p1', inst: 'arp', pitch: 0.5, at: 0 });
  run(1);
  arp(); arp();
  run(20);                                   // quiet: the fern settles, lives out, fades
  assert.equal(garden.stats.live, 0);
  arp();
  run(1);
  assert.equal(garden.stats.live, 1, 'the new note shows on a new fern');
});

test('a note lights the ground where its plant stands, whatever the instrument', () => {
  for (const inst of ['bells', 'pluck', 'bass', 'choir', 'arp']) {
    const { garden, run } = setup(0);
    run(1);
    const before = new Set(garden.feet.map(f => `${f.x} ${f.z}`));
    for (let i = 0; i < 12; i++) {                       // quick enough that a mushroom glows again and a fern adds leaflets
      garden.event({ kind: 'note', pid: 'p1', inst, pitch: 0.5, at: 0 });
      run(0.2);
      const grown = new Set(garden.feet.map(f => `${f.x} ${f.z}`).filter(f => !before.has(f)));
      assert.ok(garden.lit.length > 0, `${inst}: no light`);
      for (const l of garden.lit) assert.ok(grown.has(`${l.x} ${l.z}`), `${inst} note ${i}: lit ${l.x.toFixed(2)}, ${l.z.toFixed(2)}, where nothing it grew stands`);
    }
  }
});

test('a very busy room fades only its oldest plants, down to the cap', () => {
  const { garden, run, play } = setup(0);
  run(1);
  play(190);
  run(3);
  play(30);
  run(3);
  run(4.5);                                  // the 20 oldest over the cap fade out; the rest stay
  assert.equal(garden.stats.live, 200);
});

test("a drum loop playing under another instrument doesn't relabel its player as drums", () => {
  const texts = [];
  const ctx = new Proxy({ measureText: () => ({ width: 0 }), fillText: t => texts.push(String(t)) }, {
    get(t, k) { return k in t ? t[k] : () => ({ addColorStop() {} }); },
    set(t, k, v) { t[k] = v; return true; },
  });
  const garden = createGarden({ ctx, width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() }, { rng: seeded(), clearEvery: 0 });
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'bells');
  garden.event({ kind: 'drum', inst: 'drums', drum: 'kick', pid: 'p1', color: '#ff8899', at: 0, loop: true });
  garden.update(0.1, 0.1);
  texts.length = 0;
  garden.draw(0.1, 0.1);
  assert.ok(texts.some(t => t.includes('Bells')), `label reads ${texts.filter(t => /Drums|Bells/.test(t))}`);
  assert.ok(!texts.some(t => t.includes('Drums')));
});

// ---- a new song with a rest (the drum loops are silent for its first bars) -----------------
test('with a rest, the new meadow grows in across it and is all there when the drums return', () => {
  const { garden, run } = setup(0);
  run(5);
  garden.event({ kind: 'song', at: 10, rest: 8 });      // starts at 10 s, drums back at 18 s
  const all = () => garden.stats.live + garden.stats.baked;
  const meadow = all();
  run(5.2);
  assert.ok(all() <= 2, `the old meadow is gone as the song starts (${all()} plants)`);
  run(3.8);
  assert.ok(all() > 5 && all() < meadow - 5, `half way, it is part grown (${all()} of ${meadow})`);
  run(4);
  assert.equal(all(), meadow);
  run(10);
  assert.equal(all(), meadow, 'and it stays that size');
});

test('notes played during a rest grow their plants as usual', () => {
  const { garden, run, play } = setup(0);
  run(5);
  garden.event({ kind: 'song', at: 10, rest: 8 });
  run(7);
  const before = garden.stats.live;
  play(6);
  run(0.1);
  assert.equal(garden.stats.notes, 6);
  assert.ok(garden.stats.live >= before + 6);
});

test('a song heard of only after its rest is over still starts the garden again', () => {
  const { garden, run, play } = setup(0);
  run(30);
  play(5);
  run(1);
  garden.event({ kind: 'song', at: 10, rest: 8 });      // the tab was hidden through all of it
  run(4);
  assert.equal(garden.stats.notes, 0);
  assert.ok(garden.stats.live + garden.stats.baked >= 20, 'the fresh meadow never came');
});

// ---- a screen that was hidden --------------------------------------------------------------
test("a screen back from being hidden doesn't grow everything it missed at once", () => {
  const { garden, run } = setup(0);
  run(2);
  const all = () => garden.stats.live + garden.stats.baked, before = all();
  // half an hour of notes arrives while nothing is drawn, and then the screen is shown again
  for (let i = 0; i < 14400; i++) garden.event({ kind: 'note', pid: 'p1', inst: 'bells', pitch: 0.5, at: 2 + i / 8 });
  garden.event({ kind: 'note', pid: 'p1', inst: 'bells', pitch: 0.5, at: 1802 });
  garden.update(1802, 1 / 30);
  const grown = all() - before;
  assert.ok(grown >= 1 && grown <= 20, `${grown} plants grew in one frame`);
});

test("a drum hit after a pause always grows something, even while the player's own loop is growing things", () => {
  let mine = 0;                              // plants of theirs standing, as the picture is told
  const view = { burst() {}, seed() {}, blown() {}, draw(s) { mine = s.plants.filter(p => p.pid === 'p1').length; } };
  const garden = createGarden({ ctx: fakeCtx(), width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() }, { rng: seeded(), clearEvery: 0, view });
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'drums');
  let now = 0;
  const step = () => { now += 1 / 30; garden.update(now, 1 / 30); garden.draw(now); };
  const hit = loop => { garden.event({ kind: 'drum', pid: 'p1', inst: 'drums', drum: 'kick', loop, at: now }); step(); };
  step();
  for (let i = 0; i < 40; i++) {
    for (let k = 0; k < 8; k++) { hit(true); for (let f = 0; f < 6; f++) step(); }   // a loop on every eighth note
    const before = mine;
    hit(false);
    assert.ok(mine > before, `tap ${i} grew a plant`);
  }
});

test("a player's name shows over their first plant and again after a pause, but never for a loop playing by itself", () => {
  let shown = null;
  const view = { burst() {}, seed() {}, blown() {}, draw(s) { shown = s.players.get('p1').tag?.p ?? null; } };
  const garden = createGarden({ ctx: fakeCtx(), width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() }, { rng: seeded(), clearEvery: 0, view });
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'drums');
  let now = 0;
  const run = s => { for (const end = now + s; now < end;) { now += 1 / 30; garden.update(now, 1 / 30); garden.draw(now); } };
  const hit = loop => { garden.event({ kind: 'drum', pid: 'p1', inst: 'drums', drum: 'kick', loop, at: now }); run(0.1); };
  run(1);
  for (let i = 0; i < 40; i++) { hit(true); run(9); }
  assert.equal(shown, null, 'the loop alone shows no name');
  hit(false);
  const first = shown;
  assert.ok(first, 'the first tap does');
  run(1); hit(false);
  assert.equal(shown, first, 'a tap soon after does not');
  run(9); hit(false);
  assert.notEqual(shown, first, 'one after a pause does');
});

test('a held lily follows the finger and keeps its own size as it does', () => {
  let lilies = [];
  const view = { burst() {}, seed() {}, blown() {}, draw(s) { lilies = s.plants.filter(p => p.pid === 'p1'); } };
  const garden = createGarden({ ctx: fakeCtx(), width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() }, { rng: seeded(), clearEvery: 0, view });
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'choir');
  let now = 0;
  const hold = (ph, y) => { garden.event({ kind: 'hold', pid: 'p1', inst: 'choir', ph, x: 0.5, y, at: now }); now += 1 / 30; garden.update(now, 1 / 30); garden.draw(now); };
  for (let i = 0; i < 4; i++) {
    hold('s', 0.5);
    const lily = lilies.reduce((a, b) => (b.born > a.born ? b : a)), tall = lily.hT;
    hold('m', 0.5);
    assert.ok(Math.abs(lily.hT - tall) < 1e-9, 'a finger that stays at its height changes nothing');
    hold('m', 0.9);
    assert.ok(lily.hT > tall, 'higher up, it grows taller');
    hold('e', 0.9);
  }
});

test('what each person plays grows all over the field, whatever they play and however many are here', () => {
  for (const crowd of [1, 6]) for (const [inst, ev] of [['bells', { kind: 'note' }], ['bass', { kind: 'note' }], ['pads', { kind: 'hold' }], ['drums', { kind: 'drum', drum: 'lowtom' }]]) {
    const { garden, run } = setup(0);
    const ids = Array.from({ length: crowd }, (_, i) => `p${i + 1}`), stood = new Map(ids.map(id => [id, new Map()]));
    ids.slice(1).forEach((id, i) => garden.addPlayer({ id, name: id, color: '#88aaff', index: i + 1 }, inst));
    run(1);
    for (let i = 0; i < 24; i++) {
      for (const pid of ids) {
        garden.event({ inst, pitch: 0.5, x: ev.kind === 'hold' ? 0.5 : undefined, y: 0.5, ...ev, ph: 's', pid, at: 0 });
        if (ev.kind === 'hold') garden.event({ inst, ...ev, ph: 'e', pid, at: 0 });
      }
      run(2.7, 0.1);                         // long enough that the bass grows a new mushroom
      for (const f of garden.feet) stood.get(f.pid)?.set(`${f.x} ${f.z}`, f);
    }
    for (const [id, feet] of stood) {
      const all = [...feet.values()], across = [0, 1, 2, 3].map(q => all.filter(f => Math.floor(f.x * 4) === q).length), who = `${inst}, ${id} of ${crowd}`;
      assert.ok(across.every(n => n >= 1), `${who}: from left to right ${across}`);
      assert.ok(Math.max(...across) < all.length * 0.6, `${who}: most in one place, ${across}`);
      assert.ok(Math.max(...all.map(f => f.z)) - Math.min(...all.map(f => f.z)) > 0.2, `${who}: all in one row`);
    }
  }
});

test('now and then a flower comes up close, never more than a few at once, and none while the camera is lifted', () => {
  const g = setup(0), { garden, run } = g, close = () => garden.feet.filter(f => f.pid && f.z > 0.87).length;
  run(1);
  let seen = 0, most = 0;
  const play = () => { garden.event({ kind: 'note', pid: 'p1', inst: 'pluck', pitch: 0.1, at: 0 }); run(0.3); };
  for (let i = 0; i < 200; i++) { play(); if (close()) seen++; most = Math.max(most, close()); }
  assert.ok(seen > 40, `there was one ${seen} times of 200`);
  assert.ok(most <= 3, `${most} at once`);
  const at = g.now + 3;
  garden.event({ kind: 'song', at, rest: 8 });
  run(4);
  while (g.now < at + 7) { play(); assert.equal(close(), 0); }
});

test('a flower up close is tall enough to be seen there, and a lily held high still has its bloom in the picture', () => {
  let plants = [];
  const view = { burst() {}, seed() {}, blown() {}, draw(s) { plants = s.plants; } };
  const garden = createGarden({ ctx: fakeCtx(), width: 1920, height: 1080, dpr: 1, canvas: fakeCanvas() }, { rng: seeded(), clearEvery: 0, view });
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'choir');
  let now = 0, blooms = 0, lilies = 0;
  const run = s => { for (const end = now + s; now < end;) { now += 0.05; garden.update(now, 0.05); } garden.draw(now); };
  for (let i = 0; i < 150; i++) {
    garden.event({ kind: 'note', pid: 'p1', inst: i % 2 ? 'bells' : 'pluck', pitch: 0, at: now });
    garden.event({ kind: 'hold', pid: 'p1', inst: 'choir', ph: 's', x: 0.5, y: 0.5, at: now });
    garden.event({ kind: 'hold', pid: 'p1', inst: 'choir', ph: 'm', x: 0.5, y: 1, at: now });
    run(1);
    for (const p of plants.filter(p => p.pid && p.z > 1)) {
      if (p.type === 'lily') { lilies++; assert.ok(p.hT < 0.54, `a lily ${p.hT.toFixed(2)} tall, its bloom above the picture`); }
      else { blooms++; assert.ok(p.h > 0.3, `a ${p.type} ${p.h.toFixed(2)} tall, below it`); }
    }
    garden.event({ kind: 'hold', pid: 'p1', inst: 'choir', ph: 'e', at: now });
  }
  assert.ok(blooms > 10 && lilies > 10, `${blooms} and ${lilies} seen up close`);
});

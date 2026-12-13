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
      garden.draw(now, 1 / 30);
    }
  };
  const play = n => { for (let i = 0; i < n; i++) garden.event({ kind: 'note', pid: 'p1', inst: 'bells', pitch: 0.5, at: now }); };
  return { garden, run, play };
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

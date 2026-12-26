// A slow machine gets a softer picture, not a jerky one, and a slow display is left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSteady } from '../public/game/world/steady.js';

/** Runs `seconds` of frames on a machine whose frame time depends on the size drawn. */
function run(frameAt, seconds, steady = createSteady()) {
  let scale = 1, t = 0;
  const seen = [];
  while (t < seconds) { t += frameAt(scale); scale = steady(t); seen.push(scale); }
  return { scale, seen };
}

test('a machine that keeps up draws at full size', () => {
  assert.equal(run(() => 1 / 60, 60).scale, 1);
});
test('a machine that is slow at full size settles at a smaller one that is smooth', () => {
  const frame = s => Math.max(1 / 60, 0.030 * s * s);
  const { scale, seen } = run(frame, 1800);
  assert.ok(scale < 1 && frame(scale) < 0.022, `settled at ${scale}`);
  assert.ok(seen.filter(s => frame(s) > 0.022).length < seen.length * 0.05, 'it hardly ever tries what is too much for it');
});
test('when whatever slowed the machine down stops, the full size comes back', () => {
  const steady = createSteady();
  let t = 0, scale = 1;
  const go = (s, frame) => { for (const end = t + s; t < end;) { t += frame(scale); scale = steady(t); } };
  go(30, s => Math.max(1 / 60, 0.030 * s * s));
  assert.ok(scale < 1);
  go(300, () => 1 / 60);
  assert.ok(Math.abs(scale - 1) < 1e-9, `still ${scale}`);
});
test('a 30 Hz display keeps the full size: a smaller picture would not help', () => {
  const { scale, seen } = run(() => 1 / 30, 90);
  assert.ok(Math.abs(scale - 1) < 1e-9);
  assert.ok(seen.filter(s => s < 1).length * (1 / 30) < 10, 'soft only while it finds out');
});
test('a single stall, or a page that was hidden, changes nothing', () => {
  const steady = createSteady();
  let t = 0;
  for (let i = 0; i < 4000; i++) { t += i % 500 === 499 ? 30 : i % 97 === 0 ? 0.08 : 1 / 60; assert.equal(steady(t), 1); }
});
/** A display shows a frame at its next refresh: `cost(size, t)` is the work, and what is seen is a whole number of refreshes. */
const shown = (cost, hz = 60) => { let t = 0; return s => { const T = 1 / hz, gap = Math.max(1, Math.ceil(cost(s, t) / T - 1e-6)) * T; t += gap; return gap; }; };
for (const ms of [18, 24, 28, 33, 40, 48]) test(`frames that take ${ms} ms end up smooth, though one step smaller may not show`, () => {
  const { scale } = run(shown(s => ms / 1000 * s * s), 40);
  assert.ok(ms / 1000 * scale * scale <= 1 / 60, `settled at ${scale}`);
});
test('something else slowing the start down does not stop it helping later', () => {
  const { scale } = run(shown((s, t) => t < 15 ? 0.034 : 0.030 * s * s), 400);
  assert.ok(0.030 * scale * scale <= 1 / 60, `settled at ${scale}`);
});
test('already smaller, then something else slows the machine for a while: the full size still comes back', () => {
  const { scale } = run(shown((s, t) => t < 40 ? 0.030 * s * s : t < 60 ? 0.050 : 0.008 * s * s), 1800);
  assert.ok(Math.abs(scale - 1) < 1e-9, `still ${scale}`);
});

test('drawing half as often on purpose is not taken for slowness, and a shrunken picture recovers meanwhile', () => {
  const steady = createSteady();
  let t = 0, scale = 1;
  const go = (s, each, quiet) => { for (const end = t + s; t < end;) { t += each; scale = steady(t, quiet); } };
  go(60, 1 / 30, true);
  assert.equal(scale, 1);
  go(8, 1 / 40, false);
  assert.ok(scale < 1, 'really slow, with people playing');
  go(600, 1 / 30, true);
  assert.equal(scale, 1);
});

test('a machine too slow for the full size learns it, though every quiet spell looks smooth', () => {
  const steady = createSteady();
  let t = 0, scale = 1, slow = 0;
  const frame = s => 0.030 * s * s;
  for (let round = 0; round < 40; round++) {
    for (const end = t + 90; t < end;) { t += Math.max(1 / 30, frame(scale)); scale = steady(t, true); }
    for (const end = t + 60; t < end;) { const f = Math.max(1 / 60, frame(scale)); t += f; if (round >= 10 && f > 0.0215) slow += f; scale = steady(t, false); }
  }
  assert.ok(slow < 30 * 60 * 0.02, `${slow.toFixed(0)} s of slow playing in the last 30 minutes of it`);
});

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

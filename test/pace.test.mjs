// The picture asks no more of the graphics card than anyone can see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPace } from '../public/game/world/pace.js';

/** Pictures drawn a second on a display of `hz`, once it has settled. */
function drawn(hz, quiet, pace = createPace()) {
  let t = 0, n = 0;
  for (let i = 0; i < hz * 20; i++) { t += (1 + (i % 2 ? 0.08 : -0.08)) / hz; if (pace(t, quiet) && t > 10) n++; }
  return n / 10;
}

test('a fast display does not make the picture draw faster than anyone can see', () => {
  for (const hz of [60, 120, 180, 240]) assert.ok(Math.abs(drawn(hz, false) - 60) < 1.5, `${hz} Hz: ${drawn(hz, false)} a second`);
  for (const hz of [50, 75, 100, 144, 165]) { const n = drawn(hz, false); assert.ok(n > Math.min(hz, 60) - 1.5 && n < 101, `${hz} Hz: ${n} a second`); }
});
test('with nobody playing it draws half as often', () => {
  for (const hz of [50, 56, 60, 75, 100, 120, 144, 165, 180, 240]) { const n = drawn(hz, true); assert.ok(n > 24 && n < 34, `${hz} Hz: ${n} a second`); }
});
test('a slow display gets every frame, playing or not', () => {
  for (const quiet of [true, false]) assert.ok(drawn(30, quiet) > 29);
});
test('the first touch is drawn within a sixtieth of a second', () => {
  for (const hz of [60, 120, 180]) {
    const pace = createPace();
    let t = 0;
    while (t < 10) pace(t += 1 / hz, true);
    const touched = t;
    while (!pace(t += 1 / hz, false));
    assert.ok(t - touched < 0.0175, `${hz} Hz: ${((t - touched) * 1000).toFixed(0)} ms`);
  }
});

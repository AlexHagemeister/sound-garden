// Clock sync: the phone's guess of the server's clock, from ping round trips.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverClock } from '../public/clock.js';

const OFFSET = 5000;   // the true server-minus-device offset in these tests, ms
// a pong for a ping that took `out` ms to reach the server and `back` ms to return
function pong(clock, out, back) {
  const now = Date.now();
  const c = now - out - back;
  clock.pong({ t: 'pong', c, s: c + out + OFFSET });
}
const near = (a, b, tol = 3) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

test('no offset until the first pong', () => {
  const clock = serverClock(() => {});
  assert.equal(clock.offset, null);
});

test('a symmetric round trip gives the exact offset', () => {
  const clock = serverClock(() => {});
  pong(clock, 20, 20);
  near(clock.offset, OFFSET);
});

test('the fastest round trip wins over uneven lag', () => {
  const clock = serverClock(() => {});
  pong(clock, 150, 10);   // slow and lopsided: its estimate is 70 ms off
  pong(clock, 5, 5);      // fast and even
  pong(clock, 10, 90);
  near(clock.offset, OFFSET);
});

test('only the last 8 samples count', () => {
  const clock = serverClock(() => {});
  pong(clock, 1, 1);                               // the best sample, then 8 worse ones
  for (let i = 0; i < 8; i++) pong(clock, 60, 20);
  near(clock.offset, OFFSET + 20);                 // (60 - 20) / 2 off, from the remaining samples
});

test('bad pongs are ignored', () => {
  const clock = serverClock(() => {});
  clock.pong({ t: 'pong', c: Date.now() + 10000, s: 0 });   // from the future
  clock.pong({ t: 'pong', c: Date.now() });                  // no server time
  assert.equal(clock.offset, null);
});

test('start pings straight away, and stop stops it', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const clock = serverClock(m => sent.push(m));
  clock.start();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].t, 'ping');
  for (let i = 0; i < 5; i++) t.mock.timers.tick(300);
  assert.equal(sent.length, 6, 'the quick burst');
  t.mock.timers.tick(9999);
  assert.equal(sent.length, 6);
  t.mock.timers.tick(1);
  assert.equal(sent.length, 7, 'then every 10 s');
  clock.stop();
  t.mock.timers.tick(60000);
  assert.equal(sent.length, 7);
});

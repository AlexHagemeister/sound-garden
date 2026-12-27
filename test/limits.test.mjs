// The picture's buffers are made once, so a busy room has to fit in them: a plant past the end would never be
// drawn, and every note must grow something. Plays the real band and garden into a view that only counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGarden } from '../public/game/garden.js';
import { createBand } from '../public/game/band.js';
import { createConductor, readSong, seeded } from '../public/game/song.js';
import { OF_A_KIND, LIGHTS, LIGHTS_PER_PLANT, ARRIVING, VINES, VINE_POINTS } from '../public/game/world/limits.js';

const ctx = new Proxy({ measureText: () => ({ width: 0 }) }, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
const silent = new Proxy({}, { get: () => () => ({ release() {}, setNotes() {} }) });
const HELD = ['pads', 'choir', 'arp', 'lead'];

/** `count` players, each touching their instrument about `rate` times a second; the most there ever was of everything. */
function room(count, rate, instruments, { seconds = 90, query = '' } = {}) {
  let now = 0;
  const rng = seeded(5), most = { kind: 0, lights: 0, vines: 0, points: 0 };
  const view = {
    burst() {}, seed() {}, blown() {},
    draw(s) {
      const kinds = {};
      for (const p of s.plants) { kinds[p.type] = (kinds[p.type] ?? 0) + 1; if (p.pts) most.points = Math.max(most.points, p.pts.length); }
      const vines = kinds.vine ?? 0;
      most.kind = Math.max(most.kind, ...Object.values(kinds));
      most.vines = Math.max(most.vines, vines);
      most.lights = Math.max(most.lights, s.plants.length * LIGHTS_PER_PLANT + s.plants.filter(p => !p.ambient && now - p.born < ARRIVING).length + vines + s.players.size + s.lights.length * 2 + s.ripples.length + 1);
    },
  };
  const garden = createGarden({ ctx, width: 1920, height: 1080, dpr: 1, canvas: { width: 1, height: 1 } }, { rng, clearEvery: 0, view });
  garden.seedGarden(26, 0);
  const band = createBand({
    engine: silent, clock: { now: () => now, toAudio: () => null }, rng, song: createConductor(readSong(new URLSearchParams(query)), rng), restBars: 4,
    onVisual: e => garden.event(e), onChord: c => garden.event({ kind: 'chord', ...c }), onSong: s => garden.event({ kind: 'song', ...s }), onBeat: e => garden.event({ kind: 'beat', ...e }),
  });
  band.start(0.1);
  const players = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: 'p', index: i, color: '#ff88aa', inst: instruments[i % instruments.length], left: 0 }));
  for (const p of players) { band.addPlayer(p, p.inst); garden.addPlayer(p, p.inst); }
  for (let f = 0; f < seconds * 30; f++) {
    now += 1 / 30;
    band.tick();
    for (const p of players) {
      if (rng() < rate / 30) {
        if (HELD.includes(p.inst)) { band.xy(p.id, p.inst, 's', rng(), rng()); p.left = 8; } else band.tap(p.id, p.inst, Math.floor(rng() * 8));
      }
      if (p.left && !--p.left) band.xy(p.id, p.inst, 'e', 0, 0);
    }
    garden.update(now, 1 / 30);
    garden.draw(now);
  }
  return most;
}
const MIX = ['bells', 'pads', 'drums', 'pluck', 'bass', 'choir', 'arp', 'lead'];

for (const [what, args] of [
  ['twenty players on everything', [20, 3, MIX]],
  ['twelve players all on bells', [12, 4, ['bells']]],
  ['twelve players tapping pads', [12, 1.7, ['pads']]],
  ['thirty players on everything, in a song that never ends', [30, 3, MIX, { seconds: 200, query: 'clear=0' }]],
  ['thirty players all on bells', [30, 4, ['bells']]],
  ['thirty players all on pads', [30, 3, ['pads']]],
  ['a song that never ends', [12, 3, MIX, { seconds: 600, query: 'clear=0' }]],
]) {
  test(`${what} fit in the picture`, () => {
    const most = room(...args);
    assert.ok(most.kind <= OF_A_KIND, `${most.kind} plants of one kind, room for ${OF_A_KIND}`);
    assert.ok(most.lights <= LIGHTS, `${most.lights} lights, room for ${LIGHTS}`);
    assert.ok(most.vines <= VINES, `${most.vines} vines, room for ${VINES}`);
    assert.ok(most.points <= VINE_POINTS, `a vine of ${most.points} points, room for ${VINE_POINTS}`);
  });
}

test('the shortest touch of a pad still grows a vine tall enough to see, which then blossoms', () => {
  let vine;
  const view = { burst() {}, seed() {}, blown() {}, draw(s) { vine = s.plants.find(p => p.type === 'vine'); } };
  const garden = createGarden({ ctx, width: 1920, height: 1080, dpr: 1, canvas: { width: 1, height: 1 } }, { rng: seeded(3), clearEvery: 0, view });
  garden.addPlayer({ id: 'p1', name: 'Ada', color: '#ff8899', index: 0 }, 'pads');
  garden.event({ kind: 'hold', pid: 'p1', inst: 'pads', ph: 's', x: 0.5, y: 0, at: 0 });
  garden.event({ kind: 'hold', pid: 'p1', inst: 'pads', ph: 'e', at: 0.05 });
  for (let t = 0; t < 1.5; t += 1 / 60) { garden.update(t, 1 / 60); garden.draw(t); }
  assert.ok(vine, 'a vine grew');
  assert.ok(vine.pts.at(-1)[1] > 0.09, `it reached ${vine.pts.at(-1)[1].toFixed(3)} of the picture's height`);
  assert.ok(vine.bloomAt != null, 'and it blossoms');
});

// The sampled drum kits as they ship: a list, and one file of sounds it points into (tools/kits.mjs makes both).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('every kit has all nine drums, and each is a whole sound in the file', () => {
  const list = JSON.parse(readFileSync(new URL('../public/kits/kits.json', import.meta.url))), sounds = readFileSync(new URL('../public/kits/kits.bin', import.meta.url));
  assert.ok(list.length > 1);
  let end = 0;
  for (const { name, drums } of list) {
    assert.deepEqual(Object.keys(drums).sort(), ['clap', 'hat', 'hightom', 'kick', 'lowtom', 'open', 'rim', 'shaker', 'snare'], name);
    for (const [drum, { at, size, gain }] of Object.entries(drums)) {
      assert.equal(sounds.toString('latin1', at, at + 4), 'RIFF', `${name} ${drum}`);
      assert.equal(sounds.readUInt32LE(at + 4) + 8, size, `${name} ${drum}`);
      assert.ok(gain > 0 && gain < 5, `${name} ${drum}: ${gain}`);
      end = Math.max(end, at + size);
    }
  }
  assert.equal(end, sounds.length);
});

// How is the mix balanced? Renders the same pretend room through the real band and synths, faster than real time
// and with no speakers, then measures it: the whole mix, and each instrument alone.
//   npm run mix                      (numbers only)
//   OUT=/some/folder npm run mix     (also saves mix.wav and a .wav of each instrument, to listen to)
//   URL=http://localhost:8390 ...    (measures the version that server is running, to compare two)
//   SOLO=mix,bass,-bass CROWD=3 SECONDS=40 BPM=100 KEY=2 PROGRESSION=drift TUNE=busy npm run mix
// A part is `mix`, an instrument alone, or -instrument: everything but it. KEY is a pitch class (C = 0): the bass's root is
// lowest in 4 (41 Hz) and highest in 3 (78 Hz). TUNE=busy gives the bass sixteenths, fast repeats and all.
// SOUND=synth|glass|fuzz is the lead's. KIT=TR-808 plays the drums on a sampled kit.
// loud: K-weighted loudness (as LUFS, without gating). peak: dBFS. swing: how far loudness moves, second to second.
// small: loudness of what is above 150 Hz, about what a laptop or TV plays. The rest is the level in each range, in dB.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startServer } from './test-server.mjs';

const ALL = ['mix', 'bass', 'drums', 'bells', 'pluck', 'arp', 'pads', 'choir', 'lead', 'bed'];
const parts = process.env.SOLO?.split(',') ?? ALL;
const odd = parts.filter(p => p === '-mix' || !ALL.includes(p.replace(/^-/, '')));
if (odd.length) { console.error(`SOLO: no part called ${odd.join(', ')}. There are ${ALL.join(', ')}, and -bass and so on for all but one.`); process.exit(1); }

const own = process.env.URL ? null : await startServer();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
page.on('pageerror', e => { console.log('page error:', e.message); process.exitCode = 1; });
await page.goto(`${process.env.URL ?? own.url}/info`);
const opts = {
  seconds: Number(process.env.SECONDS ?? 40), bpm: Number(process.env.BPM ?? 100), crowd: Number(process.env.CROWD ?? 1),
  key: Number(process.env.KEY ?? 2), kit: process.env.KIT, sound: process.env.SOUND, tune: process.env.TUNE ?? 'plain',
  progression: process.env.PROGRESSION ?? 'drift', out: !!process.env.OUT,
};
if (process.env.OUT) mkdirSync(process.env.OUT, { recursive: true });

const row = cells => console.log(cells.map((c, i) => String(c)[i ? 'padStart' : 'padEnd'](i ? 8 : 7)).join(''));
row(['', 'loud', 'small', 'peak', 'swing', '<60', '60-120', '120-300', '300-1k', '1k-4k', '4k-10k', '>10k']);
for (const part of parts) {
  const r = await page.evaluate(render, { ...opts, part });
  row([part, r.loud, r.small, r.peak, r.swing, ...r.bands]);
  if (process.env.OUT) writeFileSync(join(process.env.OUT, `${part}.wav`), Buffer.from(r.wav, 'base64'));
}
await browser.close();
await own?.stop();

// Runs in the page.
async function render({ seconds, bpm, crowd, key, tune, progression, part, out, sound, kit }) {
  const { createEngine } = await import('/game/audio.js');
  const { createBand } = await import('/game/band.js');
  const { createConductor, pin, seeded } = await import('/game/song.js');
  const rate = 48000;
  const random = Math.random;
  Math.random = seeded(5);                      // the same noise and the same notes every time
  const ac = new OfflineAudioContext(2, seconds * rate, rate);
  const engine = createEngine(ac, { bpm });
  const without = part.startsWith('-'), named = part.replace('-', '');
  for (const [name, s] of Object.entries(engine.strips)) if (part !== 'mix' && name.replace(/^sing/, 'lead').startsWith(named) === without) s.gain.value = 0;
  if (kit) {
    const [[name, drums] = []] = await (await import('/game/kits.js')).loadKits(ac, [kit]);
    if (!drums) throw new Error(`no kit called ${kit}`);
    engine.kits.set(name, drums);
  }
  let now = 0;
  const band = createBand({
    engine, clock: { now: () => now, toAudio: t => Math.max(ac.currentTime, t) }, rng: seeded(9), kits: () => (kit ? [kit] : []),
    song: createConductor(pin({ tempo: bpm, key, progression }), seeded(1)),
  });
  // parts written in sixteenths over two bars, each step counted from 0
  const tunes = {
    bass: tune === 'busy' ? { 0: 0, 3: 0, 6: 2, 7: 2, 10: 0, 11: 0, 12: 0, 13: 0, 14: 4, 15: 5, 16: 0, 19: 0, 21: 3, 22: 2, 25: 0, 27: 0, 28: 1, 29: 2, 30: 3, 31: 4 }
      : { 0: 0, 6: 0, 8: 0, 14: 2, 16: 0, 20: 4, 22: 0, 24: 1, 28: 0, 30: 3 },
    bells: { 2: 5, 4: 7, 10: 6, 16: 9, 19: 8, 22: 6, 26: 4 },
    pluck: { 0: 2, 3: 4, 7: 6, 11: 5, 14: 7, 18: 3, 23: 8, 27: 6, 30: 4 },
  };
  const held = ['pads', 'choir', 'arp', 'lead'];
  const people = [];
  for (let c = 0; c < crowd; c++) {
    for (const inst of ['bells', 'pads', 'drums', 'pluck', 'bass', 'choir', 'arp', 'lead']) {
      const id = `${inst}-${c}`;
      band.addPlayer({ id, color: '#fff', index: people.length + 1 }, inst);
      people.push({ id, inst, c });
      if (inst === 'drums' && c === 0) {
        for (let s = 0; s < 16; s++) {
          const e = s % 8;
          if (e === 0 || e === 5) band.seqSet(id, s, 0, true);
          if (e === 2 || e === 6) band.seqSet(id, s, s === 14 ? 2 : 1, true);
          band.seqSet(id, s, e === 7 ? 4 : 3, true);
        }
      }
    }
  }
  band.start(0.1);
  let last = -1;
  const step = () => {
    band.tick();
    const s = Math.floor(band.stepAt(now + 0.05));   // tapped just before the step it is meant for
    if (s === last) return;
    last = s;
    for (const p of people) {
      const pad = tunes[p.inst]?.[(s + p.c * 5) % 32];
      if (pad != null) band.tap(p.id, p.inst, p.inst === 'bass' ? pad : (pad + p.c * 2) % 12);
      const ph = s / 16 + p.c;
      if (held.includes(p.inst)) band.xy(p.id, p.inst, 'm', 0.5 + 0.35 * Math.sin(ph * 0.7), 0.45 + 0.3 * Math.sin(ph * 0.4), { sound });
    }
  };
  for (let t = 0.02; t < seconds - 0.03; t += 0.02) ac.suspend(t).then(() => { now = ac.currentTime; step(); ac.resume(); });
  const buf = await ac.startRendering();
  Math.random = random;

  const chans = [buf.getChannelData(0), buf.getChannelData(1)];
  const from = 4 * rate;                        // past the fade-in
  const db = v => (v > 0 ? 10 * Math.log10(v) : -120);
  let peak = 0;
  for (const d of chans) for (let i = from; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  // K-weighting (ITU-R BS.1770, its 48 kHz coefficients)
  const biquad = (d, [b0, b1, b2, a1, a2]) => {
    const o = new Float32Array(d.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < d.length; i++) {
      const y = b0 * d[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = d[i]; y2 = y1; y1 = y; o[i] = y;
    }
    return o;
  };
  const k = chans.map(d => biquad(biquad(d, [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]), [1, -2, 1, -1.99004745483398, 0.99007225036621]));
  const power = (a, b) => k.reduce((sum, d) => { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return sum + s / (b - a); }, 0);
  const loud = -0.691 + db(power(from, buf.length));
  const hp150 = [0.98621192, -1.97242385, 0.98621192, -1.97223372, 0.97261397];   // twice: 24 dB an octave
  let above = 0;
  for (const d of k) { const o = biquad(biquad(d, hp150), hp150); let s = 0; for (let i = from; i < o.length; i++) s += o[i] * o[i]; above += s / (o.length - from); }
  const secs = [];
  for (let a = from; a + rate <= buf.length; a += rate) secs.push(db(power(a, a + rate)));
  const mean = secs.reduce((a, b) => a + b, 0) / secs.length;
  const swing = Math.sqrt(secs.reduce((a, b) => a + (b - mean) ** 2, 0) / secs.length);

  // energy by range: a plain FFT over windowed blocks of the two channels added up
  const N = 16384, edges = [20, 60, 120, 300, 1000, 4000, 10000, 20000], sums = new Array(edges.length - 1).fill(0);
  let blocks = 0;
  for (const d of chans) {
    for (let a = from; a + N <= d.length; a += N) {
      blocks++;
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0, j = 0; i < N; i++) {
        re[j] = d[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
        let m = N >> 1;
        while (m >= 1 && j & m) { j ^= m; m >>= 1; }
        j |= m;
      }
      for (let len = 2; len <= N; len <<= 1) {
        for (let h = 0; h < len / 2; h++) {
          const wr = Math.cos((2 * Math.PI * h) / len), wi = -Math.sin((2 * Math.PI * h) / len);
          for (let i = h; i < N; i += len) {
            const q = i + len / 2, xr = re[q] * wr - im[q] * wi, xi = re[q] * wi + im[q] * wr;
            re[q] = re[i] - xr; im[q] = im[i] - xi; re[i] += xr; im[i] += xi;
          }
        }
      }
      for (let i = 1; i < N / 2; i++) {
        const f = (i * rate) / N, b = edges.findIndex((e, j) => f >= e && f < edges[j + 1]);
        if (b >= 0) sums[b] += re[i] ** 2 + im[i] ** 2;
      }
    }
  }
  const scale = 2 / (N * N * 0.375 * (blocks / 2));   // both halves of the spectrum, the window, and the blocks of each channel
  const fix = v => v.toFixed(1);
  const result = { loud: fix(loud), small: fix(-0.691 + db(above)), peak: fix(2 * db(peak)), swing: fix(swing), bands: sums.map(s => fix(db(s * scale))), wav: null };
  if (out) {
    const v = new DataView(new ArrayBuffer(44 + buf.length * 4));
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + buf.length * 4, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true);
    v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, buf.length * 4, true);
    for (let i = 0; i < buf.length; i++) for (const c of [0, 1]) v.setInt16(44 + i * 4 + c * 2, Math.max(-1, Math.min(1, chans[c][i])) * 32767, true);
    const bytes = new Uint8Array(v.buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    result.wav = btoa(s);
  }
  return result;
}

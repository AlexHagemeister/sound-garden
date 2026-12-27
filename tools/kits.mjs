// Makes the sampled drum kits, public/kits/, from Alex's own sample folder: one file of sounds, and a list of what is where in it.
// Only needed after changing a pick or the mix below.
//   npm run kits                          (SAMPLES=<folder> if they are somewhere else)
// It also mixes them: each drum is as loud as MIX says, whatever its sample was, so a new pick needs no levels by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FROM = process.env.SAMPLES ?? path.join(os.homedir(), 'Music/Samples/SAMPLE PACKS/Drum Machines');
const OUT = new URL('../public/kits/', import.meta.url);
// How loud each drum is: its loudest moment, as heard (K-weighted, over about an eighth of a second), in dB. This is the balance of a kit.
const MIX = { kick: -11, snare: -17, clap: -19, hat: -29, open: -24, shaker: -29, lowtom: -17, hightom: -17.5, rim: -24 };
const DRUMS = Object.keys(MIX);
const L = 'Linn LinnDrum/', R8 = 'Roland TR-808/', R9 = 'Roland TR-909/', O = 'Oberheim DMX/', S = 'Emu SP12/', M = 'Akai MPC-60/', shaker = `${L}Percussion/Cabasa`;
// Alex's picks, 2026-12-27, in the order of MIX.
const KITS = {
  'TR-808': [`${R8}Bassdrum-05`, `${R8}Snaredrum`, `${R8}Clap`, `${R8}Hat Closed`, `${R8}Hat Open`, `${R8}Cabasa`, `${R8}Tom L`, `${R8}Tom H`, `${R8}Claves`],
  'TR-909': [`${R9}Bassdrum-02`, `${R9}naredrum`, `${R9}Clap`, `${R9}Hat Closed`, `${R9}Hat Open`, `${R8}Cabasa`, `${R9}Tom L`, `${R9}Tom H`, `${R9}Rimhot`],
  LinnDrum: [`${L}Bassdrums/Bassdrum`, `${L}Snaredrums/Snarderum-03`, `${L}Percussion/Clap`, `${L}Cymbals/Hat Closed-03`, `${L}Cymbals/Hat Open`, shaker, `${L}Percussion/Tom L-01`, `${L}Percussion/Tom H-01`, `${L}Snaredrums/Sidestick-01`],
  DMX: [`${O}Bassdrum-01`, `${O}Snaredrum-02`, `${O}Clap`, `${O}Hat Closed`, `${O}Hat Open`, `${O}Cabasa`, `${O}Tom L`, `${O}Tom H`, `${O}Rim Shot`],
  'SP-12': [`${S}BASSDRUM/Bassdrum-08`, `${S}SNARES/Snaredrum-04`, `${S}Percussion/Clap`, `${S}Cymbals/Hat Closed-01`, `${S}Cymbals/Hhopen1`, shaker, `${S}Toms/Tom L-02`, `${S}Toms/Tom H-02`, `${S}SNARES/Rim Shot-01`],
  'MPC-60': [`${M}Bassdrum`, `${M}Snare 2`, `${M}Clap`, `${M}Closed Hat`, `${M}Open Hat`, shaker, `${M}Tom L`, `${M}Tom H`, `${M}Rim Gated`],
};
// what is left to even out once they play a beat in the band (npm run mix with KIT=), in dB: a whole kit, or one of its drums
const EVEN = { 'TR-909': { all: -0.7 }, LinnDrum: { all: 1 }, DMX: { all: 0.7 }, 'SP-12': { all: -1.2, hat: -1.5 }, 'MPC-60': { all: 0.7 } };

// What a sample needs before it sits in the mix. Alex, 2026-12-27: the 909's kick was "big" and "woofy", the SP-12's first pick "too aggressive".
// The kicks he likes (LinnDrum, DMX, MPC-60) are gone in 50 ms, with little at 130 to 300 Hz and a click on top.
// fade: seconds it falls away over, from `hold` on. eq: [kind, Hz, dB].
const SHAPE = { 'TR-909': { kick: { hold: 0.038, fade: 0.022, eq: [['peak', 200, -12], ['peak', 62, 8], ['shelf', 3000, 12]] } } };

/** A 16-bit WAV: its samples (channels interleaved) and shape. */
function read(file) {
  const b = fs.readFileSync(file);
  let fmt = null;
  for (let i = 12; i + 8 <= b.length;) {
    const id = b.toString('latin1', i, i + 4), size = b.readUInt32LE(i + 4);
    if (id === 'fmt ') fmt = { channels: b.readUInt16LE(i + 10), rate: b.readUInt32LE(i + 12), bits: b.readUInt16LE(i + 22) };
    if (id === 'data') {
      if (fmt?.bits !== 16 || fmt.rate !== 44100) throw new Error(`${file}: only 16-bit WAVs at 44.1 kHz`);
      const n = Math.min(size, b.length - i - 8) >> 1;
      return { ...fmt, data: Int16Array.from({ length: n - (n % fmt.channels) }, (_, k) => b.readInt16LE(i + 8 + k * 2)) };
    }
    i += 8 + size + (size & 1);
  }
  throw new Error(`${file}: no sound in it`);
}
function write({ channels, rate, data }) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length * 2, 40);
  return Buffer.concat([h, Buffer.from(data.buffer, data.byteOffset, data.byteLength)]);
}
/** Without the silence in front, which would make it late. */
function trim({ channels, rate, data, ...rest }) {
  const peak = data.reduce((m, x) => Math.max(m, Math.abs(x)), 0), first = Math.floor(data.findIndex(x => Math.abs(x) > peak * 0.02) / channels);
  return { channels, rate, ...rest, data: data.slice(Math.max(0, first - Math.round(rate * 0.001)) * channels) };
}
function shape(wav, { hold, fade, eq }) {
  const { channels: ch, rate, data } = wav, x = Float64Array.from(data, (v, i) => v * Math.exp(-Math.max(0, Math.floor(i / ch) / rate - hold) / fade));
  for (const [kind, hz, dB] of eq) {               // the Audio EQ Cookbook's peak (an octave and a half wide) and high shelf
    const A = 10 ** (dB / 40), w = (2 * Math.PI * hz) / rate, cos = Math.cos(w), al = Math.sin(w) / (kind === 'peak' ? 2 : Math.SQRT2), r = 2 * Math.sqrt(A) * al;
    const [b0, b1, b2, a0, a1, a2] = kind === 'peak' ? [1 + al * A, -2 * cos, 1 - al * A, 1 + al / A, -2 * cos, 1 - al / A]
      : [A * (A + 1 + (A - 1) * cos + r), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - r), A + 1 - (A - 1) * cos + r, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - r];
    for (let c = 0; c < ch; c++) {
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = c; i < x.length; i += ch) { const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y; }
    }
  }
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return { ...wav, data: Int16Array.from(x, v => Math.round((v / peak) * 32000)) };
}
// K-weighting (ITU-R BS.1770), its two filters worked out for 44.1 kHz
const HEAD = [1.5308412300, -2.6509799952, 1.1690790799, -1.6636551133, 0.7125954280], LOW = [1, -2, 1, -1.9891696736, 0.9891990357];
/** How loud it is at its loudest moment, in dB, and its peak. */
function measure({ channels, rate, data }) {
  const frames = data.length / channels, power = new Float64Array(frames);
  for (let c = 0; c < channels; c++) {
    let d = Float64Array.from({ length: frames }, (_, i) => data[i * channels + c] / 32768);
    for (const [b0, b1, b2, a1, a2] of [HEAD, LOW]) {
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      d = d.map(x => { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; });
    }
    d.forEach((x, i) => { power[i] += (x * x) / channels; });
  }
  const a = 1 - Math.exp(-1 / (rate * 0.125));
  let y = 0, best = 0;
  for (const p of power) { y += a * (p - y); best = Math.max(best, y); }
  return { loud: 10 * Math.log10(best), peak: 20 * Math.log10(data.reduce((m, x) => Math.max(m, Math.abs(x)), 0) / 32768) };
}

if (!fs.existsSync(FROM)) { console.error(`No samples at ${FROM}. Set SAMPLES=<folder>.`); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const list = [], sounds = [];
let at = 0;
console.log(['', ...DRUMS].map(x => x.padEnd(9)).join(''), ' gain/peak, dB');
for (const [name, picks] of Object.entries(KITS)) {
  const drums = {}, row = [];
  picks.forEach((pick, i) => {
    const drum = DRUMS[i], how = SHAPE[name]?.[drum], raw = trim(read(path.join(FROM, `${pick}.wav`))), wav = how ? shape(raw, how) : raw;
    const { loud, peak } = measure(wav), b = write(wav);
    const up = MIX[drum] - loud + (EVEN[name]?.all ?? 0) + (EVEN[name]?.[drum] ?? 0);
    sounds.push(b);
    drums[drum] = { at, size: b.length, gain: +(10 ** (up / 20)).toFixed(3) };
    at += b.length;
    row.push(`${up.toFixed(0)}/${(peak + up).toFixed(0)}`);
  });
  list.push({ name, drums });
  console.log([name, ...row].map(x => x.padEnd(9)).join(''));
}
fs.writeFileSync(new URL('kits.bin', OUT), Buffer.concat(sounds));
fs.writeFileSync(new URL('kits.json', OUT), JSON.stringify(list, null, 1));
console.log(`${list.length} kits, ${(at / 1e6).toFixed(1)} MB, in public/kits/`);

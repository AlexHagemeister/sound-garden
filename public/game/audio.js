// The synth engine: per-instrument voices and a master chain, all WebAudio.
//
//   voices ─► instrument strip ─┬─► dry ───────────────────────────┐
//                               ├─► reverb send ─► convolver ───────┤
//                               └─► delay send ─► ping-pong delay ──┤ (and a little into the reverb)
//   pads, choir, bed ─► pad bus ─► chorus ─► dry
//   every kick ducks what hangs in the air, and nothing that is struck: pads and choir the most, then the reverb and the echoes
//   (left up, they would fill the hole), then arp and lead
//   bass: mids ─► dry; sub ─► dips on kicks ─► its own compressor ─► limiter, so it stays clean and pumps nothing
//   lead ─► ensemble ─► dry, and its own two echoes; its halo goes to the reverb only
//   mix ─► high-pass ─► air ─► tanh saturation ─► compressor ─► limiter ─► master fade ─► speakers
//
// Every play function takes an AudioContext time, so the band can schedule
// ahead and the whole thing can be rendered in an OfflineAudioContext to test.
import { mtof } from './music.js';

export function createEngine(ac, { bpm = 90 } = {}) {
  let beat = 60 / bpm;              // seconds per beat; setTempo changes it
  const MAX_VOICES = 110;
  const SWEEP_PEAK = 0.24;          // the noise between songs at its loudest, before ?riseLevel=
  let live = 0;
  let dropped = 0;

  const gain = (v = 1) => { const g = ac.createGain(); g.gain.value = v; return g; };
  const osc = (type, freq, detune = 0) => {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    return o;
  };
  const filter = (type, freq, q = 0.7) => {
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  };
  const panner = pan => {
    const p = ac.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    return p;
  };

  // ---- master chain ---------------------------------------------------------
  const master = gain(0.72);                       // the fade on vn.onEnd moves this
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20;
  limiter.attack.value = 0.001; limiter.release.value = 0.12;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20; comp.knee.value = 10; comp.ratio.value = 2.5;
  comp.attack.value = 0.012; comp.release.value = 0.28;
  const shaper = ac.createWaveShaper();
  shaper.curve = tanhCurve(1.6);
  shaper.oversample = '2x';
  const satIn = gain(0.55);
  const satOut = gain(0.95);
  const rumble = filter('highpass', 30, 0.6);
  const mix = gain(1);
  const air = filter('highshelf', 5500);           // a little sparkle on the hats, bells and plucks
  air.gain.value = 3;
  // the two filters song changes sweep over the music (`change`): wide open the rest of the time. The noise goes in after them
  const OPEN = 21000, SHUT = 16;
  const under = filter('lowpass', OPEN, 0.5), thin = filter('highpass', SHUT, 0.5);
  mix.connect(under).connect(thin).connect(rumble).connect(air).connect(satIn).connect(shaper).connect(satOut).connect(comp).connect(limiter).connect(master).connect(ac.destination);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 2048;
  master.connect(analyser);

  const dry = gain(1), front = gain(1);            // front: how near the band stands; it steps back into the reverb in a wash
  dry.connect(front).connect(mix);

  // What the kick ducks, and how far down: deep, by Alex's ear. They come back over most of a beat, at any tempo.
  const ducks = { pads: [gain(1), 0.01], wet: [gain(1), 0.35], arp: [gain(1), 0.42], lead: [gain(1), 0.5] };
  const duck = name => ducks[name][0];
  duck('wet').connect(mix);
  for (const name of ['pads', 'arp', 'lead']) duck(name).connect(dry);

  // reverb: a generated stereo impulse, darkening as it decays
  const revIn = gain(1);
  const revHp = filter('highpass', 280, 0.5);
  const conv = ac.createConvolver();
  conv.buffer = makeImpulse(ac, 4.6);
  const revOut = gain(0.85);
  revIn.connect(revHp).connect(conv).connect(revOut).connect(duck('wet'));

  // ping-pong delay, dotted eighth
  const dlyIn = gain(1);
  dlyIn.channelCount = 1; dlyIn.channelCountMode = 'explicit';
  const dlyHp = filter('highpass', 320, 0.5);
  const dL = ac.createDelay(2);
  const dR = ac.createDelay(2);
  dL.delayTime.value = beat * 0.75;
  dR.delayTime.value = beat * 0.75;
  const fbTone = filter('lowpass', 3400, 0.5);
  const fb = gain(0.42);
  const merge = ac.createChannelMerger(2);
  const dlyOut = gain(0.7);
  dlyIn.connect(dlyHp).connect(dL);
  dL.connect(merge, 0, 0);
  dL.connect(dR);
  dR.connect(merge, 0, 1);
  dR.connect(fbTone).connect(fb).connect(dL);
  merge.connect(dlyOut).connect(duck('wet'));
  dlyOut.connect(gain(0.3)).connect(revIn);

  // the band thrown into the reverb and the echo, at a song change
  const drown = gain(0), throw_ = gain(0);
  dry.connect(drown).connect(revIn);
  dry.connect(throw_).connect(dlyIn);

  // pad bus: stereo chorus
  const padIn = gain(1);
  const chorusOut = gain(1);
  padIn.connect(gain(0.72)).connect(chorusOut);
  const chMerge = ac.createChannelMerger(2);
  const lfos = [];
  for (const side of [0, 1]) {
    const d = ac.createDelay(0.1);
    d.delayTime.value = 0.016 + side * 0.008;
    const lfo = osc('sine', 0.19 + side * 0.09);
    const depth = gain(0.0042);
    lfo.connect(depth).connect(d.delayTime);
    lfo.start();
    lfos.push(lfo);
    padIn.connect(d).connect(chMerge, 0, side);
  }
  chMerge.connect(gain(0.6)).connect(chorusOut);
  chorusOut.connect(duck('pads'));

  // The lead's own space: an ensemble that is always turning, and two echoes a little apart in time, one each side, that hand
  // the sound across to each other, darker every time.
  const leadIn = gain(1);
  leadIn.connect(gain(0.8)).connect(duck('lead'));
  const ensemble = ac.createChannelMerger(2);
  for (const [side, delay, rate] of [[0, 0.011, 0.31], [1, 0.017, 0.43], [0, 0.023, 0.67], [1, 0.027, 0.53]]) {
    const d = ac.createDelay(0.1), lfo = osc('sine', rate), depth = gain(0.0022);
    d.delayTime.value = delay;
    lfo.connect(depth).connect(d.delayTime);
    lfo.start();
    lfos.push(lfo);
    leadIn.connect(d).connect(ensemble, 0, side);
  }
  ensemble.connect(gain(0.36)).connect(duck('lead'));
  const ECHOES = [0.75, 1];                        // in beats
  const echoIn = gain(0.5), echoHp = filter('highpass', 300, 0.5), echoSides = ac.createChannelMerger(2), echoOut = gain(0.62);
  echoIn.channelCount = 1; echoIn.channelCountMode = 'explicit';
  leadIn.connect(echoIn).connect(echoHp);
  const echoes = ECHOES.map((beats, side) => {
    const d = ac.createDelay(4), dark = filter('lowpass', 3000, 0.4), back = gain(0.5);
    d.delayTime.value = beat * beats;
    d.connect(dark).connect(back);
    dark.connect(echoSides, 0, side);
    echoHp.connect(d);
    return { d, back };
  });
  echoes[0].back.connect(echoes[1].d);
  echoes[1].back.connect(echoes[0].d);
  echoSides.connect(echoOut).connect(duck('lead'));
  echoOut.connect(gain(0.45)).connect(revIn);

  // The bass's sub goes round the saturation and the compressor: through them it would dirty and pump
  // everything else. Its own compressor keeps several basses from piling up, and holds it back the same 6 ms the
  // main one does, so the two halves of the bass stay together. The kick dips it a little.
  const subDuck = gain(1);
  const subComp = ac.createDynamicsCompressor();
  subComp.threshold.value = -14; subComp.knee.value = 6; subComp.ratio.value = 12;
  subComp.attack.value = 0.02; subComp.release.value = 0.15;
  const subOut = gain(0.4);
  subDuck.connect(subComp).connect(subOut).connect(limiter);
  const drive = tanhCurve(1.5);                    // warms the bass's mids

  const bassTone = filter('peaking', 750, 0.8);     // the bass sounds as if through its nose without this scoop
  bassTone.gain.value = -6;
  bassTone.connect(dry);

  // ---- instrument strips --------------------------------------------------------
  function strip(level, rev, dly, bus = dry) {
    const g = gain(level);
    if (bus) g.connect(bus);
    if (rev) g.connect(gain(rev)).connect(revIn);
    if (dly) g.connect(gain(dly)).connect(dlyIn);
    return g;
  }
  const S = {
    // the three that pluck and ring sit back in the room: they are heard first at any level
    bells: strip(0.55, 0.55, 0.52),
    pluck: strip(0.8, 0.42, 0.62),
    arp: strip(0.78, 0.4, 0.62, duck('arp')),
    bass: strip(1.3, 0.03, 0, bassTone),
    bassSub: strip(0.76, 0, 0, subDuck),
    drums: strip(0.85, 0.07, 0.03),
    drumsWet: strip(0.8, 0.26, 0.07),
    pads: strip(0.85, 0.62, 0.14, padIn),
    padsHalo: strip(1, 1, 0, null),                // only its echo in the room is heard
    choir: strip(0.8, 0.55, 0.16, padIn),
    sing: strip(0.8, 0.85, 0.12, leadIn),
    singHalo: strip(1, 1, 0, null),                // only its echo in the room is heard
    bed: strip(0.42, 0.6, 0.05, padIn),
    sweep: strip(1, 0.5, 0, rumble),
  };

  // shared white noise
  const noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 1.5), ac.sampleRate);
  {
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const noise = () => { const s = ac.createBufferSource(); s.buffer = noiseBuf; return s; };

  // ---- voice bookkeeping ------------------------------------------------------
  // Start every source at t0, stop at t1 (left out: whoever holds it stops it), and disconnect the voice's nodes when done.
  function run(nodes, sources, t0, t1) {
    live++;
    let ended = false;
    sources[0].onended = () => {
      if (ended) return;
      ended = true;
      live--;
      for (const n of nodes) { try { n.disconnect(); } catch { /* already gone */ } }
    };
    for (const s of sources) {
      if (s.buffer) s.start(t0, Math.random() * 0.9, Math.max(0.01, t1 - t0));
      else { s.start(t0); if (t1 != null) s.stop(t1); }
    }
  }
  const full = () => { if (live >= MAX_VOICES) { dropped++; return true; } return false; };
  const env = (param, t, peak, attack, tau) => {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.setTargetAtTime(0, t + attack, tau);
  };
  const releaseAt = (param, t, tau) => {
    param.cancelScheduledValues(t);
    param.setTargetAtTime(0, t, tau);
  };

  // ---- one-shot instruments ------------------------------------------------------
  // FM bells: a glassy 1:3.5 pair plus a 1:1 tine for the strike.
  function bell(midi, t, { vel = 1, pan = 0 } = {}) {
    if (full()) return;
    const f = mtof(midi);
    const end = t + 3.6;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(S.bells);
    const c1 = osc('sine', f);
    const m1 = osc('sine', f * 3.5);
    const i1 = gain(0);
    m1.connect(i1).connect(c1.frequency);
    i1.gain.setValueAtTime(f * 2.2 * vel, t);
    i1.gain.setTargetAtTime(f * 0.15, t, 0.3);
    c1.connect(amp);
    const c2 = osc('sine', f, 4);
    const m2 = osc('sine', f);
    const i2 = gain(0);
    const a2 = gain(0);
    m2.connect(i2).connect(c2.frequency);
    i2.gain.setValueAtTime(f * 1.4, t);
    i2.gain.setTargetAtTime(0, t, 0.05);
    c2.connect(a2).connect(amp);
    env(a2.gain, t, 0.6, 0.002, 0.35);
    env(amp.gain, t, 0.15 * vel, 0.003, 0.8);
    run([amp, p, c1, m1, i1, c2, m2, i2, a2], [c1, m1, c2, m2], t, end);
  }

  // Filtered pluck with a woody marimba overtone.
  function pluck(midi, t, { vel = 1, pan = 0 } = {}) {
    if (full()) return;
    const f = mtof(midi);
    const end = t + 1.8;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(S.pluck);
    const s1 = osc('sawtooth', f, -8);
    const s2 = osc('sawtooth', f, 8);
    const lp = filter('lowpass', 1000, 4);
    lp.frequency.setValueAtTime(Math.min(12000, f * 14), t);
    lp.frequency.setTargetAtTime(f * 1.5, t, 0.09);
    s1.connect(lp); s2.connect(lp);
    lp.connect(amp);
    const body = osc('sine', f);
    const bodyG = gain(0);
    body.connect(bodyG).connect(amp);
    env(bodyG.gain, t, 0.9, 0.002, 0.35);
    const tick = osc('sine', f * 3.98);
    const tickG = gain(0);
    tick.connect(tickG).connect(amp);
    env(tickG.gain, t, 0.35, 0.001, 0.035);
    env(amp.gain, t, 0.1 * vel, 0.003, 0.3);
    run([amp, p, s1, s2, lp, body, bodyG, tick, tickG], [s1, s2, body, tick], t, end);
  }

  // Arp lead: square + saw through an enveloped low-pass.
  function lead(midi, t, { vel = 1, pan = 0, bright = 0.5, len = 0.12 } = {}) {
    if (full()) return;
    const f = mtof(midi);
    const end = t + len + 0.6;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(S.arp);
    const a = osc('square', f);
    const b = osc('sawtooth', f, 7);
    const lp = filter('lowpass', 1000, 5);
    lp.frequency.setValueAtTime(Math.min(13000, f * (3 + bright * 12)), t);
    lp.frequency.setTargetAtTime(Math.min(8000, f * 1.3 + 500 * bright), t, 0.07);
    a.connect(lp); b.connect(lp);
    lp.connect(amp);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.055 * vel, t + 0.004);
    amp.gain.setTargetAtTime(0.035 * vel, t + 0.004, 0.06);
    amp.gain.setTargetAtTime(0, t + len, 0.06);
    run([amp, p, a, b, lp], [a, b], t, end);
  }

  // Bass: a clean sine for the weight, and a warm, softly driven tone above it for the note you can hear on any speaker.
  // One note at a time per owner. It lasts `len` seconds, or with len null until release(at).
  const lastBass = new Map();
  const hum = gain(1);
  hum.connect(S.bed);
  function bass(midi, t, { vel = 1, len = beat * 0.95, owner = 'house' } = {}) {
    const prev = lastBass.get(owner), swap = prev?.until > t;
    if (swap) prev.end(t, 0.008);                  // before anything can refuse this note: nobody else will end that one
    else if (full()) return null;
    const f = mtof(midi);
    const subOf = f => (f > 82 ? f / 2 : f);
    // the sub: a very short fall in pitch and a loud first tenth of a second give it punch
    // High notes get theirs an octave down, so every pad has weight under it.
    const fSub = subOf(f);
    const sub = osc('sine', fSub);
    sub.frequency.setValueAtTime(fSub * 2.2, t);
    sub.frequency.setTargetAtTime(fSub, t, 0.006);
    const low = gain(0);
    sub.connect(low).connect(S.bassSub);
    // the mids: the note and its octave as sines for body, with a little saw for edge, softly driven. The filter only relaxes,
    // with no resonance: a wide sweep says "bow". The high-pass leaves the low end to the sub
    const s1 = osc('sine', f);
    const oct = osc('sine', f * 2);
    const octG = gain(0.5);
    const s2 = osc('sawtooth', f, 4);
    const edge = gain(0.22);
    const lp = filter('lowpass', 800, 0.5);
    lp.frequency.setValueAtTime(f * 9 + 500, t);
    lp.frequency.setTargetAtTime(f * 6 + 300, t, 0.05);
    const sh = ac.createWaveShaper();
    sh.curve = drive;
    const hp = filter('highpass', 95, 0.6);
    const mid = gain(0);
    s1.connect(lp); oct.connect(octG).connect(lp); s2.connect(edge).connect(lp);
    lp.connect(sh).connect(hp).connect(mid).connect(S.bass);
    for (const [g, peak, hold, tau] of [[low.gain, 0.62, 0.34, 0.07], [mid.gain, 0.3, 0.15, 0.06]]) {
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(peak * vel, t + 0.005);
      g.setTargetAtTime(hold * vel, t + 0.005, tau);
    }
    const sources = [sub, s1, oct, s2];
    run([low, octG, edge, lp, sh, hp, mid, ...sources], sources, t);
    const v = {
      until: Infinity,                             // when it is over; a held one doesn't know yet
      end(at, tau) {
        for (const a of [low, mid]) releaseAt(a.gain, at, tau);
        for (const s of sources) s.stop(at + tau * 8);
        v.until = at + tau * 5;
      },
    };
    lastBass.set(owner, v);
    s1.onended = () => { if (lastBass.get(owner) === v) lastBass.delete(owner); };
    // the bed hums the same root, and two sines that close beat against each other: it steps back while the bass plays
    hum.gain.cancelScheduledValues(t);
    hum.gain.setTargetAtTime(0.12, t, 0.03);
    const release = at => {
      if (v.until < Infinity) return;              // another note has taken its place
      v.end(at, 0.06);
      const over = Math.max(...[...lastBass.values()].map(x => x.until));
      if (over < Infinity) { hum.gain.cancelScheduledValues(over); hum.gain.setTargetAtTime(1, over, 0.5); }
    };
    if (len != null) release(t + len);
    return {
      release,
      /** Go to another note at `at`, instead of anything planned from then on. */
      setNote(m, at, glide = 0.03) {
        const to = mtof(m);
        this.stay(at);
        for (const [o, f] of [[sub, subOf(to)], [s1, to], [oct, to * 2], [s2, to]]) o.frequency.setTargetAtTime(f, at, glide);
        lp.frequency.setTargetAtTime(to * 6 + 300, at, glide);
      },
      /**
       * Forget any setNote from `at` on. The same grid step comes out up to a fraction of a millisecond apart each time it is
       * worked out, because the audio clock is followed, not read; so a little before `at` counts as `at`.
       */
      stay(at) { for (const n of [lp, ...sources]) n.frequency.cancelScheduledValues(Math.max(0, at - 0.01)); },
    };
  }

  // ---- drums -------------------------------------------------------------------------
  function duckAt(t) {
    for (const [g, low] of Object.values(ducks)) {
      g.gain.setTargetAtTime(low, t, 0.005);
      g.gain.setTargetAtTime(1, t + 0.05, beat * 0.24);
    }
    subDuck.gain.setTargetAtTime(0.45, t, 0.004);
    subDuck.gain.setTargetAtTime(1, t + 0.06, 0.06);
  }

  function noiseHit(t, dest, { type = 'highpass', freq = 6000, q = 0.7, peak = 0.3, attack = 0.001, tau = 0.03, pan = 0, dur = null }) {
    const n = noise();
    const f = filter(type, freq, q);
    const a = gain(0);
    const p = panner(pan);
    n.connect(f).connect(a).connect(p).connect(dest);
    env(a.gain, t, peak, attack, tau);
    run([n, f, a, p], [n], t, t + (dur ?? attack + tau * 6));
  }

  // Sampled kits (tools/kits.mjs), by name: { kick: { buffer, gain }, … }. Decoded before they are ever played.
  const kits = new Map();
  // A hat shuts every open one before it. Loops are said well ahead and taps are not, so hits come in any order: each open hat keeps
  // the time it is shut, and the hats still to come are remembered for an open one said after them.
  let opens = [], hats = [];
  function hatAt(t, opened) {
    const shut = (o, at) => { o.shut = at; o.gain.cancelScheduledValues(at); o.gain.setTargetAtTime(0, at, 0.008); };
    for (const o of opens) if (o.at < t - 0.002 && t < o.shut) shut(o, t);
    hats = [...hats.filter(x => x > ac.currentTime), t];
    if (!opened) return;
    opens.push(opened);
    const next = Math.min(...hats.filter(x => x > t + 0.002));
    if (next < Infinity) shut(opened, next);
  }
  function sample(kind, { buffer, gain: level }, t, vel, pan) {
    const s = ac.createBufferSource(), a = gain(level * vel), p = panner(pan);
    s.buffer = buffer;
    s.connect(a).connect(p).connect(['kick', 'hat', 'open', 'shaker'].includes(kind) ? S.drums : S.drumsWet);
    const opened = kind === 'open' ? { at: t, gain: a.gain, shut: Infinity } : null;
    if (kind === 'hat' || opened) hatAt(t, opened);
    live++;
    s.onended = () => { live--; if (opened) opens = opens.filter(o => o !== opened); for (const n of [s, a, p]) n.disconnect(); };
    s.start(t);
    if (kind === 'kick') duckAt(t);
  }

  /** kit: the name of a sampled one. Without it, or a drum it lacks, the garden's own. */
  function drum(kind, t, { vel = 1, pan = 0, kit = null } = {}) {
    if (full() && kind !== 'kick') return;
    const hit = kits.get(kit)?.[kind];
    if (hit) return sample(kind, hit, t, vel, pan);
    if (kind === 'kick') {
      const o = osc('sine', 150);
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.13);
      const a = gain(0);
      o.connect(a).connect(S.drums);
      a.gain.setValueAtTime(0, t);
      a.gain.linearRampToValueAtTime(0.85 * vel, t + 0.002);
      a.gain.setTargetAtTime(0, t + 0.03, 0.11);
      run([o, a], [o], t, t + 0.65);
      noiseHit(t, S.drums, { freq: 1600, peak: 0.12 * vel, tau: 0.006 });
      duckAt(t);
    } else if (kind === 'snare') {
      noiseHit(t, S.drumsWet, { type: 'bandpass', freq: 2600, q: 0.6, peak: 0.5 * vel, tau: 0.065, pan });
      const o = osc('triangle', 190);
      o.frequency.setValueAtTime(190, t);
      o.frequency.exponentialRampToValueAtTime(150, t + 0.06);
      const a = gain(0);
      o.connect(a).connect(S.drumsWet);
      env(a.gain, t, 0.35 * vel, 0.001, 0.045);
      run([o, a], [o], t, t + 0.35);
    } else if (kind === 'clap') {
      const n = noise();
      const f = filter('bandpass', 1250, 1.3);
      const a = gain(0);
      const p = panner(pan - 0.15);
      n.connect(f).connect(a).connect(p).connect(S.drumsWet);
      const g = a.gain;
      g.setValueAtTime(0, t);
      for (const k of [0, 0.011, 0.022]) {
        g.setValueAtTime(1.1 * vel, t + k);
        g.setTargetAtTime(0.05, t + k + 0.0005, 0.0035);
      }
      g.setValueAtTime(1 * vel, t + 0.033);
      g.setTargetAtTime(0, t + 0.034, 0.07);
      run([n, f, a, p], [n], t, t + 0.5);
    } else if (kind === 'hat' || kind === 'open') {
      noiseHit(t, S.drums, { freq: 7600, q: 0.8, peak: 0.28 * vel, tau: kind === 'hat' ? 0.016 : 0.11, pan: pan + 0.25 });
    } else if (kind === 'shaker') {
      noiseHit(t, S.drums, { type: 'bandpass', freq: 7200, q: 1.1, peak: 0.36 * vel, attack: 0.014, tau: 0.028, pan: pan - 0.3 });
    } else if (kind === 'lowtom' || kind === 'hightom') {
      const [f0, f1] = kind === 'lowtom' ? [125, 82] : [200, 135];
      const o = osc('sine', f0);
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + 0.2);
      const a = gain(0);
      const p = panner(kind === 'lowtom' ? pan - 0.3 : pan + 0.3);
      o.connect(a).connect(p).connect(S.drumsWet);
      env(a.gain, t, 0.55 * vel, 0.002, 0.13);
      run([o, a, p], [o], t, t + 0.9);
      noiseHit(t, S.drumsWet, { type: 'bandpass', freq: f0 * 4, q: 1, peak: 0.08 * vel, tau: 0.02 });
    } else if (kind === 'rim') {
      const o = osc('triangle', 1650);
      const a = gain(0);
      const p = panner(pan + 0.1);
      o.connect(a).connect(p).connect(S.drumsWet);
      env(a.gain, t, 0.35 * vel, 0.0008, 0.012);
      run([o, a, p], [o], t, t + 0.12);
      noiseHit(t, S.drumsWet, { type: 'bandpass', freq: 3200, q: 2, peak: 0.16 * vel, tau: 0.008, pan });
    }
  }

  // ---- held voices -----------------------------------------------------------------
  // Detuned-saw pad: notes glide when the chord changes, x opens the filter.
  const cutoff = b => 260 * 2 ** (Math.max(0, Math.min(1, b)) * 4.4);
  function padVoice(midis, t, { pan = 0, bright = 0.5, level = 1, dest = S.pads, attack = 0.5 } = {}) {
    live++;
    const amp = gain(0);
    const p = panner(pan);
    const lp = filter('lowpass', cutoff(bright), 0.9);
    const lfo = osc('sine', 0.11 + Math.random() * 0.1);
    const lfoG = gain(380);
    lfo.connect(lfoG).connect(lp.detune);
    lp.connect(amp).connect(p).connect(dest);
    const per = gain(1 / Math.sqrt(midis.length * 2));
    per.connect(lp);
    const oscs = [];
    for (const m of midis) {
      for (const d of [-11, 10]) {
        const o = osc('sawtooth', mtof(m), d + (Math.random() - 0.5) * 6);
        o.connect(per);
        o.start(t);
        oscs.push(o);
      }
    }
    lfo.start(t);
    amp.gain.setValueAtTime(0, t);
    amp.gain.setTargetAtTime(0.16 * level, t, attack / 3);
    let released = false;
    return {
      setNotes(ms, at, glide = 0.07) {
        ms.forEach((m, i) => {
          for (const k of [0, 1]) oscs[i * 2 + k]?.frequency.setTargetAtTime(mtof(m), at, glide);
        });
      },
      setBright(b, at) { lp.frequency.setTargetAtTime(cutoff(b), at, 0.09); },
      release(at, tau = 0.7) {
        if (released) return;
        released = true;
        releaseAt(amp.gain, at, tau);
        const stop = at + tau * 7;
        for (const o of oscs) o.stop(stop);
        lfo.stop(stop);
        lfo.onended = () => {
          live--;
          for (const n of [amp, p, lp, lfoG, per, lfo, ...oscs]) { try { n.disconnect(); } catch { /* gone */ } }
        };
      },
    };
  }

  // The pad people hold. Under each note three saws, one to each side and one in the middle, that two slow tides pull apart and
  // together, with an octave over them; a warm octave under the lowest; breath; and a halo of pure tones that goes only to the reverb.
  // Two filters in a row, dark at the start and opening like a flower, then drifting. x is how far they open.
  // How many held at once get all that, and how many still sounding, the ones let go and dying away included: among more nobody hears
  // it, and thirty would choke the machine. One person tapping fast has about eleven sounding.
  const FULL_PADS = 6, FULL_SOUNDING = 14;
  let padsHeld = 0, padsSounding = 0;
  function richPad(midis, t, { pan = 0, bright = 0.5, attack = 0.4 } = {}) {
    if (padsHeld >= FULL_PADS || padsSounding >= FULL_SOUNDING) return padVoice(midis, t, { pan, bright });
    padsHeld++; padsSounding++; live++;
    const nodes = [], moving = [], voices = [];    // voices: [param, which note, times it]
    const keep = n => { nodes.push(n); return n; }, own = v => keep(gain(v));
    const start = o => { keep(o); moving.push(o); o.start(t); return o; };
    const lp1 = keep(filter('lowpass', cutoff(bright) * 1.35, 1.1)), lp2 = keep(filter('lowpass', cutoff(bright) * 2.6, 0.5));
    const low = keep(filter('highpass', 95, 0.5)), amp = own(0), halo = own(0), p = keep(panner(pan * 0.5)), haloP = keep(panner(-pan * 0.5));
    lp1.connect(lp2).connect(low).connect(amp).connect(p).connect(S.pads);
    halo.connect(haloP).connect(S.padsHalo);
    // left, middle, right; the two sides lean against each other
    const sides = [-0.85, 0, 0.85].map(side => { const g = own(1), q = keep(panner(side)); g.connect(q).connect(lp1); return g; });
    const tides = [[0.13, 5], [0.21, -5]].map(([rate, cents]) => { const d = own(cents); start(osc('sine', rate + Math.random() * 0.06)).connect(d); return d; });
    const sway = own(0.22), sway2 = own(-1);
    start(osc('sine', 0.17 + Math.random() * 0.05)).connect(sway).connect(sides[0].gain);
    sway.connect(sway2);                           // (turned over)
    sway2.connect(sides[2].gain);
    const add = (type, i, times, cents, level, to, tide) => {
      const o = osc(type, mtof(midis[i]) * times, cents + (Math.random() - 0.5) * 4), g = own(level);
      o.connect(g).connect(to);
      tide?.connect(o.detune);
      start(o);
      voices.push([o.frequency, i, times]);
    };
    midis.forEach((m, i) => {
      add('sawtooth', i, 1, -13, 0.2, sides[0], tides[0]);
      add('sawtooth', i, 1, 0, 0.15, sides[1], null);
      add('sawtooth', i, 1, 12, 0.2, sides[2], tides[1]);
      add('sawtooth', i, 2, i % 2 ? 7 : -7, 0.055, sides[i % 2 ? 0 : 2], tides[i % 2]);
    });
    add('triangle', 0, 0.5, 0, 0.17, low, null);
    for (const i of [midis.length - 1, midis.length - 2]) add('sine', i, 2, 0, 0.5, halo, tides[i % 2]);
    // the flower opens, then drifts
    for (const lp of [lp1, lp2]) {
      lp.detune.setValueAtTime(-1900, t);
      lp.detune.setTargetAtTime(500, t, 0.3);
      lp.detune.setTargetAtTime(0, t + 0.8, 1);
    }
    const drift = own(420);
    start(osc('sine', 0.09 + Math.random() * 0.06)).connect(drift).connect(lp1.detune);
    drift.connect(lp2.detune);
    const n = noise(), airBand = keep(filter('bandpass', 5200, 0.6)), breath = own(0.012 + 0.03 * bright);
    n.loop = true;
    n.connect(airBand).connect(breath).connect(amp);
    start(n);
    amp.gain.setValueAtTime(0, t);
    amp.gain.setTargetAtTime(0.2, t, attack / 3);
    halo.gain.setValueAtTime(0, t);
    halo.gain.setTargetAtTime(0.03, t + 0.2, 0.9);
    let released = false;
    return {
      setNotes(ms, at, glide = 0.07) { for (const [f, i, times] of voices) if (ms[i] != null) f.setTargetAtTime(mtof(ms[i]) * times, at, glide); },
      setBright(b, at) {
        lp1.frequency.setTargetAtTime(cutoff(b) * 1.35, at, 0.09);
        lp2.frequency.setTargetAtTime(cutoff(b) * 2.6, at, 0.09);
        breath.gain.setTargetAtTime(0.012 + 0.03 * b, at, 0.2);
      },
      release(at, tau = 0.95) {
        if (released) return;
        released = true;
        padsHeld--;
        releaseAt(amp.gain, at, tau);
        releaseAt(halo.gain, at, tau);
        for (const o of moving) o.stop(at + tau * 7);
        moving[0].onended = () => {
          live--; padsSounding--;
          for (const x of nodes) { try { x.disconnect(); } catch { /* gone */ } }
        };
      },
    };
  }

  // Formant choir: saws through three band-pass formants; x morphs oo → oh → ah → eh → ee.
  const VOWELS = [
    [325, 700, 2700], [450, 800, 2830], [800, 1150, 2900], [400, 1900, 2750], [290, 2200, 2950],
  ];
  const vowelAt = x => {
    const v = Math.max(0, Math.min(0.999, x)) * (VOWELS.length - 1);
    const i = Math.floor(v), k = v - i;
    return VOWELS[i].map((f, j) => f + (VOWELS[i + 1][j] - f) * k);
  };
  function choirVoice(midi, harmony, t, { pan = 0, vowel = 0.5, level = 1, dest = S.choir, attack = 0.25 } = {}) {
    live++;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(dest);
    const src = gain(1);
    const vib = osc('sine', 4.8 + Math.random() * 0.6);
    const vibG = gain(0);
    vib.connect(vibG);
    vibG.gain.setValueAtTime(0, t);
    vibG.gain.linearRampToValueAtTime(16, t + 0.8);
    const oscs = [];
    const add = (m, d, g) => {
      const o = osc('sawtooth', mtof(m), d);
      const og = gain(g);
      vibG.connect(o.detune);
      o.connect(og).connect(src);
      o.start(t);
      oscs.push({ o, og });
    };
    add(midi, -6, 0.5); add(midi, 7, 0.5);
    add(harmony, -4, 0.32); add(harmony, 5, 0.32);
    const fs = vowelAt(vowel);
    const formants = fs.map((f, i) => {
      const bp = filter('bandpass', f, [7, 11, 13][i]);
      const g = gain([1, 0.55, 0.28][i]);
      src.connect(bp).connect(g).connect(amp);
      return { bp, g };
    });
    vib.start(t);
    amp.gain.setValueAtTime(0, t);
    amp.gain.setTargetAtTime(0.55 * level, t, attack);
    let released = false;
    return {
      setNotes([m, h], at, glide = 0.06) {
        oscs[0].o.frequency.setTargetAtTime(mtof(m), at, glide);
        oscs[1].o.frequency.setTargetAtTime(mtof(m), at, glide);
        oscs[2].o.frequency.setTargetAtTime(mtof(h), at, glide);
        oscs[3].o.frequency.setTargetAtTime(mtof(h), at, glide);
      },
      setVowel(x, at) {
        vowelAt(x).forEach((f, i) => formants[i].bp.frequency.setTargetAtTime(f, at, 0.07));
      },
      release(at, tau = 0.45) {
        if (released) return;
        released = true;
        releaseAt(amp.gain, at, tau);
        const stop = at + tau * 7;
        for (const { o } of oscs) o.stop(stop);
        vib.stop(stop);
        vib.onended = () => {
          live--;
          const nodes = [amp, p, src, vib, vibG, ...oscs.flatMap(x => [x.o, x.og]), ...formants.flatMap(x => [x.bp, x.g])];
          for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } }
        };
      },
    };
  }

  // The lead: one sustained voice for each player, gliding from note to note. x (`tone`) takes it from plain to bright, in a way
  // of its own for each sound. Nothing in it stands still: a slow tide pulls the layers apart and together, another breathes with
  // the filters, and the vibrato comes in once a note has been held a little. A halo an octave up goes only to the reverb, so it
  // hangs behind the note instead of on it.
  //   vib: vibrato in cents from left to right, rates: of each hand that shakes it, `faster` to the right. drift, motion: how far the tides go, in cents.
  //   build(v): makes the sound, into v.out, and returns { shape, pulse }, either of which it can do without.
  //     shape(x): [param, value, how long into the note it may begin] for each thing x moves
  //     pulse(at): what happens at the start of every note, sliding or not
  const LEADS = {
    // Bowed crystal: pure tones, a ring that x makes glassier, high partials that twinkle each in its own time, and a ping on every note.
    glass: {
      vib: [3, 12], rates: [4.3, 4.9], drift: 4, motion: 0, halo: 0.036, attack: 0.07, glide: 0.009, fade: 0.4, level: 0.062,
      build(v) {
        for (const [times, cents, level, side] of [[1, -3, 0.5, -0.6], [1, 3, 0.5, 0.6], [0.5, 0, 0.16, 0], [2, 2, 0.12, 0]]) v.osc('sine', times, cents, level, side);
        const depth = v.gain(0), track = v.gain(v.f), ring = v.osc('sine', 1, 0, 0.42), mod = v.osc('sine', 3, 1, 0);
        v.tuned.push([track.gain, 1]);             // the ring's depth goes with the note
        mod.connect(track).connect(depth).connect(ring.frequency);
        const sky = v.gain(0);
        sky.connect(v.out);
        for (const [times, rate, level, side] of v.crowd ? [] : [[4, 1.7, 0.16, -0.9], [6, 2.9, 0.1, 0.9], [8, 4.1, 0.08, -0.4], [5, 2.3, 0.08, 0.5]]) {
          const wink = v.gain(level), lfo = v.start(osc('sine', rate + Math.random() * 0.3)), by = v.gain(level);
          lfo.connect(by).connect(wink.gain);
          v.osc('sine', times, 0, 1, side, wink);
          wink.connect(sky);
        }
        const pings = [[4, 0.3, 0.22], [7.1, 0.12, 0.05]].map(([times, level, tau]) => { const g = v.gain(0); v.osc('sine', times, 0, 1, 0, g); g.connect(v.out); return [g.gain, level, tau]; });
        return {
          shape: x => [[depth.gain, 0.05 + 2.1 * x * x, 0], [sky.gain, 0.1 + 1.5 * x, 0]],
          pulse(at) { for (const [prm, level, tau] of pings) { prm.cancelScheduledValues(at); prm.setTargetAtTime(level, at, 0.002); prm.setTargetAtTime(0, at + 0.012, tau); } },
        };
      },
    },
    // An overdriven string that will not stop: x is how hard the hand shakes it, from not at all. Every note is struck afresh, hard and
    // bright, sliding or not, and then holds: when it fell away after the attack it sounded bad (Alex). Held, it starts to feed back, an octave and a twelfth up.
    fuzz: {
      vib: [0, 75], rates: [5], faster: 0.25, afresh: true, drift: 3, motion: 500, halo: 0.012, attack: 0.012, glide: 0.02, fade: 0.14, level: 0.033,
      build(v) {
        const push = v.gain(9), sh = v.keep(ac.createWaveShaper()), back = v.gain(0.9), pre = v.gain(1);
        sh.curve = fuzzCurve; sh.oversample = '2x';
        const voice = v.keep(filter('peaking', 900, 1.2)), bite = v.keep(filter('peaking', 2500, 1.4)), cabs = [v.keep(filter('lowpass', 4000, 0.6)), v.keep(filter('lowpass', 4800, 0.6))];
        voice.gain.value = 8; bite.gain.value = 5;
        [pre, v.keep(filter('highpass', 170, 0.6)), voice, push, sh, back, bite, ...cabs, v.out].reduce((x, y) => x.connect(y));
        v.breathing.connect(voice.detune);
        v.osc('sawtooth', 1, 0, 0.34, 0, pre); v.osc('square', 1, 4, 0.14, 0, pre);
        const pick = v.gain(0), n = noise();
        n.loop = true;
        n.connect(pick).connect(pre);
        v.start(n);
        const howl = v.gain(0);
        v.osc('sine', 2, 0, 0.5, -0.3, howl); v.osc('sine', 3, 0, 0.32, 0.3, howl);
        howl.connect(v.out);
        return {
          pulse(at) {
            pick.gain.cancelScheduledValues(at); pick.gain.setTargetAtTime(0.6, at, 0.001); pick.gain.setTargetAtTime(0, at + 0.005, 0.012);
            push.gain.cancelScheduledValues(at); push.gain.setTargetAtTime(15, at, 0.002); push.gain.setTargetAtTime(9, at + 0.03, 0.2);   // it bites, and stays fierce
            howl.gain.cancelScheduledValues(at); howl.gain.setTargetAtTime(0, at, 0.01); howl.gain.setTargetAtTime(0.5, at + 0.15, 0.5);
          },
        };
      },
    },
    // A supersaw: seven saws, apart in pitch and across the room, with an octave under and over them. x is its filter and nothing else.
    synth: {
      vib: [5, 5], rates: [5.2], drift: 4, motion: 320, halo: 0.024, attack: 0.002, glide: 0.014, fade: 0.18, level: 0.088,
      build(v) {
        const sh = v.keep(ac.createWaveShaper()), lps = [v.keep(filter('lowpass', 1000, 2.5)), ...(v.crowd ? [] : [v.keep(filter('lowpass', 1000, 0.5))])], pre = v.gain(1);
        sh.curve = drive;
        [pre, sh, ...lps, v.out].reduce((x, y) => x.connect(y));
        for (const lp of lps) v.breathing.connect(lp.detune);
        const saws = [[1, 0, 0.28, 0], [1, -5, 0.21, 0.35], [1, 5, 0.21, -0.35], [1, -13, 0.19, -0.65], [1, 13, 0.19, 0.65], [1, -23, 0.16, 0.95], [1, 23, 0.16, -0.95], [2, -9, 0.06, 0.8], [2, 9, 0.06, -0.8]];
        for (const [times, cents, level, side] of v.crowd ? saws.slice(0, 3) : saws) v.osc('sawtooth', times, cents, level, side, pre);
        if (!v.crowd) v.osc('square', 0.5, 0, 0.13, 0, pre);
        return { shape: x => lps.map(lp => [lp.frequency, 300 * (13000 / 300) ** x, 0]) };
      },
    },
  };
  const fuzzCurve = tanhCurve(4);
  const FULL_LEADS = 6;                            // how many can sing at once with every layer
  const lastSung = new Map();
  function sing(midi, t, { sound = 'synth', tone = 0.4, pan = 0, owner = 'house' } = {}) {
    lastSung.get(owner)?.end(t, 0.02);             // one voice each: the last one gives way
    const L = LEADS[sound], f = mtof(midi), nodes = [], moving = [], tuned = [];   // moving: what has to be stopped. tuned: [param, times the note]
    const keep = n => { nodes.push(n); return n; }, own = v => keep(gain(v));
    const start = (o, at = t) => { keep(o); moving.push(o); o.start(at); return o; };
    const crowd = lastSung.size >= FULL_LEADS;     // among many nobody hears the finer layers, and thirty of them would choke the machine
    live++;
    const out = own(1), amp = own(0), p = keep(panner(pan * 0.5));
    [out, amp, p, S.sing].reduce((x, y) => x.connect(y));
    const hands = L.rates.map(rate => start(osc('sine', rate + Math.random() * 0.2))), vibs = hands.map(o => { const g = own(0); o.connect(g); return g; });
    const tide = start(osc('sine', 0.23 + Math.random() * 0.12)), breathing = own(L.motion);
    start(osc('sine', 0.13 + Math.random() * 0.08)).connect(breathing);
    let count = 0;
    /** One layer, following the note at `times` its pitch, into `to`. */
    const layer = (type, times, cents, level, side = 0, to = out) => {
      const o = osc(type, f * times, cents), g = own(level), wander = own((cents < 0 ? -1 : 1) * L.drift * (0.6 + 0.4 * (count % 3)));
      vibs[count++ % vibs.length].connect(o.detune);
      tide.connect(wander).connect(o.detune);
      (side ? o.connect(g).connect(keep(panner(side))) : o.connect(g)).connect(to);
      tuned.push([o.frequency, times]);
      return start(o, Math.max(ac.currentTime, t - Math.random() * 0.008));   // let go on the same instant, a stack of saws is all in step, and clicks
    };
    const { shape, pulse } = L.build({ f, out, crowd, keep, start, tuned, breathing, gain: own, osc: layer });
    const halo = own(0);
    for (const [times, cents, side] of crowd ? [] : [[2, 6, -0.8], [2, -6, 0.8], [4, 3, 0]]) layer('sine', times, cents, times > 2 ? 0.35 : 1, side, halo);
    halo.connect(S.singHalo);
    halo.gain.setValueAtTime(0, t);
    halo.gain.setTargetAtTime(L.halo, t + 0.1, 0.5);
    const all = x => [...(shape?.(x) ?? []), ...(L.faster ? hands.map((o, i) => [o.frequency, L.rates[i] * (1 + L.faster * x), 0]) : []), ...vibs.map(g => [g.gain, L.vib[0] + (L.vib[1] - L.vib[0]) * x, 0.3])];
    for (const [prm, v, wait] of all(tone)) if (wait) prm.setTargetAtTime(v, t + wait, 0.25); else prm.value = v;
    amp.gain.setValueAtTime(0, t);
    // the note before is cut short, and this one is struck, and holds
    const strike = (at, last = -Infinity) => {
      const stop = Math.max(0, at - Math.min(0.022, (at - last) / 2));   // in a quick run the one before still gets half its time
      amp.gain.cancelScheduledValues(stop);
      amp.gain.setTargetAtTime(0, stop, 0.004);
      amp.gain.setTargetAtTime(L.level * 1.7, at, 0.002);
      amp.gain.setTargetAtTime(L.level, at + 0.035, 0.05);
    };
    if (L.afresh) strike(t); else amp.gain.setTargetAtTime(L.level, t, L.attack);
    pulse?.(t);
    let until = Infinity, goal = midi, moves = [t], began = t, x = tone;      // moves: when it last went somewhere, or will. began: the note whose vibrato is coming in
    const v = {
      /** Over by `at`, unless it is over sooner already. */
      end(at, tau) {
        if (at >= until) return;
        until = at;
        releaseAt(amp.gain, at, tau);
        releaseAt(halo.gain, at, tau);
        for (const s of moving) s.stop(at + tau * 8);
      },
      release(at) { v.end(Math.max(at, 0), L.fade); },
      /** Go to another note at `at`, instead of anything planned from then on. carried: the chord moved it, not the player. */
      setNote(m, at, carried = false) {
        // in a quick run it glides quicker, so that each note on the way is reached and heard
        moves = moves.filter(x => x < at - 0.001).slice(-3);
        const to = mtof(m), glide = L.afresh && !carried ? 0.001 : Math.max(0.006, Math.min(L.glide, (at - (moves.at(-1) ?? t)) / 5));
        moves.push(at);
        for (const [prm, times] of tuned) {
          prm.cancelScheduledValues(at);
          prm.setTargetAtTime(to * times, at, glide);
        }
        if (m !== goal && !carried) { if (L.afresh) { strike(at, moves.at(-2)); settle(at); } pulse?.(at); }
        goal = m;
      },
      setTone(to, at) {
        x = to;
        for (const [prm, v, wait] of all(x)) {
          const from = wait ? Math.max(at, began + wait) : at;
          prm.cancelScheduledValues(from);
          prm.setTargetAtTime(v, from, from > at ? 0.25 : 0.09);
        }
      },
    };
    // a new note starts steady, and its vibrato comes in as the first one's did
    const settle = at => {
      began = at;
      for (const [prm, v, wait] of all(x)) {
        if (!wait) continue;
        prm.cancelScheduledValues(at);
        prm.setTargetAtTime(0, at, 0.006);
        prm.setTargetAtTime(v, at + wait, 0.25);
      }
    };
    lastSung.set(owner, v);
    moving[0].onended = () => {
      live--;
      if (lastSung.get(owner) === v) lastSung.delete(owner);
      for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } }
    };
    return v;
  }

  // A soft root drone under the bed.
  function drone(midi, t, len) {
    const f = mtof(midi);
    const a = gain(0);
    a.connect(hum);
    const o1 = osc('sine', f);
    const o2 = osc('triangle', f * 2, 3);
    const g2 = gain(0.18);
    o1.connect(a); o2.connect(g2).connect(a);
    a.gain.setValueAtTime(0, t);
    a.gain.setTargetAtTime(0.14, t, 0.6);
    a.gain.setTargetAtTime(0, t + len, 0.6);
    run([a, o1, o2, g2], [o1, o2], t, t + len + 4);
  }

  // Between songs: noise that swells and brightens from t to `peak`, then darkens and washes
  // out over `wash` seconds. Its own long stereo loop, so it's wide and the repeat is hard to hear.
  let sweepBuf = null;
  function sweep(t, peak, wash, { level = 1 } = {}) {
    if (!(level > 0) || !(peak > t)) return;
    if (!sweepBuf) {
      sweepBuf = ac.createBuffer(2, Math.floor(ac.sampleRate * 7), ac.sampleRate);
      for (const ch of [0, 1]) {
        const d = sweepBuf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
    }
    const n = ac.createBufferSource();
    n.buffer = sweepBuf;
    n.loop = true;
    const hp = filter('highpass', 200, 0.5);
    const lp = filter('lowpass', 500, 3);
    const a = gain(0);
    n.connect(hp).connect(lp).connect(a).connect(S.sweep);
    const top = SWEEP_PEAK * level;
    const tau = wash / 2.5;                            // with the filter closing too, all but gone when the drums return
    // It climbs out of the way of the music, which would hide it: heard only once the old song stops, it would seem to start there.
    hp.frequency.setValueAtTime(200, t);
    hp.frequency.exponentialRampToValueAtTime(1500, peak);
    hp.frequency.setTargetAtTime(200, peak, tau * 0.5);
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.exponentialRampToValueAtTime(11000, peak);
    lp.frequency.setTargetAtTime(350, peak, tau);
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(top * 0.12, t + (peak - t) * 0.15);
    a.gain.exponentialRampToValueAtTime(top, peak);
    a.gain.setTargetAtTime(0, peak, tau);              // one long fade into the new song (a quick drop sounded cut short to Alex)
    run([n, hp, lp, a], [n], t, peak + wash * 2);
  }

  // What the whole band does as one song becomes the next, from t: `peak` is the new song's first beat, and `drop` is when the drums
  // are back. Nothing lands before that: a drop with only pads to drop is none (Alex). Each comes back to where it started.
  // The build is slow and then steep, for tension. late: where it turns steep. gap: half a beat, at the new song's tempo.
  const CHANGES = {
    // under water, and slowly up again in the new song
    dive(t, peak, drop, late) {
      const up = Math.max(drop, peak + 1);
      under.frequency.setValueAtTime(OPEN, t);
      under.frequency.exponentialRampToValueAtTime(2600, late);
      under.frequency.exponentialRampToValueAtTime(240, peak);
      under.frequency.exponentialRampToValueAtTime(1800, (peak + up) / 2);
      under.frequency.exponentialRampToValueAtTime(OPEN, up);
      under.Q.setValueAtTime(0.5, t);
      under.Q.linearRampToValueAtTime(5, peak);
      under.Q.linearRampToValueAtTime(0.5, up);
    },
    // The ground falls away, and stays away as the new song comes in thin over nothing, tighter and tighter; half a beat of only
    // the tail, as a DJ leaves; and all of it lands with the drums, in a burst of reverb that slowly clears.
    lift(t, peak, drop, late, gap) {
      thin.frequency.setValueAtTime(SHUT, t);
      thin.frequency.exponentialRampToValueAtTime(180, peak);
      thin.frequency.exponentialRampToValueAtTime(1300, drop - 0.01);
      thin.frequency.setTargetAtTime(SHUT, drop - 0.01, 0.004);
      subOut.gain.setValueAtTime(0.4, late);
      subOut.gain.linearRampToValueAtTime(0, peak);
      subOut.gain.setTargetAtTime(0.4, drop - 0.01, 0.004);
      front.gain.setTargetAtTime(0, drop - gap, 0.012);
      front.gain.setTargetAtTime(1, drop - 0.01, 0.003);
      drown.gain.setValueAtTime(0, late);
      drown.gain.linearRampToValueAtTime(0.5, drop);
      drown.gain.setTargetAtTime(0, drop, 1.6);
    },
    // the band walks off into the reverb, its last beats caught in the echo; the new song walks up out of it, and is there with the drums
    wash(t, peak, drop, late, gap) {
      drown.gain.setValueAtTime(0, t);
      drown.gain.linearRampToValueAtTime(0.35, late);
      drown.gain.linearRampToValueAtTime(0.95, peak);
      drown.gain.linearRampToValueAtTime(0, drop);
      throw_.gain.setValueAtTime(0, late);
      throw_.gain.linearRampToValueAtTime(0.75, peak - gap);
      throw_.gain.setTargetAtTime(0, peak - 0.03, 0.01);
      for (const [prm, near, far] of [[front.gain, 1, 0.2], [subOut.gain, 0.4, 0.08]]) {
        prm.setValueAtTime(near, t);
        prm.linearRampToValueAtTime(near * 0.75, late);
        prm.linearRampToValueAtTime(far, peak);
        prm.linearRampToValueAtTime(near, drop);
      }
    },
  };
  /** kind: one of CHANGES. Anything else is the noise's, or the band's to play. */
  function change(kind, t, peak, drop = peak, gap = beat / 2) {
    if (!(peak > t)) return;
    drop = Math.max(drop, peak + 0.05);            // with no rest, they are never gone: it all lands just after the change
    for (const [prm, rest] of [[under.frequency, OPEN], [under.Q, 0.5], [thin.frequency, SHUT], [subOut.gain, 0.4], [drown.gain, 0], [throw_.gain, 0], [front.gain, 1]]) {
      prm.cancelScheduledValues(t);
      prm.setValueAtTime(rest, t);
    }
    if (Object.hasOwn(CHANGES, kind)) CHANGES[kind](t, peak, drop, t + (peak - t) * 0.55, gap);
  }

  // ---- the end ---------------------------------------------------------------------
  // Dry signal fades fast, the reverb and delay tails ring on, the master follows.
  function fadeOut(t = ac.currentTime) {
    dry.gain.cancelScheduledValues(t);
    dry.gain.setTargetAtTime(0, t, 0.18);
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(0, t + 0.1, 0.32);
  }

  /** Peak and RMS of the master output right now (for tests and the debug overlay). */
  function meter() {
    const buf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);
    let peak = 0, sum = 0;
    for (const v of buf) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    return { peak, rms: Math.sqrt(sum / buf.length), live, dropped, reduction: limiter.reduction };
  }

  /** A new tempo from AudioContext time `at`: the delay keeps its dotted eighth, bass notes their length. */
  function setTempo(bpm, at) {
    beat = 60 / bpm;
    for (const [d, beats] of [[dL, 0.75], [dR, 0.75], ...echoes.map((e, i) => [e.d, ECHOES[i]])]) {
      d.delayTime.cancelScheduledValues(at);
      d.delayTime.setTargetAtTime(beat * beats, at, 0.04);
    }
  }

  return {
    ac, bell, pluck, lead, bass, drum, kits, padVoice, richPad, choirVoice, sing, drone, sweep, change, fadeOut, meter, setTempo,
    strips: S, master,
    get beat() { return beat; },
    get live() { return live; },
  };
}

function tanhCurve(k) {
  const n = 2048;
  const c = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / norm;
  }
  return c;
}

// Stereo noise with a short pre-delay, a few early reflections, and an
// exponential tail that gets darker as it decays.
function makeImpulse(ac, seconds) {
  const rate = ac.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ac.createBuffer(2, len, rate);
  const pre = Math.floor(rate * 0.022);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / rate;
      const a = 0.62 * Math.exp(-t * 1.25) + 0.05;
      lp += a * ((Math.random() * 2 - 1) - lp);
      const env = Math.exp(-t * (6.9 / seconds) * 1.15) * Math.min(1, t / 0.012);
      d[i] = (lp / Math.sqrt(a)) * env;
    }
    for (let k = 0; k < 7; k++) {
      const at = pre + Math.floor(rate * (0.008 + Math.random() * 0.07));
      if (at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.05);
    }
  }
  return buf;
}

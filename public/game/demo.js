// ?demo: eight pretend players jamming, one per instrument. Used to take the
// thumbnail and to load-test the audio graph; never active in the engine.
import { INST } from './shared.js';

const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
const INSTS = ['bells', 'pads', 'drums', 'pluck', 'bass', 'choir', 'arp', 'lead'];

export function startDemo({ band, garden, vn }) {
  const ids = INSTS.map((inst, i) => {
    const p = { id: `demo-${i}`, name: NAMES[i], color: vn.palette[i], index: i + 1 };
    band.addPlayer(p, inst);
    garden.addPlayer(p, inst);
    return p.id;
  });
  const id = inst => ids[INSTS.indexOf(inst)];
  // drums: a laid-back groove, painted in the sequencer (so it rests between songs like anyone's loop)
  for (let s = 0; s < 16; s++) {
    const e = s % 8;                                   // eighth note in the bar
    if (e === 0 || e === 5) band.seqSet(id('drums'), s, 0, true);
    if (e === 2 || e === 6) band.seqSet(id('drums'), s, s === 14 ? 2 : 1, true);
    band.seqSet(id('drums'), s, e === 7 ? 4 : 3, true);
  }
  let last = -1;
  let walk = 4, tune = 3;
  setInterval(() => {
    const s = band.step;
    if (s === last) return;
    last = s;
    const t = s % 16;
    // bass syncopates in sixteenths, mostly roots
    if ([0, 3, 6, 10, 11, 14].includes(t)) band.tap(id('bass'), 'bass', t === 14 ? 2 : t === 11 ? 4 : 0);
    // bells wander
    if (s % 3 === 0 && Math.random() < 0.8) {
      walk = Math.max(0, Math.min(11, walk + [-2, -1, 1, 2][Math.floor(Math.random() * 4)]));
      band.tap(id('bells'), 'bells', walk);
    }
    // plucks syncopate
    if ([2, 7, 11, 14].includes(t)) band.tap(id('pluck'), 'pluck', Math.floor(Math.random() * 12));
    // held surfaces
    const ph = s / 16;
    band.xy(id('pads'), 'pads', s === 0 ? 's' : 'm', 0.5 + 0.4 * Math.sin(ph * 0.7), 0.4 + 0.3 * Math.sin(ph * 0.3));
    if (s % 48 < 32) band.xy(id('choir'), 'choir', 'm', 0.3 + 0.3 * Math.sin(ph), 0.5 + 0.3 * Math.sin(ph * 0.5));
    else band.xy(id('choir'), 'choir', 'e', 0, 0);
    band.xy(id('arp'), 'arp', 'm', 0.8, 0.45 + 0.2 * Math.sin(ph * 0.4));
    // a tune on the lead, two bars on and two off, each note held a while
    const TUNE = { 0: 3, 6: 5, 12: 4, 16: 6, 22: 5, 26: 2 }, at = s % 64;
    if (at === 0) band.xy(id('lead'), 'lead', 's', 0.4, 0.35, { sound: INST.lead.sounds[Math.floor(s / 64) % INST.lead.sounds.length].id });
    else if (at < 31) { tune = TUNE[at] ?? tune; band.xy(id('lead'), 'lead', 'm', 0.35 + (at % 8) * 0.05, (tune + 0.5) / INST.lead.zones); }
    else if (at === 31) band.xy(id('lead'), 'lead', 'e', 0, 0);
  }, 20);
}

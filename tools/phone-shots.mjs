// Pictures of the phone: every instrument and mode, idle and mid-touch, joining, resting. Starts its own server,
// and pretends to be the big screen by posting beats to the controller, so nothing 3D runs.
//   node tools/phone-shots.mjs <folder> [name-filter]
import fs from 'node:fs';
import { chromium } from 'playwright';
import { startServer } from './test-server.mjs';
const [out = '/tmp/sg-phone-shots', only = ''] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const srv = await startServer();
const browser = await chromium.launch({ channel: 'chrome' });
const SIZES = { p: [390, 844, 47, 34], safari: [390, 664, 0, 0], small: [375, 667, 0, 0], tiny: [375, 553, 0, 0], big: [430, 932, 59, 34], land: [844, 390, 0, 21, 47], landsafari: [750, 340, 0, 21], landsmall: [667, 375, 0, 0] };
const COLORS = { red: '#ff5d5d', blue: '#4dabff', yellow: '#ffd23f', green: '#4ce08a', violet: '#c77dff', white: '#f8fafc', cyan: '#00d2d3', pink: '#ff6bcb', lime: '#a3e635', orange: '#ff9f43' };
const say = new Set();

async function open([w, h, top, bottom, side = 0], hold) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  for (const ev of ['pageerror', 'console']) page.on(ev, m => { const t = m.message ?? (m.type() === 'error' ? m.text() : ''); if (t && !say.has(t)) { say.add(t); console.log(t); } });
  if (hold) await page.routeWebSocket(/role=phone/, () => {});
  // headless Chrome has no notch: pretend one
  await page.addInitScript(([t, b, s]) => { if (parent === window) addEventListener('DOMContentLoaded', () => document.documentElement.style.cssText += `;--t:${t}px;--b:${b}px;--in-l:${s}px;--in-r:${s}px`); }, [top, bottom, side]);
  if (w > h) await page.addInitScript(() => localStorage.setItem('sg-name', 'Bartholomew WWWW'));     // the longest name, where there is least room
  await page.goto(`${srv.url}/play`);
  return page;
}
const tell = (page, m) => page.evaluate(m => document.getElementById('pad').contentWindow.postMessage({ vnc: 1, ...m }, location.origin), m);
const beat = (page, o = {}) => tell(page, { t: 'msg', d: { k: 'beat', b: 1, chord: 'Dm9', next: 'B♭maj7', prog: 'Drift', bpm: 90, bar: 0, rest: 0, ...o } });
const PAT = [1, 0, 8, 0, 3, 0, 8, 128, 1, 0, 9, 0, 2, 0, 24, 4];

async function shot(name, size, color, inst, touch, o = {}) {
  if (!name.includes(only)) return;
  const page = await open(SIZES[size]);
  await page.waitForFunction(() => document.documentElement.classList.contains('in'));
  const pf = page.frames().find(f => f.url().includes('controller.html'));
  await page.evaluate(c => document.documentElement.style.setProperty('--me', c), COLORS[color]);
  await tell(page, { t: 'player', player: { id: 'x', name: 'Fern', color: COLORS[color], index: 0 } });
  await page.waitForTimeout(500);
  await pf.click(`.inst[data-id="${inst}"]`);
  if (inst === 'drums') await pf.click(`.modes button:has-text("${o.seq ? 'Loop' : 'Fill'}")`);
  if (o.seq) { await tell(page, { t: 'msg', d: { k: 'pat', p: PAT } }); }
  if (o.mode) { await pf.click(`.modes button:has-text("${o.mode}")`); await page.waitForTimeout(o.wait ?? 160); }
  await beat(page, o.beat);
  await page.waitForTimeout(2300);
  if (o.tap) await pf.click(o.tap);
  if (touch) {
    const cdp = await page.context().newCDPSession(page), [w, h] = SIZES[size];
    const pts = touch.map(([x, y], id) => ({ x: x * w, y: y * h, id }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts });
    if (o.drag) for (let i = 1; i < 14; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts.map(p => ({ ...p, x: p.x + i * 5, y: p.y - i * 7 * Math.sin(i / 5) })) }); await page.waitForTimeout(16); }
    await page.waitForTimeout(o.wait ?? 160);
  }
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.context().close();
}
if ('join'.includes(only) || only.startsWith('join')) {
  const a = await open(SIZES.p, true); await a.waitForTimeout(1300); await a.screenshot({ path: `${out}/join-1.png` }); await a.context().close();
  const b = await open(SIZES.p); await b.waitForFunction(() => document.documentElement.classList.contains('in')); await b.waitForTimeout(750); await b.screenshot({ path: `${out}/join-2.png` }); await b.context().close();
}
const two = [[0.24, 0.5], [0.72, 0.78]];
await shot('bells', 'p', 'blue', 'bells');
await shot('bells-touch', 'p', 'blue', 'bells', two);
await shot('pads', 'p', 'violet', 'pads');
await shot('pads-touch', 'p', 'violet', 'pads', [[0.4, 0.62]], { drag: true });
await shot('drums', 'p', 'red', 'drums');
await shot('drums-touch', 'safari', 'yellow', 'drums', two);
await shot('seq', 'p', 'green', 'drums', null, { seq: true });
await shot('seq-rest', 'small', 'pink', 'drums', null, { seq: true, beat: { rest: 3 } });
await shot('pluck', 'p', 'yellow', 'pluck');
await shot('pluck-touch', 'small', 'white', 'pluck', two);
await shot('bass', 'p', 'cyan', 'bass');
await shot('bass-scale', 'tiny', 'lime', 'bass', null, { mode: 'Scale', beat: { roots: 129 } });
await shot('bass-scale-land', 'landsmall', 'lime', 'bass', null, { mode: 'Scale', wait: 2200, beat: { roots: 129 } });
await shot('bass-touch', 'big', 'orange', 'bass', two);
await shot('choir', 'p', 'orange', 'choir');
await shot('choir-touch', 'safari', 'pink', 'choir', [[0.6, 0.55]], { drag: true });
await shot('arp', 'p', 'lime', 'arp');
await shot('arp-touch', 'p', 'green', 'arp', [[0.55, 0.6]], { drag: true });
const slide = [[0.55, 0.55]];
await shot('lead', 'p', 'cyan', 'lead', null, { beat: { homes: 132 } });
await shot('lead-touch', 'safari', 'pink', 'lead', slide, { drag: true, beat: { homes: 132 } });
await shot('lead-two', 'p', 'violet', 'lead', [[0.3, 0.75], [0.7, 0.5]], { mode: 'Synth', beat: { homes: 132 } });
await shot('lead-left', 'p', 'cyan', 'lead', [[0.1, 0.5]], { beat: { homes: 132 } });
await shot('lead-right', 'p', 'cyan', 'lead', [[0.9, 0.5]], { beat: { homes: 132 } });
await shot('lead-fuzz', 'p', 'yellow', 'lead', slide, { mode: 'Fuzz', beat: { homes: 132 } });
await shot('lead-tiny', 'tiny', 'lime', 'lead', slide, { mode: 'All notes', beat: { minors: 129, majors: 516, fits: 983, rest: 3 } });
await shot('lead-all', 'p', 'pink', 'lead', null, { mode: 'All notes', beat: { minors: 129, majors: 516, fits: 983 } });
await shot('lead-land', 'landsmall', 'orange', 'lead', slide, { mode: 'All notes', beat: { minors: 129, majors: 516, fits: 983 } });
await shot('tiny-bells', 'tiny', 'red', 'bells');
await shot('tiny-seq', 'tiny', 'blue', 'drums', null, { seq: true, beat: { rest: 4, chord: 'F♯m7♭5', next: 'C♯7sus4', prog: 'Pendulum', bpm: 140 } });
await shot('land-bells', 'land', 'violet', 'bells', two);
await shot('land-seq', 'landsafari', 'cyan', 'drums', null, { seq: true, beat: { rest: 2, chord: 'F♯m7♭5', next: 'C♯7sus4', prog: 'Pendulum', bpm: 140 } });
await shot('land-drums', 'landsafari', 'lime', 'drums');
await shot('land-choir', 'land', 'blue', 'choir', [[0.6, 0.55]], { drag: true });
await shot('landsmall-seq', 'landsmall', 'pink', 'drums', null, { seq: true, beat: { rest: 4, chord: 'F♯m7♭5', next: 'C♯7sus4', prog: 'Pendulum', bpm: 140 } });
await shot('landsmall-drums', 'landsmall', 'red', 'drums', two, { beat: { chord: 'F♯m7♭5', next: 'C♯7sus4', prog: 'Pendulum', bpm: 140 } });
await shot('landsmall-arp', 'landsmall', 'cyan', 'arp', [[0.6, 0.6], [0.35, 0.4]]);
await shot('undo', 'small', 'violet', 'drums', null, { seq: true, tap: '.clear' });
await shot('seq-small', 'small', 'violet', 'drums', null, { seq: true });
await browser.close();
await srv.stop();

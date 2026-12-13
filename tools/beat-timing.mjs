// Measures how well the phone's beat dots line up with the beats the screen
// plays: for each dot change on a headless phone, the gap to the beat's sound
// time on the screen (both on this machine, so Date.now() is one shared clock).
// Negative = the dot lit early. Needs Google Chrome; starts its own server.
//   npm run beat-timing
// Harder cases: SKEW=5000 sets the phone's clock 5 s fast; JITTER=80 delays each
// message to the phone by a random 0-80 ms (both ways), like a busy Wi-Fi.
import { chromium } from 'playwright';
import { startServer } from './test-server.mjs';
// URL= points it at a running server; otherwise it starts its own on a spare port (never the live 8370)
const own = process.env.URL ? null : await startServer();
const B = process.env.URL ?? own.url;
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

const screen = await browser.newPage();
await screen.goto(B + '/');
await screen.waitForTimeout(1500);
const game = screen.frames().find(f => f.url().includes('/game/index.html'));
if (!game) throw new Error(`no game frame on ${B}/ `);
// record when each beat sounds, in epoch ms on this machine
await game.evaluate(() => {
  window.__beats = [];
  const g = window.__sg.garden, ev = g.event;
  const lat = () => (window.__sg.ac.outputLatency || window.__sg.ac.baseLatency || 0) * 1000;
  g.event = e => { if (e.kind === 'beat') window.__beats.push({ b: e.beat, at: performance.timeOrigin + e.at * 1000 + lat() }); return ev(e); };
});

const SKEW = Number(process.env.SKEW ?? 0), JITTER = Number(process.env.JITTER ?? 0);
const pctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
if (SKEW) await pctx.addInitScript(skew => { const now = Date.now; Date.now = () => now() + skew; }, SKEW);
const phone = await pctx.newPage();
if (JITTER) {
  const lag = () => new Promise(r => setTimeout(r, Math.random() * JITTER));
  await phone.routeWebSocket(/role=phone/, ws => {
    const server = ws.connectToServer();
    ws.onMessage(async m => { await lag(); server.send(m); });
    server.onMessage(async m => { await lag(); ws.send(m); });
  });
}
await phone.goto(B + '/play');
await phone.waitForTimeout(1500);
const pad = phone.frames().find(f => f.url().includes('controller.html'));
await pad.evaluate(SKEW => {
  window.__dots = [];
  const spans = [...document.querySelectorAll('#dots span')];
  new MutationObserver(() => {
    const i = spans.findIndex(s => s.classList.contains('on'));
    if (i >= 0) window.__dots.push({ b: i, t: Date.now() - SKEW });
  }).observe(document.getElementById('dots'), { subtree: true, attributes: true, attributeFilter: ['class'] });
}, SKEW);

await phone.waitForTimeout(12000);
const beats = await game.evaluate(() => window.__beats);
const dots = await pad.evaluate(() => window.__dots);
// pair each dot change with the nearest scheduled beat of the same number
const gaps = [];
for (const d of dots) {
  let best = null;
  for (const bt of beats) if (bt.b === d.b && (best == null || Math.abs(d.t - bt.at) < Math.abs(d.t - best.at))) best = bt;
  if (best && Math.abs(d.t - best.at) < 400) gaps.push(Math.round(d.t - best.at));
}
gaps.sort((a, b) => a - b);
const mean = gaps.reduce((a, b) => a + b, 0) / (gaps.length || 1);
console.log(`beats paired: ${gaps.length}${SKEW ? `, phone clock ${SKEW} ms off` : ''}${JITTER ? `, 0-${JITTER} ms random lag each way` : ''}`);
console.log(`dot minus sound (ms): mean ${mean.toFixed(0)}, min ${gaps[0]}, median ${gaps[gaps.length >> 1]}, max ${gaps.at(-1)}, spread ${gaps.at(-1) - gaps[0]}`);
await browser.close();
await own?.stop();

// Does the picture ever make the music late? Plays a full pretend room through a song change, the heaviest
// moment there is, and reports the frames and how much time every sound had in hand when it was scheduled.
//   npm run frame-timing            (run it alone: anything else drawing on this machine spoils the numbers)
//   CROWD=20 npm run frame-timing   (adds twenty players, each tapping six times a second)
//   QUERY='demo&quality=low' SECONDS=30 SIZE=2560x1440 DPR=2 npm run frame-timing
// The full size is held (quality=high): left to itself, a slow picture is drawn smaller, and that would hide it.
// Exits 1 if a sound was scheduled after its time, if none was, if nothing was drawn, or if there was too much to draw.
import { chromium } from 'playwright';
import { startServer } from './test-server.mjs';
const [width, height] = (process.env.SIZE ?? '1920x1080').split('x').map(Number);
const seconds = Number(process.env.SECONDS ?? 34);
const own = process.env.URL ? null : await startServer();
const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...(process.env.ARGS?.split(' ') ?? [])] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
page.on('pageerror', e => console.log('page error:', e.message));
let over = false;                     // the picture ran out of room, and something wasn't drawn (world/limits.js)
page.on('console', m => { if (/^no room/.test(m.text())) over = true; if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 600)); });
await page.goto(`${process.env.URL ?? own.url}/?${process.env.QUERY ?? 'demo&seed=3&clear=1&progressions=lament&tempos=140'}${/quality=/.test(process.env.QUERY ?? '') || process.env.ARGS ? '' : '&quality=high'}`);
const game = page.frames().find(f => f.url().includes('/game/index.html'));
await page.mouse.click(width / 2, height / 2);
await game.waitForFunction(() => window.__sg?.view ? window.__sg.view.ready : window.__sg, null, { timeout: 60000 });
const load = await game.evaluate(() => Math.round(performance.now()));
await game.evaluate(() => {
  const { engine: e, ac } = window.__sg;
  const T = window.__T = { frames: [], hand: [], long: [], gpu: [], work: [], t0: performance.now() };
  // every sound the band asks for says when it should start; what is left until then is the time in hand
  for (const [k, i] of [['bell', 1], ['pluck', 1], ['bass', 1], ['lead', 1], ['drum', 1], ['padVoice', 1], ['richPad', 1], ['choirVoice', 2], ['sing', 1]]) {
    const f = e[k];
    if (!f) throw new Error(`audio.js has no ${k}: this tool has to know every sound`);
    e[k] = (...a) => { if (typeof a[i] === 'number') T.hand.push([Math.round(performance.now() - T.t0), k, a[i] - ac.currentTime]); return f(...a); };
  }
  let last = performance.now();
  const tick = () => { const n = performance.now(); T.frames.push(n - last); if (n - last > 50) T.long.push([Math.round(n - T.t0), Math.round(n - last)]); last = n; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const v = window.__sg.view;
  if (!v) return;
  const g = window.__sg.garden, d = g.draw, u = g.update;
  g.draw = (...a) => { const s = performance.now(); d(...a); T.work.push(performance.now() - s); };
  // how long the graphics card takes over a frame, where the browser will say
  const gl = v.renderer.getContext(), q = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!q) return;
  const open = [], draw = v.draw.bind(v);
  v.draw = (...a) => {
    const f = v.frames, one = open.length < 4 ? gl.createQuery() : null;
    if (one) gl.beginQuery(q.TIME_ELAPSED_EXT, one);
    draw(...a);
    if (one) { gl.endQuery(q.TIME_ELAPSED_EXT); if (v.frames > f) open.push(one); }
    if (open[0] && gl.getQueryParameter(open[0], gl.QUERY_RESULT_AVAILABLE)) T.gpu.push(gl.getQueryParameter(open.shift(), gl.QUERY_RESULT) / 1e6);
  };
});
await game.evaluate(crowd => {
  const { band, garden } = window.__sg, kinds = ['bells', 'pluck', 'drums', 'bass', 'choir', 'arp', 'pads', 'lead'];
  for (let i = 0; i < crowd; i++) {
    const p = { id: `crowd-${i}`, name: `Guest ${i}`, color: `hsl(${i * 47 % 360}, 90%, 65%)`, index: i + 8 }, inst = kinds[i % kinds.length];
    band.addPlayer(p, inst); garden.addPlayer(p, inst);
    let down = false;                              // held instruments press and let go; the rest tap
    setInterval(() => ['choir', 'arp', 'pads', 'lead'].includes(inst) ? band.xy(p.id, inst, (down = !down) ? 's' : 'e', Math.random(), Math.random()) : band.tap(p.id, inst, Math.floor(Math.random() * 8)), 160 + i);
  }
}, Number(process.env.CROWD ?? 0));
await page.waitForTimeout(seconds * 1000);
const r = await game.evaluate(() => { const v = window.__sg.view; return { ...window.__T, frames3d: v?.frames ?? 0, card: v?.card, mode: v?.mode, size: v?.size, calls: v?.renderer.info.render.calls, tris: v?.renderer.info.render.triangles, stats: window.__sg.garden.stats }; });
// The card slows its clock when it has time to spare, so the time it takes over one frame says little. Drawn as
// fast as it can, it shows what a frame really costs.
const flat = await game.evaluate(async () => {
  const v = window.__sg.view; if (!v) return null;
  let args; const draw = v.draw; v.draw = (...a) => { args = a; };
  while (!args) await new Promise(r => setTimeout(r, 20));
  const gl = v.renderer.getContext(), px = new Uint8Array(4), n = v.mode === 'low' ? 5 : 60;
  const go = k => { for (let i = 0; i < k; i++) draw(args[0], args[1] += 0.03); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  go(n >> 2); const t = performance.now(); go(n); const ms = (performance.now() - t) / n;
  v.draw = draw; return ms;
});
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN; };
const line = a => `half ${pct(a, 0.5).toFixed(1)}, 95% ${pct(a, 0.95).toFixed(1)}, 99% ${pct(a, 0.99).toFixed(1)}, worst ${pct(a, 1).toFixed(1)}`;
console.log(`${r.card} · ${r.mode} ${r.size?.join('x')} · ready ${load} ms after the page began`);
console.log(`frames: ${r.frames3d} drawn in ${seconds} s (${(r.frames3d / seconds).toFixed(1)} a second) · ${r.calls} calls, ${(r.tris / 1e6).toFixed(2)}M triangles · ${JSON.stringify(r.stats)}`);
console.log(`between frames (ms): ${line(r.frames)} · over 33: ${r.frames.filter(f => f > 33.4).length}, over 100: ${r.frames.filter(f => f > 100).length}`);
console.log(`this thread's work a frame (ms): ${line(r.work)}`);
if (r.gpu.length) console.log(`graphics card a frame (ms): ${line(r.gpu)}`);
if (flat) console.log(`drawing flat out, a frame takes ${flat.toFixed(1)} ms`);
console.log('longest gaps [at ms, for ms]:', JSON.stringify(r.long.sort((a, b) => b[1] - a[1]).slice(0, 6)));
const hand = r.hand.map(h => h[2]);
const late = hand.filter(h => h <= 0);
console.log(`time in hand for ${hand.length} sounds (ms): least ${(Math.min(...hand) * 1000).toFixed(0)}, 1% ${(pct(hand, 0.01) * 1000).toFixed(0)}, half ${(pct(hand, 0.5) * 1000).toFixed(0)} · late: ${late.length}`);
if (!hand.length) console.log('no sound was scheduled, so nothing was measured');
process.exitCode = over || !hand.length || late.length || (r.mode && !r.frames3d) ? 1 : 0;
await browser.close();
await own?.stop();

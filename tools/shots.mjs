// Pictures of the big screen, for judging how it looks. Starts its own server.
//   node tools/shots.mjs <folder> '<name>|<query>|<seconds,seconds,…>|<eye x,y,z>|<look at x,y,z>' …
// or, for a close look at one kind of plant, '<name>|<query>|<seconds>|<bell+daisy+…>|<how far away>'
// (several kinds share one page, which is much quicker)
// e.g. node tools/shots.mjs /tmp/look 'demo|demo&seed=3|12,20' 'bell|seed=3|9|0.4,0.9,2.6|0,0.6,0'
// Shots run side by side, three at a time. SIZE=1920x1080 by default; DPR=2 for a retina screen.
// CLEAN=1 leaves out the words and the QR code.
import fs from 'node:fs';
import { chromium } from 'playwright';
import { startServer } from './test-server.mjs';
const [out, ...jobs] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const [width, height] = (process.env.SIZE ?? '1920x1080').split('x').map(Number);
const srv = await startServer();
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const seen = new Set();
const say = t => { if (!seen.has(t)) { seen.add(t); console.log(t); } };
async function shoot(job) {
  const [name, query, times, eye, at] = job.split('|');
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) say(`${name}: ${m.text().split('\n').filter((l, i) => !i || /^ERROR|^>/.test(l)).join('\n').slice(0, 700)}`); });
  page.on('pageerror', e => say(`${name}: ${e.message}`));
  await page.goto(`${srv.url}/?${query.includes('quality=') ? query : `${query}&quality=high`}`);     // at full size, however busy the machine
  const t0 = Date.now();
  const frame = page.frames().find(f => f.url().includes('/game/index.html'));
  await page.mouse.click(width / 2, height / 2);
  if (process.env.CLEAN) {
    await page.evaluate(() => document.getElementById('qr').classList.add('hide'));
    await frame.waitForFunction(() => window.__sg);
    await frame.evaluate(() => { window.__sg.garden.hud = false; });
  }
  if (eye && !eye.includes(',')) {
    await page.waitForTimeout(Math.max(0, Number(times) * 1000 - (Date.now() - t0)));
    for (const kind of eye.split('+')) {
      try {
        await frame.waitForFunction(([k, d]) => window.__sg.view.closeUp(k, d), [kind, Number(at ?? 1.5)], { timeout: 15000 });
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${out}/${name}-${kind}.png` });
      } catch { say(`${name}: no ${kind} to look at`); }
    }
    return page.close();
  }
  if (eye) await frame.evaluate(([e, a]) => window.__sg.view.hold(e, a), [eye, at].map(s => s.split(',').map(Number)));
  for (const t of times.split(',')) {
    await page.waitForTimeout(Math.max(0, Number(t) * 1000 - (Date.now() - t0)));
    await page.screenshot({ path: `${out}/${name}-${t}.png`, timeout: 60000 });
  }
  say(await frame.evaluate(() => { const v = window.__sg.view; return v ? `${v.mode} ${v.size.join('x')} · ${v.card} · ${v.renderer.info.render.calls} calls, ${(v.renderer.info.render.triangles / 1e6).toFixed(2)}M triangles` : 'no view'; }));
  await page.close();
}
const queue = [...jobs];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) { const j = queue.shift(); await shoot(j).catch(e => say(`${j}: ${e.message}`)); } }));
await browser.close();
await srv.stop();

// Headless smoke test: one screen and two phones join, tap and drag, and the
// garden should count the notes. Needs Google Chrome; starts its own server.
//   npm run e2e        (screenshots go to $OUT, default /tmp: sg-screen.png, sg-phone.png, sg-seq.png,
//                   and sg-rest.png, sg-rest-phone.png, sg-back.png for a song change)
// ARGS='--use-angle=swiftshader --enable-unsafe-swiftshader' draws without a graphics card, as CI does.
// GARDENS=many runs it all on a server with many gardens, as on a public address.
// URL=http://host:port points it at a running server instead. Exits 1 on any page error, or if
// the taps grew no notes.

import { chromium } from 'playwright';
import { startServer } from './test-server.mjs';
// URL= points it at a running server; otherwise it starts its own on a spare port (never the live 8370)
let again = null;
const own = process.env.URL ? null : await startServer({ SG_LEAVE_GRACE_MS: '1500', SG_GARDENS: process.env.GARDENS ?? '' });
const B = process.env.URL ?? own.url;
const OUT = process.env.OUT ?? '/tmp';
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', ...(process.env.ARGS?.split(' ') ?? [])] });
const errs = [];
let away = false;                     // the server is stopped on purpose, so pages may complain
const screen = await browser.newPage({ viewport: { width: 1600, height: 900 } });
screen.on('console', m => { if (m.type() === 'error' && !away) errs.push('screen: ' + m.text()); });
screen.on('pageerror', e => errs.push('screen: ' + e.message));
await screen.goto(B + '/');
await screen.waitForTimeout(1500);
// On a public server this went to a garden of its own, /garden/<code>. Phones go where its QR code says.
const garden = new URL(screen.url()).pathname;
const shown = await screen.$eval('#qr img', i => new URL(i.src).searchParams.get('for'));
const JOIN = B + new URL(shown).pathname;
console.log('garden', garden, 'phones join at', shown);
// which graphics this machine gives the page: a frame rate means nothing from a software renderer
console.log('webgl2:', await screen.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'none';
}));
await screen.mouse.click(800, 450);

const phones = [];
for (let i = 0; i < 2; i++) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const ph = await ctx.newPage();
  ph.on('pageerror', e => errs.push(`phone${i}: ` + e.message));
  ph.on('console', m => { if (m.type() === 'error' && !away) errs.push(`phone${i}: ` + m.text()); });
  await ph.goto(JOIN);
  phones.push(ph);
}
await screen.waitForTimeout(1500);
const frame = screen.frames().find(f => f.url().includes('/game/index.html'));
if (!frame) throw new Error(`no game frame on ${B}/ `);
// who each phone is to the screen: found by colour, because a phone's own id is a secret between it and the server
const colour = ph => ph.evaluate(() => document.documentElement.style.getPropertyValue('--me'));
const ids = [];
for (const ph of phones) ids.push(await frame.evaluate(c => [...window.__sg.band.players].find(([, p]) => p.color === c)?.[0], await colour(ph)));
const before = await frame.evaluate(() => ({ players: [...window.__sg.band.players.keys()].length, stats: window.__sg.garden.stats, ac: window.__sg.ac.state }));
console.log('before', JSON.stringify(before));
// tap pads on phone 0 (bells grid), drag on phone 1 (pads xy)
for (const [i, ph] of phones.entries()) {
  const pf = ph.frames().find(f => f.url().includes('controller.html'));
  const name = await ph.textContent('#name');
  const tip = await pf.textContent('#tip');
  console.log(`phone${i}`, name, '|', tip);
  const box = await (await ph.$('#pad')).boundingBox();
  for (let k = 0; k < 6; k++) {
    const x = box.x + box.width * (0.2 + 0.12 * k), y = box.y + box.height * 0.65;
    await ph.mouse.move(x, y); await ph.mouse.down(); await ph.waitForTimeout(120); await ph.mouse.move(x + 20, y - 40); await ph.mouse.up();
  }
}
// everywhere a plant can stand is somewhere: one that isn't turns the whole sky black
{
  const nowhere = await frame.evaluate(async () => { const { place } = await import('/game/world/common.js'); return Array.from({ length: 126 }, (_, i) => i / 100).filter(z => { const p = place(0.3, z); return ![p.x, p.y, p.z].every(Number.isFinite) || p.z > 3; }); });
  if (nowhere.length) errs.push(`plants have nowhere to stand at a depth of ${nowhere.join()}`);
}
// hold a bass pad: the note has to last as long as the finger, and go when it does
{
  const ph = phones[0], pf = ph.frames().find(f => f.url().includes('controller.html'));
  await pf.click('.inst[data-id="bass"]');
  const box = await (await pf.$('.pad[data-idx="4"]')).boundingBox();
  const switchTo = label => pf.click(`.modes button:has-text("${label}")`), glow = () => pf.evaluate(() => [...document.querySelectorAll('.pad.root')].map(p => p.dataset.idx).join());
  const plain = await glow();
  await switchTo('Scale');
  const held = () => frame.evaluate(id => window.__sg.band.players.get(id).bass?.pad ?? null, ids[0]);
  const onScale = () => frame.evaluate(id => window.__sg.band.players.get(id).bass?.scale, ids[0]);
  await ph.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await ph.mouse.down();
  await ph.waitForTimeout(3500);                   // longer than the screen waits for a phone that has gone quiet
  const during = await held(), lit = await glow(), scale = await onScale();
  // A screen with no graphics card can take a while to hear the phone, so wait for the pad that should sound; but less than the
  // 1.9 s after which it would let go of a silent phone's note by itself, so a lift that never arrives still fails.
  const soon = async want => { const by = Date.now() + 1500; await ph.waitForTimeout(300); let pad = await held(); while (pad !== want && Date.now() < by) { await ph.waitForTimeout(50); pad = await held(); } return pad; };
  await ph.mouse.up();
  const then = await soon(null);
  console.log('bass held for 3.5 s: pad', during, 'and after letting go:', then, '· root pads lit:', lit);
  // two fingers: the newer pad takes over, and lifting it goes back to the one still held
  const cdp = await ph.context().newCDPSession(ph), spot = async i => { const b = await (await pf.$(`.pad[data-idx="${i}"]`)).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: i }; };
  const touch = async (want, type, ...pads) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: await Promise.all(pads.map(spot)) }); return soon(want); };
  const two = [await touch(0, 'touchStart', 0), await touch(5, 'touchStart', 0, 5), await touch(0, 'touchEnd', 5), await touch(3, 'touchStart', 0, 3), await touch(3, 'touchEnd', 0), await touch(null, 'touchEnd', 3)];   // touchEnd names the finger that lifts
  console.log('bass, two fingers:', JSON.stringify(two));
  if (two.join() !== '0,5,0,3,3,') errs.push(`two fingers on the bass sounded pads ${JSON.stringify(two)}, not 0, 5, back to 0, 3, still 3, none`);
  if (during !== 4 || then !== null) errs.push(`a held bass note: pad ${during} while held, ${then} after`);
  if (!lit || plain || !scale) errs.push(`the bass's scale: pads lit ${lit}, before switching ${plain}, the screen heard ${scale}`);
  // while one finger holds a note, another can still work the switch and pick an instrument
  const press = async sel => { const b = await (await pf.$(sel)).boundingBox(); const at = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 9 }; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await spot(1), at] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [at] }); };
  await touch(1, 'touchStart', 1);
  await press('.modes button:has-text("Chord")');
  const busy = [await pf.textContent('.modes .on'), await soon(1)];
  await press('.inst[data-id="bells"]');
  busy.push(await pf.evaluate(() => document.querySelector('.inst.on').dataset.id), await soon(null));
  await touch(null, 'touchEnd', 1);
  console.log('with a note held, a second finger:', JSON.stringify(busy));
  if (busy.join() !== 'Chord,1,bells,') errs.push(`a second finger while holding a bass note: ${JSON.stringify(busy)}`);
  await pf.click('.inst[data-id="bass"]');
  if (await glow()) errs.push('bass pads still lit after switching back');
  await pf.click('.inst[data-id="bells"]');
}
// the lead: the zone that lights is the one that sounds, a slide takes the note along, and it ends with the finger
{
  const ph = phones[0], pf = ph.frames().find(f => f.url().includes('controller.html'));
  await pf.click('.inst[data-id="lead"]');
  await pf.click('.modes button:has-text("Glass")');
  const zone = async k => { const b = await (await pf.$$('.zone'))[k].boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const lit = () => pf.evaluate(() => [...document.querySelectorAll('.zone')].findIndex(z => z.classList.contains('on')));
  const heard = () => frame.evaluate(id => window.__sg.band.players.get(id).held?.zone ?? -1, ids[0]);
  const agree = async want => { const by = Date.now() + 1500; let h = await heard(); while (h !== want && Date.now() < by) { await ph.waitForTimeout(50); h = await heard(); } return [await lit(), h]; };
  await ph.mouse.move(...await zone(2));
  await ph.mouse.down();
  const sung = [await agree(2)];
  await ph.mouse.move(...await zone(7), { steps: 6 });
  sung.push(await agree(7));
  await ph.mouse.up();
  sung.push(await agree(-1));
  // an even drag from bottom to top: every zone is heard, in order; and a flick that jumps over zones still plays them
  await frame.evaluate(() => { const e = window.__sg.engine, sing = e.sing, log = window.__sung = []; e.sing = (m, ...a) => { const v = sing(m, ...a), set = v.setNote; log.push(m); v.setNote = (m, ...b) => { if (m !== log.at(-1)) log.push(m); return set(m, ...b); }; return v; }; });
  const runs = [];
  for (const [steps, wait] of [[60, 16], [4, 16]]) {
    await frame.evaluate(() => { window.__sung.length = 0; });
    const [x, low] = await zone(0), [, high] = await zone(9);
    await ph.mouse.move(x, low); await ph.mouse.down(); await ph.waitForTimeout(250);
    for (let i = 1; i <= steps; i++) { await ph.mouse.move(x, low + (high - low) * i / steps); await ph.waitForTimeout(wait); }
    await agree(9); await ph.mouse.up(); await agree(-1);
    const notes = await frame.evaluate(() => [...window.__sung]);
    runs.push([new Set(notes).size, notes.length]);
  }
  console.log('lead, dragged and flicked bottom to top: different notes, notes in all:', JSON.stringify(runs));
  // (a chord changing on the way can add a note or two)
  if (runs.some(([n]) => n < 10)) errs.push(`a drag on the lead skipped notes: ${JSON.stringify(runs)}`);
  // legato: a second finger takes the same note along, and lifting it lets the note back
  const cdp = await ph.context().newCDPSession(ph), at = async k => { const [x, y] = await zone(k); return { x, y, id: k }; };
  const touch = async (want, type, ...ks) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: await Promise.all(ks.map(at)) }); return (await agree(want))[1]; };
  const began = () => frame.evaluate(id => window.__sg.band.players.get(id).held?.startStep, ids[0]);
  const legato = [await touch(1, 'touchStart', 1)], first = await began();
  legato.push(await touch(6, 'touchStart', 1, 6), await touch(1, 'touchEnd', 6), await touch(8, 'touchStart', 1, 8), await touch(8, 'touchEnd', 1));
  const same = first === await began();
  legato.push(await touch(-1, 'touchEnd', 8));
  console.log('lead, legato:', JSON.stringify(legato), '· one note throughout:', same);
  if (legato.join() !== '1,6,1,8,8,-1' || !same) errs.push(`two fingers on the lead: ${JSON.stringify(legato)}, one note throughout: ${same}`);
  const homes = await pf.evaluate(() => document.querySelectorAll('.zone.root').length);
  // every note of the scale: more zones, and the screen hears the same one the phone lights
  await pf.click('.modes button:has-text("All notes")');
  await ph.mouse.move(...await zone(8));
  await ph.mouse.down();
  const all = [await agree(8), await frame.evaluate(id => window.__sg.band.players.get(id).held?.all, ids[0]), await pf.evaluate(() => [document.querySelectorAll('.zone').length, document.querySelectorAll('.zone.pass').length])];
  await ph.mouse.up();
  await agree(-1);
  await pf.click('.modes button:has-text("All notes")');
  console.log('lead, all notes:', JSON.stringify(all));
  if (all.flat(2).slice(0, 4).join() !== '8,8,true,10' || !(all[2][1] > 0)) errs.push(`the lead on all notes: ${JSON.stringify(all)}`);
  console.log('lead, zone lit and heard:', JSON.stringify(sung), '· root zones:', homes);
  if (sung.join() !== '2,2,7,7,-1,-1' || !homes) errs.push(`the lead: zones ${JSON.stringify(sung)}, ${homes} of them the root`);
  await pf.click('.inst[data-id="bells"]');
}
await screen.waitForTimeout(1500);
const after = await frame.evaluate(() => ({ players: [...window.__sg.band.players.keys()].length, stats: window.__sg.garden.stats }));
console.log('after', JSON.stringify(after));
// the 3D picture is really being drawn: a black screen would pass everything else here
const drawn = await frame.evaluate(() => { const v = window.__sg.view; return v && { mode: v.mode, size: v.size, ready: v.ready, frames: v.frames }; });
console.log('picture', JSON.stringify(drawn));
if (!(drawn?.frames > 0)) errs.push('the 3D picture never drew a frame');
const chord = await phones[0].frames().find(f => f.url().includes('controller.html')).textContent('#chord');
console.log('phone0 chord bar:', chord);
// the drum sequencer: phone 1 picks drums, which open on the loop, and paints a beat; the screen should play it
{
  const ph = phones[1];
  const pf = ph.frames().find(f => f.url().includes('controller.html'));
  await pf.click('.inst[data-id="drums"]');
  const hint = () => pf.textContent('#tip .txt'), hints = [await hint()];
  await frame.evaluate(() => { const e = window.__sg.engine; window.__drums = 0; const d = e.drum; e.drum = (...a) => { window.__drums++; return d(...a); }; });
  for (const [s, d] of [[0, 0], [4, 0], [8, 0], [12, 0], [2, 1], [10, 1], [6, 3], [14, 3]]) await pf.click(`.cell[data-s="${s}"][data-d="${d}"]`);
  await screen.waitForTimeout(3500);
  const id = ids[1];
  const seq = await frame.evaluate(id => ({ pattern: window.__sg.band.pattern(id), drums: window.__drums }), id);
  const lit = await pf.$$eval('.cell.on', cs => cs.length);
  console.log('sequencer', JSON.stringify(seq), 'cells lit on phone', lit);
  if (seq.pattern.filter(Boolean).length !== 8 || lit !== 8) errs.push('the sequencer pattern did not reach the screen and back');
  if (!(seq.drums > 0)) errs.push('the sequencer pattern never played');
  await ph.screenshot({ path: `${OUT}/sg-seq.png` });
  // the hints lead from a beat to a fill over it, and once that is found they stop
  hints.push(await hint());
  // while a finger paints, an older loop that arrives from the screen changes nothing, the hint included
  const spare = await pf.locator('.cell[data-s="1"][data-d="5"]').boundingBox(), at = [spare.x + spare.width / 2, spare.y + spare.height / 2];
  await ph.mouse.move(...at); await ph.mouse.down();
  await pf.evaluate(() => { const txt = document.querySelector('#tip .txt'); window.__hints = []; new MutationObserver(() => window.__hints.push(txt.textContent)).observe(txt, { childList: true, characterData: true, subtree: true }); });
  await ph.evaluate(() => document.getElementById('pad').contentWindow.postMessage({ vnc: 1, t: 'msg', d: { k: 'pat', p: [1, ...new Array(15).fill(0)] } }, location.origin));
  await ph.waitForTimeout(100);
  if ((await pf.evaluate(() => window.__hints)).length) errs.push('the hint goes back and forth while a finger paints');
  await ph.mouse.up(); await ph.mouse.down(); await ph.mouse.up();
  await ph.waitForTimeout(700);
  await pf.click('.modes button:has-text("Fill")');
  hints.push(await hint());
  // back on the loop, it is all there at once: cleared before the screen has said a word, it can still be put back
  const undo = await pf.evaluate(() => {
    [...document.querySelectorAll('.modes button')].find(b => b.textContent === 'Loop').click();
    const lit = document.querySelectorAll('.cell.on').length, clear = document.querySelector('.clear');
    clear.click();
    const said = clear.textContent;
    clear.click();
    return `${lit} ${said}`;
  });
  if (undo !== '8 Undo') errs.push(`coming back from Fill, the loop is not there to clear and undo (${undo})`);
  await pf.waitForFunction(() => document.querySelectorAll('.cell.on').length === 8, null, { timeout: 4000 }).catch(() => errs.push('the loop did not come back after Fill'));
  hints.push(await hint());
  console.log('drum hints:', hints.join(' | '));
  if (hints.join() !== 'lay down a beat,add a Fill on top →,play over your beat,') errs.push('the drums do not open on the loop and lead to a fill');
  // Clear empties the loop on the screen, and the same button then puts it back
  const played = () => frame.evaluate(id => JSON.stringify(window.__sg.band.pattern(id)), id);
  await pf.click('.clear');
  await screen.waitForTimeout(700);
  const cleared = await played();
  await pf.click('.clear');
  await screen.waitForTimeout(1200);
  const back = await played(), relit = await pf.$$eval('.cell.on', cs => cs.length);
  console.log('clear then undo:', cleared, back, 'cells lit on phone', relit);
  if (/[1-9]/.test(cleared)) errs.push('Clear left some of the loop playing');
  if (back !== JSON.stringify(seq.pattern) || relit !== lit) errs.push('Undo did not bring the loop back');
  // a phone locks for longer than the server holds its place, then wakes: its loop and its instrument are as it left them
  await ph.goto('about:blank');
  await frame.waitForFunction(id => !window.__sg.band.players.has(id), id, { timeout: 15000 });
  await ph.goto(JOIN);
  await screen.waitForTimeout(2000);
  const woke = await frame.evaluate(id => ({ pattern: JSON.stringify(window.__sg.band.pattern(id)), inst: window.__sg.band.players.get(id)?.inst }), id);
  const wf = ph.frames().find(f => f.url().includes('controller.html'));
  const wokeLit = await wf.$$eval('.cell.on', cs => cs.length), dot = await wf.$$eval('.inst.looping', b => b.map(x => x.dataset.id).join());
  console.log('after a locked phone wakes:', JSON.stringify(woke), 'cells lit on phone', wokeLit, 'loop marked on', dot);
  if (woke.pattern !== back || wokeLit !== lit) errs.push('a phone that locked for a while lost its loop');
  if (woke.inst !== 'drums') errs.push('the screen and a phone that came back disagree about the instrument');
  if (dot !== 'drums') errs.push('the phone does not show that its loop is playing');
  // the same on another instrument: the loop comes back quietly, not as if every step had just been tapped, and its light shows
  await wf.click('.inst[data-id="pads"]');
  await ph.goto('about:blank');
  await frame.waitForFunction(id => !window.__sg.band.players.has(id), id, { timeout: 15000 });
  await frame.evaluate(() => { const g = window.__sg.garden, e = g.event; window.__tapped = 0; g.event = ev => { if (ev.kind === 'drum' && !ev.loop) window.__tapped++; return e(ev); }; });
  await ph.goto(JOIN);
  await screen.waitForTimeout(2000);
  const quiet = await frame.evaluate(id => ({ pattern: JSON.stringify(window.__sg.band.pattern(id)), tapped: window.__tapped }), id);
  const af = ph.frames().find(f => f.url().includes('controller.html')), light = await af.$$eval('.inst.looping', b => b.length);
  console.log('and on another instrument:', JSON.stringify(quiet), 'loop light', light);
  if (quiet.pattern !== back || quiet.tapped) errs.push('a loop that comes back should come back whole, and quietly');
  if (!light) errs.push('the phone forgot to say that its loop is playing');
  await af.click('.inst[data-id="drums"]');
  // the screen reloads: its players start fresh with no loops, and the phone must show that
  await screen.reload();
  await screen.waitForTimeout(3000);
  const stale = await af.$$eval('.cell.on', cs => cs.length);
  console.log('after a screen reload, cells lit on phone', stale);
  if (stale !== 0) errs.push('the phone still shows a loop the screen forgot');
}
await screen.screenshot({ path: `${OUT}/sg-screen.png` });
// a song change: the drum loops rest, screen and phone count down, and the drums come back.
// Lament at 140 is the shortest loop, so ?clear=15 changes song about 27 s in, with a 7 s rest: long enough
// for a slow machine to be listening well before the noise begins.
{
  const ph = phones[1];
  const pf = ph.frames().find(f => f.url().includes('controller.html'));
  await screen.goto(B + garden + '?clear=15&progressions=lament&tempos=140&change=breeze');
  const fr = screen.frames().find(f => f.url().includes('/game/index.html'));
  await fr.waitForFunction(() => window.__sg);
  await screen.mouse.click(800, 450);
  await fr.waitForFunction(() => window.__sg.ac.state === 'running');
  // every sampled drum kit is in, whole: without them the garden's drums play and nobody would be told
  const kits = await fr.waitForFunction(() => window.__sg.engine.kits.size && [...window.__sg.engine.kits].map(([name, k]) => `${name} ${Object.values(k).filter(d => d.buffer.duration > 0.01).length}`), null, { timeout: 8000 }).then(h => h.jsonValue(), () => []);
  console.log('drum kits:', kits.join(', '));
  const listed = await (await fetch(`${B}/kits/kits.json`)).json();
  if (kits.length !== listed.length || kits.some(k => !k.endsWith(' 9'))) errs.push('the sampled drum kits did not all load');
  // when each drum loop hit and each beat sounds, in song time
  await fr.evaluate(() => { const { engine: e, ac, clock } = window.__sg; window.__hits = []; const d = e.drum; e.drum = (name, at, o) => { if (name === 'kick') window.__hits.push(clock.now() + at - ac.currentTime); return d(name, at, o); }; window.__sweeps = []; const sw = e.sweep; e.sweep = (at, peak, wash, o) => { window.__sweeps.push({ rise: peak - at, wash, peak: clock.now() + peak - ac.currentTime }); return sw(at, peak, wash, o); }; });
  for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) await pf.click(`.cell[data-s="${s}"][data-d="0"]`);
  try {
    await pf.waitForSelector('.seq.rest', { timeout: 40000 });
    const t0 = Date.now();
    await screen.waitForTimeout(3400);
    const tip = await pf.textContent('#tip .txt');
    await screen.screenshot({ path: `${OUT}/sg-rest.png` });
    await ph.screenshot({ path: `${OUT}/sg-rest-phone.png` });
    await pf.waitForSelector('.seq:not(.rest)', { timeout: 12000 });
    const rested = Date.now() - t0;
    await screen.waitForTimeout(350);
    await screen.screenshot({ path: `${OUT}/sg-back.png` });
    await screen.waitForTimeout(1500);
    const { hits, sweeps } = await fr.evaluate(() => ({ hits: window.__hits, sweeps: window.__sweeps }));
    const gap = Math.max(...hits.slice(1).map((h, i) => h - hits[i]));
    console.log(`song change: phone said "${tip}", dimmed ${rested} ms; longest gap between kicks ${gap.toFixed(2)} s (${hits.length} kicks)`);
    if (!/drums back in \d/.test(tip)) errs.push('the phone did not count down the rest');
    if (Math.abs(gap - (16 + 1) * (60 / 140)) > 0.1) errs.push(`the drum loop should rest 4 bars (a 7.29 s gap), not ${gap.toFixed(2)} s`);
    // the noise rises for 8 bars, peaks on the new song's first beat (one beat after the last kick) and washes out over the rest
    const sw = sweeps[0];
    const last = hits.filter(h => h < (sw?.peak ?? 0) - 0.1).pop();
    console.log('noise', JSON.stringify(sw), 'peaks', sw ? (sw.peak - last).toFixed(2) : '-', 's after the last kick');
    if (!sw || Math.abs(sw.rise - 13.71) > 0.1 || Math.abs(sw.wash - 6.86) > 0.1 || Math.abs(sw.peak - last - 60 / 140) > 0.1) errs.push('the noise between songs is missing or mistimed');
  } catch (e) { errs.push('song change: ' + e.message.split('\n')[0]); }
}
await phones[0].screenshot({ path: `${OUT}/sg-phone.png` });
// the server restarts and the phones come back in another order, so their colours change places: the garden must
// follow, or someone's notes would grow in another player's colour
if (own) {
  away = true;
  await phones[0].goto('about:blank');
  await own.stop();
  again = await startServer({ SG_LEAVE_GRACE_MS: '1500', SG_GARDENS: process.env.GARDENS ?? '', PORT: String(own.port) });
  await phones[1].waitForFunction(() => document.getElementById('conn').textContent === '', null, { timeout: 15000 });
  await phones[0].goto(JOIN);
  await screen.waitForTimeout(3000);
  const fr = screen.frames().find(f => f.url().includes('/game/index.html'));
  const seen = await Promise.all(phones.map(async (ph, i) => [ids[i], await colour(ph)]));
  const grown = await fr.evaluate(ids => ids.map(id => window.__sg.band.players.get(id)?.color), seen.map(s => s[0]));
  console.log('after a server restart, colours on the phones', seen.map(s => s[1]).join(), 'and in the garden', grown.join());
  away = false;
  if (seen.some((s, i) => s[1] !== grown[i])) errs.push('after a server restart the garden has a player in the wrong colour');
  const pads = await Promise.all(phones.map(ph => ph.frames().find(f => f.url().includes('controller.html')).evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--me').trim())));
  if (seen.some((s, i) => s[1] !== pads[i])) errs.push(`after a server restart a phone's instrument is in the wrong colour (${pads})`);
}
// a phone whose window changes size all through the load, as when the browser's bars settle (this once threw)
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), ph = await ctx.newPage();
  ph.on('pageerror', e => errs.push('a phone resized while loading: ' + e.message));
  await ph.addInitScript(() => { if (top !== window) return; const ch = new MessageChannel(); let n = 0; ch.port1.onmessage = () => { dispatchEvent(new Event('resize')); if (n++ < 4000) ch.port2.postMessage(0); }; ch.port2.postMessage(0); });
  await ph.goto(JOIN);
  await ph.waitForTimeout(1000);
  await ctx.close();
}
// on a public server: someone else opens the site, and gets an empty garden of their own
if (garden !== '/') {
  const ctx = await browser.newContext(), other = await ctx.newPage();
  await other.goto(`${B}/?quality=low`);
  await other.waitForFunction(() => !document.getElementById('qr').classList.contains('hide'));
  const theirs = new URL(other.url()).pathname, inIt = await other.evaluate(() => document.getElementById('qr').classList.contains('in'));
  console.log('someone else opens the site:', theirs, inIt ? 'with our players in it' : 'with nobody in it');
  if (theirs === garden || inIt) errs.push('two people who opened the site share a garden');
  await other.goto(`${B}/play`);
  await other.waitForFunction(() => /scan/.test(document.querySelector('#hello p').textContent), null, { timeout: 5000 }).catch(() => errs.push('a phone with no garden is not told what to do'));
  await other.screenshot({ path: `${OUT}/sg-no-garden.png` });
  await ctx.close();
}
if (after.stats.notes <= before.stats.notes) errs.push('no new notes: the taps never reached the game');
// a phone on its side: the end without the camera is ours, no end that has a margin of its own is, and a finger finds its pad after a flip
{
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }), ph = await ctx.newPage();
  ph.on('pageerror', e => errs.push(`sideways: ${e.message}`));
  await ph.goto(phones[0].url());
  await ph.waitForFunction(() => document.documentElement.classList.contains('in'));
  const pf = ph.frames().find(f => f.url().includes('controller.html'));
  await pf.click('.inst[data-id="bells"]');
  const turn = (way, left, right) => ph.evaluate(([way, left, right]) => {
    document.documentElement.style.cssText += `;--in-l:${left}px;--in-r:${right}px`;
    Object.defineProperty(window, 'orientation', { value: way, configurable: true });
    dispatchEvent(new Event('orientationchange'));
  }, [way, left, right]).then(() => ph.waitForTimeout(120)).then(() => pf.evaluate(() => { const s = getComputedStyle(document.body); return `${parseFloat(s.paddingLeft)}/${parseFloat(s.paddingRight)}`; }));
  const missed = async () => {
    let n = 0;
    for (const idx of [0, 4, 11]) {
      const b = await pf.locator(`.pad[data-idx="${idx}"]`).boundingBox();
      for (const x of [b.x + 4, b.x + b.width - 4]) {
        await ph.mouse.move(x, b.y + b.height / 2); await ph.mouse.down();
        if (!await pf.evaluate(i => document.querySelector(`.pad[data-idx="${i}"]`).matches('.hit,.held'), idx)) n++;
        await ph.mouse.up(); await ph.waitForTimeout(250);
      }
    }
    return n;
  };
  await turn(0, 0, 0);
  const got = { left: await turn(90, 59, 59), right: await turn(-90, 59, 59), wrongWay: await turn(90, 0, 40) };
  await turn(0, 0, 0);
  got.oneEnd = await turn(90, 40, 0);
  got.missed = await missed();
  got.flipped = await turn(-90, 0, 40);
  got.missedAfter = await missed();
  console.log('on its side, margins and touches gone astray', JSON.stringify(got));
  if (JSON.stringify(got) !== JSON.stringify({ left: '59/0', right: '10/59', wrongWay: '0/40', oneEnd: '40/0', missed: 0, flipped: '0/40', missedAfter: 0 })) errs.push('a phone on its side has the wrong margins, or its pads answer in the wrong place');
  await ctx.close();
}
console.log('errors:', errs.length ? errs : 'none');
process.exitCode = errs.length ? 1 : 0;
await browser.close();
await (again ?? own)?.stop();

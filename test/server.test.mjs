// The server: one odd request never takes the room down, and phones keep their place.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import WebSocket from 'ws';
import { startServer } from '../tools/test-server.mjs';

let srv, many;   // one garden, as at home, and one server with many, as on a public address
before(async () => {
  const env = { SG_LEAVE_GRACE_MS: '400', SG_HEARTBEAT_MS: '150', SG_GARDENS: '' };
  [srv, many] = await Promise.all([startServer(env), startServer({ ...env, SG_GARDENS: 'many', SG_LIMITS: '{"phones":2,"screens":2,"visitor":8,"arrivals":60,"hello":500}' })]);
});
after(() => Promise.all([srv?.stop(), many?.stop()]));

// a raw GET, so odd paths like '//' reach the server unchanged
const get = (path, headers = {}, port = srv.port) => new Promise((resolve, reject) => {
  http.get({ host: 'localhost', port, path, headers }, res => {
    const parts = [];
    res.on('data', d => { parts.push(d); });
    res.on('end', () => { const raw = Buffer.concat(parts); resolve({ status: res.statusCode, type: res.headers['content-type'], headers: res.headers, raw, body: String(raw) }); });
  }).on('error', reject);
});

// a WebSocket client that queues what it receives
async function connect(role, garden, headers) {
  const ws = new WebSocket(`ws://localhost:${garden ? many.port : srv.port}/ws?role=${role}${garden ? `&g=${garden}` : ''}`, { headers });
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    const w = waiters.findIndex(x => x.pred(m));
    if (w >= 0) waiters.splice(w, 1)[0].resolve(m); else inbox.push(m);
  });
  ws.closed = new Promise(resolve => ws.on('close', code => resolve(code)));
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  ws.send2 = m => ws.send(JSON.stringify(m));
  ws.next = (pred = () => true, ms = 3000) => {
    const i = inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      waiters.push(w);
      setTimeout(() => { const j = waiters.indexOf(w); if (j >= 0) { waiters.splice(j, 1); reject(new Error('timed out waiting for a message')); } }, ms);
    });
  };
  return ws;
}
const is = t => m => m.t === t;
// what screens call the phone that says hello with this id
const known = id => `p-${createHash('sha256').update(id).digest('base64url').slice(0, 16)}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('pages and the QR are served', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/play', 'text/html'], ['/clock.js', 'text/javascript'], ['/qr.svg', 'image/svg+xml']]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.ok(r.type.startsWith(type), `${path}: ${r.type}`);
  }
  assert.equal((await get('/favicon.ico')).status, 204);
  assert.equal((await get('/nope.html')).status, 404);
  const info = JSON.parse((await get('/info')).body);
  assert.match(info.join, /\/play$/);
});

test('files arrive whole, compressed for a browser that takes it, and a second visit costs nothing', async () => {
  const path = '/vendor/three/three.core.js', file = fs.readFileSync(new URL(`../public${path}`, import.meta.url));
  const undo = { br: zlib.brotliDecompressSync, gzip: zlib.gunzipSync };
  for (const [accept, how] of [['gzip, deflate, br, zstd', 'br'], ['gzip, deflate', 'gzip'], ['br;q=0, gzip;q=0.5', 'gzip'], ['identity', undefined], [undefined, undefined]]) {
    const ask = accept ? { 'accept-encoding': accept } : {};
    const r = await get(path, ask);
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-encoding'], how, accept);
    assert.ok((how ? undo[how](r.raw) : r.raw).equals(file), `${accept}: the same bytes`);
    if (how) assert.ok(r.raw.length < file.length / 3, `${accept}: ${r.raw.length} of ${file.length}`);
    const again = await get(path, { ...ask, 'if-none-match': r.headers.etag });
    assert.equal(again.status, 304, 'a second visit costs nothing');
    assert.equal(again.raw.length, 0);
  }
  assert.equal((await get(path, { 'if-none-match': '"an-older-version"' })).status, 200);
});

test('an edited file is never served stale', async () => {
  const name = `edit-${process.pid}.js`, file = new URL(`../public/${name}`, import.meta.url), ask = { 'accept-encoding': 'gzip' };
  try {
    let etag;
    for (const text of ['one', 'two']) {   // the same length, moments apart
      fs.writeFileSync(file, text);
      const r = await get(`/${name}`, { ...ask, ...(etag && { 'if-none-match': etag }) });
      assert.equal(r.status, 200);
      assert.equal(String(zlib.gunzipSync(r.raw)), text);
      etag = r.headers.etag;
    }
  } finally { fs.rmSync(file, { force: true }); }
});

test('no request header can hold the server up', async () => {
  await get('/clock.js');
  for (const gap of [' ', ';', ',', 'q=0.']) {
    const t = performance.now();
    assert.equal((await get('/clock.js', { 'accept-encoding': `a${gap.repeat(15000 / gap.length)}b` })).status, 200);
    assert.ok(performance.now() - t < 100, `${JSON.stringify(gap)}: ${Math.round(performance.now() - t)} ms`);
  }
});

test('malformed URLs answer 400 and the server stays up', async () => {
  for (const path of ['//', '//a:b', '/%E0%A4%A', '/%zz']) assert.equal((await get(path)).status, 400, path);
  assert.equal((await get('/')).status, 200);
});

test('paths outside public/ are refused', async () => {
  for (const path of ['/../server.js', '/..%2fserver.js', '/%2e%2e/package.json', '/game/../../server.js']) {
    const r = await get(path);
    assert.ok([403, 404].includes(r.status), `${path}: ${r.status}`);
    assert.ok(!r.body.includes('WebSocketServer'), `${path} leaked server.js`);
  }
});

test('a phone joins, plays, renames, and its input reaches the screen', async () => {
  const screen = await connect('screen');
  assert.equal((await screen.next(is('init'))).t, 'init');
  const phone = await connect('phone');
  phone.send2({ t: 'hello', id: 'phone-aaaa1', name: 'Tester' });
  const you = await phone.next(is('you'));
  assert.equal(you.player.name, 'Tester');
  assert.match(you.player.color, /^#[0-9a-f]{6}$/);
  const join = await screen.next(is('join'));
  assert.equal(join.player.id, known('phone-aaaa1'));

  phone.send2({ t: 'in', d: { k: 'n', i: 'bells', p: 3 } });
  const input = await screen.next(is('in'));
  assert.deepEqual(input, { t: 'in', p: known('phone-aaaa1'), d: { k: 'n', i: 'bells', p: 3 } });

  phone.send2({ t: 'name', name: '<b>Ren</b>amed\u0001' });
  const ren = await screen.next(is('rename'));
  assert.equal(ren.player.name, 'bRen/bamed');

  screen.send2({ t: 'toPhone', p: '*', d: { k: 'beat', b: 1 } });
  assert.deepEqual((await phone.next(is('msg'))).d, { k: 'beat', b: 1 });
  phone.close(); screen.close();
  await sleep(600);   // let the grace run out so later tests start clean
});

test('ping answers pong, for phones and screens', async () => {
  for (const role of ['phone', 'screen']) {
    const ws = await connect(role);
    const c = Date.now();
    ws.send2({ t: 'ping', c });
    const p = await ws.next(is('pong'));
    assert.equal(p.c, c);
    assert.ok(Math.abs(p.s - Date.now()) < 1000);
    ws.close();
  }
});

test('a phone that blips keeps its slot and colour within the grace, and leaves after it', async () => {
  const screen = await connect('screen');
  await screen.next(is('init'));
  const a = await connect('phone');
  a.send2({ t: 'hello', id: 'phone-bbbb2', name: 'Blip' });
  const first = (await a.next(is('you'))).player;
  await screen.next(is('join'));
  a.close();
  await a.closed;
  await sleep(100);   // well inside the 400 ms grace
  const b = await connect('phone');
  b.send2({ t: 'hello', id: 'phone-bbbb2', name: 'Blip' });
  const again = (await b.next(is('you'))).player;
  assert.equal(again.color, first.color);
  assert.equal(again.index, first.index);
  b.close();
  const leave = await screen.next(is('leave'), 2000);
  assert.equal(leave.player.id, known('phone-bbbb2'));
  screen.close();
});

test('the newest socket for one phone wins, and the old one is told not to reconnect', async () => {
  const one = await connect('phone');
  one.send2({ t: 'hello', id: 'phone-cccc3', name: 'Twin' });
  await one.next(is('you'));
  const two = await connect('phone');
  two.send2({ t: 'hello', id: 'phone-cccc3', name: 'Twin' });
  await two.next(is('you'));
  assert.equal(await one.closed, 4000);
  assert.equal(two.readyState, WebSocket.OPEN);
  two.close();
  await sleep(600);
});

test('a late hello from a socket its page gave up on does not push out the live one', async () => {
  const [old, live] = [await connect('phone'), await connect('phone')];
  live.send2({ t: 'hello', id: 'phone-kkkk1', page: 'a', n: 2 });
  await live.next(is('you'));
  old.send2({ t: 'hello', id: 'phone-kkkk1', page: 'a', n: 1 });   // held up on bad Wi-Fi
  assert.equal(await old.closed, 4000);
  assert.equal(live.readyState, WebSocket.OPEN);
  live.send2({ t: 'name', name: 'Still here' });
  assert.equal((await live.next(is('you'))).player.name, 'Still here');
  const other = await connect('phone');   // a second tab counts from 1 and still wins
  other.send2({ t: 'hello', id: 'phone-kkkk1', page: 'b', n: 1 });
  await other.next(is('you'));
  assert.equal(await live.closed, 4000);
  other.close();
  await sleep(600);
});

test('a rename made while the screen was away shows when it comes back', async () => {
  const phone = await connect('phone');
  phone.send2({ t: 'hello', id: 'phone-dddd4', name: 'Before' });
  await phone.next(is('you'));
  phone.send2({ t: 'name', name: 'Afterward' });
  await phone.next(is('you'));
  const screen = await connect('screen');
  const init = await screen.next(is('init'));
  assert.equal(init.players.find(p => p.id === known('phone-dddd4'))?.name, 'Afterward');
  phone.close(); screen.close();
  await sleep(600);
});

test('two silent screens: only the first one\'s messages reach phones', async () => {
  const s1 = await connect('screen'); await s1.next(is('init'));
  const s2 = await connect('screen'); await s2.next(is('init'));
  const phone = await connect('phone');
  phone.send2({ t: 'hello', id: 'phone-eeee5' });
  await phone.next(is('you'));
  s2.send2({ t: 'toPhone', p: '*', d: { from: 2 } });
  s1.send2({ t: 'toPhone', p: '*', d: { from: 1 } });
  assert.deepEqual((await phone.next(is('msg'))).d, { from: 1 });
  await sleep(200);
  await assert.rejects(phone.next(is('msg'), 200));
  phone.close(); s1.close(); s2.close();
});

test('garbage on the socket is ignored', async () => {
  const phone = await connect('phone');
  phone.send('not json');
  phone.send2({ t: 'in', d: {} });   // input before hello
  phone.send2({ t: 'hello', id: 'phone-ffff6' });
  assert.equal((await phone.next(is('you'))).t, 'you');
  phone.close();
});

test('no message a phone or screen can send takes the server down', async () => {
  const no = { toString: 1, valueOf: 1 };   // can't be turned into text
  const odd = [{ t: 'hello', name: no }, { t: 'hello', id: no }, { t: 'name', name: no }, { t: 'toPhone', p: no, d: null }].map(m => JSON.stringify(m));
  for (const role of ['phone', 'screen']) {
    for (const bad of ['null', '3', '"hi"', '[]', '{}', 'x'.repeat(300 * 1024), ...odd]) {
      const ws = await connect(role);
      ws.on('error', () => {});
      ws.send(bad);
      await sleep(30);
      assert.equal((await get('/info')).status, 200, `${role} sent ${bad.slice(0, 10)}`);
      ws.terminate();
    }
    const ws = await connect(role);
    ws.on('error', () => {});
    ws._socket.write(Buffer.from([0xff, 0xff, 0xff, 0xff]));   // not a WebSocket frame
    await sleep(30);
    assert.equal((await get('/info')).status, 200, `${role} sent a broken frame`);
    ws.terminate();
  }
});

// beats as the game sends them; live: that screen's sound is on
const beat = (from, live) => ({ t: 'toPhone', p: '*', d: { k: 'beat', from, live } });
async function twoScreensAndAPhone(id) {
  const s1 = await connect('screen'); await s1.next(is('init'));
  const s2 = await connect('screen'); await s2.next(is('init'));
  const phone = await connect('phone');
  phone.send2({ t: 'hello', id });
  await phone.next(is('you'));
  return { s1, s2, phone, done: async () => { for (const w of [s1, s2, phone]) w.close(); await sleep(600); } };
}

test('phones keep the beat when the first screen goes quiet', async () => {
  const { s1, s2, phone, done } = await twoScreensAndAPhone('phone-gggg7');
  s1.send2(beat(1, true));
  assert.equal((await phone.next(is('msg'))).d.from, 1);
  for (let i = 0; i < 6; i++) s2.send2(beat(2, true));   // a burst isn't silence from screen 1
  await assert.rejects(phone.next(is('msg'), 200));
  await sleep(2000);                                     // screen 1 says nothing more
  for (let i = 0; i < 6; i++) s2.send2(beat(2, true));
  assert.equal((await phone.next(is('msg'))).d.from, 2);
  await done();
});

test('phones follow the screen that is making the sound, and never two at once', async () => {
  const { s1, s2, phone, done } = await twoScreensAndAPhone('phone-hhhh8');
  const heard = [];
  phone.on('message', raw => { const m = JSON.parse(raw); if (m.t === 'msg') heard.push(m.d.from); });
  const hears = async () => { await sleep(100); return heard.splice(0); };   // once everything sent has arrived
  const round = async (a, b) => { s1.send2(beat(1, a)); await sleep(20); s2.send2(beat(2, b)); await sleep(20); };
  for (let i = 0; i < 6; i++) await round(false, false);
  assert.deepEqual(await hears(), [1, 1, 1, 1, 1, 1], 'both silent: the first');
  await round(false, true);
  await hears();
  for (let i = 0; i < 6; i++) await round(false, true);
  assert.deepEqual(await hears(), [2, 2, 2, 2, 2, 2], 'only the second sounds: the second');
  for (let i = 0; i < 6; i++) await round(true, true);
  assert.deepEqual(await hears(), [2, 2, 2, 2, 2, 2], 'both sound: no change');
  s2.close();
  await s2.closed;
  await sleep(30);
  s1.send2(beat(1, true));
  await sleep(50);
  assert.deepEqual(heard, [1], 'the second leaves: back to the first');
  await done();
});

test('a phone that vanishes without closing leaves the garden; a quiet one that is there stays', async () => {
  const screen = await connect('screen');
  await screen.next(is('init'));
  const gone = await connect('phone');
  gone.send2({ t: 'hello', id: 'phone-iiii9', name: 'Gone' });
  const here = await connect('phone');
  here.send2({ t: 'hello', id: 'phone-jjjj0', name: 'Here' });
  await here.next(is('you')); await gone.next(is('you'));
  gone._socket.pause();   // reads nothing, answers nothing, never closes: a phone out of Wi-Fi range
  assert.equal((await screen.next(is('leave'), 3000)).player.name, 'Gone');
  assert.equal(here.readyState, WebSocket.OPEN);
  gone.terminate(); here.close(); screen.close();
  await sleep(600);
});

// ---- many gardens on one server, as on a public address
const publicly = (path, headers) => get(path, headers, many.port);

test('public: everyone who opens the site gets a garden of their own, and its settings come along', async () => {
  const [a, b] = [await publicly('/?demo&clear=60'), await publicly('/')];
  assert.equal(a.status, 302);
  assert.match(a.headers.location, /^\/garden\/[a-z]{6}\?demo&clear=60$/);
  assert.notEqual(a.headers.location.slice(0, 14), b.headers.location.slice(0, 14));
  const code = b.headers.location.slice(-6);
  for (const path of [`/garden/${code}`, `/play/${code}`, '/play']) assert.equal((await publicly(path)).status, 200, path);
  assert.equal((await publicly(`/play/${code.toUpperCase()}`)).headers.location, `/play/${code}`, 'typed in capitals');
  assert.equal((await publicly('/play/nonsense')).headers.location, '/play');
  assert.equal((await publicly('/garden/%0d%0ax')).headers.location, '/');
});

test('public: the big screen tells phones the address it was itself opened at, and which garden', async () => {
  const front = { host: 'garden.example', 'x-forwarded-proto': 'https' };
  const screen = await connect('screen', 'bcdfgg', front);
  assert.equal((await screen.next(is('init'))).join, 'https://garden.example/play/bcdfgg');
  screen.close();
  const qr = await publicly('/qr.svg?g=bcdfgg', front);
  assert.equal(qr.status, 200);
  assert.notEqual(qr.body, (await publicly('/qr.svg?g=bcdfhh', front)).body);
  assert.equal((await publicly('/qr.svg')).status, 404);
  assert.ok(!(await publicly('/info')).body.includes('bcdfgg'), 'codes stay private');
});

test('public: two gardens never hear each other', async () => {
  const [sa, sb] = [await connect('screen', 'cccccc'), await connect('screen', 'dddddd')];
  const [pa, pb] = [await connect('phone', 'cccccc'), await connect('phone', 'dddddd')];
  const heard = { sa: [], sb: [], pa: [], pb: [] };
  for (const [k, ws] of Object.entries({ sa, sb, pa, pb })) ws.on('message', raw => heard[k].push(JSON.parse(raw)));
  // the same phone may be in both, and each garden hands out its own colours from the first
  pa.send2({ t: 'hello', id: 'phone-same1', name: 'Ann' });
  pb.send2({ t: 'hello', id: 'phone-same1', name: 'Ben' });
  await sleep(100);
  assert.equal(heard.pa[0].player.index, 0);
  assert.equal(heard.pb[0].player.index, 0);
  for (let i = 0; i < 6; i++) { sa.send2(beat('a', true)); sb.send2(beat('b', false)); }   // a sounding, b not: b's phones still get b's beat
  pa.send2({ t: 'in', d: { from: 'a' } });
  pb.send2({ t: 'in', d: { from: 'b' } });
  await sleep(150);
  const froms = k => [...new Set(heard[k].filter(m => m.d).map(m => m.d.from))].join();
  assert.deepEqual([froms('sa'), froms('sb'), froms('pa'), froms('pb')], ['a', 'b', 'a', 'b']);
  assert.equal(heard.pb.filter(is('msg')).length, 6, 'every beat of its own');
  assert.equal(heard.sa.find(is('join')).player.name, 'Ann');
  assert.equal(heard.sa.filter(is('join')).length, 1);
  for (const w of [sa, sb, pa, pb]) w.close();
  await sleep(600);
  assert.equal(JSON.parse((await publicly('/info')).body).gardens, 0, 'an empty garden is forgotten');
});

test('public: a garden that is full says so, and the others stay open', async () => {
  const join = async (id, garden) => { const ws = await connect('phone', garden); ws.send2({ t: 'hello', id }); return ws; };
  const [a, b] = [await join('phone-full1', 'ffffff'), await join('phone-full2', 'ffffff')];
  await a.next(is('you')); await b.next(is('you'));
  assert.equal(await (await join('phone-full3', 'ffffff')).closed, 4001);
  const back = await join('phone-full1', 'ffffff');   // someone who already has a place keeps it
  await back.next(is('you'));
  const other = await join('phone-full3', 'gggggg');
  await other.next(is('you'));
  for (const w of [a, b, back, other]) w.close();
});

test('public: a phone or screen that names no garden is told so', async () => {
  for (const role of ['phone', 'screen']) for (const g of ['&', 'BAD', 'aeiou', '../..']) assert.equal(await (await connect(role, g)).closed, 4004, `${role} ${g}`);
});

test('public: a flood from one phone is cut short', async () => {
  const [screen, phone] = [await connect('screen', 'hhhhhh'), await connect('phone', 'hhhhhh')];
  phone.send2({ t: 'hello', id: 'phone-flood' });
  await phone.next(is('you'));
  let got = 0;
  screen.on('message', raw => { if (JSON.parse(raw).t === 'in') got++; });
  for (let i = 0; i < 5000; i++) phone.send2({ t: 'in', d: { i } });
  await sleep(300);
  assert.ok(got > 100 && got <= 800, `${got} of 5000 got through`);
  phone.close(); screen.close();
});

test('at home there is one garden, and no codes', async () => {
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/garden/bcdfgg')).status, 404);
  assert.equal((await get('/play/bcdfgg')).status, 404);
});

test('public: a screen cannot learn enough to pass for one of its phones', async () => {
  const [screen, phone] = [await connect('screen', 'jjjjjj'), await connect('phone', 'jjjjjj')];
  phone.send2({ t: 'hello', id: 'phone-secret' });
  await phone.next(is('you'));
  const seen = (await screen.next(is('join'))).player.id;
  assert.notEqual(seen, 'phone-secret');
  const thief = await connect('phone', 'jjjjjj');
  thief.send2({ t: 'hello', id: seen });
  assert.notEqual((await thief.next(is('you'))).player.id, seen);
  screen.send2({ t: 'toPhone', p: seen, d: { k: 'hi' } });   // and messages to one phone still find it
  assert.equal((await phone.next(is('msg'))).d.k, 'hi');
  assert.equal(phone.readyState, WebSocket.OPEN);
  for (const w of [screen, phone, thief]) w.close();
});

const from = ip => ({ 'x-real-ip': ip });
test('public: one address cannot take every place, or try codes for ever', async () => {
  const mine = [];
  for (const g of ['kkkkkk', 'kkkkkm', 'kkkkkn', 'kkkkkp']) for (let i = 0; i < 2; i++) mine.push(await connect('screen', g, from('1.1.1.1')));
  assert.equal(await Promise.race([(await connect('screen', 'kkkkkq', from('1.1.1.1'))).closed, sleep(1000)]), 1013);
  const other = await connect('screen', 'mmmmmm', from('2.2.2.2'));
  await other.next(is('init'));
  other.close();
  for (const w of mine) w.close();
  let refused = 0;
  for (let i = 0; i < 130; i++) { const ws = await connect('screen', 'mmmmmm', from('2001:db8::' + i.toString(16))); if (await Promise.race([ws.closed, ws.next(is('init')).then(() => 0)]) === 1013) refused++; ws.close(); await ws.closed; }
  assert.ok(refused >= 10, `${refused} of 130 refused`);   // 60 a minute, and the run may straddle two
});

test('public: a garden takes a few screens, and a phone that never says hello is let go', async () => {
  const [a, b] = [await connect('screen', 'nnnnnn', from('3.3.3.3')), await connect('screen', 'nnnnnn', from('3.3.3.3'))];
  assert.equal(await (await connect('screen', 'nnnnnn', from('3.3.3.3'))).closed, 1013);
  assert.equal(await (await connect('phone', 'nnnnnn', from('3.3.3.3'))).closed, 1013);
  a.close(); b.close();
});

test('public: a screen that stops reading is dropped before it fills the memory', async () => {
  const small = await startServer({ SG_GARDENS: 'many', SG_LIMITS: '{"bytes":1e9,"messages":1e9,"queued":100000}' });
  const open = async role => { const ws = new WebSocket(`ws://localhost:${small.port}/ws?role=${role}&g=pppppp`); ws.on('error', () => {}); await new Promise(r => ws.once('open', r)); return ws; };
  try {
    const [stuck, phone] = [await open('screen'), await open('phone')];
    stuck._socket.pause();
    phone.send(JSON.stringify({ t: 'hello', id: 'phone-flood' }));
    const d = 'x'.repeat(3000);
    for (let i = 0; i < 100; i++) { for (let k = 0; k < 60; k++) phone.send(JSON.stringify({ t: 'in', d })); await sleep(5); }
    await sleep(300);
    // a garden can have six screens: all six places are free again only if the stuck one was dropped
    const six = [];
    for (let i = 0; i < 6; i++) six.push(await open('screen'));
    await sleep(100);
    assert.ok(six.every(w => w.readyState === WebSocket.OPEN), 'the stuck screen still holds its place');
    for (const w of [...six, phone, stuck]) w.terminate();
  } finally { await small.stop(); }
});

test('public: connections being turned away take nobody\'s place', async () => {
  const small = await startServer({ SG_GARDENS: 'many', SG_LIMITS: '{"all":10,"visitor":5}' });
  const rude = [];
  const open = (g, ip) => new Promise((resolve, reject) => { const ws = new WebSocket(`ws://localhost:${small.port}/ws?role=screen&g=${g}`, { headers: from(ip) }); ws.first = new Promise(r => { ws.once('message', m => r(JSON.parse(m).t)); ws.once('close', r); }); ws.once('error', reject); ws.once('open', () => resolve(ws)); });
  try {
    for (let i = 0; i < 30; i++) { const ws = await open('bad', '4.4.4.4'); ws._socket.pause(); rude.push(ws); }   // never answers the goodbye
    const ws = await open('qqqqqq', '5.5.5.5');
    assert.equal(await ws.first, 'init');
    ws.terminate();
  } finally { for (const ws of rude) ws.terminate(); await small.stop(); }
});

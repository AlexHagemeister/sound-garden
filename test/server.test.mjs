// The server: one odd request never takes the room down, and phones keep their place.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { startServer } from '../tools/test-server.mjs';

let srv;
before(async () => { srv = await startServer({ SG_LEAVE_GRACE_MS: '400' }); });
after(() => srv?.stop());

// a raw GET, so odd paths like '//' reach the server unchanged
const get = path => new Promise((resolve, reject) => {
  http.get({ host: 'localhost', port: srv.port, path }, res => {
    let body = '';
    res.on('data', d => { body += d; });
    res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
  }).on('error', reject);
});

// a WebSocket client that queues what it receives
async function connect(role) {
  const ws = new WebSocket(`ws://localhost:${srv.port}/ws?role=${role}`);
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
  assert.equal(join.player.id, 'phone-aaaa1');

  phone.send2({ t: 'in', d: { k: 'n', i: 'bells', p: 3 } });
  const input = await screen.next(is('in'));
  assert.deepEqual(input, { t: 'in', p: 'phone-aaaa1', d: { k: 'n', i: 'bells', p: 3 } });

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
  assert.equal(leave.player.id, 'phone-bbbb2');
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

test('a rename made while the screen was away shows when it comes back', async () => {
  const phone = await connect('phone');
  phone.send2({ t: 'hello', id: 'phone-dddd4', name: 'Before' });
  await phone.next(is('you'));
  phone.send2({ t: 'name', name: 'Afterward' });
  await phone.next(is('you'));
  const screen = await connect('screen');
  const init = await screen.next(is('init'));
  assert.equal(init.players.find(p => p.id === 'phone-dddd4')?.name, 'Afterward');
  phone.close(); screen.close();
  await sleep(600);
});

test('only the first screen\'s messages reach phones', async () => {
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

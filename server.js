// Sound Garden server: serves the big screen and the phone page, and relays
// between them over one WebSocket hub.
//
//   screen (laptop / projector)  ←→  hub  ←→  phones (scan the QR)
//
// Phones send input; the server forwards it to every screen. The game on the
// screen sends messages back to phones (beats, chord names); only one screen's
// messages are forwarded (see `voice`), so a second screen doesn't double them.
//
// At home there is one garden. On a public address (SG_GARDENS=many) there are many, told apart by a
// code in the address: opening the site goes to /garden/<code>, and its QR code leads to /play/<code>.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT ?? 8370);
// Same colours, same order, as vn.palette in public/sdk/vibenight.js (that file can't load in Node).
const PALETTE = ['#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43', '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8'];
const LEAVE_GRACE_MS = Number(process.env.SG_LEAVE_GRACE_MS ?? 8000);   // a phone that reloads or blips keeps its slot and colour (env override is for tests)
// Every socket is pinged this often, and dropped after two unanswered pings: a phone or TV that
// loses power or Wi-Fi never says goodbye, and would otherwise stay "connected" for many minutes.
const HEARTBEAT_MS = Number(process.env.SG_HEARTBEAT_MS ?? 10000);

const MANY = process.env.SG_GARDENS === 'many';
// Strangers reach a public server, so it has limits; at home there are none. SG_LIMITS changes them (tests do).
const LIMIT = { phones: Infinity, screens: Infinity, visitor: Infinity, arrivals: Infinity, all: Infinity, messages: Infinity, bytes: Infinity,
  queued: Infinity, message: 256 * 1024, hello: 0,
  ...(MANY && {
    phones: 30,            // playing in one garden: the fullest room the picture is made for (test/limits.test.mjs)
    screens: 6,            // showing one garden
    visitor: 150,          // connected from one address; a whole party shares one
    arrivals: 240,         // connections a minute from one address, so codes can't be guessed by trying them all
    all: 2000,             // connected in all
    messages: 400,         // a second from one connection; the rest are dropped...
    bytes: 64 * 1024,      // ...and so is anything past this much in a second
    message: 4 * 1024,     // the largest message
    queued: 512 * 1024,    // waiting for a connection that has stopped reading, before it is dropped
    hello: 10000,          // ms for a phone to say who it is
    ...JSON.parse(process.env.SG_LIMITS ?? '{}'),
  }) };

function lanAddress() {
  if (process.env.HOST) return process.env.HOST;
  const nets = os.networkInterfaces();
  const order = ['en0', 'en1', 'eth0', 'wlan0', ...Object.keys(nets)];
  for (const name of order) {
    for (const n of nets[name] ?? []) {
      if (n.family === 'IPv4' && !n.internal) return n.address;
    }
  }
  return 'localhost';
}
/** Where phones go to join. `req` is the big screen's: a public server is known by the address it was asked for. */
function joinUrl(code, req) {
  if (!code) return process.env.JOIN_URL ?? `http://${lanAddress()}:${PORT}/play`;
  const secure = /^(https|wss)\b/.test(req.headers['x-forwarded-proto'] ?? '');   // the host's front door speaks https for us
  return `${secure ? 'https' : 'http'}://${req.headers['x-forwarded-host'] ?? req.headers.host}/play/${code}`;
}

// A garden's code. No vowels, so it never spells anything, and nothing that looks like something else.
const LETTERS = 'bcdfghjkmnpqrstvwxz';
const CODE = new RegExp(`^[${LETTERS}]{6}$`);
const newCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const codeIn = url => { const g = url.searchParams.get('g') ?? ''; return CODE.test(g) ? g : null; };

// ---- static files ---------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

// A bad request answers 400, and anything else that throws answers 500: one odd
// request must never take the server, and the room's session, down.
const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    console.error('request failed:', req.url, err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

async function handle(req, res) {
  let p, url;
  try { url = new URL(req.url, 'http://x'); p = decodeURIComponent(url.pathname); }
  catch { res.writeHead(400); return res.end('bad request'); }   // e.g. '//' or a malformed %-escape
  if (MANY) {
    const go = to => { res.writeHead(302, { location: to + url.search, 'cache-control': 'no-store' }); res.end(); };
    if (p === '/') return go(`/garden/${newCode()}`);
    const [, page, code] = p.match(/^\/(garden|play)\/([^/]*)\/?$/) ?? [];
    if (page) {
      const plain = code.toLowerCase();   // typed from the screen, perhaps with a capital
      if (!CODE.test(plain)) return go(page === 'play' ? '/play' : '/');
      if (p !== `/${page}/${plain}`) return go(`/${page}/${plain}`);
      p = page === 'play' ? '/play' : '/';
    }
  }
  if (p === '/qr.svg') {
    const code = codeIn(url);
    if (MANY && !code) { res.writeHead(404); return res.end('which garden?'); }
    const svg = await QRCode.toString(joinUrl(MANY && code, req), { type: 'svg', margin: 1, color: { dark: '#04061a', light: '#ffffff' } });
    res.writeHead(200, { 'content-type': TYPES['.svg'], 'cache-control': 'no-store' });
    return res.end(svg);
  }
  if (p === '/info') {
    res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
    const playing = [...gardens.values()].reduce((n, g) => n + g.players.size, 0);
    // on a public server: which version this is, and nothing that would let someone into another's garden
    return res.end(JSON.stringify(MANY ? { gardens: gardens.size, players: playing, commit: process.env.RAILWAY_GIT_COMMIT_SHA } : { join: joinUrl(), players: playing }));
  }
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (p === '/') p = '/screen.html';
  if (p === '/play') p = '/play.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  let buf;
  try { buf = await fs.promises.readFile(file); }
  catch { res.writeHead(404); return res.end('not found'); }
  const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
  const how = SQUASHABLE.test(type) ? encodingFor(req.headers['accept-encoding']) : null;
  const hash = createHash('sha1').update(buf).digest('base64url');
  // no-cache: the browser asks every time, so an edit shows on the next reload, and hears "unchanged" if it is
  const headers = { 'content-type': type, 'cache-control': 'no-cache', vary: 'accept-encoding', etag: `"${hash}${how ? `-${how}` : ''}"` };
  if (req.headers['if-none-match']?.includes(headers.etag)) { res.writeHead(304, headers); return res.end(); }
  if (how) { buf = await squash(file, hash, how, buf); headers['content-encoding'] = how; }
  res.writeHead(200, { ...headers, 'content-length': buf.length });
  res.end(buf);
}

// Text goes out compressed: the big screen's 2.5 MB is about 0.5 MB. Each file is squashed once per version, off
// this thread (which relays everyone's taps), and kept.
const SQUASHABLE = /^text|json|svg/;
const SQUASH = {
  br: b => promisify(zlib.brotliCompress)(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length } }),
  gzip: b => promisify(zlib.gzip)(b, { level: 9 }),
};
const squashed = new Map();   // file and encoding → { hash, body }, body a promise so two askers share the work
function squash(file, hash, how, buf) {
  const key = `${how} ${file}`;
  let hit = squashed.get(key);
  if (hit?.hash !== hash) {
    squashed.set(key, hit = { hash, body: SQUASH[how](buf) });
    hit.body.catch(() => squashed.delete(key));   // this once it fails; next time it is tried afresh
  }
  return hit.body;
}
/** The best encoding this browser says it takes (browsers only offer br over https), or null for none. */
function encodingFor(accept = '') {
  const takes = new Set(accept.toLowerCase().split(',').map(e => e.split(';').map(x => x.trim())).filter(([, q]) => !/^q=0(\.0*)?$/.test(q ?? '')).map(([e]) => e));
  return ['br', 'gzip'].find(e => takes.has(e)) ?? null;
}

// ---- the hub ----------------------------------------------------------------------
// Each garden has its own screens, players and voice. It is there while anyone is, and is made by whoever
// comes first, so after a server restart a screen and its phones meet again under the same code.
const gardens = new Map();   // code ('' at home) → garden
function gardenFor(code) {
  let g = gardens.get(code);
  if (!g) {
    g = { code, sockets: 0, screens: new Set(),
      players: new Map(),    // id → { id, name, color, index, ws, leaveTimer }
      voice: null, voiceHeard: 0 };
    gardens.set(code, g);
  }
  return g;
}
const closeIfEmpty = g => { if (!g.sockets && !g.players.size && gardens.get(g.code) === g) gardens.delete(g.code); };
const pub = p => ({ id: p.id, name: p.name, color: p.color, colorName: `p${p.index + 1}`, index: p.index });
const send = (ws, m) => {
  if (ws?.readyState !== 1) return;
  if (ws.bufferedAmount > LIMIT.queued) return ws.terminate();   // it stopped reading, and would fill the memory
  ws.send(JSON.stringify(m));
};
// What everyone else calls a phone. The id it sends is a secret, which proves it is the same phone when it comes back.
const publicId = id => `p-${createHash('sha256').update(id).digest('base64url').slice(0, 16)}`;
const toScreens = (g, m) => { for (const s of g.screens) send(s, m); };
const cleanName = (s, fallback) => (typeof s === 'string' ? s : '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || fallback;
const FLOWERS = ['Fern', 'Moss', 'Iris', 'Sage', 'Clover', 'Poppy', 'Ivy', 'Lotus', 'Thistle', 'Willow', 'Basil', 'Daisy', 'Juniper', 'Lily', 'Reed', 'Tansy'];

function freeIndex(g) {
  const used = new Set([...g.players.values()].map(p => p.index));
  let i = 0;
  while (used.has(i)) i++;
  return i;
}

/**
 * Call fn with each message from a socket. Anything that isn't a JSON object is ignored, and
 * a message that makes fn throw is logged: like handle() above, one must never end the session.
 */
function onMessages(ws, fn) {
  let second = 0, count = 0, bytes = 0;
  ws.on('message', raw => {
    const now = Math.floor(Date.now() / 1000);
    if (now !== second) { second = now; count = bytes = 0; }
    if (++count > LIMIT.messages || (bytes += raw.length) > LIMIT.bytes) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try { fn(m); } catch (err) { console.error('message failed:', err); }
  });
}

// voice: the one screen whose messages reach the garden's phones. The first to connect, until another has a better
// claim: its sound is on and the voice's isn't, or it keeps sending beats while the voice says
// nothing (a TV switched off mid-cast, a frozen tab). Without that, phones lose the beat and
// chords while their taps still play.
const SILENT_BEATS = 4;      // beats from another screen, with none from the voice, before it takes over...
const SILENT_MS = 2000;      // ...if the voice has been quiet this long (a burst of beats isn't silence)
function pickVoice(g) {
  g.voice = [...g.screens].find(s => s.sounding) ?? [...g.screens][0] ?? null;
  g.voiceHeard = Date.now();
  for (const s of g.screens) s.unheard = 0;
}
/** Whether a message this screen just sent should go on to the phones. */
function speaks(g, ws, d) {
  const beat = d?.k === 'beat';
  if (beat) ws.sounding = d.live === true;
  if (ws !== g.voice && beat) {
    ws.unheard++;
    const silent = ws.unheard >= SILENT_BEATS && Date.now() - g.voiceHeard > SILENT_MS;
    if (silent || (ws.sounding && !g.voice?.sounding)) g.voice = ws;
  }
  if (ws !== g.voice) return false;
  g.voiceHeard = Date.now();
  for (const s of g.screens) s.unheard = 0;
  return true;
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: LIMIT.message, closeTimeout: 2000 });
// Who is connecting, by address: how many are connected, and how many came this minute.
const visitors = new Map();
let here = 0;   // let in and still connected; not wss.clients.size, which counts those being turned away too
/** An IPv6 address's first half: one home has a whole block of them. An IPv4 address as it is. */
function network(ip) {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [start, end] = ip.split('::').map(part => part.split(':').filter(Boolean));
  return [...start, ...Array(end ? Math.max(0, 8 - start.length - end.length) : 0).fill('0'), ...(end ?? [])].slice(0, 4).join(':');
}
/** Count this connection in, or say no. The host's front door tells us the address (x-real-ip). */
function admit(ws, req) {
  if (!MANY) return true;
  const who = network(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? '');
  const minute = Math.floor(Date.now() / 60000);
  let v = visitors.get(who);
  if (!v) visitors.set(who, v = { here: 0, minute, came: 0 });
  if (v.minute !== minute) { v.minute = minute; v.came = 0; }
  if (++v.came > LIMIT.arrivals || v.here >= LIMIT.visitor || here >= LIMIT.all) return false;
  v.here++; here++;
  ws.on('close', () => { v.here--; here--; });
  return true;
}

const heartbeat = setInterval(() => {
  for (const [who, v] of visitors) if (!v.here && v.minute !== Math.floor(Date.now() / 60000)) visitors.delete(who);
  for (const ws of wss.clients) {
    if (ws.missed >= 2) { ws.terminate(); continue; }   // its 'close' handler does the rest
    ws.missed++;
    ws.ping();
  }
}, HEARTBEAT_MS);
wss.on('close', () => clearInterval(heartbeat));

wss.on('connection', (ws, req) => {
  ws.missed = 0;
  ws.on('pong', () => { ws.missed = 0; });
  ws.on('message', () => { ws.missed = 0; });
  // A broken or oversized frame. ws closes the socket itself; unhandled, this would end the process.
  ws.on('error', err => console.error('socket error:', err.message));
  const url = new URL(req.url, 'http://x');
  const isScreen = url.searchParams.get('role') === 'screen';
  const code = MANY ? codeIn(url) : '';
  if (!admit(ws, req)) return ws.close(1013, 'busy');   // the pages try again
  if (code == null) return ws.close(4004, 'which garden?');
  if (isScreen && gardens.get(code)?.screens.size >= LIMIT.screens) return ws.close(1013, 'busy');
  const g = gardenFor(code), { screens, players } = g;
  g.sockets++;
  ws.on('close', () => { g.sockets--; closeIfEmpty(g); });
  if (isScreen) {
    screens.add(ws);
    ws.unheard = 0;
    if (!g.voice) pickVoice(g);
    send(ws, { t: 'init', players: [...players.values()].map(pub), join: joinUrl(code, req) });
    onMessages(ws, m => {
      if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, s: Date.now() });
      if (m.t !== 'toPhone' || !speaks(g, ws, m.d)) return;
      if (m.p === '*') { for (const p of players.values()) send(p.ws, { t: 'msg', d: m.d }); }
      else send(players.get(m.p)?.ws, { t: 'msg', d: m.d });
    });
    ws.on('close', () => { screens.delete(ws); if (ws === g.voice) pickVoice(g); });
    return;
  }

  // a phone: waits for its hello ({ id, name }) before joining
  let me = null;
  if (LIMIT.hello) { const late = setTimeout(() => { if (!me) ws.close(1013, 'no hello'); }, LIMIT.hello); ws.on('close', () => clearTimeout(late)); }
  onMessages(ws, m => {
    // SG_DEBUG=1 logs each phone's clock pings: server time minus phone time, plus the one-way trip
    if (m.t === 'ping') { if (process.env.SG_DEBUG) console.log(`ping ${me?.name} server-minus-phone=${Date.now() - m.c} ms`); return send(ws, { t: 'pong', c: m.c, s: Date.now() }); }
    if (m.t === 'hello') {
      if (me) return send(ws, { t: 'you', player: pub(me) });   // one player per socket
      const id = publicId(/^[a-z0-9-]{6,40}$/i.test(typeof m.id === 'string' ? m.id : '') ? m.id : randomUUID());
      const known = players.get(id);
      // A page numbers its sockets. If this one's hello was held up and the page has since moved
      // on to a later socket, that later one is the phone.
      if (known?.ws && typeof m.page === 'string' && known.page === m.page && m.n < known.n) return ws.close(4000, 'replaced');
      me = known;
      if (me) {
        clearTimeout(me.leaveTimer);
        // The same phone on a new socket (a second tab, or a reconnect that raced
        // another): the newest wins. 4000 tells the old one not to reconnect.
        if (me.ws && me.ws !== ws) me.ws.close(4000, 'replaced');
        me.ws = ws;
        const name = cleanName(m.name, me.name);
        if (name !== me.name) { me.name = name; toScreens(g, { t: 'rename', player: pub(me) }); }
      } else {
        if (players.size >= LIMIT.phones) return ws.close(4001, 'full');
        const index = freeIndex(g);
        me = { id, index, color: PALETTE[index % PALETTE.length], name: cleanName(m.name, FLOWERS[index % FLOWERS.length]), ws };
        players.set(id, me);
        toScreens(g, { t: 'join', player: pub(me) });
        console.log(`+ ${me.name} joined (${players.size} playing)`);
      }
      me.page = m.page;
      me.n = m.n;
      send(ws, { t: 'you', player: pub(me) });
    } else if (m.t === 'in' && me) {
      toScreens(g, { t: 'in', p: me.id, d: m.d });
    } else if (m.t === 'name' && me) {
      me.name = cleanName(m.name, me.name);
      toScreens(g, { t: 'rename', player: pub(me) });
      send(ws, { t: 'you', player: pub(me) });
    }
  });
  ws.on('close', () => {
    if (!me || me.ws !== ws) return;
    const gone = me;
    gone.ws = null;
    gone.leaveTimer = setTimeout(() => {
      players.delete(gone.id);
      toScreens(g, { t: 'leave', player: pub(gone) });
      console.log(`- ${gone.name} left (${players.size} playing)`);
      closeIfEmpty(g);
    }, LEAVE_GRACE_MS);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  🌱 Sound Garden\n`);
  console.log(`  Big screen:  http://localhost:${PORT}/${MANY ? '   (a new garden for everyone who opens it)' : ''}`);
  if (!MANY) console.log(`  Phones join: ${joinUrl()}   (same Wi-Fi; the QR on the screen points here)\n`);
});

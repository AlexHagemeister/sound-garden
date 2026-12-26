// Sound Garden server: serves the big screen and the phone page, and relays
// between them over one WebSocket hub.
//
//   screen (laptop / projector)  ←→  hub  ←→  phones (scan the QR)
//
// Phones send input; the server forwards it to every screen. The game on the
// screen sends messages back to phones (beats, chord names); only one screen's
// messages are forwarded (see `voice`), so a second screen doesn't double them.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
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
const joinUrl = () => process.env.JOIN_URL ?? `http://${lanAddress()}:${PORT}/play`;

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
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400); return res.end('bad request'); }   // e.g. '//' or a malformed %-escape
  if (p === '/qr.svg') {
    const svg = await QRCode.toString(joinUrl(), { type: 'svg', margin: 1, color: { dark: '#04061a', light: '#ffffff' } });
    res.writeHead(200, { 'content-type': TYPES['.svg'], 'cache-control': 'no-store' });
    return res.end(svg);
  }
  if (p === '/info') {
    res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ join: joinUrl(), players: players.size }));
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
const screens = new Set();
const players = new Map();   // id → { id, name, color, index, ws, leaveTimer }
const pub = p => ({ id: p.id, name: p.name, color: p.color, colorName: `p${p.index + 1}`, index: p.index });
const send = (ws, m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
const toScreens = m => { for (const s of screens) send(s, m); };
const cleanName = (s, fallback) => (typeof s === 'string' ? s : '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || fallback;
const FLOWERS = ['Fern', 'Moss', 'Iris', 'Sage', 'Clover', 'Poppy', 'Ivy', 'Lotus', 'Thistle', 'Willow', 'Basil', 'Daisy', 'Juniper', 'Lily', 'Reed', 'Tansy'];

function freeIndex() {
  const used = new Set([...players.values()].map(p => p.index));
  let i = 0;
  while (used.has(i)) i++;
  return i;
}

/**
 * Call fn with each message from a socket. Anything that isn't a JSON object is ignored, and
 * a message that makes fn throw is logged: like handle() above, one must never end the session.
 */
function onMessages(ws, fn) {
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try { fn(m); } catch (err) { console.error('message failed:', err); }
  });
}

// The one screen whose messages reach phones. The first to connect, until another has a better
// claim: its sound is on and the voice's isn't, or it keeps sending beats while the voice says
// nothing (a TV switched off mid-cast, a frozen tab). Without that, phones lose the beat and
// chords while their taps still play.
let voice = null;
const SILENT_BEATS = 4;      // beats from another screen, with none from the voice, before it takes over...
const SILENT_MS = 2000;      // ...if the voice has been quiet this long (a burst of beats isn't silence)
let voiceHeard = 0;
function pickVoice() {
  voice = [...screens].find(s => s.sounding) ?? [...screens][0] ?? null;
  voiceHeard = Date.now();
  for (const s of screens) s.unheard = 0;
}
/** Whether a message this screen just sent should go on to the phones. */
function speaks(ws, d) {
  const beat = d?.k === 'beat';
  if (beat) ws.sounding = d.live === true;
  if (ws !== voice && beat) {
    ws.unheard++;
    const silent = ws.unheard >= SILENT_BEATS && Date.now() - voiceHeard > SILENT_MS;
    if (silent || (ws.sounding && !voice?.sounding)) voice = ws;
  }
  if (ws !== voice) return false;
  voiceHeard = Date.now();
  for (const s of screens) s.unheard = 0;
  return true;
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
const heartbeat = setInterval(() => {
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
  const role = new URL(req.url, 'http://x').searchParams.get('role');
  if (role === 'screen') {
    screens.add(ws);
    ws.unheard = 0;
    if (!voice) pickVoice();
    send(ws, { t: 'init', players: [...players.values()].map(pub), join: joinUrl() });
    onMessages(ws, m => {
      if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, s: Date.now() });
      if (m.t !== 'toPhone' || !speaks(ws, m.d)) return;
      if (m.p === '*') { for (const p of players.values()) send(p.ws, { t: 'msg', d: m.d }); }
      else send(players.get(m.p)?.ws, { t: 'msg', d: m.d });
    });
    ws.on('close', () => { screens.delete(ws); if (ws === voice) pickVoice(); });
    return;
  }

  // a phone: waits for its hello ({ id, name }) before joining
  let me = null;
  onMessages(ws, m => {
    // SG_DEBUG=1 logs each phone's clock pings: server time minus phone time, plus the one-way trip
    if (m.t === 'ping') { if (process.env.SG_DEBUG) console.log(`ping ${me?.name} server-minus-phone=${Date.now() - m.c} ms`); return send(ws, { t: 'pong', c: m.c, s: Date.now() }); }
    if (m.t === 'hello') {
      if (me) return send(ws, { t: 'you', player: pub(me) });   // one player per socket
      const id = /^[a-z0-9-]{6,40}$/i.test(typeof m.id === 'string' ? m.id : '') ? m.id : `p-${Math.random().toString(36).slice(2, 10)}`;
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
        if (name !== me.name) { me.name = name; toScreens({ t: 'rename', player: pub(me) }); }
      } else {
        const index = freeIndex();
        me = { id, index, color: PALETTE[index % PALETTE.length], name: cleanName(m.name, FLOWERS[index % FLOWERS.length]), ws };
        players.set(id, me);
        toScreens({ t: 'join', player: pub(me) });
        console.log(`+ ${me.name} joined (${players.size} playing)`);
      }
      me.page = m.page;
      me.n = m.n;
      send(ws, { t: 'you', player: pub(me) });
    } else if (m.t === 'in' && me) {
      toScreens({ t: 'in', p: me.id, d: m.d });
    } else if (m.t === 'name' && me) {
      me.name = cleanName(m.name, me.name);
      toScreens({ t: 'rename', player: pub(me) });
      send(ws, { t: 'you', player: pub(me) });
    }
  });
  ws.on('close', () => {
    if (!me || me.ws !== ws) return;
    const gone = me;
    gone.ws = null;
    gone.leaveTimer = setTimeout(() => {
      players.delete(gone.id);
      toScreens({ t: 'leave', player: pub(gone) });
      console.log(`- ${gone.name} left (${players.size} playing)`);
    }, LEAVE_GRACE_MS);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  🌱 Sound Garden\n`);
  console.log(`  Big screen:  http://localhost:${PORT}/`);
  console.log(`  Phones join: ${joinUrl()}   (same Wi-Fi; the QR on the screen points here)\n`);
});

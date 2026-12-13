// Sound Garden server: serves the big screen and the phone page, and relays
// between them over one WebSocket hub.
//
//   screen (laptop / projector)  ←→  hub  ←→  phones (scan the QR)
//
// Phones send input; the server forwards it to every screen. The game on the
// screen sends messages back to phones (beats, chord names); only the first
// connected screen's messages are forwarded, so a second screen doesn't double them.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT ?? 8370);
// Same colours, same order, as vn.palette in public/sdk/vibenight.js (that file can't load in Node).
const PALETTE = ['#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43', '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8'];
const LEAVE_GRACE_MS = Number(process.env.SG_LEAVE_GRACE_MS ?? 8000);   // a phone that reloads or blips keeps its slot and colour (env override is for tests)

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
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(buf);
  });
}

// ---- the hub ----------------------------------------------------------------------
const screens = new Set();
const players = new Map();   // id → { id, name, color, index, ws, leaveTimer }
const pub = p => ({ id: p.id, name: p.name, color: p.color, colorName: `p${p.index + 1}`, index: p.index });
const send = (ws, m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
const toScreens = m => { for (const s of screens) send(s, m); };
const cleanName = (s, fallback) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || fallback;
const FLOWERS = ['Fern', 'Moss', 'Iris', 'Sage', 'Clover', 'Poppy', 'Ivy', 'Lotus', 'Thistle', 'Willow', 'Basil', 'Daisy', 'Juniper', 'Lily', 'Reed', 'Tansy'];

function freeIndex() {
  const used = new Set([...players.values()].map(p => p.index));
  let i = 0;
  while (used.has(i)) i++;
  return i;
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
wss.on('connection', (ws, req) => {
  const role = new URL(req.url, 'http://x').searchParams.get('role');
  if (role === 'screen') {
    screens.add(ws);
    send(ws, { t: 'init', players: [...players.values()].map(pub), join: joinUrl() });
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, s: Date.now() });
      if (m.t !== 'toPhone' || ws !== [...screens][0]) return;
      if (m.p === '*') { for (const p of players.values()) send(p.ws, { t: 'msg', d: m.d }); }
      else send(players.get(m.p)?.ws, { t: 'msg', d: m.d });
    });
    ws.on('close', () => screens.delete(ws));
    return;
  }

  // a phone: waits for its hello ({ id, name }) before joining
  let me = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    // SG_DEBUG=1 logs each phone's clock pings: server time minus phone time, plus the one-way trip
    if (m.t === 'ping') { if (process.env.SG_DEBUG) console.log(`ping ${me?.name} server-minus-phone=${Date.now() - m.c} ms`); return send(ws, { t: 'pong', c: m.c, s: Date.now() }); }
    if (m.t === 'hello') {
      const id = /^[a-z0-9-]{6,40}$/i.test(m.id ?? '') ? m.id : `p-${Math.random().toString(36).slice(2, 10)}`;
      me = players.get(id);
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

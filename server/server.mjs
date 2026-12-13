// Bhoot Pakad — online room server. Runs the same simulation as the browser.
//   node server.mjs            (PORT env, default 8790)
// Serves the client folder too, so one free web service can host everything.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from '../client/shared/sim.js';
import { Match } from '../cricket/shared/match.js';
import { ludoRooms, ludoJoin, ludoInput, ludoLeave } from './ludo-rooms.mjs';

const PORT = +process.env.PORT || 8790;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../client'), CRICKET_ROOT = path.resolve(HERE, '../cricket'), LUDO_ROOT = path.resolve(HERE, '../ludo');
const TICK = 1 / 30, SEND_EVERY = 2, MAX_ROOMS = 300;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4' };
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: [...rooms.values()].reduce((n, r) => n + r.clients.size, 0), cricket: matches.size, ludo: ludoRooms.size })); }
    let p = decodeURIComponent(u.pathname); if (p === '/cricket' || p === '/ludo') { res.writeHead(302, { location: p + '/' }); return res.end(); }
    if (p.endsWith('/')) p += 'index.html';
    let base = ROOT;
    if (p.startsWith('/cricket/')) { base = CRICKET_ROOT; p = p.slice('/cricket'.length); }
    else if (p.startsWith('/ludo/')) { base = LUDO_ROOT; p = p.slice('/ludo'.length); }
    const file = path.join(base, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end('not found'); }
});

// ---- rooms ----
const rooms = new Map(); // code -> { room, clients: Map<id, ws>, isPrivate }
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() { let c; do { c = Array.from({ length: 4 }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join(''); } while (rooms.has(c)); return c; }
function createRoom(isPrivate, code) {
  code = code || newCode();
  const r = { room: new Room({ code, isPrivate }), clients: new Map(), isPrivate, code };
  rooms.set(code, r); return r;
}
function quickRoom() {
  let best = null;
  for (const r of rooms.values()) if (!r.isPrivate && r.clients.size < r.room.size && (!best || r.clients.size > best.clients.size)) best = r;
  return best || createRoom(false);
}

// ---- Gully Cricket matches (1v1 or 2v2) ----
const matches = new Map(); // code -> { m: Match, clients, isPrivate, code, botAt }
const QUICK_BOT_AFTER = 7;
const optsOf = (m) => ({ mode: m.cmode === '2v2' ? '2v2' : '1v1', map: ['gully', 'chhat', 'maidan', 'beach'].includes(m.map) ? m.map : 'gully', overs: [1, 2, 3, 5].includes(+m.overs) ? +m.overs : undefined });
function createMatch(isPrivate, code, o = {}) {
  code = code || (() => { let c; do { c = Array.from({ length: 4 }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join(''); } while (matches.has(c) || rooms.has(c)); return c; })();
  const r = { m: new Match({ code, isPrivate, ...o }), clients: new Map(), isPrivate, code, botAt: isPrivate ? Infinity : QUICK_BOT_AFTER };
  matches.set(code, r); return r;
}
function quickMatch(o) {
  for (const r of matches.values()) if (!r.isPrivate && r.m.phase === 'wait' && r.m.mode === o.mode && r.m.filled < r.m.size) return r;
  return createMatch(false, null, o);
}

const BAD = /(fuck|shit|bitch|cunt|nigg|fag|rape|porn|sex|dick|pussy|chut|bhosd|madarc|behenc|lund|gand|randi|harami)/i;
function cleanName(n) {
  n = String(n || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14);
  if (!n || BAD.test(n.replace(/[^a-z]/gi, ''))) n = 'Kid' + ((Math.random() * 900 + 100) | 0);
  return n;
}

let seq = 0;
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });
wss.on('connection', (ws) => {
  let r = null, id = null, lastIn = 0;
  ws.on('message', (buf) => {
    let m; try { m = JSON.parse(buf); } catch (e) { return; }
    if (m.t === 'join' && !r && m.game === 'ludo') {
      if (ludoRooms.size >= MAX_ROOMS && m.mode !== 'join') { ws.send(JSON.stringify({ t: 'error', msg: 'Server full' })); return ws.close(); }
      const j = ludoJoin(ws, m, cleanName, (c) => rooms.has(c) || matches.has(c));
      if (!j) return ws.close();
      r = j.r; id = j.id; r.kind = 'ludo';
    } else if (r && r.kind === 'ludo' && typeof m.t === 'string' && m.t[0] === 'l') {
      const now = Date.now(); if (now - lastIn < 120) return; lastIn = now;
      ludoInput(r, id, m);
    } else if (m.t === 'join' && !r && m.game === 'cricket') {
      if (matches.size >= MAX_ROOMS && m.mode !== 'join') { ws.send(JSON.stringify({ t: 'error', msg: 'Server full' })); return ws.close(); }
      const o = optsOf(m);
      if (m.mode === 'create') r = createMatch(true, null, o);
      else if (m.mode === 'join') {
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        r = matches.get(code) || (code.length >= 4 ? createMatch(true, code, o) : null);
      } else r = quickMatch(o);
      if (!r) { ws.send(JSON.stringify({ t: 'error', msg: 'Bad room' })); return ws.close(); }
      id = 'p' + (++seq);
      if (!r.m.addPlayer(id, cleanName(m.name))) { ws.send(JSON.stringify({ t: 'error', msg: 'Room is full' })); r = null; return ws.close(); }
      r.clients.set(id, ws); r.kind = 'cricket';
      ws.send(JSON.stringify({ t: 'welcome', id, code: r.isPrivate ? r.code : null }));
      ws.send(JSON.stringify({ t: 's', s: r.m.snapshot() }));
    } else if (r && r.kind === 'cricket' && ['bowl', 'shot', 'run', 'rematch', 'emo', 'start', 'team'].includes(m.t)) {
      const now = Date.now(); if (now - lastIn < 80) return; lastIn = now;
      r.m.setInput(id, m);
    } else if (m.t === 'join' && !r) {
      if (rooms.size >= MAX_ROOMS && m.mode !== 'join') { ws.send(JSON.stringify({ t: 'error', msg: 'Server full' })); return ws.close(); }
      if (m.mode === 'create') r = createRoom(true);
      else if (m.mode === 'join') {
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        r = rooms.get(code) || (code.length >= 4 ? createRoom(true, code) : null);
      } else r = quickRoom();
      if (!r) { ws.send(JSON.stringify({ t: 'error', msg: 'Bad room' })); return ws.close(); }
      id = 'p' + (++seq);
      if (!r.room.addPlayer(id, cleanName(m.name))) { ws.send(JSON.stringify({ t: 'error', msg: 'Room is full' })); r = null; return ws.close(); }
      r.clients.set(id, ws);
      ws.send(JSON.stringify({ t: 'welcome', id, code: r.isPrivate ? r.code : null }));
    } else if (m.t === 'i' && r) {
      const now = Date.now(); if (now - lastIn < 25) return; lastIn = now;
      r.room.setInput(id, m);
    }
  });
  ws.on('close', () => {
    if (!r) return;
    if (r.kind === 'ludo') return ludoLeave(r, id);
    if (r.kind === 'cricket') { r.clients.delete(id); r.m.removePlayer(id); if (r.clients.size === 0) matches.delete(r.code); return; }
    r.clients.delete(id); r.room.removePlayer(id);
    if (r.clients.size === 0) rooms.delete(r.code);
  });
});

let tick = 0;
setInterval(() => {
  tick++;
  for (const r of rooms.values()) {
    r.room.step(TICK);
    if (tick % SEND_EVERY) continue;
    const msg = JSON.stringify({ t: 's', s: r.room.snapshot() });
    for (const ws of r.clients.values()) if (ws.readyState === 1 && ws.bufferedAmount < 256 * 1024) ws.send(msg);
  }
  for (const r of matches.values()) {
    r.m.step(TICK);
    if (r.m.phase === 'wait' && r.m.filled > 0) { r.botAt -= TICK; if (r.botAt <= 0) r.m.fillBots(); }
    if (tick % SEND_EVERY) continue;
    const msg = JSON.stringify({ t: 's', s: r.m.snapshot() });
    for (const ws of r.clients.values()) if (ws.readyState === 1 && ws.bufferedAmount < 256 * 1024) ws.send(msg);
  }
}, TICK * 1000);

server.listen(PORT, () => console.log(`Bhoot Pakad server on :${PORT}`));

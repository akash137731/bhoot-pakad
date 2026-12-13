// Online Ludo rooms: turn based, the server rolls the dice (crypto RNG) so nobody's phone can bias it.
import { randomInt } from 'node:crypto';
import { Ludo, SEATS_FOR, animTime } from '../ludo/shared/ludo.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TURN_SECS = 30, OFFLINE_SECS = 4, BOT_SECS = 0.9;
export const ludoRooms = new Map();
const records = new Map(); // lower-case name -> { name, played, won, lost, cuts, cutBy }
const fairDie = () => randomInt(1, 7); // uniform 1..6

function newCode(taken) { let c; do { c = Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join(''); } while (ludoRooms.has(c) || taken(c)); return c; }

function lobby(r) {
  return { code: r.code, host: r.host, opts: r.opts, seats: r.seats.map((s) => ({ name: s.name, bot: s.bot, online: s.online, me: false, id: s.id })) };
}
function send(ws, o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function broadcast(r, ev = []) {
  const rec = {}; for (const s of r.seats) if (!s.bot) { const x = records.get(s.name.toLowerCase()); if (x) rec[x.name] = x; }
  const base = { t: 'ls', lobby: lobby(r), g: r.g ? r.g.snapshot() : null, ev, deadline: r.deadline ? Math.max(0, r.deadline - Date.now()) : 0, colors: r.colors, rec };
  for (const [id, ws] of r.clients) send(ws, { ...base, you: r.seats.findIndex((s) => s.id === id) });
}

export function ludoJoin(ws, m, cleanName, takenCode) {
  const name = cleanName(m.name);
  let r;
  if (m.mode === 'create') {
    const code = newCode(takenCode);
    r = { code, seats: [], clients: new Map(), host: null, g: null, deadline: 0, busyUntil: 0, colors: [], idle: Date.now(), opts: { open: [1, 6], startOut: false, teams: 'off', jodi: true, friendly: true }, games: 0 };
    ludoRooms.set(code, r);
  } else {
    const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    r = ludoRooms.get(code);
    if (!r) { send(ws, { t: 'error', msg: 'Room nahi mila — code check karo' }); return null; }
  }
  const id = 'L' + randomInt(1e9);
  // rejoin: same name on an offline seat takes it back (phone slept / network dropped)
  let seat = r.seats.find((s) => !s.bot && !s.online && s.name.toLowerCase() === name.toLowerCase());
  if (seat) { seat.id = id; seat.online = true; }
  else {
    if (r.g) { send(ws, { t: 'error', msg: 'Game shuru ho chuka hai' }); return null; }
    if (r.seats.length >= 6) { send(ws, { t: 'error', msg: 'Room full hai (6 players)' }); return null; }
    let nm = name, k = 2; while (r.seats.some((s) => s.name.toLowerCase() === nm.toLowerCase())) nm = name.slice(0, 12) + k++;
    seat = { id, name: nm, bot: false, online: true };
    r.seats.push(seat);
  }
  if (!r.host || !r.seats.some((s) => s.id === r.host && s.online)) r.host = id;
  r.clients.set(id, ws); r.idle = Date.now();
  send(ws, { t: 'welcome', id, code: r.code });
  broadcast(r);
  return { r, id };
}

function startGame(r) {
  const n = r.seats.length; if (n < 2) return;
  r.colors = SEATS_FOR[n];
  r.g = new Ludo(r.seats.map((s, i) => ({ name: s.name, color: r.colors[i], bot: s.bot })), fairDie, { ...r.opts, id: r.code + '-' + Date.now().toString(36) + '-' + ++r.games });
  r.busyUntil = Date.now() + 600; armTimer(r);
  broadcast(r, [{ e: 'start' }, { e: 'turn', p: r.g.turn }]);
}
function armTimer(r) {
  if (!r.g || r.g.phase === 'over') { r.deadline = 0; return; }
  const s = r.seats[r.g.turn];
  const secs = s.bot ? BOT_SECS : !s.online ? OFFLINE_SECS : TURN_SECS;
  r.deadline = Math.max(Date.now(), r.busyUntil) + secs * 1000;
}
function act(r, kind, t, auto = false) {
  const g = r.g; let ev;
  if (kind === 'roll') ev = g.roll(g.turn);
  else ev = g.move(g.turn, t, auto);
  if (!ev.length) return;
  if (auto) ev.unshift({ e: 'auto', p: r.g.turn });
  if (g.phase === 'over') saveRecords(g);
  r.busyUntil = Date.now() + animTime(ev) * 1000;
  armTimer(r); broadcast(r, ev);
}

function saveRecords(g) {
  for (const p of g.players) {
    if (p.bot) continue;
    const k = p.name.toLowerCase();
    const x = records.get(k) || { name: p.name, played: 0, won: 0, lost: 0, cuts: 0, cutBy: 0 };
    x.played++; if (p.rank === 1) x.won++; else x.lost++; x.cuts += p.cuts; x.cutBy += p.cutBy;
    records.set(k, x);
  }
}

export function ludoInput(r, id, m) {
  r.idle = Date.now();
  const me = r.seats.findIndex((s) => s.id === id);
  if (m.t === 'lstart' && id === r.host && !r.g) return startGame(r);
  if (m.t === 'lopt' && id === r.host && !r.g) { r.opts = { open: m.open === '6' ? [6] : [1, 6], startOut: !!m.startOut, teams: ['2v2', '3v3', '2v2v2'].includes(m.teams) ? m.teams : 'off', jodi: m.jodi !== false, friendly: m.friendly !== false }; return broadcast(r); }
  if (m.t === 'lbot' && id === r.host && !r.g && r.seats.length < 6) {
    const names = ['Computer', 'Robo Raju', 'Chintu Bot', 'Pappu Bot', 'Golu Bot', 'Bunty Bot']; let nm = names.find((n) => !r.seats.some((s) => s.name === n)) || 'Bot';
    r.seats.push({ id: 'B' + randomInt(1e9), name: nm, bot: true, online: true }); return broadcast(r);
  }
  if (m.t === 'lkick' && id === r.host && !r.g) { const k = +m.i; if (r.seats[k] && r.seats[k].id !== id) { const s = r.seats.splice(k, 1)[0]; const ws = r.clients.get(s.id); if (ws) { send(ws, { t: 'error', msg: 'Host ne room se hata diya' }); r.clients.delete(s.id); ws.close(); } } return broadcast(r); }
  if (m.t === 'lagain' && id === r.host && r.g && r.g.phase === 'over') { r.g = null; r.seats = r.seats.filter((s) => s.bot || s.online); return broadcast(r, [{ e: 'lobby' }]); }
  if (m.t === 'lemo' && me >= 0) { const k = String(m.k || '').slice(0, 8); return broadcast(r, [{ e: 'emo', p: me, k }]); }
  if (!r.g || r.g.phase === 'over' || me !== r.g.turn) return;
  if (m.t === 'lroll' && r.g.phase === 'roll') act(r, 'roll');
  else if (m.t === 'lmove' && r.g.phase === 'move') act(r, 'move', +m.tok);
}

export function ludoLeave(r, id) {
  r.clients.delete(id);
  const s = r.seats.find((x) => x.id === id);
  if (s) {
    if (!r.g) r.seats.splice(r.seats.indexOf(s), 1);
    else { s.online = false; if (r.seats[r.g.turn] === s) armTimer(r); }
  }
  if (r.host === id) { const h = r.seats.find((x) => !x.bot && x.online); r.host = h ? h.id : null; }
  if (r.clients.size === 0 && !r.g) ludoRooms.delete(r.code);
  else broadcast(r);
}

// bots, offline players and the 30 s turn timer
setInterval(() => {
  const now = Date.now();
  for (const r of ludoRooms.values()) {
    if (r.clients.size === 0 && now - r.idle > 10 * 60e3) { ludoRooms.delete(r.code); continue; }
    if (!r.g || r.g.phase === 'over' || !r.deadline || now < r.deadline) continue;
    const g = r.g, s = r.seats[g.turn], auto = !s.bot;
    if (g.phase === 'roll') act(r, 'roll', 0, auto);
    else act(r, 'move', g.botPick(), auto);
  }
}, 200);

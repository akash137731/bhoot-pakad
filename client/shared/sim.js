// Bhoot Pakad — authoritative game simulation. Runs in the browser (solo vs bots)
// and on the server (online rooms). No DOM, no three.js.
import { diyaSpots, humanSpawns, ghostSpawns, collide, lineOfSight } from './map.js';
import { botThink } from './bots.js';

export const C = {
  ROOM_SIZE: 6,
  HUMAN_SPEED: 4.0, GHOST_SPEED: 5.2, RADIUS: 0.45,
  TORCH_RANGE: 10, TORCH_HALF: 0.48,
  EXPOSE_TIME: 1.5, STUN_TIME: 2.0, TAG_DIST: 0.95, RISE_TIME: 1.8,
  DIYA_RADIUS: 1.7, DIYA_TIME: 14, DIYA_GOAL: 5, GHOST_SNUFF: 1.2, SNUFF_LIT: 2.2,
  ROUND_TIME: 150, INTRO_TIME: 3.5, END_TIME: 6,
};

const BOT_NAMES = ['Chintu', 'Pinky', 'Golu', 'Munni', 'Bablu', 'Guddu', 'Rinku', 'Sonu', 'Tinku', 'Bunty', 'Dolly', 'Pappu', 'Chiku', 'Mithu'];
const rand = (a, b) => a + Math.random() * (b - a);

export class Room {
  constructor(opts = {}) {
    this.code = opts.code || null;
    this.isPrivate = !!opts.isPrivate;
    this.size = opts.size || C.ROOM_SIZE;
    this.players = new Map();
    this.diyas = diyaSpots.map((s, i) => ({ i, x: s.x, z: s.z, p: 0, lit: false }));
    this.phase = 'intro'; this.t = C.INTRO_TIME; this.round = 0;
    this.events = []; this.nextLightning = rand(14, 22);
    this.winner = null; this.botSeq = 0; this.time = 0;
    this.fillBots();
    this.startRound();
  }

  get humans() { return [...this.players.values()].filter(p => p.role === 'human'); }
  get ghosts() { return [...this.players.values()].filter(p => p.role === 'ghost'); }
  get realCount() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }

  newPlayer(id, name, bot) {
    return { id, name, bot, role: 'human', x: 0, z: 0, ax: 0, az: 1, mx: 0, mz: 0,
      stun: 0, expose: 0, rise: 0, lit: false, score: 0, ghostRounds: 0, safe: 0,
      input: { mx: 0, mz: 0, ax: 0, az: 1 }, brain: {} };
  }

  fillBots() {
    const used = new Set([...this.players.values()].map(p => p.name));
    while (this.players.size < this.size) {
      const free = BOT_NAMES.filter(n => !used.has(n));
      const name = free[(Math.random() * free.length) | 0] || 'Bot';
      used.add(name);
      const id = 'b' + (++this.botSeq);
      const p = this.newPlayer(id, name, true);
      this.players.set(id, p);
      if (this.phase === 'play') this.placeMidRound(p);
    }
  }

  // Add a real player: takes a bot's slot (and its role/position, so the round is undisturbed).
  addPlayer(id, name) {
    if (this.realCount >= this.size) return null;
    const p = this.newPlayer(id, String(name || 'Player').slice(0, 14), false);
    const bot = [...this.players.values()].find(b => b.bot && b.role === 'human') || [...this.players.values()].find(b => b.bot);
    if (bot) {
      Object.assign(p, { role: bot.role, x: bot.x, z: bot.z, ax: bot.ax, az: bot.az, stun: bot.stun, rise: bot.rise, safe: 2 });
      this.players.delete(bot.id);
    }
    this.players.set(id, p);
    this.events.push({ e: 'join', id, name: p.name });
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id); if (!p) return;
    this.players.delete(id);
    this.events.push({ e: 'leave', id, name: p.name });
    // a bot takes over the same body so the round keeps going
    const bid = 'b' + (++this.botSeq);
    const used = new Set([...this.players.values()].map(q => q.name));
    const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot';
    const b = this.newPlayer(bid, name, true);
    Object.assign(b, { role: p.role, x: p.x, z: p.z, ax: p.ax, az: p.az, stun: p.stun, rise: p.rise });
    this.players.set(bid, b);
  }

  setInput(id, inp) {
    const p = this.players.get(id); if (!p || !inp) return;
    let mx = +inp.mx || 0, mz = +inp.mz || 0; const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    let ax = +inp.ax || 0, az = +inp.az || 0; const al = Math.hypot(ax, az);
    if (al > 1e-3) { ax /= al; az /= al; } else { ax = p.ax; az = p.az; }
    p.input = { mx, mz, ax, az };
  }

  startRound() {
    this.round++;
    this.phase = 'intro'; this.t = C.INTRO_TIME; this.winner = null;
    for (const d of this.diyas) { d.p = 0; d.lit = false; d.s = 0; }
    const all = [...this.players.values()];
    const nGhosts = all.length >= 8 ? 2 : 1;
    // fair rotation: whoever has been the ghost least often (real players first on ties)
    all.sort((a, b) => (a.ghostRounds - b.ghostRounds) || (a.bot - b.bot) || (Math.random() - 0.5));
    const hs = humanSpawns.slice().sort(() => Math.random() - 0.5);
    let hi = 0;
    all.forEach((p, i) => {
      p.role = i < nGhosts ? 'ghost' : 'human';
      if (p.role === 'ghost') { p.ghostRounds++; const s = ghostSpawns[i % ghostSpawns.length]; p.x = s.x + rand(-0.3, 0.3); p.z = s.z + rand(-0.3, 0.3); }
      else { const s = hs[hi++ % hs.length]; p.x = s.x + rand(-0.6, 0.6); p.z = s.z + rand(-0.6, 0.6); }
      p.stun = 0; p.expose = 0; p.rise = 0; p.safe = 0; p.lit = false; p.brain = {};
      p.input = { mx: 0, mz: 0, ax: p.ax, az: p.az };
    });
    this.events.push({ e: 'round', round: this.round, ghosts: all.slice(0, nGhosts).map(p => p.id) });
  }

  placeMidRound(p) {
    const s = humanSpawns[(Math.random() * humanSpawns.length) | 0];
    p.role = 'human'; p.x = s.x; p.z = s.z; p.safe = 3;
  }

  step(dt) {
    this.time += dt;
    this.t -= dt;
    if (this.phase === 'intro') {
      if (this.t <= 0) { this.phase = 'play'; this.t = C.ROUND_TIME; this.events.push({ e: 'go' }); }
      for (const p of this.players.values()) this.aim(p);
      return;
    }
    if (this.phase === 'end') {
      if (this.t <= 0) this.startRound();
      return;
    }
    // --- play ---
    for (const p of this.players.values()) if (p.bot) botThink(this, p, dt);
    for (const p of this.players.values()) this.move(p, dt);
    this.lightAndTags(dt);
    this.updateDiyas(dt);
    this.nextLightning -= dt;
    if (this.nextLightning <= 0) { this.nextLightning = rand(14, 24); this.events.push({ e: 'lightning' }); }
    const lit = this.diyas.filter(d => d.lit).length;
    if (lit >= C.DIYA_GOAL) this.endRound('humans', 'diyas');
    else if (this.humans.length === 0) this.endRound('ghosts', 'tagged');
    else if (this.t <= 0) this.endRound('ghosts', 'time');
  }

  aim(p) { p.ax = p.input.ax; p.az = p.input.az; }

  move(p, dt) {
    this.aim(p);
    if (p.safe > 0) p.safe -= dt;
    if (p.stun > 0) { p.stun -= dt; p.mx = p.mz = 0; return; }
    if (p.rise > 0) { p.rise -= dt; p.mx = p.mz = 0; return; }
    const sp = p.role === 'ghost' ? C.GHOST_SPEED : C.HUMAN_SPEED;
    // light smoothing so movement doesn't feel robotic
    const k = Math.min(1, dt * 12);
    p.mx += (p.input.mx - p.mx) * k; p.mz += (p.input.mz - p.mz) * k;
    p.x += p.mx * sp * dt; p.z += p.mz * sp * dt;
    collide(p, C.RADIUS);
    // light separation between humans so they don't stack
    if (p.role === 'human') for (const q of this.players.values()) {
      if (q === p || q.role !== 'human') continue;
      const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
      if (d > 0 && d < 0.8) { const push = (0.8 - d) * 0.5; p.x += dx / d * push; p.z += dz / d * push; }
    }
  }

  // Is point (x,z) inside human h's torch beam?
  inBeam(h, x, z) {
    const dx = x - h.x, dz = z - h.z, d = Math.hypot(dx, dz);
    if (d > C.TORCH_RANGE || d < 0.01) return d < 0.01;
    const cos = (dx * h.ax + dz * h.az) / d;
    if (cos < Math.cos(C.TORCH_HALF)) return false;
    return lineOfSight(h.x, h.z, x, z);
  }

  lightAndTags(dt) {
    const humans = this.humans;
    for (const g of this.ghosts) {
      let beams = 0, by = null;
      if (g.rise <= 0) for (const h of humans) if (h.stun <= 0 && this.inBeam(h, g.x, g.z)) { beams++; by = by || h; }
      g.lit = beams > 0 || g.stun > 0;
      if (g.stun > 0) continue;
      if (beams) {
        g.expose += dt / C.EXPOSE_TIME * (1 + 0.5 * (beams - 1));
        if (g.expose >= 1) {
          g.expose = 0; g.stun = C.STUN_TIME;
          for (const h of humans) if (this.inBeam(h, g.x, g.z)) h.score += 30;
          this.events.push({ e: 'stun', id: g.id, by: by && by.id });
        }
      } else g.expose = Math.max(0, g.expose - dt * 0.7);
      if (g.rise > 0) continue;
      for (const h of humans) {
        if (h.role !== 'human' || h.safe > 0) continue;
        if (Math.hypot(h.x - g.x, h.z - g.z) < C.TAG_DIST) {
          h.role = 'ghost'; h.rise = C.RISE_TIME; h.expose = 0; h.stun = 0;
          g.score += 40;
          this.events.push({ e: 'tag', id: h.id, by: g.id });
        }
      }
    }
  }

  updateDiyas(dt) {
    for (const d of this.diyas) {
      let hn = 0, gn = 0; const near = [];
      for (const p of this.players.values()) {
        if (Math.hypot(p.x - d.x, p.z - d.z) > C.DIYA_RADIUS) continue;
        if (p.role === 'human' && p.stun <= 0) { hn++; near.push(p); }
        else if (p.role === 'ghost' && p.stun <= 0 && p.rise <= 0) gn++;
      }
      if (d.lit) { // a ghost lingering at a lit diya blows it out unless a human defends it
        if (gn && !hn) d.s = (d.s || 0) + dt / C.SNUFF_LIT; else d.s = Math.max(0, (d.s || 0) - dt);
        if (d.s >= 1) { d.lit = false; d.p = 0; d.s = 0; this.events.push({ e: 'snuff', i: d.i }); }
        continue;
      }
      if (gn) d.p = Math.max(0, d.p - dt / C.GHOST_SNUFF);
      else if (hn) d.p += dt / C.DIYA_TIME * (1 + 0.6 * (hn - 1));
      if (d.p >= 1) {
        d.p = 1; d.lit = true;
        for (const p of near) p.score += Math.round(50 / near.length);
        this.events.push({ e: 'diya', i: d.i, by: near.map(p => p.id) });
      }
    }
  }

  endRound(winner, why) {
    this.phase = 'end'; this.t = C.END_TIME; this.winner = winner;
    for (const p of this.players.values()) if ((winner === 'humans') === (p.role === 'human')) p.score += 100;
    this.events.push({ e: 'end', winner, why });
  }

  // Compact state for clients.
  snapshot() {
    const ps = [];
    for (const p of this.players.values()) ps.push([p.id, p.name, p.role === 'ghost' ? 1 : 0,
      +p.x.toFixed(2), +p.z.toFixed(2), +p.ax.toFixed(2), +p.az.toFixed(2),
      +Math.max(0, p.stun).toFixed(1), +Math.max(0, p.rise).toFixed(1), p.lit ? 1 : 0, +p.expose.toFixed(2), p.score, p.bot ? 1 : 0]);
    const ev = this.events; this.events = [];
    return { ph: this.phase, t: +this.t.toFixed(1), r: this.round, w: this.winner,
      d: this.diyas.map(d => (d.lit ? 1 + +(d.s || 0).toFixed(2) : +d.p.toFixed(2))), ps, ev, code: this.code };
  }
}

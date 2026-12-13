// Ludo rules engine — shared by the server (online rooms) and the browser (pass & play).
// Pure logic: no timers, no DOM. Dice come from an injected fair RNG.

export const COLORS = ['red', 'green', 'yellow', 'blue'];       // clockwise turn order (classic 4 board)
export const COLORS6 = ['red', 'green', 'yellow', 'blue', 'purple', 'orange']; // 6-player hex board
export const START = { green: 0, yellow: 13, blue: 26, red: 39 }; // index on the 52-cell loop
export const CUTS = ['knife', 'sword', 'kick', 'snake', 'dogs', 'arrow', 'blast', 'chappal', 'gun', 'egg', 'danda', 'fire', 'lightning', 'hammer', 'ufo', 'rocket', 'cow'];

// ---- board geometry (15x15 grid, x right, y down) ----
export const LOOP = (() => {
  const c = [];
  const seg = (x0, y0, dx, dy, n) => { for (let i = 0; i < n; i++) c.push([x0 + dx * i, y0 + dy * i]); };
  seg(1, 6, 1, 0, 5); seg(6, 5, 0, -1, 6); seg(7, 0, 1, 0, 2);
  seg(8, 1, 0, 1, 5); seg(9, 6, 1, 0, 6); seg(14, 7, 0, 1, 2);
  seg(13, 8, -1, 0, 5); seg(8, 9, 0, 1, 6); seg(7, 14, -1, 0, 2);
  seg(6, 13, 0, -1, 5); seg(5, 8, -1, 0, 6); seg(0, 7, 0, -1, 2);
  return c; // 52
})();
export const LANE = {
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  yellow: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  red: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
};
export const HOME = { green: [6.35, 7], yellow: [7, 6.35], blue: [7.65, 7], red: [7, 7.65] };
export const YARD = { // 4 token spots in each yard (cell coords of centres)
  green: [[1.75, 1.75], [3.25, 1.75], [1.75, 3.25], [3.25, 3.25]],
  yellow: [[10.75, 1.75], [12.25, 1.75], [10.75, 3.25], [12.25, 3.25]],
  blue: [[10.75, 10.75], [12.25, 10.75], [10.75, 12.25], [12.25, 12.25]],
  red: [[1.75, 10.75], [3.25, 10.75], [1.75, 12.25], [3.25, 12.25]],
};
export const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const STARS = new Set([8, 21, 34, 47]);

// ---- 6-player hexagon board: 6 arms of 3x6 cells around a hexagon, yards in the gaps ----
function hexBoard() {
  const S = 18, C = (S - 1) / 2, A = 3 * Math.sqrt(3) / 2; // grid size, centre, hexagon inradius (side 3)
  const ang = {}, loop = [], loopAng = [], lane = {}, home = {}, yard = {}, start = {}, safe = new Set(), stars = new Set();
  // arm angles (screen coords, clockwise = increasing): red bottom-left, then clockwise
  COLORS6.forEach((c, k) => { ang[c] = (120 + k * 60) * Math.PI / 180; });
  const at = (th, r, col) => { // r: 0 nearest centre .. 5 outer; col: -1 anticlockwise side, 0 mid, +1 clockwise side
    const ux = Math.cos(th), uy = Math.sin(th), vx = -uy, vy = ux, d = A + r + 0.5;
    return [C + ux * d + vx * col, C + uy * d + vy * col];
  };
  COLORS6.forEach((c, k) => {
    const th = ang[c];
    for (let r = 0; r < 6; r++) { loop.push(at(th, r, -1)); loopAng.push(th); }
    loop.push(at(th, 5, 0)); loopAng.push(th);
    for (let r = 5; r >= 0; r--) { loop.push(at(th, r, 1)); loopAng.push(th); }
    start[c] = k * 13 + 8; safe.add(k * 13 + 8);
    const st = (k * 13 + 16) % 78; safe.add(st); stars.add(st);
    lane[c] = [4, 3, 2, 1, 0].map((r) => at(th, r, 0));
    home[c] = [C + Math.cos(th) * 1.25, C + Math.sin(th) * 1.25];
    const ya = th + Math.PI / 6, yd = 6.85, yx = C + Math.cos(ya) * yd, yy = C + Math.sin(ya) * yd;
    yard[c] = [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]].map(([dx, dy]) => [yx + dx, yy + dy]);
    yard[c].centre = [yx, yy];
  });
  return { n: 6, size: S, colors: COLORS6, L: 78, loop, loopAng, lane, home, yard, start, safe, stars, ang, centre: C, inr: A };
}
const board4 = { n: 4, size: 15, colors: COLORS, L: 52, loop: LOOP, lane: LANE, home: HOME, yard: YARD, start: START, safe: SAFE, stars: STARS };
for (const c of COLORS) YARD[c].centre = [(YARD[c][0][0] + YARD[c][3][0]) / 2, (YARD[c][0][1] + YARD[c][3][1]) / 2];
export const BOARDS = { 4: board4, 6: hexBoard() };
export const boardFor = (nPlayers) => BOARDS[nPlayers > 4 ? 6 : 4];

// token position: -1 yard, 0..L-2 shared loop (relative to own start), L-1..L+3 home lane, L+4 home (56 on the 4 board)
export const homeRel = (B) => B.L + 4;
export const absOf = (color, rel, B = board4) => (rel >= 0 && rel <= B.L - 2 ? (B.start[color] + rel) % B.L : -1);
export function cellOf(color, rel, t = 0, B = board4) {
  if (rel < 0) return B.yard[color][t];
  if (rel <= B.L - 2) return B.loop[(B.start[color] + rel) % B.L];
  if (rel <= B.L + 3) return B.lane[color][rel - (B.L - 1)];
  return B.home[color];
}

export const SEATS_FOR = { 2: ['red', 'yellow'], 3: ['red', 'green', 'yellow'], 4: ['red', 'green', 'yellow', 'blue'], 5: ['red', 'green', 'yellow', 'blue', 'purple'], 6: COLORS6 };
// team layouts: players of the same team never cut each other and win together
export const TEAMS = { '2v2': { n: 4, of: (i) => i % 2 }, '3v3': { n: 6, of: (i) => i % 2 }, '2v2v2': { n: 6, of: (i) => i % 3 } };
export const teamValid = (mode, n) => !!(TEAMS[mode] && TEAMS[mode].n === n);

export class Ludo {
  // players: [{ name, color, bot }]  rng: () => integer 1..6
  constructor(players, rng, opts = {}) {
    this.rng = rng;
    this.B = boardFor(players.length); this.H = homeRel(this.B);
    this.teams = teamValid(opts.teams, players.length) ? opts.teams : 'off';
    const tOf = this.teams === 'off' ? (i) => i : TEAMS[this.teams].of;
    this.players = players.map((p, i) => ({ i, name: p.name, color: p.color, bot: !!p.bot, tokens: [-1, -1, -1, -1], fin: false, done: false, rank: 0, team: tOf(i), rolls: [0, 0, 0, 0, 0, 0, 0], cuts: 0, cutBy: 0 }));
    this.ctrl = 0;
    this.turn = 0; this.phase = 'roll'; this.dice = 0; this.sixes = 0; this.legal = [];
    this.finished = 0; this.seq = 0; this.winner = -1;
    this.threeSixRule = opts.threeSixRule !== false;
    this.open = Array.isArray(opts.open) && opts.open.length ? opts.open : [1, 6]; // numbers that bring a token out
    this.startOut = !!opts.startOut;
    this.friendly = opts.friendly !== false;  // team mode: teammates CAN cut each other (friendly kill)
    this.jodi = opts.jodi !== false;          // 2+ goti of one player/team on a square = safe block
    this.id = opts.id || Math.random().toString(36).slice(2, 10);
    this.recent = [];
    if (this.startOut) for (const p of this.players) p.tokens[0] = 0;
  }
  cur() { return this.players[this.turn]; }
  abs(p, rel) { return absOf(p.color, rel, this.B); }
  // whose tokens the player on turn moves: their own, or (team mode, all home) a teammate's
  moverOf(pi) {
    const p = this.players[pi];
    if (!p.fin) return pi;
    for (let k = 1; k < this.players.length; k++) { const q = this.players[(pi + k) % this.players.length]; if (q.team === p.team && !q.fin) return q.i; }
    return pi;
  }
  enemies(p) { return this.players.filter((q) => q.team !== p.team); }
  // players whose goti p may cut (friendly kill lets teammates cut each other, never yourself)
  targets(p) { return this.players.filter((q) => q !== p && (this.friendly || q.team !== p.team)); }
  // is there a jodi (2+ goti of one team, excluding p's own) on abs square a?
  blocked(p, a) {
    if (!this.jodi) return false;
    const cnt = new Map();
    for (const q of this.players) { if (q === p) continue; for (const r of q.tokens) if (this.abs(q, r) === a) cnt.set(q.team, (cnt.get(q.team) || 0) + 1); }
    for (const [team, n] of cnt) if (n >= 2 && (team !== p.team || this.friendly)) return true;
    return false;
  }

  legalMoves(p, d) {
    const out = [];
    p.tokens.forEach((r, t) => {
      if (r === this.H) return;
      if (r === -1) { if (this.open.includes(d)) out.push(t); return; }
      if (r + d <= this.H) out.push(t);
    });
    return out;
  }

  roll(pi) {
    const ev = [];
    if (this.phase !== 'roll' || pi !== this.turn) return ev;
    const p = this.cur(), d = this.rng();
    p.rolls[d]++; this.dice = d; this.seq++; this.ctrl = this.moverOf(pi);
    ev.push({ e: 'roll', p: pi, v: d });
    if (d === 6) this.sixes++; else this.sixes = 0;
    if (this.threeSixRule && this.sixes === 3) {
      ev.push({ e: 'skip', p: pi, why: 'three6' });
      this.sixes = 0; this.nextTurn(ev); return ev;
    }
    const m = this.players[this.ctrl];
    this.legal = this.legalMoves(m, d);
    if (!this.legal.length) { ev.push({ e: 'skip', p: pi, why: 'nomove' }); this.nextTurn(ev); return ev; }
    this.phase = 'move';
    // only one sensible choice (or all tokens stacked on the same square) -> auto move
    const uniq = new Set(this.legal.map((t) => m.tokens[t]));
    if (uniq.size === 1) ev.push(...this.move(pi, this.legal[0], true));
    return ev;
  }

  move(pi, t, auto = false) {
    const ev = [];
    if (this.phase !== 'move' || pi !== this.turn || !this.legal.includes(t)) return ev;
    const roller = this.cur(), p = this.players[this.ctrl], mi = this.ctrl, d = this.dice, from = p.tokens[t];
    const to = from === -1 ? 0 : from + d;
    p.tokens[t] = to; this.seq++;
    ev.push({ e: 'move', p: mi, t, from, to, auto });
    let bonus = d === 6;
    // capture (never your own team)
    const a = this.abs(p, to);
    if (a >= 0 && !this.B.safe.has(a) && !this.blocked(p, a)) {
      for (const q of this.targets(p)) {
        q.tokens.forEach((r, vt) => {
          if (this.abs(q, r) === a) {
            q.tokens[vt] = -1; roller.cuts++; q.cutBy++;
            // random style, never one of the last 5 used, so it keeps feeling fresh
            const pool = CUTS.filter((k) => !this.recent.includes(k));
            const kind = pool[Math.floor(Math.random() * pool.length)];
            this.recent.push(kind); if (this.recent.length > 5) this.recent.shift();
            ev.push({ e: 'cut', p: mi, t, victim: q.i, vt, cell: a, kind });
            bonus = true;
          }
        });
      }
    }
    if (to === this.H) {
      ev.push({ e: 'home', p: mi, t });
      bonus = true;
      if (p.tokens.every((r) => r === this.H)) {
        p.fin = true;
        const mates = this.players.filter((q) => q.team === p.team);
        if (mates.every((q) => q.fin)) {
          const rank = ++this.finished;
          for (const q of mates) { q.done = true; q.rank = rank; }
          ev.push({ e: 'win', p: mi, rank, team: this.teams !== 'off' });
          if (this.winner < 0) this.winner = mi;
          const left = new Set(this.players.filter((q) => !q.done).map((q) => q.team));
          if (left.size <= 1) {
            const r2 = ++this.finished;
            for (const q of this.players) if (!q.done) { q.done = true; q.rank = r2; }
            this.phase = 'over'; ev.push({ e: 'over' }); return ev;
          }
        } else ev.push({ e: 'pdone', p: mi });
      }
    }
    if (bonus && !roller.done) { this.phase = 'roll'; this.legal = []; ev.push({ e: 'again', p: pi }); }
    else this.nextTurn(ev);
    return ev;
  }

  nextTurn(ev) {
    this.sixes = 0; this.legal = []; this.phase = 'roll';
    let n = this.turn;
    for (let k = 0; k < this.players.length; k++) { n = (n + 1) % this.players.length; if (!this.players[n].done) break; }
    this.turn = n; this.ctrl = this.moverOf(n); ev.push({ e: 'turn', p: n });
  }

  // simple but decent computer player: returns token index to move
  botPick() {
    const p = this.players[this.ctrl], d = this.dice, L = this.B.L, SAFEB = this.B.safe, foes = this.enemies(p);
    let best = this.legal[0], bestS = -1e9;
    for (const t of this.legal) {
      const from = p.tokens[t], to = from === -1 ? 0 : from + d, a = this.abs(p, to);
      let s = 0;
      if (to === this.H) s += 60;
      if (from === -1) s += 40;
      if (a >= 0 && !SAFEB.has(a) && !this.blocked(p, a) && foes.some((q) => q.tokens.some((r) => this.abs(q, r) === a))) s += 100;
      if (a >= 0 && !SAFEB.has(a) && this.blocked(p, a) === false && this.friendly && this.teams !== 'off' && this.players.some((q) => q !== p && q.team === p.team && q.tokens.some((r) => this.abs(q, r) === a))) s -= 80; // don't hit your partner
      if (this.jodi && a >= 0 && from >= 0 && p.tokens.some((r, k) => k !== t && this.abs(p, r) === a)) s += 12; // make a jodi
      if (a >= 0 && SAFEB.has(a)) s += 15;
      if (to > L - 2) s += 20;
      // danger: an enemy 1..6 behind the target square
      if (a >= 0 && !SAFEB.has(a)) for (const q of foes) for (const r of q.tokens) {
        const qa = this.abs(q, r); if (qa < 0) continue;
        const gap = (a - qa + L) % L; if (gap >= 1 && gap <= 6) s -= 25;
      }
      // currently in danger -> moving away is good
      const fa = this.abs(p, from);
      if (fa >= 0 && !SAFEB.has(fa)) for (const q of foes) for (const r of q.tokens) {
        const qa = this.abs(q, r); if (qa < 0) continue;
        const gap = (fa - qa + L) % L; if (gap >= 1 && gap <= 6) s += 18;
      }
      s += to * 0.3;
      if (s > bestS) { bestS = s; best = t; }
    }
    return best;
  }

  snapshot() {
    return {
      players: this.players.map((p) => ({ name: p.name, color: p.color, bot: p.bot, tokens: p.tokens.slice(), fin: p.fin, done: p.done, rank: p.rank, team: p.team, rolls: p.rolls.slice(1), cuts: p.cuts, cutBy: p.cutBy })),
      board: this.B.n, H: this.H, teams: this.teams, friendly: this.friendly, jodi: this.jodi, ctrl: this.ctrl, turn: this.turn, phase: this.phase, dice: this.dice, legal: this.legal.slice(), seq: this.seq, winner: this.winner, id: this.id, open: this.open, startOut: this.startOut,
    };
  }
}

// rough time the browser needs to animate a batch of events (server paces bots/timeouts with it)
export function animTime(ev) {
  let s = 0;
  for (const e of ev) {
    if (e.e === 'roll') s += 0.9;
    else if (e.e === 'move') s += 0.15 + 0.17 * (e.from === -1 ? 1 : e.to - e.from);
    else if (e.e === 'cut') s += 2.6;
    else if (e.e === 'home') s += 0.6;
    else if (e.e === 'win') s += 1.5;
    else if (e.e === 'skip') s += 0.7;
  }
  return s;
}

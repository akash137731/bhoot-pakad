// Ludo rules engine — shared by the server (online rooms) and the browser (pass & play).
// Pure logic: no timers, no DOM. Dice come from an injected fair RNG.

export const COLORS = ['red', 'green', 'yellow', 'blue'];       // clockwise turn order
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

// token position: -1 yard, 0..50 shared loop (relative to own start), 51..55 home lane, 56 home
export const absOf = (color, rel) => (rel >= 0 && rel <= 50 ? (START[color] + rel) % 52 : -1);
export function cellOf(color, rel, t = 0) {
  if (rel < 0) return YARD[color][t];
  if (rel <= 50) return LOOP[(START[color] + rel) % 52];
  if (rel <= 55) return LANE[color][rel - 51];
  return HOME[color];
}

export const SEATS_FOR = { 2: ['red', 'yellow'], 3: ['red', 'green', 'yellow'], 4: ['red', 'green', 'yellow', 'blue'] };

export class Ludo {
  // players: [{ name, color, bot }]  rng: () => integer 1..6
  constructor(players, rng, opts = {}) {
    this.rng = rng;
    this.players = players.map((p, i) => ({ i, name: p.name, color: p.color, bot: !!p.bot, tokens: [-1, -1, -1, -1], done: false, rank: 0, rolls: [0, 0, 0, 0, 0, 0, 0], cuts: 0, cutBy: 0 }));
    this.turn = 0; this.phase = 'roll'; this.dice = 0; this.sixes = 0; this.legal = [];
    this.finished = 0; this.seq = 0; this.winner = -1;
    this.threeSixRule = opts.threeSixRule !== false;
    this.open = Array.isArray(opts.open) && opts.open.length ? opts.open : [1, 6]; // numbers that bring a token out
    this.startOut = !!opts.startOut;
    this.id = opts.id || Math.random().toString(36).slice(2, 10);
    this.recent = [];
    if (this.startOut) for (const p of this.players) p.tokens[0] = 0;
  }
  cur() { return this.players[this.turn]; }

  legalMoves(p, d) {
    const out = [];
    p.tokens.forEach((r, t) => {
      if (r === 56) return;
      if (r === -1) { if (this.open.includes(d)) out.push(t); return; }
      if (r + d <= 56) out.push(t);
    });
    return out;
  }

  roll(pi) {
    const ev = [];
    if (this.phase !== 'roll' || pi !== this.turn) return ev;
    const p = this.cur(), d = this.rng();
    p.rolls[d]++; this.dice = d; this.seq++;
    ev.push({ e: 'roll', p: pi, v: d });
    if (d === 6) this.sixes++; else this.sixes = 0;
    if (this.threeSixRule && this.sixes === 3) {
      ev.push({ e: 'skip', p: pi, why: 'three6' });
      this.sixes = 0; this.nextTurn(ev); return ev;
    }
    this.legal = this.legalMoves(p, d);
    if (!this.legal.length) { ev.push({ e: 'skip', p: pi, why: 'nomove' }); this.nextTurn(ev); return ev; }
    this.phase = 'move';
    // only one sensible choice (or all tokens stacked on the same square) -> auto move
    const uniq = new Set(this.legal.map((t) => p.tokens[t]));
    if (uniq.size === 1) ev.push(...this.move(pi, this.legal[0], true));
    return ev;
  }

  move(pi, t, auto = false) {
    const ev = [];
    if (this.phase !== 'move' || pi !== this.turn || !this.legal.includes(t)) return ev;
    const p = this.cur(), d = this.dice, from = p.tokens[t];
    const to = from === -1 ? 0 : from + d;
    p.tokens[t] = to; this.seq++;
    ev.push({ e: 'move', p: pi, t, from, to, auto });
    let bonus = d === 6;
    // capture
    const a = absOf(p.color, to);
    if (a >= 0 && !SAFE.has(a)) {
      for (const q of this.players) {
        if (q === p) continue;
        q.tokens.forEach((r, vt) => {
          if (absOf(q.color, r) === a) {
            q.tokens[vt] = -1; p.cuts++; q.cutBy++;
            // random style, never one of the last 5 used, so it keeps feeling fresh
            const pool = CUTS.filter((k) => !this.recent.includes(k));
            const kind = pool[Math.floor(Math.random() * pool.length)];
            this.recent.push(kind); if (this.recent.length > 5) this.recent.shift();
            ev.push({ e: 'cut', p: pi, t, victim: q.i, vt, cell: a, kind });
            bonus = true;
          }
        });
      }
    }
    if (to === 56) {
      ev.push({ e: 'home', p: pi, t });
      bonus = true;
      if (p.tokens.every((r) => r === 56)) {
        p.done = true; p.rank = ++this.finished; bonus = false;
        ev.push({ e: 'win', p: pi, rank: p.rank });
        if (this.winner < 0) this.winner = pi;
        const left = this.players.filter((q) => !q.done);
        if (left.length <= 1) {
          for (const q of left) { q.done = true; q.rank = ++this.finished; }
          this.phase = 'over'; ev.push({ e: 'over' }); return ev;
        }
      }
    }
    if (bonus && !p.done) { this.phase = 'roll'; this.legal = []; ev.push({ e: 'again', p: pi }); }
    else this.nextTurn(ev);
    return ev;
  }

  nextTurn(ev) {
    this.sixes = 0; this.legal = []; this.phase = 'roll';
    let n = this.turn;
    for (let k = 0; k < this.players.length; k++) { n = (n + 1) % this.players.length; if (!this.players[n].done) break; }
    this.turn = n; ev.push({ e: 'turn', p: n });
  }

  // simple but decent computer player: returns token index to move
  botPick() {
    const p = this.cur(), d = this.dice;
    let best = this.legal[0], bestS = -1e9;
    for (const t of this.legal) {
      const from = p.tokens[t], to = from === -1 ? 0 : from + d, a = absOf(p.color, to);
      let s = 0;
      if (to === 56) s += 60;
      if (from === -1) s += 40;
      if (a >= 0 && !SAFE.has(a) && this.players.some((q) => q !== p && q.tokens.some((r) => absOf(q.color, r) === a))) s += 100;
      if (a >= 0 && SAFE.has(a)) s += 15;
      if (to > 50) s += 20;
      // danger: an enemy 1..6 behind the target square
      if (a >= 0 && !SAFE.has(a)) for (const q of this.players) if (q !== p) for (const r of q.tokens) {
        const qa = absOf(q.color, r); if (qa < 0) continue;
        const gap = (a - qa + 52) % 52; if (gap >= 1 && gap <= 6) s -= 25;
      }
      // currently in danger -> moving away is good
      const fa = absOf(p.color, from);
      if (fa >= 0 && !SAFE.has(fa)) for (const q of this.players) if (q !== p) for (const r of q.tokens) {
        const qa = absOf(q.color, r); if (qa < 0) continue;
        const gap = (fa - qa + 52) % 52; if (gap >= 1 && gap <= 6) s += 18;
      }
      s += to * 0.3;
      if (s > bestS) { bestS = s; best = t; }
    }
    return best;
  }

  snapshot() {
    return {
      players: this.players.map((p) => ({ name: p.name, color: p.color, bot: p.bot, tokens: p.tokens.slice(), done: p.done, rank: p.rank, rolls: p.rolls.slice(1), cuts: p.cuts, cutBy: p.cutBy })),
      turn: this.turn, phase: this.phase, dice: this.dice, legal: this.legal.slice(), seq: this.seq, winner: this.winner, id: this.id, open: this.open, startOut: this.startOut,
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

// Gully Cricket — one match (authoritative): 1v1, or 2v2 teams with a runner at the other end.
import { clampDelivery, flight, resolve, rng, botDelivery, botShot, RUNUP, MODES, MAPS } from './rules.js';

export const EMOJIS = ['😂', '🔥', '😱', '👏', '😎', '🙈'];
const BOT_NAMES = ['Bunty', 'Pappu', 'Golu', 'Chintu', 'Monu', 'Raju', 'Tinku', 'Sonu', 'Guddu', 'Babloo'];
// big moments get time for the replay + reaction scene on every screen
const replayTime = (r) => (r.fun ? 6.5 : ['six', 'window', 'roof'].includes(r.kind) ? 5.0 : 0);
const AIM_TIME = 12, RESULT_TIME = 2.9, RUN_TIME = 1.6, INNINGS_TIME = 3.2, GRACE = 0.9, BOT_AIM = 1.4;

export class Match {
  constructor(opts = {}) {
    this.code = opts.code || null; this.isPrivate = !!opts.isPrivate;
    this.mode = MODES[opts.mode] ? opts.mode : '1v1';
    this.map = MAPS[opts.map] ? opts.map : 'gully';
    this.size = MODES[this.mode].players; this.overs = [1, 2, 3, 5].includes(+opts.overs) ? +opts.overs : MODES[this.mode].overs;
    this.maxW = Math.max({ 1: 2, 2: 3, 3: 3, 5: 4 }[this.overs] || 2, this.mode === '2v2' ? 3 : 0);
    this.rand = rng(opts.seed || (Math.random() * 2 ** 31) | 0);
    this.easyBalls = +opts.easyBalls || 0;   // first-time players get slow, straight balls
    this.players = new Array(this.size).fill(null);
    this.events = []; this.phase = 'wait'; this.t = 0; this.clock = 0; this.seq = 0; this.firstBat = 0; this.games = 0;
    this.newScores();
  }
  newScores() {
    this.inn = 1; this.sc = [0, 1].map(() => ({ runs: 0, wkts: 0, balls: 0, log: [] }));
    this.delivery = null; this.shot = null; this.result = null; this.winner = null; this.rematch = new Set();
    this.striker = null; this.nonStriker = null; this.bowler = null; this.runOpen = false; this.runTap = null;
  }
  get batTeam() { return this.inn === 1 ? this.firstBat : 1 - this.firstBat; }
  members(team) { const m = []; for (let i = 0; i < this.size; i++) if (i % 2 === team && this.players[i]) m.push(i); return m; }
  get humans() { return this.players.filter((p) => p && !p.bot).length; }
  get filled() { return this.players.filter(Boolean).length; }
  // who plays this slot: a bot partner is controlled by the human on its team (so you bat/bowl on its turn too)
  ctl(slot) {
    const p = this.players[slot]; if (!p || !p.bot) return slot;
    for (let k = slot % 2; k < this.size; k += 2) if (this.players[k] && !this.players[k].bot) return k;
    return slot;
  }
  idx(id) { return this.players.findIndex((p) => p && p.id === id); }
  get target() { return this.inn === 2 ? this.sc[this.firstBat].runs + 1 : null; }

  addPlayer(id, name) {
    name = String(name || 'Player').slice(0, 14);
    let slot = this.players.findIndex((p) => !p);
    if (slot < 0) slot = this.players.findIndex((p) => p && p.bot);
    if (slot < 0) return null;
    this.players[slot] = { id, name, bot: false, team: slot % 2 };
    this.events.push({ e: 'join', id, name, slot });
    if (this.filled === this.size && this.phase === 'wait') this.start();
    return this.players[slot];
  }
  fillBots() {
    const used = new Set(this.players.filter(Boolean).map((p) => p.name));
    for (let i = 0; i < this.size; i++) if (!this.players[i]) {
      const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot'; used.add(name);
      this.players[i] = { id: 'bot' + (++this.seq), name, bot: true, team: i % 2 };
    }
    if (this.phase === 'wait') this.start();
  }
  addBot() { this.fillBots(); }
  removePlayer(id) {
    const i = this.idx(id); if (i < 0) return;
    const name = this.players[i].name;
    this.events.push({ e: 'leave', id, name });
    if (this.phase === 'wait') { this.players[i] = null; return; }
    const used = new Set(this.players.filter(Boolean).map((p) => p.name));
    this.players[i] = { id: 'bot' + (++this.seq), name: BOT_NAMES.find((n) => !used.has(n)) || 'Bot', bot: true, team: i % 2 };
  }

  start() {
    this.newScores(); this.games++;
    this.firstBat = this.games === 1 ? ((this.rand() * 2) | 0) : 1 - this.firstBat;
    this.events.push({ e: 'start', batTeam: this.batTeam, map: this.map, mode: this.mode });
    this.toInnings();
  }
  toInnings() {
    const bat = this.members(this.batTeam);
    this.striker = bat[0]; this.nonStriker = bat.length > 1 ? bat[1] : null;
    this.overNo = 0; this.bowler = this.members(1 - this.batTeam)[0];
    this.phase = 'innings'; this.t = 0;
    this.events.push({ e: 'innings', inn: this.inn, batTeam: this.batTeam, target: this.target });
  }
  toAim() { this.phase = 'aim'; this.t = 0; this.delivery = null; this.shot = null; this.result = null; this.runOpen = false; this.runTap = null; }

  setInput(id, m) {
    const i = this.idx(id); if (i < 0 || !m) return;
    if (m.t === 'bowl' && this.phase === 'aim' && i === this.ctl(this.bowler)) this.bowl(clampDelivery(m));
    else if (m.t === 'shot' && this.phase === 'ball' && i === this.ctl(this.striker) && !this.shot) {
      const f = flight(this.delivery);
      this.shot = { t: Math.max(0, Math.min(f.T + 0.6, +m.tt || 0)), dir: Math.max(-1, Math.min(1, Math.round(+m.dir || 0))), mode: ['defend', 'normal', 'loft', 'power'].includes(m.mode) ? m.mode : (m.loft ? 'loft' : 'normal') };
    } else if (m.t === 'run' && this.phase === 'result' && this.runOpen && i === this.nonStriker && this.runTap === null) this.runTap = this.t;
    else if (m.t === 'rematch' && this.phase === 'end') this.rematch.add(i);
    else if (m.t === 'start' && this.phase === 'wait') this.fillBots();
    else if (m.t === 'team' && this.phase === 'wait' && this.size > 2) {   // switch to the other team in the lobby
      const j = this.players.findIndex((p, k) => !p && k % 2 !== i % 2);
      if (j >= 0) { this.players[j] = { ...this.players[i], team: j % 2 }; this.players[i] = null; this.events.push({ e: 'team', id, team: j % 2 }); }
    }
    else if (m.t === 'emo' && EMOJIS.includes(m.k)) {
      const p = this.players[i]; if (this.clock - (p.lastEmo ?? -9) < 1.0) return;
      p.lastEmo = this.clock; this.events.push({ e: 'emo', i, k: m.k });
    }
  }
  bowl(d) {
    this.delivery = d; this.shot = null; this.phase = 'ball'; this.t = 0; this.ballNo = ++this.seq;
    this.events.push({ e: 'ball', d, n: this.ballNo, runup: RUNUP, bowler: this.bowler });
    const s = this.sc[this.batTeam], need = this.target ? (this.target - s.runs) / Math.max(1, this.overs * 6 - s.balls) : null;
    this.botShotPlan = this.players[this.ctl(this.striker)].bot ? botShot(d, this.rand, 0.6, need) : undefined;
  }

  step(dt) {
    this.t += dt; this.clock += dt;
    const P = this.players;
    switch (this.phase) {
      case 'wait': return;
      case 'innings': if (this.t >= INNINGS_TIME) this.toAim(); return;
      case 'aim': {
        const b = P[this.ctl(this.bowler)];
        if ((b.bot && this.t >= BOT_AIM) || this.t >= AIM_TIME) {
          let d = botDelivery(this.rand, b.bot ? 0.6 : 0.3, b.bot ? undefined : 'pace');
          if (b.bot && this.easyBalls > 0 && !this.players[this.ctl(this.striker)].bot) { d = clampDelivery({ type: 'pace', line: 0.05, length: 0.55, speed: 0, swing: 0 }); this.easyBalls--; }
          this.bowl(d);
        }
        return;
      }
      case 'ball': {
        const f = flight(this.delivery), arrive = RUNUP + f.T;
        if (this.botShotPlan !== undefined && !this.shot && this.t >= RUNUP + (this.botShotPlan ? this.botShotPlan.t : 0)) this.shot = this.botShotPlan;
        if (this.t >= arrive + 0.05 && (this.shot || this.t >= arrive + GRACE)) this.finishBall();
        return;
      }
      case 'result':
        if (this.runOpen) {
          const ns = P[this.nonStriker];
          if (ns && ns.bot && this.runTap === null && this.t >= this.botRunAt) this.runTap = this.t;
          if (this.runTap !== null || this.t >= RUN_TIME) this.finishRun();
        }
        if (this.t >= RESULT_TIME + (this.hadRun ? 0.6 : 0) + replayTime(this.result)) this.afterBall();
        return;
      case 'end':
        for (let i = 0; i < this.size; i++) if (P[i] && P[i].bot) this.rematch.add(i);
        if (this.rematch.size >= this.size || this.t >= 25) this.start();
    }
  }
  finishBall() {
    const r = resolve(this.delivery, this.shot, this.rand, this.map);
    this.result = r; this.phase = 'result'; this.t = 0; this.hadRun = false;
    const s = this.sc[this.batTeam];
    s.runs += r.runs; if (!r.extra) s.balls++;
    s.log.push(r.kind);
    if (r.out) this.wicket(this.striker);
    // a runner at the other end can try for one more
    this.runOpen = this.nonStriker !== null && !r.out && r.runs >= 1 && r.runs <= 3 && !r.extra;
    if (this.runOpen) { this.hadRun = true; this.runTap = null; this.botRunAt = this.rand() < 0.45 ? 99 : 0.25 + this.rand() * (this.rand() < 0.8 ? 0.6 : 1.2); }
    this.events.push({ e: 'result', n: this.ballNo, r, shot: this.shot, striker: this.striker, runOpen: this.runOpen });
    this.botEmotes(r);
  }
  finishRun() {
    this.runOpen = false;
    const s = this.sc[this.batTeam];
    if (this.runTap === null) { this.events.push({ e: 'run', none: true }); return; }
    const late = this.runTap > 0.8, out = late && this.rand() < 0.45;
    const runner = this.nonStriker;
    if (out) { s.log.push('runout'); this.events.push({ e: 'run', out: true, runner }); this.wicket(runner); }
    else { s.runs += 1; this.result.runs += 1; this.events.push({ e: 'run', bonus: 1, runner, late }); }
  }
  wicket(slot) {
    const s = this.sc[this.batTeam]; s.wkts++;
    if (this.nonStriker === null) return;          // 1v1 or last batter: carries on until the innings ends
    const partner = slot === this.striker ? this.nonStriker : this.striker;
    if (s.wkts < this.maxW - 1) {                  // gully rule: the out batter comes back for another life, at the other end
      this.striker = partner; this.nonStriker = slot;
      this.events.push({ e: 'life', slot });
    } else { this.striker = partner; this.nonStriker = null; }
  }
  afterBall() {
    const s = this.sc[this.batTeam], r = this.result;
    if (this.nonStriker !== null && r && !r.out && r.runs % 2 === 1 && !r.extra) [this.striker, this.nonStriker] = [this.nonStriker, this.striker];
    const chased = this.inn === 2 && s.runs >= this.target;
    if (s.balls >= this.overs * 6 || s.wkts >= this.maxW || chased) {
      if (this.inn === 1) { this.inn = 2; this.toInnings(); return; }
      const a = this.sc[this.firstBat].runs, b = this.sc[1 - this.firstBat].runs;
      this.winner = a === b ? -1 : a > b ? this.firstBat : 1 - this.firstBat;   // winning TEAM
      this.phase = 'end'; this.t = 0; this.rematch = new Set();
      this.events.push({ e: 'end', winner: this.winner });
      return;
    }
    if (r && !r.extra && s.balls % 6 === 0) {            // over finished: new bowler, swap ends
      this.overNo++;
      const bowlers = this.members(1 - this.batTeam);
      this.bowler = bowlers[this.overNo % bowlers.length];
      if (this.nonStriker !== null) [this.striker, this.nonStriker] = [this.nonStriker, this.striker];
      this.events.push({ e: 'over', bowler: this.bowler });
    }
    this.toAim();
  }
  botEmotes(r) {
    this.players.forEach((p, i) => {
      if (!p || !p.bot || this.rand() > 0.45) return;
      const batting = p.team === this.batTeam;
      let pool = null;
      if (r.kind === 'six' || r.kind === 'four') pool = batting ? ['😎', '🔥'] : ['😱', '👏'];
      else if (r.out) pool = batting ? ['🙈', '😱'] : ['😂', '😎'];
      else if (r.kind === 'block') pool = batting ? ['😎'] : ['🙈'];
      if (pool) this.events.push({ e: 'emo', i, k: pool[(this.rand() * pool.length) | 0], delay: 0.6 + this.rand() * 0.6 });
    });
  }

  snapshot() {
    const ev = this.events; this.events = [];
    return {
      ph: this.phase, t: +this.t.toFixed(2), inn: this.inn, mode: this.mode, map: this.map, overs: this.overs, maxW: this.maxW,
      batTeam: this.batTeam, striker: this.striker, nonStriker: this.nonStriker, bowler: this.bowler, sCtl: this.ctl(this.striker), bCtl: this.ctl(this.bowler), target: this.target,
      sc: this.sc.map((s) => [s.runs, s.wkts, s.balls, s.log.slice(-8)]),
      ps: this.players.map((p, i) => (p ? [p.id, p.name, p.bot ? 1 : 0, i % 2] : null)),
      d: this.phase === 'ball' || this.phase === 'result' ? this.delivery : null, n: this.ballNo || 0,
      res: this.phase === 'result' ? this.result : null, runOpen: this.runOpen, win: this.winner, code: this.code,
      rm: [...this.rematch], ev,
    };
  }
}

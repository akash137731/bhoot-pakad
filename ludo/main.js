import { Ludo, COLORS, LOOP, LANE, HOME, YARD, START, STARS, SEATS_FOR, cellOf, absOf } from './shared/ludo.js';

const HEX = { red: '#e8413c', green: '#2fa84f', yellow: '#f5b70a', blue: '#2b7de9' };
const DARK = { red: '#a3221e', green: '#1b6e31', yellow: '#b07f00', blue: '#1a52a3' };
const LIGHT = { red: '#ffd9d6', green: '#d6f5de', yellow: '#fff1c4', blue: '#d6e7ff' };
const HINDI = { red: 'Laal', green: 'Hara', yellow: 'Peela', blue: 'Neela' };
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - Math.pow(1 - t, 3);
const fairLocalDie = () => { const a = new Uint32Array(1); let v; do { crypto.getRandomValues(a); v = a[0]; } while (v >= 4294967292); return (v % 6) + 1; };

// ---------------- state ----------------
let mode = null;            // 'local' | 'online'
let L = null;               // local Ludo instance
let G = null;               // last applied snapshot
let view = null;            // displayed token positions [p][t]
let me = -1;                // my seat index (online)
let ws = null, myCode = null, wantRoom = false, retries = 0, lastLobby = null, deadlineAt = 0;
const queue = []; let playing = false;
let ov = {};                // animation overrides  key "p,t" -> {x,y,s,rot,hide,split,alpha}
const fx = [];              // effect objects {draw(ctx,now)->bool}
let shakeUntil = 0, shakeAmp = 0;
let muted = localStorage.getItem('ludo_mute') === '1';

// ---------------- canvas ----------------
const cv = $('board'), cx = cv.getContext('2d'), fcv = $('fx'), fcx = fcv.getContext('2d');
let W = 600, CS = 40, DPR = 1, boardImg = null;
const P = (c) => [(c[0] + 0.5) * CS, (c[1] + 0.5) * CS];

function layout() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const avail = Math.min(vw - 12, vh - 2 * 80 - 70, 720);
  W = Math.max(260, Math.floor(avail / 15) * 15); CS = W / 15; DPR = Math.min(window.devicePixelRatio || 1, 2.5);
  for (const c of [cv, fcv]) { c.width = W * DPR; c.height = W * DPR; c.style.width = W + 'px'; c.style.height = W + 'px'; }
  document.querySelectorAll('.row').forEach((r) => (r.style.width = W + 'px'));
  boardImg = drawBoard();
}
window.addEventListener('resize', layout);

function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function star(g, x, y, r, n = 5) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, rad = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  g.closePath();
}
function drawBoard() {
  const c = document.createElement('canvas'); c.width = W * DPR; c.height = W * DPR;
  const g = c.getContext('2d'); g.scale(DPR, DPR);
  rr(g, 0, 0, W, W, 14); g.fillStyle = '#fbf8ff'; g.fill(); g.save(); g.clip();
  const yards = { green: [0, 0], yellow: [9, 0], red: [0, 9], blue: [9, 9] };
  for (const [col, [x, y]] of Object.entries(yards)) {
    g.fillStyle = HEX[col]; g.fillRect(x * CS, y * CS, 6 * CS, 6 * CS);
    rr(g, (x + 0.9) * CS, (y + 0.9) * CS, 4.2 * CS, 4.2 * CS, CS * 0.6); g.fillStyle = '#fff'; g.fill();
    for (const s of YARD[col]) {
      const [px, py] = P(s); g.beginPath(); g.arc(px, py, CS * 0.55, 0, 7); g.fillStyle = LIGHT[col]; g.fill();
      g.lineWidth = 2; g.strokeStyle = HEX[col]; g.stroke();
    }
  }
  const cell = (x, y, fill) => { g.fillStyle = fill; g.fillRect(x * CS, y * CS, CS, CS); g.strokeStyle = '#cbc3da'; g.lineWidth = 1; g.strokeRect(x * CS + 0.5, y * CS + 0.5, CS - 1, CS - 1); };
  LOOP.forEach(([x, y], i) => {
    const startCol = Object.keys(START).find((k) => START[k] === i);
    cell(x, y, startCol ? HEX[startCol] : '#fff');
    if (STARS.has(i)) { const [px, py] = P([x, y]); star(g, px, py, CS * 0.32); g.fillStyle = '#c9bfe0'; g.fill(); }
    if (startCol) { const [px, py] = P([x, y]); star(g, px, py, CS * 0.3); g.fillStyle = 'rgba(255,255,255,.85)'; g.fill(); }
  });
  for (const [col, lane] of Object.entries(LANE)) for (const [x, y] of lane) cell(x, y, HEX[col]);
  // centre
  const m = 7.5 * CS, a = 6 * CS, b = 9 * CS;
  const tri = (pts, col) => { g.beginPath(); pts.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = HEX[col]; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); };
  tri([[a, a], [a, b], [m, m]], 'green'); tri([[a, a], [b, a], [m, m]], 'yellow'); tri([[b, a], [b, b], [m, m]], 'blue'); tri([[a, b], [b, b], [m, m]], 'red');
  g.font = `${CS * 0.7}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('🏠', m, m + CS * 0.05);
  g.restore();
  return c;
}

function pawn(g, x, y, r, col, opts = {}) {
  g.save(); g.translate(x, y); if (opts.rot) g.rotate(opts.rot); g.globalAlpha = opts.alpha ?? 1;
  g.beginPath(); g.ellipse(0, r * 0.75, r * 0.85, r * 0.35, 0, 0, 7); g.fillStyle = 'rgba(0,0,0,.25)'; g.fill();
  if (opts.glow) { g.beginPath(); g.arc(0, 0, r * 1.45, 0, 7); g.fillStyle = 'rgba(255,255,255,.55)'; g.fill(); }
  g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = DARK[col]; g.fill();
  g.beginPath(); g.arc(0, -r * 0.1, r * 0.86, 0, 7); g.fillStyle = HEX[col]; g.fill();
  g.beginPath(); g.arc(0, -r * 0.12, r * 0.5, 0, 7); g.fillStyle = '#fff'; g.fill();
  g.beginPath(); g.arc(0, -r * 0.12, r * 0.3, 0, 7); g.fillStyle = HEX[col]; g.fill();
  g.beginPath(); g.arc(-r * 0.35, -r * 0.45, r * 0.18, 0, 7); g.fillStyle = 'rgba(255,255,255,.6)'; g.fill();
  g.restore();
}

// base (non-animated) screen positions of every token, with stacking offsets
function basePositions() {
  const out = [], groups = new Map();
  if (!G) return out;
  G.players.forEach((pl, p) => {
    out[p] = [];
    view[p].forEach((rel, t) => {
      const c = cellOf(pl.color, rel, t); const [x, y] = P(c);
      const o = { x, y, s: 1 }; out[p][t] = o;
      if (rel >= 0) { const k = Math.round(x) + ',' + Math.round(y); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }
    });
  });
  for (const arr of groups.values()) {
    if (arr.length < 2) continue;
    const n = arr.length, rad = CS * 0.2;
    arr.forEach((o, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 4; o.x += Math.cos(a) * rad; o.y += Math.sin(a) * rad; o.s = 0.78; });
  }
  return out;
}

function myTurnNow() {
  if (!G || G.phase === 'over' || playing || queue.length) return false;
  if (mode === 'online') return me === G.turn;
  return !G.players[G.turn].bot;
}
function movable() { return myTurnNow() && G.phase === 'move' ? G.legal : []; }

function render(now) {
  requestAnimationFrame(render);
  if (!G) return;
  const sh = now < shakeUntil ? shakeAmp * ((shakeUntil - now) / 400) : 0;
  $('boardWrap').style.transform = sh ? `translate(${(Math.random() - 0.5) * sh}px,${(Math.random() - 0.5) * sh}px)` : '';
  cx.setTransform(DPR, 0, 0, DPR, 0, 0); cx.clearRect(0, 0, W, W); cx.drawImage(boardImg, 0, 0, W, W);
  const base = basePositions(), mv = movable(), pulse = 0.5 + 0.5 * Math.sin(now / 160);
  const list = [];
  G.players.forEach((pl, p) => view[p].forEach((rel, t) => {
    const o = ov[p + ',' + t], b = base[p][t];
    const d = o ? { ...b, ...o } : b;
    if (d.hide) return;
    list.push({ p, t, col: pl.color, ...d, z: o ? 2 : rel >= 0 ? 1 : 0, glow: p === G.turn && mv.includes(t) });
  }));
  list.sort((a, b) => a.z - b.z || a.y - b.y);
  for (const k of list) {
    const r = CS * 0.36 * (k.s ?? 1);
    if (k.glow) { cx.beginPath(); cx.arc(k.x, k.y, r * (1.35 + pulse * 0.25), 0, 7); cx.strokeStyle = '#fff'; cx.lineWidth = 3; cx.stroke(); }
    if (k.split) {
      for (const side of [-1, 1]) {
        cx.save(); cx.beginPath();
        cx.rect(side < 0 ? k.x - r * 2 : k.x, k.y - r * 2, r * 2, r * 4); cx.clip();
        pawn(cx, k.x + side * k.split * CS * 0.5, k.y + k.split * CS * 0.3 * (side < 0 ? -1 : 1), r, k.col, { rot: side * k.split * 0.8, alpha: k.alpha });
        cx.restore();
      }
    } else pawn(cx, k.x, k.y, r, k.col, { rot: k.rot, alpha: k.alpha, glow: k.glow && pulse > 0.5 });
  }
  fcx.setTransform(DPR, 0, 0, DPR, 0, 0); fcx.clearRect(0, 0, W, W);
  for (const f of fx.slice()) if (f(fcx, now) === false) fx.splice(fx.indexOf(f), 1);
  // timer bars
  if (mode === 'online' && deadlineAt && G.phase !== 'over') {
    const left = Math.max(0, deadlineAt - Date.now()) / 30000;
    document.querySelectorAll('.panel .tbar').forEach((b) => (b.style.width = b.parentElement.classList.contains('active') ? Math.min(100, left * 100) + '%' : '0'));
  }
}

// ---------------- tweening ----------------
function tween(ms, fn) {
  return new Promise((res) => {
    const t0 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); fn(k); if (k < 1) requestAnimationFrame(step); else res(); };
    requestAnimationFrame(step);
  });
}
function addFx(dur, draw) { const t0 = performance.now(); fx.push((g, now) => { const k = (now - t0) / dur; if (k >= 1) return false; draw(g, k, now); return true; }); }
function burst(x, y, text, col = '#ffeb3b', dur = 1100) {
  addFx(dur, (g, k) => {
    const s = k < 0.15 ? ease(k / 0.15) * 1.2 : k < 0.25 ? 1.2 - (k - 0.15) * 2 : 1;
    const by = y - CS * 2.4 < CS * 1.3 ? y + CS * 2.4 : y - CS * 2.4; g.save(); g.translate(Math.min(W - CS * 1.4, Math.max(CS * 1.4, x)), by); g.scale(s * 0.85, s * 0.85); g.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
    star(g, 0, 0, CS * 1.55, 12); g.fillStyle = col; g.fill(); g.lineWidth = 3; g.strokeStyle = '#1b1033'; g.stroke();
    g.font = `900 ${CS * 0.55}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 4; g.strokeStyle = '#fff'; g.strokeText(text, 0, 2); g.fillStyle = '#1b1033'; g.fillText(text, 0, 2);
    g.restore();
  });
}
function sparks(x, y, n = 18, cols = ['#fff', '#ffeb3b', '#ff9800'], spd = 1) {
  const ps = Array.from({ length: n }, () => ({ a: Math.random() * 7, v: (0.6 + Math.random()) * CS * 3 * spd, c: cols[(Math.random() * cols.length) | 0], s: 2 + Math.random() * 4 }));
  addFx(650, (g, k) => { for (const p of ps) { const d = p.v * ease(k); g.globalAlpha = 1 - k; g.fillStyle = p.c; g.beginPath(); g.arc(x + Math.cos(p.a) * d, y + Math.sin(p.a) * d + k * k * CS, p.s * (1 - k * 0.5), 0, 7); g.fill(); } g.globalAlpha = 1; });
}
function emoji(g, ch, x, y, size, rot = 0, alpha = 1, flip = false) {
  g.save(); g.translate(x, y); g.rotate(rot); if (flip) g.scale(-1, 1); g.globalAlpha = alpha;
  g.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 0, 0); g.restore();
}
function shake(amp, ms = 400) { shakeAmp = amp; shakeUntil = performance.now() + ms; try { navigator.vibrate && navigator.vibrate(ms > 300 ? [60, 40, 90] : 40); } catch (e) { /* */ } }

// ---------------- sound (synth, no files) ----------------
let AC = null;
function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (AC.state === 'suspended') AC.resume(); return AC; }
function tone(f, d, type = 'sine', v = 0.2, f2 = 0, t0 = 0) {
  if (muted) return; const a = ac(); if (!a) return;
  const o = a.createOscillator(), gn = a.createGain(), t = a.currentTime + t0;
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  gn.gain.setValueAtTime(v, t); gn.gain.exponentialRampToValueAtTime(0.001, t + d); o.connect(gn).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
}
function noise(d, v = 0.3, ftype = 'lowpass', f = 1200, f2 = 0, t0 = 0) {
  if (muted) return; const a = ac(); if (!a) return;
  const n = a.createBufferSource(), b = a.createBuffer(1, a.sampleRate * d, a.sampleRate), ch = b.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  const fl = a.createBiquadFilter(), gn = a.createGain(), t = a.currentTime + t0;
  fl.type = ftype; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + d);
  gn.gain.setValueAtTime(v, t); gn.gain.exponentialRampToValueAtTime(0.001, t + d);
  n.buffer = b; n.connect(fl).connect(gn).connect(a.destination); n.start(t);
}
const sfx = {
  roll() { for (let i = 0; i < 6; i++) noise(0.05, 0.25, 'bandpass', 2500 + Math.random() * 1500, 0, i * 0.08); },
  hop(i = 0) { tone(500 + i * 40, 0.07, 'triangle', 0.12); },
  out() { tone(300, 0.12, 'square', 0.12, 700); },
  home() { [660, 880, 1100, 1320].forEach((f, i) => tone(f, 0.18, 'triangle', 0.15, 0, i * 0.08)); },
  six() { tone(880, 0.1, 'triangle', 0.15); tone(1320, 0.15, 'triangle', 0.15, 0, 0.08); },
  stab() { noise(0.08, 0.5, 'highpass', 3000); tone(120, 0.2, 'sine', 0.4, 60); },
  slash() { noise(0.25, 0.4, 'bandpass', 800, 5000); tone(1800, 0.2, 'sawtooth', 0.05, 3000); },
  kick() { tone(150, 0.25, 'sine', 0.6, 40); noise(0.1, 0.4, 'lowpass', 600); },
  hiss() { noise(0.9, 0.18, 'highpass', 4000); },
  gulp() { tone(300, 0.25, 'sine', 0.35, 90); },
  bark() { [0, 0.22, 0.55, 0.75].forEach((t) => { tone(420, 0.12, 'square', 0.18, 220, t); noise(0.08, 0.15, 'bandpass', 900, 0, t); }); },
  twang() { tone(220, 0.3, 'triangle', 0.25, 180); noise(0.15, 0.2, 'highpass', 2000, 0, 0.05); },
  thunk() { tone(160, 0.15, 'square', 0.3, 70); },
  tick() { tone(1500, 0.03, 'square', 0.08); },
  boom() { noise(1.1, 0.7, 'lowpass', 1500, 60); tone(90, 0.8, 'sine', 0.6, 30); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.18, 0, i * 0.13)); },
  pop() { tone(700, 0.08, 'sine', 0.2, 1200); },
};

// ---------------- UI: panels & dice ----------------
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function buildPanels() {
  document.querySelectorAll('.panel').forEach((pn) => {
    pn.innerHTML = `<div class="coin" style="background:${HEX[pn.dataset.c]}"></div><div class="info"><div class="nm"></div><div class="st"></div></div><div class="dice">${'<i></i>'.repeat(9)}</div><div class="tbar"></div>`;
    pn.querySelector('.dice').onclick = () => tryRoll();
  });
}
function panelOf(color) { return document.querySelector(`.panel[data-c="${color}"]`); }
function setDiceFace(el, v) { const on = PIPS[v] || []; el.querySelectorAll('i').forEach((i, k) => i.classList.toggle('on', on.includes(k))); el.classList.toggle('six', v === 6); }
function updatePanels() {
  if (!G) return;
  for (const c of COLORS) { const pn = panelOf(c); pn.classList.add('off'); pn.classList.remove('active', 'done'); pn.querySelector('.dice').classList.remove('show', 'can'); }
  G.players.forEach((pl, p) => {
    const pn = panelOf(pl.color); pn.classList.remove('off');
    pn.querySelector('.nm').textContent = pl.name + (mode === 'online' && p === me ? ' (aap)' : '');
    const seat = lastLobby && lastLobby.seats[p];
    let st = pl.bot ? '🤖' : seat && !seat.online ? '📴 offline' : '';
    const home = pl.tokens.filter((r) => r === 56).length;
    if (pl.done) { st = ['', '🥇 1st', '🥈 2nd', '🥉 3rd', '4th'][pl.rank]; pn.classList.add('done'); }
    else st = [st, `🏠 ${home}/4`, pl.cuts ? `🔪 ${pl.cuts}` : ''].filter(Boolean).join(' · ');
    pn.querySelector('.st').textContent = st;
    const dice = pn.querySelector('.dice');
    if (p === G.turn && G.phase !== 'over') {
      pn.classList.add('active'); dice.classList.add('show');
      if (G.phase === 'roll' && !rollingAnim) setDiceFace(dice, 0);
      if (myTurnNow() && G.phase === 'roll') dice.classList.add('can');
    }
  });
  const pl = G.players[G.turn];
  $('hint').textContent = G.phase === 'over' ? '' : myTurnNow() ? (G.phase === 'roll' ? '🎲 Dice pe tap karo (ya Space)' : '👆 Kaunsi goti chalani hai? Chamakti goti pe tap karo') : `${pl.name} ki baari…`;
}
let toastT = 0;
function toast(msg, ms = 1300) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }

// ---------------- event playback ----------------
let rollingAnim = false;
function enqueue(b) { queue.push(b); if (!playing) pump(); }
async function pump() {
  playing = true;
  while (queue.length) {
    const b = queue.shift();
    if (b.g && !G) { applySnap(b.g); continue; }
    try { for (const e of b.ev || []) await play(e); } catch (err) { console.error(err); }
    if (b.g) applySnap(b.g);
    if (b.deadline !== undefined) deadlineAt = Date.now() + b.deadline;
  }
  playing = false; updatePanels(); afterIdle();
}
function applySnap(g) {
  G = g; view = g.players.map((p) => p.tokens.slice()); ov = {};
  updatePanels();
  if (g.phase === 'over') showEnd();
}
async function play(e) {
  if (!G) return;
  const pl = G.players[e.p];
  switch (e.e) {
    case 'roll': {
      const dice = panelOf(pl.color).querySelector('.dice');
      G.turn = e.p; updatePanels(); dice.classList.add('show'); dice.classList.remove('can');
      rollingAnim = true; dice.classList.remove('roll'); void dice.offsetWidth; dice.classList.add('roll'); sfx.roll();
      for (let i = 0; i < 8; i++) { setDiceFace(dice, 1 + ((Math.random() * 6) | 0)); await sleep(70); }
      setDiceFace(dice, e.v); rollingAnim = false;
      if (e.v === 6) { sfx.six(); sparks(...panelCenterOnBoard(pl.color), 10); }
      await sleep(300); G.dice = e.v; break;
    }
    case 'auto': if (mode === 'online' && e.p === me) toast('⏰ Time khatam — apne aap chal diya'); break;
    case 'skip': toast(e.why === 'three6' ? '😱 Teen baar 6! Baari gayi' : `${pl.name}: koi chaal nahi 🤷`); await sleep(700); break;
    case 'again': if (!G.players[e.p].bot) toast('🔁 Ek aur baari!', 800); break;
    case 'move': await animMove(e); break;
    case 'cut': await cutScene(e); break;
    case 'home': { const [x, y] = P(HOME[pl.color]); sfx.home(); sparks(x, y, 26, ['#fff', HEX[pl.color], '#ffeb3b']); burst(x, y, 'GHAR! 🏠', LIGHT[pl.color], 900); await sleep(600); break; }
    case 'win': sfx.win(); confetti(); toast(`🏆 ${pl.name} ${['', 'pehle', 'doosre', 'teesre'][e.rank] || ''} number pe!`, 1800); await sleep(1500); break;
    case 'turn': G.turn = e.p; G.phase = 'roll'; updatePanels(); break;
    case 'emo': floatEmo(e.p, e.k); break;
    case 'start': break;
  }
}
function panelCenterOnBoard(color) { return { green: [CS * 3, CS * 3], yellow: [CS * 12, CS * 3], red: [CS * 3, CS * 12], blue: [CS * 12, CS * 12] }[color]; }

async function animMove(e) {
  const pl = G.players[e.p], key = e.p + ',' + e.t;
  const path = [];
  if (e.from === -1) path.push(0); else for (let r = e.from + 1; r <= e.to; r++) path.push(r);
  let [x, y] = P(cellOf(pl.color, e.from, e.t));
  if (e.from === -1) sfx.out();
  let i = 0;
  for (const r of path) {
    const [nx, ny] = P(cellOf(pl.color, r, e.t)), sx = x, sy = y;
    await tween(e.from === -1 ? 260 : 150, (k) => { ov[key] = { x: lerp(sx, nx, k), y: lerp(sy, ny, k) - Math.sin(k * Math.PI) * CS * 0.45, s: 1 + Math.sin(k * Math.PI) * 0.15 }; });
    sfx.hop(i++); x = nx; y = ny;
  }
  view[e.p][e.t] = e.to; delete ov[key];
}

// ---------------- CUT SCENES ----------------
function yardTarget(victim, vt) { return P(YARD[G.players[victim].color][vt]); }
async function flyHome(key, x, y, tx, ty, ms = 500, spin = 0, high = 3) {
  await tween(ms, (k) => { ov[key] = { x: lerp(x, tx, k), y: lerp(y, ty, k) - Math.sin(k * Math.PI) * CS * high, rot: spin * k * Math.PI * 2, s: 1 + Math.sin(k * Math.PI) * 0.35 }; });
  sfx.pop(); sparks(tx, ty, 8, ['#fff', '#ddd']);
}
async function cutScene(e) {
  const att = G.players[e.p], vic = G.players[e.victim];
  const key = e.victim + ',' + e.vt, akey = e.p + ',' + e.t;
  const [cx0, cy0] = P(LOOP[e.cell]);
  const vx = cx0 + CS * 0.18, vy = cy0, ax = cx0 - CS * 0.22;
  ov[key] = { x: vx, y: vy }; ov[akey] = { x: ax, y: cy0 - CS * 0.05 };
  const [tx, ty] = yardTarget(e.victim, e.vt);
  const line = { knife: 'CHAKU! 🔪', sword: 'TALWAAR! ⚔️', kick: 'DHISHOOM! 🦶', snake: 'SAANP! 🐍', dogs: 'BHOW BHOW! 🐕', arrow: 'TEER! 🏹', blast: 'BOOM! 💥' }[e.kind];
  let flown = false;
  const spot = { a: 0 }; let spotOn = true;
  fx.push((g) => {
    spot.a = spotOn ? Math.min(1, spot.a + 0.08) : Math.max(0, spot.a - 0.06);
    if (!spotOn && spot.a <= 0) return false;
    const gr = g.createRadialGradient(vx, vy, CS * 1.2, vx, vy, CS * 6);
    gr.addColorStop(0, 'rgba(10,5,25,0)'); gr.addColorStop(1, `rgba(10,5,25,${0.55 * spot.a})`);
    g.fillStyle = gr; g.fillRect(0, 0, W, W); return true;
  });
  fx.unshift(fx.pop()); // draw the dim layer under everything else
  const vibrate = (ms, amp = 0.08) => tween(ms, (k) => { ov[key] = { ...ov[key], x: vx + Math.sin(k * 60) * CS * amp * (1 - k), rot: Math.sin(k * 40) * 0.25 * (1 - k) }; });

  if (e.kind === 'knife') {
    const sx = vx - CS * 3.5, sy = vy - CS * 4;
    const kn = { x: sx, y: sy, r: 0, a: 1 }; addFx(1700, (g) => emoji(g, '🔪', kn.x, kn.y, CS * 1.9, kn.r, kn.a));
    await tween(420, (k) => { kn.x = lerp(sx, vx + CS * 0.15, ease(k)); kn.y = lerp(sy, vy - CS * 0.35, ease(k)); kn.r = k * Math.PI * 4 + 2.3; });
    kn.r = 2.3; sfx.stab(); shake(6, 250); sparks(vx, vy, 16, ['#fff', '#ffeb3b', '#ff5252']); burst(vx, vy, line, '#ff8a80');
    await vibrate(500);
    await tween(400, (k) => { kn.a = 1 - k; kn.y -= 0.5; });
  } else if (e.kind === 'sword') {
    const sw = { r: -2.2, a: 0, trail: 0 };
    addFx(1400, (g) => {
      emoji(g, '🗡️', vx + Math.cos(sw.r) * CS * 1.3, vy + Math.sin(sw.r) * CS * 1.3, CS * 2.2, sw.r + Math.PI * 0.75, sw.a);
      if (sw.trail > 0) { g.save(); g.globalAlpha = sw.trail; g.lineCap = 'round'; g.strokeStyle = '#fff'; g.lineWidth = CS * 0.25; g.shadowColor = '#bde3ff'; g.shadowBlur = 18;
        g.beginPath(); g.arc(vx, vy, CS * 0.9, -2.3, sw.r); g.stroke(); g.restore(); }
    });
    await tween(250, (k) => { sw.a = k; });
    sfx.slash();
    await tween(220, (k) => { sw.r = lerp(-2.2, 1.2, ease(k)); sw.trail = 1; });
    shake(5, 200); burst(vx, vy, line, '#b3e5fc'); sparks(vx, vy, 12, ['#fff', '#b3e5fc']);
    await tween(700, (k) => { sw.trail = 1 - k; sw.a = 1 - k; ov[key] = { x: vx, y: vy, split: ease(k), alpha: 1 - k * 0.3 }; });
    await sleep(150);
    ov[key] = { x: vx, y: vy, split: 0, alpha: 0 };
    await tween(300, (k) => { ov[key] = { x: tx, y: ty, s: ease(k), alpha: k }; }); sfx.pop(); flown = true;
  } else if (e.kind === 'kick') {
    const ft = { x: vx - CS * 3, y: vy + CS * 0.2, r: -0.9 };
    addFx(1100, (g, k) => emoji(g, '🦶', ft.x, ft.y, CS * 2.4, ft.r, k > 0.75 ? (1 - k) * 4 : 1, true));
    await tween(380, (k) => { ft.x = lerp(vx - CS * 3, vx - CS * 0.75, ease(k)); ft.r = lerp(-0.9, 0.5, k); });
    sfx.kick(); shake(9, 300); burst(vx, vy, line, '#ffe082'); sparks(vx, vy, 14, ['#d7ccc8', '#fff', '#ffeb3b']);
    await flyHome(key, vx, vy, tx, ty, 850, 3, 5.5); flown = true;
  } else if (e.kind === 'snake') {
    const sn = { hx: vx - CS * 6, mouth: 0, len: 0, out: 0 };
    addFx(2600, (g, k, now) => {
      const segs = 16, seg = CS * 0.4;
      for (let i = segs; i >= 0; i--) {
        const x = sn.hx - i * seg - sn.out, y = vy + Math.sin(now / 90 - i * 0.7) * CS * 0.22 * (i ? 1 : 0.4);
        g.beginPath(); g.arc(x, y, CS * (0.26 + 0.1 * (1 - i / segs)), 0, 7); g.fillStyle = i % 2 ? '#43a047' : '#2e7d32'; g.fill();
        if (i % 3 === 0) { g.beginPath(); g.arc(x, y - CS * 0.06, CS * 0.07, 0, 7); g.fillStyle = '#c0ca33'; g.fill(); }
      }
      const hx = sn.hx - sn.out, hy = vy;
      g.save(); g.translate(hx, hy); g.scale(1.35, 1.35);
      g.fillStyle = '#2e7d32'; g.beginPath(); g.ellipse(CS * 0.15, 0, CS * 0.38, CS * 0.27, 0, 0, 7); g.fill();
      g.fillStyle = '#b71c1c'; g.beginPath(); g.moveTo(CS * 0.2, 0); g.arc(CS * 0.2, 0, CS * 0.33, -sn.mouth, sn.mouth); g.closePath(); g.fill();
      if (sn.mouth < 0.2) { g.strokeStyle = '#e53935'; g.lineWidth = 2; g.beginPath(); g.moveTo(CS * 0.5, 0); g.lineTo(CS * 0.75, Math.sin(now / 40) * CS * 0.05); g.stroke(); }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(CS * 0.1, -CS * 0.15, CS * 0.08, 0, 7); g.fill();
      g.fillStyle = '#000'; g.beginPath(); g.arc(CS * 0.12, -CS * 0.15, CS * 0.04, 0, 7); g.fill();
      g.restore();
    });
    sfx.hiss();
    await tween(800, (k) => { sn.hx = lerp(vx - CS * 6, vx - CS * 0.55, ease(k)); });
    await tween(220, (k) => { sn.mouth = k * 0.9; });
    sfx.gulp(); burst(vx, vy, line, '#c5e1a5');
    await tween(380, (k) => { ov[key] = { x: lerp(vx, vx - CS * 0.3, k), y: vy, s: 1 - k, alpha: 1 - k * 0.5 }; });
    ov[key] = { hide: true };
    await tween(200, (k) => { sn.mouth = 0.9 * (1 - k); });
    sfx.hiss();
    await tween(650, (k) => { sn.out = k * CS * 8; });
    await tween(300, (k) => { ov[key] = { x: tx, y: ty, s: ease(k) }; }); sfx.pop(); flown = true;
  } else if (e.kind === 'dogs') {
    const dg = { x: vx - CS * 6, run: 0 };
    addFx(2300, (g, k, now) => {
      const hop = Math.abs(Math.sin(now / 70)) * CS * 0.18;
      emoji(g, '🐕', dg.x, vy - hop + CS * 0.1, CS * 1.7, 0, 1, true);
      emoji(g, '🐕‍🦺', dg.x - CS * 1.1, vy - Math.abs(Math.sin(now / 70 + 1)) * CS * 0.18 + CS * 0.35, CS * 1.55, 0, 1, true);
    });
    sfx.bark();
    const bub = (t) => addFx(700, (g, k) => { g.globalAlpha = 1 - k; g.font = `900 ${CS * 0.45}px system-ui`; g.textAlign = 'center'; g.fillStyle = '#fff'; g.strokeStyle = '#1b1033'; g.lineWidth = 4; g.strokeText(t, dg.x, vy - CS * 1.1 - k * CS * 0.5); g.fillText(t, dg.x, vy - CS * 1.1 - k * CS * 0.5); g.globalAlpha = 1; });
    bub('Bhow!');
    await tween(650, (k) => { dg.x = lerp(vx - CS * 6, vx - CS * 1.4, ease(k)); });
    burst(vx, vy, line, '#ffcc80'); bub('BHOW BHOW!'); sfx.bark();
    await vibrate(300, 0.12);
    // victim runs for its life to the yard, dogs on its tail
    const sx = vx, sy = vy;
    await tween(1000, (k) => {
      const x = lerp(sx, tx, k), y = lerp(sy, ty, k) - Math.abs(Math.sin(k * 18)) * CS * 0.25;
      ov[key] = { x, y, rot: Math.sin(k * 30) * 0.3 };
      dg.x = x - CS * 1.2 + (k > 0.85 ? -(k - 0.85) * CS * 30 : 0);
    });
    sfx.pop(); flown = true;
  } else if (e.kind === 'arrow') {
    const sx = vx + CS * 4.5, sy = vy - CS * 4.5, ang = Math.atan2(vy - sy, vx - sx);
    const ar = { x: sx, y: sy, stuck: false, a: 1, bow: 1 };
    addFx(2000, (g) => {
      emoji(g, '🏹', sx + CS * 0.4, sy - CS * 0.4, CS * 1.8, 0, ar.bow);
      g.save(); g.globalAlpha = ar.a; g.translate(ar.x, ar.y); g.rotate(ang);
      g.strokeStyle = '#6d4c41'; g.lineWidth = 3; g.beginPath(); g.moveTo(-CS * 0.9, 0); g.lineTo(0, 0); g.stroke();
      g.fillStyle = '#9e9e9e'; g.beginPath(); g.moveTo(CS * 0.2, 0); g.lineTo(-CS * 0.02, -CS * 0.1); g.lineTo(-CS * 0.02, CS * 0.1); g.fill();
      g.fillStyle = '#e53935'; g.beginPath(); g.moveTo(-CS * 0.9, 0); g.lineTo(-CS * 1.1, -CS * 0.14); g.lineTo(-CS * 0.75, 0); g.lineTo(-CS * 1.1, CS * 0.14); g.fill();
      g.restore();
      if (!ar.stuck && ar.x !== sx) { g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(ar.x - Math.cos(ang) * CS * 2, ar.y - Math.sin(ang) * CS * 2); g.lineTo(ar.x - Math.cos(ang) * CS, ar.y - Math.sin(ang) * CS); g.stroke(); }
    });
    sfx.twang(); await sleep(250);
    await tween(230, (k) => { ar.x = lerp(sx, vx - Math.cos(ang) * CS * 0.1, k); ar.y = lerp(sy, vy - Math.sin(ang) * CS * 0.1, k); });
    ar.stuck = true; sfx.thunk(); shake(4, 200); burst(vx, vy, line, '#ffab91');
    await vibrate(550, 0.1);
    await tween(350, (k) => { ar.a = 1 - k; ar.bow = 1 - k; ov[key] = { x: vx, y: vy, alpha: 1 - k, s: 1 - k * 0.3 }; });
    sparks(vx, vy, 14, ['#bdbdbd', '#eeeeee']);
    await tween(300, (k) => { ov[key] = { x: tx, y: ty, s: ease(k) }; }); sfx.pop(); flown = true;
  } else if (e.kind === 'blast') {
    const bm = { x: vx + CS * 0.1, y: vy - CS * 5, a: 1, fuse: 0 };
    addFx(1300, (g, k, now) => {
      emoji(g, '💣', bm.x, bm.y, CS * 1.7, Math.sin(now / 60) * 0.15 * bm.fuse, bm.a);
      if (bm.fuse && bm.a) { const fx0 = bm.x + CS * 0.35, fy0 = bm.y - CS * 0.45; for (let i = 0; i < 4; i++) { g.fillStyle = ['#ffeb3b', '#ff9800', '#fff'][i % 3]; g.beginPath(); g.arc(fx0 + (Math.random() - 0.5) * CS * 0.3, fy0 + (Math.random() - 0.5) * CS * 0.3, 2 + Math.random() * 2, 0, 7); g.fill(); } }
    });
    await tween(420, (k) => { bm.y = lerp(vy - CS * 5, vy - CS * 0.5, k * k); });
    sfx.thunk(); await tween(160, (k) => { bm.y = vy - CS * 0.5 - Math.sin(k * Math.PI) * CS * 0.4; });
    bm.fuse = 1; for (let i = 0; i < 3; i++) { sfx.tick(); await sleep(170); }
    bm.a = 0; sfx.boom(); shake(16, 600);
    addFx(700, (g, k) => {
      const r = CS * (0.5 + ease(k) * 3.2);
      const gr = g.createRadialGradient(vx, vy, 0, vx, vy, r); gr.addColorStop(0, `rgba(255,255,220,${1 - k})`); gr.addColorStop(0.4, `rgba(255,170,0,${0.9 * (1 - k)})`); gr.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(vx, vy, r, 0, 7); g.fill();
    });
    const smoke = Array.from({ length: 10 }, () => ({ a: Math.random() * 7, d: CS * (0.5 + Math.random() * 1.5), r: CS * (0.4 + Math.random() * 0.4) }));
    addFx(1300, (g, k) => { for (const s of smoke) { g.fillStyle = `rgba(90,90,90,${0.55 * (1 - k)})`; g.beginPath(); g.arc(vx + Math.cos(s.a) * s.d * (0.5 + k), vy + Math.sin(s.a) * s.d * (0.5 + k) - k * CS, s.r * (1 + k), 0, 7); g.fill(); } });
    sparks(vx, vy, 34, ['#ffeb3b', '#ff9800', '#ff5722', '#fff'], 1.4);
    burst(vx, vy, line, '#ffcc80', 1200);
    await flyHome(key, vx, vy, tx, ty, 900, 4, 6.5); flown = true;
  }
  spotOn = false;
  if (!flown) await flyHome(key, vx, vy, tx, ty, 520, 1, 2.2);
  view[e.victim][e.vt] = -1; delete ov[key]; delete ov[akey];
  if (mode === 'online' && e.victim === me) toast(`😭 ${att.name} ne aapki goti kaat di!`, 1500);
}

function confetti() {
  const cs = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: -Math.random() * W * 0.5, v: (0.5 + Math.random()) * CS * 0.15, r: Math.random() * 7, c: Object.values(HEX)[(Math.random() * 4) | 0], w: 4 + Math.random() * 5 }));
  addFx(2600, (g, k) => { for (const p of cs) { p.y += p.v * 2.2; p.r += 0.15; g.save(); g.translate(p.x + Math.sin(p.r) * 10, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); g.restore(); } });
}
function floatEmo(p, k) {
  const pl = G && G.players[p]; if (!pl) return;
  const [x, y] = panelCenterOnBoard(pl.color);
  addFx(1600, (g, t) => { emoji(g, k, x, y - t * CS * 2, CS * (1.4 + Math.sin(t * Math.PI) * 0.4), 0, 1 - t * t); });
}

// ---------------- input ----------------
function tryRoll() {
  ac();
  if (!myTurnNow() || G.phase !== 'roll') return;
  if (mode === 'online') { send({ t: 'lroll' }); panelOf(G.players[G.turn].color).querySelector('.dice').classList.remove('can'); }
  else localAct(() => L.roll(L.turn));
}
function tryMove(t) {
  if (!movable().includes(t)) return;
  if (mode === 'online') { send({ t: 'lmove', tok: t }); G.legal = []; }
  else localAct(() => L.move(L.turn, t));
}
cv.addEventListener('pointerdown', (ev) => {
  ac(); if (!G) return;
  const rc = cv.getBoundingClientRect(), x = ev.clientX - rc.left, y = ev.clientY - rc.top;
  const mv = movable(); if (!mv.length) return;
  const base = basePositions()[G.turn];
  let best = -1, bd = CS * 0.9;
  for (const t of mv) { const d = Math.hypot(base[t].x - x, base[t].y - y); if (d < bd) { bd = d; best = t; } }
  if (best >= 0) tryMove(best);
});
window.addEventListener('keydown', (e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); tryRoll(); } if (/^Digit[1-4]$/.test(e.code)) { const mv = movable(); const t = +e.code.slice(5) - 1; if (mv.includes(t)) tryMove(t); } });

// ---------------- local game ----------------
function localAct(fn) { const ev = fn(); if (ev.length) enqueue({ ev, g: L.snapshot() }); }
let botTimer = 0;
function afterIdle() {
  if (mode !== 'local' || !L || L.phase === 'over') return;
  const p = L.cur(); clearTimeout(botTimer);
  if (p.bot) botTimer = setTimeout(() => { if (playing || queue.length) return; localAct(() => (L.phase === 'roll' ? L.roll(L.turn) : L.move(L.turn, L.botPick()))); }, L.phase === 'roll' ? 650 : 450);
}
let localN = 4;
function buildLocalForm() {
  const box = $('localPlayers'); box.innerHTML = '';
  const cols = SEATS_FOR[localN]; const saved = JSON.parse(localStorage.getItem('ludo_local') || '{}');
  cols.forEach((c, i) => {
    const d = document.createElement('div'); d.className = 'lp';
    const def = i === 0 ? ($('myName').value || saved[c] || '') : saved[c] || '';
    d.innerHTML = `<div class="coin" style="background:${HEX[c]}"></div><input data-c="${c}" maxlength="14" placeholder="${HINDI[c]} — naam" value="${def.replace(/"/g, '')}"><label><input type="checkbox" data-bot="${c}" ${saved['bot_' + c] ? 'checked' : ''}>Computer</label>`;
    box.appendChild(d);
  });
}
$('nSeg').onclick = (e) => { const n = +e.target.dataset.n; if (!n) return; localN = n; $('nSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.n === n)); buildLocalForm(); };
$('localBtn').onclick = () => { ac(); show('local'); buildLocalForm(); };
$('localBack').onclick = () => show('home');
$('localGo').onclick = () => {
  const cols = SEATS_FOR[localN], saved = {};
  const players = cols.map((c, i) => {
    const bot = document.querySelector(`[data-bot="${c}"]`).checked;
    let name = document.querySelector(`input[data-c="${c}"]`).value.trim().slice(0, 14) || (bot ? 'Computer' : HINDI[c]);
    saved[c] = bot ? '' : name; saved['bot_' + c] = bot;
    return { name, color: c, bot };
  });
  if (players.every((p) => p.bot)) players[0].bot = false;
  localStorage.setItem('ludo_local', JSON.stringify(saved));
  mode = 'local'; L = new Ludo(players, fairLocalDie); lastLobby = null; me = -1;
  startGameView(); enqueue({ ev: [], g: L.snapshot() });
};

// ---------------- online ----------------
function wsUrl() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost:8790') + '/ws'; }
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function connect(modeJ, code) {
  const name = $('myName').value.trim() || 'Player'; localStorage.setItem('ludo_name', name);
  $('homeErr').textContent = 'Server se jud rahe hain… (pehli baar ~30 sec lag sakte hain)';
  try { ws && ws.close(); } catch (e) { /* */ }
  ws = new WebSocket(wsUrl()); wantRoom = true;
  ws.onopen = () => { retries = 0; send({ t: 'join', game: 'ludo', mode: modeJ, code, name }); };
  ws.onmessage = (m) => { let d; try { d = JSON.parse(m.data); } catch (e) { return; } onMsg(d); };
  ws.onclose = () => {
    if (!wantRoom) return;
    if (myCode && retries < 8) { retries++; setTimeout(() => wantRoom && connect('join', myCode), 1500); if (G) toast('📶 Connection gaya — dobara jud rahe hain…'); }
    else { $('homeErr').textContent = 'Server se connection nahi hua. Thodi der baad try karo.'; }
  };
}
function onMsg(d) {
  if (d.t === 'error') { $('homeErr').textContent = d.msg; toast(d.msg, 2000); wantRoom = false; myCode = null; if (!G) show('home'); return; }
  if (d.t === 'welcome') { myCode = d.code; $('homeErr').textContent = ''; history.replaceState(null, '', '?room=' + d.code); return; }
  if (d.t === 'ls') {
    lastLobby = d.lobby; me = d.you; mode = 'online';
    if (!d.g) { G = null; L = null; $('game').classList.add('hidden'); $('topBar').classList.add('hidden'); show('lobby'); renderLobby(d.lobby); return; }
    if (!G || $('game').classList.contains('hidden')) { startGameView(); queue.length = 0; enqueue({ ev: [], g: d.g, deadline: d.deadline }); return; }
    enqueue({ ev: d.ev, g: d.g, deadline: d.deadline });
  }
}
function renderLobby(lb) {
  $('lobbyCode').textContent = lb.code;
  const cols = SEATS_FOR[Math.max(2, lb.seats.length)] || COLORS;
  const box = $('seats'); box.innerHTML = '';
  const amHost = lb.seats[me] && lb.seats[me].id === lb.host;
  lb.seats.forEach((s, i) => {
    const c = lb.seats.length >= 2 ? cols[i] : COLORS[i];
    const d = document.createElement('div'); d.className = 'seat';
    d.innerHTML = `<div class="coin" style="background:${HEX[c]}"></div><span>${esc(s.name)}${i === me ? ' (aap)' : ''}${s.id === lb.host ? ' 👑' : ''}${s.bot ? ' 🤖' : ''}</span>`;
    if (amHost && i !== me) { const b = document.createElement('button'); b.className = 'x'; b.textContent = 'hatao'; b.onclick = () => send({ t: 'lkick', i }); d.appendChild(b); }
    box.appendChild(d);
  });
  for (let i = lb.seats.length; i < 4; i++) { const d = document.createElement('div'); d.className = 'seat'; d.style.opacity = 0.4; d.textContent = '… dost ka intezaar'; box.appendChild(d); }
  $('hostBtns').classList.toggle('hidden', !amHost);
  $('startBtn').disabled = lb.seats.length < 2; $('startBtn').style.opacity = lb.seats.length < 2 ? 0.5 : 1;
  $('botBtn').classList.toggle('hidden', lb.seats.length >= 4);
  $('lobbyNote').textContent = amHost ? (lb.seats.length < 2 ? 'Code dosto ko bhejo. Kam se kam 2 log chahiye.' : 'Sab aa gaye? Shuru karo! (2 log = Laal vs Peela)') : 'Host game shuru karega…';
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shareLink = () => `${location.origin}${location.pathname}?room=${myCode}`;
$('createBtn').onclick = () => { ac(); if (!$('myName').value.trim()) { $('homeErr').textContent = 'Pehle apna naam likho 🙂'; return; } connect('create'); };
$('joinBtn').onclick = () => { ac(); const c = $('joinCode').value.trim().toUpperCase(); if (!$('myName').value.trim()) { $('homeErr').textContent = 'Pehle apna naam likho 🙂'; return; } if (c.length < 4) { $('homeErr').textContent = 'Room code daalo'; return; } myCode = c; connect('join', c); };
$('waBtn').onclick = () => { const t = `Ludo khelte hain! 🎲 Mera room code: ${myCode}\n${shareLink()}`; window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank'); };
$('copyBtn').onclick = async () => { try { if (navigator.share) await navigator.share({ title: 'Ludo Dhamaal', text: `Room code ${myCode}`, url: shareLink() }); else { await navigator.clipboard.writeText(shareLink()); toast('Link copy ho gaya ✅'); } } catch (e) { /* */ } };
$('startBtn').onclick = () => send({ t: 'lstart' });
$('botBtn').onclick = () => send({ t: 'lbot' });
$('leaveBtn').onclick = () => leaveAll();

// ---------------- screens ----------------
function show(id) { for (const o of ['home', 'lobby', 'local', 'stats', 'end']) $(o).classList.toggle('hidden', o !== id); }
function startGameView() { show(null); $('game').classList.remove('hidden'); $('topBar').classList.remove('hidden'); layout(); G = null; view = null; ov = {}; fx.length = 0; buildEmoBar(); }
function leaveAll() {
  wantRoom = false; myCode = null; try { ws && ws.close(); } catch (e) { /* */ }
  mode = null; L = null; G = null; queue.length = 0; clearTimeout(botTimer);
  history.replaceState(null, '', location.pathname);
  $('game').classList.add('hidden'); $('topBar').classList.add('hidden'); show('home');
}
$('exitBtn').onclick = () => { if (confirm('Game chhod ke bahar jaana hai?')) leaveAll(); };
$('muteBtn').onclick = () => { muted = !muted; localStorage.setItem('ludo_mute', muted ? '1' : '0'); $('muteBtn').textContent = muted ? '🔇' : '🔊'; };
$('muteBtn').textContent = muted ? '🔇' : '🔊';
function statsTable() {
  let h = '<tr><th>Player</th>' + [1, 2, 3, 4, 5, 6].map((n) => `<th>${n}</th>`).join('') + '<th>Kul</th></tr>';
  for (const p of G.players) { const tot = p.rolls.reduce((a, b) => a + b, 0); h += `<tr><td><span style="color:${HEX[p.color]}">●</span> ${esc(p.name)}</td>${p.rolls.map((v) => `<td>${v}</td>`).join('')}<td>${tot}</td></tr>`; }
  return h;
}
$('statsBtn').onclick = () => { if (!G) return; $('statsTable').innerHTML = statsTable(); show('stats'); };
$('statsClose').onclick = () => show(null);
function showEnd() {
  const ps = G.players.map((p, i) => ({ ...p, i })).sort((a, b) => a.rank - b.rank);
  $('endTitle').textContent = `🏆 ${ps[0].name} jeet gaya!`;
  $('endTable').innerHTML = '<tr><th>#</th><th>Naam</th><th>🔪 kaati</th><th>😭 kati</th></tr>' + ps.map((p) => `<tr><td>${p.rank}</td><td><span style="color:${HEX[p.color]}">●</span> ${esc(p.name)}</td><td>${p.cuts}</td><td>${p.cutBy}</td></tr>`).join('');
  const amHost = mode === 'local' || (lastLobby && lastLobby.seats[me] && lastLobby.seats[me].id === lastLobby.host);
  $('againBtn').classList.toggle('hidden', !amHost);
  $('endNote').textContent = mode === 'online' && !amHost ? 'Host naya game shuru kar sakta hai.' : '';
  setTimeout(() => show('end'), 1200);
}
$('againBtn').onclick = () => {
  if (mode === 'online') send({ t: 'lagain' });
  else { const pl = L.players.map((p) => ({ name: p.name, color: p.color, bot: p.bot })); L = new Ludo(pl, fairLocalDie); show(null); startGameView(); enqueue({ ev: [], g: L.snapshot() }); }
};
$('endHome').onclick = () => leaveAll();
function buildEmoBar() {
  const bar = $('emoBar'); bar.innerHTML = '';
  if (mode !== 'online') return;
  for (const k of ['😂', '🔥', '😡', '👏', '🙏', '😭']) { const b = document.createElement('button'); b.textContent = k; b.onclick = () => send({ t: 'lemo', k }); bar.appendChild(b); }
}

// ---------------- boot ----------------
buildPanels(); layout(); requestAnimationFrame(render);
$('myName').value = localStorage.getItem('ludo_name') || '';
const qRoom = new URLSearchParams(location.search).get('room');
if (qRoom) { $('joinCode').value = qRoom.toUpperCase(); $('homeErr').textContent = 'Naam likho aur "Join karo" dabao 👆'; }
if (location.protocol.startsWith('http')) fetch('/health').catch(() => {}); // wake the free server early
window.__ludo = { get G() { return G; }, get L() { return L; }, enqueue, cutScene: (e) => play(e), get playing() { return playing; } };

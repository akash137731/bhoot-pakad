// Gully Cricket — client: rendering, ball animation, batting/bowling controls, HUD, menus.
import * as THREE from '../lib/three.module.js';
import { buildScene, WINDOW_POS, ROOF_POS, TEAM_COLORS } from './scene.js';
import { flight, ballPos, windows, PITCH, RUNUP, MAPS, FUNS } from '../shared/rules.js';
import { commentate, commentLine, yell, toggleCommentary, commentaryOn } from './commentary.js';
import { EMOJIS } from '../shared/match.js';
import { LocalNet, WsNet, serverUrl, wakeServer } from './net.js';
import * as P from './portal.js';
import { unlockAudio, sfx, setPortalMute, toggleUserMute } from './audio.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isTouch ? 1.5 : 1.75));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 150);
const W = buildScene(scene, renderer, !isTouch);
const camBase = new THREE.Vector3(0.7, 2.5, -4.0), lookBase = new THREE.Vector3(0, 0.8, 7);
const look = lookBase.clone();
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h); camera.aspect = w / h;
  camera.fov = w < h ? 68 : 46; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- state ----------
let net = null, snap = null, phase = 'menu', myId = null;
let ball = null;              // { n, d, f, rel (ms, local release time), shot, result, hitAt, path }
let shotMode = 'normal', aim = { type: 'pace', line: 0, length: 0.5, speed: 1, swing: 0 }, aimSent = false;
let lastTeams = '';
const tut = { bat: false, bowl: false };
try { Object.assign(tut, JSON.parse(localStorage.getItem('gully_tut') || '{}')); } catch (e) { /* */ }
function tutDone(k) { if (tut[k]) return; tut[k] = true; try { localStorage.setItem('gully_tut', JSON.stringify(tut)); } catch (e) { /* */ } }
function tutShow(kind, text) {
  const el = $('tut'); if (!kind) { el.classList.remove('show'); $('hitS').classList.remove('pulse'); return; }
  el.className = 'show' + (kind === 'bowl' ? ' bowl' : ''); $('tutText').textContent = text; $('tutArrow').textContent = kind === 'bowl' ? '👉' : '👇';
  $('hitS').classList.toggle('pulse', kind === 'bat');
}
// celebration: screen shake + confetti
function shake() { const c = renderer.domElement; c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); }
function confetti(n = 40) {
  const fx = $('fx'), cols = ['#ffd23f', '#e8432e', '#2e86de', '#27ae60', '#ff6fb5', '#fff'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i'); p.style.left = Math.random() * 100 + '%'; p.style.background = cols[i % cols.length];
    p.style.setProperty('--dx', (Math.random() - 0.5) * 200 + 'px'); p.style.setProperty('--rot', (Math.random() * 900 - 450) + 'deg');
    p.style.animationDuration = 1.6 + Math.random() * 1.4 + 's'; p.style.animationDelay = Math.random() * 0.3 + 's';
    fx.appendChild(p); setTimeout(() => p.remove(), 3600);
  }
}
let runAnim = null, angry = null, runSent = false, replay = null;
const CLIPS = {};   // optional real video clips: clips/<aunty|car|chai|window|roof|six>.mp4
const opts = { mode: '1v1', overs: 1, map: 'gully' };
try { Object.assign(opts, JSON.parse(localStorage.getItem('gully_opts') || '{}')); } catch (e) { /* */ }
let swingAt = -1, swingDir = 0, glassBroken = false, stumpsHitAt = -1, dogJumpAt = -1, lastSnapAt = 0;

const myIdx = () => (snap ? snap.ps.findIndex((p) => p && p[0] === myId) : -1);
const iBat = () => snap && myIdx() === (snap.sCtl ?? snap.striker);
const iBowl = () => snap && myIdx() === (snap.bCtl ?? snap.bowler);
const iRunner = () => snap && snap.nonStriker !== null && myIdx() === snap.nonStriker;
const myTeam = () => myIdx() % 2;
const nameOf = (i) => (snap && snap.ps[i] ? (snap.ps[i][0] === myId ? 'You' : snap.ps[i][1]) : '?');
const TEAM_DOT = ['🟠', '🔵'];
function teamLabel(t) {
  if (!snap) return '';
  const names = snap.ps.map((p, i) => (p && i % 2 === t ? nameOf(i) : null)).filter(Boolean);
  return snap.mode === '2v2' ? `${TEAM_DOT[t]} ${names.join(' & ')}` : names[0] || '?';
}
const overStr = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;

function attach(n) {
  net = n; myId = n.myId; snap = null; ball = null;
  n.onSnap(onSnap);
  if (n.online) n.onClose = () => { toast('Connection lost — playing the computer'); startLocal(); };
  $('roomBox').classList.toggle('hidden', !n.code);
  if (n.code) { $('roomCode').textContent = n.code; P.updateRoom(n.code, true); P.inviteLink(n.code); } else P.updateRoom(null, false);
  setPhase('wait');
}
function startLocal() { if (net) net.close(); attach(new LocalNet(playerName(), { ...opts, easyBalls: tut.bat ? 0 : 2 })); }

function onSnap(s) {
  const now = performance.now(); lastSnapAt = now;
  const prev = snap; snap = s;
  if (s.map && s.map !== W.map) { W.setMap(s.map); glassBroken = false; W.glass.visible = true; }
  if (s.batTeam !== undefined) {
    W.batter.userData.shirt.color.setHex(TEAM_COLORS[s.batTeam]); W.runner.userData.shirt.color.setHex(TEAM_COLORS[s.batTeam]);
    W.bowler.userData.shirt.color.setHex(TEAM_COLORS[1 - s.batTeam]);
  }
  W.runner.visible = s.nonStriker !== null && s.nonStriker !== undefined && s.ph !== 'wait';
  for (const ev of s.ev) handleEvent(ev, s, now);
  // a new delivery we haven't animated yet (e.g. joined mid-ball or missed the event)
  if (s.ph === 'ball' && s.d && (!ball || ball.n !== s.n)) newBall(s.d, s.n, now - s.t * 1000 + RUNUP * 1000);
  if (s.ph !== phase) setPhase(s.ph);
  updateHud(s, prev);
}

function newBall(d, n, rel) {
  ball = { n, d, f: flight(d), rel, shot: null, result: null, hitAt: 0, path: null };
  swingAt = -1; stumpsHitAt = -1; dogJumpAt = -1; runAnim = null; runSent = false;
  aimSent = false; calmFuns();
  W.trail.material.color.setHex(d.type === 'spin' ? 0xd08cff : 0xfff27a);
}

function handleEvent(ev, s, now) {
  switch (ev.e) {
    case 'start': glassBroken = false; W.glass.visible = true; P.gameplayStart(); break;
    case 'innings': {
      const youBat = s.batTeam === myTeam(), balls = s.overs * 6, team = s.mode === '2v2';
      banner(ev.inn === 1 ? (youBat ? (team ? 'YOUR TEAM BATS' : 'YOU ARE BATTING') : (team ? 'YOUR TEAM BOWLS' : 'YOU ARE BOWLING')) : (youBat ? `CHASE ${ev.target}` : `DEFEND ${ev.target - 1}`),
        `${MAPS[s.map].name} · ` + (ev.inn === 1 ? `${s.overs} over${s.overs > 1 ? 's' : ''} · ${s.maxW} wickets` : youBat ? `Need ${ev.target} off ${balls} balls` : `Stop them scoring ${ev.target}`));
      break;
    }
    case 'ball': newBall(ev.d, ev.n, now - (s.t || 0) * 1000 + RUNUP * 1000); sfx.whoosh(); break;
    case 'life': if (s.mode === '2v2') setTimeout(() => toast(`${nameOf(ev.slot)} wapas aaya — 2nd life! (gully rule)`), 1800); break;
    case 'team': if (ev.id !== myId) toast('A player switched team'); break;
    case 'over': if (s.mode === '2v2') toast(`Over! ${nameOf(ev.bowler)} bowls next · batters swap ends`); break;
    case 'run':
      if (ev.none) break;
      if (ev.out) { popup('RUN OUT!', 'Too greedy!', 'out'); sfx.groan(); commentLine('runout'); if (runAnim) runAnim.stopAt = performance.now(); }
      else { if (runAnim) runAnim.n += 1; else runAnim = { start: performance.now(), n: 1 }; popup('+1 BONUS RUN!', ev.late ? 'Just made it! 😅' : 'Sharp running! 🏃', 'big'); sfx.run(); commentLine('bonus'); }
      break;
    case 'result': {
      if (!ball || ball.n !== ev.n) break;
      ball.result = ev.r; ball.hitAt = now;
      if (!ball.shot && ev.shot) { ball.shot = ev.shot; if (!iBat()) { swingAt = now; swingDir = ev.shot.dir; } }
      ball.path = makePath(ev.r, ball);
      if (s.nonStriker !== null && ['one', 'two', 'three'].includes(ev.r.kind)) runAnim = { start: now + 300, n: ev.r.runs };
      if (ball.path && (ev.r.fun || ['six', 'window', 'roof'].includes(ev.r.kind))) scheduleReplay(ball, now);
      onResultFx(ev.r);
      break;
    }
    case 'end': {
      const won = ev.winner === myTeam(), tie = ev.winner === -1;
      if (won) setTimeout(() => commentLine('win'), 1500);
      P.gameplayStop(); tie ? sfx.click() : won ? (sfx.win(), P.happytime(), confetti(80)) : sfx.lose();
      showEnd(s, won, tie);
      break;
    }
    case 'emo': setTimeout(() => floatEmoji(ev.k, ev.i), (ev.delay || 0) * 1000); break;
    case 'join': if (ev.id !== myId) toast(`${ev.name} joined`); break;
    case 'leave': toast(`${ev.name} left — the computer takes over`); break;
  }
}

function onResultFx(r) {
  const big = ['six', 'four'].includes(r.kind);
  if (r.quality === 'perfect' || r.quality === 'good') { sfx.bat(r.quality === 'perfect' ? 1 : 0.7); W.fx.emit(new THREE.Vector3(0.1, 0.7, 0.45), { n: r.quality === 'perfect' ? 16 : 8, color: 0xfff2a0, speed: 2.5, up: 0.8, life: 0.45, gravity: -3, size: 0.08, grow: 0, additive: true }); }
  else if (r.quality === 'edge') sfx.edge();
  setTimeout(() => {
    popup(r.text, r.sub, r.out ? 'out' : big ? 'big' : '');
    commentate(r);
    if (W.map === 'beach' && r.kind === 'six' && !r.fun) setTimeout(() => sfx.splash(), 1500);
    if (r.kind === 'six') { sfx.cheer(1.3); P.happytime(); shake(); if (iBat() || myTeam() === snap.batTeam) confetti(45); }
    else if (r.kind === 'four') sfx.cheer(1);
    else if (r.out && r.kind !== 'window' && r.kind !== 'dog' && r.kind !== 'bowled') sfx.groan();
    if (iBat() && r.e !== null) timingNote(r);
  }, r.kind === 'six' ? 450 : r.kind === 'window' || r.kind === 'roof' ? 900 : r.kind === 'bowled' ? 150 : 350);
}

// ---------- ball trajectories after the bat ----------
function makePath(r, b) {
  const tc = b.shot ? Math.min(b.shot.t, b.f.T + 0.1) : b.f.T;
  const p0 = ballPos(b.d, Math.max(0, tc), b.f); p0.z = Math.max(0.15, p0.z);
  const a = (r.angle || 0) * Math.PI / 180, dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  const from = new THREE.Vector3(p0.x, Math.max(0.3, p0.y), p0.z);
  const P2 = (dist, peak, dur, extra = {}) => ({ from, to: from.clone().addScaledVector(dir, dist).setY(extra.y ?? 0.08), peak, dur, ...extra });
  if (r.fun && W.funs[r.fun] && W.funs[r.fun].visible) {
    const f = W.funs[r.fun]; f.updateMatrixWorld(true);
    return { from, to: f.localToWorld(f.userData.hit.clone()), peak: 9, dur: 1.5, fun: r.fun };
  }
  switch (r.kind) {
    case 'roof': return { from, to: new THREE.Vector3(from.x * 0.3 + (Math.random() - 0.5) * 3, ROOF_POS.y + 0.1, ROOF_POS.z + 2.5), peak: 6, dur: 1.2, roof: true };
    case 'block': return P2(1.6, 0.15, 0.9, { bounces: 2 });
    case 'six': return P2(55, Math.abs(r.angle) < 15 ? 17 : 12, 2.4, { y: 10 });
    case 'window': return { from, to: WINDOW_POS.clone().add(new THREE.Vector3(0, 0, -0.15)), peak: 4.5, dur: 1.0, glass: true };
    case 'caught': { const side = Math.sign(dir.x) || 1; return { from, to: new THREE.Vector3(side * 5.3, 3.6, from.z + 9), peak: 7, dur: 1.4 }; }
    case 'four': return P2(30, 0.6, 1.5, { bounces: 4 });
    case 'three': return P2(14, 0.4, 1.3, { bounces: 3 });
    case 'two': return P2(10, 0.4, 1.2, { bounces: 3 });
    case 'one': return P2(5, 0.3, 1.0, { bounces: 2 });
    case 'dog': return { from, to: new THREE.Vector3(1.6, 0.75, -1.8), peak: 1.0, dur: 0.55, dog: true };
    default: return null; // dot, wide, bowled: the delivery just carries on
  }
}
function pathPos(p, s) {
  const k = Math.min(1, s);
  const pos = p.from.clone().lerp(p.to, k);
  if (p.bounces) { const b = Math.abs(Math.sin(k * Math.PI * p.bounces)) * p.peak * (1 - k); pos.y = 0.08 + b; }
  else pos.y = p.from.y + (p.to.y - p.from.y) * k + Math.sin(k * Math.PI) * p.peak;
  return pos;
}

// ---------- input ----------
function shoot(dir) {
  if (!ball || !iBat() || ball.shot || snap.ph !== 'ball') return;
  const now = performance.now(), t = (now - ball.rel) / 1000;
  if (t < -0.15) return;               // too early: ball not released yet
  ball.shot = { t, dir, mode: shotMode };
  swingAt = now; swingDir = dir; sfx.whoosh();
  net.send({ t: 'shot', tt: Math.round(t * 1000) / 1000, dir, mode: shotMode }); tutDone('bat'); tutShow(null);
}
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  const sk = { Digit1: 'defend', Digit2: 'normal', Digit3: 'loft', Digit4: 'power' }[e.code]; if (sk) setShot(sk);
  if (e.code === 'KeyR' || (e.code === 'Space' && iRunner())) runNow();
  if (e.code === 'KeyM') muteBtn();
  if (phase === 'ball') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') shoot(1);
    if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') shoot(0);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') shoot(-1);
  }
  if (phase === 'aim' && iBowl() && (e.code === 'Enter' || e.code === 'Space')) bowlNow();
});
function setShot(m) { shotMode = m; document.querySelectorAll('[data-shot]').forEach((b) => b.classList.toggle('on', b.dataset.shot === m)); }
document.querySelectorAll('[data-shot]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); unlockAudio(); setShot(b.dataset.shot); sfx.click(); }));
function runNow() {
  if (!snap || runSent || !iRunner() || snap.ph !== 'result' || !snap.runOpen) return;
  runSent = true; unlockAudio(); net.send({ t: 'run' }); $('runBtn').classList.add('sent');
}
$('runBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); runNow(); });
for (const [id, dir] of [['hitL', 1], ['hitS', 0], ['hitR', -1]]) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); unlockAudio(); shoot(dir); });
}


// bowling panel
const pad = $('aimPad');
function padSet(e) {
  const r = pad.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
  aim.line = +((0.5 - x) * 2.2).toFixed(2);   // screen-left = +x in the 3D view
  aim.length = +(1 - y).toFixed(2);            // top of pad = far from batter = short ball
  drawPad();
}
pad.addEventListener('pointerdown', (e) => { e.preventDefault(); padSet(e); pad.setPointerCapture(e.pointerId); });
pad.addEventListener('pointermove', (e) => { if (e.buttons) padSet(e); });
function drawPad() {
  const dot = $('aimDot');
  dot.style.left = (50 - aim.line / 2.2 * 100) + '%'; dot.style.top = ((1 - aim.length) * 100) + '%';
  const f = flight(aim);
  W.marker.position.set(f.xEnd * 0.9, 0.02, f.bounceZ);
  const lbl = aim.length < 0.2 ? 'Yorker' : aim.length < 0.45 ? 'Full' : aim.length < 0.7 ? 'Good length' : 'Short';
  const ln = Math.abs(aim.line) > 0.88 ? 'Wide!' : Math.abs(aim.line) < 0.28 ? 'At the stumps' : 'Outside the stumps';
  $('aimInfo').textContent = `${lbl} · ${ln}`;
}
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => { aim.speed = +b.dataset.speed; selBtns('speed', aim.speed); sfx.click(); }));
document.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => { setType(b.dataset.type); sfx.click(); }));
function setType(t) {
  aim.type = t; document.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('on', b.dataset.type === t));
  const sp = document.querySelectorAll('[data-speed]'), sw = document.querySelectorAll('[data-swing]');
  const spin = t === 'spin';
  [['Slow', 'Medium', 'Fast'], ['Flighted', 'Quick', '']][spin ? 1 : 0].forEach((l, i) => { sp[i].textContent = l; sp[i].classList.toggle('hidden', !l); });
  [['◀ Swing', 'Straight', 'Swing ▶'], ['◀ Off-spin', 'Straight', 'Leg-spin ▶']][spin ? 1 : 0].forEach((l, i) => (sw[i].textContent = l));
  if (spin && aim.speed > 1) aim.speed = 1;
  selBtns('speed', aim.speed); drawPad();
}
document.querySelectorAll('[data-swing]').forEach((b) => b.addEventListener('click', () => { aim.swing = +b.dataset.swing; selBtns('swing', aim.swing); sfx.click(); }));
function selBtns(k, v) { document.querySelectorAll(`[data-${k}]`).forEach((b) => b.classList.toggle('on', +b.dataset[k] === v)); }
$('bowlBtn').addEventListener('click', bowlNow);
function bowlNow() {
  if (aimSent || !iBowl() || snap.ph !== 'aim') return;
  aimSent = true; unlockAudio(); sfx.click();
  net.send({ t: 'bowl', ...aim }); tutDone('bowl'); tutShow(null);
}

// ---------- HUD ----------
function setPhase(p) {
  phase = p; document.body.dataset.phase = p;
  document.body.classList.toggle('bowling', p === 'aim' && iBowl());
  document.body.classList.toggle('batting', (p === 'ball' || p === 'aim') && iBat());
  W.marker.visible = p === 'aim' && iBowl();
  if (p === 'aim' && iBowl()) { aimSent = false; setType(aim.type); selBtns('swing', aim.swing); }
  if (p !== 'end') $('endScreen').classList.add('hidden');
  $('waiting').classList.toggle('hidden', p !== 'wait');
}
const chip = (k) => ({ six: '6', four: '4', three: '3', two: '2', one: '1', dot: '•', block: '•', wide: 'Wd', bowled: 'W', window: 'W', roof: 'W', caught: 'W', dog: 'W', runout: 'RO' }[k] || '');
function updateHud(s) {
  if (!s.ps.length || s.batTeam === undefined) return;
  const b = s.sc[s.batTeam], balls = s.overs * 6;
  $('batName').textContent = teamLabel(s.batTeam);
  $('batScore').textContent = `${b[0]}/${b[1]}`;
  $('ballsLeft').textContent = `Ov ${overStr(b[2])}/${s.overs}`;
  const bat2 = s.nonStriker !== null ? ` · 🏏 ${nameOf(s.striker)}` : '';
  $('target').textContent = (s.target ? `Need ${Math.max(0, s.target - b[0])} off ${balls - b[2]}` : `1st innings`) + bat2 + ` · 🎯 ${nameOf(s.bowler)}`;
  $('chips').innerHTML = b[3].map((k) => { const c = chip(k); return `<span class="c ${c === 'W' || c === 'RO' ? 'w' : c === '6' || c === '4' ? 'b' : ''}">${c}</span>`; }).join('');
  const mi = myIdx();
  $('role').textContent = mi < 0 ? '' : iBat() ? (s.striker === mi ? 'You are batting 🏏' : `You bat for ${nameOf(s.striker)} 🏏`) : iBowl() && s.bowler !== mi ? `You bowl for ${nameOf(s.bowler)} 🎯` : iRunner() ? 'You are the runner 🏃' : iBowl() ? 'You are bowling 🎯' : mi % 2 === s.batTeam ? 'Your partner is batting' : 'Fielding 🧤';
  $('aimTimer').textContent = Math.max(0, Math.ceil(12 - s.t));
  const typ = s.d ? (s.d.type === 'spin' ? 'spin 🌀' : 'pace ⚡') : '';
  $('status').textContent = s.ph === 'aim' && iBowl() && s.bowler !== mi ? `Bowling for ${nameOf(s.bowler)}` : s.ph === 'aim' && !iBowl() ? `${nameOf(s.bowler)} is choosing a delivery…` : s.ph === 'ball' && !iBat() ? `${nameOf(s.striker)} is facing ${typ}` : s.ph === 'ball' && iBat() ? `Incoming ${typ}` : s.ph === 'result' && s.runOpen && !iRunner() ? `${nameOf(s.nonStriker)} — extra run?` : '';
  // first-time hints
  if (s.ph === 'ball' && iBat() && !tut.bat) tutShow('bat', 'Watch the glowing ball… TAP ▲ when it reaches your bat!');
  else if (s.ph === 'aim' && iBowl() && !tut.bowl) tutShow('bowl', 'Your turn to bowl! Tap the pad to aim, then press BOWL');
  else tutShow(null);
  if (s.ph === 'result' && iBat()) tutDone('bat');
  // the runner's button: tap inside the green part
  const showRun = s.ph === 'result' && s.runOpen && iRunner();
  $('runBtn').classList.toggle('show', showRun);
  if (showRun) { const k = Math.min(1, s.t / 1.6); $('runBar').style.width = (100 - k * 100) + '%'; $('runBtn').classList.toggle('late', s.t > 0.8); }
  else $('runBtn').classList.remove('sent', 'late');
  if (s.ph === 'wait') {
    const n = s.ps.filter(Boolean).length; $('waitCount').textContent = `${n}/${s.ps.length} players`;
    const lobby = s.mode === '2v2' && net && net.online && net.code;
    $('teams').classList.toggle('hidden', !lobby);
    if (lobby) { const html = [0, 1].map((t) => `<div class="tm t${t}"><b>${TEAM_DOT[t]} Team ${t ? 'B' : 'A'}</b>${[t, t + 2].map((i) => `<span class="${s.ps[i] && s.ps[i][0] === myId ? 'me' : ''}">${s.ps[i] ? esc(nameOf(i)) : '<i>empty — computer</i>'}</span>`).join('')}</div>`).join('') + `<button id="teamBtn">🔄 Switch team</button>`; if (html !== lastTeams) { lastTeams = html; $('teams').innerHTML = html; } }
    $('startNow').classList.toggle('hidden', !(net && net.online && net.code));
  }
  if (s.ph === 'end') $('endNext').textContent = `New match in ${Math.max(0, Math.ceil(25 - s.t))}s` + (s.rm.length ? ` · ${s.rm.length}/${s.ps.length} ready` : '');
}
let bannerT = null;
function banner(a, b) { const el = $('banner'); el.innerHTML = `<div class="b1">${a}</div><div class="b2">${b}</div>`; el.classList.add('show'); clearTimeout(bannerT); bannerT = setTimeout(() => el.classList.remove('show'), 2800); }
let popT = null;
function popup(a, b, cls) { const el = $('popup'); el.className = 'popup show ' + cls; el.innerHTML = `<div class="p1">${a}</div><div class="p2">${b}</div>`; clearTimeout(popT); popT = setTimeout(() => el.classList.remove('show'), 2300); }
function timingNote(r) {
  const el = $('timing'), early = r.e !== null && r.e < 0;
  const t = r.quality === 'perfect' ? 'Ekdum perfect! 🔥' : r.quality === 'good' ? (early ? 'Thoda jaldi 😅' : 'Thoda late 😬')
    : r.quality === 'edge' ? (early ? 'Bahut jaldi! 🐇' : 'Late ho gaye! 🐢') : 'Hawa mein bat! 🙈';
  el.textContent = t; el.className = 'timing show ' + r.quality; setTimeout(() => el.classList.remove('show'), 1800);
}
// timing meter: early ... PERFECT ... late, the marker slides across as the ball arrives
const M_EARLY = 0.6, M_LATE = 0.45;
function meterUpdate(e, w, live) {
  const m = $('meter'); m.classList.add('show'); m.classList.toggle('frozen', !live);
  const span = M_EARLY + M_LATE, pos = (x) => ((x + M_EARLY) / span) * 100;
  const z = $('mZones');
  z.style.setProperty('--e1', pos(-w.edge) + '%'); z.style.setProperty('--g1', pos(-w.good) + '%'); z.style.setProperty('--p1', pos(-w.perfect) + '%');
  z.style.setProperty('--p2', pos(w.perfect) + '%'); z.style.setProperty('--g2', pos(w.good) + '%'); z.style.setProperty('--e2', pos(w.edge) + '%');
  $('mMark').style.left = Math.max(0, Math.min(100, pos(e))) + '%';
}
function meterHide() { $('meter').classList.remove('show'); }
// floating emoji reactions
function floatEmoji(k, i) {
  const mine = i === myIdx(), el = document.createElement('div');
  el.className = 'emo ' + (mine ? 'me' : 'them');
  el.innerHTML = `<b>${k}</b><span>${esc(mine ? 'You' : nameOf(i))}</span>`;
  el.style.left = (mine ? 8 + Math.random() * 10 : 74 + Math.random() * 10) + '%';
  $('emoLayer').appendChild(el); setTimeout(() => el.remove(), 2600);
}
$('emoBar').innerHTML = EMOJIS.map((k) => `<button data-emo="${k}">${k}</button>`).join('');
$('emoBar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-emo]'); if (!b || !net) return;
  if (b.disabled) return; b.disabled = true; setTimeout(() => (b.disabled = false), 1000);
  net.send({ t: 'emo', k: b.dataset.emo });
});
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2600); }
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function showEnd(s, won, tie) {
  const team = s.mode === '2v2';
  $('endTitle').textContent = tie ? "IT'S A TIE!" : won ? (team ? 'YOUR TEAM WINS!' : 'YOU WIN!') : `${team ? TEAM_DOT[s.win] + ' TEAM' : nameOf(s.win)} WINS`;
  $('endTitle').className = tie ? '' : won ? 'win' : 'lose';
  const first = s.inn === 2 ? 1 - s.batTeam : s.batTeam;
  $('endRows').innerHTML = [first, 1 - first].map((t) => `<div class="er ${t === myTeam() ? 'me' : ''}"><span>${esc(teamLabel(t))}</span><b>${s.sc[t][0]}/${s.sc[t][1]}</b><em>${overStr(s.sc[t][2])} ov</em></div>`).join('');
  $('endScreen').classList.remove('hidden'); $('rematchBtn').disabled = false; $('rematchBtn').textContent = 'Rematch';
}
$('rematchBtn').addEventListener('click', () => { net && net.send({ t: 'rematch' }); $('rematchBtn').disabled = true; $('rematchBtn').textContent = 'Waiting…'; sfx.click(); });

// ---------- animation ----------
const tmp = new THREE.Vector3();
let lastT = performance.now();
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), dt = Math.min(0.05, (now - lastT) / 1000); lastT = now; const ts = now / 1000;
  animateIdle(ts);
  if (phase === 'menu' || !snap) { menuCam(ts); renderer.render(scene, camera); return; }
  if (replay && snap.ph === 'aim') endReplay();
  if (replay && now >= replay.t0) { runReplay(now, dt, ts); renderer.render(scene, camera); return; }

  let ballVisible = false, camTarget = lookBase;
  W.bowler.position.set(0.5, 0, PITCH + 4.5); W.bowler.userData.armR.rotation.x = 0;
  const spinner = ball && ball.d.type === 'spin', RUN_FROM = spinner ? 2.2 : 4.5, RUN_LEN = spinner ? 1.8 : 4.1;
  if (!ball || snap.ph === 'aim') W.bowler.position.z = PITCH + (snap.ph === 'aim' && aim.type === 'spin' && iBowl() ? 2.2 : 4.5);
  if (ball && (snap.ph === 'ball' || snap.ph === 'result')) {
    const t = (now - ball.rel) / 1000;
    // bowler run-up and delivery stride
    const ru = Math.max(0, Math.min(1, (t + RUNUP) / RUNUP));
    W.bowler.position.set(0.5 - 0.1 * ru, Math.abs(Math.sin(ru * (spinner ? 10 : 18))) * 0.06 * (1 - ru), PITCH + RUN_FROM - RUN_LEN * ru);
    W.bowler.userData.armR.rotation.x = t > -0.25 ? -Math.min(Math.PI * 1.6, (t + 0.25) * 12) : 0;
    legSwing(W.bowler, ru * 18, ru < 1 ? 0.7 : 0);

    if (t < 0) { // ball in the bowler's hand
      W.bowler.userData.armR.getWorldPosition(tmp); W.ball.position.set(tmp.x, tmp.y - 0.35, tmp.z); ballVisible = true;
    } else if (ball.result && ball.path) {
      const s = (now - ball.hitAt) / 1000 / ball.path.dur;
      W.ball.position.copy(pathPos(ball.path, s)); ballVisible = s < 1.35;
      if (ball.path.glass && s >= 1 && !glassBroken) breakGlass();
      if (ball.path.dog && dogJumpAt < 0) { dogJumpAt = now; sfx.dog(); }
      if (ball.path.fun) { ballVisible = s < 1.05; if (s >= 1 && !ball.angered) { ball.angered = true; getAngry(ball.path.fun, now); } if (s < 2.6) camTarget = ball.path.to; }
      else if (['six', 'window', 'caught', 'roof'].includes(ball.result.kind)) camTarget = W.ball.position;
    } else {
      // incoming delivery; keeps travelling past the batter if missed
      const p = ballPos(ball.d, Math.min(t, ball.f.T + 0.55), ball.f);
      W.ball.position.set(p.x, p.y, p.z); ballVisible = true;
      if (!ball.bounced && t >= ball.f.t1) { ball.bounced = true; sfx.bounce(); W.fx.emit(new THREE.Vector3(p.x, 0.05, p.z), { n: 8, speed: 1.2, up: 0.6, life: 0.6, size: 0.14, grow: 0.5 }); }
      if (ball.result && ball.result.kind === 'bowled' && p.z <= -0.4 && stumpsHitAt < 0) { stumpsHitAt = now; sfx.stumps(); W.fx.emit(new THREE.Vector3(0, 0.6, -0.55), { n: 14, color: 0xe8c98f, speed: 3, up: 1.2, life: 0.9, gravity: -9, size: 0.06, grow: 0 }); }
      if (ball.result && (ball.result.kind === 'dot' || ball.result.kind === 'wide') && p.z < -1.2 && dogJumpAt < 0) dogJumpAt = now;
    }
    // timing ring for the batter
    if (iBat() && !ball.shot && snap.ph === 'ball' && t > -0.6 && t < ball.f.T + 0.25) {
      const k = Math.max(0, (ball.f.T - t) / (ball.f.T + 0.6));
      const ring = $('ring'); ring.style.transform = `translate(-50%,-50%) scale(${1 + k * 2.2})`;
      const w = windows(ball.d, 0, shotMode), e = Math.abs(t - ball.f.T);
      ring.className = 'ring show' + (e < w.perfect ? ' perfect' : e < w.good ? ' good' : ''); $('now').classList.toggle('show', e < w.good);
      meterUpdate(t - ball.f.T, w, true);
    } else { $('ring').className = 'ring'; $('now').classList.remove('show'); if (!(iBat() && ball.shot && (snap.ph === 'ball' || snap.ph === 'result'))) meterHide(); else meterUpdate(ball.shot.t - ball.f.T, windows(ball.d, ball.shot.dir, ball.shot.mode), false); }
  } else { $('ring').className = 'ring'; $('now').classList.remove('show'); meterHide(); }
  W.ball.visible = ballVisible; W.shadow.visible = ballVisible;
  // trail
  const tp = W.trail.geometry.attributes.position.array;
  if (ballVisible) { tp.copyWithin(3, 0, tp.length - 3); tp[0] = W.ball.position.x; tp[1] = W.ball.position.y; tp[2] = W.ball.position.z; }
  else for (let i = 0; i < tp.length; i += 3) { tp[i] = W.ball.position.x; tp[i + 1] = -5; tp[i + 2] = W.ball.position.z; }
  W.trail.geometry.attributes.position.needsUpdate = true; W.trail.visible = ballVisible;
  // pitch spot appears once the ball is released and fades after the bounce
  if (ball && snap.ph === 'ball') {
    const t = (now - ball.rel) / 1000;
    W.pitchMark.position.set(ball.f.xRel + (ball.f.xEnd - ball.f.xRel) * 0.35, 0.018, ball.f.bounceZ);
    W.pitchMark.material.opacity = t < 0 ? 0 : t < ball.f.t1 ? 0.55 : Math.max(0, 0.55 - (t - ball.f.t1) * 1.5);
  } else W.pitchMark.material.opacity = 0;
  W.shadow.position.set(W.ball.position.x, 0.015, W.ball.position.z); W.shadow.scale.setScalar(Math.max(0.3, 1 - W.ball.position.y * 0.08));

  animateBatter(now); animateStumps(now); animateDog(now, ts); animateShards(dt); W.fx.update(dt); animateRun(now); animateFuns(now, ts);
  // camera: follow big hits a little
  const lt = camTarget === lookBase ? lookBase : tmp.copy(camTarget).lerp(lookBase, 0.35);
  look.lerp(lt, Math.min(1, dt * (camTarget === lookBase ? 2 : 3)));
  camera.position.copy(camBase); camera.lookAt(look);
  renderer.render(scene, camera);
}
function legSwing(k, ph, amt) { const l = k.userData.legs; l[0].rotation.x = Math.sin(ph) * amt; l[1].rotation.x = -Math.sin(ph) * amt; }
function animateBatter(now) {
  const bat = W.batter.userData.bat; if (!bat) return;
  const s = swingAt < 0 ? -1 : (now - swingAt) / 1000;
  if (s < 0 || s > 0.9) { bat.rotation.set(0.25, 0, 0.15); W.batter.rotation.y = Math.PI / 2; return; }
  const k = Math.min(1, s / 0.28), back = s < 0.08 ? s / 0.08 : 1;
  const md = ball && ball.shot ? ball.shot.mode : shotMode, big = md === 'power' ? 1.35 : md === 'loft' ? 1.15 : md === 'defend' ? 0.35 : 1;
  bat.rotation.set(0.25 - 0.7 * k * big, swingDir * 0.6 * k * Math.min(1, big), 0.15 - 2.6 * k * big + 0.4 * (1 - back));
  W.batter.rotation.y = Math.PI / 2 - swingDir * 0.35 * k;
}
function animateStumps(now) {
  const s = stumpsHitAt < 0 ? -1 : (now - stumpsHitAt) / 1000;
  W.sticks.forEach((st, i) => { st.rotation.x = s < 0 ? 0 : -Math.min(1.3, s * 6) * (0.6 + i * 0.25); st.rotation.z = s < 0 ? 0 : (i - 1) * Math.min(0.7, s * 4); });
  W.bails.forEach((b, i) => { if (s < 0) { b.position.set(i ? 0.055 : -0.055, 0.735, 0); b.rotation.set(0, 0, 0); } else { b.position.set((i ? 1 : -1) * (0.055 + s * 0.8), 0.735 + s * 2.2 - s * s * 5, -s * 1.5); b.rotation.set(s * 9, s * 7, 0); } });
}
function animateDog(now, ts) {
  const d = W.dog, u = d.userData; u.tail.rotation.x = Math.sin(ts * 10) * 0.5;
  const s = dogJumpAt < 0 ? -1 : (now - dogJumpAt) / 1000;
  d.position.y = s >= 0 && s < 0.6 ? Math.sin(s / 0.6 * Math.PI) * 0.55 : 0;
}
function animateIdle(ts) {
  W.kids.forEach((k, i) => { k.userData.head.position.y = 0.86 + Math.sin(ts * 2 + i) * 0.01; k.rotation.z = Math.sin(ts * 1.3 + i) * 0.02; });
}
// batters running between the wickets (2v2)
function animateRun(now) {
  const bz = 0.35, rz = PITCH + 0.4;
  if (!runAnim || !W.runner.visible) { if (!runAnim) { W.batter.position.z = bz; W.runner.position.z = rz; W.runner.position.x = -0.9; } return; }
  const leg = 0.75, tt = ((runAnim.stopAt || now) - runAnim.start) / 1000;
  if (tt < 0) return;
  const done = Math.min(runAnim.n, tt / leg), i = Math.floor(done), f = done - i, there = (x) => (x % 2 ? 1 : 0);
  const k = i >= runAnim.n ? there(runAnim.n) : there(i) + (there(i + 1) - there(i)) * f;
  W.batter.position.z = bz + (rz - 0.9 - bz) * k; W.runner.position.z = rz - (rz - 0.9 - bz) * k;
  W.runner.position.x = -0.9; W.runner.rotation.y = Math.PI;
  const moving = i < runAnim.n && !runAnim.stopAt; legSwing(W.runner, tt * 22, moving ? 0.8 : 0); legSwing(W.batter, tt * 22, moving ? 0.8 : 0);
  if (tt > runAnim.n * leg + 1.2 && snap.ph !== 'result') runAnim = null;
}
// the funny six: someone gets angry
function getAngry(fun, now, silent) {
  const f = W.funs[fun]; if (!f) return;
  angry = { fun, at: now }; f.userData.angerAt = now;
  if (fun === 'car') { sfx.bounce(); sfx.horn(); sfx.alarm(); } else if (fun === 'chai') sfx.cup(); else sfx.whoosh();
  const el = $('yell'); el.textContent = FUNS[fun].yell; el.classList.add('show');
  if (!silent) setTimeout(() => yell(fun, FUNS[fun].yell), 250);
  setTimeout(() => el.classList.remove('show'), 2800);
}
function calmFuns() {
  angry = null; $('yell').classList.remove('show');
  for (const f of Object.values(W.funs)) {
    const u = f.userData; u.angerAt = -1;
    if (u.kind === 'aunty') { u.armR.rotation.z = 2.6; u.clothes.forEach((c, i) => { c.position.set(1.35 + i * 0.6, 1.62, 0); c.rotation.set(0, 0, 0); }); }
    if (u.kind === 'car') { u.body.position.x = 0; u.lightM.emissiveIntensity = 0.2; u.owner.userData.armR.rotation.set(0, 0, 0); }
    if (u.kind === 'chai') { u.man.position.y = 0.2; u.man.userData.armR.rotation.set(0, 0, 0); u.cup.rotation.z = 0; }
  }
}
const yv = new THREE.Vector3();
function animateFuns(now, ts) {
  for (const f of Object.values(W.funs)) {
    if (!f.visible) continue;
    const u = f.userData, s = u.angerAt < 0 ? -1 : (now - u.angerAt) / 1000;
    if (u.kind === 'aunty') {
      if (s < 0) u.armR.rotation.z = 2.6 + Math.sin(ts * 2) * 0.1;
      else { u.armR.rotation.z = 2.4 + Math.sin(s * 16) * 0.7; const c = u.clothes[1]; c.position.y = Math.max(0.05, 1.62 - s * s * 4); c.rotation.x = Math.min(1.5, s * 3); }
    } else if (u.kind === 'car') {
      if (s >= 0) { u.body.position.x = s < 0.6 ? Math.sin(s * 70) * 0.04 : 0; u.lightM.emissiveIntensity = Math.sin(s * 18) > 0 ? 2 : 0.1; u.owner.userData.armR.rotation.x = -2.6 + Math.sin(s * 14) * 0.5; }
    } else if (u.kind === 'chai') {
      if (s >= 0) { u.man.position.y = 0.2 + Math.max(0, Math.sin(Math.min(1, s * 2.5) * Math.PI)) * 0.3; u.man.userData.armR.rotation.x = -2.6 + Math.sin(s * 14) * 0.5; u.cup.rotation.z = Math.min(1.5, s * 6); }
    }
  }
  // speech bubble follows the angry person
  if (angry) {
    const f = W.funs[angry.fun]; f.updateMatrixWorld(true); yv.copy(f.userData.head); f.localToWorld(yv); yv.project(camera);
    const el = $('yell'); el.style.left = Math.max(12, Math.min(88, (yv.x * 0.5 + 0.5) * 100)) + '%'; el.style.top = Math.max(18, Math.min(70, (-yv.y * 0.5 + 0.5) * 100)) + '%';
  }
}
// ---------- TV replay + reaction scene ----------
const REPLAY_SPEED = 0.55;
function scheduleReplay(b, now) {
  const tc = b.shot ? Math.min(b.shot.t, b.f.T + 0.1) : b.f.T;
  const r = b.result, react = r.fun || (r.kind === 'window' ? 'window' : r.kind === 'roof' ? 'roof' : null);
  replay = { t0: now + b.path.dur * 1000 + 550, b: { ...b }, tc, from: tc - 0.45, until: react ? 1.0 : 0.8, react, stage: 'wait', broke: false };
}
function endReplay() {
  replay = null; document.body.classList.remove('replay'); $('tvSub').textContent = ''; const v = $('clip'); v.pause(); v.classList.remove('show');
  W.sharma.visible = false; W.neighbour.visible = false;
}
function runReplay(now, dt, ts) {
  const R = replay, b = R.b, p = b.path;
  if (R.stage === 'wait') { R.stage = 'play'; R.start = now; document.body.classList.add('replay'); $('tvTag').textContent = '⏪ REPLAY'; calmFuns(); W.glass.visible = true; glassBroken = false; W.shards.forEach((x) => (x.visible = false)); }
  if (R.stage === 'play') {
    const t = R.from + ((now - R.start) / 1000) * REPLAY_SPEED;   // ball time since release, slowed down
    let pos;
    if (t < R.tc) { const q = ballPos(b.d, Math.max(0, t), b.f); pos = new THREE.Vector3(q.x, q.y, q.z); }
    else {
      const sP = (t - R.tc) / p.dur; pos = pathPos(p, Math.min(sP, 1));
      if (p.glass && sP >= 1 && !glassBroken) breakGlass();
      if (p.fun && sP >= 1 && !R.angered) { R.angered = true; getAngry(p.fun, now, true); }   // voice plays live and in the close-up, not here
      if (sP >= R.until) { if (R.react) { startReact(now); animateFuns(now, ts); return; } return endReplay(); }
    }
    swingAt = now - (t - (R.tc - 0.12)) * 1000 / REPLAY_SPEED * REPLAY_SPEED; swingDir = b.shot ? b.shot.dir : 0;
    W.ball.position.copy(pos); W.ball.visible = true; W.shadow.visible = true; W.trail.visible = false;
    W.shadow.position.set(pos.x, 0.015, pos.z);
    // camera: low side-on near the bat, then chases the ball
    const near = t < R.tc + 0.25;
    const camP = near ? tmp.set(-3.2, 1.3, 1.6) : tmp.set(-1.6 + pos.x * 0.25, 2.0 + pos.y * 0.3, -4.5 + pos.z * 0.4);
    camera.position.lerp(camP, near ? 1 : Math.min(1, dt * 4)); camera.lookAt(near ? new THREE.Vector3(0, 0.8, 1.2) : new THREE.Vector3(pos.x, pos.y * 0.6, pos.z));
  }
  if (R.stage === 'react') {
    const k = (now - R.reactAt) / 1000; W.ball.visible = false; W.shadow.visible = false;
    if (R.who) {   // window / roof uncle pops up and shouts
      const u = R.who; u.visible = true; const base = R.baseY;
      u.position.y = base + Math.min(1, k * 4) * 0.55 + Math.sin(k * 20) * 0.02 * (k > 0.3 ? 1 : 0);
      u.userData.armR.rotation.x = -2.5 + Math.sin(k * 14) * 0.6;
    }
    if (k > 3.3) return endReplay();
  }
  animateDog(now, ts); animateShards(dt); W.fx.update(dt); animateFuns(now, ts); animateBatter(now);
}
const REACT_LINES = { window: 'Kaun hai? Phir se khidki tod di! Ball wapas nahi milegi! 😠', roof: 'Phir se meri chhat pe? Ball gayi ab toh! 😤' };
function startReact(now) {
  const R = replay; R.stage = 'react'; R.reactAt = now; $('tvTag').textContent = '📺 LIVE';
  let target, from;
  if (R.react === 'window' || R.react === 'roof') {
    const u = R.react === 'window' ? W.sharma : W.neighbour; R.who = u; R.baseY = R.baseY ?? u.position.y; u.position.y = R.baseY;
    u.visible = true; u.updateMatrixWorld(true); target = u.localToWorld(u.userData.headPos.clone()); target.y += 0.35;
    from = target.clone().add(new THREE.Vector3(0.6, -0.2, -3.2));
    const line = REACT_LINES[R.react]; $('tvSub').textContent = line; sfx.dog(); setTimeout(() => yell(R.react, line), 300);
    angry = null;
  } else {
    const f = W.funs[R.react]; f.updateMatrixWorld(true); target = f.localToWorld(f.userData.head.clone()); target.y -= 0.35;
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(f.quaternion); from = target.clone().addScaledVector(fwd, 2.6).add(new THREE.Vector3(0, 0.3, 0));
    $('tvSub').textContent = FUNS[R.react].yell; $('yell').classList.remove('show'); angry = null;
    f.userData.angerAt = now; setTimeout(() => yell(R.react, FUNS[R.react].yell), 200);
  }
  camera.position.copy(from); camera.lookAt(target);
  if (CLIPS[R.react]) { const v = $('clip'); v.src = CLIPS[R.react]; v.currentTime = 0; v.muted = false; v.classList.add('show'); v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }
}
$('tvSkip').addEventListener('pointerdown', (e) => { e.preventDefault(); endReplay(); });
async function findClips() {
  for (const k of ['aunty', 'car', 'chai', 'window', 'roof']) {
    try { const r = await fetch(`clips/${k}.mp4`, { method: 'HEAD' }); if (r.ok && /video/.test(r.headers.get('content-type') || '')) CLIPS[k] = `clips/${k}.mp4`; } catch (e) { /* no clip */ }
  }
}

const shardV = [];
function breakGlass() {
  glassBroken = true; W.glass.visible = false; sfx.glass(); W.fx.emit(WINDOW_POS.clone(), { n: 18, color: 0xdff4ff, speed: 2.5, up: 0.5, life: 0.9, gravity: -8, size: 0.07, grow: 0, additive: true });
  W.shards.forEach((s, i) => { s.visible = true; s.position.copy(WINDOW_POS).add(new THREE.Vector3((Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 1.2, -0.2)); shardV[i] = new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2, -1 - Math.random() * 3); s.rotation.set(Math.random() * 3, Math.random() * 3, 0); });
}
function animateShards(dt) {
  if (!glassBroken) return;
  W.shards.forEach((s, i) => { if (!s.visible) return; const v = shardV[i]; v.y -= 9.8 * dt; s.position.addScaledVector(v, dt); s.rotation.x += dt * 5; if (s.position.y < 0.02) { s.position.y = 0.02; v.set(0, 0, 0); } });
}
let menuA = 0;
function menuCam(ts) {
  menuA += 0.0015;
  camera.position.set(Math.sin(menuA) * 5, 3.2 + Math.sin(ts * 0.3) * 0.3, -4 + Math.cos(menuA) * 1.5);
  camera.lookAt(0, 1.2, 9);
}

// ---------- menu ----------
const NAME_KEY = 'gully_name';
function playerName() { return ($('nameIn').value || '').trim().slice(0, 14) || 'Player' + ((Math.random() * 900 + 100) | 0); }
async function play(mode, code) {
  unlockAudio(); sfx.click(); try { localStorage.setItem(NAME_KEY, playerName()); localStorage.setItem('gully_opts', JSON.stringify(opts)); } catch (e) { /* */ }
  $('menu').classList.add('hidden'); setPhase('wait');
  if (mode !== 'bot' && serverUrl()) {
    $('waitText').textContent = mode === 'quick' ? 'Finding players…' : mode === 'create' ? 'Creating your room…' : 'Joining room…';
    const slow = setTimeout(() => { $('waitText').textContent = mode === 'quick' ? 'Still looking… starting a match with the computer in a moment' : 'Waking up the server… (first room can take up to a minute)'; }, 3000);
    // a quick match never leaves the player waiting: after 6 s without the server, play the computer
    try { attach(await WsNet.connect(playerName(), mode, code, mode === 'quick' ? 6000 : 60000, opts)); clearTimeout(slow);
      $('waitText').textContent = mode === 'quick' ? `Finding players… (computer players fill in if nobody joins)` : opts.mode === '2v2' && mode === 'create' ? 'Share the code with 1–3 friends!' : 'Waiting for your friend — share the code!';
      return; }
    catch (e) { clearTimeout(slow); toast(mode === 'quick' ? 'Nobody online right now — you\'re playing the computer 🤖' : 'Could not reach the room — playing the computer'); }
  }
  startLocal();
}
function muteBtn() { const m = toggleUserMute(); $('muteBtn').textContent = m ? '🔇' : '🔊'; }
$('muteBtn').onclick = muteBtn;
$('playBtn').onclick = () => play('quick');
$('friendBtn').onclick = () => play('create');
$('botBtn').onclick = () => play('bot');
$('joinBtn').onclick = () => { const c = $('codeIn').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length >= 4) play('join', c); else toast('Enter the 4-letter room code'); };
$('codeIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
$('nameIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') play('bot'); });
$('copyBtn').onclick = async () => { const link = P.inviteLink(net && net.code); try { await navigator.clipboard.writeText(link); toast('Invite link copied — send it to your friend!'); } catch (e) { toast('Room code: ' + (net && net.code)); } };
function toMenu() { endReplay(); tutShow(null); if (net) net.close(); net = null; snap = null; ball = null; runAnim = null; calmFuns(); W.runner.visible = false; P.gameplayStop(); P.leftRoom(); setPhase('menu'); $('menu').classList.remove('hidden'); $('endScreen').classList.add('hidden'); $('waiting').classList.add('hidden'); selMenu(); }
$('startNow').onclick = () => { net && net.send({ t: 'start' }); sfx.click(); };
$('teams').addEventListener('click', (e) => { if (e.target.id === 'teamBtn' && net) { net.send({ t: 'team' }); sfx.click(); } });
$('commBtn').onclick = () => { const l = toggleCommentary(); $('commBtn').classList.toggle('off', l === 'off'); toast(l === 'off' ? 'Commentary off' : 'Commentary on 🎙️'); };
$('commBtn').classList.toggle('off', !commentaryOn());
function selMenu() {
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === opts.mode));
  document.querySelectorAll('[data-overs]').forEach((b) => b.classList.toggle('on', +b.dataset.overs === opts.overs));
  document.querySelectorAll('[data-map]').forEach((b) => b.classList.toggle('on', b.dataset.map === opts.map));
  $('mapDesc').textContent = MAPS[opts.map].desc;
  $('setSum').textContent = `${opts.mode === '2v2' ? '2 vs 2' : '1 vs 1'} · ${opts.overs} over${opts.overs > 1 ? 's' : ''} · ${MAPS[opts.map].name}`;
  if (phase === 'menu') W.setMap(opts.map);
}
document.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { opts.mode = b.dataset.mode; if (opts.mode === '2v2' && opts.overs < 2) opts.overs = 2; selMenu(); sfx.click(); }));
document.querySelectorAll('[data-overs]').forEach((b) => (b.onclick = () => { opts.overs = +b.dataset.overs; selMenu(); sfx.click(); }));
document.querySelectorAll('[data-map]').forEach((b) => (b.onclick = () => { opts.map = b.dataset.map; selMenu(); unlockAudio(); sfx.click(); }));
$('setBtn').onclick = () => { $('settings').classList.toggle('hidden'); unlockAudio(); sfx.click(); };
selMenu();
$('menuBtn').onclick = toMenu; $('endMenuBtn').onclick = toMenu; $('waitCancel').onclick = toMenu;

(async function boot() {
  P.loadingStart();
  await P.initPortal();
  setPortalMute(P.isMutedBySettings()); P.onMuteSetting(setPortalMute);
  let saved = null; try { saved = localStorage.getItem(NAME_KEY); } catch (e) { /* */ }
  $('nameIn').value = saved || (await P.portalUsername()) || '';
  wakeServer(); if (window.GULLY_CLIPS) findClips();   // set window.GULLY_CLIPS = true once clips/*.mp4 exist
  P.loadingStop();
  document.body.classList.add('ready');
  drawPad();
  requestAnimationFrame(frame);
  P.onJoinRoom((code) => { toMenu(); play('join', code); });
  const inv = P.invitedRoom();
  if (inv) play('join', inv); else if (P.instantMultiplayer()) play('create');
})();
window.__gc = { get snap() { return snap; }, get net() { return net; }, get ball() { return ball; }, setShot, setType, runNow, play, shoot, bowlNow, aim, opts, selMenu, W, renderer, camera, get replay() { return replay; } };

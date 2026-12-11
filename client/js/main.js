// Bhoot Pakad — client: rendering, input, HUD, menus.
import * as THREE from '../lib/three.module.js';
import { buildWorld } from './world.js';
import { makeKid, makeGhost, setGhostOpacity, nameSprite } from './actors.js';
import { LocalNet, WsNet, serverUrl, wakeServer } from './net.js';
import * as P from './portal.js';
import { unlockAudio, sfx, heartbeat, setPortalMute, toggleUserMute, isUserMuted } from './audio.js';
import { C } from '../shared/sim.js';
import { collide, lineOfSight, isSolidTile, tileOf, W, H, TILE } from '../shared/map.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isTouch ? 1.25 : 1.75));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04060c);
scene.fog = new THREE.FogExp2(0x04060c, 0.03);
const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 140);

const ambient = new THREE.AmbientLight(0x3d4c86, 0.45); scene.add(ambient);
const moon = new THREE.DirectionalLight(0x8597d6, 0.22); moon.position.set(-20, 40, 12); scene.add(moon);
const world = buildWorld(scene);

// torch pool: index 0 is always the local player (with shadows), the rest follow other kids
const spots = [];
for (let i = 0; i < 6; i++) {
  const s = new THREE.SpotLight(0xffe2a6, 0, C.TORCH_RANGE + 3, C.TORCH_HALF * 1.05, 0.45, 1.1);
  if (i === 0) { s.castShadow = true; s.shadow.mapSize.set(isTouch ? 512 : 1024, isTouch ? 512 : 1024); s.shadow.camera.near = 0.3; s.shadow.camera.far = 15; s.shadow.bias = -0.0006; }
  scene.add(s); scene.add(s.target); spots.push(s);
}
const selfLight = new THREE.PointLight(0xffd6a0, 0, 5, 1.6); scene.add(selfLight);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- torch beam fans (clipped by walls so you can see where light reaches) ----------
const FAN_N = 22;
function makeFan(color) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((FAN_N + 2) * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array((FAN_N + 2) * 3), 3));
  const idx = []; for (let i = 1; i <= FAN_N; i++) idx.push(0, i + 1, i); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 1 }));
  m.frustumCulled = false; m.renderOrder = 2; m.userData.col = new THREE.Color(color); scene.add(m); return m;
}
function rayLen(x, z, dx, dz, max) {
  for (let d = 0.3; d < max; d += 0.25) if (isSolidTile(tileOf(x + dx * d), tileOf(z + dz * d))) return d;
  return max;
}
function updateFan(m, x, z, ax, az, strength) {
  m.visible = strength > 0.01; if (!m.visible) return;
  const pos = m.geometry.attributes.position.array, col = m.geometry.attributes.color.array, c = m.userData.col;
  const yaw = Math.atan2(ax, az);
  pos[0] = x; pos[1] = 0.06; pos[2] = z; col[0] = c.r * 0.55 * strength; col[1] = c.g * 0.55 * strength; col[2] = c.b * 0.55 * strength;
  for (let i = 0; i <= FAN_N; i++) {
    const a = yaw - C.TORCH_HALF + (2 * C.TORCH_HALF * i) / FAN_N, dx = Math.sin(a), dz = Math.cos(a);
    const L = rayLen(x, z, dx, dz, C.TORCH_RANGE), k = 3 * (i + 1);
    pos[k] = x + dx * L; pos[k + 1] = 0.06; pos[k + 2] = z + dz * L;
    const f = Math.max(0, 1 - L / C.TORCH_RANGE) * 0.25 * strength;
    col[k] = c.r * f; col[k + 1] = c.g * f; col[k + 2] = c.b * f;
  }
  m.geometry.attributes.position.needsUpdate = true; m.geometry.attributes.color.needsUpdate = true;
}

// ---------- state ----------
let net = null, myId = null, snaps = [], cur = null, phase = 'menu';
const ents = new Map();
const me = { x: 0, z: 0, mx: 0, mz: 0, ax: 0, az: 1, init: false };
let lightningAt = -10, roundsEnded = 0, lastTickSec = -1, bannerTimer = null;
const names = new Map();

function ent(id) {
  let e = ents.get(id);
  if (!e) {
    e = { id, kid: makeKid(id), ghost: makeGhost(), fan: makeFan(id === myId ? 0xffe6a8 : 0xffd27a), alpha: 0, role: 'human', walk: 0, x: 0, z: 0, ax: 0, az: 1, rise: 0, tag: null, tagName: '' };
    e.kid.scale.setScalar(1.3); e.ghost.scale.setScalar(1.15); scene.add(e.kid); scene.add(e.ghost); setGhostOpacity(e.ghost, 0);
    ents.set(id, e);
  }
  return e;
}

// ---------- networking glue ----------
function attach(n) {
  net = n; myId = n.myId; snaps = []; me.init = false; roundsEnded = 0;
  n.onSnap(onSnap);
  if (n.online) n.onClose = () => { toast('Connection lost — playing offline with bots'); startLocal(); };
  $('roomBox').classList.toggle('hidden', !n.code);
  if (n.code) { $('roomCode').textContent = n.code; P.showInvite(n.code); } else P.hideInvite();
  setPhase('intro');
}
function startLocal() {
  if (net) net.close();
  attach(new LocalNet(playerName()));
}

function onSnap(s) {
  const at = performance.now();
  snaps.push({ at, s }); if (snaps.length > 40) snaps.shift();
  cur = s;
  for (const p of s.ps) names.set(p[0], p[1]);
  for (const ev of s.ev) handleEvent(ev, s);
  if (s.ph !== phase && phase !== 'menu') setPhase(s.ph);
}

const nm = (id) => (id === myId ? 'You' : names.get(id) || '?');
function myRole(s = cur) { const p = s && s.ps.find((q) => q[0] === myId); return p && p[2] ? 'ghost' : 'human'; }

function handleEvent(ev, s) {
  switch (ev.e) {
    case 'round':
      showBanner(ev.ghosts.includes(myId) ? ['You are the BHOOT', 'Catch every kid before they light 5 diyas'] : ['You are a KID', 'Light 5 diyas — shine your torch to stun the bhoot'], ev.ghosts.includes(myId) ? 'ghost' : 'human');
      break;
    case 'go': sfx.go(); P.gameplayStart(); break;
    case 'diya': sfx.diya(); feed(`🪔 ${ev.by.map(nm).join(' + ') || 'Someone'} lit a diya`); break;
    case 'snuff': sfx.snuff(); feed('💨 The bhoot blew out a diya!'); break;
    case 'stun': sfx.stun(); feed(`🔦 ${nm(ev.by)} stunned ${ev.id === myId ? 'YOU' : 'the bhoot'}!`); break;
    case 'tag':
      sfx.tag(); feed(`👻 ${nm(ev.id)} ${ev.id === myId ? 'were' : 'was'} caught!`);
      if (ev.id === myId) showBanner(['You got caught!', 'Now YOU are a bhoot — catch the others'], 'ghost');
      break;
    case 'lightning': lightningAt = performance.now() / 1000; sfx.thunder(); break;
    case 'join': if (ev.id !== myId) feed(`➕ ${ev.name} joined`); break;
    case 'leave': feed(`➖ ${ev.name} left`); break;
    case 'end': {
      const won = (ev.winner === 'humans') === (myRole(s) === 'human');
      won ? (sfx.win(), P.happytime()) : sfx.lose();
      P.gameplayStop();
      roundsEnded++;
      showEnd(ev, s, won);
      if (roundsEnded % 3 === 0) setTimeout(() => P.midgameAd(() => { net && net.setPaused(true); setPortalMute(true); }, () => { net && net.setPaused(false); setPortalMute(P.isMutedBySettings()); }), 1200);
      break;
    }
  }
}

// ---------- HUD ----------
function setPhase(p) {
  phase = p;
  document.body.dataset.phase = p;
  if (p !== 'end') $('endScreen').classList.add('hidden');
}
function showBanner([a, b], cls) {
  const el = $('banner'); el.className = 'banner show ' + cls;
  el.innerHTML = `<div class="b1">${a}</div><div class="b2">${b}</div>`;
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => el.classList.remove('show'), 3200);
}
function feed(msg) {
  const f = $('feed'), d = document.createElement('div'); d.textContent = msg; f.prepend(d);
  while (f.children.length > 4) f.lastChild.remove();
  setTimeout(() => d.classList.add('fade'), 3500); setTimeout(() => d.remove(), 4300);
}
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2600); }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function showEnd(ev, s, won) {
  const why = { diyas: 'All diyas are lit — the haveli is safe!', tagged: 'Every kid was caught…', time: 'Time ran out in the dark…' }[ev.why] || '';
  const rows = s.ps.slice().sort((a, b) => b[11] - a[11]).map((p) =>
    `<tr class="${p[0] === myId ? 'me' : ''}"><td>${p[2] ? '👻' : '🔦'}</td><td>${esc(p[0] === myId ? p[1] + ' (you)' : p[1])}</td><td>${p[11]}</td></tr>`).join('');
  $('endTitle').textContent = ev.winner === 'humans' ? 'KIDS WIN!' : 'BHOOT WINS!';
  $('endTitle').className = ev.winner === 'humans' ? 'kids' : 'ghost';
  $('endWhy').textContent = why + (won ? '  You won this round.' : '');
  $('endTable').innerHTML = rows;
  $('endScreen').classList.remove('hidden');
}
function buildDiyaHud() {
  const d = $('diyaRow'); d.innerHTML = '';
  for (let i = 0; i < world.diyas.length; i++) d.insertAdjacentHTML('beforeend', '<div class="dy"><i></i></div>');
}
buildDiyaHud();

function updateHud(s, now) {
  if (!s) return;
  const t = Math.max(0, Math.ceil(s.t));
  $('timer').textContent = s.ph === 'intro' ? `Starting in ${t}` : s.ph === 'play' ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : 'Next round…';
  $('timer').classList.toggle('low', s.ph === 'play' && t <= 20);
  if (s.ph === 'play' && t <= 10 && t !== lastTickSec) { lastTickSec = t; sfx.tick(); }
  const lit = s.d.filter((v) => v >= 1).length;
  [...$('diyaRow').children].forEach((el, i) => {
    const v = s.d[i]; el.classList.toggle('lit', v >= 1);
    el.firstChild.style.height = (v >= 1 ? 100 : v * 100) + '%';
  });
  const role = myRole(s);
  $('goal').textContent = role === 'human' ? `Light ${C.DIYA_GOAL} diyas  ·  ${lit}/${C.DIYA_GOAL}` : `Stop the kids  ·  ${lit}/${C.DIYA_GOAL} diyas lit`;
  const p = s.ps.find((q) => q[0] === myId);
  const mtr = $('meter');
  if (p && p[2] && p[10] > 0.02) { mtr.classList.add('show'); mtr.firstChild.style.width = p[10] * 100 + '%'; } else mtr.classList.remove('show');
  if (s.ph === 'end') $('endNext').textContent = `Next round in ${Math.max(0, Math.ceil(s.t))}`;
  $('stunned').classList.toggle('show', !!(p && p[7] > 0));
  $('rising').classList.toggle('show', !!(p && p[8] > 0));
}

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', (e) => { if (e.target.tagName === 'INPUT') return; keys.add(e.code); if (e.code === 'KeyM') muteBtn(); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const mouse = { has: false, nx: 0, ny: 0 };
renderer.domElement.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mouse.has = true; mouse.nx = (e.clientX / innerWidth) * 2 - 1; mouse.ny = -(e.clientY / innerHeight) * 2 + 1; } });

const sticks = { L: null, R: null };
function stickEl(side) { return $(side === 'L' ? 'stickL' : 'stickR'); }
function touchStart(e) {
  if (phase === 'menu') return;
  for (const t of e.changedTouches) {
    const side = t.clientX < innerWidth / 2 ? 'L' : 'R';
    if (sticks[side]) continue;
    sticks[side] = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: 0, y: 0 };
    const el = stickEl(side); el.style.left = t.clientX + 'px'; el.style.top = t.clientY + 'px'; el.classList.add('on');
    el.firstChild.style.transform = 'translate(-50%,-50%)';
  }
  e.preventDefault();
}
function touchMove(e) {
  for (const t of e.changedTouches) for (const side of ['L', 'R']) {
    const st = sticks[side]; if (!st || st.id !== t.identifier) continue;
    let dx = t.clientX - st.ox, dy = t.clientY - st.oy; const l = Math.hypot(dx, dy), max = 55;
    if (l > max) { dx *= max / l; dy *= max / l; }
    st.x = dx / max; st.y = dy / max;
    stickEl(side).firstChild.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }
  e.preventDefault();
}
function touchEnd(e) {
  for (const t of e.changedTouches) for (const side of ['L', 'R']) {
    const st = sticks[side]; if (!st || st.id !== t.identifier) continue;
    sticks[side] = null; stickEl(side).classList.remove('on');
  }
}
const tz = $('touchZone');
tz.addEventListener('touchstart', touchStart, { passive: false });
tz.addEventListener('touchmove', touchMove, { passive: false });
tz.addEventListener('touchend', touchEnd); tz.addEventListener('touchcancel', touchEnd);

const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.8), hit = new THREE.Vector3();
function readInput(s) {
  let mx = 0, mz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if (sticks.L) { mx = sticks.L.x; mz = sticks.L.y; if (Math.hypot(mx, mz) < 0.15) mx = mz = 0; }
  const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
  let ax = me.ax, az = me.az;
  if (sticks.R && Math.hypot(sticks.R.x, sticks.R.y) > 0.25) { ax = sticks.R.x; az = sticks.R.y; }
  else if (mouse.has && !isTouch) {
    ray.setFromCamera(new THREE.Vector2(mouse.nx, mouse.ny), camera);
    if (ray.ray.intersectPlane(plane, hit)) { ax = hit.x - me.x; az = hit.z - me.z; }
  } else if (l > 0.1) {
    ax = mx; az = mz;
    // touch aim assist: lock onto a revealed bhoot roughly in front
    if (isTouch && s && myRole(s) === 'human') for (const p of s.ps) {
      if (!p[2]) continue;
      const e = ents.get(p[0]); if (!e || e.alpha < 0.3) continue;
      const dx = e.x - me.x, dz = e.z - me.z, d = Math.hypot(dx, dz);
      if (d < 9 && (dx * mx + dz * mz) / (d * l) > 0.6) { ax = dx; az = dz; break; }
    }
  }
  const al = Math.hypot(ax, az); if (al > 1e-3) { ax /= al; az /= al; }
  return { mx, mz, ax, az };
}

// ---------- per-frame ----------
let lastT = performance.now();
function interp(now) {
  if (snaps.length === 0) return null;
  const delay = net && net.online ? 130 : 55, rt = now - delay;
  let a = snaps[0], b = snaps[snaps.length - 1];
  for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].at <= rt) { a = snaps[i - 1]; b = snaps[i]; break; }
  const k = b.at > a.at ? Math.min(1, Math.max(0, (rt - a.at) / (b.at - a.at))) : 1;
  const map = new Map(); for (const p of a.s.ps) map.set(p[0], p);
  return { k, a: map, b: b.s };
}

const tmp = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const tsec = now / 1000;
  const s = cur;
  if (phase === 'menu' || !s) { menuCam(tsec); renderer.render(scene, camera); return; }

  // --- local prediction for my own kid/ghost ---
  const mine = s.ps.find((p) => p[0] === myId);
  const inp = readInput(s);
  if (mine) {
    if (!me.init) { me.x = mine[3]; me.z = mine[4]; me.init = true; }
    const role = mine[2] ? 'ghost' : 'human';
    const frozen = s.ph !== 'play' || mine[7] > 0 || mine[8] > 0;
    const sp = role === 'ghost' ? C.GHOST_SPEED : C.HUMAN_SPEED, kk = Math.min(1, dt * 12);
    me.mx += ((frozen ? 0 : inp.mx) - me.mx) * kk; me.mz += ((frozen ? 0 : inp.mz) - me.mz) * kk;
    me.x += me.mx * sp * dt; me.z += me.mz * sp * dt; collide(me, C.RADIUS);
    const err = Math.hypot(mine[3] - me.x, mine[4] - me.z);
    const tol = net.online ? 1.3 : 0.35;
    if (err > 4) { me.x = mine[3]; me.z = mine[4]; }
    else if (err > tol) { const c = Math.min(1, dt * 6); me.x += (mine[3] - me.x) * c; me.z += (mine[4] - me.z) * c; }
    me.ax = inp.ax; me.az = inp.az;
    net.sendInput(inp);
  }

  const ip = interp(now);
  const myRoleNow = mine && mine[2] ? 'ghost' : 'human';
  const flash = lightning(tsec);
  let spotI = 1, nearestGhost = 99;
  const seen = new Set();
  for (const pb of ip.b.ps) {
    const id = pb[0]; seen.add(id);
    const e = ent(id), pa = ip.a.get(id) || pb;
    const isMe = id === myId;
    const x = isMe ? me.x : pa[3] + (pb[3] - pa[3]) * ip.k, z = isMe ? me.z : pa[4] + (pb[4] - pa[4]) * ip.k;
    const ax = isMe ? me.ax : pb[5], az = isMe ? me.az : pb[6];
    const moved = Math.hypot(x - e.x, z - e.z);
    e.walk += moved * 3.2; e.x = x; e.z = z; e.ax = ax; e.az = az;
    const role = pb[2] ? 'ghost' : 'human';
    if (role !== e.role) { e.role = role; if (role === 'ghost') e.riseStart = tsec; }
    const yaw = Math.atan2(ax, az);
    if (e.tagName !== pb[1]) { if (e.tag) { scene.remove(e.tag); e.tag.material.map.dispose(); } e.tag = nameSprite(isMe ? pb[1] + ' (you)' : pb[1], isMe ? '#ffd76a' : '#ffffff'); e.tagName = pb[1]; scene.add(e.tag); }

    if (role === 'human') {
      e.kid.visible = true; setGhostOpacity(e.ghost, 0);
      e.kid.position.set(x, Math.abs(Math.sin(e.walk)) * 0.08, z); e.kid.rotation.y = yaw;
      const sw = Math.sin(e.walk) * 0.5 * Math.min(1, moved * 20);
      e.kid.userData.legs[0].rotation.x = sw; e.kid.userData.legs[1].rotation.x = -sw;
      const stunnedKid = pb[7] > 0;
      // torch light
      const sl = isMe ? spots[0] : spots[spotI++];
      if (sl) {
        tmp.set(0.3, 0.85, 0.55).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        sl.position.set(x + tmp.x, 0.95, z + tmp.z);
        sl.target.position.set(x + ax * 6, 0, z + az * 6);
        sl.intensity = stunnedKid ? 0 : (isMe ? 120 : 70) * (0.97 + Math.random() * 0.03);
      }
      updateFan(e.fan, x, z, ax, az, stunnedKid ? 0 : isMe ? 1 : 0.8);
      e.tag.visible = true; e.tag.position.set(x, 2.1, z);
    } else {
      e.kid.visible = false; e.fan.visible = false;
      const g = e.ghost; g.position.set(x, 0.25 + Math.sin(tsec * 2.2 + x) * 0.12, z); g.rotation.y = yaw;
      const rise = e.riseStart ? Math.min(1, (tsec - e.riseStart) / C.RISE_TIME) : 1;
      g.scale.set(1.15, 1.15 * Math.max(0.05, rise), 1.15);
      const stunned = pb[7] > 0;
      g.userData.sheet.rotation.z = stunned ? Math.sin(tsec * 40) * 0.08 : 0;
      g.userData.mat.emissive.setHex(stunned ? 0xb03cff : 0x5b6bb0);
      let target;
      if (myRoleNow === 'ghost') target = isMe ? 0.9 : 0.7;
      else {
        const d = Math.hypot(x - me.x, z - me.z);
        nearestGhost = Math.min(nearestGhost, d);
        const myBeam = mine && !mine[7] && inBeam(me, x, z);
        target = pb[9] || stunned || myBeam || flash > 0.3 ? 1 : d < 2.4 ? 0.12 + 0.3 * (1 - d / 2.4) : 0;
      }
      e.alpha += (target - e.alpha) * Math.min(1, dt * (target > e.alpha ? 14 : 3));
      setGhostOpacity(g, e.alpha);
      e.tag.visible = myRoleNow === 'ghost'; e.tag.position.set(x, 2.5, z);
    }
  }
  for (const [id, e] of ents) if (!seen.has(id)) { scene.remove(e.kid, e.ghost, e.fan); if (e.tag) scene.remove(e.tag); ents.delete(id); }
  for (; spotI < spots.length; spotI++) spots[spotI].intensity = 0;
  if (myRoleNow === 'ghost') spots[0].intensity = 0;

  // ghost vision vs kid darkness
  const gv = myRoleNow === 'ghost';
  ambient.color.setHex(gv ? 0x6a5acd : 0x3d4c86);
  ambient.intensity = (gv ? 1.4 : 0.85) + flash * 3.5;
  moon.intensity = (gv ? 0.4 : 0.55) + flash * 5;
  selfLight.position.set(me.x, 2.2, me.z + 0.6); selfLight.intensity = gv ? 0 : 6;
  scene.fog.density = gv ? 0.016 : 0.022;
  $('vignette').style.opacity = gv ? 0.35 : Math.max(0.35, Math.min(1, 1.25 - nearestGhost / 8)).toFixed(2);
  $('vignette').classList.toggle('ghost', gv);
  if (!gv && s.ph === 'play') heartbeat(Math.max(0, 1 - nearestGhost / 7));

  // diyas
  world.diyas.forEach((d, i) => d.update(ip.b.d[i] || 0, tsec));

  // camera
  const portrait = innerHeight > innerWidth;
  const dist = portrait ? 1.45 : 1;
  tmp.set(me.x, 14 * dist, me.z + 5.2 * dist);
  camera.position.lerp(tmp, Math.min(1, dt * 6));
  camera.lookAt(camera.position.x, 0, camera.position.z - 5.2 * dist - 0.4);

  updateHud(s, now);
  renderer.render(scene, camera);
}

function inBeam(h, x, z) {
  const dx = x - h.x, dz = z - h.z, d = Math.hypot(dx, dz);
  if (d > C.TORCH_RANGE || d < 0.01) return false;
  if ((dx * h.ax + dz * h.az) / d < Math.cos(C.TORCH_HALF)) return false;
  return lineOfSight(h.x, h.z, x, z);
}
function lightning(t) {
  const d = t - lightningAt;
  if (d < 0 || d > 0.5) return 0;
  return d < 0.1 ? 1 : d > 0.22 && d < 0.32 ? 0.7 : 0;
}
let menuAng = 0;
function menuCam(t) {
  menuAng += 0.0016;
  const cx = W * TILE / 2, cz = H * TILE / 2;
  camera.position.set(cx + Math.sin(menuAng) * 22, 24, cz + Math.cos(menuAng) * 22);
  camera.lookAt(cx, 0, cz);
  ambient.intensity = 0.5 + lightning(t) * 3; moon.intensity = 0.35 + lightning(t) * 4;
  world.diyas.forEach((d, i) => d.update(i % 2 ? 1 : 0, t));
  if (Math.random() < 0.002) lightningAt = t;
}

// ---------- menu ----------
const NAME_KEY = 'bhoot_name';
function playerName() { return ($('nameIn').value || '').trim().slice(0, 14) || 'Kid' + ((Math.random() * 900 + 100) | 0); }
function saveName() { try { localStorage.setItem(NAME_KEY, playerName()); } catch (e) { /* */ } }

async function play(mode, code) {
  unlockAudio(); sfx.click(); saveName();
  $('menu').classList.add('hidden');
  phase = 'intro'; document.body.dataset.phase = 'intro';
  if (serverUrl() && mode !== 'bots') {
    $('connecting').classList.remove('hidden');
    // friends' rooms wait longer: a sleeping free server can take ~40s to wake up
    const slow = setTimeout(() => { $('connecting').textContent = 'Waking up the server… (first game can take up to a minute)'; }, 5000);
    try { attach(await WsNet.connect(playerName(), mode, code, mode === 'quick' ? 8000 : 60000)); clearTimeout(slow); $('connecting').classList.add('hidden'); return; }
    catch (e) { clearTimeout(slow); $('connecting').classList.add('hidden'); toast(mode === 'quick' ? 'Server busy — playing with bots' : 'Could not reach the room — playing with bots'); }
  } else if (mode !== 'quick' && mode !== 'bots') toast('Online rooms are not live yet — playing with bots');
  startLocal();
}

function muteBtn() { const m = toggleUserMute(); $('muteBtn').textContent = m ? '🔇' : '🔊'; }
$('muteBtn').onclick = muteBtn;
$('playBtn').onclick = () => play('quick');
$('friendsBtn').onclick = () => play('create');
$('joinBtn').onclick = () => { const c = $('codeIn').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length >= 4) play('join', c); else toast('Enter the 4-letter room code'); };
$('copyBtn').onclick = async () => {
  const link = P.inviteLink(net && net.code);
  try { await navigator.clipboard.writeText(link); toast('Invite link copied — send it to your friends!'); } catch (e) { prompt('Copy this invite link:', link); }
};
$('menuBtn').onclick = () => { if (net) net.close(); net = null; cur = null; snaps = []; P.gameplayStop(); P.hideInvite(); setPhase('menu'); $('menu').classList.remove('hidden'); $('endScreen').classList.add('hidden'); for (const s of spots) s.intensity = 0; selfLight.intensity = 0; };

// ---------- boot ----------
(async function boot() {
  P.loadingStart();
  await P.initPortal();
  P.loadingStart();
  setPortalMute(P.isMutedBySettings()); P.onMuteSetting(setPortalMute);
  let saved = null; try { saved = localStorage.getItem(NAME_KEY); } catch (e) { /* */ }
  $('nameIn').value = saved || (await P.portalUsername()) || '';
  wakeServer();
  $('onlineNote').textContent = serverUrl() ? '🟢 Online rooms available' : '🤖 Offline mode — you play with bots';
  P.loadingStop();
  document.body.classList.add('ready');
  requestAnimationFrame(frame);
  const invited = P.invitedRoom();
  if (invited) play('join', invited);
  else if (P.instantMultiplayer()) play('create');
})();
window.__bhoot = { get net() { return net; }, get cur() { return cur; }, play, renderer, scene, camera };

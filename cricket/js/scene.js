// Gully Cricket — the street, the players, the dog and the famous window. All procedural.
import * as THREE from '../lib/three.module.js';
import { RoomEnvironment } from '../lib/RoomEnvironment.js';
import { PITCH } from '../shared/rules.js';

let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function tex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });

export const WINDOW_POS = new THREE.Vector3(0, 3.3, PITCH + 11.6);

export const ROOF_POS = new THREE.Vector3(0, 2.3, PITCH + 12.5);
const SKY = { gully: [0xf3c58f, 30, 75], chhat: [0xa9d4ee, 40, 110], maidan: [0xbfe3f5, 50, 140], beach: [0x9fdcf5, 60, 180] };
// sky dome colours per map: zenith, horizon, sun glow
const DOME = { gully: [0x6fa8dc, 0xffd29a, 0xffb060], chhat: [0x4a90d9, 0xcfe6f5, 0xfff0c0], maidan: [0x5aa0e0, 0xd8eef8, 0xfff4c8], beach: [0x2f8fd8, 0xc4ecfa, 0xfff6d0] };
export const TEAM_COLORS = [0xf07a1e, 0x2e86de];

export function buildScene(scene, renderer, hiQuality = true) {
  scene.background = new THREE.Color(0xf3c58f);
  scene.fog = new THREE.Fog(0xf0c08a, 30, 75);
  // soft image-based light so materials get gentle reflections and fill
  if (renderer) { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); }
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x8a6a4a, 0.75));
  const sun = new THREE.DirectionalLight(0xffd6a0, 2.4);
  sun.position.set(-8, 14, -6); sun.castShadow = true;
  sun.shadow.mapSize.set(hiQuality ? 2048 : 1024, hiQuality ? 2048 : 1024); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 22, bottom: -8, near: 1, far: 50 });
  sun.target.position.set(0, 0, 9); scene.add(sun, sun.target);
  const envs = { gully: new THREE.Group(), chhat: new THREE.Group(), maidan: new THREE.Group(), beach: new THREE.Group() };
  for (const g of Object.values(envs)) { g.visible = false; scene.add(g); }
  const sky = makeSky(); scene.add(sky);
  const clouds = makeClouds(); scene.add(clouds);
  const root = scene;
  const G = buildGully(envs.gully);
  buildChhat(envs.chhat); buildMaidan(envs.maidan); buildBeach(envs.beach);
  // angry neighbours who pop up after a window / roof dismissal
  const sharma = makeUncleFigure(0xffffff); sharma.position.set(WINDOW_POS.x + 0.2, WINDOW_POS.y - 1.75, WINDOW_POS.z - 0.3); sharma.rotation.y = Math.PI; sharma.visible = false; envs.gully.add(sharma);
  const neighbour = makeUncleFigure(0x6fa8dc); neighbour.position.set(1.6, ROOF_POS.y, ROOF_POS.z + 1.2); neighbour.rotation.y = Math.PI; neighbour.visible = false; envs.chhat.add(neighbour);
  scene = root;
  // chalk pitch: creases and edges
  const chalk = new THREE.MeshBasicMaterial({ color: 0xf5f1e6 });
  const line = (w, d, x, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), chalk); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z); scene.add(m); };
  line(2.6, 0.06, 0, 0.6); line(2.6, 0.06, 0, PITCH); line(0.05, PITCH - 0.6, -1.3, PITCH / 2 + 0.3); line(0.05, PITCH - 0.6, 1.3, PITCH / 2 + 0.3);
  // wall behind the batter
  const back = new THREE.Mesh(new THREE.BoxGeometry(12, 3, 0.4), std({ color: 0xc9b79c }));
  back.position.set(0, 1.5, -7.5); back.receiveShadow = true; envs.gully.add(back);

  // stumps
  const stumps = new THREE.Group(); stumps.position.set(0, 0, -0.55); scene.add(stumps);
  const woodM = std({ color: 0xe9d3a6, roughness: 0.6 });
  const sticks = [-0.11, 0, 0.11].map((x) => { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 8), woodM); s.position.set(x, 0.36, 0); s.castShadow = true; stumps.add(s); return s; });
  const bails = [-0.055, 0.055].map((x) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.025), woodM); b.position.set(x, 0.735, 0); stumps.add(b); return b; });
  // bowler's end: a brick stack
  const brick = std({ color: 0xa4472f });
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.15, 0.2), brick); b.position.set(0.9, 0.08 + i * 0.15, PITCH + 0.5); b.rotation.y = i * 0.4; b.castShadow = true; scene.add(b); }

  // spectators on door steps
  const kids = [];
  for (const [x, zz, ry] of [[-5.2, 4, 1.2], [-5.3, 6.5, 1.4], [5.2, 9, -1.3], [5.3, 2.5, -1.5], [-5.2, 13, 1.3], [5.25, 14.5, -1.2]]) {
    const k = makeKid(((x * 13 + zz * 7) | 0) >>> 0, true); k.position.set(x, 0.25, zz); k.rotation.y = ry; k.scale.setScalar(0.9); envs.gully.add(k); kids.push(k);
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.25, 1.2), std({ color: 0xb8ad9c })); step.position.set(x + Math.sign(x) * 0.1, 0.12, zz); step.receiveShadow = true; envs.gully.add(step);
  }

  const dog = makeDog(); dog.position.set(1.7, 0, -2.0); dog.rotation.y = -Math.PI / 2 - 0.25; scene.add(dog);
  const batter = makeKid(7, false, true); batter.position.set(-0.42, 0, 0.35); batter.rotation.y = Math.PI / 2; scene.add(batter);
  const bowler = makeKid(3, false, false); bowler.position.set(0.5, 0, PITCH + 3); bowler.rotation.y = Math.PI; scene.add(bowler);
  const runner = makeKid(9, false, true); runner.position.set(-0.9, 0, PITCH + 0.4); runner.rotation.y = Math.PI; runner.visible = false; scene.add(runner);
  // funny six targets
  const funs = { aunty: makeAunty(), car: makeCar(), chai: makeUncle() };
  for (const f of Object.values(funs)) scene.add(f);
  const FUNPOS = {
    gully:  { aunty: [-5.0, 0, 21, 1.3], car: [3.9, 0, 23.5, 0], chai: [-4.2, 0, 26, 0.9] },
    chhat:  { aunty: [-3.6, 2.3, 30, 0.4], chai: [4.3, 0, 21, -0.6] },
    maidan: { car: [10, 0, 38, -0.4], chai: [-10, 0, 36, 0.4] },
    beach:  { chai: [8.5, 0, 31, -0.7], aunty: [-9, 0, 33, 0.5] },
  };
  for (const k of ['gully', 'chhat', 'maidan', 'beach']) for (const [x, zz] of SPECT[k] || []) { if (k === 'gully') break; const kd = makeKid(((x * 7 + zz * 13) | 0) >>> 0, true); kd.position.set(x, k === 'chhat' ? 0.95 : 0.25, zz); kd.rotation.y = x < 0 ? 1.3 : -1.3; kd.scale.setScalar(0.9); envs[k].add(kd); kids.push(kd); }
  let curMap = null;
  function setMap(m) {
    if (!envs[m] || m === curMap) return; curMap = m;
    for (const [k, g] of Object.entries(envs)) g.visible = k === m;
    const [c, n, f] = SKY[m]; scene.background.setHex(c); scene.fog.near = n; scene.fog.far = f;
    const [zen, hor, glow] = DOME[m]; sky.material.uniforms.top.value.setHex(zen); sky.material.uniforms.hor.value.setHex(hor); sky.material.uniforms.glow.value.setHex(glow);
    scene.fog.color.setHex(hor); clouds.visible = m !== 'gully' || true;
    for (const [k, o] of Object.entries(funs)) { const p = FUNPOS[m][k]; o.visible = !!p; if (p) { o.position.set(p[0], p[1], p[2]); o.rotation.y = p[3]; } o.userData.angerAt = -1; }
    dog.position.set(1.7, m === 'chhat' ? 0 : 0, -2.0);
  }

  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), std({ color: 0xe6ff3a, roughness: 0.5, emissive: 0x9fb800, emissiveIntensity: 0.9 }));
  // soft glow + trail so the ball is easy to follow against the street
  const glowC = document.createElement('canvas'); glowC.width = glowC.height = 64; { const g = glowC.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,160,0.95)'); gr.addColorStop(1, 'rgba(255,255,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
  const glowT = new THREE.CanvasTexture(glowC); glowT.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(0.6, 0.6, 1); ball.add(glow);
  const TRAIL = 14; const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xfff27a, transparent: true, opacity: 0.8 })); trail.frustumCulled = false; scene.add(trail);
  // where the ball will pitch
  const pitchMark = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  pitchMark.rotation.x = -Math.PI / 2; pitchMark.position.y = 0.018; scene.add(pitchMark);
  ball.castShadow = true; scene.add(ball);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  // bowling target marker
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.32, 32), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.9, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2; marker.position.y = 0.02; marker.visible = false; scene.add(marker);
  // glass shards
  const shardGeo = new THREE.PlaneGeometry(0.18, 0.12), shardMat = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, metalness: 0.4, roughness: 0.1, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  const shards = Array.from({ length: 26 }, () => { const s = new THREE.Mesh(shardGeo, shardMat); s.visible = false; scene.add(s); return s; });

  const fx = makeParticles(); scene.add(fx.group);
  setMap('gully');
  return { fx, sky, clouds, sun, ground: G.ground, glass: G.glass, stumps, sticks, bails, dog, batter, bowler, runner, ball, shadow, marker, shards, kids, trail, pitchMark, funs, sharma, neighbour, setMap, get map() { return curMap; } };
}

function buildGully(scene) {

  // street ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(13, 70), std({ map: tex(256, 256, (g, w, h) => {
    g.fillStyle = '#9b8e7c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 120 + rnd() * 70 | 0; g.fillStyle = `rgba(${v},${v - 8},${v - 20},${0.25 + rnd() * 0.3})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    g.strokeStyle = 'rgba(60,50,40,.35)'; for (let i = 0; i < 6; i++) { g.beginPath(); let x = rnd() * w, y = rnd() * h; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (rnd() - .5) * 50; y += (rnd() - .5) * 50; g.lineTo(x, y); } g.stroke(); }
  }, [4, 20]) }));
  ground.rotation.x = -Math.PI / 2; ground.position.z = PITCH / 2 + 8; ground.receiveShadow = true; scene.add(ground);
  // drain gutters
  for (const x of [-5.6, 5.6]) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 70), std({ color: 0x5d5448 })); g.position.set(x, 0.06, PITCH / 2 + 8); g.receiveShadow = true; scene.add(g); }

  // houses on both sides
  const colors = [0xe8a0b4, 0xf2d06b, 0x8fc1d9, 0xa8d08d, 0xf0a868, 0xd6b8e8, 0xf4e3c1, 0x9ad4c8];
  const winTex = tex(128, 128, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.08)'; for (let i = 0; i < 300; i++) g.fillRect(rnd() * w, rnd() * h, 3, 3);
    for (const [x, y] of [[18, 22], [74, 22], [18, 76], [74, 76]]) { g.fillStyle = '#3d4b5c'; g.fillRect(x, y, 36, 34); g.fillStyle = '#6f4b2a'; g.fillRect(x - 3, y - 3, 42, 4); g.fillRect(x - 3, y + 34, 42, 4); g.strokeStyle = '#2a2a2a'; g.lineWidth = 2; for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + k * 9, y); g.lineTo(x + k * 9, y + 34); g.stroke(); } }
  });
  let z = -6;
  while (z < PITCH + 14) {
    const wdt = 3.2 + rnd() * 2.6;
    for (const side of [-1, 1]) {
      const h = 5 + rnd() * 4.5, col = colors[(rnd() * colors.length) | 0];
      const mat = std({ color: col, map: winTex });
      mat.map = winTex.clone(); mat.map.needsUpdate = true; mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; mat.map.repeat.set(Math.max(1, Math.round(wdt / 2.6)), Math.max(1, Math.round(h / 2.8)));
      const house = new THREE.Mesh(new THREE.BoxGeometry(4, h, wdt), [mat, mat, std({ color: 0x8b8173 }), mat, mat, mat]);
      house.position.set(side * 8, h / 2, z + wdt / 2); house.castShadow = true; house.receiveShadow = true; scene.add(house);
      // balcony + water tank
      if (rnd() < 0.6) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, wdt * 0.7), std({ color: 0xcfc6b8 })); b.position.set(side * 5.6, 3.1 + rnd() * 1.5, z + wdt / 2); b.castShadow = true; scene.add(b);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.7, wdt * 0.7), std({ color: 0x3b3b3b, metalness: 0.4 })); rail.position.set(side * 5.18, b.position.y + 0.38, b.position.z); scene.add(rail); }
      if (rnd() < 0.55) { const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.0, 14), std({ color: 0x1d1d1d, roughness: 0.6 })); tank.position.set(side * (7 + rnd()), h + 0.5, z + wdt * rnd()); tank.castShadow = true; scene.add(tank); }
      // door step for spectators
    }
    z += wdt + 0.15;
  }
  // overhead wires
  const wireMat = new THREE.LineBasicMaterial({ color: 0x222222 });
  for (let i = 0; i < 4; i++) {
    const pts = []; const zz = 3 + i * 6.5, sag = 0.6 + rnd() * 0.5;
    for (let k = 0; k <= 16; k++) { const t = k / 16; pts.push(new THREE.Vector3(-6 + 12 * t, 6.4 + i * 0.25 - sag * Math.sin(Math.PI * t), zz + t * 1.5)); }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
  }

  // the end house with Sharma uncle's window
  const end = new THREE.Mesh(new THREE.BoxGeometry(14, 9, 3), std({ color: 0xf2e2c4 }));
  end.position.set(0, 4.5, WINDOW_POS.z + 1.6); end.receiveShadow = true; scene.add(end);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.7, 0.2), std({ color: 0x6b4423 }));
  frame.position.set(WINDOW_POS.x, WINDOW_POS.y, WINDOW_POS.z + 0.02); scene.add(frame);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.4), new THREE.MeshStandardMaterial({ color: 0x9fd3ff, metalness: 0.3, roughness: 0.1, emissive: 0x2a4a66, transparent: true, opacity: 0.85 }));
  glass.position.set(WINDOW_POS.x, WINDOW_POS.y, WINDOW_POS.z - 0.1); glass.rotation.y = Math.PI; scene.add(glass);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.7), new THREE.MeshBasicMaterial({ map: tex(512, 104, (g, w, h) => {
    g.fillStyle = '#fff6e0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8a2b1a'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#8a2b1a'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KHIDKI SE DOOR!', w / 2, h / 2 + 2);
  }) }));
  sign.position.set(0, 5.0, WINDOW_POS.z - 0.12); sign.rotation.y = Math.PI; scene.add(sign);
  return { ground, glass };
}

// low-poly kid (shared look with Bhoot Pakad, brighter for daytime)
const SHIRTS = [0xe94b3c, 0x2e86de, 0x27ae60, 0xf39c12, 0x9b59b6, 0x16a085, 0xe84393, 0xffffff];
let blobTex = null;
function blob() {
  if (!blobTex) blobTex = tex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.012; m.renderOrder = 1; return m;
}
const HAIRS = ['short', 'spiky', 'cap', 'short', 'side'];
export function makeKid(h, sitting, withBat) {
  const g = new THREE.Group();
  const shirt = std({ color: SHIRTS[h % SHIRTS.length], roughness: 0.75 }), skin = std({ color: [0xc68a5e, 0xa86f4c, 0xd9a77c][h % 3], roughness: 0.6 });
  const pants = std({ color: [0x2d3436, 0x34495e, 0x6d4c41][(h >> 2) % 3] }), hair = std({ color: 0x1b1410, roughness: 0.9 });
  const shoe = std({ color: [0xf5f5f5, 0x222222, 0xd35400][h % 3], roughness: 0.5 });
  const by = sitting ? 0.45 : 0.98, hy = sitting ? 0.86 : 1.4;
  // torso: shirt with a slightly wider chest and a collar
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.32, 6, 16), shirt); body.position.y = by; body.scale.set(1, 1, 0.82); g.add(body);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 16), shirt); collar.rotation.x = Math.PI / 2; collar.position.y = by + 0.27; g.add(collar);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), skin); neck.position.y = by + 0.3; g.add(neck);
  // head with ears, nose, proper eyes and brows
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 18), skin); head.position.y = hy; head.scale.set(1, 1.05, 0.98); g.add(head);
  for (const x of [-0.165, 0.165]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), skin); ear.position.set(x, hy, 0); ear.scale.set(0.6, 1, 0.8); g.add(ear); }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), skin); nose.position.set(0, hy - 0.015, 0.168); g.add(nose);
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }), pupil = new THREE.MeshBasicMaterial({ color: 0x1a1008 });
  for (const x of [-0.062, 0.062]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), white); e.position.set(x, hy + 0.025, 0.145); e.scale.set(1, 1.15, 0.6); g.add(e);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), pupil); p.position.set(x, hy + 0.023, 0.163); g.add(p);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.012, 0.012), hair); brow.position.set(x, hy + 0.07, 0.155); brow.rotation.z = x < 0 ? 0.12 : -0.12; g.add(brow);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.007, 6, 12, Math.PI), new THREE.MeshBasicMaterial({ color: 0x5a2a1a })); mouth.position.set(0, hy - 0.065, 0.155); mouth.rotation.z = Math.PI; g.add(mouth);
  // hair styles
  const style = HAIRS[h % HAIRS.length];
  if (style === 'cap') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.182, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), std({ color: SHIRTS[(h + 3) % SHIRTS.length] })); cap.position.y = hy + 0.02; g.add(cap);
    const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.015, 16, 1, false, -Math.PI / 2, Math.PI), cap.material); peak.position.set(0, hy + 0.03, 0.13); g.add(peak);
  } else {
    const hr = new THREE.Mesh(new THREE.SphereGeometry(0.178, 20, 12, 0, Math.PI * 2, 0, Math.PI * (style === 'side' ? 0.55 : 0.5)), hair); hr.position.set(0, hy + 0.02, -0.005); hr.rotation.x = -0.15; g.add(hr);
    if (style === 'spiky') for (let i = 0; i < 7; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 6), hair); const a = (i / 7) * Math.PI * 2; sp.position.set(Math.sin(a) * 0.09, hy + 0.17, Math.cos(a) * 0.09 - 0.02); sp.rotation.set(Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5); g.add(sp); }
    if (style === 'side') { const fr = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.08), hair); fr.position.set(0.03, hy + 0.13, 0.12); fr.rotation.set(0.4, 0, -0.2); g.add(fr); }
  }
  // legs (shorts + skin shin + shoes), as groups so the old animation code still swings them
  const legs = [-0.09, 0.09].map((x) => {
    const l = new THREE.Group(); l.position.set(x, sitting ? 0.2 : 0.36, sitting ? 0.18 : 0); if (sitting) l.rotation.x = Math.PI / 2.3; g.add(l);
    const short = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, sitting ? 0.08 : 0.16, 4, 10), pants); short.position.y = sitting ? 0.06 : 0.14; l.add(short);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, sitting ? 0.1 : 0.22, 4, 10), withBat ? std({ color: 0xf4f4f0, roughness: 0.7 }) : skin); shin.position.y = sitting ? -0.08 : -0.1; if (withBat) shin.scale.set(1.35, 1, 1.35); l.add(shin);
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.19), shoe); sh.position.set(0, sitting ? -0.18 : -0.31, 0.04); l.add(sh);
    return l;
  });
  // arms with hands
  const mkArm = (x) => {
    const a = new THREE.Group(); a.position.set(x, sitting ? 0.58 : 1.14, 0); g.add(a);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.1, 4, 10), shirt); sleeve.position.y = -0.06; a.add(sleeve);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.24, 4, 10), skin); fore.position.y = -0.24; a.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), withBat ? std({ color: 0xf4f4f0 }) : skin); hand.position.y = -0.4; a.add(hand);
    return a;
  };
  const armR = mkArm(0.24), armL = mkArm(-0.24);
  let bat = null;
  if (withBat) {
    bat = new THREE.Group(); bat.position.set(0.05, 0.86, 0.25); g.add(bat);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 10), std({ color: 0xc0392b, roughness: 0.9 })); grip.position.y = -0.13; bat.add(grip);
    // tapered willow blade with a raised spine and a sticker
    const bladeG = new THREE.CylinderGeometry(0.055, 0.06, 0.56, 4, 1); bladeG.rotateY(Math.PI / 4); bladeG.scale(1.3, 1, 0.42);
    const blade = new THREE.Mesh(bladeG, std({ color: 0xe8c98f, roughness: 0.55 })); blade.position.y = -0.55; bat.add(blade);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), blade.material); toe.scale.set(1.3, 0.4, 0.42); toe.position.y = -0.83; bat.add(toe);
    const sticker = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.12), new THREE.MeshStandardMaterial({ color: 0xe8432e, roughness: 0.4 })); sticker.position.set(0, -0.42, -0.026); sticker.rotation.y = Math.PI; bat.add(sticker);
    bat.rotation.set(0.25, 0, 0.15);
  }
  if (!sitting) g.add(blob());
  g.traverse((o) => { if (o.isMesh && o.material !== blobTex) o.castShadow = !o.material.transparent; });
  g.userData = { legs, armR, armL, bat, head, shirt };
  return g;
}

export function makeDog() {
  const g = new THREE.Group(), fur = std({ color: 0x2a2420 }), tan = std({ color: 0x8a5a33 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.45, 4, 10), fur); body.rotation.z = Math.PI / 2; body.position.y = 0.42; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), fur); head.position.set(0.42, 0.62, 0); g.add(head);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.1), tan); snout.position.set(0.55, 0.58, 0); g.add(snout);
  for (const z of [-0.07, 0.07]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 6), fur); ear.position.set(0.38, 0.77, z); g.add(ear); }
  const legs = [[0.22, 0.1], [0.22, -0.1], [-0.22, 0.1], [-0.22, -0.1]].map(([x, z]) => { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.3, 6), fur); l.position.set(x, 0.15, z); g.add(l); return l; });
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.015, 0.3, 6), fur); tail.position.set(-0.42, 0.55, 0); tail.rotation.z = -0.9; g.add(tail);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.rotation.y = -Math.PI / 2; // face the pitch
  g.userData = { tail, head, legs };
  return g;
}

// ---------- other maps ----------
const SPECT = {
  chhat: [[-5.6, 5], [-5.6, 9], [5.6, 7], [5.6, 12.5]],
  maidan: [[-7.5, 4], [-8, 8], [7.5, 6], [8, 11], [-7.2, 14]],
  beach: [[-7, 5], [7.5, 7.5], [-7.5, 11], [7, 13]],
};
function plane(g, w, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m; }
function box(g, w, h, d, mat, x, y, z, shadow = true) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; g.add(m); return m; }
const noiseTex = (base, spots, rep, n = 2400) => tex(256, 256, (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { g.fillStyle = spots[(rnd() * spots.length) | 0]; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 2, 2 + rnd() * 2); } }, rep);
function signTex(text, bg = '#fff6e0', fg = '#8a2b1a') { return tex(512, 104, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8); g.fillStyle = fg; g.font = 'bold 42px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2); }); }

function buildChhat(g) {
  const roofM = std({ map: noiseTex('#b9b2a6', ['rgba(90,80,70,.25)', 'rgba(255,255,255,.2)', 'rgba(60,60,60,.2)'], [4, 12]) });
  plane(g, 12, 33, roofM, 0, 0, PITCH / 2 + 0.5);
  const wallM = std({ color: 0xe7d9bf });
  box(g, 0.25, 0.9, 33, wallM, -6, 0.45, PITCH / 2 + 0.5); box(g, 0.25, 0.9, 33, wallM, 6, 0.45, PITCH / 2 + 0.5);
  box(g, 12.2, 0.9, 0.25, wallM, 0, 0.45, -7.5); box(g, 12.2, 0.9, 0.25, wallM, 0, 0.45, PITCH + 8);
  // our building's walls going down
  box(g, 12.2, 30, 33, std({ color: 0xd9c7a8 }), 0, -15.02, PITCH / 2 + 0.5, false);
  // neighbour's roof, a little higher, across a gap
  const nb = std({ color: 0xf0b8a0 });
  box(g, 14, 30, 9, nb, 0, ROOF_POS.y - 15, ROOF_POS.z + 3, false);
  plane(g, 14, 9, std({ map: noiseTex('#a9a094', ['rgba(80,70,60,.3)', 'rgba(255,255,255,.2)'], [4, 3]) }), 0, ROOF_POS.y + 0.01, ROOF_POS.z + 3);
  box(g, 14, 0.8, 0.25, std({ color: 0xf6d2c0 }), 0, ROOF_POS.y + 0.4, ROOF_POS.z - 1.4);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.72), new THREE.MeshBasicMaterial({ map: signTex('PADOS KI CHHAT = OUT') }));
  sign.position.set(0, ROOF_POS.y + 1.7, ROOF_POS.z + 6.8); sign.rotation.y = Math.PI; g.add(sign);
  const post = box(g, 0.1, 1.6, 0.1, std({ color: 0x444444 }), -1.5, ROOF_POS.y + 0.8, ROOF_POS.z + 6.85); void post;
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 1.3, 16), std({ color: 0x1d1d1d, roughness: 0.6 })); tank.position.set(4.5, ROOF_POS.y + 0.65, ROOF_POS.z + 5); tank.castShadow = true; g.add(tank);
  // city around: other rooftops at different heights
  const cols = [0xe8a0b4, 0xf2d06b, 0x8fc1d9, 0xa8d08d, 0xf0a868, 0xd6b8e8, 0xf4e3c1];
  for (let i = 0; i < 46; i++) {
    const side = i % 2 ? 1 : -1, x = side * (10 + rnd() * 26), z = -10 + rnd() * 70, top = -6 + rnd() * 7, w = 5 + rnd() * 6;
    box(g, w, 30, w, std({ color: cols[i % cols.length] }), x, top - 15, z, false);
    if (rnd() < 0.5) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1, 12), std({ color: 0x222222 })); t.position.set(x, top + 0.5, z); g.add(t); }
  }
  for (let i = 0; i < 16; i++) box(g, 6 + rnd() * 8, 30, 6, std({ color: cols[i % cols.length] }), -40 + i * 5.5, -18 + rnd() * 10, 48 + rnd() * 10, false);
  // kites
  const km = (c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
  for (const [x, y, z, c] of [[-8, 14, 30, 0xff3b6b], [6, 17, 38, 0x3bd16f], [14, 12, 26, 0xffd23f], [-16, 19, 44, 0x3b8bff]]) {
    const k = new THREE.Mesh(new THREE.CircleGeometry(0.9, 4), km(c)); k.position.set(x, y, z); k.rotation.set(0, Math.PI, 0.2); g.add(k);
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y - 0.9, z), new THREE.Vector3(x * 0.6, -2, z - 20)]), new THREE.LineBasicMaterial({ color: 0x555555 })); g.add(l);
  }
  // clothesline on our roof edge for colour
  for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.8), km([0xe94b3c, 0x2e86de, 0xf39c12, 0x9b59b6, 0x27ae60][i])); c.position.set(5.85, 1.4, 4 + i * 1.1); c.rotation.y = Math.PI / 2; g.add(c); }
}

function buildMaidan(g) {
  const grass = std({ map: noiseTex('#5f9e3d', ['rgba(40,90,30,.5)', 'rgba(120,180,80,.4)', 'rgba(70,120,40,.5)'], [30, 30], 5000) });
  plane(g, 160, 160, grass, 0, 0, 10);
  plane(g, 3.2, PITCH + 3, std({ map: noiseTex('#c9b384', ['rgba(120,100,60,.3)', 'rgba(255,255,255,.2)'], [1, 6]) }), 0, 0.006, PITCH / 2);
  const rope = new THREE.Mesh(new THREE.TorusGeometry(30, 0.08, 6, 120), std({ color: 0xffffff })); rope.rotation.x = Math.PI / 2; rope.position.set(0, 0.08, 8); g.add(rope);
  const trunk = std({ color: 0x6b4a2b }), leaves = [std({ color: 0x3f7f2a }), std({ color: 0x4f9632 }), std({ color: 0x2f6a24 })];
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2, r = 40 + rnd() * 10, x = Math.sin(a) * r, z = 8 + Math.cos(a) * r;
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 4, 8), trunk); t.position.set(x, 2, z); g.add(t);
    const c = new THREE.Mesh(new THREE.SphereGeometry(2.6 + rnd() * 1.4, 10, 8), leaves[i % 3]); c.position.set(x, 5.5 + rnd(), z); c.castShadow = false; g.add(c);
  }
  // far buildings
  for (let i = 0; i < 12; i++) box(g, 8, 10 + rnd() * 12, 6, std({ color: [0xe8d2b0, 0xd8b8a0, 0xc8d4e0][i % 3] }), -50 + i * 9, 6, 70 + rnd() * 6, false);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.8), new THREE.MeshBasicMaterial({ map: signTex('NEHRU PARK XI', '#fff', '#1f6b2a') })); sign.position.set(0, 1.0, 38.5); sign.rotation.y = Math.PI; g.add(sign);
}

function buildBeach(g) {
  const sand = std({ map: noiseTex('#e8d2a0', ['rgba(190,160,110,.45)', 'rgba(255,250,230,.5)', 'rgba(170,140,90,.3)'], [24, 24], 5000) });
  plane(g, 160, 80, sand, 0, 0, 2);
  const wet = plane(g, 160, 6, std({ color: 0xc9b07c, roughness: 0.4 }), 0, 0.004, 43); void wet;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(300, 200), new THREE.MeshStandardMaterial({ color: 0x2a8fc0, roughness: 0.25, metalness: 0.1, map: tex(256, 256, (c, w, h) => { c.fillStyle = '#3aa0cf'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; for (let i = 0; i < 40; i++) { const y = rnd() * h, x = rnd() * w; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 15, y - 4, x + 30, y); c.stroke(); } }, [20, 14]) }));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, -0.05, 146); g.add(sea);
  for (let i = 0; i < 5; i++) { const f = plane(g, 160, 0.4, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }), 0, 0.02, 46 + i * 3.5); f.userData.foam = i; }
  const trunk = std({ color: 0x8a6440 }), leaf = new THREE.MeshStandardMaterial({ color: 0x3e8f2e, side: THREE.DoubleSide });
  for (const [x, z] of [[-11, 6], [-13, 18], [-10.5, 30], [11, 4], [13, 16], [12, 27], [-20, 12], [20, 22]]) {
    const p = new THREE.Group(); p.position.set(x, 0, z); g.add(p);
    for (let k = 0; k < 6; k++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 1.2, 7), trunk); s.position.set(k * 0.12 * Math.sign(-x), 0.6 + k * 1.15, 0); s.rotation.z = Math.sign(x) * 0.08; s.castShadow = true; p.add(s); }
    for (let k = 0; k < 7; k++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 3.2), leaf); l.position.set(Math.sign(-x) * 0.7, 7.2, 0); l.rotation.set(0.9, (k / 7) * Math.PI * 2, 0); l.geometry.translate(0, 1.5, 0); p.add(l); }
  }
  // shack + umbrellas
  box(g, 4, 2.6, 3, std({ color: 0x9c6b3e }), -12, 1.3, 34); box(g, 4.6, 0.3, 3.6, std({ color: 0xd8b66a }), -12, 2.75, 34);
  const shack = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.7), new THREE.MeshBasicMaterial({ map: signTex('NARIYAL PAANI', '#fff6e0', '#1f6b8a') })); shack.position.set(-12, 2.2, 32.45); shack.rotation.y = Math.PI; g.add(shack);
  for (const [x, z, c] of [[-7, 22, 0xe94b3c], [8, 19, 0xf2d06b], [9.5, 36, 0x2e86de]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), std({ color: 0xeeeeee })); pole.position.set(x, 1.2, z); g.add(pole);
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.6, 12), std({ color: c, side: THREE.DoubleSide })); top.position.set(x, 2.5, z); top.castShadow = true; g.add(top);
  }
}

// ---------- funny six targets ----------
function makeAunty() {
  const g = new THREE.Group(), saree = std({ color: 0xd6336c }), skin = std({ color: 0xb97a50 });
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.35, 12), saree); body.position.y = 0.68; g.add(body);
  const top = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.3, 4, 10), saree); top.position.y = 1.35; g.add(top);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), skin); head.position.y = 1.78; g.add(head);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), std({ color: 0x111111 })); bun.position.set(0, 1.86, -0.15); g.add(bun);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.195, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), std({ color: 0x111111 })); hair.position.y = 1.8; g.add(hair);
  const bindi = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff0000 })); bindi.position.set(0, 1.84, 0.18); g.add(bindi);
  const eye = new THREE.MeshBasicMaterial({ color: 0x111111 });
  for (const x of [-0.065, 0.065]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), eye); e.position.set(x, 1.8, 0.17); g.add(e); }
  const armR = new THREE.Group(); armR.position.set(0.27, 1.5, 0); g.add(armR);
  const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.42, 3, 6), skin); a.position.y = -0.24; armR.add(a);
  armR.rotation.z = 2.6; // hanging clothes
  // washing line with clothes
  const pole = std({ color: 0x555555 });
  for (const x of [1.0, 3.4]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.1, 6), pole); p.position.set(x, 1.05, 0); g.add(p); }
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(1, 2.0, 0), new THREE.Vector3(3.4, 2.0, 0)]), new THREE.LineBasicMaterial({ color: 0x333333 })));
  const clothes = [0xffffff, 0x2e86de, 0xf39c12, 0x27ae60].map((c, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.7), new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(1.35 + i * 0.6, 1.62, 0); m.castShadow = true; g.add(m); return m; });
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { kind: 'aunty', armR, clothes, hit: new THREE.Vector3(1.95, 1.6, 0), head: new THREE.Vector3(0, 2.15, 0), angerAt: -1 };
  return g;
}
function makeCar() {
  const g = new THREE.Group(), paint = std({ color: 0xd62d20, roughness: 0.35, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.6, 3.6), paint); body.position.y = 0.55; g.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 1.9), paint); cab.position.set(0, 1.1, -0.2); g.add(cab);
  const glassM = std({ color: 0x223344, roughness: 0.1, metalness: 0.5 });
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.5), glassM); ws.position.set(0, 1.1, 0.76); ws.rotation.x = -0.3; g.add(ws);
  const wheelM = std({ color: 0x151515 });
  for (const [x, z] of [[-0.85, 1.15], [0.85, 1.15], [-0.85, -1.15], [0.85, -1.15]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 14), wheelM); w.rotation.z = Math.PI / 2; w.position.set(x, 0.3, z); g.add(w); }
  const lightM = new THREE.MeshStandardMaterial({ color: 0xffffcc, emissive: 0xffee88, emissiveIntensity: 0.2 });
  const lights = [-0.55, 0.55].map((x) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.05), lightM); l.position.set(x, 0.65, 1.81); g.add(l); return l; });
  // the owner, standing next to it
  const owner = makeKid(5, false, false); owner.scale.setScalar(1.25); owner.position.set(1.5, 0, 0.6); owner.rotation.y = -0.6; g.add(owner);
  owner.userData.shirt.color.setHex(0xffffff);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { kind: 'car', body, lightM, owner, hit: new THREE.Vector3(0, 1.4, -0.2), head: new THREE.Vector3(1.5, 2.2, 0.6), angerAt: -1 };
  return g;
}
function makeUncle() {
  const g = new THREE.Group();
  const chairM = std({ color: 0xf2f2f2 });
  box(g, 0.6, 0.06, 0.6, chairM, 0, 0.45, 0); box(g, 0.6, 0.6, 0.06, chairM, 0, 0.78, -0.28);
  for (const [x, z] of [[-0.26, -0.26], [0.26, -0.26], [-0.26, 0.26], [0.26, 0.26]]) box(g, 0.05, 0.45, 0.05, chairM, x, 0.22, z);
  const u = makeKid(12, true, false); u.scale.setScalar(1.3); u.position.set(0, 0.2, 0); g.add(u);
  u.userData.shirt.color.setHex(0xf5f0dc);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), u.userData.shirt); belly.position.set(0, 0.55, 0.08); u.add(belly);
  const tache = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.03), std({ color: 0x111111 })); tache.position.set(0, 0.8, 0.17); u.add(tache);
  // small table with chai
  box(g, 0.4, 0.05, 0.4, std({ color: 0x8a5a33 }), 0.55, 0.5, 0.2); box(g, 0.05, 0.5, 0.05, std({ color: 0x8a5a33 }), 0.55, 0.25, 0.2);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.1, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 })); cup.position.set(0.55, 0.58, 0.2); g.add(cup);
  const chai = new THREE.Mesh(new THREE.CircleGeometry(0.045, 10), std({ color: 0xb07a3c })); chai.rotation.x = -Math.PI / 2; chai.position.set(0.55, 0.62, 0.2); g.add(chai);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { kind: 'chai', man: u, cup, hit: new THREE.Vector3(0.55, 0.62, 0.2), head: new THREE.Vector3(0, 1.75, 0), angerAt: -1 };
  return g;
}

function makeUncleFigure(vest) {
  const u = makeKid(21, false, false); u.scale.setScalar(1.3); u.userData.shirt.color.setHex(vest);
  const tache = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.03), std({ color: 0x111111 })); tache.position.set(0, 1.36, 0.17); u.add(tache);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), u.userData.shirt); belly.position.set(0, 0.92, 0.09); u.add(belly);
  const bald = new THREE.Mesh(new THREE.SphereGeometry(0.172, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.3), std({ color: 0xc68a5e })); bald.position.set(0, 1.43, 0); u.add(bald);
  u.userData.headPos = new THREE.Vector3(0, 1.75, 0);
  return u;
}

// ---------- sky, clouds, particles ----------
function makeSky() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x6fa8dc) }, hor: { value: new THREE.Color(0xffd29a) }, glow: { value: new THREE.Color(0xffb060) }, sunDir: { value: new THREE.Vector3(-0.45, 0.35, -0.82).normalize() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 glow; uniform vec3 sunDir; varying vec3 vP;
      void main(){ float h = clamp(vP.y, -0.2, 1.0); vec3 c = mix(hor, top, smoothstep(0.0, 0.55, h)); c = mix(c, hor * 0.85, smoothstep(0.0, -0.2, h));
        float s = max(dot(vP, sunDir), 0.0); c += glow * (pow(s, 6.0) * 0.35 + pow(s, 200.0) * 1.2);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), m); sky.renderOrder = -1; sky.frustumCulled = false; return sky;
}
function makeClouds() {
  const t = tex(256, 128, (g, w, h) => { for (let i = 0; i < 9; i++) { const x = 40 + rnd() * 176, y = 50 + rnd() * 40, r = 22 + rnd() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); } });
  const grp = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false, opacity: 0.85 }));
    const a = -1.2 + (i / 8) * 2.4; s.position.set(Math.sin(a) * 110, 30 + rnd() * 25, Math.cos(a) * 110 + 10); s.scale.set(40 + rnd() * 30, 18 + rnd() * 10, 1); grp.add(s);
  }
  return grp;
}
// tiny sprite particle system: dust puffs, wood chips, sparkles
function makeParticles() {
  const dot = tex(32, 32, (g) => { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 15); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); });
  const group = new THREE.Group(), pool = [];
  for (let i = 0; i < 90; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, depthWrite: false })); s.visible = false; group.add(s); pool.push({ s, v: new THREE.Vector3(), life: 0, max: 1, g: 0, size: 0.1, grow: 0 }); }
  let k = 0;
  return {
    group,
    emit(pos, { n = 10, color = 0xd9c4a0, speed = 1.5, up = 1, life = 0.7, gravity = -2, size = 0.12, grow = 0.3, additive = false } = {}) {
      for (let i = 0; i < n; i++) {
        const p = pool[k++ % pool.length]; p.s.visible = true; p.s.position.copy(pos); p.s.material.color.setHex(color); p.s.material.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
        p.v.set((Math.random() - 0.5) * speed, Math.random() * up * speed, (Math.random() - 0.5) * speed); p.life = 0; p.max = life * (0.7 + Math.random() * 0.6); p.g = gravity; p.size = size; p.grow = grow;
      }
    },
    update(dt) {
      for (const p of pool) {
        if (!p.s.visible) continue; p.life += dt; if (p.life >= p.max) { p.s.visible = false; continue; }
        p.v.y += p.g * dt; p.s.position.addScaledVector(p.v, dt); if (p.s.position.y < 0.02) { p.s.position.y = 0.02; p.v.multiplyScalar(0.5); }
        const k = p.life / p.max; p.s.material.opacity = 1 - k; const sz = p.size * (1 + p.grow * k * 4); p.s.scale.set(sz, sz, 1);
      }
    },
  };
}

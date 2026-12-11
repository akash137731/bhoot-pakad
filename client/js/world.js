// Haveli level: floor, walls, pillars, props and diyas. Textures are drawn on canvases (no image files).
import * as THREE from '../lib/three.module.js';
import { MAP, W, H, TILE, diyaSpots, isSolidTile } from '../shared/map.js';

export const WALL_H = 1.6;

function canvasTex(size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4; return t;
}
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function stoneFloor(g, s) {
  g.fillStyle = '#5a5249'; g.fillRect(0, 0, s, s);
  const n = 4, w = s / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = 70 + rnd() * 30 | 0;
    g.fillStyle = `rgb(${v + 22},${v + 14},${v})`;
    g.fillRect(x * w + 2, y * w + 2, w - 4, w - 4);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`; g.fillRect(x * w + rnd() * w, y * w + rnd() * w, 3, 3); }
  }
  g.strokeStyle = 'rgba(20,14,10,0.7)'; g.lineWidth = 3;
  for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * w, 0); g.lineTo(i * w, s); g.stroke(); g.beginPath(); g.moveTo(0, i * w); g.lineTo(s, i * w); g.stroke(); }
  // cracks
  g.strokeStyle = 'rgba(15,10,8,0.5)'; g.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) { g.beginPath(); let x = rnd() * s, y = rnd() * s; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (rnd() - 0.5) * 40; y += (rnd() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
}
function plasterWall(g, s) {
  const grd = g.createLinearGradient(0, 0, 0, s); grd.addColorStop(0, '#b58f63'); grd.addColorStop(1, '#7d5c3e');
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '40,25,15' : '230,210,170'},${rnd() * 0.08})`; g.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 6, 2 + rnd() * 6); }
  // damp stains near the bottom
  for (let i = 0; i < 5; i++) { const x = rnd() * s; const gr = g.createRadialGradient(x, s, 5, x, s, 40 + rnd() * 60); gr.addColorStop(0, 'rgba(30,35,20,0.35)'); gr.addColorStop(1, 'rgba(30,35,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); }
  // painted border band (haveli style)
  g.fillStyle = '#6d2b1f'; g.fillRect(0, s * 0.12, s, 6); g.fillStyle = '#2f5a55'; g.fillRect(0, s * 0.12 + 8, s, 3);
  g.fillStyle = '#4a2e1c'; g.fillRect(0, s - 14, s, 14);
  g.strokeStyle = 'rgba(20,10,5,0.45)'; g.lineWidth = 1;
  for (let i = 0; i < 4; i++) { g.beginPath(); let x = rnd() * s, y = rnd() * s * 0.8; g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 30; y += rnd() * 25; g.lineTo(x, y); } g.stroke(); }
}

export function buildWorld(scene) {
  const group = new THREE.Group(); scene.add(group);
  // floor
  const floorTex = canvasTex(512, stoneFloor, [W * TILE / 4, H * TILE / 4]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * TILE, H * TILE),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(W * TILE / 2, 0, H * TILE / 2); floor.receiveShadow = true;
  group.add(floor);

  // walls (only faces that border floor matter, but instanced boxes are cheap enough)
  const wallTex = canvasTex(256, plasterWall);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 });
  const topMat = new THREE.MeshStandardMaterial({ color: 0xc2a582, roughness: 1, emissive: 0x1a120a });
  const walls = [];
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (MAP[z][x] === '#') walls.push([x, z]);
  const wallGeo = new THREE.BoxGeometry(TILE, WALL_H, TILE);
  const wallMesh = new THREE.InstancedMesh(wallGeo, [wallMat, wallMat, topMat, topMat, wallMat, wallMat], walls.length);
  const m4 = new THREE.Matrix4();
  walls.forEach(([x, z], i) => { m4.makeTranslation((x + 0.5) * TILE, WALL_H / 2, (z + 0.5) * TILE); wallMesh.setMatrixAt(i, m4); });
  wallMesh.castShadow = true; wallMesh.receiveShadow = true; group.add(wallMesh);

  // carved pillars
  const pil = [];
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (MAP[z][x] === 'P') pil.push([x, z]);
  const pMat = new THREE.MeshStandardMaterial({ color: 0xa88466, roughness: 0.9 });
  const parts = [
    [new THREE.BoxGeometry(1.7, 0.3, 1.7), 0.15], [new THREE.CylinderGeometry(0.5, 0.6, WALL_H - 0.5, 10), WALL_H / 2],
    [new THREE.BoxGeometry(1.4, 0.3, 1.4), WALL_H - 0.15],
  ];
  for (const [geo, y] of parts) {
    const im = new THREE.InstancedMesh(geo, pMat, pil.length);
    pil.forEach(([x, z], i) => { m4.makeTranslation((x + 0.5) * TILE, y, (z + 0.5) * TILE); im.setMatrixAt(i, m4); });
    im.castShadow = true; im.receiveShadow = true; group.add(im);
  }

  // props: clay pots (matka) and a few charpais against walls — decoration only
  const potMat = new THREE.MeshStandardMaterial({ color: 0x8a4a2a, roughness: 0.8 });
  const potGeo = new THREE.SphereGeometry(0.32, 10, 8); potGeo.scale(1, 0.9, 1);
  const spots = [];
  for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
    if (isSolidTile(x, z) || MAP[z][x] !== '.') continue;
    const nWall = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => MAP[z + dz][x + dx] === '#');
    if (nWall.length === 1 && rnd() < 0.16) spots.push([x, z, nWall[0]]);
  }
  const pots = new THREE.InstancedMesh(potGeo, potMat, spots.length);
  spots.forEach(([x, z, [dx, dz]], i) => {
    m4.makeTranslation((x + 0.5 + dx * 0.32) * TILE + (rnd() - 0.5) * 0.4, 0.28, (z + 0.5 + dz * 0.32) * TILE + (rnd() - 0.5) * 0.4);
    pots.setMatrixAt(i, m4);
  });
  pots.castShadow = true; group.add(pots);

  // diyas
  const diyas = diyaSpots.map((s) => makeDiya(scene, s.x, s.z));
  return { group, diyas };
}

const flameTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 40, 2, 32, 36, 30); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,190,80,0.9)'); gr.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(32, 36, 14, 26, 0, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
export const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,200,120,0.8)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();

function makeDiya(scene, x, z) {
  const root = new THREE.Group(); root.position.set(x, 0, z); scene.add(root);
  // stone stand + clay lamp
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.5, 10), new THREE.MeshStandardMaterial({ color: 0x6f6458, roughness: 1 }));
  stand.position.y = 0.25; stand.castShadow = true; root.add(stand);
  const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector2(0.05 + Math.sin(t * Math.PI * 0.55) * 0.3, t * 0.14)); }
  const lamp = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), new THREE.MeshStandardMaterial({ color: 0xa0522d, roughness: 0.7, side: THREE.DoubleSide }));
  lamp.position.y = 0.5; root.add(lamp);
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  flame.scale.set(0.35, 0.55, 1); flame.position.y = 0.88; flame.visible = false; root.add(flame);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0 }));
  glow.scale.set(3.2, 3.2, 1); glow.position.y = 0.8; root.add(glow);
  // progress ring on the floor
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc04a, transparent: true, opacity: 0.85, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.45, 48, 1, 0, 0.001), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; root.add(ring);
  const base = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.45, 48), new THREE.MeshBasicMaterial({ color: 0xffc04a, transparent: true, opacity: 0.12, depthWrite: false }));
  base.rotation.x = -Math.PI / 2; base.position.y = 0.02; root.add(base);
  const light = new THREE.PointLight(0xffa64a, 0, 9, 1.6); light.position.set(0, 1.1, 0); root.add(light);
  let lastP = -1;
  return {
    root, x, z,
    update(v, t) { // v: 0..1 progress, or 1+snuff when lit
      const lit = v >= 1;
      flame.visible = lit;
      const flick = 0.85 + Math.sin(t * 17 + x) * 0.08 + Math.sin(t * 31 + z) * 0.06;
      light.intensity = lit ? 14 * flick * (1 - Math.min(0.8, v - 1)) : 0;
      glow.material.opacity = lit ? 0.55 * flick : 0.0;
      flame.scale.set(0.35 * flick, 0.55 * flick, 1);
      const p = lit ? (v - 1) : v; // when lit, ring shows the ghost's snuffing progress
      ringMat.color.setHex(lit ? 0x8c7bff : 0xffc04a);
      if (Math.abs(p - lastP) > 0.01) {
        lastP = p; ring.geometry.dispose();
        ring.geometry = new THREE.RingGeometry(1.25, 1.45, 48, 1, Math.PI / 2, -Math.max(0.001, p) * Math.PI * 2);
      }
      base.material.opacity = lit ? 0.0 : 0.12 + 0.08 * Math.sin(t * 3);
    },
  };
}

// Low-poly kids and the bhoot (sheet ghost), built from primitives.
import * as THREE from '../lib/three.module.js';

const SHIRTS = [0xe94b3c, 0x2e86de, 0x27ae60, 0xf39c12, 0x9b59b6, 0x16a085, 0xe84393, 0xfdcb6e];
const SKINS = [0xc68a5e, 0xa86f4c, 0xd9a77c, 0x8d5a3b];
const HAIR = [0x1b1410, 0x2b1d14, 0x3a2618];
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };

export function nameSprite(text, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(text, 128, 32); g.fillStyle = color; g.fillText(text, 128, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(2.4, 0.6, 1); s.renderOrder = 10; return s;
}

export function makeKid(id) {
  const h = hash(id);
  const g = new THREE.Group();
  const shirt = new THREE.MeshStandardMaterial({ color: SHIRTS[h % SHIRTS.length], roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: SKINS[(h >> 3) % SKINS.length], roughness: 0.7 });
  const hair = new THREE.MeshStandardMaterial({ color: (h >> 5) % 3 === 0 ? SHIRTS[(h >> 7) % SHIRTS.length] : HAIR[(h >> 5) % HAIR.length], roughness: 0.8 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x2d3436, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.35, 4, 10), shirt); body.position.y = 0.72; g.add(body);
  const legs = [-0.12, 0.12].map((x) => { const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.28, 3, 6), pants); l.position.set(x, 0.26, 0); g.add(l); return l; });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), skin); head.position.y = 1.25; g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.285, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); cap.position.y = 1.27; cap.rotation.x = -0.25; g.add(cap);
  const eyeM = new THREE.MeshBasicMaterial({ color: 0x111111 });
  for (const x of [-0.09, 0.09]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), eyeM); e.position.set(x, 1.28, 0.24); g.add(e); }
  // torch in the right hand
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.3, 3, 6), shirt); arm.position.set(0.3, 0.78, 0.16); arm.rotation.x = Math.PI / 2.4; g.add(arm);
  const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.32, 8), new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.6, roughness: 0.4 }));
  torch.rotation.x = Math.PI / 2; torch.position.set(0.3, 0.8, 0.42); g.add(torch);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.06, 10), new THREE.MeshBasicMaterial({ color: 0xfff1c0 }));
  lens.position.set(0.3, 0.8, 0.585); g.add(lens);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { legs, body, head, torchTip: new THREE.Vector3(0.3, 0.8, 0.6) };
  return g;
}

export function makeGhost() {
  const g = new THREE.Group();
  // sheet: lathe profile with a wavy hem
  const pts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; const y = 2.0 - t * 1.9; const r = t < 0.3 ? Math.sin((t / 0.3) * Math.PI / 2) * 0.48 : 0.48 + (t - 0.3) * 0.32; pts.push(new THREE.Vector2(Math.max(0.001, r), y)); }
  const geo = new THREE.LatheGeometry(pts, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < 0.4) { const a = Math.atan2(pos.getZ(i), pos.getX(i)); pos.setY(i, y + Math.sin(a * 6) * 0.08 * (0.4 - y) / 0.3); } }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xe8ecff, emissive: 0x5b6bb0, emissiveIntensity: 0.35, roughness: 0.6, transparent: true, opacity: 1, side: THREE.DoubleSide, depthWrite: true });
  const sheet = new THREE.Mesh(geo, mat); sheet.castShadow = false; g.add(sheet);
  const black = new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true });
  const eyes = [-0.16, 0.16].map((x) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), black); e.scale.set(1, 1.5, 0.5); e.position.set(x, 1.65, 0.43); g.add(e); return e; });
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), black); mouth.scale.set(0.8, 1.3, 0.4); mouth.position.set(0, 1.35, 0.48); g.add(mouth);
  g.userData = { sheet, mat, black, eyes };
  return g;
}

export function setGhostOpacity(g, o) {
  const u = g.userData; u.mat.opacity = o; u.black.opacity = o; g.visible = o > 0.02;
  u.mat.depthWrite = o > 0.95;
}

// Bhoot Pakad — haveli map + grid helpers (shared by client, server and bots)
export const TILE = 2;
export const MAP = [
  '##########################',
  '#D.....#........#......D.#',
  '#......#...S....#........#',
  '#......#........#..S.....#',
  '###.####...P....####.#####',
  '#........................#',
  '#..P...P....##....P...P..#',
  '#.....#....#..#....#.....#',
  '#D....#....#G.#....#....D#',
  '#.....#....#..#....#.....#',
  '#..P...P...##.#...P...P..#',
  '#........................#',
  '#####.####...S....####.###',
  '#........#........#......#',
  '#..S.....#...P....#......#',
  '#D.......#........#.....D#',
  '#........#........#..S...#',
  '##########################',
];
export const W = MAP[0].length, H = MAP.length;

const solid = [];
export const diyaSpots = [], humanSpawns = [], ghostSpawns = [], pillars = [];
for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
  const c = MAP[z][x];
  solid[z * W + x] = c === '#' || c === 'P';
  const p = { x: (x + 0.5) * TILE, z: (z + 0.5) * TILE };
  if (c === 'D') diyaSpots.push(p);
  if (c === 'S') humanSpawns.push(p);
  if (c === 'G') ghostSpawns.push(p);
  if (c === 'P') pillars.push(p);
}

export function isSolidTile(tx, tz) {
  if (tx < 0 || tz < 0 || tx >= W || tz >= H) return true;
  return solid[tz * W + tx];
}
export const isWallChar = (tx, tz) => tx >= 0 && tz >= 0 && tx < W && tz < H && MAP[tz][tx] === '#';
export const tileOf = (v) => Math.floor(v / TILE);

// Push a circle (radius r) out of solid tiles. Mutates p.
export function collide(p, r) {
  const tx0 = tileOf(p.x - r), tx1 = tileOf(p.x + r), tz0 = tileOf(p.z - r), tz1 = tileOf(p.z + r);
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) {
    if (!isSolidTile(tx, tz)) continue;
    const minx = tx * TILE, maxx = minx + TILE, minz = tz * TILE, maxz = minz + TILE;
    const cx = Math.max(minx, Math.min(p.x, maxx)), cz = Math.max(minz, Math.min(p.z, maxz));
    let dx = p.x - cx, dz = p.z - cz; const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; }
    else { // centre inside the tile: push out along the shortest axis
      const l = p.x - minx, rr = maxx - p.x, t = p.z - minz, b = maxz - p.z, m = Math.min(l, rr, t, b);
      if (m === l) p.x = minx - r; else if (m === rr) p.x = maxx + r; else if (m === t) p.z = minz - r; else p.z = maxz + r;
    }
  }
}

// Line of sight between two points (grid DDA).
export function lineOfSight(ax, az, bx, bz) {
  let tx = tileOf(ax), tz = tileOf(az); const ex = tileOf(bx), ez = tileOf(bz);
  const dx = bx - ax, dz = bz - az;
  const sx = Math.sign(dx), sz = Math.sign(dz);
  const tdx = sx ? Math.abs(TILE / dx) : Infinity, tdz = sz ? Math.abs(TILE / dz) : Infinity;
  let tmx = sx ? ((sx > 0 ? (tx + 1) * TILE - ax : ax - tx * TILE) / Math.abs(dx)) : Infinity;
  let tmz = sz ? ((sz > 0 ? (tz + 1) * TILE - az : az - tz * TILE) / Math.abs(dz)) : Infinity;
  for (let i = 0; i < 64; i++) {
    if (tx === ex && tz === ez) return true;
    if (Math.min(tmx, tmz) > 1) return true;
    if (tmx < tmz) { tmx += tdx; tx += sx; } else { tmz += tdz; tz += sz; }
    if (isSolidTile(tx, tz)) return false;
  }
  return true;
}

// BFS distance field to a target tile (8-way, no corner cutting). Returns Int16Array.
export function flowField(tx, tz) {
  const dist = new Int16Array(W * H).fill(-1);
  if (isSolidTile(tx, tz)) return dist;
  const q = new Int32Array(W * H); let h = 0, t = 0;
  dist[tz * W + tx] = 0; q[t++] = tz * W + tx;
  while (h < t) {
    const i = q[h++], x = i % W, z = (i / W) | 0, d = dist[i];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = x + dx, nz = z + dz;
      if (isSolidTile(nx, nz)) continue;
      if (dx && dz && (isSolidTile(x + dx, z) || isSolidTile(x, z + dz))) continue;
      const j = nz * W + nx; if (dist[j] !== -1) continue;
      dist[j] = d + 1; q[t++] = j;
    }
  }
  return dist;
}

// Direction (unit vector) to follow a flow field from world position.
export function flowDir(field, x, z) {
  const tx = tileOf(x), tz = tileOf(z), here = field[tz * W + tx];
  let best = here < 0 ? 1e9 : here, bx = 0, bz = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const nx = tx + dx, nz = tz + dz;
    if (isSolidTile(nx, nz)) continue;
    if (dx && dz && (isSolidTile(tx + dx, tz) || isSolidTile(tx, tz + dz))) continue;
    const d = field[nz * W + nx];
    if (d >= 0 && d < best) { best = d; bx = nx; bz = nz; }
  }
  if (best === (here < 0 ? 1e9 : here)) return null;
  const gx = (bx + 0.5) * TILE - x, gz = (bz + 0.5) * TILE - z, l = Math.hypot(gx, gz) || 1;
  return { x: gx / l, z: gz / l };
}

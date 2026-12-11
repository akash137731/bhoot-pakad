// Bhoot Pakad — simple bots that keep every room full and lively.
import { flowField, flowDir, tileOf, W, lineOfSight } from './map.js';

const fields = new Map();
function fieldTo(x, z) {
  const key = tileOf(z) * W + tileOf(x);
  let f = fields.get(key);
  if (!f) { f = flowField(tileOf(x), tileOf(z)); fields.set(key, f); }
  return f;
}
const norm = (x, z) => { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; };

function steerTo(p, tx, tz) {
  const d = Math.hypot(tx - p.x, tz - p.z);
  if (d < 2.2 && lineOfSight(p.x, p.z, tx, tz)) return norm(tx - p.x, tz - p.z);
  return flowDir(fieldTo(tx, tz), p.x, p.z) || norm(tx - p.x, tz - p.z);
}

// smooth turning of the torch so bots aren't laser-perfect
function turnAim(p, tx, tz, rate, dt) {
  const want = Math.atan2(tx, tz), cur = Math.atan2(p.input.ax, p.input.az);
  let da = want - cur; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  const a = cur + Math.max(-rate * dt, Math.min(rate * dt, da));
  return { ax: Math.sin(a), az: Math.cos(a) };
}

export function botThink(room, p, dt) {
  const b = p.brain;
  b.t = (b.t || Math.random() * 10) + dt;
  if (p.role === 'human') humanBot(room, p, b, dt); else ghostBot(room, p, b, dt);
}

function humanBot(room, p, b, dt) {
  // perception: bots only "know" about a ghost they could plausibly notice
  let threat = null, td = 1e9;
  for (const g of room.ghosts) {
    if (g.rise > 0) continue;
    const d = Math.hypot(g.x - p.x, g.z - p.z);
    const seen = g.lit || d < 3.2 || (b.mem && b.mem.id === g.id && room.time - b.mem.at < 1.5);
    if (seen && d < td) { threat = g; td = d; }
  }
  if (threat && (threat.lit || td < 3.2)) b.mem = { id: threat.id, at: room.time };

  let mv = { x: 0, z: 0 }, aimTo = null;
  if (threat && td < 8 && threat.stun <= 0) {
    aimTo = { x: threat.x - p.x, z: threat.z - p.z };
    if (td < 2.6) { // too close: run, still pointing the torch back
      const away = norm(p.x - threat.x, p.z - threat.z);
      mv = away;
    } else { // stand and fight: shuffle backwards slowly
      const away = norm(p.x - threat.x, p.z - threat.z);
      mv = { x: away.x * 0.35, z: away.z * 0.35 };
    }
  } else {
    // pick the nearest unlit diya (sticky choice)
    let tgt = room.diyas[b.diya];
    if (!tgt || tgt.lit || b.t - (b.pick || 0) > 12) {
      let best = null, bd = 1e9;
      for (const d of room.diyas) {
        if (d.lit) continue;
        const dd = Math.hypot(d.x - p.x, d.z - p.z) + Math.random() * 6;
        if (dd < bd) { bd = dd; best = d; }
      }
      b.diya = best ? best.i : -1; b.pick = b.t; tgt = best;
    }
    if (tgt) {
      const d = Math.hypot(tgt.x - p.x, tgt.z - p.z);
      if (d > 1.0) mv = steerTo(p, tgt.x, tgt.z);
      // sweep the torch around while working/walking
      const sweep = Math.sin(b.t * 1.7 + p.id.length) * 1.4;
      const base = d > 1.0 ? Math.atan2(mv.x, mv.z) : b.t * 0.9;
      aimTo = { x: Math.sin(base + sweep * (d > 1 ? 0.5 : 1)), z: Math.cos(base + sweep * (d > 1 ? 0.5 : 1)) };
    }
  }
  const a = aimTo ? turnAim(p, aimTo.x, aimTo.z, 5.5, dt) : { ax: p.input.ax, az: p.input.az };
  room.setInput(p.id, { mx: mv.x, mz: mv.z, ax: a.ax, az: a.az });
}

function ghostBot(room, p, b, dt) {
  if (p.stun > 0 || p.rise > 0) { room.setInput(p.id, { mx: 0, mz: 0, ax: p.ax, az: p.az }); return; }
  // retarget every ~1s
  if (!b.next || b.t > b.next) {
    b.next = b.t + 0.8 + Math.random() * 0.6;
    let best = null, bs = 1e9;
    for (const h of room.humans) {
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      const facing = room.inBeam(h, p.x, p.z) ? 7 : 0;
      const diyaBonus = room.diyas.some(dy => !dy.lit && dy.p > 0.35 && Math.hypot(dy.x - h.x, dy.z - h.z) < 2) ? -5 : 0;
      const s = d + facing + diyaBonus + Math.random() * 2;
      if (s < bs) { bs = s; best = h; }
    }
    b.target = best ? best.id : null;
  }
  const h = room.players.get(b.target);
  let mv = { x: 0, z: 0 };
  if (h && h.role === 'human') {
    mv = steerTo(p, h.x, h.z);
    // dodge out of a torch beam: sidestep perpendicular to the beam
    if (p.lit && p.expose > 0.25) {
      for (const hu of room.humans) if (room.inBeam(hu, p.x, p.z)) {
        const side = (b.side = b.side || (Math.random() < 0.5 ? 1 : -1));
        mv = norm(mv.x * 0.4 + -hu.az * side, mv.z * 0.4 + hu.ax * side);
        break;
      }
    } else b.side = 0;
  }
  // unguarded lit diya nearby? go blow it out
  const lit = room.diyas.filter(dy => dy.lit && !room.humans.some(hu => Math.hypot(hu.x - dy.x, hu.z - dy.z) < 3));
  if (lit.length && (!h || Math.hypot(h.x - p.x, h.z - p.z) > 7)) {
    lit.sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z));
    const dy = lit[0];
    mv = Math.hypot(dy.x - p.x, dy.z - p.z) > 0.8 ? steerTo(p, dy.x, dy.z) : { x: 0, z: 0 };
  } else if (!h || h.role !== 'human') {
    // wander between diyas to guard them
    const d = room.diyas[(Math.floor(b.t / 8) + p.id.length) % room.diyas.length];
    mv = steerTo(p, d.x, d.z);
  }
  room.setInput(p.id, { mx: mv.x, mz: mv.z, ax: mv.x || p.ax, az: mv.z || p.az });
}

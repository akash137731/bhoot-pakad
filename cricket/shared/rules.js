// Gully Cricket — ball physics, shot types, map rules and outcomes (shared by browser and server).
// Coordinates: batter's crease at z = 0, bowler releases at z = PITCH, x = sideways.

export const PITCH = 17;
export const STUMP_HALF = 0.17;
export const PACE = [12, 15.5, 19];          // slow / medium / fast (m/s)
export const SPIN = [9.5, 11.5];             // slow / quicker spin
export const RUNUP = 1.1;
export const SHOTS = ['defend', 'normal', 'loft', 'power'];
export const MAPS = {
  gully:  { name: 'Gully',  desc: "Narrow street. Don't break Sharma uncle's window!" },
  chhat:  { name: 'Chhat',  desc: "Rooftop match. Hit the neighbour's roof and you're out." },
  maidan: { name: 'Maidan', desc: 'Big park. Sixes are harder, gaps are wider.' },
  beach:  { name: 'Beach',  desc: 'Soft sand slows the ball. Hit it into the sea for six!' },
};
export const MODES = { '1v1': { players: 2, overs: 1, wickets: 2 }, '2v2': { players: 4, overs: 2, wickets: 2 } };

export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export function clampDelivery(d) {
  const c = (v, a, b) => Math.max(a, Math.min(b, +v || 0));
  const type = d.type === 'spin' ? 'spin' : 'pace';
  return { type, line: c(d.line, -1, 1), length: c(d.length, 0, 1), speed: Math.round(c(d.speed, 0, type === 'spin' ? 1 : 2)), swing: c(d.swing, -1, 1) };
}

export function flight(d) {
  const spin = d.type === 'spin';
  const v = spin ? SPIN[d.speed] : PACE[d.speed];
  const bounceZ = 0.7 + d.length * 6.3;
  const xEnd = d.line * 0.62;
  // pace: swings in the air before the bounce. spin: lands straight, turns after the bounce
  const xBounce = spin ? xEnd - d.swing * 0.5 : xEnd - d.swing * 0.25 * 0.65;
  const xRel = spin ? xBounce : xEnd - d.swing * 0.25;
  const t1 = (PITCH - bounceZ) / v;
  const t2 = bounceZ / (v * (spin ? 0.78 : 0.86));
  return { v, spin, bounceZ, xEnd, xRel, xBounce, t1, t2, T: t1 + t2, heightAtBat: 0.25 + d.length * 1.05, loop: spin ? 1.0 : 0.6 };
}

export function ballPos(d, t, f = flight(d)) {
  if (t <= f.t1) {
    const k = t / f.t1, z = PITCH - (PITCH - f.bounceZ) * k;
    const y = 1.9 * (1 - k) + 0.05 * k + f.loop * Math.sin(Math.PI * k) * (0.35 + 0.4 * (1 - d.length));
    const x = f.xRel + (f.xBounce - f.xRel) * k;
    return { x, y: Math.max(0.05, y), z };
  }
  const k = Math.min(1.6, (t - f.t1) / f.t2), z = f.bounceZ * (1 - k);
  const y = 0.05 + (f.heightAtBat + 0.1) * Math.sin(Math.min(Math.PI * 0.62, k * Math.PI * 0.62)) / Math.sin(Math.PI * 0.62);
  const x = f.xBounce + (f.xEnd - f.xBounce) * k;
  return { x, y, z };
}

// Timing windows (seconds either side of the perfect moment). Each kind of ball has its own feel:
// fast pace is the tightest, swing makes it harder, flighted spin is the most forgiving but big turn tightens it.
export function windows(d, dir, mode = 'normal') {
  let m = 1;
  const sw = Math.abs(d.swing);
  if (d.type === 'spin') {
    m *= d.speed ? 1.0 : 1.12;                 // quicker spin vs flighted spin
    if (sw > 0.5) m *= 0.84; else if (sw > 0.2) m *= 0.93;   // big turn off the pitch
  } else {
    m *= [1.12, 0.94, 0.76][d.speed];          // slow / medium / fast
    if (sw > 0.6) m *= 0.82; else if (sw > 0.25) m *= 0.91;  // late swing
  }
  if (d.length < 0.18) m *= 0.78; else if (d.length > 0.78) m *= 1.06;   // yorker / short ball
  if ((d.line > 0.35 && dir < 0) || (d.line < -0.35 && dir > 0)) m *= 0.85;
  if (Math.abs(d.line) > 0.85) m *= 0.8;
  if (mode === 'defend') m *= 1.6; else if (mode === 'power') m *= 0.75;
  return { perfect: 0.056 * m, good: 0.115 * m, edge: 0.18 * m };
}

export const RESULT = {
  six:    { runs: 6, out: false, text: 'CHHAKKA! 6',          sub: 'Out of the ground!' },
  four:   { runs: 4, out: false, text: 'CHAUKA! 4',           sub: 'Along the ground' },
  three:  { runs: 3, out: false, text: '3 RUNS',              sub: 'Good running!' },
  two:    { runs: 2, out: false, text: '2 RUNS',              sub: 'Placed into the gap' },
  one:    { runs: 1, out: false, text: '1 RUN',               sub: 'Quick single' },
  block:  { runs: 0, out: false, text: 'SOLID DEFENCE 🛡️',    sub: 'Not getting through that' },
  dot:    { runs: 0, out: false, text: 'DOT BALL',            sub: 'Beaten!' },
  wide:   { runs: 1, out: false, text: 'WIDE +1',             sub: 'Bowl it again', extra: true },
  bowled: { runs: 0, out: true,  text: 'BOWLED!',             sub: 'Stumps everywhere' },
  window: { runs: 0, out: true,  text: 'KAANCH TOOTA! OUT',   sub: "Sharma uncle's window is gone" },
  roof:   { runs: 0, out: true,  text: 'PADOS KI CHHAT! OUT', sub: "Ball's on the neighbour's roof" },
  caught: { runs: 0, out: true,  text: 'CAUGHT! OUT',         sub: 'Taken in the deep' },
  dog:    { runs: 0, out: true,  text: 'KAALU NE PAKDA! OUT', sub: 'The dog takes a sharp catch' },
  runout: { runs: 0, out: true,  text: 'RUN OUT!',            sub: 'Too greedy!' },
};
// funny places a six can land (same on every client: chosen by the server)
export const FUNS = {
  aunty: { text: 'AUNTY KE KAPDE! 6',   sub: 'Straight into the washing line', yell: 'Arre! Abhi toh dhoye the kapde! Kisne maara ye? 😡' },
  car:   { text: 'CAR PE LAGI! 6',      sub: 'Right on the bonnet',            yell: 'Oye! Meri nayi gaadi! Paise kaun dega ab? 🚗💢' },
  chai:  { text: 'CHAI MEIN GIRI! 6',   sub: "Uncle's chai is ruined",         yell: 'Kiska ladka hai ye? Meri chai gira di! ☕😤' },
};
const FUN_MAP = { gully: ['aunty', 'car', 'chai'], chhat: ['aunty', 'chai'], maidan: ['car', 'chai'], beach: ['chai', 'aunty'] };
const SUBS = { beach: { six: 'Samundar mein!' }, maidan: { six: 'Into the trees!' }, chhat: { six: 'Over the rooftops!' } };

// shot = null or { t, dir: -1|0|1, mode: 'defend'|'normal'|'loft'|'power' }
export function resolve(d, shot, rand, map = 'gully') {
  const f = flight(d);
  const onStumps = Math.abs(f.xEnd) < STUMP_HALF + 0.05;
  const isWide = Math.abs(d.line) > 0.88;
  const mode = shot ? (SHOTS.includes(shot.mode) ? shot.mode : shot.loft ? 'loft' : 'normal') : null;
  let kind, quality = 'miss', e = null;
  if (shot) {
    e = shot.t - f.T;
    const w = windows(d, shot.dir, mode), a = Math.abs(e);
    if (a <= w.perfect) quality = 'perfect'; else if (a <= w.good) quality = 'good'; else if (a <= w.edge) quality = 'edge';
  }
  const r = rand();
  const straightOut = map === 'gully' ? 'window' : map === 'chhat' ? 'roof' : null;
  if (quality === 'miss') kind = onStumps ? 'bowled' : isWide ? 'wide' : 'dot';
  else if (mode === 'defend') kind = quality === 'edge' ? (r < 0.15 ? 'dog' : r < 0.6 ? 'one' : 'block') : r < 0.2 ? 'one' : 'block';
  else if (mode === 'power') {
    if (quality === 'perfect') kind = straightOut && shot.dir === 0 && r < 0.3 ? straightOut : 'six';
    else if (quality === 'good') kind = r < (map === 'maidan' ? 0.3 : 0.45) ? 'six' : r < 0.8 ? 'caught' : 'four';
    else kind = r < 0.4 ? 'caught' : r < 0.6 ? 'dog' : 'one';
  } else if (mode === 'loft') {
    if (quality === 'perfect') kind = straightOut && shot.dir === 0 && r < 0.25 ? straightOut : (map === 'maidan' && r < 0.3 ? 'four' : 'six');
    else if (quality === 'good') kind = r < 0.3 ? 'caught' : r < (map === 'maidan' ? 0.45 : 0.62) ? 'six' : 'four';
    else kind = r < 0.35 ? 'dog' : 'one';
  } else { // normal, along the ground
    if (quality === 'perfect') kind = 'four';
    else if (quality === 'good') kind = r < 0.25 ? 'one' : r < 0.6 ? 'two' : r < 0.75 ? 'three' : 'four';
    else kind = r < 0.35 ? 'dog' : 'one';
  }
  if (map === 'beach' && kind === 'four' && rand() < 0.3) kind = 'two';        // the sand slows it
  if (map === 'maidan' && kind === 'two' && rand() < 0.3) kind = 'three';      // bigger gaps
  const early = e !== null && e < 0;
  let angle = shot ? shot.dir * 38 + (early ? -8 : 8) * (quality === 'perfect' ? 0.3 : 1) + (rand() - 0.5) * 14 : 0;
  if (kind === 'dog') angle = 180 + (rand() - 0.5) * 30;
  if (kind === 'window' || kind === 'roof') angle = (rand() - 0.5) * 6;
  const fun = kind === 'six' && rand() < 0.55 ? FUN_MAP[map][(rand() * FUN_MAP[map].length) | 0] : null;
  if (fun) return { kind, quality, mode, fun, e: e === null ? null : Math.round(e * 1000) / 1000, angle: 0, loft: true, ...RESULT.six, text: FUNS[fun].text, sub: FUNS[fun].sub };
  const base = RESULT[kind];
  const sub = (SUBS[map] && SUBS[map][kind]) || base.sub;
  return { kind, quality, mode, e: e === null ? null : Math.round(e * 1000) / 1000, angle: Math.round(angle), loft: mode === 'loft' || mode === 'power', ...base, sub, text: mode === 'power' && kind === 'six' ? 'MAXIMUM! 💥 6' : base.text };
}

// ---- bots ----
export function botDelivery(rand, skill = 0.6, type) {
  type = type || (rand() < 0.4 ? 'spin' : 'pace');
  const line = (rand() - 0.5) * (1.4 - skill * 0.6);
  const lens = type === 'spin' ? [0.3, 0.45, 0.55, 0.65] : [0.08, 0.35, 0.5, 0.65, 0.9];
  return clampDelivery({ type, line, length: lens[(rand() * lens.length) | 0] + (rand() - 0.5) * 0.08, speed: (rand() * (type === 'spin' ? 2 : 3)) | 0, swing: (rand() - 0.5) * (type === 'spin' ? 1.6 : 1.2) });
}
export function botShot(d, rand, skill = 0.6, need = null) {
  const f = flight(d);
  if (Math.abs(d.line) > 0.85 && rand() < 0.7) return null;
  const g = (rand() + rand() + rand() - 1.5) / 1.5;
  const err = g * (0.44 - skill * 0.12);
  const dir = d.line > 0.35 ? (rand() < 0.7 ? 1 : 0) : d.line < -0.35 ? (rand() < 0.7 ? -1 : 0) : [-1, 0, 1][(rand() * 3) | 0];
  const r = rand();
  const aggressive = need !== null && need > 1.6;   // chasing hard
  const mode = d.length < 0.18 && r < 0.5 ? 'defend' : aggressive ? (r < 0.5 ? 'power' : 'loft') : r < 0.12 ? 'defend' : r < 0.55 ? 'normal' : r < 0.85 ? 'loft' : 'power';
  return { t: f.T + err, dir, mode };
}

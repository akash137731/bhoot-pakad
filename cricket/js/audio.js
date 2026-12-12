// Procedural sound: street ambience, bat crack, crowd, glass, dog, stumps.
let ctx = null, master = null, muted = false, userMuted = false;
function noiseBuf(sec) { const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
export function unlockAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.gain.value = muted || userMuted ? 0 : 0.8; master.connect(ctx.destination);
  const s = ctx.createBufferSource(); s.buffer = noiseBuf(3); s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; const g = ctx.createGain(); g.gain.value = 0.05;
  s.connect(f); f.connect(g); g.connect(master); s.start();
  // distant street life: birds and the odd far-away horn
  const life = () => { if (ctx && !muted && !userMuted) { const t = ctx.currentTime, r = Math.random();
    if (r < 0.6) for (let i = 0; i < 3; i++) tone('sine', 2600 + Math.random() * 900, t + i * 0.11, 0.01, 0.025, 0.07, 3400);
    else if (r < 0.8) { tone('square', 330, t, 0.02, 0.012, 0.3); tone('square', 415, t, 0.02, 0.008, 0.3); }
    else noise(t, 0.6, 700, 0.02, 'bandpass', 0.7); }
    setTimeout(life, 5000 + Math.random() * 9000); };
  setTimeout(life, 4000);
}
const apply = () => master && master.gain.setTargetAtTime(muted || userMuted ? 0 : 0.8, ctx.currentTime, 0.05);
export function setPortalMute(m) { muted = m; apply(); }
export const isMuted = () => muted || userMuted;
export function toggleUserMute() { userMuted = !userMuted; apply(); return userMuted; }
function env(g, t, a, p, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(p, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function tone(type, f0, t, a, p, d, f1) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + a + d); env(g, t, a, p, d); o.connect(g); g.connect(master); o.start(t); o.stop(t + a + d + 0.05); }
function noise(t, dur, freq, p, type = 'bandpass', q = 1) { const s = ctx.createBufferSource(); s.buffer = noiseBuf(dur + 0.1); const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); env(g, t, 0.005, p, dur); s.connect(f); f.connect(g); g.connect(master); s.start(t); }
export const sfx = {
  bat(power = 1) { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.08, 1800, 0.7 * power, 'bandpass', 2); tone('triangle', 900, t, 0.002, 0.25 * power, 0.12, 300); },
  edge() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.05, 3000, 0.3, 'highpass'); },
  bounce() { if (!ctx) return; tone('sine', 220, ctx.currentTime, 0.002, 0.12, 0.08, 120); },
  stumps() { if (!ctx) return; const t = ctx.currentTime; [0, 0.06, 0.13].forEach((d) => { noise(t + d, 0.12, 900, 0.4, 'bandpass', 3); tone('square', 500 - d * 900, t + d, 0.002, 0.08, 0.1); }); },
  glass() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.9, 5000, 0.7, 'highpass'); for (let i = 0; i < 8; i++) tone('sine', 2500 + Math.random() * 3000, t + Math.random() * 0.5, 0.002, 0.08, 0.15); },
  dog() { if (!ctx) return; const t = ctx.currentTime; [0, 0.22].forEach((d) => { tone('sawtooth', 380, t + d, 0.01, 0.25, 0.12, 180); noise(t + d, 0.1, 700, 0.15); }); },
  cheer(big = 1) { if (!ctx) return; const t = ctx.currentTime; noise(t, 1.6 * big, 1400, 0.35 * big, 'bandpass', 0.6); noise(t + 0.1, 1.2 * big, 2600, 0.2 * big, 'bandpass', 0.8); },
  groan() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.9, 500, 0.25, 'lowpass'); tone('sawtooth', 220, t, 0.05, 0.08, 0.7, 110); },
  whoosh() { if (!ctx) return; noise(ctx.currentTime, 0.25, 800, 0.15, 'bandpass', 0.5); },
  click() { if (!ctx) return; tone('sine', 660, ctx.currentTime, 0.002, 0.08, 0.08); },
  win() { if (!ctx) return; const t = ctx.currentTime; [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, t + i * 0.12, 0.01, 0.2, 0.45)); },
  horn() { if (!ctx) return; const t = ctx.currentTime; [0, 0.32].forEach((d) => { tone('square', 415, t + d, 0.01, 0.12, 0.24); tone('square', 520, t + d, 0.01, 0.08, 0.24); }); },
  alarm() { if (!ctx) return; const t = ctx.currentTime; for (let i = 0; i < 6; i++) tone('square', i % 2 ? 900 : 1300, t + 0.6 + i * 0.18, 0.01, 0.06, 0.15); },
  splash() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.35, 900, 0.35, 'lowpass'); noise(t + 0.03, 0.5, 2400, 0.12, 'bandpass', 0.7); },
  cup() { if (!ctx) return; const t = ctx.currentTime; tone('sine', 1800, t, 0.002, 0.12, 0.2, 1500); noise(t + 0.05, 0.3, 1200, 0.15, 'bandpass', 2); },
  run() { if (!ctx) return; const t = ctx.currentTime; for (let i = 0; i < 4; i++) noise(t + i * 0.13, 0.05, 400, 0.15, 'lowpass'); },
  lose() { if (!ctx) return; const t = ctx.currentTime; [392, 330, 262].forEach((f, i) => tone('triangle', f, t + i * 0.18, 0.01, 0.15, 0.4)); },
};

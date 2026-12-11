// Procedural sound (no audio files): wind, heartbeat, thunder, chimes, tag sting.
let ctx = null, master = null, windGain = null, muted = false, userMuted = false, hbNext = 0;

function noiseBuffer(sec) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
export function unlockAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.gain.value = muted || userMuted ? 0 : 0.8; master.connect(ctx.destination);
  // wind bed
  const src = ctx.createBufferSource(); src.buffer = noiseBuffer(4); src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.7;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09; const lg = ctx.createGain(); lg.gain.value = 260;
  lfo.connect(lg); lg.connect(f.frequency); lfo.start();
  windGain = ctx.createGain(); windGain.gain.value = 0.11;
  src.connect(f); f.connect(windGain); windGain.connect(master); src.start();
}
function applyMute() { if (master) master.gain.setTargetAtTime(muted || userMuted ? 0 : 0.8, ctx.currentTime, 0.05); }
export function setPortalMute(m) { muted = m; applyMute(); }
export function toggleUserMute() { userMuted = !userMuted; applyMute(); return userMuted; }
export const isUserMuted = () => userMuted;

function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function tone(type, freq, t, a, peak, d, freqEnd) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + a + d);
  env(g, t, a, peak, d); o.connect(g); g.connect(master); o.start(t); o.stop(t + a + d + 0.05);
}
function noise(t, dur, freq, peak, type = 'lowpass') {
  const s = ctx.createBufferSource(); s.buffer = noiseBuffer(dur + 0.1);
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = ctx.createGain(); env(g, t, 0.01, peak, dur); s.connect(f); f.connect(g); g.connect(master); s.start(t);
}

export const sfx = {
  thunder() { if (!ctx) return; const t = ctx.currentTime + 0.35; noise(t, 2.2, 180, 0.9); noise(t + 0.05, 0.4, 900, 0.3); },
  diya() { if (!ctx) return; const t = ctx.currentTime; [523, 659, 784, 1046].forEach((f, i) => tone('sine', f, t + i * 0.07, 0.01, 0.18, 0.6)); },
  snuff() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.5, 1200, 0.25, 'highpass'); tone('sine', 400, t, 0.01, 0.12, 0.5, 120); },
  tag() { if (!ctx) return; const t = ctx.currentTime; tone('sawtooth', 700, t, 0.01, 0.25, 0.7, 90); noise(t, 0.4, 2500, 0.2, 'bandpass'); },
  stun() { if (!ctx) return; const t = ctx.currentTime; tone('square', 1200, t, 0.005, 0.08, 0.25, 300); tone('sine', 220, t, 0.01, 0.2, 0.5, 660); },
  win() { if (!ctx) return; const t = ctx.currentTime; [392, 523, 659, 784].forEach((f, i) => tone('triangle', f, t + i * 0.12, 0.01, 0.2, 0.5)); },
  lose() { if (!ctx) return; const t = ctx.currentTime; [330, 262, 196].forEach((f, i) => tone('sawtooth', f, t + i * 0.2, 0.02, 0.12, 0.5)); },
  go() { if (!ctx) return; const t = ctx.currentTime; tone('sine', 880, t, 0.01, 0.2, 0.3); },
  tick() { if (!ctx) return; tone('square', 1400, ctx.currentTime, 0.002, 0.05, 0.05); },
  click() { if (!ctx) return; tone('sine', 660, ctx.currentTime, 0.002, 0.08, 0.08); },
};

// call every frame: closeness 0..1 → heartbeat speed/volume
export function heartbeat(close) {
  if (!ctx || close <= 0.01) return;
  const now = ctx.currentTime; if (now < hbNext) return;
  const period = 1.0 - 0.55 * close; hbNext = now + period;
  const v = 0.15 + 0.35 * close;
  tone('sine', 60, now, 0.01, v, 0.12, 40); tone('sine', 55, now + 0.16, 0.01, v * 0.8, 0.12, 38);
}

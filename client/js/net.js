// Two transports with one interface:
//   LocalNet — the whole room runs in this tab (instant play vs bots, works offline)
//   WsNet    — online room on the game server (quick match or private room with friends)
import { Room } from '../shared/sim.js';
import { SERVER_URL } from './config.js';

export function serverUrl() {
  if (window.BHOOT_SERVER) return window.BHOOT_SERVER;
  if (SERVER_URL) return SERVER_URL;
  // served by our own dev server → same host
  if (location.protocol.startsWith('http') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.port === '8790')
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  return null;
}

// Free servers sleep when idle: ping /health early so it is awake by the time the player taps Play.
export function wakeServer() {
  const u = serverUrl(); if (!u) return;
  const h = u.replace(/^ws/, 'http').replace(/\/ws$/, '/health');
  try { fetch(h, { mode: 'cors', cache: 'no-store' }).catch(() => {}); } catch (e) { /* */ }
}

export class LocalNet {
  constructor(name) {
    this.online = false; this.code = null;
    this.room = new Room();
    this.room.addPlayer('me', name);
    this.myId = 'me'; this.cb = null; this.paused = false;
    this.acc = 0; this.last = performance.now();
    this.timer = setInterval(() => this.tick(), 1000 / 30);
  }
  tick() {
    const now = performance.now(); let dt = (now - this.last) / 1000; this.last = now;
    if (this.paused) return;
    dt = Math.min(dt, 0.25); this.acc += dt;
    while (this.acc >= 1 / 30) { this.room.step(1 / 30); this.acc -= 1 / 30; }
    this.cb && this.cb(this.room.snapshot());
  }
  onSnap(cb) { this.cb = cb; }
  sendInput(inp) { this.room.setInput('me', inp); }
  setPaused(p) { this.paused = p; this.last = performance.now(); }
  close() { clearInterval(this.timer); }
}

export class WsNet {
  // mode: 'quick' | 'create' | 'join'
  static connect(name, mode, code, timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      const url = serverUrl(); if (!url) return reject(new Error('no server'));
      let ws; try { ws = new WebSocket(url); } catch (e) { return reject(e); }
      const to = setTimeout(() => { try { ws.close(); } catch (e) { /* */ } reject(new Error('timeout')); }, timeoutMs);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, mode, code }));
      ws.onerror = () => { clearTimeout(to); reject(new Error('ws error')); };
      ws.onmessage = (m) => {
        const msg = JSON.parse(m.data);
        if (msg.t === 'welcome') { clearTimeout(to); resolve(new WsNet(ws, msg)); }
        else if (msg.t === 'error') { clearTimeout(to); ws.close(); reject(new Error(msg.msg || 'error')); }
      };
    });
  }
  constructor(ws, w) {
    this.ws = ws; this.online = true; this.myId = w.id; this.code = w.code; this.cb = null; this.onClose = null;
    this.lastSend = 0; this.pending = null;
    ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.t === 's' && this.cb) this.cb(msg.s); };
    ws.onclose = () => { this.closed = true; this.onClose && this.onClose(); };
  }
  onSnap(cb) { this.cb = cb; }
  sendInput(inp) {
    const now = performance.now();
    this.pending = inp;
    if (now - this.lastSend < 45 || this.ws.readyState !== 1) return;
    this.lastSend = now;
    const r = (v) => Math.round(v * 100) / 100;
    this.ws.send(JSON.stringify({ t: 'i', mx: r(inp.mx), mz: r(inp.mz), ax: r(inp.ax), az: r(inp.az) }));
  }
  setPaused() { /* online rooms keep running */ }
  close() { this.onClose = null; try { this.ws.close(); } catch (e) { /* */ } }
}

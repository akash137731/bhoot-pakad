// LocalNet: match vs a bot in this tab. WsNet: online match on the game server.
import { Match } from '../shared/match.js';
import { SERVER_URL } from './config.js';

export function serverUrl() {
  if (window.CRICKET_SERVER !== undefined) return window.CRICKET_SERVER;
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.port === '8790') return 'ws://' + location.host + '/ws';
  return SERVER_URL;
}
export function wakeServer() {
  const u = serverUrl(); if (!u) return;
  try { fetch(u.replace(/^ws/, 'http').replace(/\/ws$/, '/health'), { cache: 'no-store' }).catch(() => {}); } catch (e) { /* */ }
}

export class LocalNet {
  constructor(name, opts = {}) {
    this.online = false; this.code = null; this.myId = 'me';
    this.m = new Match(opts); this.m.addPlayer('me', name); this.m.fillBots();
    this.cb = null; this.paused = false; this.last = performance.now(); this.acc = 0;
    this.timer = setInterval(() => this.tick(), 1000 / 30);
  }
  tick() {
    const now = performance.now(); let dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    if (this.paused) return;
    this.acc += dt; while (this.acc >= 1 / 30) { this.m.step(1 / 30); this.acc -= 1 / 30; }
    this.cb && this.cb(this.m.snapshot());
  }
  onSnap(cb) { this.cb = cb; }
  send(msg) { this.m.setInput('me', msg); }
  setPaused(p) { this.paused = p; this.last = performance.now(); }
  close() { clearInterval(this.timer); }
}

export class WsNet {
  static connect(name, mode, code, timeoutMs = 8000, opts = {}) {
    return new Promise((resolve, reject) => {
      const url = serverUrl(); if (!url) return reject(new Error('no server'));
      let ws; try { ws = new WebSocket(url); } catch (e) { return reject(e); }
      const to = setTimeout(() => { try { ws.close(); } catch (e) { /* */ } reject(new Error('timeout')); }, timeoutMs);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', game: 'cricket', name, mode, code, cmode: opts.mode, map: opts.map, overs: opts.overs }));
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
    ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.t === 's' && this.cb) this.cb(msg.s); };
    ws.onclose = () => { this.onClose && this.onClose(); };
  }
  onSnap(cb) { this.cb = cb; }
  send(msg) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(msg)); }
  setPaused() { /* online keeps going */ }
  close() { this.onClose = null; try { this.ws.close(); } catch (e) { /* */ } }
}

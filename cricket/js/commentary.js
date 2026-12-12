// Commentator: short Hinglish lines spoken with the browser's built-in voice (Web Speech API).
import { isMuted } from './audio.js';

const LINES = {
  six: ["That's a six!", 'Here is a six! Out of the ground!', 'Kya shot hai! Six!', 'Maximum! What a hit!', 'Into the crowd! Six runs!'],
  power: ['BOOM! Power shot! Six!', 'He has smashed that! Maximum!'],
  four: ["That's four!", 'Cracking shot! Four runs!', 'Chauka! Raced away!', 'Beautiful timing, four!'],
  three: ['They run three! Great running!'],
  two: ['Two runs.', 'Come back for two!'],
  one: ['Just a single.', 'Quick single.', 'One run.'],
  block: ['Solid defence.', 'Blocked! Rahul Dravid style.', 'Nothing doing there.'],
  dot: ['Beaten! Dot ball.', 'Swing and a miss!', 'Played and missed!'],
  wide: ['Wide ball!', "That's too wide."],
  bowled: ['Bowled him! Timber!', 'Clean bowled! Stumps everywhere!'],
  caught: ['Up in the air... and taken!', 'Caught! What a catch!'],
  dog: ['The dog has caught it! Unbelievable!', 'Kaalu takes a blinder! Out!'],
  window: ['Oh no! Through the window! Run, kids, run!', 'Glass is broken! Sharma uncle is coming!'],
  roof: ["Oh no, it's on the neighbour's roof! Out!", 'Ball gone to the pados ki chhat. Out!'],
  runout: ['Run out! Too greedy!', 'Direct hit! He is gone!'],
  bonus: ['They steal an extra run!', 'Sharp running!'],
  aunty: ["Oh ho! Right into aunty's washing!", 'Six! But the clean clothes are ruined!'],
  car: ['Six! And it has hit the car! Somebody is not happy!', 'Bang on the bonnet! Six!'],
  chai: ["Six! Straight into uncle's chai!", 'Six! Uncle has lost his chai!'],
  win: ['What a match! Well played!'],
};
const YELL = { aunty: { pitch: 1.7, rate: 1.15 }, car: { pitch: 0.7, rate: 1.1 }, chai: { pitch: 0.6, rate: 1.0 } };

let on = true, voice = null, hiVoice = null;
try { on = localStorage.getItem('gully_comm') !== '0'; } catch (e) { /* */ }
const ok = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
function pickVoices() {
  if (!ok()) return; const vs = speechSynthesis.getVoices(); if (!vs.length) return;
  voice = vs.find((v) => /en-IN/i.test(v.lang)) || vs.find((v) => /en-GB/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || vs[0];
  hiVoice = vs.find((v) => /hi-IN/i.test(v.lang)) || voice;
}
if (ok()) { pickVoices(); speechSynthesis.onvoiceschanged = pickVoices; }

function say(text, o = {}) {
  if (!on || isMuted() || !ok()) return;
  try {
    if (!o.queue) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = o.hindi ? hiVoice : voice; if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = o.rate || 1.12; u.pitch = o.pitch || 1.05; u.volume = 1;
    speechSynthesis.speak(u);
  } catch (e) { /* */ }
}
const pick = (a) => a[(Math.random() * a.length) | 0];
export function commentate(r) {
  const key = r.fun || (r.kind === 'six' && r.mode === 'power' ? 'power' : r.kind);
  if (LINES[key]) say(pick(LINES[key]));
}
export function commentLine(key) { if (LINES[key]) say(pick(LINES[key]), { queue: true }); }
export function yell(fun, text) { const y = YELL[fun] || {}; say(text.replace(/[^\p{L}\p{N} !?,.']/gu, ''), { queue: true, hindi: true, ...y }); }
export function commentaryOn() { return on; }
export function toggleCommentary() { on = !on; try { localStorage.setItem('gully_comm', on ? '1' : '0'); } catch (e) { /* */ } if (!on && ok()) speechSynthesis.cancel(); return on; }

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
const LINES_HI = {
  six: ['छक्का! क्या शॉट है!', 'ये गया बाहर! छह रन!', 'शानदार छक्का!'],
  power: ['धमाकेदार! पावर शॉट, छक्का!', 'उड़ा दिया! छक्का!'],
  four: ['चौका! बढ़िया शॉट!', 'चार रन! गेंद सीमा के पार!'],
  three: ['तीन रन! बढ़िया दौड़!'],
  two: ['दो रन।', 'दो रन ले लिए!'],
  one: ['एक रन।', 'सिंगल ले लिया।'],
  block: ['बढ़िया डिफेंस।', 'रोक दिया!'],
  dot: ['बीट हो गए! डॉट बॉल।', 'हवा में बल्ला!'],
  wide: ['वाइड बॉल!'],
  bowled: ['बोल्ड! डंडे उड़ गए!', 'क्लीन बोल्ड!'],
  caught: ['हवा में... और कैच! आउट!', 'कैच पकड़ लिया! आउट!'],
  dog: ['कालू ने कैच पकड़ लिया! आउट!'],
  window: ['अरे बाप रे! खिड़की टूट गई! भागो!', 'कांच टूट गया! शर्मा अंकल आ रहे हैं!'],
  roof: ['गेंद पड़ोसी की छत पे! आउट!'],
  runout: ['रन आउट! लालच भारी पड़ा!'],
  bonus: ['एक रन और चुरा लिया!', 'तेज़ दौड़!'],
  aunty: ['छक्का! पर आंटी के कपड़े गंदे हो गए!'],
  car: ['छक्का! और गेंद सीधी गाड़ी पे!'],
  chai: ['छक्का! अंकल की चाय में गिर गई!'],
  win: ['क्या मैच था! बहुत खूब!'],
};
// what the angry people say, written in Hindi so a Hindi voice reads it naturally
const YELL_HI = {
  aunty: 'अरे! अभी तो धोए थे कपड़े! किसने मारा?',
  car: 'ओए! मेरी नई गाड़ी! पैसे कौन देगा?',
  chai: 'किसका लड़का है ये? मेरी चाय गिरा दी!',
  window: 'कौन है? बॉल वापस नहीं मिलेगी!',
  roof: 'फिर से मेरी छत पे? बॉल गई!',
};
const YELL = { window: { pitch: 0.6, rate: 1.0 }, roof: { pitch: 0.8, rate: 1.05 }, aunty: { pitch: 1.7, rate: 1.15 }, car: { pitch: 0.7, rate: 1.1 }, chai: { pitch: 0.6, rate: 1.0 } };

let lang = 'en', voice = null, hiVoice = null;   // 'hi' | 'en' | 'off'
try { const v = localStorage.getItem('gully_comm'); if (v === 'off' || v === '0') lang = 'off'; } catch (e) { /* */ }
const on = () => lang !== 'off';
const hindi = () => false;   // commentator speaks English; the angry people are real Hindi recordings
const ok = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
function pickVoices() {
  if (!ok()) return; const vs = speechSynthesis.getVoices(); if (!vs.length) return;
  voice = vs.find((v) => /en-IN/i.test(v.lang)) || vs.find((v) => /en-GB/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || vs[0];
  hiVoice = vs.find((v) => /hi[-_]IN/i.test(v.lang)) || null;
}
if (ok()) { pickVoices(); speechSynthesis.onvoiceschanged = pickVoices; }

function say(text, o = {}) {
  if ((!on() && !o.force) || isMuted() || !ok()) return;
  try {
    if (!o.queue) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = o.hindi && hiVoice ? hiVoice : voice; if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = o.rate || 1.12; u.pitch = o.pitch || 1.05; u.volume = 1;
    speechSynthesis.speak(u);
  } catch (e) { /* */ }
}
const pick = (a) => a[(Math.random() * a.length) | 0];
export function commentate(r) {
  const key = r.fun || (r.kind === 'six' && r.mode === 'power' ? 'power' : r.kind);
  const L = hindi() ? LINES_HI : LINES;
  if (L[key]) say(pick(L[key]), { hindi: hindi() });
}
export function commentLine(key) { const L = hindi() ? LINES_HI : LINES; if (L[key]) say(pick(L[key]), { queue: true, hindi: hindi() }); }
// recorded Hindi lines (made with Google AI Studio text-to-speech): voice/<key>.mp3
const CLIP = {}, lastYell = {};
for (const k of ['aunty', 'car', 'chai', 'window', 'roof']) { try { const a = new Audio(`voice/${k}.mp3`); a.preload = 'auto'; CLIP[k] = a; } catch (e) { /* */ } }
export function yell(key, text) {
  if (isMuted()) return;
  const now = performance.now(); if (now - (lastYell[key] || -1e9) < 3000) return; lastYell[key] = now;
  const a = CLIP[key];
  if (a) {
    try { if (ok()) speechSynthesis.cancel(); a.currentTime = 0; a.volume = 1; const p = a.play(); if (p) p.catch(() => fallback(key, text)); return; } catch (e) { /* */ }
  }
  fallback(key, text);
}
function fallback(key, text) {
  const y = YELL[key] || {};
  if (hiVoice && YELL_HI[key]) say(YELL_HI[key], { queue: true, hindi: true, ...y, force: true });
  else say(text.replace(/[^\p{L}\p{N} !?,.']/gu, ''), { queue: true, ...y, force: true });
}
export function commentaryLang() { return lang; }
export function commentaryOn() { return on(); }
export function toggleCommentary() {
  lang = lang === 'off' ? 'en' : 'off';
  try { localStorage.setItem('gully_comm', lang); } catch (e) { /* */ }
  if (!on() && ok()) speechSynthesis.cancel();
  return lang;
}
export function hasHindiVoice() { return !!hiVoice; }

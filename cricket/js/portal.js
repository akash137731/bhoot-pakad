// Thin, failure-proof wrapper around the CrazyGames HTML5 v3 SDK.
// Everywhere else (itch, localhost) every call is a harmless no-op.
let sdk = null, env = 'disabled';
const muteListeners = [];

export async function initPortal() {
  try {
    const S = window.CrazyGames && window.CrazyGames.SDK;
    if (!S) return env;
    await S.init();
    sdk = S; env = S.environment || 'disabled';
    try {
      S.game.addSettingsChangeListener && S.game.addSettingsChangeListener((s) => {
        for (const f of muteListeners) f(!!(s && s.muteAudio));
      });
    } catch (e) { /* optional */ }
  } catch (e) { sdk = null; env = 'disabled'; }
  return env;
}
const on = () => sdk && (env === 'crazygames' || env === 'local');
const safe = (fn) => { try { if (on()) return fn(); } catch (e) { /* ignore */ } };

export const portalEnv = () => env;
export const loadingStart = () => safe(() => sdk.game.loadingStart());
export const loadingStop = () => safe(() => sdk.game.loadingStop());
export const gameplayStart = () => safe(() => sdk.game.gameplayStart());
export const gameplayStop = () => safe(() => sdk.game.gameplayStop());
export const happytime = () => safe(() => sdk.game.happytime());
export const onMuteSetting = (f) => muteListeners.push(f);
export const isMutedBySettings = () => !!safe(() => sdk.game.settings && sdk.game.settings.muteAudio);

export function midgameAd(onStart, onEnd) {
  if (!on()) { onEnd && onEnd(); return; }
  let done = false; const fin = () => { if (!done) { done = true; onEnd && onEnd(); } };
  try {
    sdk.ad.requestAd('midgame', { adStarted: () => onStart && onStart(), adFinished: fin, adError: fin });
  } catch (e) { fin(); }
}

export function inviteLink(roomId) {
  const r = safe(() => sdk.game.inviteLink({ roomId }));
  if (r) return r;
  const u = new URL(location.href); u.searchParams.set('room', roomId); return u.toString();
}
// Room data: lets CrazyGames show Join/Invite for the player's current room.
export function updateRoom(roomId, joinable) {
  safe(() => sdk.game.updateRoom(joinable ? { roomId, isJoinable: true, inviteParams: { roomId } } : { roomId: roomId || undefined, isJoinable: false }));
}
export function leftRoom() { safe(() => sdk.game.leftRoom()); }
export function onJoinRoom(fn) {
  safe(() => sdk.game.addJoinRoomListener((params) => { const r = params && (params.roomId || params.roomid); if (r) fn(String(r)); }));
}
export function invitedRoom() {
  const r = safe(() => (sdk.game.inviteParams && sdk.game.inviteParams.roomId) || sdk.game.getInviteParam('roomId'));
  if (r) return String(r);
  const q = new URLSearchParams(location.search).get('room');
  return q ? q.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : null;
}
export const instantMultiplayer = () => !!safe(() => sdk.game.isInstantMultiplayer);
export async function portalUsername() {
  try { if (on() && sdk.user) { const u = await sdk.user.getUser(); return u && u.username; } } catch (e) { /* */ }
  return null;
}

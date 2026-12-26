// Top level: first-run onboarding, the home screen, or the current game. Handles invite links
// (#/join/CODE), the link to the how-to-play video (#/how-to-play), and picks a game back up after a reload.
import { useEffect } from 'preact/hooks';
import { app, useApp } from './state';
import { loadSavedHost } from '../net/host';
import { isValidCode, normaliseCode } from '../engine/words';
import { locator } from './device/locator';
import { Onboarding } from './screens/Onboarding';
import { Home } from './screens/Home';
import { Game } from './screens/Game';
import { Toasts } from './ui/Toasts';
import { readFriendHash, startFriends } from './friends';
import { relayOverride } from './config';
import { FriendPrompts } from './screens/Friends';
import { startAccount } from './account';
import { startBattery } from './device/battery';
import { startGpsReady } from './device/gpsReady';
import { VideoPlayer } from './ui/HowToVideo';
import { isVideoLink } from './video';

function readInvite(): { code: string; watch: boolean } | null {
  const w = location.hash.match(/#\/watch\/([A-Za-z0-9 -]{6,9})/);
  const m = w || location.hash.match(/#\/join\/([A-Za-z0-9 -]{6,9})/) || location.search.match(/[?&]join=([A-Za-z0-9 -]{6,9})/);
  if (!m) return null;
  const code = normaliseCode(decodeURIComponent(m[1]));
  return isValidCode(code) ? { code, watch: !!w } : null;
}

function clearInvite() {
  try {
    const q = location.search.replace(/([?&])join=[^&]*&?/, '$1').replace(/[?&]$/, '');
    history.replaceState(null, '', location.pathname + q);
  } catch {}
}

let resumed = false;

export function App() {
  useApp();
  const ready = !!app.profile && app.prefs.onboarded;

  // Invite links and resuming after a reload.
  useEffect(() => {
    const onHash = () => {
      if (readFriendHash()) return;
      if (isVideoLink(location.hash)) {
        clearInvite();
        return app.openVideo();
      }
      const inv = readInvite();
      if (!inv) return;
      clearInvite();
      if (app.session?.code === inv.code) return;
      app.pendingJoin = inv.code;
      app.pendingWatch = inv.watch;
      app.emit();
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    if (!resumed && !app.pendingJoin) {
      resumed = true;
      let active: string | null = null;
      try {
        active = sessionStorage.getItem('tq.active');
      } catch {}
      if (active) {
        const h = loadSavedHost();
        if (h && h.code === active) void app.resumeHost(h);
        else {
          const j = app.savedJoin();
          if (j && j.code === active) void app.join(active);
        }
      }
    }
    const save = () => app.session?.saveNow();
    // Hidden: save the host's game. Visible again (or back online): reconnect and catch up now.
    const onVis = () => (document.visibilityState === 'visible' ? app.session?.wake() : save());
    const onOnline = () => app.session?.wake();
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Join an invite once the player has a profile.
  useEffect(() => {
    const code = app.pendingJoin;
    if (!ready || !code) return;
    if (app.session && app.session.code === code) {
      app.pendingJoin = null;
      return;
    }
    if (app.session) return; // already in another game: Home shows the code ready to join after leaving
    app.pendingJoin = null;
    const watch = app.pendingWatch;
    app.pendingWatch = false;
    void app.join(code, { watch });
  }, [ready, app.pendingJoin, app.session]);

  // Accounts (when switched on): picks up a signed-in player, and a sign-in link from an email.
  useEffect(() => {
    startAccount();
    startBattery();
    startGpsReady();
  }, []);

  // Friends list (and game invites from friends) once the player has a profile.
  useEffect(() => {
    if (ready) void startFriends(relayOverride());
  }, [ready]);

  // GPS starts once onboarding is done (the browser asks for permission the first time).
  useEffect(() => {
    if (ready && locator.permission !== 'denied') locator.start();
  }, [ready]);

  // A round is starting: the game comes first.
  const phase = app.session?.view?.phase;
  const inRound = !!phase && phase !== 'lobby' && phase !== 'over';
  useEffect(() => {
    if (inRound && app.videoOpen) app.closeVideo();
  }, [inRound]);

  return (
    <>
      {!ready ? <Onboarding /> : app.session ? <Game key={app.session.id} s={app.session} /> : <Home />}
      {ready && <FriendPrompts />}
      {app.videoOpen && !inRound && <VideoPlayer onClose={() => app.closeVideo()} />}
      <Toasts />
    </>
  );
}

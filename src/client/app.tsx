// Top level: first-run onboarding, the home screen, or the current game. Handles invite links
// (#/join/CODE) and picks a game back up after a reload.
import { useEffect } from 'preact/hooks';
import { app, useApp } from './state';
import { loadSavedHost } from '../net/host';
import { HostSession } from '../net/host';
import { isValidCode, normaliseCode } from '../engine/words';
import { locator } from './device/locator';
import { forceSim } from './config';
import { Onboarding } from './screens/Onboarding';
import { Home } from './screens/Home';
import { Game } from './screens/Game';
import { Toasts } from './ui/Toasts';

function readInvite(): string | null {
  const m = location.hash.match(/#\/join\/([A-Za-z0-9 -]{6,9})/) || location.search.match(/[?&]join=([A-Za-z0-9 -]{6,9})/);
  if (!m) return null;
  const code = normaliseCode(decodeURIComponent(m[1]));
  return isValidCode(code) ? code : null;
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
    if (forceSim() && !app.prefs.simGps) app.setPrefs({ simGps: true });
    const onHash = () => {
      const code = readInvite();
      if (!code) return;
      clearInvite();
      if (app.session?.code === code) return;
      app.pendingJoin = code;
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
    const save = () => {
      const s = app.session;
      if (s instanceof HostSession) s.saveNow();
    };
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
    void app.join(code);
  }, [ready, app.pendingJoin, app.session]);

  // GPS starts once onboarding is done (the browser asks for permission the first time).
  useEffect(() => {
    if (ready && !locator.simulated && locator.permission !== 'denied') locator.start();
  }, [ready]);

  return (
    <>
      {!ready ? <Onboarding /> : app.session ? <Game key={app.session.code + app.session.kind} s={app.session} /> : <Home />}
      <Toasts />
    </>
  );
}

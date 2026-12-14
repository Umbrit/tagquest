// "Install app": add Tag Quest to the home screen. Chrome and Edge (Android, desktop) offer a real install prompt,
// which the page keeps until the player taps the button; iPhone Safari has no prompt, so the row shows the
// taps that do it. A slim full-width row under the Home tiles, so the tile grid stays even whether it shows or not.
// Hidden once installed, inside the Android app, while the "Get the Android app" card shows, and after "Not now".
import { useEffect, useReducer, useState } from 'preact/hooks';
import { inAndroidApp } from '../device/native';
import { Icon, Sheet } from './kit';
import { app } from '../state';
import { useAndroidCardShown } from './AndroidApp';
import iconUrl from '../brand/icon.svg';

const HIDE_KEY = 'tq.installRowHidden';

let deferred: any = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

/** Call once at start-up: the browser fires its install offer early. */
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    app.toast('Tag Quest is on your home screen', 'good');
    emit();
  });
}

export function isStandalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  } catch {
    return false;
  }
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function InstallRow() {
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [help, setHelp] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const androidCard = useAndroidCardShown();
  useEffect(() => {
    listeners.add(force as any);
    // The offer may have come between the first render and now.
    force(0);
    return () => void listeners.delete(force as any);
  }, []);
  if (hidden || androidCard || inAndroidApp() || isStandalone()) return null;
  const canPrompt = !!deferred;
  if (!canPrompt && !isIos()) return null;
  const install = async () => {
    if (!deferred) return setHelp(true);
    const e = deferred;
    deferred = null;
    try {
      await e.prompt();
      await e.userChoice;
    } catch {}
    emit();
  };
  return (
    <>
      <div class="install-row" data-testid="install-row">
        <button type="button" class="install-main" onClick={install}>
          <img class="install-crest" src={iconUrl} alt="" />
          <span class="install-text">
            <b>Install app</b>
            <small>Opens full screen, loads fast</small>
          </span>
          <span class="install-pill" aria-hidden="true">
            <Icon name="download" size={16} />
            Install
          </span>
        </button>
        <button
          type="button"
          class="icon-btn install-close"
          aria-label="Not now"
          onClick={() => {
            try {
              localStorage.setItem(HIDE_KEY, '1');
            } catch {}
            setHidden(true);
          }}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      {help && (
        <Sheet title="Add Tag Quest to your home screen" onClose={() => setHelp(false)}>
          <ol class="install-steps">
            <li>
              Tap <b>Share</b> <Icon name="share" size={16} /> at the bottom of Safari.
            </li>
            <li>
              Scroll down and tap <b>Add to Home Screen</b>.
            </li>
            <li>
              Tap <b>Add</b>. Tag Quest opens full screen from its own icon.
            </li>
          </ol>
        </Sheet>
      )}
    </>
  );
}

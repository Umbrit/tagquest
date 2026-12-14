// The Android app, as the website shows it: a download card for Android browsers, an "update the app" banner
// for an app older than the site needs, and, inside the app, a card with the app's permissions and battery setting.
import { useEffect, useState } from 'preact/hooks';
import { ANDROID_APK_URL, ANDROID_RELEASES_URL, androidBrowser, apkReleased, appInfo, appNeedsUpdate, inAndroidApp, nativeApp, type NativeInfo } from '../device/native';
import iconUrl from '../brand/icon.svg';
import './android-app.css';

const HIDE_KEY = 'tq.androidCardHidden';
const CARD_EVENT = 'tq-android-card';
let cardShown = false;

/** True while the "Get the Android app" card is on screen: the home-screen install row then stays out of the way. */
export function useAndroidCardShown(): boolean {
  const [shown, setShown] = useState(cardShown);
  useEffect(() => {
    const on = () => setShown(cardShown);
    window.addEventListener(CARD_EVENT, on);
    on();
    return () => window.removeEventListener(CARD_EVENT, on);
  }, []);
  return shown;
}

function setCardShown(v: boolean) {
  if (cardShown === v) return;
  cardShown = v;
  window.dispatchEvent(new Event(CARD_EVENT));
}

/** True once a release with the APK is out (never in the Android app itself). */
function useReleased(wanted: boolean): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (wanted) void apkReleased().then(setOk);
  }, [wanted]);
  return ok;
}

function DownloadIcon() {
  return (
    <svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
    </svg>
  );
}

/** Play tab, Android browsers only: get the app. Players can hide it. */
export function GetAndroidApp() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const released = useReleased(androidBrowser() && !hidden);
  const show = androidBrowser() && !hidden && released;
  useEffect(() => {
    setCardShown(show);
    return () => setCardShown(false);
  }, [show]);
  if (!show) return null;
  return (
    <div class="card android-card" data-testid="get-android-app">
      <img class="android-crest" src={iconUrl} alt="" />
      <div class="android-body">
        <h3>Get the Android app</h3>
        <p>Keeps playing with your screen off, and joins the same games as friends in a browser. It runs this site, so it's always up to date.</p>
        <div class="android-actions">
          <a class="btn btn-primary" href={ANDROID_APK_URL} download>
            <DownloadIcon />
            <span>Download APK</span>
          </a>
          <button
            type="button"
            class="btn btn-quiet"
            onClick={() => {
              try {
                localStorage.setItem(HIDE_KEY, '1');
              } catch {}
              setHidden(true);
            }}
          >
            Not now
          </button>
        </div>
        <p class="android-help">To install, open the downloaded file. If Android asks, allow installs from your browser.</p>
      </div>
    </div>
  );
}

/** Play tab, inside an app that's older than this site needs. */
export function AppUpdateBanner() {
  const [old, setOld] = useState(false);
  useEffect(() => {
    void appNeedsUpdate().then(setOld);
  }, []);
  if (!old) return null;
  return (
    <div class="card android-card" data-testid="app-update">
      <img class="android-crest" src={iconUrl} alt="" />
      <div class="android-body">
        <h3>Update the Tag Quest app</h3>
        <p>A newer version of the app is out. Games still work, but update to keep playing with the screen off.</p>
        <div class="android-actions">
          <a class="btn btn-primary" href={ANDROID_RELEASES_URL}>
            <DownloadIcon />
            <span>Get the update</span>
          </a>
        </div>
      </div>
    </div>
  );
}

/** About card: a link to the app, outside the app. */
export function AndroidAppLink() {
  const released = useReleased(!inAndroidApp());
  if (inAndroidApp() || !released) return null;
  return (
    <p class="small">
      Playing on Android?{' '}
      <a class="android-link" href={ANDROID_RELEASES_URL} target="_blank" rel="noopener">
        Get the Tag Quest app
      </a>
      : it keeps playing with the screen off.
    </p>
  );
}

/** You tab, inside the app: what the app is allowed to do, with shortcuts to fix it. */
export function AndroidAppSettings() {
  const [info, setInfo] = useState<NativeInfo | null>(null);
  useEffect(() => {
    if (!nativeApp()) return;
    const load = () => void appInfo(true).then(setInfo);
    load();
    // Coming back from Android's settings: show the new state.
    const onVis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', load);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', load);
    };
  }, []);
  const app = nativeApp();
  if (!app || !info) return null;
  const open = (what: 'app' | 'battery' | 'location' | 'notifications') => void app.openSettings({ what });
  return (
    <div class="card" data-testid="android-settings">
      <div class="card-kicker">Android app</div>
      <ul class="android-status">
        <li>
          <span class="st-text">
            <b>Location</b>
            <small>
              {!info.location
                ? 'Not allowed yet. Tag Quest needs it to play.'
                : !info.locationEnabled
                  ? "Your phone's Location is turned off."
                  : info.preciseLocation
                    ? 'Allowed, precise. Used only while you play.'
                    : 'Allowed, but approximate. Turn on "Use precise location" for fair tags.'}
            </small>
          </span>
          {info.location && info.locationEnabled && info.preciseLocation ? (
            <span class="st-ok">On</span>
          ) : (
            <button type="button" class="btn btn-ghost" onClick={() => open(info.location && !info.locationEnabled ? 'location' : 'app')}>
              Fix
            </button>
          )}
        </li>
        <li>
          <span class="st-text">
            <b>Game notification</b>
            <small>{info.notifications ? 'Shows while a game is on, so it keeps going with the screen off.' : "Off. Games still run, but you won't see that one is on."}</small>
          </span>
          {info.notifications ? (
            <span class="st-ok">On</span>
          ) : (
            <button type="button" class="btn btn-ghost" onClick={() => open('notifications')}>
              Turn on
            </button>
          )}
        </li>
        <li>
          <span class="st-text">
            <b>Battery</b>
            <small>
              {info.batteryUnrestricted
                ? 'Unrestricted: your phone leaves games running.'
                : 'Some phones stop apps in the background to save battery. Set Tag Quest to Unrestricted so games never drop.'}
            </small>
          </span>
          {info.batteryUnrestricted ? (
            <span class="st-ok">OK</span>
          ) : (
            <button type="button" class="btn btn-ghost" onClick={() => open('battery')}>
              Allow
            </button>
          )}
        </li>
      </ul>
      <p class="small muted">
        App {info.versionName}. The app runs the live Tag Quest site, so it updates itself and plays with browser players.
      </p>
    </div>
  );
}

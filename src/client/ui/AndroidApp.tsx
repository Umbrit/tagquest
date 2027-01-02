// The Android app, as the website shows it: for Android browsers a download card on Home and a pop-up for players who
// come straight from an invite link, an "update the app" banner for an app older than the site needs, and, inside the
// app, a card with the app's permissions and battery setting.
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { ANDROID_APK_URL, ANDROID_RELEASES_URL, androidBrowser, apkReleased, appInfo, appJoinLink, appNeedsUpdate, appPrompt, inAndroidApp, nativeApp, type NativeInfo } from '../device/native';
import { askMedia, type Media } from '../device/media';
import { fixLocation, showMediaProblem } from './permissions';
import { formatCode } from '../../engine/words';
import { app, LS } from '../state';
import { Btn, Icon, Sheet } from './kit';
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
        <p>Keeps playing with your screen off.</p>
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

const NO_KEY = 'tq.appOfferNo'; // when they last chose the browser over the app
const NO_LASTS_MS = 7 * 86_400_000;
const STEP_KEY = 'tq.appOfferStep';
/** Not got it yet, downloaded it, or a game has opened in it from this browser. */
type OfferStep = 'get' | 'install' | 'open';

/** Whether an invite link opened on this phone offers the app before joining. Choosing the browser settles it for a week. */
export function offersAppFor(code: string): boolean {
  // A link back into a game they're already playing in this browser just opens it.
  return androidBrowser() && app.savedJoin()?.code !== code && Date.now() - LS.get(NO_KEY, 0) > NO_LASTS_MS;
}

/**
 * The pop-up for players who come straight into a game from its link or QR code, past Home and its download card.
 * It comes before joining: someone who goes off to get the app would otherwise be in the lobby twice, and the copy
 * left behind in the browser could be picked as a tagger.
 */
export function AppOffer({ code, onDone }: { code: string; onDone: () => void }) {
  // Remembered: phones often reload this page while the player is off installing the app.
  const [step, setStep] = useState(() => LS.get<OfferStep>(STEP_KEY, 'get'));
  const go = (s: OfferStep) => {
    LS.set(STEP_KEY, s);
    setStep(s);
  };
  const browser = () => {
    LS.set(NO_KEY, Date.now());
    onDone();
  };
  useEffect(() => {
    void apkReleased().then((ok) => !ok && onDone());
  }, []);

  // A page can't ask whether the app is installed, but it loses the screen when the app opens. (A layout effect: it
  // listens before the tap's own work is done, and an app already in memory can take the screen right after it.)
  const [opening, setOpening] = useState(false);
  useLayoutEffect(() => {
    if (!opening) return;
    const opened = () => {
      setOpening(false);
      go('open');
    };
    const id = setTimeout(() => {
      setOpening(false);
      app.toast("The app isn't on this phone yet", 'info');
      if (step === 'open') go('get');
    }, 2500);
    window.addEventListener('blur', opened);
    document.addEventListener('visibilitychange', opened);
    return () => {
      clearTimeout(id);
      window.removeEventListener('blur', opened);
      document.removeEventListener('visibilitychange', opened);
    };
  }, [opening]);

  const downloading = () => {
    setOpening(false);
    setTimeout(() => go('install'), 300);
  };
  const download = { href: ANDROID_APK_URL, download: true, onClick: downloading };
  const open = { href: appJoinLink(code), onClick: () => setOpening(true) };
  return (
    <Sheet title={{ get: 'Get the Android app', install: 'Install the app', open: 'Join in the app' }[step]} onClose={browser} class="app-offer">
      {step === 'install' ? (
        <ol class="install-steps">
          <li>
            Open <b>TagQuest.apk</b> from your downloads.
          </li>
          <li>
            Tap <b>Install</b>. If Android asks, allow installs from your browser first.
          </li>
          <li>
            Come back here and tap <b>Open in the app</b>, or type <b>{formatCode(code)}</b> in the app.
          </li>
        </ol>
      ) : (
        <div class="app-offer-top">
          <img class="android-crest" src={iconUrl} alt="" />
          <div>
            <div class="card-kicker">Game {formatCode(code)}</div>
            <p>Keeps playing with your screen off.</p>
          </div>
        </div>
      )}
      <div class="sheet-actions">
        {step === 'get' ? (
          <a key="download" class="btn btn-primary btn-big btn-block" {...download}>
            <Icon name="download" size={24} />
            <span>Download APK</span>
          </a>
        ) : (
          <a key="open" class="btn btn-primary btn-big btn-block" {...open}>
            <Icon name="enter" size={24} />
            <span>Open in the app</span>
          </a>
        )}
        <Btn kind="ghost" big block onClick={browser}>
          Join in the browser
        </Btn>
        {step === 'get' ? (
          <a key="have" class="link-btn" {...open}>
            I already have the app
          </a>
        ) : (
          <a key="again" class="link-btn" {...download}>
            {step === 'install' ? 'Download again' : 'Download APK'}
          </a>
        )}
      </div>
    </Sheet>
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
        <p>A newer version of the app is out.</p>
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
  const reload = () => void appInfo(true).then(setInfo);
  const allowLocation = async () => {
    if (!info.location || !info.locationEnabled) await fixLocation();
    else {
      // Only approximate: app 1.4.0+ asks again for precise; older ones leave it to the settings.
      const r = await appPrompt(() => app.requestLocation()).catch(() => null);
      if (!r?.precise) open('app');
    }
    reload();
  };
  const allowMedia = async (what: Media) => {
    await askMedia(what).catch((e) => showMediaProblem(e, what));
    reload();
  };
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
            <button type="button" class="btn btn-ghost" onClick={() => void allowLocation()}>
              {info.location ? 'Fix' : 'Allow'}
            </button>
          )}
        </li>
        {(
          [
            ['mic', 'Microphone', 'For voice chat.', info.mic],
            ['camera', 'Camera', 'For scanning tag QR codes.', info.camera],
          ] as const
        ).map(([what, name, use, on]) =>
          on === undefined ? null : (
            <li key={what}>
              <span class="st-text">
                <b>{name}</b>
                <small>{use}</small>
              </span>
              {on ? (
                <span class="st-ok">On</span>
              ) : (
                <button type="button" class="btn btn-ghost" aria-label={`Allow ${name.toLowerCase()}`} onClick={() => void allowMedia(what)}>
                  Allow
                </button>
              )}
            </li>
          ),
        )}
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
        App {info.versionName}
      </p>
    </div>
  );
}

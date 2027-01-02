// The Tag Quest Android app. The app is a thin shell that always runs this live website, so app and browser
// players are on exactly the same version. Inside the app, the shell adds what a browser can't do: GPS and the
// game that keep going with the screen off (a "game on" notification), keeping the screen on, and vibration.
// The shell's code is in android-app/ (TagQuestPlugin.java); it shows up here as window.Capacitor.Plugins.TagQuest.
import type { PlayerView } from '../../engine/types';

export interface NativeFix {
  lat: number;
  lng: number;
  acc: number;
  t: number;
  spd?: number;
  hdg?: number;
  provider?: string;
}

export interface NativeInfo {
  versionName: string;
  versionCode: number;
  sdk: number;
  manufacturer: string;
  model: string;
  gameRunning: boolean;
  locationEnabled: boolean;
  location: boolean;
  preciseLocation: boolean;
  notifications: boolean;
  batteryUnrestricted: boolean;
  visible: boolean;
  /** App 1.1.0+. */
  mic?: boolean;
  /** App 1.4.0+. */
  camera?: boolean;
}

interface Listener {
  remove(): Promise<void> | void;
}

interface TagQuestPlugin {
  info(): Promise<NativeInfo>;
  requestLocation(): Promise<{ granted: boolean; precise: boolean; state: 'granted' | 'denied' | 'prompt'; locationEnabled: boolean }>;
  /** App 1.4.0+: Android's prompt for the microphone or camera; state is denied once Android won't ask any more. */
  requestMedia?(o: { what: 'mic' | 'camera' }): Promise<{ granted: boolean; state: 'granted' | 'denied' | 'prompt' }>;
  startLocation(): Promise<{ started: boolean; locationEnabled: boolean; last?: NativeFix }>;
  stopLocation(): Promise<void>;
  /** endsAt (app 1.3.0+): the "game on" notification counts down to this wall-clock time. */
  startGame(o: { title?: string; text?: string; endsAt?: number }): Promise<{ started: boolean; reason?: string }>;
  updateGame(o: { title?: string; text?: string; endsAt?: number }): Promise<void>;
  stopGame(): Promise<void>;
  requestNotifications(): Promise<{ granted: boolean }>;
  keepAwake(o: { on: boolean }): Promise<void>;
  vibrate(o: { pattern: number[] }): Promise<void>;
  openSettings(o: { what: 'app' | 'battery' | 'location' | 'notifications' }): Promise<void>;
  /** App 1.1.0+: in a team voice call (mic with the screen off, loudspeaker). */
  voice?(o: { on: boolean }): Promise<{ mic: boolean }>;
  /**
   * App 1.1.0+: a game alert as a pop-up notification while the app is off screen. App 1.3.0+: kind picks its
   * channel, buzz and slot, and it shows in full on the lock screen.
   */
  alert?(o: { title: string; text: string; kind?: AlertKind }): Promise<{ shown: boolean }>;
  /** App 1.2.0+: Android's share sheet for a file the page made (data is base64). */
  shareFile?(o: { name: string; mime: string; data: string; title?: string; text?: string }): Promise<{ shared: boolean }>;
  /** App 1.2.0+: save a video into the gallery (Movies/Tag Quest); saved is false on Android 9 and older. */
  saveVideo?(o: { name: string; mime: string; data: string }): Promise<{ saved: boolean }>;
  addListener(event: 'location', fn: (f: NativeFix) => void): Listener | Promise<Listener>;
}

/** Where to get the app. "latest" always points at the newest release's APK. */
export const ANDROID_APK_URL = 'https://github.com/Umbrit/tagquest/releases/latest/download/TagQuest.apk';
export const ANDROID_RELEASES_URL = 'https://github.com/Umbrit/tagquest/releases/latest';
/**
 * The oldest app (version code, 1.2.3 = 10203) this site fully works with. Website changes need no new app;
 * raise this only when the site starts using something a newer app adds, and older apps get an "update" banner.
 */
export const MIN_APP_VERSION = 10000;
/** The first app (1.3.0) with lock-screen alerts (one channel and buzz per kind), the round countdown and the camera. */
export const ALERTS_APP_VERSION = 10300;
/** The first app (1.1.0) that may use the microphone, for team voice chat and the host's broadcasts. */
export const MIC_APP_VERSION = 10100;
/** The first app (1.2.0) that can share and save files the page makes (the round recap video). */
export const SHARE_APP_VERSION = 10200;

let released: Promise<boolean> | null = null;

/**
 * Whether a release with the APK is out, so the site never links to a missing download. Asked once per visit
 * (GitHub's public API); remembered for the session. Only a clear "no" counts: GitHub answers 60 questions an hour
 * per internet address, which phones on a mobile network share, so no answer means yes.
 */
export function apkReleased(): Promise<boolean> {
  if (released) return released;
  const KEY = 'tq.apkReleased';
  try {
    const known = sessionStorage.getItem(KEY);
    if (known) return (released = Promise.resolve(known === '1'));
  } catch {}
  released = fetch('https://api.github.com/repos/Umbrit/tagquest/releases/latest', { headers: { accept: 'application/vnd.github+json' } })
    .then(async (r) => {
      if (!r.ok && r.status !== 404) return true;
      const ok = r.ok && !!(await r.json())?.assets?.some((a: { name: string }) => a.name === 'TagQuest.apk');
      try {
        sessionStorage.setItem(KEY, ok ? '1' : '0');
      } catch {}
      return ok;
    })
    .catch(() => true);
  return released;
}

/** Opens a game in the app, on a phone that has it (the app's own link, see MainActivity.java). */
export function appJoinLink(code: string): string {
  return `tagquest://join/${code}`;
}

let plugin: TagQuestPlugin | null | undefined;

/** The app's plugin, when this page runs inside the Android app. */
export function nativeApp(): TagQuestPlugin | null {
  if (plugin !== undefined) return plugin;
  const p = typeof window !== 'undefined' ? (window as any).Capacitor?.Plugins?.TagQuest : null;
  plugin = p && typeof p.startLocation === 'function' ? (p as TagQuestPlugin) : null;
  return plugin;
}

/** Inside the Android app (also true for an app too old to have the plugin). */
export function inAndroidApp(): boolean {
  return !!nativeApp() || (typeof navigator !== 'undefined' && /\bTagQuestApp\b/.test(navigator.userAgent));
}

/** An Android phone's browser, where the app would be an upgrade. */
export function androidBrowser(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) && !inAndroidApp();
}

/** An iPhone or iPad (an iPad's browser says it's a Mac). */
export function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

let infoCache: Promise<NativeInfo | null> | null = null;

/** The app's version and permissions (null in a browser). Pass fresh to skip the cached answer. */
export function appInfo(fresh = false): Promise<NativeInfo | null> {
  const p = nativeApp();
  if (!p) return Promise.resolve(null);
  if (!infoCache || fresh) infoCache = p.info().catch(() => null);
  return infoCache;
}

/** True when the app is older than this site needs (or predates the plugin). */
export async function appNeedsUpdate(): Promise<boolean> {
  if (!inAndroidApp()) return false;
  const info = await appInfo();
  return !info || info.versionCode < MIN_APP_VERSION;
}

/** Inside an app too old to have the microphone (1.1.0) or camera (1.3.0) permission: Android would never ask. */
export async function appOutdatedFor(what: 'mic' | 'camera'): Promise<boolean> {
  if (!inAndroidApp()) return false;
  const info = await appInfo();
  return !info || info.versionCode < (what === 'mic' ? MIC_APP_VERSION : ALERTS_APP_VERSION);
}

let prompts: Promise<unknown> = Promise.resolve();

/**
 * Anything that may bring up an Android permission prompt goes through here, one at a time. Android shows one
 * prompt at once and silently drops a second one asked for meanwhile (joining a game asks for location and
 * notifications together), which then looks like the app never asked. In a browser it just runs.
 */
export function appPrompt<T>(ask: () => Promise<T>): Promise<T> {
  if (!nativeApp()) return ask();
  const p = prompts.then(ask, ask);
  // A prompt that never answers must not hold up the next one for good.
  prompts = Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 60_000))]);
  return p;
}

/** The app's file sharing (null in a browser, or in an app older than 1.2.0, which can't share files). */
export async function appFiles(): Promise<{ share: NonNullable<TagQuestPlugin['shareFile']>; save: NonNullable<TagQuestPlugin['saveVideo']> } | null> {
  const p = nativeApp();
  if (!p) return null;
  const info = await appInfo();
  if (!info || info.versionCode < SHARE_APP_VERSION || !p.shareFile || !p.saveVideo) return null;
  return { share: (o) => p.shareFile!(o), save: (o) => p.saveVideo!(o) };
}

/** What an alert is about: each kind has its own channel and buzz in the app. */
export type AlertKind = 'tag' | 'ping' | 'zone' | 'round' | 'msg';

/**
 * A game alert as a notification, when the app is off screen or the phone is locked (app 1.1.0+; does nothing in a
 * browser or with the app on screen, where the page shows its own pop-up).
 */
export function nativeAlert(title: string, text: string, kind?: AlertKind) {
  void nativeApp()?.alert?.({ title, text, kind }).catch(() => {});
}

// ---------- the "game on" service ----------

const ROLE: Record<string, string> = { tagger: 'Tagger', runner: 'Runner' };

interface GameNote {
  title: string;
  text: string;
  /** Wall-clock ms the notification counts down to (app 1.3.0+). */
  endsAt?: number;
}

function describe(v: PlayerView | null, gameNow?: () => number): GameNote {
  if (!v) return { title: 'Tag Quest: joining a game', text: 'Tap to open.' };
  const role = v.you?.team ? ROLE[v.you.team] : null;
  const title = role ? `Tag Quest: you're a ${role}` : 'Tag Quest: round on';
  // The game clock runs on the referee's phone; turn its deadline into this phone's wall clock.
  const until = (g?: number) => {
    if (g == null || !gameNow || v.paused) return undefined;
    const left = g - gameNow();
    // Rounded, so the notification isn't redrawn for every tiny clock correction.
    return left > 0 ? Math.round((Date.now() + left) / 5000) * 5000 : undefined;
  };
  switch (v.phase) {
    case 'lobby':
      return { title: 'Tag Quest: in the lobby', text: 'Waiting for the host to start. Tap to open.' };
    case 'headstart': {
      const endsAt = until(v.timers.headEndG);
      const text = v.paused ? 'Paused by the host.' : role === 'Tagger' ? 'Head start. You are released when the clock hits 0.' : 'Head start: run! Taggers are released when the clock hits 0.';
      return { title, text, endsAt };
    }
    case 'hunt':
    case 'huddle': {
      const endsAt = until(v.timers.roundEndG);
      const text = v.paused ? 'Paused by the host.' : endsAt ? 'The clock shows the time left in the round.' : 'The game keeps running with the screen off. Tap to open.';
      return { title, text, endsAt };
    }
    default:
      return { title: 'Tag Quest: round over', text: 'Tap to see the results.' };
  }
}

let notifAsked = false;

/**
 * While a game is open (lobby to results): run the app's "game on" service, which keeps GPS, the network and
 * this page going with the screen off. Returns a function that stops it. Does nothing in a browser.
 */
export function holdGameOpen(view: () => PlayerView | null, subscribe: (fn: () => void) => () => void, gameNow?: () => number): () => void {
  const p = nativeApp();
  if (!p) return () => {};
  let stopped = false;
  let started = false;
  let last = '';
  const start = async () => {
    if (stopped || started) return;
    if (!notifAsked) {
      notifAsked = true;
      // Android 13+: without this the "game on" notification is hidden (the game still runs).
      await appPrompt(() => p.requestNotifications()).catch(() => null);
      if (stopped) return;
    }
    const d = describe(view(), gameNow);
    const r = await p.startGame(d).catch(() => ({ started: false }));
    if (stopped) {
      if (r.started) void p.stopGame().catch(() => {});
      return;
    }
    started = r.started;
    last = JSON.stringify(d);
  };
  const update = () => {
    if (!started) return;
    const d = describe(view(), gameNow);
    const key = JSON.stringify(d);
    if (key === last) return;
    last = key;
    void p.updateGame(d).catch(() => {});
  };
  // Android only lets the service start while the app is on screen; try again when it comes back.
  const onVis = () => {
    if (document.visibilityState === 'visible') void start();
  };
  document.addEventListener('visibilitychange', onVis);
  const unsub = subscribe(update);
  void start();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVis);
    unsub();
    if (started) void p.stopGame().catch(() => {});
    started = false;
  };
}

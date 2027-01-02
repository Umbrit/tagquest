// Where am I? The phone's GPS (watchPosition, with polling as a fallback). In the Android app, the app's own
// GPS instead, which keeps reporting with the screen off during a game.
import type { Fix } from '../../engine/types';
import { browserFix } from './media';
import { appPrompt, nativeApp, type NativeFix } from './native';

type Listener = () => void;

export type GeoPermission = 'unknown' | 'granted' | 'denied' | 'prompt' | 'unsupported';

class Locator {
  fix: Fix | null = null;
  error: string | null = null;
  permission: GeoPermission = 'unknown';
  heading: number | null = null;
  private watchId: number | null = null;
  private lastCallbackAt = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private listeners = new Set<Listener>();
  private lastEmit = 0;

  constructor() {
    try {
      const raw = localStorage.getItem('tq.lastFix');
      if (raw) {
        const f = JSON.parse(raw) as Fix;
        if (Date.now() - f.t < 7 * 24 * 3600_000) this.fix = { ...f, acc: Math.max(f.acc, 500) };
      }
    } catch {}
    const app = nativeApp();
    if (app) {
      app
        .info()
        .then((i) => {
          if (i.location) this.permission = 'granted';
          else if (this.permission === 'unknown') this.permission = 'prompt';
          this.emit();
        })
        .catch(() => {});
      // Back from Android's settings, where the player may just have allowed it.
      const back = () => document.visibilityState === 'visible' && void this.recheck();
      document.addEventListener('visibilitychange', back);
      window.addEventListener('focus', back);
      return;
    }
    const nav: any = typeof navigator !== 'undefined' ? navigator : null;
    if (!nav?.geolocation) this.permission = 'unsupported';
    nav?.permissions
      ?.query({ name: 'geolocation' as PermissionName })
      .then((st: PermissionStatus) => {
        this.permission = st.state as GeoPermission;
        st.onchange = () => {
          this.permission = st.state as GeoPermission;
          // Just allowed after a "no": a refused GPS watch never comes back by itself, so start a new one.
          if (st.state === 'granted' && this.wanted && this.error) {
            this.error = null;
            this.stop();
            this.start();
          }
          this.emit();
        };
        this.emit();
      })
      .catch(() => {});
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.lastEmit = Date.now();
    for (const fn of this.listeners) fn();
  }

  /** Is the latest fix fresh enough to play with? */
  get fresh(): boolean {
    return !!this.fix && Date.now() - this.fix.t < 30_000 && this.fix.acc < 200;
  }

  private nativeOn = false;
  /** start() was called: a game or the home screen wants positions. */
  private wanted = false;

  /** In the app: location was off and is now allowed in Android's settings, so carry on without a restart. */
  private async recheck() {
    if (this.nativeOn && !this.error) return;
    const i = await nativeApp()?.info().catch(() => null);
    if (!i?.location) return;
    if (this.wanted && !this.nativeOn) return this.startNative();
    if (this.nativeOn && i.locationEnabled) this.error = null;
    this.permission = 'granted';
    this.emit();
  }

  /** How to switch a blocked location back on. */
  blockedText(): string {
    return nativeApp() ? 'Location is blocked. Allow it in the app settings.' : `Location is blocked. ${browserFix('Location')}`;
  }

  /**
   * The player tapped "Allow" on a location warning. ok: positions are on their way; off: allowed, but the phone's
   * own Location switch is off; blocked: asking no longer works; no: not this time.
   */
  async ask(): Promise<'ok' | 'off' | 'blocked' | 'no'> {
    const ok = await this.request();
    const app = nativeApp();
    if (app) {
      if (!ok) return this.permission === 'denied' ? 'blocked' : 'no';
      const i = await app.info().catch(() => null);
      return i && !i.locationEnabled ? 'off' : 'ok';
    }
    // Permission can be fine with no fix yet (indoors).
    if (!ok) return this.permission === 'denied' ? 'blocked' : this.permission === 'granted' ? 'ok' : 'no';
    this.stop();
    this.start();
    return 'ok';
  }

  start() {
    this.wanted = true;
    if (nativeApp()) return void this.startNative();
    if (this.watchId != null) return;
    const geo = navigator.geolocation;
    if (!geo) {
      this.permission = 'unsupported';
      this.error = 'This browser has no location support.';
      this.emit();
      return;
    }
    this.watchId = geo.watchPosition(
      (p) => this.accept(p),
      (err) => this.fail(err),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 },
    );
    // Some phones stop reporting while you stand still. If the watch goes quiet, ask directly,
    // so a player who is hiding motionless still counts as having a fresh fix.
    if (!this.pollTimer)
      this.pollTimer = setInterval(() => {
        if (this.watchId == null || this.polling) return;
        if (Date.now() - this.lastCallbackAt < 8000) return;
        this.polling = true;
        geo.getCurrentPosition(
          (p) => {
            this.polling = false;
            this.accept(p);
          },
          (err) => {
            this.polling = false;
            this.fail(err);
          },
          { enableHighAccuracy: true, maximumAge: 8000, timeout: 15000 },
        );
      }, 4000);
  }

  // ---------- the Android app's GPS ----------
  private nativeSub: Promise<unknown> | null = null;

  private async startNative() {
    const app = nativeApp()!;
    if (this.nativeOn) return;
    this.nativeOn = true;
    if (!this.nativeSub)
      this.nativeSub = Promise.resolve(app.addListener('location', (f) => this.acceptNative(f))).catch(() => null);
    await this.nativeSub;
    try {
      // Like a browser's GPS watch, starting asks for permission the first time.
      const info = await app.info().catch(() => null);
      if (info && !info.location) {
        const a = await appPrompt(() => app.requestLocation());
        if (!a.granted) throw Object.assign(new Error('denied'), { state: a.state });
      }
      const r = await app.startLocation();
      this.permission = 'granted';
      this.error = r.locationEnabled ? null : "Location is turned off. Turn on Location in your phone's settings.";
      if (r.last) this.acceptNative(r.last);
      else this.emit();
    } catch (e: any) {
      this.nativeOn = false;
      this.permission = e?.state === 'prompt' ? 'prompt' : 'denied';
      this.error = this.permission === 'denied' ? this.blockedText() : 'Tag Quest needs your location to play.';
      this.emit();
    }
  }

  private acceptNative(n: NativeFix) {
    this.accept({ latitude: n.lat, longitude: n.lng, accuracy: n.acc, speed: n.spd ?? null, heading: n.hdg ?? null });
  }

  private accept(p: GeolocationPosition | Pick<GeolocationCoordinates, 'latitude' | 'longitude' | 'accuracy' | 'speed' | 'heading'>) {
    const c = 'coords' in p ? p.coords : p;
    this.lastCallbackAt = Date.now();
    this.permission = 'granted';
    this.error = null;
    const prev = this.fix;
    const f: Fix = { lat: c.latitude, lng: c.longitude, acc: c.accuracy ?? 50, t: Date.now() };
    if (c.speed != null && isFinite(c.speed)) f.spd = c.speed;
    if (c.heading != null && isFinite(c.heading) && (c.speed ?? 0) > 0.6) {
      f.hdg = c.heading;
      this.heading = c.heading;
    }
    this.fix = f;
    if (!prev || Date.now() - prev.t > 15000) this.persist();
    this.emit();
  }

  private fail(err: GeolocationPositionError) {
    if (err.code === err.PERMISSION_DENIED) {
      this.permission = 'denied';
      this.error = this.blockedText();
    } else if (err.code === err.TIMEOUT) {
      // A quiet watch while standing still is normal; only complain once the last fix is old.
      this.error = this.fix && Date.now() - this.fix.t < 60_000 ? null : 'Waiting for GPS…';
    } else this.error = 'Location unavailable. Step outside for a clearer sky.';
    this.emit();
  }

  stop() {
    this.wanted = false;
    if (this.nativeOn) {
      this.nativeOn = false;
      void nativeApp()?.stopLocation().catch(() => {});
    }
    if (this.watchId != null) navigator.geolocation?.clearWatch(this.watchId);
    this.watchId = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /** Ask once (shows the browser prompt). */
  request(): Promise<boolean> {
    const app = nativeApp();
    if (app)
      return appPrompt(() => app.requestLocation())
        .then(async (r) => {
          this.permission = r.granted ? 'granted' : r.state === 'denied' ? 'denied' : 'prompt';
          if (r.granted) await this.startNative();
          this.emit();
          return r.granted;
        })
        .catch(() => false);
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(false);
      navigator.geolocation.getCurrentPosition(
        (p) => {
          this.permission = 'granted';
          this.fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy ?? 50, t: Date.now() };
          this.persist();
          this.emit();
          resolve(true);
        },
        (e) => {
          if (e.code === e.PERMISSION_DENIED) this.permission = 'denied';
          this.emit();
          resolve(false);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
      );
    });
  }

  private persist() {
    try {
      if (this.fix) localStorage.setItem('tq.lastFix', JSON.stringify(this.fix));
    } catch {}
  }
}

export const locator = new Locator();

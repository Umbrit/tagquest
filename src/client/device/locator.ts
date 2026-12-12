// Where am I? Real GPS (watchPosition), or a simulated position you steer with a joystick,
// for practising and testing without walking around.
import type { Fix, LatLng } from '../../engine/types';
import { offset } from '../../engine/geo';

type Listener = () => void;

export type GeoPermission = 'unknown' | 'granted' | 'denied' | 'prompt' | 'unsupported';

class Locator {
  fix: Fix | null = null;
  error: string | null = null;
  permission: GeoPermission = 'unknown';
  simulated = false;
  heading: number | null = null;
  private watchId: number | null = null;
  private lastCallbackAt = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private listeners = new Set<Listener>();
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private simVec = { x: 0, y: 0 };
  private simPos: LatLng | null = null;
  private lastEmit = 0;

  constructor() {
    try {
      const raw = localStorage.getItem('tq.lastFix');
      if (raw) {
        const f = JSON.parse(raw) as Fix;
        if (Date.now() - f.t < 7 * 24 * 3600_000) this.fix = { ...f, acc: Math.max(f.acc, 500) };
      }
    } catch {}
    const nav: any = typeof navigator !== 'undefined' ? navigator : null;
    if (!nav?.geolocation) this.permission = 'unsupported';
    nav?.permissions
      ?.query({ name: 'geolocation' as PermissionName })
      .then((st: PermissionStatus) => {
        this.permission = st.state as GeoPermission;
        st.onchange = () => {
          this.permission = st.state as GeoPermission;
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

  start() {
    if (this.simulated || this.watchId != null) return;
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
        if (this.simulated || this.watchId == null || this.polling) return;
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

  private accept(p: GeolocationPosition) {
    this.lastCallbackAt = Date.now();
    this.permission = 'granted';
    this.error = null;
    const prev = this.fix;
    const f: Fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy ?? 50, t: Date.now() };
    if (p.coords.speed != null && isFinite(p.coords.speed)) f.spd = p.coords.speed;
    if (p.coords.heading != null && isFinite(p.coords.heading) && (p.coords.speed ?? 0) > 0.6) {
      f.hdg = p.coords.heading;
      this.heading = p.coords.heading;
    }
    this.fix = f;
    if (!prev || Date.now() - prev.t > 15000) this.persist();
    this.emit();
  }

  private fail(err: GeolocationPositionError) {
    if (err.code === err.PERMISSION_DENIED) {
      this.permission = 'denied';
      this.error = 'Location is blocked. Allow location for this site in your browser settings, then reload.';
    } else if (err.code === err.TIMEOUT) {
      // A quiet watch while standing still is normal; only complain once the last fix is old.
      this.error = this.fix && Date.now() - this.fix.t < 60_000 ? null : 'Waiting for GPS…';
    } else this.error = 'Location unavailable. Step outside for a clearer sky.';
    this.emit();
  }

  stop() {
    if (this.watchId != null) navigator.geolocation?.clearWatch(this.watchId);
    this.watchId = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /** Ask once (shows the browser prompt). */
  request(): Promise<boolean> {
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

  // ---------- simulation ----------
  setSimulated(on: boolean, at?: LatLng) {
    if (on === this.simulated && !at) return;
    this.simulated = on;
    if (on) {
      this.stop();
      this.simPos = at ?? this.fix ?? { lat: 51.5073, lng: -0.1657 };
      this.fix = { ...this.simPos, acc: 5, t: Date.now() };
      clearInterval(this.simTimer!);
      this.simTimer = setInterval(() => this.simStep(), 500);
      this.emit();
    } else {
      clearInterval(this.simTimer!);
      this.simTimer = null;
      this.simVec = { x: 0, y: 0 };
      this.start();
      this.emit();
    }
  }

  /** Joystick vector, each axis -1..1 (y up = north). */
  steer(x: number, y: number) {
    this.simVec = { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  }

  teleport(at: LatLng) {
    if (!this.simulated) return;
    this.simPos = at;
    this.fix = { ...at, acc: 5, t: Date.now() };
    this.emit();
  }

  private simStep() {
    if (!this.simPos) return;
    const { x, y } = this.simVec;
    const mag = Math.min(1, Math.hypot(x, y));
    if (mag > 0.05) {
      const speed = 4.2 * mag; // up to a fast run
      const brg = (Math.atan2(x, y) * 180) / Math.PI;
      this.simPos = offset(this.simPos, speed * 0.5, (brg + 360) % 360);
      this.heading = (brg + 360) % 360;
      this.fix = { ...this.simPos, acc: 5, t: Date.now(), spd: speed, hdg: this.heading };
      this.emit();
    } else if (!this.fix || Date.now() - this.fix.t > 2000) {
      this.fix = { ...this.simPos, acc: 5, t: Date.now() };
      this.emit();
    }
  }
}

export const locator = new Locator();

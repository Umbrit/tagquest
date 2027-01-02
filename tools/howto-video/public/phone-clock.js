// Runs before the app on each phone. Swaps the browser's clocks and sensors for ones the stage controls, so every
// frame of the film shows exactly the moment it should however long it takes to draw:
//   Date            the time of day in the example game (it can run fast, or jump)
//   timers, rAF,
//   performance.now the film's own time (pop-ups and slides always play at normal speed)
//   GPS, storage,
//   buzz, mic, net  pretend ones
(() => {
  const stage = parent.__stage;
  const query = new URLSearchParams(location.search);
  const pid = query.get('pid');
  const key = query.get('key');
  const spec = stage.phoneSpec(key);
  const clock = { t: stage.t, wall: stage.wall };

  // ---------- time ----------
  const RealDate = Date;
  class StageDate extends RealDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(clock.wall);
    }
    static now() {
      return clock.wall;
    }
  }
  window.Date = StageDate;
  performance.now = () => clock.t;
  let seq = 1;
  const timers = new Map();
  let frames = new Map();
  const later = (fn, ms, args, every) => {
    const id = seq++;
    if (typeof fn === 'function') timers.set(id, { at: clock.t + Math.max(0, Number(ms) || 0), every, fn: () => fn(...args) });
    return id;
  };
  window.setTimeout = (fn, ms, ...a) => later(fn, ms, a);
  window.setInterval = (fn, ms, ...a) => later(fn, ms, a, Math.max(4, Number(ms) || 0));
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id);
  window.requestAnimationFrame = (fn) => {
    const id = seq++;
    frames.set(id, fn);
    return id;
  };
  window.cancelAnimationFrame = (id) => void frames.delete(id);
  window.requestIdleCallback = (fn) => window.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1);
  window.cancelIdleCallback = window.clearTimeout;

  const run = (fn, ...a) => {
    try {
      fn(...a);
    } catch (e) {
      console.error(e);
    }
  };
  /** Everything that is due by film time t, in order. */
  const runTimers = (t) => {
    for (let guard = 0; guard < 2000; guard++) {
      let next = null;
      for (const [id, x] of timers) if (x.at <= t && (!next || x.at < next.x.at)) next = { id, x };
      if (!next) break;
      clock.t = Math.max(clock.t, next.x.at);
      if (next.x.every) next.x.at += next.x.every;
      else timers.delete(next.id);
      run(next.x.fn);
    }
    clock.t = t;
  };
  const runFrames = () => {
    const now = frames;
    frames = new Map();
    for (const fn of now.values()) run(fn, clock.t);
    return now.size;
  };

  // CSS animations and transitions follow the film's time too.
  const seen = new WeakMap();
  const stepAnimations = () => {
    for (const a of document.getAnimations()) {
      let from = seen.get(a);
      if (from === undefined) {
        from = clock.t;
        seen.set(a, from);
        run(() => a.pause());
      }
      const at = clock.t - from;
      const end = a.effect?.getComputedTiming().endTime ?? Infinity;
      run(() => {
        if (Number.isFinite(end) && at >= end) a.finish();
        else a.currentTime = at;
      });
    }
  };

  // ---------- storage ----------
  const memory = (init = {}) => {
    const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => void m.set(k, String(v)),
      removeItem: (k) => void m.delete(k),
      clear: () => m.clear(),
      key: (i) => [...m.keys()][i] ?? null,
      get length() {
        return m.size;
      },
    };
  };
  Object.defineProperty(window, 'localStorage', { value: memory(spec.local) });
  Object.defineProperty(window, 'sessionStorage', { value: memory(spec.session) });

  // ---------- sensors ----------
  const nav = (k, value) => Object.defineProperty(navigator, k, { value, configurable: true });
  const watchers = new Map();
  let last = null;
  nav('geolocation', {
    watchPosition(ok) {
      const id = seq++;
      watchers.set(id, ok);
      if (last) window.setTimeout(() => ok(last), 1);
      return id;
    },
    clearWatch: (id) => void watchers.delete(id),
    getCurrentPosition: (ok) => void window.setTimeout(() => last && ok(last), 1),
  });
  nav('permissions', { query: () => Promise.resolve({ state: 'granted', onchange: null }) });
  nav('vibrate', (pattern) => (stage.buzz(key, JSON.stringify(pattern)), true));
  nav('wakeLock', { request: () => Promise.resolve({ addEventListener() {}, release() {} }) });
  nav('getBattery', undefined);
  nav('serviceWorker', undefined);
  nav('share', undefined);
  nav('clipboard', { writeText: () => Promise.resolve() });
  nav('mediaDevices', { getUserMedia: () => new Promise(() => {}), addEventListener() {}, removeEventListener() {} });
  window.AudioContext = window.webkitAudioContext = undefined;
  window.DeviceOrientationEvent = undefined;
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  // Nobody is out there: no relays, no accounts. The map still loads from the stage's own server.
  window.WebSocket = class {
    readyState = 0;
    addEventListener() {}
    removeEventListener() {}
    send() {}
    close() {}
  };
  const realFetch = window.fetch.bind(window);
  window.fetch = (r, o) => (new URL(typeof r === 'string' ? r : (r.url ?? r.href), location.href).origin === location.origin ? realFetch(r, o) : Promise.reject(new TypeError('no internet on set')));
  Object.defineProperty(window, 'devicePixelRatio', { get: () => spec.dpr ?? 2 });

  window.__clock = {
    pid,
    key,
    spec,
    clock,
    runTimers,
    runFrames,
    stepAnimations,
    busy: () => frames.size > 0,
    fix(p) {
      last = { coords: { latitude: p.lat, longitude: p.lng, accuracy: p.acc, speed: p.spd ?? null, heading: p.hdg ?? null }, timestamp: clock.wall };
      for (const ok of watchers.values()) run(ok, last);
    },
  };
})();

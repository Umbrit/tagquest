// Battery: warn this player when their phone runs low, and tell the host's phone (the host hears about a
// player at 15% and 5%). Uses the Battery Status API, which Android browsers and the Android app have;
// iPhones don't offer it, so there it simply stays quiet.
import { app } from '../state';
import { cue } from './feedback';

interface BatteryLike extends EventTarget {
  level: number;
  charging: boolean;
}

let started = false;
let battery: BatteryLike | null = null;
let warned = 100;
let lastSent: { code: string; pct: number; charging: boolean } | null = null;

export function batteryLevel(): { pct: number; charging: boolean } | null {
  return battery ? { pct: Math.round(battery.level * 100), charging: battery.charging } : null;
}

function check() {
  const b = batteryLevel();
  if (!b) return;
  // This phone's own warning, once at 20% and once at 10% (again after charging).
  if (b.charging || b.pct > 30) warned = 100;
  else {
    const level = b.pct <= 10 ? 10 : b.pct <= 20 ? 20 : 100;
    if (level < warned) {
      warned = level;
      const inGame = !!app.session && app.session.view?.phase !== 'lobby';
      app.toast(`Battery at ${b.pct}%.${inGame ? ' Turn the brightness down, or plug in a power bank.' : ' Charge up before your next game.'}`, 'urgent', 6000);
      cue('urgent');
    }
  }
  report();
}

/** Tell the referee when the level moves by 5 points, crosses a warning line, or the charger goes in or out. */
function report() {
  const b = batteryLevel();
  const s = app.session;
  const v = s?.view;
  if (!b || !s || !v || v.phase === 'over') return;
  const p = lastSent;
  const crossed = (line: number) => p && p.pct > line && b.pct <= line;
  if (p && p.code === s.code && p.charging === b.charging && Math.abs(p.pct - b.pct) < 5 && !crossed(15) && !crossed(5)) return;
  lastSent = { code: s.code, pct: b.pct, charging: b.charging };
  void s.send({ t: 'battery', pct: b.pct, charging: b.charging }).then((r) => {
    if (!r.ok) lastSent = null;
  });
}

export function startBattery() {
  if (started) return;
  started = true;
  const nav = navigator as any;
  if (typeof nav.getBattery !== 'function') return;
  nav
    .getBattery()
    .then((b: BatteryLike) => {
      battery = b;
      b.addEventListener('levelchange', check);
      b.addEventListener('chargingchange', check);
      check();
      // Each new game hears this phone's level once it's in.
      let code = '';
      app.subscribe(() => {
        const s = app.session;
        const c = s?.view ? s.code : '';
        if (c !== code) {
          code = c;
          if (c) setTimeout(report, 1500);
        }
      });
    })
    .catch(() => {});
}

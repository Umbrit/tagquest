// Lobby GPS readiness: each phone tells the host whether it can see its location (ok, weak or none), so the
// host can wait for everyone before starting. Only the quality is sent; coordinates stay on the phone until
// a round starts.
import type { GpsQuality } from '../../engine/types';
import { app } from '../state';
import { locator } from './locator';

let started = false;
let last: { code: string; q: GpsQuality } | null = null;

export function gpsQuality(): GpsQuality {
  const f = locator.fix;
  if (locator.permission === 'denied' || !f || Date.now() - f.t > 60_000) return 'none';
  return f.acc > 60 ? 'weak' : 'ok';
}

function report() {
  const s = app.session;
  const v = s?.view;
  if (!s || !v || v.phase !== 'lobby') return;
  const q = gpsQuality();
  if (last && last.code === s.code && last.q === q) return;
  last = { code: s.code, q };
  void s.send({ t: 'gps', q }).then((r) => {
    if (!r.ok && last?.code === s.code) last = null;
  });
}

export function startGpsReady() {
  if (started) return;
  started = true;
  locator.subscribe(report);
  app.subscribe(report);
  // A fix goes stale without any event, so look again now and then.
  setInterval(report, 10_000);
}

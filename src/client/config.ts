// Runtime switches, from the URL (?relays=…&tiles=…&sim=1) or saved settings.
// Used by tests and power users; normal players never need them.

function params(): URLSearchParams {
  try {
    const q = new URLSearchParams(location.search);
    // also accept params after the hash route, e.g. #/join/ABC?sim=1
    const h = location.hash.split('?')[1];
    if (h) new URLSearchParams(h).forEach((v, k) => q.set(k, v));
    return q;
  } catch {
    return new URLSearchParams();
  }
}

function saved(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function tileUrlOverride(): string | null {
  return params().get('tiles') || saved('tq.tiles') || null;
}

export function relayOverride(): string[] | undefined {
  const raw = params().get('relays') || saved('tq.relays');
  if (!raw) return undefined;
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^wss?:\/\//.test(s));
  return list.length ? list : undefined;
}

export function setRelayOverride(list: string[] | null) {
  try {
    if (list && list.length) localStorage.setItem('tq.relays', list.join(','));
    else localStorage.removeItem('tq.relays');
  } catch {}
}

export function forceSim(): boolean {
  return params().get('sim') === '1';
}

export function debug(): boolean {
  return params().has('debug');
}

export const APP_VERSION = '0.1.0';

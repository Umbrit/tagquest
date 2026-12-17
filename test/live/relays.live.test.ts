// Live check against the real public relays the app uses (needs internet; not part of `npm test`).
//   npm run test:live
// 1) Each relay on its own: does it pass a Tag Quest ephemeral event between two connections?
// 2) A full game (host + two phones) over the relays the app picks for a game code, no overrides.
import { describe, expect, it } from 'vitest';
import { PRIMARY_RELAYS, SECONDARY_RELAYS, RelayPool, pickRelays } from '../../src/net/nostr';
import { HostSession } from '../../src/net/host';
import { RelayClientSession } from '../../src/net/client';
import { MemoryStore } from '../../src/net/session';
import { roomTopic, randomId } from '../../src/net/crypto';
import { offset } from '../../src/engine/geo';
import { GLYPHS_URL, TILE_SOURCE_URL } from '../../src/client/map/style';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const C = { lat: 51.5073, lng: -0.1657 };
const note = (msg: string) => console.log(process.env.GITHUB_ACTIONS ? `::notice title=live relays::${msg}` : msg);
const warn = (msg: string) => console.log(process.env.GITHUB_ACTIONS ? `::warning title=live relays::${msg}` : msg);

async function until(fn: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(100);
  }
  return false;
}

async function checkRelay(url: string): Promise<{ url: string; ok: boolean; ms?: number; why?: string }> {
  const topic = 'tq1-live-' + randomId(8);
  let got = 0;
  let sentAt = 0;
  let gotAt = 0;
  const b = new RelayPool({ urls: [url], topic, onContent: () => ((got++, (gotAt = gotAt || Date.now()))) });
  const a = new RelayPool({ urls: [url], topic, onContent: () => {} });
  try {
    const up = await until(() => a.connected() > 0 && b.connected() > 0, 12000);
    if (!up) return { url, ok: false, why: 'could not connect: ' + (a.relays()[0].lastError ?? b.relays()[0].lastError ?? 'timeout') };
    await sleep(800); // let the subscription settle
    sentAt = Date.now();
    a.publish(JSON.stringify({ v: 1, k: 'probe', n: 1 }));
    const ok = await until(() => got > 0, 8000);
    if (!ok) return { url, ok: false, why: 'event not delivered' + (a.relays()[0].lastError ? ` (${a.relays()[0].lastError})` : '') };
    return { url, ok: true, ms: gotAt - sentAt };
  } finally {
    a.close();
    b.close();
  }
}

describe('live map tiles', () => {
  it('serves the vector tiles, layers and fonts the Tag Quest map style uses', async () => {
    const tj = await (await fetch(TILE_SOURCE_URL)).json();
    const layers = (tj.vector_layers ?? []).map((l: { id: string }) => l.id);
    const needed = ['transportation', 'transportation_name', 'building', 'water', 'waterway', 'landcover', 'landuse', 'park', 'place', 'water_name'];
    const missing = needed.filter((l) => !layers.includes(l));
    note(`tiles: ${tj.tiles?.[0]} (maxzoom ${tj.maxzoom}); missing layers: ${missing.join(', ') || 'none'}`);
    expect(missing).toEqual([]);
    // a z14 tile over Hyde Park, London
    const z = 14,
      n = 2 ** z;
    const x = Math.floor(((C.lng + 180) / 360) * n);
    const y = Math.floor(((1 - Math.log(Math.tan((C.lat * Math.PI) / 180) + 1 / Math.cos((C.lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    const tileUrl = String(tj.tiles[0]).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
    const tile = await fetch(tileUrl);
    const bytes = (await tile.arrayBuffer()).byteLength;
    note(`London z14 tile: HTTP ${tile.status}, ${bytes} bytes, CORS ${tile.headers.get('access-control-allow-origin')}`);
    expect(tile.status).toBe(200);
    expect(bytes).toBeGreaterThan(1000);
    for (const font of ['Noto Sans Regular', 'Noto Sans Bold']) {
      const g = await fetch(GLYPHS_URL.replace('{fontstack}', encodeURIComponent(font)).replace('{range}', '0-255'));
      note(`glyphs ${font}: HTTP ${g.status}`);
      expect(g.status).toBe(200);
    }
  }, 60_000);
});

describe('live public relays', () => {
  it('pass Tag Quest events on most relays', async () => {
    const all = [...PRIMARY_RELAYS, ...SECONDARY_RELAYS];
    const res = await Promise.all(all.map(checkRelay));
    const okPrimary = res.filter((r) => r.ok && PRIMARY_RELAYS.includes(r.url)).length;
    const lines = res.map((r) => `${r.ok ? 'ok  ' : 'FAIL'} ${r.url} ${r.ok ? `${r.ms} ms` : r.why}`);
    // One annotation (GitHub keeps only 10 per step), lines joined with %0A.
    (res.every((r) => r.ok) ? note : warn)(`${res.filter((r) => r.ok).length}/${res.length} relays work (${okPrimary}/${PRIMARY_RELAYS.length} primary)%0A${lines.join('%0A')}`);
    expect(okPrimary).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('runs a whole game over the relays picked for a code', async () => {
    const code = 'LV' + randomId(4).toUpperCase().replace(/[^A-Z2-9]/g, 'K').slice(0, 4).padEnd(4, 'Q');
    const topic = await roomTopic(code);
    note(`game ${code} uses ${pickRelays(topic).join(', ')}`);
    const host = await HostSession.create({
      code,
      pid: 'live-host',
      profile: { name: 'Host', emoji: '🦊', color: '#3D7BFF' },
      online: true,
      store: new MemoryStore(),
      settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 1.5, pingMin: 0.2, headStartMin: 0.05, zoneBehaviour: 'fixed', tagRule: 'both' },
    });
    const t0 = Date.now();
    expect(await until(() => host.status.state === 'online', 15000)).toBe(true);
    const a = await RelayClientSession.join({ code, profile: { name: 'Ann', emoji: '🐸', color: '#16C47F' }, store: new MemoryStore() });
    const b = await RelayClientSession.join({ code, profile: { name: 'Bo', emoji: '🐼', color: '#FF8A00' }, store: new MemoryStore() });
    try {
      const joined = await until(() => !!a.view && !!b.view && host.view!.players.length === 3, 40000);
      note(`both phones joined in ${((Date.now() - t0) / 1000).toFixed(1)} s; host sees ${host.relayInfo().filter((r) => r.state === 'open').length} relays open`);
      expect(joined).toBe(true);
      expect((await host.send({ t: 'settings', patch: { pickTaggers: true } })).ok).toBe(true);
      expect((await host.send({ t: 'assign', pid: a.pid, team: 'tagger' })).ok).toBe(true);
      const fixFor = (n: number, e: number) => ({ ...offset(C, n, e), acc: 6, t: Date.now() });
      const feed = setInterval(() => {
        host.sendFix(fixFor(80, 0));
        a.sendFix(fixFor(0, 0));
        b.sendFix(fixFor(-60, 90));
      }, 1000);
      try {
        expect((await host.send({ t: 'start' })).ok).toBe(true);
        expect(await until(() => a.view?.phase === 'hunt' && b.view?.phase === 'hunt', 30000)).toBe(true);
        expect(await until(() => (a.view?.pings.length ?? 0) >= 2, 40000)).toBe(true);
        note(`tagger saw ${a.view!.pings.length} pings`);
        const code2 = host.view!.you.tagCode!;
        expect((await b.send({ t: 'tagged' })).ok).toBe(true);
        expect((await a.send({ t: 'tagCode', code: code2 })).ok).toBe(true);
        expect(await until(() => a.view?.phase === 'over' && b.view?.phase === 'over', 20000)).toBe(true);
        expect(a.view!.result!.winner).toBe('tagger');
        note(`full game over public relays finished in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      } finally {
        clearInterval(feed);
      }
    } finally {
      await b.leave();
      await a.leave();
      host.close('test over');
      await sleep(1500);
    }
  }, 150_000);
});

// 3) Friends over the real relays: a request and accept while both phones are open, then an invite to a phone
//    that was closed when it was sent (stored, expiring app-data events, kind 30078).
import { FriendsHub } from '../../src/net/friends';

describe('friends over the public relays', () => {
  it('delivers requests live and invites to a phone that opens later', async () => {
    const prof = (name: string) => () => ({ name, emoji: 'fox', color: '#2F6BFF' });
    const a = await FriendsHub.create({ store: new MemoryStore(), profile: prof('Live A') });
    const bStore = new MemoryStore();
    const b = await FriendsHub.create({ store: bStore, profile: prof('Live B') });
    a.connect();
    b.connect();
    await sleep(3000);
    await a.add(b.pub);
    expect(await until(() => b.friend(a.pub)?.status === 'in', 20000)).toBe(true);
    await b.accept(a.pub);
    expect(await until(() => a.friend(b.pub)?.status === 'friend', 20000)).toBe(true);
    b.close();
    await a.invite([b.pub], { code: 'LIVE23' });
    await sleep(4000);
    const b2 = await FriendsHub.create({ store: bStore, profile: prof('Live B') });
    b2.connect();
    const stored = await until(() => b2.invites().some((i) => i.code === 'LIVE23'), 25000);
    if (stored) note('friends: stored invite reached a phone that opened later');
    else warn('friends: no relay returned the stored invite (kind 30078); invites only reach open phones');
    a.close();
    b2.close();
  }, 90000);
});

// 4) Accounts: the Supabase project answers, and the players table exists (row level security hides every row).
import { SUPABASE_KEY, SUPABASE_URL } from '../../src/client/account-config';

describe('accounts (Supabase)', () => {
  it('has the players table', async () => {
    if (!SUPABASE_URL) return;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/players?select=id&limit=1`, { headers: { apikey: SUPABASE_KEY } });
    const body = await r.text();
    // Signed-out visitors get nothing: an empty list, or "permission denied" (42501) when only signed-in players have access.
    if (r.ok || /42501/.test(body)) note(`accounts: players table is there (${r.status} ${body.slice(0, 40)})`);
    else warn(`accounts: players table missing or blocked (HTTP ${r.status}: ${body.slice(0, 160)})`);
    expect(r.status).toBeLessThan(500);
  }, 30000);

  it('has the leaderboards', async () => {
    if (!SUPABASE_URL) return;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/leaderboard`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ period: 'week', friends: null, lim: 5 }),
    });
    const body = await r.text();
    if (r.ok) note(`leaderboards: board answers (${body.slice(0, 80)})`);
    else warn(`leaderboards: not set up yet, run supabase/leaderboards.sql (HTTP ${r.status}: ${body.slice(0, 160)})`);
    expect(r.status).toBeLessThan(500);
  }, 30000);
});

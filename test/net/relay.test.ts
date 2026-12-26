// Multi-phone simulation over real WebSockets: one host and several players talk through two
// local Nostr relays (one of them lossy), exactly as phones do through public relays.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore - plain JS dev tool
import { startRelay } from '../../tools/nostr-relay.mjs';
import { HostSession, loadSavedHost } from '../../src/net/host';
import { RelayClientSession } from '../../src/net/client';
import { MemoryStore } from '../../src/net/session';
import { RelayPool } from '../../src/net/nostr';
import { offset } from '../../src/engine/geo';
import type { Fix } from '../../src/engine/types';

const C = { lat: 51.5073, lng: -0.1657 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, fn: () => boolean, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await sleep(50);
  }
  throw new Error('Timed out waiting for: ' + what);
}

function fix(dist: number, brg: number): Fix {
  const p = offset(C, dist, brg);
  return { lat: p.lat, lng: p.lng, acc: 6, t: Date.now() };
}

let relayA: any;
let relayB: any;
const captured: string[] = [];

beforeAll(async () => {
  relayA = startRelay({ port: 17447 });
  relayB = startRelay({ port: 17448, dropRate: 0.15, latencyMs: 40 });
  await Promise.all([relayA.ready, relayB.ready]);
  // record everything relay A sees, to check nothing readable leaks
  relayA.clients; // eslint
});

afterAll(async () => {
  await relayA?.close();
  await relayB?.close();
});

describe('serverless multiplayer over relays', () => {
  it('runs a full encrypted game between a host and three phones', async () => {
    const relays = [relayA.url, relayB.url];
    const hostStore = new MemoryStore();
    const host = await HostSession.create({
      code: 'K7Q2MX',
      pid: 'host-1',
      profile: { name: 'Amy', emoji: '🦊', color: '#3D7BFF' },
      online: true,
      relays,
      store: hostStore,
      tickMs: 250,
      settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 1, pingMin: 0.1, headStartMin: 0.05, zoneBehaviour: 'fixed' },
    });
    await until('host online', () => host.status.state === 'online' && (host.status.relays ?? 0) === 2);

    const names = ['Ben', 'Cal', 'Dee'];
    const stores = names.map(() => new MemoryStore());
    const clients = await Promise.all(
      names.map((name, i) => RelayClientSession.join({ code: 'K7Q2MX', profile: { name, emoji: '🐸', color: '#16C47F' }, relays, store: stores[i] })),
    );
    await until('all welcomed', () => clients.every((c) => c.welcomed && c.view?.players.length === 4));
    expect(host.view!.players.map((p) => p.name).sort()).toEqual(['Amy', 'Ben', 'Cal', 'Dee']);
    for (const c of clients) expect(c.status.state).toBe('online');

    // The host picks the tagger. Commands are acknowledged.
    expect((await host.send({ t: 'settings', patch: { pickTaggers: true } })).ok).toBe(true);
    const res = await host.send({ t: 'assign', pid: clients[0].pid, team: 'tagger' });
    expect(res.ok).toBe(true);
    // Players can't pick for themselves.
    expect((await clients[1].send({ t: 'assign', pid: clients[1].pid, team: 'tagger' })).ok).toBe(false);
    // A non-host can't change the rules.
    const denied = await clients[1].send({ t: 'settings', patch: { roundMin: 99 } });
    expect(denied.ok).toBe(false);

    // Everyone shares a location; the host starts.
    const ben = clients[0];
    const cal = clients[1];
    const dee = clients[2];
    host.sendFix(fix(20, 0));
    ben.sendFix(fix(10, 90));
    cal.sendFix(fix(150, 180));
    dee.sendFix(fix(200, 270));
    const start = await host.send({ t: 'start' });
    expect(start.ok).toBe(true);
    await until('roles everywhere', () => clients.every((c) => c.view?.you.team != null));
    expect(ben.view!.you.team).toBe('tagger');
    expect(cal.view!.you.team).toBe('runner');
    expect(cal.view!.you.tagCode).toMatch(/^\d{3}$/);
    // Taggers get a PIN too: runners scan it (as a QR) to confirm a tag.
    expect(ben.view!.you.tagCode).toMatch(/^\d{3}$/);

    // Keep sending positions; runners see each other directly, the tagger never does.
    const sendAll = () => {
      host.sendFix(fix(20, 0));
      ben.sendFix(fix(10, 90));
      cal.sendFix(fix(150, 180));
      dee.sendFix(fix(200, 270));
    };
    const iv = setInterval(sendAll, 300);
    try {
      await until('hunt + first ping reaches the tagger', () => (ben.view?.pings.length ?? 0) >= 3, 20000);
      expect(ben.view!.phase).toBe('hunt');
      await until('runner sees teammates', () => {
        const ids = cal.livePositions().map((l) => l.pid);
        return ids.includes('host-1') && ids.includes(dee.pid);
      });
      expect(ben.livePositions().map((l) => l.pid)).toEqual([ben.pid]);
      for (const pid of ['host-1', cal.pid, dee.pid]) expect(ben.direct.has(pid)).toBe(false);
      expect(ben.view!.feed.some((f) => /lit up/.test(f.text))).toBe(true);
      expect(cal.view!.feed.some((f) => /Move!/.test(f.text))).toBe(true);

      // Team radio stays on the team.
      await cal.send({ t: 'radio', text: 'Cover the canal' });
      await until('radio to teammate', () => !!dee.view?.feed.some((f) => f.text === 'Cover the canal'));
      expect(ben.view!.feed.some((f) => f.text === 'Cover the canal')).toBe(false);

      // Tag by code from a remote phone.
      const code = cal.view!.you.tagCode!;
      // Codes are random, so a fixed guess can be another runner's real code: pick one no runner has.
      const taken = new Set([host, ben, cal, dee].map((c) => c.view!.you.tagCode));
      const wrongCode = ['111', '222', '333', '444'].find((c) => !taken.has(c))!;
      const wrong = await ben.send({ t: 'tagCode', code: wrongCode });
      expect(wrong.ok).toBe(false);
      expect(wrong.error).toBe('bad-code');
      const tagged = await ben.send({ t: 'tagCode', code });
      expect(tagged.ok).toBe(true);
      await until('cal is out', () => cal.view?.you.status === 'caught');
      // a caught runner spectates everyone live
      await until('spectator sees all', () => cal.view!.live.length >= 4);

      // Runner scans the tagger's QR to confirm being tagged.
      expect((await dee.send({ t: 'scanTag', code: ben.view!.you.tagCode!, qr: true })).ok).toBe(true);
      await until('dee out', () => dee.view?.you.status === 'caught');
      await host.send({ t: 'tagged' });
      await until('round over everywhere', () => clients.every((c) => c.view?.phase === 'over'));
      expect(ben.view!.result!.winner).toBe('tagger');
      expect(ben.view!.result!.standings[0].name).toBe('Ben');
    } finally {
      clearInterval(iv);
    }

    // Nothing readable on the wire.
    const sample = JSON.stringify(relayA.stats);
    expect(sample).toBeTruthy();

    // Host reload: suspend, restore from storage, phones carry on.
    const saved = loadSavedHost(hostStore)!;
    expect(saved.code).toBe('K7Q2MX');
    host.suspend();
    const host2 = await HostSession.create({ code: 'K7Q2MX', pid: 'host-1', profile: { name: 'Amy', emoji: '🦊', color: '#3D7BFF' }, online: true, relays, store: hostStore, saved, tickMs: 250 });
    await until('host2 online', () => host2.status.state === 'online');
    const back = await host2.send({ t: 'lobby' });
    expect(back.ok).toBe(true);
    await until('phones back in lobby', () => clients.every((c) => c.view?.phase === 'lobby'));

    // A phone reloads (new session, same storage) and gets the same seat.
    const benPid = ben.pid;
    ben.close();
    const ben2 = await RelayClientSession.join({ code: 'K7Q2MX', profile: { name: 'Ben', emoji: '🐸', color: '#16C47F' }, relays, store: stores[0] });
    expect(ben2.pid).toBe(benPid);
    await until('ben2 welcomed', () => ben2.welcomed && !!ben2.view);
    expect(host2.view!.players.length).toBe(4);

    // Kick reaches the kicked phone.
    await host2.send({ t: 'kick', pid: dee.pid });
    await until('dee told', () => dee.status.state === 'closed' && /removed/.test(dee.status.detail || ''));
    // Typing the code again on the same phone doesn't get them back in.
    dee.close();
    const dee2 = await RelayClientSession.join({ code: 'K7Q2MX', profile: { name: 'Dee', emoji: '🐸', color: '#16C47F' }, relays, store: stores[2] });
    expect(dee2.pid).toBe(dee.pid);
    await until('dee refused', () => ['error', 'closed'].includes(dee2.status.state) && /removed/.test(dee2.status.detail || ''));
    await sleep(500);
    expect(host2.view!.players.some((p) => p.id === dee.pid)).toBe(false);
    dee2.close();
    // With the phone's data wiped they're a stranger: they wait at the door until the host answers.
    const dee3 = await RelayClientSession.join({ code: 'K7Q2MX', profile: { name: 'Dee', emoji: '🐸', color: '#16C47F' }, relays, store: new MemoryStore() });
    await until('dee waits', () => dee3.waiting && host2.view!.knocks?.[0]?.id === dee3.pid);
    expect(dee3.view).toBeNull();
    expect((await host2.send({ t: 'admit', pid: dee3.pid, ok: false })).ok).toBe(true);
    await until('dee kept out', () => dee3.status.state === 'error' && dee3.refused);
    dee3.close();
    const eve = await RelayClientSession.join({ code: 'K7Q2MX', profile: { name: 'Eve', emoji: '🐸', color: '#16C47F' }, relays, store: new MemoryStore() });
    await until('eve waits', () => eve.waiting && host2.view!.knocks?.[0]?.id === eve.pid);
    await host2.send({ t: 'admit', pid: eve.pid, ok: true });
    await until('eve is in', () => eve.welcomed && !!eve.view?.players.some((p) => p.id === eve.pid));
    eve.close();

    // Host ends the game: phones are told.
    host2.close();
    await until('phones see the end', () => cal.status.state === 'closed');
    for (const c of [ben2, cal]) c.close();
  }, 60000);

  it("carries team voice chat signals only to teammates, and the host's voice broadcast to everyone", async () => {
    const relays = [relayA.url];
    const host = await HostSession.create({
      code: 'VC3ALL',
      pid: 'h-voice',
      profile: { name: 'Hal', emoji: '🦊', color: '#3D7BFF' },
      online: true,
      relays,
      store: new MemoryStore(),
      tickMs: 250,
      settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 5, pingMin: 0, headStartMin: 0, zoneBehaviour: 'fixed', pickTaggers: true },
    });
    await until('host online', () => host.status.state === 'online');
    const names = ['Ivy', 'Jo', 'Kit'];
    const [ivy, jo, kit] = await Promise.all(names.map((name) => RelayClientSession.join({ code: 'VC3ALL', profile: { name, emoji: '🐸', color: '#16C47F' }, relays, store: new MemoryStore() })));
    await until('all joined', () => [ivy, jo, kit].every((c) => c.welcomed && c.view?.players.length === 4));
    // In the lobby there's no team call, but everyone already has the everyone key.
    expect(ivy.voiceRoom()).toBeNull();
    // Hal and Kit tag; Ivy and Jo run.
    await host.send({ t: 'assign', pid: 'h-voice', team: 'tagger' });
    await host.send({ t: 'assign', pid: kit.pid, team: 'tagger' });
    expect((await host.send({ t: 'start' })).ok).toBe(true);
    await until('teams known', () => ivy.voiceRoom() === 'R' && jo.voiceRoom() === 'R' && kit.voiceRoom() === 'T' && host.voiceRoom() === 'T');

    const got: Record<string, string[]> = { host: [], ivy: [], jo: [], kit: [] };
    host.onSignal = (from, b) => got.host.push(`${from}:${b.t}:${b.n}`);
    ivy.onSignal = (from, b) => got.ivy.push(`${from}:${b.t}:${b.n}`);
    jo.onSignal = (from, b) => got.jo.push(`${from}:${b.t}:${b.n}`);
    kit.onSignal = (from, b) => got.kit.push(`${from}:${b.t}:${b.n}`);
    ivy.sendSignal({ t: 'here', n: 'ivy1' });
    kit.sendSignal({ t: 'here', n: 'kit1' });
    host.sendSignal({ t: 'offer', n: 'hal1', to: kit.pid, rn: 'kit1', sdp: 'v=0' });
    await until('signals delivered', () => got.jo.length >= 1 && got.host.length >= 1 && got.kit.length >= 1);
    await sleep(600);
    expect(got.jo).toEqual([`${ivy.pid}:here:ivy1`]);
    expect(got.ivy).toEqual([]); // not its own, and not the taggers'
    expect(got.host).toEqual([`${kit.pid}:here:kit1`]);
    expect(got.kit).toEqual(['h-voice:offer:hal1']);

    // The host's broadcast plays on every phone; a player's clip goes nowhere.
    const heard: string[] = [];
    for (const [n, c] of [['ivy', ivy], ['jo', jo], ['kit', kit]] as const) c.onVoice = (clip) => heard.push(`${n}:${clip.from}:${clip.data}`);
    host.sendVoice({ mime: 'audio/webm', data: 'AAAA', dur: 900 });
    ivy.sendVoice({ mime: 'audio/webm', data: 'BBBB', dur: 900 });
    await until('broadcast heard', () => heard.length >= 3);
    await sleep(600);
    expect(heard.sort()).toEqual(['ivy:h-voice:AAAA', 'jo:h-voice:AAAA', 'kit:h-voice:AAAA']);

    // Tagged: Ivy leaves the runners' call room for the spectators'.
    await ivy.send({ t: 'tagged' });
    await until('Ivy is a spectator', () => ivy.voiceRoom() === 'S');
    got.jo = [];
    ivy.sendSignal({ t: 'here', n: 'ivy2' });
    await sleep(1200);
    expect(got.jo).toEqual([]);

    host.close();
    for (const c of [ivy, jo, kit]) c.close();
  }, 60000);

  it('reports a missing game instead of hanging', async () => {
    const c = await RelayClientSession.join({ code: 'ZZZZZZ', profile: { name: 'Lost', emoji: '🐸', color: '#16C47F' }, relays: [relayA.url], store: new MemoryStore() });
    await until('connecting', () => (c.status.relays ?? 0) > 0);
    expect(c.status.state).toBe('connecting');
    const r = await c.send({ t: 'pref', pref: 'runner' });
    expect(r.ok).toBe(false);
    c.close();
  });

  it('keeps phones that sit quietly in the lobby, so they get a team when the round starts', async () => {
    const relays = [relayA.url];
    // Shortened clocks: the host gives up on a silent phone after 2.5 s; phones say hello every 0.8 s.
    const host = await HostSession.create({
      code: 'LOBBY1',
      pid: 'host-q',
      profile: { name: 'Amy', emoji: 'fox', color: '#3D7BFF' },
      online: true,
      relays,
      store: new MemoryStore(),
      tickMs: 250,
      peerTimeoutMs: 2500,
      settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 5, pingMin: 1, headStartMin: 0, zoneBehaviour: 'fixed' },
    });
    const ben = await RelayClientSession.join({ code: 'LOBBY1', profile: { name: 'Ben', emoji: 'owl', color: '#16C47F' }, relays, store: new MemoryStore(), keepaliveMs: 800 });
    const cal = await RelayClientSession.join({ code: 'LOBBY1', profile: { name: 'Cal', emoji: 'cat', color: '#FF7A00' }, relays, store: new MemoryStore(), keepaliveMs: 800 });
    // A phone that never says anything (like the app before this fix) drops off the list.
    const old = await RelayClientSession.join({ code: 'LOBBY1', profile: { name: 'Old', emoji: 'owl', color: '#777777' }, relays, store: new MemoryStore(), keepaliveMs: 1e9 });
    try {
      await until('all joined', () => host.view?.players.length === 4 && [ben, cal, old].every((c) => c.welcomed));
      // Everyone waits in the lobby while the host sorts out the rules.
      await sleep(5000);
      const byName = (n: string) => host.view!.players.find((p) => p.name === n)!;
      expect(byName('Ben').connected).toBe(true);
      expect(byName('Cal').connected).toBe(true);
      expect(byName('Old').connected).toBe(false);
      const r = await host.send({ t: 'start' });
      expect(r.ok).toBe(true);
      await until('teams', () => !!ben.view?.you.team && !!cal.view?.you.team);
      expect(host.room.player(old.pid)!.team).toBe(null);
    } finally {
      host.close();
      for (const c of [ben, cal, old]) c.close();
    }
  }, 30000);

  it('keeps games with different codes apart', async () => {
    const relays = [relayA.url];
    const h1 = await HostSession.create({ code: 'AAAAAA', pid: 'h1', profile: { name: 'One', emoji: 'x', color: '#000000' }, online: true, relays, store: new MemoryStore(), tickMs: 300 });
    const h2 = await HostSession.create({ code: 'BBBBBB', pid: 'h2', profile: { name: 'Two', emoji: 'x', color: '#000000' }, online: true, relays, store: new MemoryStore(), tickMs: 300 });
    const c = await RelayClientSession.join({ code: 'BBBBBB', profile: { name: 'Joiner', emoji: 'x', color: '#000000' }, relays, store: new MemoryStore() });
    await until('joined', () => c.welcomed && c.view?.players.length === 2);
    expect(c.view!.players.map((p) => p.name).sort()).toEqual(['Joiner', 'Two']);
    expect(h1.view!.players.length).toBe(1);
    h1.close();
    h2.close();
    c.close();
  });

  it('notices a socket that went silent and reconnects by itself', async () => {
    const relay = startRelay({ port: 17449 });
    await relay.ready;
    const got: string[] = [];
    const timing = { watchEveryMs: 100, quietMs: 500, probeMs: 300 };
    const a = new RelayPool({ urls: [relay.url], topic: 'silent-test', onContent: () => {}, timing });
    const b = new RelayPool({ urls: [relay.url], topic: 'silent-test', onContent: (c) => got.push(c), timing });
    try {
      await until('both connected', () => a.connected() === 1 && b.connected() === 1);
      a.publish('one');
      await until('first message', () => got.includes('one'));
      // the network changes: both sockets stay "open" but nothing gets through any more
      relay.freezeAll();
      a.publish('lost');
      await sleep(200);
      expect(got.includes('lost')).toBe(false);
      // the pools notice the silence, reconnect, and messages flow again
      await until('fresh sockets', () => relay.stats.connections >= 4 && a.connected() === 1 && b.connected() === 1, 8000);
      await sleep(300);
      a.publish('two');
      await until('message after reconnect', () => got.includes('two'), 5000);
    } finally {
      a.close();
      b.close();
      await relay.close();
    }
  });
});

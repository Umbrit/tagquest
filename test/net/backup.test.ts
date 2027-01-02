// The backup host: the referee's phone dies, sleeps, leaves or is removed, and another phone carries the game on.
// Real sessions over a local relay, with shortened waits.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore - plain JS dev tool
import { startRelay } from '../../tools/nostr-relay.mjs';
import { HostSession, loadSavedHost, HOST_SAVE_KEY } from '../../src/net/host';
import { RelayClientSession, JOIN_SAVE_KEY } from '../../src/net/client';
import { GameSession } from '../../src/net/game';
import { MemoryStore } from '../../src/net/session';
import { offset } from '../../src/engine/geo';
import type { Settings } from '../../src/engine/types';

const C = { lat: 51.5073, lng: -0.1657 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, fn: () => unknown, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await sleep(40);
  }
  throw new Error('Timed out waiting for: ' + what);
}

let relay: any;
const open: GameSession[] = [];
beforeAll(async () => {
  relay = startRelay({ port: 17471, latencyMs: 20 });
  await relay.ready;
});
afterAll(async () => {
  for (const s of open) s.close();
  await relay.close();
});

const profile = (name: string) => ({ name, emoji: 'fox', color: '#3D7BFF' });
const base: Partial<Settings> = { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 10, pingMin: 0, headStartMin: 0, zoneBehaviour: 'fixed', pickTaggers: true };
const TAKEOVER = 2500;
const referee = { tickMs: 200, sleptMs: 1500, hostAwayMs: 2000 };

type Seat = GameSession & { store: MemoryStore };
async function hostGame(code: string, name = 'Amy', settings: Partial<Settings> = {}, saved?: any, store = new MemoryStore()): Promise<Seat> {
  const s = await GameSession.host(
    { code, pid: saved?.pid ?? 'h-' + name, profile: profile(name), online: true, relays: [relay.url], store, ...referee, settings: { ...base, ...settings }, saved },
    { takeoverMs: TAKEOVER, keepaliveMs: 500, referee },
  );
  open.push(s);
  await until(name + ' online', () => (s.status.relays ?? 0) > 0);
  return Object.assign(s, { store });
}
async function join(code: string, name: string, native = false): Promise<Seat> {
  const store = new MemoryStore();
  const s = await GameSession.join({ code, profile: profile(name), relays: [relay.url], store, takeoverMs: TAKEOVER, keepaliveMs: 500, native, referee });
  open.push(s);
  await until(name + ' joined', () => s.view?.players.some((p) => p.id === s.pid));
  return Object.assign(s, { store });
}
const refs = (all: GameSession[]) => all.filter((s) => s.kind === 'host');
/** The phone's battery dies: it just stops. */
const kill = (s: GameSession) => (s.cur instanceof HostSession ? s.cur.suspend() : s.cur.close());
const texts = (s: GameSession) => s.view!.feed.map((f) => f.text);
const at = (d: number, b: number) => ({ ...offset(C, d, b), acc: 5, t: Date.now() });

describe.concurrent('backup host', () => {
  it('carries a round on when the host dies, and gives the controls back when they return', async () => {
    const amy = await hostGame('BCKUP2');
    // The Android app keeps running with the screen off, so Cal is the better backup even though Ben joined first.
    const ben = await join('BCKUP2', 'Ben');
    const cal = await join('BCKUP2', 'Cal', true);
    const dee = await join('BCKUP2', 'Dee');
    const all = [amy, ben, cal, dee];
    await until('a backup is picked', () => amy.view!.backup === cal.pid);
    await amy.send({ t: 'assign', pid: ben.pid, team: 'tagger' });
    expect((await amy.send({ t: 'start' })).ok).toBe(true);
    await until('teams', () => all.every((s) => s.view!.you.team));
    let step = 0;
    const iv = setInterval(() => {
      step++;
      ben.sendFix(at(5, 90));
      cal.sendFix(at(100 + step * 3, 180));
      dee.sendFix(at(200, 270));
      if (amy.kind === 'host') amy.sendFix(at(50, 0));
    }, 300);
    try {
      expect((await dee.send({ t: 'radio', text: 'Hide by the pond', ch: 'team' })).ok).toBe(true);
      await until('a tag code for Dee', () => dee.view!.you.tagCode);
      const deeCode = dee.view!.you.tagCode!;
      await until('Cal has a copy with the message', () => (cal.cur as any).copy?.room.feed.some((f: any) => f.text === 'Hide by the pond'));
      await sleep(1500);
      const gBefore = dee.gameNow();
      const t0 = Date.now();
      kill(amy);
      // Sent into the silence: answered by whoever takes over.
      const tag = ben.send({ t: 'tagCode', code: deeCode });
      await until('Cal referees', () => cal.kind === 'host');
      expect(cal.view!.hostId).toBe(amy.pid);
      await until('everyone follows Cal', () => [ben, dee].every((s) => s.view!.ref === cal.pid));
      expect(refs([ben, cal, dee])).toEqual([cal]);
      expect(cal.view!.phase).toBe('hunt');
      // Same clock, same history, same teams.
      expect(Math.abs(dee.gameNow() - gBefore - (Date.now() - t0))).toBeLessThan(700);
      expect(texts(cal)).toContain('Hide by the pond');
      expect(texts(ben).some((t) => t === "Amy's phone dropped out. Cal's phone is running the game now.")).toBe(true);
      expect((await tag).ok).toBe(true);
      await until('Dee is caught', () => dee.view!.you.status === 'caught');
      // Cal stands in as host after a while (not straight away).
      await until('Cal has the controls', () => cal.isHost && ben.view!.hostId === cal.pid);
      // Someone new can still join by code.
      const eve = await join('BCKUP2', 'Eve');
      expect(eve.view!.ref).toBe(cal.pid);

      // Amy's phone is back on: her saved game finds out it was replaced, and she carries on as a player and host.
      const saved = loadSavedHost(amy.store)!;
      saved.savedAt -= 60_000;
      const amy2 = await hostGame('BCKUP2', 'Amy', {}, saved, amy.store);
      await until('Amy steps down', () => amy2.kind === 'relay');
      await until('Amy has the controls back', () => amy2.isHost && amy2.view!.ref === cal.pid && cal.view!.hostId === amy2.pid);
      expect(amy2.pid).toBe(amy.pid);
      expect(amy2.view!.you.status).toBe('free');
      expect(amy2.view!.players.length).toBe(5);
      expect(loadSavedHost(amy.store)).toBeNull();
      expect(cal.kind).toBe('host');
      // Cal's route survived the change of referee (it had some before and more after).
      expect((await cal.send({ t: 'end' })).ok).toBe(false);
      expect((await amy2.send({ t: 'end' })).ok).toBe(true);
      await until('over everywhere, with the replay', () => [amy2, ben, cal, dee].every((s) => s.view!.phase === 'over' && s.replay));
      const route = ben.replay!.players.find((p) => p.pid === cal.pid)!.pts;
      expect(route.length).toBeGreaterThan(5);
      expect(ben.replay!.tags.map((t) => t.pid)).toEqual([dee.pid]);
      // The next round works too, started from Amy's phone and refereed by Cal's.
      expect((await amy2.send({ t: 'rematch' })).ok).toBe(true);
      await until('round 2', () => [amy2, ben, cal, dee, eve].every((s) => s.view!.round === 2 && s.view!.you.team));
      // The host's voice broadcast reaches everyone, the referee included.
      const heard: string[] = [];
      cal.onVoice = (c) => heard.push('cal:' + c.from);
      ben.onVoice = (c) => heard.push('ben:' + c.from);
      amy2.sendVoice({ mime: 'audio/webm', data: 'AAAA', dur: 500 });
      await until('broadcast', () => heard.length === 2);
      expect(heard.sort()).toEqual([`ben:${amy.pid}`, `cal:${amy.pid}`]);
      // Amy ends the game for everyone.
      amy2.leave();
      await until('all closed', () => [ben, cal, dee, eve].every((s) => s.status.state === 'closed'));
      expect(cal.store.getItem(HOST_SAVE_KEY)).toBeNull();
    } finally {
      clearInterval(iv);
    }
  }, 60000);

  it('survives the host and the first backup both dying, on a referee clock of its own', async () => {
    // A phone whose clock is 5 minutes off the referee's.
    const first = await hostGame('BCKUP3', 'Amy');
    await until('saved', () => loadSavedHost(first.store));
    await first.send({ t: 'here' });
    const saved = { ...loadSavedHost(first.store)!, clock: 300_000, savedAt: Date.now() - 60_000 };
    kill(first);
    const amy = await hostGame('BCKUP3', 'Amy', {}, saved);
    // Reopened after a while: it makes sure nobody took over, then carries on as the referee.
    expect((await amy.send({ t: 'here' })).ok).toBe(true);
    expect(amy.kind).toBe('host');
    const ben = await join('BCKUP3', 'Ben');
    const cal = await join('BCKUP3', 'Cal');
    await until('two backups with copies', () => [ben, cal].every((s) => (s.cur as any).copy && (s.cur as any).rank != null));
    await amy.send({ t: 'assign', pid: ben.pid, team: 'tagger' });
    expect((await amy.send({ t: 'start' })).ok).toBe(true);
    await until('teams', () => ben.view!.you.team && cal.view!.you.team);
    await sleep(1500);
    expect(Math.abs(cal.offset - 300_000)).toBeLessThan(500);
    const [one, two] = (ben.cur as any).rank === 0 ? [ben, cal] : [cal, ben];
    const g = two.gameNow();
    const t0 = Date.now();
    kill(amy);
    kill(one);
    await until('the second backup referees', () => two.kind === 'host', 12000);
    expect(two.view!.phase).toBe('hunt');
    expect(Math.abs(two.gameNow() - g - (Date.now() - t0))).toBeLessThan(700);
    expect(Math.abs(two.offset - 300_000)).toBeLessThan(500);
    two.leave();
  }, 40000);

  it('steps down when it wakes up and finds it was replaced, but not after a short nap', async () => {
    const amy = await hostGame('BCKUP4');
    const ben = await join('BCKUP4', 'Ben');
    await until('backup ready', () => (ben.cur as any).copy);
    await amy.send({ t: 'assign', pid: ben.pid, team: 'tagger' });
    await amy.send({ t: 'start' });
    await until('teams', () => ben.view!.you.team);
    // The phone sleeps: no timers, no messages.
    const freeze = (h: any) => {
      clearInterval(h.timer);
      h.closed = true;
      return () => {
        h.closed = false;
        h.timer = setInterval(() => h.tick(), 200);
        h.wake();
      };
    };
    const short = freeze(amy.cur);
    await sleep(1000);
    short();
    expect((await amy.send({ t: 'pause' })).ok).toBe(true);
    expect(amy.kind).toBe('host');
    await until('Ben sees the pause', () => ben.view!.paused);
    await amy.send({ t: 'resume' });
    await sleep(1500);
    expect(refs([amy, ben])).toEqual([amy]);

    const long = freeze(amy.cur);
    await until('Ben referees', () => ben.kind === 'host');
    long();
    // Pressing something straight after waking waits until it's clear who referees.
    expect((await amy.send({ t: 'radio', text: 'back!', ch: 'all' })).ok).toBe(true);
    expect(amy.kind).toBe('relay');
    await until('Ben got it', () => texts(ben).includes('back!'));
    expect(amy.isHost).toBe(true);
    // And the other way round: Ben's phone dies, Amy's takes the game back.
    await until('Amy is the backup', () => (amy.cur as any).copy);
    kill(ben);
    await until('Amy referees again', () => amy.kind === 'host' && amy.view!.ref === amy.pid);
    expect(texts(amy).filter((t) => t === 'back!').length).toBe(1);
    amy.leave();
  }, 45000);

  it('hands over at once when the refereeing player leaves or is removed', async () => {
    const amy = await hostGame('BCKUP5');
    const ben = await join('BCKUP5', 'Ben', true);
    const cal = await join('BCKUP5', 'Cal');
    await until('Ben is the backup', () => amy.view!.backup === ben.pid && (ben.cur as any).copy);
    const saved = () => ({ ...loadSavedHost(amy.store)!, savedAt: 0 });
    await amy.send({ t: 'here' });
    const s = saved();
    kill(amy);
    await until('Ben referees', () => ben.kind === 'host');
    const amy2 = await hostGame('BCKUP5', 'Amy', {}, s);
    await until('Amy is back, as the host', () => amy2.kind === 'relay' && amy2.isHost);
    // Amy removes Ben, whose phone is running the game.
    const kick = await amy2.send({ t: 'kick', pid: ben.pid });
    expect(kick.ok).toBe(true);
    await until('Ben is told', () => ben.status.state === 'closed' && /removed/.test(ben.status.detail ?? ''));
    expect(JSON.parse(ben.store.getItem(JOIN_SAVE_KEY)!).removed).toBe(true);
    await until('one phone referees', () => refs([amy2, cal]).length === 1 && amy2.view!.ref === cal.view!.ref && !amy2.view!.players.some((p) => p.id === ben.pid));
    expect(amy2.isHost).toBe(true);
    // The new referee knows about the removal: a new phone waits at the door until Amy lets it in.
    const zedJoins = join('BCKUP5', 'Zed');
    await until('Zed waits', () => amy2.view!.knocks?.length === 1);
    const zedId = amy2.view!.knocks![0].id;
    expect(open.find((s) => s.pid === zedId)!.waiting).toBe(true);
    expect((await amy2.send({ t: 'admit', pid: zedId, ok: true })).ok).toBe(true);
    const zed = await zedJoins;
    zed.leave();
    await until('Zed left', () => amy2.view!.players.length === 2);
    const [ref, other] = amy2.kind === 'host' ? [amy2, cal] : [cal, amy2];
    if (ref === cal) {
      await until('Amy has a copy', () => (other.cur as any).copy);
      const t0 = Date.now();
      cal.leave();
      await until('Amy referees', () => amy2.kind === 'host');
      expect(Date.now() - t0).toBeLessThan(TAKEOVER - 500);
      expect(amy2.view!.players.map((p) => p.name)).toEqual(['Amy']);
    }
    amy2.leave();
  }, 45000);

  it('keeps running when the backup is removed and its phone asks to join again before the next tick', async () => {
    const amy = await hostGame('BCKUP7');
    const ben = await join('BCKUP7', 'Ben');
    await until('Ben is the backup', () => amy.view!.backup === ben.pid);
    const h = amy.cur as any;
    clearInterval(h.timer);
    await amy.send({ t: 'kick', pid: ben.pid });
    void (ben.cur as any).sendHello();
    await until('the host drops his phone', () => !h.peers.has(ben.pid));
    h.tick();
    expect(amy.view!.backup).toBeUndefined();
    amy.leave();
  }, 20000);

  it("doesn't take over when it's the backup that lost its connection, or when the host ended the game", async () => {
    const lone = startRelay({ port: 17472 });
    await lone.ready;
    const store = new MemoryStore();
    const mk = { relays: [lone.url], takeoverMs: 1500, keepaliveMs: 500 };
    const amy = await HostSession.create({ code: 'BCKUP6', pid: 'h-amy', profile: profile('Amy'), online: true, relays: [lone.url], store, tickMs: 200, settings: base });
    // Ben's phone can lose its signal: sockets look open, nothing gets through, and new ones don't connect.
    let cut = false;
    class Patchy extends WebSocket {
      constructor(url: string) {
        super(cut ? 'ws://localhost:1' : url);
      }
      override set onmessage(fn: any) {
        super.onmessage = (e) => !cut && fn(e);
      }
    }
    const ben = await RelayClientSession.join({ WebSocketImpl: Patchy as any, code: 'BCKUP6', profile: profile('Ben'), store: new MemoryStore(), ...mk });
    let took = false;
    ben.onTakeover = () => (took = true);
    try {
      await until('copy', () => (ben as any).copy);
      cut = true;
      await sleep(7000);
      expect(took).toBe(false);
      cut = false;
      await until('back in touch', () => Date.now() - (ben as any).lastFrameAt < 1000, 20000);
      amy.close();
      await until('told', () => ben.status.state === 'closed');
      await sleep(2500);
      expect(took).toBe(false);
    } finally {
      ben.close();
      amy.suspend();
      await lone.close();
    }
  }, 40000);
});

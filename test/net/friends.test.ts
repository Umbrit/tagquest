// Friends over relays: requests, accepts, invites, offline delivery (stored events), plus watch links and
// the replay message after a round.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore - plain JS dev tool
import { startRelay } from '../../tools/nostr-relay.mjs';
import { FriendsHub, friendLink, readFriendLink, pubToUrl, pubFromUrl } from '../../src/net/friends';
import { HostSession } from '../../src/net/host';
import { RelayClientSession } from '../../src/net/client';
import { MemoryStore } from '../../src/net/session';
import { offset } from '../../src/engine/geo';

const C = { lat: 51.5073, lng: -0.1657 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, fn: () => boolean, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await sleep(40);
  }
  throw new Error('Timed out waiting for: ' + what);
}

let relay: any;
beforeAll(async () => {
  relay = startRelay({ port: 17461, capture: true });
  await relay.ready;
});
afterAll(async () => {
  await relay?.close();
});

const hub = (name: string, store = new MemoryStore()) => FriendsHub.create({ store, relays: [relay.url], profile: () => ({ name, emoji: 'fox', color: '#2F6BFF' }) });

describe('friend links', () => {
  it('round-trips a key through a link', async () => {
    const a = await hub('Amy');
    const link = friendLink('https://x.test/tq/', a.pub, 'Amy B');
    const back = readFriendLink(new URL(link).hash);
    expect(back).toEqual({ pub: a.pub, name: 'Amy B' });
    expect(pubFromUrl(pubToUrl(a.pub))).toBe(a.pub);
    expect(readFriendLink('#/friend/notakey')).toBeNull();
  });
});

describe('friends over relays', () => {
  it('adds, accepts, invites and removes', async () => {
    const a = await hub('Amy');
    const b = await hub('Ben');
    a.connect();
    b.connect();
    await sleep(300);
    const notices: string[] = [];
    b.onNotice = (t) => notices.push(t);
    expect(await a.add(b.pub, 'Ben?')).toBe('added');
    expect(a.friend(b.pub)?.status).toBe('out');
    await until('request arrives', () => b.friend(a.pub)?.status === 'in');
    expect(b.friend(a.pub)?.name).toBe('Amy');
    expect(notices[0]).toMatch(/Amy wants to be friends/);
    await b.accept(a.pub);
    await until('accepted', () => a.friend(b.pub)?.status === 'friend');
    expect(a.friend(b.pub)?.name).toBe('Ben');

    const popups: string[] = [];
    b.onInvite = (i) => popups.push(i.code);
    await a.invite([b.pub], { code: 'K7Q2MX', mode: 'classic' });
    await until('invite arrives', () => b.invites().length === 1);
    expect(popups).toEqual(['K7Q2MX']);
    expect(b.invites()[0]).toMatchObject({ code: 'K7Q2MX', name: 'Amy', from: a.pub });
    await b.markInviteSeen(b.invites()[0]);
    await until('seen', () => a.inviteSeen(b.pub, 'K7Q2MX'));
    expect(b.invites().length).toBe(0);

    await a.remove(b.pub);
    await until('removed on both', () => !b.friend(a.pub));
    // Relays only ever saw ciphertext: no names or codes.
    const all = relay.captured.join('\n');
    expect(all).not.toMatch(/Amy|Ben|K7Q2MX/);
    a.close();
    b.close();
  });

  it('gets requests and invites sent while the phone was closed', async () => {
    const a = await hub('Ali');
    const bStore = new MemoryStore();
    const b = await hub('Bo', bStore);
    const bPub = b.pub;
    b.close();
    a.connect();
    await sleep(200);
    await a.add(bPub);
    await sleep(300);
    // Bo opens the app later.
    const b2 = await hub('Bo', bStore);
    expect(b2.pub).toBe(bPub);
    b2.connect();
    await until('stored request arrives', () => b2.friend(a.pub)?.status === 'in');
    await b2.accept(a.pub);
    await until('accepted', () => a.friend(bPub)?.status === 'friend');
    b2.close();
    await a.invite([bPub], { code: 'ABCDEF' });
    await sleep(300);
    const b3 = await hub('Bo', bStore);
    b3.connect();
    await until('stored invite arrives', () => b3.invites().some((i) => i.code === 'ABCDEF'));
    // Seen messages aren't handled twice when the relay sends them again.
    const b4 = await hub('Bo', bStore);
    b3.close();
    b4.connect();
    await sleep(500);
    expect(b4.friends().filter((f) => f.pub === a.pub).length).toBe(1);
    a.close();
    b4.close();
  });

  it('takes an invite back when the game ends, even for a phone that was closed', async () => {
    const a = await hub('Eli');
    const bStore = new MemoryStore();
    const b = await hub('Fay', bStore);
    a.connect();
    b.connect();
    await sleep(200);
    await a.add(b.pub);
    await until('request', () => b.friend(a.pub)?.status === 'in');
    await b.accept(a.pub);
    await until('friends', () => a.friend(b.pub)?.status === 'friend');
    const gone: string[] = [];
    b.onInviteGone = (c) => gone.push(c);
    await a.invite([b.pub], { code: 'QWERTY' });
    await until('invite', () => b.invites().some((i) => i.code === 'QWERTY'));
    await a.gameEnded('QWERTY');
    await until('invite withdrawn', () => b.invites().length === 0);
    expect(gone).toEqual(['QWERTY']);
    // A phone opened later gets both stored messages and keeps no invite.
    b.close();
    await a.invite([b.pub], { code: 'ZXCVBN' });
    await a.gameEnded('ZXCVBN');
    await sleep(300);
    const b2 = await hub('Fay', bStore);
    b2.connect();
    await sleep(800);
    expect(b2.invites()).toEqual([]);
    a.close();
    b2.close();
  });

  it('treats two requests at once as a yes', async () => {
    const a = await hub('Cat');
    const b = await hub('Dan');
    a.connect();
    b.connect();
    await sleep(200);
    await Promise.all([a.add(b.pub), b.add(a.pub)]);
    await until('both friends', () => a.friend(b.pub)?.status === 'friend' && b.friend(a.pub)?.status === 'friend');
    a.close();
    b.close();
  });
});

describe('watch links and the replay', () => {
  it('lets a phone join to watch, and sends everyone the replay after the round', async () => {
    const relays = [relay.url];
    const host = await HostSession.create({
      code: 'WATCH2',
      pid: 'host-w',
      profile: { name: 'Hal', emoji: 'fox', color: '#3D7BFF' },
      online: true,
      relays,
      store: new MemoryStore(),
      tickMs: 250,
      settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 1, pingMin: 0, headStartMin: 0, zoneBehaviour: 'fixed' },
    });
    const p1 = await RelayClientSession.join({ code: 'WATCH2', profile: { name: 'Pia', emoji: 'owl', color: '#16C47F' }, relays, store: new MemoryStore() });
    const w = await RelayClientSession.join({ code: 'WATCH2', profile: { name: 'Wes', emoji: 'owl', color: '#16C47F' }, relays, store: new MemoryStore(), watch: true });
    await until('joined', () => !!p1.view && !!w.view && host.view!.players.length === 3);
    expect(host.view!.players.find((p) => p.name === 'Wes')?.spectator).toBe(true);
    for (let i = 0; i < 6; i++) {
      host.sendFix({ ...offset(C, 10 + i * 10, 90), acc: 5, t: Date.now() });
      p1.sendFix({ ...offset(C, 20 + i * 10, 270), acc: 5, t: Date.now() });
      await sleep(i === 0 ? 400 : 120);
    }
    expect((await host.send({ t: 'start' })).ok).toBe(true);
    await until('round running', () => w.view?.phase === 'hunt' || w.view?.phase === 'headstart');
    expect(w.view!.you.team).toBeNull();
    expect(host.room.participants().length).toBe(2);
    for (let i = 0; i < 4; i++) {
      host.sendFix({ ...offset(C, 30 + i * 12, 90), acc: 5, t: Date.now() });
      await sleep(300);
    }
    await host.send({ t: 'end' });
    await until('replay reaches both phones', () => p1.replay?.round === 1 && w.replay?.round === 1);
    expect(p1.replay!.players.length).toBe(2);
    expect(host.replay?.round).toBe(1);
    // Rematch from the results.
    expect((await host.send({ t: 'rematch' })).ok).toBe(true);
    await until('round 2', () => p1.view?.round === 2);
    host.close();
    p1.close();
    w.close();
  }, 30000);
});

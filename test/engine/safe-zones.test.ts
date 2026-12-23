import { describe, expect, it } from 'vitest';
import { GameRoom, MIN, RULES, safeLastsMin } from '../../src/engine/room';
import { offset } from '../../src/engine/geo';
import { mergeSettings, defaultSettings, MAX_SAFE } from '../../src/engine/settings';
import type { Fix, Settings } from '../../src/engine/types';

const C = { lat: 51.5073, lng: -0.1657 };
const T0 = Date.UTC(2026, 11, 17, 15, 0, 0);
const HEAD = 1 * MIN;
const fixAt = (d: number, brg: number, t: number): Fix => ({ ...offset(C, d, brg), acc: 5, t });
const SPAWN = offset(C, 100, 0);

/** Host tags (they're the tagger), p1 runs. A safe zone sits 100 m north of the centre. */
function makeRoom(patch: Partial<Settings> = {}) {
  const room = new GameRoom({
    code: 'SAFE01',
    hostId: 'host',
    host: { name: 'Host', emoji: 'fox', color: '#3D7BFF' },
    now: T0,
    seed: 7,
    settings: {
      zone: { kind: 'circle', c: C, r: 400 },
      roundMin: 20,
      pingMin: 4,
      headStartMin: 1,
      zoneBehaviour: 'fixed',
      pickTaggers: true,
      safe: [{ kind: 'circle', c: SPAWN, r: 20 }],
      ...patch,
    },
  });
  room.join('p1', { name: 'Ria', emoji: 'owl', color: '#16C47F' }, T0);
  room.join('p2', { name: 'Sam', emoji: 'owl', color: '#16C47F' }, T0);
  room.apply('host', { t: 'assign', pid: 'host', team: 'tagger' }, T0);
  for (const p of room.players()) room.updateFix(p.id, fixAt(10, 90, T0), T0);
  expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
  return room;
}
/** Move a player to a spot at time t and run the referee clock. */
function at(room: GameRoom, pid: string, spot: { lat: number; lng: number }, t: number) {
  room.updateFix(pid, { ...spot, acc: 5, t }, t);
  room.tick(t);
}
const huntT = (sec: number) => T0 + HEAD + sec * 1000;

describe('safe zones', () => {
  it('keeps placed safe zones in settings, circles only, clamped', () => {
    const s = mergeSettings(defaultSettings(), {
      safe: [{ kind: 'circle', c: C, r: 500 }, { kind: 'poly', pts: [C, C, C] }, { kind: 'circle', c: { lat: NaN, lng: 0 }, r: 20 }] as any,
    });
    expect(s.safe).toEqual([{ kind: 'circle', c: C, r: 60 }]);
    expect(mergeSettings(defaultSettings(), { safe: Array.from({ length: 9 }, () => ({ kind: 'circle', c: C, r: 20 })) as any }).safe.length).toBe(MAX_SAFE);
    const saved = JSON.parse(JSON.stringify(makeRoom().toJSON()));
    delete saved.settings.safe;
    expect(GameRoom.restore(saved).settings.safe).toEqual([]);
  });

  it("blocks tags on a runner inside a safe zone, by code and by confirm", () => {
    const room = makeRoom();
    at(room, 'p1', SPAWN, huntT(1));
    expect(room.viewFor('p1', huntT(1)).you.safe?.untilG).toBe(HEAD + 1000 + RULES.safeStaySec * 1000);
    const code = room.player('p1')!.tagCode;
    const r = room.apply('host', { t: 'tagCode', code }, huntT(2));
    expect(r.ok).toBe(false);
    expect(r.error).toBe('safe');
    expect(room.apply('p1', { t: 'tagged' }, huntT(3)).ok).toBe(false);
    const scan = room.apply('p1', { t: 'scanTag', code: room.player('host')!.tagCode, qr: true }, huntT(3));
    expect(scan.error).toBe('safe');
    expect(room.player('p1')!.status).toBe('free');
    // A safe-zone refusal isn't a wrong code.
    expect(room.player('host')!.codeMisses?.length ?? 0).toBe(0);
    // Leaving makes them taggable again.
    at(room, 'p1', fixAt(150, 180, huntT(10)), huntT(10));
    expect(room.apply('host', { t: 'tagCode', code }, huntT(11)).ok).toBe(true);
  });

  it('protects for a limited time, then exposes the runner until they leave', () => {
    const room = makeRoom();
    at(room, 'p1', SPAWN, huntT(1));
    for (let s = 5; s <= 60; s += 5) at(room, 'p1', SPAWN, huntT(s));
    expect(room.player('p1')!.safeState).toBe('in');
    at(room, 'p1', SPAWN, huntT(62));
    expect(room.player('p1')!.safeState).toBe('over');
    expect(room.viewFor('p1', huntT(62)).you.safe?.over).toBe(true);
    // Taggers see them live and can tag.
    expect(room.viewFor('host', huntT(62)).live.find((l) => l.pid === 'p1')?.why).toBe('exposed');
    expect(room.apply('host', { t: 'tagCode', code: room.player('p1')!.tagCode }, huntT(63)).ok).toBe(true);
  });

  it('needs a cooldown before a runner is safe again', () => {
    const room = makeRoom();
    at(room, 'p1', SPAWN, huntT(1));
    at(room, 'p1', fixAt(150, 180, huntT(20)), huntT(20)); // left after 19 s
    at(room, 'p1', SPAWN, huntT(30)); // back too soon
    expect(room.player('p1')!.safeState).toBe('cool');
    expect(room.viewFor('p1', huntT(30)).you.safe?.coolG).toBe(HEAD + 20_000 + RULES.safeCooldownSec * 1000);
    expect(room.apply('host', { t: 'tagCode', code: room.player('p2')!.tagCode }, huntT(31)).ok).toBe(true); // p2 elsewhere: fine
    expect(room.apply('host', { t: 'tagCode', code: room.player('p1')!.tagCode }, huntT(32)).ok).toBe(true);
  });

  it('is safe again after leaving and waiting out the cooldown', () => {
    const room = makeRoom();
    at(room, 'p1', SPAWN, huntT(1));
    at(room, 'p1', fixAt(150, 180, huntT(20)), huntT(20));
    at(room, 'p1', SPAWN, huntT(20 + RULES.safeCooldownSec + 5));
    expect(room.player('p1')!.safeState).toBe('in');
  });

  it("doesn't count during the head start, and ignores stale GPS", () => {
    const room = makeRoom();
    at(room, 'p1', SPAWN, T0 + 10_000);
    expect(room.player('p1')!.safeState).toBeUndefined();
    room.tick(huntT(1));
    expect(room.player('p1')!.safeState).toBeUndefined(); // fix is 51 s old by now
    at(room, 'p1', SPAWN, huntT(2));
    expect(room.player('p1')!.safeState).toBe('in');
  });

  it('turns placed safe zones back into normal ground a few minutes into the chase', () => {
    const room = makeRoom();
    const ends = RULES.safeLastsMin * 60;
    expect(room.viewFor('p1', huntT(1)).safeEndG).toBe(HEAD + ends * 1000);
    // Going in 20 s before the end only gives 20 s of cover, and the countdown says so.
    at(room, 'p1', SPAWN, huntT(ends - 20));
    expect(room.viewFor('p1', huntT(ends - 20)).you.safe?.untilG).toBe(HEAD + ends * 1000);
    expect(room.apply('host', { t: 'tagCode', code: room.player('p1')!.tagCode }, huntT(ends - 1)).error).toBe('safe');
    at(room, 'p1', SPAWN, huntT(ends));
    room.tick(huntT(ends + 1));
    const v = room.viewFor('p1', huntT(ends + 1));
    expect(v.you.safe).toBeUndefined();
    expect(v.feed.filter((f) => /Safe zones have run out/.test(f.text)).length).toBe(1);
    // Later visits get no cover either, and the runner can be tagged.
    at(room, 'p1', SPAWN, huntT(ends + 200));
    expect(room.player('p1')!.safeState).toBeUndefined();
    expect(room.apply('host', { t: 'tagCode', code: room.player('p1')!.tagCode }, huntT(ends + 201)).ok).toBe(true);
  });

  it('stops showing an overstaying runner live once the zone runs out', () => {
    const room = makeRoom();
    const ends = RULES.safeLastsMin * 60;
    at(room, 'p1', SPAWN, huntT(ends - 90));
    at(room, 'p1', SPAWN, huntT(ends - 20));
    expect(room.player('p1')!.safeState).toBe('over');
    at(room, 'p1', SPAWN, huntT(ends + 1));
    const v = room.viewFor('host', huntT(ends + 1));
    expect(v.live.some((l) => l.pid === 'p1')).toBe(false);
    expect(v.feed.some((f) => /left the safe zone/.test(f.text))).toBe(false);
  });

  it('runs out sooner in short rounds, and starts fresh each round', () => {
    expect(safeLastsMin(10)).toBe(2.5);
    expect(safeLastsMin(20)).toBe(5);
    expect(safeLastsMin(90)).toBe(5);
    const room = makeRoom();
    at(room, 'p1', SPAWN, huntT(RULES.safeLastsMin * 60 + 1));
    expect(room.viewFor('p1', huntT(RULES.safeLastsMin * 60 + 1)).feed.some((f) => /have run out/.test(f.text))).toBe(true);
    const later = huntT(400);
    room.apply('host', { t: 'end' }, later);
    room.apply('host', { t: 'lobby' }, later + 1000);
    room.apply('host', { t: 'assign', pid: 'host', team: 'tagger' }, later + 1000);
    expect(room.apply('host', { t: 'start' }, later + 2000).ok).toBe(true);
    at(room, 'p1', SPAWN, later + 2000 + HEAD + 1000);
    expect(room.player('p1')!.safeState).toBe('in');
  });

  it('lets the host still rule a runner tagged inside one', () => {
    const room = makeRoom();
    at(room, 'p1', SPAWN, huntT(1));
    expect(room.apply('host', { t: 'hostTag', pid: 'p1' }, huntT(2)).ok).toBe(true);
    expect(room.player('p1')!.status).toBe('caught');
  });

  it('lets the host drop short-lived safe spots: one at a time, inside the zone, a few per round', () => {
    const room = makeRoom({ safe: [] });
    const spot = offset(C, 50, 200);
    expect(room.apply('host', { t: 'safeDrop', at: spot }, T0 + 1000).ok).toBe(false); // head start
    room.tick(huntT(1));
    expect(room.apply('p1', { t: 'safeDrop', at: spot }, huntT(1)).ok).toBe(false); // not the host
    expect(room.apply('host', { t: 'safeDrop', at: offset(C, 900, 0) }, huntT(1)).error).toBe('outside');
    expect(room.apply('host', { t: 'safeDrop', at: spot }, huntT(1)).ok).toBe(true);
    expect(room.viewFor('p1', huntT(2)).safeDrops.length).toBe(1);
    expect(room.viewFor('host', huntT(2)).safeDropsLeft).toBe(RULES.safeDropsPerRound - 1);
    expect(room.apply('host', { t: 'safeDrop', at: spot }, huntT(2)).error).toBe('one-at-a-time');
    at(room, 'p1', spot, huntT(3));
    expect(room.player('p1')!.safeState).toBe('in');
    // It disappears after a few minutes, and the runner is no longer safe.
    const gone = huntT(1 + RULES.safeDropLastsMin * 60 + 1);
    at(room, 'p1', spot, gone);
    expect(room.viewFor('p1', gone).safeDrops.length).toBe(0);
    expect(room.player('p1')!.safeState).not.toBe('in');
    // Use up the rest.
    let t = gone;
    for (let i = 1; i < RULES.safeDropsPerRound; i++) {
      t += 1000;
      expect(room.apply('host', { t: 'safeDrop', at: spot }, t).ok).toBe(true);
      t += RULES.safeDropLastsMin * MIN + 1000;
      room.tick(t);
    }
    expect(room.apply('host', { t: 'safeDrop', at: spot }, t + 1000).error).toBe('none-left');
  });

  it('stops an undercover agent tagging a crew member in a safe zone', () => {
    const room = new GameRoom({
      code: 'SAFE02',
      hostId: 'host',
      host: { name: 'Host', emoji: 'fox', color: '#3D7BFF' },
      now: T0,
      seed: 3,
      settings: { mode: 'undercover', zone: { kind: 'circle', c: C, r: 400 }, roundMin: 20, headStartMin: 1, zoneBehaviour: 'fixed', safe: [{ kind: 'circle', c: SPAWN, r: 20 }] },
    });
    for (const id of ['a', 'b', 'c']) room.join(id, { name: id.toUpperCase(), emoji: 'owl', color: '#16C47F' }, T0);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    const agent = room.players().find((p) => p.agent)!;
    const crew = room.players().find((p) => !p.agent && p.team)!;
    at(room, crew.id, SPAWN, huntT(1));
    at(room, agent.id, offset(SPAWN, 8, 0), huntT(1));
    const r = room.apply(agent.id, { t: 'utag', target: crew.id }, huntT(2));
    expect(r.error).toBe('safe');
  });
});

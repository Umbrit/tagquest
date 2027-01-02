// Taggers take turns from round to round, and points add up across the game.
import { describe, expect, it } from 'vitest';
import { GameRoom, MIN } from '../../src/engine/room';
import { offset } from '../../src/engine/geo';
import type { Settings } from '../../src/engine/types';

const C = { lat: 51.5073, lng: -0.1657 };
const T0 = Date.UTC(2026, 11, 23, 19, 0, 0);

function makeRoom(patch: Partial<Settings> = {}, n = 4, seed = 99) {
  const room = new GameRoom({
    code: 'TESTQ7',
    hostId: 'host',
    host: { name: 'Host', emoji: 'fox', color: '#3D7BFF' },
    now: T0,
    seed,
    settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 20, pingMin: 4, headStartMin: 1, zoneBehaviour: 'fixed', ...patch },
  });
  for (let i = 1; i < n; i++) room.join(`p${i}`, { name: `Player ${i}`, emoji: 'owl', color: '#16C47F' }, T0);
  for (const p of room.players()) room.updateFix(p.id, { ...offset(C, 10, 90), acc: 5, t: T0 }, T0);
  return room;
}
const taggers = (room: GameRoom) => room.players().filter((p) => p.startTeam === 'tagger').map((p) => p.id);
/** Start (or rematch), play 5 minutes, end. Returns that round's taggers. */
function play(room: GameRoom, t: number, len = 5 * MIN) {
  expect(room.apply('host', { t: room.s.phase === 'over' ? 'rematch' : 'start' }, t)).toEqual({ ok: true });
  const who = taggers(room);
  room.apply('host', { t: 'end' }, t + len);
  return who;
}

describe('tagger rotation', () => {
  it('gives everyone a turn before anyone tags again, for any seed', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const room = makeRoom({}, 4, seed);
      const order = Array.from({ length: 8 }, (_, i) => play(room, T0 + i * 10 * MIN)[0]);
      expect(new Set(order.slice(0, 4)).size).toBe(4);
      expect(order.slice(4)).toEqual(order.slice(0, 4));
    }
  });
  it('swaps sides every round with two players', () => {
    const room = makeRoom({}, 2);
    const a = play(room, T0);
    const b = play(room, T0 + 10 * MIN);
    expect(b).not.toEqual(a);
    expect(play(room, T0 + 20 * MIN)).toEqual(a);
  });
  it('shares turns when several tag at once', () => {
    const room = makeRoom({ taggers: 2 }, 5);
    const all = [0, 1, 2, 3, 4].flatMap((i) => play(room, T0 + i * 10 * MIN));
    for (const p of room.players()) expect(all.filter((x) => x === p.id).length).toBe(2);
  });
  it('lines up the next taggers when the host picks, and the host can overrule it', () => {
    const room = makeRoom({ pickTaggers: true }, 3);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0);
    expect(play(room, T0)).toEqual(['p1']);
    const second = play(room, T0 + 10 * MIN);
    expect(second.length).toBe(1);
    expect(second).not.toEqual(['p1']);
    room.apply('host', { t: 'lobby' }, T0 + 16 * MIN);
    const lined = room.players().filter((p) => p.forced === 'tagger').map((p) => p.id);
    expect(lined.length).toBe(1);
    expect(['p1', ...second]).not.toContain(lined[0]);
    room.apply('host', { t: 'assign', pid: lined[0], team: null }, T0 + 17 * MIN);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0 + 17 * MIN);
    expect(play(room, T0 + 20 * MIN)).toEqual(['p1']);
  });
  it("skips players who aren't connected", () => {
    const room = makeRoom({ pickTaggers: true }, 3);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0);
    play(room, T0);
    room.setConnected('p2', false, T0 + 6 * MIN);
    expect(play(room, T0 + 10 * MIN)).toEqual(['host']);
  });
  it("doesn't use up a turn, or score, when the round stops during the head start", () => {
    const room = makeRoom({ pickTaggers: true }, 3);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0);
    play(room, T0, 30_000);
    expect(room.viewFor('p1', T0 + MIN).night).toBeUndefined();
    expect(play(room, T0 + 10 * MIN)).toEqual(['p1']);
  });
});

describe('running score', () => {
  it('adds up points and wins across rounds, hidden while a round is on', () => {
    const room = makeRoom({}, 3);
    const want: Record<string, number> = {};
    for (let i = 0; i < 3; i++) {
      play(room, T0 + i * 10 * MIN, 12 * MIN);
      for (const s of room.s.result!.standings) want[s.pid] = (want[s.pid] ?? 0) + s.points;
    }
    const n = room.viewFor('p1', T0 + 60 * MIN).night!;
    expect(n.rounds).toBe(3);
    expect(Object.fromEntries(n.scores.map((s) => [s.pid, s.points]))).toEqual(want);
    expect(n.scores.some((s) => s.points > 0)).toBe(true);
    expect(n.scores.every((s) => s.rounds === 3 && s.taggerRounds === 1 && s.wins === 0)).toBe(true);
    room.apply('host', { t: 'rematch' }, T0 + 61 * MIN);
    expect(room.viewFor('p1', T0 + 61 * MIN).night).toBeUndefined();
  });
  it('counts a win for the winning side', () => {
    const room = makeRoom({ pickTaggers: true, headStartMin: 0 }, 2);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0);
    room.apply('host', { t: 'start' }, T0);
    room.apply('host', { t: 'tagged' }, T0 + MIN);
    const n = room.viewFor('host', T0 + MIN).night!;
    expect(n.scores.map((s) => [s.pid, s.wins])).toEqual([['p1', 1], ['host', 0]]);
  });
  it('survives leaving, coming back and a reload of the host phone', () => {
    let room = makeRoom({}, 3);
    play(room, T0, 12 * MIN);
    const before = room.viewFor('host', T0 + 13 * MIN).night!;
    room.apply('p1', { t: 'leave' }, T0 + 13 * MIN);
    room = GameRoom.restore(JSON.parse(JSON.stringify(room.toJSON())));
    room.join('p1', { name: 'Player 1', emoji: 'owl', color: '#16C47F' }, T0 + 14 * MIN);
    expect(room.viewFor('host', T0 + 14 * MIN).night).toEqual(before);
  });
  it('keeps Undercover agents random but scores the round', () => {
    const room = makeRoom({ mode: 'undercover' }, 4);
    play(room, T0);
    const n = room.viewFor('host', T0 + 6 * MIN).night!;
    expect(n.rounds).toBe(1);
    expect(n.scores.every((s) => s.lastTaggerRound === 0 && s.taggerRounds === 0)).toBe(true);
  });
});

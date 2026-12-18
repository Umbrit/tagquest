// Dec 18 polish: round highlights and lobby GPS readiness.
import { describe, expect, it } from 'vitest';
import { roundAwards } from '../../src/client/awards';
import { GameRoom } from '../../src/engine/room';
import type { Standing } from '../../src/engine/types';

const st = (p: Partial<Standing>): Standing => ({
  pid: 'x',
  name: 'X',
  emoji: 'fox',
  color: '#fff',
  team: 'runner',
  startTeam: 'runner',
  status: 'free',
  tags: 0,
  survivedMs: 0,
  distanceM: 0,
  topSpeed: 0,
  points: 0,
  ...p,
});

describe('round highlights', () => {
  it('names the top tagger, hardest to catch, fastest and furthest', () => {
    const a = roundAwards(
      [
        st({ pid: 't', name: 'Tia', team: 'tagger', startTeam: 'tagger', tags: 2, topSpeed: 4, distanceM: 900 }),
        st({ pid: 'r1', name: 'Rob', status: 'caught', caughtHow: 'scan', survivedMs: 300_000, topSpeed: 5, distanceM: 400 }),
        st({ pid: 'r2', name: 'Ray', status: 'caught', caughtHow: 'scan', survivedMs: 120_000 }),
      ],
      'classic',
      'metric',
    );
    expect(a.map((x) => [x.title, x.name])).toEqual([
      ['Top tagger', 'Tia'],
      ['Hardest to catch', 'Rob'],
      ['Fastest', 'Rob'],
      ['Furthest', 'Tia'],
    ]);
    expect(a[1].value).toBe('5:00 free');
  });
  it('leaves out what nobody earned, and solo rounds', () => {
    expect(roundAwards([st({ pid: 'a' }), st({ pid: 'b', team: 'tagger', startTeam: 'tagger' })], 'classic', 'metric')).toEqual([]);
    expect(roundAwards([st({ tags: 3 })], 'classic', 'metric')).toEqual([]);
  });
  it('names the quest master in Undercover (crew only)', () => {
    const a = roundAwards(
      [st({ pid: 'g', name: 'Gus', undercover: true, questsDone: 0, tags: 1 }), st({ pid: 'i', name: 'Ivy', questsDone: 2 }), st({ pid: 'j', name: 'Jo', questsDone: 1 })],
      'undercover',
      'metric',
    );
    expect(a.map((x) => [x.title, x.name, x.value])).toEqual([
      ['Sharpest agent', 'Gus', '1 tag'],
      ['Quest master', 'Ivy', '2 quests'],
    ]);
  });
  it('skips players who left', () => {
    const a = roundAwards([st({ pid: 'a', status: 'left', tags: 5 }), st({ pid: 'b', tags: 1 }), st({ pid: 'c' })], 'classic', 'metric');
    expect(a[0].pid).toBe('b');
  });
});

describe('lobby GPS readiness', () => {
  const T0 = Date.UTC(2026, 11, 18, 9);
  const room = () => {
    const r = new GameRoom({ code: 'GPSQ7A', hostId: 'host', host: { name: 'Host', emoji: 'fox', color: '#3D7BFF' }, now: T0, seed: 1 });
    r.join('p1', { name: 'Pat', emoji: 'owl', color: '#16C47F' }, T0);
    return r;
  };
  it('shows the host, and only the host, who has no GPS', () => {
    const r = room();
    expect(r.apply('p1', { t: 'gps', q: 'none' }, T0).ok).toBe(true);
    expect(r.viewFor('host', T0).players.find((p) => p.id === 'p1')?.gps).toBe('none');
    expect(r.viewFor('p1', T0).players.find((p) => p.id === 'p1')?.gps).toBeUndefined();
    r.apply('p1', { t: 'gps', q: 'ok' }, T0);
    expect(r.viewFor('host', T0).players.find((p) => p.id === 'p1')?.gps).toBe('ok');
  });
  it('refuses nonsense', () => {
    expect(r0().apply('p1', { t: 'gps', q: 'lol' as any }, T0).ok).toBe(false);
    function r0() {
      return room();
    }
  });
});

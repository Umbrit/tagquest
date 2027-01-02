import { describe, expect, it } from 'vitest';
import { GameRoom, MIN } from '../../src/engine/room';
import { offset } from '../../src/engine/geo';
import { mergeSettings, defaultSettings, MAX_NOGO } from '../../src/engine/settings';
import type { Fix, Settings } from '../../src/engine/types';

const C = { lat: 51.5073, lng: -0.1657 };
const T0 = Date.UTC(2026, 11, 14, 15, 0, 0);
const fixAt = (d: number, brg: number, t: number): Fix => ({ ...offset(C, d, brg), acc: 5, t });

function makeRoom(patch: Partial<Settings> = {}, n = 4) {
  const room = new GameRoom({
    code: 'TESTQ7',
    hostId: 'host',
    host: { name: 'Host', emoji: 'fox', color: '#3D7BFF' },
    now: T0,
    seed: 99,
    settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 20, pingMin: 4, headStartMin: 1, zoneBehaviour: 'fixed', ...patch },
  });
  for (let i = 1; i < n; i++) room.join(`p${i}`, { name: `Player ${i}`, emoji: 'owl', color: '#16C47F' }, T0);
  for (const p of room.players()) room.updateFix(p.id, fixAt(10, 90, T0), T0);
  return room;
}

describe('spectators', () => {
  it('joins from a watch link without a team and sees everyone live', () => {
    const room = makeRoom({}, 3);
    expect(room.join('w', { name: 'Watcher', emoji: 'owl', color: '#000000' }, T0, { watch: true }).ok).toBe(true);
    room.updateFix('w', fixAt(5, 0, T0), T0);
    expect(room.viewFor('host', T0).players.find((p) => p.id === 'w')?.spectator).toBe(true);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    expect(room.player('w')!.team).toBeNull();
    const v = room.viewFor('w', T0 + 1000);
    expect(v.live.filter((l) => l.why === 'spectator').length).toBe(3);
    expect(room.audiences('w').pub).toBe('S');
  });
  it('lets a player switch to watching in the lobby, but not the host', () => {
    const room = makeRoom({}, 3);
    expect(room.apply('p1', { t: 'watch', on: true }, T0).ok).toBe(true);
    expect(room.apply('host', { t: 'watch', on: true }, T0).ok).toBe(false);
    // Only host and p2 play now.
    expect(room.participants().map((p) => p.id)).toEqual(['host', 'p2']);
    expect(room.apply('p1', { t: 'watch', on: false }, T0).ok).toBe(true);
    expect(room.participants().length).toBe(3);
  });
  it("doesn't count a watcher towards the players needed", () => {
    const room = makeRoom({}, 1);
    room.join('w', { name: 'W', emoji: 'owl', color: '#000000' }, T0, { watch: true });
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(false);
  });
});

describe('battery', () => {
  it('tells the host once at 15% and once at 5%, and again after charging', () => {
    const room = makeRoom();
    const warnings = () => room.viewFor('host', T0).feed.filter((f) => f.kind === 'warn').length;
    room.apply('p1', { t: 'battery', pct: 40 }, T0);
    expect(warnings()).toBe(0);
    room.apply('p1', { t: 'battery', pct: 14 }, T0);
    room.apply('p1', { t: 'battery', pct: 12 }, T0);
    expect(warnings()).toBe(1);
    room.apply('p1', { t: 'battery', pct: 5 }, T0);
    expect(warnings()).toBe(2);
    expect(room.viewFor('p2', T0).feed.some((f) => f.kind === 'warn')).toBe(false);
    expect(room.viewFor('host', T0).players.find((p) => p.id === 'p1')?.battery).toBe(5);
    expect(room.viewFor('p2', T0).players.find((p) => p.id === 'p1')?.battery).toBeUndefined();
    room.apply('p1', { t: 'battery', pct: 6, charging: true }, T0);
    room.apply('p1', { t: 'battery', pct: 15 }, T0);
    expect(warnings()).toBe(3);
  });
});

describe('rematch', () => {
  it('starts the next round straight from the results with the same rules', () => {
    const room = makeRoom({ roundMin: 15 });
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    room.apply('host', { t: 'end' }, T0 + MIN);
    expect(room.s.phase).toBe('over');
    expect(room.apply('p1', { t: 'rematch' }, T0 + 2 * MIN).ok).toBe(false);
    expect(room.apply('host', { t: 'rematch' }, T0 + 2 * MIN).ok).toBe(true);
    expect(room.s.round).toBe(2);
    expect(room.s.phase).toBe('headstart');
    expect(room.settings.roundMin).toBe(15);
  });
  it('falls back to the lobby when too few players are left', () => {
    const room = makeRoom({}, 2);
    room.apply('host', { t: 'start' }, T0);
    room.apply('host', { t: 'end' }, T0 + MIN);
    room.setConnected('p1', false, T0 + MIN);
    const r = room.apply('host', { t: 'rematch' }, T0 + 2 * MIN);
    expect(r.ok).toBe(false);
    expect(r.msg).toMatch(/lobby/);
    expect(room.s.phase).toBe('lobby');
  });
});

describe('replay', () => {
  it('records routes, tags and zones for the whole round', () => {
    const room = makeRoom({ mode: 'classic', pickTaggers: true }, 3);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0);
    room.apply('host', { t: 'start' }, T0);
    expect(room.replay()).toBeNull();
    let t = T0;
    for (let i = 1; i <= 120; i++) {
      t = T0 + i * 1000;
      for (const p of room.players()) room.updateFix(p.id, fixAt(10 + i * 1.5, p.id === 'p1' ? 0 : 180, t), t);
      room.tick(t);
    }
    room.apply('p2', { t: 'tagged' }, t);
    room.apply('host', { t: 'tagged' }, t);
    expect(room.s.phase).toBe('over');
    const r = room.replay()!;
    expect(r.round).toBe(1);
    expect(r.players.length).toBe(3);
    for (const p of r.players) expect(p.pts.length).toBeGreaterThan(5);
    expect(r.tags.map((x) => x.pid).sort()).toEqual(['host', 'p2']);
    expect(r.tags.every((x) => x.by === 'p1')).toBe(true);
    expect(r.zones.length).toBeGreaterThan(0);
    expect(r.end - r.start).toBe(120_000);
    // Small enough for one relay message.
    expect(JSON.stringify(r).length).toBeLessThan(40_000);
  });
  it('keeps big games within the point budget', () => {
    const room = makeRoom({}, 30);
    room.apply('host', { t: 'start' }, T0);
    let t = T0;
    for (let i = 1; i <= 400; i++) {
      t = T0 + i * 3000;
      room.players().forEach((p, k) => room.updateFix(p.id, fixAt(10 + i * 0.8, k * 12, t), t));
      room.tick(t);
    }
    room.apply('host', { t: 'end' }, t);
    const r = room.replay()!;
    const total = r.players.reduce((s, p) => s + p.pts.length, 0);
    expect(total).toBeLessThanOrEqual(1500 + 30);
    expect(JSON.stringify(r).length).toBeLessThan(48_000);
  });
});

describe('no-go areas', () => {
  it('keeps valid no-go areas and drops broken ones', () => {
    const s = mergeSettings(defaultSettings(), {
      nogo: [
        { kind: 'circle', c: C, r: 40 },
        { kind: 'circle', c: C, r: 9999 },
        { kind: 'poly', pts: [C, C] },
        { kind: 'none' },
      ] as any,
    });
    expect(s.nogo.length).toBe(2);
    expect(s.nogo[1]).toMatchObject({ kind: 'circle', r: 500 });
    const many = mergeSettings(defaultSettings(), { nogo: Array.from({ length: 30 }, () => ({ kind: 'circle', c: C, r: 30 })) as any });
    expect(many.nogo.length).toBe(MAX_NOGO);
  });
  it('loads games saved before no-go areas existed', () => {
    const room = makeRoom();
    const saved = JSON.parse(JSON.stringify(room.toJSON()));
    delete saved.settings.nogo;
    expect(GameRoom.restore(saved).settings.nogo).toEqual([]);
  });
});

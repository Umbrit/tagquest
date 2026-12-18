import { describe, expect, it } from 'vitest';
import { GameRoom, MIN, RULES } from '../../src/engine/room';
import { offset } from '../../src/engine/geo';
import type { Fix, Settings } from '../../src/engine/types';

// Fair tags: the runner scans the tagger's QR code, or types the 3-digit PIN under it.
const C = { lat: 51.5073, lng: -0.1657 };
const T0 = Date.UTC(2026, 11, 17, 18, 0, 0);
const at = (dist: number, t: number, acc = 5): Fix => ({ ...offset(C, dist, 90), acc, t });

function setup(patch: Partial<Settings> = {}) {
  const room = new GameRoom({
    code: 'SCANQ7',
    hostId: 'host',
    host: { name: 'Host', emoji: '🦊', color: '#3D7BFF' },
    now: T0,
    seed: 77,
    settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 20, pingMin: 4, headStartMin: 1, zoneBehaviour: 'fixed', pickTaggers: true, ...patch },
  });
  room.join('p1', { name: 'Ben', emoji: '🐸', color: '#16C47F' }, T0);
  room.join('p2', { name: 'Cat', emoji: '🐸', color: '#16C47F' }, T0);
  room.join('p3', { name: 'Dee', emoji: '🐸', color: '#16C47F' }, T0);
  room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' } as any, T0);
  for (const id of ['host', 'p1', 'p2', 'p3']) room.updateFix(id, at(0, T0), T0);
  expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
  return room;
}
function hunt(room: GameRoom) {
  let t = T0;
  while (room.s.phase !== 'hunt') {
    t += 1000;
    for (const p of room.players()) if (p.fix) room.updateFix(p.id, { ...p.fix, t }, t);
    room.tick(t);
  }
  return t;
}
const tagger = (room: GameRoom) => room.players().find((p) => p.team === 'tagger')!;
const runners = (room: GameRoom) => room.players().filter((p) => p.team === 'runner');

describe('QR / PIN tags', () => {
  it('shows taggers their own PIN and refuses scans in the head start', () => {
    const room = setup();
    const tg = tagger(room);
    expect(room.viewFor(tg.id, T0).you.tagCode).toMatch(/^\d{3}$/);
    const r = runners(room)[0];
    expect(room.apply(r.id, { t: 'scanTag', code: tg.tagCode, qr: true }, T0 + 1000).ok).toBe(false);
  });

  it('a QR scan tags the runner and credits the right tagger, even far apart on GPS', () => {
    const room = setup();
    let t = hunt(room);
    const tg = tagger(room);
    const [r] = runners(room);
    room.updateFix(tg.id, at(0, t), t);
    room.updateFix(r.id, at(300, t), t);
    const res = room.apply(r.id, { t: 'scanTag', code: tg.tagCode, qr: true }, t);
    expect(res.ok).toBe(true);
    expect(r.status).toBe('caught');
    expect(r.caughtBy).toBe(tg.id);
    expect(r.caughtHow).toBe('scan');
    expect(tg.tags).toBe(1);
  });

  it('a typed PIN needs the two phones to be close', () => {
    const room = setup();
    const t = hunt(room);
    const tg = tagger(room);
    const [r] = runners(room);
    room.updateFix(tg.id, at(0, t), t);
    room.updateFix(r.id, at(200, t), t);
    const far = room.apply(r.id, { t: 'scanTag', code: tg.tagCode }, t);
    expect(far.ok).toBe(false);
    expect(far.error).toBe('too-far');
    expect(r.status).toBe('free');
    room.updateFix(r.id, at(RULES.pinTagRangeM - 5, t), t);
    expect(room.apply(r.id, { t: 'scanTag', code: tg.tagCode }, t).ok).toBe(true);
    expect(r.caughtBy).toBe(tg.id);
  });

  it('a typed PIN still works when a GPS fix is stale', () => {
    const room = setup();
    const t = hunt(room);
    const tg = tagger(room);
    const [r] = runners(room);
    tg.fix = at(0, t - 2 * MIN);
    room.updateFix(r.id, at(300, t), t);
    expect(room.apply(r.id, { t: 'scanTag', code: tg.tagCode }, t).ok).toBe(true);
  });

  it("refuses a runner's own or another runner's code, and locks after three misses", () => {
    const room = setup();
    const t = hunt(room);
    const tg = tagger(room);
    const [r, r2] = runners(room);
    expect(room.apply(r.id, { t: 'scanTag', code: r2.tagCode }, t).error).toBe('bad-code');
    expect(room.apply(r.id, { t: 'scanTag', code: 'abc', qr: true }, t).error).toBe('bad-code');
    expect(room.apply(r.id, { t: 'scanTag', code: '' }, t).error).toBe('bad-code');
    expect(room.apply(r.id, { t: 'scanTag', code: tg.tagCode }, t).error).toBe('locked');
    expect(room.viewFor(r.id, t).you.codeLockG).toBeGreaterThan(room.gameNow(t));
    expect(room.apply(r.id, { t: 'scanTag', code: tg.tagCode }, t + RULES.codeLockSec * 1000 + 1000).ok).toBe(true);
  });

  it('only runners can confirm, and taggers can not tag each other', () => {
    const room = setup();
    const t = hunt(room);
    const tg = tagger(room);
    expect(room.apply(tg.id, { t: 'scanTag', code: tg.tagCode, qr: true }, t).ok).toBe(false);
  });

  it('in Infection the newly infected runner gets a PIN others can scan', () => {
    const room = setup({ mode: 'infection' });
    const t = hunt(room);
    const tg = tagger(room);
    const [r, r2] = runners(room);
    expect(room.apply(r.id, { t: 'scanTag', code: tg.tagCode, qr: true }, t).ok).toBe(true);
    expect(r.team).toBe('tagger');
    expect(room.viewFor(r.id, t).you.tagCode).toBe(r.tagCode);
    expect(room.apply(r2.id, { t: 'scanTag', code: r.tagCode, qr: true }, t).ok).toBe(true);
    expect(r2.caughtBy).toBe(r.id);
  });
});

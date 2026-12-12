import { describe, expect, it } from 'vitest';
import { haversine, offset, plusCode, pointInPolygon, polygonSelfIntersects, polygonCentroid, distToPolygonEdge, bearing, formatDistance, inUK } from '../../src/engine/geo';
import { buildZoneSchedule, isInside, signedDistance, zoneAt, scaleShape, zoneRadius } from '../../src/engine/zone';
import { defaultSettings, mergeSettings, validZone } from '../../src/engine/settings';
import { cleanText, cleanName, isProfane, makeCode, isValidCode, normaliseCode, formatCode, AVATARS, AVATAR_NAMES, avatarId } from '../../src/engine/words';
import { readdirSync } from 'node:fs';
import { Rng } from '../../src/engine/rng';

const HYDE = { lat: 51.5073, lng: -0.1657 };

describe('geo', () => {
  it('measures known distances', () => {
    const london = { lat: 51.5074, lng: -0.1278 };
    const paris = { lat: 48.8566, lng: 2.3522 };
    expect(haversine(london, paris) / 1000).toBeCloseTo(343.5, 0);
    expect(haversine(london, london)).toBe(0);
  });
  it('offsets and comes back', () => {
    for (const brg of [0, 45, 90, 180, 270, 333]) {
      const p = offset(HYDE, 250, brg);
      expect(haversine(HYDE, p)).toBeCloseTo(250, 3);
      expect(Math.abs(((bearing(HYDE, p) - brg + 540) % 360) - 180)).toBeLessThan(0.01);
    }
  });
  it('encodes Plus Codes like the reference implementation', () => {
    expect(plusCode(47.36559, 8.524997)).toBe('8FVC9G8F+6X');
    expect(plusCode(51.5073, -0.1657).length).toBe(11);
  });
  it('handles polygons', () => {
    const sq = [offset(HYDE, 100, 315), offset(HYDE, 100, 45), offset(HYDE, 100, 135), offset(HYDE, 100, 225)];
    expect(pointInPolygon(HYDE, sq)).toBe(true);
    expect(pointInPolygon(offset(HYDE, 200, 0), sq)).toBe(false);
    expect(haversine(polygonCentroid(sq), HYDE)).toBeLessThan(1);
    expect(distToPolygonEdge(HYDE, sq)).toBeCloseTo(70.7, 0);
    expect(polygonSelfIntersects(sq)).toBe(false);
    expect(polygonSelfIntersects([sq[0], sq[2], sq[1], sq[3]])).toBe(true);
  });
  it('formats distances', () => {
    expect(formatDistance(420)).toBe('420 m');
    expect(formatDistance(1500)).toBe('1.5 km');
    expect(formatDistance(1609.344, 'imperial')).toBe('1.0 mi');
  });
  it('knows the UK', () => {
    expect(inUK(HYDE)).toBe(true);
    expect(inUK({ lat: 48.85, lng: 2.35 })).toBe(false);
    expect(inUK({ lat: 60.15, lng: -1.15 })).toBe(true); // Lerwick
  });
});

describe('zone', () => {
  const circle = { kind: 'circle' as const, c: HYDE, r: 400 };
  it('forgives GPS wobble at the edge, capped at 25 m', () => {
    const edge = offset(HYDE, 410, 90);
    expect(isInside(circle, edge, 0)).toBe(false);
    expect(isInside(circle, edge, 15)).toBe(true);
    expect(isInside(circle, offset(HYDE, 440, 90), 200)).toBe(false);
    expect(signedDistance(circle, HYDE)).toBeCloseTo(-400, 3);
  });
  it('builds a nested shrink schedule ending at the final size', () => {
    const s = mergeSettings(defaultSettings(), { zone: circle, roundMin: 30, headStartMin: 2, zoneBehaviour: 'shrink', shrink: { startMin: 10, everyMin: 4, finalPct: 40, endSpot: 'random' } });
    const st = buildZoneSchedule({ settings: s, headMs: 120000, roundMs: 30 * 60000, seed: 42 });
    expect(st.length).toBeGreaterThan(3);
    const last = st[st.length - 1].shape as any;
    expect(last.r).toBeCloseTo(160, 0);
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1].shape as any;
      const b = st[i].shape as any;
      // b fully inside a
      expect(haversine(a.c, b.c) + b.r).toBeLessThanOrEqual(a.r + 0.5);
      expect(st[i].at).toBeGreaterThan(st[i - 1].at);
      expect(st[i].warnAt).toBeLessThan(st[i].at);
    }
    expect(st[1].at).toBe(120000 + 10 * 60000);
    expect(st[st.length - 1].at).toBeLessThanOrEqual(120000 + 30 * 60000 - 60000);
  });
  it('builds surges that always land inside the previous zone', () => {
    const s = mergeSettings(defaultSettings(), { mode: 'surge', zone: circle, roundMin: 40, surge: { everyMin: 5, keepPct: 65 } });
    for (const seed of [1, 2, 3, 99, 12345]) {
      const st = buildZoneSchedule({ settings: s, headMs: 120000, roundMs: 40 * 60000, seed });
      expect(st.length).toBeGreaterThan(3);
      for (let i = 1; i < st.length; i++) {
        const a = st[i - 1].shape as any;
        const b = st[i].shape as any;
        expect(st[i].kind).toBe('surge');
        expect(haversine(a.c, b.c) + b.r).toBeLessThanOrEqual(a.r + 0.5);
      }
    }
  });
  it('surges from a drawn zone', () => {
    const pts = [offset(HYDE, 500, 0), offset(HYDE, 500, 90), offset(HYDE, 500, 180), offset(HYDE, 500, 270)];
    const s = mergeSettings(defaultSettings(), { mode: 'surge', zone: { kind: 'poly', pts }, roundMin: 30 });
    const st = buildZoneSchedule({ settings: s, headMs: 0, roundMs: 30 * 60000, seed: 7 });
    expect(st[1].shape.kind).toBe('circle');
    const c = st[1].shape as any;
    expect(pointInPolygon(c.c, pts)).toBe(true);
  });
  it('shrinks drawn zones about the end spot', () => {
    const pts = [offset(HYDE, 300, 0), offset(HYDE, 300, 120), offset(HYDE, 300, 240)];
    const half = scaleShape({ kind: 'poly', pts }, HYDE, 0.5) as any;
    expect(haversine(half.pts[0], HYDE)).toBeCloseTo(150, 0);
    expect(zoneRadius({ kind: 'poly', pts })).toBeGreaterThan(0);
  });
  it('finds the active stage', () => {
    const s = mergeSettings(defaultSettings(), { zone: circle });
    const st = buildZoneSchedule({ settings: s, headMs: 120000, roundMs: 30 * 60000, seed: 1 });
    expect(zoneAt(st, 0).idx).toBe(0);
    expect(zoneAt(st, st[2].at).idx).toBe(2);
    expect(zoneAt(st, st[2].at - 1).idx).toBe(1);
  });
  it('validates drawn zones', () => {
    expect(validZone({ kind: 'poly', pts: [HYDE, offset(HYDE, 100, 0)] })).toMatch(/3 corners/);
    expect(validZone({ kind: 'poly', pts: [HYDE, offset(HYDE, 7000, 0), offset(HYDE, 7000, 90)] })).toMatch(/6 km/);
    expect(validZone(circle)).toBeNull();
  });
});

describe('settings', () => {
  it('clamps silly values', () => {
    const s = mergeSettings(defaultSettings(), { roundMin: 9999, pingMin: -3, headStartMin: 99, mode: 'bogus' as any, undercover: { agents: 99 } as any });
    expect(s.roundMin).toBe(240);
    expect(s.pingMin).toBe(0);
    expect(s.headStartMin).toBe(30);
    expect(s.mode).toBe('classic');
    expect(s.undercover.agents).toBe(10);
    expect(s.undercover.quests).toBe(5);
  });
});

describe('words', () => {
  it('makes valid 6 character codes', () => {
    const r = new Rng(5);
    for (let i = 0; i < 500; i++) {
      const c = makeCode(() => r.next());
      expect(isValidCode(c)).toBe(true);
    }
    expect(normaliseCode(' k7q-2mx ')).toBe('K7Q2MX');
    expect(isValidCode('K7Q2MO')).toBe(false);
    expect(formatCode('K7Q2MX')).toBe('K7Q 2MX');
  });
  it('filters profanity', () => {
    expect(isProfane('sh1t')).toBe(true);
    expect(cleanText('what the fuck mate')).toBe('what the f*** mate');
    expect(cleanText('Cover the canal')).toBe('Cover the canal');
    expect(cleanText('Scunthorpe hassle classic')).toBe('Scunthorpe hassle classic');
    expect(cleanName('  Amrit  ')).toBe('Amrit');
    expect(cleanName('b1tch')).toBe('Player');
  });
  it('has a drawing and a name for every avatar, and ids short enough to survive the game', () => {
    const drawn = readdirSync(new URL('../../src/client/brand/avatars/', import.meta.url)).map((f) => f.replace(/\.svg$/, ''));
    expect([...drawn].sort()).toEqual([...AVATARS].sort());
    for (const id of AVATARS) {
      expect(id.length).toBeLessThanOrEqual(8);
      expect(AVATAR_NAMES[id]).toBeTruthy();
    }
  });
  it('turns old emoji avatars into characters', () => {
    expect(avatarId('fox')).toBe('fox');
    expect(avatarId('🦊')).toBe('fox');
    expect(avatarId('🥷')).toBe('ninja');
    expect(avatarId('👻')).toBe('ghost');
    // Anything else gets a steady pick.
    expect(AVATARS).toContain(avatarId('🍕'));
    expect(avatarId('🍕')).toBe(avatarId('🍕'));
    expect(AVATARS).toContain(avatarId(''));
  });
});

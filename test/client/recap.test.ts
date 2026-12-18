import { describe, expect, it } from 'vitest';
import { chaseSeconds, flatProjection, INTRO_S, OUTRO_S, routeAt, timeline, VIDEO_H, VIDEO_W } from '../../src/client/ui/recapVideo';
import type { Replay } from '../../src/engine/types';

const replay = (sec: number): Replay => ({ round: 1, mode: 'classic', start: 0, end: sec * 1000, headSec: 30, players: [], tags: [], zones: [] });

describe('recap video timeline', () => {
  it('keeps the chase between 7 and 11 seconds', () => {
    expect(chaseSeconds(10)).toBe(7);
    expect(chaseSeconds(600)).toBeCloseTo(8.5);
    expect(chaseSeconds(3600)).toBe(11);
  });
  it('maps round time onto video time and back', () => {
    const tl = timeline(replay(600));
    expect(tl.length).toBeCloseTo(INTRO_S + tl.chase + OUTRO_S);
    expect(tl.frames).toBe(Math.round(tl.length * 30));
    expect(tl.gameAt(0)).toBe(0);
    expect(tl.gameAt(INTRO_S + tl.chase)).toBe(600);
    expect(tl.gameAt(tl.length)).toBe(600);
    expect(tl.gameAt(tl.videoAt(240))).toBeCloseTo(240);
  });
  it('a short round still makes a 12 s+ clip', () => {
    expect(timeline(replay(5)).length).toBeGreaterThanOrEqual(12);
  });
});

describe('recap video drawing helpers', () => {
  it('moves a pin smoothly between route points', () => {
    const pts: [number, [number, number]][] = [
      [10, [0, 0]],
      [20, [100, 50]],
    ];
    expect(routeAt(pts, 5)).toBeNull();
    expect(routeAt(pts, 15)).toEqual([50, 25]);
    expect(routeAt(pts, 99)).toEqual([100, 50]);
  });
  it('fits the play area inside the frame, north up', () => {
    const p = flatProjection([
      [-0.16, 51.5],
      [-0.14, 51.51],
    ]);
    const [x1, y1] = p(51.5, -0.16);
    const [x2, y2] = p(51.51, -0.14);
    for (const v of [x1, x2]) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(VIDEO_W);
    for (const v of [y1, y2]) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(VIDEO_H);
    expect(y2).toBeLessThan(y1);
    expect(x2).toBeGreaterThan(x1);
  });
});

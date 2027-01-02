import { describe, expect, it } from 'vitest';
import { boardRounds, resetsIn, weekEnds } from '../../src/client/leaderboard';
import type { RoundRecord } from '../../src/client/state';

describe('leaderboard week', () => {
  it('ends at the next Monday midnight, UK time (winter: GMT)', () => {
    // Wednesday 17 Dec 2026 22:00 UTC → Monday 21 Dec 00:00 GMT.
    expect(weekEnds(Date.UTC(2026, 11, 17, 22))).toBe(Date.UTC(2026, 11, 21));
    // Sunday 23:30 GMT is still this week.
    expect(weekEnds(Date.UTC(2026, 11, 20, 23, 30))).toBe(Date.UTC(2026, 11, 21));
    // Monday 00:00 starts a new week.
    expect(weekEnds(Date.UTC(2026, 11, 21, 0, 0, 1))).toBe(Date.UTC(2026, 11, 28));
  });
  it('uses British Summer Time in summer', () => {
    // Wednesday 1 Jul 2026 → Monday 6 Jul 00:00 BST = Sunday 5 Jul 23:00 UTC.
    expect(weekEnds(Date.UTC(2026, 6, 1, 12))).toBe(Date.UTC(2026, 6, 5, 23));
    // Sunday 5 Jul 23:30 UTC is already Monday in the UK.
    expect(weekEnds(Date.UTC(2026, 6, 5, 23, 30))).toBe(Date.UTC(2026, 6, 12, 23));
  });
  it('says how long is left', () => {
    expect(resetsIn(Date.UTC(2026, 11, 17, 22))).toBe('3 days');
    expect(resetsIn(Date.UTC(2026, 11, 20, 20))).toBe('4 h');
    expect(resetsIn(Date.UTC(2026, 11, 20, 23, 50))).toBe('10 min');
  });
  it('only counted rounds from December 2026 go on the boards', () => {
    const r = (id: string, endedAt: number, counted: boolean) => ({ id, endedAt, counted }) as RoundRecord;
    const got = boardRounds([r('a', Date.UTC(2026, 11, 10), true), r('b', Date.UTC(2026, 11, 10), false), r('c', Date.UTC(2026, 10, 30), true)]);
    expect(got.map((x) => x.id)).toEqual(['a']);
  });
});

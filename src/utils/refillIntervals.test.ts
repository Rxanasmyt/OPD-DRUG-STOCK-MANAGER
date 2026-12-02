import { describe, it, expect } from 'vitest';
import { refillIntervalShares } from './refillIntervals';

// 2026-01-05 Mon, 06 Tue, 07 Wed, 08 Thu, 09 Fri, 10 Sat, 11 Sun, 12 Mon
const NOW = Date.parse('2026-01-13T08:00:00+07:00');
const sh = (a: string, b: string, now = NOW) => refillIntervalShares(a, b, now);

describe('refillIntervalShares', () => {
  it('a single weekday gets everything', () => { expect(sh('2026-01-06', '2026-01-06')).toEqual([{ iso: '2026-01-06', share: 1 }]); });
  it('Fri–Sun (the Monday catch-up file): the whole quantity belongs to Friday\'s refill interval', () => {
    expect(sh('2026-01-09', '2026-01-11')).toEqual([{ iso: '2026-01-09', share: 1 }]);
  });
  it('Mon–Wed: one third each', () => {
    expect(sh('2026-01-05', '2026-01-07').map((x) => x.share)).toEqual([1 / 3, 1 / 3, 1 / 3]);
  });
  it('Thu–Sun: Thursday one day, Friday its own day plus the weekend', () => {
    expect(sh('2026-01-08', '2026-01-11')).toEqual([{ iso: '2026-01-08', share: 0.25 }, { iso: '2026-01-09', share: 0.75 }]);
  });
  it('a weekend-only range goes to the weekday before it', () => {
    expect(sh('2026-01-10', '2026-01-11')).toEqual([{ iso: '2026-01-09', share: 1 }]);
  });
  it('a range that STARTS on a weekend gives those days to the first weekday after (Sat–Mon → Monday)', () => {
    expect(sh('2026-01-10', '2026-01-12')).toEqual([{ iso: '2026-01-12', share: 1 }]);
  });
  it('days after "now" are not counted but the shares still add up to 1', () => {
    const r = sh('2026-01-09', '2026-01-11', Date.parse('2026-01-10T12:00:00+07:00')); // Sunday not here yet
    expect(r).toEqual([{ iso: '2026-01-09', share: 1 }]);
    expect(sh('2026-01-14', '2026-01-15', NOW)).toEqual([]); // fully in the future
  });
  it('shares always sum to 1', () => {
    for (const [a, b] of [['2026-01-05', '2026-01-18'], ['2026-01-03', '2026-01-04'], ['2026-01-08', '2026-01-12'], ['2026-01-09', '2026-01-09']] as const) {
      const total = sh(a, b).reduce((s, x) => s + x.share, 0);
      expect(total).toBeCloseTo(1, 10);
    }
  });
});

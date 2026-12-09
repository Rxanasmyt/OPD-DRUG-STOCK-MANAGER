import { describe, it, expect } from 'vitest';
import { demandP95ByWindow, quantileLinear, DEMAND_WINDOW_MAX } from './demandWindows';

describe('demandP95ByWindow', () => {
  it('null without 20 business days of history or without any demand', () => {
    expect(demandP95ByWindow(Array(19).fill(5))).toBeNull();
    expect(demandP95ByWindow(Array(30).fill(0))).toBeNull();
  });
  it('steady demand: the N-day figure is N × the daily amount', () => {
    const r = demandP95ByWindow(Array(40).fill(10))!;
    expect(r).toHaveLength(DEMAND_WINDOW_MAX);
    expect(r[0]).toBe(10); expect(r[3]).toBe(40); expect(r[19]).toBe(200);
  });
  it('lumpy demand: a rare big day dominates the short windows (what an average hides)', () => {
    const s = Array(40).fill(1); s[10] = 100; s[30] = 100;
    const r = demandP95ByWindow(s)!;
    expect(r[3]).toBeGreaterThan(90);        // a 4-day window that contains a 100-day
    expect(r[3]).toBeGreaterThan(4 * 3.5);   // far above 4 × the mean (≈ 6)
  });
  it('never decreases with the window length', () => {
    const s = Array.from({ length: 50 }, (_, i) => (i % 7 === 0 ? 30 : 2));
    const r = demandP95ByWindow(s)!;
    for (let i = 1; i < r.length; i++) expect(r[i]!).toBeGreaterThanOrEqual(r[i - 1]!);
  });
  it('quantileLinear interpolates', () => {
    expect(quantileLinear([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantileLinear([0, 10], 0.95)).toBeCloseTo(9.5);
  });
});

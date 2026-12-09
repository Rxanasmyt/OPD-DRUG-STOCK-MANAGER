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

import { recentDailyMean, usableCalendar } from './demandWindows';
describe('recentDailyMean / usableCalendar', () => {
  it('mean of the last 10 business days, null with less', () => {
    expect(recentDailyMean([1, 2, 3])).toBeNull();
    expect(recentDailyMean([...Array(20).fill(0), ...Array(10).fill(7)])).toBe(7);
  });
  it('drops a partial-import day (far fewer drugs than a normal day)', () => {
    const days = ['a', 'b', 'c', 'd', 'e'];
    const n = new Map([['a', 140], ['b', 138], ['c', 10], ['d', 150], ['e', 145]]);
    expect(usableCalendar(days, n)).toEqual(['a', 'b', 'd', 'e']);
  });
});

import { dropDataGaps } from './demandWindows';
describe('dropDataGaps — a normally-used drug vanishing for days is missing data', () => {
  it('removes a 5+ day near-zero run from a daily drug, keeps the rest', () => {
    const s = [60, 80, 70, 90, 0, 0, 0, 3, 0, 0, 75, 65, 85];
    expect(dropDataGaps(s)).toEqual([60, 80, 70, 90, 75, 65, 85]);
  });
  it('keeps zero days of a drug that is only used now and then', () => {
    const s = [0, 0, 10, 0, 0, 0, 0, 0, 12, 0, 0, 0, 0, 0, 9, 0, 0, 11, 0, 8];
    expect(dropDataGaps(s)).toEqual(s);
  });
  it('a short dip (< 5 days) is real and stays', () => {
    const s = [60, 80, 0, 0, 0, 0, 70, 90, 75, 65];
    expect(dropDataGaps(s)).toEqual(s);
  });
});

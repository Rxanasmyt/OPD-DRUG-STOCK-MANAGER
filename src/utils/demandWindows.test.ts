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
  // shapes seen in the live history: with the quiet stretches taken out, what was left of these always looked like daily use
  const clinic = [0, 0, 40, 0, 0, 0, 0, 0, 30, 0, 0, 0, 0, 0, 0, 5, 40, ...Array(22).fill(0), 10, 10, 4, 10, 10, 20, 10, 0, 10, 10, 0, 0, 0, 10, 30, 0, 0, 0, 10];
  const monthly = Array.from({ length: 58 }, (_, i) => (i > 8 && i < 13 ? 60 : i % 12 === 9 ? 90 : 0));
  it('a drug used in bursts or once a fortnight keeps every quiet day, so its rate is the real one', () => {
    for (const s of [clinic, monthly]) expect(dropDataGaps(s)).toEqual(s);
    const real = clinic.slice(-10).reduce((a, b) => a + b, 0) / 10;
    expect(recentDailyMean(clinic)).toBe(real);
  });
  it('one quiet week of a drug dispensed on two days out of three is luck, not missing data; three weeks are not', () => {
    const often = (gap: number) => [...Array.from({ length: 26 }, (_, i) => (i % 3 ? 7 : 0)), 7, ...Array(gap).fill(0), 7, ...Array.from({ length: 24 }, (_, i) => (i % 3 ? 7 : 0))];
    expect(dropDataGaps(often(5))).toHaveLength(often(5).length); expect(dropDataGaps(often(15))).toHaveLength(often(15).length - 15);
  });
  it('"the last 10 days" are the last 10 by the calendar once enough is known since a gap; before that the days ahead of it stand in', () => {
    const s = (after: number) => [...Array(40).fill(100), ...Array(9).fill(0), ...Array(after).fill(20)];
    expect(recentDailyMean(s(6))).toBe(20); expect(recentDailyMean(s(2))).toBe(84);
  });
  it('a short dip (< 5 days) is real and stays', () => {
    const s = [60, 80, 0, 0, 0, 0, 70, 90, 75, 65];
    expect(dropDataGaps(s)).toEqual(s);
  });
});

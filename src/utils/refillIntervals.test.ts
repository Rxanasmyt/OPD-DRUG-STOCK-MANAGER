import { describe, it, expect } from 'vitest';
import { OFF_DAY_WEIGHT, offDayWeights, refillIntervalShares, weekdayAverages, workingDayShares, type FileUse } from './refillIntervals';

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
    const r = sh('2026-01-08', '2026-01-11'); // a day off uses 0.15 of a working day: 1 + (1 + 0.15 + 0.15)
    expect(r.map((x) => x.iso)).toEqual(['2026-01-08', '2026-01-09']);
    expect(r[0]!.share).toBeCloseTo(1 / 2.3, 10); expect(r[1]!.share).toBeCloseTo(1.3 / 2.3, 10);
  });
  it('a weekend-only range goes to the weekday before it', () => {
    expect(sh('2026-01-10', '2026-01-11')).toEqual([{ iso: '2026-01-09', share: 1 }]);
  });
  it('a range that STARTS on a weekend: its days off still belong to the Friday before them (Sat–Mon)', () => {
    const r = sh('2026-01-10', '2026-01-12');
    expect(r.map((x) => x.iso)).toEqual(['2026-01-09', '2026-01-12']);
    expect(r[1]!.share).toBeCloseTo(1 / 1.3, 10);
  });
  it('a national holiday is a day off like a Sunday: 9–10 Dec 2026 (Thu = วันรัฐธรรมนูญ) is all Wednesday\'s, 30 Dec – 3 Jan all the 30th\'s', () => {
    const later = Date.parse('2027-02-01T08:00:00+07:00');
    expect(sh('2026-12-09', '2026-12-10', later)).toEqual([{ iso: '2026-12-09', share: 1 }]);
    const ny = sh('2026-12-30', '2027-01-03', later); expect(ny.map((x) => x.iso)).toEqual(['2026-12-30']); expect(ny[0]!.share).toBeCloseTo(1, 10);
    expect(sh('2026-12-10', '2026-12-10', later)).toEqual([{ iso: '2026-12-09', share: 1 }]); // a holiday attached on its own
  });
  it('two whole weeks in one file: every weekday about the same, a Friday no more than its weekend adds', () => {
    const r = sh('2026-01-05', '2026-01-18', Date.parse('2026-02-01T08:00:00+07:00')), by = Object.fromEntries(r.map((x) => [x.iso, x.share]));
    expect(r).toHaveLength(10); expect(by['2026-01-09']! / by['2026-01-08']!).toBeCloseTo(1.3, 10);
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

describe('workingDayShares', () => {
  it('leaves the days off out: Friday\'s own part of a Fri–Sun file', () => {
    expect(workingDayShares('2026-01-09', '2026-01-11', NOW)).toEqual([{ iso: '2026-01-09', share: 1 / (1 + 0.15 + 0.15) }]);
    expect(workingDayShares('2026-01-09', '2026-01-11', NOW, 0)).toEqual([{ iso: '2026-01-09', share: 1 }]); // a drug nobody gets at a weekend
    expect(workingDayShares('2026-01-10', '2026-01-11', NOW, 0)).toEqual([]);
    expect(refillIntervalShares('2026-01-10', '2026-01-11', NOW)[0]!.share).toBeCloseTo(1, 10);
  });
});

describe('offDayWeights: what a day off uses, learned per drug from the files of one single day', () => {
  const uses: FileUse[] = [], at = (key: string, iso: string, qty: number) => uses.push({ key, from: iso, to: iso, qty });
  for (const d of ['05', '06', '07', '08']) { at('clinic', '2026-01-' + d, 100); at('er', '2026-01-' + d, 10); }
  for (const d of ['10', '11']) at('er', '2026-01-' + d, 8);
  uses.push({ key: 'clinic', from: '2026-01-09', to: '2026-01-11', qty: 999 }); // says nothing about its days
  const w = offDayWeights(uses);
  it('near nothing for a clinic drug, most of a working day for an emergency drug, the general figure for an unknown one', () => {
    expect(w('clinic')).toBeCloseTo((0 + 3 * OFF_DAY_WEIGHT) / 5, 10);
    expect(w('er')).toBeCloseTo((1.6 + 3 * OFF_DAY_WEIGHT) / 5, 10);
    expect(w('new')).toBe(OFF_DAY_WEIGHT);
    expect(offDayWeights([])('x')).toBe(OFF_DAY_WEIGHT);
  });
  it('stays between nothing and a whole working day', () => {
    const odd: FileUse[] = [{ key: 'a', from: '2026-01-05', to: '2026-01-05', qty: 1 }, { key: 'a', from: '2026-01-10', to: '2026-01-10', qty: 500 }, { key: 'b', from: '2026-01-05', to: '2026-01-05', qty: 5 }, { key: 'b', from: '2026-01-10', to: '2026-01-10', qty: -20 }];
    expect(offDayWeights(odd)('a')).toBe(1); expect(offDayWeights(odd)('b')).toBe(0);
  });
});

describe('weekdayAverages', () => {
  const cal = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-12', '2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16'];
  it('a day without the drug counts as none used; null until every weekday has enough days with it', () => {
    const q = new Map(cal.map((d) => [d, 10])); q.delete('2026-01-13'); // one Tuesday without
    expect(weekdayAverages(q, cal, 1)!.map((x) => [x.wd, x.avg, x.occ])).toEqual([[1, 10, 2], [2, 5, 1], [3, 10, 2], [4, 10, 2], [5, 10, 2]]);
    expect(weekdayAverages(q, cal, 2)).toBeNull();
  });
});

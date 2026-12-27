import { describe, it, expect } from 'vitest';
import type { Med } from '../types';
import { dispensedReport, type DispenseRow } from './dispensedReport';

const med = (id: string, price: number, category = 'pain') => ({ id, name: 'ยา ' + id, unit: 'เม็ด', price, category, active: true }) as unknown as Med;
const cut = (medId: string, qty: number, from: string, to = from, x: object = {}): DispenseRow & { name: string } => ({ type: 'reconcile_hosxp', name: 'ยา ' + medId, medId, qty: -qty, ts: Date.parse(to + 'T08:00:00+07:00') + 86400000, coveredFrom: from, coveredTo: to, ...x });
const MEDS = [med('a', 2), med('b', 10, 'antimicrobial'), med('c', 0.5)];

describe('what was dispensed in a period', () => {
  it('adds up per drug, per day and per category; what the shelf could not cover still counts as dispensed', () => {
    const r = dispensedReport([cut('a', 10, '2026-12-01'), cut('a', 5, '2026-12-02'), cut('b', 0, '2026-12-02', '2026-12-02', { reportedQty: 7 })], MEDS, '2026-12-01', '2026-12-31', '2026-12-03');
    expect(r.drugs.map((d) => [d.med.id, d.qty, d.value])).toEqual([['b', 7, 70], ['a', 15, 30]]);
    expect(r).toMatchObject({ value: 100, covered: 2, expected: 2, missing: [], byDay: [{ day: '2026-12-01', value: 20 }, { day: '2026-12-02', value: 80 }], byMonth: [{ month: '2026-12', value: 100 }] });
    expect(r.byCategory).toEqual([{ key: 'antimicrobial', value: 70 }, { key: 'pain', value: 30 }]);
  });
  it('a file over a weekend that crosses the month is shared out by day, a Sunday for less than a working day', () => {
    const rows = [cut('a', 60, '2026-11-29', '2026-12-02')];
    expect(dispensedReport(rows, MEDS, '2026-11-01', '2026-11-30', '2026-12-26').drugs[0]!.qty).toBeCloseTo((60 * 1.15) / 3.15, 6); // Sun 29 + Mon 30
    expect(dispensedReport(rows, MEDS, '2026-12-01', '2026-12-31', '2026-12-26').drugs[0]!.qty).toBeCloseTo((60 * 2) / 3.15, 6);
  });
  it('a cancelled deduction leaves nothing behind', () => {
    const r = dispensedReport([cut('a', 10, '2026-12-01'), { ...cut('a', 0, '2026-12-01'), qty: 10, reportedQty: -10 }], MEDS, '2026-12-01', '2026-12-31', '2026-12-02');
    expect(r.drugs).toEqual([]); expect(r.value).toBe(0);
  });
  it('before the covered days were recorded, a file stands for every day since the one before it', () => {
    const old = (q: number, day: string) => ({ type: 'reconcile_hosxp', medId: 'a', qty: -q, ts: Date.parse(day + 'T08:00:00+07:00') });
    const r = dispensedReport([old(10, '2026-10-02'), old(30, '2026-10-05'), old(8, '2026-10-20')], MEDS, '2026-10-01', '2026-10-31', '2026-10-21');
    expect(r.byDay.map((d) => [d.day.slice(8), Math.round(d.value * 10) / 10])).toEqual([['02', 20], ['03', 6.9], ['04', 6.9], ['05', 46.2], ['20', 16]]); // Sat, Sun and Mon share Monday's 30
    expect(r.missing).toEqual([{ from: '2026-10-06', to: '2026-10-19', days: 14 }]); // two weeks are a gap, not a long weekend
  });
  it('days, months, categories and drugs add up to the same total', () => {
    const r = dispensedReport([cut('a', 10, '2026-11-29', '2026-12-01'), cut('b', 7, '2026-11-28', '2026-12-04'), cut('c', 3, '2026-12-02')], MEDS, '2026-11-01', '2026-12-31', '2026-12-26');
    for (const part of [r.byDay, r.byMonth, r.byCategory, r.drugs]) expect((part as { value: number }[]).reduce((s, x) => s + x.value, 0)).toBeCloseTo(r.value, 6);
  });
  it('names the days without a file, never today, and never the time before the app was used', () => {
    const rows = [cut('a', 1, '2026-12-03'), cut('a', 1, '2026-12-08')];
    const r = dispensedReport(rows, MEDS, '2026-12-01', '2026-12-31', '2026-12-10');
    expect(r.missing).toEqual([{ from: '2026-12-04', to: '2026-12-07', days: 4 }, { from: '2026-12-09', to: '2026-12-09', days: 1 }]);
    expect(r).toMatchObject({ covered: 2, expected: 7 });
  });
  it('agrees with the monthly summary the returns dashboard divides by', async () => {
    const { aggregateDispensed } = (await import(/* @vite-ignore */ process.cwd() + '/scripts/compute-dispensed-monthly.mjs')) as { aggregateDispensed: (r: unknown[], m: unknown[], month: string, now: number) => { coveredDays: number; meds: Record<string, { qty: number; value: number }> } };
    let s = 7; const rnd = (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
    const iso = (d: number) => new Date(Date.UTC(2026, 9, 1) + d * 86400000).toISOString().slice(0, 10);
    const rows = Array.from({ length: 600 }, () => { const d = rnd(80), n = rnd(4), q = 1 + rnd(90), from = iso(d), to = iso(d + n), id = 'abc'[rnd(3)]!; return rnd(12) === 0 ? { ...cut(id, 0, from, to), qty: q, reportedQty: -q } : cut(id, q, from, to, rnd(5) === 0 ? { qty: 0, reportedQty: q } : {}); });
    for (const m of ['2026-10', '2026-11', '2026-12']) {
      const mine = dispensedReport(rows, MEDS, m + '-01', m === '2026-11' ? m + '-30' : m + '-31', '2027-02-01'), theirs = aggregateDispensed(rows, MEDS, m, Date.parse('2027-02-01T09:00:00+07:00'));
      expect(mine.drugs.map((d) => d.med.id).sort(), m).toEqual(Object.keys(theirs.meds).sort());
      for (const d of mine.drugs) { expect(Math.abs(d.qty - theirs.meds[d.med.id]!.qty)).toBeLessThanOrEqual(0.0501); expect(Math.abs(d.value - theirs.meds[d.med.id]!.value)).toBeLessThanOrEqual(1.01); }
      expect(mine.covered).toBe(theirs.coveredDays);
    }
  });
});

import { describe, it, expect } from 'vitest';
import { aggregateDispensed, monthsToCompute } from './compute-dispensed-monthly.mjs';

const med = (id, o = {}) => ({ id, name: 'ยา ' + id, unit: 'เม็ด', category: 'pain', price: 2, ...o });
const tx = (o) => ({ type: 'reconcile_hosxp', ts: Date.parse('2026-11-03T03:00:00Z'), name: 'ยา a', medId: 'a', qty: -30, reportedQty: -30, coveredFrom: '2026-11-02', coveredTo: '2026-11-02', ...o });
const NOW = Date.parse('2026-12-02T03:00:00Z'); // Dec 2: November is over

describe('aggregateDispensed', () => {
  it('sums dispensed quantity per drug for the month; value = qty × price', () => {
    const d = aggregateDispensed([tx({}), tx({ qty: -20, reportedQty: -20, coveredFrom: '2026-11-05', coveredTo: '2026-11-05' })], [med('a')], '2026-11', NOW);
    expect(d.meds.a).toEqual({ name: 'ยา a', unit: 'เม็ด', category: 'pain', qty: 50, value: 100 });
  });
  it('a file covering several days is spread evenly and only the days INSIDE the month count (Mon file covering Sat–Mon across a month boundary)', () => {
    // covers 29 Nov – 2 Dec (4 days), 60 dispensed → 15/day; November gets 2 days = 30
    const d = aggregateDispensed([tx({ qty: -60, reportedQty: -60, coveredFrom: '2026-11-29', coveredTo: '2026-12-02', ts: Date.parse('2026-12-02T03:00:00Z') })], [med('a')], '2026-11', NOW);
    expect(d.meds.a?.qty).toBe(30);
    const dec = aggregateDispensed([tx({ qty: -60, reportedQty: -60, coveredFrom: '2026-11-29', coveredTo: '2026-12-02', ts: Date.parse('2026-12-02T03:00:00Z') })], [med('a')], '2026-12', NOW);
    expect(dec.meds.a?.qty).toBe(30);
  });
  it('uses reportedQty (the real HOSxP amount) when the floor clamp understated qty', () => {
    const d = aggregateDispensed([tx({ qty: -10, reportedQty: -40 })], [med('a')], '2026-11', NOW);
    expect(d.meds.a?.qty).toBe(40);
  });
  it('ignores other tx types, positive (non-dispensed) rows, unknown drugs, and ambiguous names without a medId', () => {
    const rows = [tx({ type: 'transfer' }), tx({ qty: 5, reportedQty: undefined }), tx({ medId: 'zzz', name: 'ไม่มีในระบบ' }), tx({ medId: undefined, name: 'ซ้ำ' })];
    const d = aggregateDispensed(rows, [med('a'), med('b', { name: 'ซ้ำ' }), med('c', { name: 'ซ้ำ' })], '2026-11', NOW);
    expect(d.meds).toEqual({});
  });
  it('coverage: whole month once it is over; up to yesterday while it is running', () => {
    const days = Array.from({ length: 30 }, (_, i) => { const iso = '2026-11-' + String(i + 1).padStart(2, '0'); return tx({ coveredFrom: iso, coveredTo: iso }); });
    const full = aggregateDispensed(days, [med('a')], '2026-11', NOW);
    expect(full).toMatchObject({ daysInMonth: 30, expectedDays: 30, coveredDays: 30, coverage: 1 });
    const half = aggregateDispensed(days.slice(0, 10), [med('a')], '2026-11', NOW);
    expect(half.coverage).toBeCloseTo(10 / 30, 5);
    const running = aggregateDispensed(days.slice(0, 9), [med('a')], '2026-11', Date.parse('2026-11-11T03:00:00Z')); // Nov 11 → days 1–10 expected
    expect(running).toMatchObject({ expectedDays: 10, coveredDays: 9 });
    expect(running.coverage).toBeCloseTo(0.9, 5);
  });
});

describe('monthsToCompute', () => {
  it('current month; plus last month in the first 3 days; or an explicit list', () => {
    expect(monthsToCompute(Date.parse('2026-12-15T03:00:00Z'))).toEqual(['2026-12']);
    expect(monthsToCompute(Date.parse('2026-12-02T03:00:00Z'))).toEqual(['2026-11', '2026-12']);
    expect(monthsToCompute(Date.parse('2027-01-01T03:00:00Z'))).toEqual(['2026-12', '2027-01']);
    expect(monthsToCompute(Date.now(), '2026-01, 2026-02,bad,2026-01')).toEqual(['2026-01', '2026-02']);
  });
});

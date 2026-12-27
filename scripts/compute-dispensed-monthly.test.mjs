import { describe, it, expect } from 'vitest';
import { aggregateDispensed, monthsToCompute } from './compute-dispensed-monthly.mjs';

const med = (id, o = {}) => ({ id, name: 'ยา ' + id, unit: 'เม็ด', category: 'pain', price: 2, ...o });
// As the app writes them: a normal deduction has a NEGATIVE qty and no reportedQty (reportedQty > 0 only when a floor clamp understated qty);
// a reversal has POSITIVE qty and a NEGATIVE reportedQty.
const tx = (o) => ({ type: 'reconcile_hosxp', ts: Date.parse('2026-11-03T03:00:00Z'), name: 'ยา a', medId: 'a', qty: -30, coveredFrom: '2026-11-02', coveredTo: '2026-11-02', ...o });
const NOW = Date.parse('2026-12-02T03:00:00Z'); // Dec 2: November is over

describe('aggregateDispensed', () => {
  it('sums dispensed quantity per drug for the month; value = qty × price', () => {
    const d = aggregateDispensed([tx({}), tx({ qty: -20, coveredFrom: '2026-11-05', coveredTo: '2026-11-05' })], [med('a')], '2026-11', NOW);
    expect(d.meds.a).toEqual({ name: 'ยา a', unit: 'เม็ด', category: 'pain', qty: 50, value: 100 });
  });
  it('a file covering several days is shared out over them, a day off for 0.15 of a working day, and only the days INSIDE the month count', () => {
    // covers Sun 29 Nov – Wed 2 Dec, 60 dispensed over 3.15 working days; November gets 1.15 of them
    const d = aggregateDispensed([tx({ qty: -60, coveredFrom: '2026-11-29', coveredTo: '2026-12-02', ts: Date.parse('2026-12-02T03:00:00Z') })], [med('a')], '2026-11', NOW);
    expect(d.meds.a?.qty).toBe(21.9);
    const dec = aggregateDispensed([tx({ qty: -60, coveredFrom: '2026-11-29', coveredTo: '2026-12-02', ts: Date.parse('2026-12-02T03:00:00Z') })], [med('a')], '2026-12', NOW);
    expect(dec.meds.a?.qty).toBe(38.1);
  });
  it('uses reportedQty (the real HOSxP amount) when the floor clamp understated qty', () => {
    const d = aggregateDispensed([tx({ qty: -10, reportedQty: 40 })], [med('a')], '2026-11', NOW);
    expect(d.meds.a?.qty).toBe(40);
  });
  it('a floor clamp (qty 0, reportedQty = the real HOSxP amount) still counts — it used to be skipped', () => {
    const d = aggregateDispensed([tx({ qty: 0, reportedQty: 40 })], [med('a')], '2026-11', NOW);
    expect(d.meds.a?.qty).toBe(40);
  });
  it('a cancelled reconcile (reversal: positive qty + NEGATIVE reportedQty) SUBTRACTS, never adds; it does not count as a covered day; the total never goes below 0', () => {
    const orig = tx({ qty: -50, reportedQty: undefined, coveredFrom: '2026-11-04', coveredTo: '2026-11-04' });
    const rev = tx({ qty: 50, reportedQty: -50, coveredFrom: '2026-11-04', coveredTo: '2026-11-04', ts: Date.parse('2026-11-05T03:00:00Z') });
    const net = aggregateDispensed([orig, tx({ qty: -20, reportedQty: undefined, coveredFrom: '2026-11-09', coveredTo: '2026-11-09' }), rev], [med('a')], '2026-11', NOW);
    expect(net.meds.a?.qty).toBe(20); // 50 + 20 − 50
    const onlyRev = aggregateDispensed([rev], [med('a')], '2026-11', NOW);
    expect(onlyRev.meds).toEqual({}); // would be −50 → dropped, not written as a negative
    expect(onlyRev.coveredDays).toBe(0);
  });
  it('ignores other tx types, positive (non-dispensed) rows, unknown drugs, and ambiguous names without a medId', () => {
    const rows = [tx({ type: 'transfer' }), tx({ qty: 5 }), tx({ medId: 'zzz', name: 'ไม่มีในระบบ' }), tx({ medId: undefined, name: 'ซ้ำ' })];
    const d = aggregateDispensed(rows, [med('a'), med('b', { name: 'ซ้ำ' }), med('c', { name: 'ซ้ำ' })], '2026-11', NOW);
    expect(d.meds).toEqual({});
  });
  it('coverage: whole month once it is over; up to yesterday while it is running', () => {
    const days = Array.from({ length: 30 }, (_, i) => { const iso = '2026-11-' + String(i + 1).padStart(2, '0'); return tx({ coveredFrom: iso, coveredTo: iso }); });
    const full = aggregateDispensed(days, [med('a')], '2026-11', NOW);
    expect(full).toMatchObject({ daysInMonth: 30, expectedDays: 30, coveredDays: 30, coverage: 1 });
    const half = aggregateDispensed(days.slice(0, 10), [med('a')], '2026-11', NOW);
    expect(half.coverage).toBeCloseTo((7 + 3 * 0.15) / (21 + 9 * 0.15), 5); // 1–10 Nov: 7 working days and 3 of a weekend
    const running = aggregateDispensed(days.slice(0, 9), [med('a')], '2026-11', Date.parse('2026-11-11T03:00:00Z')); // Nov 11 → days 1–10 expected
    expect(running).toMatchObject({ expectedDays: 10, coveredDays: 9 });
    expect(running.coverage).toBeCloseTo(6.45 / 7.45, 5);
    const noWeekends = aggregateDispensed(days.filter((x) => ![0, 6].includes(new Date(x.coveredFrom + 'T12:00:00Z').getUTCDay())), [med('a')], '2026-11', NOW);
    expect(noWeekends.coverage).toBeGreaterThan(0.9); // 21 of 30 days, but hardly anything is missing: the month used to be left out of the return rate
  });
});

describe('monthsToCompute', () => {
  it('current month; plus last month in the first 10 days (30 December comes in on 4 January); or an explicit list', () => {
    expect(monthsToCompute(Date.parse('2026-12-15T03:00:00Z'))).toEqual(['2026-12']);
    expect(monthsToCompute(Date.parse('2026-12-02T03:00:00Z'))).toEqual(['2026-11', '2026-12']);
    for (const d of ['01', '05', '10']) expect(monthsToCompute(Date.parse('2027-01-' + d + 'T03:00:00Z'))).toEqual(['2026-12', '2027-01']);
    expect(monthsToCompute(Date.parse('2027-01-11T03:00:00Z'))).toEqual(['2027-01']);
    expect(monthsToCompute(Date.now(), '2026-01, 2026-02,bad,2026-01')).toEqual(['2026-01', '2026-02']);
  });
});

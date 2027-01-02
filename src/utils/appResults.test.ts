import { describe, expect, it } from 'vitest';
import { cabinetFigures, cabinetsFrom, ledgerOf, maxFit, nextSteps, nightFigures, partsOf, sheetFigures, stepFigures } from './appResults';
import type { ArchiveRow } from './txArchive';
import type { DailyMetrics, Med } from '../types';
import { editedReason } from './receiptEdit';
import { REVERSAL_PREFIX } from './returnReasons';
import { COUNTED_AFTER_REASON, LATE_REFILL_REASON } from '../store/selectors';

const med = (id: string, over: Partial<Med> = {}) => ({ id, name: id, price: 2, active: true, parFloor: 100, parSub: 400, floor: 0, ...over }) as unknown as Med;
const MEDS = [med('a'), med('b', { price: 10 })];
let n = 0;
const at = (iso: string, h = 9) => Date.parse(iso + 'T' + String(h).padStart(2, '0') + ':00:00+07:00');
const row = (type: string, day: string, qty: number, over: Partial<ArchiveRow> = {}): ArchiveRow => ({ id: 'r' + ++n, type, name: 'x', qty, ts: at(day), medId: 'a', ...over });
const file = (day: string, attached: string, qty: number, over: Partial<ArchiveRow> = {}) => row('reconcile_hosxp', attached, -qty, { reportedQty: qty, coveredFrom: day, coveredTo: day, ...over });
const T = '2026-12-14'; // a Monday

describe('stepFigures', () => {
  it('counts working days from the first file on, and does not call a day missing before its attach-day is over', () => {
    const rows = [file('2026-12-02', '2026-12-03', 10), file('2026-12-03', '2026-12-04', 10), file('2026-12-04', '2026-12-08', 10)]; // the Friday file came a day late (Mon 7 Dec is a holiday)
    const f = stepFigures(ledgerOf(rows, MEDS), '2026-12-01', '2026-12-31', T);
    expect(f.from).toBe('2026-12-02');
    // 2, 3, 4, 8, 9 Dec are over (10 Dec is a holiday); Fri 11 Dec has until the end of Monday 14
    expect([f.workdays, f.covered, f.missing]).toEqual([5, 3, ['2026-12-08', '2026-12-09']]);
    expect([f.files, f.onTime]).toEqual([3, 3]);
    expect(stepFigures(ledgerOf(rows, MEDS), '2026-12-01', '2026-12-31', T, new Set(['2026-12-08'])).missing).toEqual(['2026-12-09']);
    expect(stepFigures(ledgerOf([...rows, file('2026-12-11', '2026-12-13', 1)], MEDS), '2026-12-01', '2026-12-31', T)).toMatchObject({ workdays: 6, covered: 4 });
  });

  it('puts a line in the month it was dispensed, not the month it was attached', () => {
    const rows = [file('2026-11-30', '2026-12-01', 5), file('2026-12-01', '2026-12-02', 7)];
    expect(stepFigures(ledgerOf(rows, MEDS), '2026-11-01', '2026-11-30', T)).toMatchObject({ lines: 1, dispensedValue: 10, entries: 1 });
    expect(stepFigures(ledgerOf(rows, MEDS), '2026-12-01', '2026-12-31', T)).toMatchObject({ lines: 1, dispensedValue: 14, entries: 1 });
  });

  it('a line is short when the shelf held less, not when a count had already taken it off', () => {
    const rows = [file('2026-12-01', '2026-12-02', 10), file('2026-12-01', '2026-12-02', 10, { qty: -4 }), file('2026-12-01', '2026-12-02', 10, { qty: 0, reason: COUNTED_AFTER_REASON })];
    expect(stepFigures(ledgerOf(rows, MEDS), '2026-12-01', '2026-12-31', T)).toMatchObject({ lines: 3, short: 1, shortValue: 12, dispensedValue: 60 });
  });

  it('sums each step and leaves out what was cancelled together with its cancellation', () => {
    const badCount = row('count', '2026-12-01', 700, { loc: 'substock' });
    const wrong = row('receive_from_central', '2026-12-03', 999), badReturn = row('return', '2026-12-03', 50);
    const rows = [
      badCount, row('count', '2026-12-01', -700, { loc: 'substock', reason: REVERSAL_PREFIX + 'นับสต็อก', note: '#' + badCount.id }), // a cancelled count is nobody's first
      file('2026-12-01', '2026-12-02', 10),
      row('transfer_to_floor', '2026-12-02', 100), row('transfer_to_floor', '2026-12-03', 100, { medId: 'b', reason: LATE_REFILL_REASON }),
      row('count', '2026-12-03', 0), row('count', '2026-12-03', 50, { loc: 'substock' }), row('count', '2026-12-08', 30, { loc: 'substock' }), row('count', '2026-12-09', -5, { loc: 'substock' }),
      row('receive_from_central', '2026-12-04', 20, { medId: 'b' }), wrong, row('count', '2026-12-03', -999, { loc: 'substock', reason: REVERSAL_PREFIX + 'รับผิดตัว', note: '#' + wrong.id }),
      row('return', '2026-12-04', 3, { medId: 'b' }), badReturn, row('return', '2026-12-04', -50, { reason: REVERSAL_PREFIX + 'ยาเหลือ', note: '#' + badReturn.id }), row('expired', '2026-12-04', -4),
    ];
    const f = stepFigures(ledgerOf(rows, MEDS), '2026-12-01', '2026-12-31', T);
    expect(f).toMatchObject({ refills: 2, refillDrugs: 2, refillDays: 2, lateRefills: 1, countsShelf: 1, countsSub: 3, matched: 1, receipts: 1, receivedValue: 200, returns: 1, returnedValue: 30, losses: 1, lostValue: 8 });
    expect(f.subFoundValue).toBe(50); // (30 − 5) × 2: the first count of a drug only sets it up
    expect(f.entries).toBe(10);
  });

  it('goods whose quantity was put right a month later count in the month they came, with the right quantity', () => {
    const wrong = row('receive_from_central', '2026-11-30', 999);
    const l = ledgerOf([wrong, row('count', '2026-12-02', -999, { loc: 'substock', reason: REVERSAL_PREFIX + 'รับเข้า', note: '#' + wrong.id }), row('receive_from_central', '2026-12-02', 20, { id: wrong.id + 'e', reason: editedReason(wrong.ts) })], MEDS);
    expect(stepFigures(l, '2026-11-01', '2026-11-30', T)).toMatchObject({ receipts: 1, receivedValue: 40 }); expect(stepFigures(l, '2026-12-01', '2026-12-31', T)).toMatchObject({ receipts: 0, receivedValue: 0 });
  });

  it('is empty, not wrong, before the app was used', () => {
    expect(stepFigures(ledgerOf([file('2026-12-01', '2026-12-02', 10)], MEDS), '2025-10-01', '2025-12-31', T)).toMatchObject({ workdays: 0, lines: 0, entries: 0 });
    expect(stepFigures(ledgerOf([], MEDS), '2026-12-01', '2026-12-31', T)).toMatchObject({ workdays: 0, files: 0, entries: 0 });
  });
});

describe('cabinetFigures', () => {
  const meds = [med('a', { bin: 'FR2-1' }), med('b', { bin: 'fr1-1' }), med('c', { bin: 'ส5-3' }), med('d', { bin: '' }), med('off', { bin: 'FR9', active: false })];
  const cut = (medId: string, day: string, q: number, got = q) => file(day, day, q, { medId, qty: -got });
  it('groups by the letters of the shelf code, most shortages first, and counts who had anything entered on the shelf', () => {
    const rows = [cut('a', '2026-12-01', 10, 0), cut('a', '2026-12-02', 10, 4), cut('b', '2026-12-02', 5), cut('c', '2026-12-02', 5, 1), cut('d', '2026-12-02', 5), cut('off', '2026-12-02', 5, 0),
      row('transfer_to_floor', '2026-12-02', 10, { medId: 'b' }), row('count', '2026-12-02', 0, { medId: 'c', loc: 'substock' })];
    expect(cabinetFigures(ledgerOf(rows, meds), meds, '2026-12-01', '2026-12-31')).toEqual([
      { zone: 'FR', drugs: 2, entered: 1, lines: 3, short: 2 },
      { zone: 'ส', drugs: 1, entered: 0, lines: 1, short: 1 }, // its substock was counted, its shelf was not
      { zone: '', drugs: 1, entered: 0, lines: 1, short: 0 },
    ]);
  });
  it('over a longer period only its last month: the first count of every drug, when the app was started, is not looking after a cabinet', () => {
    const rows = [row('count', '2026-10-01', 50), cut('a', '2026-10-02', 10), cut('a', '2026-12-10', 10, 0), cut('b', '2026-12-10', 10, 2)];
    expect(cabinetFigures(ledgerOf(rows, meds), meds, '2026-10-01', '2026-12-13')).toEqual([{ zone: 'FR', drugs: 2, entered: 0, lines: 2, short: 2 }]);
    expect([cabinetsFrom('2026-10-01', '2026-12-31'), cabinetsFrom('2026-12-20', '2026-12-31')]).toEqual(['2026-12-01', '2026-12-20']); // December is shown whole
  });
  it('the cabinets nobody enters are named in what to do next, once they matter', () => {
    const f = stepFigures(ledgerOf([file('2026-12-02', '2026-12-03', 10)], MEDS), '2026-12-02', '2026-12-02', T), c = (zone: string, entered: number, short: number) => ({ zone, drugs: 10, entered, lines: 50, short });
    expect(nextSteps(f, null, [c('FR', 1, 30), c('A', 9, 30), c('T', 3, 20)])).toEqual([expect.stringMatching(/^ตู้ FR, T ยังไม่ค่อยมีการลงเติมหรือนับ \(ลงแล้ว 4 จาก 20 ตัว\) และเป็น 62\.5% /)]);
    expect(nextSteps(f, null, [c('FR', 6, 30), c('T', 3, 9), c('', 0, 40)])).toEqual([]);
  });
  it('goods that go straight to the shelf are an entry there; a cancelled refill and another period are not', () => {
    const wrong = row('transfer_to_floor', '2026-12-02', 10), rows = [cut('a', '2026-12-01', 10, 0), cut('b', '2026-12-01', 10, 0), cut('b', '2026-11-20', 10, 0),
      row('receive_from_central', '2026-12-03', 50, { medId: 'b', to: 'floor' }), wrong, row('count', '2026-12-02', -10, { reason: REVERSAL_PREFIX + 'ผิดตัว', note: '#' + wrong.id }), row('count', '2026-11-20', 5)];
    expect(cabinetFigures(ledgerOf(rows, meds), meds, '2026-12-01', '2026-12-31')).toEqual([{ zone: 'FR', drugs: 2, entered: 1, lines: 2, short: 2 }]);
  });
});

describe('maxFit', () => {
  it('holds the Max against every run of as many working days as it has to last', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-08', '2026-12-09'];
    const rows = days.flatMap((d) => [file(d, d, 20), file(d, d, d === '2026-12-09' ? 90 : 20, { medId: 'b' })]);
    const m = maxFit(ledgerOf(rows, MEDS), MEDS, '2026-12-01', '2026-12-31', 4, 24, at('2026-12-14'));
    expect(m).toEqual({ shelfPct: 83.3, subPct: null, drugs: 2, noMax: 0 }); // 3 runs each: a 80/80/80, b 80/80/150 against 100 · too few days to say anything about the substock
    expect(maxFit(ledgerOf(rows, MEDS), [med('a', { parFloor: 0 })], '2026-12-01', '2026-12-31', 4, 24, at('2026-12-14'))).toMatchObject({ shelfPct: null, drugs: 0, noMax: 1 });
  });
});

describe('sheets and nightly figures', () => {
  it('counts a sheet once although it is both kept and current, and leaves out one called off', () => {
    const p = at('2026-12-15'), kept = [{ category: 'tab', printedAt: p }, { category: 'tab', printedAt: p - 1, asked: 10, full: 8, part: 1 }, { category: 'liquid', printedAt: p, voidedAt: 1, asked: 9 }];
    expect(sheetFigures(kept, [{ category: 'tab', printedAt: p, asked: 5, full: 2, part: 1 }, { category: 'external', printedAt: at('2026-11-15'), asked: 3, full: 0 }], '2026-12-01', '2026-12-31')).toEqual({ sheets: 2, asked: 15, full: 10, part: 2, open: 1 });
  });
  it('averages users over working days that were used, and reads empty shelves only where wrong records were told apart', () => {
    const r = (date: string, over: Partial<DailyMetrics>) => ({ date, activeUserCount: 0, stockoutCount: 0, usedMedCount: 100, ...over }) as DailyMetrics;
    expect(nightFigures([r('2026-12-08', { activeUserCount: 2, stockoutCount: 50 }), r('2026-12-09', { activeUserCount: 3, stockoutCount: 10, stockoutUnsure: 8 }), r('2026-12-12', { activeUserCount: 1 })])).toEqual({ usersPerDay: 2.5, emptyPct: 2 });
    expect(nightFigures([])).toEqual({ usersPerDay: null, emptyPct: null });
  });
});

describe('nextSteps', () => {
  const base = stepFigures(ledgerOf([file('2026-12-01', '2026-12-02', 10)], MEDS), '2026-12-01', '2026-12-02', T);
  it('says nothing when all is well, and names the days, the short lines and the goods that were counted in instead of received', () => {
    expect(nextSteps({ ...base, missing: [] }, null)).toEqual([]);
    const l = nextSteps({ ...base, missing: ['2026-12-08', '2026-12-09', '2026-12-14'], lines: 100, short: 22, subFoundValue: 9000, receivedValue: 10000, refills: 10, lateRefills: 5 }, { shelfPct: 90, subPct: 99, drugs: 5, noMax: 2 });
    expect(l).toHaveLength(6);
    expect(l[0]).toContain('3 วันทำการ'); expect(l[0]).toMatch(/8.*9.*14/); expect(l[1]).toContain('22%'); expect(l[2]).toContain('9,000'); expect(l[3]).toContain('50%'); expect(l[4]).toContain('2 ตัว'); expect(l[5]).toContain('90%');
  });
  it('tells a forgotten refill from goods that go straight onto the shelf', () => {
    const say = (shortDirect: number) => nextSteps({ ...base, missing: [], lines: 100, short: 40, shortDirect }, null);
    expect(say(10)[1]).toMatch(/^25%.*ไม่มี substock/); expect(say(9)).toHaveLength(1);
    const meds = [{ ...MEDS[0]!, noSubstock: true }, ...MEDS.slice(1)] as typeof MEDS, rows = [{ ...file('2026-12-01', '2026-12-02', 10), qty: -4, reportedQty: 10 }];
    const f = (m: typeof MEDS) => { const x = stepFigures(ledgerOf(rows, m), '2026-12-01', '2026-12-02', T); return [x.short, x.shortDirect]; };
    expect(f(meds)).toEqual([1, 1]); expect(f(MEDS)).toEqual([1, 0]);
  });
});

describe('partsOf', () => {
  it('a year or quarter by month across the new year, a month by week, and nothing that has not begun', () => {
    expect(partsOf('2026-10-01', '2026-12-31', ['2026-10', '2026-11', '2026-12'], T).map((x) => [x.from, x.to])).toEqual([['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-31']]);
    expect(partsOf('2027-02-01', '2027-02-28', ['2027-02'], '2027-02-20').map((x) => x.label)).toEqual(['1–7', '8–14', '15–21']);
    expect(partsOf('2027-02-01', '2027-02-28', ['2027-02'], '2027-03-20')[3]).toEqual({ from: '2027-02-22', to: '2027-02-28', label: '22–28' });
  });
});

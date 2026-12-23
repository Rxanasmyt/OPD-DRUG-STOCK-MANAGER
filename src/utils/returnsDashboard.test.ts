import { describe, it, expect } from 'vitest';
import type { DrugReturnRecord } from '../types';
import { REVERSAL_PREFIX } from './returnReasons';
import { samePointEnd, monthsOf, rangeOf, previousPeriod, yearAgoPeriod, periodKey, labelOf, defaultPeriod, listPeriods, fetchSpan, summarize, pctChange, insightsOf, fiscalYearOfMonth, quarterOfMonth } from './returnsDashboard';

const rec = (o: Partial<DrugReturnRecord>): DrugReturnRecord => ({ id: 'r' + Math.random(), medId: 'm1', medName: 'PARACETAMOL', medCode: 'M1', unit: 'เม็ด', category: 'pain', hn: '1', qty: 10, unitPrice: 2, value: 20, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-01-15', ts: 1, by: 'x', ...o });

describe('Thai fiscal periods', () => {
  it('Oct–Dec belong to the NEXT fiscal year (BE) and quarter 1', () => {
    expect(fiscalYearOfMonth('2025-10')).toBe(2569);
    expect(fiscalYearOfMonth('2026-09')).toBe(2569);
    expect(fiscalYearOfMonth('2026-10')).toBe(2570);
    expect([ '2025-10', '2025-12', '2026-01', '2026-03', '2026-04', '2026-06', '2026-07', '2026-09' ].map(quarterOfMonth)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('months and date ranges of a fiscal year / quarter / month', () => {
    expect(monthsOf({ kind: 'fy', key: '2569' })).toEqual(['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09']);
    expect(rangeOf({ kind: 'fy', key: '2569' })).toEqual({ from: '2025-10-01', to: '2026-09-30' });
    expect(monthsOf({ kind: 'quarter', key: '2569-1' })).toEqual(['2025-10', '2025-11', '2025-12']);
    expect(rangeOf({ kind: 'quarter', key: '2569-2' })).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(rangeOf({ kind: 'quarter', key: '2569-4' })).toEqual({ from: '2026-07-01', to: '2026-09-30' });
    expect(rangeOf({ kind: 'month', key: '2028-02' })).toEqual({ from: '2028-02-01', to: '2028-02-29' }); // leap year
  });
  it('previous period and same-period-last-year', () => {
    expect(previousPeriod({ kind: 'month', key: '2026-01' })).toEqual({ kind: 'month', key: '2025-12' });
    expect(previousPeriod({ kind: 'quarter', key: '2569-1' })).toEqual({ kind: 'quarter', key: '2568-4' });
    expect(previousPeriod({ kind: 'quarter', key: '2569-3' })).toEqual({ kind: 'quarter', key: '2569-2' });
    expect(previousPeriod({ kind: 'fy', key: '2569' })).toEqual({ kind: 'fy', key: '2568' });
    expect(yearAgoPeriod({ kind: 'month', key: '2026-01' })).toEqual({ kind: 'month', key: '2025-01' });
    expect(yearAgoPeriod({ kind: 'quarter', key: '2569-2' })).toEqual({ kind: 'quarter', key: '2568-2' });
    expect(yearAgoPeriod({ kind: 'fy', key: '2569' })).toBeNull();
  });
  it('labels, defaults and selector lists', () => {
    expect(labelOf({ kind: 'quarter', key: '2569-2' })).toBe('ไตรมาส 2 ปีงบประมาณ 2569 (ม.ค. 69 – มี.ค. 69)');
    expect(labelOf({ kind: 'fy', key: '2569' })).toBe('ปีงบประมาณ 2569');
    expect(periodKey('quarter', '2026-11')).toEqual({ kind: 'quarter', key: '2570-1' });
    expect(defaultPeriod('month', '2026-12')).toEqual({ kind: 'month', key: '2026-11' }); // last completed month
    expect(defaultPeriod('quarter', '2026-12')).toEqual({ kind: 'quarter', key: '2569-4' }); // Q1 of 2570 is running → last completed
    expect(defaultPeriod('fy', '2026-12')).toEqual({ kind: 'fy', key: '2570' });
    expect(listPeriods('month', '2026-12')).toHaveLength(18);
    expect(listPeriods('quarter', '2026-12')[0]).toEqual({ kind: 'quarter', key: '2570-1' });
    expect(listPeriods('fy', '2026-12').map((p) => p.key)).toEqual(['2570', '2569', '2568', '2567']);
  });
  it('fetch span covers the period, the previous period and last year', () => {
    expect(fetchSpan({ kind: 'month', key: '2026-11' })).toEqual({ from: '2025-11-01', to: '2026-11-30' });
    expect(fetchSpan({ kind: 'fy', key: '2569' })).toEqual({ from: '2024-10-01', to: '2026-09-30' });
  });
});

describe('summarize', () => {
  const records = [
    rec({ id: 'a', date: '2026-01-10', value: 100, qty: 10, medId: 'm1', medName: 'PARACETAMOL' }),
    rec({ id: 'b', date: '2026-02-10', value: 300, qty: 30, medId: 'm2', medName: 'AMLODIPINE', category: 'cardio', reason: 'Non-compliance' }),
    rec({ id: 'c', date: '2026-03-20', value: 50, qty: 5, medId: 'm1', medName: 'PARACETAMOL' }),
    rec({ id: 'out', date: '2026-04-02', value: 999, qty: 99 }), // outside Q2
  ];
  const q2 = { kind: 'quarter', key: '2569-2' } as const;
  it('totals, per-month series, categories, reasons and top drugs for the period only', () => {
    const s = summarize(records, q2);
    expect(s.count).toBe(3); expect(s.value).toBe(450); expect(s.qty).toBe(45); expect(s.avg).toBe(150); expect(s.drugs).toBe(2);
    expect(s.byMonth).toEqual([{ month: '2026-01', count: 1, value: 100 }, { month: '2026-02', count: 1, value: 300 }, { month: '2026-03', count: 1, value: 50 }]);
    expect(s.topMeds.map((m) => m.name)).toEqual(['AMLODIPINE', 'PARACETAMOL']);
    expect(s.topMeds[1]).toMatchObject({ count: 2, value: 150 });
    expect(s.byCategory[0]?.value).toBe(300);
    expect(s.byReason.length).toBeGreaterThan(0);
  });
  it('a cancelled return is netted out of everything', () => {
    const orig = rec({ id: 'orig', date: '2026-01-05', value: 400, qty: 40, medId: 'm9', medName: 'CANCELLED DRUG' });
    const rev = rec({ id: 'rev', date: '2026-01-06', reason: REVERSAL_PREFIX + 'ปรับเปลี่ยนการรักษา', note: '#orig', value: 400, qty: 40, medId: 'm9', medName: 'CANCELLED DRUG' });
    const s = summarize([...records, orig, rev], q2);
    expect(s.count).toBe(3); expect(s.value).toBe(450);
    expect(s.topMeds.map((m) => m.name)).not.toContain('CANCELLED DRUG');
  });
  it('an empty period is all zeros, and pctChange refuses to divide by zero', () => {
    const s = summarize([], q2);
    expect(s).toMatchObject({ count: 0, value: 0, avg: 0, drugs: 0 });
    expect(s.byMonth).toHaveLength(3);
    expect(pctChange(150, 100)).toBe(50); expect(pctChange(50, 100)).toBe(-50); expect(pctChange(10, 0)).toBeNull();
  });
  it('insights compare with the previous period and last year, and say so plainly', () => {
    const cur = summarize(records, q2);
    const prev = summarize([rec({ date: '2025-11-10', value: 300 })], previousPeriodOf(q2));
    const txt = insightsOf(cur, prev, null, q2).join('\n');
    expect(txt).toContain('เพิ่มขึ้น 50%');
    expect(txt).toContain('ไตรมาสก่อน');
    expect(txt).toContain('AMLODIPINE');
    expect(insightsOf(summarize([], q2), null, null, q2)).toEqual(['ช่วงนี้ไม่มีรายการคืนยา']);
  });
});
function previousPeriodOf(p: { kind: 'quarter'; key: string }) { return previousPeriod(p); }

describe('a period still running is compared with as many days of the earlier one', () => {
  const dec: Parameters<typeof samePointEnd>[0] = { kind: 'month', key: '2026-12' };
  it('stops the earlier period at the same distance from its start', () => {
    expect(samePointEnd(dec, previousPeriod(dec), '2026-12-23')).toBe('2026-11-23');
    const fy: typeof dec = { kind: 'fy', key: '2570' }; // 1 Oct 2026 – 30 Sep 2027
    expect(samePointEnd(fy, previousPeriod(fy), '2026-12-23')).toBe('2025-12-23');
  });
  it('compares whole with whole once the period is over, and uses all of a shorter month', () => {
    expect(samePointEnd(dec, previousPeriod(dec), '2027-01-02')).toBeNull();
    expect(samePointEnd(dec, previousPeriod(dec), '2026-12-31')).toBeNull();
    const mar: typeof dec = { kind: 'month', key: '2027-03' };
    expect(samePointEnd(mar, previousPeriod(mar), '2027-03-30')).toBeNull();
  });
  it('summarize stops at that date, and the sentence says so', () => {
    const rows = [rec({ date: '2026-11-05', value: 100 }), rec({ date: '2026-11-28', value: 900 }), rec({ date: '2026-12-04', value: 150 })];
    const cur = summarize(rows, dec); const prev = summarize(rows, previousPeriod(dec), '2026-11-23');
    expect(prev.value).toBe(100);
    expect(summarize(rows, previousPeriod(dec)).value).toBe(1000);
    expect(insightsOf(cur, prev, null, dec, true)[0]).toContain('เพิ่มขึ้น 50% เมื่อเทียบเดือนก่อนในจำนวนวันเท่ากัน');
  });
});

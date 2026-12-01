import { describe, it, expect } from 'vitest';
import type { DrugReturnRecord } from '../types';
import { REVERSAL_PREFIX } from './returnReasons';
import { computeReturnRates, pctText, MIN_DISPENSED_QTY, MIN_COVERAGE, type DispensedMonth } from './returnRates';

const ret = (o: Partial<DrugReturnRecord>): DrugReturnRecord => ({ id: 'r' + Math.random(), medId: 'm1', medName: 'PARACETAMOL', medCode: 'M1', unit: 'เม็ด', category: 'pain', hn: '123456', qty: 10, unitPrice: 1, value: 10, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-10-10', ts: 1, by: 'x', ...o });
/** one drug's dispensing in one month → a month summary */
const use = (o: { medId?: string; medName?: string; unit?: string; category?: string; qty?: number; value?: number; monthKey?: string; coverage?: number } = {}): DispensedMonth => ({ month: o.monthKey ?? '2026-10', coverage: o.coverage ?? 1, meds: [{ medId: o.medId ?? 'm1', name: o.medName ?? 'PARACETAMOL', unit: o.unit ?? 'เม็ด', category: o.category ?? 'pain', qty: o.qty ?? 1000, value: o.value ?? 1000 }] });

describe('computeReturnRates', () => {
  it('rate = returned qty ÷ dispensed qty per drug; overall and category rates are by VALUE', () => {
    const r = computeReturnRates(
      [ret({ qty: 100, value: 100 }), ret({ medId: 'm2', medName: 'AMLODIPINE', category: 'cardio', qty: 5, value: 50 })],
      [use({ qty: 1000, value: 1000 }), use({ medId: 'm2', medName: 'AMLODIPINE', category: 'cardio', qty: 500, value: 5000 })],
      ['2026-10'],
    );
    expect(r.overall).toBeCloseTo(150 / 6000, 5);
    expect(r.drugs.map((d) => [d.name, Math.round(d.rate * 1000) / 10])).toEqual([['PARACETAMOL', 10], ['AMLODIPINE', 1]]);
    expect(r.categories.find((c) => c.key === 'pain')?.rate).toBeCloseTo(0.1, 5);
    expect(r.categories.find((c) => c.key === 'cardio')?.rate).toBeCloseTo(0.01, 5);
  });

  it('uses ONLY months with complete dispensing data — returns of other months are left out so the rate is not inflated', () => {
    const r = computeReturnRates(
      [ret({ qty: 50, value: 50, date: '2026-10-10' }), ret({ qty: 400, value: 400, date: '2026-11-10' })], // November has returns but no dispensing summary
      [use({ qty: 1000, value: 1000 })],
      ['2026-10', '2026-11'],
    );
    expect(r.coveredMonths).toEqual(['2026-10']);
    expect(r.periodMonths).toEqual(['2026-10', '2026-11']);
    expect(r.skippedMonths).toEqual(['2026-11']);
    expect(r.returnedValue).toBe(50);
    expect(r.overall).toBeCloseTo(0.05, 5);
  });

  it('a month whose coverage is below the threshold (e.g. the month still running) is skipped, one at the threshold is used', () => {
    const rows = [ret({ qty: 50, value: 50, date: '2026-10-10' })];
    expect(computeReturnRates(rows, [use({ coverage: MIN_COVERAGE - 0.01 })], ['2026-10']).coveredMonths).toEqual([]);
    expect(computeReturnRates(rows, [use({ coverage: MIN_COVERAGE })], ['2026-10']).coveredMonths).toEqual(['2026-10']);
    expect(computeReturnRates(rows, [use({ coverage: 0.3 })], ['2026-10']).overall).toBeNull();
  });

  it('a cancelled return is netted out', () => {
    const orig = ret({ id: 'orig', qty: 200, value: 200 });
    const rev = ret({ id: 'rev', qty: 200, value: 200, reason: REVERSAL_PREFIX + 'ปรับเปลี่ยนการรักษา', note: '#orig' });
    const r = computeReturnRates([orig, rev, ret({ qty: 20, value: 20 })], [use({})], ['2026-10']);
    expect(r.drugs[0]?.returned).toBe(20);
    expect(r.returnedValue).toBe(20);
  });

  it('drugs dispensed in tiny quantities are not ranked (noise), drugs never returned are not listed', () => {
    const r = computeReturnRates(
      [ret({ medId: 'tiny', medName: 'TINY', qty: 1, value: 5 })],
      [use({ medId: 'tiny', medName: 'TINY', qty: MIN_DISPENSED_QTY - 1, value: 10 }), use({ medId: 'never', medName: 'NEVER RETURNED', qty: 5000, value: 5000 })],
      ['2026-10'],
    );
    expect(r.drugs).toEqual([]);
  });

  it('flags a drug whose rate is at least 2× the overall rate AND at least 5%', () => {
    const r = computeReturnRates(
      [ret({ medId: 'hi', medName: 'HIGH', qty: 100, value: 100 }), ret({ medId: 'lo', medName: 'LOW', qty: 10, value: 10 })],
      [use({ medId: 'hi', medName: 'HIGH', qty: 1000, value: 1000 }), use({ medId: 'lo', medName: 'LOW', qty: 5000, value: 5000 })],
      ['2026-10'],
    );
    expect(r.drugs.find((d) => d.name === 'HIGH')?.flagged).toBe(true); // 10% vs overall ~1.8%
    expect(r.drugs.find((d) => d.name === 'LOW')?.flagged).toBe(false);
  });

  it('no dispensing data at all → no rate (never a divide-by-zero)', () => {
    const r = computeReturnRates([ret({})], [], ['2026-10']);
    expect(r.overall).toBeNull(); expect(r.coveredMonths).toEqual([]); expect(r.skippedMonths).toEqual(['2026-10']); expect(r.drugs).toEqual([]);
  });

  it('unknown/retired category ids share one bucket', () => {
    const r = computeReturnRates([ret({ category: 'old-1', value: 30 }), ret({ medId: 'm2', category: 'old-2', value: 20 })], [use({ category: 'old-1' }), use({ medId: 'm2', category: 'old-2' })], ['2026-10']);
    expect(r.categories.filter((c) => c.key === 'other')).toHaveLength(1);
  });

  it('pctText', () => {
    expect(pctText(0.053)).toBe('5.3%'); expect(pctText(0.123)).toBe('12%'); expect(pctText(null)).toBe('–'); expect(pctText(0)).toBe('0.0%');
  });
});

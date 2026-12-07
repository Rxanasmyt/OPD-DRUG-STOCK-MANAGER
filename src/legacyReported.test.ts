// Legacy clamped HOSxP rows: before `reportedQty` existed, a row clamped at 0 stock kept the real dispensed amount only in its note
// ("จ่ายจริง N …"). Txs are append-only, so the apps/scripts recover it on read. These tests pin the recovery rules and keep the
// plain-JS copy used by the daily scripts identical to the TS one.
import { describe, it, expect } from 'vitest';
import { legacyReportedQty, withLegacyReported } from './utils/legacyReported';
// @ts-expect-error — plain .mjs script, no type declarations
import * as mjs from '../scripts/legacy-reported.mjs';

const row = (o: Record<string, unknown>): { type?: string; qty?: number; note?: string; reportedQty?: number } => ({ type: 'reconcile_hosxp', qty: -3, note: 'จ่ายจริง 10 ตามไฟล์ HOSxP', ...o });

describe('legacyReportedQty', () => {
  it('recovers the real amount from a clamped row', () => {
    expect(legacyReportedQty(row({}))).toBe(10);
  });
  it('recovers when clamped all the way to 0', () => {
    expect(legacyReportedQty(row({ qty: 0 }))).toBe(10);
  });
  it('understands thousands separators', () => {
    expect(legacyReportedQty(row({ note: 'จ่ายจริง 1,250 ตามไฟล์ HOSxP' }))).toBe(1250);
  });
  it('keeps an existing reportedQty (including negative reversal values)', () => {
    expect(legacyReportedQty(row({ reportedQty: 7 }))).toBe(7);
    expect(legacyReportedQty(row({ reportedQty: -7 }))).toBe(-7);
  });
  it('ignores rows that were not clamped (note amount <= booked amount)', () => {
    expect(legacyReportedQty(row({ qty: -10 }))).toBeUndefined();
    expect(legacyReportedQty(row({ qty: -12 }))).toBeUndefined();
  });
  it('ignores reversal rows (positive qty) and other tx types', () => {
    expect(legacyReportedQty(row({ qty: 5 }))).toBeUndefined();
    expect(legacyReportedQty(row({ type: 'adjust' }))).toBeUndefined();
  });
  it('ignores notes without the marker', () => {
    expect(legacyReportedQty(row({ note: 'ยกเลิกรอบ HOSxP' }))).toBeUndefined();
    expect(legacyReportedQty(row({ note: undefined }))).toBeUndefined();
  });
});

describe('withLegacyReported', () => {
  it('adds reportedQty without mutating the input', () => {
    const x = row({});
    const y = withLegacyReported(x);
    expect(y.reportedQty).toBe(10);
    expect(x.reportedQty).toBeUndefined();
  });
  it('returns the same object when nothing to recover', () => {
    const x = row({ qty: -10 });
    expect(withLegacyReported(x)).toBe(x);
  });
});

describe('scripts/legacy-reported.mjs parity', () => {
  it('matches the TS version on a fuzz of inputs', () => {
    const types = ['reconcile_hosxp', 'adjust', undefined];
    const qtys = [-20, -10, -3, -1, 0, 4, undefined];
    const notes = ['จ่ายจริง 10 ตามไฟล์', 'จ่ายจริง 1,250', ' จ่ายจริง 3', 'จ่ายจริง x', 'อื่นๆ', '', undefined];
    const reps = [undefined, 0, 5, -5];
    for (const type of types) for (const qty of qtys) for (const note of notes) for (const reportedQty of reps) {
      const x = { type, qty, note, reportedQty };
      expect(mjs.legacyReportedQty(x)).toBe(legacyReportedQty(x));
      expect(mjs.withLegacyReported(x)).toEqual(withLegacyReported(x));
    }
  });
});

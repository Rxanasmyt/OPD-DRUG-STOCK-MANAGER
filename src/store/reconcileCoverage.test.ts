// Which days the HOSxP files cover, and what a new file may still take of them.
import { describe, it, expect } from 'vitest';
import { coveredTooLong, crossingText, hosxpDateStatus, reconcileCoverage, reconcileHoles, splitCovered, summarizeCoveredRange, uncoveredStretches } from './selectors';
import type { Tx } from '../types';

let n = 0;
const row = (from: string, to: string, medId = 'm1', qty = 10): Tx => ({ id: 't' + n++, type: 'reconcile_hosxp', name: medId, medId, qty: -qty, reportedQty: qty, unit: 'เม็ด', by: 'x', ts: Date.parse(to + 'T09:00:00+07:00') + 86400000, coveredFrom: from, coveredTo: to }) as unknown as Tx;
const undo = (t: Tx): Tx => ({ ...t, id: t.id + 'u', qty: -t.qty, reportedQty: -(t.reportedQty ?? 0), reason: 'ย้อนการตัดยอด HOSxP', ts: t.ts + 1 }) as Tx;

describe('reconcileCoverage', () => {
  it('counts the same days, and single days inside the new range, as already taken', () => {
    const got = reconcileCoverage([row('2026-12-28', '2026-12-28', 'm1', 7), row('2026-12-29', '2026-12-29', 'm1', 5), row('2026-12-29', '2026-12-29', 'm2', 3)], '2026-12-25', '2027-01-03');
    expect([...got.byMed]).toEqual([['m1', 12], ['m2', 3]]);
    expect(got.crossing).toEqual([]);
  });
  it('a day out of a longer file cannot be told apart: it is reported, not counted', () => {
    const got = reconcileCoverage([row('2026-12-25', '2027-01-03')], '2026-12-25', '2026-12-25');
    expect(got.byMed.size).toBe(0);
    expect(got.crossing).toEqual([{ from: '2026-12-25', to: '2027-01-03' }]);
    expect(crossingText('2026-12-25', '2026-12-25', got.crossing)).toEqual({ title: 'ไฟล์นี้ตัดยอดไปแล้ว', text: '25 ธ.ค. 2569 ตัดยอดไปแล้วในไฟล์ของ 25 ธ.ค. 2569 – 3 ม.ค. 2570 — ไม่ต้องตัดอีก ถ้าตัดจะหักซ้ำ' });
  });
  it('says which days to pull when only some are taken', () => {
    const { crossing } = reconcileCoverage([row('2026-12-25', '2026-12-29')], '2026-12-28', '2027-01-03');
    expect(splitCovered('2026-12-28', '2027-01-03', crossing)).toEqual({ shared: [{ from: '2026-12-28', to: '2026-12-29' }], free: [{ from: '2026-12-30', to: '2027-01-03' }] });
    expect(crossingText('2026-12-28', '2027-01-03', crossing).text).toContain('ดึงรายงาน HOSxP ใหม่เฉพาะ 30 ธ.ค. 2569 – 3 ม.ค. 2570');
  });
  it('a file taken back covers nothing, and files of other days do not count', () => {
    const t = row('2026-12-25', '2026-12-29');
    expect(reconcileCoverage([undo(t), t, row('2026-12-24', '2026-12-24'), row('2027-01-04', '2027-01-04')], '2026-12-25', '2027-01-03')).toEqual({ byMed: new Map(), crossing: [] });
  });
});

it('a range of more than two months is a slip, not a file', () => {
  expect(coveredTooLong('2026-12-25', '2027-01-03')).toBe(false);
  expect(coveredTooLong('2026-09-01', '2026-12-26')).toBe(true);
});

describe('days in the middle without a file', () => {
  const spans = [{ from: '2026-12-30', to: '2027-01-03' }, { from: '2026-12-24', to: '2026-12-24' }];
  const now = Date.parse('2027-01-04T09:00:00+07:00');
  it('stay known after a newer file is in, with the days off around them', () => {
    expect(uncoveredStretches(spans)).toEqual([{ from: '2026-12-25', to: '2026-12-29' }]);
    expect(reconcileHoles(spans, [], [], now)).toEqual([{ from: '2026-12-25', to: '2026-12-29' }]);
    expect(reconcileHoles(spans, [row('2026-12-25', '2026-12-29')], [], now)).toEqual([]); // another device has just added it
    expect(reconcileHoles(null, [], [], now)).toEqual([]); // not read yet
  });
  it('are not claimed for days off, for days explained by hand, or beyond three weeks', () => {
    expect(uncoveredStretches([{ from: '2026-12-24', to: '2026-12-25' }, { from: '2026-12-28', to: '2026-12-28' }])).toEqual([]);
    expect(reconcileHoles(spans, [], [{ iso: '2026-12-25' }, { iso: '2026-12-28' }, { iso: '2026-12-29' }], now)).toEqual([]);
    expect(reconcileHoles(spans, [], [], Date.parse('2027-01-25T09:00:00+07:00'))).toEqual([]);
  });
  it('a file longer than the ones around it leaves no hole behind it', () => {
    expect(uncoveredStretches([{ from: '2026-12-21', to: '2027-01-03' }, { from: '2026-12-23', to: '2026-12-23' }, { from: '2027-01-04', to: '2027-01-04' }])).toEqual([]);
  });
  it('make the file for them the right one by its own date', () => {
    const file = { from: '2026-12-25', to: '2026-12-29' };
    expect(hosxpDateStatus({ dateRange: file }, file.from, file.to, '2027-01-04', '2027-01-04', [])).toBe('off_schedule');
    expect(hosxpDateStatus({ dateRange: file }, file.from, file.to, '2027-01-04', '2027-01-04', [file])).toBe('verified');
    expect(hosxpDateStatus({ dateRange: { from: '2026-12-25', to: '2026-12-28' } }, file.from, file.to, '2027-01-04', '2027-01-04', [file])).toBe('mismatch');
  });
  it('a file name counts as proof when it names the days that are due, or missing', () => {
    const named = (from: string, to: string) => ({ dateRange: null, nameRange: { from, to } });
    const st = (f: Parameters<typeof hosxpDateStatus>[0], from: string, to: string, holes = [] as { from: string; to: string }[]) => hosxpDateStatus(f, from, to, '2026-12-25', '2026-12-27', holes);
    expect(st(named('2026-12-25', '2026-12-27'), '2026-12-25', '2026-12-27')).toBe('verified');
    expect(st(named('2026-12-25', '2026-12-26'), '2026-12-25', '2026-12-26')).toBe('verified'); // the rest comes in the next file
    expect(st(named('2026-12-25', '2026-12-25'), '2026-12-25', '2026-12-25')).toBe('unreadable'); // one day of three: perhaps only the day it was saved
    expect(st(named('2026-12-25', '2026-12-27'), '2026-12-26', '2026-12-27')).toBe('unreadable'); // the days were changed by hand
    expect(st(named('2026-12-21', '2026-12-21'), '2026-12-21', '2026-12-21')).toBe('unreadable');
    expect(st(named('2026-12-21', '2026-12-21'), '2026-12-21', '2026-12-21', [{ from: '2026-12-21', to: '2026-12-21' }])).toBe('verified');
    expect(st({ dateRange: null }, '2026-12-25', '2026-12-27')).toBe('unreadable');
  });
  it('a report printed before the day was over is not the whole day, whatever its dates say', () => {
    const f = (printedOn: string) => hosxpDateStatus({ dateRange: { from: '2026-12-25', to: '2026-12-25' }, printedOn }, '2026-12-25', '2026-12-25', '2026-12-25', '2026-12-25', []);
    expect(f('2026-12-26T08:10')).toBe('verified');
    expect(f('2026-12-25T16:20')).toBe('verified'); // pulled at closing time
    expect(f('2026-12-25T10:05')).toBe('off_schedule');
    expect(f('2026-12-25')).toBe('off_schedule');
    expect(f('2026-12-24T16:30')).toBe('off_schedule');
  });
  it('a late file is not told that the days after it are still missing', () => {
    const s = summarizeCoveredRange({ fromIso: '2026-12-25', toIso: '2026-12-29', lastCoveredTo: '2027-01-03', yesterdayIso: '2027-01-03' });
    expect(s?.shortOfYesterday).toBeNull();
    expect(s?.daysOffLeft).toBeNull();
  });
});

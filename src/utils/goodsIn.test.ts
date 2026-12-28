import { describe, expect, it } from 'vitest';
import { goodsFigures, goodsLines, receiptsOf, type FullRow } from './goodsIn';
import { COUNTED_IN_REASON } from './countedGoods';
import { editedReason } from './receiptEdit';
import { REVERSAL_PREFIX } from './returnReasons';
import type { ArchiveRow } from './txArchive';
import type { Med } from '../types';

const med = (id: string, over: Partial<Med> = {}) => ({ id, name: 'Drug ' + id, unit: 'เม็ด', price: 2, active: true, parFloor: 100, parSub: 400, category: 'x', ...over }) as Med;
const MEDS = [med('a'), med('b'), med('c', { noSubstock: true })];
const at = (s: string) => Date.parse('2026-12-' + s + '+07:00');
const recv = (id: string, medId: string, qty: number, when: string, o: Partial<ArchiveRow> = {}): ArchiveRow => ({ id, type: 'receive_from_central', name: medId, medId, qty, ts: at(when), to: 'substock', ...o });
const undo = (id: string, medId: string, qty: number, when: string): ArchiveRow => ({ id: id + 'x', type: 'count', name: medId, medId, qty: -qty, ts: at(when), reason: REVERSAL_PREFIX + 'ลงผิด', note: '#' + id });
const cut = (medId: string, qty: number, day: string): ArchiveRow => ({ id: 'h' + medId + day, type: 'reconcile_hosxp', name: medId, medId, qty: -qty, reportedQty: qty, ts: at(day + 'T08:00:00'), coveredFrom: '2026-12-' + day, coveredTo: '2026-12-' + day });
const note = (no: string, lot = 'L1') => 'ใบเบิก ' + no + ' · lot ' + lot + ' exp 1 ม.ค. 71 · 3 กล่อง';
const full = (l: [string, string, string][]) => new Map<string, FullRow>(l.map(([id, n, by]) => [id, { id, note: n, by }]));
const FROM = '2026-12-01', TO = '2026-12-31', TODAY = '2026-12-20';

describe('goods-in register', () => {
  it('puts the lines of one delivery together, whoever else was receiving at the same time, and keeps a cancelled line in sight but out of the sum', () => {
    const rows = [recv('1', 'a', 300, '08T10:00:00'), recv('2', 'b', 100, '08T10:01:30'), recv('3', 'a', 50, '08T10:01:40'), recv('4', 'b', 10, '08T14:00:00'), undo('2', 'b', 100, '09T09:00:00'), recv('0', 'a', 9, '01T00:00:00'), recv('9', 'a', 9, '31T23:59:00')];
    const l = goodsLines(rows, MEDS, FROM, TO, full([['1', note('7001'), 'ก'], ['2', note('7001', 'ไม่ระบุ lot'), 'ก'], ['3', note('7002'), 'ข'], ['4', 'ใบเบิก ไม่ระบุเลขที่ · lot X exp ไม่ทราบวันหมดอายุ', 'ก']]));
    const r = receiptsOf(l);
    expect(r.map((x) => [x.no, x.by, x.lines.map((y) => y.id).join(), x.value, x.standing])).toEqual([[undefined, undefined, '9', 18, 1], ['', 'ก', '4', 20, 1], ['7002', 'ข', '3', 100, 1], ['7001', 'ก', '1,2', 600, 1], [undefined, undefined, '0', 18, 1]]);
    expect(l.find((x) => x.id === '2')).toMatchObject({ cancelled: true }); expect(l.find((x) => x.id === '2')!.lot).toBeUndefined();
    expect(l.find((x) => x.id === '4')).toMatchObject({ lot: 'X' }); expect(l.find((x) => x.id === '4')!.exp).toBeUndefined();
  });

  it('a line put right on a later day stands on the day the goods came, once, with what it was — a later month does not get it', () => {
    const rows = [recv('1', 'a', 1000, '30T10:00:20'), recv('2', 'b', 5, '30T10:00:20'), { ...undo('1', 'a', 1000, '31T09:00:00'), ts: Date.parse('2027-01-04T09:00:00+07:00') }, recv('1e', 'a', 100, '30T10:00:20', { ts: Date.parse('2027-01-04T09:00:01+07:00'), reason: editedReason(at('30T10:00:20')) })];
    const l = goodsLines(rows, MEDS, FROM, TO, full([['1', note('7001'), 'ก'], ['2', note('7001'), 'ก'], ['1e', note('7001') + ' · แก้จาก 1,000 เม็ด', 'ก']]));
    expect(l.map((x) => [x.id, x.qty, x.cancelled, x.was ?? null, x.ts === at('30T10:00:20')]).sort()).toEqual([['1e', 100, false, '1,000 เม็ด', true], ['2', 5, false, null, true]]); expect(receiptsOf(l)).toHaveLength(1);
    expect(goodsLines(rows, MEDS, '2027-01-01', '2027-01-31')).toEqual([]);
    expect(goodsLines(rows.filter((r) => r.id !== '1'), MEDS, FROM, TO).find((x) => x.id === '1e')!.ts).toBe(at('30T10:00:00')); // the old row is not at hand: to the minute
  });

  it('keeps one slip number in one entry, however many people and savings it took', () => {
    const rows = [recv('1', 'a', 300, '08T10:00:00'), recv('2', 'b', 100, '09T11:00:00'), recv('3', 'b', 5, '09T11:00:00'), recv('4', 'a', 5, '09T11:10:00')];
    const none = 'ใบเบิก ไม่ระบุเลขที่ · lot X exp ไม่ทราบวันหมดอายุ';
    const r = receiptsOf(goodsLines(rows, MEDS, FROM, TO, full([['1', note('7001'), 'ก'], ['2', note('7001'), 'ข'], ['3', none, 'ข'], ['4', none, 'ข']])));
    expect(r.map((x) => [x.no, x.by, x.lines.map((y) => y.id).join()])).toEqual([['', 'ข', '4'], ['', 'ข', '3'], ['7001', 'ก, ข', '1,2']]);
  });

  it('counts what came with a receipt whose goods had been counted before, and says so', () => {
    const rows = [recv('1', 'a', 0, '08T10:00:00', { reportedQty: 300, reason: COUNTED_IN_REASON }), recv('2', 'b', 100, '08T10:00:00')];
    const l = goodsLines(rows, MEDS, FROM, TO), f = goodsFigures(rows, MEDS, l, FROM, TO, TODAY);
    expect(l[0]).toMatchObject({ qty: 300, value: 600, counted: true });
    expect(f).toMatchObject({ receipts: 1, lines: 2, drugs: 2, value: 800, countedValue: 600, pct: null, gaps: [] });
  });

  it('names a drug only when more was dispensed than both places hold at Max, receipts and returns added', () => {
    const f = (rows: ArchiveRow[]) => { const x = goodsFigures(rows, MEDS, goodsLines(rows, MEDS, FROM, TO), FROM, TO, TODAY); return [x.pct, x.gaps.map((g) => [g.med.id, g.out, g.in, g.missing, g.value])]; };
    expect(f([cut('a', 500, '08')])).toEqual([0, []]); // could all have been there on the first day
    expect(f([cut('a', 560, '08')])).toEqual([0, [['a', 560, 0, 60, 120]]]);
    expect(f([cut('a', 560, '08'), recv('1', 'a', 50, '09T10:00:00')])).toEqual([9, [['a', 560, 50, 10, 20]]]);
    expect(f([cut('a', 560, '08'), recv('1', 'a', 60, '09T10:00:00')])).toEqual([11, []]);
    expect(f([cut('a', 560, '08'), recv('1', 'a', 60, '09T10:00:00'), undo('1', 'a', 60, '09T11:00:00')])).toEqual([0, [['a', 560, 0, 60, 120]]]);
    expect(f([cut('a', 560, '08'), { id: 'r', type: 'return', name: 'a', medId: 'a', qty: 60, ts: at('09T10:00:00') }])).toEqual([0, []]);
    expect(f([cut('c', 130, '08')])).toEqual([0, [['c', 130, 0, 30, 60]]]); // no substock: only the shelf
  });

  it('says nothing about a drug without any Max: how much it can hold is not known', () => {
    const meds = [med('a', { parFloor: 0, parSub: 0 })], rows = [cut('a', 900, '08')];
    expect(goodsFigures(rows, meds, [], FROM, TO, TODAY).gaps).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import type { Advance, Tx } from '../types';
import { countedAfter, isCountedIn } from './countedGoods';
import { expLabel } from './format';
import { cancelledMoveIds, parseReceiveNote, slipNoOf } from './moveUndo';
import { changeLots, editedFrom, editedNote, editedReason, factsOf, lotsOfReceipt, planEdit, receivedTs, replacedIds, WAITING_NOTE } from './receiptEdit';
import { classifyRow } from './cardAudit';
import { REVERSAL_PREFIX, txReasonLabel } from './returnReasons';

const EXP = Date.UTC(2028, 4, 31), T = Date.parse('2026-12-28T09:51:30+07:00');
const NOTE = 'ใบเบิก 7099001 · lot L1 exp ' + expLabel(EXP) + ' · 10x100 · ใบคลัง 2 · ใบลงวันที่ 25 ธ.ค. 69';
const tx = (o: Partial<Tx> = {}): Tx => ({ id: 'r1', type: 'receive_from_central', name: 'ยา a', medId: 'a', qty: 1000, unit: 'เม็ด', by: 'ทดสอบ', ts: T, to: 'substock', note: NOTE, ...o } as Tx);
const lot = (id: string, qty: number, o = {}) => ({ id, qty, lotNo: 'L1', exp: EXP, ...o });
const adv = (o: Partial<Advance> = {}): Advance => ({ id: 'r1', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: 1000, settled: 0, open: true, slip: 'OOC-1', lotNo: 'รอใบ OOC-1', txId: 'r1', ts: T, by: 'ทดสอบ', ...o });
const count = (ts: number, o = {}) => ({ id: 'c' + ts, type: 'count', medId: 'a', qty: 0, ts, loc: 'substock', reason: 'นับสต็อก', ...o });

describe('the note of a corrected line', () => {
  it('keeps slip, lot, expiry and source, changes the boxes and the status, and says what it was', () => {
    const n = editedNote(NOTE, { from: '1,000 เม็ด', boxesFrom: '10x100', boxesTo: '1x100', waiting: true, tail: '' });
    expect(n).toBe('ใบเบิก 7099001 · lot L1 exp ' + expLabel(EXP) + ' · 1x100 · ใบคลัง 2 · ใบลงวันที่ 25 ธ.ค. 69 · ' + WAITING_NOTE + ' · แก้จาก 1,000 เม็ด');
    expect(slipNoOf(n)).toBe('7099001'); expect(parseReceiveNote(n)).toEqual(parseReceiveNote(NOTE)); expect(editedFrom(n)).toBe('1,000 เม็ด');
    // and once more: one status, one "before"
    const twice = editedNote(n + ' — ไม่มี substock ขึ้นหน้างานทันที', { from: '100 เม็ด', boxesFrom: '1x100', boxesTo: '2x100', waiting: false, tail: ' — x' });
    expect(twice).toBe('ใบเบิก 7099001 · lot L1 exp ' + expLabel(EXP) + ' · 2x100 · ใบคลัง 2 · ใบลงวันที่ 25 ธ.ค. 69 · แก้จาก 100 เม็ด — x'); expect(editedFrom(twice)).toBe('100 เม็ด');
    expect(editedFrom(NOTE)).toBeNull();
  });
  it('a line without lot, number or boxes', () => {
    const n = editedNote('ใบเบิก ไม่ระบุเลขที่ · lot ไม่ระบุ lot exp ไม่ทราบวันหมดอายุ', { from: '5 ขวด', waiting: false, tail: '' });
    expect(parseReceiveNote(n)).toEqual({ lotLabel: 'ไม่ระบุ lot', expText: 'ไม่ทราบวันหมดอายุ' }); expect(slipNoOf(n)).toBe('');
  });
  it('remembers when the goods came, to the minute, for people too', () => {
    const reason = editedReason(T); expect(receivedTs({ ts: T + 9e8, reason })).toBe(Date.parse('2026-12-28T09:51:00+07:00')); expect(receivedTs({ ts: 5 })).toBe(5); expect(receivedTs({ ts: 5, reason: 'x' })).toBe(5);
    expect(txReasonLabel({ type: 'receive_from_central', reason })).toBe('แก้ไขรายการรับของวันที่ 28 ธ.ค. 69 09:51 น.');
    expect(receivedTs({ ts: 1, reason: 'นับรวมไว้แล้ว — ไม่บวกซ้ำ · ' + reason })).toBe(Date.parse('2026-12-28T09:51:00+07:00')); expect(isCountedIn({ type: 'receive_from_central', reason: 'นับรวมไว้แล้ว — ไม่บวกซ้ำ · ' + reason })).toBe(true);
  });
  it('the row that cancels the old one counts as goods in, not as a stock count, on the card', () => {
    const note = '#r1 · ยกเลิกรับเข้า (แก้จำนวนเป็น 100) 1,000 เม็ด';
    expect(classifyRow({ type: 'count', qty: -1000, note })).toBe('in'); expect(cancelledMoveIds([{ type: 'count', reason: REVERSAL_PREFIX + 'รับเข้า', note }], (r) => !!r?.startsWith(REVERSAL_PREFIX))).toEqual(new Set(['r1']));
    expect(replacedIds([{ id: 'r1' }, { id: 'r1e' }, { id: 'r2' }])).toEqual(new Set(['r1']));
  });
});

describe('the lots', () => {
  it('name and expiry as received, then the same lot whose expiry was filled in later; an unnamed lot is never guessed at', () => {
    const l = [lot('later', 50, { exp: EXP + 9e9 }), lot('a', 10), lot('b', 30), lot('other', 99, { lotNo: 'L2' })];
    expect(lotsOfReceipt(l, NOTE).map((x) => x.id)).toEqual(['b', 'a', 'later']);
    expect(lotsOfReceipt([lot('n', 5, { lotNo: undefined, exp: undefined }), lot('m', 5, { lotNo: undefined })], 'ใบเบิก 1 · lot ไม่ระบุ lot exp ไม่ทราบวันหมดอายุ').map((x) => x.id)).toEqual(['n']);
    expect(lotsOfReceipt(l, 'เก่ามาก')).toEqual([]);
  });
  it('change by the difference, over several lots, never below zero', () => {
    expect(changeLots([lot('a', 800), lot('b', 200)], -900)).toEqual({ set: [['a', 0], ['b', 100]], add: 0 });
    expect(changeLots([lot('a', 800)], -900)).toBeNull(); expect(changeLots([], -1)).toBeNull();
    expect(changeLots([lot('a', 0)], 40)).toEqual({ set: [['a', 40]], add: 0 }); expect(changeLots([], 40)).toEqual({ set: [], add: 40 }); expect(changeLots([lot('a', 3)], 0)).toEqual({ set: [], add: 0 });
  });
});

describe('counted since', () => {
  it('only a count of that place, that stands, after the goods came', () => {
    const q = { medId: 'a', loc: 'substock' as const, ts: T };
    expect(countedAfter([count(T - 1), count(T + 5), count(T + 9)], q)).toBe(T + 9);
    expect(countedAfter([count(T + 5, { loc: 'floor' }), count(T + 6, { loc: undefined }), count(T + 7, { medId: 'b' })], q)).toBeNull(); expect(countedAfter([count(T + 6, { loc: undefined })], { ...q, loc: 'floor' })).toBe(T + 6);
    expect(countedAfter([count(T + 5), count(T + 6, { id: 'u', reason: REVERSAL_PREFIX + 'นับสต็อก', note: '#c' + (T + 5) + ' · ยกเลิก' })], q)).toBeNull();
  });
});

describe('what a correction would do', () => {
  const plan = (o: { tx?: Tx; after?: object[]; adv?: Advance[]; lots?: ReturnType<typeof lot>[]; floor?: number }, to: number, waiting = false, keep = false) => planEdit(factsOf(o.tx ?? tx(), (o.after ?? []) as never, o.adv ?? [], o.lots ?? [lot('a', 1000)], o.floor ?? 0), to, waiting, keep);
  it('the difference, up and down', () => { expect(plan({}, 100)).toMatchObject({ by: -900, stop: null, keep: null, qtyChanged: true }); expect(plan({}, 1200)).toMatchObject({ by: 200, stop: null }); expect(plan({}, 1000)).toMatchObject({ by: 0, qtyChanged: false, statusChanged: false, stop: null }); });
  it('part of it is on the shelf already: down to what has gone, and a count helps beyond that', () => { const o = { lots: [lot('a', 700)] }; expect(plan(o, 300)).toMatchObject({ by: -700, stop: null }); const p = plan(o, 299); expect(p.stop).toContain('แก้ต่ำกว่า 300 ไม่ได้'); expect(p.count).toBe(true); });
  it('counted since: only the record', () => { expect(plan({ after: [count(T + 5)], lots: [] }, 100)).toMatchObject({ by: 0, keep: 'counted', stop: null }); expect(plan({ tx: tx({ qty: 0, reportedQty: 1000, reason: 'นับรวมไว้แล้ว — ไม่บวกซ้ำ' }), lots: [] }, 100)).toMatchObject({ by: 0, keep: 'counted-in', stop: null }); });
  it('corrected by hand on the shelf since: as the person says', () => {
    const o = { tx: tx({ to: 'floor' }), after: [{ id: 'x', type: 'adjust', medId: 'a', qty: -900, ts: T + 5 }], floor: 100 };
    expect(plan(o, 100, false, true)).toMatchObject({ by: 0, keep: 'asked', stop: null }); expect(plan(o, 100, false, false).stop).toContain('หน้างาน'); expect(plan({ floor: 900, tx: tx({ to: 'floor' }) }, 100, false, true)).toMatchObject({ by: -900, keep: null }); // nothing was adjusted: nothing to ask
  });
  it('the status alone moves nothing, however little is left', () => { expect(plan({ lots: [] }, 1000, true)).toMatchObject({ by: 0, statusChanged: true, qtyChanged: false, stop: null, keep: null }); expect(plan({ adv: [adv()], lots: [] }, 1000, false)).toMatchObject({ statusChanged: true, stop: null }); expect(plan({ adv: [adv()] }, 1000, true)).toMatchObject({ statusChanged: false }); });
  it('refused: set against a real slip, cancelled, nothing received', () => { expect(plan({ adv: [adv({ settled: 200 })] }, 100, true).stop).toContain('หักกับใบจริง'); expect(plan({ after: [{ id: 'r1x', type: 'count', medId: 'a', qty: -1000, ts: T + 1, reason: REVERSAL_PREFIX + 'รับเข้า', note: '#r1 · ยกเลิก' }] }, 100).stop).toContain('แก้ไขไปแล้ว'); expect(plan({}, 0).stop).toContain('ยกเลิก'); });
});

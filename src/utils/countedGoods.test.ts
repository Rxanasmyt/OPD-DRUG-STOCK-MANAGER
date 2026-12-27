import { describe, it, expect } from 'vitest';
import { COUNTED_IN_REASON, countedBefore, countedFrom, receivedOf, isCountedIn, type CountRow } from './countedGoods';
import { cardCellOf, totalsOf } from './cardAudit';
import { ledgerOf, stepFigures } from './appResults';
import { receivedPerLine } from './whSlip';
import { REVERSAL_PREFIX } from './returnReasons';
import type { ArchiveRow } from './txArchive';
import type { Med } from '../types';

const T = (s: string) => Date.parse(s + ':00+07:00'), NOW = T('2027-01-05T14:00');
const row = (o: Partial<CountRow>): CountRow => ({ id: 'c1', type: 'count', medId: 'a', qty: 1000, ts: T('2027-01-03T10:00'), loc: 'substock', ...o });
const ask = (rows: CountRow[], o: Partial<Parameters<typeof countedBefore>[1]> = {}) => countedBefore(rows, { medId: 'a', loc: 'substock', qty: 1000, slipDate: '2026-12-28', now: NOW, ...o });

describe('goods that were counted before their receipt was entered', () => {
  it('a slip attached after a later day\'s count is asked about whatever the count found; likely only when it found about as much', () => {
    expect(ask([row({})])).toEqual({ ts: T('2027-01-03T10:00'), found: 1000, likely: true });
    expect(ask([row({ qty: 0 })])).toMatchObject({ found: 0, likely: false });
    expect(ask([row({ qty: -200 })])).toMatchObject({ likely: false });
  });
  it('counted on the very day of the slip: only when the count found it', () => {
    expect(ask([row({ ts: T('2026-12-28T08:00'), qty: 0 })])).toBeNull();
    expect(ask([row({ ts: T('2026-12-28T15:00'), qty: 600 })])).toMatchObject({ likely: true });
  });
  it('nothing to ask: counted before the slip, another place, another drug, a cancelled count, the undo itself', () => {
    expect(ask([row({ ts: T('2026-12-27T23:59') })])).toBeNull();
    expect(ask([row({ loc: 'floor' })])).toBeNull();
    expect(ask([row({ medId: 'b' })])).toBeNull();
    expect(ask([row({}), row({ id: 'u', reason: REVERSAL_PREFIX + 'x', note: '#c1 · ย้อนยอด', qty: -1000 })])).toBeNull();
    expect(ask([row({})], { qty: 0 })).toBeNull();
  });
  it('without a date on it: a week back, only on evidence, and quiet once an ordinary receipt has followed', () => {
    const q = (rows: CountRow[]) => ask(rows, { slipDate: undefined });
    expect(q([row({})])).toMatchObject({ likely: true });
    expect(q([row({ qty: 499 })])).toBeNull();
    expect(q([row({ ts: NOW - 8 * 86400000 })])).toBeNull();
    expect(q([row({}), row({ id: 'r', type: 'receive_from_central', to: 'substock', ts: T('2027-01-04T09:00') })])).toBeNull();
  });
  it('two slips behind one count: what the first explains is not found a second time', () => {
    const first = row({ id: 'r', type: 'receive_from_central', to: 'substock', qty: 0, reportedQty: 800, reason: COUNTED_IN_REASON, ts: T('2027-01-05T09:00') });
    expect(ask([row({}), first], { qty: 200 })).toMatchObject({ found: 200, likely: true });
    expect(ask([row({}), first], { qty: 900, slipDate: undefined })).toBeNull();
    expect(ask([row({}), first], { qty: 900 })).toMatchObject({ found: 200, likely: false }); // still to be asked: the count is newer than the slip
  });
  it('a misread slip date in the future asks nothing and breaks nothing', () => { expect(countedFrom('2099-01-01', NOW)).toBe(NOW); expect(ask([row({})], { slipDate: '2099-01-01' })).toBeNull(); });
});

describe('what reads such a receipt', () => {
  const r = { id: 'r', type: 'receive_from_central', name: 'A', medId: 'a', to: 'substock', qty: 0, reportedQty: 800, reason: COUNTED_IN_REASON, ts: T('2027-01-05T09:00') } as ArchiveRow;
  it('knows how much came', () => { expect(isCountedIn(r)).toBe(true); expect(receivedOf(r)).toBe(800); expect(receivedOf({ qty: 5 })).toBe(5); });
  it('stock card: under รับ with 0, so the card still adds up', () => {
    expect(cardCellOf({ type: r.type, qty: 0, note: 'x' })).toEqual({ col: 'in', amount: 0 });
    expect(totalsOf([{ type: r.type, qty: 0, note: 'x' }])).toEqual({ received: 0, dispensed: 0, expired: 0, counted: 0, net: 0 });
  });
  it('attached again: every line reads as received', () => {
    const line = { medId: 'a', lot: 'L1', exp: '2028-05-25', qty: 800 };
    expect(receivedPerLine([line], [{ medId: 'a', qty: 0, reportedQty: 800, note: 'ใบเบิก 1 · lot L1 exp 25 พ.ค. 71 · ใบคลัง' }], []).got).toEqual([800]);
  });
  it('results: its value counts as received, and is no longer counted as found without a receipt', () => {
    const med = { id: 'a', name: 'A', active: true, price: 2, parSub: 100, parFloor: 10 } as unknown as Med;
    const count = (id: string, ts: string, qty: number) => ({ id, type: 'count', name: 'A', medId: 'a', loc: 'substock', qty, ts: T(ts) }) as ArchiveRow;
    const rows = [count('c0', '2027-01-02T09:00', 50), count('c1', '2027-01-03T10:00', 1000)];
    const f = (x: ArchiveRow[]) => { const s = stepFigures(ledgerOf(x, [med]), '2027-01-01', '2027-01-31', '2027-02-05'); return [s.receipts, s.receivedValue, s.subFoundValue]; };
    expect(f(rows)).toEqual([0, 0, 2000]);
    expect(f([...rows, r])).toEqual([1, 1600, 400]);
  });
});

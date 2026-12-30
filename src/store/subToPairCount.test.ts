import { describe, it, expect } from 'vitest';
import { countBatch, subToPairCount } from './selectors';
import type { Med, MedId, Tx } from '../types';

const NOW = Date.parse('2026-12-24T10:00:00+07:00'), H = 3600000;
const med = (id: string, o: Partial<Med> = {}) => ({ id, code: id, name: id, unit: 'เม็ด', active: true, parFloor: 400, parSub: 1000, floor: 0, price: 1, ...o } as unknown as Med);
const cnt = (medId: string, qty: number, o: Partial<Tx> = {}) => ({ id: 'c' + medId, type: 'count', name: medId, medId, qty, unit: 'เม็ด', by: 'x', ts: NOW, loc: 'floor', ...o } as unknown as Tx);
const sub = (n: number) => (_: MedId) => n;
const none = new Set<string>();

describe('subToPairCount — the shelf had more than the app, so the substock probably has less', () => {
  it('lists the drug with what was probably taken, never more than substock shows', () => {
    expect(subToPairCount([med('a', { shortQty14: 168, shortLastTs: NOW - H })], [cnt('a', 300)], none, sub(900))).toMatchObject([{ over: 300, taken: 468 }]);
    expect(subToPairCount([med('a')], [cnt('a', 300)], none, sub(100))[0]!.taken).toBe(100);
  });
  it('leaves out what needs no second count', () => {
    const q = (m: Med, t: Tx, s = 900, c = none) => subToPairCount([m], [t], c, sub(s)).length;
    expect(q(med('a'), cnt('a', 79))).toBe(0); // under a fifth of Max
    expect(q(med('a'), cnt('a', -300))).toBe(0);
    expect(q(med('a', { noSubstock: true }), cnt('a', 300))).toBe(0);
    expect(q(med('a', { lastSubCountTs: NOW + H }), cnt('a', 300))).toBe(0); // counted after
    expect(q(med('a', { lastSubCountTs: NOW - H / 2 }), cnt('a', 300))).toBe(0); // same round, substock first
    expect(q(med('a', { lastSubCountTs: NOW - 5 * H }), cnt('a', 300))).toBe(1);
    expect(q(med('a'), cnt('a', 300), 900, new Set(['ca']))).toBe(0); // cancelled
  });
  it('asks for a substock the app has at 0 as well: the shelf got goods nobody received, and the rest of them lies there', () => {
    expect(subToPairCount([med('a')], [cnt('a', 300)], none, sub(0))).toMatchObject([{ over: 300, taken: 0 }]);
    expect(subToPairCount([med('a', { lastSubCountTs: NOW + H })], [cnt('a', 300)], none, sub(0))).toEqual([]); // counted: there really is none
    expect(subToPairCount([med('a')], [cnt('a', 79)], none, sub(0))).toEqual([]);
  });
  it('a count made right after the deduction already knows how much the shelf was short that day', () => {
    const cut = (o: Partial<Tx> = {}) => ({ id: 'h1', type: 'reconcile_hosxp', name: 'a', medId: 'a', qty: -10, reportedQty: 45, unit: 'เม็ด', by: 'x', ts: NOW - H, coveredFrom: '2026-12-23', coveredTo: '2026-12-23', ...o } as unknown as Tx);
    const taken = (m: Med, ...t: Tx[]) => subToPairCount([m], [cnt('a', 300), ...t], none, sub(900))[0]!.taken;
    expect(taken(med('a'), cut())).toBe(335);
    expect(taken(med('a', { shortQty14: 168, shortLastTs: NOW - 24 * H }), cut())).toBe(503); // the night's figure and this morning's file
    expect(taken(med('a', { shortQty14: 168, shortLastTs: NOW - H }), cut())).toBe(468); // the night's figure already holds it
    expect(taken(med('a'), cut(), cnt('a', 0, { id: 'c0', ts: NOW - H / 2 }))).toBe(300); // the shelf was counted in between: the shortage is settled
    expect(taken(med('a'), cut({ ts: NOW + H }))).toBe(300); // deducted after the count
    expect(taken(med('a'), cut(), cut({ id: 'h1x', qty: 10, reportedQty: -45 } as Partial<Tx>))).toBe(300); // undone
  });
  it('a shelf counted as the app had it still sends you to the substock when HOSxP dispensed more than the app had there', () => {
    const cut = { id: 'h1', type: 'reconcile_hosxp', name: 'a', medId: 'a', qty: -10, reportedQty: 210, unit: 'เม็ด', by: 'x', ts: NOW - H, coveredFrom: '2026-12-23', coveredTo: '2026-12-23' } as unknown as Tx;
    const note = 'นับตรงกับระบบ ไม่มีส่วนต่าง · ยอดที่นับ 0 เม็ด';
    expect(subToPairCount([med('a')], [cnt('a', 0, { note }), cut], none, sub(900))).toMatchObject([{ over: 0, taken: 200 }]);
    expect(subToPairCount([med('a')], [cnt('a', -50, { note }), cut], none, sub(900))[0]!.taken).toBe(150);
    expect(subToPairCount([med('a')], [cnt('a', 0, { note })], none, sub(900))).toEqual([]); // nothing was short
    expect(subToPairCount([med('a')], [cnt('a', 0, { note }), cut], none, sub(0))).toEqual([]); // the app has none there either
    expect(subToPairCount([med('a')], [cnt('a', 0, { note: 'ยกเลิก' }), cut], none, sub(900))).toEqual([]); // not a count anybody made
    expect(subToPairCount([med('a', { lastSubCountTs: NOW + H })], [cnt('a', 0, { note }), cut], none, sub(900))).toEqual([]);
  });
  it('only the latest shelf count decides', () => {
    expect(subToPairCount([med('a')], [cnt('a', 300), cnt('a', 0, { id: 'c2', ts: NOW + H })], none, sub(900))).toHaveLength(0);
  });
});

describe('countBatch — one walk along the shelves', () => {
  it('takes the worst ones, puts them in walking order and drops ids the app no longer has', () => {
    const meds = [med('a', { bin: 'C2' }), med('b', { bin: 'A10' }), med('c', { bin: 'A2' }), med('d', { bin: 'A1' })];
    expect(countBatch(meds, ['a', 'gone', 'b', 'c', 'd'], 4)).toEqual(['c', 'b', 'a']);
    expect(countBatch(meds, [])).toEqual([]);
  });
});

import { describe, it, expect } from 'vitest';
import { refillCheck, refillRecordedPct } from './refillCheck';
import { COUNTED_AFTER_REASON } from '../store/selectors';
import { REVERSAL_PREFIX } from './returnReasons';
import type { Med, Tx } from '../types';

let n = 0;
const med = (id: string, o = {}) => ({ id, name: id, unit: 'เม็ด', active: true, price: 1, floor: 0, parSub: 100, parFloor: 100, used30: 0, ...o }) as unknown as Med;
const tx = (type: string, medId: string, qty: number, o = {}) => ({ id: 't' + ++n, type, medId, name: medId, qty, unit: 'เม็ด', by: 'x', ts: 1000 + n, ...o }) as unknown as Tx;
const cut = (id: string, deducted: number, reported = deducted, o = {}) => tx('reconcile_hosxp', id, -deducted, { reportedQty: reported, coveredFrom: '2026-12-01', coveredTo: '2026-12-01', ...o });
const fill = (id: string, q: number, o = {}) => tx('transfer_to_floor', id, q, o);
const count = (id: string, delta: number, o = {}) => tx('count', id, delta, { loc: 'floor', ...o });
const one = (txs: Tx[], m = med('a')) => refillCheck([m], txs)[0];

describe('refillCheck', () => {
  it('dispensed beyond the shelf, or a count above the app, means a refill was not recorded', () => {
    expect(one([cut('a', 20, 100)])).toMatchObject({ dispensed: 100, refilled: 0, unrecorded: 80, verdict: 'missing' });
    expect(one([cut('a', 50), count('a', 200)])).toMatchObject({ unrecorded: 200, verdict: 'missing' });
  });
  it('living off the shelf, a full box, and agreement are not mistakes', () => {
    expect(one([cut('a', 100)])!.verdict).toBe('shelf');
    expect(one([cut('a', 100), fill('a', 500)])!.verdict).toBe('stock');
    expect(one([cut('a', 100), fill('a', 100), count('a', 5)])!.verdict).toBe('match'); // 5 of 100 is counting noise
  });
  it('a count below the app is reported as less', () => {
    expect(one([cut('a', 100), fill('a', 200), count('a', -100)])).toMatchObject({ unrecorded: -100, verdict: 'less' });
  });
  it('a count made after the file’s days cancels the skipped deduction', () => {
    expect(one([count('a', -30), cut('a', 0, 30, { reason: COUNTED_AFTER_REASON })])).toMatchObject({ dispensed: 30, unrecorded: 0, verdict: 'shelf' });
  });
  it('an undone file, a cancelled refill and a cancelled count do not count; a substock count is ignored', () => {
    const undone = [cut('a', 40, 90), tx('reconcile_hosxp', 'a', 40, { reportedQty: -90, coveredFrom: '2026-12-01', coveredTo: '2026-12-01' })];
    const f = fill('a', 300, { id: 'F1' }), c = count('a', 70, { id: 'C1' });
    const back = (id: string, q: number, loc = 'floor') => count('a', q, { loc, reason: REVERSAL_PREFIX + ' x', note: '#' + id + ' x' });
    const r = one([...undone, f, back('F1', -300), c, back('C1', -70), count('a', 999, { loc: 'substock' }), cut('a', 10, 10, { coveredFrom: '2026-12-02', coveredTo: '2026-12-02' })]);
    expect(r).toMatchObject({ dispensed: 10, refilled: 0, unrecorded: 0 });
  });
  it('leaves out drugs with no substock, switched off, or with nothing happening', () => {
    expect(refillCheck([med('a', { noSubstock: true }), med('b', { active: false }), med('c')], [cut('a', 5), cut('b', 5)])).toEqual([]);
  });
  it('recorded share is by value, and null when nothing went up', () => {
    const rows = refillCheck([med('a', { price: 3 }), med('b')], [fill('a', 100), cut('a', 100), cut('b', 0, 100)]);
    expect(refillRecordedPct(rows)).toBe(75);
    expect(refillRecordedPct(refillCheck([med('a')], [cut('a', 5)]))).toBeNull();
  });
});

// "ย้อนการตัดยอด HOSxP" deletes nothing: it adds a row. Deduct → undo → attach again must therefore give every report the very figures of deducting once.
// (Before 3.440.0 the undone rows came back as soon as the right file was in: lines, value and shortages of that day counted twice.)
import { describe, it, expect } from 'vitest';
import { COUNTED_AFTER_REASON, discrepancyRows, liveReconcileRows, shelfShortages } from './store/selectors';
import { REVERSAL_PREFIX, cancelledReturnRows } from './utils/returnReasons';
import { undoneCuts } from './utils/undoneCuts';
import { cabinetFigures, ledgerOf, stepFigures } from './utils/appResults';
import { refillCheck } from './utils/refillCheck';
import { dispensedReport } from './utils/dispensedReport';
import type { Med, Tx } from './types';

const at = (iso: string, h = 9) => Date.parse(iso + 'T' + String(h).padStart(2, '0') + ':00:00+07:00');
const med = (id: string, price: number) => ({ id, name: 'ยา ' + id, unit: 'เม็ด', price, active: true, parFloor: 100, parSub: 100, floor: 0, bin: 'A' + price }) as unknown as Med;
const meds = [med('m1', 1), med('m2', 2), med('m3', 5)];
const D = '2026-12-16', ON = '2026-12-17';
/** One attached file: what HOSxP said and what the shelf held. */
const file = (n: number, h: number, lines: [string, number, number][], more: Partial<Tx> = {}): Tx[] => lines.map(([id, said, had]) => ({
  id: 'h' + id + 'n' + n, type: 'reconcile_hosxp', medId: id, name: 'ยา ' + id, unit: 'เม็ด', qty: -Math.min(said, had), ...(had < said ? { reportedQty: said } : {}),
  reason: 'นำเข้าจากไฟล์ HOSxP', note: '', loc: 'floor', by: 'ก', ts: at(ON, h), coveredFrom: D, coveredTo: D, ...more }) as unknown as Tx);
const undo = (rows: readonly Tx[], h: number, linked = true): Tx[] => rows.map((t, i) => ({ ...t, id: linked ? t.id + 'u' : 'zz' + h + i + 'u', qty: -t.qty, reportedQty: -(t.reportedQty ?? -t.qty), ts: at(ON, h), reason: 'ย้อนการตัดยอด HOSxP' }));
const right: [string, number, number][] = [['m1', 30, 20], ['m2', 8, 8], ['m3', 6, 0]];
const once = file(0, 12, right);
const figures = (txs: readonly Tx[]) => {
  const l = ledgerOf(txs as never, meds);
  const { entries: _, ...step } = stepFigures(l, '2026-12-01', '2026-12-31', '2026-12-20');
  return { step, cabinets: cabinetFigures(l, meds, '2026-12-01', '2026-12-31'), refill: refillCheck(meds, txs), short: [...shelfShortages(meds, txs)], use: dispensedReport(txs as never, meds, '2026-12-01', '2026-12-31', '2026-12-20') };
};

describe('deduct, undo, attach again', () => {
  for (const [what, first] of [['the same file', right], ['a file with other amounts', [['m1', 11, 11], ['m3', 40, 3]] as [string, number, number][]]] as const) {
    for (const linked of [true, false]) {
      it('gives every report the figures of deducting once — first ' + what + (linked ? '' : ', undo rows without a link'), () => {
        const a = file(0, 9, first), txs = [...a, ...undo(a, 10, linked), ...once.map((t) => ({ ...t, id: t.id.slice(0, -1) + '2' }))];
        expect(figures(txs)).toEqual(figures(once));
      });
    }
  }
  it('twice over, too', () => {
    const a = file(0, 7, right), b = file(2, 9, right);
    const txs = [...a, ...undo(a, 8), ...b, ...undo(b, 10), ...once.map((t) => ({ ...t, id: t.id.slice(0, -1) + '4' }))];
    expect(figures(txs)).toEqual(figures(once));
  });
  it('undone and left at that: nothing was dispensed that day', () => {
    const a = file(0, 9, right);
    expect(liveReconcileRows([...a, ...undo(a, 10)])).toEqual([]);
    expect(liveReconcileRows([...a, ...undo(a, 10, false)])).toEqual([]);
  });
  it('an undo that covers part of the lines leaves the others standing', () => {
    const a = file(0, 9, right);
    expect(liveReconcileRows([...a, ...undo(a.slice(0, 1), 10)]).map((t) => t.medId)).toEqual(['m2', 'm3']);
  });
  it('a second file that took only the difference stands on its own', () => {
    const a = file(0, 9, [['m1', 10, 10]]), b = file(1, 11, [['m1', 5, 5]]);
    expect([...undoneCuts([...a, ...b, ...undo(b, 12)])].map((t) => t.id)).toEqual(['hm1n1']);
  });
});

describe('discrepancyRows — "หมวดยาที่มีรายการผิดปกติบ่อย"', () => {
  const row = (id: string, type: string, qty: number, more: Partial<Tx> = {}) => ({ id, type, name: 'ยา m1', medId: 'm1', qty, unit: 'เม็ด', by: 'ก', ts: 1, note: '', ...more }) as unknown as Tx;
  const ids = (txs: Tx[]) => discrepancyRows(txs).map((t) => t.id);
  it('leaves out an ordinary deduction, one a count had already covered, and a count that matched', () => {
    expect(ids([...file(0, 9, [['m1', 5, 5], ['m2', 9, 4]]), row('c0', 'count', 0), row('c1', 'count', -3), row('d', 'damaged', -1), row('k', 'reconcile_hosxp', 0, { reportedQty: 8, reason: COUNTED_AFTER_REASON })])).toEqual(['hm2n0', 'c1', 'd']);
  });
  it('leaves out whatever was cancelled, with the row that cancels it', () => {
    const short = file(0, 9, [['m2', 9, 4]]);
    expect(ids([row('c1', 'count', -3), row('c1x', 'count', 3, { reason: REVERSAL_PREFIX + 'นับสต็อก', note: '#c1 · ย้อน' }), row('r1', 'return', 6), row('r1x', 'return', -6, { reason: REVERSAL_PREFIX + 'แพ้ยา', note: '#r1 · ยกเลิก' }), ...short, ...undo(short, 10)])).toEqual([]);
  });
});

describe('cancelledReturnRows', () => {
  const ret = (id: string, qty: number, ts: number, more: Partial<Tx> = {}) => ({ id, type: 'return', name: 'ยา m1', medId: 'm1', qty, unit: 'เม็ด', by: 'ก', ts, reason: 'แพ้ยา', note: '', loc: 'floor', ...more }) as unknown as Tx;
  const back = (id: string, of: string, qty: number, ts: number, more: Partial<Tx> = {}) => ret(id, qty, ts, { reason: REVERSAL_PREFIX + 'แพ้ยา', note: '#' + of + ' · หักยอดหน้างานจริง', ...more });
  const ids = (rows: Tx[]) => [...cancelledReturnRows(rows)].sort();
  it('by the id the cancelling row names', () => expect(ids([ret('a', 10, 1), ret('b', 10, 2), back('ax', 'a', -10, 3)])).toEqual(['a']));
  it('older rows, where that id is the one of the returns log: same drug, reason and amount, the newest before it', () => {
    expect(ids([ret('a', 10, 1), ret('b', 10, 2), ret('c', 20, 3), ret('d', 10, 4, { medId: 'm2' }), ret('e', 10, 5, { reason: 'อื่น' }), back('z', 'log1', -10, 6), ret('f', 10, 7)])).toEqual(['b']);
  });
  it('and when less than that was left on the shelf to take back', () => expect(ids([ret('a', 10, 1), back('z', 'log1', -4, 2)])).toEqual(['a']));
  it('two cancellations never take the same return', () => expect(ids([ret('a', 10, 1), ret('b', 10, 2), back('y', 'l1', -10, 3), back('z', 'l2', -10, 4)])).toEqual(['a', 'b']));
  it('the results page leaves such a return out', () => {
    const f = (rows: Tx[]) => { const x = stepFigures(ledgerOf([...once, ...rows] as never, meds), '2026-12-01', '2026-12-31', '2026-12-20'); return [x.returns, x.returnedValue]; };
    const t = at('2026-12-18');
    expect(f([ret('a', 10, t), ret('b', 30, t + 1), back('z', 'log1', -10, t + 2)])).toEqual([1, 30]);
  });
});

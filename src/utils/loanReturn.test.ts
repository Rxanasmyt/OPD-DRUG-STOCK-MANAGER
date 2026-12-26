// Borrowed goods handed back are written as a count-type row; nothing may read that row as somebody having counted the drug.
import { describe, it, expect } from 'vitest';
import { RETURN_LOAN_REASON, isLoanReturn, isReversalReason, txReasonLabel } from './returnReasons';
import { cancelledMoveIds } from './moveUndo';
import { substockOutflow } from './substockOutflow';
import { cardCellOf } from './cardAudit';
import { labelFor } from '../components/PaperLedger';

const row = { id: 'r1', type: 'count', medId: 'm', loc: 'substock', qty: -500, reason: RETURN_LOAN_REASON, note: 'คืนของที่ยืม · OOC-20990101-001' };
describe('a returned loan is not a count', () => {
  it('carries the marker every count reader already skips, and cancels no other row', () => {
    expect(isReversalReason(row.reason)).toBe(true);
    expect([...cancelledMoveIds([row], isReversalReason)]).toEqual([]);
  });
  it('is no loss in the outflow behind par substock', () => {
    const D = 86400000, t0 = Date.parse('2027-01-05T03:00:00Z'), c = (id: string, d: number, qty: number) => ({ id, type: 'count', medId: 'm', loc: 'substock', qty, ts: t0 + d * D, reason: 'นับสต็อก' });
    const counted = [c('a', 0, 0), c('b', 21, -20), c('c', 45, -10)];
    const now = t0 + 46 * D;
    expect(substockOutflow([...counted, { ...row, ts: t0 + 10 * D }], now)).toEqual(substockOutflow(counted, now));
    expect(substockOutflow(counted, now).has('m')).toBe(true);
  });
  it('reads as goods handed back on the stock card, in the จ่าย column', () => {
    expect(isLoanReturn(row)).toBe(true);
    expect(labelFor(row.type, true, row.note)).toBe('คืนของที่ยืม');
    expect(cardCellOf(row)).toEqual({ col: 'out', amount: 500 });
    expect(txReasonLabel(row)).toBe('คืนของที่ยืม (ยังไม่ผ่านตรวจรับ)');
    expect(cardCellOf({ ...row, note: 'นับได้ 100' }).col).toBe('adj');
  });
});

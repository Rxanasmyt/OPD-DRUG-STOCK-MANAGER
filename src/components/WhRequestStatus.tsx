import { iconText } from './Glyph';
import { nf, DAY } from '../utils/format';
import { SENT_UNKNOWN } from '../utils/requisitionRounds';
import { whOutstanding, isDeliveryOverdue, whSince, type WhRequestLine } from '../store/selectors';

/** "ขอ 500 · รับแล้ว 300 · ค้างส่ง 200" — one drug's line on the latest printed requisition against what has actually been received since.
 * Green when received in full, amber while the delivery is still within its normal window, red once it is overdue (time to chase the warehouse). */
export function WhRequestStatus({ req, unit, now = Date.now(), leadDays }: { req: WhRequestLine | undefined; unit: string; now?: number; leadDays?: number }) {
  if (!req) return null;
  const out = whOutstanding(req);
  const overdue = isDeliveryOverdue(req, now, leadDays);
  const days = Math.max(0, Math.floor((now - whSince(req)) / DAY));
  const color = out === 0 ? 'var(--green)' : overdue ? 'var(--red)' : 'var(--amber-ink)';
  const bg = out === 0 ? 'var(--green-tint)' : overdue ? 'var(--red-bg)' : 'var(--amber-bg)';
  return (
    <span data-testid="wh-request-status" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0 6px', alignItems: 'center', fontSize: 11, fontWeight: 700, color, background: bg, borderRadius: 20, padding: '2px 9px' }}>
      <span>{iconText('📋 ขอ ')}{nf(req.qty)}</span>
      <span>· รับแล้ว {nf(req.received)}</span>
      {out > 0 ? <span>· ค้างส่ง {nf(out)} {unit}{req.sentOn === SENT_UNKNOWN ? ' (ไม่ทราบวันส่งใบ)' : overdue ? ' (เกินกำหนด ' + days + ' วัน)' : ' (ขอไป ' + days + ' วัน)'}</span> : <span>· ครบ ✓</span>}
    </span>
  );
}

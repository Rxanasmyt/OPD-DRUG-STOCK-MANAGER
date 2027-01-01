// Goods that were counted before their receipt was entered. A count sets the balance to what lies on the shelf, so whatever had been delivered by then is in it:
// entering the receipt afterwards the usual way puts those goods in a second time. Such a receipt is kept like a HOSxP deduction that a later count had already
// taken in (COUNTED_AFTER_REASON): `qty` 0, the balance stays, and `reportedQty` says how much came, so that the slip, the requisition and the figures know.
import { cancelledMoveIds } from './moveUndo';
import { isReversalReason } from './returnReasons';
import { DAY, isoDate } from './format';

export const COUNTED_IN_REASON = 'นับรวมไว้แล้ว — ไม่บวกซ้ำ';
/** The lot that takes what a count found beyond the lots the app knows. */
export const COUNT_LOT = 'ปรับยอด (นับสต็อก)';
/** Without a slip date, how far back a count is still taken to be about these goods. In eight weeks of real receipts this asks 12 times in 224. */
const LOOK_BACK_DAYS = 7;

/** A row of the history, as it is stored or as it is packed. */
export interface CountRow { id: string; type: string; qty: number; ts: number; medId?: string | undefined; reason?: string | undefined; note?: string | undefined; loc?: string | undefined; to?: string | undefined; reportedQty?: number | undefined }
export const undoneIn = (rows: readonly CountRow[]): Set<string> => cancelledMoveIds([...rows] as { type: string; reason?: string; note?: string }[], isReversalReason);
export const isCountedIn = (t: { type?: string | undefined; reason?: string | undefined }): boolean => t.type === 'receive_from_central' && !!t.reason?.startsWith(COUNTED_IN_REASON);
/** What came with a receipt, whether or not it changed the balance. */
export const receivedOf = (t: { qty: number; reportedQty?: number | undefined }): number => t.reportedQty ?? t.qty;

/** `found`: what the counts added to the balance, less what receipts already entered as "counted in" explain. `likely`: about the size of this delivery. */
export interface CountedBefore { ts: number; found: number; likely: boolean }

const dayStart = (iso: string) => Date.parse(iso + 'T00:00:00+07:00');
/** From when on a count may have had these goods in it. */
export const countedFrom = (slipDate: string | undefined, now: number): number => (slipDate ? Math.min(dayStart(slipDate), now) : now - LOOK_BACK_DAYS * DAY);

/** Was this place counted when the goods may already have been lying there? With the slip's own date, any count on a later day has to be asked about — whatever it
 * found, it is what the balance rests on now. On the day of the slip, or without a date, only when the count found about as much as is being received, and without a
 * date only until an ordinary receipt of the drug has followed. Null: nothing to ask. */
export function countedBefore(rows: readonly CountRow[], q: { medId: string; loc: 'floor' | 'substock'; qty: number; slipDate?: string | undefined; now: number }, cancelled: ReadonlySet<string> = undoneIn(rows)): CountedBefore | null {
  if (!(q.qty > 0)) return null;
  const mine = rows.filter((t) => t.medId === q.medId && t.ts <= q.now && !cancelled.has(t.id) && !isReversalReason(t.reason));
  let since = countedFrom(q.slipDate, q.now);
  if (!q.slipDate) for (const t of mine) if (t.type === 'receive_from_central' && !isCountedIn(t) && t.ts >= since) since = t.ts + 1;
  const counts = mine.filter((t) => t.type === 'count' && (t.loc === 'substock' ? 'substock' : 'floor') === q.loc && t.ts >= since);
  if (!counts.length) return null;
  const ts = Math.max(...counts.map((t) => t.ts));
  const found = counts.reduce((n, t) => n + t.qty, 0) - mine.reduce((n, t) => n + (isCountedIn(t) && t.ts >= since ? receivedOf(t) : 0), 0);
  const likely = found >= q.qty / 2;
  return likely || (!!q.slipDate && isoDate(ts) > q.slipDate) ? { ts, found, likely } : null;
}

/** Was the place counted after these goods had come? Then its balance rests on that count, not on what the receipt said: taking a receipt back, or putting its quantity
 * right, must leave the balance alone. When it was counted last; null when it was not. */
export function countedAfter(rows: readonly CountRow[], q: { medId: string; loc: 'floor' | 'substock'; ts: number }, cancelled: ReadonlySet<string> = undoneIn(rows)): number | null {
  const at = rows.flatMap((t) => (t.type === 'count' && t.medId === q.medId && t.ts > q.ts && (t.loc === 'substock' ? 'substock' : 'floor') === q.loc && !isReversalReason(t.reason) && !cancelled.has(t.id) ? [t.ts] : []));
  return at.length ? Math.max(...at) : null;
}

/** Ends the note of a cancelled refill or return whose place had been counted since: the balance stayed at what was counted. */
export const KEPT_COUNT = ' · นับใหม่หลังจากนั้นแล้ว ยอดคงตามที่นับ';
/** Did this row cancel something without changing the balance, because a count had put it right already? (A cancelled receipt and a cancelled deduction say it in their own words.) */
export const keptCount = (t: { note?: string | undefined; qty: number }): boolean => t.qty === 0 && /นับใหม่หลัง|นับสต็อกหลังรับแล้ว/.test(t.note ?? '');

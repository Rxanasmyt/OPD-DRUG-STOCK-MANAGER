// What a count on an electronic sheet found: the history row behind "นับแล้ว". A count that was cancelled is not one.
import type { Tx } from '../types';
import { cancelledMoveIds } from './moveUndo';
import { isReversalReason } from './returnReasons';
import { countedFromNote } from './countNote';
import { countLotsOf } from './countLots';

const key = (sub: boolean, id: string) => (sub ? 's:' : 'f:') + id;
/** The latest standing count of each drug in each place, among the rows at hand. */
export function standingCounts(rows: readonly Tx[]): (id: string, place: 'floor' | 'sub', at: number | undefined) => Tx | undefined {
  const gone = cancelledMoveIds([...rows], isReversalReason), last = new Map<string, Tx>();
  for (const t of rows) {
    if (t.type !== 'count' || !t.medId || isReversalReason(t.reason) || gone.has(t.id)) continue;
    const k = key(t.loc === 'substock', t.medId), was = last.get(k);
    if (!was || t.ts > was.ts) last.set(k, t);
  }
  // Only the very count the drug's own stamp speaks of: the list at hand may end before it, and an older one would name another number.
  return (id, place, at) => { const t = last.get(key(place === 'sub', id)); return t && at && Math.abs(t.ts - at) < 5000 ? t : undefined; };
}
/** The number that was counted; null for a row from before it was written down. */
export const countedOf = (t: Tx): number | null => countedFromNote(t.note);
/** Whether this person, on this device, can take the count back (AppContext.reverseCount has the last word). */
export const canUndoCount = (t: Tx | undefined, uid: string | null | undefined, me: string, admin: boolean): boolean =>
  !!t && (admin || t.by === me) && Date.now() - t.ts < 24 * 3600000 && !(t.loc === 'substock' && t.qty < 0 && !countLotsOf(uid, t.id));

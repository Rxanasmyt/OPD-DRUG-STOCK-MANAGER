import type { Med, Tx } from '../types';
import { liveReconcileRows, usesSubstock } from '../store/selectors';
import { cancelledMoveIds } from './moveUndo';
import { isReversalReason } from './returnReasons';

/** missing = stock reached the shelf without a refill being recorded · less = counts found less than the app had · shelf = lived off what was already on the
 * shelf · stock = refilled more than was dispensed, the rest is still there · match = the two agree. */
export type RefillVerdict = 'missing' | 'less' | 'shelf' | 'stock' | 'match';
export interface RefillCheckRow { med: Med; dispensed: number; refilled: number; refills: number; /** units that came onto (+) or left (−) the shelf with nothing recorded */ unrecorded: number; verdict: RefillVerdict }

/** "เบิกเข้าชั้น เทียบ จ่ายจริง": refills recorded from substock against what HOSxP dispensed, drug by drug.
 * The two differ for good reasons too (the shelf still had stock; a full box went up yesterday), so a plain difference does not mean somebody forgot. What does
 * is stock the app never saw arrive: HOSxP dispensed more than the shelf had (reported > deducted), or a shelf count found more than the app said. Those add up
 * to `unrecorded`; a count made after the file's days cancels out by itself (its delta is minus what the skipped deduction adds back). */
export function refillCheck(meds: readonly Med[], txs: readonly Tx[]): RefillCheckRow[] {
  const cancelled = cancelledMoveIds([...txs], isReversalReason);
  const dispensed = new Map<string, number>(), refilled = new Map<string, number>(), refills = new Map<string, number>(), gap = new Map<string, number>();
  const add = (m: Map<string, number>, id: string, n: number) => m.set(id, (m.get(id) ?? 0) + n);
  for (const t of liveReconcileRows(txs)) if (t.medId) { const r = t.reportedQty ?? -t.qty; add(dispensed, t.medId, r); add(gap, t.medId, r + t.qty); }
  for (const t of txs) {
    if (!t.medId || cancelled.has(t.id)) continue;
    if (t.type === 'transfer_to_floor') { add(refilled, t.medId, Math.abs(t.qty)); add(refills, t.medId, 1); }
    else if (t.type === 'count' && t.loc !== 'substock' && !isReversalReason(t.reason)) add(gap, t.medId, t.qty);
  }
  const out: RefillCheckRow[] = [];
  for (const med of meds) {
    if (!med.active || !usesSubstock(med)) continue;
    const d = dispensed.get(med.id) ?? 0, r = refilled.get(med.id) ?? 0, u = Math.round(gap.get(med.id) ?? 0);
    if (d <= 0 && r <= 0) continue;
    const big = Math.max(1, Math.max(d, r) * 0.1); // under a tenth is counting noise, not a forgotten refill
    const verdict: RefillVerdict = u >= big ? 'missing' : u <= -big ? 'less' : r < d * 0.75 ? 'shelf' : r > d * 1.25 ? 'stock' : 'match';
    out.push({ med, dispensed: d, refilled: r, refills: refills.get(med.id) ?? 0, unrecorded: u, verdict });
  }
  return out;
}

/** Share (by value) of what reached the shelves that was recorded as a refill; null when nothing did. */
export function refillRecordedPct(rows: readonly RefillCheckRow[]): number | null {
  const val = (f: (r: RefillCheckRow) => number) => rows.reduce((a, r) => a + f(r) * r.med.price, 0);
  const rec = val((r) => r.refilled), lost = val((r) => (r.verdict === 'missing' ? r.unrecorded : 0));
  return rec + lost > 0 ? Math.round((rec / (rec + lost)) * 100) : null;
}

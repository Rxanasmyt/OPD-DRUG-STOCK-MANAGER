// Real-world request: "คำนวณ max substock จากข้อมูลการเบิก + ประวัติการตัดยอดผ่าน HOSxP + การเติมหน้างานในแต่ละวัน". HOSxP is the most complete of the three
// (Oct–Dec 2026: recorded shelf refills came to ~0.8 × what HOSxP dispensed, so averaging the three would shrink every Max), but it does not see what
// leaves the substock another way: narcotics, ward and emergency stock. This measures what really left the substock, from the app's own rows:
// refills to the shelf, plus what a substock count found missing. suggestPar() lets it raise the substock Max, never lower it.
import { cancelledMoveIds } from './moveUndo';
import { isReversalReason } from './returnReasons';

const DAY = 86400000;
/** The team started counting the substock before every requisition here; the counts before it were the app's set-up, not use. */
export const OUTFLOW_SINCE = Date.parse('2026-12-14T00:00:00+07:00');
export const OUTFLOW_LOOKBACK_DAYS = 120;
/** Between the first and the last substock count: three requisition cycles. */
export const OUTFLOW_MIN_DAYS = 40;
export const OUTFLOW_MIN_COUNTS = 3;

export interface OutflowRow { id: string; type: string; medId?: string; loc?: string; qty: number; ts: number; reason?: string; note?: string }

/** medId → units that left the substock per CALENDAR day, and the count it was measured up to. Only drugs counted often and long enough are in the map. */
export function substockOutflow(rows: readonly OutflowRow[], now: number): Map<string, { perDay: number; at: number }> {
  const since = Math.max(OUTFLOW_SINCE, now - OUTFLOW_LOOKBACK_DAYS * DAY);
  const live = rows.filter((r) => r.medId && r.ts >= since && r.ts <= now && typeof r.qty === 'number');
  const cancelled = cancelledMoveIds([...rows], isReversalReason);
  const counts = new Map<string, OutflowRow[]>(), refills = new Map<string, OutflowRow[]>();
  const push = (m: Map<string, OutflowRow[]>, r: OutflowRow) => { const a = m.get(r.medId!); if (a) a.push(r); else m.set(r.medId!, [r]); };
  for (const r of live) {
    if (cancelled.has(r.id)) continue;
    if (r.type === 'transfer_to_floor') push(refills, r);
    else if (r.type === 'count' && r.loc === 'substock' && !isReversalReason(r.reason)) push(counts, r);
  }
  const out = new Map<string, { perDay: number; at: number }>();
  for (const [medId, cs] of counts) {
    const days = new Set(cs.map((c) => Math.floor((c.ts + 7 * 3600000) / DAY)));
    const first = Math.min(...cs.map((c) => c.ts)), last = Math.max(...cs.map((c) => c.ts));
    const span = (last - first) / DAY;
    if (days.size < OUTFLOW_MIN_COUNTS || span < OUTFLOW_MIN_DAYS) continue;
    const within = (r: OutflowRow) => r.ts > first && r.ts <= last;
    const moved = (refills.get(medId) ?? []).filter(within).reduce((s, r) => s + Math.abs(r.qty), 0);
    const missing = -cs.filter(within).reduce((s, r) => s + r.qty, 0);
    // a drug that is refilled to the shelf: a count that found MORE takes refills back, one that found less may be an unrecorded refill HOSxP already shows
    const units = moved > 0 ? Math.min(moved, moved + missing) : missing;
    if (units > 0) out.set(medId, { perDay: Math.round((units / span) * 1000) / 1000, at: last });
  }
  return out;
}

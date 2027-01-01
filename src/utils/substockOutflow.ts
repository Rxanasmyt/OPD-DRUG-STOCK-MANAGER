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
/** Without enough counts: the refills to the shelf alone, from this many different days on, spread over at least four weeks. On the real history (99 such drugs, Jan 2027)
 * they ran at 0.85 × what HOSxP dispensed (median), and would have raised one Max by more than 10 %: a check on HOSxP, and the only witness where it sees too little. */
export const REFILL_MIN_DAYS = 4, REFILL_MIN_SPAN = 28;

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
  const dayOf = (r: OutflowRow) => Math.floor((r.ts + 7 * 3600000) / DAY), byDrug = new Map<string, OutflowRow[]>();
  for (const r of rows) if (r.type === 'transfer_to_floor' && r.medId && r.ts > now - OUTFLOW_LOOKBACK_DAYS * DAY && r.ts <= now && r.qty > 0 && !cancelled.has(r.id) && !isReversalReason(r.reason)) push(byDrug, r);
  for (const [medId, rs] of byDrug) {
    if (out.has(medId) || new Set(rs.map(dayOf)).size < REFILL_MIN_DAYS) continue;
    const last = Math.max(...rs.map((r) => r.ts)), first = Math.min(...rs.map((r) => r.ts)), span = (last - first) / DAY, lastDay = Math.floor((last + 7 * 3600000) / DAY);
    if (span < REFILL_MIN_SPAN) continue;
    const units = rs.reduce((s, r) => s + (dayOf(r) < lastDay ? r.qty : 0), 0); // the last refill is for the days after it
    // and when that one has lasted longer than the pace says, the drug has slowed down or stopped: everything refilled, over the days until now
    const perDay = Math.min(units / span, rs.reduce((s, r) => s + r.qty, 0) / ((now - first) / DAY));
    out.set(medId, { perDay: Math.round(perDay * 1000) / 1000, at: last });
  }
  return out;
}

/** The day the 14 figures worked out from the old requisition sheets were put in. */
export const FROM_SHEETS_AT = 1797224400000;
/** What to store on a drug: a new figure when it moved by 5 % or more (every write reaches every open device), 'clear' when the stored one is too old, undefined to leave it.
 * A higher figure taken from the old requisition sheets stays while it is recent. */
export function outflowUpdate(stored: { perDay: number; at: number } | undefined, found: { perDay: number; at: number } | undefined, now: number): { perDay: number; at: number } | 'clear' | undefined {
  const old = !!stored && now - stored.at > OUTFLOW_LOOKBACK_DAYS * DAY;
  if (!found) return old ? 'clear' : undefined;
  if (!stored || old) return found;
  if (stored.at === FROM_SHEETS_AT && found.perDay <= stored.perDay) return undefined;
  return Math.abs(found.perDay - stored.perDay) >= 0.05 * stored.perDay ? found : undefined;
}

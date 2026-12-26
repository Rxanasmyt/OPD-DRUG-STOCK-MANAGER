import type { Advance } from '../types';
import { isoDate } from './format';

/** What of an advance the warehouse has not accepted yet. */
export const leftOf = (a: Pick<Advance, 'qty' | 'settled'>): number => Math.max(0, a.qty - a.settled);
/** Calendar days (Thai time) since the goods came in. */
export const waitedDays = (ts: number, now = Date.now()): number => Math.max(0, Math.round((Date.parse(isoDate(now)) - Date.parse(isoDate(ts))) / 86400000));
/** From here on somebody should ask the warehouse: a slip normally follows with the next round. */
export const LATE_DAYS = 14;

export interface Unaccepted { medId: string; name: string; unit: string; left: number; since: number; lines: Advance[] }

/** One entry per drug, the longest waiting first. */
export function unacceptedByMed(open: readonly Advance[] | null): Unaccepted[] {
  const by = new Map<string, Unaccepted>();
  for (const a of open ?? []) {
    const n = leftOf(a); if (!(n > 0)) continue;
    const u = by.get(a.medId) ?? { medId: a.medId, name: a.name, unit: a.unit, left: 0, since: a.ts, lines: [] };
    u.left += n; u.since = Math.min(u.since, a.ts); u.lines.push(a); by.set(a.medId, u);
  }
  return [...by.values()].sort((a, b) => a.since - b.since || a.name.localeCompare(b.name, 'th'));
}
export const unacceptedQty = (open: readonly Advance[] | null, medId: string): number => (open ?? []).reduce((n, a) => n + (a.medId === medId ? leftOf(a) : 0), 0);
/** The number of the paper it came with; goods lent without any paper have none. */
export const paperOf = (a: Pick<Advance, 'slip'>): string => a.slip.trim() || 'ยืม · ไม่มีใบ';

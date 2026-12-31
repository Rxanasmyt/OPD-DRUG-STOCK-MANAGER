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
/** Lent by another hospital: waits for being handed back, not for the warehouse. */
export const isLoan = (a: Pick<Advance, 'lender'>): boolean => !!a.lender;
export const waitingOnly = (open: readonly Advance[] | null): Advance[] => (open ?? []).filter((a) => !isLoan(a));
export const loansOnly = (open: readonly Advance[] | null): Advance[] => (open ?? []).filter(isLoan);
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
/** From this many days before the promised day on, the home screen reminds. */
export const DUE_SOON_DAYS = 2;
/** The earliest day any of these loans was promised back, or null. */
export const dueOf = (lines: readonly Advance[]): string | null => lines.reduce<string | null>((d, a) => (a.due && leftOf(a) > 0 && (!d || a.due < d) ? a.due : d), null);
/** Calendar days from today (Thai time) to that day; negative once it is past. */
export const daysToDue = (iso: string, now = Date.now()): number => Math.round((Date.parse(iso) - Date.parse(isoDate(now))) / 86400000);
export const dueText = (iso: string, now = Date.now()): string => { const d = daysToDue(iso, now); return d < 0 ? 'เลยกำหนดคืน ' + -d + ' วัน' : d === 0 ? 'ครบกำหนดคืนวันนี้' : 'อีก ' + d + ' วันครบกำหนดคืน'; };
/** The number of the paper it came with, if any, and who lent it. */
export const paperOf = (a: Pick<Advance, 'slip' | 'lender'>): string => (a.lender ? a.lender + (a.slip.trim() ? ' · ใบ ' + a.slip.trim() : '') : a.slip.trim() || 'ไม่มีเลขที่ใบ');

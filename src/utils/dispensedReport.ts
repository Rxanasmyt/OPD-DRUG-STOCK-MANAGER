// "สถิติการใช้ยา": what was really dispensed, from the HOSxP file of every day. Pure: the screen reads the rows once and any period is worked out from them.
import type { Med } from '../types';
import { categoryKey } from '../data/categories';
import { DAY, isoDate } from './format';
import { fileDayShares } from './refillIntervals';

/** What the report needs of a ledger row (the packed history keeps exactly this, see utils/txArchive.ts). */
export interface DispenseRow { type: string; medId?: string | undefined; qty: number; reportedQty?: number | undefined; ts: number; coveredFrom?: string | undefined; coveredTo?: string | undefined }
export interface DispensedReport {
  drugs: { med: Med; qty: number; value: number }[];
  /** baht; nothing in here is rounded, so the days, the months, the categories and the drugs all add up to it */ value: number;
  byDay: { day: string; value: number }[]; byMonth: { month: string; value: number }[]; byCategory: { key: string; value: number }[];
  /** days that had a file, and stretches of days that should have one and have not */ covered: number; missing: { from: string; to: string; days: number }[]; expected: number;
}

const ms = (iso: string) => Date.parse(iso + 'T00:00:00+07:00');
/** Longest stretch one early file can have stood for: a long weekend. */
const EARLY_SPAN = 5;

/** Until 17 Oct 2026 a deduction did not record which days its file covered, only when it was made: import day → first day it stands for, the day after the
 * import before it. Without this Monday's file looked like one very busy day after a weekend with no file at all. */
function earlySpans(rows: readonly DispenseRow[]): Map<string, number> {
  const days = [...new Set(rows.flatMap((x) => (x.type === 'reconcile_hosxp' && !x.coveredFrom ? [isoDate(x.ts)] : [])))].sort();
  return new Map(days.map((d, i) => { const gap = i ? Math.round((ms(d) - ms(days[i - 1]!)) / DAY) : 1; return [d, gap <= EARLY_SPAN ? ms(d) - (gap - 1) * DAY : ms(d)]; }));
}

/** Same rules as scripts/compute-dispensed-monthly.mjs (a test compares the two, to the rounding): a file over several days is shared out over them, a
 * weekend day or a holiday for less than a working day (see refillIntervals.ts), a cancelled deduction takes back what it had added, the price is today's. `from`/`to`: inclusive. */
export function dispensedReport(rows: readonly DispenseRow[], meds: readonly Med[], from: string, to: string, today: string): DispensedReport {
  const byId = new Map(meds.map((m) => [m.id as string, m]));
  const a = ms(from), b = ms(to), early = earlySpans(rows), qty = new Map<string, number>(), day = new Map<string, number>(), seen = new Set<string>(), shares = new Map<string, ReturnType<typeof fileDayShares>>();
  let first = Infinity; // the first day the app knows anything about: days before it are not "missing"
  for (const x of rows) {
    if (x.type !== 'reconcile_hosxp' || !x.medId) continue;
    const med = byId.get(x.medId), n0 = x.reportedQty ?? -x.qty; // negative: a cancelled deduction
    const own = isoDate(x.ts), f = x.coveredFrom ? ms(x.coveredFrom) : early.get(own) ?? ms(own), t = ms(x.coveredTo || own);
    if (!med || !n0 || !(f <= t)) continue;
    if (n0 > 0) first = Math.min(first, f);
    if (t < a || f > b) continue;
    const key = f + ' ' + t, days = shares.get(key) ?? fileDayShares(isoDate(f), isoDate(t)); shares.set(key, days);
    for (const { iso: k, share } of days) {
      if (k < from || k > to) continue;
      qty.set(med.id, (qty.get(med.id) ?? 0) + n0 * share);
      day.set(k, (day.get(k) ?? 0) + n0 * share * (med.price || 0));
      if (n0 > 0) seen.add(k);
    }
  }
  const drugs = [...qty].flatMap(([id, q]) => { const med = byId.get(id)!; return q > 0.05 ? [{ med, qty: q, value: q * (med.price || 0) }] : []; }).sort((x, y) => y.value - x.value || y.qty - x.qty);
  const byDay = [...seen].sort().map((d) => ({ day: d, value: Math.max(0, day.get(d) ?? 0) }));
  const months = new Map<string, number>(); for (const d of byDay) months.set(d.day.slice(0, 7), (months.get(d.day.slice(0, 7)) ?? 0) + d.value);
  const cats = new Map<string, number>(); for (const d of drugs) { const k = categoryKey(d.med.category); cats.set(k, (cats.get(k) ?? 0) + d.value); }
  const missing: DispensedReport['missing'] = []; let expected = 0;
  for (let d = Math.max(a, first); d <= Math.min(b, ms(today) - DAY); d += DAY) { // today's file comes tomorrow
    expected++;
    const k = isoDate(d); if (seen.has(k)) continue;
    const last = missing[missing.length - 1];
    if (last && ms(last.to) === d - DAY) { last.to = k; last.days++; } else missing.push({ from: k, to: k, days: 1 });
  }
  return {
    drugs, value: drugs.reduce((s, d) => s + d.value, 0), byDay, byMonth: [...months].map(([month, value]) => ({ month, value })),
    byCategory: [...cats].map(([key, value]) => ({ key, value })).sort((x, y) => y.value - x.value), covered: byDay.length, missing, expected,
  };
}

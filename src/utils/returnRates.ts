// Return RATE = what came back ÷ what was dispensed (the daily HOSxP import, summarised per month by scripts/compute-dispensed-monthly.mjs), per drug and overall. A drug that is dispensed a lot naturally comes back a
// lot, so a raw "baht returned" ranking mostly mirrors volume; the rate shows which drugs come back MORE than their volume explains.
//
// Honest limits, handled here:
//  • a month whose dispensing summary is missing or still incomplete (coverage < MIN_COVERAGE: e.g. the running month, or a gap in the daily import)
//    is LEFT OUT, together with that month's returns — comparing a full month of returns with a half-covered month of dispensing would inflate the rate.
//  • dispensed quantity is shared out over the days a HOSxP file covers (a day off for less than a working day), and its value uses today's price — estimates, not exact counts.
//  • returned and dispensed quantities are in the drug's own unit (same `unit` snapshot), so a per-drug qty rate is meaningful; across drugs only the
//    VALUE (baht) rate is — that is what the overall and per-category rates use.
import type { DrugReturnRecord } from '../types';
import { liveReturnRecords, netReturnRecords } from './returnReasons';
import { categoryKey } from '../data/categories';

/** A month counts only when at least this share of its days has dispensing data. */
export const MIN_COVERAGE = 0.8;
/** Rates below this dispensed quantity are noise (1 returned of 3 dispensed = 33%) — such drugs are not ranked. */
export const MIN_DISPENSED_QTY = 30;
/** A drug is flagged when its rate is at least this multiple of the overall rate AND at least this absolute rate. */
export const FLAG_MULTIPLE = 2;
export const FLAG_MIN_RATE = 0.05;

/** One month's dispensing summary (meta/dispensed-YYYY-MM) as the app reads it. */
export interface DispensedMonth { month: string; coverage: number; meds: { medId: string; name: string; unit: string; category: string; qty: number; value: number }[] }

export interface DrugRate { medId: string; name: string; unit: string; dispensed: number; returned: number; returns: number; rate: number; flagged: boolean }
export interface CategoryRate { key: string; dispensedValue: number; returnedValue: number; rate: number | null }
export interface ReturnRates {
  /** months used / months asked / months asked but left out (missing or incomplete dispensing data) */
  coveredMonths: string[]; periodMonths: string[]; skippedMonths: string[];
  dispensedValue: number; returnedValue: number;
  /** returned value ÷ dispensed value (null when nothing was dispensed in the covered months) */
  overall: number | null;
  drugs: DrugRate[];
  categories: CategoryRate[];
}

const monthOf = (r: { date?: string }) => (r.date || '').slice(0, 7);

export function computeReturnRates(returns: DrugReturnRecord[], dispensed: DispensedMonth[], months: string[]): ReturnRates {
  const wanted = new Set(months);
  const usable = dispensed.filter((d) => wanted.has(d.month) && d.coverage >= MIN_COVERAGE);
  const covered = [...new Set(usable.map((d) => d.month))].sort();
  const coveredSet = new Set(covered);
  const skipped = months.filter((m) => !coveredSet.has(m));
  const inCovered = returns.filter((r) => coveredSet.has(monthOf(r)));
  const net = netReturnRecords(inCovered); const live = liveReturnRecords(inCovered);

  const disp = new Map<string, { name: string; unit: string; qty: number; value: number; cat: string }>();
  for (const mo of usable) for (const u of mo.meds) { const e = disp.get(u.medId) ?? { name: u.name, unit: u.unit, qty: 0, value: 0, cat: categoryKey(u.category) }; e.qty += u.qty; e.value += u.value; disp.set(u.medId, e); }
  const ret = new Map<string, { name: string; unit: string; qty: number; value: number; count: number; cat: string }>();
  for (const r of net) { const e = ret.get(r.medId) ?? { name: r.medName, unit: r.unit, qty: 0, value: 0, count: 0, cat: categoryKey(r.category) }; e.qty += r.qty; e.value += Math.round(r.value); ret.set(r.medId, e); }
  for (const r of live) { const e = ret.get(r.medId); if (e) e.count++; }

  const dispensedValue = [...disp.values()].reduce((s, e) => s + e.value, 0);
  const returnedValue = [...ret.values()].reduce((s, e) => s + e.value, 0);
  const overall = dispensedValue > 0 ? returnedValue / dispensedValue : null;

  const drugs: DrugRate[] = [];
  for (const [medId, d] of disp) {
    if (d.qty < MIN_DISPENSED_QTY) continue;
    const r = ret.get(medId);
    if (!r || r.qty <= 0) continue; // never returned → not interesting here
    const rate = r.qty / d.qty;
    drugs.push({ medId, name: d.name || r.name, unit: d.unit, dispensed: Math.round(d.qty), returned: r.qty, returns: r.count, rate, flagged: overall != null && rate >= FLAG_MIN_RATE && rate >= overall * FLAG_MULTIPLE });
  }
  drugs.sort((a, b) => b.rate - a.rate || b.returned - a.returned);

  const catD = new Map<string, number>(); const catR = new Map<string, number>();
  for (const d of disp.values()) catD.set(d.cat, (catD.get(d.cat) ?? 0) + d.value);
  for (const r of ret.values()) catR.set(r.cat, (catR.get(r.cat) ?? 0) + r.value);
  const categories: CategoryRate[] = [...new Set([...catD.keys(), ...catR.keys()])].map((key) => {
    const dv = catD.get(key) ?? 0; const rv = catR.get(key) ?? 0;
    return { key, dispensedValue: dv, returnedValue: rv, rate: dv > 0 ? rv / dv : null };
  }).filter((c) => c.returnedValue > 0).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));

  return { coveredMonths: covered, periodMonths: months, skippedMonths: skipped, dispensedValue, returnedValue, overall, drugs, categories };
}

/** "5.3%" (one decimal under 10%, none above); "–" when unknown. */
export function pctText(rate: number | null): string {
  if (rate == null || !isFinite(rate)) return '–';
  const p = rate * 100;
  return (p < 10 ? p.toFixed(1) : String(Math.round(p))) + '%';
}

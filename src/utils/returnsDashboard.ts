// Returns (คืนยา) executive dashboard: month / quarter / Thai fiscal year (ปีงบประมาณ, 1 ต.ค. – 30 ก.ย.) summaries, each compared with the
// previous period and the same period a year earlier. Pure — the screen fetches the returns once for the whole span and everything is computed here.
// Counts use LIVE originals, qty/value use NET rows (a cancelled return and its reversal cancel out), same rules as the monthly report.
import type { DrugReturnRecord } from '../types';
import { groupReturns, monthLabelTh, monthRange, type ReturnGroup } from './returnsSummary';
import { liveReturnRecords, netReturnRecords } from './returnReasons';

export type PeriodKind = 'month' | 'quarter' | 'fy';
/** month: 'YYYY-MM' · quarter: '<FY BE>-<1..4>' (e.g. '2569-2' = ม.ค.–มี.ค. 2569) · fy: '<FY BE>' (e.g. '2569' = ต.ค. 2568 – ก.ย. 2569) */
export interface Period { kind: PeriodKind; key: string }

const pad = (n: number) => String(n).padStart(2, '0');
const ymOf = (y: number, m: number) => `${y}-${pad(m)}`;
const shiftYm = (ym: string, delta: number): string => { const [y, m] = ym.split('-').map(Number) as [number, number]; const d = new Date(Date.UTC(y, m - 1 + delta, 1)); return ymOf(d.getUTCFullYear(), d.getUTCMonth() + 1); };

/** Fiscal year (BE) a calendar month belongs to: Oct–Dec count toward the NEXT year's budget. */
export function fiscalYearOfMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return (m >= 10 ? y + 1 : y) + 543;
}
export function quarterOfMonth(ym: string): number {
  const m = Number(ym.slice(5, 7));
  return m >= 10 ? 1 : m <= 3 ? 2 : m <= 6 ? 3 : 4;
}
const fyStartYm = (fyBe: number) => ymOf(fyBe - 543 - 1, 10);

const parseQuarter = (key: string): { fy: number; q: number } => { const [fy, q] = key.split('-').map(Number) as [number, number]; return { fy, q }; };

/** Every calendar month (YYYY-MM) the period covers. */
export function monthsOf(p: Period): string[] {
  if (p.kind === 'month') return [p.key];
  if (p.kind === 'fy') { const s = fyStartYm(Number(p.key)); return Array.from({ length: 12 }, (_, i) => shiftYm(s, i)); }
  const { fy, q } = parseQuarter(p.key);
  const s = shiftYm(fyStartYm(fy), (q - 1) * 3);
  return [s, shiftYm(s, 1), shiftYm(s, 2)];
}
export function rangeOf(p: Period): { from: string; to: string } {
  const ms = monthsOf(p);
  return { from: monthRange(ms[0] as string).from, to: monthRange(ms[ms.length - 1] as string).to };
}

export function periodKey(kind: PeriodKind, ym: string): Period {
  if (kind === 'month') return { kind, key: ym };
  if (kind === 'fy') return { kind, key: String(fiscalYearOfMonth(ym)) };
  return { kind, key: `${fiscalYearOfMonth(ym)}-${quarterOfMonth(ym)}` };
}
export function previousPeriod(p: Period): Period {
  if (p.kind === 'month') return { kind: 'month', key: shiftYm(p.key, -1) };
  if (p.kind === 'fy') return { kind: 'fy', key: String(Number(p.key) - 1) };
  const { fy, q } = parseQuarter(p.key);
  return q === 1 ? { kind: 'quarter', key: `${fy - 1}-4` } : { kind: 'quarter', key: `${fy}-${q - 1}` };
}
/** Same period one year earlier (month −12, quarter: same quarter of the previous FY). A fiscal year has no separate "last year" — that is its previous period. */
export function yearAgoPeriod(p: Period): Period | null {
  if (p.kind === 'month') return { kind: 'month', key: shiftYm(p.key, -12) };
  if (p.kind === 'quarter') { const { fy, q } = parseQuarter(p.key); return { kind: 'quarter', key: `${fy - 1}-${q}` }; }
  return null;
}

const TH_MONTH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const monthShortTh = (ym: string): string => `${TH_MONTH_SHORT[Number(ym.slice(5, 7)) - 1]} ${String(Number(ym.slice(0, 4)) + 543).slice(2)}`;

export function labelOf(p: Period): string {
  if (p.kind === 'month') return monthLabelTh(p.key);
  if (p.kind === 'fy') return `ปีงบประมาณ ${p.key}`;
  const ms = monthsOf(p); const { fy, q } = parseQuarter(p.key);
  return `ไตรมาส ${q} ปีงบประมาณ ${fy} (${monthShortTh(ms[0] as string)} – ${monthShortTh(ms[2] as string)})`;
}
/** Short label for selectors. */
export function shortLabelOf(p: Period): string {
  if (p.kind === 'month') return monthLabelTh(p.key);
  if (p.kind === 'fy') return `ปีงบประมาณ ${p.key}`;
  const { fy, q } = parseQuarter(p.key);
  return `ไตรมาส ${q}/${fy}`;
}

/** Latest sensible default: last COMPLETED month/quarter, and the CURRENT fiscal year. */
export function defaultPeriod(kind: PeriodKind, nowYm: string): Period {
  if (kind === 'fy') return periodKey('fy', nowYm);
  if (kind === 'month') return { kind, key: shiftYm(nowYm, -1) };
  return previousPeriod(periodKey('quarter', nowYm));
}
/** What the selector offers: 18 months, 8 quarters, 4 fiscal years — newest first (the current, unfinished one included for FY and quarter). */
export function listPeriods(kind: PeriodKind, nowYm: string): Period[] {
  if (kind === 'month') return Array.from({ length: 18 }, (_, i) => ({ kind, key: shiftYm(nowYm, -i) } as Period));
  const out: Period[] = []; let p = periodKey(kind, nowYm);
  for (let i = 0; i < (kind === 'fy' ? 4 : 8); i++) { out.push(p); p = previousPeriod(p); }
  return out;
}

/** The whole date span to fetch: the period, its previous period and the same period last year. */
export function fetchSpan(p: Period): { from: string; to: string } {
  const ps = [p, previousPeriod(p), yearAgoPeriod(p)].filter((x): x is Period => !!x);
  const ranges = ps.map(rangeOf);
  return { from: ranges.map((r) => r.from).sort()[0] as string, to: ranges.map((r) => r.to).sort().pop() as string };
}

/** The current period is still running (`today` inside it) and `other` is an earlier one of the same kind: the last date of `other` that is as far into it
 * as today is into the current period. Comparing 1–23 Dec with the whole of November, or three months with a whole fiscal year, always looked like a big
 * drop. null = the current period is complete, compare whole with whole. */
export function samePointEnd(p: Period, other: Period, today: string): string | null {
  const cur = rangeOf(p); const o = rangeOf(other);
  if (today < cur.from || today >= cur.to) return null;
  const DAY_MS = 86400000;
  const passed = Math.round((Date.parse(today) - Date.parse(cur.from)) / DAY_MS);
  const end = new Date(Date.parse(o.from) + passed * DAY_MS).toISOString().slice(0, 10);
  return end < o.to ? end : null; // a shorter month (28 Feb against 30 Mar): all of it
}

export interface PeriodSummary {
  count: number; qty: number; value: number; avg: number;
  drugs: number;
  /** distinct patients (HN) with a live return — a count only, the HN itself never leaves this function */
  patients: number;
  byCategory: ReturnGroup[];
  byReason: ReturnGroup[];
  topMeds: { name: string; unit: string; count: number; qty: number; value: number }[];
  /** value/count per calendar month of the period, in order (months with no returns are 0) */
  byMonth: { month: string; count: number; value: number }[];
}

/** `until` (YYYY-MM-DD, inclusive) stops part-way through the period — see samePointEnd. */
export function summarize(records: DrugReturnRecord[], p: Period, until?: string | null): PeriodSummary {
  const months = monthsOf(p); const set = new Set(months);
  const inP = records.filter((r) => set.has((r.date || '').slice(0, 7)) && (!until || r.date <= until));
  const net = netReturnRecords(inP); const live = liveReturnRecords(inP);
  const value = net.reduce((s, r) => s + Math.round(r.value), 0);
  const qty = net.reduce((s, r) => s + r.qty, 0);
  const meds = new Map<string, { name: string; unit: string; count: number; qty: number; value: number }>();
  const get = (r: DrugReturnRecord) => { let e = meds.get(r.medId); if (!e) { e = { name: r.medName, unit: r.unit, count: 0, qty: 0, value: 0 }; meds.set(r.medId, e); } return e; };
  for (const r of net) { const e = get(r); e.qty += r.qty; e.value += Math.round(r.value); }
  for (const r of live) get(r).count++;
  const medList = [...meds.values()].filter((e) => e.count > 0 || e.value !== 0).sort((a, b) => b.value - a.value || b.count - a.count);
  const byMonth = months.map((m) => ({ month: m, count: live.filter((r) => (r.date || '').startsWith(m)).length, value: net.filter((r) => (r.date || '').startsWith(m)).reduce((s, r) => s + Math.round(r.value), 0) }));
  return {
    count: live.length, qty, value, avg: live.length ? Math.round(value / live.length) : 0,
    drugs: medList.filter((e) => e.count > 0).length,
    patients: new Set(live.map((r) => r.hn)).size,
    byCategory: groupReturns(inP, 'cat'), byReason: groupReturns(inP, 'reason'),
    topMeds: medList.slice(0, 10), byMonth,
  };
}

/** % change from `prev` to `cur`; null when there is nothing to compare with. */
export function pctChange(cur: number, prev: number): number | null {
  return prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
}

/** Plain-language observations (facts only) so the page reads on its own in a meeting. */
export function insightsOf(cur: PeriodSummary, prev: PeriodSummary | null, yoy: PeriodSummary | null, p: Period, samePoint = false): string[] {
  const out: string[] = [];
  if (cur.count === 0) return ['ช่วงนี้ไม่มีรายการคืนยา'];
  const nf = (n: number) => Math.round(n).toLocaleString('en-US');
  const pv = prev ? pctChange(cur.value, prev.value) : null;
  if (pv != null && prev) out.push(`มูลค่าคืนยา${pv >= 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(pv)}% เมื่อเทียบ${p.kind === 'month' ? 'เดือนก่อน' : p.kind === 'quarter' ? 'ไตรมาสก่อน' : 'ปีงบประมาณก่อน'}${samePoint ? 'ในจำนวนวันเท่ากัน' : ''} (${nf(prev.value)} → ${nf(cur.value)} บาท)`);
  const yv = yoy ? pctChange(cur.value, yoy.value) : null;
  if (yv != null && yoy) out.push(`เทียบช่วงเดียวกันของปีก่อน ${yv >= 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(yv)}% (${nf(yoy.value)} → ${nf(cur.value)} บาท)`);
  const topCat = cur.byCategory[0]; const totalPos = Math.max(1, cur.byCategory.reduce((s, g) => s + Math.max(0, g.value), 0));
  if (topCat && topCat.value > 0) out.push(`หมวดที่คืนมูลค่าสูงสุด: ${topCat.label} ${Math.round((topCat.value / totalPos) * 100)}% ของมูลค่าทั้งหมด`);
  const topReason = cur.byReason[0];
  if (topReason && topReason.count > 0) out.push(`เหตุผลหลัก: ${topReason.label} (${nf(topReason.count)} ครั้ง ${Math.round((topReason.count / Math.max(1, cur.count)) * 100)}% ของรายการ)`);
  const top = cur.topMeds[0];
  if (top && top.value > 0) out.push(`ยาที่คืนมูลค่าสูงสุด: ${top.name} (${nf(top.value)} บาท, ${nf(top.count)} ครั้ง)`);
  if (p.kind !== 'month') {
    const peak = [...cur.byMonth].sort((a, b) => b.value - a.value)[0];
    if (peak && peak.value > 0) out.push(`เดือนที่คืนมูลค่าสูงสุด: ${monthShortTh(peak.month)} (${nf(peak.value)} บาท)`);
  }
  return out;
}

// ---- Patterns worth a look (real request: "แจ้งเตือนรูปแบบผิดปกติ") — pure, from the period's live return records ----
export interface ReturnPatterns {
  /** drugs returned by many different patients (≥ minPatients) — possibly prescribed/dispensed more than needed */
  oftenReturned: { medId: string; name: string; unit: string; patients: number; times: number; value: number }[];
  /** patients (HN) who came back to return drugs on ≥ minVisits different days */
  repeatPatients: { hn: string; visits: number; items: number; value: number; topMed: string }[];
}
export function returnPatterns(records: DrugReturnRecord[], p: Period, opts: { minPatients?: number; minVisits?: number } = {}): ReturnPatterns {
  const minPatients = opts.minPatients ?? 5, minVisits = opts.minVisits ?? 3;
  const set = new Set(monthsOf(p));
  const live = liveReturnRecords(records.filter((r) => set.has((r.date || '').slice(0, 7))));
  const meds = new Map<string, { name: string; unit: string; hns: Set<string>; times: number; value: number }>();
  const hns = new Map<string, { days: Set<string>; items: number; value: number; med: Map<string, number> }>();
  for (const r of live) {
    const m = meds.get(r.medId) ?? { name: r.medName, unit: r.unit, hns: new Set<string>(), times: 0, value: 0 };
    m.hns.add(r.hn); m.times++; m.value += r.value; meds.set(r.medId, m);
    const h = hns.get(r.hn) ?? { days: new Set<string>(), items: 0, value: 0, med: new Map<string, number>() };
    h.days.add(r.date); h.items++; h.value += r.value; h.med.set(r.medName, (h.med.get(r.medName) ?? 0) + 1); hns.set(r.hn, h);
  }
  return {
    oftenReturned: [...meds.entries()].filter(([, m]) => m.hns.size >= minPatients)
      .map(([medId, m]) => ({ medId, name: m.name, unit: m.unit, patients: m.hns.size, times: m.times, value: Math.round(m.value) }))
      .sort((a, b) => b.patients - a.patients || b.value - a.value).slice(0, 10),
    repeatPatients: [...hns.entries()].filter(([, h]) => h.days.size >= minVisits)
      .map(([hn, h]) => ({ hn, visits: h.days.size, items: h.items, value: Math.round(h.value), topMed: [...h.med.entries()].sort((a, b) => b[1] - a[1])[0]![0] }))
      .sort((a, b) => b.visits - a.visits || b.value - a.value).slice(0, 10),
  };
}

/** Value per DAY of a month period (net rows, so a cancelled return and its reversal cancel out) — the month view's trend line.
 * Quarter/FY views use summarize().byMonth instead. Days after `today` (an unfinished month) are left out rather than drawn as 0. */
export function dailySeries(records: DrugReturnRecord[], p: Period, today: string): { day: string; value: number }[] {
  if (p.kind !== 'month') return [];
  const [y, m] = p.key.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const net = netReturnRecords(records.filter((r) => (r.date || '').startsWith(p.key)));
  const out: { day: string; value: number }[] = [];
  for (let d = 1; d <= days; d++) {
    const iso = `${p.key}-${pad(d)}`;
    if (iso > today) break;
    out.push({ day: iso, value: net.filter((r) => r.date === iso).reduce((s, r) => s + Math.round(r.value), 0) });
  }
  return out;
}

export const WEEKDAYS_TH = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'] as const;

/** Live returns (count) and their value per weekday (0 = อาทิตย์), for "which day of the week brings the most returns" — staffing. */
export function byWeekday(records: DrugReturnRecord[], p: Period): { dow: number; label: string; count: number; value: number }[] {
  const set = new Set(monthsOf(p));
  const live = liveReturnRecords(records.filter((r) => set.has((r.date || '').slice(0, 7))));
  const out = WEEKDAYS_TH.map((label, dow) => ({ dow, label, count: 0, value: 0 }));
  for (const r of live) {
    const dow = new Date(r.date + 'T00:00:00Z').getUTCDay();
    const e = out[dow];
    if (e) { e.count++; e.value += Math.round(r.value); }
  }
  return out;
}

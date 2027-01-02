// "ผลการใช้แอป": what the whole app did in a month / quarter / fiscal year, one line per step of the daily work — HOSxP file, refill, count, requisition, goods in,
// returns, Min/Max — with the previous period beside it. Everything is worked out from the packed history (utils/txArchive.ts, about a dozen reads for half a year),
// the requisition sheets and the nightly figures. No patient and no staff name is read or shown. Pure: the screen fetches, this counts.
import { receivedTs } from './receiptEdit';
import type { ArchiveRow } from './txArchive';
import type { DailyMetrics, Med } from '../types';
import { COUNTED_AFTER_REASON, LATE_REFILL_REASON, emptyShelves, liveReconcileRows, usesSubstock } from '../store/selectors';
import { cancelledMoveIds } from './moveUndo';
import { isCountedIn, receivedOf } from './countedGoods';
import { cancelledReturnRows, isReversalReason } from './returnReasons';
import { businessDaysIn } from './parModel';
import { refillIntervalShares } from './refillIntervals';
import { isWorkingDay, nextWorkingIso } from './thaiHolidays';
import { DAY, isoDate, thRangeLabelIso, nf } from './format';
import { shelfZone } from './binRange';

export const addDays = (iso: string, n: number): string => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): string[] => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
export const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

export interface StepFigures {
  /** days this was counted over: the period, cut at the first day with a file and at yesterday */
  from: string; to: string;
  /** 1. HOSxP file */
  workdays: number; covered: number; missing: string[];
  files: number; /** taken on the working day after the last day in them, or sooner */ onTime: number;
  lines: number; /** the shelf in the app held less than was dispensed */ short: number; /** of those, drugs without a substock: no refill was forgotten, goods in were */ shortDirect: number; dispensedValue: number; shortValue: number;
  /** 2. shelf refilled from substock */
  refills: number; refillDrugs: number; refillDays: number; /** entered only when the file showed the shelf too low */ lateRefills: number;
  /** 3. counted */
  countsShelf: number; countsSub: number; countDrugs: number; matched: number; /** baht that counting added to the substock, less what it took away, first counts of a drug left out: usually goods nobody received in the app */ subFoundValue: number;
  /** 5. goods in */
  receipts: number; receiptDrugs: number; receivedValue: number;
  /** 6. returned to the shelf, and written off */
  returns: number; returnedValue: number; losses: number; lostValue: number;
  /** every row of these days that was not cancelled */
  entries: number;
}

/** The history with everything that is the same for every period worked out once: a fiscal year is counted some fourteen times (each month, the year, the year before). */
export interface Ledger {
  /** dispensing lines that stand, each with the last day of its file */ cuts: { r: ArchiveRow; day: string; out: number }[];
  /** every other row that stands, with the day it was entered */ rest: { r: ArchiveRow; day: string }[];
  files: { from: string; to: string; /** the day it was first attached */ on: string }[]; covered: ReadonlySet<string>; /** first day with a file */ start: string;
  /** the first substock count of each drug */ firstSub: ReadonlySet<ArchiveRow>; baht: (r: ArchiveRow, q: number) => number;
  /** drugs without a substock: goods go straight onto the shelf */ direct: ReadonlySet<string>;
}
export function ledgerOf(rows: readonly ArchiveRow[], meds: readonly Med[]): Ledger {
  const price = new Map(meds.map((m) => [m.id as string, m.price || 0]));
  const undone = cancelledMoveIds([...rows], isReversalReason);
  for (const id of cancelledReturnRows(rows)) undone.add(id);
  const cuts = (liveReconcileRows(rows as never) as unknown as ArchiveRow[]).map((r) => ({ r, day: r.coveredTo ?? isoDate(r.ts), out: r.reportedQty ?? -r.qty }));
  const spans = new Map<string, { from: string; to: string; at: number }>(), covered = new Set<string>();
  for (const { r, day } of cuts) { const f = r.coveredFrom ?? day, k = f + day, s = spans.get(k); if (!s) spans.set(k, { from: f, to: day, at: r.ts }); else if (r.ts < s.at) s.at = r.ts; }
  for (const s of spans.values()) for (const d of daysBetween(s.from, s.to)) covered.add(d);
  const first = new Map<string, ArchiveRow>(), rest: Ledger['rest'] = [];
  for (const r of rows) {
    if (r.type === 'reconcile_hosxp' || isReversalReason(r.reason)) continue;
    if (r.type === 'count' && r.loc === 'substock' && !undone.has(r.id)) { const k = r.medId ?? r.name, x = first.get(k); if (!x || r.ts < x.ts) first.set(k, r); }
    if (!undone.has(r.id)) rest.push({ r, day: isoDate(r.type === 'receive_from_central' ? receivedTs(r) : r.ts) });
  }
  return {
    cuts, rest, covered, files: [...spans.values()].map((s) => ({ from: s.from, to: s.to, on: isoDate(s.at) })), start: [...spans.values()].reduce((d, s) => (s.from < d ? s.from : d), '9999'),
    firstSub: new Set(first.values()), baht: (r, q) => q * (price.get(r.medId ?? '') ?? 0),
    direct: new Set(meds.filter((m) => !usesSubstock(m)).map((m) => m.id as string)),
  };
}

/** Counts [from, to] (inclusive ISO days). A dispensing line belongs to the last day its file covers, everything else to the day it was entered. */
export function stepFigures(l: Ledger, from: string, to: string, today: string, acked: ReadonlySet<string> = new Set()): StepFigures {
  const { baht } = l, yesterday = addDays(today, -1), a = from < l.start ? l.start : from, b = to > yesterday ? yesterday : to;
  // a file is attached the working day after: until that day is over it is not missing, only not here yet
  const here = (d: string) => l.covered.has(d) || acked.has(d), work = a <= b ? daysBetween(a, b).filter((d) => isWorkingDay(d) && (here(d) || nextWorkingIso(d) < today)) : [], missing = work.filter((d) => !here(d));
  const files = l.files.filter((s) => s.to >= a && s.to <= b), mine = l.cuts.filter((c) => c.day >= a && c.day <= b && c.out > 0), short = mine.filter((c) => -c.r.qty < c.out && c.r.reason !== COUNTED_AFTER_REASON);
  const rest = l.rest.filter((x) => x.day >= from && x.day <= to), by = new Map<string, ArchiveRow[]>();
  for (const { r } of rest) { const k = by.get(r.type); if (k) k.push(r); else by.set(r.type, [r]); }
  const of = (t: string) => by.get(t) ?? [], drugs = (x: readonly ArchiveRow[]) => new Set(x.map((r) => r.medId ?? r.name)).size, sum = <T,>(x: readonly T[], f: (r: T) => number) => x.reduce((n, r) => n + f(r), 0);
  const count = of('count'), sub = count.filter((r) => r.loc === 'substock'), got = of('receive_from_central'), back = of('return'), lost = [...of('damaged'), ...of('expired')], refill = of('transfer_to_floor');
  return {
    from: a, to: b, workdays: work.length, covered: work.length - missing.length, missing,
    files: files.length, onTime: files.filter((s) => s.on <= nextWorkingIso(s.to)).length,
    lines: mine.length, short: short.length, shortDirect: short.filter((c) => l.direct.has(c.r.medId ?? '')).length, dispensedValue: sum(mine, (c) => baht(c.r, c.out)), shortValue: sum(short, (c) => baht(c.r, c.out + c.r.qty)),
    refills: refill.length, refillDrugs: drugs(refill), refillDays: new Set(rest.filter((x) => x.r.type === 'transfer_to_floor').map((x) => x.day)).size, lateRefills: refill.filter((r) => r.reason === LATE_REFILL_REASON).length,
    countsShelf: count.length - sub.length, countsSub: sub.length, countDrugs: drugs(count), matched: count.filter((r) => r.qty === 0).length,
    subFoundValue: Math.max(0, sum(sub, (r) => (l.firstSub.has(r) ? 0 : baht(r, r.qty))) - sum(got.filter((r) => isCountedIn(r) && r.to !== 'floor'), (r) => baht(r, receivedOf(r)))), // setting a drug's substock up for the first time is not a find, nor is what a slip accounts for afterwards
    receipts: got.length, receiptDrugs: drugs(got), receivedValue: sum(got, (r) => baht(r, receivedOf(r))),
    returns: back.length, returnedValue: sum(back, (r) => baht(r, r.qty)), losses: lost.length, lostValue: Math.abs(sum(lost, (r) => baht(r, r.qty))),
    entries: rest.length + mine.length,
  };
}

export interface CabinetFigures { zone: string; /** drugs dispensed from it */ drugs: number; /** of those, how many had anything entered on the shelf: a refill, a count, goods in */ entered: number; lines: number; short: number }
/** Cabinet by cabinet: is what happens at that shelf entered in the app? Live data, December 2026: 55 drugs with no
 * entry in three weeks — injections, the fridge, the TB rack, syrups — made 58% of all the shortages. Most shortages first.
 * Only the last month of a longer period (31 days, so that a calendar month is shown whole): every drug was counted once when the app was started, and over a year that one count would make each cabinet look looked after. */
export function cabinetFigures(l: Ledger, meds: readonly Med[], since: string, to: string): CabinetFigures[] {
  const from = cabinetsFrom(since, to);
  const use = new Map<string, { lines: number; short: number }>(), touched = new Set<string>(), out = new Map<string, CabinetFigures>();
  for (const { r, day, out: q } of l.cuts) {
    if (!r.medId || q <= 0 || day < from || day > to) continue;
    const u = use.get(r.medId) ?? { lines: 0, short: 0 }; u.lines++; if (-r.qty < q && r.reason !== COUNTED_AFTER_REASON) u.short++; use.set(r.medId, u);
  }
  for (const { r, day } of l.rest) if (r.medId && day >= from && day <= to && (r.type === 'transfer_to_floor' || (r.type === 'count' && r.loc !== 'substock') || (r.type === 'receive_from_central' && r.to === 'floor'))) touched.add(r.medId);
  for (const m of meds) {
    const u = m.active ? use.get(m.id) : undefined; if (!u) continue;
    const zone = shelfZone(m.bin), c = out.get(zone) ?? { zone, drugs: 0, entered: 0, lines: 0, short: 0 };
    c.drugs++; if (touched.has(m.id)) c.entered++; c.lines += u.lines; c.short += u.short; out.set(zone, c);
  }
  return [...out.values()].sort((a, b) => b.short - a.short || b.drugs - a.drugs || a.zone.localeCompare(b.zone, 'th'));
}

export const cabinetsFrom = (since: string, to: string): string => { const d = addDays(to, -30); return d > since ? d : since; };
/** Cabinets where less than half of what was dispensed had anything entered, and it shows. */
export const leftAlone = (c: CabinetFigures): boolean => c.entered < c.drugs / 2;

/** Would the Max of today have been enough for what was dispensed in these days? Every run of as many working days as the Max has to last, for every drug in use; a run
 * that used nothing proves nothing (utils/parHistory.ts counts the same way with the Max that was set at the time). */
export interface MaxFit { shelfPct: number | null; subPct: number | null; drugs: number; noMax: number }
export function maxFit(l: Ledger, meds: readonly Med[], from: string, to: string, shelfDays: number, subDays: number, now: number): MaxFit {
  const use = new Map<string, Map<string, number>>(), days = new Set<string>();
  const shares = new Map<string, ReturnType<typeof refillIntervalShares>>();
  for (const { r, day, out } of l.cuts) {
    if (!r.medId || out <= 0) continue;
    const f = r.coveredFrom ?? day; let sh = shares.get(f + day); if (!sh) shares.set(f + day, (sh = refillIntervalShares(f, day, now)));
    for (const { iso, share } of sh) {
      if (iso < from || iso > to) continue;
      days.add(iso); let m = use.get(r.medId); if (!m) use.set(r.medId, (m = new Map())); m.set(iso, (m.get(iso) ?? 0) + out * share);
    }
  }
  const cal = [...days].sort(), wSub = businessDaysIn(subDays), n = { shelf: [0, 0], sub: [0, 0] }; let drugs = 0, noMax = 0;
  const runs = (h: readonly number[], w: number, max: number, t: number[]) => { let s = 0; h.forEach((q, i) => { s += q - (i >= w ? h[i - w]! : 0); if (i >= w - 1 && s > 1e-6) { t[1]!++; if (s <= max + 1e-6) t[0]!++; } }); };
  for (const m of meds) {
    const d = m.active ? use.get(m.id) : undefined; if (!d) continue;
    if (!(m.parFloor > 0)) { noMax++; continue; }
    drugs++; const h = cal.map((x) => d.get(x) ?? 0), two = usesSubstock(m);
    runs(h, two ? Math.max(1, Math.round(shelfDays)) : wSub, m.parFloor, n.shelf);
    if (two && m.parSub > 0) runs(h, wSub, m.parSub, n.sub);
  }
  return { shelfPct: pct(n.shelf[0]!, n.shelf[1]!), subPct: pct(n.sub[0]!, n.sub[1]!), drugs, noMax };
}

type SheetFacts = { category: string; printedAt: number; voidedAt?: number | undefined; closedAt?: number | undefined; asked?: number | undefined; full?: number | undefined; part?: number | undefined };
export interface SheetFigures { sheets: number; asked: number; full: number; part: number; /** still waiting for goods: a category's newest sheet, until the next one replaces it */ open: number }
/** The requisitions printed in the period, called-off ones left out. `current` is the newest sheet of each category: it knows what has come so far, and it is the only record of a sheet from before copies were kept. */
export function sheetFigures(kept: readonly SheetFacts[], current: readonly SheetFacts[], from: string, to: string): SheetFigures {
  const by = new Map(kept.map((s) => [s.category + s.printedAt, s])); for (const s of current) by.set(s.category + s.printedAt, s);
  const mine = [...by.values()].filter((s) => { const d = isoDate(s.printedAt); return !s.voidedAt && d >= from && d <= to; }), sum = (f: (s: SheetFacts) => number | undefined) => mine.reduce((n, s) => n + (f(s) ?? 0), 0);
  return { sheets: mine.length, asked: sum((s) => s.asked), full: sum((s) => s.full), part: sum((s) => s.part), open: current.filter((c) => mine.includes(c) && (c.full ?? 0) < (c.asked ?? 0)).length };
}

export interface NightFigures { usersPerDay: number | null; emptyPct: number | null }
/** From the figures the app stores every night. Shelves really empty: a 0 that HOSxP proved to be a wrong record is not one (days before that was told apart are left out). */
export function nightFigures(rows: readonly DailyMetrics[]): NightFigures {
  const work = rows.filter((r) => isWorkingDay(r.date) && r.activeUserCount > 0), told = rows.filter((r) => emptyShelves(r) != null && r.usedMedCount > 0);
  return {
    usersPerDay: work.length ? Math.round((work.reduce((n, r) => n + r.activeUserCount, 0) / work.length) * 10) / 10 : null,
    emptyPct: told.length ? pct(told.reduce((n, r) => n + emptyShelves(r)!, 0), told.reduce((n, r) => n + r.usedMedCount, 0)) : null,
  };
}

/** What the figures say should be done next, the most useful first. Only what they prove. */
export function nextSteps(f: StepFigures, fit: MaxFit | null, cabinets: readonly CabinetFigures[] = []): string[] {
  const out: string[] = [];
  const runs = f.missing.reduce<{ from: string; to: string }[]>((l, d) => { const p = l[l.length - 1]; if (p && nextWorkingIso(p.to) === d) p.to = d; else l.push({ from: d, to: d }); return l; }, []);
  if (runs.length) out.push('ยังไม่มีไฟล์ HOSxP ' + nf(f.missing.length) + ' วันทำการ: ' + runs.slice(-4).map((r) => thRangeLabelIso(r.from, r.to)).join(', ') + (runs.length > 4 ? ' และก่อนหน้านั้น' : ''));
  const s = pct(f.short, f.lines) ?? 0;
  if (s >= 10) out.push('รายการจ่าย ' + s + '% ชั้นในแอปมีน้อยกว่าที่จ่าย — ลงการเติมชั้นทุกครั้ง และเดินนับยาที่ยอดไม่พอหลังตัดยอด');
  if (s >= 10 && f.shortDirect >= 10 && f.shortDirect >= f.short * 0.1) out.push((pct(f.shortDirect, f.short) ?? 0) + '% ของรายการที่ตัดไม่ครบเป็นยาที่ไม่มี substock ของเข้าชั้นตรงจึงไม่มีการเติมให้ลง — ลงรับเข้าทุกครั้งที่คลังส่ง (แนบใบเบิก แอปลงให้ทั้งใบ) และนับชั้นหนึ่งครั้งให้ยอดตั้งต้นถูก');
  const low = cabinets.filter((c) => c.zone && c.short >= 10 && leftAlone(c)).slice(0, 5), sum = (l: readonly CabinetFigures[], k: 'short' | 'drugs' | 'entered') => l.reduce((n, c) => n + c[k], 0);
  if (low.length && sum(low, 'short') >= sum(cabinets, 'short') * 0.2) out.push('ตู้ ' + low.map((c) => c.zone).join(', ') + ' ยังไม่ค่อยมีการลงเติมหรือนับ (ลงแล้ว ' + nf(sum(low, 'entered')) + ' จาก ' + nf(sum(low, 'drugs')) + ' ตัว) และเป็น ' + (pct(sum(low, 'short'), sum(cabinets, 'short')) ?? 0) + '% ของรายการที่ตัดไม่ครบ — แบ่งคนดูแลรายตู้ แล้วเริ่มจาก “นับทั้งตู้” ในหน้านับสต็อก');
  if (f.subFoundValue > 5000 && f.subFoundValue > f.receivedValue * 0.5) out.push('การนับ substock ซ้ำพบของเพิ่ม ' + nf(Math.round(f.subFoundValue)) + ' บาท เทียบกับรับเข้าในแอป ' + nf(Math.round(f.receivedValue)) + ' บาท — ของที่คลังส่งควรรับเข้าด้วยการแนบใบเบิก จะรู้ว่าของมาวันไหนและราคาเท่าไร');
  if (f.lateRefills > 0 && f.lateRefills > f.refills * 0.2) out.push('การเติมชั้น ' + (pct(f.lateRefills, f.refills) ?? 0) + '% ลงย้อนหลังตอนตัดยอด — ลงตอนเติมจริงจะเห็นชั้นที่ใกล้หมดทันเวลา');
  if (fit && fit.noMax > 0) out.push('ยาที่มีการจ่าย ' + nf(fit.noMax) + ' ตัวยังไม่มี Max หน้างาน');
  if (fit?.shelfPct != null && fit.shelfPct < 95) out.push('Max ชั้นวางพอใช้ ' + fit.shelfPct + '% — ดูรายตัวที่รายงาน “ทดสอบ Min/Max ย้อนหลัง”');
  return out;
}

/** The parts of a period the trend is drawn from: its months, or the weeks of one month (1–7, 8–14, 15–21, 22–end). Parts that have not begun are left out. */
export function partsOf(from: string, to: string, months: readonly string[], today: string): { from: string; to: string; label: string }[] {
  const parts = months.length > 1
    ? months.map((ym) => ({ from: ym + '-01', to: addDays(nextMonth(ym), -1), label: new Date(ym + '-01T00:00:00+07:00').toLocaleDateString('th-TH', { month: 'short', timeZone: 'Asia/Bangkok' }) }))
    : [1, 8, 15, 22].map((d, i) => { const a = from.slice(0, 8) + String(d).padStart(2, '0'), b = i === 3 ? to : addDays(a, 6); return { from: a, to: b, label: Number(a.slice(8)) + '–' + Number(b.slice(8)) }; });
  return parts.filter((p) => p.from < today);
}
const nextMonth = (ym: string): string => { const [y, m] = ym.split('-').map(Number) as [number, number]; return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };

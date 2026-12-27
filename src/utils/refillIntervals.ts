import { isoDate } from './format';
import { isWorkingDay } from './thaiHolidays';
import { usableCalendar } from './demandWindows';

const DAY = 86400000;

// The nightly job (scripts/recompute-usage-stats.mjs) bundles this very file: there is no hand copy.

/** What a day off (Saturday, Sunday, national holiday) uses, as part of a working day, when nothing is known about the drug. Measured on the files that cover one
 * single day, Oct–Dec 2026: about 2,200 units on 9 days off against 17,000 on 36 working days. A file that covers several days states only their total; dividing
 * it evenly gave Friday a third of a Fri–Sun file, when nearly four fifths of it is Friday's own. */
export const OFF_DAY_WEIGHT = 0.15;

/** One drug's quantity in one file, by the days the file covers. */
export interface FileUse { key: string; from: string; to: string; qty: number }
const LEARN_AFTER = 3; // days off it takes to believe a drug's own figure as much as the general one
/** The same figure per drug: next to nothing for a clinic's long-term drugs, half a working day and more for what the emergency room gives. Learned from the files
 * that cover one single day (the others do not tell their days apart) and pulled towards the general figure while there are few of them. */
export function offDayWeights(uses: readonly FileUse[]): (key: string) => number {
  const off = new Set<string>(), drugsOn = new Map<string, Set<string>>(), one = uses.filter((u) => u.from === u.to);
  for (const u of one) { if (!isWorkingDay(u.from)) off.add(u.from); else drugsOn.set(u.from, (drugsOn.get(u.from) ?? new Set<string>()).add(u.key)); }
  const on = new Set(usableCalendar([...drugsOn.keys()], new Map([...drugsOn].map(([d, k]) => [d, k.size])))); // a partial import is no day to compare with
  const q = new Map<string, { off: number; on: number }>();
  for (const u of one) { const x = q.get(u.key) ?? { off: 0, on: 0 }; if (off.has(u.from)) x.off += u.qty; else if (on.has(u.from)) x.on += u.qty; q.set(u.key, x); }
  return (key) => {
    const x = q.get(key), perDay = x && on.size ? x.on / on.size : 0;
    if (!x || !(perDay > 0)) return OFF_DAY_WEIGHT;
    return Math.min(1, Math.max(0, (x.off / perDay + LEARN_AFTER * OFF_DAY_WEIGHT) / (off.size + LEARN_AFTER)));
  };
}

/** The days ≤ `nowMs` of a file's range, each with its weight (a working day 1, a day off `offDay`), and the sum of the weights. */
function daysOf(fromIso: string, toIso: string, nowMs: number, offDay = OFF_DAY_WEIGHT): { days: { iso: string; working: boolean; w: number }[]; total: number } {
  const fromTs = new Date(fromIso + 'T00:00:00+07:00').getTime();
  const toTs = new Date(toIso + 'T00:00:00+07:00').getTime();
  const count = Math.max(1, Math.round((toTs - fromTs) / DAY) + 1);
  const days: { iso: string; working: boolean; w: number }[] = [];
  for (let i = 0; i < count; i++) {
    const ts = fromTs + i * DAY;
    if (ts > nowMs) continue;
    const iso = isoDate(ts), working = isWorkingDay(iso);
    days.push({ iso, working, w: working ? 1 : offDay });
  }
  if (!days.some((d) => d.working)) for (const d of days) d.w = 1; // only days off: a drug that is never used on one was used on these
  return { days, total: days.reduce((s, d) => s + d.w, 0) };
}

/** How a file's quantity is shared out over all the days it covers (the shares add up to 1) — for reports by day and by month. */
export const fileDayShares = (fromIso: string, toIso: string): { iso: string; share: number }[] => { const { days, total } = daysOf(fromIso, toIso, Infinity); return days.map((d) => ({ iso: d.iso, share: d.w / total })); };

/**
 * How one HOSxP file's quantity is split over the WORKING days it covers, for the per-day statistics that size the shelf
 * (peak day, 90th percentile, back-test demand series).
 *
 * The shelf is refilled on working mornings only, so what it has to survive is demand per REFILL INTERVAL: Mon–Thu are one
 * day each, but Friday's interval runs through Saturday and Sunday, and the eve of a holiday through the holiday. So a day off
 * always counts on the last working day before it, also when that day lies outside the range (a Sat–Mon file: the weekend's part
 * goes to Friday, the rest to Monday). Days after `nowMs` are not counted, and the shares always add up to 1 — the quantity is conserved.
 *
 * Returns [{ iso, share }] with shares summing to 1 (empty only when no covered day is ≤ nowMs).
 */
export function refillIntervalShares(fromIso: string, toIso: string, nowMs: number): { iso: string; share: number }[] {
  const at = new Map<string, number>(), { days, total } = daysOf(fromIso, toIso, nowMs);
  for (const d of days) {
    let iso = d.iso;
    if (!d.working) for (let ts = new Date(iso + 'T00:00:00+07:00').getTime() - DAY; !isWorkingDay(iso); ts -= DAY) iso = isoDate(ts);
    at.set(iso, (at.get(iso) ?? 0) + d.w);
  }
  return Array.from(at.entries()).sort(([a], [b]) => (a < b ? -1 : 1)).map(([iso, w]) => ({ iso, share: w / total }));
}

/** What each working day in the range used by itself, days off (`offDay`: their part of a working day, offDayWeights) left out — for the weekday pattern and the day-to-day variability, where a Friday that carries the
 * whole weekend would be structure, not a busy day. */
export function workingDayShares(fromIso: string, toIso: string, nowMs: number, offDay = OFF_DAY_WEIGHT): { iso: string; share: number }[] {
  const { days, total } = daysOf(fromIso, toIso, nowMs, offDay);
  return days.filter((d) => d.working).map((d) => ({ iso: d.iso, share: d.w / total }));
}

export interface WeekdayAverage { wd: number; avg: number; occ: number }
/** A drug's average use on each weekday Mon–Fri over `calendar` (the working days some file covered; a day without this drug counts as none used). `perDay` = its
 * own use per working day (workingDayShares). null until it was used on at least `minDays` of every weekday. */
export function weekdayAverages(perDay: ReadonlyMap<string, number>, calendar: readonly string[], minDays: number): WeekdayAverage[] | null {
  const box = [1, 2, 3, 4, 5].map((wd) => ({ wd, sum: 0, n: 0, occ: 0 }));
  for (const iso of calendar) {
    const b = box[new Date(iso + 'T12:00:00Z').getUTCDay() - 1];
    if (!b) continue;
    const q = perDay.get(iso);
    b.n++; if (q !== undefined) { b.sum += q; b.occ++; }
  }
  return box.every((b) => b.occ >= minDays) ? box.map((b) => ({ wd: b.wd, avg: b.sum / b.n, occ: b.occ })) : null;
}

// Shelf Min/Max by weekday. Owner's request: "ให้ใช้ข้อมูลว่าในแต่ละวันคลินิกใช้ยาอะไร จำนวนเท่าไรในรอบ 6 เดือนที่ผ่านมา เพื่อให้ค่า min max ในแต่ละวันมีความแม่นยำมากขึ้น".
//
// The weekly Min/Max (Med.floorMin / Med.parFloor) stays the stored setting, sized for an ordinary busy run. A drug that is clearly used more on some
// weekdays (a clinic day) also gets a weekday profile each night, from up to 6 months of HOSxP dispensing, and the Min/Max shown TODAY is the
// weekly figure scaled to the working days that are about to come: higher on the eve of the clinic, lower once it is over. Nothing here is saved on the drug
// but the profile, so the weekly update, the history of changes and a figure typed by the team are untouched.
import { missingDays, quantileLinear } from './demandWindows';
import { isWorkingDay, nextWorkingIso } from './thaiHolidays';

/** Each weekday must have been seen this often, and the differences between weekdays must be this much larger than those within one (F ratio, ~1 % by chance), the busiest day
 * being at least a fifth above the average. */
const MIN_PER_WEEKDAY = 4, MIN_F = 3.7, MIN_PEAK = 1.2;
/** Ordinary days added to every weekday's average, so four Thursdays do not weigh like twenty. */
const SHRINK = 3;
const LOOKBACK_BDAYS = 130;
/** A day's figure never strays further than this from the weekly one. */
export const DAY_LOW = 0.4, DAY_HIGH = 2;

const weekdayOf = (iso: string): number => new Date(iso + 'T12:00:00Z').getUTCDay();

/** What the nightly model adds to Med.parForecast for a drug whose weekdays clearly differ. */
export interface DayProfile {
  /** use on Monday … Friday against the drug's own average day (1 = ordinary) */
  p: number[];
  /** units used on an average Monday … Friday, for show */
  q: number[];
  /** the shelf's cover in working days, which Max is scaled over */
  cover: number;
}
/** Use on Monday … Friday (`p` against the average day, `q` in units), or null when the drug's weekdays do not clearly differ. `series` and `days` share one
 * calendar, oldest first. One freak day counts at most as the drug's 95th-percentile day. */
export function weekdayProfile(series: readonly number[], days: readonly string[]): { p: number[]; q: number[] } | null {
  const from = Math.max(0, series.length - LOOKBACK_BDAYS), raw = series.slice(from).map((v) => Math.max(0, v)), gone = missingDays(raw);
  const cap = quantileLinear(raw.filter((_, i) => !gone[i]), 0.95), box = [0, 1, 2, 3, 4].map(() => [] as number[]);
  raw.forEach((v, i) => { const b = box[weekdayOf(days[from + i] ?? '') - 1]; if (b && !gone[i]) b.push(cap > 0 ? Math.min(v, cap) : v); });
  if (box.some((b) => b.length < MIN_PER_WEEKDAY)) return null;
  const all = box.flat(), avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length, mean = avg(all);
  if (!(mean > 0)) return null;
  const between = box.reduce((s, b) => s + b.length * (avg(b) - mean) ** 2, 0) / 4, within = box.reduce((s, b) => { const m = avg(b); return s + b.reduce((t, v) => t + (v - m) ** 2, 0); }, 0) / (all.length - 5);
  if (between <= MIN_F * within) return null;
  const r = (v: number, d: number) => Math.round(v * d) / d;
  const p = box.map((b) => r((avg(b) * b.length + mean * SHRINK) / (b.length + SHRINK) / mean, 100));
  if (Math.max(...p) < MIN_PEAK) return null;
  return { p, q: box.map((b) => r(avg(b), 10)) };
}

/** The stored profile, or null when absent or malformed. */
export function dayProfileOf(v: unknown): DayProfile | null {
  const w = v as Partial<DayProfile> | null | undefined, five = (a: unknown): a is number[] => Array.isArray(a) && a.length === 5 && a.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0);
  return w && typeof w === 'object' && five(w.p) && five(w.q) && typeof w.cover === 'number' && w.cover >= 1 ? { p: w.p, q: w.q, cover: w.cover } : null;
}

/** The next `n` working days as weekdays 1 (Monday) … 5, from `iso` itself or the working day after it; public holidays are skipped. */
export function comingWeekdays(iso: string, n: number): number[] {
  const out: number[] = [];
  for (let at = isWorkingDay(iso) ? iso : nextWorkingIso(iso); out.length < n; at = nextWorkingIso(at)) out.push(weekdayOf(at));
  return out;
}
/** `n` weekdays in a row from `wd` in a week without holidays. */
export const plainWeekdays = (wd: number, n: number): number[] => Array.from({ length: n }, (_, i) => ((wd - 1 + i) % 5) + 1);

/** How much heavier (> 1) or lighter (< 1) than usual these weekdays are together. */
export function dayFactor(p: readonly number[], weekdays: readonly number[]): number {
  if (!weekdays.length) return 1;
  return Math.min(DAY_HIGH, Math.max(DAY_LOW, weekdays.reduce((s, wd) => s + (p[wd - 1] ?? 1), 0) / weekdays.length));
}

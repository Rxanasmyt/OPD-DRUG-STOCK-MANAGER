// Real-world request: "พัฒนาระบบการคำนวณ min max ของชั้นวางยา และ min par ของ substock ให้ฉลาดที่สุด ใช้งานได้จริง เหมาะสมกับประวัติการใช้ยาจริงในรพ."
// The par formula sizes stock from an AVERAGE rate × days × buffers. What actually empties a shelf is the busiest few days in a row, which an average
// cannot see for lumpy drugs. This turns each drug's real HOSxP history (by refill interval — a Fri–Sun file lands on Friday, see refillIntervals.ts)
// into "how much was used over N business days in a row, at the 95th percentile", for N = 1…20. suggestPar() then never lets the shelf Max fall
// below that figure for its own cover window, nor the shelf Min below the 2-day one.
// Checked out-of-sample on the real history (19 Oct – 8 Dec 2026, 192 drugs; stats built from the first 22 / 27 business days, replayed on the rest):
// shelf stockout days 30 → 19 and 22 → 13 (−37 % / −41 %), average shelf stock 8.3 → 9.7 / 8.8 → 10.0 days of use.
// The script scripts/recompute-usage-stats.mjs keeps a hand copy of this file (src/scriptSelectorParity.test.ts keeps them identical).

/** Windows stored: 1…DEMAND_WINDOW_MAX business days. */
export const DEMAND_WINDOW_MAX = 20;
/** Fewer business days of history than this → no figures (a percentile of a handful of windows means nothing). */
export const DEMAND_MIN_HISTORY = 20;
/** Only the most recent business days are used, so a drug's figures follow a real change in demand. 40 business days ≈ 8 weeks: 13 weeks kept
 * a busy run from the app's first weeks driving a shelf Max long after demand had settled (ACETYLCYSTEINE: Max 700 for ~60 sachets a day — the 4-day
 * figure came from early October); the out-of-sample check that justified these figures used 22–27 days of history. */
export const DEMAND_LOOKBACK_BDAYS = 40;
/** A run of at least this many business days where a normally-used drug shows (almost) nothing is missing data, not zero use — see dropDataGaps. */
export const DATA_GAP_MIN_BDAYS = 5;

/** Which days of a series are missing data rather than days without use: a stretch of DATA_GAP_MIN_BDAYS+ business days with (almost) nothing in a drug that is
 * normally dispensed on most days — in the live history, a period the HOSxP name was not matched to the drug (ACETYLCYSTEINE: 11 business days of 0 between
 * days of 60–150). Counting those as zero pulls every average and percentile down.
 * "Almost nothing" = under 10 % of its median dispensing day; "most days" = ≥ 60 % of the days outside such stretches. That alone is not enough: take the
 * quiet stretches out of a drug that is used now and then, and what is left always looks like daily use (27 Dec 2026: 17 drugs were cleaned that way,
 * one at 49 a day against 9). So a drug with more such stretches than one per ~2 months keeps them all, and a stretch only counts as missing when that
 * many quiet days in a row would happen to fewer than 1 in 200 drugs at the drug's own pace. */
export function missingDays(series: readonly number[]): boolean[] {
  const none = series.map(() => false);
  const nz = series.filter((v) => v > 0).sort((a, b) => a - b);
  if (nz.length < 5) return none;
  const tiny = nz[Math.floor(nz.length / 2)]! * 0.1;
  const runs: Array<[number, number]> = [];
  for (let i = 0; i < series.length;) {
    if (series[i]! <= tiny) { let j = i; while (j < series.length && series[j]! <= tiny) j++; if (j - i >= DATA_GAP_MIN_BDAYS) runs.push([i, j]); i = j; } else i++;
  }
  if (!runs.length || runs.length > Math.max(1, Math.floor(series.length / 40))) return none;
  const rest = series.filter((_, i) => !runs.some(([a, b]) => i >= a && i < b));
  const used = rest.filter((v) => v > tiny).length / Math.max(1, rest.length);
  if (rest.length < 5 || used < 0.6) return none;
  const gaps = runs.filter(([a, b]) => rest.length * Math.pow(1 - used, b - a) < 0.005);
  return none.map((_, i) => gaps.some(([a, b]) => i >= a && i < b));
}
/** The series without its missing days (missingDays). */
export function dropDataGaps(series: readonly number[]): number[] {
  const gone = missingDays(series);
  return series.filter((_, i) => !gone[i]);
}

/** Linear-interpolated quantile (q in 0..1). */
export function quantileLinear(values: readonly number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return 0;
  const k = (s.length - 1) * Math.min(1, Math.max(0, q));
  const f = Math.floor(k);
  return s[f]! + (s[Math.min(s.length - 1, f + 1)]! - s[f]!) * (k - f);
}

/** `series` = demand per business day, oldest first, zero days included. Returns P95 of the rolling N-day totals for N = 1…DEMAND_WINDOW_MAX
 * (rounded up to a whole unit), or null without DEMAND_MIN_HISTORY days. A window longer than the history repeats the longest available one scaled
 * by length, so the array is always complete. */
export function demandP95ByWindow(series: readonly number[]): number[] | null {
  const h = dropDataGaps(series.slice(-DEMAND_LOOKBACK_BDAYS).map((v) => Math.max(0, v)));
  if (h.length < DEMAND_MIN_HISTORY || !h.some((v) => v > 0)) return null;
  return rollingP95(h, DEMAND_WINDOW_MAX);
}

/** P95 of the rolling 1…maxW-day totals of an already-cleaned series (see demandP95ByWindow). */
export function rollingP95(h: readonly number[], maxW: number): number[] {
  const out: number[] = [];
  for (let L = 1; L <= maxW; L++) {
    if (L > h.length - 4) { out.push(Math.ceil((out[out.length - 1]! / (L - 1)) * L)); continue; }
    const sums: number[] = [];
    let run = 0;
    for (let i = 0; i < h.length; i++) { run += h[i]!; if (i >= L) run -= h[i - L]!; if (i >= L - 1) sums.push(run); }
    out.push(Math.ceil(quantileLinear(sums, 0.95) - 1e-9));
  }
  // a longer window can never need less than a shorter one
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]!);
  return out;
}

// Real-world request: "เกณฑ์ไหนถึงจะดีที่สุด" — the 90th percentile of a single business day's use (zero days included), same 40-business-day history
// as demandP95ByWindow. suggestPar() keeps a substock-backed shelf Max ≥ P90 × its cover days and Min ≥ P90 × 2: the shelf is sized as if every day
// until the next top-up were a busy one. Replayed out-of-sample on the real history (19 Oct – 8 Dec 2026, stats from the first 22 / 27 business days)
// as an extra floor on top of the existing rules: shelf stockout days 7 → 6 for drugs dispensed on ≥ 90 % of days, 22 → 12 for 50–90 %,
// 24 → 9 for 20–50 %, 51 → 43 for the rest, with fewer top-ups; shelf stock +8–27 %.
/** P90 of one business day's demand over the last DEMAND_LOOKBACK_BDAYS days, or null with less than DEMAND_MIN_HISTORY days. */
export function demandDayP90(series: readonly number[]): number | null {
  const h = dropDataGaps(series.slice(-DEMAND_LOOKBACK_BDAYS).map((v) => Math.max(0, v)));
  if (h.length < DEMAND_MIN_HISTORY || !h.some((v) => v > 0)) return null;
  return Math.ceil(quantileLinear(h, 0.9) - 1e-9);
}

// Substock: P90 of one day × 24 days overstates a long cycle (busy and quiet days cancel out): on the real history it came to 1.9 × the average
// 24-day use against 1.24 × for the busiest real 24-day stretch. The substock par is instead kept ≥ the P95 of real totals over its own cycle, which
// needs a longer history to mean anything — absent until DEMAND_LONG_MIN_HISTORY business days (~3 months).
/** Windows stored for the substock figure: 1…DEMAND_LONG_WINDOW_MAX business days. */
export const DEMAND_LONG_WINDOW_MAX = 30;
export const DEMAND_LONG_MIN_HISTORY = 60;
export const DEMAND_LONG_LOOKBACK_BDAYS = 130;
/** P95 of the rolling N-business-day totals (N = 1…DEMAND_LONG_WINDOW_MAX) over the last ~6 months, or null with under ~3 months of history. */
export function demandP95Long(series: readonly number[]): number[] | null {
  const h = dropDataGaps(series.slice(-DEMAND_LONG_LOOKBACK_BDAYS).map((v) => Math.max(0, v)));
  if (h.length < DEMAND_LONG_MIN_HISTORY || !h.some((v) => v > 0)) return null;
  return rollingP95(h, DEMAND_LONG_WINDOW_MAX);
}

/** How many of the latest business days the "recent rate" averages. */
export const RECENT_RATE_BDAYS = 10;
/** Mean demand per business day over the last RECENT_RATE_BDAYS days (zero days included), or null with less history.
 * Real-world finding: demand rose through Oct–Dec 2026 and a 30-day average under-forecast the next 10 business days by 24 % (WAPE 27.5 %);
 * taking the higher of the 30-day rate and this one cut that to 14 % (WAPE 22.6 %) — "up fast, down slowly", the same rule the par blend uses. */
export function recentDailyMean(series: readonly number[], n: number = RECENT_RATE_BDAYS): number | null {
  const v = series.map((x) => Math.max(0, x)), gone = missingDays(v), clean = v.filter((_, i) => !gone[i]);
  if (clean.length < n) return null;
  // the last n days by the calendar; days from before a gap only stand in while next to nothing is known since
  const now = v.filter((_, i) => i >= v.length - n && !gone[i]), tail = now.length >= n / 2 ? now : clean.slice(-n);
  return Math.round((tail.reduce((x, y) => x + y, 0) / tail.length) * 100) / 100;
}

/** Drops business days whose HOSxP import looks partial — fewer drugs with any dispensing than 30 % of the median day (live data: 28 Oct 2026 had
 * 10 drugs against ~140 on a normal day). Such a day is missing data, not a day of zero use; counting it as zeros lowers every average and percentile. */
export function usableCalendar(days: readonly string[], drugsPerDay: ReadonlyMap<string, number>): string[] {
  const counts = days.map((d) => drugsPerDay.get(d) ?? 0).sort((a, b) => a - b);
  if (!counts.length) return [];
  const median = counts[Math.floor(counts.length / 2)]!;
  return days.filter((d) => (drugsPerDay.get(d) ?? 0) >= median * 0.3);
}

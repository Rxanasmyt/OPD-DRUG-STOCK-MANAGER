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
/** Only the most recent business days are used, so a drug's figures follow a real change in demand. */
export const DEMAND_LOOKBACK_BDAYS = 65;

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
  const h = series.slice(-DEMAND_LOOKBACK_BDAYS).map((v) => Math.max(0, v));
  if (h.length < DEMAND_MIN_HISTORY || !h.some((v) => v > 0)) return null;
  const out: number[] = [];
  for (let L = 1; L <= DEMAND_WINDOW_MAX; L++) {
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

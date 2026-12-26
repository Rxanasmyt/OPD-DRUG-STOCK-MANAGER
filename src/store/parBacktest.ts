// Back-test of Min/Max settings against REAL dispensing history: "if this med's shelf had been run on
// Min/Max X over the last N business days, how many days would it have run out, and how much stock
// would it have sat on?" Pure functions (no Firestore) — the screen feeds them the per-day demand.
import type { Med } from '../types';
import { demandP95ByWindow, recentDailyMean, demandDayP90, demandP95Long } from '../utils/demandWindows';
import type { ParForecast } from '../utils/parModel';
import { suggestPar, parBreakdown, floorMinOf, percentile, coefficientOfVariation, usesSubstock } from './selectors';

export interface PolicyResult {
  /** business days on which demand exceeded what the shelf held */
  stockoutDays: number;
  /** units demanded but not on the shelf, total */
  shortageUnits: number;
  /** average end-of-day stock */
  avgStock: number;
  /** avgStock ÷ mean daily demand — how many days of use the shelf sat on, on average */
  daysOfCover: number;
  /** number of refills triggered */
  refills: number;
}

/** Replays `demands` (one number per business day, oldest first) on a shelf run as: start full at `max`;
 * after each day's close, if stock < `min` (and no refill is already on its way) a refill to `max` is
 * triggered, arriving at the start of the business day `leadDays` later. Assumes substock can always
 * supply the refill (this tests the SHELF's Min/Max, not the warehouse). */
export function simulateFloorPolicy(demands: readonly number[], min: number, max: number, leadDays = 1): PolicyResult {
  let stock = max;
  let pendingAt = -1;
  let stockoutDays = 0, shortageUnits = 0, stockSum = 0, refills = 0;
  for (let t = 0; t < demands.length; t++) {
    if (pendingAt === t) { stock = max; pendingAt = -1; }
    const d = Math.max(0, demands[t]);
    if (d > stock) { stockoutDays++; shortageUnits += d - stock; stock = 0; } else stock -= d;
    stockSum += stock;
    if (pendingAt === -1 && stock < min) { pendingAt = t + leadDays; refills++; }
  }
  const n = demands.length || 1;
  const mean = demands.reduce((a, b) => a + Math.max(0, b), 0) / n;
  const avgStock = stockSum / n;
  return { stockoutDays, shortageUnits, avgStock, daysOfCover: mean > 0 ? avgStock / mean : 0, refills };
}

/** Linear-interpolated quantile (q in 0..1) of a numeric sample. */
function quantileOf(values: readonly number[], q: number): number {
  const s = [...values].sort((x, y) => x - y);
  if (!s.length) return 0;
  const k = (s.length - 1) * Math.min(1, Math.max(0, q));
  const f = Math.floor(k);
  return s[f]! + ((s[Math.min(s.length - 1, f + 1)]! - s[f]!) * (k - f));
}
function rollingSums(d: readonly number[], len: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + len <= d.length; i++) { let t = 0; for (let j = i; j < i + len; j++) t += Math.max(0, d[j]!); out.push(t); }
  return out;
}

/** "Data-driven" Min/Max straight from the real per-business-day demand history — no multiplier stack:
 *  Max = the `quantile` (default 98th) of EVERY rolling `coverDays`-business-day total in the last `window` days
 *        (zero days included, so lumpy / intermittent drugs and weekday spikes are priced in by what actually happened);
 *        never below the plain average need over the cover window.
 *  Min = the 95th percentile of a 2-day total (today + the overnight refill gap), kept strictly below Max.
 * Returns null without enough history (< 20 business days) or without any demand. Used here as a CANDIDATE to compare
 * against suggestPar() on real history (see the back-test tab) — it does not feed the live suggestions. */
export function empiricalPar(train: readonly number[], coverDays: number, opts: { quantile?: number; window?: number } = {}): { min: number; max: number } | null {
  const q = opts.quantile ?? 0.98;
  const h = train.slice(-(opts.window ?? 90));
  if (h.length < 20) return null;
  const mean = h.reduce((a, b) => a + Math.max(0, b), 0) / h.length;
  if (!(mean > 0)) return null;
  const len = Math.max(1, Math.round(coverDays));
  const max = Math.max(1, Math.ceil(Math.max(quantileOf(rollingSums(h, len), q), mean * len)));
  const min = Math.min(max - 1, Math.ceil(quantileOf(rollingSums(h, 2), 0.95)));
  return { min: Math.max(0, min), max };
}

export type BacktestVerdict = 'short' | 'excess' | 'ok';

export interface BacktestRow {
  med: Med;
  basis: 'out-of-sample' | 'in-sample';
  testDays: number;
  meanDemand: number;
  demandDays: number;
  current: { min: number; max: number; result: PolicyResult };
  suggested: { min: number; max: number; result: PolicyResult } | null;
  /** what the rules used before the nightly model (3.424) would have set — for old-vs-new on real history; null when the suggestion comes from those rules itself */
  suggestedLegacy: { min: number; max: number; result: PolicyResult } | null;
  /** the data-driven candidate (empiricalPar) replayed on the same test days — null without enough history */
  empirical: { min: number; max: number; result: PolicyResult } | null;
  verdict: BacktestVerdict;
}

const BDAYS_PER_MONTH = 21; // ≈ business days in 30 calendar days
/** Fewest business days to learn from before the test window; with less, the suggestion is judged on the days it learnt from (and flagged). */
export const BACKTEST_MIN_TRAIN = 30;

/** Rebuilds the usage statistics suggestPar() reads, from a slice of demand history. */
function statsFrom(train: readonly number[]): Pick<Med, 'used30' | 'usedPrev30' | 'peakDayQty' | 'peakDayP90Qty' | 'usageCv' | 'demandP95ByWindow' | 'recentDailyRate' | 'demandDayP90' | 'demandP95Long'> {
  const last = train.slice(-BDAYS_PER_MONTH);
  const prev = train.slice(-2 * BDAYS_PER_MONTH, -BDAYS_PER_MONTH);
  const sum = (a: readonly number[]) => a.reduce((x, y) => x + Math.max(0, y), 0);
  // Same population the app's own stats use: only days the drug actually moved.
  const days = train.filter((v) => v > 0);
  const p90 = days.length ? Math.round(percentile(days, 0.9)) : 0;
  const cv = days.length >= 2 ? Math.round(coefficientOfVariation(days.map((v) => Math.min(v, p90))) * 1000) / 1000 : undefined;
  return {
    used30: Math.round(sum(last)), usedPrev30: prev.length === BDAYS_PER_MONTH ? Math.round(sum(prev)) : 0, // half a month before it would read as a quiet month
    peakDayQty: days.length ? Math.round(Math.max(...days)) : undefined,
    peakDayP90Qty: days.length ? p90 : undefined,
    usageCv: cv,
    demandP95ByWindow: demandP95ByWindow(train) ?? undefined,
    recentDailyRate: recentDailyMean(train) ?? undefined,
    // the daily-P90 shelf floor and the substock-cycle floor (3.365) — without them the back-test replayed an older rule than the live one
    demandDayP90: demandDayP90(train) ?? undefined,
    demandP95Long: demandP95Long(train) ?? undefined,
  } as Pick<Med, 'used30' | 'usedPrev30' | 'peakDayQty' | 'peakDayP90Qty' | 'usageCv' | 'demandP95ByWindow' | 'recentDailyRate' | 'demandDayP90' | 'demandP95Long'>;
}

/** Whether a history of `days` business days leaves enough to learn from before a test window of `testDays`. */
export const learnsBefore = (days: number, testDays: number): boolean => days >= testDays + BACKTEST_MIN_TRAIN;

/** Back-tests one med. With enough history the suggestion is built ONLY from the days before the test
 * window (out-of-sample — an honest "would have worked"); otherwise the suggestion uses the stats from the
 * whole series and the test window is all of it (in-sample, flagged — flattering to the suggestion). */
export function backtestMed(
  med: Med, demand: readonly number[],
  opts: { testDays: number; floorCoverDays: number; subCoverDays: number; leadDays?: number; /** the model's forecast from the same training days (utils/parModel.ts forecastsFor) */ forecast?: ParForecast | undefined },
): BacktestRow | null {
  if (!usesSubstock(med) || !(med.parFloor > 0) || demand.length < 15) return null;
  const lead = opts.leadDays ?? 1;
  const outOfSample = learnsBefore(demand.length, opts.testDays);
  const test = outOfSample ? demand.slice(-opts.testDays) : demand;
  const train = outOfSample ? demand.slice(0, demand.length - opts.testDays) : demand;
  const stats = statsFrom(train);
  const pseudo = { ...med, ...stats, recentStockoutDays30: undefined, parForecast: opts.forecast } as Med;
  const sug = suggestPar(pseudo, opts.floorCoverDays, opts.subCoverDays);
  const lg = opts.forecast ? parBreakdown(pseudo, opts.floorCoverDays, opts.subCoverDays, { withoutModel: true }) : null;
  const suggestedLegacy = lg ? { min: lg.min, max: lg.floor, result: simulateFloorPolicy(test, lg.min, lg.floor, lead) } : null;
  const curMin = floorMinOf(med);
  const current = { min: curMin, max: med.parFloor, result: simulateFloorPolicy(test, curMin, med.parFloor, lead) };
  const suggested = sug ? { min: sug.min, max: sug.floor, result: simulateFloorPolicy(test, sug.min, sug.floor, lead) } : null;
  const emp = empiricalPar(train, opts.floorCoverDays);
  const empirical = emp ? { min: emp.min, max: emp.max, result: simulateFloorPolicy(test, emp.min, emp.max, lead) } : null;
  const meanDemand = test.reduce((a, b) => a + Math.max(0, b), 0) / test.length;
  const r = current.result;
  const shortPct = meanDemand > 0 ? r.shortageUnits / (meanDemand * test.length) : 0;
  const verdict: BacktestVerdict = r.stockoutDays >= 2 || shortPct >= 0.02 ? 'short'
    : r.daysOfCover > 2.5 * opts.floorCoverDays && meanDemand > 0 ? 'excess' : 'ok';
  return { med, basis: outOfSample ? 'out-of-sample' : 'in-sample', testDays: test.length, meanDemand, demandDays: test.filter((v) => v > 0).length, current, suggested, suggestedLegacy, empirical, verdict };
}

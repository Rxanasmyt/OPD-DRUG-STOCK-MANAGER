// Real-world request: "สร้างระบบ min max ที่มีประสิทธิภาพ ดีที่สุด จากข้อมูลที่มีอยู่ และข้อมูลต่อไปในอนาคต". One model for every Min/Max, made each night from
// what HOSxP really dispensed, and corrected by its own misses:
//
//   shelf Min   what a busy run of 2 business days uses          (P90, class C P95)
//   shelf Max   what a busy run of the shelf's cover days uses   (P95, class C P98)
//   substock    rate × cover + z × spread × √cover, the rate being the highest of the last 10 / 20 / 40 business days: up fast, down slowly
//
// Classes: A = the few expensive, fast-moving drugs that make up 70 % of the money used, B = the next 22 %, C = the many cheap ones. An extra box of a C drug
// costs next to nothing, so C drugs get the widest buffer and A drugs the narrowest; a high-alert drug is never treated as A.
//
// It gets better as history grows, without anyone touching it:
//   memory  busy runs are read from up to 6 months; when the last 2 months run higher than that, the whole pattern is lifted with them (at most ×1.5)
//   k       (shelf) every night it looks at what it would have said on each of the last days and what then happened; when drugs of the same kind (by how
//           often they are dispensed) went over it, the whole kind is raised by exactly that much, at most ×1.6
//   own     (substock) from 40 business days on, the busiest real requisition cycles of the drug itself gradually replace the formula — 90 % at ~5 months
//
// Replayed on the real history (193 drugs with a substock, 6 Nov – 24 Dec 2026, only data known that day, whole chain on the real requisition days):
//                                      shelf stockouts   shelf and substock empty   shelf stock   substock
//   the rules before (3.423)                 39                    11                  206k         509k
//   this model (3.425)                       15                     2                  203k         519k
//   and a steadier correction (3.429)        13                     2                  200k         523k
// Drugs without a substock (64): 32 → 24 stockouts, 205k → 198k. With emergency requisitions allowed: 75 → 33 of them. Same direction in six reshuffled histories (30 → 19, 32 → 16), with 1 of 5 morning refills
// skipped and with goods arriving after 10 days instead of 6. Six simulated months ahead, half the drugs each: demand as now 23 → 25 stockouts with 8 % less
// stock, slow growth 35 → 32 with 9 % less, slow waves 78 → 47, a sudden +50 % 51 → 51, a 4-week epidemic 63 → 56 — in those last two the substock
// ran empty a little more often than with the old rules (8 → 12, 17 → 24): a shock is what emergency requisitions are for.
// The real history is still short (58 business days, four requisitions): the class limits, percentiles and z are deliberately round numbers, not the
// best-scoring ones. Runs in scripts/recompute-usage-stats.mjs (bundled from this file); parBreakdown() reads the result from Med.parForecast.
import { missingDays, quantileLinear, usableCalendar, DEMAND_LOOKBACK_BDAYS, DEMAND_MIN_HISTORY } from './demandWindows';
import { isWorkingDay } from './thaiHolidays';
import type { DayProfile } from './dayPar';

export type ValueClass = 'A' | 'B' | 'C';
/** What the model stores on a drug (Med.parForecast). All figures in the drug's own unit, per business day. */
export interface ParForecast {
  cls: ValueClass;
  /** what a busy 2-business-day run uses → shelf Min */
  min: number;
  /** what a busy run of 1…SHELF_WINDOWS business days uses → shelf Max for that cover */
  max: number[];
  /** use per business day (highest of the last 10 / 20 / 40 days), its day-to-day spread, and how many spreads are kept on top over a requisition cycle */
  rate: number; sd: number; z: number;
  /** what a busy requisition cycle of `w` business days uses → substock Max; `own` = share of it read from the drug's own past cycles (0…0.9), the rest from rate, sd and z */
  cycle: { w: number; need: number; own: number };
  /** business days the figures come from */
  days: number;
  /** only for a drug clearly used more on some weekdays (utils/dayPar.ts): what turns the weekly shelf Min/Max into today's */
  wd?: DayProfile;
}
export interface ParModelDrug { id: string; price: number; highAlert: boolean; hasSubstock: boolean; /** demand per business day, oldest first, zero days included, same calendar for every drug */ series: readonly number[] }
export interface ParModelInfo {
  /** business days of history, drugs with a forecast */
  days: number; drugs: number;
  /** correction learnt for the shelf Max of the current cover, by how often a drug is dispensed: rarely … every day */
  k: [number, number, number, number];
  /** the last weeks, forecast with only what was known then: how often the shelf Max / the substock Max would have been enough */
  check: { shelf: { n: number; ok: number }; sub: { n: number; ok: number } } | null;
  /** when it ran (added by scripts/par-model.mjs) */
  at?: number;
}
/** meta/settings.parModel as read back, or null when absent or malformed. */
export function parModelInfoOf(v: unknown): ParModelInfo | null {
  const r = v as Partial<ParModelInfo> | null | undefined, num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  if (!r || typeof r !== 'object' || !num(r.days) || !num(r.drugs) || !Array.isArray(r.k) || r.k.length !== 4 || !r.k.every(num)) return null;
  const box = (b: unknown) => { const x = b as { n?: unknown; ok?: unknown } | null | undefined; return x && num(x.n) && num(x.ok) ? { n: x.n, ok: x.ok } : { n: 0, ok: 0 }; };
  return { days: r.days, drugs: r.drugs, k: r.k, check: r.check && typeof r.check === 'object' ? { shelf: box(r.check.shelf), sub: box(r.check.sub) } : null, ...(num(r.at) ? { at: r.at } : {}) };
}

export const SHELF_WINDOWS = 10;
export const MIN_WINDOW = 2;
const Q_MIN: Record<ValueClass, number> = { A: 0.9, B: 0.9, C: 0.95 };
const Q_MAX: Record<ValueClass, number> = { A: 0.95, B: 0.95, C: 0.98 };
const NORMAL: Record<number, number> = { 0.9: 1.282, 0.95: 1.645, 0.98: 2.054 };
const Q_CYCLE: Record<ValueClass, number> = { A: 0.9, B: 0.95, C: 0.98 };
/** Buffer over a requisition cycle, in spreads; the same for a substock and for a shelf with nothing behind it. Until Jan 2027 a substock had half a spread less in A and B.
 * The owner chose the wider one: replayed on the real history and three reshuffled ones, about 17 % fewer days short and 24 % fewer with an empty substock for about 7 % more stock. */
export const Z_CYCLE: Record<ValueClass, number> = { A: 1, B: 2, C: 3 };
/** The drug's own past cycles count from this many clean business days on, and at most this much. */
const OWN_FROM = 40, OWN_FULL_DAYS = 80, OWN_MAX = 0.9;
/** Memory for busy runs and spread: ~6 months. */
export const MODEL_LOOKBACK_BDAYS = 130;
/** The last 2 months running above the long memory lift its pattern by up to this much. */
const LIFT_MAX = 1.5;
const K_MAX = 1.6;
/** Never more than this many times the busiest run on record. Without it a drug used twice in three months got a Max of twice anything it ever needed
 * (30 against a busiest run of 14), and the substock cost 5 % more for the same stockouts. */
export const CAP_SHELF = 1.5, CAP_CYCLE = 2, CAP_CYCLE_DIRECT = 2.5;
/** Origins (business days) the shelf correction looks back over, and the least number of misses/hits it needs. Ten made the correction of a whole kind of drug
 * jump with one busy week and fall again two weeks later (49 drugs' Max went up on 28 December and back in January); see autoPar.ts for the replay. */
const K_LOOK = 20, K_MIN_N = 30;
/** Earliest day a past forecast is made from: fewer days of history say nothing. */
const FIRST_ORIGIN = 12;
/** Days left once a stretch without data is taken out (dropDataGaps). */
const MIN_CLEAN_DAYS = 10;
const CLASS_A = 0.7, CLASS_B = 0.92;

const sum = (a: readonly number[]) => { let s = 0; for (const v of a) s += v; return s; };
const mean = (a: readonly number[]) => (a.length ? sum(a) / a.length : 0);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
interface Stat { mu: number; sd: number; rate: number; lift: number; used: number; h: number[] }
/** Totals of every run of `w` days in a row. */
const runsOf = (h: readonly number[], w: number): number[] => { const out: number[] = []; for (let i = 0, s = 0; i < h.length; i++) { s += h[i]!; if (i >= w) s -= h[i - w]!; if (i >= w - 1) out.push(s); } return out; };

/** Forecasts seen from the end of day `end` (exclusive) of the shared calendar. Keeps what it worked out, so past origins are cheap. */
class Seen {
  private stats = new Map<string, Stat>();
  private est = new Map<string, number>();
  constructor(readonly drugs: readonly ParModelDrug[]) {}
  stat(d: ParModelDrug, end: number): Stat {
    const key = d.id + '|' + end;
    let s = this.stats.get(key);
    if (!s) {
      const raw = d.series.slice(Math.max(0, end - MODEL_LOOKBACK_BDAYS), end).map((v) => Math.max(0, v)), gone = missingDays(raw), h = raw.filter((_, i) => !gone[i]);
      // the last n days by the calendar, without the missing ones: days from before a gap are not "recent" just because nothing is known since
      const last = (n: number) => { const from = Math.max(0, raw.length - n), k = raw.filter((_, i) => i >= from && !gone[i]); return k.length >= Math.min(5, raw.length) ? mean(k) : null; };
      const mu = mean(h), recent = last(DEMAND_LOOKBACK_BDAYS) ?? mean(h.slice(-10));
      s = { h, mu, sd: Math.sqrt(mean(h.map((v) => (v - mu) ** 2))), rate: Math.max(recent, last(10) ?? 0, last(20) ?? 0), lift: mu > 0 ? clamp(recent / mu, 1, LIFT_MAX) : 1, used: h.length ? h.filter((v) => v > 0).length / h.length : 0 };
      this.stats.set(key, s);
    }
    return s;
  }
  /** What a busy run of `w` days uses: halfway between the drug's own percentile (sees its real lumps) and the one its mean and spread give (steadier on few days). */
  busy(d: ParModelDrug, end: number, w: number, q: number): number {
    const key = [d.id, end, w, q].join('|');
    let v = this.est.get(key);
    if (v === undefined) {
      const { h, mu, sd, lift } = this.stat(d, end), runs = runsOf(h, w);
      v = (lift * ((runs.length > 3 ? quantileLinear(runs, q) : mu * w * 1.5) + mu * w + NORMAL[q]! * sd * Math.sqrt(w))) / 2;
      this.est.set(key, v);
    }
    return v;
  }
  /** 0 = dispensed on under a fifth of the days … 3 = (nearly) every day */
  kind(d: ParModelDrug, end: number): 0 | 1 | 2 | 3 { const f = this.stat(d, end).used; return f >= 0.85 ? 3 : f >= 0.5 ? 2 : f >= 0.2 ? 1 : 0; }
  classes(end: number): Map<string, ValueClass> {
    const v = this.drugs.map((d) => ({ d, baht: this.stat(d, end).mu * (d.price > 0 ? d.price : 0) })).sort((a, b) => b.baht - a.baht);
    const total = v.reduce((s, x) => s + x.baht, 0);
    let s = 0;
    return new Map(v.map(({ d, baht }) => { const c: ValueClass = !(baht > 0) ? 'C' : s < CLASS_A * total ? (d.highAlert ? 'B' : 'A') : s < CLASS_B * total ? 'B' : 'C'; s += baht; return [d.id, c]; }));
  }
  private ks = new Map<string, number>();
  /** How far drugs of this kind really went over the model's own figure lately (≥ 1). */
  k(end: number, w: number, q: number, kind: number): number {
    const key = [end, w, q, kind].join('|');
    let k = this.ks.get(key);
    if (k === undefined) {
      const over: number[] = [];
      for (const d of this.drugs) for (let o = Math.max(FIRST_ORIGIN, end - w - K_LOOK + 1); o + w <= end; o++) {
        if (this.kind(d, o) !== kind) continue;
        const f = this.busy(d, o, w, q);
        if (f > 0) over.push(sum(d.series.slice(o, o + w)) / f);
      }
      k = over.length >= K_MIN_N ? clamp(quantileLinear(over, q), 1, K_MAX) : 1;
      this.ks.set(key, k);
    }
    return k;
  }
  /** The busiest run of `w` days on record. */
  top(d: ParModelDrug, end: number, w: number): number { const { h, lift } = this.stat(d, end); return lift * runsOf(h, Math.min(w, h.length)).reduce((a, b) => Math.max(a, b), 0); }
  /** What a busy requisition cycle of `W` business days uses. */
  cycle(d: ParModelDrug, end: number, W: number, c: ValueClass, z: number): ParForecast['cycle'] {
    const s = this.stat(d, end), runs = runsOf(s.h, W), own = runs.length < 4 ? 0 : clamp((s.h.length - OWN_FROM) / OWN_FULL_DAYS, 0, OWN_MAX);
    const plain = s.rate * W + z * s.sd * Math.sqrt(W), need = own > 0 ? own * s.lift * quantileLinear(runs, Q_CYCLE[c]) + (1 - own) * plain : plain;
    const cap = Math.max(s.rate * W, (d.hasSubstock ? CAP_CYCLE : CAP_CYCLE_DIRECT) * this.top(d, end, W));
    return { w: W, need: Math.ceil(Math.min(need, cap) - 1e-9), own: Math.round(own * 100) / 100 };
  }
  forecast(end: number, W: number): Map<string, ParForecast> {
    const cls = this.classes(end), out = new Map<string, ParForecast>();
    if (end < DEMAND_MIN_HISTORY) return out;
    for (const d of this.drugs) {
      const s = this.stat(d, end);
      if (!(s.mu > 0) || s.h.length < MIN_CLEAN_DAYS) continue;
      const c = cls.get(d.id)!, kind = this.kind(d, end), z = Z_CYCLE[c];
      const max: number[] = [];
      const run = (w: number, q: number) => Math.ceil(Math.min(CAP_SHELF * this.top(d, end, w), this.busy(d, end, w, q) * this.k(end, w, q, kind)) - 1e-9);
      for (let w = 1; w <= SHELF_WINDOWS; w++) max.push(Math.max(max[w - 2] ?? 0, run(w, Q_MAX[c])));
      const min = run(MIN_WINDOW, Q_MIN[c]);
      out.set(d.id, { cls: c, min, max, rate: Math.round(s.rate * 1000) / 1000, sd: Math.round(s.sd * 1000) / 1000, z, cycle: this.cycle(d, end, W, c, z), days: s.h.length });
    }
    return out;
  }
}

/** Units a busy requisition cycle of `W` business days uses. For a cover other than the one the model ran with (changed today in the settings) the figure of the
 * night is carried over in proportion to the formula, so its cap and the drug's own past cycles still count: the formula alone gave 20 of 263 drugs up to twice
 * what the next night made of them, right when somebody pressed "use all suggestions". Shorter covers shrink a capped figure by less, never leaving it short. */
export const cycleNeed = (f: Pick<ParForecast, 'rate' | 'sd' | 'z' | 'cycle'>, W: number): number => {
  if (f.cycle.w === W) return f.cycle.need;
  const plain = (w: number) => f.rate * w + f.z * f.sd * Math.sqrt(w), then = plain(f.cycle.w), now = plain(W);
  if (!(then > 0) || !(f.cycle.need > 0)) return Math.ceil(now - 1e-9);
  const r = now / then, capped = f.cycle.need < then - 1;
  return Math.ceil((capped ? Math.min(now, f.cycle.need * (r < 1 ? Math.sqrt(r) : r)) : f.cycle.need * r) - 1e-9);
};
/** Business days in `calendarDays` of cover. */
export const businessDaysIn = (calendarDays: number): number => Math.max(1, Math.round((calendarDays * 5) / 7));
/** What a busy run of `days` business days uses, for any cover the settings allow. */
export const shelfNeed = (f: Pick<ParForecast, 'max'>, days: number): number => { const n = f.max.length, d = Math.max(1, Math.round(days)); return d <= n ? f.max[d - 1]! : (f.max[n - 1]! * d) / n; };

/** One calendar for every drug, from what each used per weekday (`perDrug`: key → ISO date → units, weekend days already on their Friday, see refillIntervals.ts):
 * working days from the first file to the last. Nobody refills on a public holiday, so its use counts on the working day before it; a day without a
 * file, or with a partial one, is left out — it is missing, not zero use. */
export function modelSeries(perDrug: ReadonlyMap<string, ReadonlyMap<string, number>>): { days: string[]; seriesOf: (key: string) => number[] } {
  const all = new Set<string>();
  perDrug.forEach((m) => m.forEach((_, iso) => all.add(iso)));
  const isos = [...all].sort(), cal: string[] = [];
  if (isos.length) for (let t = Date.parse(isos[0]! + 'T00:00:00Z'); ; t += 86400000) { const iso = new Date(t).toISOString().slice(0, 10); if (iso > isos[isos.length - 1]!) break; if (isWorkingDay(iso)) cal.push(iso); }
  const place = new Map<string, string>();
  for (const iso of isos) { let at = cal[0]; for (const d of cal) { if (d > iso) break; at = d; } if (at) place.set(iso, at); }
  const folded = new Map<string, Map<string, number>>(), drugsOn = new Map<string, number>();
  perDrug.forEach((m, key) => {
    const f = new Map<string, number>();
    m.forEach((q, iso) => { const at = place.get(iso); if (at) f.set(at, (f.get(at) ?? 0) + q); });
    f.forEach((q, iso) => { if (q > 0) drugsOn.set(iso, (drugsOn.get(iso) ?? 0) + 1); });
    folded.set(key, f);
  });
  const days = usableCalendar(cal, drugsOn);
  return { days, seriesOf: (key) => { const f = folded.get(key); return days.map((d) => Math.max(0, f?.get(d) ?? 0)); } };
}

/** The forecasts alone, as they would have been made from these series. */
export const forecastsFor = (drugs: readonly ParModelDrug[], subDays: number): Map<string, ParForecast> => new Seen(drugs).forecast(drugs.reduce((m, d) => Math.max(m, d.series.length), 0), businessDaysIn(subDays));

const CHECK_WEEKS = 4;
/** Figures for every drug from the whole history, and how the model did on the last weeks. `floorDays` business days of shelf cover, `subDays` calendar days of requisition cover. */
export function buildParModel(drugs: readonly ParModelDrug[], floorDays: number, subDays: number): { forecasts: Map<string, ParForecast>; info: ParModelInfo } {
  const seen = new Seen(drugs), end = drugs.reduce((m, d) => Math.max(m, d.series.length), 0), W = businessDaysIn(subDays), F = Math.max(1, Math.round(floorDays));
  const forecasts = seen.forecast(end, W);
  const check = { shelf: { n: 0, ok: 0 }, sub: { n: 0, ok: 0 } };
  const score = (days: number, box: { n: number; ok: number }, need: (f: ParForecast) => number, only: (d: ParModelDrug) => boolean) => {
    for (let j = 0; j < CHECK_WEEKS; j++) {
      const o = end - days - j * 5;
      if (o < DEMAND_MIN_HISTORY) break;
      const then = seen.forecast(o, W);
      for (const d of drugs) { const f = then.get(d.id); if (f && only(d)) { box.n++; if (sum(d.series.slice(o, o + days)) <= need(f) + 1e-9) box.ok++; } }
    }
  };
  score(F, check.shelf, (f) => shelfNeed(f, F), (d) => d.hasSubstock);
  score(W, check.sub, (f) => cycleNeed(f, W), () => true);
  const q = Q_MAX.B, w = Math.min(SHELF_WINDOWS, F), r = (v: number) => Math.round(v * 100) / 100;
  return { forecasts, info: { days: end, drugs: forecasts.size, k: [0, 1, 2, 3].map((x) => r(seen.k(end, w, q, x))) as ParModelInfo['k'], check: check.shelf.n ? check : null } };
}

// How well Min/Max really did, week by week: kept so that anybody can look back and present it. Every Monday the Max that is set then is remembered; once the days
// after it are dispensed, each run of days a Max has to last (4 working days for the shelf, a requisition cycle for the substock) is compared with it. Written each
// night by scripts/par-history.mjs into one small document (meta/parHistory), read once by the reports. Pure: no reading, no writing.
import { businessDaysIn } from './parModel';
import type { ParAdjustmentRecord } from '../types';

export interface ParWeek {
  /** the Monday */ w: string;
  /** [runs the Max was enough for, all runs that used something] */ shelf: [number, number]; sub: [number, number];
  /** what every shelf / substock filled to its Max would be worth, baht */ value: [number, number];
}
/** drug → [shelf Max, substock Max] */
export type MaxSnapshot = Record<string, [number, number]>;
export interface ParHistory {
  weeks: ParWeek[];
  /** Monday → what was set then, for the weeks that can still change (their last runs are not over) */ max: Record<string, MaxSnapshot>;
  /** first week remembered at the time; the ones before it were worked out from the change records */ since: string;
}
export interface HistoryDrug { id: string; price: number; hasSubstock: boolean; /** same length as `days` */ series: readonly number[] }

const DAY = 86400000, KEEP = 8;
export const mondayOf = (iso: string): string => { const t = Date.parse(iso + 'T00:00:00Z'); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); };

/** One week: the runs that begin on its days and are over. */
export function parWeek(w: string, max: MaxSnapshot, days: readonly string[], drugs: readonly HistoryDrug[], floorDays: number, subDays: number): ParWeek {
  const F = Math.max(1, Math.round(floorDays)), C = businessDaysIn(subDays), out: ParWeek = { w, shelf: [0, 0], sub: [0, 0], value: [0, 0] };
  const starts = days.flatMap((d, i) => (mondayOf(d) === w ? [i] : []));
  const runs = (s: readonly number[], n: number, cap: number, t: [number, number]) => {
    for (const i of starts) { if (i + n > days.length) continue; let q = 0; for (let k = i; k < i + n; k++) q += s[k] ?? 0; if (q > 1e-9) { t[1]++; if (q <= cap + 1e-6) t[0]++; } }
  };
  for (const d of drugs) {
    const m = max[d.id]; if (!m) continue;
    out.value[0] += m[0] * d.price; if (d.hasSubstock) out.value[1] += m[1] * d.price;
    if (!(m[0] > 0)) continue; // no Max yet is said elsewhere
    runs(d.series, d.hasSubstock ? F : C, m[0], out.shelf); // a shelf without a substock lives through the whole cycle
    if (d.hasSubstock && m[1] > 0) runs(d.series, C, m[1], out.sub);
  }
  out.value = [Math.round(out.value[0]), Math.round(out.value[1])];
  return out;
}

export interface NightInput { /** Monday of tonight */ week: string; /** what is set now */ now: MaxSnapshot; /** the weekly update has just changed it */ changed: boolean; days: readonly string[]; drugs: readonly HistoryDrug[]; floorDays: number; subDays: number }
/** The document after tonight. Weeks whose snapshot is gone stay as they were stored. */
export function nextParHistory(old: ParHistory | null, x: NightInput): ParHistory {
  const max: ParHistory['max'] = { ...old?.max };
  if (!max[x.week] || x.changed) max[x.week] = x.now;
  const kept = Object.keys(max).sort(), done = new Map((old?.weeks ?? []).map((k) => [k.w, k]));
  for (const w of kept) done.set(w, parWeek(w, max[w]!, x.days, x.drugs, x.floorDays, x.subDays));
  return { weeks: [...done.values()].sort((a, b) => (a.w < b.w ? -1 : 1)).slice(-110), max: Object.fromEntries(kept.slice(-KEEP).map((w) => [w, max[w]!])), since: old?.since ?? x.week };
}

/** What was set at `ts`: the change that came next says what it found. A change typed by hand in the drug's own page left no record, so this is as good as the records are. */
export function maxAt(changes: readonly ParAdjustmentRecord[], now: MaxSnapshot, ts: number): MaxSnapshot {
  const next = new Map<string, ParAdjustmentRecord>();
  for (const c of changes) if (c.adjustedAt > ts && !((next.get(c.medId)?.adjustedAt ?? Infinity) <= c.adjustedAt)) next.set(c.medId, c);
  return Object.fromEntries(Object.entries(now).map(([id, m]) => { const c = next.get(id); return [id, c ? [c.beforeFloor, c.beforeSub] : m]; }));
}
/** The weeks before the first night, from the change records. */
export function seedParHistory(changes: readonly ParAdjustmentRecord[], x: NightInput): ParHistory {
  const max = Object.fromEntries([...new Set(x.days.map(mondayOf))].filter((w) => w < x.week).map((w) => [w, maxAt(changes, x.now, Date.parse(w + 'T08:00:00+07:00'))]));
  return nextParHistory({ weeks: [], max, since: x.week }, x);
}

export interface PeriodFit { /** 0–100, one decimal */ shelfPct: number | null; subPct: number | null; weeks: number }
/** The weeks that begin in [from, to] taken together. */
export function fitOfPeriod(weeks: readonly ParWeek[], from: string, to: string): PeriodFit {
  const mine = weeks.filter((k) => k.w >= from && k.w <= to), sum = (f: (k: ParWeek) => number) => mine.reduce((n, k) => n + f(k), 0), pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
  return { shelfPct: pct(sum((k) => k.shelf[0]), sum((k) => k.shelf[1])), subPct: pct(sum((k) => k.sub[0]), sum((k) => k.sub[1])), weeks: mine.filter((k) => k.shelf[1] > 0).length };
}

const pair = (v: unknown): [number, number] => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && isFinite(n)) ? [v[0] as number, v[1] as number] : [0, 0]);
/** meta/parHistory as it is stored: the snapshots as one string (as a map each drug would be an index entry), pairs as text because Firestore holds no list in a list. */
export const packParHistory = (h: ParHistory): { weeks: string; max: string; since: string } => ({ weeks: JSON.stringify(h.weeks), max: JSON.stringify(h.max), since: h.since });
export function readParHistory(raw: unknown): ParHistory | null {
  const d = raw as { weeks?: unknown; max?: unknown; since?: unknown } | null | undefined;
  if (!d || typeof d.weeks !== 'string' || typeof d.since !== 'string') return null;
  try {
    const weeks = (JSON.parse(d.weeks) as { w?: unknown; shelf?: unknown; sub?: unknown; value?: unknown }[]).flatMap((k) => (typeof k.w === 'string' ? [{ w: k.w, shelf: pair(k.shelf), sub: pair(k.sub), value: pair(k.value) }] : []));
    return { weeks, max: typeof d.max === 'string' ? (JSON.parse(d.max) as ParHistory['max']) : {}, since: d.since };
  } catch { return null; }
}

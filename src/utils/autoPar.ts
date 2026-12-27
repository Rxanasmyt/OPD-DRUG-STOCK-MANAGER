// Real-world request: "อยากให้ min max อัพเดตโดยอัตโนมัติ โดยที่ไม่ต้องมานั่งกดค่าแนะนำ". Once a week scripts/recompute-usage-stats.mjs applies the suggested
// Min/Max/par by these rules, right after it has refreshed the usage figures (so it runs whether or not anyone opens the app).
//
// Why weekly, and why up at 10 % but down only at 35 %: replayed day by day with today's model (parModel.ts) on the real history and three reshuffled ones
// (190 drugs with a substock, 33 working days each, figures always taken from data known that day), all four together:
//                                                      shelf empty   changes   Max that turned back within weeks   shelf + substock
//   down at 25 %, correction from the last 10 days         61          2153                 279                      100 %
//   down at 25 %, correction from the last 20 days         52          1904                 145                      100.2 %
//   these rules (down at 35 %, 20 days)                    45          1404                  21                      101 %
// Six simulated months ahead, half the drugs (as now, slow growth, a sudden +50 %, slow waves, a 4-week epidemic, a drop of 40 %): 144 → 126 empty shelves
// and 3239 → 2085 changes for 1.9 % more stock; only the slow waves were a little worse (14 → 17).
// Earlier replays: set once and never changed 39 empty shelves against 26, every day at any difference 28 with 430 changes a week.
// A shelf that is short costs an emergency requisition; one a little full costs shelf space — so figures go up quickly and come down slowly, and the small
// week-to-week wobble (1–5 % on most drugs) is left alone. Mondays: the figures are fresh before the 1st- and 3rd-week requisitions.
import type { AutoParRun, Med } from '../types';
import { parBreakdown, floorMinOf, isOnStockHold, usesSubstock, HISTORY_MIN_CAP } from '../store/selectors';
import { isWorkingDay } from './thaiHolidays';

const DAY = 86400000, BKK = 7 * 3600000;
export const AUTO_PAR_UP = 0.1;
export const AUTO_PAR_DOWN = 0.35;
/** One week never moves a figure further than this: a bigger jump is as likely a wrong HOSxP match as real demand, and the next week continues it if it is real. */
export const AUTO_PAR_MAX_RISE = 2;
export const AUTO_PAR_MAX_FALL = 0.5;
/** Dispensed on fewer days than this in the last 30: too little to lower a Max the team chose. */
export const AUTO_PAR_MIN_DAYS_TO_LOWER = 4;

/** adjustedBy on the records the weekly run writes. */
export const AUTO_PAR_BY = 'ระบบอัตโนมัติ';

export interface ParNumbers { floorMin: number; parFloor: number; parSub: number }
export interface AutoParChange { med: Med; before: ParNumbers; after: ParNumbers; /** held back by the one-week limit */ limited: boolean }

/** What this week's run changes on one drug, or null. */
export function autoParChange(m: Med, floorCoverDays: number, subCoverDays: number): AutoParChange | null {
  if (!m.active || m.parLocked || isOnStockHold(m) || !m.demandP95ByWindow) return null;
  const b = parBreakdown(m, floorCoverDays, subCoverDays);
  if (!b) return null;
  const mayLower = (m.dispenseDays30 ?? 0) >= AUTO_PAR_MIN_DAYS_TO_LOWER;
  let limited = false;
  const move = (cur: number, want: number): number => {
    const up = want > cur;
    if (want === cur || (up ? want < cur * (1 + AUTO_PAR_UP) : !mayLower || want > cur * (1 - AUTO_PAR_DOWN))) return cur;
    const bounded = !(cur > 0) ? want : up ? Math.min(want, Math.max(cur * AUTO_PAR_MAX_RISE, 10)) : Math.max(want, Math.ceil(cur * AUTO_PAR_MAX_FALL));
    if (bounded !== want) limited = true;
    return bounded;
  };
  const sub = usesSubstock(m);
  const before = { floorMin: floorMinOf(m), parFloor: m.parFloor || 0, parSub: m.parSub || 0 };
  const parFloor = move(before.parFloor, b.floor);
  const parSub = sub ? Math.max(move(before.parSub, b.sub), parFloor) : before.parSub;
  // Min follows its Max: the pair was sized together. On its own it moves by the same rule. Always under Max, and never so close that every morning asks for a refill.
  let floorMin = parFloor !== before.parFloor && b.min < parFloor ? b.min : move(before.floorMin, b.min);
  if (parFloor >= 4 && sub) floorMin = Math.min(floorMin, Math.max(1, Math.floor(parFloor * HISTORY_MIN_CAP)));
  else if (parFloor > 1) floorMin = Math.min(floorMin, parFloor - 1);
  const after = { floorMin, parFloor, parSub };
  return floorMin === before.floorMin && parFloor === before.parFloor && parSub === before.parSub ? null : { med: m, before, after, limited };
}

const bkkIso = (ms: number) => new Date(ms + BKK).toISOString().slice(0, 10);
/** Monday 00:00 (Bangkok) of the week `now` is in. */
export const weekStart = (now: number): number => { const day = Math.floor((now + BKK) / DAY); return (day - ((day + 3) % 7)) * DAY - BKK; };
/** The first nightly run of each week: Monday's, or the next one that works when Monday's did not. */
export const autoParDue = (lastAt: number | null | undefined, now: number): boolean => !(typeof lastAt === 'number') || lastAt < weekStart(now);

/** Why the figures cannot be trusted this week, or null. A HOSxP file nobody imported looks exactly like a drop in use and would pull every Max down. */
export function autoParDataProblem(coveredDays: readonly string[], now: number): string | null {
  const have = new Set(coveredDays);
  const days: string[] = [];
  for (let t = now - DAY; days.length < 10; t -= DAY) { const iso = bkkIso(t); if (isWorkingDay(iso)) days.push(iso); }
  const missing = days.filter((d) => !have.has(d));
  // the latest working day is normally still to be imported when the night run starts
  return missing.length > 3 ? 'ยังไม่ได้ตัดยอด HOSxP ' + missing.length + ' จาก 10 วันทำการล่าสุด' : null;
}

export function summarizeAutoPar(changes: readonly AutoParChange[], now: number): AutoParRun {
  const dir = (c: AutoParChange) => Math.sign(usesSubstock(c.med) && c.after.parSub !== c.before.parSub ? c.after.parSub - c.before.parSub : c.after.parFloor !== c.before.parFloor ? c.after.parFloor - c.before.parFloor : c.after.floorMin - c.before.floorMin);
  return { at: now, changed: changes.length, up: changes.filter((c) => dir(c) > 0).length, down: changes.filter((c) => dir(c) < 0).length, limited: changes.filter((c) => c.limited).length };
}
/** meta/settings.autoParLast as read back, or null when absent or malformed. */
export function autoParRunOf(v: unknown): AutoParRun | null {
  const r = v as Partial<AutoParRun> | null | undefined;
  if (!r || typeof r !== 'object' || typeof r.at !== 'number') return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
  return { at: r.at, changed: n(r.changed), up: n(r.up), down: n(r.down), limited: n(r.limited), ...(typeof r.problem === 'string' && r.problem ? { problem: r.problem } : {}) };
}

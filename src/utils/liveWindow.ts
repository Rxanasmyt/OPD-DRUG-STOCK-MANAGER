// The live list holds the newest 300 rows. On a day with more (a HOSxP file, then the count before a requisition) the morning's rows fell out
// of it by noon: the shelves HOSxP had found short lost their "count first" mark, a count could no longer be taken back on its sheet, and "today" stopped at 300.
// Everything of today stays at hand: rows pushed out of the window are kept, and what this device never saw is read once.
export const LIVE_TXS = 300;
const DAY = 86400000, BKK = 7 * 3600000;
export const dayStartOf = (now: number): number => Math.floor((now + BKK) / DAY) * DAY - BKK;

interface Row { id: string; ts: number }
/** `window`: the newest rows, newest first. `had`: what was shown before. `missing` = the stretch of today nobody here has seen, to be read once. */
export function withToday<T extends Row>(window: readonly T[], had: readonly T[], now: number, hadAllToday: boolean): { rows: T[]; missing: { from: number; to: number } | null } {
  const from = dayStartOf(now), oldest = window[window.length - 1];
  if (window.length < LIVE_TXS || !oldest || oldest.ts < from) return { rows: [...window], missing: null };
  const ids = new Set(window.map((r) => r.id));
  const older = had.filter((r) => r.ts >= from && r.ts <= oldest.ts && !ids.has(r.id));
  // the list before must reach up to this window, or something in between was never here (the phone had been asleep)
  const joined = hadAllToday && had.length > 0 && had[0]!.ts >= oldest.ts;
  return { rows: [...window, ...older], missing: joined ? null : { from, to: oldest.ts } };
}
/** Rows read afterwards put into the list, newest first. */
export const mergeRows = <T extends Row>(rows: readonly T[], more: readonly T[]): T[] => { const ids = new Set(rows.map((r) => r.id)); return [...rows, ...more.filter((r) => !ids.has(r.id))].sort((a, b) => b.ts - a.ts); };
/** Is part of the day starting at `day` out of the live list? Never for today, which is kept whole. */
export function dayCut(rows: readonly Row[], day: number, now: number): boolean {
  const oldest = rows[rows.length - 1];
  return day < dayStartOf(now) && rows.length >= LIVE_TXS && !!oldest && oldest.ts > day;
}

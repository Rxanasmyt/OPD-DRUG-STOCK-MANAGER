// Thai national holidays that fall on a FIXED calendar date every year, plus the official substitution rule (a holiday on a Saturday or Sunday
// moves to the next working day). Lunar holidays (มาฆบูชา, วิสาขบูชา, อาสาฬหบูชา, เข้าพรรษา) and ad-hoc "วันหยุดพิเศษ" change every year and are
// NOT included — a due date on one of those is still printed on the next working day by hand.
// scripts/notify-low-stock.mjs keeps a hand copy (src/requisitionRoundsParity.test.ts keeps them identical).
export const FIXED_HOLIDAYS_MMDD = ['01-01', '04-06', '04-13', '04-14', '04-15', '05-04', '06-03', '07-28', '08-12', '10-13', '10-23', '12-05', '12-10', '12-31'];

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (t: number) => { const d = new Date(t); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
const cache = new Map<number, Set<string>>();

/** Every fixed-date national holiday of year `y` and its substitution day, as ISO dates. */
export function thaiFixedHolidays(y: number): Set<string> {
  const hit = cache.get(y); if (hit) return hit;
  const out = new Set<string>();
  const days = FIXED_HOLIDAYS_MMDD.map((md) => Date.UTC(y, Number(md.slice(0, 2)) - 1, Number(md.slice(3)), 12));
  for (const t of days) out.add(isoOf(t));
  for (const t of days) {
    const w = new Date(t).getUTCDay();
    if (w !== 0 && w !== 6) continue;
    let s = t + (w === 6 ? 2 : 1) * 86400000; // the next Monday
    while (out.has(isoOf(s)) || [0, 6].includes(new Date(s).getUTCDay())) s += 86400000;
    out.add(isoOf(s));
  }
  cache.set(y, out);
  return out;
}

/** Mon–Fri and not a fixed-date national holiday (or its substitution day). */
export function isWorkingDay(iso: string): boolean {
  const t = Date.parse(iso + 'T12:00:00Z'); const w = new Date(t).getUTCDay();
  return w !== 0 && w !== 6 && !thaiFixedHolidays(Number(iso.slice(0, 4))).has(iso);
}

/** The first working day after `iso`. */
export function nextWorkingIso(iso: string): string {
  let t = Date.parse(iso + 'T12:00:00Z');
  do t += 86400000; while (!isWorkingDay(isoOf(t)));
  return isoOf(t);
}

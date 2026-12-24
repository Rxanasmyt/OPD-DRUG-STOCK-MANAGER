// Real-world request: "การพิมพ์ใบเบิกจะทำทุกๆ วันแรกของวันราชการของสัปดาห์ที่ 1 และ 3 ของทุกเดือน".
// Rule used here (confirm with the ward if it differs): weeks run Monday–Sunday; only weeks that have at least one working day
// (Mon–Fri) inside the month are counted; round 1 = the first working day of the month's 1st such week, round 2 = the first
// working day of its 3rd. A due day on a fixed-date national holiday (or its substitution day — utils/thaiHolidays.ts) moves to the next working
// day (e.g. Fri 1 Jan 2027 → Mon 4 Jan); lunar holidays are not known and are still moved by hand.
// Checked against the sheet's own tabs: Nov 2026 → 2 Nov / 16 Nov (Nov 1 is a Sunday, so the 1st week starts Mon 2 Nov), Dec 2026 → 1 Dec / 14 Dec.
export interface RequisitionDue { round: 1 | 2; iso: string }

import { isWorkingDay } from './thaiHolidays';

const pad = (n: number) => String(n).padStart(2, '0');
const dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay(); // 0=Sun … 6=Sat

/** The two due dates (round 1 and round 2) of month `m` (1–12) in year `y`. */
export function requisitionDueDates(y: number, m: number): [RequisitionDue, RequisitionDue] {
  const last = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  // first working day of each Monday-based week that has one inside this month
  const firsts: number[] = [];
  let lastWeekStart = -999;
  for (let d = 1; d <= last; d++) {
    const w = dow(y, m, d);
    if (w === 0 || w === 6) continue;
    const weekStart = d - ((w + 6) % 7); // Monday of this day's week (may be ≤ 0 → belongs to the previous month's days)
    if (weekStart !== lastWeekStart) { firsts.push(d); lastWeekStart = weekStart; }
  }
  const iso = (d: number) => `${y}-${pad(m)}-${pad(d)}`;
  // a holiday on the due day → the next working day (may run into the following days of that week, or past it)
  const working = (d: number) => { let t = Date.UTC(y, m - 1, d, 12); let s = iso(d); while (!isWorkingDay(s)) { t += 86400000; const x = new Date(t); s = x.getUTCFullYear() + '-' + pad(x.getUTCMonth() + 1) + '-' + pad(x.getUTCDate()); } return s; };
  return [{ round: 1, iso: working(firsts[0]!) }, { round: 2, iso: working(firsts[2]!) }];
}

export interface RequisitionRoundInfo {
  /** the round currently "open": the most recent due date on or before today */
  current: RequisitionDue;
  isDueToday: boolean;
  daysSinceDue: number;
  /** the next due date after today */
  next: RequisitionDue;
  daysToNext: number;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

// Asked once per drug, several times a render, always for the same two days: รับเข้า spent ~0.75 s of a slow tablet's time re-deriving three months of calendar.
const known = new Map<string, Readonly<RequisitionRoundInfo>>(); // a handful of days per session (today and the next round's day)
export function requisitionRoundFor(todayIso: string): Readonly<RequisitionRoundInfo> {
  const hit = known.get(todayIso);
  if (hit) return hit;
  const [y, m] = todayIso.split('-').map(Number) as [number, number];
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const all = [...requisitionDueDates(py, pm), ...requisitionDueDates(y, m), ...requisitionDueDates(ny, nm)];
  let ci = 0;
  all.forEach((d, i) => { if (d.iso <= todayIso) ci = i; });
  const current = all[ci]!, next = all[ci + 1]!;
  const info = { current, isDueToday: current.iso === todayIso, daysSinceDue: dayDiff(current.iso, todayIso), next, daysToNext: dayDiff(todayIso, next.iso) };
  if (known.size > 60) known.clear();
  known.set(todayIso, info);
  return info;
}

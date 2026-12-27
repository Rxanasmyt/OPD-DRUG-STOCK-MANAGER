// Real-world request: "การพิมพ์ใบเบิกจะทำทุกๆ วันแรกของวันราชการของสัปดาห์ที่ 1 และ 3 ของทุกเดือน".
// Rule used here (confirm with the ward if it differs): weeks run Monday–Sunday; only weeks that have at least one working day
// (Mon–Fri, holidays left out) inside the month are counted; round 1 = the first working day of the month's 1st such week, round 2 = the first
// working day of its 3rd. A due day on a national holiday (or its substitution day — utils/thaiHolidays.ts) moves to the next working
// day of that week, and a week with no working day left is skipped (Fri 1 Jan 2027 → rounds on 4 and 18 Jan).
// Checked against the sheet's own tabs: Nov 2026 → 2 Nov / 16 Nov (Nov 1 is a Sunday, so the 1st week starts Mon 2 Nov), Dec 2026 → 1 Dec / 14 Dec.
export interface RequisitionDue { round: 1 | 2; iso: string }

import { isWorkingDay } from './thaiHolidays';
import { TH_MONTH_LONG, TH_MONTH_SHORT, thDate } from './format';

const pad = (n: number) => String(n).padStart(2, '0');
const dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay(); // 0=Sun … 6=Sat

/** The two due dates (round 1 and round 2) of month `m` (1–12) in year `y`. */
export function requisitionDueDates(y: number, m: number): [RequisitionDue, RequisitionDue] {
  const last = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const iso = (d: number) => `${y}-${pad(m)}-${pad(d)}`;
  // first working day of each Monday-based week that has one inside this month. A week whose only days here are holidays (Fri 1 Jan 2027) is not a week of
  // this month: counting it moved round 1 into the 2nd week and left round 2 seven days behind it, before round 1's goods had even come.
  const firsts: number[] = [];
  let lastWeekStart = -999;
  for (let d = 1; d <= last; d++) {
    const w = dow(y, m, d);
    if (w === 0 || w === 6 || !isWorkingDay(iso(d))) continue;
    const weekStart = d - ((w + 6) % 7); // Monday of this day's week (may be ≤ 0 → belongs to the previous month's days)
    if (weekStart !== lastWeekStart) { firsts.push(d); lastWeekStart = weekStart; }
  }
  return [{ round: 1, iso: iso(firsts[0]!) }, { round: 2, iso: iso(firsts[2]!) }];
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

/** Which requisition a sheet belongs to: 'YYYY-MM-R', the month (CE) and the round in it. Sorts as text in the order of time. Kept on the sheet itself since
 * 3.431.0: working it out from the day it was printed made a December sheet printed late a January one. */
export type RoundKey = string;
export const isRoundKey = (k: unknown): k is RoundKey => typeof k === 'string' && /^20\d\d-(0[1-9]|1[0-2])-[12]$/.test(k);
export const roundKeyOf = (d: RequisitionDue): RoundKey => d.iso.slice(0, 7) + '-' + d.round;
/** The round the calendar gives for a day. */
export const roundKeyOn = (dayIso: string): RoundKey => roundKeyOf(requisitionRoundFor(dayIso).current);
/** `by` rounds later (or earlier, when negative). */
export function shiftRound(key: RoundKey, by: number): RoundKey {
  const n = Number(key.slice(0, 4)) * 24 + (Number(key.slice(5, 7)) - 1) * 2 + (Number(key.slice(8)) - 1) + by;
  return Math.floor(n / 24) + '-' + pad(Math.floor((n % 24) / 2) + 1) + '-' + ((n % 2) + 1);
}
/** 'ธ.ค. 69 · รอบที่ 2' */
export const roundLabel = (key: RoundKey): string => TH_MONTH_SHORT[Number(key.slice(5, 7)) - 1] + ' ' + pad((Number(key.slice(0, 4)) + 543) % 100) + ' · รอบที่ ' + key.slice(8);
/** 'ประจำเดือนธันวาคม 2569 รอบที่ 2', for the printed forms */
export const roundLong = (key: RoundKey): string => 'ประจำเดือน' + TH_MONTH_LONG[Number(key.slice(5, 7)) - 1] + ' ' + (Number(key.slice(0, 4)) + 543) + ' รอบที่ ' + key.slice(8);

/** What stands in for the day a sheet was handed to the warehouse when nobody remembers it. */
export const SENT_UNKNOWN = 'unknown';
export const sentLabel = (sentOn: string | undefined): string => (sentOn === undefined ? 'ยังไม่บันทึก' : sentOn === SENT_UNKNOWN ? 'ไม่ทราบวันส่ง' : thDate(Date.parse(sentOn + 'T12:00:00+07:00')));

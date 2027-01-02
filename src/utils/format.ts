export const DAY = 86400000;

// Bug fix: Math.round(n) can itself produce a real -0 (e.g. Math.round(-0.4), or arithmetic
// like -(before - after) in commitReconcile when a HOSxP-reported dispense is clamped against
// a drug already at 0 on the shelf) — and (-0).toLocaleString('en-US') is a genuine JS quirk
// that renders as the literal string "-0", not "0". That reached real screens: ReportScreen's
// discrepancy log colors a row red only when qty < 0 (false for -0, so it shows green) while
// the number itself still prints "-0 <unit>" — a confusing, wrong-looking row for a perfectly
// normal reconcile of an already-empty shelf. `|| 0` folds -0 back to +0 (falsy, like 0 itself)
// without touching any other value, which is always truthy when nonzero.
// toLocaleString builds a new formatter on every call: on a slow phone that was a fifth of the time it took to open ขอเบิก. One formatter each, kept.
const NUM = new Intl.NumberFormat('en-US');
const DAY_SHORT = new Intl.DateTimeFormat('th-TH', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });
const DAY_LONG = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
const CLOCK = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
const dated = (f: Intl.DateTimeFormat, ms: number): string => { const d = new Date(ms); return Number.isNaN(d.getTime()) ? 'Invalid Date' : f.format(d); }; // format() throws on a bad date, toLocaleString() did not
export function nf(n: number): string {
  return NUM.format(Math.round(n) || 0);
}

export function thDate(ms: number): string {
  return dated(DAY_SHORT, ms);
}

// Real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวันหมดอายุ...เนื่องจากตอนนี้ภาระหน้างานหนัก"
// — Lot.exp/FloorLot.exp (and the local RecvItem/PendingReceive that feed them) became optional
// for exactly this, so every "lot X · exp Y" display across the app needs one consistent
// fallback string instead of each screen inventing its own wording (TransferScreen already had
// "ไม่ทราบวันหมดอายุ" for a different edge case before this — reused here for the same reason).
/** A lot created by an over-count ("ปรับยอด (นับสต็อก)") has no real expiry; it is stored 100 years ahead so FEFO uses it last.
 * Shown as-is that read "31 ต.ค. 69" (year 2669, two digits) — i.e. "already expired". Anything over 50 years ahead is a placeholder. */
export function isPlaceholderExp(exp: number | undefined | null): boolean {
  return exp != null && exp - Date.now() > 50 * 365 * 86400000;
}
/** Somebody read this date off a pack: not blank, not the count's placeholder. */
export const hasRealExp = (exp: number | undefined | null): boolean => exp != null && !isPlaceholderExp(exp);
export function expLabel(exp: number | undefined): string {
  return exp != null && !isPlaceholderExp(exp) ? thDate(exp) : 'ไม่ทราบวันหมดอายุ';
}

// Companion to expLabel() above, for the lot number itself — a lot entered without one (same
// real-world request) shouldn't display as a blank "lot " with nothing after it.
export function lotLabel(lotNo: string | undefined): string {
  return lotNo && lotNo.trim() ? lotNo : 'ไม่ระบุ lot';
}

/** Full, spelled-out Thai date (e.g. "8 กันยายน 2569") — the form official Thai documents use
 * (a requisition/ใบเบิก header never abbreviates the month or truncates the year), as opposed
 * to thDate()'s short "08 ก.ย. 69" used everywhere else in the app's own on-screen UI. Only
 * printed sheets meant to double as a formal paper document need this; screen text stays with
 * the compact thDate(). */
const TH_WD = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
/** "19/11/2569 (พฤ.)" for an ISO date — Buddhist-era year + weekday, how staff read dates. */
export function thDateWithWeekday(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const wd = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return m[3] + '/' + m[2] + '/' + (+m[1] + 543) + ' (' + TH_WD[wd] + ')';
}

export function thDateLong(ms: number): string {
  return dated(DAY_LONG, ms);
}

export function thTime(ms: number): string {
  return dated(CLOCK, ms);
}

// Bug fix (audit finding — device-timezone trust): every calendar-day calculation below used to
// read the BROWSER's own local getters (getFullYear/getMonth/getDate), which only ever matches
// pharmacy reality if every tablet/phone this app runs on has its OS timezone genuinely set to
// Thailand. scripts/collect-daily-metrics.mjs (a GitHub Actions runner, which defaults to UTC)
// already had to solve this exact problem server-side with a hardcoded BANGKOK_OFFSET_MS — this
// app never applied that same explicit anchor on the client, silently trusting the device
// instead. Thailand has no DST (a fixed UTC+7 year-round), so the same fixed-offset trick works
// here too: shift the real UTC instant by +7h, then read its UTC getters — this gives the
// correct Bangkok wall-clock date/components regardless of what timezone the device itself
// thinks it's in (a tablet that lost time sync, a personal phone set to the wrong region, a
// laptop reset by IT). Concretely, this is what commitReconcile's same-day double-run warning
// and the lot "หมดอายุแล้ว → ตัดออก" cutoff below both depend on for "which calendar day is it
// right now" — a wrong device timezone near midnight could misjudge either one without this.
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
function bangkokParts(ms: number): { y: number; m: number; d: number } {
  const shifted = new Date(ms + BANGKOK_OFFSET_MS);
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth(), d: shifted.getUTCDate() };
}
/** The real UTC epoch ms of Bangkok-local midnight on the calendar day `ms` falls on. */
function bangkokStartOfDayMs(ms: number): number {
  const { y, m, d } = bangkokParts(ms);
  return Date.UTC(y, m, d) - BANGKOK_OFFSET_MS;
}

/** Real-world request: "นำข้อมูลการจ่ายยาหน้างานจริงในแต่ละวันจันทร์-ศุกร์ มาวิเคราะห์การใช้ยาจริง"
 * — same device-timezone-trust bug class bangkokParts() itself exists to close (see its own doc
 * comment), applied to WHICH WEEKDAY a timestamp falls on: `new Date(ms).getDay()` reads the
 * device's own local timezone, so a tablet near midnight with a wrong OS timezone could bucket a
 * reconcile_hosxp tx under the wrong weekday — silently skewing exactly the per-weekday pattern
 * analyzeWeekdayUsage() (AppContext.tsx) exists to compute. 0=อาทิตย์..6=เสาร์, same
 * Date.prototype.getDay() convention WEEKDAY_CLINICS (data/clinics.ts) already keys by. */
export function bangkokWeekday(ms: number): number {
  return new Date(ms + BANGKOK_OFFSET_MS).getUTCDay();
}

/** "25/6/69" — day/month/two-digit Buddhist-era year in Thailand time, the way dates are handwritten on the paper stock card. */
export function thShortDate(ms: number): string {
  const { y, m, d } = bangkokParts(ms);
  return d + '/' + (m + 1) + '/' + String((y + 543) % 100).padStart(2, '0'); // bangkokParts().m is 0-based
}

/** Hour of day (0–23) in Thailand, whatever timezone the device itself is set to. */
export function bangkokHour(ms: number): number {
  return new Date(ms + BANGKOK_OFFSET_MS).getUTCHours();
}

// Bug fix (audit finding — minor duplication): the final "pad y/m/d, join with '-'" assembly
// below used to be hand-rolled independently here AND in utils/ocr.ts's own toIso() — same
// tail logic, just fed from two different input domains (a parsed ms timestamp here, already-
// parsed OCR text digits there). Pulled out so both share one implementation; y/m/d are taken
// as already-validated 1-indexed parts, not re-validated here (callers own that).
export function toIsoDateString(y: number, m: number, d: number): string {
  return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

export function isoDate(ms: number): string {
  const { y, m, d } = bangkokParts(ms);
  return toIsoDateString(y, m + 1, d);
}

/** "2026-12-26 08:49" in Thailand time, the form a spreadsheet reads as a date and time. toISOString() is UTC: exports showed every entry seven hours early, and
 * anything before 07:00 on the day before. */
export function stampText(ms: number): string {
  return Number.isFinite(ms) ? new Date(ms + BANGKOK_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ') : '';
}

// Calendar-day difference, not a raw 24h-window count — matters because it drives both the
// "ใกล้หมดอายุ" warning threshold and, more importantly, the "หมดอายุแล้ว" cutoff used to scrap
// stock. A raw `floor((exp - now) / DAY)` doesn't tick over at local midnight — it ticks over
// exactly 24h after whatever moment this happens to be called, so a lot dated to expire "on"
// Dec 31 could already read as expired (negative) at any time *during* Dec 31 itself, up to a
// full day before pharmacy convention would actually call it expired (good through the end of
// its labeled date). Comparing (Bangkok-anchored) calendar dates instead means the boundary
// always lands exactly at midnight on the labeled date, however many hours into today this
// happens to run, and on whatever timezone the device itself is actually set to.
export function daysUntil(ms: number): number {
  return Math.round((bangkokStartOfDayMs(ms) - bangkokStartOfDayMs(Date.now())) / DAY);
}

/** Thai fiscal year (ปีงบประมาณ) — runs Oct-Sep, named for the Buddhist-era year it ends in.
 * The substock card (บัตรคุมสต็อกยา) is always kept per fiscal year on the paper original, so
 * every place that shows or prints one needs this same number. */
/** Days in a date range, both ends included (one day → 1). */
export function inclusiveDays(fromIso: string, toIso: string): number {
  return Math.max(1, Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86400000) + 1);
}

export function fiscalYear(ms: number = Date.now()): number {
  const { y, m } = bangkokParts(ms);
  const buddhistYear = y + 543;
  return m >= 9 ? buddhistYear + 1 : buddhistYear;
}

/** ISO (YYYY-MM-DD) date of 1 ต.ค. for whichever fiscal year `ms` falls in — the quick-fill
 * "ปีงบประมาณนี้ (ต.ค.–ปัจจุบัน)" shortcut for the usage-file import date range starts here. */
export function fiscalYearStartIso(ms: number = Date.now()): string {
  const { y, m } = bangkokParts(ms);
  const startYear = m >= 9 ? y : y - 1;
  return startYear + '-10-01';
}

/** Deterministic pseudo-random generator (mulberry32), seeded per-index so seed data is stable across reloads. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Bug fix: every qty input in the app runs raw keystrokes through this on every change (see
// digitsOnly() call sites in MedsScreen/SettingsScreen/TransferScreen/WardMoveScreen/
// AppContext.tsx). JS's \D only recognizes ASCII 0-9 — a Thai numeral keyboard (๐๑๒๓๔๕๖๗๘๙,
// U+0E50-0E59) typed into any of those fields got silently stripped as "not a digit" instead of
// converted, so parseIntSafe() fell back to 0 with no error: a real risk of silently recording a
// zero-quantity transaction. Normalize Thai digits to ASCII first, then strip everything else.
// Bug fix (data integrity): nothing capped how many digits this accepts — every quantity in
// this app (floor/substock/par/pack size/adjust/receive/count) runs through digitsOnly() on
// every keystroke, so a long pasted digit string (a copy-paste mistake from a barcode/invoice
// field) produced a q well beyond Number.MAX_SAFE_INTEGER — silently IMPRECISE, not NaN/an
// error — that then got written straight to Firestore as a med's floor or a lot's qty,
// corrupting that item's real on-hand count with nothing surfacing to the user. Capping at 9
// digits (999,999,999) is nowhere close to any real pharmacy quantity but keeps every parsed
// value comfortably inside safe-integer arithmetic.
const MAX_QTY_DIGITS = 9;
export const latinDigits = (raw: string): string => raw.replace(/[๐-๙]/g, (ch) => String(ch.charCodeAt(0) - 0x0E50));
export function digitsOnly(raw: string): string {
  const normalized = latinDigits(raw);
  return normalized.replace(/\D/g, '').slice(0, MAX_QTY_DIGITS);
}

/** A price or a factor as typed: Thai digits count, one decimal point, thousands commas dropped. */
export function decimalOnly(raw: string): string {
  const [whole = '', ...rest] = raw.replace(/[๐-๙]/g, (ch) => String(ch.charCodeAt(0) - 0x0E50)).replace(/[^0-9.]/g, '').split('.');
  return rest.length ? whole + '.' + rest.join('') : whole;
}

export function parseIntSafe(raw: string, fallback = 0): number {
  const n = parseInt(digitsOnly(String(raw)), 10);
  return isNaN(n) ? fallback : n;
}

const bkkDay = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

/**
 * One wording for "ยาขาดชั่วคราว" everywhere (banner on Home/เติมหน้างาน/รับเข้า, MedsScreen row + end-hold sheet).
 * Two live-data problems it fixes: a reason typed as just "-" (or blank) printed a lone dash ("- · ขาดตั้งแต่ …"), and an
 * expected-back date that had already passed ("คาดว่าจะมีของ 26 ต.ค. 69" while today is 6 ธ.ค.) read as still-future —
 * it now says "เลยกำหนดแล้ว" so staff know the date needs chasing/updating instead of trusting it.
 */
export function stockHoldDetail(
  m: { outOfStockReason?: string; outOfStockSince?: number; outOfStockExpectedReturn?: number },
  now: number = Date.now(),
): { reason: string; since: string; expected: string; overdue: boolean } {
  const reason = String(m.outOfStockReason ?? '').trim();
  const meaningful = /[0-9A-Za-zก-๙]/.test(reason) ? reason : '';
  const exp = m.outOfStockExpectedReturn;
  const overdue = !!exp && bkkDay(exp) < bkkDay(now);
  return {
    reason: meaningful,
    since: m.outOfStockSince ? thDate(m.outOfStockSince) : '',
    expected: exp ? thDate(exp) : '',
    overdue,
  };
}

export const TH_MONTH_LONG = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const TH_MONTH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
/** "4–7 ธ.ค. 2569" / "4 ธ.ย. 2569" / "28 พ.ย. – 3 ธ.ค. 2569" for an inclusive ISO date range (Buddhist-era year) — how a covered range is read back to a person. */
export function thRangeLabelIso(fromIso: string, toIso: string): string {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return fromIso + (toIso !== fromIso ? ' – ' + toIso : '');
  if (fromIso === toIso) return `${fd} ${TH_MONTH_SHORT[fm - 1]} ${fy + 543}`;
  if (fy === ty && fm === tm) return `${fd}–${td} ${TH_MONTH_SHORT[tm - 1]} ${ty + 543}`;
  if (fy === ty) return `${fd} ${TH_MONTH_SHORT[fm - 1]} – ${td} ${TH_MONTH_SHORT[tm - 1]} ${ty + 543}`;
  return `${fd} ${TH_MONTH_SHORT[fm - 1]} ${fy + 543} – ${td} ${TH_MONTH_SHORT[tm - 1]} ${ty + 543}`;
}

/** A unit people can read: a live drug had the unit "1", so the app said "ต้องเติม 5 1". */
export const isRealUnit = (u: string | undefined): boolean => /[A-Za-z\u0E00-\u0E7F]/.test(u ?? '');

/** 14:05, hospital time. */
export const hhmmBkk = (ts: number): string => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });

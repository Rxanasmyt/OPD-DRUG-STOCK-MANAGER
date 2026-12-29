export interface RawUsageRow {
  name: string;
  qty: number;
}

/** An amount as printed: "1,234.5", "๑๒", "30 เม็ด". null for anything that is not clearly ONE number — "3x10", "1,5", "5-10" used to be read as 3, 15 and 5. */
export function parseQty(v: unknown): number | null {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const t = String(v ?? '').replace(/[๐-๙]/g, (ch) => String(ch.charCodeAt(0) - 0x0E50)).replace(/[\u00A0\s]+/g, ' ').trim();
  const m = /^(-?(?:\d{1,3}(?:[, ]\d{3})+|\d+)(?:\.\d+)?)\s*[^\d\s.,/x×-]*\.?$/i.exec(t);
  return m ? Number(m[1]!.replace(/[, ]/g, '')) : null;
}

function cellText(v: unknown): string {
  return String(v ?? '').trim();
}

/** Thai month names ("19 พฤศจิกายน 2569", abbreviations too): what a real HOSxP title row prints, and people write in file names. */
const THAI_MONTHS: string[][] = [
  ['มกราคม', 'ม.ค.'], ['กุมภาพันธ์', 'ก.พ.'], ['มีนาคม', 'มี.ค.'], ['เมษายน', 'เม.ย.'], ['พฤษภาคม', 'พ.ค.'], ['มิถุนายน', 'มิ.ย.'],
  ['กรกฎาคม', 'ก.ค.'], ['สิงหาคม', 'ส.ค.'], ['กันยายน', 'ก.ย.'], ['ตุลาคม', 'ต.ค.'], ['พฤศจิกายน', 'พ.ย.'], ['ธันวาคม', 'ธ.ค.'],
];
const MONTH_NO = new Map(THAI_MONTHS.flatMap((names, i) => names.map((n) => [n, i + 1] as const)));
/** "3 ธันวาคม 2569", with the day a range starts on before it ("1 - 3 …") and the year where one is written. */
const NAMED_DATE = new RegExp('(^|[^\\d:./,-])(?:(\\d{1,2})\\s*(?:[-–—]|ถึง(?:\\s*วันที่)?)\\s*)?(\\d{1,2})\\s*(' + [...MONTH_NO.keys()].map((n) => n.replace(/\./g, '\\.')).join('|') + ')\\s*(\\d{4}|[6-9]\\d(?![\\d:.]))?', 'g');
/** The date range a HOSxP report states in its own title rows (above the column header), as ISO
 * 'YYYY-MM-DD' strings, or null when no date could be read. Accepts dd/mm/yyyy, dd-mm-yyyy and
 * dd.mm.yyyy (Buddhist-era years like 2569 are converted to CE) and ISO yyyy-mm-dd. With several
 * distinct dates the range is min..max; a single date means from === to. Used to cross-check the
 * file against the covered date range the pharmacist chose, so a file from the wrong day is caught
 * before it deducts stock for the wrong day. */
export function detectDateRange(texts: string[]): { from: string; to: string } | null {
  const found = new Set<string>();
  const norm = (y: number, mo: number, d: number): string | null => {
    const year = y > 2400 ? y - 543 : y >= 60 && y <= 99 ? 1957 + y : y; // "69" is 2569; other two-digit years are left alone, they may be a time or a count
    if (year < 2000 || year > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(year, mo - 1, d));
    if (dt.getUTCMonth() !== mo - 1) return null;
    return year + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  };
  const add = (y: number, mo: number, d: number): string | null => { const iso = norm(y, mo, d); if (iso) found.add(iso); return iso; };
  /** The first day of "1 - 3 ธันวาคม 2569": read alone, the 3rd made a file of three days look like one of a single day. */
  const since = (first: string | undefined, y: number, mo: number, d: number) => { if (first && +first < d) add(y, mo, +first); };
  for (const t0 of texts) {
    const t = t0.replace(/[๐-๙]/g, (ch) => String(ch.charCodeAt(0) - 0x0E50)).replace(/พ\.\s?ศ\.|เดือน/g, ' ');
    const named = [...t.matchAll(NAMED_DATE)].map((m) => ({ at: m.index, end: m.index + m[0].length, first: m[2], d: +m[3]!, mo: MONTH_NO.get(m[4]!)!, y: m[5] ? +m[5] : null }));
    named.forEach((x, i) => {
      if (x.y !== null) { if (add(x.y, x.mo, x.d)) since(x.first, x.y, x.mo, x.d); return; }
      const next = named[i + 1]; // "29 ธันวาคม - 3 มกราคม 2570": the year stands at the end only
      if (!next || next.y === null || !norm(next.y, next.mo, next.d) || !/^\s*(?:[-–—]|ถึง)/.test(t.slice(x.end, next.at + 1))) return;
      add(x.mo > next.mo ? next.y - 1 : next.y, x.mo, x.d);
    });
    for (const m of t.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})|(?:(^|[^\d:./,-])(\d{1,2})\s*(?:[-–—]|ถึง(?:\s*วันที่)?)\s*)?(\d{1,2})([/.-])(\d{1,2})[/.-](\d{4}|\d{2}(?!\d))/g)) {
      if (m[1]) { add(+m[1], +m[2]!, +m[3]!); continue; }
      if (m[9]!.length === 2 && m[7] !== '/') continue;
      if (add(+m[9]!, +m[8]!, +m[6]!) && m[7] === '/') since(m[5], +m[9]!, +m[8]!, +m[6]!);
    }
  }
  if (!found.size) return null;
  const sorted = [...found].sort();
  return { from: sorted[0], to: sorted[sorted.length - 1] };
}

/**
 * Parses a real HOSxP "รายงานการใช้ยา" export (.xls/.xlsx) — the report a pharmacist actually
 * pulls from HOSxP, not a hand-built CSV. Columns observed in practice: No. / รายการยา /
 * ความแรง / หน่วย / จำนวนใบสั่งยา / จำนวนที่ใช้ / มูลค่า(บาท) — critically, the drug's name and
 * its strength are in SEPARATE columns there, while this app's own Med.name is always the
 * two joined together with the unit (e.g. "(HAD) Adenosine 3 mg/ml Vial" — see med_list.csv,
 * itself sourced from the same HOSxP export format), so a name-only match against just the
 * "รายการยา" column would miss almost everything. Reconstructs the same joined form before
 * matching.
 *
 * Column positions aren't hardcoded — the header row (wherever it actually lands; HOSxP
 * exports sometimes carry a title row or two above it) is located by matching known Thai
 * column headers, so a slightly different export layout (columns reordered, an extra column
 * inserted) still resolves correctly instead of silently reading the wrong column.
 *
 * `xlsx` (SheetJS) is a genuinely large library (~100kB gzipped) that only this one, rarely-
 * used import path needs — dynamically imported here instead of at module scope, so it's a
 * separate lazily-fetched chunk rather than weight every single page load pays up front.
 */
export interface HosxpParseResult {
  rows: RawUsageRow[];
  /** unreadable rows (no name / unparseable qty) */
  skipped: number;
  /** rows the file itself lists with a genuine 0 (= not dispensed) */
  zeroRows: number;
  dateRange: { from: string; to: string } | null;
  /** sheets that contained a recognisable report table and were read */
  sheetsRead: number;
  /** sheets skipped because they held no recognisable table (never silently — the caller warns) */
  sheetsIgnored: number;
  /** a multi-page export repeats its column header on every page — counted, not treated as drug rows */
  repeatedHeaders: number;
  /** "รวม / Total" footer rows ignored so they never masquerade as a drug */
  totalsIgnored: number;
  /** rows whose qty has a fractional part (rounded to whole units by the caller) */
  fractional: { name: string; qty: number }[];
  /** the lines that name a drug or an amount but could not be read, as printed — `skipped` of them. Blank lines and page footers are not among them. */
  unread: string[];
  /** the file's own "รวม" rows against what was read: how many agree, and the first that does not. A file without such rows has {ok: 0, wrong: null}. */
  totals: { ok: number; wrong: { stated: number; read: number } | null };
  /** numbers missing from the file's own "No." column: lines that are in the report but not in this file */
  missingNos: number[];
  /** When the report was printed ("2026-11-21T09:48"), from its page foot. Proof of what it can NOT cover: a day that was not over yet when it was printed. */
  printedOn?: string | null;
}

/** The file cannot be read safely; the message says why, in the reader's own language. */
export class HosxpFormatError extends Error {}

// Thai labels must be the WHOLE cell (a drug could legitimately start with "รวม…"); English ones end at a word boundary.
const TOTAL_ROW = /^\s*(?:(?:รวมทั้งสิ้น|รวมทั้งหมด|ยอดรวม|รวม)\s*[:：]?\s*$|(?:grand\s*total|sub\s*-?\s*total|total|sum)\b)/i;

const squeeze = (t: string): string => t.replace(/\s+/g, '');
/** The heading cells of a report table, or null when this row is not one. "จำนวนใบสั่งยา" (how many prescriptions) is never the amount. */
function headingsOf(texts: string[]): { name: number; qty: number; strength: number; unit: number; no: number } | null {
  const t = texts.map(squeeze);
  const name = t.findIndex((x) => (x.includes('รายการยา') && !x.startsWith('จำนวน')) || /^(?:ชื่อยา|ชื่อเวชภัณฑ์|รายการเวชภัณฑ์|ชื่อรายการ)/.test(x));
  if (name < 0) return null;
  for (const re of [/จำนวนที่(?:ใช้|จ่าย)/, /^จำนวน$/, /^(?:จำนวน(?:จ่าย|รวม|ยา|หน่วย|\(หน่วย\))|ปริมาณ(?:ที่?(?:ใช้|จ่าย))?)$/]) {
    const at = t.flatMap((x, i) => (i !== name && re.test(x) ? [i] : [])); // two columns: one cell with both words is the report's title
    if (at.length > 1) throw new HosxpFormatError('ไฟล์นี้มีคอลัมน์จำนวน ' + at.length + ' คอลัมน์ ระบบไม่รู้ว่าต้องใช้คอลัมน์ไหน — ดึงรายงานที่มีคอลัมน์จำนวนเดียว');
    if (at.length === 1) {
      return { name, qty: at[0]!, strength: t.findIndex((x) => x.includes('ความแรง')), unit: t.findIndex((x) => x.includes('หน่วย') && !x.includes('ใบสั่ง') && !x.startsWith('จำนวน')), no: t.findIndex((x) => /^(?:no\.?|ลำดับ(?:ที่)?|ที่|#)$/i.test(x)) };
    }
  }
  return null;
}
/** What the report prints at the foot of a page: who printed it, when, the page number. */
const PAGE_FOOT = /ผู้พิมพ์|วันที่พิมพ์|พิมพ์จากเครื่อง|พิมพ์เมื่อ|หน้าที่\s*\d|page\s*\d+\s*of\s*\d+/i;

/** "วันที่พิมพ์ 21 พฤศจิกายน 2569 เวลา 09:48 น." → 2026-11-21T09:48 (the day alone when no time is printed) */
function printTime(texts: string[]): string | null {
  const t = texts.filter((x) => /พิมพ์/.test(x)), day = detectDateRange(t)?.to, h = /(?:เวลา\s*|\s)(\d{1,2})[:.](\d{2})(?!\d|[/.-])/.exec(t.join(' '));
  return day ? day + (h ? 'T' + h[1]!.padStart(2, '0') + ':' + h[2] : '') : null;
}
type SheetRead = Omit<HosxpParseResult, 'sheetsRead' | 'sheetsIgnored'>;
/** One sheet, or null when it holds no report table. The columns are found by their headings and never guessed: a guess once read the value in baht as tablets. */
function parseSheetRows(rows: unknown[][], noBefore = 0, sumBefore = 0): (SheetRead & { lastNo: number; sum: number }) | null {
  let headerIdx = -1, col: ReturnType<typeof headingsOf> = null;
  for (let r = 0; r < Math.min(rows.length, 40) && !col; r++) {
    const a = (rows[r] || []).map(cellText);
    if (!a.some(Boolean)) continue;
    col = headingsOf(a); headerIdx = r;
    if (!col) { // a heading of two rows: "รายการยา" merged over both, "จำนวน" in the second
      const b = (rows[r + 1] || []).map(cellText);
      if (b.length && !b.some((x) => parseQty(x) !== null)) { col = headingsOf(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => a[i] && b[i] ? b[i]! : a[i] || b[i] || '')); if (col) headerIdx = r + 1; }
    }
  }
  if (!col) return null;
  const c = col;
  // Title rows above the header (a real HOSxP report states its own date range there).
  // Where the print date stands above the table it is the print date all the same, not the day the report covers.
  const titles = rows.slice(0, headerIdx).flatMap((r) => (r || []).map((x) => cellText(x)));
  const dateRange = detectDateRange(titles.filter((x) => !/พิมพ์/.test(x)));
  let printedOn = printTime(titles);

  const out: RawUsageRow[] = [], fractional: { name: string; qty: number }[] = [], unread: string[] = [], missingNos: number[] = [];
  const totals: HosxpParseResult['totals'] = { ok: 0, wrong: null };
  let zeroRows = 0, repeatedHeaders = 0, totalsIgnored = 0, sumAll = sumBefore, sumPart = 0, lastNo = noBefore;
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const texts = row.map(cellText);
    if (!texts.some(Boolean)) continue; // a blank line separates, it hides nothing
    const nameCell = texts[c.name] ?? '', qtyText = texts[c.qty] ?? '';
    // A multi-page export repeats the column header on every page.
    if (headingLike(nameCell) && (qtyText === '' || /จำนวน|ปริมาณ/.test(qtyText))) { repeatedHeaders++; continue; }
    const qty = parseQty(row[c.qty]);
    // "รวม / Total" footer rows (the label may sit in the No. column or the name column): never a drug, but proof that every line above was read.
    if (TOTAL_ROW.test(nameCell) || (!nameCell && texts.some((x) => TOTAL_ROW.test(x)))) {
      totalsIgnored++;
      if (qty !== null) {
        if (Math.abs(qty - sumAll) < 0.5 || Math.abs(qty - sumPart) < 0.5) totals.ok++; else totals.wrong ??= { stated: qty, read: sumAll };
        sumPart = 0;
      }
      continue;
    }
    if (texts.some((x) => PAGE_FOOT.test(x)) && qty === null) { printedOn = printTime(texts) ?? printedOn; continue; }
    const no = c.no >= 0 && /^\d+$/.test(texts[c.no] ?? '') ? Number(texts[c.no]) : null;
    if (no !== null) {
      if (no > lastNo + 1) for (let k = no === 1 ? 1 : lastNo + 1; k < no && missingNos.length < 50; k++) missingNos.push(k);
      lastNo = no;
    }
    const name = [c.name, c.strength, c.unit].filter((x) => x >= 0).map((x) => texts[x] ?? '').filter(Boolean).join(' ').trim();
    if (qty === null || qty < 0 || !nameCell) {
      // Only a line with a drug (it has a name and is numbered, or has a strength or unit) or an amount hides something; a heading such as "ยาฉีด" does not.
      if (qty !== null ? qty !== 0 : qtyText !== '' || (!!nameCell && (no !== null || name !== nameCell))) unread.push(texts.filter(Boolean).join(' · ').slice(0, 160));
      continue;
    }
    if (qty === 0) { zeroRows++; continue; }
    if (!Number.isInteger(qty)) fractional.push({ name, qty });
    out.push({ name, qty });
    sumAll += qty; sumPart += qty;
  }
  return { rows: out, skipped: unread.length, unread, zeroRows, dateRange, printedOn, repeatedHeaders, totalsIgnored, fractional, totals, missingNos, lastNo, sum: sumAll };
}
/** Does this sheet carry the HOSxP report's headings (รายการยา + จำนวน)? */
export const hasReportTable = (rows: unknown[][]): boolean => rows.slice(0, 40).some((r, i) => { try { return !!headingsOf((r || []).map(cellText)) || !!(rows[i + 1] && headingsOf(Array.from({ length: Math.max((r || []).length, rows[i + 1]!.length) }, (_, k) => cellText((r || [])[k]) || cellText(rows[i + 1]![k])))); } catch { return true; /* two amount columns: a report, and the reader says what is wrong with it */ } });
const headingLike = (t: string): boolean => /^(?:ลำดับ|รายการยา|ชื่อยา|ชื่อเวชภัณฑ์|รายการเวชภัณฑ์|ชื่อรายการ)/.test(squeeze(t));
const NO_TABLE = 'ไม่พบหัวตาราง "รายการยา" และ "จำนวน" ในไฟล์นี้ — ดึงรายงานการใช้ยาจาก HOSxP แล้วแนบไฟล์นั้นโดยไม่ต้องแก้คอลัมน์';

/** A real HOSxP "รายงานสรุปการใช้เวชภัณฑ์ยา" export carries NO date in its own rows (only a print date in the
 * footer, which is the day it was printed, not the day it covers) — the pharmacist's habit is to put the covered
 * day in the file name, e.g. "..._Report_20-11-69.xls" (dd-mm-yy, Buddhist-era two-digit year). Returns that day as
 * ISO 'YYYY-MM-DD', or null. Only ever used to PRE-FILL the covered date; the pharmacist must still confirm it. */
export function detectDateFromFilename(fileName: string): string | null {
  const base = fileName.replace(/\.[A-Za-z0-9]+$/, '');
  // ISO first (usage_2026-11-20.xls): the dd-mm pattern below cannot start in the middle of a 4-digit year.
  const iso = /(?:^|[^0-9])(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})(?![0-9])/.exec(base);
  if (iso) {
    const y = +iso[1] > 2400 ? +iso[1] - 543 : +iso[1], mo = +iso[2], d = +iso[3];
    if (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCMonth() === mo - 1) return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    }
    return null;
  }
  const m = /(?:^|[^0-9])(\d{1,2})[-_.](\d{1,2})[-_.](\d{4}|\d{2})(?![0-9])/.exec(base);
  if (!m) return null;
  const d = +m[1], mo = +m[2];
  let y = +m[3];
  if (m[3].length === 2) y = y >= 40 ? 2500 + y : 2000 + y; // 69 → 2569 BE; 26 → 2026 CE
  const year = y > 2400 ? y - 543 : y;
  if (year < 2000 || year > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(year, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null;
  return year + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

/** The days a file NAME states, first to last, or null. After days off people write a range, in every way there is: "25-27-12-69", "25-12-69 ถึง 3-1-70",
 * "25-27 ธ.ค. 69", "31-12-3-1-70"; the 4–7 December 2026 file was called "4-7-12" and had been read as 4 July 2012. A reading counts only when it is
 * plausible (not in the future, not before the app, at most a month long), and one without a year only for the last month. Pre-fills the days; see
 * hosxpDateStatus for when that is proof enough. */
export function detectDaysFromFilename(fileName: string, todayIso: string, liveFromIso: string): { from: string; to: string } | null {
  const base = fileName.replace(/\.[A-Za-z0-9]+$/, '').replace(/[๐-๙]/g, (ch) => String(ch.charCodeAt(0) - 0x0E50)).replace(/\(\d+\)\s*$/, ''); // "… (1)": the browser's second download
  const day = (d: number, mo: number, y0: number, digits: number): string | null => {
    const y = digits <= 2 ? (y0 >= 40 ? 2500 + y0 : 2000 + y0) : y0, year = y > 2400 ? y - 543 : y, t = new Date(Date.UTC(year, mo - 1, d));
    return year >= 2000 && year <= 2100 && mo >= 1 && mo <= 12 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
  };
  const now = Number(todayIso.slice(0, 4)), back = (n: number) => new Date(Date.parse(todayIso + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10);
  const bare = (d: number, mo: number): string | null => { const a = day(d, mo, now, 4), x = a && a > todayIso ? day(d, mo, now - 1, 4) : a; return x && x >= back(31) ? x : null; }; // no year: the last such day
  const ok = (a: string | null | undefined, b: string | null | undefined) => (a && b && a <= b && a >= liveFromIso && b <= todayIso && (Date.parse(b) - Date.parse(a)) / 86400000 <= 31 ? { from: a, to: b } : null);
  const all = (x: (string | null)[]) => { const y = x.filter((v): v is string => !!v).sort(); return ok(y[0], y[y.length - 1]); };

  // Thai month names, dots or none
  const months = THAI_MONTHS.map((n) => n.map((x) => x.replace(/\./g, '\\.?')).join('|'));
  const named = [...base.matchAll(new RegExp('(?:(\\d{1,2})\\s*(?:-|–|_|ถึง)\\s*)?(\\d{1,2})\\s*[-_.]?\\s*(?:' + months.map((x) => '(' + x + ')').join('|') + ')[-_.\\s]*(\\d{4}|\\d{2})?(?!\\d)', 'g'))];
  if (named.length) {
    const yr = (i: number) => named.slice(i).map((m) => m[15]).find(Boolean); // "25 ธ.ค. - 3 ม.ค. 70": the year is written once, at the end
    const got = named.flatMap((m, i) => {
      const mo = m.slice(3, 15).findIndex(Boolean) + 1, y = yr(i), at = (d: number) => (y ? day(d, mo, +y, y.length) : bare(d, mo));
      return [m[1] ? at(+m[1]) : null, at(+m[2]!)];
    });
    const last = got.filter(Boolean).pop();
    return all(got.map((x) => (x && last && x > last ? String(+x.slice(0, 4) - 1) + x.slice(4) : x)));
  }

  const out: (string | null)[] = [];
  for (const g of base.match(/\d+(?:[-_.]\d+)+/g) ?? []) {
    const s = g.split(/[-_.]/), n = s.map(Number), L = s.map((x) => x.length);
    if (L[0] === 4) { // year first: 2026-12-25, 2026-12-25_2027-01-03
      for (let i = 0; i + 2 < n.length && L[i] === 4; i += 3) out.push(day(n[i + 2]!, n[i + 1]!, n[i]!, 4));
      continue;
    }
    const three = (i: number) => (n.length >= i + 3 ? day(n[i]!, n[i + 1]!, n[i + 2]!, L[i + 2]!) : null);
    const one = ok(three(0), three(0));
    let r: { from: string; to: string } | null = null;
    if (n.length === 6) r = ok(three(0), three(3));
    if (!r && n.length === 5) { const b = three(2), a = b && day(n[0]!, n[1]!, +b.slice(0, 4), 4); r = ok(a && b && a > b ? day(n[0]!, n[1]!, +b.slice(0, 4) - 1, 4) : a, b); }
    if (!r && n.length === 4) { const b = three(1); r = ok(b && day(n[0]!, n[2]!, +b.slice(0, 4), 4), b); }
    if (!r) r = one;
    if (!r && n.length === 3 && n[0]! < n[1]!) r = ok(bare(n[0]!, n[2]!), bare(n[1]!, n[2]!));
    if (!r && n.length === 2) { const x = bare(n[0]!, n[1]!); r = ok(x, x); }
    if (r) out.push(r.from, r.to);
  }
  if (!out.length) for (const m of base.matchAll(/(?:^|\D)(\d{2})(\d{2})(\d{4}|\d{2})(?!\d)/g)) out.push(day(+m[1]!, +m[2]!, +m[3]!, m[3]!.length)); // 241269, 24122569
  return all(out);
}

const WEB_PAGE = /<(?:table|html|\?xml)\b/i;
const isBook = (buf: ArrayBuffer): boolean => { const b = new Uint8Array(buf.slice(0, 4)); return (b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf) || b[0] === 0x09; }; // zip (.xlsx), compound file (.xls), bare BIFF
/** Neither a workbook nor a web page: comma, semicolon or tab separated text, whatever the file is called. */
export const isPlainText = (buf: ArrayBuffer): boolean => !isBook(buf) && !WEB_PAGE.test(decodeTextBytes(buf.slice(0, 4000)));

/** A workbook's sheets as rows of cells. HOSxP and Excel also save a web page or plain text under the name .xls: those are decoded here first (a Thai PC writes
 * them in Windows-874) and read as text, so that a strength such as "1-2" does not come back as a date. */
export async function sheetsOf(buf: ArrayBuffer): Promise<unknown[][][]> {
  const XLSX = await import('xlsx');
  if (!isBook(buf)) {
    const text = decodeTextBytes(buf);
    if (!WEB_PAGE.test(text.slice(0, 4000))) return [textRows(text)];
    const wb = XLSX.read(text, { type: 'string', raw: true });
    return wb.SheetNames.map((n) => (wb.Sheets[n] ? XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n]!, { header: 1, defval: '' }) : []));
  }
  const wb = XLSX.read(buf, { type: 'array' });
  return thaiFromOldExcel(wb.SheetNames.map((n) => (wb.Sheets[n] ? XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n]!, { header: 1, defval: '' }) : [])));
}

/** Excel 95 (.xls, still written by older report programs) stores Thai as Windows-874 bytes, which the reader hands over as accented Latin letters ("ÂÒ" = "ยา"): no heading
 * was found and the file refused. Put back only when the workbook has no Thai at all and the result does say "ยา" or "จำนวน". */
export function thaiFromOldExcel(sheets: unknown[][][]): unknown[][][] {
  const all = sheets.flat(2).filter((v): v is string => typeof v === 'string').join('\n');
  const back = (t: string) => t.replace(/[\u00A1-\u00DA\u00DF-\u00FB]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xA1 + 0x0E01));
  if (/[ก-๛]/.test(all) || !/ยา|จำนวน/.test(back(all))) return sheets;
  return sheets.map((s) => s.map((r) => r.map((v) => (typeof v === 'string' ? back(v) : v))));
}

/** Reads EVERY sheet that holds a recognisable report table (the old version read only the first sheet, so drugs on later sheets vanished silently), ignores
 * repeated page headers and "รวม" rows, and a sheet that is a copy of one already read. Throws HosxpFormatError when no sheet has the table. */
export async function parseHosxpUsageWorkbook(buf: ArrayBuffer): Promise<HosxpParseResult> {
  const res: HosxpParseResult = { rows: [], skipped: 0, zeroRows: 0, dateRange: null, sheetsRead: 0, sheetsIgnored: 0, repeatedHeaders: 0, totalsIgnored: 0, fractional: [], unread: [], totals: { ok: 0, wrong: null }, missingNos: [] };
  const ranges: { from: string; to: string }[] = [], seen = new Set<string>();
  let lastNo = 0, sum = 0; // a report that runs on over several sheets goes on counting, and prints one grand total at the very end
  for (const rows of await sheetsOf(buf)) {
    const starts = parseSheetRows(rows, 0, sum), p = starts && starts.missingNos[0] === 1 && lastNo ? parseSheetRows(rows, lastNo, sum) : starts;
    const same = p && p.rows.length ? JSON.stringify(p.rows) : '';
    if (!p || (same && seen.has(same))) { res.sheetsIgnored++; continue; }
    if (same) seen.add(same);
    res.sheetsRead++; lastNo = p.lastNo; sum = p.sum;
    res.rows.push(...p.rows); res.fractional.push(...p.fractional); res.unread.push(...p.unread); res.missingNos.push(...p.missingNos);
    res.skipped += p.skipped; res.zeroRows += p.zeroRows; res.repeatedHeaders += p.repeatedHeaders; res.totalsIgnored += p.totalsIgnored;
    res.totals.ok += p.totals.ok; res.totals.wrong ??= p.totals.wrong;
    if (p.dateRange) ranges.push(p.dateRange);
    if (p.printedOn && p.printedOn > (res.printedOn ?? '')) res.printedOn = p.printedOn;
  }
  if (!res.sheetsRead) throw new HosxpFormatError(NO_TABLE);
  if (ranges.length) {
    res.dateRange = { from: ranges.map((r) => r.from).sort()[0], to: ranges.map((r) => r.to).sort().slice(-1)[0] };
  }
  return res;
}

// Bug fix (data integrity): a plain `lastIndexOf(',')` split (the previous approach here and
// in processHosxp's matching textarea parser in AppContext.tsx) breaks the moment the quantity
// itself has a Thai-locale thousand-separator comma — a real, plausible cell for any drug
// dispensed 1,000+ units in a day. "Paracetamol 500 mg,1,234" would split at the LAST comma
// (between "1" and "234"), stapling the stray "1" onto the drug name and truncating the qty to
// 234 — silently wrong, not just malformed. Matches from the end instead: the trailing run of
// digits/commas/decimal-point (optionally quoted) IS the quantity, however many commas it has
// inside it, and everything before the comma that introduces it is the name (which may itself
// still legitimately contain commas, e.g. "Drug A, formulation B,50" — regex backtracking finds
// the correct split by requiring the SUFFIX after it to be a complete, valid number to end of
// line, which "50" alone satisfies but " formulation B,50" does not).
export function splitNameQty(line: string): { name: string; qtyStr: string } | null {
  // Lazy (not greedy) on the name group — tries the SHORTEST possible name first, so it finds
  // the EARLIEST comma whose remainder is a complete, valid number to end-of-line. A greedy
  // `.*` here would do the opposite (prefer the longest name, i.e. the LAST comma), which is
  // exactly the bug this function exists to avoid — see the file-level comment above.
  // Columns set apart by a tab or a semicolon: "Vitamin B1,6,12<tab>1,200" used to be cut at its last comma and read as 200. More than one amount on the line: which one is
  // meant cannot be known, so it is reported as not read.
  const bare = (x: string) => x.trim().replace(/^"|"$/g, '').replace(/""/g, '"');
  for (const d of ['\t', ';']) {
    const cells = line.split(d).map(bare).filter(Boolean), last = cells[cells.length - 1] ?? '';
    if (cells.length < 2 || !/^-?\d[\d,]*(?:\.\d+)?$/.test(last)) continue;
    return cells.filter((x) => parseQty(x) !== null && /^[\d.,-]+$/.test(x)).length > 1 ? null : { name: cells.slice(0, -1).join(' '), qtyStr: last };
  }
  const m = line.match(/^(.*?),\s*"?(-?[\d][\d,]*(?:\.\d+)?)"?\s*$/);
  if (!m) return null;
  return { name: m[1].trim().replace(/^"|"$/g, ''), qtyStr: m[2] };
}

/** Same lenient "name,qty" line parser processHosxp already uses — see splitNameQty() for how
 * the split itself works — plus a header-row sniff: a plain CSV export routinely leads with a
 * column-title row like "ชื่อยา,จำนวน" whose second field isn't a number, dropped rather than
 * parsed into a bogus 0-qty row. */
function parseUsageCsvLines(text: string): { rows: RawUsageRow[]; skipped: number; unread: string[] } {
  let lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // a heading has no number; a first line with one that cannot be read is a drug like any other and is reported below
  if (lines.length && !splitNameQty(lines[0]!) && !/\d/.test(lines[0]!)) lines = lines.slice(1);
  const unread: string[] = [];
  const rows = lines
    .map((l) => {
      const split = splitNameQty(l);
      if (!split) { unread.push(l.slice(0, 160)); return null; }
      const qty = parseQty(split.qtyStr) ?? 0;
      if (qty > 0) return { name: split.name, qty };
      unread.push(l.slice(0, 160));
      return null;
    })
    .filter((x): x is RawUsageRow => !!x);
  return { rows, skipped: unread.length, unread };
}

// ---- CSV exports -------------------------------------------------------------------------------------------------
// A pharmacist who saves the HOSxP report table as .csv ("Save as CSV" in Excel) gets the SAME columns as the .xls
// (No., รายการยา, ความแรง, หน่วย, รายการ, จำนวน, มูลค่า, ต้นทุน). The old two-column reader split on the LAST comma, so
// it took the cost column as the quantity and glued the row number onto the name — wrong deductions that look plausible.
// A CSV with a recognisable header now goes through the same table reader as .xls/.xlsx; only header-less
// "name,qty" files keep the simple reader.

const headAt = (r: string[]): boolean => { try { const h = headingsOf(r.map((x) => x.trim().replace(/^"|"$/g, ''))); return !!h; } catch { return true; } };
/** The heading line tells for certain: with names like "Vitamin B1,6,12" and amounts like "1,200" a tab-separated file holds more commas than tabs. Without one, a tab on most
 * lines, else the most frequent sign. */
function delimiterOf(t: string): string {
  const head = t.slice(0, 4000), lines = head.split(/\r?\n/).filter((l) => l.trim()), count = (d: string) => head.split(d).length - 1;
  // the widest heading: a title such as "รายการยา; จำนวนที่ใช้ประจำวัน" looks like one of two columns
  const wide = ['\t', ';', ','].map((d) => ({ d, n: Math.max(0, ...lines.map((l) => l.split(d)).filter(headAt).map((c) => c.length)) })).reduce((a, b) => (b.n > a.n ? b : a));
  return wide.n ? wide.d : (lines.filter((l) => l.includes('\t')).length * 2 > lines.length ? '\t' : [',', ';', '\t'].reduce((best, d) => (count(d) > count(best) ? d : best), ','));
}
/** The rows of a text file. In a "ชื่อยา,จำนวน" list a name or an amount with commas of its own spreads over more cells than the two headings: put together again, or marked as
 * unreadable. */
function textRows(text: string): string[][] {
  const rows = splitCsvRows(text), at = rows.findIndex(headAt), two = at >= 0 && rows[at]!.filter((x) => x.trim()).length === 2 && !/จำนวน|ปริมาณ/.test(rows[at]![0]!);
  return !two ? rows : rows.map((r, i) => {
    if (i <= at || r.filter((x) => x.trim()).length <= 2) return r;
    const line = r.join(','), s = splitNameQty(line);
    return s ? [s.name, s.qtyStr] : [line, '?'];
  });
}

/** Minimal RFC-4180 reader (quotes, "" escapes, CR/LF) for a comma, semicolon or tab separated text. */
export function splitCsvRows(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const delim = delimiterOf(t);
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"' && !cur.trim()) q = true; // only at the start of a cell: an inch sign inside a name ('Gauze 4"') used to swallow every line after it
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/** The report-table reading of a CSV, or null when the text has no HOSxP column header (→ use the plain name,qty reader). */
export function parseHosxpUsageCsvTable(text: string): HosxpParseResult | null {
  const p = parseSheetRows(textRows(text));
  if (!p) return null;
  const { lastNo: _n, sum: _s, ...rest } = p;
  void _n; void _s;
  return { ...rest, sheetsRead: 1, sheetsIgnored: 0 };
}

/** Decodes a text file's bytes: UTF-8 when valid, otherwise Windows-874 (Thai "CSV (ANSI)" from Excel on a Thai PC). */
export function decodeTextBytes(buf: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* not UTF-8 */ }
  try { return new TextDecoder('windows-874').decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

export function parseUsageCsvText(text: string): RawUsageRow[] {
  return parseUsageCsvLines(text).rows;
}

// Bug fix (silent data loss): a malformed row (no comma, empty/unparseable qty cell) used to be
// dropped with zero trace — the caller only ever saw the surviving rows, with no way to tell
// "this file had 40 usable rows" apart from "this file had 40 usable rows AND we silently
// dropped 12 broken ones". A pharmacist importing a usage file for par suggestions had no way
// to know some of it never made it in. Same parsing logic as parseUsageCsvText, just also
// reporting how many lines didn't survive.
export function parseUsageCsvTextWithSkipped(text: string): { rows: RawUsageRow[]; skipped: number; unread: string[] } {
  return parseUsageCsvLines(text);
}

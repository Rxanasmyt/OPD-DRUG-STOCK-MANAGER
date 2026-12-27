// What an attached file is, judged by what is inside it — not by its name, and not by which button it was dropped on.
import { decodeTextBytes, hasReportTable, isPlainText, parseHosxpUsageWorkbook, parseUsageCsvText, sheetsOf, detectDaysFromFilename } from './usageImport';
import { APP_LIVE_FROM_ISO } from '../store/selectors';
import { isoDate } from './format';
import { parseSlipLines } from './whSlip';

export type Door = 'hosxp' | 'slip';
export interface Sorted { file: File; door: Door | null; /** why it cannot be used, in the reader's own words */ why?: string; /** HOSxP: first day the file covers, '' when it does not say */ day?: string }

/** Every kind both programs hand out, and "unknown type", which is how LINE and some phones label an .xls: a stricter list greys the file out in the picker. */
export const ATTACH_ACCEPT = '.pdf,.xls,.xlsx,.csv,.txt,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain,application/octet-stream';

const READER_LOST = /dynamically imported module|Importing a module script failed|Loading chunk|Failed to fetch|Load failed|NetworkError|module script/i;
/** The code that reads files comes over the network the first time. When THAT fails the file is fine, and saying "ไฟล์เสียหาย" sends people back to the
 * warehouse for a new copy of a good file. */
export const readerLost = (e: unknown): boolean => READER_LOST.test(String((e as Error)?.message ?? e));
export const READER_LOST_TEXT = 'โหลดตัวอ่านไฟล์ไม่สำเร็จ เพราะเน็ตช้าหรือหลุด — ไฟล์ของคุณไม่เสีย ลองแนบอีกครั้ง ถ้ายังไม่ได้ให้โหลดหน้าแอปใหม่';
const LOCKED = 'ไฟล์นี้ตั้งรหัสผ่านไว้ แอปเปิดไม่ได้ — ขอไฟล์ที่ไม่ใส่รหัส';
const PHOTO = 'เป็นรูปภาพ แอปยังอ่านรูปไม่ได้ — ใช้ไฟล์ PDF, Excel หรือ CSV ที่ออกจากโปรแกรมโดยตรง';

const isPhoto = (b: Uint8Array): boolean => (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)
  || (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57) || String.fromCharCode(...b.slice(4, 8)) === 'ftyp';
export const isPdf = (b: Uint8Array): boolean => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

const dayInName = (name: string): string | undefined => detectDaysFromFilename(name, isoDate(Date.now()), APP_LIVE_FROM_ISO)?.from;

/** Which screen a file belongs to. Never throws: what cannot be used comes back with the reason. */
export async function sortFile(file: File): Promise<Sorted> {
  try {
    if (!file.size) return { file, door: null, why: 'ไฟล์ว่างเปล่า — ดาวน์โหลดใหม่แล้วแนบอีกครั้ง' };
    const buf = await file.arrayBuffer(), b = new Uint8Array(buf.slice(0, 16));
    if (isPdf(b)) return { file, door: 'slip' }; // HOSxP gives a table file; the warehouse program is the one that prints PDFs
    if (isPhoto(b)) return { file, door: null, why: PHOTO };
    const sheets = await sheetsOf(buf);
    const slip = parseSlipLines(sheets.flat()).rows.length;
    if (sheets.some(hasReportTable)) {
      const p = await parseHosxpUsageWorkbook(buf).catch(() => null);
      if (!p || p.rows.length >= slip) return { file, door: 'hosxp', day: p?.dateRange?.from ?? dayInName(file.name) ?? '' };
    }
    if (slip) return { file, door: 'slip' };
    if (isPlainText(buf) && parseUsageCsvText(decodeTextBytes(buf)).length) return { file, door: 'hosxp', day: dayInName(file.name) ?? '' }; // a plain "name,qty" list has no heading to go by
    return { file, door: null, why: 'ไม่พบตารางยาจาก HOSxP หรือใบเบิกจากคลังในไฟล์นี้' };
  } catch (e) {
    if (readerLost(e)) return { file, door: null, why: READER_LOST_TEXT };
    if (/password|encrypt/i.test(String((e as Error)?.message ?? ''))) return { file, door: null, why: LOCKED };
    return { file, door: null, why: 'เปิดไฟล์นี้ไม่ได้ — ไฟล์อาจเสียหาย ลองดาวน์โหลดใหม่' };
  }
}

/** All files of one drop, HOSxP days oldest first so they are deducted in the order they happened. The same file picked twice counts once. */
export async function sortFiles(files: readonly File[]): Promise<Sorted[]> {
  const seen = new Set<string>();
  const once = files.filter((f) => { const k = [f.name, f.size, f.lastModified].join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
  const out = await Promise.all(once.map(sortFile));
  const days = out.filter((s) => s.door === 'hosxp').sort((a, b) => (a.day || '9').localeCompare(b.day || '9'));
  return [...days, ...out.filter((s) => s.door !== 'hosxp')];
}

let warmed = 0;
/** Fetches the file readers while nobody is waiting, so the first attachment of the day does not start with a 0.5 MB download. */
export function warmReaders(door: Door): void {
  const bit = door === 'slip' ? 2 : 1;
  if (warmed & bit || typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
  warmed |= bit;
  const run = () => {
    void import('xlsx').catch(() => { warmed &= ~bit; });
    if (door === 'slip') void Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url').then((w) => fetch(w.default))]).catch(() => { warmed &= ~bit; });
  };
  const idle = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(run, { timeout: 4000 }); else window.setTimeout(run, 1200);
}

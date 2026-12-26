import type { Med } from '../types';
import { hosxpNameKey, requisitionCodeOf } from '../store/selectors';

/** One dispensed lot on the warehouse's "ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง". The slip counts in packs ("5 X 70" = 5 packs of 70) and prices one pack. */
export interface SlipRow {
  code: string; name: string; packs: number; pack: number; price: number | null; value: number | null;
  /** ISO date, '' when the slip has none */ exp: string; company: string; lot: string;
  /** packs of this same lot still at the warehouse (the slip's own footnote says so) */ left: number | null;
  /** packs × price does not give the value printed beside it: the row was probably read wrong */ odd?: boolean;
}
export interface SlipDoc { rows: SlipRow[]; recvNo: string; date: string; /** the slip's own totals, to prove every line was read */ count: number | null; total: number | null;
  /** "เบิกนอกรอบ / จ่ายก่อนตรวจรับ (ไม่ตัดสต็อก)": goods handed over before the warehouse has accepted them itself. No lot or expiry yet; the real slip follows. */
  advance?: boolean }

const num = (s: string | undefined): number => (s && /^-?\d[\d,]*(?:\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN);
const pad = (n: number) => String(n).padStart(2, '0');
const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

/** 25/5/2571, 25-05-2028, 2028-05-25, 25/5/71, or an Excel day number → '2028-05-25'; '' when it is not a date. Day comes first, as on the slip. */
export function slipDate(s: string, now = Date.now()): string {
  let d = 0, m = 0, y = 0;
  const t = s.trim().replace(/\s+\d{1,2}:\d{2}.*$/, '');
  const a = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t), b = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:T.*)?$/.exec(t);
  if (a) { d = +a[1]!; m = +a[2]!; y = +a[3]!; if (m > 12 && d <= 12) [d, m] = [m, d]; }
  else if (b) { y = +b[1]!; m = +b[2]!; d = +b[3]!; }
  else if (/^\d{5,6}(?:\.\d+)?$/.test(t)) { const x = new Date(Date.UTC(1899, 11, 30) + Math.floor(+t) * 86400000); y = x.getUTCFullYear(); m = x.getUTCMonth() + 1; d = x.getUTCDate(); }
  else return '';
  if (y < 100) { const nowY = new Date(now).getUTCFullYear(); y = [2000 + y, 2500 + y - 543].sort((p, q) => Math.abs(p - nowY - 2) - Math.abs(q - nowY - 2))[0]!; }
  if (y > 2400) y -= 543;
  if (y < 2015 || y > 2060 || m < 1 || m > 12 || d < 1 || new Date(Date.UTC(y, m - 1, d)).getUTCMonth() !== m - 1) return '';
  return y + '-' + pad(m) + '-' + pad(d);
}

/** Fonts store shifted Thai marks at private code points, and a PDF printed from a browser hands those out: ไ ม \uf70a → ไม่. */
const PUA: Record<number, number> = { 0xf700: 0xe10, 0xf701: 0xe34, 0xf702: 0xe35, 0xf703: 0xe36, 0xf704: 0xe37, 0xf70f: 0xe0d, 0xf710: 0xe31, 0xf711: 0xe4d, 0xf712: 0xe47, 0xf718: 0xe38, 0xf719: 0xe39, 0xf71a: 0xe3a };
const plainThai = (s: string) => s.replace(/[\uf700-\uf71a]/g, (c) => { const n = c.charCodeAt(0); const t = PUA[n] ?? 0xe48 + ((n - 0xf705) % 5 + (n >= 0xf713 ? 1 : 0)) % 5; return String.fromCharCode(t); }).replace(/\u0000\s?/g, '');
/** Thai reduced to its letters: no tone marks and no vowels above or below. The real files lose them in different places ("ที่" → "ที", "ปิด" → "ป ด"), so
 * words are only ever compared in this form. */
const bare = (s: string) => s.normalize('NFC').replace(/\u0e33/g, '\u0e32').replace(/[\u0000\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, '');

const PACK = /(\d[\d,]*)\s*[xX×*]\s*(\d[\d,]*)(?![\d.]*[A-Za-z])/g;
const MONTHS_BARE = THAI_MONTHS.map(bare);
const FOOT = /หมายเหตุ|page\s*\d|รายการรวม|รายการที่มี|มูลค่ารวม|ลงชื่อ|ตำแหน่ง|เวชภัณฑ์|LotNo/i;
const FOOT_BARE = new RegExp(bare(FOOT.source), 'i');
const SLIP_NO = new RegExp(bare('เลขที่ใบเบิก') + '\\W{0,12}([A-Za-z]{0,6}-?\\d[\\dA-Za-z-]{3,})');
const TOTAL = new RegExp(bare('(?:มูลค่า\\s*รวม|รวม\\s*ทั้\\s*ง\\s*สิ้\\s*น)') + '\\D*(\\d[\\d,]*(?:\\.\\d+)?)');
const ADVANCE = new RegExp(bare('ไม่\\s*ตัดสต็อก|จ่ายก่อน\\s*ตรวจรับ|เบิกนอกรอบ'));
const TAG = new RegExp(bare('ป\\s*ดไม่\\s*ตัดสต็อก'), 'g');
const COMPANY = /^[A-Z]{2,5}\d{0,4}$/;

/** What follows the quantity: price, value, expiry, company, lot, what is left. Read by what each piece looks like, since a blank one leaves no trace in a PDF. */
function readTail(cells: string[]): Pick<SlipRow, 'price' | 'value' | 'exp' | 'company' | 'lot' | 'left'> {
  const c = cells.filter(Boolean);
  const take = () => { const v = num(c[0]); if (Number.isNaN(v)) return null; c.shift(); return v; };
  const price = take(), value = price === null ? null : take();
  const di = c.findIndex((x) => slipDate(x) !== '' && (/[/.-]/.test(x) || c.length >= 3));
  const exp = di >= 0 && di <= 1 ? slipDate(c.splice(di, 1)[0]!) : '';
  let left: number | null = null;
  if (c.length >= 2 || (c.length === 1 && /^\d{1,4}$/.test(c[0]!))) { const v = num(c[c.length - 1]); if (!Number.isNaN(v) && (c.length >= 3 || /^\d[\d,]{0,5}$/.test(c[c.length - 1]!))) { left = v; c.pop(); } }
  const company = c.length && COMPANY.test(c[0]!) && (c.length > 1 || /^[A-Z]{3}\d{3}$/.test(c[0]!)) ? c.shift()! : c.length > 1 ? c.shift()! : '';
  return { price, value, exp, company, lot: c.join(' '), left };
}

/** Reads the slip from lines of cells — the same reader for a PDF's text, a spreadsheet and a CSV, since the report keeps its order in all three. */
export function parseSlipLines(lines: readonly (readonly unknown[])[]): SlipDoc {
  const doc: SlipDoc = { rows: [], recvNo: '', date: '', count: null, total: null };
  let wrap = 0, code = '', name = '';
  for (const raw of lines) {
    const cells = raw.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : String(c ?? '')).replace(/\u00a0/g, ' ').trim()).map((c) => plainThai(c));
    const text = cells.filter(Boolean).join('\t');
    if (!text) continue;
    const flat = text.replace(/\s+/g, ' '), plain = bare(flat);
    if (ADVANCE.test(plain)) doc.advance = true;
    if (!plain.replace(TAG, '').trim()) continue; // the stamp under every drug name on an advance slip
    let hit: { row: SlipRow; at: number; code: string; label: string } | null = null;
    PACK.lastIndex = 0;
    for (let m = PACK.exec(text); m; m = PACK.exec(text)) {
      const tail = readTail(text.slice(m.index + m[0].length).split(/\t|\s{2,}|\s(?=\S)/).map((x) => x.trim()));
      if (tail.price === null) continue;
      const packs = num(m[1]), pack = num(m[2]);
      const fits = tail.value !== null && Math.abs(packs * tail.price - tail.value) <= Math.max(0.05, tail.value * 0.01);
      if (hit && !fits) continue;
      const head = /^\W*(\d{6,8})(?!\d)\s*/.exec(text.slice(0, m.index));
      const label = text.slice(head ? head[0].length : 0, m.index).replace(/\s+/g, ' ').trim();
      hit = { row: { code: '', name: '', packs, pack, ...tail, ...(tail.value !== null && !fits ? { odd: true } : {}) }, at: m.index, code: head?.[1] ?? '', label };
      if (fits) break;
    }
    if (hit) {
      // A further lot of the same drug prints nothing in front of its quantity. A name without a code is therefore another drug: it used to be booked to the
      // drug above it without a word.
      if (hit.code) { code = hit.code; name = hit.label; wrap = 2; } else { wrap = 0; if (/[A-Za-z\u0e01-\u0e2e]{3}/.test(bare(hit.label))) { code = ''; name = hit.label; } }
      if (hit.row.packs > 0 && hit.row.pack > 0) doc.rows.push({ ...hit.row, code, name });
      continue;
    }
    if (!doc.recvNo) { const r = SLIP_NO.exec(plain) ?? (!doc.rows.length ? /(?:^|\D)(\d{7})(?:\D|$)/.exec(flat) : null); if (r) doc.recvNo = r[1]!; }
    if (!doc.date) { const d = new RegExp('(\\d{1,2})\\s*(' + MONTHS_BARE.join('|') + ')\\s*(\\d{4})').exec(plain); if (d) doc.date = slipDate(d[1] + '/' + (MONTHS_BARE.indexOf(d[2]!) + 1) + '/' + d[3]); }
    if (doc.rows.length) {
      const c = /รายการ\s*รวม\D*(\d+)/.exec(plain), t = TOTAL.exec(plain), both = /(?:^|[^\d,.])(\d{1,3})(?![\d,.])\D+(\d[\d,]*\.\d{2})(?:\D|$)/.exec(flat);
      if (c) doc.count = num(c[1]); if (t) doc.total = num(t[1]);
      if (!c && !t && both && doc.count === null && !/\/\d{4}/.test(flat)) { doc.count = num(both[1]); doc.total = num(both[2]); }
      // A long name runs on to the next line of the paper; it belongs to the row above.
      if (wrap > 0 && code && !FOOT_BARE.test(plain) && !c && !t && flat.length <= 60 && /[A-Za-z0-9ก-๙]/.test(flat)) {
        wrap--; name = (name + ' ' + flat).trim();
        for (let i = doc.rows.length - 1; i >= 0 && doc.rows[i]!.code === code; i--) doc.rows[i]!.name = name;
      } else wrap = 0;
    }
  }
  return doc;
}

/** Everything on the slip was read: same number of lines and the same money as its own footer. null = the file carries no footer to compare with. */
export function slipComplete(d: SlipDoc): boolean | null {
  if (d.count === null && d.total === null) return null;
  const sum = d.rows.reduce((a, r) => a + (r.value ?? 0), 0);
  return (d.count === null || d.count === d.rows.length) && (d.total === null || Math.abs(sum - d.total) < 0.06);
}

const STOP = new Set(['tab', 'tabs', 'cap', 'caps', 'capsule', 'tablet', 'inj', 'injection', 'syrup', 'susp', 'cream', 'mg', 'mcg', 'ml', 'gm', 'vial', 'amp', 'hcl', 'maleate', 'mesilate', 'mesylate', 'sodium', 'มิลลิกรัม', 'แคปซูล', 'แค็บซูล', 'เม็ด', 'ขวด', 'หลอด', 'ซอง'].map(bare));
const FORM_WORDS = new RegExp(['แคปซูล', 'แค็บซูล', 'มิลลิกรัม'].map(bare).join('|'), 'g');
const words = (s: string, all = false) => (bare(s).toLowerCase().match(/[a-z]{3,}|[ก-๙]{3,}/g) ?? []).map((w) => w.replace(/^ยา(?=.{3})/, '').replace(FORM_WORDS, '')).filter((w) => w.length > 2 && (all || !STOP.has(w)));
function dice(a: string, b: string): number {
  if (a === b) return 1;
  const g = (s: string) => { const o: string[] = []; for (let i = 0; i < s.length - 1; i++) o.push(s.slice(i, i + 2)); return o; };
  const x = g(a), y = g(b); if (!x.length || !y.length) return 0;
  const left = [...y]; let hit = 0;
  for (const p of x) { const i = left.indexOf(p); if (i >= 0) { hit++; left.splice(i, 1); } }
  return (2 * hit) / (x.length + y.length);
}
/** The warehouse writes the generic name where the app keeps the short one everybody says. */
const ALIASES: readonly (readonly [RegExp, string])[] = [[/chlorpheniramine/gi, 'cpm'], [/potassium\s+chloride/gi, 'kcl'], [/glucose/gi, 'dextrose'], [/polystyrene/gi, 'kalimate']];
const spoken = (s: string) => ALIASES.reduce((t, [re, to]) => t.replace(re, to), s);
/** The name before its first figure, letters only: "ขิงแคปซูล 500 มก." and "ขิงแคปซูล 500 mg. แค็บซูล" are one name although "ขิง" alone is too short to compare. */
const stem = (s: string) => bare(s.split(/\d/)[0]!).toLowerCase().replace(/[^a-z\u0e01-\u0e59]/g, '');
/** How alike two drug names are, 0–1, by their leading words ("Amoxycillin" ~ "AMOXicillin"). */
export function nameLikeness(slipName: string, appName: string): number {
  const slip = spoken(slipName), app = spoken(appName);
  const s = stem(slip); if (s.length > 3 && s === stem(app)) return 1;
  let a = words(slip); if (!a.length) a = words(slip, true);
  const b = words(app, true); if (!a.length || !b.length) return 0;
  const best = [...new Set(a)].slice(0, 2).map((w) => Math.max(...b.map((v) => dice(w, v))));
  return best.reduce((p, q) => p + q, 0) / best.length;
}
/** Figures of a name, leaving out the ones that belong to a word ("SO4", "B12"). */
const figures = (s: string) => (s.replace(/[A-Za-z]\d+(?![\d.]*\s*(?:mc?g|[\u00b5\u03bcu]g|g|ml|%|iu|u)\b)(?![\d.])/gi, ' ').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
interface Dose { kind: string; per: number; /** ml it is dissolved in; 0 = a plain amount */ ml: number }
const SCALE: Record<string, readonly [string, number]> = { mcg: ['mg', 0.001], ug: ['mg', 0.001], mg: ['mg', 1], g: ['mg', 1000], gm: ['mg', 1000], iu: ['u', 1], u: ['u', 1], unit: ['u', 1], units: ['u', 1], meq: ['q', 1] };
const doses = (s: string): Dose[] => Array.from(s.replace(/[\u00b5\u03bc\u039c]/g, 'u').replace(/(\d),(?=\d{3})/g, '$1').matchAll(/(\d+(?:\.\d+)?)\s*(mcg|ug|mg|gm|g|iu|units?|u|meq)(?![a-z])\.?(?:\s*\/\s*(\d+(?:\.\d+)?)?\s*(ml))?/gi), (m) => {
  const [kind, k] = SCALE[m[2]!.toLowerCase()]!, ml = m[4] ? Number(m[3] ?? 1) : 0;
  return { kind, per: (Number(m[1]) * k) / (ml || 1), ml };
});
/** "6 mg/2 ml" is "3 mg/ml" and "0.4 mg" is "400 mcg". A container of another size ("20 mg/2 ml" against a 1 ml ampoule) is another item. */
function sameDose(slip: string, app: string): boolean {
  const a = doses(slip)[0]; if (!a || !(a.per > 0)) return false;
  const sizes = Array.from(app.matchAll(/(\d+(?:\.\d+)?)\s*ml/gi), (m) => Number(m[1]));
  return doses(app).some((b) => b.kind === a.kind && !b.ml === !a.ml && Math.abs(b.per - a.per) <= a.per * 1e-6) && (a.ml <= 1 || !sizes.length || sizes.includes(a.ml));
}
/** Same strength: the slip's first figure ("10mg tab 10mg" → 10) appears in the app's name, or both say the same dose in other units. true when either has no
 * figure to compare. */
export function sameStrength(slip: string, app: string): boolean {
  const a = figures(slip), b = figures(app);
  return !a.length || !b.length || b.includes(a[0]!) || sameDose(slip, app);
}

const FORMS: readonly (readonly [string, RegExp])[] = [
  ['เม็ด/แคปซูล', /เม็ด|แค[ป็บ]*ซูล|\btab(?:let)?s?\b|\bcap(?:sule)?s?\b/i],
  ['ยาฉีด', /\binj(?:ection)?\b|\bamp(?:h?o?ule)?s?\b|\bvials?\b|ฉีด|\bsyringe\b/i],
  ['ยาน้ำ', /\bsyr(?:up)?\b|\bsusp(?:ension)?\b|\belixir\b|น้ำเชื่อม|ยาน้ำ/i],
  ['ยาทา', /\bcream\b|\bcr\.|\boint(?:ment)?\b|\blotion\b|ครีม|ขี้ผึ้ง/i],
];
const formsOf = (s: string): string[] => FORMS.flatMap(([n, re]) => (re.test(s) ? [n] : []));
/** The form the slip states ("เม็ด") when the app's drug is clearly another one (an ampoule); '' when they agree or either does not say. Morphine 10 mg exists as both. */
export function otherForm(slipName: string, m: Pick<Med, 'name' | 'unit' | 'dosageForm'>): string {
  const a = formsOf(slipName), b = formsOf([m.name, m.unit, m.dosageForm].join(' '));
  return a.length && b.length && !a.some((x) => b.includes(x)) ? a[0]! : '';
}

/** Provisional lot of goods that came before their slip, so they can be found again when the real lot number arrives. */
export const ADVANCE_LOT = 'รอใบ';
export const advanceLot = (slip: string): string => (ADVANCE_LOT + ' ' + slip.trim()).trim();

export type SlipState = 'ok' | 'check' | 'pick' | 'off';
export interface SlipMatch { state: SlipState; med: Med | null; why: string; ideas: Med[] }

/** What a confirmed pair is remembered under: the code, or the name of a drug the slip prints no code for (vaccines and a few others) — those were asked about on every slip. */
export const slipKey = (row: Pick<SlipRow, 'code' | 'name'>): string => row.code || 'ชื่อ ' + row.name.replace(/\s+/g, ' ').trim().toLowerCase();

/** Which drug in the app a slip line is. The code alone is not trusted: on the first real slip (25 Dec 2026) two codes pointed at another strength of the
 * same drug (10 mg on paper, 25 mg in the app). `known` holds pairs somebody already confirmed. */
export function matchSlipRow(row: Pick<SlipRow, 'code' | 'name'>, meds: readonly Med[], known: Readonly<Record<string, string>> = {}): SlipMatch {
  const pair = known[slipKey(row)];
  const k = pair ? meds.find((m) => m.id === pair && m.active && sameStrength(row.name, m.name)) : undefined;
  const like = (m: Med) => nameLikeness(row.name, m.name);
  // The hospital's own list prints one code for two drugs in places (NaCl tab and Sodium bicarbonate, both 300 mg): a pair confirmed for one of them must not
  // take the other's line.
  if (k && !(row.code && meds.some((m) => m.active && m.id !== k.id && requisitionCodeOf(m) === row.code && sameStrength(row.name, m.name) && like(m) > like(k)))) return { state: 'ok', med: k, why: '', ideas: [] };
  const ideas = () => meds.filter((m) => m.active).map((m) => ({ m, s: like(m) + (sameStrength(row.name, m.name) ? 0.35 : 0) - (otherForm(row.name, m) ? 0.4 : 0), l: like(m) })).filter((x) => x.l >= 0.5).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.m);
  const coded = row.code ? meds.filter((m) => requisitionCodeOf(m) === row.code) : [];
  const live = coded.filter((m) => m.active).sort((a, b) => like(b) - like(a));
  // The slip prints the app's own name, letter for letter, for exactly one drug: nothing to ask.
  const same = live.length || coded.length ? [] : meds.filter((m) => m.active && hosxpNameKey(m.name) === hosxpNameKey(row.name));
  if (same.length === 1) return { state: 'ok', med: same[0]!, why: '', ideas: [] };
  if (!live.length) return coded.length ? { state: 'off', med: null, why: 'ยานี้ปิดใช้งานในแอป', ideas: ideas() } : { state: 'pick', med: null, why: row.code ? 'ไม่มีรหัส ' + row.code + ' ในแอป' : 'บรรทัดนี้ในใบไม่มีรหัสยา — เลือกยาที่ตรงกัน', ideas: ideas() };
  const m = live[0]!;
  if (!sameStrength(row.name, m.name)) return { state: 'pick', med: null, why: 'ความแรงไม่ตรง — รหัสนี้ในแอปคือ ' + m.name, ideas: [...ideas().filter((x) => x.id !== m.id), m].slice(0, 3) };
  { const f = otherForm(row.name, m); if (f) return { state: 'check', med: m, why: 'รหัสตรง แต่ในใบเป็น' + f + ' ในแอปเป็น ' + m.name + ' — ใช่ยาตัวเดียวกันไหม', ideas: [] }; }
  if (like(m) < 0.45) return { state: 'check', med: m, why: 'รหัสตรง แต่ชื่อไม่เหมือน — ใช่ยาตัวเดียวกันไหม', ideas: [] };
  return { state: 'ok', med: m, why: '', ideas: [] };
}

/** "12 X 5" is 60 tablets, but for a tube it can mean 12 tubes of 5 g. The price tells them apart: ask when a whole pack costs about what the app has for ONE
 * unit and a piece of it does not. (App prices are selling prices, two to six times the warehouse's, so only a gross difference counts.) */
export function packMeaning(row: Pick<SlipRow, 'packs' | 'pack' | 'price'>, med: Med): 'units' | 'ask' {
  if (row.pack <= 1 || !row.price || !(med.price > 0)) return 'units';
  const off = (p: number) => Math.abs(Math.log(p / med.price));
  return off(row.price / row.pack) > off(row.price) + 1.1 ? 'ask' : 'units';
}

/** Lines of cells out of a PDF: pieces on one baseline make a line, a wide gap starts a new cell. Exported for the test. */
export function pdfItemsToLines(items: readonly { str: string; transform: readonly number[]; width: number }[]): string[][] {
  const its = items.filter((i) => i.str.trim()).map((i) => ({ s: i.str, x: i.transform[4]!, y: i.transform[5]!, w: i.width, h: Math.max(4, Math.abs(i.transform[3]!) || Math.abs(i.transform[0]!)) })).sort((a, b) => b.y - a.y || a.x - b.x);
  const out: (typeof its)[] = [];
  for (const i of its) { const l = out[out.length - 1]; if (l && Math.abs(l[0]!.y - i.y) <= Math.max(2, i.h * 0.35)) l.push(i); else out.push([i]); }
  return out.map((l) => {
    const cells: string[] = []; let end = -Infinity;
    for (const i of l.sort((a, b) => a.x - b.x)) {
      const gap = i.x - end;
      if (gap > i.h * 0.9 || !cells.length) cells.push(i.s.trim()); else cells[cells.length - 1] += (gap > i.h * 0.15 ? ' ' : '') + i.s.trim();
      end = i.x + i.w;
    }
    return cells;
  });
}

export class SlipError extends Error {}

/** Opens the attached file (PDF, Excel or CSV) and reads it. Throws SlipError with a sentence for the person when it cannot. */
export async function readSlipFile(file: { name: string; arrayBuffer: () => Promise<ArrayBuffer> }): Promise<SlipDoc> {
  const buf = await file.arrayBuffer();
  const head = String.fromCharCode(...new Uint8Array(buf.slice(0, 5)));
  let lines: unknown[][] = [];
  if (head === '%PDF-') {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
    for (let p = 1; p <= Math.min(pdf.numPages, 60); p++) {
      const page = await pdf.getPage(p);
      lines.push(...pdfItemsToLines((await page.getTextContent()).items as { str: string; transform: number[]; width: number }[]));
    }
    void pdf.destroy();
    if (!lines.length) throw new SlipError('ไฟล์ PDF นี้เป็นภาพสแกน ไม่มีตัวอักษรให้อ่าน — ขอไฟล์ที่ออกจากโปรแกรมคลังโดยตรง (PDF หรือ Excel)');
  } else if (/\.(jpe?g|png|heic|webp)$/i.test(file.name)) {
    throw new SlipError('ยังอ่านรูปถ่ายไม่ได้ — ขอไฟล์ PDF หรือ Excel ที่ออกจากโปรแกรมคลัง');
  } else if (/\.(csv|txt)$/i.test(file.name)) {
    const { decodeTextBytes, splitCsvRows } = await import('./usageImport');
    lines = splitCsvRows(decodeTextBytes(buf));
  } else {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
    for (const n of wb.SheetNames) lines.push(...XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n]!, { header: 1, defval: '' }));
  }
  const doc = parseSlipLines(lines);
  if (!doc.rows.length) throw new SlipError('ไม่พบรายการยาในไฟล์นี้ — ต้องเป็นใบเบิกเวชภัณฑ์จากคลังที่มีช่อง “จำนวนจ่าย” แบบ 5 X 70');
  return doc;
}

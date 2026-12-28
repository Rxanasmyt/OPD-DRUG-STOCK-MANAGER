// The practice site's data: invented drugs, people, numbers and slips. Nothing here comes from the hospital. Everything is worked out from today's date, so the
// practice always starts on "this morning": shelves deducted up to the day before yesterday, a requisition on its way, and files waiting to be attached.
import { isoDate } from '../src/utils/format';
import { roundKeyOn } from '../src/utils/requisitionRounds';
import { isWorkingDay } from '../src/utils/thaiHolidays';

type Row = Record<string, unknown>;
export const DAY = 86400000;
export const OOC_NO = 'OOC-9901', SLIP_NO = '9900101', REAL_NO = '9900102';
const PH = 'ภญ.ตัวอย่าง ใจดี', TECH = 'จพ.ตัวอย่าง รักงาน', ADMIN = 'ภก.ตัวอย่าง ดูแลระบบ';

export const ROLES = [
  { uid: 'd-pharm', username: 'demo.pharm', role: 'pharm', name: PH, label: 'เภสัชกร' },
  { uid: 'd-tech', username: 'demo.tech', role: 'tech', name: TECH, label: 'เจ้าพนักงานเภสัชกรรม' },
  { uid: 'd-admin', username: 'demo.admin', role: 'admin', name: ADMIN, label: 'ผู้ดูแลระบบ (Admin)' },
] as const;

interface Drug { id: string; name: string; hos: [string, string]; unit: string; form: string; cat: string; daily: number; pack: number; price: number; bin: string; code: string; extra?: Row }
/** name in the app · name and strength as HOSxP writes them · unit · form · requisition category · used a day · box · price a unit */
const T: [string, string, string, string, string, string, number, number, number, Row?][] = [
  ['AMLODIPINE 10 mg เม็ด', 'Amlodipine', '10 mg', 'เม็ด', 'เม็ด', 'tab', 160, 100, 0.6],
  ['ENALAPRIL 5 mg เม็ด', 'Enalapril', '5 mg', 'เม็ด', 'เม็ด', 'tab', 90, 100, 0.4],
  ['LOSARTAN 50 mg เม็ด', 'Losartan', '50 mg', 'เม็ด', 'เม็ด', 'tab', 130, 30, 0.9],
  ['METFORMIN 500 mg เม็ด', 'Metformin tablet', '500 mg', 'เม็ด', 'เม็ด', 'tab', 340, 500, 0.5],
  ['GLIPIZIDE 5 mg เม็ด', 'Glipizide', '5 mg', 'เม็ด', 'เม็ด', 'tab', 110, 500, 0.4],
  ['SIMVASTATIN 20 mg เม็ด', 'Simvastatin', '20 mg', 'เม็ด', 'เม็ด', 'tab', 170, 100, 0.5],
  ['PARACETAMOL 500 mg เม็ด', 'Paracetamol', '500 mg', 'เม็ด', 'เม็ด', 'tab', 420, 1000, 0.3],
  ['IBUPROFEN 400 mg เม็ด', 'Ibuprofen', '400 mg', 'เม็ด', 'เม็ด', 'tab', 80, 500, 0.6],
  ['OMEPRAZOLE 20 mg แคปซูล', 'Omeprazole capsule', '20 mg', 'แคปซูล', 'แคปซูล', 'tab', 150, 100, 0.7],
  ['AMOXICILLIN 500 mg แคปซูล', 'Amoxicillin', '500 mg', 'แคปซูล', 'แคปซูล', 'tab', 120, 500, 1.4],
  ['DICLOXACILLIN 250 mg แคปซูล', 'Dicloxacillin', '250 mg', 'แคปซูล', 'แคปซูล', 'tab', 60, 500, 1.6],
  ['CETIRIZINE 10 mg เม็ด', 'Cetirizine', '10 mg', 'เม็ด', 'เม็ด', 'tab', 70, 500, 0.4],
  ['CHLORPHENIRAMINE 4 mg เม็ด', 'Chlorpheniramine', '4 mg', 'เม็ด', 'เม็ด', 'tab', 100, 1000, 0.2],
  ['FOLIC ACID 5 mg เม็ด', 'Folic acid', '5 mg', 'เม็ด', 'เม็ด', 'tab', 60, 1000, 0.3],
  ['FERROUS SULFATE 200 mg เม็ด', 'Ferrous sulfate', '200 mg', 'เม็ด', 'เม็ด', 'tab', 90, 1000, 0.3],
  ['VITAMIN B COMPLEX เม็ด', 'Vitamin B complex', '', 'เม็ด', 'เม็ด', 'tab', 110, 1000, 0.2],
  ['ASPIRIN 81 mg เม็ด', 'Aspirin', '81 mg', 'เม็ด', 'เม็ด', 'tab', 100, 100, 0.5],
  ['PREDNISOLONE 5 mg เม็ด', 'Prednisolone', '5 mg', 'เม็ด', 'เม็ด', 'tab', 45, 1000, 0.4],
  ['WARFARIN 3 mg เม็ด', 'Warfarin', '3 mg', 'เม็ด', 'เม็ด', 'tab', 20, 100, 1.2, { had: true }],
  ['CEFTRIAXONE 1 g ขวด', 'Ceftriaxone inj', '1 g', 'ขวด', 'ฉีด', 'injection', 7, 10, 18],
  ['DEXAMETHASONE 4 mg/ml amp', 'Dexamethasone inj', '4 mg/ml', 'amp', 'ฉีด', 'injection', 5, 50, 6],
  ['ADRENALINE 1 mg/ml amp', 'Adrenaline inj', '1 mg/ml', 'amp', 'ฉีด', 'injection', 2, 50, 7, { had: true }],
  ['INSULIN NPH 100 u/ml vial', 'Insulin NPH', '100 u/ml', 'vial', 'ฉีด', 'injection', 2, 10, 95, { fridge: true, had: true }],
  ['TETANUS TOXOID 0.5 ml amp', 'Tetanus toxoid', '0.5 ml', 'amp', 'ฉีด', 'injection', 3, 10, 22, { fridge: true }],
  ['PARACETAMOL SYRUP 120 mg/5 ml 60 ml', 'Paracetamol syrup', '120 mg/5 ml', 'ขวด', 'น้ำ', 'liquid', 9, 50, 12],
  ['AMOXICILLIN SYRUP 125 mg/5 ml 60 ml', 'Amoxicillin dry syrup', '125 mg/5 ml', 'ขวด', 'น้ำ', 'liquid', 6, 50, 16],
  ['ORS ซอง', 'ORS', '', 'ซอง', 'ผง', 'liquid', 25, 100, 3],
  ['CALAMINE LOTION 60 ml', 'Calamine lotion', '60 ml', 'ขวด', 'ภายนอก', 'external', 4, 50, 11],
  ['HYDROCORTISONE CREAM 1% 5 g', 'Hydrocortisone cream', '1%', 'หลอด', 'ภายนอก', 'external', 3, 50, 9],
  ['CHLORHEXIDINE MOUTHWASH 180 ml', 'Chlorhexidine mouthwash', '180 ml', 'ขวด', 'ภายนอก', 'external', 3, 24, 21],
];
const up = (n: number, step: number) => Math.ceil(n / step) * step;
export const DRUGS: Drug[] = T.map(([name, hos, str, unit, form, cat, daily, pack, price, extra], i) => ({
  id: 'p' + (i + 1), name, hos: [hos, str], unit, form, cat, daily, pack, price, code: String(9100001 + i), ...(extra ? { extra } : {}),
  bin: form === 'ฉีด' ? (extra?.fridge ? 'FR' : 'I') + (i - 18) : 'ABCD'[Math.floor(i / 8)]! + (1 + (i % 8)),
}));
/** The same "random" figure for the same drug and day on every device, so the file to attach matches what has been deducted so far. */
const dice = (i: number, day: number) => { const x = Math.sin(i * 127.1 + day * 311.7) * 43758.5453; return x - Math.floor(x); };
export const dispensed = (i: number, dayStart: number): number => {
  const at = Math.floor(dayStart / DAY), wd = new Date(dayStart + 7 * 3600000).getUTCDay(), off = wd === 0 || wd === 6;
  return Math.max(DRUGS[i]!.daily > 9 ? 2 : 1, Math.round(DRUGS[i]!.daily * (off ? 0.2 : 1) * (0.7 + 0.6 * dice(i + 1, at))));
};
export const startOfDay = (now: number) => Date.parse(isoDate(now) + 'T00:00:00+07:00');
/** How many days back the last working day before today lies: the practice file covers it and the days off after it, as the team attaches it. */
export const fileDays = (now: number): number => { const today = startOfDay(now); let k = 1; while (k < 14 && !isWorkingDay(isoDate(today - k * DAY))) k++; return k; };
/** Drugs the big slip brings, and the ones handed over before their slip (numbers of DRUGS, how many boxes). */
export const SLIP_LINES: [number, number][] = [[0, 24], [2, 40], [3, 8], [6, 6], [8, 20], [9, 3], [14, 2], [19, 5], [24, 2]];
export const OOC_LINES: [number, number][] = [[4, 4], [11, 3], [17, 1]];
const GROUP = 'cardio cardio cardio endocrine endocrine endocrine pain pain gi antimicrobial antimicrobial allergy allergy vitamin vitamin vitamin cardio steroid cardio antimicrobial steroid emergency endocrine vaccine_biologic pain antimicrobial gi derm derm eye_ent'.split(' ');
const ASKED = 25; // its HOSxP name is not known to the app yet, so the file asks about one drug
const LOW = new Set([0, 3, 8, 16]); // below the shelf's Min this morning, before anything is attached

export function seed(now: number): Record<string, Row[]> {
  const today = startOfDay(now), open = fileDays(now), meds: Row[] = [], lots: Row[] = [], floorLots: Row[] = [], txs: Row[] = [], lines: Record<string, Record<string, Row>> = {};
  DRUGS.forEach((g, i) => {
    const parFloor = up(g.daily * 5, g.daily > 40 ? 50 : g.daily > 9 ? 10 : 5), floorMin = Math.round(parFloor * 0.4), parSub = up(g.daily * 24, g.pack);
    let floor = parFloor;
    for (let k = open + 27; k > open; k--) {
      const day = today - k * DAY, qty = Math.min(floor, dispensed(i, day)), iso = isoDate(day + DAY / 2), at = day + DAY + 8.2 * 3600000;
      if (qty > 0) { floor -= qty; txs.push({ id: `h${i}-${k}`, type: 'reconcile_hosxp', name: g.name, medId: g.id, qty: -qty, unit: g.unit, loc: 'floor', reason: 'นำเข้าจากไฟล์ HOSxP', note: '', by: PH, ts: at, coveredFrom: iso, coveredTo: iso }); }
      if (floor < parFloor * 0.55 && !(k <= open + 2 && LOW.has(i)) && k > open + 1) { const n = parFloor - floor; floor += n; txs.push({ id: `r${i}-${k}`, type: 'transfer_to_floor', name: g.name, medId: g.id, qty: n, unit: g.unit, from: 'substock', to: 'floor', note: '', by: TECH, ts: at + 1800000 }); }
    }
    if (LOW.has(i)) { // just under Min: enough for what the practice file takes off, and on the refill list right after it
      const goal = Math.round(floorMin * 0.95), day = txs.filter((t) => t.medId === g.id && t.type === 'reconcile_hosxp').pop()!;
      if (floor > goal) day.qty = (day.qty as number) - (floor - goal);
      else if (floor < goal) txs.push({ id: `r${i}-x`, type: 'transfer_to_floor', name: g.name, medId: g.id, qty: goal - floor, unit: g.unit, from: 'substock', to: 'floor', note: '', by: TECH, ts: today - open * DAY + 9 * 3600000 });
      floor = goal;
    }
    const sub = up(parSub * (0.4 + 0.7 * dice(i + 50, 7)), g.pack), low = SLIP_LINES.some(([n]) => n === i) || OOC_LINES.some(([n]) => n === i);
    const have = low || g.cat === 'external' ? up(parSub * 0.2, g.pack) : sub, half = have > g.pack ? up(have / 2, g.pack) : have;
    const lot = (n: string, days: number, qty: number) => { if (qty > 0) lots.push({ id: `l${i}-${n}`, code: `LOT-9${String(i).padStart(2, '0')}${n}`, medId: g.id, lotNo: `D${26 + Number(n)}${String(i + 1).padStart(2, '0')}`, exp: today + days * DAY, qty, receivedTs: today - 40 * DAY, loc: 'ชั้น bulk' }); };
    lot('1', i % 9 === 5 ? 60 : 200 + ((i * 37) % 300), half); lot('2', 520 + ((i * 41) % 200), have - half);
    floorLots.push({ id: `${g.id}_D27${String(i + 1).padStart(2, '0')}`, medId: g.id, lotNo: `D27${String(i + 1).padStart(2, '0')}`, exp: today + (i % 9 === 5 ? 60 : 200 + ((i * 37) % 300)) * DAY, qty: floor });
    const month = Array.from({ length: 30 }, (_, k) => dispensed(i, today - (k + 1 + open) * DAY)), prev = Array.from({ length: 30 }, (_, k) => dispensed(i, today - (k + 31 + open) * DAY)), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
    meds.push({
      id: g.id, code: 'DEMO-' + String(i + 1).padStart(3, '0'), whCode: g.code, name: g.name, unit: g.unit, dosageForm: g.form, price: g.price, had: false, active: true, parFloor, floorMin, floor, parSub,
      bin: g.bin, binSub: 'S' + (i + 1), category: GROUP[i]!, route: g.cat === 'injection' ? 'injection' : i === 29 ? 'other' : g.cat === 'external' ? 'topical' : 'oral', packSize: g.pack, reqCategory: g.cat, used30: sum(month), usedPrev30: sum(prev), dispenseDays30: month.filter((q) => q > 0).length, volatility: 0.2,
      lastCountTs: today - (10 + (i % 9)) * DAY, lastSubCountTs: today - (12 + (i % 7)) * DAY, ...(i > 18 && i !== ASKED ? { hosxpAliases: [g.hos.join(' ') + ' ' + g.unit] } : {}), ...(g.extra ?? {}),
    });
    const want = [...SLIP_LINES, ...OOC_LINES].find(([n]) => n === i);
    if (want || i % 5 === 1) (lines[g.cat] ??= {})[g.id] = { qty: want ? want[1] * g.pack + (i === 6 ? 2 * g.pack : 0) : Math.max(g.pack, up(parSub - have, g.pack)), curBalanceAtPrint: have };
  });
  const by = { by: PH }, back = (k: number, h: number) => today - k * DAY + h * 3600000;
  const ret = (id: string, i: number, hn: string, qty: number, reason: string, k: number) => { const g = DRUGS[i]!, ts = back(k, 14); return { id, medId: g.id, medName: g.name, medCode: 'DEMO-' + String(i + 1).padStart(3, '0'), unit: g.unit, category: 'x', hn, qty, unitPrice: g.price, value: qty * g.price, reason, note: '—', date: isoDate(ts), ts, by: TECH }; };
  const printedAt = back(6, 10), sentOn = isoDate(back(5, 10));
  return {
    meds, lots, floorLots, txs: txs.sort((a, b) => (a.ts as number) - (b.ts as number)),
    users: [...ROLES.map((r) => ({ id: r.uid, username: r.username, name: r.name, role: r.role, dept: 'เภสัชกรรม', active: true, approvedAt: today - 80 * DAY, createdAt: today - 90 * DAY, lastLogin: today - DAY })),
      { id: 'd-new', username: 'demo.new', name: 'ภญ.ตัวอย่าง เพิ่งสมัคร', role: 'tech', dept: 'เภสัชกรรม', active: false, createdAt: today - 2 * 3600000, lastLogin: null }],
    usernames: [...ROLES.map((r) => ({ id: r.username, uid: r.uid })), { id: 'demo.new', uid: 'd-new' }],
    meta: [{ id: 'settings', idleLogoutMinutes: 240, usageStatsRecomputedAt: today, autoPar: false }],
    whRequestRounds: Object.entries(lines).map(([id, l]) => ({ id, printedAt, printedBy: PH, period: roundKeyOn(isoDate(printedAt)), sentOn, sentBy: PH, sheetId: id + '-demo', lines: l })),
    whRequests: Object.keys(lines).map((id) => ({ id: id + '-demo', category: id, printedAt, printedBy: PH, period: roundKeyOn(isoDate(printedAt)), sentOn, sentBy: PH, sheet: '' })),
    returns: [ret('q1', 6, '9900001', 20, 'ยาตามอาการเหลือ', 1), ret('q2', 3, '9900001', 60, 'ยาโรคเรื้อรังเหลือเยอะ', 1), ret('q3', 9, '9900002', 12, 'แพ้ยา/ผลข้างเคียงการรักษา', 2)],
    auditLog: [{ id: 'a1', type: 'login', ...by, ts: back(1, 8), note: 'เข้าสู่ระบบ' }],
    advances: [], pendingReceives: [], medPrices: [], parAdjustments: [], dailyMetrics: [], txArchive: [], preResetSnapshots: [], passwordResets: [],
  };
}

const TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const longDay = (ts: number) => { const [y, m, d] = isoDate(ts).split('-').map(Number) as [number, number, number]; return `${d} ${TH[m - 1]} ${y + 543}`; };
const slashDay = (ts: number) => { const [y, m, d] = isoDate(ts).split('-').map(Number) as [number, number, number]; return `${d}/${m}/${y + 543}`; };
export type FileKind = 'hosxp' | 'slip' | 'ooc' | 'real';
/** The cells of a file to attach, laid out like the real reports. */
export function sheetOf(kind: FileKind, now: number): { name: string; rows: (string | number)[][] } {
  const today = startOfDay(now);
  if (kind === 'hosxp') {
    const days = fileDays(now), y = today - DAY, from = today - days * DAY, used = DRUGS.map((g, i) => ({ g, qty: Array.from({ length: days }, (_, k) => dispensed(i, from + k * DAY)).reduce((a, b) => a + b, 0) })).filter((x) => x.qty > 0);
    return { name: `ฝึก-HOSxP-${isoDate(y)}.xlsx`, rows: [
      [`รายงานการใช้ยา ${longDay(from)} - ${longDay(y)}`], ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน', 'มูลค่า', 'ต้นทุน'],
      ...used.map(({ g, qty }, k) => [k + 1, g.hos[0], g.hos[1], g.unit, Math.max(1, Math.round(qty / 20)), qty, Math.round(qty * g.price * 1.5), Math.round(qty * g.price)]),
      [used.length + 1, 'ยาตัวอย่างที่ไม่มีในแอป', '5 mg', 'เม็ด', 2, 12, 60, 40],
    ] };
  }
  const ahead = kind === 'ooc', no = ahead ? OOC_NO : kind === 'slip' ? SLIP_NO : REAL_NO;
  const rows = (kind === 'slip' ? SLIP_LINES : OOC_LINES).map(([i, packs]) => {
    const g = DRUGS[i]!, price = Math.round(g.pack * g.price * 80) / 100;
    return [g.code, `${g.hos[0]} ${g.hos[1]} ${g.form === 'เม็ด' ? 'tab' : g.form === 'แคปซูล' ? 'cap' : g.form === 'ฉีด' ? 'inj' : ''}`.trim(), `${packs} X ${g.pack}`, price.toFixed(2), (price * packs).toFixed(2), ...(ahead ? ['', '', '', ''] : [slashDay(today + (400 + i * 13) * DAY), 'DEMO', `N${String(70 + i)}${kind === 'real' ? 'B' : 'A'}`, 12])];
  });
  return { name: ahead ? 'ฝึก-ใบเบิก-จ่ายก่อนตรวจรับ.xlsx' : kind === 'slip' ? 'ฝึก-ใบเบิกจากคลัง.xlsx' : 'ฝึก-ใบเบิก-ใบจริง.xlsx', rows: [
    ['ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง' + (ahead ? ' · เบิกนอกรอบ · จ่ายก่อนตรวจรับ (ไม่ตัดสต็อกทันที)' : ''), '', 'เลขที่ใบเบิก', no], ['วันที่ใบเบิก', longDay(today)],
    ['รหัสเวชภัณฑ์', 'ชื่อเวชภัณฑ์', 'จำนวนจ่าย', 'ราคา', 'มูลค่า', 'วันหมดอายุ', 'บริษัท', 'LotNo', 'คงเหลือ'], ...rows,
    ['รายการรวม', rows.length, 'รายการ', 'มูลค่ารวม', rows.reduce((a, r) => a + Number(r[4]), 0).toFixed(2)],
  ] };
}

// The warehouse slip ("ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง"): layout copied from a real one, every drug, lot and figure invented.
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { likelyMed, matchSlipRow, receivedPerLine, otherForm, pdfItemsToLines as toLines, slipKey, nameLikeness, packMeaning, parseSlipLines, pdfItemsToLines, readSlipFile, sameStrength, slipComplete, slipDate, SlipError } from './whSlip';
import type { Med } from '../types';

const HEAD = [['ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง'], ['หน่วยงาน', 'ห้องจ่ายยา', 'เลขที่ใบเบิก', '7099001'], ['วันที่ใบเบิก', '5 มกราคม 2570'], ['รหัสเวชภัณฑ์', 'ชื่อเวชภัณฑ์', 'จำนวนจ่าย', 'ราคา', 'มูลค่า', 'วันหมดอายุ', 'บริษัท', 'LotNo', 'คงเหลือ']];
const BODY = [
  ['9100001', 'Testazole 400mg tab 400mg', '5 X 70', '140.00', '700.00', '25/5/2571', 'ADV', '26139999', '6'],
  ['9100002', 'Demopril maleate 20 mg tab', '2 X 500', '535.00', '1,070.00', '29/5/2572', 'ANB001', 'AE1', '0'],
  ['20g'],
  ['', '', '1 X 500', '535.00', '535.00', '14/8/2572', 'ANB001', 'AE 2', '9'],
  ['**9100003', 'Samplol 10 mg tab 10mg', '1 X 500', '125.00', '125.00', '9/6/2570', 'GPO001', '0889-68-10', '0'],
];
const FOOT = [['รายการที่มี ** นำหน้า หมายถึงยาที่จ่ายมีอายุน้อยกว่า 180 วัน'], ['รายการรวม', '4', 'รายการ', 'มูลค่ารวม', '2,430.00', 'บาท'], ['ลงชื่อ', 'ผู้เบิก'], ['หมายเหตุ : ยอดคงเหลือ', 'Page 1 of 1']];
const ALL = [...HEAD, ...BODY, ...FOOT];
const med = (id: string, name: string, o = {}) => ({ id, name, unit: 'เม็ด', active: true, price: 3, floor: 0, parSub: 0, parFloor: 0, ...o }) as unknown as Med;

describe('parseSlipLines', () => {
  const d = parseSlipLines(ALL);
  it('reads every lot, packs and pack size, and gives a line without a code the drug above it', () => {
    expect(d.rows.map((r) => [r.code, r.packs, r.pack, r.price, r.value, r.exp, r.company, r.lot, r.left])).toEqual([
      ['9100001', 5, 70, 140, 700, '2028-05-25', 'ADV', '26139999', 6],
      ['9100002', 2, 500, 535, 1070, '2029-05-29', 'ANB001', 'AE1', 0],
      ['9100002', 1, 500, 535, 535, '2029-08-14', 'ANB001', 'AE 2', 9],
      ['9100003', 1, 500, 125, 125, '2027-06-09', 'GPO001', '0889-68-10', 0],
    ]);
  });
  it('joins a name that runs on to the next line, and reads the slip number, date and totals', () => {
    expect(d.rows[1]!.name).toBe('Demopril maleate 20 mg tab 20g');
    expect(d.rows[3]!.name).toBe('Samplol 10 mg tab 10mg');
    expect(d).toMatchObject({ recvNo: '7099001', date: '2027-01-05', count: 4, total: 2430 });
  });
  it('reads the slip\'s own date however it is written, and never takes an expiry for it', () => {
    const on = (...cells: string[]) => parseSlipLines([['ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง'], cells, ...BODY]).date;
    expect(on('วันที่', '28/12/2569')).toBe('2026-12-28'); expect(on('วันที่ใบเบิก', '28/12/69')).toBe('2026-12-28'); expect(on('วันที่ : 2026-12-28')).toBe('2026-12-28');
    expect(on('วันที่', '2 มี.ค. 2570')).toBe('2027-03-02'); expect(on('วันที่ 2 ม.ค. 70')).toBe('2027-01-02'); expect(on('วันที่', '3 มีนาคม 2570')).toBe('2027-03-03');
    expect(on('วันที่หมดอายุ', '28/12/2571')).toBe(''); expect(on('หมดอายุ 28/12/2571')).toBe(''); expect(parseSlipLines([...BODY, ['วันที่ 28/12/2571']]).date).toBe('');
  });
  it('proves the slip was read whole, and says so when a line is missing', () => {
    expect(slipComplete(d)).toBe(true);
    expect(slipComplete(parseSlipLines([...HEAD, ...BODY.slice(1), ...FOOT]))).toBe(false);
    expect(slipComplete(parseSlipLines([...HEAD, ...BODY]))).toBeNull();
  });
  it('knows the form for goods handed over before acceptance: its own number, no lot or expiry, letters the font dropped', () => {
    const a = parseSlipLines([['ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง'], ['เบิกนอกรอบ · จ่ายก่อนตรวจรับ (ไม่ตัดสต็อกทันที)'], ['เลขที่ใบเบิก', 'OOC-20990101-001'], ['9100001', 'Testazole 400mg tab 400mg', '2 X 70', '140.00', '280.00'], ['9100002', 'Demopril 20 mg tab', '1 X 500', '535.00', '535.00'], ['รายการรวม', '2', 'รายการ', 'รวมทั\u0000งสิ\u0000น', '815.00', 'บาท']]);
    expect(a).toMatchObject({ advance: true, recvNo: 'OOC-20990101-001', count: 2, total: 815 });
    expect(a.rows.map((r) => [r.code, r.packs, r.pack, r.lot, r.exp])).toEqual([['9100001', 2, 70, '', ''], ['9100002', 1, 500, '', '']]);
    expect(slipComplete(a)).toBe(true); expect(d.advance).toBeFalsy();
  });
  it('flags a line whose figures do not agree', () => {
    expect(parseSlipLines([['9100001', 'X 5mg', '5 X 70', '140.00', '900.00', '25/5/2571', 'ADV', 'L1', '6']]).rows[0]!.odd).toBe(true);
  });
  it('a further lot belongs to the drug above it; a line with a name but no code is another drug', () => {
    const r = parseSlipLines([['9100001', 'Testazole 5mg', '2 X 10', '5.00', '10.00', '1/2/2571', 'ADV', 'L1', '3'], ['1 X 10', '5.00', '5.00', '1/3/2571', 'ADV', 'L2', '1'], ['Otherol 500 mg', '3 X 10', '5.00', '15.00', '1/2/2571', 'ADV', 'L3', '3'], ['1 X 10', '5.00', '5.00', '1/3/2571', 'ADV', 'L4', '1']]).rows;
    expect(r.map((x) => [x.code, x.name, x.lot])).toEqual([['9100001', 'Testazole 5mg', 'L1'], ['9100001', 'Testazole 5mg', 'L2'], ['', 'Otherol 500 mg', 'L3'], ['', 'Otherol 500 mg', 'L4']]);
  });
  it('copes with a blank expiry, lot or company, and with a PDF that dropped the tone marks', () => {
    const p = (r: string[]) => parseSlipLines([['9100001', 'X 5mg', '2 X 10', '5.00', '10.00', ...r]]).rows[0]!;
    expect(p(['ADV001', 'L1', '3'])).toMatchObject({ exp: '', company: 'ADV001', lot: 'L1', left: 3 });
    expect(p(['1/2/2571', 'ADV001', '3'])).toMatchObject({ exp: '2028-02-01', company: 'ADV001', left: 3 });
    expect(parseSlipLines([...BODY, ['รายการรวม 4 รายการ', 'มูลคารวม 2,430.00 บาท']])).toMatchObject({ count: 4, total: 2430 });
  });
});

describe('readSlipFile', () => {
  const file = (name: string, u: Uint8Array) => ({ name, arrayBuffer: async () => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer });
  it('reads a workbook that splits "5 X 70" over cells and keeps numbers and dates as numbers', async () => {
    const rows = [...HEAD, [9100001, 'Testazole 400mg', '', 5, 'X', 70, 140, 700, 46898, 'ADV', 26139999, 6], ['', '', '', 1, 'X', 70, 140, 140, 46898, 'ADV', 'B2', 0]];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'a');
    const d = await readSlipFile(file('a.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)));
    expect(d.rows.map((r) => [r.code, r.packs, r.pack, r.exp, r.lot, r.left])).toEqual([['9100001', 5, 70, '2028-05-25', '26139999', 6], ['9100001', 1, 70, '2028-05-25', 'B2', 0]]);
  });
  it('explains itself when the file is a photo or holds no slip', async () => {
    await expect(readSlipFile(file('IMG_1.jpeg', new Uint8Array([1, 2, 3])))).rejects.toThrow(SlipError);
    await expect(readSlipFile(file('x.csv', new TextEncoder().encode('ชื่อยา,จำนวน\nA,5')))).rejects.toThrow('ไม่พบรายการยา');
  });
});

it('slipDate: Thai and western years, two digits, Excel numbers, and nonsense', () => {
  const now = Date.parse('2026-12-25');
  expect(['25/5/2571', '25/5/2028', '25/5/71', '25/5/28', '2028-05-25', '46898', '31/2/2571', 'AE260121', '13'].map((s) => slipDate(s, now))).toEqual(['2028-05-25', '2028-05-25', '2028-05-25', '2028-05-25', '2028-05-25', '2028-05-25', '', '', '']);
});

it('pdfItemsToLines: one baseline is one line; a wide gap starts a new cell', () => {
  const i = (str: string, x: number, y: number, width: number) => ({ str, transform: [10, 0, 0, 10, x, y], width });
  expect(pdfItemsToLines([i('5', 100, 50, 5), i('X', 108, 50.4, 6), i('70', 118, 50, 10), i('140.00', 200, 50, 30), i('ลงชื่อ', 10, 20, 30)])).toEqual([['5 X 70', '140.00'], ['ลงชื่อ']]);
});

describe('matchSlipRow', () => {
  const meds = [med('a10', 'Amitriptyline 10 mg. เม็ด', { whCode: '14' }), med('a25', 'AMITRIPTYLINE 25 mg. เม็ด', { whCode: '9100013' }), med('cpm', 'CPM -(PL) 4 mg. เม็ด', { whCode: '9100059' }), med('off', 'Morphine 10 mg', { whCode: '9100164', active: false }), med('nacl', 'NaCl tab 300 mg', { whCode: '9100244' }), med('bic', 'SODIUM BICARBONATE 300 mg', { whCode: '9100244' }), med('kh', 'ขมิ้นชัน 500 mg. แค็บซูล', { whCode: '77' })];
  const m = (code: string, name: string, known = {}) => matchSlipRow({ code, name }, meds, known);
  it('remembers a pair by name when the slip prints no code', () => {
    const row = { code: '', name: 'Amitriptyline  25 mg' };
    expect(matchSlipRow(row, meds).state).toBe('pick');
    expect(matchSlipRow(row, meds, { [slipKey(row)]: 'a25' })).toMatchObject({ state: 'ok', med: { id: 'a25' } });
    expect(matchSlipRow({ code: '', name: 'Amitriptyline 10 mg' }, meds, { [slipKey(row)]: 'a25' }).state).toBe('pick'); // another strength is another name
  });
  it('a pair confirmed for one drug does not take the line of another that shares the code', () => {
    expect(m('9100244', 'Sodium Bicarbonate 300mg tab 300mg', { '9100244': 'nacl' }).med!.id).toBe('bic');
    expect(m('9100244', 'NaCl tab 300mg', { '9100244': 'nacl' }).med!.id).toBe('nacl');
  });
  it('never accepts a code that points at another strength; the right one is the first suggestion', () => {
    const r = m('9100013', 'Amitriptyline 10mg tab 10mg');
    expect(r).toMatchObject({ state: 'pick', med: null });
    expect(r.ideas[0]!.id).toBe('a10');
    expect(m('9100013', 'Amitriptyline 25mg tab 25mg')).toMatchObject({ state: 'ok', med: { id: 'a25' } });
  });
  it('asks once when the code fits but the name does not, then remembers', () => {
    expect(m('9100059', 'Zyxomine maleate 4mg')).toMatchObject({ state: 'check', med: { id: 'cpm' } });
    expect(m('9100059', 'Zyxomine maleate 4mg', { 9100059: 'cpm' }).state).toBe('ok');
    expect(m('9100059', 'Chlorpheniramine maleate 4mg')).toMatchObject({ state: 'ok', med: { id: 'cpm' } }); // the short name everybody uses
    expect(m('9100013', 'Amitriptyline 10mg', { 9100013: 'a25' }).state).toBe('pick'); // a remembered pair is still checked for strength
  });
  it('picks by name when two drugs share a code; reports a switched-off drug; suggests by name when the code is unknown', () => {
    expect(m('9100244', 'Sodium Bicarbonate 300mg tab').med!.id).toBe('bic');
    expect(m('9100164', 'Morphine IR 10mg').state).toBe('off');
    expect(m('9999999', 'ขมิ้นชัน 500 มิลลิกรัม').ideas[0]!.id).toBe('kh');
  });
  it('helpers', () => {
    expect(nameLikeness('Amoxycillin 500mg', 'AMOXICILlin 500 mg')).toBeGreaterThan(0.6);
    expect(sameStrength('Ergotamine 1 mg + Caffeine', 'Cafergot 1/100 mg')).toBe(true);
    expect(sameStrength('Drug 5 mg', 'Drug 0.5 mg')).toBe(false);
    expect(nameLikeness('ขิงแคปซูล 500 มิลลิกรัม', 'ขิงแคปซูล 500 mg. แค็บซูล')).toBe(1);
  });
  it('the same dose written another way is the same strength; another dose or another container is not', () => {
    const yes: [string, string][] = [['Drug 6 mg/2 ml', 'Drug 3 mg/ml Vial'], ['Drug inj 20 mg/2 ml', 'Drug 10 mg./ml. Amp. (2 ml.)'], ['Drug 0.4MG/ML', 'Drug 400 mcg./ml. Amphule (1 ml.)'], ['Drug SO4 0.6 mg/1 ml', 'Drug inj 0.6 mg./ml.'], ['Drug 1,000 u/10 ml', 'Drug 100 units/ml. Vial (10 ml.)'], ['Drug 1 g', 'Drug 1000 mg'], ['B12 1000 mcg', 'Vit B12 1 mg'], ['Drug 200 \u00b5g', 'Drug 0.2 mg'], ['Drug 200 \u03bcg', 'Drug 0.2 mg']];
    const no: [string, string][] = [['Drug 6 mg/2 ml', 'Drug 6.5 mg/ml'], ['Drug 20 mg/2 ml', 'Drug 10 mg./ml. Amp. (1 ml.)'], ['Drug 25000 iu', 'Drug 5000 units/ml. Vial'], ['Drug 0.5 mg', 'Drug 5 mg'], ['Drug 1 mg', 'Drug 100 mcg'], ['Drug 450 mg', 'Drug 400']];
    for (const [a, b] of yes) expect([a, b, sameStrength(a, b)]).toEqual([a, b, true]);
    for (const [a, b] of no) expect([a, b, sameStrength(a, b)]).toEqual([a, b, false]);
  });
});

it('packMeaning: tablets are packs × pack; a tube priced like one tube is asked about', () => {
  expect(packMeaning({ packs: 5, pack: 500, price: 95 }, med('x', 'x', { price: 0.5 }))).toBe('units');
  expect(packMeaning({ packs: 1, pack: 100, price: 200 }, med('x', 'x', { price: 0.5 }))).toBe('units');
  expect(packMeaning({ packs: 12, pack: 60, price: 14 }, med('x', 'x', { price: 25 }))).toBe('ask');
  expect(packMeaning({ packs: 12, pack: 1, price: 14 }, med('x', 'x', { price: 25 }))).toBe('units');
});

describe('the dosage form on the slip', () => {
  const amp = med('a', 'Testophine 10 mg./ml. Amphule (1 ml.)', { unit: 'Amp (1 ml.)' }), tab = med('t', 'Testophine 10 mg. เม็ด'), cr = med('c', 'Demozole CR 200 mg. เม็ด');
  const row = (name: string, code = '') => ({ code, name, packs: 1, pack: 10, qty: 10, price: 1, value: 10, exp: '', company: '', lot: 'L1', left: 0 }) as unknown as Parameters<typeof matchSlipRow>[0];
  it('is compared only when both sides say one', () => {
    expect(otherForm('Testophine 10 mg tab', amp)).toBe('เม็ด/แคปซูล');
    expect(otherForm('Testophine 10 mg tab', tab)).toBe('');
    expect(otherForm('Testophine 10 mg', amp)).toBe('');
    expect(otherForm('Demozole CR 200 mg tab', cr)).toBe(''); // CR here is "controlled release", not a cream
  });
  it('offers the tablet first for a tablet line, not the ampoule of the same strength', () => {
    const r = matchSlipRow(row('Testophine 10 mg tab'), [amp, tab], {});
    expect(r.state).not.toBe('ok');
    expect([r.med, ...r.ideas].filter(Boolean)[0]!.id).toBe('t');
  });
  it('asks when the code points at a drug of another form', () => {
    const r = matchSlipRow(row('Testophine 10 mg tab', '9100009'), [{ ...amp, whCode: '9100009' }], {});
    expect(r).toMatchObject({ state: 'check', med: { id: 'a' } });
    expect(r.why).toContain('ในใบเป็นเม็ด');
  });
  it('takes the app\'s own name, letter for letter, without asking — unless two drugs carry it', () => {
    expect(matchSlipRow(row('Testophine 10 mg. เม็ด'), [amp, tab], {})).toMatchObject({ state: 'ok', med: { id: 't' } });
    expect(matchSlipRow(row('Testophine 10 mg. เม็ด'), [tab, med('t2', tab.name)], {}).state).not.toBe('ok');
  });
});

describe('the last four columns are read by where they stand', () => {
  const HEADING = ['รหัสเวชภัณฑ์', 'ชื่อเวชภัณฑ์', 'จำนวนจ่าย', 'ราคา', 'มูลค่า', 'วันหมดอายุ', 'บริษัท', 'LotNo', 'คงเหลือ'];
  const four = (r: { exp: string; company: string; lot: string; left: number | null }) => [r.exp, r.company, r.lot, r.left];
  // Told apart by looks, a blank company made "gpo001" the lot and "LOT 7" became company "LOT", lot "7": wrong without a word of warning.
  const CASES: [string[], [string, string, string, number | null]][] = [
    [['25/5/2571', '', 'LOT 7', '6'], ['2028-05-25', '', 'LOT 7', 6]],
    [['25/5/2571', 'gpo001', '', '0'], ['2028-05-25', 'gpo001', '', 0]],
    [['', '', 'ABC123', ''], ['', '', 'ABC123', null]],
    [['', 'ADV', '12-05-26', '4'], ['', 'ADV', '12-05-26', 4]],
    [['25/5/2571', 'ADV001', 'AE 26', ''], ['2028-05-25', 'ADV001', 'AE 26', null]],
    [['25/5/2571', 'องค์การ', '1611', '-'], ['2028-05-25', 'องค์การ', '1611', null]],
  ];
  const row = (t: string[], i: number) => [String(9100001 + i), 'Testazole ' + (i + 1) + ' mg tab', '5 X 70', '140.00', '700.00', ...t];
  it('in a spreadsheet, blanks included', () => {
    const d = parseSlipLines([HEADING, ...CASES.map(([t], i) => row(t, i))]);
    expect(d.rows.map(four)).toEqual(CASES.map(([, want]) => want));
    expect(d.rows.some((r) => r.unsure)).toBe(false);
  });
  it('in a spreadsheet whose heading is missing or stands beside the data, from the rows that are complete', () => {
    const full = row(['1/2/2571', 'ADV001', 'L1', '3'], 90);
    for (const head of [[], ['รหัสเวชภัณฑ์', 'ชื่อเวชภัณฑ์', 'จำนวนจ่าย', 'ราคา', 'มูลค่า', '', 'วันหมดอายุ', '', 'บริษัท', 'LotNo', 'คงเหลือ']]) {
      expect(parseSlipLines([head, full, ...CASES.map(([t], i) => row(t, i))]).rows.slice(1).map(four)).toEqual(CASES.map(([, want]) => want));
    }
  });
  it('says so when it cannot know which column is which', () => {
    expect(parseSlipLines([['9100001 Testazole 5mg 2 X 10 5.00 10.00 1/2/2571 ADV L1 3']]).rows[0]).toMatchObject({ lot: 'L1', company: 'ADV', unsure: true });
  });
  it('a file that writes the month first is read that way throughout, not only where the day gives it away', () => {
    const d = parseSlipLines([HEADING, row(['5/25/2028', 'ADV', 'L1', '1'], 0), row(['5/6/2028', 'ADV', 'L2', '1'], 1)]);
    expect(d.rows.map((r) => r.exp)).toEqual(['2028-05-25', '2028-05-06']);
    expect(parseSlipLines([HEADING, row(['5/6/2028', 'ADV', 'L2', '1'], 1)]).rows[0]!.exp).toBe('2028-06-05');
  });
  // x positions of a real sheet; every piece is one text run as the PDF reader hands it out
  const at = (str: string, x: number, y: number, width = str.length * 5) => ({ str, transform: [10, 0, 0, 10, x, y], width });
  const X = [24, 106, 225, 290, 337, 381, 443, 487, 536];
  const head = HEADING.map((h, i) => at(h, X[i]!, 700, 26));
  const memo = () => ({});
  it('in a PDF, where a blank leaves no trace in the text', () => {
    const items = CASES.flatMap(([t], i) => { const y = 680 - i * 20, [code, name] = row(t, i); return [at(code!, 29, y), at(name!, 70, y), at('5', 229, y), at('X', 237, y), at('70', 249, y), at('140.00', 296, y, 28), at('700.00', 350, y, 28), ...[at(t[0]!, 384, y), at(t[1]!, 445, y, 30), at(t[2]!, 490, y, 34), at(t[3]!, 561, y)].filter((p) => p.str)]; });
    expect(parseSlipLines(toLines([...head, ...items], memo())).rows.map(four)).toEqual(CASES.map(([, want]) => want));
  });
  it('in a PDF, two neighbouring cells handed out as one run, and a quantity and lot broken over two lines by a narrow column', () => {
    const items = [at('9100001', 29, 680), at('Testazole 5', 70, 680), at('10 X', 229, 680), at('5.00', 296, 680, 20), at('500.00 25/5/2571', 345, 680, 84), at('ADV001', 443, 680), at('0889-', 490, 680), at('6', 561, 680),
      at('mg tab', 70, 669), at('10', 235, 669), at('68-10', 490, 669)];
    expect(parseSlipLines(toLines([...head, ...items], memo())).rows).toEqual([expect.objectContaining({ code: '9100001', name: 'Testazole 5 mg tab', packs: 10, pack: 10, price: 5, value: 500, exp: '2028-05-25', company: 'ADV001', lot: '0889-68-10', left: 6 })]);
  });
});

describe('likelyMed', () => {
  const meds = [med('amo', 'AMOXICILlin 500 mg. แค็บซูล', { unit: 'แค็บซูล' }), med('dic', 'DICLOXacillin 500 mg. แค็บซูล', { unit: 'แค็บซูล' }), med('d10', 'Demopril 10 mg'), med('d25', 'Demopril 25 mg'), med('syr', 'Testophine 10 mg syrup', { unit: 'ขวด' })];
  const best = (name: string, code = '9999') => likelyMed({ code, name }, matchSlipRow({ code, name }, meds))?.id;
  it('takes the drug of that very name and strength, not the look-alike next to it', () => {
    expect(best('Amoxycillin 500mg cap 500mg')).toBe('amo');
    expect(best('Demopril 10mg tab 10mg')).toBe('d10');
  });
  it('says nothing about another strength, another name, or a name without a strength', () => {
    expect(best('Demopril 40mg tab 40mg')).toBeUndefined();
    expect(best('Unknownol 10mg tab')).toBeUndefined();
    expect(best('Demopril')).toBeUndefined();
  });
});

describe('receivedPerLine', () => {
  const l = (medId: string, lot: string, qty: number, exp = '2028-05-25') => ({ medId, lot, exp, qty });
  const r = (medId: string, note: string, qty: number) => ({ medId, qty, note: 'ใบเบิก 7099001 · ' + note });
  it('a line whose quantity was put right counts with the right quantity when the slip is attached again', () => {
    expect(receivedPerLine([l('a', 'T1', 350), l('a', 'T2', 70)], [r('a', 'lot T1 exp 25 พ.ค. 71 · 1x70 · ใบคลัง 5x70 · แก้จาก 350 เม็ด', 70), r('a', 'lot T2 exp 25 พ.ค. 71 · ใบคลัง 1x70 · รับล่วงหน้า รอใบจริง · แก้จาก 700 เม็ด', 70)], [])).toEqual({ got: [70, 70], stray: 0 });
  });
  it('finds a line by drug, lot and expiry', () => {
    expect(receivedPerLine([l('a', 'T1', 350), l('a', 'T2', 70), null, l('b', '', 5, '')], [r('a', 'lot T2 exp 25 พ.ค. 71 · ใบคลัง 1x70', 70), r('b', 'lot ไม่ระบุ lot exp ไม่ทราบวันหมดอายุ', 5)], [])).toEqual({ got: [0, 70, 0, 5], stray: 0 });
  });
  it('typed by hand without its lot, or set against goods that came earlier: fills the lines of that drug in order', () => {
    expect(receivedPerLine([l('a', 'T1', 350), l('a', 'T2', 70)], [r('a', 'lot ไม่ระบุ lot exp ไม่ทราบวันหมดอายุ', 400)], [])).toEqual({ got: [350, 50], stray: 0 });
    expect(receivedPerLine([l('a', 'T1', 350)], [r('a', 'lot T1 exp 25 พ.ค. 71', 210)], [{ medId: 'a', settled: 140 }])).toEqual({ got: [350], stray: 0 });
  });
  it('counts what belongs to no line, and the same lot on two lines', () => {
    expect(receivedPerLine([l('a', 'T1', 10), l('a', 'T1', 20)], [r('a', 'lot T1 exp 25 พ.ค. 71', 10), r('a', 'lot T1 exp 25 พ.ค. 71', 20), r('zz', 'lot X exp 25 พ.ค. 71', 1)], [])).toEqual({ got: [10, 20], stray: 1 });
  });
});

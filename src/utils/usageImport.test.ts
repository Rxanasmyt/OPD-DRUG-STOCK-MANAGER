import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseUsageCsvText, parseUsageCsvTextWithSkipped, parseHosxpUsageCsvTable, splitCsvRows, decodeTextBytes, parseHosxpUsageWorkbook, detectDateRange, detectDateFromFilename, detectDaysFromFilename, parseQty, thaiFromOldExcel } from './usageImport';

// Builds a minimal in-memory .xlsx workbook (same shape parseHosxpUsageWorkbook reads via
// XLSX.read) from plain header/data rows, so these tests exercise the real header-detection
// logic against a real parsed sheet instead of hand-rolled row objects.
function workbookBuffer(rows: (string | number)[][]): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return out;
}

describe('parseUsageCsvText', () => {
  it('parses plain "name,qty" lines', () => {
    expect(parseUsageCsvText('PARACETAMOL 500 mg,340\namlodipine 5 mg,120')).toEqual([
      { name: 'PARACETAMOL 500 mg', qty: 340 },
      { name: 'amlodipine 5 mg', qty: 120 },
    ]);
  });

  it('drops a leading header row whose second field is not numeric', () => {
    const rows = parseUsageCsvText('ชื่อยา,จำนวน\nParacetamol,10');
    expect(rows).toEqual([{ name: 'Paracetamol', qty: 10 }]);
  });

  it('keeps the first row when it is real data, not a header', () => {
    const rows = parseUsageCsvText('Paracetamol,10\nAmoxicillin,20');
    expect(rows).toHaveLength(2);
  });

  it('splits on the LAST comma so a name containing a comma still parses', () => {
    expect(parseUsageCsvText('Drug, Extra Strength,15')).toEqual([{ name: 'Drug, Extra Strength', qty: 15 }]);
  });

  it('drops rows with a zero, negative, or unparseable quantity rather than a bogus 0', () => {
    const rows = parseUsageCsvText('Real Drug,10\nZeroQty,0\nBadQty,abc\nNegative,-5');
    expect(rows).toEqual([{ name: 'Real Drug', qty: 10 }]);
  });

  it('ignores blank lines', () => {
    expect(parseUsageCsvText('\nDrug A,5\n\n')).toEqual([{ name: 'Drug A', qty: 5 }]);
  });

  // Regression guard: a plain lastIndexOf(',') split (the previous approach) breaks the moment
  // the quantity itself has a Thai-locale thousand-separator comma — splitting between "1" and
  // "234" instead of between the name and "1,234", stapling the stray "1" onto the drug name
  // and truncating the real quantity to 234. A day dispensing 1,000+ units of a common drug is
  // entirely plausible, not an edge case.
  it('does not mis-split when the quantity itself has a thousand-separator comma', () => {
    expect(parseUsageCsvText('Paracetamol 500 mg,1,234')).toEqual([{ name: 'Paracetamol 500 mg', qty: 1234 }]);
  });

  it('still splits on a comma-containing name correctly even alongside a comma-grouped qty', () => {
    expect(parseUsageCsvText('Drug A, Extra Strength,2,500')).toEqual([{ name: 'Drug A, Extra Strength', qty: 2500 }]);
  });

  it('returns an empty array for input with no valid rows at all', () => {
    expect(parseUsageCsvText('')).toEqual([]);
  });
});

describe('parseUsageCsvTextWithSkipped', () => {
  it('reports how many lines did not survive parsing, not just the rows that did', () => {
    const { rows, skipped } = parseUsageCsvTextWithSkipped('Real Drug,10\nZeroQty,0\nBadQty,abc\nNegative,-5\nNoComma');
    expect(rows).toEqual([{ name: 'Real Drug', qty: 10 }]);
    expect(skipped).toBe(4);
  });

  it('reports zero skipped for an all-valid file', () => {
    const { rows, skipped } = parseUsageCsvTextWithSkipped('Drug A,5\nDrug B,10');
    expect(rows).toHaveLength(2);
    expect(skipped).toBe(0);
  });
});

describe('parseHosxpUsageWorkbook', () => {
  it('parses the documented layout: รายการยา / ความแรง / หน่วย / จำนวนใบสั่งยา / จำนวนที่ใช้', async () => {
    const buf = workbookBuffer([
      ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'จำนวนใบสั่งยา', 'จำนวนที่ใช้', 'มูลค่า(บาท)'],
      [1, 'Paracetamol', '500 mg', 'เม็ด', 20, 100, 500],
    ]);
    expect((await parseHosxpUsageWorkbook(buf)).rows).toEqual([{ name: 'Paracetamol 500 mg เม็ด', qty: 100 }]);
  });

  // Regression guard for a real bug found testing an actual hospital HOSxP export: that
  // report's columns were labeled "รายการ" (order count) / "จำนวน" (used quantity) instead of
  // "จำนวนใบสั่งยา" / "จำนวนที่ใช้" — header detection didn't recognize either column at all, so
  // it silently fell through to the hardcoded fallback layout and only produced correct results
  // because that file's column order happened to agree with the fallback by coincidence. A
  // differently-ordered export in this same "จำนวน" style would have silently read the wrong
  // column with no error.
  it('parses the "จำนวน" (bare) quantity-header variant some HOSxP exports use instead', async () => {
    const buf = workbookBuffer([
      ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน', 'มูลค่า(บาท)', 'ต้นทุน(บาท)'],
      [1, 'Amoxicillin', '250 mg', 'แคปซูล', 40, 200, 1000, 800],
    ]);
    expect((await parseHosxpUsageWorkbook(buf)).rows).toEqual([{ name: 'Amoxicillin 250 mg แคปซูล', qty: 200 }]);
  });

  it('never takes "จำนวนใบสั่งยา" or the value in baht for the amount: a file without an amount column is refused', async () => {
    const buf = workbookBuffer([
      ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'จำนวนใบสั่งยา', 'มูลค่า(บาท)'],
      [1, 'Paracetamol', '500 mg', 'เม็ด', 20, 500],
    ]);
    await expect(parseHosxpUsageWorkbook(buf)).rejects.toThrow('ไม่พบหัวตาราง');
  });

  it('reconstructs name from separate name/strength/unit columns, matching Med.name\'s joined form', async () => {
    const buf = workbookBuffer([
      ['รายการยา', 'ความแรง', 'หน่วย', 'จำนวนที่ใช้'],
      ['(HAD) Adenosine', '3 mg/ml', 'Vial', 30],
    ]);
    const { rows, skipped } = await parseHosxpUsageWorkbook(buf);
    expect(rows).toEqual([{ name: '(HAD) Adenosine 3 mg/ml Vial', qty: 30 }]);
    expect(skipped).toBe(0);
  });

  // Bug fix (silent data loss, audit finding): this already asserted which rows SURVIVED, but
  // never checked that the two dropped rows were actually counted as skipped — before the fix,
  // parseHosxpUsageWorkbook had no skipped counter at all (always implicitly 0), so a caller
  // showing "ข้าม N แถว" had no way to know this exact scenario (a drug whose usage cell read
  // 0/blank, and a blank-name row) ever happened.
  it('drops rows with a zero/blank quantity and rows with no name, and counts both as skipped', async () => {
    const buf = workbookBuffer([
      ['รายการยา', 'ความแรง', 'หน่วย', 'จำนวนที่ใช้'],
      ['Drug A', '10 mg', 'เม็ด', 0],
      ['', '', '', 5],
      ['Drug B', '20 mg', 'แคปซูล', 15],
    ]);
    const { rows, skipped, zeroRows } = await parseHosxpUsageWorkbook(buf);
    expect(rows).toEqual([{ name: 'Drug B 20 mg แคปซูล', qty: 15 }]);
    // The explicit 0 is a genuine "listed, dispensed 0" row; only the nameless row is unreadable.
    expect(zeroRows).toBe(1);
    expect(skipped).toBe(1);
  });

  it('reads a real-layout row with a thousands-comma qty and Thai-month title date', async () => {
    const buf = workbookBuffer([
      ['รายงานการใช้ยา 19 พฤศจิกายน 2569 - 19 พฤศจิกายน 2569'],
      ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน'],
      [1, '10 mg. AMLODIPINE', '10 mg', 'เม็ด', 90, '1,558.00'],
    ]);
    const r = await parseHosxpUsageWorkbook(buf);
    expect(r.rows).toEqual([{ name: '10 mg. AMLODIPINE 10 mg เม็ด', qty: 1558 }]);
    expect(r.dateRange).toEqual({ from: '2026-11-19', to: '2026-11-19' });
  });
});

describe('detectDateRange — the date a HOSxP report states about itself', () => {
  it('reads Thai month names (full and abbreviated, BE year)', () => {
    expect(detectDateRange(['19 พฤศจิกายน 2569 - 21 พ.ย. 2569'])).toEqual({ from: '2026-11-19', to: '2026-11-21' });
  });
  it('reads a Buddhist-era dd/mm/yyyy range and converts it to CE ISO dates', () => {
    expect(detectDateRange(['รายงานการใช้ยา ตั้งแต่วันที่ 18/11/2569 ถึงวันที่ 18/11/2569'])).toEqual({ from: '2026-11-18', to: '2026-11-18' });
  });
  it('returns min..max across several dates and several cells', () => {
    expect(detectDateRange(['วันที่ 14-11-2569', 'ถึง 16.11.2569'])).toEqual({ from: '2026-11-14', to: '2026-11-16' });
  });
  it('accepts ISO and CE dates too', () => {
    expect(detectDateRange(['2026-11-18'])).toEqual({ from: '2026-11-18', to: '2026-11-18' });
    expect(detectDateRange(['18/11/2026'])).toEqual({ from: '2026-11-18', to: '2026-11-18' });
  });
  it('returns null when no date can be read, and ignores impossible dates', () => {
    expect(detectDateRange(['รายงานการใช้ยา', 'หน้า 1/3'])).toBeNull();
    expect(detectDateRange(['31/02/2569'])).toBeNull();
  });
});

describe('parseHosxpUsageWorkbook — reports the date range from its title rows', () => {
  it('finds the range above the header row, and null when the file states none', async () => {
    const header = ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'จำนวนใบสั่งยา', 'จำนวนที่ใช้'];
    const withDate = await parseHosxpUsageWorkbook(workbookBuffer([['รายงานการใช้ยา'], ['วันที่ 18/11/2569 - 18/11/2569'], header, [1, 'Paracetamol', '500 mg', 'เม็ด', 3, 40]]));
    expect(withDate.dateRange).toEqual({ from: '2026-11-18', to: '2026-11-18' });
    expect(withDate.rows).toHaveLength(1);
    const without = await parseHosxpUsageWorkbook(workbookBuffer([['รายงานการใช้ยา'], header, [1, 'Paracetamol', '500 mg', 'เม็ด', 3, 40]]));
    expect(without.dateRange).toBeNull();
  });
});

function multiSheetBuffer(sheets: (string | number)[][][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  sheets.forEach((rows, i) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'S' + (i + 1)));
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}
const HDR = ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน'];

describe('parseHosxpUsageWorkbook — real-export shapes', () => {
  it('reads EVERY sheet that holds a report table (drugs on later sheets must not vanish)', async () => {
    const r = await parseHosxpUsageWorkbook(multiSheetBuffer([
      [HDR, [1, 'Drug A', '10 mg', 'เม็ด', 3, 5]],
      [HDR, [1, 'Drug B', '20 mg', 'เม็ด', 3, 7]],
      [['หมายเหตุ'], ['ไม่มีตาราง']],
    ]));
    expect(r.rows.map((x) => x.name)).toEqual(['Drug A 10 mg เม็ด', 'Drug B 20 mg เม็ด']);
    expect(r.sheetsRead).toBe(2);
    expect(r.sheetsIgnored).toBe(1);
  });
  it('a multi-page export repeats the column header — counted, not treated as drugs or "unreadable"', async () => {
    const r = await parseHosxpUsageWorkbook(workbookBuffer([
      HDR, [1, 'Drug A', '10 mg', 'เม็ด', 3, 5], HDR, [2, 'Drug B', '20 mg', 'เม็ด', 3, 7],
    ]));
    expect(r.rows).toHaveLength(2);
    expect(r.repeatedHeaders).toBe(1);
    expect(r.skipped).toBe(0);
  });
  it('ignores "รวม" / Total footer rows instead of offering them as a drug', async () => {
    const r = await parseHosxpUsageWorkbook(workbookBuffer([
      HDR, [1, 'Drug A', '10 mg', 'เม็ด', 3, 5], ['', 'รวม', '', '', 3, 5], ['Total', '', '', '', '', 5],
    ]));
    expect(r.rows).toHaveLength(1);
    expect(r.totalsIgnored).toBe(2);
  });
  it('reports rows with a fractional quantity (rounded later) instead of hiding the rounding', async () => {
    const r = await parseHosxpUsageWorkbook(workbookBuffer([HDR, [1, 'Drug A', '10 mg', 'เม็ด', 3, 2.5]]));
    expect(r.fractional).toEqual([{ name: 'Drug A 10 mg เม็ด', qty: 2.5 }]);
  });
});

describe('detectDateFromFilename', () => {
  it('reads dd-mm-yy Buddhist-era file names like the real HOSxP export', () => {
    expect(detectDateFromFilename('รายงานสรุปการใช้เวชภัณฑ์ยา_Report_20-11-69.xls')).toBe('2026-11-20');
  });
  it('reads 4-digit years (BE or CE) and other separators', () => {
    expect(detectDateFromFilename('usage 20.11.2569.xlsx')).toBe('2026-11-20');
    expect(detectDateFromFilename('usage_05-01-2026.xls')).toBe('2026-01-05');
  });
  it('reads ISO yyyy-mm-dd file names (CE or BE year)', () => {
    expect(detectDateFromFilename('usage_2026-11-20.xls')).toBe('2026-11-20');
    expect(detectDateFromFilename('รายงาน 2569-11-20.xlsx')).toBe('2026-11-20');
    expect(detectDateFromFilename('usage_2026-13-40.xls')).toBeNull();
  });
  it('returns null for impossible or absent dates', () => {
    expect(detectDateFromFilename('Report_31-02-69.xls')).toBeNull();
    expect(detectDateFromFilename('report.xls')).toBeNull();
    expect(detectDateFromFilename('Report_v2.1.3.xls')).toBeNull();
  });
});

describe('detectDaysFromFilename', () => {
  const days = (name: string, today = '2027-01-04') => { const r = detectDaysFromFilename(name, today, '2026-08-25'); return r && (r.from === r.to ? r.from : r.from + '..' + r.to); };
  it('reads one day in every way it is written', () => {
    for (const n of ['รายงาน_Report_24-12-69.xls', '24.12.2569.xlsx', '24-12-2026.xls', '2026-12-24.xls', 'ใช้ยา 24 ธ.ค. 69.xls', '24ธค69.xls', '24 ธันวาคม 2569.xls', '241269.xls', '24-12.xls', '24-12-69 (1).xls', '24-12-69_0830.xls', 'รายงาน ๒๔-๑๒-๖๙.xls']) expect([n, days(n)]).toEqual([n, '2026-12-24']);
  });
  it('reads the range written after days off', () => {
    for (const n of ['25-27-12-69.xls', '25-27 ธ.ค. 69.xls', '25-12-69 ถึง 27-12-69.xls', '25.12.2569-27.12.2569.xls', '2026-12-25_2026-12-27.xls', '25-27-12.xls', 'ใช้ยา 25-27 ธ.ค..xls']) expect([n, days(n)]).toEqual([n, '2026-12-25..2026-12-27']);
    for (const n of ['30-12-69 ถึง 3-1-70.xls', '30-12-69_3-1-70.xls', '30-12-3-1-70.xls', '30 ธ.ค. - 3 ม.ค. 70.xls', '30ธ.ค.69-3ม.ค.70.xls', '30.12.2569-3.1.2570.xls']) expect([n, days(n)]).toEqual([n, '2026-12-30..2027-01-03']);
    expect(days('4-7-12.xls', '2026-12-08')).toBe('2026-12-04..2026-12-07'); // the real one: it had been read as 4 July 2012
  });
  it('claims nothing it cannot stand by', () => {
    for (const n of ['report.xls', 'Report_v2.1.3.xls', 'HOSxP v4.65.12.24.xls', 'Report_31-02-69.xls', '05-01-70.xls', '10-01-69.xls', '1-9-69 ถึง 24-12-69.xls', '14-11.xls']) expect([n, days(n)]).toEqual([n, null]);
  });
});

describe('real HOSxP export shape (no title rows, strength-first names, print footer)', () => {
  it('reads header at row 0, keeps zero rows out, ignores the print-date footer', async () => {
    const buf = workbookBuffer([
      ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน', 'มูลค่า(บาท)', 'ต้นทุน(บาท)'],
      [1, '(HAD) ADREnaline - PL', '1 mg./ml.', 'Amphule (1 ml.)', '5', 9, 69.75, 54],
      [2, '(HAD) Adenosine', '3 mg/ml', 'Vial', '0', 0, 0, 0],
      [17, '10 mg. AMLODIPINE', '10 mg', 'เม็ด', '4', 121, 121, 38.72],
      ['ผู้พิมพ์ : x', 'พิมพ์จากเครื่อง RX-FRONT3  วันที่พิมพ์ 21 พฤศจิกายน 2569 เวลา 09:48 น.', 'CUSTOM-FORM', 'Page 16 of 16', '', '', '', ''],
    ]);
    const r = await parseHosxpUsageWorkbook(buf);
    expect(r.rows).toEqual([
      { name: '(HAD) ADREnaline - PL 1 mg./ml. Amphule (1 ml.)', qty: 9 },
      { name: '10 mg. AMLODIPINE 10 mg เม็ด', qty: 121 },
    ]);
    expect(r.zeroRows).toBe(1);
    expect(r.dateRange).toBeNull(); // the print date must never be mistaken for the covered day
    expect(r.printedOn).toBe('2026-11-21T09:48');
  });
});

describe('CSV saved from the HOSxP report table', () => {
  const TABLE = [
    'รายงานการใช้ยา 20 พฤศจิกายน 2569',
    'No.,รายการยา,ความแรง,หน่วย,รายการ,จำนวน,มูลค่า(บาท),ต้นทุน(บาท)',
    '1,(HAD) ADREnaline - PL,1 mg./ml.,Amphule (1 ml.),5,9,69.75,54',
    '2,10 mg. AMLODIPINE,10 mg,เม็ด,4,"1,121",121,38.72',
    '3,PARACETAMOL,500 mg,เม็ด,4,0,0,0',
    ',รวม,,,,1130,190.75,92.72',
  ].join('\r\n');
  it('reads the quantity column, not the last (cost) column, and rebuilds the name like the .xls reader', () => {
    const r = parseHosxpUsageCsvTable(TABLE)!;
    expect(r.rows).toEqual([
      { name: '(HAD) ADREnaline - PL 1 mg./ml. Amphule (1 ml.)', qty: 9 },
      { name: '10 mg. AMLODIPINE 10 mg เม็ด', qty: 1121 },
    ]);
    expect(r.zeroRows).toBe(1);
    expect(r.totalsIgnored).toBe(1);
    expect(r.dateRange).toEqual({ from: '2026-11-20', to: '2026-11-20' });
  });
  it('accepts a BOM and a semicolon or tab separator', () => {
    for (const sep of [';', '\t']) {
      const r = parseHosxpUsageCsvTable('\uFEFF' + TABLE.replace(/"1,121"/, '1121').replace(/,/g, sep))!;
      expect(r.rows.map((x) => x.qty)).toEqual([9, 1121]);
    }
  });
  it('keeps a quoted name that contains commas in one cell', () => {
    const r = parseHosxpUsageCsvTable('รายการยา,จำนวน\n"Drug A, formulation B",50')!;
    expect(r.rows).toEqual([{ name: 'Drug A, formulation B', qty: 50 }]);
  });
  it('returns null for a header-less name,qty file so the simple reader still handles it', () => {
    expect(parseHosxpUsageCsvTable('AMLODIPINE 10 mg,121\nPARA,5')).toBeNull();
  });
  it('a two-column list keeps its commas, its day and its total; what is not clearly one drug and one amount is named', () => {
    const r = parseHosxpUsageCsvTable('รายงานการใช้ยา วันที่ 24/12/2569\nชื่อยา,จำนวน\nVitamin B, forte,50\nPARA 500 mg,1,234\nVitamin B1,6,12,50\n"Gauze 4""",3\nรวม,1,287')!;
    expect(r.rows).toEqual([{ name: 'Vitamin B, forte', qty: 50 }, { name: 'PARA 500 mg', qty: 1234 }, { name: 'Gauze 4"', qty: 3 }]);
    expect(r).toMatchObject({ dateRange: { from: '2026-12-24', to: '2026-12-24' }, totals: { ok: 1, wrong: null }, skipped: 1 });
    expect(r.unread[0]).toContain('Vitamin B1');
  });
  it('finds the separator by the heading, not by the commas inside names and amounts', () => {
    for (const d of ['\t', ';']) {
      expect(parseHosxpUsageCsvTable(['ชื่อยา', 'จำนวน'].join(d) + '\nVitamin B1,6,12' + d + '1,200\nGauze 4"' + d + '5\nPARA' + d + '7')!.rows).toEqual([{ name: 'Vitamin B1,6,12', qty: 1200 }, { name: 'Gauze 4"', qty: 5 }, { name: 'PARA', qty: 7 }]);
    }
    expect(parseHosxpUsageCsvTable('รายการยา; จำนวนที่ใช้ประจำวัน\nNo.,รายการยา,หน่วย,จำนวน\n1,PARA,เม็ด,7')!.rows).toEqual([{ name: 'PARA เม็ด', qty: 7 }]);
  });
  it('reads a list without a heading that is set apart by tabs; two amounts on a line, or an unreadable first line, are reported and never guessed', () => {
    expect(parseUsageCsvTextWithSkipped('Vitamin B1,6,12\t1,200\nPARA\t500 mg\tเม็ด\t30\nAMLO;45')).toEqual({ rows: [{ name: 'Vitamin B1,6,12', qty: 1200 }, { name: 'PARA 500 mg เม็ด', qty: 30 }, { name: 'AMLO', qty: 45 }], skipped: 0, unread: [] });
    expect(parseUsageCsvTextWithSkipped('PARA 5x\nAMLO\t12\t1,440.00\nDrug B,3')).toEqual({ rows: [{ name: 'Drug B', qty: 3 }], skipped: 2, unread: ['PARA 5x', 'AMLO\t12\t1,440.00'] });
  });
  it('splitCsvRows handles CRLF, escaped quotes and a missing final newline', () => {
    expect(splitCsvRows('a,"b ""c""",d\r\ne,f')).toEqual([['a', 'b "c"', 'd'], ['e', 'f']]);
  });
});

describe('decodeTextBytes', () => {
  it('reads UTF-8 as is', () => {
    expect(decodeTextBytes(new TextEncoder().encode('ยา,5').buffer as ArrayBuffer)).toBe('ยา,5');
  });
  it('falls back to Windows-874 (Thai ANSI CSV) instead of garbling the names', () => {
    const bytes = new Uint8Array([0xc2, 0xd2, 0x2c, 0x35]); // "ยา,5" in TIS-620/Windows-874
    expect(decodeTextBytes(bytes.buffer as ArrayBuffer)).toBe('ยา,5');
  });
});

describe('every line of the file is accounted for', () => {
  const T = ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน'];
  it('checks the sum against the file\'s own "รวม" row', async () => {
    const good = await parseHosxpUsageWorkbook(workbookBuffer([T, [1, 'Drug A', '10 mg', 'เม็ด', 3, '1,200.00'], [2, 'Drug B', '5 mg', 'เม็ด', 3, 7], ['', 'รวม', '', '', '', '1,207']]));
    expect(good.totals).toEqual({ ok: 1, wrong: null });
    const cut = await parseHosxpUsageWorkbook(workbookBuffer([T, [1, 'Drug A', '10 mg', 'เม็ด', 3, 1200], ['', 'รวม', '', '', '', 1207]]));
    expect(cut.totals).toEqual({ ok: 0, wrong: { stated: 1207, read: 1200 } });
  });
  it('adds up a report that runs over two sheets with one grand total, and goes on counting', async () => {
    const r = await parseHosxpUsageWorkbook(multiSheetBuffer([[T, [1, 'Drug A', '10 mg', 'เม็ด', 3, 5]], [T, [2, 'Drug B', '5 mg', 'เม็ด', 3, 7], ['', 'รวมทั้งสิ้น', '', '', '', 12]]]));
    expect(r.rows).toHaveLength(2);
    expect(r.totals).toEqual({ ok: 1, wrong: null });
    expect(r.missingNos).toEqual([]);
  });
  it('names the numbered lines that are missing', async () => {
    const r = await parseHosxpUsageWorkbook(workbookBuffer([T, [1, 'Drug A', '10 mg', 'เม็ด', 3, 5], [4, 'Drug B', '5 mg', 'เม็ด', 3, 7]]));
    expect(r.missingNos).toEqual([2, 3]);
  });
  it('keeps what it could not read, as printed, and does not count blank lines, section titles or page footers', async () => {
    const r = await parseHosxpUsageWorkbook(workbookBuffer([T, ['', 'ยาฉีด', '', '', '', ''], [1, 'Drug A', '10 mg', 'เม็ด', 3, '3x10'], ['', '', '', '', '', ''], [2, 'Drug B', '5 mg', 'เม็ด', 3, 7], ['ผู้พิมพ์ : x', 'พิมพ์จากเครื่อง A วันที่พิมพ์ 21 พฤศจิกายน 2569', '', 'Page 1 of 1', '', '']]));
    expect(r.rows).toEqual([{ name: 'Drug B 5 mg เม็ด', qty: 7 }]);
    expect(r.unread).toEqual(['1 · Drug A · 10 mg · เม็ด · 3 · 3x10']);
  });
  it('does not deduct twice when a sheet is a copy of another', async () => {
    const sheet = [T, [1, 'Drug A', '10 mg', 'เม็ด', 3, 5]];
    const r = await parseHosxpUsageWorkbook(multiSheetBuffer([sheet, sheet]));
    expect(r.rows).toHaveLength(1);
    expect(r.sheetsIgnored).toBe(1);
  });
  it('is not misled by a title that names both columns in one cell', async () => {
    const r = await parseHosxpUsageWorkbook(workbookBuffer([['รายงานรายการยาและจำนวนที่ใช้ วันที่ 24/12/2569'], ['No.', 'รายการยา', 'หน่วย', 'จำนวน'], [1, 'PARA', 'เม็ด', 7]]));
    expect(r).toMatchObject({ rows: [{ name: 'PARA เม็ด', qty: 7 }], dateRange: { from: '2026-12-24' } });
  });
  it('refuses two amount columns, and finds a heading that spans two rows', async () => {
    await expect(parseHosxpUsageWorkbook(workbookBuffer([['รายการยา', 'จำนวน', 'จำนวน'], ['Drug A', 5, 6]]))).rejects.toThrow('คอลัมน์จำนวน 2 คอลัมน์');
    const r = await parseHosxpUsageWorkbook(workbookBuffer([['No.', 'รายการยา', 'การใช้', ''], ['', '', 'รายการ', 'จำนวน'], [1, 'Drug A', 3, 5]]));
    expect(r.rows).toEqual([{ name: 'Drug A', qty: 5 }]);
  });
  it('reads a web page or a text file saved as .xls, also in the old Thai encoding, without turning a strength into a date', async () => {
    const thai = (t: string) => Uint8Array.from([...t].map((ch) => { const c = ch.codePointAt(0)!; return c < 128 ? c : c - 0xe00 + 0xa0; })).buffer as ArrayBuffer;
    const html = '<html><table><tr><td>รายการยา</td><td>ความแรง</td><td>หน่วย</td><td>จำนวน</td></tr><tr><td>Drug A</td><td>1-2 mg</td><td>เม็ด</td><td>1,558.00</td></tr></table></html>';
    for (const buf of [thai(html), new TextEncoder().encode(html).buffer as ArrayBuffer, thai('รายการยา\tความแรง\tหน่วย\tจำนวน\r\nDrug A\t1-2 mg\tเม็ด\t"1,558.00"')]) {
      expect((await parseHosxpUsageWorkbook(buf)).rows).toEqual([{ name: 'Drug A 1-2 mg เม็ด', qty: 1558 }]);
    }
  });
  it('reads Thai from an Excel 95 file, and leaves every other workbook alone', async () => {
    // the writer cannot store Thai in this format: same-length placeholders first, then the Windows-874 bytes in their place
    const put = new Map<string, string>(), ph = (t: string) => { const k = ('Q' + String(put.size).padStart(2, '0') + 'Z'.repeat(99)).slice(0, t.length); put.set(k, t); return k; };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[ph('รายงานการใช้ยา 24 ธ.ค. 2569')], [ph('รายการยา'), ph('ความแรง'), ph('หน่วยนับ'), ph('จำนวนที่ใช้')], [ph('ยาหม่อง'), '15 g', ph('ขวดแก้ว'), 5]]), 'S');
    const b = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'biff5' }) as ArrayBuffer), at = (k: string) => { let i = 0; while (![...k].every((ch, j) => b[i + j] === ch.charCodeAt(0))) i++; return i; };
    for (const [k, t] of put) b.set([...t].map((ch) => { const c = ch.charCodeAt(0); return c < 128 ? c : c - 0xe00 + 0xa0; }), at(k));
    expect(await parseHosxpUsageWorkbook(b.buffer as ArrayBuffer)).toMatchObject({ rows: [{ name: 'ยาหม่อง 15 g ขวดแก้ว', qty: 5 }], dateRange: { from: '2026-12-24', to: '2026-12-24' } });
    for (const s of [[[['Fentanyl 50 µg', '±5 °C', 3]]], [[['ยา', 'Fentanyl 50 µg']]]]) expect(thaiFromOldExcel(s)).toBe(s);
  });
  it('takes an amount only when it is clearly one number', () => {
    expect(['1,234.50', '1 234', '๑๒', '30 เม็ด', 7, '0'].map(parseQty)).toEqual([1234.5, 1234, 12, 30, 7, 0]);
    expect(['3x10', '1,5', '5-10', '', '-', '10/25'].map(parseQty)).toEqual([null, null, null, null, null, null]);
  });
});

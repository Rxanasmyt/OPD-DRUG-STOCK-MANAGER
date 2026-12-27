// Which screen a file belongs to is read from the file itself: people drop, share and rename files in every way.
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { readerLost, sortFile, sortFiles } from './attach';

const file = (data: string | Uint8Array | number[], name: string, at = 1): File => {
  const u = typeof data === 'string' ? new TextEncoder().encode(data) : Uint8Array.from(data), f = new File([u], name, { lastModified: at });
  Object.defineProperty(f, 'arrayBuffer', { value: async () => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) }); return f;
};
const book = (rows: unknown[][], type: 'xlsx' | 'biff8' = 'xlsx'): Uint8Array => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'S'); return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: type }) as ArrayBuffer); };
const REPORT = [['รายงานการใช้ยา 25 ธันวาคม 2569'], ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน', 'มูลค่า', 'ต้นทุน'], [1, 'Testazole', '400 mg.', 'เม็ด', 3, 120, 360, 90]];
const SLIP = 'ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099001\n9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,T1,6\nรายการรวม,1,รายการ,มูลค่ารวม,700.00';
const tis = (t: string) => [...t].map((c) => { const n = c.charCodeAt(0); return n >= 0xe01 && n <= 0xe5b ? n - 0xe01 + 0xa1 : n; });

describe('sortFile', () => {
  it('a HOSxP report, whatever kind of file it is and whatever it is called', async () => {
    const web = '<html><table>' + REPORT.map((r) => '<tr>' + r.map((c) => `<td>${c}</td>`).join('') + '</tr>').join('') + '</table></html>';
    for (const f of [file(book(REPORT), 'a.xlsx'), file(book(REPORT, 'biff8'), 'a.xls'), file(book(REPORT), 'ไฟล์จากไลน์'), file(web, 'a.xls'), file(tis(web), 'a.xls'), file(REPORT.map((r) => r.join('\t')).join('\n'), 'a.xls'), file(tis(REPORT.map((r) => r.join(',')).join('\n')), 'a.csv')])
      expect(await sortFile(f), f.name).toMatchObject({ door: 'hosxp', day: '2026-12-25' });
    expect(await sortFile(file('Testazole 400 mg,120', 'usage_24-12-69.csv'))).toMatchObject({ door: 'hosxp', day: '2026-12-24' });
    expect(await sortFile(file('Testazole 400 mg\t1,200\nVitamin B1,6,12\t30', 'usage_24-12-69.txt'))).toMatchObject({ door: 'hosxp', day: '2026-12-24' });
    expect(await sortFile(file('วันที่ 25 ธันวาคม 2569\nชื่อยา\tจำนวน\nVitamin B1,6,12\t1,200', 'a.txt'))).toMatchObject({ door: 'hosxp', day: '2026-12-25' });
  });
  it('a warehouse slip: csv, workbook, web page, PDF', async () => {
    const rows = SLIP.split('\n').map((l) => l.split(','));
    for (const f of [file(SLIP, 's.csv'), file(book(rows), 's.xlsx'), file(tis(SLIP), 's.txt'), file('<table>' + rows.map((r) => '<tr>' + r.map((c) => `<td>${c}</td>`).join('') + '</tr>').join('') + '</table>', 's.xls'), file('%PDF-1.4 x', 'noname')])
      expect((await sortFile(f)).door, f.name).toBe('slip');
  });
  it('says why a file cannot be used', async () => {
    expect((await sortFile(file('', 'a.xls'))).why).toContain('ว่างเปล่า');
    expect((await sortFile(file([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3], 'IMG.jpg'))).why).toContain('รูปภาพ');
    expect((await sortFile(file([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 'IMG.HEIC'))).why).toContain('รูปภาพ');
    expect((await sortFile(file('บันทึกการประชุม', 'memo.txt'))).why).toContain('ไม่พบตารางยา');
    expect(await sortFile(file(book([['งบ', 'เดือน'], [1, 2]]), 'budget.xlsx'))).toMatchObject({ door: null });
    expect((await sortFile(file([0x50, 0x4b, 3, 4, 9, 9, 9, 9], 'broken.xlsx'))).why).toContain('ไฟล์อาจเสียหาย');
  });
  it('days are put in order and a file picked twice counts once', async () => {
    const f = (d: string) => file(book([[`รายงานการใช้ยา ${d} ธันวาคม 2569`], ...REPORT.slice(1)]), d + '.xlsx');
    const c = f('27'), out = await sortFiles([c, file(SLIP, 's.csv'), f('25'), f('26'), c]);
    expect(out.map((x) => x.file.name)).toEqual(['25.xlsx', '26.xlsx', '27.xlsx', 's.csv']);
  });
  it('a lost connection while the reader itself is fetched is not blamed on the file', () => {
    expect(readerLost(new TypeError('Failed to fetch dynamically imported module: https://x/assets/xlsx-1.js'))).toBe(true);
    expect(readerLost(new Error('Unsupported ZIP file'))).toBe(false);
  });
});

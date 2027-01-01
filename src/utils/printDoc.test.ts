import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { docHtml, printDoc, shelf } from './printDoc';
import { printExecutiveSummarySheet, printKpiReportSheet, printPickListSheet, printReplenishSheet, printRequisitionCheckSheet, type ReplenishRow, type ReqCheckRow } from './print';
import type { DailyMetrics } from '../types';
afterEach(() => vi.restoreAllMocks());

describe('เอกสารที่พิมพ์จากแอป — หัว/ท้ายแบบเดียวกัน', () => {
  it('carries the hospital, the title, who printed it, and the page number of the document it belongs to', () => {
    const h = docHtml({ title: 'ใบทดสอบ', printedBy: 'ภก.ตัวอย่าง', facts: ['3 รายการ'], sub: 'หมายเหตุ', banner: 'ห้ามพลาด', body: '<p>เนื้อหา</p>' });
    expect(h).toContain('โรงพยาบาลกรงปินัง');
    expect(h).toMatch(/<h1[^>]*>ใบทดสอบ<\/h1>/);
    expect(h).toContain('ผู้จัดทำ ภก.ตัวอย่าง');
    expect(h).toContain('3 รายการ');
    expect(h).toContain('class="dban">ห้ามพลาด');
    expect(h).toMatch(/@bottom-left \{[^}]*ใบทดสอบ/);
    expect(h).toMatch(/@bottom-right \{[^}]*counter\(page\)[^}]*counter\(pages\)/);
  });
  it('one of a series says which one in bold under the title, and at the foot of every page', () => {
    const h = docHtml({ title: 'ใบขอเบิก', series: 'ประจำเดือนมกราคม 2570 รอบที่ 1', body: '' });
    expect(h).toContain('</h1><b class="ser">ประจำเดือนมกราคม 2570 รอบที่ 1</b>'); expect(h).toMatch(/@bottom-left \{ content: "ใบขอเบิก · ประจำเดือนมกราคม 2570 รอบที่ 1"/);
    expect(docHtml({ title: 'ใบอื่น', body: '' })).not.toContain('class="ser"');
  });
  it('escapes everything that came from a person', () => {
    const h = docHtml({ title: 'a<script>x', printedBy: '<b>me', facts: ['<i>f'], sub: '<u>s', banner: '<s>b', body: '', signers: [{ role: '<em>r', name: '<q>n' }] });
    for (const bad of ['a<script>x', '<b>me', '<i>f', '<u>s', '<s>b', '<em>r', '<q>n']) expect(h).not.toContain(bad);
  });
  it('named signers have no date line; an unnamed place to sign has one; none asked for, none printed', () => {
    const named = docHtml({ title: 't', body: '', signers: [{ role: 'ผู้ขอเบิก', name: 'นางสาวตัวอย่าง' }] });
    expect(named).toContain('( นางสาวตัวอย่าง )'); expect(named).not.toContain('วันที่ ....');
    expect(docHtml({ title: 't', body: '', signers: [{ role: 'ผู้นับ' }] })).toContain('วันที่ ....');
    expect(docHtml({ title: 't', body: '' })).not.toContain('<div class="sg"');
  });
  it('puts the places to sign in the last table, so that they never end up on a sheet of their own; without a table they simply follow', () => {
    const sign = [{ role: 'ผู้นับ' }];
    const h = docHtml({ title: 't', signers: sign, body: '<table><thead><tr><th>a</th><th class="x">b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody>\n    </table>\n' });
    expect(h).toMatch(/<td>2<\/td><\/tr><tr class="sgr"><td colspan="2"><div class="sg"/);
    expect(docHtml({ title: 't', signers: sign, body: '<div>x</div>' })).toMatch(/<div>x<\/div><div class="sg"/);
    expect(h).toContain('.sgr { break-before: avoid; }');
  });
  it('reports a blocked pop-up', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    expect(printDoc({ title: 't', body: '' })).toBe(false);
  });
});

describe('รหัสชั้นในตาราง', () => {
  it('breaks after a slash only, never inside a code', () => {
    expect(shelf('FR2-3-3/FR-SVC2')).toBe('<span class="nw">FR2-3-3/</span><wbr><span class="nw">FR-SVC2</span>'.replace('/</span>', '</span>/'));
    expect(shelf('J4')).toBe('J4'); expect(shelf('')).toBe('—'); expect(shelf('<b>-')).not.toContain('<b>');
  });
});

describe('รายงานตัวชี้วัด', () => {
  const days = (n: number) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10), totalStockValue: 1, receivedQty: 0, receivedCount: 0, dispensedQty: 0, parErrorCount: 0, stockoutCount: 0, usedMedCount: 0, activeUserCount: 0, receiveApprovedCount: 0 })) as unknown as DailyMetrics[];
  const html = (n: number) => { let h = ''; vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (x: string) => { h = x; }, close() {} } } as unknown as Window); printKpiReportSheet(days(n)); return h; };
  it('puts a month of days in two halves so the report stays on one page, every day once; a longer range runs on as one table', () => {
    const h = html(30);
    expect(h.match(/<table class="daily">/g)).toHaveLength(2);
    expect(h.match(/<tr><td class="nw">/g)).toHaveLength(30);
    expect(html(60).match(/<table class="daily">/g)).toHaveLength(1);
  });
});

describe('ภาพรวมสำหรับผู้บริหาร', () => {
  it('prints baht and days without the drug’s own unit behind them', () => {
    let html = '';
    vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (h: string) => { html = h; }, close() {} } } as unknown as Window);
    printExecutiveSummarySheet([{ label: 'มูลค่า', value: '1 บาท' }], [{ name: 'Alpha 5 mg', unit: 'เม็ด', a: '12,000', b: '54,321' }], [{ name: 'Beta 5 mg', unit: 'ขวด', a: '8,200', b: '21' }]);
    expect(html).toMatch(/12,000 <[^>]*>เม็ด/);
    expect(html).toMatch(/>54,321<\/td>/);
    expect(html).toMatch(/>21<\/td>/);
  });
});

describe('พิมพ์แดชบอร์ดคืนยา', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  it('opens the scrolling frame on paper, or the report is cut off after one screenful', () => {
    expect(css).toMatch(/body :has\(\.dash-print-root\) \{[^}]*overflow: visible !important/);
  });
  it('prints on white even when "Background graphics" is ticked', () => {
    expect(css).toMatch(/html, body, #root \{[^}]*background: #fff !important/);
    expect(css).toMatch(/body :has\(\.dash-print-root\) \{ background: none !important/);
  });
  it('leaves the offset and rotation of the ring’s slices alone — they are the data', () => {
    for (const m of css.matchAll(/([^{}]*\.dash-donut-seg[^{}]*)\{([^}]*)\}/g)) { expect(m[2]).not.toContain('stroke-dashoffset'); expect(m[2]).not.toContain('transform:'); }
  });
});

describe('ลำดับและตัวเลขบนกระดาษ', () => {
  const capture = () => { const o = { html: '' }; vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (h: string) => { o.html = h; }, close() {} } } as unknown as Window); return o; };
  it('the refill list follows the shelves as they are walked, a drug without a shelf last', () => {
    const o = capture();
    printPickListSheet(['M10', '', 'M6', 'M9'].map((bin) => ({ bin, name: 'drug' + bin + '.', qty: 1, unit: 'เม็ด' })), 'h', 's');
    const at = ['>drugM6.', '>drugM9.', '>drugM10.', '>drug.'].map((x) => o.html.indexOf(x));
    expect(at.every((x) => x > 0)).toBe(true);
    expect(at).toEqual(at.slice().sort((a, b) => a - b));
  });
  it('KPI sheet: a shelf that only reads 0 is not printed as out of stock', () => {
    const o = capture();
    const row = (date: string, x: object) => ({ date, totalStockValue: 1000, receivedQty: 0, receivedCount: 0, dispensedQty: 0, parErrorCount: 0, stockoutCount: 66, usedMedCount: 253, activeUserCount: 1, receiveApprovedCount: 0, ...x }) as unknown as DailyMetrics;
    printKpiReportSheet([row('2026-12-26', { stockoutUnsure: 63 })], { fromDate: '2026-12-26', toDate: '2026-12-26' });
    expect(o.html).toContain('ยาที่ชั้นหมดจริงล่าสุด'); expect(o.html).toContain('<b class="red">1.2%</b>'); expect(o.html).toContain('3/253 รายการ · ยอดในแอปเป็น 0 แต่ยังจ่ายได้ 63');
    expect(o.html).not.toContain('26.1%');
    printKpiReportSheet([row('2026-12-20', {})], { fromDate: '2026-12-20', toDate: '2026-12-20' }); // a day saved before the two were told apart
    expect(o.html).toContain('ยอดในแอปเป็น 0 66 รายการ (ยังไม่แยกยอดที่ไม่ตรง)'); expect(o.html).not.toContain('26.1%');
  });
  it('a chart of small counts has whole-number gridlines, each once', () => {
    const o = capture();
    const row = (date: string, n: number) => ({ date, totalStockValue: 1000, receivedQty: 0, receivedCount: 0, dispensedQty: 0, parErrorCount: n, stockoutCount: 0, usedMedCount: 10, activeUserCount: 1, receiveApprovedCount: 0 }) as unknown as DailyMetrics;
    printKpiReportSheet([row('2026-12-01', 0), row('2026-12-02', 2)], { fromDate: '2026-12-01', toDate: '2026-12-02' });
    const svg = o.html.slice(o.html.indexOf('par ผิดพลาด (รายการ)')).split('</svg>')[0]!;
    expect([...svg.matchAll(/text-anchor="end"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['0', '1', '2']);
  });
});

describe('ใบตรวจนับก่อนเบิก', () => {
  it('is walked: the substock room by shelf, then the dispensing shelves, then what the app does not keep', () => {
    let html = '';
    vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (h: string) => { html = h; }, close() {} } } as unknown as Window);
    const row = (name: string, bin: string, p: Partial<ReqCheckRow> = {}): ReqCheckRow => ({ bin, name, unit: 'เม็ด', code: '1', qty: 10, shelf: false, counted: false, ...p });
    printRequisitionCheckSheet([row('Zero.', '', { qty: null }), row('Shelf.', 'A1', { shelf: true }), row('Eleven.', 'C4-11'), row('Three.', 'C4-3'), row('NoBin.', '')], { title: 'เม็ด', printedBy: 'ก' });
    const at = ['>ห้อง substock (3', '>Three.', '>Eleven.', '>NoBin.', '>ชั้นหน้างาน', '>Shelf.', '>แอปไม่มียอด', '>Zero.'].map((x) => html.indexOf(x));
    expect(at.every((x) => x > 0)).toBe(true);
    expect(at).toEqual(at.slice().sort((a, b) => a - b));
    expect(html).toContain('นับเป็น</span> <b>เม็ด</b>'); // no balance: says what to count it in
    expect([...html.matchAll(/<td class="no">(\d+)</g)].map((m) => m[1])).toEqual(['1', '2', '3', '4', '5']);
  });
});

describe('ใบเติมหน้างาน', () => {
  const row = (name: string, p: Partial<ReplenishRow> = {}): ReplenishRow => ({ id: name, bin: 'A1', from: 'S1', fromQty: 500, name, unit: 'เม็ด', min: 50, max: 200, have: 10, qty: 130, short: 0, route: 'oral', ...p });
  const html = (rows: ReplenishRow[], o: Partial<Parameters<typeof printReplenishSheet>[1]> = {}) => {
    let out = '';
    vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (h: string) => { out = h; }, close() {} } } as unknown as Window);
    expect(printReplenishSheet(rows, { printedBy: 'ก', ...o })).toBe(true);
    return out;
  };
  it('numbers only what can be picked; empty substock and drugs without one follow in lists of their own', () => {
    const h = html([row('Pickme.', { packSize: 60, short: 50 }), row('Empty.', { qty: 0, fromQty: 0 })], { direct: [row('Syrup.', { qty: 0, have: 3 })], held: [{ name: 'Held.', reason: 'รอบริษัท' }] });
    expect([...h.matchAll(/<td class="no">(\d+)</g)].map((m) => m[1])).toEqual(['1']);
    expect(h).toContain('2 กล่อง + 10 <span class="s">(130 เม็ด)</span>'); expect(h).toContain('ยังขาด 50');
    const at = ['>Pickme.', 'substock เป็น 0 — ต้องเบิกคลังใหญ่ 1 รายการ', '>Empty.', 'ไม่มี substock — รับจากคลังใหญ่ขึ้นชั้นโดยตรง 1 รายการ', '>Syrup.', 'ยาขาดชั่วคราว 1 รายการ', '>Held.'].map((x) => h.indexOf(x));
    expect(at.every((x) => x > 0)).toBe(true); expect(at).toEqual(at.slice().sort((a, b) => a - b));
    expect(h).toContain('<i>3 / 50</i>'); expect(h).toContain('หยิบ 1 · ต้องรับจากคลัง 2 รายการ');
  });
  it('follows the substock shelves within each group, so the walk to pick goes one way; no shelf code comes last', () => {
    const rows = [row('Fourth.', { from: '', bin: 'A1' }), row('Third.', { from: 'C10', bin: 'A2' }), row('Second.', { from: 'C2', bin: 'B9' }), row('First.', { from: 'C2', bin: 'B3' }), row('Injected.', { from: 'A1', bin: 'A1', route: 'injection' })];
    for (const cart of [false, true]) {
      const h = html(rows, { cart }), at = ['First.', 'Second.', 'Third.', 'Fourth.'].map((x) => h.indexOf('>' + x));
      expect(at.every((x) => x > 0)).toBe(true); expect(at).toEqual(at.slice().sort((a, b) => a - b));
      expect(h.indexOf('>Injected.') > at[3]! || h.indexOf('>Injected.') < at[0]!).toBe(true); // its own group, whatever its shelf
      expect(h).toContain('เรียงตามชั้น substock');
    }
  });
  it('a drug marked as short, with some left in the substock, is picked last in a group of its own', () => {
    const h = html([row('Held.', { held: true, from: 'A1' }), row('Usual.', { from: 'Z9' })]), at = ['>Usual.', 'ยาขาดชั่วคราว — substock ยังมีให้เติม (1 รายการ)', '>Held.'].map((x) => h.indexOf(x));
    expect(at.every((x) => x > 0)).toBe(true); expect(at).toEqual(at.slice().sort((a, b) => a - b));
  });
  it('the sheet for drugs chosen on screen says where to pick and how many boxes too', () => {
    const h = html([row('Chosen.', { packSize: 100, qty: 200 })], { cart: true });
    expect(h).toContain('<h1>ใบจัดยาเติมชั้น</h1>'); expect(h).toContain('<b>S1</b>'); expect(h).toContain('2 กล่อง <span class="s">(200 เม็ด)</span>'); expect(h).not.toContain('class="nil"');
  });
});

// Regression test for a real request: "อยากให้มีรายละเอียดของ par stock แต่ละตัว จำนวนที่ต้องเบิก
// เป็นจำนวนกล่อง มีรายละเอียดจำนวนเป็นเม็ดข้างล่าง และยอดคงเหลือ ณ ปัจจุบันที่ทำใบเบิก" —
// printWarehouseRequestList (AppContext.tsx) now sets par/curBalance/boxes on its rows; this
// locks in that printPickListSheet renders them as described AND that the other two pick-list
// sheets (ใบจัดยาเติมชั้น/ใบเติมหน้างานประจำวัน, which never set these) keep their original layout —
// see PickListRow.par's own doc comment for why this is optional/additive, same pattern as
// pickBin/route before it.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { printPickListSheet, type PickListRow } from './print';

function captureWrittenHtml(): { getHtml: () => string } {
  let html = '';
  const fakeDoc = {
    open: () => {},
    write: (chunk: string) => { html += chunk; },
    close: () => {},
  };
  vi.spyOn(window, 'open').mockReturnValue({ document: fakeDoc } as unknown as Window);
  return { getHtml: () => html };
}

afterEach(() => vi.restoreAllMocks());

const WAREHOUSE_ROWS: PickListRow[] = [
  // Boxed med — primary display is the box count, with the exact unit qty as a secondary detail.
  { bin: 'A1', name: 'Amoxicillin 500mg', qty: 510, unit: 'เม็ด', par: 500, curBalance: 0, boxes: 17 },
  // Not a boxed med (no real packSize) — falls back to the plain qty/unit the other two sheets
  // already show, same as before this round.
  { bin: 'B2', name: 'Insulin NPH', qty: 12, unit: 'ขวด', par: 30, curBalance: 18, boxes: 0 },
];

const PLAIN_ROWS: PickListRow[] = [
  { bin: 'A1', name: 'Amoxicillin 500mg', qty: 30, unit: 'เม็ด' },
];

describe('printPickListSheet — par/คงเหลือ columns regression', () => {
  it('shows Par and คงเหลือ columns, and a box-primary/unit-secondary qty cell, when rows set them', () => {
    const { getHtml } = captureWrittenHtml();
    printPickListSheet(WAREHOUSE_ROWS, 'ใบขอเบิกจากคลังใหญ่', 'ทดสอบ', { bin: 'ชั้นวาง substock', qty: 'จำนวนที่ควรเบิก' });
    const html = getHtml();

    expect(html).toContain('<th class="par">Par</th>');
    expect(html).toContain('<th class="curbal">คงเหลือ</th>');
    // Boxed row: box count is the PRIMARY figure, exact unit qty is the secondary detail —
    // inline (one line, not stacked — see qtyCell()'s own doc comment in print.ts for why).
    expect(html).toContain('<span class="qtybox">17 กล่อง</span> <span class="qtysub">(510 เม็ด)</span>');
    // Par/balance values printed for both rows.
    expect(html).toContain('<td class="par">500</td>');
    expect(html).toContain('<td class="curbal">0</td>');
    expect(html).toContain('<td class="par">30</td>');
    expect(html).toContain('<td class="curbal">18</td>');
  });

  it('falls back to a plain qty/unit cell for a row with no real box size (boxes: 0)', () => {
    const { getHtml } = captureWrittenHtml();
    printPickListSheet(WAREHOUSE_ROWS, 'ใบขอเบิกจากคลังใหญ่', 'ทดสอบ');
    const html = getHtml();

    // Insulin NPH (boxes: 0) must print as a plain "12 ขวด" cell, never a "0 กล่อง" line.
    expect(html).toContain('<td class="qty">12 <span class="unit">ขวด</span></td>');
    expect(html).not.toContain('0 กล่อง');
  });

  it('never shows the Par/คงเหลือ columns or box-primary layout when no row sets par (the other two pick-list sheets)', () => {
    const { getHtml } = captureWrittenHtml();
    printPickListSheet(PLAIN_ROWS, 'ใบเติมหน้างานประจำวัน', 'ทดสอบ');
    const html = getHtml();

    expect(html).not.toContain('class="par"');
    expect(html).not.toContain('class="curbal"');
    expect(html).not.toContain('class="qtybox"');
    expect(html).toContain('<td class="qty">30 <span class="unit">เม็ด</span></td>');
  });

  // Real-world follow-up request: "อาจจะไม่ต้อง มี par substock แต่ต้องมี min max ของชั้นวางยา...
  // ขอดูทั้ง 3 ค่า (Min, Max, คงเหลือปัจจุบัน)" — printTodayReplenishList now packs floor Min/Max
  // into `par` as a plain string instead of a single number, with a matching header-label
  // override, while curBalance still carries floor's current qty as a plain number as before.
  const REPLENISH_ROWS: PickListRow[] = [
    { bin: 'A1', name: 'Amoxicillin 500mg', qty: 100, unit: 'เม็ด', par: '50 / 200', curBalance: 10, boxes: 1 },
  ];

  it('renders a string par (floor Min/Max) as-is, with its own header label override', () => {
    const { getHtml } = captureWrittenHtml();
    printPickListSheet(REPLENISH_ROWS, 'ใบเติมหน้างานประจำวัน', 'ทดสอบ', { bin: 'ชั้น', qty: 'จำนวนที่ต้องหยิบ', par: 'Min / Max' });
    const html = getHtml();

    expect(html).toContain('<th class="par">Min / Max</th>');
    expect(html).toContain('<th class="curbal">คงเหลือ</th>'); // curBalance keeps its default label
    expect(html).toContain('<td class="par">50 / 200</td>');
    expect(html).toContain('<td class="curbal">10</td>');
  });
  it('keeps a unit that starts with a figure apart from the quantity', () => {
    const { getHtml } = captureWrittenHtml();
    printPickListSheet([{ bin: 'A', name: 'x', qty: 44, unit: '30 dose/กล่อง', par: 52, curBalance: 8 }], 'h', 's');
    expect(getHtml()).toContain('44 × <span class="unit">30 dose/กล่อง</span>');
  });
  it('the requisition: code, name, strength, unit and Max in columns of their own, no shelf', () => {
    const { getHtml } = captureWrittenHtml();
    printPickListSheet([{ bin: 'A1', whCode: '110', name: 'Testazole', strength: '5 mg.', unit: 'Amp (1 ml.)', qty: 200, boxes: 2, par: 1500, curBalance: 30, carryOver: 70 }], 'h', 's', undefined, {}, [], [], { approveCol: true, signers: [] });
    const html = getHtml(), heads = [...html.matchAll(/<th class="[a-z]+">([^<]*)<\/th>/g)].map((m) => m[1]);
    expect(heads).toEqual(['ที่', 'รหัสยา', 'รายการยา', 'ความแรง', 'หน่วย', 'Max', 'คงเหลือ', 'ยาที่ค้าง', 'จำนวนขอเบิก', 'อนุมัติ', '✓']);
    const row = /<tbody>([\s\S]*?)<\/tbody>/.exec(html)![1]!;
    expect([...row.matchAll(/<td class="[a-z]+">([\s\S]*?)<\/td>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ''))).toEqual(['1', '110', 'Testazole', '5 mg.', 'Amp (1 ml.)', '1,500', '30', '70', '2 กล่อง (200)', '', '☐']);
  });
});

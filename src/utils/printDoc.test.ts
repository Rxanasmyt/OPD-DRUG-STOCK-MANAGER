import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { docHtml, printDoc } from './printDoc';
import { printExecutiveSummarySheet } from './print';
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
  it('reports a blocked pop-up', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    expect(printDoc({ title: 't', body: '' })).toBe(false);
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
  it('leaves the offset and rotation of the ring’s slices alone — they are the data', () => {
    for (const m of css.matchAll(/([^{}]*\.dash-donut-seg[^{}]*)\{([^}]*)\}/g)) { expect(m[2]).not.toContain('stroke-dashoffset'); expect(m[2]).not.toContain('transform:'); }
  });
});

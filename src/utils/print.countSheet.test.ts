import { describe, it, expect, vi, afterEach } from 'vitest';
import { printCountSheet, printDeliveryChase } from './print';
afterEach(() => vi.restoreAllMocks());
describe('ใบเดินนับ', () => {
  it('walks the shelves in order (A2 before A10, no code last), leaves room to write, and escapes names', () => {
    let html = '';
    vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (h: string) => { html = h; }, close() {} } } as unknown as Window);
    expect(printCountSheet([{ bin: '', name: 'Nobin', unit: 'เม็ด' }, { bin: 'A10', name: 'Ten', unit: 'เม็ด', packSize: 1000 }, { bin: 'A2', name: 'Two <b>', unit: 'ขวด' }], { place: 'หน้างาน', printedBy: 'ก' })).toBe(true);
    expect(html.indexOf('Two &lt;b&gt;')).toBeGreaterThan(0);
    expect(html.indexOf('>Two &lt;')).toBeLessThan(html.indexOf('>Ten<'));
    expect(html.indexOf('>Ten<')).toBeLessThan(html.indexOf('>Nobin<'));
    expect(html).toContain('1,000');
  });
  it('reports a blocked pop-up', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    expect(printCountSheet([], { place: 'x', printedBy: 'y' })).toBe(false);
  });
});

describe('ใบตามของ', () => {
  it('keeps the given order, shows asked / received / owed, escapes names, and reports a blocked window', () => {
    let html = '';
    vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (h: string) => { html = h; }, close() {} } } as unknown as Window);
    const row = (name: string) => ({ code: '1100', name, unit: 'เม็ด', asked: 4000, received: 1500, owed: 2500, left: 30, date: '15 ธ.ค. 69' });
    expect(printDeliveryChase([row('Zed <i>'), row('Alpha')], { printedBy: 'ก' })).toBe(true);
    expect(html.indexOf('Zed &lt;i&gt;')).toBeLessThan(html.indexOf('Alpha'));
    expect(html).toContain('4,000'); expect(html).toContain('2,500'); expect(html).toContain('ค้าง 2 รายการ');
    vi.spyOn(window, 'open').mockReturnValue(null);
    expect(printDeliveryChase([], { printedBy: 'ก' })).toBe(false);
  });
});

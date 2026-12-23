import { describe, it, expect, vi, afterEach } from 'vitest';
import { printCountSheet } from './print';
afterEach(() => vi.restoreAllMocks());
describe('ใบเดินนับ', () => {
  it('walks the shelves in order (A2 before A10, no code last), leaves room to write, and escapes names', () => {
    let html = '';
    vi.spyOn(window, 'open').mockReturnValue({ document: { open() {}, write: (h: string) => { html = h; }, close() {} } } as unknown as Window);
    expect(printCountSheet([{ bin: '', name: 'Nobin', unit: 'เม็ด' }, { bin: 'A10', name: 'Ten', unit: 'เม็ด', packSize: 1000 }, { bin: 'A2', name: 'Two <b>', unit: 'ขวด' }], { place: 'หน้างาน', printedBy: 'ก' })).toBe(true);
    expect(html.indexOf('Two &lt;b&gt;')).toBeGreaterThan(0);
    expect(html.indexOf('Two')).toBeLessThan(html.indexOf('Ten'));
    expect(html.indexOf('Ten')).toBeLessThan(html.indexOf('Nobin'));
    expect(html).toContain('1,000');
  });
  it('reports a blocked pop-up', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    expect(printCountSheet([], { place: 'x', printedBy: 'y' })).toBe(false);
  });
});

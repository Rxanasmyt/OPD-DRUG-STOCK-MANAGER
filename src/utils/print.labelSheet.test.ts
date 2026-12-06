// Live-print findings (A4 print of the real label sheets): a plain `1fr` column has an `auto` minimum, so the lot sheet's columns came out
// uneven and the lot code wrapped in the narrow ones; and every QR was a <rect> per module (23 MB for 447 shelf labels).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { printLabelSheet, type PrintLabel } from './print';
import { encodeQr } from './qr';

function capture() {
  let html = '';
  vi.spyOn(window, 'open').mockReturnValue({ document: { open: () => {}, write: (c: string) => { html += c; }, close: () => {} } } as unknown as Window);
  return () => html;
}
afterEach(() => vi.restoreAllMocks());

const lot = (n: number): PrintLabel => ({ payload: encodeQr('lot', `LOT-MED0${n}-ABC123`), id: `LOT-MED0${n}-ABC123`, title: 'Amoxicillin 500 mg', sub: 'lot X · exp 01 ม.ค. 70', ward: 'opd' } as PrintLabel);

describe('printLabelSheet (lot / location sheets)', () => {
  it('uses equal-width columns that cannot be stretched by long content', () => {
    const html = capture();
    printLabelSheet([lot(141), lot(29)], 'ฉลาก lot');
    expect(html()).toContain('grid-template-columns: repeat(3, minmax(0, 1fr))');
    expect(html()).not.toMatch(/repeat\(\d, 1fr\)/);
  });
  it('draws each QR as one <path>, keeping a 100-label sheet far below the old ~5 MB', () => {
    const html = capture();
    printLabelSheet(Array.from({ length: 100 }, (_, i) => lot(100 + i)), 'ฉลาก lot');
    expect(html()).not.toContain('<rect');
    expect(html().length).toBeLessThan(600_000);
  });
});

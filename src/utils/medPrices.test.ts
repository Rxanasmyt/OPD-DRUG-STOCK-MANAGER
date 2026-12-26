import { describe, it, expect } from 'vitest';
import { baht, deliveriesOf, priceMove } from './medPrices';
import type { MedPrices } from '../types';

const m = (points: MedPrices['points'], extra = {}): MedPrices => ({ medId: 'm1', name: 'Testazole 5 mg', unit: 'เม็ด', points, ...extra });
describe('price history of a drug', () => {
  it('puts the lots of one slip together, by unit whatever the pack, oldest delivery first', () => {
    const d = deliveriesOf(m([
      { t: 'b', d: '2026-12-25', no: '2', p: 50, k: 100, q: 6400, c: 'BER001' }, { t: 'c', d: '2026-12-25', no: '2', p: 34, k: 100, q: 2600, c: 'PHO002' },
      { t: 'a', d: '2026-11-02', no: '1', p: 300, k: 1000, q: 1000, c: 'BER001' },
    ]));
    expect(d.map((x) => [x.no, x.qty, Math.round(x.price * 1000) / 1000, x.companies])).toEqual([['1', 1000, 0.3, ['BER001']], ['2', 9000, 0.454, ['BER001', 'PHO002']]]);
  });
  it('leaves out a receipt that was cancelled', () => {
    expect(deliveriesOf(m([{ t: 'a', d: '2026-11-02', no: '1', p: 300, k: 100, q: 100 }, { t: 'b', d: '2026-12-25', no: '2', p: 9, k: 1, q: 100 }], { void: ['b'] })).map((x) => x.no)).toEqual(['1']);
  });
  it('up, down, unchanged (rounding is not a change of price), and the first time', () => {
    expect(priceMove(1.1, 1)).toMatchObject({ move: 'up' }); expect(Math.round(priceMove(1.1, 1).pct)).toBe(10);
    expect(priceMove(0.9, 1).move).toBe('down'); expect(priceMove(0.15515, 0.1552).move).toBe('same');
    expect(priceMove(1, null).move).toBe('first'); expect(priceMove(1, 0).move).toBe('first');
  });
  it('keeps the third decimal only below a baht', () => { expect([baht(0.155), baht(0.32), baht(13.3)]).toEqual(['0.155', '0.32', '13.30']); });
});

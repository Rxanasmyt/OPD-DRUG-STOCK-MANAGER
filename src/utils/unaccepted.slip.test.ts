import { describe, expect, it } from 'vitest';
import { acceptedWithoutNo, unitsOnSlip } from './unaccepted';
import type { Advance } from '../types';

const AT = Date.parse('2027-01-05T10:00:00+07:00');
const a = (o: Partial<Advance> = {}): Advance => ({ id: 'a', medId: '1', name: 'ยา ก', unit: 'เม็ด', qty: 100, settled: 0, open: false, slip: 'OOC-1', lotNo: '', txId: 't', ts: AT - 86400000, by: 'x', closedTs: AT, closedNote: 'ปิดเอง', ...o });

describe('goods accepted by hand and their slip', () => {
  it('the rest of an entry came with the slip it was accepted under, and only with that one', () => {
    expect(unitsOnSlip(a({ closedNote: 'ใบเบิก 77', real: ['77'] }), '77')).toBe(100);
    expect(unitsOnSlip(a({ closedNote: 'ใบเบิก 77', real: ['66', '77'], settled: 40 }), '77')).toBe(60);
    expect(unitsOnSlip(a({ closedNote: 'ใบเบิก 77', real: ['66', '77'], settled: 40 }), '66')).toBe(40);
    expect(unitsOnSlip(a({ open: true, settled: 40 }), '66')).toBe(40);
  });
  it('without a number: asked for a slip dated up to that day, never for a later one, a loan, or goods handed back', () => {
    const ask = (x: Advance, d?: string) => acceptedWithoutNo([x], d).length;
    expect([ask(a(), '2027-01-05'), ask(a()), ask(a(), '2027-01-06'), ask(a({ lender: 'รพ.ตัวอย่าง' })), ask(a({ closedNote: 'คืนของแล้ว 100', settled: 100 }))]).toEqual([1, 1, 0, 0, 0]);
  });
});

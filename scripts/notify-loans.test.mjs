import { describe, expect, it } from 'vitest';
import { loansDue } from './notify-low-stock.mjs';

const at = (s) => Date.parse(s + '+07:00'), a = (o) => ({ open: true, lender: 'รพ.สมมติ หนึ่ง', medId: '1', qty: 10, settled: 0, due: '2027-01-08', ...o });
describe('loans to hand back in the morning message', () => {
  it('names each hospital once, from two days before, late ones first; nothing without a day, handed back, or from the warehouse', () => {
    const rows = [a({}), a({ medId: '2' }), a({ lender: 'รพ.สมมติ สอง', due: '2027-01-05' }), a({ lender: 'รพ.สมมติ สาม', due: '2027-01-10' }), a({ lender: 'x', due: '' }), a({ lender: 'y', settled: 10 }), a({ lender: 'z', open: false }), a({ lender: undefined })];
    expect(loansDue(rows, at('2027-01-07T08:30:00'))).toEqual([{ late: true, text: 'รพ.สมมติ สอง — 1 รายการ · เลยกำหนด 2 วัน' }, { late: false, text: 'รพ.สมมติ หนึ่ง — 2 รายการ · อีก 1 วัน' }]);
    expect(loansDue([a({})], at('2027-01-08T00:05:00'))[0].text).toContain('ครบกำหนดวันนี้'); expect(loansDue([a({})], at('2027-01-05T23:59:00'))).toEqual([]);
  });
});

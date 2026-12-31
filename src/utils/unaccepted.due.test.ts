import { describe, expect, it } from 'vitest';
import { daysToDue, dueOf, dueText } from './unaccepted';
import type { Advance } from '../types';

const a = (o: Partial<Advance>): Advance => ({ id: 'x', medId: '1', name: 'n', unit: 'u', qty: 10, settled: 0, open: true, slip: '', lotNo: '', txId: 't', ts: 0, by: 'b', lender: 'รพ.สมมติ', ...o });
const at = (s: string) => Date.parse(s + '+07:00');
describe('the day a loan goes back', () => {
  it('counts Thai calendar days, to the minute around midnight', () => {
    expect(daysToDue('2027-01-05', at('2027-01-04T23:59:00'))).toBe(1); expect(daysToDue('2027-01-05', at('2027-01-05T00:01:00'))).toBe(0); expect(daysToDue('2027-01-05', at('2027-01-08T06:00:00'))).toBe(-3);
    expect(dueText('2027-01-05', at('2027-01-05T12:00:00'))).toBe('ครบกำหนดคืนวันนี้'); expect(dueText('2027-01-05', at('2027-01-08T12:00:00'))).toBe('เลยกำหนดคืน 3 วัน'); expect(dueText('2027-01-05', at('2027-01-03T12:00:00'))).toBe('อีก 2 วันครบกำหนดคืน');
  });
  it('takes the earliest day of what is still owed', () => {
    expect(dueOf([a({ due: '2027-02-01' }), a({ due: '2027-01-10', settled: 10 }), a({ due: '' }), a({})])).toBe('2027-02-01'); expect(dueOf([a({ due: '' })])).toBeNull();
  });
});

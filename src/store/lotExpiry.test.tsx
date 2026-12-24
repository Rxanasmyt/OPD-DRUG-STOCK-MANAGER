// "ใส่วันหมดอายุ": the units move into a lot with the real date (lot dates are locked by the rules) and the balance never changes.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ExpiryFill, endOfMonth } from '../components/ExpiryFill';
import ConfirmDialog from '../components/ConfirmDialog';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, getLastTransactionWrites, seedDoc } from '../test-utils/firebaseTestDouble';
import { unknownExpiry } from './selectors';
import type { Lot, Med } from '../types';
import { readDraft, writeDraft } from '../utils/draft';

const YEAR = new Date().getFullYear();
const MED = { id: 'm1', code: 'MED-0001', name: 'AAA 5 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', binSub: 'S1', used30: 0, usedPrev30: 0, volatility: 1 };
const PLACE = Date.now() + 100 * 365 * 86400000;
const adj = { id: 'l1', medId: 'm1', code: 'x', lotNo: 'ปรับยอด (นับสต็อก)', qty: 300, exp: PLACE, loc: 'ปรับยอด' };

async function open(lots: Record<string, unknown>[]) {
  renderWithApp(<><ExpiryFill /><ConfirmDialog /></>);
  await signInAs('u1', { role: 'tech', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); seedDoc('meds/m1', MED);
  await waitFor(() => expect(hasListener('lots')).toBe(true));
  fireCollection('lots', lots); lots.forEach((l) => seedDoc('lots/' + String(l.id), l));
  await screen.findByTestId('expiry-fill');
}
const pick = (month: string, year: number) => {
  fireEvent.change(screen.getByLabelText('เดือนหมดอายุ AAA 5 mg'), { target: { value: month } });
  fireEvent.change(screen.getByLabelText('ปีหมดอายุ AAA 5 mg'), { target: { value: String(year) } });
};

describe('ใส่วันหมดอายุ', () => {
  it('moves the whole lot to the end of the chosen month, without a lot number from the count', async () => {
    await open([adj]);
    expect(screen.getByTestId('expiry-fill')).toHaveTextContent('substock 1 lot ยังไม่รู้วันหมดอายุ');
    pick('8', YEAR + 1);
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(getLastTransactionWrites().length).toBe(2));
    const w = getLastTransactionWrites();
    expect(w.find((x) => x.path === 'lots/l1')!.data).toEqual({ qty: 0 });
    const made = w.find((x) => x.kind === 'set')!.data;
    expect(made).toMatchObject({ medId: 'm1', qty: 300, exp: Date.parse(YEAR + 1 + '-08-31T00:00:00+07:00') });
    expect('lotNo' in made).toBe(false);
  });
  it('only part of the lot, into a lot that already has that date', async () => {
    const exp = endOfMonth(YEAR + 1, 8);
    await open([adj, { id: 'l2', medId: 'm1', code: 'y', qty: 50, exp, loc: 'x' }]);
    pick('8', YEAR + 1);
    fireEvent.click(screen.getByRole('button', { name: /มีหลายวันหมดอายุ/ }));
    const qty = screen.getByLabelText('จำนวนที่เป็นวันนี้');
    fireEvent.change(qty, { target: { value: '301' } });
    expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    fireEvent.change(qty, { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(getLastTransactionWrites().length).toBe(2));
    const w = getLastTransactionWrites();
    expect(w.find((x) => x.path === 'lots/l1')!.data).toEqual({ qty: 180 });
    expect(w.find((x) => x.path === 'lots/l2')!.data).toEqual({ qty: 170 });
  });
  it('asks before recording a date that has passed', async () => {
    await open([adj]);
    pick('1', YEAR - 1);
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    expect(await screen.findByText(/หมดอายุแล้ว .* บันทึกวันนี้จริงหรือไม่/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'ยกเลิก' }));
    expect(getLastTransactionWrites()).toHaveLength(0);
  });
  it('counts what nobody can judge: no date or the placeholder of a count, active drugs with stock only', () => {
    const lots = [adj, { ...adj, id: 'b', exp: undefined, qty: 10 }, { ...adj, id: 'c', exp: Date.now() + 86400000 }, { ...adj, id: 'd', qty: 0 }, { ...adj, id: 'e', medId: 'gone' }] as unknown as Lot[];
    expect(unknownExpiry([MED as unknown as Med], lots)).toEqual({ lots: 2, total: 3, value: 620 });
  });
  it('leap years and month ends', () => {
    expect(new Date(endOfMonth(2028, 2)).toISOString()).toBe('2028-02-28T17:00:00.000Z');
    expect(new Date(endOfMonth(2027, 12)).toISOString()).toBe('2027-12-30T17:00:00.000Z');
  });
});

describe('draft on this device', () => {
  it('comes back for the same user within a shift, and is gone once cleared', () => {
    writeDraft('rq', 'u1', { a: 1 });
    expect(readDraft('rq', 'u1')).toEqual({ a: 1 });
    expect(readDraft('rq', 'u2')).toBeNull();
    localStorage.setItem('opd-rq-u1', JSON.stringify({ ts: Date.now() - 9 * 3600000, value: { a: 1 } }));
    expect(readDraft('rq', 'u1')).toBeNull();
    writeDraft('rq', 'u1', null);
    expect(localStorage.getItem('opd-rq-u1')).toBeNull();
  });
});

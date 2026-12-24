// "ใส่วันหมดอายุ": the units move into a lot with the real date (lot dates are locked by the rules) and the balance never changes.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ExpiryFill } from '../components/ExpiryFill';
import { ExpiryPicker } from '../components/ExpiryPicker';
import ConfirmDialog from '../components/ConfirmDialog';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, getLastTransactionWrites, seedDoc } from '../test-utils/firebaseTestDouble';
import { expiryMatters, unknownExpiry } from './selectors';
import { useState } from 'react';
import { render } from '@testing-library/react';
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
    expect(screen.getByTestId('expiry-fill')).toHaveTextContent('ยาใช้ช้า 1 lot ยังไม่รู้วันหมดอายุ');
    pick('8', YEAR + 1);
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(getLastTransactionWrites().length).toBe(2));
    const w = getLastTransactionWrites();
    expect(w.find((x) => x.path === 'lots/l1')!.data).toEqual({ qty: 0 });
    const made = w.find((x) => x.kind === 'set')!.data;
    expect(made).toMatchObject({ medId: 'm1', qty: 300, exp: new Date(YEAR + 1 + '-08-31').getTime() }); // the same reading as รับเข้า
    expect('lotNo' in made).toBe(false);
  });
  it('only part of the lot, into a lot that already has that date', async () => {
    const exp = new Date(YEAR + 1 + '-08-31').getTime();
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
    expect(unknownExpiry([MED as unknown as Med], lots)).toEqual({ lots: 2, total: 3, value: 620, slow: 2 });
  });
  it('only slow stock is worth chasing (the owner made dates optional): lasts ~4 months, or nothing dispensed', () => {
    const m = (used30: number) => ({ ...MED, used30 }) as unknown as Med;
    expect(expiryMatters(m(0), 10)).toBe(true);
    expect(expiryMatters(m(600), 310)).toBe(false); // ~30 a day
    expect(expiryMatters(m(600), 3000)).toBe(true);
  });
});

describe('ExpiryPicker', () => {
  function Host({ start = '' }) { const [v, setV] = useState(start); return <><ExpiryPicker value={v} onChange={setV} /><output>{v || '-'}</output><button onClick={() => setV('')}>clear</button><button onClick={() => setV('2031-02-28')}>scan</button></>; }
  const sel = (n: string) => screen.getByLabelText(n) as HTMLSelectElement;
  const out = () => document.querySelector('output')!.textContent;
  const set = (n: string, v: string) => fireEvent.change(sel(n), { target: { value: v } });
  it('month and year give the last day of that month; a day can be added; 31 never leaks into a short month', () => {
    render(<Host />);
    set('เดือนหมดอายุ', '2'); expect(out()).toBe('-');
    set('ปีหมดอายุ', '2028'); expect(out()).toBe('2028-02-29');
    set('เดือนหมดอายุ', '1'); set('วันที่หมดอายุ', '30'); expect(out()).toBe('2028-01-30');
    set('เดือนหมดอายุ', '2'); expect(out()).toBe('2028-02-29');
    set('ปีหมดอายุ', ''); expect(out()).toBe('-'); expect(sel('เดือนหมดอายุ').value).toBe('2');
  });
  it('follows a date set from outside (label scan) and a cleared form', () => {
    render(<Host start="2027-08-15" />);
    expect([sel('เดือนหมดอายุ').value, sel('ปีหมดอายุ').value, sel('วันที่หมดอายุ').value]).toEqual(['8', '2027', '15']);
    fireEvent.click(screen.getByText('scan'));
    expect([sel('เดือนหมดอายุ').value, sel('ปีหมดอายุ').value, sel('วันที่หมดอายุ').value]).toEqual(['2', '2031', '']);
    fireEvent.click(screen.getByText('clear'));
    expect([sel('เดือนหมดอายุ').value, sel('ปีหมดอายุ').value]).toEqual(['', '']);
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

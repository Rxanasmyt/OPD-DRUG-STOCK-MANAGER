import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoxQty } from './BoxQty';
import { boxSum, joinQty, qtyWords, splitQty, unitSlip } from '../utils/boxQty';

const last = { v: '' };
function Field({ start = '', pack, usual = 0 }: { start?: string; pack?: number; usual?: number }) {
  const [v, setV] = useState(start); last.v = v;
  return <><BoxQty value={v} onChange={setV} unit="เม็ด" packSize={pack} usual={usual} /><button onClick={() => setV('')}>ล้าง</button></>;
}
const box = () => screen.getByLabelText('จำนวนกล่อง') as HTMLInputElement, loose = () => screen.getByLabelText('เศษ (เม็ด)') as HTMLInputElement;
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } });
afterEach(() => vi.useRealTimers());

describe('BoxQty — boxes and loose units are two fields', () => {
  it('counts 5 in the box field as five boxes, 20 in the other as twenty tablets, and says the total', () => {
    render(<Field pack={100} />);
    type(box(), '5'); expect(last.v).toBe('500');
    type(loose(), '20'); expect(last.v).toBe('520');
    expect(screen.getByTestId('qty-sum')).toHaveTextContent('รวม520เม็ด5 กล่อง × 100 + 20');
    type(box(), ''); type(loose(), ''); expect(last.v).toBe(''); // nothing typed is not zero
  });
  it('keeps what was typed where it was typed, even a full box of loose tablets', () => {
    render(<Field pack={100} />);
    type(loose(), '250'); expect(last.v).toBe('250'); expect(loose().value).toBe('250'); expect(box().value).toBe('');
    expect(screen.getByTestId('qty-sum')).toHaveTextContent('2 กล่อง × 100 + 50');
  });
  it('opens a stored number as boxes and loose units, and follows one that is cleared from outside', () => {
    render(<Field start="1320" pack={500} />);
    expect(box().value).toBe('2'); expect(loose().value).toBe('320');
    fireEvent.click(screen.getByText('ล้าง')); expect(box().value).toBe(''); expect(loose().value).toBe('');
  });
  it('asks for units alone when the drug has no box size', () => {
    render(<Field />);
    expect(screen.queryByLabelText('จำนวนกล่อง')).toBeNull();
    type(screen.getByLabelText('จำนวน (เม็ด)') as HTMLInputElement, '30'); expect(last.v).toBe('30');
  });
  it('+ and − move one box and leave the loose units alone', () => {
    render(<Field start="120" pack={100} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'เพิ่ม 1 กล่อง' })); fireEvent.pointerUp(screen.getByRole('button', { name: 'เพิ่ม 1 กล่อง' }));
    expect(last.v).toBe('220');
    for (let i = 0; i < 2; i++) { const b = screen.getByRole('button', { name: 'ลด 1 กล่อง' }); fireEvent.pointerDown(b); fireEvent.pointerUp(b); }
    expect(last.v).toBe('20'); expect(screen.getByRole('button', { name: 'ลด 1 กล่อง' })).toBeDisabled();
  });
  it('holding + goes on counting from the latest number', () => {
    vi.useFakeTimers(); render(<Field pack={100} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'เพิ่ม 1 กล่อง' }));
    act(() => { vi.advanceTimersByTime(450 + 110 * 4 + 5); }); fireEvent.pointerUp(screen.getByRole('button', { name: 'เพิ่ม 1 กล่อง' }));
    expect(last.v).toBe('500'); act(() => { vi.advanceTimersByTime(900); }); expect(last.v).toBe('500');
  });
  it('tablets typed as boxes: asked once the hand rests, put right in one press, never by itself', () => {
    vi.useFakeTimers(); render(<Field pack={100} usual={900} />);
    type(box(), '500'); expect(screen.queryByTestId('qty-slip')).toBeNull();
    act(() => { vi.advanceTimersByTime(750); });
    expect(last.v).toBe('50000'); expect(screen.getByTestId('qty-slip')).toHaveTextContent('500 กล่อง');
    fireEvent.click(screen.getByRole('button', { name: 'ที่จริงคือ 500 เม็ด' }));
    expect(last.v).toBe('500'); expect(box().value).toBe('5'); expect(screen.queryByTestId('qty-slip')).toBeNull();
  });
  it('boxes typed as tablets: the same the other way round', () => {
    vi.useFakeTimers(); render(<Field pack={100} usual={900} />);
    type(loose(), '5'); act(() => { vi.advanceTimersByTime(750); });
    fireEvent.click(screen.getByRole('button', { name: 'ที่จริงคือ 5 กล่อง (500 เม็ด)' })); expect(last.v).toBe('500');
  });
});

describe('boxQty', () => {
  it('splits and joins without losing a unit', () => {
    for (const pack of [undefined, 1, 10, 30, 100, 1000]) for (let q = 1; q < 2500; q += 7) expect(joinQty(splitQty(String(q), pack), pack)).toBe(String(q));
    expect(splitQty('0', 100)).toEqual({ boxes: '0', loose: '' }); expect(joinQty(splitQty('0', 100), 100)).toBe('0'); expect(joinQty(splitQty('', 100), 100)).toBe('');
  });
  it('puts a quantity in words', () => {
    expect(boxSum(500, 100)).toBe('5 กล่อง × 100'); expect(boxSum(40, 100)).toBe(''); expect(boxSum(40, undefined)).toBe('');
    expect(qtyWords(520, 100, 'เม็ด')).toBe('5 กล่อง × 100 + 20 = 520 เม็ด'); expect(qtyWords(40, 100, 'เม็ด')).toBe('40 เม็ด');
  });
  it('does not question an ordinary delivery', () => {
    expect(unitSlip({ boxes: '12', loose: '' }, 100, 900)).toBeNull(); expect(unitSlip({ boxes: '20', loose: '' }, 10, 150)).toBeNull();
    expect(unitSlip({ boxes: '5', loose: '20' }, 100, 900)).toBeNull(); expect(unitSlip({ boxes: '', loose: '500' }, 100, 900)).toBeNull();
    expect(unitSlip({ boxes: '', loose: '60' }, 1000, 100)).toBeNull();
  });
});

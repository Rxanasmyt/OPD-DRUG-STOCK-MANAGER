// "ใส่ไว้แล้วแต่ยังไม่ได้บันทึก" on the first page: a basket survives closing the app, so the first page has to say it is there.
import { describe, it, expect } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { UnsavedWork } from './UnsavedWork';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';

let app: ReturnType<typeof useApp>;
const Page = () => { app = useApp(); return <UnsavedWork />; };
const med = (id: string) => ({ id, code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 0, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 });
async function open() {
  renderWithApp(<Page />);
  await signInAs('u1', { role: 'tech', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  act(() => { fireCollection('meds', [med('a'), med('b')]); fireCollection('lots', [{ id: 'l1', medId: 'a', qty: 500 }, { id: 'l2', medId: 'b', qty: 500 }]); });
}

describe('unsaved work on the first page', () => {
  it('shows nothing when there is nothing, and one button for each kind of work left', async () => {
    await open();
    expect(screen.queryByTestId('unsaved-work')).not.toBeInTheDocument();
    act(() => { app.setCartQty(asMedId('a'), '100'); app.setCartQty(asMedId('b'), '50'); });
    const box = screen.getByTestId('unsaved-work');
    expect(box).toHaveTextContent('เติมหน้างาน 2 ตัว');
    act(() => { app.setCountInput(asMedId('a'), '12'); app.setSubCountInput(asMedId('b'), '0'); }); // 0 is a count; an emptied box is not
    expect(box).toHaveTextContent('นับสต็อก 2 ตัว');
    act(() => { app.setSubCountInput(asMedId('b'), ''); });
    expect(box).toHaveTextContent('นับสต็อก 1 ตัว');
    await act(async () => { await app.addRecvMany([{ medId: asMedId('a'), qty: 30, lotNo: 'L1' }]); });
    expect(box).toHaveTextContent('ใบรับเข้า 1 รายการ');
  });
  it('amounts written on the refill sheet count until they are saved', async () => {
    const at = Date.now() - 3600000;
    localStorage.setItem('opd-refill-written-u1', JSON.stringify({ ts: Date.now(), value: { [at]: { qty: { a: 100, b: 50 }, full: [] } } }));
    await open();
    expect(screen.getByTestId('unsaved-work')).toHaveTextContent('ลงตามใบ 2 ตัว');
    act(() => { fireCollection('txs', [{ id: 't1', type: 'transfer_to_floor', medId: 'a', name: 'ยา a', qty: 100, unit: 'เม็ด', by: 'x', ts: Date.now() }]); }); // somebody else entered one of them
    expect(screen.getByTestId('unsaved-work')).toHaveTextContent('ลงตามใบ 1 ตัว');
    fireEvent.click(screen.getByRole('button', { name: /ลงตามใบ/ })); expect(app.state.screen).toBe('refillsheet');
    localStorage.clear();
  });
  it('a tap goes to the page where it is saved', async () => {
    await open();
    act(() => { app.setCartQty(asMedId('a'), '100'); });
    fireEvent.click(screen.getByRole('button', { name: /เติมหน้างาน/ }));
    expect(app.state.screen).toBe('tconfirm');
    act(() => { app.removeFromCart(asMedId('a')); });
    await waitFor(() => expect(screen.queryByTestId('unsaved-work')).not.toBeInTheDocument());
  });
});

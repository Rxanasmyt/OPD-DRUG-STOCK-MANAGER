// Meds with NO substock stage must still show up on the เติมหน้างาน screen with the same usage / Min-Max info — but as a
// "รับเข้า" action (they are restocked by receiving straight onto the floor), never as a cart line.
import { describe, it, expect } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransferScreen from './TransferScreen';
import { useApp } from '../store/AppContext';
import { assessEmergency, needsWarehouseRequest, refillSplit } from '../store/selectors';
import type { Med } from '../types';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { code: 'MED-0001', unit: 'ขวด', dosageForm: 'น้ำ', price: 1, had: false, active: true, parSub: 50, parFloor: 100, bin: 'C7', used30: 300, usedPrev30: 300, volatility: 0 };
const SUBMED = { ...base, id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', floor: 10 };
const NOSUB = { ...base, id: 'm2', code: 'MED-0002', name: 'CPM Syrup 2 mg./5ml.', floor: 20, noSubstock: true };

function Probe() { const { state, goReceiveFor } = useApp(); return <><div data-testid="cart">{Object.keys(state.cart).join(',')}</div><div data-testid="screen">{state.screen}</div><span data-testid="recv">{state.recvMed ?? ''}</span><button onClick={() => goReceiveFor('m2' as never)} hidden>x</button></>; }

async function boot() {
  const user = userEvent.setup();
  renderWithApp(<><TransferScreen /><Probe /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [SUBMED, NOSUB]);
  fireCollection('lots', [{ id: 'l1', medId: 'm1', lotNo: 'L1', qty: 20, exp: Date.now() + 400 * 86400000 }]);
  return user;
}

describe('TransferScreen — meds without substock', () => {
  it('lists them with the usual info and a รับเข้า button instead of a cart stepper', async () => {
    const user = await boot();
    await user.click(await screen.findByRole('button', { name: /ต่ำกว่า Min/ }));
    await screen.findByText(NOSUB.name);
    expect(screen.getByText(/ไม่มี substock \(รับเข้าขึ้นหน้างานตรง\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'รับเข้า ' + NOSUB.name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'เพิ่มจำนวน ' + NOSUB.name })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เพิ่มจำนวน ' + SUBMED.name })).toBeInTheDocument(); // normal med unchanged
  });
  it('counts them under "ต่ำกว่า Min" with no way to put them in the cart', async () => {
    const user = await boot();
    await user.click(await screen.findByRole('button', { name: /ต่ำกว่า Min \(2\)/ }));
    await screen.findByText(NOSUB.name);
    expect(screen.queryByRole('button', { name: /เติมตาม p/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'เพิ่มจำนวน ' + NOSUB.name })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'เพิ่มจำนวน ' + SUBMED.name }));
    await waitFor(() => expect(screen.getByTestId('cart').textContent).toContain('m1'));
  });
  it('the รับเข้า button opens the receive screen for that med', async () => {
    const user = await boot();
    await user.click(await screen.findByRole('button', { name: /ต่ำกว่า Min/ }));
    await user.click(await screen.findByRole('button', { name: 'รับเข้า ' + NOSUB.name }));
    await waitFor(() => expect(screen.getByTestId('screen').textContent).toBe('receive'));
    expect(screen.getByTestId('recv').textContent).toBe('m2');
  });
});

// Live data: 9 drugs were set to "ไม่มี substock" after their substock had been counted. The card said "ย้ายขึ้นชั้นด้วย เติมหน้างาน" and had no way to do it.
describe('what is left in the substock of a drug that was set to have none', () => {
  it('is refilled and counted like any other; once it is gone the card goes back to รับเข้า', async () => {
    const user = await boot(), left = { id: 'l2', medId: 'm2', lotNo: 'L2', qty: 15, exp: Date.now() + 400 * 86400000 };
    act(() => fireCollection('lots', [left]));
    await user.click(await screen.findByRole('button', { name: /ต่ำกว่า Min/ }));
    expect(screen.queryByRole('button', { name: 'รับเข้า ' + NOSUB.name })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'นับ substock ' + NOSUB.name })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'เพิ่มจำนวน ' + NOSUB.name }));
    expect(screen.getByTestId('cart').textContent).toBe('m2');
    expect(screen.getByTestId('card-save')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ลดจำนวน ' + NOSUB.name }));
    act(() => fireCollection('lots', [{ ...left, qty: 0 }]));
    expect(await screen.findByRole('button', { name: 'รับเข้า ' + NOSUB.name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'นับ substock ' + NOSUB.name })).not.toBeInTheDocument(); // counting goods into a substock it does not have is how they got lost
  });
  it('counts as supply: it is not asked from the warehouse again, and the refill lists have it', () => {
    const m = { ...NOSUB, floor: 0 } as unknown as Med;
    expect([needsWarehouseRequest(m, 0), needsWarehouseRequest(m, 100)]).toEqual([true, false]);
    expect(assessEmergency(m, 0, { now: Date.now() }).emergency).toBe(true);
    expect(assessEmergency(m, 5000, { now: Date.now() }).emergency).toBe(false);
    expect(refillSplit([m], new Set(), () => 0)).toEqual({ ready: [], countFirst: [], noStock: [] });
    expect(refillSplit([m], new Set(), () => 15).ready).toEqual([m]);
  });
});

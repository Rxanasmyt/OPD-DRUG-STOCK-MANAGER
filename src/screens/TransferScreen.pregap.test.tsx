// "เติมก่อนหยุด": refilling only when below Min lets a half-full shelf run dry over the weekend (simulated: 3.9% of days for a steady drug);
// the chip + bulk action top up every shelf under 85% of Max before the gap.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import TransferScreen from './TransferScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const BELOW_MIN = { ...base, id: 'm1', code: 'MED-0001', name: 'ยา ต่ำกว่า Min', floor: 20 };     // Min 50 → below Min
const HALF_FULL = { ...base, id: 'm2', code: 'MED-0002', name: 'ยา ครึ่งชั้น', floor: 70 };       // above Min (50) but under 85 → pre-gap
const FULLISH = { ...base, id: 'm3', code: 'MED-0003', name: 'ยา เกือบเต็ม', floor: 90 };         // ≥ 85 → fine
const lots = ['m1', 'm2', 'm3'].map((id) => ({ id: 'l' + id, medId: id, qty: 500, lotNo: 'L' + id, exp: Date.now() + 400 * 86400000 }));

function CartProbe() { const { state } = useApp(); return <div data-testid="cart">{Object.entries(state.cart).map(([k, v]) => k + ':' + v).sort().join(',')}</div>; }

async function open() {
  renderWithApp(<><TransferScreen /><CartProbe /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [BELOW_MIN, HALF_FULL, FULLISH]); fireCollection('lots', lots);
}

describe('TransferScreen — เติมก่อนหยุด', () => {
  it('counts every shelf under 85% of Max (including those below Min), not the nearly-full one', async () => {
    await open();
    expect(await screen.findByTestId('pregap-chip')).toHaveTextContent('(2)');
  });

  it('the bulk action queues exactly those shelves up to par (Max − floor), leaving the nearly-full one alone', async () => {
    await open();
    fireEvent.click(await screen.findByTestId('pregap-chip'));
    fireEvent.click(await screen.findByTestId('pregap-fill'));
    await waitFor(() => expect(screen.getByTestId('cart')).toHaveTextContent('m1:80,m2:30'));
    expect(screen.getByTestId('cart')).not.toHaveTextContent('m3');
  });

  it('the pre-gap filter lists only those drugs', async () => {
    await open();
    fireEvent.click(await screen.findByTestId('pregap-chip'));
    await waitFor(() => expect(screen.queryByText('ยา เกือบเต็ม')).not.toBeInTheDocument());
    expect(screen.getByText('ยา ครึ่งชั้น')).toBeInTheDocument();
    expect(screen.getByText('ยา ต่ำกว่า Min')).toBeInTheDocument();
  });
});

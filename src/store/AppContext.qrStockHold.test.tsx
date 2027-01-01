// Regression test for a real, user-reported-pattern bug: a med flagged isOnStockHold()
// ("ยาขาดชั่วคราว" — see MedsScreen's own action) is excluded from TransferScreen's med list,
// HomeScreen's low-stock lists, and the old "fill all" button (each with its own "Bug fix (user-reported)"
// comment in AppContext.tsx), but scanning that med's shelf/med-label QR during a transfer
// resolved it independently of those filtered lists and added it straight to the cart via
// bump() with no isOnStockHold() check at all — silently bypassing the one rule every other
// cart-building path already enforces.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { asMedId } from '../types';
import { encodeQr } from '../utils/qr';
import { renderWithApp } from '../test-utils/renderWithApp';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = {
  id: asMedId('m1'), code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 1, bin: 'A1',
  used30: 0, usedPrev30: 0, volatility: 0,
  outOfStockSince: Date.now(), outOfStockReason: 'ผู้ผลิตแจ้งส่งล่าช้า',
};

// Real substock on hand (not just an empty shelf) — without this, bump() rejects the scan on
// its own pre-existing "substock ไม่มี...เหลือให้เติม" guard regardless of the fix under test,
// which would mask whether the isOnStockHold() check actually ran.
const LOT = { id: 'l1', medId: MED.id, qty: 100, lotNo: 'L1', exp: Date.now() + 90 * 86400000 };

function ScanToTransferHarness() {
  const { state, openScanSearch, qrDecoded } = useApp();
  return (
    <>
      <button onClick={() => openScanSearch('transfer')}>open-scanner</button>
      <button disabled={state.qrPurpose !== 'transfer'} onClick={() => qrDecoded(encodeQr('med', MED.code))}>decode-scan</button>
      <div data-testid="cart">{JSON.stringify(state.cart)}</div>
      <div data-testid="asked">{state.scanConfirmMedId}</div>
    </>
  );
}

describe('scanning a drug marked as temporarily short, to refill the shelf', () => {
  const scan = async (lots: unknown[]) => {
    const user = userEvent.setup();
    renderWithApp(<><ScanToTransferHarness /><Toast /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]); fireCollection('lots', lots as never);
    await user.click(screen.getByRole('button', { name: 'open-scanner' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'decode-scan' })).not.toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'decode-scan' }));
  };
  it('says why when the substock has none', async () => {
    await scan([]);
    await screen.findByText(MED.name + ' เป็นยาขาดชั่วคราว และ substock หมด — ไม่มีให้เติม');
    expect(screen.getByTestId('cart').textContent).toBe('{}'); expect(screen.getByTestId('asked').textContent).toBe('');
  });
  it('asks for the amount as for any drug while the substock has some', async () => {
    await scan([LOT]);
    await waitFor(() => expect(screen.getByTestId('asked').textContent).toBe(MED.id));
  });
});

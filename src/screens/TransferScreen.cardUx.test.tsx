// เติมหน้างาน card: the shortfall chip fills the cart, the empty qty field hints the amount, reference numbers sit on one quiet line,
// and a placeholder expiry (over-count "ปรับยอด" lot, stored 100 years ahead) reads "ไม่ทราบวันหมดอายุ" instead of a past-looking "69".
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransferScreen from './TransferScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { expLabel } from '../utils/format';

const MED = { id: 'm1', code: 'MED-0001', name: 'ACETYLCYSTEINE (Fluimucil) 200 mg ซอง (3g.)', unit: 'ซอง (3g.)', dosageForm: 'ผง', price: 1, had: false, active: true,
  parSub: 1500, parFloor: 600, floorMin: 280, floor: 0, bin: 'J8', used30: 1320, usedPrev30: 1300, volatility: 1, packSize: 60 };
const LOT = { id: 'l1', medId: 'm1', lotNo: 'ปรับยอด (นับสต็อก)', qty: 1740, exp: Date.now() + 100 * 365 * 86400000 };

describe('TransferScreen — card UX', () => {
  it('tap the "ต้องเติม" chip → the needed amount goes into the cart; hint in the empty field; one info line; unknown expiry', async () => {
    const user = userEvent.setup();
    renderWithApp(<TransferScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]); fireCollection('lots', [LOT]); fireCollection('floorLots', []);
    const input = await screen.findByLabelText('จำนวน ' + MED.name);
    expect(input).toHaveAttribute('placeholder', '600'); // Max 600 − shelf 0, substock holds 1,740
    expect(screen.getByTestId('tf-info-line')).toHaveTextContent('ซอง/วัน');
    expect(screen.getByTestId('tf-info-line')).toHaveTextContent('กล่องละ 60');
    expect(screen.getByText(/FEFO/)).toHaveTextContent('ไม่ทราบวันหมดอายุ');
    expect(screen.getByTestId('snap-sub-over')).toHaveTextContent('เกิน par 240');
    await user.click(screen.getByTestId('fill-need'));
    await waitFor(() => expect(screen.getByTestId('transfer-cart-bar')).toBeInTheDocument());
    expect(screen.queryByTestId('fill-need')).toBeNull(); // in the cart now — the chip is plain again
  });
  it('expLabel: a real date shows, a 100-years-ahead placeholder does not', () => {
    expect(expLabel(Date.now() + 100 * 365 * 86400000)).toBe('ไม่ทราบวันหมดอายุ');
    expect(expLabel(Date.parse('2027-06-30T00:00:00+07:00'))).toMatch(/70/);
  });
});
describe('TransferScreen — the chip fills exactly what it shows, capped by the substock', () => {
  it('substock smaller than the shortfall → fills the substock amount', async () => {
    const user = userEvent.setup();
    renderWithApp(<TransferScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...MED, packSize: undefined }]); fireCollection('lots', [{ ...LOT, qty: 250 }]); fireCollection('floorLots', []);
    const input = await screen.findByLabelText('จำนวน ' + MED.name);
    expect(input).toHaveAttribute('placeholder', '250');
    await user.click(screen.getByTestId('fill-need'));
    await waitFor(() => expect((screen.getByLabelText('จำนวน ' + MED.name) as HTMLInputElement).value).toBe('250'));
  });
});

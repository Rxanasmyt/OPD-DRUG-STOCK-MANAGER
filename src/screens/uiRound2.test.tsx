// UI round 2: loss-type tiles (expiring-lot badge, pressed state), High Alert switch.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustScreen from './AdjustScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-1', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const DAY = 86400000;

describe('ยาเสีย / ยาหมดอายุ tiles', () => {
  it('ยาหมดอายุ carries a badge with the lots expired or within 30 days, and each row says how long is left', async () => {
    const user = userEvent.setup();
    renderWithApp(<AdjustScreen only="loss" />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [
      { id: 'l1', code: 'L1', medId: 'm1', lotNo: 'A', exp: Date.now() - 2 * DAY, qty: 10 },
      { id: 'l2', code: 'L2', medId: 'm1', lotNo: 'B', exp: Date.now() + 10.5 * DAY, qty: 10 },
      { id: 'l3', code: 'L3', medId: 'm1', lotNo: 'C', exp: Date.now() + 200 * DAY, qty: 10 },
    ]);
    expect(await screen.findByTestId('expiring-badge')).toHaveTextContent('2 lot ใกล้/หมดอายุ');
    const damaged = screen.getByRole('button', { name: /ยาเสีย \/ ตัดออก/ });
    expect(damaged).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /ยาหมดอายุ/ }));
    expect(screen.getByRole('button', { name: /ยาหมดอายุ/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('หมดอายุแล้ว')).toBeInTheDocument();
    expect(screen.getByText(/^อีก 1[01] วัน$/)).toBeInTheDocument();
  });
});

describe('Settings — High Alert scan switch', () => {
  it('is a real switch that says its state (aria-checked), not a button naming the action', async () => {
    const { default: SettingsScreen } = await import('./SettingsScreen');
    renderWithApp(<SettingsScreen />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', []); fireCollection('lots', []);
    const sw = await screen.findByRole('switch', { name: /High Alert/ });
    expect(sw).toHaveAttribute('aria-checked', 'true'); // on by default (safety gate)
  });
});

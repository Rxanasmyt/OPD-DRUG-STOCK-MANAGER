// Friday checklist row: shelves under 85% of Max should be topped up before the weekend (shown only on Fridays, Bangkok time).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import HomeScreen from './HomeScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'ยา ครึ่งชั้น', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 70, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const FRIDAY = Date.UTC(2026, 11, 4, 3); // Fri 10:00 Bangkok
const WEDNESDAY = Date.UTC(2026, 11, 2, 3);

async function open(now: number) {
  const real = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => now + (real() % 1000));
  renderWithApp(<HomeScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); fireCollection('lots', []);
}
afterEach(() => vi.restoreAllMocks());

describe('HomeScreen — เติมก่อนหยุด row', () => {
  it('appears on Friday with the count', async () => {
    await open(FRIDAY);
    const label = await screen.findByText(/วันศุกร์ — เติมก่อนหยุดสุดสัปดาห์/);
    expect(label.closest('button, [role="button"], div')?.parentElement ?? label).toHaveTextContent('1 รายการ');
  });
  it('does not appear on other days', async () => {
    await open(WEDNESDAY);
    await screen.findByText(/ตัดยอด HOSxP วันนี้/);
    expect(screen.queryByText(/เติมก่อนหยุดสุดสัปดาห์/)).not.toBeInTheDocument();
  });
});

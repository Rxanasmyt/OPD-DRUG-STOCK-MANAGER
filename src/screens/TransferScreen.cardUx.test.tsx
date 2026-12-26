// เติมหน้างาน card: the qty is built with + one box at a time (no one-tap fill, no pre-filled hint — real request: "กลัวทุกคนจะใส่จำนวนผิด"),
// with a live guide saying how many more presses reach Max; reference numbers on one quiet line; a placeholder expiry reads "ไม่ทราบวันหมดอายุ".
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

async function setup(med = MED, lot = LOT) {
  const user = userEvent.setup();
  renderWithApp(<TransferScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [med]); fireCollection('lots', [lot]); fireCollection('floorLots', []);
  await screen.findByLabelText('จำนวน ' + med.name);
  return user;
}

describe('TransferScreen — card UX', () => {
  it('no one-tap fill and no hint in the qty field; the guide counts the boxes still to press', async () => {
    const user = await setup();
    const input = screen.getByLabelText('จำนวน ' + MED.name);
    expect(input).not.toHaveAttribute('placeholder');
    expect(screen.queryByTestId('fill-need')).toBeNull();
    expect(screen.getByTestId('press-guide')).toHaveTextContent('กด + อีก 10 กล่อง ถึง Max');
    await user.click(screen.getByRole('button', { name: 'เพิ่มจำนวน ' + MED.name }));
    await waitFor(() => expect(screen.getByTestId('press-guide')).toHaveTextContent('กด + อีก 9 กล่อง'));
    expect(screen.queryByTestId('tf-info-line')).toBeNull(); // reference figures wait behind รายละเอียด
    await user.click(screen.getByRole('button', { name: /รายละเอียด/ }));
    expect(screen.getByTestId('tf-info-line')).toHaveTextContent('ซอง/วัน');
    expect(screen.getByText(/หยิบ lot/)).toHaveTextContent('ไม่ทราบวันหมดอายุ');
    expect(screen.getByTestId('snap-sub-over')).toHaveTextContent('เกิน par');
  });
  it('says when Max is reached and warns when the cart goes past it', async () => {
    const user = await setup({ ...MED, parFloor: 120, floorMin: 60, floor: 0 });
    const plus = screen.getByRole('button', { name: 'เพิ่มจำนวน ' + MED.name });
    await user.click(plus); await user.click(plus);
    await waitFor(() => expect(screen.getByTestId('press-guide')).toHaveTextContent('✓ ครบถึง Max แล้ว'));
    await user.click(plus);
    await waitFor(() => expect(screen.getByTestId('press-guide')).toHaveAttribute('data-tone', 'over'));
    expect(screen.getByTestId('press-guide')).toHaveTextContent('เกิน Max 60');
  });
  it('expLabel: a real date shows, a 100-years-ahead placeholder does not', () => {
    expect(expLabel(Date.now() + 100 * 365 * 86400000)).toBe('ไม่ทราบวันหมดอายุ');
    expect(expLabel(Date.parse('2027-06-30T00:00:00+07:00'))).toMatch(/70/);
  });
});

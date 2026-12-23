// นับหน้างาน vs นับ substock: the whole screen wears the place's colour (data-loc on .count-screen), the switch says how many
// rows are typed-but-unsaved on each side, Enter walks to the next count field — and Enter inside a field no longer bubbles
// up to the row and throws the counter onto the stock card mid-count.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CountScreen from './CountScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

function ScreenProbe() {
  const { state } = useApp();
  return <div data-testid="probe">{state.screen}</div>;
}

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, used30: 0, usedPrev30: 0, volatility: 0 };
const A = { ...base, id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', floor: 40, bin: 'A1' };
const B = { ...base, id: 'm2', code: 'MED-0002', name: 'Bromhexine 8mg', floor: 30, bin: 'A2', packSize: 10 };

async function setup() {
  const user = userEvent.setup();
  renderWithApp(<><CountScreen /><ScreenProbe /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [A, B]);
  fireCollection('lots', [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: 'X', exp: Date.now() + 400 * 86400000, qty: 200 }]);
  await screen.findByText(A.name);
  return user;
}

describe('CountScreen — place colour, pending badge, Enter-to-next', () => {
  it('switching place recolours the whole screen and flips the pressed state', async () => {
    const user = await setup();
    const root = document.querySelector('.count-screen')!;
    expect(root).toHaveAttribute('data-loc', 'floor');
    expect(screen.getByRole('button', { name: 'นับหน้างาน (floor)' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'นับ substock' }));
    expect(root).toHaveAttribute('data-loc', 'sub');
    expect(screen.getByRole('button', { name: 'นับ substock' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'นับหน้างาน (floor)' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('count-scope')).toHaveTextContent('substock (คลังย่อย)');
  });

  it('the switch shows typed-but-unsaved rows on the other place, so a half-done count is not forgotten', async () => {
    const user = await setup();
    expect(screen.queryByTestId('loc-pending-floor')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('จำนวนที่นับได้ ' + A.name), '38');
    expect(screen.getByTestId('loc-pending-floor')).toHaveTextContent('1 ค้าง');
    await user.click(screen.getByRole('button', { name: 'นับ substock' }));
    expect(screen.getByTestId('loc-pending-floor')).toHaveTextContent('1 ค้าง');
    expect(screen.queryByTestId('loc-pending-sub')).not.toBeInTheDocument();
  });

  it('Enter moves to the next count field (unit → กล่อง → เศษ) and never opens the stock card', async () => {
    const user = await setup();
    await user.click(screen.getByRole('button', { name: 'เรียงตามชื่อยา' }));
    const a = screen.getByLabelText('จำนวนที่นับได้ ' + A.name);
    await user.type(a, '38{Enter}');
    expect(document.activeElement).toBe(screen.getByLabelText('จำนวนกล่องที่นับได้ ' + B.name));
    await user.keyboard('2{Enter}');
    expect(document.activeElement).toBe(screen.getByLabelText('จำนวนที่เหลือนอกกล่องที่นับได้ ' + B.name));
    expect(screen.getByTestId('probe')).not.toHaveTextContent('substockcard');
  });

  it('the batch save floats in a sticky bar after the list and names the place', async () => {
    const user = await setup();
    await user.click(screen.getByRole('button', { name: 'นับ substock' }));
    await user.type(screen.getByLabelText('จำนวนที่นับได้ ' + A.name), '200');
    const bar = screen.getByTestId('count-bar');
    expect(bar).toHaveTextContent('บันทึกยอดนับ substock ที่กรอกไว้ทั้งหมด (1 รายการ · ตรงกับระบบทุกรายการ)');
  });
});

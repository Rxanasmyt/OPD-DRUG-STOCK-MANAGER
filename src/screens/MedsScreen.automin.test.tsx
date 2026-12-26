// The edit form used to PRE-FILL "Min หน้างาน" with the automatic 50%-of-Max default; any unrelated edit then saved it as an explicit Min, which went stale
// (never followed Max again). A Min that was never set by hand now stays blank (placeholder shows the automatic value); a hand-set one is shown as set.
import { describe, it, expect, vi } from 'vitest';
import { updateDoc } from 'firebase/firestore';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MedsScreen from './MedsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 1 };
const AUTO = { ...base, id: 'm1', code: 'MED-0001', name: 'Auto Min Drug' };
const HAND = { ...base, id: 'm2', code: 'MED-0002', name: 'Hand Min Drug', floorMin: 30, bin: 'A2' };

async function open(name: string) {
  const user = userEvent.setup();
  renderWithApp(<MedsScreen />);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [AUTO, HAND]);
  fireCollection('lots', []);
  const row = (await screen.findByText(name)).closest('div[style*="padding: 11px 13px"]') as HTMLElement;
  await user.click(within(row).getByRole('button', { name: 'แก้ไขข้อมูล' }));
}
const minBox = () => screen.getAllByRole('textbox').find((e) => (e as HTMLInputElement).placeholder.includes('50% ของ Max')) as HTMLInputElement;

describe('MedsScreen edit form — Min หน้างาน', () => {
  it('leaves Min blank (automatic) when it was never set by hand, showing the automatic value as the placeholder', async () => {
    await open(AUTO.name);
    const box = await waitFor(() => { const b = minBox(); expect(b).toBeTruthy(); return b; });
    expect(box.value).toBe('');
    expect(box.placeholder).toContain('ว่างไว้ = 50'); // 50% of Max 100
  });
  it('shows a hand-set Min as set', async () => {
    await open(HAND.name);
    const box = await waitFor(() => { const b = minBox(); expect(b).toBeTruthy(); return b; });
    expect(box.value).toBe('30');
  });
  it('typing a Max locks the drug, so the weekly automatic update cannot undo it', async () => {
    const { id, ...doc } = HAND; seedDoc('meds/' + id, doc);
    await open(HAND.name);
    const lock = within(await screen.findByTestId('par-lock')).getByRole('checkbox') as HTMLInputElement;
    expect(lock.checked).toBe(false);
    const max = screen.getAllByRole('textbox').find((e) => (e as HTMLInputElement).value === '100') as HTMLInputElement;
    fireEvent.change(max, { target: { value: '120' } });
    expect(lock.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /บันทึก/ }));
    await waitFor(() => expect(vi.mocked(updateDoc).mock.calls.some((c) => { const p = c[1] as unknown as { parFloor?: number; parLocked?: boolean }; return p.parFloor === 120 && p.parLocked === true; })).toBe(true));
  });
});

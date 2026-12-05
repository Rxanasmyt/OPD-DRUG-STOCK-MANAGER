// The edit form used to PRE-FILL "Min หน้างาน" with the automatic 50%-of-Max default; any unrelated edit then saved it as an explicit Min, which went stale
// (never followed Max again). A Min that was never set by hand now stays blank (placeholder shows the automatic value); a hand-set one is shown as set.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MedsScreen from './MedsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 1 };
const AUTO = { ...base, id: 'm1', code: 'MED-0001', name: 'Auto Min Drug' };
const HAND = { ...base, id: 'm2', code: 'MED-0002', name: 'Hand Min Drug', floorMin: 30 };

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
});

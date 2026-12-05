// Settings drafts mirror the clamps updateGlobalSettings applies (idle logout ≥5 min, cover days ≥1): typing 2 minutes used to leave "2" in the box
// plus a Save button that toasted "saved" while the stored value stayed 5. Now the box shows the value that was really saved.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsScreen from './SettingsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

async function setup() {
  renderWithApp(<SettingsScreen />);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', []);
  fireCollection('lots', []);
}

describe('SettingsScreen — draft clamping', () => {
  it('idle-logout minutes below the 5-minute floor snap to 5 in the box after saving', async () => {
    const user = userEvent.setup();
    await setup();
    const box = await screen.findByLabelText('ออกจากระบบอัตโนมัติเมื่อไม่ได้ใช้งาน (นาที)');
    await user.clear(box);
    await user.type(box, '2');
    const card = box.closest('.card') as HTMLElement;
    await user.click(card.querySelector('button.btn-primary') as HTMLElement);
    await waitFor(() => expect(box).toHaveValue('5'));
  });

  it('the substock tip uses the real 14-day round + 7-day delivery, not a stale "~28"', async () => {
    await setup();
    expect(await screen.findByText(/ครอบคลุม 1 รอบเบิกจากคลังใหญ่ \(14 วัน\)/)).toBeInTheDocument();
  });
});

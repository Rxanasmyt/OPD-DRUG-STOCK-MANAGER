// One screen throwing during render must not take the whole app down: the header and bottom nav stay, the broken screen shows
// an inline card, and navigating away (or "กลับหน้าหลัก") recovers.
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { renderWithApp } from './test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from './test-utils/firebaseTestDouble';

vi.mock('./screens/MoreScreen', () => ({ default: () => { throw new Error('boom: malformed doc'); } }));

describe('App — per-screen error boundary', () => {
  it('keeps the nav working when one screen throws, and recovers on navigation', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    renderWithApp(<App />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', []); fireCollection('lots', []);
    const nav = await screen.findByRole('navigation');
    await user.click(within(nav).getByRole('button', { name: /เพิ่มเติม/ }));
    expect(await screen.findByTestId('screen-error')).toHaveTextContent('หน้านี้แสดงผลไม่ได้');
    expect(screen.getByRole('navigation')).toBeInTheDocument(); // the app itself is still there
    expect(screen.queryByText('เกิดข้อผิดพลาดที่ไม่คาดคิด')).toBeNull(); // not the whole-app fallback
    await user.click(screen.getByRole('button', { name: 'กลับหน้าหลัก' }));
    await waitFor(() => expect(screen.queryByTestId('screen-error')).toBeNull());
    await user.click(within(nav).getByRole('button', { name: /เติมหน้างาน/ }));
    expect(screen.queryByTestId('screen-error')).toBeNull();
    err.mockRestore();
  });
});

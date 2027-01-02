// Yesterday's counts and refills stay within reach for 24 hours, however many rows came after them.
import { it, expect } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import RecentCounts from './RecentCounts';
import RecentMoves from './RecentMoves';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';

const H = 3600000, now = Date.now(), base = { unit: 'เม็ด', by: 'ทดสอบ', medId: 'm1', name: 'ยาสมมติ' };
const counts = Array.from({ length: 70 }, (_, i) => ({ ...base, id: 'c' + i, type: 'count', loc: 'floor', qty: 1, ts: now - 23 * H + (70 - i) * 1000 }));
const refill = { ...base, id: 't1', type: 'transfer_to_floor', qty: 5, note: '', ts: now - 23 * H };
const others = Array.from({ length: 300 }, (_, i) => ({ ...base, id: 'o' + i, type: 'reconcile_hosxp', by: 'อีกคน', qty: -1, ts: now - 1000 - i * 1000 }));

it('lists what the newest 300 rows no longer hold, all of it a press away', async () => {
  renderWithApp(<><RecentCounts /><RecentMoves kind="transfer" /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  seedCollection('txs', [...others, ...counts, refill]);
  act(() => { fireCollection('txs', others); });
  const box = await screen.findByTestId('recent-counts');
  expect(box).toHaveTextContent('70 รายการใน 24 ชม.'); expect(screen.getByText(/1 รายการใน 24 ชม\./)).toBeInTheDocument();
  fireEvent.click(box.querySelector('button')!); expect(box.querySelectorAll('.rt-row')).toHaveLength(30);
  fireEvent.click(screen.getByRole('button', { name: 'ดูอีก 40 รายการ' })); fireEvent.click(screen.getByRole('button', { name: 'ดูอีก 10 รายการ' }));
  expect(box.querySelectorAll('.rt-row')).toHaveLength(70);
});

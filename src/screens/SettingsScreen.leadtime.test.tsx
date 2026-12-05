// The warehouse's MEASURED delivery lead time (print → first receipt, last rounds) is shown next to the par substock cover setting, with the
// recommended cover = review period (14 d) + slow delivery (p90).
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import SettingsScreen from './SettingsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, fireDoc, hasListener, seedDoc } from '../test-utils/firebaseTestDouble';

async function setup(parSubCoverDays: number) {
  seedDoc('whRequestRounds/tab', { printedAt: Date.now() - 2 * 86400000, printedBy: 'x', lines: {}, leadHistory: [6, 7, 7, 8, 9, 10, 7, 6, 8, 14] });
  renderWithApp(<SettingsScreen />);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', []); fireCollection('lots', []);
  if (hasListener('meta/settings')) fireDoc('meta/settings', { parSubCoverDays });
}

describe('Settings — measured warehouse lead time advice', () => {
  it('recommends review period + p90 lead and warns when the current cover is shorter', async () => {
    await setup(21);
    const box = await screen.findByTestId('lead-time-advice');
    expect(box).toHaveTextContent('ช้าสุด 14');
    expect(box).toHaveTextContent('ควรตั้ง par substock สำรอง ≥ 24 วัน'); // 14 + p90 10
    expect(box).toHaveTextContent('ตอนนี้ตั้ง 21');
    expect(box).toHaveTextContent('เสี่ยงหมดก่อนของมา');
  });
});

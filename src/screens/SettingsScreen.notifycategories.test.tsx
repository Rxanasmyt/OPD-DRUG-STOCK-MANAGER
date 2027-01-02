// Real request: "การแจ้งเตือนสต็อกยา อยากให้เลือกเป็นหมวดหมู่ได้ เช่น ยากิน ยาฉีด" — admin picks which drug categories the LINE stock alert covers
// (meta/settings.lineNotifyCategories; null = all). The scheduled script reads it (scripts/notify-low-stock.mjs).
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import { setDoc } from 'firebase/firestore';
import SettingsScreen from './SettingsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, fireDoc, hasListener } from '../test-utils/firebaseTestDouble';

async function setup(role: 'admin' | 'pharm' = 'admin') {
  renderWithApp(<SettingsScreen />);
  await signInAs('u1', { role, name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', []);
  fireCollection('lots', []);
}

describe('SettingsScreen — LINE stock alert categories', () => {
  it('shows every category selected by default and saves null when all are selected (nothing to save)', async () => {
    await setup();
    const card = await screen.findByTestId('notify-categories-card');
    const chips = within(card).getAllByRole('button', { pressed: true });
    expect(chips).toHaveLength(5);
    expect(within(card).getByRole('button', { name: 'บันทึก' })).toBeDisabled();
  });

  it('saves only the picked categories (เม็ด + ฉีด) to meta/settings', async () => {
    await setup();
    const card = await screen.findByTestId('notify-categories-card');
    for (const label of [/น้ำ/, /ใช้ภายนอก/, /ยังไม่ระบุหมวด/]) fireEvent.click(within(card).getByRole('button', { name: label }));
    expect(within(card).getByText(/แจ้งเฉพาะ 2 หมวด/)).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    const call = vi.mocked(setDoc).mock.calls.find((c) => (c[1] as Record<string, unknown>).lineNotifyCategories !== undefined);
    expect(call?.[1]).toEqual({ lineNotifyCategories: ['tab', 'injection'] });
  });

  it('cannot save with nothing selected', async () => {
    await setup();
    const card = await screen.findByTestId('notify-categories-card');
    for (const b of within(card).getAllByRole('button', { pressed: true })) fireEvent.click(b);
    expect(within(card).getByText(/ต้องเลือกอย่างน้อย 1 หมวด/)).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'บันทึก' })).toBeDisabled();
  });

  it('loads the saved selection from meta/settings', async () => {
    await setup();
    fireDoc('meta/settings', { lineNotifyCategories: ['injection'] });
    const card = await screen.findByTestId('notify-categories-card');
    await waitFor(() => expect(within(card).getAllByRole('button', { pressed: true })).toHaveLength(1));
    expect(within(card).getByRole('button', { name: /ฉีด/, pressed: true })).toBeTruthy();
  });

  it('is read-only for non-admins', async () => {
    await setup('pharm');
    const card = await screen.findByTestId('notify-categories-card');
    expect(within(card).queryByRole('button', { name: 'บันทึก' })).toBeNull();
    expect(within(card).getByText(/แก้ไขได้เฉพาะแอดมิน/)).toBeTruthy();
  });

  it('keeps what is being ticked when another setting is saved meanwhile', async () => {
    await setup();
    fireDoc('meta/settings', { lineNotifyCategories: ['injection', 'tab'] });
    const card = await screen.findByTestId('notify-categories-card');
    await waitFor(() => expect(within(card).getAllByRole('button', { pressed: true })).toHaveLength(2));
    fireEvent.click(within(card).getByRole('button', { name: /น้ำ/ }));
    expect(within(card).getAllByRole('button', { pressed: true })).toHaveLength(3);
    fireDoc('meta/settings', { lineNotifyCategories: ['injection', 'tab'], usageStatsRecomputedAt: 5 });
    await new Promise((r) => setTimeout(r, 30));
    expect(within(card).getAllByRole('button', { pressed: true })).toHaveLength(3);
  });
});

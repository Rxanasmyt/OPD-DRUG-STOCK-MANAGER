// The drugs and the substock lots are two live lists. Shown with the first one only, every drug read "substock 0" and asked for a full refill for about a second.
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { AppProvider } from './store/AppContext';
import { failListener, fireCollection, hasListener, signInAs } from './test-utils/firebaseTestDouble';

const med = { id: 'm1', code: 'MED-0001', name: 'Testazole 400 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', binSub: 'S1', used30: 0, usedPrev30: 0, volatility: 0 };
const lot = { id: 'l1', medId: 'm1', code: 'L', lotNo: 'A', qty: 400, exp: Date.now() + 300 * 86400000 };
const nav = () => document.querySelector('nav');
async function open() {
  render(<AppProvider><App /></AppProvider>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  act(() => fireCollection('meds', [med]));
  await act(async () => { await new Promise((r) => setTimeout(r, 150)); });
  expect(nav()).toBeNull(); expect(screen.queryByText(/ต่ำกว่า par substock/)).toBeNull();
}

describe('opening the app', () => {
  it('shows no figures until the substock has arrived as well', async () => {
    await open();
    act(() => fireCollection('lots', [lot]));
    await waitFor(() => expect(nav()).not.toBeNull());
  });
  it('opens all the same when the substock list is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    act(() => failListener('lots'));
    await waitFor(() => expect(nav()).not.toBeNull());
  });
});

// Live lists: one that the server ends is opened again without a reload, and goods waiting or on loan follow the other devices.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { failListener, fireCollection, hasListener, signInAs } from '../test-utils/firebaseTestDouble';

const med = (floor: number) => ({ id: '1', code: 'A', name: 'Testazole 400 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor, bin: 'A1', used30: 1, usedPrev30: 1, volatility: 0 });
const loan = (id: string) => ({ id, medId: '1', name: 'Testazole 400 mg', unit: 'เม็ด', qty: 10, settled: 0, open: true, slip: '', lender: 'รพ.สมมติ', lotNo: '', txId: id, ts: 1, by: 'x' });
function Peek() { const { state } = useApp(); return <p data-testid="peek">{state.meds.map((m) => m.floor).join()}|{state.advances?.length ?? '-'}</p>; }
async function open() { renderWithApp(<Peek />); await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' }); await waitFor(() => expect(hasListener('meds')).toBe(true)); act(() => fireCollection('meds', [med(40)])); await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent(/^40/)); }

describe('live lists', () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); }); afterEach(() => { vi.useRealTimers(); });
  it('a loan entered or handed back on another device shows at once', async () => {
    await open(); await waitFor(() => expect(hasListener('advances')).toBe(true));
    act(() => fireCollection('advances', [loan('a'), loan('b')])); await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent('40|2'));
    act(() => fireCollection('advances', [loan('b')])); await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent('40|1'));
  });
  it('a list the server ends comes back by itself after 5 seconds, with the figures of the moment', async () => {
    await open(); act(() => { failListener('meds'); failListener('lots'); }); expect(hasListener('meds')).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(5200); }); expect(hasListener('meds')).toBe(true); expect(hasListener('lots')).toBe(true);
    act(() => fireCollection('meds', [med(25)])); await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent(/^25/));
    // refused again: the next try waits longer, so a lasting refusal costs next to nothing
    act(() => failListener('meds')); await act(async () => { await vi.advanceTimersByTimeAsync(6000); }); expect(hasListener('meds')).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); }); expect(hasListener('meds')).toBe(true);
  });
});

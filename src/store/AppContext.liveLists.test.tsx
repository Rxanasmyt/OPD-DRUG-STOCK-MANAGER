// Live lists: one that the server ends is opened again without a reload, and goods waiting or on loan follow the other devices.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { failListener, fireCollection, fireDoc, hasListener, seedDoc, signInAs } from '../test-utils/firebaseTestDouble';

const low = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../utils/notify', async (orig) => ({ ...(await orig<typeof import('../utils/notify')>()), readLowStockNotifyEnabled: () => true, maybeNotifyLowStock: low }));

const med = (floor: number) => ({ id: '1', code: 'A', name: 'Testazole 400 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor, bin: 'A1', used30: 1, usedPrev30: 1, volatility: 0 });
const loan = (id: string) => ({ id, medId: '1', name: 'Testazole 400 mg', unit: 'เม็ด', qty: 10, settled: 0, open: true, slip: '', lender: 'รพ.สมมติ', lotNo: '', txId: id, ts: 1, by: 'x' });
function Peek() { const { state, followTodayReturns } = useApp(); useEffect(() => (state.dbReady ? followTodayReturns() : undefined), [state.dbReady, followTodayReturns]); return <p data-testid="peek">{state.meds.map((m) => m.floor).join()}|{state.advances?.length ?? '-'}|{state.whRequested['1']?.received ?? '-'}|{state.todayReturns.length}</p>; }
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
  it('what the warehouse still owes and today\'s returns follow the other devices', async () => {
    await open(); await waitFor(() => expect(hasListener('whRequestRounds/tab')).toBe(true)); await waitFor(() => expect(hasListener('returns')).toBe(true));
    const round = (receivedQty: number) => ({ printedAt: Date.now() - 86400000, printedBy: 'x', lines: { 1: { qty: 500, receivedQty } } });
    act(() => fireDoc('whRequestRounds/tab', round(0))); seedDoc('whRequestRounds/tab', round(200)); act(() => fireDoc('whRequestRounds/tab', round(200)));
    await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent('|200|0'));
    act(() => fireCollection('returns', [{ id: 'r', hn: '1', medId: '1', qty: 1, value: 1, ts: 1, reason: 'x', date: '2027-01-01' }])); await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent('|200|1'));
  });
  it('the reminder of the day is made of the figures that have settled, not of last time\'s', async () => {
    low.mockClear(); await open(); await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); expect(low).not.toHaveBeenCalled(); // 40 of 100: kept on the device from last time
    act(() => fireCollection('meds', [med(100)])); await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(low).toHaveBeenCalled(); expect(low.mock.calls.every((c) => (c as unknown[])[0] === 0)).toBe(true);
  });
  it('today\'s returns: followed again after the list was lost, and the new day\'s from midnight on', async () => {
    vi.setSystemTime(new Date('2027-01-05T23:58:00+07:00')); await open(); await waitFor(() => expect(hasListener('returns')).toBe(true));
    act(() => failListener('returns')); expect(hasListener('returns')).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(5200); }); expect(hasListener('returns')).toBe(true);
    act(() => fireCollection('returns', [{ id: 'r', hn: '1', medId: '1', qty: 1, value: 1, ts: 1, reason: 'x', date: '2027-01-05' }])); await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent(/\|1$/));
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * 60000); }); act(() => fireCollection('returns', [])); // the double answers what the (new) query would
    await waitFor(() => expect(screen.getByTestId('peek')).toHaveTextContent(/\|0$/)); expect(hasListener('returns')).toBe(true);
  });
});

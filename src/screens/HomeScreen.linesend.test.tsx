// Real request: "กดส่งยาที่ substock เป็น 0 เพื่อแจ้งเตือนว่ายาหมดแล้ว ต้องเบิกฉุกเฉิน / ถ้าถึงรอบเบิกแล้ว ให้รีบนำยาเข้า substock" — home-screen card with
// two buttons (pharm/admin), sending via the person's own GitHub token → workflow substock-zero-notify.yml (mode emergency | cycle).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HomeScreen from './HomeScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parFloor: 100, floor: 80, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const MEDS = [
  { ...base, id: 'z1', code: 'M1', name: 'ZERO-SUB DRUG', parSub: 300 }, // no lots → substock 0
  { ...base, id: 'ok', code: 'M2', name: 'HAS-SUB DRUG', parSub: 300 },
  { ...base, id: 'ns', code: 'M3', name: 'NO-SUBSTOCK LIQUID', parSub: 0, noSubstock: true },
];
const LOTS = [{ id: 'l1', medId: 'ok', lotNo: 'L1', qty: 50, exp: Date.now() + 365 * 86400000 }];
const TOKEN = 'github_pat_' + 'B'.repeat(40);

async function setup(role: 'pharm' | 'tech' | 'admin' = 'pharm', meds: unknown[] = MEDS) {
  renderWithApp(<HomeScreen />);
  await signInAs('u1', { role, name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', meds as never[]);
  fireCollection('lots', LOTS);
}

beforeEach(() => localStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe('HomeScreen — LINE alert for substock = 0', () => {
  it('shows the card with the number of substock-0 drugs (not drugs that have stock or skip substock)', async () => {
    await setup('pharm');
    const card = await screen.findByTestId('line-send-card');
    expect(card.textContent).toContain('(1 รายการ)');
  });

  it('is hidden for technicians and when nothing is at 0', async () => {
    await setup('tech');
    await screen.findByText('ZERO-SUB DRUG', { exact: false }).catch(() => null);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('line-send-card')).toBeNull();
  });

  it('is hidden when no drug has substock 0', async () => {
    await setup('pharm', [{ ...MEDS[1] }]);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('line-send-card')).toBeNull();
  });

  it('asks for a token first; then each button needs a confirmation and sends its own mode to the substock workflow', async () => {
    const fetchMock = vi.fn(async () => ({ status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    await setup('admin');
    await screen.findByTestId('line-send-card');
    await user.type(screen.getByTestId('line-token'), TOKEN);
    await user.click(screen.getByTestId('line-token-save'));
    await user.click(await screen.findByTestId('line-send-cycle'));
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('line-confirm-cycle'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/Rxanasmyt/OPD-DRUG-STOCK-MANAGER/actions/workflows/substock-zero-notify.yml/dispatches');
    expect(JSON.parse(init.body as string)).toEqual({ ref: 'main', inputs: { mode: 'cycle' } });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer ' + TOKEN);
    await user.click(await screen.findByTestId('line-send-emergency'));
    await user.click(screen.getByTestId('line-confirm-emergency'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string).inputs.mode).toBe('emergency');
  });
});

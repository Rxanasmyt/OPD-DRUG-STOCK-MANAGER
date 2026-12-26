// "Do the next job for THIS drug" shortcuts: stock-card action bar, auto-return after a shortcut count, HOSxP short-floor rows.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import SubstockCardScreen from './SubstockCardScreen';
import TransferScreen from './TransferScreen';
import CountScreen from './CountScreen';
import ReconcileScreen from './ReconcileScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 100, parFloor: 100, bin: 'A1', used30: 60, usedPrev30: 0, volatility: 0 };
const A = { ...base, id: 'a1', code: 'MED-0001', name: 'ALPHA DRUG 5 mg', floor: 10 };
const B = { ...base, id: 'b1', code: 'MED-0002', name: 'BRAVO DRUG 5 mg', floor: 20 };

function Screens() {
  const { state } = useApp();
  return <><div data-testid="screen">{state.screen}</div>{state.screen === 'count' ? <CountScreen /> : state.screen === 'substockcard' ? <SubstockCardScreen /> : <TransferScreen />}</>;
}
async function boot(ui: React.ReactElement, meds: Record<string, unknown>[]) {
  renderWithApp(ui);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', meds);
  fireCollection('lots', []);
  seedCollection('txs', []);
}

describe('stock-card action bar', () => {
  it('offers นับ / เติม / รับเข้า / คืนยา for a substock med, and jumps to the count screen for that med', async () => {
    const user = userEvent.setup();
    await boot(<Screens />, [A, B]);
    await screen.findByText(A.name);
    // open B's card from the transfer list row
    const rows = await screen.findAllByTitle('ดูบัตรสต็อกยานี้');
    await user.click(rows[rows.length - 1]);
    await waitFor(() => expect(screen.getByTestId('screen').textContent).toBe('substockcard'));
    const bar = await screen.findByTestId('card-actions');
    expect(bar.textContent).toContain('เติมหน้างาน');
    expect(bar.textContent).toContain('รับเข้า');
    expect(bar.textContent).toContain('คืนยา');
    await user.click(screen.getByRole('button', { name: /นับหน้างาน/ }));
    await waitFor(() => expect(screen.getByTestId('screen').textContent).toBe('count'));
  });
  it('hides เติมหน้างาน for a med with no substock stage', async () => {
    const user = userEvent.setup();
    await boot(<Screens />, [{ ...A, noSubstock: true }]);
    const rows = await screen.findAllByTitle('ดูบัตรสต็อกยานี้');
    await user.click(rows[0]);
    const bar = await screen.findByTestId('card-actions');
    expect(bar.textContent).not.toContain('เติมหน้างาน');
    expect(bar.textContent).toContain('รับเข้า');
  });
});

describe('count shortcut returns to the list once the count is saved', () => {
  it('goes back (leaves the count screen) when that med\'s count has been recorded', async () => {
    const user = userEvent.setup();
    await boot(<Screens />, [A, B]);
    await screen.findByText(B.name);
    await user.click(screen.getByRole('button', { name: 'นับหน้างาน ' + B.name }));
    await screen.findByLabelText('จำนวนที่นับได้ ' + B.name);
    expect(screen.getByTestId('screen').textContent).toBe('count');
    await act(async () => { fireCollection('meds', [A, { ...B, lastCountTs: Date.now() + 1000 }]); });
    // (this harness renders the list without navigating to it, so "back" lands on the app's initial screen)
    await waitFor(() => expect(screen.getByTestId('screen').textContent).not.toBe('count'));
  });
  it('does NOT auto-return when counting a med that was not opened from a shortcut', async () => {
    renderWithApp(<><CountScreen /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [A]);
    fireCollection('lots', []);
    await screen.findByLabelText('จำนวนที่นับได้ ' + A.name);
    await act(async () => { fireCollection('meds', [{ ...A, lastCountTs: Date.now() + 1000 }]); });
    expect(screen.getByLabelText('จำนวนที่นับได้ ' + A.name)).toBeInTheDocument();
  });
});

function RecHarness() {
  const { state, setHosxpText, processHosxp } = useApp();
  useEffect(() => { if (!state.hosxpText) setHosxpText('ALPHA DRUG 5 mg,500'); }, [state.hosxpText, setHosxpText]);
  return <><div data-testid="screen">{state.screen}</div><button onClick={() => void processHosxp()}>process</button>{state.screen === 'count' ? <CountScreen /> : <ReconcileScreen />}</>;
}
describe('HOSxP short-floor row', () => {
  it('has a นับหน้างาน button that opens the count screen for that med', async () => {
    const user = userEvent.setup();
    await boot(<RecHarness />, [A]);
    await user.click(screen.getByRole('button', { name: 'process' }));
    await user.click(await screen.findByTestId('count-shortcut'));
    await waitFor(() => expect(screen.getByTestId('screen').textContent).toBe('count'));
    await screen.findByLabelText('จำนวนที่นับได้ ' + A.name);
  });
});

describe('HOSxP short-floor row — "refilled from substock but forgot to record it"', () => {
  const LOT = { id: 'l1', medId: 'a1', code: 'LOT-MED0001-AAAAAA', lotNo: 'L1', qty: 800, exp: Date.now() + 400 * 86400000 };
  function Harness() {
    const { state, setHosxpText, processHosxp } = useApp();
    useEffect(() => { if (!state.hosxpText) setHosxpText('ALPHA DRUG 5 mg,500'); }, [state.hosxpText, setHosxpText]);
    return <><div data-testid="screen">{state.screen}</div><div data-testid="cart">{JSON.stringify(state.cart)}</div><div data-testid="confirm">{state.scanConfirmMedId ?? 'none'}</div><button onClick={() => void processHosxp()}>process</button>{state.screen === 'transfer' ? <TransferScreen /> : <ReconcileScreen />}</>;
  }
  it('offers a late transfer pre-filled with exactly the missing amount, and opens its confirm sheet', async () => {
    const user = userEvent.setup();
    await boot(<Harness />, [A]); // shelf 10, file says 500 dispensed → 490 missing
    await act(async () => { fireCollection('lots', [LOT]); });
    await user.click(screen.getByRole('button', { name: 'process' }));
    const btn = await screen.findByTestId('late-transfer');
    expect(screen.getByTestId('short-row').textContent).toContain('ขาด 490');
    await user.click(btn);
    await waitFor(() => expect(screen.getByTestId('screen').textContent).toBe('transfer'));
    expect(JSON.parse(screen.getByTestId('cart').textContent!)).toEqual({ a1: 490 });
    expect(screen.getByTestId('confirm').textContent).toBe('a1');
  });
  it('shows one banner and a "put all in the cart" button that fills every coverable shortfall without opening a sheet', async () => {
    const user = userEvent.setup();
    await boot(<Harness />, [A]);
    await act(async () => { fireCollection('lots', [LOT]); });
    await user.click(screen.getByRole('button', { name: 'process' }));
    await user.click(await screen.findByRole('tab', { name: 'ชั้นมีไม่พอ (1)' }));
    const banner = await screen.findByTestId('shortfall-banner');
    expect(banner.textContent).toContain('1 ตัว');
    await user.click(screen.getByTestId('late-transfer-all'));
    await waitFor(() => expect(screen.getByTestId('screen').textContent).toBe('transfer'));
    expect(JSON.parse(screen.getByTestId('cart').textContent!)).toEqual({ a1: 490 });
    expect(screen.getByTestId('confirm').textContent).toBe('none');
  });
  it('shows the banner but no bulk button when substock cannot cover anything', async () => {
    const user = userEvent.setup();
    await boot(<Harness />, [A]);
    await user.click(screen.getByRole('button', { name: 'process' }));
    await user.click(await screen.findByRole('tab', { name: 'ชั้นมีไม่พอ (1)' }));
    await screen.findByTestId('shortfall-banner');
    expect(screen.queryByTestId('late-transfer-all')).toBeNull();
  });
  it('is not offered when substock has nothing to give', async () => {
    const user = userEvent.setup();
    await boot(<Harness />, [A]); // boot() leaves substock empty
    await user.click(screen.getByRole('button', { name: 'process' }));
    await screen.findByTestId('count-shortcut');
    expect(screen.queryByTestId('late-transfer')).toBeNull();
  });
});

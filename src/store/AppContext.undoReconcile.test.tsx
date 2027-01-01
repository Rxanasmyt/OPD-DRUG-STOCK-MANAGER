// "ย้อนการตัดยอด HOSxP" (undoLastReconcile): txs are append-only, so undo = a reversal row (positive qty + NEGATIVE reportedQty) + floor credited back.
// Guards: the normal undo works, and an entry whose range was ALREADY reversed (e.g. the first attempt landed on the server but the client timed out, or the
// same result is undone from a second device) is not credited / logged a second time.
import { describe, it, expect } from 'vitest';
import { useEffect } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { COUNTED_AFTER_REASON } from './selectors';
import { renderWithApp } from '../test-utils/renderWithApp';
import Toast from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import { signInAs, fireCollection, hasListener, getLastTransactionWrites, seedDoc, seedCollection } from '../test-utils/firebaseTestDouble';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1',
  used30: 0, usedPrev30: 0, volatility: 0,
};

function Harness() {
  const { state, setHosxpText, processHosxp, commitReconcile, undoLastReconcile } = useApp();
  useEffect(() => { setHosxpText('Paracetamol 500mg,10'); }, [setHosxpText]);
  return (
    <div>
      <button onClick={processHosxp}>process</button>
      <button onClick={() => commitReconcile()} disabled={!state.hosxpRows}>commit-reconcile</button>
      <button onClick={undoLastReconcile} disabled={!state.reconcileResult}>undo</button>
      <div data-testid="range">{state.reconcileResult ? state.reconcileResult.from + '|' + state.reconcileResult.to : ''}</div>
    </div>
  );
}

async function commitOnce(user: ReturnType<typeof userEvent.setup>) {
  renderWithApp(<><Harness /><Toast /><ConfirmDialog /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  fireCollection('txs', []);
  seedDoc('meds/m1', { floor: MED.floor });
  await user.click(screen.getByRole('button', { name: 'process' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'commit-reconcile' })).not.toBeDisabled());
  await user.click(screen.getByRole('button', { name: 'commit-reconcile' }));
  await waitFor(() => expect(screen.getByTestId('range').textContent).toContain('|'));
}

const confirmYes = async (user: ReturnType<typeof userEvent.setup>) => {
  const ok = await screen.findByRole('button', { name: 'ยืนยัน' });
  await user.click(ok);
};

describe('a shelf counted after the days the file covers', () => {
  it('is not deducted again — the dispensed amount is only kept for the statistics', async () => {
    const user = userEvent.setup();
    renderWithApp(<><Harness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const counted = { ...MED, lastCountTs: Date.now() }; // counted today; the file covers up to yesterday
    fireCollection('meds', [counted]);
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    fireCollection('txs', []);
    seedDoc('meds/m1', { floor: 40, lastCountTs: counted.lastCountTs });
    await user.click(screen.getByRole('button', { name: 'process' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'commit-reconcile' })).not.toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'commit-reconcile' }));
    await waitFor(() => expect(screen.getByTestId('range').textContent).toContain('|'));
    const w = getLastTransactionWrites();
    expect(w.some((x) => x.path === 'meds/m1' && 'floor' in x.data)).toBe(false);
    const row = w.find((x) => x.kind === 'set' && x.path.startsWith('txs/'))!.data;
    expect(Math.abs(row.qty as number)).toBe(0);
    expect(row.reportedQty).toBe(10);
    expect(row.reason).toBe(COUNTED_AFTER_REASON);
  });

  it('undoing the deduction keeps a count made since, instead of adding the units on top of it', async () => {
    const user = userEvent.setup();
    await commitOnce(user);
    const [from, to] = screen.getByTestId('range').textContent!.split('|');
    seedDoc('meds/m1', { floor: 77, lastCountTs: Date.now() + 1000 });
    seedCollection('txs', [{ type: 'reconcile_hosxp', medId: 'm1', name: MED.name, qty: -10, unit: 'เม็ด', by: 'u1', ts: Date.now(), coveredFrom: from, coveredTo: to }]);
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirmYes(user);
    await screen.findByText(/คงยอดที่นับไว้$/);
    const w = getLastTransactionWrites();
    expect(w.some((x) => x.path === 'meds/m1')).toBe(false);
    const rev = w.find((x) => x.kind === 'set' && x.path.startsWith('txs/'))!.data;
    expect(rev.qty).toBe(0);
    expect(rev.reportedQty).toBe(-10);
  });
});

describe('undoLastReconcile', () => {
  it('credits the floor back and writes a reversal row (positive qty, negative reportedQty, same covered range)', async () => {
    const user = userEvent.setup();
    await commitOnce(user);
    const [from, to] = screen.getByTestId('range').textContent!.split('|');
    seedDoc('meds/m1', { floor: 30 }); // after the deduction of 10
    seedCollection('txs', [{ type: 'reconcile_hosxp', medId: 'm1', name: MED.name, qty: -10, unit: 'เม็ด', by: 'u1', ts: Date.now(), coveredFrom: from, coveredTo: to }]);
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirmYes(user);
    await waitFor(() => expect(getLastTransactionWrites().some((w) => w.kind === 'set' && w.path.startsWith('txs/'))).toBe(true));
    const w = getLastTransactionWrites();
    expect(w.find((x) => x.kind === 'update' && x.path === 'meds/m1')?.data.floor).toBe(40);
    const rev = w.find((x) => x.kind === 'set' && x.path.startsWith('txs/'))!.data;
    expect(rev.qty).toBe(10);
    expect(rev.reportedQty).toBe(-10);
    expect(rev.coveredFrom).toBe(from);
  });

  it('does not credit or log a second time when that range was already reversed (timed-out first attempt / second device)', async () => {
    const user = userEvent.setup();
    await commitOnce(user);
    const [from, to] = screen.getByTestId('range').textContent!.split('|');
    seedDoc('meds/m1', { floor: 40 }); // already credited back by the earlier reversal
    seedCollection('txs', [
      { type: 'reconcile_hosxp', medId: 'm1', name: MED.name, qty: -10, unit: 'เม็ด', by: 'u1', ts: Date.now() - 2000, coveredFrom: from, coveredTo: to },
      { type: 'reconcile_hosxp', medId: 'm1', name: MED.name, qty: 10, reportedQty: -10, reason: 'ย้อนการตัดยอด HOSxP', unit: 'เม็ด', by: 'u1', ts: Date.now() - 1000, coveredFrom: from, coveredTo: to },
    ]);
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirmYes(user);
    await screen.findByText(/ย้อนไปแล้ว/);
    expect(getLastTransactionWrites().some((x) => x.kind === 'update' && x.path === 'meds/m1' && x.data.floor === 50)).toBe(false);
  });
});

describe('the lots on the shelf', () => {
  const LOTS = [{ id: 'f1', medId: 'm1', lotNo: 'A', qty: 6, exp: Date.now() + 30 * 86400000 }, { id: 'f2', medId: 'm1', lotNo: 'B', qty: 34, exp: Date.now() + 900 * 86400000 }];
  /** Deducts 10 (all of lot A, 4 of lot B), then undoes it with `after` on the server. */
  async function undoWith(after: { floor: number; lastCountTs?: number; f1?: number; f2?: number }) {
    const user = userEvent.setup();
    renderWithApp(<><Harness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true)); fireCollection('meds', [MED]);
    await waitFor(() => expect(hasListener('floorLots')).toBe(true)); fireCollection('floorLots', LOTS);
    await waitFor(() => expect(hasListener('txs')).toBe(true)); fireCollection('txs', []);
    seedDoc('meds/m1', { floor: 40 }); for (const { id, ...l } of LOTS) seedDoc('floorLots/' + id, l);
    await user.click(screen.getByRole('button', { name: 'process' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'commit-reconcile' })).not.toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'commit-reconcile' }));
    await waitFor(() => expect(screen.getByTestId('range').textContent).toContain('|'));
    const [from, to] = screen.getByTestId('range').textContent!.split('|');
    seedDoc('meds/m1', { floor: after.floor, ...(after.lastCountTs ? { lastCountTs: after.lastCountTs } : {}) });
    seedDoc('floorLots/f1', { ...LOTS[0]!, qty: after.f1 ?? 0 }); seedDoc('floorLots/f2', { ...LOTS[1]!, qty: after.f2 ?? 30 });
    seedCollection('txs', [{ type: 'reconcile_hosxp', medId: 'm1', name: MED.name, qty: -10, unit: 'เม็ด', by: 'u1', ts: Date.now(), coveredFrom: from, coveredTo: to }]);
    await user.click(screen.getByRole('button', { name: 'undo' })); await confirmYes(user);
    await screen.findByText(/ย้อนการตัดยอดครบ/);
    return Object.fromEntries(getLastTransactionWrites().filter((w) => w.path.startsWith('floorLots/')).map((w) => [w.path.slice(10), w.data.qty]));
  }
  it('come back with the balance, so a lot near its expiry is warned about again', async () => {
    expect(await undoWith({ floor: 40 })).toEqual({ f1: 6, f2: 34 });
  });
  it('never add up to more than stands on the shelf', async () => {
    expect(await undoWith({ floor: 38 })).toEqual({ f1: 6, f2: 32 });
  });
  it('stay as they are when the shelf was counted since', async () => {
    expect(await undoWith({ floor: 77, lastCountTs: Date.now() + 1000 })).toEqual({});
  });
});

// The shelf in the app holds less than the HOSxP file dispensed, because a refill from substock was never entered. One press books the refill and then deducts.
import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { asMedId } from '../types';
import { LATE_REFILL_REASON } from './selectors';
import { renderWithApp } from '../test-utils/renderWithApp';
import ReconcileScreen from '../screens/ReconcileScreen';
import { ReconcileResultCard } from '../screens/ReconcileFlow';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, loseNextTransactionAnswer, keepTransactionWrites, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const med = (id: string, name: string, x: object = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 10, bin: 'A1', used30: 3000, ...x });
const A = med('a', 'Alphazol 10mg', { packSize: 100 }), B = med('b', 'Bravozol 20mg'), C = med('c', 'Charlizol 30mg', { floor: 500 });
const LOTS = [{ id: 'la', medId: 'a', code: 'LA', lotNo: 'L1', exp: 4e12, qty: 800 }, { id: 'lb', medId: 'b', code: 'LB', lotNo: 'L2', exp: 4e12, qty: 30 }, { id: 'lc', medId: 'c', code: 'LC', lotNo: 'L3', exp: 4e12, qty: 50 }];
async function boot(ui: React.ReactNode = null, o: { meds?: object[]; lots?: typeof LOTS } = {}) {
  const meds = (o.meds ?? [A, B, C]) as (typeof A)[], lots = o.lots ?? LOTS;
  renderWithApp(<><Probe />{ui}</>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', meds as never); fireCollection('lots', lots as never); fireCollection('floorLots', []); fireCollection('txs', []); });
  for (const m of meds) seedDoc('meds/' + m.id, m as never);
  for (const l of lots) seedDoc('lots/' + l.id, l as never);
  seedCollection('lots', lots as never);
  act(() => { app.setHosxpText('Alphazol 10mg,150\nBravozol 20mg,60\nCharlizol 30mg,20'); });
  await act(async () => { await app.processHosxp(); });
  keepTransactionWrites();
}
const rows = () => getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.path.startsWith('txs/')).map((w) => w.data);
const refills = () => rows().filter((r) => r.type === 'transfer_to_floor'), cuts = () => rows().filter((r) => r.type === 'reconcile_hosxp');
const late = [{ medId: asMedId('a'), qty: 200 }, { medId: asMedId('b'), qty: 30 }];
const run = (x?: typeof late) => act(async () => { await app.commitReconcile(x); });

describe('a forgotten refill, booked with the deduction', () => {
  beforeEach(() => localStorage.clear());
  it('takes it off the substock, then deducts everything that was dispensed', async () => {
    await boot(null, { lots: [LOTS[0]!] }); await run([late[0]!]);
    expect(refills().map((r) => [r.medId, r.qty, r.reason])).toEqual([['a', 200, LATE_REFILL_REASON]]);
    expect(rows()[0]!.type).toBe('transfer_to_floor'); // the refill comes first
    expect(cuts().map((r) => [r.medId, r.qty, r.reportedQty])).toEqual([['a', -150, undefined], ['b', -10, 60], ['c', -20, undefined]]);
    const last = (p: string) => getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.path === p).slice(-1)[0]?.data;
    expect([last('meds/a')?.floor, last('meds/b')?.floor, last('lots/la')?.qty]).toEqual([60, 0, 600]);
    expect(app.state.reconcileResult).toMatchObject({ applied: 3, late: 1 }); expect(app.state.hosxpRows).toBeNull();
    expect(app.state.cart).toEqual({}); expect(app.state.screen).not.toBe('done');
  });
  it('without it nothing leaves the substock', async () => {
    await boot(); await run();
    expect(refills()).toEqual([]); expect(cuts().map((r) => [r.medId, r.qty])).toEqual([['a', -10], ['b', -10], ['c', -20]]);
    expect(app.state.reconcileResult!.late).toBeUndefined();
  });
  it('a basket being filled for today stays as it is', async () => {
    await boot(); act(() => { app.setCartQty(asMedId('c'), '40'); }); await run(late);
    expect(app.state.cart).toEqual({ c: 40 }); expect(refills()).toHaveLength(2);
  });
  it('the substock no longer holds enough: neither a refill nor a deduction', async () => {
    await boot(null, { lots: [LOTS[1]!] }); await run([{ medId: asMedId('b'), qty: 31 }]);
    expect(rows()).toEqual([]); expect(app.state.hosxpRows).toHaveLength(3);
  });
  it('the refill is refused: the file is not deducted, and the next press does both once', async () => {
    await boot(); failNextTransactionCommitWritingPathPrefix('lots/la', 4); await run(late);
    expect(cuts()).toEqual([]);
    for (let i = 0; i < 4 && app.state.hosxpRows; i++) await run(late);
    const ids = new Set(getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.data.type === 'transfer_to_floor').map((w) => w.path));
    expect(ids.size).toBe(2); expect(cuts()).toHaveLength(3); // every try carried the same two row ids
  });
  it('the answer to the refill is lost: it is booked once', async () => {
    await boot(); loseNextTransactionAnswer(); await run(late);
    if (app.state.hosxpRows) await run(late);
    expect(refills()).toHaveLength(2); expect(cuts()).toHaveLength(3);
  });
  it('a colleague attaches the same file at the same moment: the refill is booked once', async () => {
    await boot(); await run(late);
    const ids = getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.data.type === 'transfer_to_floor').map((w) => w.path);
    const span = app.state.reconcileResult!.from.replace(/\D/g, '') + app.state.reconcileResult!.to.replace(/\D/g, '');
    expect(ids).toEqual(['txs/l' + span + 'an0', 'txs/l' + span + 'bn0']); // the id says which days and which drug, so the other device reaches for the same one
  });
  it('… and the second device finds it there', async () => {
    await boot(); const y = app.state.hosxpCoveredFrom.replace(/\D/g, '') + app.state.hosxpCoveredTo.replace(/\D/g, '');
    for (const id of ['a', 'b']) seedDoc('txs/l' + y + id + 'n0', { type: 'transfer_to_floor', medId: id, qty: 1, by: 'อีกเครื่อง', ts: Date.now() } as never);
    await run(late);
    expect(refills()).toEqual([]); expect(cuts()).toHaveLength(3);
  });
});

describe('the question on the HOSxP screen', () => {
  beforeEach(() => localStorage.clear());
  const tick = async (user: ReturnType<typeof userEvent.setup>, ...names: string[]) => { for (const n of names) await user.click(await screen.findByRole('button', { name: 'ลงเติมย้อนหลัง ' + n })); };
  it('ticked drugs are booked and deducted in one press; whole boxes, never more than the substock holds', async () => {
    await boot(<ReconcileScreen />); const user = userEvent.setup();
    await tick(user, A.name, B.name); expect(screen.getByTestId('late-ask').textContent).toContain('ติ๊กลงเติมย้อนหลังไว้ 2 ตัว');
    await user.click(screen.getByRole('button', { name: 'ลงเติม 2 ตัว แล้วตัดยอด' }));
    await waitFor(() => expect(app.state.reconcileResult?.applied).toBe(3), { timeout: 6000 });
    expect(refills().map((r) => [r.medId, r.qty])).toEqual([['a', 200], ['b', 30]]);
  });
  it('nothing is ticked beforehand: the main button deducts what the shelf has and books no refill', async () => {
    await boot(<ReconcileScreen />); const user = userEvent.setup();
    expect((await screen.findByTestId('late-ask')).textContent).toContain('นับชั้นต่อหลังตัดยอด');
    for (const b of screen.getAllByTestId('late-transfer')) expect(b).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'ตัดยอดเท่าที่ชั้นมี' }));
    await waitFor(() => expect(app.state.reconcileResult?.applied).toBe(3)); expect(refills()).toEqual([]);
  });
  it('only the ticked drug is refilled, and a tick can be taken back', async () => {
    await boot(<ReconcileScreen />); const user = userEvent.setup();
    await tick(user, A.name, B.name, B.name);
    expect(screen.getByRole('button', { name: 'ลงเติมย้อนหลัง ' + B.name })).toHaveTextContent('เติมแล้วลืมลง');
    await user.click(screen.getByRole('button', { name: 'ลงเติม 1 ตัว แล้วตัดยอด' }));
    await waitFor(() => expect(app.state.reconcileResult?.applied).toBe(3), { timeout: 6000 }); expect(refills().map((r) => r.medId)).toEqual(['a']);
  });
  it('not offered for a drug whose substock was counted after those days: the count already left it out', async () => {
    await boot(<ReconcileScreen />, { meds: [{ ...A, lastSubCountTs: Date.now() }, { ...B, lastSubCountTs: Date.now() }, C] });
    await screen.findAllByTestId('short-row'); expect(screen.queryByTestId('late-transfer')).toBeNull();
    expect(screen.getByRole('button', { name: 'ตัดยอดเท่าที่ชั้นมี' })).toBeEnabled();
  });
  it('a lot past its expiry is not counted on: it is never carried to the shelf', async () => {
    await boot(<ReconcileScreen />, { lots: [{ ...LOTS[0]!, exp: Date.now() - 1000 }, LOTS[1]!] }); const user = userEvent.setup();
    expect(await screen.findAllByTestId('late-transfer')).toHaveLength(1); await tick(user, B.name);
    await user.click(screen.getByRole('button', { name: 'ลงเติม 1 ตัว แล้วตัดยอด' }));
    await waitFor(() => expect(app.state.reconcileResult?.applied).toBe(3), { timeout: 6000 }); expect(refills().map((r) => r.medId)).toEqual(['b']);
  });
  it('a drug set to "no substock" that still has some there is offered too', async () => {
    await boot(<ReconcileScreen />, { meds: [{ ...A, noSubstock: true } as never, B, C] });
    expect(await screen.findAllByTestId('late-transfer')).toHaveLength(2);
  });
  it('the summary says how many were booked', () => {
    render(<ReconcileResultCard busy={false} onUndo={() => {}} onDismiss={() => {}} result={{ at: 1, from: '2026-12-01', to: '2026-12-01', fileName: 'x', late: 28, applied: 1, alreadyDone: 0, zeroQty: 0, skipped: [], clamped: [], entries: [], undone: false }} />);
    expect(screen.getByTestId('reconcile-result').textContent).toContain('ลงเติมย้อนหลังให้ 28 ตัว');
  });
});

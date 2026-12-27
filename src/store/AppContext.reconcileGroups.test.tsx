// A HOSxP file of 150 drugs was deducted with one commit per drug and one more for its shelf lots: 25–77 seconds in real use. About twenty lines now travel together.
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { ReconcileProgress } from '../screens/ReconcileFlow';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, loseNextTransactionAnswer, keepTransactionWrites, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const word = (i: number) => 'Drug' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26)) + 'zol ' + (100 + i * 5) + 'mg';
const med = (i: number, x: object = {}) => ({ id: 'm' + i, code: 'MED-' + i, name: word(i), unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 100, bin: 'A' + i, used30: 0, ...x });
async function boot(n: number, o: { floorLots?: { id: string }[]; meds?: Record<number, object>; file?: string } = {}) {
  const meds = Array.from({ length: n }, (_, i) => med(i, o.meds?.[i]));
  renderWithApp(<><Probe /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', meds as never); fireCollection('floorLots', (o.floorLots ?? []) as never); fireCollection('txs', []); });
  for (const m of meds) seedDoc('meds/' + m.id, m as never);
  for (const l of o.floorLots ?? []) seedDoc('floorLots/' + l.id, l as never);
  act(() => { app.setHosxpText(o.file ?? meds.map((m, i) => m.name + ',' + (i + 1)).join('\n')); });
  await act(async () => { await app.processHosxp(); });
  expect(app.state.hosxpRows!.every((r) => r.match.kind === 'exact')).toBe(true);
}
const cuts = () => getAllTransactionLogs().filter((l) => l.writes.some((w) => w.path.startsWith('txs/')));
const rows = () => cuts().flatMap((l) => l.writes).filter((w) => w.path.startsWith('txs/'));
const run = () => act(async () => { await app.commitReconcile(); });

describe('deducting a long HOSxP file', () => {
  beforeEach(() => localStorage.clear());
  it('travels in groups: every drug once, shelf and ledger agree', async () => {
    await boot(45); await run();
    expect(cuts()).toHaveLength(3);
    expect(rows()).toHaveLength(45); expect(new Set(rows().map((w) => w.path)).size).toBe(45);
    const floor = new Map(cuts().flatMap((l) => l.writes).filter((w) => w.path.startsWith('meds/')).map((w) => [w.path, w.data.floor]));
    for (let i = 0; i < 45; i++) { expect(floor.get('meds/m' + i)).toBe(100 - (i + 1)); expect(rows().find((w) => w.data.medId === 'm' + i)!.data.qty).toBe(-(i + 1)); }
    expect(app.state.reconcileResult).toMatchObject({ applied: 45, units: { rows: 45, file: 1035, cut: 1035, left: 0 } });
    expect(app.state.reconcileResult!.entries.map((e) => e.medId)).toEqual(Array.from({ length: 45 }, (_, i) => 'm' + i)); // in the order of the file
    expect(app.state.hosxpRows).toBeNull(); expect(app.state.reconcileProgress).toBeNull();
  });
  it('one drug on several lines: the second line starts from what the first one left', async () => {
    await boot(2, { meds: { 0: { floor: 12 } }, file: word(0) + ',5\n' + word(1) + ',3\n' + word(0) + ',10' }); await run();
    expect(cuts()).toHaveLength(1);
    expect(rows().map((w) => [w.data.medId, w.data.qty, w.data.reportedQty])).toEqual(expect.arrayContaining([['m0', -5, undefined], ['m1', -3, undefined], ['m0', -7, 10]]));
    expect(cuts()[0]!.writes.filter((w) => w.path === 'meds/m0').map((w) => w.data)).toEqual([{ floor: 0 }]);
  });
  it('the lots on the shelf follow in one commit for the group', async () => {
    const lots = [0, 1, 2].map((i) => ({ id: 'f' + i, medId: 'm' + i, lotNo: 'L', exp: 2e12, qty: 100 }));
    await boot(5, { floorLots: lots }); await run();
    const trims = getAllTransactionLogs().filter((l) => l.writes.some((w) => w.path.startsWith('floorLots/')));
    expect(trims).toHaveLength(1);
    expect(trims[0]!.writes.map((w) => [w.path, w.data.qty])).toEqual([['floorLots/f0', 99], ['floorLots/f1', 98], ['floorLots/f2', 97]]);
  });
  it('one drug the database refuses holds back only itself, and is named', async () => {
    await boot(6); keepTransactionWrites();
    failNextTransactionCommitWritingPathPrefix('meds/m2', 4); // the group twice, the drug by itself twice
    await run();
    expect(app.state.hosxpAppliedRowIndexes).toEqual([0, 1, 3, 4, 5]);
    expect(app.state.reconcileResult!.todo).toEqual({ rows: 1, units: 3 });
    expect((await screen.findAllByText(new RegExp(word(2)))).length).toBeGreaterThan(0);
    const others = () => rows().filter((w) => w.data.medId !== 'm2').length, n = others();
    await run();
    expect(app.state.hosxpRows).toBeNull(); expect(others()).toBe(n); // only what was missing was sent
    expect(app.state.reconcileResult!.entries.map((e) => e.medId)).toEqual(['m0', 'm1', 'm3', 'm4', 'm5', 'm2']); // undo gives back both parts
  });
  it('the answer to a group is lost: nothing is deducted twice', async () => {
    await boot(5); keepTransactionWrites(); loseNextTransactionAnswer(); await run();
    expect(rows()).toHaveLength(5); expect(app.state.reconcileResult!.applied).toBe(5); expect(app.state.hosxpRows).toBeNull();
  });
  it('undo gives a long file back in groups, to the exact number that was there', async () => {
    const user = userEvent.setup();
    await boot(45); keepTransactionWrites(); await run();
    const before = cuts().length;
    seedCollection('txs', rows().map((w) => ({ id: w.path.slice(4), ...w.data })) as never);
    act(() => { void app.undoLastReconcile(); });
    await user.click(await screen.findByRole('button', { name: /ยืนยัน|ตกลง/ }));
    await waitFor(() => expect(app.state.reconcileResult!.undone).toBe(true));
    const back = cuts().slice(before);
    expect(back).toHaveLength(3);
    const floor = back.flatMap((l) => l.writes).filter((w) => w.path.startsWith('meds/')).map((w) => w.data.floor);
    expect(floor).toHaveLength(45); expect(new Set(floor)).toEqual(new Set([100]));
  });
});

describe('the progress bar', () => {
  afterEach(() => vi.useRealTimers());
  it('says it is waiting for the connection once nothing has moved for a while, and stops saying so when it moves', () => {
    vi.useFakeTimers();
    const { rerender } = render(<ReconcileProgress done={20} total={60} />);
    expect(screen.getByText(/อย่าปิดหน้านี้/)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(6100); });
    expect(screen.getByText(/รอสัญญาณเน็ต/)).toBeInTheDocument();
    rerender(<ReconcileProgress done={40} total={60} />);
    expect(screen.queryByText(/รอสัญญาณเน็ต/)).toBeNull();
  });
});

// Bugs found by reading the whole working flow end to end (26 Dec 2026).
import { describe, it, expect, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { updateDoc } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { signInAs, fireAuth, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, getLastTransactionWrites, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';
import { transferNote } from '../utils/moveUndo';
import { isoDate } from '../utils/format';
import { REVERSAL_PREFIX } from '../utils/returnReasons';
import { floorLotDocId } from './selectors';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const med = (id: string, x: object = {}) => ({ id, code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 0, bin: id, used30: 0, usedPrev30: 0, volatility: 1, ...x });
const lot = (id: string, medId: string, qty: number, x: object = {}) => ({ id, code: 'L-' + id, medId, qty, loc: 'ชั้น bulk', ...x });
async function boot(meds: object[], lots: object[] = [], txs: object[] = [], role = 'admin') {
  renderWithApp(<><Probe /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role, name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', meds as never); fireCollection('lots', lots as never); fireCollection('txs', txs as never); });
  for (const m of meds as { id: string }[]) seedDoc('meds/' + m.id, m as never);
}

describe('filling the whole list', () => {
  it('takes only the drugs the list shows: not a switched-off one, nor one without substock, that still has a lot', async () => {
    await boot([med('a'), med('off', { active: false }), med('nosub', { noSubstock: true })], [lot('1', 'a', 500), lot('2', 'off', 500), lot('3', 'nosub', 500)]);
    for (const fill of ['fillAll', 'fillUrgent', 'fillPreGap'] as const) {
      act(() => { app[fill](); });
      expect(Object.keys(app.state.cart), fill).toEqual(['a']);
    }
  });
});

describe('a HOSxP run that stopped half-way and is continued', () => {
  const COVER = (m: string, qty: number, day: string) => ({ id: 't-' + m, type: 'reconcile_hosxp', medId: m, name: 'ยา ' + m, qty: -qty, unit: 'เม็ด', by: 'ทดสอบ', ts: Date.now() - 1000, coveredFrom: day, coveredTo: day });
  const day = isoDate(Date.now() - 86400000);
  /** Attaches a file of drug a (10) and drug b (8), lets drug b fail once, and continues. Returns what b's shelf was left with. */
  async function run(before: object[], after: object[]) {
    const user = userEvent.setup();
    await boot([med('a', { floor: 100, name: 'Amoxicillin 500mg' }), med('b', { floor: 100, name: 'Paracetamol 500mg' })], [], before, 'pharm');
    act(() => { app.setHosxpText('Amoxicillin 500mg,10\nParacetamol 500mg,8'); });
    await act(async () => { await app.processHosxp(); });
    act(() => { app.setHosxpCoveredFrom(day); app.setHosxpCoveredTo(day); });
    failNextTransactionCommitWritingPathPrefix('meds/b', 2);
    act(() => { void app.commitReconcile(); });
    if (before.length) await user.click(await screen.findByRole('button', { name: /ยืนยัน|ตกลง/ }));
    await waitFor(() => expect(app.state.hosxpAppliedRowIndexes).toEqual([0]));
    await waitFor(() => expect(app.state.busy['reconcile']).toBeFalsy());
    act(() => { fireCollection('txs', after as never); });
    act(() => { void app.commitReconcile(); });
    await waitFor(() => expect(app.state.hosxpRows).toBeNull());
    return getAllTransactionLogs().flatMap((t) => t.writes).filter((w) => w.path === 'meds/b' && 'floor' in w.data).map((w) => w.data.floor);
  }
  it('still deducts only the part above what an earlier file of that day took', async () => {
    // the earlier file took 5 of b; this one says 8 → 3 more (refused twice, then the one that worked)
    expect(await run([COVER('b', 5, day)], [COVER('b', 5, day), COVER('a', 10, day)])).toEqual([97, 97, 97]);
  });
  it('does not deduct a drug again when the save that looked failed had in fact been saved', async () => {
    expect(await run([], [COVER('a', 10, day), COVER('b', 8, day)])).toEqual([92, 92]); // only the first run's two tries
  });
  it('deducts the rest in full when nothing was taken before', async () => {
    expect(await run([], [COVER('a', 10, day)])).toEqual([92, 92, 92]);
  });
});

describe('saved, but the answer never came back', () => {
  const rows = () => getAllTransactionLogs().flatMap((t) => t.writes).filter((w) => w.path.startsWith('txs/'));
  const landed = () => { for (const w of rows()) seedDoc(w.path, w.data); }; // the server has them after all
  const quiet = async (k: string) => waitFor(() => expect(app.state.busy[k]).toBeFalsy());

  it('HOSxP: the line is found under its own id, deducted once, and still in the list that undo gives back', async () => {
    await boot([med('a', { floor: 100, name: 'Amoxicillin 500mg' }), med('b', { floor: 100, name: 'Paracetamol 500mg' })], [], [], 'pharm');
    act(() => { app.setHosxpText('Amoxicillin 500mg,10\nParacetamol 500mg,8'); });
    await act(async () => { await app.processHosxp(); });
    seedDoc('txs/' + app.state.hosxpKey + 'r1', { type: 'reconcile_hosxp', medId: 'b', qty: -8 });
    act(() => { void app.commitReconcile(); });
    await waitFor(() => expect(app.state.hosxpRows).toBeNull());
    expect(rows().map((w) => w.data.medId)).toEqual(['a']);
    expect(app.state.reconcileResult!.entries.map((e) => [e.medId, e.deducted])).toEqual([['a', 10], ['b', 8]]);
  });
  it('HOSxP: a run that stops says how much is left, and the finished one can be undone from the first line on', async () => {
    await boot([med('a', { floor: 100, name: 'Amoxicillin 500mg' }), med('b', { floor: 100, name: 'Paracetamol 500mg' })], [], [], 'pharm');
    act(() => { app.setHosxpText('Amoxicillin 500mg,10\nParacetamol 500mg,8'); });
    await act(async () => { await app.processHosxp(); });
    failNextTransactionCommitWritingPathPrefix('meds/b', 2);
    act(() => { void app.commitReconcile(); });
    await waitFor(() => expect(app.state.reconcileResult?.todo).toEqual({ rows: 1, units: 8 }));
    await quiet('reconcile');
    act(() => { void app.commitReconcile(); });
    await waitFor(() => expect(app.state.hosxpRows).toBeNull());
    expect(app.state.reconcileResult!.todo).toBeUndefined();
    expect(app.state.reconcileResult!.entries.map((e) => e.medId)).toEqual(['a', 'b']);
  });
  it('refill: pressing again finishes without moving the drugs a second time', async () => {
    await boot([med('a')], [lot('1', 'a', 500)]);
    seedCollection('lots', [lot('1', 'a', 500)]); seedDoc('lots/1', lot('1', 'a', 500));
    act(() => { app.setCartQty(asMedId('a'), '40'); });
    failNextTransactionCommitWritingPathPrefix('meds/a', 2);
    await act(async () => { await app.commitTransfer(); });
    expect(app.state.cart).toEqual({ a: 40 });
    landed(); const n = getAllTransactionLogs().length;
    await act(async () => { await app.commitTransfer(); });
    expect(getAllTransactionLogs()).toHaveLength(n);
    expect(app.state.screen).toBe('done'); expect(app.state.cart).toEqual({});
  });
  it('receipt: pressing again adds nothing to a lot that already has the goods', async () => {
    await boot([med('a')]);
    await act(async () => { await app.addRecvMany([{ medId: asMedId('a'), qty: 30, lotNo: 'L1' }]); });
    failNextTransactionCommitWritingPathPrefix('lots/', 2);
    await act(async () => { await app.commitReceive(); });
    expect(app.state.recvItems).toHaveLength(1);
    landed(); const before = getAllTransactionLogs().flatMap((t) => t.writes).length;
    await act(async () => { await app.commitReceive(); });
    expect(getAllTransactionLogs().flatMap((t) => t.writes)).toHaveLength(before);
    expect(app.state.screen).toBe('done'); expect(app.state.recvItems).toEqual([]);
  });
});

/** What is stored under a key, without its timestamp (whose digits can look like any quantity). */
const saved = (key: string): unknown => { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as { value: unknown }).value : null; };

describe('work not saved yet', () => {
  it('comes back for the same person after the automatic sign-out, and is never seen by the next one', async () => {
    await boot([med('a')]);
    act(() => { app.setCountInput(asMedId('a'), '12'); });
    await waitFor(() => expect(saved('opd-count-u1')).toEqual({ floor: { a: '12' }, sub: {} }));
    act(() => { (app.logout as (k?: string) => void)('keep-drafts'); });
    act(() => { fireAuth(null); }); // Firebase answers a moment later: the cleared screen must not have been saved over the draft in between
    await waitFor(() => expect(app.state.authStatus).toBe('signedOut'));
    expect(app.state.countInputs).toEqual({});
    await signInAs('u2', { role: 'tech', name: 'อีกคน', username: 'other' });
    expect(app.state.countInputs).toEqual({});
    act(() => { fireAuth(null); });
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(app.state.countInputs).toEqual({ a: '12' }));
  });
  it('is not handed to the next person by a sign-out nobody pressed', async () => {
    await boot([med('a')], [lot('1', 'a', 500)]);
    act(() => { app.setCartQty(asMedId('a'), '40'); });
    expect(app.state.cart).toEqual({ a: 40 });
    act(() => { fireAuth(null); });
    await signInAs('u2', { role: 'tech', name: 'อีกคน', username: 'other' });
    expect(app.state.cart).toEqual({});
    expect(saved('opd-cart-u2') ?? {}).toEqual({});
  });
});

describe('undoing a refill', () => {
  const TR = { id: 'tr1', type: 'transfer_to_floor', name: 'ยา a', medId: 'a', qty: 60, unit: 'เม็ด', note: transferNote([{ lotNo: undefined, exp: undefined, take: 20 }, { lotNo: undefined, exp: undefined, take: 40 }]), by: 'ทดสอบ', ts: Date.now() - 60000 };
  const undo = async () => {
    const user = userEvent.setup();
    act(() => { void app.reverseMove(app.state.txs[0]!); });
    await user.click(await screen.findByRole('button', { name: /ยืนยัน|ตกลง/ }));
  };
  it('gives back everything when the refill came from two lots with the same (missing) name and expiry', async () => {
    await boot([med('a', { floor: 100 })], [lot('1', 'a', 5)], [TR]);
    seedCollection('lots', [lot('1', 'a', 5)]); seedDoc('lots/1', lot('1', 'a', 5));
    seedCollection('txs', []);
    const id = floorLotDocId(asMedId('a'), undefined, undefined);
    seedDoc('floorLots/' + id, { medId: 'a', qty: 90 });
    await undo();
    await waitFor(() => expect(getLastTransactionWrites().find((w) => w.path === 'meds/a')?.data).toMatchObject({ floor: 40 }));
    const w = getLastTransactionWrites();
    expect(w.filter((x) => x.path === 'lots/1').map((x) => x.data.qty)).toEqual([65]);
    expect(w.filter((x) => x.path === 'floorLots/' + id).map((x) => x.data.qty)).toEqual([30]);
  });
  it('writes nothing when the server already has the reversal (another device, or a slow save that did land)', async () => {
    await boot([med('a', { floor: 100 })], [lot('1', 'a', 5)], [TR]);
    seedCollection('txs', [{ id: 'r1', type: 'count', reason: REVERSAL_PREFIX + 'เติมหน้างาน', note: '#tr1 · ยกเลิกเติมหน้างาน' }]);
    await undo();
    await screen.findByText('รายการนี้ถูกยกเลิกไปแล้ว');
    expect(getAllTransactionLogs()).toEqual([]);
  });
});

describe('checks made against what is true now', () => {
  it('warns that a refill was already counted even when the count arrived after the cart was filled', async () => {
    await boot([med('a', { floor: 60 })], [lot('1', 'a', 500)]);
    act(() => { app.setCartQty(asMedId('a'), '40'); });
    act(() => { fireCollection('txs', [{ id: 'c1', type: 'count', medId: 'a', name: 'ยา a', loc: 'floor', qty: 40, unit: 'เม็ด', by: 'ทดสอบ', ts: Date.now() - 60000 }]); });
    act(() => { void app.commitTransfer(); });
    await screen.findByText(/อยู่บนชั้นแล้วตอนนับหรือเปล่า/);
  });
  it('refuses to switch substock off for a drug whose goods arrived after the form was opened', async () => {
    const m = med('a', { floor: 0, volatility: 1 });
    await boot([m]);
    act(() => { fireCollection('lots', [lot('1', 'a', 300)] as never); });
    vi.mocked(updateDoc).mockClear();
    const input = { name: 'ยา a', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, bin: 'A', parSub: 1000, parFloor: 100, ward: 'opd' as const, noSubstock: true, volatility: 1 };
    await act(async () => { expect(await app.updateMedFull(asMedId('a'), input, null)).toBe(false); });
    expect(updateDoc).not.toHaveBeenCalled();
    await screen.findByText(/ปิด substock ไม่ได้/);
  });
});

describe('a renamed drug', () => {
  it('remembers its earlier name, and its stock card still shows the movements made under it', async () => {
    await boot([med('a', { floor: 10, prevNames: ['ชื่อแรก'] })]);
    vi.mocked(updateDoc).mockClear();
    const input = { name: 'ชื่อใหม่', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, bin: 'a', parSub: 1000, parFloor: 100, ward: 'opd' as const, noSubstock: false, volatility: 1 };
    await act(async () => { await app.updateMedFull(asMedId('a'), input, null); });
    expect(vi.mocked(updateDoc).mock.calls[0]![1]).toMatchObject({ name: 'ชื่อใหม่', prevNames: ['ชื่อแรก', 'ยา a'] });
    const ts = Date.now();
    seedCollection('txs', [
      { type: 'transfer_to_floor', name: 'ยา a', medId: 'a', qty: 10, ts, by: 'x' },
      { type: 'transfer_to_floor', name: 'ชื่อแรก', medId: 'a', qty: 5, ts: ts - 1000, by: 'x' },
      { type: 'transfer_to_floor', name: 'ชื่อแรก', medId: 'another', qty: 99, ts: ts - 2000, by: 'x' },
    ]);
    expect((await app.fetchFloorLedger(asMedId('a'))).map((r) => [r.qty, r.balance])).toEqual([[5, 0], [10, 10]]);
  });
});

describe('writing off broken drugs', () => {
  it('brings the shelf lots down with the shelf', async () => {
    await boot([med('a', { floor: 50 })]);
    seedCollection('floorLots', [{ id: 'f1', medId: 'a', qty: 50 }]); seedDoc('floorLots/f1', { medId: 'a', qty: 50 });
    act(() => { app.pickAdjType('damaged'); });
    act(() => { app.pickAdjMed(asMedId('a')); app.setAdjQty('20'); app.setAdjReason('ภาชนะแตก/หก'); });
    await act(async () => { await app.commitAdjust(); });
    await waitFor(() => expect(getAllTransactionLogs().flatMap((t) => t.writes).find((w) => w.path === 'floorLots/f1')?.data).toEqual({ qty: 30 }));
  });
});

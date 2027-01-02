// Undo of เติมหน้างาน / รับเข้า (reverseMove): lot provenance comes from the original tx note.
import { describe, it, expect, vi } from 'vitest';
import { updateDoc } from 'firebase/firestore';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getLastTransactionWrites } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';
import { REVERSAL_PREFIX } from '../utils/returnReasons';
import { transferNote } from '../utils/moveUndo';
import { expLabel } from '../utils/format';

const EXP = Date.UTC(2027, 4, 31);
const MED = {
  id: asMedId('m1'), code: 'MED-0001', name: 'AMLODIPINE 10 mg เม็ด', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 1500, parFloor: 400, floor: 100, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0,
};
const now = Date.now();
const TRANSFER = { id: 'tr1', type: 'transfer_to_floor', name: MED.name, medId: 'm1', qty: 60, unit: 'เม็ด', from: 'substock', to: 'floor', note: transferNote([{ lotNo: 'A1', exp: EXP, take: 60 }]), by: 'ทดสอบ ภก.', ts: now - 600000 };
const RECEIVE = { id: 'rc1', type: 'receive_from_central', name: MED.name, medId: 'm1', qty: 500, unit: 'เม็ด', from: 'คลังยาใหญ่', to: 'substock', note: 'ใบเบิก R1 · lot A1 exp ' + expLabel(EXP), by: 'ทดสอบ ภก.', ts: now - 600000 };

function Harness({ id }: { id: string }) {
  const { state, reverseMove } = useApp();
  const tx = state.txs.find((t) => t.id === id);
  return <button onClick={() => tx && reverseMove(tx)} disabled={!tx}>undo</button>;
}
async function boot(id: string, txs: Record<string, unknown>[], opts: { floor: number; floorLotQty?: number; subLotQty: number; counted?: { lastCountTs?: number; lastSubCountTs?: number } }) {
  renderWithApp(<><Harness id={id} /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [{ ...MED, floor: opts.floor, ...opts.counted }]);
  fireCollection('txs', txs);
  seedDoc('meds/m1', { floor: opts.floor, ...opts.counted });
  seedDoc('lots/lotA', { medId: 'm1', lotNo: 'A1', exp: EXP, qty: opts.subLotQty });
  seedCollection('lots', [{ id: 'lotA', medId: 'm1', lotNo: 'A1', exp: EXP, qty: opts.subLotQty }]);
  seedDoc('floorLots/m1__A1__' + EXP, { medId: 'm1', lotNo: 'A1', exp: EXP, qty: opts.floorLotQty ?? 0 });
}
const confirm = async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: /ตกลง|ยืนยัน|ดำเนินการ|ใช่/ }));

describe('reverseMove — transfer', () => {
  it('puts stock back into the SAME lots and appends two reversal rows', async () => {
    const user = userEvent.setup();
    await boot('tr1', [TRANSFER], { floor: 100, floorLotQty: 80, subLotQty: 10 });
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirm(user);
    await waitFor(() => expect(getLastTransactionWrites().length).toBeGreaterThan(0));
    const w = getLastTransactionWrites();
    expect(w.find((x) => x.path === 'meds/m1')!.data).toMatchObject({ floor: 40 });
    expect(w.find((x) => x.path === 'floorLots/m1__A1__' + EXP)!.data).toMatchObject({ qty: 20 });
    expect(w.find((x) => x.path === 'lots/lotA')!.data).toMatchObject({ qty: 70 });
    const rows = w.filter((x) => (x.data as { type?: string }).type === 'count').map((x) => x.data as { qty: number; loc: string; reason: string; note: string });
    expect(rows.map((r) => [r.loc, r.qty]).sort()).toEqual([['floor', -60], ['substock', 60]]);
    expect(rows.every((r) => r.reason === REVERSAL_PREFIX + 'เติมหน้างาน' && r.note.startsWith('#tr1'))).toBe(true);
  });
  const moved = () => getLastTransactionWrites().filter((x) => (x.data as { type?: string }).type === 'count').map((x) => x.data as { qty: number; loc: string; note: string }).sort((a, b) => a.loc.localeCompare(b.loc)).map((r) => [r.loc, r.qty, /คงตามที่นับ/.test(r.note)]);
  const at = (path: string) => getLastTransactionWrites().find((x) => x.path === path)?.data;
  it('a shelf counted after the refill keeps what was counted; the substock gets the units back', async () => {
    const user = userEvent.setup();
    await boot('tr1', [TRANSFER], { floor: 40, floorLotQty: 25, subLotQty: 10, counted: { lastCountTs: now - 1000 } }); // fewer than were "refilled": used to be refused
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await screen.findByText(/นับชั้นหลังเติมแล้ว ยอดชั้นจึงคงตามที่นับ · คืนยอดเฉพาะ substock/); await confirm(user);
    await waitFor(() => expect(moved()).toEqual([['floor', 0, true], ['substock', 60, false]]));
    expect(at('meds/m1')).toBeUndefined(); expect(at('lots/lotA')).toMatchObject({ qty: 70 }); expect(at('floorLots/m1__A1__' + EXP)).toMatchObject({ qty: 0 });
  });
  it('a substock counted after the refill keeps what was counted; the shelf loses the units', async () => {
    const user = userEvent.setup();
    await boot('tr1', [TRANSFER], { floor: 100, floorLotQty: 80, subLotQty: 10, counted: { lastSubCountTs: now - 1000, lastCountTs: now - 900000 } });
    await user.click(screen.getByRole('button', { name: 'undo' })); await confirm(user);
    await waitFor(() => expect(moved()).toEqual([['floor', -60, false], ['substock', 0, true]]));
    expect(at('meds/m1')).toMatchObject({ floor: 40 }); expect(at('lots/lotA')).toBeUndefined();
  });
  it('undoing goods received before their slip also stops waiting for that slip — unless a real slip was already set against them', async () => {
    const ADV = { ...RECEIVE, note: RECEIVE.note + ' · รับล่วงหน้า รอใบจริง' };
    const rec = { medId: 'm1', name: MED.name, unit: 'เม็ด', qty: 500, settled: 0, open: true, slip: 'OOC-1', lotNo: 'A1', txId: 'rc1', ts: now, by: 'x' };
    const user = userEvent.setup();
    await boot('rc1', [ADV], { floor: 100, subLotQty: 700 });
    seedCollection('advances', [{ id: 'a1', ...rec }]); seedDoc('advances/a1', { ...rec, settled: 200 });
    await user.click(screen.getByRole('button', { name: 'undo' })); await confirm(user);
    await screen.findByText(/ถูกหักกับใบจริงหรือคืนไปแล้ว/);
    seedDoc('advances/a1', rec);
    await user.click(screen.getByRole('button', { name: 'undo' })); await confirm(user);
    await waitFor(() => expect(getLastTransactionWrites().find((x) => x.path === 'advances/a1')?.data).toMatchObject({ open: false }));
    expect(getLastTransactionWrites().find((x) => x.path === 'lots/lotA')!.data).toMatchObject({ qty: 200 });
  });
  it('undoing a receipt that went straight to the shelf takes the quantity out of its shelf lot too', async () => {
    const user = userEvent.setup();
    await boot('rc1', [{ ...RECEIVE, to: 'floor', note: RECEIVE.note + ' — ไม่มี substock ขึ้นหน้างานทันที' }], { floor: 700, floorLotQty: 620, subLotQty: 0 });
    seedCollection('floorLots', [{ id: 'm1__A1__' + EXP, medId: 'm1', lotNo: 'A1', exp: EXP, qty: 620 }]);
    await user.click(screen.getByRole('button', { name: 'undo' })); await confirm(user);
    await waitFor(() => expect(getLastTransactionWrites().find((x) => x.path === 'meds/m1')?.data).toMatchObject({ floor: 200 }));
    expect(getLastTransactionWrites().find((x) => x.path === 'floorLots/m1__A1__' + EXP)!.data).toMatchObject({ qty: 120 });
  });
  it('… and what was dispensed from it meanwhile comes out of the other shelf lot: the lots never claim more than stands there', async () => {
    const user = userEvent.setup();
    // 200 stood there, 500 came, 50 were dispensed out of the new lot: 650 on the shelf = 450 new + 200 old
    await boot('rc1', [{ ...RECEIVE, to: 'floor', note: RECEIVE.note + ' — ไม่มี substock ขึ้นหน้างานทันที' }], { floor: 650, floorLotQty: 450, subLotQty: 0 });
    const old = { medId: 'm1', lotNo: 'B2', exp: EXP + 9e9, qty: 200 }; seedDoc('floorLots/old', old);
    await waitFor(() => expect(hasListener('floorLots')).toBe(true)); fireCollection('floorLots', [{ id: 'old', ...old }]);
    await user.click(screen.getByRole('button', { name: 'undo' })); await confirm(user);
    await waitFor(() => expect(getLastTransactionWrites().find((x) => x.path === 'floorLots/old')?.data).toMatchObject({ qty: 150 }));
  });

  it('refuses (writes nothing) when the shelf already used the stock', async () => {
    const user = userEvent.setup();
    await boot('tr1', [TRANSFER], { floor: 100, floorLotQty: 25, subLotQty: 10 });
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirm(user);
    await screen.findByText(/ยกเลิกไม่ได้/);
    expect(getLastTransactionWrites().length).toBe(0);
  });
  it('refuses an old-format note instead of guessing the lots', async () => {
    const user = userEvent.setup();
    await boot('tr1', [{ ...TRANSFER, note: 'FEFO lot A1 (60)' }], { floor: 100, floorLotQty: 80, subLotQty: 10 });
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await screen.findByText(/อ่านข้อมูล lot ของรายการนี้ไม่ได้/);
    expect(getLastTransactionWrites().length).toBe(0);
  });
  it('refuses a move older than 24 h or already cancelled', async () => {
    const user = userEvent.setup();
    await boot('tr1', [{ ...TRANSFER, ts: now - 26 * 3600000 }], { floor: 100, floorLotQty: 80, subLotQty: 10 });
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await screen.findByText(/เก่ากว่า 24 ชั่วโมง/);
    expect(getLastTransactionWrites().length).toBe(0);
  });
});

describe('reverseMove — receive', () => {
  it('takes the received qty back out of the same lot', async () => {
    const user = userEvent.setup();
    await boot('rc1', [RECEIVE], { floor: 100, subLotQty: 800 });
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirm(user);
    await waitFor(() => expect(getLastTransactionWrites().length).toBeGreaterThan(0));
    const w = getLastTransactionWrites();
    expect(w.find((x) => x.path === 'lots/lotA')!.data).toMatchObject({ qty: 300 });
    const row = w.find((x) => (x.data as { type?: string }).type === 'count')!.data as { qty: number; loc: string; reason: string };
    expect(row).toMatchObject({ qty: -500, loc: 'substock', reason: REVERSAL_PREFIX + 'รับเข้า' });
  });
  it('refuses when part of that lot has already gone to the shelf', async () => {
    const user = userEvent.setup();
    await boot('rc1', [RECEIVE], { floor: 100, subLotQty: 200 });
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirm(user);
    await screen.findByText(/ยกเลิกไม่ได้/);
    expect(getLastTransactionWrites().length).toBe(0);
  });
});

// Cancelling a receive must give the quantity back to the requisition line it was counted against ("ขอ 500 · รับแล้ว 500" must not stay green).
describe('reverseMove — receive gives the quantity back to the requisition', () => {
  const MEDW = { ...MED, reqCategory: 'tab' };
  const round = (extra: Record<string, unknown> = {}) => ({ printedAt: now - 5 * 86400000, printedBy: 'x', firstReceivedAt: now - 60000, lines: { m1: { qty: 500, curBalanceAtPrint: 0, receivedQty: 500 }, other: { qty: 10, curBalanceAtPrint: 0 } }, ...extra });
  const wCalls = () => vi.mocked(updateDoc).mock.calls.filter(([r]) => String((r as { path?: string }).path).startsWith('whRequestRounds/'));
  async function undoReceive(roundDoc: Record<string, unknown>) {
    const user = userEvent.setup();
    ['tab', 'liquid', 'injection', 'external'].forEach((c) => seedDoc('whRequestRounds/' + c, roundDoc));
    vi.mocked(updateDoc).mockClear();
    renderWithApp(<><Harness id="rc1" /><ConfirmDialog /><Toast /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...MEDW, floor: 100 }]);
    fireCollection('txs', [RECEIVE]);
    seedDoc('meds/m1', { floor: 100 });
    seedDoc('lots/lotA', { medId: 'm1', lotNo: 'A1', exp: EXP, qty: 800 });
    seedCollection('lots', [{ id: 'lotA', medId: 'm1', lotNo: 'A1', exp: EXP, qty: 800 }]);
    await user.click(screen.getByRole('button', { name: 'undo' }));
    await confirm(user);
  }
  it('decrements receivedQty by the cancelled quantity', async () => {
    await undoReceive(round({ lines: { m1: { qty: 800, curBalanceAtPrint: 0, receivedQty: 700 }, other: { qty: 10, curBalanceAtPrint: 0, receivedQty: 5 } } }));
    await waitFor(() => expect(wCalls().length).toBeGreaterThan(0));
    const upd = wCalls()[0]![1] as unknown as Record<string, unknown>;
    expect(upd['lines.m1.receivedQty']).toBe(-500);
    expect(upd.firstReceivedAt).toBeUndefined(); // other receipts remain → the delivery stamp stays
  });
  it('also removes the delivery-time stamp when nothing remains received on the round', async () => {
    await undoReceive(round());
    await waitFor(() => expect(wCalls().length).toBeGreaterThan(0));
    const upd = wCalls()[0]![1] as unknown as Record<string, unknown>;
    expect(upd['lines.m1.receivedQty']).toBe(-500);
    expect('firstReceivedAt' in upd).toBe(true); // deleteField()
  });
  it('does nothing for a receipt that happened BEFORE the round was printed (it was never counted toward it)', async () => {
    await undoReceive(round({ printedAt: now + 1000 }));
    await screen.findByText(/ยกเลิกรับเข้าแล้ว/);
    expect(wCalls().length).toBe(0);
  });
});

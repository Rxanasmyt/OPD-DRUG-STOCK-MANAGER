// A slip of 70 lines was saved line by line, one round trip each (33 seconds on slow wifi), and a wrong one could only be taken back 30 rows deep, one row at a
// time. Now about twenty lines travel together, and a receipt is cancelled as a whole.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { updateDoc } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import RecentMoves from '../screens/RecentMoves';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, loseNextTransactionAnswer, keepTransactionWrites, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';
import type { Tx } from '../types';
import { expLabel } from '../utils/format';
import { inParts } from '../utils/inParts';
import { slipRowId } from '../utils/sendOnce';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const med = (id: string, x: object = {}) => ({ id, code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 50, bin: id, used30: 0, usedPrev30: 0, volatility: 0, ...x });
const EXP = Date.UTC(new Date().getUTCFullYear() + 2, 4, 31);
async function boot(meds: { id: string }[], o: { lots?: { id: string }[]; floorLots?: { id: string }[]; txs?: object[] } = {}) {
  renderWithApp(<><Probe /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', meds as never); fireCollection('lots', (o.lots ?? []) as never); fireCollection('floorLots', (o.floorLots ?? []) as never); fireCollection('txs', (o.txs ?? []) as never); });
  for (const m of meds) seedDoc('meds/' + m.id, m as never);
  for (const l of o.lots ?? []) seedDoc('lots/' + l.id, l as never);
  for (const l of o.floorLots ?? []) seedDoc('floorLots/' + l.id, l as never);
  seedCollection('txs', (o.txs ?? []) as never);
}
const logs = () => getAllTransactionLogs().filter((l) => l.writes.length);
const rows = () => logs().flatMap((l) => l.writes).filter((w) => w.path.startsWith('txs/'));
const ids = (n: number) => Array.from({ length: n }, (_, i) => 'm' + i);
const line = (medId: string, qty = 10, x: object = {}) => ({ medId, qty, lotNo: 'L1', exp: EXP, no: '7099001', ...x });

describe('receiving a long slip', () => {
  beforeEach(() => localStorage.clear());
  it('travels in groups, one row per line, with the slip on the summary', async () => {
    await boot(ids(45).map((id) => med(id)));
    await act(async () => { await app.receiveSlip(ids(45).map((id) => line(id))); });
    expect(logs()).toHaveLength(3);
    expect(rows()).toHaveLength(45); expect(new Set(rows().map((w) => w.path)).size).toBe(45);
    expect(new Set(rows().map((w) => w.data.ts)).size).toBe(1);
    expect(app.state.screen).toBe('done'); expect(app.state.doneRows).toHaveLength(45); expect(app.state.doneNote).toBe('ใบเบิก 7099001 · 45 รายการ');
    expect(app.state.recvItems).toEqual([]); expect(app.state.recvProgress).toBeNull();
  });
  it('two lots of one drug, and a batch still standing in substock: added up in the right place', async () => {
    await boot([med('a'), med('s', { noSubstock: true, floor: 5 })], { lots: [{ id: 'old', medId: 'a', lotNo: 'L1', exp: EXP, qty: 7 } as never] });
    await act(async () => { await app.receiveSlip([line('a', 10), line('a', 3), line('a', 20, { lotNo: 'L2' }), line('s', 6), line('s', 4)]); });
    expect(logs()).toHaveLength(1);
    const w = logs()[0]!.writes;
    expect(w.filter((x) => x.path === 'lots/old').map((x) => x.data)).toEqual([{ qty: 13 }]);
    expect(w.filter((x) => x.path.startsWith('lots/') && x.path !== 'lots/old').map((x) => [x.data.lotNo, x.data.qty])).toEqual([['L2', 20]]);
    expect(w.find((x) => x.path === 'meds/s')!.data).toEqual({ floor: 10 });
    expect(w.filter((x) => x.path.startsWith('floorLots/')).map((x) => x.data.qty)).toEqual([10]);
    expect(rows().map((x) => x.data.to)).toEqual(['substock', 'substock', 'substock', 'floor', 'floor']);
  });
  it('the answer to a group is lost: nothing is booked twice', async () => {
    await boot(ids(5).map((id) => med(id))); keepTransactionWrites(); loseNextTransactionAnswer();
    await act(async () => { await app.receiveSlip(ids(5).map((id) => line(id))); });
    expect(rows()).toHaveLength(5); expect(app.state.screen).toBe('done');
  });
  it('one line the database refuses does not keep the others out: it alone stays in the receipt, named', async () => {
    await boot([...ids(5).map((id) => med(id)), med('bad', { noSubstock: true })]); keepTransactionWrites();
    failNextTransactionCommitWritingPathPrefix('meds/bad', 4); // the group twice, the drug by itself twice
    await act(async () => { await app.receiveSlip([...ids(5), 'bad'].map((id) => line(id))); });
    expect(app.state.recvItems.map((i) => i.medId)).toEqual(['bad']);
    expect(app.state.screen).not.toBe('done');
    expect(await screen.findByText(/\(ยา: ยา bad\) — รับเข้าแล้ว 5 รายการ เหลือในใบรับ 1 รายการ/)).toBeInTheDocument();
    const n = rows().filter((w) => w.data.medId !== 'bad').length;
    await act(async () => { await app.commitReceive(); });
    expect(app.state.recvItems).toEqual([]);
    expect(rows().filter((w) => w.data.medId !== 'bad')).toHaveLength(n); // only what was missing was sent
  });
  it('a drug deleted on another device a moment ago: no stock without a drug, the rest is received', async () => {
    await boot(ids(3).map((id) => med(id))); seedDoc('meds/m1', null); keepTransactionWrites();
    await act(async () => { await app.receiveSlip(ids(3).map((id) => line(id))); });
    expect(rows().map((w) => w.data.medId).sort()).toEqual(['m0', 'm2']);
    expect(app.state.recvItems.map((i) => i.medId)).toEqual(['m1']);
    expect(await screen.findByText(/มีรายการที่ถูกลบออกจากระบบไปแล้ว.*ยา m1/)).toBeInTheDocument();
  });
  it('a slip saved while other lines wait in the receipt leaves them alone', async () => {
    await boot([med('a'), med('b')]);
    await act(async () => { await app.addRecvMany([{ medId: 'b', qty: 4 }]); });
    let sent = 0;
    await act(async () => { await app.receiveSlip([line('a')], { stay: true, sent: () => { sent++; } }); });
    expect(sent).toBe(1); expect(rows().map((w) => w.data.medId)).toEqual(['a']);
    expect(app.state.recvItems.map((i) => i.medId)).toEqual(['b']); expect(app.state.screen).not.toBe('done');
  });
  it('a question answered with no keeps the slip where it was', async () => {
    const user = userEvent.setup();
    await boot([med('a')]); let sent = 0;
    act(() => { void app.receiveSlip([line('a', 10, { exp: Date.UTC(2020, 0, 31) })], { sent: () => { sent++; } }); }); // expired
    await user.click(await screen.findByRole('button', { name: 'ยกเลิก' }));
    expect(sent).toBe(0); expect(rows()).toEqual([]); expect(app.state.recvItems).toEqual([]);
  });
});

describe('a whole receipt taken back', () => {
  const recv = (id: string, medId: string, qty = 10, x: object = {}): Tx => ({ id, type: 'receive_from_central', name: 'ยา ' + medId, medId, qty, unit: 'เม็ด', from: 'คลังยาใหญ่', to: 'substock', by: 'ทดสอบ', ts: Date.now() - 60000, note: 'ใบเบิก 7099001 · lot L1 exp ' + expLabel(EXP) + ' · ใบคลัง 1x10', ...x });
  const lotOf = (medId: string, qty = 10) => ({ id: 'L-' + medId, medId, lotNo: 'L1', exp: EXP, qty });
  beforeEach(() => { localStorage.clear(); vi.mocked(updateDoc).mockClear(); });
  it('takes back every line, more than thirty, and leaves what was used already — saying which', async () => {
    const user = userEvent.setup(), all = ids(40);
    await boot(all.map((id) => med(id)), { lots: all.map((id) => lotOf(id, id === 'm7' ? 4 : 10)), txs: all.map((id) => recv('T' + id, id)) });
    act(() => { void app.reverseReceipt([], '7099001'); }); // the rows come from the server
    expect((await screen.findByRole('alertdialog')).textContent).toContain('ใบเบิก 7099001 · 40 รายการ');
    await user.click(screen.getByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(screen.getByRole('alertdialog').textContent).toContain('ยกเลิกแล้ว 39 รายการ · เว้นไว้ 1 รายการ'));
    expect(screen.getByRole('alertdialog').textContent).toContain('ยา m7 (รับ 10 · lot นี้เหลือใน substock 4)');
    expect(logs()).toHaveLength(2);
    expect(rows()).toHaveLength(39); expect(rows().every((w) => w.path === 'txs/T' + String(w.data.medId) + 'x' && w.data.qty === -10 && String(w.data.note).startsWith('#T' + String(w.data.medId)))).toBe(true);
    expect(logs().flatMap((l) => l.writes).filter((w) => w.path.startsWith('lots/')).every((w) => w.data.qty === 0)).toBe(true);
  });
  it('two lines out of one lot, and a drug that stands on the shelf only', async () => {
    const user = userEvent.setup();
    const txs = [recv('A', 'a', 10), recv('B', 'a', 5), recv('C', 's', 6, { to: 'floor' }), recv('D', 's', 60, { to: 'floor' })];
    await boot([med('a'), med('s', { noSubstock: true, floor: 50 })], { lots: [lotOf('a', 15)], floorLots: [{ id: 'f1', medId: 's', lotNo: 'L1', exp: EXP, qty: 6 } as never], txs });
    act(() => { void app.reverseReceipt(txs, ''); });
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(screen.getByRole('alertdialog').textContent).toContain('ยา s (รับ 60 · หน้างานเหลือ 44)'));
    const w = logs().flatMap((l) => l.writes);
    expect(w.find((x) => x.path === 'lots/L-a')!.data).toEqual({ qty: 0 });
    expect(w.find((x) => x.path === 'meds/s')!.data).toEqual({ floor: 44 });
    expect(w.find((x) => x.path === 'floorLots/f1')!.data).toEqual({ qty: 0 });
    expect(rows().map((x) => x.data.qty).sort()).toEqual([-10, -5, -6]);
  });
  it('gives the quantities back to the requisition once, and nothing is cancelled twice after a lost answer', async () => {
    const user = userEvent.setup();
    seedDoc('whRequestRounds/tab', { printedAt: Date.now() - 86400000, printedBy: 'x', firstReceivedAt: 1, lines: { a: { qty: 100, curBalanceAtPrint: 0, receivedQty: 10 }, b: { qty: 100, curBalanceAtPrint: 0, receivedQty: 4 } } });
    const txs = [recv('A', 'a'), recv('B', 'b')];
    await boot([med('a', { reqCategory: 'tab' }), med('b', { reqCategory: 'tab' })], { lots: [lotOf('a'), lotOf('b')], txs }); keepTransactionWrites(); loseNextTransactionAnswer();
    act(() => { void app.reverseReceipt(txs, '7099001'); });
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));
    expect(await screen.findByText('ยกเลิกรับเข้าแล้ว · ใบเบิก 7099001 2 รายการ')).toBeInTheDocument();
    expect(rows()).toHaveLength(2);
    const upd = () => vi.mocked(updateDoc).mock.calls.filter((c) => (c[0] as unknown as { path: string }).path === 'whRequestRounds/tab');
    await waitFor(() => expect(upd()).toHaveLength(1));
    expect(upd()[0]![1]).toMatchObject({ 'lines.a.receivedQty': -10, 'lines.b.receivedQty': -4 });
  });
  it('cancelled while the receipt was still being noted on the requisition: the note goes in first, then comes off', async () => {
    const user = userEvent.setup(), path = 'whRequestRounds/tab';
    const line1 = { qty: 100, curBalanceAtPrint: 0, receivedQty: 0 }; seedDoc(path, { printedAt: Date.now() - 86400000, printedBy: 'x', lines: { a: line1 } });
    await boot([med('a', { reqCategory: 'tab' })], { lots: [lotOf('a', 10)] });
    let answer = () => {}; const slow = new Promise<void>((r) => { answer = r; }), said: unknown[] = [];
    const was = vi.mocked(updateDoc).getMockImplementation()!;
    vi.mocked(updateDoc).mockImplementation((async (ref: { path: string }, data: Record<string, unknown>) => {
      if (ref.path !== path) return;
      if (!said.length) await slow; // the first note hangs on slow wifi
      const by = data['lines.a.receivedQty'] as number; said.push(by); seedDoc(path, { printedAt: Date.now() - 86400000, printedBy: 'x', firstReceivedAt: 1, lines: { a: { ...line1, receivedQty: line1.receivedQty += by } } });
    }) as never);
    try {
      await act(async () => { await app.receiveSlip([line('a', 10)]); });
      const got = [recv('A', 'a')]; seedCollection('txs', got as never); act(() => { fireCollection('txs', got as never); });
      act(() => { void app.reverseReceipt(got, '7099001'); });
      await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));
      expect(await screen.findByText('ยกเลิกรับเข้าแล้ว · ใบเบิก 7099001 1 รายการ')).toBeInTheDocument();
      expect(said).toEqual([]); await act(async () => { answer(); await slow; });
      await waitFor(() => expect(said).toEqual([10, -10]));
      expect(line1.receivedQty).toBe(0);
    } finally { vi.mocked(updateDoc).mockImplementation(was); }
  });
  it('is only for the one who saved it, within a day', async () => {
    const txs = [recv('A', 'a', 10, { by: 'อีกคน' }), recv('B', 'a', 10, { ts: Date.now() - 25 * 3600000 })];
    await boot([med('a')], { lots: [lotOf('a', 20)], txs });
    await act(async () => { await app.reverseReceipt(txs, '7099001'); });
    expect(rows()).toEqual([]); expect(await screen.findByText('ใบนี้ถูกยกเลิกไปแล้ว หรือเก่ากว่า 24 ชั่วโมง')).toBeInTheDocument();
  });
});

describe('inParts', () => {
  it('keeps the order, never divides a group, and lets a large group stand alone', () => {
    expect(inParts(['a1', 'b1', 'a2', 'c1', 'd1'], (x) => x[0]!, 3)).toEqual([['a1', 'a2', 'b1'], ['c1', 'd1']]);
    expect(inParts(['a1', 'a2', 'a3', 'b1'], (x) => x[0]!, 2)).toEqual([['a1', 'a2', 'a3'], ['b1']]);
    expect(inParts([], () => '', 2)).toEqual([]);
  });
});

describe('รับเข้าล่าสุดของฉัน', () => {
  it('keeps the lines of one slip together, with every one of them in reach and one button for all', async () => {
    const user = userEvent.setup();
    renderWithApp(<><Probe /><RecentMoves kind="receive" /><ConfirmDialog /><Toast /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    const all = ids(45), lots = all.map((id) => ({ id: 'L-' + id, medId: id, lotNo: 'L1', exp: EXP, qty: 10 }));
    const txs = [...all.map((id) => ({ id: 'T' + id, type: 'receive_from_central', name: 'ยา ' + id, medId: id, qty: 10, unit: 'เม็ด', from: 'คลังยาใหญ่', to: 'substock', by: 'ทดสอบ', ts: Date.now() - 60000, note: 'ใบเบิก 7099001 · lot L1 exp ' + expLabel(EXP) })), { id: 'one', type: 'receive_from_central', name: 'ยาเดี่ยว', medId: 'm0', qty: 1, unit: 'เม็ด', to: 'substock', by: 'ทดสอบ', ts: Date.now() - 90000, note: 'ใบเบิก ไม่ระบุเลขที่ · lot L1 exp ' + expLabel(EXP) }];
    act(() => { fireCollection('meds', all.map((id) => med(id)) as never); fireCollection('lots', lots as never); fireCollection('floorLots', []); fireCollection('txs', txs as never); });
    for (const id of all) { seedDoc('meds/' + id, med(id) as never); seedDoc('lots/L-' + id, lots.find((l) => l.medId === id) as never); } seedCollection('txs', txs as never);
    await user.click(screen.getByRole('button', { name: /รับเข้าล่าสุดของฉัน/ }));
    expect(screen.getAllByTestId('recent-slip')).toHaveLength(1); expect(screen.getByTestId('recent-slip')).toHaveTextContent('ใบเบิก 7099001'); expect(screen.getByTestId('recent-slip')).toHaveTextContent('45 รายการ');
    expect(screen.getByRole('button', { name: 'ยกเลิกรับเข้า ยาเดี่ยว' })).toBeInTheDocument(); expect(screen.queryByText('ยา m44')).toBeNull();
    await user.click(screen.getByRole('button', { name: /ดูทีละตัว/ })); await user.click(screen.getByRole('button', { name: 'ดูอีก 15 รายการ' }));
    expect(screen.getByText('ยา m44')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ยกเลิกทั้งใบ ใบเบิก 7099001' })); await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(rows()).toHaveLength(45));
  });
});

// Found with two devices on the emulator: the second one pressed while the first was still sending, its look-up found nothing yet, and all 30 drugs came in twice.
describe('the same slip received on two devices at once', () => {
  beforeEach(() => localStorage.clear());
  const name = (id: string, nth = 0) => slipRowId('7099001', id, 'L1', EXP, nth);
  const other = (id: string, nth = 0) => ({ type: 'receive_from_central', name: 'ยา ' + id, medId: id, qty: 10, unit: 'เม็ด', to: 'substock', note: 'ใบเบิก 7099001 · lot L1', by: 'คนอื่น', ts: Date.now() - 900, nth });
  it('what the other one has booked meanwhile is left alone and said; the rest goes in', async () => {
    await boot(['a', 'b', 'c'].map((id) => med(id)));
    seedDoc('txs/' + name('a'), other('a')); // landed after this device had looked
    await act(async () => { expect(await app.receiveSlip([line('a'), line('b'), line('c')])).toBe(true); });
    expect(rows().map((w) => w.path)).toEqual(['txs/' + name('b'), 'txs/' + name('c')]);
    expect(logs().flatMap((l) => l.writes).filter((w) => w.path.startsWith('lots/')).map((w) => w.data.medId)).toEqual(['b', 'c']);
    expect(app.state.doneRows.map((d) => d.medId)).toEqual(['b', 'c']); expect(app.state.doneNote).toBe('ใบเบิก 7099001 · 2 รายการ'); expect(app.state.recvItems).toEqual([]);
    expect(await screen.findByText(/อีกเครื่องรับเข้าใบเบิก 7099001 อยู่พร้อมกัน — 1 รายการเข้าไปแล้ว/)).toBeInTheDocument();
  });
  it('all of it was: nothing is written, the receipt is empty and there is no page saying it was received here', async () => {
    await boot([med('a')]); seedDoc('txs/' + name('a'), other('a'));
    await act(async () => { expect(await app.receiveSlip([line('a')])).toBe(true); });
    expect(logs()).toEqual([]); expect(app.state.recvItems).toEqual([]); expect(app.state.screen).not.toBe('done');
    expect(await screen.findByText(/เข้าไปแล้วทั้ง 1 รายการ เครื่องนี้ไม่ลงซ้ำ/)).toBeInTheDocument();
  });
  it('cancelled and received again: the next name, not the cancelled one', async () => {
    await boot([med('a')]); seedDoc('txs/' + name('a'), other('a'));
    seedCollection('txs', [{ id: name('a'), ...other('a') }, { id: name('a') + 'x', type: 'count', reason: '↩ ยกเลิกรายการคืน · รับเข้า', note: '#' + name('a') + ' · ยกเลิก', medId: 'a', qty: -10, by: 'คนอื่น', ts: Date.now() - 100 }]);
    await act(async () => { await app.receiveSlip([line('a')]); });
    expect(rows().map((w) => w.path)).toEqual(['txs/' + name('a', 1)]);
  });
  it('two lines of one batch on the slip keep a name each', async () => {
    await boot([med('a')]);
    await act(async () => { await app.receiveSlip([line('a', 10), line('a', 3), line('a', 5, { lotNo: 'L2' })]); });
    expect(rows().map((w) => w.path)).toEqual(['txs/' + name('a'), 'txs/' + name('a', 1), 'txs/' + slipRowId('7099001', 'a', 'L2', EXP, 0)]);
  });
});

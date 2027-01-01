// The server saved, its answer was lost: Firestore then runs the same transaction again by itself, inside one press of the button. Found on a real database
// with the real rules (27 Dec 2026) — the app's own "was it saved already?" checks sat outside that second run.
import { describe, it, expect, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { runTransaction } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, loseNextTransactionAnswer } from '../test-utils/firebaseTestDouble';
import { asFloorLotId, asLotId, asMedId } from '../types';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const med = (id: string, x: object = {}) => ({ id, code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 0, bin: id, used30: 0, usedPrev30: 0, volatility: 0, dispenseDays30: 0, lastCountTs: null, ...x });
const lot = (id: string, medId: string, qty: number, x: object = {}) => ({ id, code: 'L-' + id, medId, qty, loc: 'ชั้น bulk', ...x });
async function boot(meds: { id: string }[], lots: { id: string }[], floorLots: { id: string }[] = []) {
  renderWithApp(<><Probe /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', meds as never); fireCollection('lots', lots as never); fireCollection('floorLots', floorLots as never); fireCollection('txs', []); });
  for (const m of meds) seedDoc('meds/' + m.id, m as never);
  for (const l of lots) seedDoc('lots/' + l.id, l as never);
  for (const l of floorLots) seedDoc('floorLots/' + l.id, l as never);
  seedCollection('lots', lots as never); seedCollection('floorLots', floorLots as never);
}
const writes = (path: string) => getAllTransactionLogs().flatMap((t) => t.writes).filter((w) => w.path.startsWith(path)).map((w) => w.data);

describe('saved, but the answer was lost', () => {
  it('refill that takes the last of the substock: says it is done, not that somebody else took it', async () => {
    await boot([med('a', { floor: 25 })], [lot('1', 'a', 140)]);
    act(() => { app.setCartQty(asMedId('a'), '140'); });
    loseNextTransactionAnswer();
    await act(async () => { await app.commitTransfer(); });
    expect(app.state.screen).toBe('done');
    expect(app.state.doneRows).toHaveLength(1);
    expect(screen.queryByText(/เหลือไม่พอ/)).toBeNull();
    expect(writes('meds/a')).toEqual([{ floor: 165 }]);
    expect(writes('lots/1')).toEqual([{ qty: 0 }]);
  });
  it('expiry for a part of a lot: that part moves once, into one new lot', async () => {
    await boot([med('a')], [lot('1', 'a', 500)]);
    loseNextTransactionAnswer();
    let ok: boolean | undefined;
    await act(async () => { ok = await app.setLotExpiry(asLotId('1'), { exp: new Date('2099-01-31').getTime(), qty: 200 }); });
    expect(ok).toBe(true);
    const all = writes('lots/');
    expect(all).toHaveLength(2);
    expect(all.map((w) => w.qty)).toEqual([300, 200]);
    expect(await screen.findByText(/บันทึกวันหมดอายุแล้ว · ยา a 200 เม็ด/)).toBeInTheDocument();
  });
  it('taking a shelf lot off the books: says so, with the quantity that was there', async () => {
    await boot([med('a', { floor: 30 })], [], [{ id: 'f1', medId: 'a', lotNo: 'X', qty: 30 } as never]);
    loseNextTransactionAnswer();
    act(() => { void app.scrapFloorLot(asFloorLotId('f1')); });
    act(() => { screen.getByRole('button', { name: /ไม่มีบนชั้นแล้ว/ }).click(); });
    expect(await screen.findByText(/ลบข้อมูล lot X บนชั้นแล้ว · ยอดชั้นไม่เปลี่ยน/)).toBeInTheDocument();
  });
  it('throwing an expired shelf lot away: the balance goes down once, with its own row', async () => {
    await boot([med('a', { floor: 50 })], [], [{ id: 'f1', medId: 'a', lotNo: 'X', qty: 30 } as never]);
    loseNextTransactionAnswer();
    act(() => { void app.scrapFloorLot(asFloorLotId('f1')); });
    act(() => { screen.getByRole('button', { name: /ทิ้งครบ 30 .*เหลือ 20/ }).click(); });
    expect(await screen.findByText(/ตัดยาหมดอายุบนชั้นแล้ว · ยา a −30/)).toBeInTheDocument();
    expect(writes('meds/')).toEqual([{ floor: 20 }]);
    expect(writes('floorLots/')).toEqual([{ qty: 0 }]);
    expect(writes('txs/')).toHaveLength(1);
    expect(writes('txs/')[0]).toMatchObject({ type: 'expired', qty: -30, loc: 'floor' });
  });
});

describe('somebody goes on working while a slow save is still under way', () => {
  /** Holds the next transaction back until `go` is called. */
  const hold = () => {
    const real = vi.mocked(runTransaction).getMockImplementation()!; let go = () => {};
    const gate = new Promise<void>((r) => { go = r; });
    vi.mocked(runTransaction).mockImplementationOnce((async (...a: Parameters<typeof real>) => { await gate; return real(...a); }) as never);
    return () => go();
  };
  it('refill: stays on the screen they went to, gets a message, and a drug put in the basket meanwhile is still there', async () => {
    await boot([med('a'), med('b')], [lot('1', 'a', 500), lot('2', 'b', 500)]);
    act(() => { app.setCartQty(asMedId('a'), '100'); });
    act(() => { app.go('tconfirm'); });
    const release = hold();
    act(() => { void app.commitTransfer(); });
    await act(async () => { await Promise.resolve(); });
    act(() => { app.go('count'); app.setCartQty(asMedId('b'), '50'); });
    await act(async () => { release(); await Promise.resolve(); });
    expect(await screen.findByText(/เติมหน้างานสำเร็จ · 1 รายการ/)).toBeInTheDocument();
    expect(app.state.screen).toBe('count');
    expect(app.state.cart).toEqual({ b: 50 });
  });
  it('refill: whoever waited gets the summary as before', async () => {
    await boot([med('a')], [lot('1', 'a', 500)]);
    act(() => { app.setCartQty(asMedId('a'), '100'); app.go('tconfirm'); });
    await act(async () => { await app.commitTransfer(); });
    expect(app.state.screen).toBe('done');
    expect(app.state.cart).toEqual({});
  });
  it('receiving: the same, and a drug typed in meanwhile stays in the list', async () => {
    await boot([med('a'), med('b')], []);
    const line = (id: string, qty: number) => ({ medId: id, name: 'ยา ' + id, unit: 'เม็ด', lotNo: 'L1', exp: undefined, qty });
    await act(async () => { await app.addRecvMany([{ ...line('a', 600), no: '7099001' }]); app.go('receive'); });
    const release = hold();
    act(() => app.setRecvKind('ok')); act(() => { void app.commitReceive(); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { app.go('home'); await app.addRecvMany([{ ...line('b', 40), no: '7099002' }]); });
    await act(async () => { release(); await Promise.resolve(); });
    expect(await screen.findByText('รับเข้าสำเร็จ · ใบเบิก 7099001 · 1 รายการ')).toBeInTheDocument();
    expect(app.state.screen).toBe('home');
    expect(app.state.recvItems.map((i) => i.medId)).toEqual(['b']);
  });
});

// One drug refilled straight from its card (live data: 473 of 477 refills in a month held a single drug). It shares the basket with "ตรวจสอบ → ยืนยัน", so
// whichever button is pressed after a lost answer, the drug must reach the shelf exactly once.
import { describe, it, expect } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, failNextTransactionCommitWritingPathPrefix, keepTransactionWrites, loseNextTransactionAnswer } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';
import { floorLotDocId } from './selectors';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const med = (id: string, x: object = {}) => ({ id, code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 0, bin: id, used30: 0, usedPrev30: 0, volatility: 0, ...x });
const lot = (id: string, medId: string, qty: number) => ({ id, code: 'L-' + id, medId, qty, loc: 'ชั้น bulk' });
const A = asMedId('a'), B = asMedId('b');
async function boot() {
  const meds = [med('a'), med('b')], lots = [lot('1', 'a', 500), lot('2', 'b', 500)];
  renderWithApp(<><Probe /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role: 'tech', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', meds); fireCollection('lots', lots); fireCollection('floorLots', []); fireCollection('txs', []); });
  for (const m of meds) seedDoc('meds/' + m.id, m);
  for (const l of lots) seedDoc('lots/' + l.id, l);
  seedCollection('lots', lots); // the double ignores `where`: each drug's own lots are picked by FEFO below, so keep one lot per test where it matters
}
const rows = () => getAllTransactionLogs().flatMap((t) => t.writes).filter((w) => w.path.startsWith('txs/'));
/** The transactions that were refused so far did reach the server after all. */
const landed = () => { for (const w of rows()) seedDoc(w.path, w.data); };
const rowOf = (path: string, data: Record<string, unknown>) => ({ id: path.slice(4), ...data });

describe('one drug, one press', () => {
  it('books that drug only and leaves the page and the rest of the basket alone', async () => {
    await boot(); seedCollection('lots', [lot('1', 'a', 500)]);
    act(() => { app.go('transfer'); app.setCartQty(A, '100'); app.setCartQty(B, '50'); });
    let sent = 0, ok: boolean | undefined;
    await act(async () => { ok = await app.refillOne(A, () => { sent++; }); });
    expect(ok).toBe(true); expect(sent).toBe(1);
    expect(rows().map((w) => [w.data.medId, w.data.qty, w.data.type])).toEqual([['a', 100, 'transfer_to_floor']]);
    expect(app.state.cart).toEqual({ b: 50 });
    expect(app.state.screen).toBe('transfer');
  });
  it('a lot that got another number between the look-up and the save: the shelf batch is that of the number it has now', async () => {
    await boot(); seedCollection('lots', [{ ...lot('1', 'a', 500), lotNo: 'OLD', exp: 4102444800000 }]); seedDoc('lots/1', { ...lot('1', 'a', 500), lotNo: 'NEW', exp: 4102444800000 });
    seedDoc('floorLots/' + floorLotDocId(A, 'NEW', 4102444800000), { medId: 'a', lotNo: 'NEW', exp: 4102444800000, qty: 7 }); seedDoc('floorLots/' + floorLotDocId(A, 'OLD', 4102444800000), { medId: 'a', qty: 1000 });
    act(() => { app.setCartQty(A, '100'); });
    await act(async () => { await app.refillOne(A); });
    expect(getAllTransactionLogs().flatMap((t) => t.writes).filter((w) => w.path.startsWith('floorLots/')).map((w) => [w.data.lotNo, w.data.qty])).toEqual([['NEW', 107]]);
  });
  it('the question reads the substock of this moment, also when only the lots changed since the amount was typed', async () => {
    await boot(); act(() => { app.setCartQty(A, '100'); });
    act(() => { fireCollection('lots', [lot('1', 'a', 320), lot('2', 'b', 500)]); });
    act(() => { void app.refillOne(A, undefined, true); });
    await waitFor(() => expect(app.state.confirmDialog?.review?.moves?.[0]).toMatchObject({ place: 'substock', from: 320, to: 220 }));
  });
  it('nothing in the basket for it: nothing is written', async () => {
    await boot();
    await act(async () => { await app.refillOne(A); });
    expect(getAllTransactionLogs()).toHaveLength(0);
  });
  it('the same amount again later is a new refill', async () => {
    await boot(); seedCollection('lots', [lot('1', 'a', 500)]); keepTransactionWrites();
    for (let i = 0; i < 2; i++) { act(() => { app.setCartQty(A, '100'); }); await act(async () => { await app.refillOne(A); }); }
    expect(new Set(rows().map((w) => w.path)).size).toBe(2);
  });
  it('asks before a shelf goes past its Max, and "ยกเลิก" keeps it in the basket', async () => {
    await boot(); act(() => { fireCollection('meds', [med('a', { floor: 990 }), med('b')]); app.setCartQty(A, '400'); });
    let sent = 0; act(() => { void app.refillOne(A, () => { sent++; }); });
    const no = await screen.findByRole('button', { name: 'ยกเลิก' });
    await act(async () => { no.click(); });
    expect(sent).toBe(0); expect(getAllTransactionLogs()).toHaveLength(0); expect(app.state.cart).toEqual({ a: 400 });
  });
});

describe('the answer was lost', () => {
  const lostOne = async () => {
    await boot(); seedCollection('lots', [lot('1', 'a', 500)]);
    act(() => { app.setCartQty(A, '100'); });
    failNextTransactionCommitWritingPathPrefix('meds/a', 2);
    await act(async () => { expect(await app.refillOne(A)).toBe(false); });
    expect(app.state.cart).toEqual({ a: 100 });
  };
  it('inside one press: booked once', async () => {
    await boot(); seedCollection('lots', [lot('1', 'a', 500)]);
    act(() => { app.setCartQty(A, '100'); });
    loseNextTransactionAnswer();
    await act(async () => { expect(await app.refillOne(A)).toBe(true); });
    expect(rows()).toHaveLength(1); expect(app.state.cart).toEqual({});
  });
  it('pressed again: found, not moved a second time', async () => {
    await lostOne(); landed(); const n = rows().length;
    await act(async () => { expect(await app.refillOne(A)).toBe(true); });
    expect(rows()).toHaveLength(n); expect(app.state.cart).toEqual({});
  });
  it('it never arrived: the second press books it, under the same id', async () => {
    await lostOne(); const id = rows()[0]!.path;
    await act(async () => { expect(await app.refillOne(A)).toBe(true); });
    expect(new Set(rows().map((w) => w.path))).toEqual(new Set([id])); expect(app.state.cart).toEqual({});
  });
  it('then sent with the whole basket: the one on the shelf is told apart, the other is not booked with it', async () => {
    await lostOne(); landed(); const n = rows().length;
    act(() => { app.setCartQty(B, '50'); });
    await act(async () => { await app.commitTransfer(); });
    expect(rows()).toHaveLength(n); expect(app.state.cart).toEqual({ b: 50 });
    expect(screen.getByRole('status').textContent).toContain('ครั้งก่อนบันทึกไปแล้ว 1 ตัว');
    seedCollection('lots', [lot('2', 'b', 500)]);
    await act(async () => { await app.commitTransfer(); });
    expect(rows().slice(n).map((w) => w.data.medId)).toEqual(['b']); expect(app.state.screen).toBe('done');
  });
  it('the whole basket was sent, then a card: the same id is looked for', async () => {
    await boot(); seedCollection('lots', [lot('1', 'a', 500)]);
    act(() => { app.setCartQty(A, '100'); });
    failNextTransactionCommitWritingPathPrefix('meds/a', 2);
    await act(async () => { await app.commitTransfer(); });
    landed(); const n = rows().length;
    await act(async () => { expect(await app.refillOne(A)).toBe(true); });
    expect(rows()).toHaveLength(n); expect(app.state.cart).toEqual({});
  });
  it('another number is asked for now: says what happened instead of calling it saved', async () => {
    await lostOne(); landed(); const n = rows().length;
    act(() => { app.setCartQty(A, '200'); });
    await act(async () => { expect(await app.refillOne(A)).toBe(false); });
    expect(rows()).toHaveLength(n); expect(app.state.cart).toEqual({});
    expect(screen.getByRole('status').textContent).toContain('ไม่ได้ลงซ้ำให้');
  });
  it('it shows up in the live list by itself: out of the basket, and the next refill is a new one', async () => {
    await lostOne(); const w = rows()[0]!;
    act(() => { fireCollection('txs', [rowOf(w.path, w.data)]); });
    expect(app.state.cart).toEqual({});
    expect(screen.getByRole('status').textContent).toContain('บันทึกแล้วตั้งแต่ครั้งก่อน');
    landed(); act(() => { app.setCartQty(A, '100'); });
    await act(async () => { expect(await app.refillOne(A)).toBe(true); });
    expect(rows().slice(-1)[0]!.path).not.toBe(w.path);
  });
});

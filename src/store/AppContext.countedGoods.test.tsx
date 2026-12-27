// A receipt entered after the same goods had been counted: asked, kept for the record, never added to the balance a second time.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';
import { asMedId, type Tx } from '../types';
import { COUNTED_IN_REASON, COUNT_LOT } from '../utils/countedGoods';

const DAY = 86400000;
const med = (id: string, o = {}) => ({ id: asMedId(id), code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 5000, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0, lastSubCountTs: Date.now() - DAY, ...o });
const MEDS = [med('m1'), med('m2'), med('d1', { noSubstock: true, floor: 500, lastCountTs: Date.now() - DAY })];
const EXP = Date.UTC(2028, 4, 25);
function Harness() {
  const a = useApp(); const { state } = a;
  const b = (name: string, f: () => void) => <button onClick={f}>{name}</button>;
  const line = (medId: string, qty: number) => ({ medId, qty, lotNo: 'L1', exp: EXP, no: '7099001', price: { p: 100, k: 10 } });
  return (
    <div>
      {b('one', () => void a.receiveSlip([line('m1', 1000)]))}{b('two', () => void a.receiveSlip([line('m1', 1000), line('m2', 600)]))}{b('direct', () => void a.receiveSlip([line('d1', 300)]))}
      {b('answered', () => void a.receiveSlip([{ ...line('m1', 1000), counted: false }]))}
      {b('undo', () => void a.reverseMove(state.txs.find((t) => t.type === 'receive_from_central')!))}{b('undo-all', () => void a.reverseReceipt(state.txs.filter((t) => t.type === 'receive_from_central'), ''))}
      {b('undo-count', () => void a.reverseCount(state.txs.find((t) => t.id === 'c1')!))}
      {[0, 1, 2].map((i) => <span key={i}>{b('choose ' + i, () => a.respondConfirm(i))}</span>)}{b('yes', () => a.respondConfirm(true))}{b('no', () => a.respondConfirm(false))}
      <div data-testid="screen">{state.screen}</div><div data-testid="confirm">{state.confirmDialog?.message ?? ''}</div><div data-testid="options">{state.confirmDialog?.options?.join('|') ?? ''}</div><div data-testid="toast">{state.toast ?? ''}</div>
    </div>
  );
}
const text = (id: string) => screen.getByTestId(id).textContent;
const count = (id: string, medId: string, qty: number, o = {}) => ({ id, type: 'count', medId, name: 'ยา ' + medId, qty, unit: 'เม็ด', by: 'ทดสอบ', ts: Date.now() - DAY, loc: 'substock', reason: 'นับสต็อก substock ประจำรอบ', note: 'นับได้มากกว่าระบบ', ...o });
const writes = () => getAllTransactionLogs().flatMap((t) => t.writes);
const receipts = () => writes().filter((w) => w.data.type === 'receive_from_central').map((w) => w.data as unknown as Tx);

async function setup(txs: Record<string, unknown>[], lots: Record<string, unknown>[] = [], floorLots: Record<string, unknown>[] = []) {
  const user = userEvent.setup();
  renderWithApp(<Harness />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  MEDS.forEach((m) => seedDoc('meds/' + m.id, { ...m })); lots.forEach((l) => seedDoc('lots/' + String(l['id']), l)); floorLots.forEach((l) => seedDoc('floorLots/' + String(l['id']), l));
  fireCollection('meds', MEDS); fireCollection('lots', lots); fireCollection('floorLots', floorLots); fireCollection('txs', txs);
  return async (...n: string[]) => { for (const x of n) await user.click(screen.getByRole('button', { name: x })); };
}

describe('receiving goods that a count has already taken in', () => {
  it('asks; “counted already” keeps the receipt, leaves the balance, and gives the units found their real lot', async () => {
    const press = await setup([count('c1', 'm1', 1200)], [{ id: 'loose', medId: 'm1', lotNo: COUNT_LOT, exp: Date.now() + 100 * 365 * DAY, qty: 1200 }]);
    await press('one');
    await waitFor(() => expect(text('confirm')).toMatch(/ถูกนับรวมไปแล้วหรือยัง[\s\S]*ยา m1: นับ substock เมื่อ .*ได้เพิ่ม 1,200 เม็ด · กำลังรับ 1,000/));
    expect(text('options')).toBe('นับรวมไว้แล้ว — ไม่บวกยอดซ้ำ|ของเพิ่งมาหลังนับ — บวกเข้าตามปกติ');
    await press('choose 0'); await waitFor(() => expect(text('screen')).toBe('done'));
    expect(receipts()).toEqual([expect.objectContaining({ medId: 'm1', qty: 0, reportedQty: 1000, reason: COUNTED_IN_REASON, to: 'substock' })]);
    expect(receipts()[0]!.note).toMatch(/^ใบเบิก 7099001 · lot L1 exp 25 พ\.ค\. 71 .*นับรวมไว้แล้ว ยอดไม่เปลี่ยน$/);
    const lots = writes().filter((w) => w.path.startsWith('lots/')).map((w) => [w.path === 'lots/loose' ? 'loose' : w.data.lotNo, w.data.qty]);
    expect(lots.sort()).toEqual([['L1', 1000], ['loose', 200]]); // 1,200 before and after
  });
  it('“came after the count” adds as always, and closing the question saves nothing', async () => {
    const press = await setup([count('c1', 'm1', 1000)]);
    await press('one'); await waitFor(() => expect(text('confirm')).not.toBe(''));
    await press('no'); expect(receipts()).toEqual([]); expect(text('screen')).not.toBe('done');
    await press('one'); await waitFor(() => expect(text('confirm')).not.toBe(''));
    await press('choose 1'); await waitFor(() => expect(text('screen')).toBe('done'));
    expect(receipts()).toEqual([expect.objectContaining({ qty: 1000 })]); expect(receipts()[0]).not.toHaveProperty('reportedQty');
  });
  it('several drugs: one answer for all, or one by one', async () => {
    const press = await setup([count('c1', 'm1', 1000), count('c2', 'm2', 600)]);
    await press('two'); await waitFor(() => expect(text('options')).toContain('ถามทีละตัว'));
    await press('choose 2'); await waitFor(() => expect(text('confirm')).toMatch(/ยา m1/)); expect(text('confirm')).not.toMatch(/ยา m2/);
    await press('choose 0'); await waitFor(() => expect(text('confirm')).toMatch(/ยา m2/));
    await press('choose 1'); await waitFor(() => expect(text('screen')).toBe('done'));
    expect(receipts().map((r) => [r.medId, r.qty, r.reportedQty ?? null]).sort()).toEqual([['m1', 0, 1000], ['m2', 600, null]]);
  });
  it('is not asked again when the slip card has asked, nor when nothing was counted', async () => {
    const press = await setup([count('c1', 'm1', 1000)]);
    await press('answered'); await waitFor(() => expect(text('screen')).toBe('done'));
    expect(receipts()).toEqual([expect.objectContaining({ qty: 1000 })]);
  });
  it('straight to the shelf: the balance stays, only the batch is watched, and no more of it than stands there without one', async () => {
    const press = await setup([count('c1', 'd1', 300, { loc: 'floor' })], [], [{ id: 'f1', medId: 'd1', lotNo: 'OLD', exp: EXP - DAY, qty: 350 }]);
    await press('direct'); await waitFor(() => expect(text('confirm')).toContain('นับหน้างานเมื่อ'));
    await press('choose 0'); await waitFor(() => expect(text('screen')).toBe('done'));
    expect(receipts()).toEqual([expect.objectContaining({ medId: 'd1', qty: 0, reportedQty: 300, to: 'floor' })]);
    expect(writes().some((w) => w.path === 'meds/d1' && 'floor' in w.data)).toBe(false);
    expect(writes().filter((w) => w.path.startsWith('floorLots/')).map((w) => [w.data.lotNo, w.data.qty])).toEqual([['L1', 150]]);
  });
});

describe('taking it back', () => {
  const kept = { id: 'r1', type: 'receive_from_central', medId: 'm1', name: 'ยา m1', qty: 0, reportedQty: 1000, reason: COUNTED_IN_REASON, unit: 'เม็ด', by: 'ทดสอบ', ts: Date.now() - 3600000, to: 'substock', note: 'ใบเบิก 7099001 · lot L1 exp 25 พ.ค. 71 — ของ 1,000 เม็ด นับรวมไว้แล้ว ยอดไม่เปลี่ยน' };
  for (const [how, title] of [['undo', 'one line'], ['undo-all', 'the whole receipt']] as const) it('cancelling ' + title + ' changes no balance either', async () => {
    const press = await setup([kept], [{ id: 'l1', medId: 'm1', lotNo: 'L1', exp: EXP, qty: 5 }]); // most of it has been used since: no reason to refuse
    await press(how); await waitFor(() => expect(text('confirm')).not.toBe('')); if (how === 'undo') expect(text('confirm')).toContain('ยอดในแอปจึงไม่เปลี่ยน');
    await press('yes'); await waitFor(() => expect(writes().some((w) => w.path === 'txs/r1x')).toBe(true));
    expect(writes().find((w) => w.path === 'txs/r1x')!.data).toMatchObject({ type: 'count', qty: 0, reportedQty: -1000, loc: 'substock' });
    expect(writes().some((w) => w.path.startsWith('lots/'))).toBe(false);
  });
  it('the count it rests on cannot be undone from under it', async () => {
    const press = await setup([kept, count('c1', 'm1', 1000, { ts: Date.now() - 7200000 })]);
    seedCollection('txs', [kept]);
    await press('undo-count'); await waitFor(() => expect(text('toast')).toMatch(/นับรวมกับการนับนี้แล้ว/));
    expect(writes().some((w) => w.path === 'txs/c1x')).toBe(false);
  });
});

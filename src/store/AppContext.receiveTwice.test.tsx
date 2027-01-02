// The same drug received again on the same day, on a separate bill (live: 20, then 200 half a minute later): ask before it is booked.
import { describe, it, expect } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';
import { REVERSAL_PREFIX } from '../utils/returnReasons';

const MED = { id: asMedId('m1'), code: 'MED-0001', name: 'ยาทดสอบ 30 mg', unit: 'แคปซูล', dosageForm: 'แคปซูล', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
function Harness() {
  const a = useApp(); const { state } = a;
  const b = (name: string, f: () => void) => <button onClick={f}>{name}</button>;
  return (
    <div>
      {b('pick', () => a.pickRecvMed(MED.id))}{b('qty', () => a.setRecvQty('200'))}{b('add', () => { a.setRecvKind('ok'); void a.addRecv(); })}{b('save', () => void a.commitReceive())}
      {b('no9001', () => a.setRecvNo('9001'))}{b('no9002', () => a.setRecvNo('9002'))}
      {b('yes', () => a.respondConfirm(true))}{b('no', () => a.respondConfirm(false))}
      <div data-testid="cart">{state.recvItems.length}</div><div data-testid="screen">{state.screen}</div><div data-testid="confirm">{state.confirmDialog?.message ?? ''}</div>
    </div>
  );
}
const text = (id: string) => screen.getByTestId(id).textContent;
const recv = (id: string, qty: number, ts: number, o = {}) => ({ id, type: 'receive_from_central', medId: 'm1', name: MED.name, qty, unit: 'แคปซูล', by: 'ภก.ก', ts, ...o });

/** Half a minute ago, but still today: a run just past midnight in Thailand made it yesterday, and a deployment stopped on that. */
const justNow = () => { const now = Date.now(); return Math.max(now - 33000, now - ((now + 7 * 3600000) % 86400000)); };

async function setup(txs: Record<string, unknown>[]) {
  const user = userEvent.setup();
  renderWithApp(<Harness />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  fireCollection('meds', [MED]); seedDoc('meds/m1', { ...MED }); fireCollection('txs', txs);
  const press = async (...n: string[]) => { for (const x of n) await user.click(screen.getByRole('button', { name: x })); };
  await press('pick', 'qty', 'add');
  await waitFor(() => expect(text('cart')).toBe('1'));
  return press;
}

describe('receiving a drug that was already received today', () => {
  it('asks with both amounts; “no” keeps the bill unsaved, “yes” saves it', async () => {
    const press = await setup([recv('t1', 20, justNow())]);
    await press('save');
    await waitFor(() => expect(text('confirm')).toContain('วันนี้รับยานี้เข้าไปแล้ว'));
    expect(text('confirm')).toMatch(/รับแล้ว 20 แคปซูล .*โดย ภก\.ก.*กำลังรับเพิ่ม 200/);
    await press('no');
    expect(text('cart')).toBe('1');
    expect(text('screen')).not.toBe('done');
    await press('save'); await waitFor(() => expect(text('confirm')).not.toBe(''));
    await press('yes');
    await waitFor(() => expect(text('screen')).toBe('done'));
  });

  it('does not ask about yesterday, or about a receive that was cancelled', async () => {
    const press = await setup([recv('t0', 20, Date.now() - 2 * 86400000), recv('t1', 20, Date.now() - 60000), { id: 'c', type: 'count', medId: 'm1', name: MED.name, qty: -20, unit: 'แคปซูล', by: 'ภก.ก', reason: REVERSAL_PREFIX + 'ลงผิด', note: '#t1 ลงผิด', ts: Date.now() - 30000 }]);
    await press('save');
    await waitFor(() => expect(text('screen')).toBe('done'));
    expect(text('confirm')).toBe('');
  });

  it('a paper slip typed in again on a later day: asks by its number, for the same drug only', async () => {
    const ts = Date.now() - 2 * 86400000, row = recv('t0', 200, ts, { note: 'ใบเบิก 9001 · lot ไม่ระบุ lot exp ไม่ทราบวันหมดอายุ', to: 'substock' });
    seedCollection('txs', [row, { ...row, id: 't9', medId: 'm9', note: 'ใบเบิก 9002 · lot ไม่ระบุ lot exp ไม่ทราบวันหมดอายุ' }]);
    const press = await setup([row]);
    await press('no9001', 'save');
    await waitFor(() => expect(text('confirm')).toMatch(/ใบเบิก 9001 เคยรับยานี้เข้าไปแล้ว[^]*รับแล้ว 200 แคปซูล .*โดย ภก\.ก/));
    await press('no'); expect(text('cart')).toBe('1');
    await press('no9002', 'save'); // another drug of that slip came before: nothing to ask
    await waitFor(() => expect(text('screen')).toBe('done'));
  });

  // From 3.422.0 on everything this device had booked counted as "sent before, answer lost", so the one case the question is there for — the same person, a minute later — was not asked.
  it('asks just as well when it was this very device a moment ago', async () => {
    const press = await setup([]);
    await press('save'); await waitFor(() => expect(text('screen')).toBe('done'));
    const row = getAllTransactionLogs().flatMap((t) => t.writes).find((w) => w.path.startsWith('txs/'))!;
    act(() => fireCollection('txs', [{ id: row.path.slice(4), ...row.data }]));
    await press('pick', 'qty', 'add'); await waitFor(() => expect(text('cart')).toBe('1'));
    await press('save');
    await waitFor(() => expect(text('confirm')).toContain('วันนี้รับยานี้เข้าไปแล้ว'));
    expect(text('confirm')).toMatch(/รับแล้ว 200 แคปซูล .*โดย ทดสอบ.*กำลังรับเพิ่ม 200/);
  });
});

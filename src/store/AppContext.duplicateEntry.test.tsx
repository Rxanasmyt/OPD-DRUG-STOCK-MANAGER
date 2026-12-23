// The same thing entered twice must be asked about before it is booked: one drug+lot twice on a receive, and a return already booked today
// for this HN when the HN is typed AFTER the cart was filled.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';
import { isoDate } from '../utils/format';

const MED = {
  id: asMedId('m1'), code: 'MED-0001', name: 'ขิงแคปซูล', unit: 'แคปซูล', dosageForm: 'แคปซูล',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0,
};

function Harness() {
  const a = useApp();
  const { state } = a;
  const b = (name: string, f: () => void) => <button onClick={f}>{name}</button>;
  return (
    <div>
      {b('recv-pick', () => a.pickRecvMed(MED.id))}
      {b('recv-qty', () => a.setRecvQty('6'))}
      {b('recv-lot2', () => a.setRecvLot('L2'))}
      {b('recv-add', () => void a.addRecv())}
      {b('ret-type', () => a.pickAdjType('return'))}
      {b('ret-pick', () => a.pickAdjMed(MED.id))}
      {b('ret-qty', () => a.setAdjQty('28'))}
      {b('ret-reason', () => a.setAdjReason('ไม่ประสงค์รับยา'))}
      {b('ret-hn', () => a.setAdjHn('1111'))}
      {b('ret-add', () => void a.addToReturnCart())}
      {b('ret-load', () => void a.refreshTodayReturns())}
      {b('ret-save', () => void a.commitReturnCart())}
      {b('yes', () => a.respondConfirm(true))}
      {b('no', () => a.respondConfirm(false))}
      <div data-testid="recv">{state.recvItems.length}</div>
      <div data-testid="cart">{state.returnCart.length}</div>
      <div data-testid="today">{state.todayReturns.length}</div>
      <div data-testid="confirm">{state.confirmDialog?.message ?? ''}</div>
    </div>
  );
}
const text = (id: string) => screen.getByTestId(id).textContent;

async function setup() {
  const user = userEvent.setup();
  renderWithApp(<Harness />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  return async (...names: string[]) => { for (const n of names) await user.click(screen.getByRole('button', { name: n })); };
}

describe('receive list — same drug and lot added twice', () => {
  it('asks first; “no” keeps one line, “yes” keeps both', async () => {
    const press = await setup();
    await press('recv-pick', 'recv-qty', 'recv-add');
    await waitFor(() => expect(text('recv')).toBe('1'));
    await press('recv-pick', 'recv-qty', 'recv-add');
    await waitFor(() => expect(text('confirm')).toContain('อยู่ในใบรับนี้แล้ว 6 แคปซูล'));
    expect(text('confirm')).toContain('รวม 12');
    await press('no');
    await waitFor(() => expect(text('confirm')).toBe(''));
    expect(text('recv')).toBe('1');
    await press('recv-add');
    await waitFor(() => expect(text('confirm')).toContain('อยู่ในใบรับนี้แล้ว'));
    await press('yes');
    await waitFor(() => expect(text('recv')).toBe('2'));
  });

  it('a different lot of the same drug is added without a question', async () => {
    const press = await setup();
    await press('recv-pick', 'recv-qty', 'recv-add');
    await waitFor(() => expect(text('recv')).toBe('1'));
    await press('recv-pick', 'recv-lot2', 'recv-qty', 'recv-add');
    await waitFor(() => expect(text('recv')).toBe('2'));
  });
});

describe('return cart — drug already returned today by this HN', () => {
  const returned = (ts: number) => [{ id: 'r1', medId: 'm1', medName: MED.name, medCode: MED.code, unit: MED.unit, category: 'x', hn: '1111', qty: 28, unitPrice: 1, value: 28, reason: 'ไม่ประสงค์รับยา', note: '—', date: isoDate(ts), ts, by: 'ก' }];

  it('asks at save when the HN was typed after the cart was filled', async () => {
    seedCollection('returns', returned(Date.now()));
    const press = await setup();
    await press('ret-type', 'ret-load');
    await waitFor(() => expect(text('today')).toBe('1'));
    await press('ret-pick', 'ret-qty', 'ret-reason', 'ret-add');
    await waitFor(() => expect(text('cart')).toBe('1'));
    await press('ret-hn', 'ret-save');
    await waitFor(() => expect(text('confirm')).toContain('คืนไปแล้ว 28 แคปซูล'));
    await press('no');
    await waitFor(() => expect(text('confirm')).toBe(''));
    expect(text('cart')).toBe('1');
  });

  it('does not ask a second time at save when it was already confirmed while adding', async () => {
    seedCollection('returns', returned(Date.now()));
    const press = await setup();
    await press('ret-type', 'ret-load');
    await waitFor(() => expect(text('today')).toBe('1'));
    await press('ret-hn', 'ret-pick', 'ret-qty', 'ret-reason', 'ret-add');
    await waitFor(() => expect(text('confirm')).toContain('คืนซ้ำอีกครั้งใช่ไหม'));
    await press('yes');
    await waitFor(() => expect(text('cart')).toBe('1'));
    await press('ret-save');
    await waitFor(() => expect(text('cart')).toBe('0'));
  });
});

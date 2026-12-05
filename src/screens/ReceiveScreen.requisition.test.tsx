// Requisition ↔ receipt on the Receive screen: per-drug "ขอ / รับแล้ว / ค้างส่ง", an overdue-delivery panel, and a hint while typing the
// received quantity (exact / short / over against what is still owed).
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReceiveScreen from './ReceiveScreen';
import ReceiveConfirmSheet from '../components/ReceiveConfirmSheet';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0, reqCategory: 'tab' };
const lot = { id: 'a', medId: 'm1', qty: 100, lotNo: 'La', exp: Date.now() + 400 * 86400000 };
const round = (daysAgo: number, qty: number, receivedQty?: number): Record<string, unknown> => ({ printedAt: Date.now() - daysAgo * 86400000, printedBy: 'x', lines: { m1: { qty, curBalanceAtPrint: 50, ...(receivedQty != null ? { receivedQty } : {}) } } });

async function open(r: Record<string, unknown>) {
  seedDoc('whRequestRounds/tab', r);
  renderWithApp(<><ReceiveScreen /><ReceiveConfirmSheet /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); fireCollection('lots', [lot]); fireCollection('pendingReceives', []);
}

describe('Receive — requisition vs receipt', () => {
  it('shows asked / received / still owed on the drug row', async () => {
    await open(round(3, 400, 150));
    const s = (await screen.findAllByTestId('wh-request-status'))[0]!;
    expect(s).toHaveTextContent('ขอ 400');
    expect(s).toHaveTextContent('รับแล้ว 150');
    expect(s).toHaveTextContent('ค้างส่ง 250');
  });

  it('lists a delivery still owed after 9+ days in the "ค้างส่งเกินกำหนด" panel — not one that is on time or fully received', async () => {
    await open(round(12, 400, 150));
    const panel = await screen.findByTestId('overdue-deliveries');
    expect(within(panel).getByText(/Amoxicillin/)).toBeInTheDocument();
    expect(panel).toHaveTextContent('เกินกำหนด');
  });
  it('no overdue panel when the request is recent', async () => {
    await open(round(3, 400, 150));
    await screen.findAllByTestId('wh-request-status');
    expect(screen.queryByTestId('overdue-deliveries')).not.toBeInTheDocument();
  });
  it('no overdue panel when it was received in full', async () => {
    await open(round(12, 400, 400));
    await screen.findAllByTestId('wh-request-status');
    expect(screen.queryByTestId('overdue-deliveries')).not.toBeInTheDocument();
  });

  it('while typing the received qty: exact → ✓, short → ค้างส่งเหลือ, over → ตรวจใบส่งของ', async () => {
    const user = userEvent.setup();
    await open(round(3, 400, 150)); // 250 still owed
    await screen.findAllByTestId('wh-request-status'); // the round has loaded
    await user.click((await screen.findAllByText(/Amoxicillin/))[0]!);
    const hint = await screen.findByTestId('recv-request-hint');
    const qty = await screen.findByRole('textbox', { name: 'จำนวน (เม็ด)' });
    await user.clear(qty); await user.type(qty, '250');
    await waitFor(() => expect(hint).toHaveTextContent('ตรงกับที่ค้างส่ง'));
    await user.clear(qty); await user.type(qty, '100');
    await waitFor(() => expect(hint).toHaveTextContent('น้อยกว่าที่ค้างส่ง 150'));
    await user.clear(qty); await user.type(qty, '300');
    await waitFor(() => expect(hint).toHaveTextContent('มากกว่าที่ค้างส่ง 50'));
  });

  it('shows the MEASURED delivery lead time, and the overdue window follows it (a slow warehouse is not "overdue" at 9 days)', async () => {
    // history says this warehouse really takes ~10–12 days → window 12 + 2 = 14 days; a request printed 11 days ago is still just awaited
    const r = { ...round(11, 400, 0), leadHistory: [10, 11, 12, 10, 11] };
    await open(r);
    const line = await screen.findByTestId('lead-time-line');
    expect(line).toHaveTextContent('เฉลี่ย 10.8');
    expect(line).toHaveTextContent('ช้าสุด 12');
    expect(line).toHaveTextContent('14 วัน');
    expect(screen.queryByTestId('overdue-deliveries')).not.toBeInTheDocument();
  });
});

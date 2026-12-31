// Requisition ↔ receipt on the Receive screen: per-drug "ขอ / รับแล้ว / ค้างส่ง", an overdue-delivery panel, and a hint while typing the
// received quantity (exact / short / over against what is still owed).
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReceiveScreen from './ReceiveScreen';
import ReceiveConfirmSheet from '../components/ReceiveConfirmSheet';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection, seedDoc, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0, reqCategory: 'tab' };
const lot = { id: 'a', medId: 'm1', qty: 100, lotNo: 'La', exp: Date.now() + 400 * 86400000 };
const round = (daysAgo: number, qty: number, receivedQty?: number): Record<string, unknown> => ({ printedAt: Date.now() - daysAgo * 86400000, printedBy: 'x', lines: { m1: { qty, curBalanceAtPrint: 50, ...(receivedQty != null ? { receivedQty } : {}) } } });

async function open(r: Record<string, unknown>) {
  seedDoc('whRequestRounds/tab', r);
  renderWithApp(<><ReceiveScreen /><ReceiveConfirmSheet /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); fireCollection('lots', [lot]); fireCollection('pendingReceives', []);
  fireEvent.click(await screen.findByTestId('recv-tab-order'));
}

describe('Receive — requisition vs receipt', () => {
  it('shows asked / received / still owed on the drug row', async () => {
    await open(round(3, 400, 150));
    const s = (await screen.findAllByTestId('wh-request-status'))[0]!;
    expect(s).toHaveTextContent('ขอ 400');
    expect(s).toHaveTextContent('รับแล้ว 150');
    expect(s).toHaveTextContent('ค้างส่ง 250');
  });

  it('ค้างส่งจากคลัง: a delivery still owed after 9+ days is counted as overdue and listed with what is missing', async () => {
    const user = userEvent.setup();
    await open(round(12, 400, 150));
    const panel = await screen.findByTestId('requisition-tracker');
    expect(panel).toHaveTextContent('ค้างส่งจากคลัง 1 ตัวได้ครบ 0/1เกินกำหนด 1');
    await user.click(within(panel).getByRole('button', { name: /ค้างส่งจากคลัง/ }));
    expect(panel).toHaveTextContent('ขอ 400 · ได้ 150 · ค้าง 250 เม็ด · คงเหลือ 100');
    expect(within(panel).queryByLabelText(/จำนวน/)).toBeNull(); // reading only: goods are booked from the slip file
  });
  it('ค้างส่งจากคลัง: with paper only, books what arrived in one go — short amounts are said, "ครบ" fills what is owed', async () => {
    const user = userEvent.setup();
    await open(round(3, 400, 150));
    const panel = await screen.findByTestId('requisition-tracker');
    await user.click(within(panel).getByRole('button', { name: /ค้างส่งจากคลัง/ }));
    await user.click(within(panel).getByTestId('rq-typing'));
    const qty = within(panel).getByLabelText('จำนวน (เม็ด) Amoxicillin 500mg') as HTMLInputElement;
    await user.type(qty, '200');
    expect(panel).toHaveTextContent('ได้ไม่ครบ ขาดอีก 50 เม็ด');
    await user.click(within(panel).getByRole('button', { name: 'ได้ครบ Amoxicillin 500mg' }));
    expect(qty.value).toBe('250');
    await user.click(within(panel).getByRole('button', { name: 'เพิ่มลงใบรับ' }));
    // straight to the receipt: nothing is booked until its button is pressed
    await waitFor(() => expect(screen.getByTestId('recv-cart')).toHaveTextContent('250 เม็ด'));
    expect(screen.getByRole('button', { name: /^รับเข้า/ })).toBeInTheDocument(); // nothing is booked until this is pressed
  });
  it('no overdue panel when the request is recent', async () => {
    await open(round(3, 400, 150));
    await screen.findAllByTestId('wh-request-status');
    expect(screen.getByTestId('requisition-tracker')).not.toHaveTextContent('เกินกำหนด');
  });
  it('says so once everything has arrived, and still lists it', async () => {
    await open(round(12, 400, 400));
    await screen.findAllByTestId('wh-request-status');
    const panel = screen.getByTestId('requisition-tracker'); expect(panel).toHaveTextContent('ได้ครบตามใบขอเบิกแล้วได้ครบ 1/1');
    fireEvent.click(within(panel).getByRole('button', { name: /ได้ครบตามใบขอเบิกแล้ว/ })); fireEvent.click(within(panel).getByRole('button', { name: /1ครบแล้ว/ }));
    expect(within(panel).getByRole('button', { name: 'รายการรับของ Amoxicillin 500mg' })).toHaveTextContent('ครบ');
  });

  it('while typing the received qty: exact → ✓, short → ค้างส่งเหลือ, over → ตรวจใบส่งของ', async () => {
    const user = userEvent.setup();
    await open(round(3, 400, 150)); // 250 still owed
    await screen.findAllByTestId('wh-request-status'); // the round has loaded
    await user.click((await screen.findAllByText(/Amoxicillin/))[0]!);
    const sheet = (await screen.findByTestId('recv-request-hint')).parentElement!, hint = { get el() { return sheet.querySelector('.rs-hint'); } };
    const qty = await screen.findByRole('textbox', { name: 'จำนวน (เม็ด)' });
    await user.clear(qty); await user.type(qty, '250');
    await waitFor(() => expect(hint.el).toHaveTextContent('ตรงกับที่ค้างส่ง'));
    await user.clear(qty); await user.type(qty, '100');
    await waitFor(() => expect(hint.el).toHaveTextContent('น้อยกว่าที่ค้างส่ง 150'));
    await user.clear(qty); await user.type(qty, '300');
    await waitFor(() => expect(hint.el).toHaveTextContent('มากกว่าที่ค้างส่ง 50'));
  });

  it('shows the MEASURED delivery lead time, and the overdue window follows it (a slow warehouse is not "overdue" at 9 days)', async () => {
    // history says this warehouse really takes ~10–12 days → window 12 + 2 = 14 days; a request printed 11 days ago is still just awaited
    const r = { ...round(11, 400, 0), leadHistory: [10, 11, 12, 10, 11] };
    await open(r);
    const line = await screen.findByTestId('lead-time-line');
    expect(line).toHaveTextContent('เฉลี่ย 10.8');
    expect(line).toHaveTextContent('ช้าสุด 12');
    expect(line).toHaveTextContent('14 วัน');
    expect(screen.getByTestId('requisition-tracker')).not.toHaveTextContent('เกินกำหนด');
  });

  it('a drug opens into the deliveries it is made of; a number that does not match them is put right in one press, the stock untouched', async () => {
    const at = Date.now() - 86400000, row = (id: string, qty: number, ts: number, no: string) => ({ id, type: 'receive_from_central', medId: 'm1', name: MED.name, unit: 'เม็ด', qty, ts, to: 'substock', from: 'คลังยาใหญ่', by: 'ทดสอบ ภก.', note: 'ใบเบิก ' + no + ' · lot L' + id + ' exp 1 ม.ค. 71' });
    const rows = [row('old', 90, Date.now() - 9 * 86400000, '7000001'), row('r1', 100, at, '7000002'), row('r2', 150, at + 60000, '7000003')];
    seedCollection('txs', rows);
    await open(round(3, 400, 100)); fireCollection('txs', rows as never); // 100 noted, 250 really came: the note of the second one was lost
    const panel = await screen.findByTestId('requisition-tracker');
    fireEvent.click(within(panel).getByRole('button', { name: /ค้างส่งจากคลัง/ }));
    expect(await within(panel).findByTestId('rq-off')).toHaveTextContent('(1)');
    fireEvent.click(within(panel).getByRole('button', { name: 'รายการรับของ ' + MED.name }));
    const lines = await within(panel).findByTestId('delivery-lines');
    await waitFor(() => expect(lines).toHaveTextContent('ใบเบิก 7000003')); expect(lines).toHaveTextContent('ใบเบิก 7000002'); expect(lines).not.toHaveTextContent('7000001'); // before the sheet
    expect(within(lines).getAllByRole('button', { name: 'แก้ไขรับเข้า ' + MED.name })).toHaveLength(2);
    expect(lines).toHaveTextContent('จำไว้ว่าได้ 100 แต่รายการรับรวมได้ 250');
    fireEvent.click(within(lines).getByRole('button', { name: 'ใช้ 250 ตามรายการรับ' }));
    await waitFor(() => expect(getAllTransactionLogs().flatMap((l) => l.writes)).toEqual([expect.objectContaining({ path: 'whRequestRounds/tab', data: { 'lines.m1.receivedQty': 250 } })])); // the requisition only, no lot and no drug
    fireEvent.click(within(lines).getAllByRole('button', { name: 'แก้ไขรับเข้า ' + MED.name })[0]!);
    expect(await screen.findByRole('dialog', { name: 'แก้ไขรายการรับเข้า' })).toBeInTheDocument();
  });
  it('the requisition card says how much came and opens the list on its category', async () => {
    await open(round(3, 400, 150));
    const got = await screen.findByTestId('req-got-tab'); expect(got).toHaveTextContent('ครบ 0/1 ตัว');
    fireEvent.click(within(got).getByRole('button', { name: /ดูยาที่ยังไม่ครบ/ }));
    const panel = screen.getByTestId('requisition-tracker'); await waitFor(() => expect(panel).toHaveTextContent('ขอ 400 · ได้ 150 · ค้าง 250'));
    fireEvent.click(within(panel).getByRole('button', { name: /ยังไม่มา/ })); expect(panel).not.toHaveTextContent('ขอ 400');
    fireEvent.click(within(panel).getByRole('button', { name: /1ได้บางส่วน/ })); expect(panel).toHaveTextContent('ขอ 400');
  });
});

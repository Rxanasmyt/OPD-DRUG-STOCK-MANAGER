// Owner's request (27 Dec 2026): "มีวันที่พิมพ์ใบเบิก และให้เลือกว่าเป็นของประจำเดือนไหน รอบที่เท่าไร". A sheet keeps its month and round, the day it was printed and the day
// it was handed to the warehouse as three separate facts; the last two can be put right later, and a sheet that never left the ward can be called off.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReceiveScreen from '../screens/ReceiveScreen';
import ConfirmDialog from './ConfirmDialog';
import Toast from './Toast';
import * as printModule from '../utils/print';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, keepTransactionWrites, loseNextTransactionAnswer } from '../test-utils/firebaseTestDouble';

vi.mock('../utils/print', async (orig) => ({ ...(await orig<typeof import('../utils/print')>()), printPickListSheet: vi.fn(() => true), printDeliveryChase: vi.fn(() => true) }));
const sheet = vi.mocked(printModule.printPickListSheet), chase = vi.mocked(printModule.printDeliveryChase);
const at = (iso: string, t = '09:15') => Date.parse(iso + 'T' + t + ':00+07:00');
const med = (id: string, name: string, cat = 'liquid') => ({ id, code: id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floorMin: 50, floor: 80, bin: 'F' + id, binSub: 'S' + id, noSubstock: false, reqCategory: cat, packSize: 100, used30: 0, usedPrev30: 0, volatility: 'low' });
const MEDS = [med('qa', 'Aaazole 10 mg'), med('qb', 'Bbbpril 5 mg'), med('qt', 'Tttcillin 5 mg', 'tab')];
const DEC2 = { printedAt: at('2026-12-15', '18:29'), printedBy: 'ก', lines: { qa: { qty: 500, curBalanceAtPrint: 0, receivedQty: 300 }, qb: { qty: 400, curBalanceAtPrint: 0 } } };
type W = { path: string; kind: string; data: Record<string, unknown> };
const writes = () => getAllTransactionLogs().flatMap((l) => l.writes) as unknown as W[];
const on = (path: string) => writes().filter((w) => w.path === path).pop()?.data;
const roundWrite = () => on('whRequestRounds/liquid') as { sheetId: string; period: string; printedAt: number; lines: Record<string, { qty: number; receivedQty?: number }>; [k: string]: unknown };
async function open(day: string, rounds: Record<string, Record<string, unknown>> = { liquid: DEC2 }) {
  vi.setSystemTime(at(day)); keepTransactionWrites();
  for (const [c, r] of Object.entries(rounds)) seedDoc('whRequestRounds/' + c, r);
  seedCollection('lots', []); MEDS.forEach((m) => seedDoc('meds/' + m.id, m));
  renderWithApp(<><ReceiveScreen /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role: 'tech', name: 'ทดสอบ จพ.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS); fireCollection('lots', []); fireCollection('pendingReceives', []);
  fireEvent.click(await screen.findByTestId('recv-tab-order'));
  document.querySelectorAll('details').forEach((d) => { if (d.dataset.testid === 'print-block') d.open = true; });
  await screen.findByTestId('req-liquid');
}
const card = (c = 'liquid') => screen.getByTestId('req-' + c);

describe('a requisition says which round it is for, when it was printed and when it was handed over', () => {
  beforeEach(() => { localStorage.clear(); sheet.mockClear(); chase.mockClear(); vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('issues for the round of the calendar, writes it on the paper, and waits for the day it is handed over', async () => {
    await open('2027-01-04');
    await waitFor(() => expect(card()).toHaveTextContent('ใบก่อนธ.ค. 69 · รอบที่ 2 · ยังไม่บันทึกวันส่ง'));
    expect(card()).toHaveTextContent('ยังไม่พิมพ์'); expect(card()).toHaveTextContent('รอบม.ค. 70 · รอบที่ 1');
    fireEvent.click(screen.getByTestId('req-issue-liquid'));
    const pick = await screen.findByTestId('round-pick');
    expect(within(pick).getByRole('button', { name: 'ม.ค. 70 · รอบ 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(pick).toHaveTextContent('ตรงกับรอบตามปฏิทินวันนี้'); expect(screen.getByTestId('issue-sheet')).toHaveTextContent('วันที่พิมพ์04 ม.ค. 70 09:15');
    fireEvent.click(screen.getByTestId('issue-go'));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(sheet.mock.calls[0]![2]).toMatch(/^พิมพ์วันที่ 04 ม\.ค\. 70 — นับยืนยันยอดแล้ว 0\/2/); expect(sheet.mock.calls[0]![7]).toMatchObject({ series: 'ประจำเดือนมกราคม 2570 รอบที่ 1' });
    expect(roundWrite()).toMatchObject({ period: '2027-01-1', printedAt: at('2027-01-04') }); expect(roundWrite()).not.toHaveProperty('sentOn');
    expect(on('whRequests/' + roundWrite().sheetId)).toMatchObject({ period: '2027-01-1', before: JSON.stringify(DEC2) });
    expect(on('whRequests/liquid-' + DEC2.printedAt)).toMatchObject({ period: '2026-12-2', asked: 2, full: 0, part: 1 });
  });

  it('a December sheet printed late stays a December sheet, and January is still to be done', async () => {
    await open('2027-01-04', { liquid: { ...DEC2, printedAt: at('2026-12-01') } });
    fireEvent.click(screen.getByTestId('req-issue-liquid'));
    fireEvent.click(await screen.findByRole('button', { name: 'ธ.ค. 69 · รอบ 2' }));
    expect(screen.getByTestId('round-pick')).toHaveTextContent('ใบนี้บันทึกเป็นรอบที่ผ่านมา');
    fireEvent.click(screen.getByTestId('issue-go'));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(roundWrite().period).toBe('2026-12-2'); expect(sheet.mock.calls[0]![2]).toMatch(/^พิมพ์วันที่ 04/); expect(sheet.mock.calls[0]![7]).toMatchObject({ series: 'ประจำเดือนธันวาคม 2569 รอบที่ 2' });
    await waitFor(() => expect(card()).toHaveTextContent('ยังไม่พิมพ์')); expect(card()).toHaveTextContent('ใบก่อนธ.ค. 69 · รอบที่ 2');
  });

  it('no sheet of an earlier round can take the place of a later one', async () => {
    await open('2027-01-04', { liquid: { ...DEC2, printedAt: at('2027-01-04', '08:00'), period: '2027-01-1' } });
    await waitFor(() => expect(card()).toHaveTextContent('พิมพ์แล้ว ยังไม่ส่ง'));
    fireEvent.click(within(card()).getByRole('button', { name: 'แก้รอบ ใบน้ำ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ออกใบใหม่แทน' }));
    const pick = await screen.findByTestId('round-pick');
    expect(within(pick).queryByText(/ธ\.ค\. 69/)).toBeNull(); expect(within(pick).getByRole('button', { name: 'ม.ค. 70 · รอบ 2' })).toBeInTheDocument();
    expect(screen.getByTestId('issue-sheet')).toHaveTextContent('ม.ค. 70 รอบที่ 1 ออกใบน้ำไปแล้วเมื่อ');
  });

  it('one press records the sending day of every sheet that lies ready, and "late" is counted from it', async () => {
    const jan = { ...DEC2, printedAt: at('2027-01-04', '08:00'), period: '2027-01-1', sheetId: 's1' };
    seedDoc('whRequests/s1', { category: 'liquid', printedAt: jan.printedAt, printedBy: 'ก', sheet: '{}', period: '2027-01-1' });
    await open('2027-01-06', { liquid: jan, tab: { ...jan, sheetId: undefined, lines: { qt: { qty: 10, curBalanceAtPrint: 0 } } } });
    expect(await screen.findByTestId('requisition-round')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'ส่งคลังแล้ววันนี้ ทั้ง 2 ใบ' }));
    await waitFor(() => expect(on('whRequestRounds/tab')).toEqual({ sentOn: '2027-01-06', sentBy: 'ทดสอบ จพ.' }));
    expect(on('whRequestRounds/liquid')).toEqual({ sentOn: '2027-01-06', sentBy: 'ทดสอบ จพ.' }); expect(on('whRequests/s1')).toEqual({ sentOn: '2027-01-06', sentBy: 'ทดสอบ จพ.' });
    await waitFor(() => expect(card('tab')).toHaveTextContent('ส่งคลังแล้ว'));
    expect(card('tab')).toHaveTextContent('ส่งคลัง06 ม.ค. 70');
  });

  it('nobody knows when it was sent: the goods stay owed, but are not called late', async () => {
    await open('2026-12-27', { liquid: DEC2 }); // printed 15 Dec: overdue by the print date
    const box = await screen.findByTestId('requisition-tracker');
    expect(box).toHaveTextContent('ค้างส่งจากคลัง 2 ตัวได้ครบ 0/2เกินกำหนด 2');
    fireEvent.click(within(box).getByRole('button', { name: /ค้างส่งจากคลัง/ })); expect(screen.getByTestId('rq-byprint')).toHaveTextContent('น้ำ: ยังไม่บันทึกวันส่งคลัง ตอนนี้นับกำหนดจากวันพิมพ์');
    fireEvent.click(within(card()).getByRole('button', { name: 'แก้วันส่งคลัง ใบน้ำ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ไม่ทราบวันส่ง' })); fireEvent.click(screen.getByTestId('req-edit-save'));
    await waitFor(() => expect(roundWrite()).toEqual({ sentOn: 'unknown', sentBy: 'ทดสอบ จพ.' }));
    await waitFor(() => expect(box).not.toHaveTextContent('เกินกำหนด 2')); expect(box).toHaveTextContent('ค้างส่งจากคลัง 2 ตัว');
    expect(screen.getByTestId('rq-noday')).toHaveTextContent('น้ำ: ไม่ทราบวันส่งใบ จึงไม่นับว่าเกินกำหนด'); expect(card()).toHaveTextContent('พิมพ์แล้ว ไม่ทราบวันส่ง');
    fireEvent.click(within(box).getByRole('button', { name: /พิมพ์ใบตามของ/ })); expect(chase.mock.calls[0]![0][0]).toMatchObject({ date: 'ไม่ทราบ' });
    // the day turns up in somebody's notebook after all
    fireEvent.click(within(card()).getByRole('button', { name: 'แก้วันส่งคลัง ใบน้ำ' }));
    fireEvent.change(await screen.findByLabelText('หรือเลือกวันที่'), { target: { value: '2026-12-21' } }); fireEvent.click(screen.getByTestId('req-edit-save'));
    await waitFor(() => expect(roundWrite()).toEqual({ sentOn: '2026-12-21', sentBy: 'ทดสอบ จพ.', editedAt: Date.now(), editedBy: 'ทดสอบ จพ.' }));
  });

  it('a sheet that never left the ward is called off: the one before owes again, less what has come since', async () => {
    const old = { ...DEC2, period: '2026-12-2', sentOn: '2026-12-15', sheetId: 'old' };
    const jan = { printedAt: at('2027-01-04', '08:00'), printedBy: 'ข', period: '2027-01-1', sheetId: 's1', lines: { qa: { qty: 900, curBalanceAtPrint: 0, receivedQty: 50 }, qb: { qty: 1000, curBalanceAtPrint: 0 } }, firstReceivedAt: at('2027-01-05') };
    seedDoc('whRequests/s1', { category: 'liquid', printedAt: jan.printedAt, printedBy: 'ข', sheet: '{}', period: '2027-01-1', before: JSON.stringify(old) });
    seedDoc('whRequests/old', { category: 'liquid', printedAt: old.printedAt, printedBy: 'ก', sheet: '{}', closedAt: jan.printedAt, closedBy: 'ข', asked: 2, full: 0, part: 1, period: '2026-12-2', sentOn: '2026-12-16', sentBy: 'ก' });
    await open('2027-01-06', { liquid: jan });
    fireEvent.click(await within(card()).findByRole('button', { name: 'แก้รอบ ใบน้ำ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ยกเลิกใบนี้' }));
    expect(screen.getByTestId('req-void')).toHaveTextContent('รับของตามใบนี้แล้ว 1 ตัว'); expect(writes()).toHaveLength(0);
    loseNextTransactionAnswer(); // the answer gets lost on the way back: still one cancellation, and it says so
    fireEvent.click(screen.getByTestId('req-void-go'));
    await screen.findByText('ยกเลิกใบแล้ว — กลับไปใช้ใบ ธ.ค. 69 · รอบที่ 2');
    expect(roundWrite()).toMatchObject({ printedAt: old.printedAt, sheetId: 'old', period: '2026-12-2', sentOn: '2026-12-16', lines: { qa: { qty: 500, receivedQty: 350 }, qb: { qty: 400 } } }); // the day corrected while it was closed is kept
    expect(on('whRequests/s1')).toEqual({ voidedAt: Date.now(), voidedBy: 'ทดสอบ จพ.' });
    expect(Object.keys(on('whRequests/old')!).sort()).toEqual(['asked', 'closedAt', 'closedBy', 'full', 'part']); // opened again
  });

  it('with nothing before it, a called-off sheet owes nothing and its round is open again', async () => {
    await open('2026-12-27', { liquid: DEC2 });
    fireEvent.click(await within(card()).findByRole('button', { name: 'แก้รอบ ใบน้ำ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ยกเลิกใบนี้' })); fireEvent.click(screen.getByTestId('req-void-go'));
    await waitFor(() => expect(roundWrite()).toMatchObject({ lines: {}, voidedAt: Date.now(), period: '2026-12-2' }));
    await waitFor(() => expect(card()).toHaveTextContent('ยังไม่พิมพ์')); expect(screen.queryByTestId('requisition-tracker')).toBeNull();
    fireEvent.click(screen.getByTestId('req-issue-liquid')); fireEvent.click(await screen.findByTestId('issue-go')); // and a new one can be issued straight away
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(roundWrite()).toMatchObject({ period: '2026-12-2', lines: { qa: { qty: 1000 } } }); expect(on('whRequests/' + roundWrite().sheetId)).not.toHaveProperty('before');
  });

  it('past sheets are listed by month and round, and an old one can still be corrected', async () => {
    const row = (id: string, o: object) => ({ id, category: 'liquid', printedAt: at('2026-12-01'), printedBy: 'ก', sheet: '{}', ...o });
    seedCollection('whRequests', [row('a', { period: '2026-12-1', closedAt: 1, closedBy: 'ก', asked: 10, full: 7, part: 1, sentOn: '2026-12-02' }), row('b', { category: 'tab', printedAt: at('2026-11-16'), voidedAt: at('2026-11-17'), voidedBy: 'ข' })] as never);
    seedDoc('whRequests/a', row('a', { period: '2026-12-1', closedAt: 1, sentOn: '2026-12-02' }));
    await open('2026-12-27');
    const past = screen.getByTestId('req-past') as HTMLDetailsElement; past.open = true; fireEvent(past, new Event('toggle'));
    const dec = await within(past).findByRole('region', { name: 'ธ.ค. 69 · รอบที่ 1' });
    expect(dec).toHaveTextContent('น้ำ พิมพ์ 01 ธ.ค. 69'); expect(dec).toHaveTextContent('ส่งคลัง 02 ธ.ค. 69 · ขอ 10 ได้ครบ 7 ได้บางส่วน 1 ไม่ได้ 2');
    const nov = within(past).getByRole('region', { name: 'พ.ย. 69 · รอบที่ 2' }); expect(nov).toHaveTextContent('ยกเลิกแล้ว 17 พ.ย. 69 โดย ข'); expect(within(nov).queryByRole('button')).toBeNull();
    fireEvent.click(within(dec).getByRole('button', { name: /แก้ใบน้ำ/ }));
    const box = await screen.findByTestId('req-edit'); expect(within(box).queryByRole('button', { name: 'ยกเลิกใบนี้' })).toBeNull(); // it was replaced: there is nothing left to call off
    fireEvent.change(within(box).getByLabelText('รอบอื่น'), { target: { value: '2026-11-2' } }); fireEvent.click(screen.getByTestId('req-edit-save'));
    await waitFor(() => expect(on('whRequests/a')).toMatchObject({ period: '2026-11-2', editedBy: 'ทดสอบ จพ.' }));
    expect(writes().some((w) => w.path.startsWith('whRequestRounds/'))).toBe(false); // the current sheet is another one
  });
});

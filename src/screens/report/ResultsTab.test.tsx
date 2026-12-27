// รายงาน "🏆 ผลการใช้แอป": the seven steps of a period on one page, from the history the app keeps anyway.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { getDocs } from 'firebase/firestore';
import App from '../../App';
import { renderWithApp } from '../../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, seedDoc, hasListener } from '../../test-utils/firebaseTestDouble';
import { clearResultsCache } from './ResultsTab';

const NOW = Date.parse('2026-12-15T10:00:00+07:00'), DAY = 86400000;
const MEDS = [{ id: 'a', code: 'A', name: 'Testazole 400 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, category: 'pain', had: false, active: true, parSub: 500, parFloor: 100, floor: 60, bin: 'A1', binSub: 'S1' }];
const base = { medId: 'a', name: 'Testazole', unit: 'เม็ด', by: 'ภก. สมมติ หนึ่ง' };
const cut = (id: string, day: string, qty: number, got = qty) => ({ ...base, id, type: 'reconcile_hosxp', qty: -got, reportedQty: qty, ts: Date.parse(day + 'T08:00:00+07:00') + DAY, coveredFrom: day, coveredTo: day });
const ROWS = [cut('1', '2026-12-08', 30), cut('2', '2026-12-09', 30, 10), cut('3', '2026-11-30', 5), { ...base, id: '4', type: 'transfer_to_floor', qty: 100, ts: NOW - DAY }, { ...base, id: '5', type: 'receive_from_central', qty: 1000, ts: NOW - DAY }, { ...base, id: '6', type: 'return', qty: 7, ts: NOW - DAY }];

async function open() {
  renderWithApp(<App />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS); fireCollection('lots', []); fireCollection('txs', []);
  fireEvent.click(await screen.findByRole('button', { name: /เพิ่มเติม/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^รายงาน/ }));
  fireEvent.click(await screen.findByRole('button', { name: '🏆 ผลการใช้แอป' }));
}
const step = (i: number) => within(screen.getByTestId('results-steps')).getAllByRole('button')[i]!;

describe('ผลการใช้แอป', () => {
  beforeEach(() => { clearResultsCache(); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows the fiscal year by step, compares a month with the month before, and names nobody', async () => {
    seedCollection('txs', ROWS);
    seedDoc('whRequestRounds/tab', { printedAt: NOW - 5 * DAY, printedBy: 'ภก. สมมติ สอง', lines: { a: { qty: 100, receivedQty: 100, curBalanceAtPrint: 0 }, b: { qty: 50, curBalanceAtPrint: 0 } } });
    await open();
    await waitFor(() => expect(screen.getByTestId('results-steps')).toBeInTheDocument());
    expect(screen.getByTestId('results-title')).toHaveTextContent('ปีงบประมาณ 2570');
    expect(step(0)).toHaveTextContent('66.7% ของ 3 รายการ'); expect(step(1)).toHaveTextContent('1ครั้ง'); await waitFor(() => expect(step(3)).toHaveTextContent('ขอ 2 รายการ ได้ครบ 50%'));
    expect(step(4)).toHaveTextContent('2,000บาท'); expect(step(5)).toHaveTextContent('14บาท');
    fireEvent.click(screen.getByTestId('dash-kind-month'));
    await waitFor(() => expect(screen.getByTestId('results-title')).toHaveTextContent('ธันวาคม 2569'));
    await waitFor(() => expect(step(0)).toHaveTextContent('50% ของ 2 รายการ'));
    expect(screen.getByTestId('results-next')).toHaveTextContent('ยังไม่มีไฟล์ HOSxP');
    expect(screen.getByTestId('results-tab').textContent).not.toMatch(/สมมติ/);
    expect(screen.getByTestId('results-steps')).not.toHaveTextContent('ช่วงก่อน'); // the app was started on the last day of November
  });

  it('puts the month before beside each figure, up to the same day', async () => {
    seedCollection('txs', [...ROWS, cut('7', '2026-11-02', 5), cut('8', '2026-11-25', 5), { ...base, id: '9', type: 'return', qty: 3, ts: NOW - 35 * DAY }, { ...base, id: '10', type: 'return', qty: 90, ts: NOW - 20 * DAY }]);
    await open();
    await screen.findByTestId('results-steps');
    fireEvent.click(screen.getByTestId('dash-kind-month'));
    await waitFor(() => expect(screen.getByTestId('results-title')).toHaveTextContent('ธันวาคม 2569'));
    await waitFor(() => expect(step(5)).toHaveTextContent('ช่วงก่อน 6 บาท')); // 10 Nov, not 25 Nov: December has only reached the 15th
  });

  it('says how well the Max set at the time did, beside the month before and beside the Max of today', async () => {
    seedCollection('txs', [...ROWS, cut('7', '2026-11-02', 5), cut('8', '2026-12-04', 30), cut('9', '2026-12-03', 30)]);
    seedDoc('meta/parHistory', { since: '2026-12-14', max: '{}', weeks: JSON.stringify([{ w: '2026-11-09', shelf: [5, 10], sub: [1, 4], value: [1, 2] }, { w: '2026-12-07', shelf: [9, 10], sub: [3, 4], value: [1, 2] }]) });
    await open();
    await screen.findByTestId('results-steps');
    fireEvent.click(screen.getByTestId('dash-kind-month'));
    await waitFor(() => expect(screen.getByTestId('results-title')).toHaveTextContent('ธันวาคม 2569'));
    await waitFor(() => expect(step(6)).toHaveTextContent('90%Max ชั้นวางพอใช้'));
    expect(step(6)).toHaveTextContent('ช่วงก่อน 50%'); expect(step(6)).toHaveTextContent('Max ที่ตั้งไว้ในแต่ละสัปดาห์'); expect(step(6)).toHaveTextContent('ถ้าใช้ Max วันนี้กับช่วงเดียวกัน'); expect(step(6)).toHaveTextContent('Max substock พอใช้ 75%');
    expect(within(screen.getByTestId('results-max')).getByRole('img')).toHaveAccessibleName(/1–7 90/);
    // its report has the weeks one by one
    fireEvent.click(step(6));
    const card = within(await screen.findByTestId('par-history'));
    expect(card.getAllByRole('img')[0]).toHaveAccessibleName('Max ชั้นวางพอใช้ เป็นเปอร์เซ็นต์ รายสัปดาห์: 9/11 50, 7/12 90');
    expect(card.getAllByRole('row')[1]).toHaveTextContent('90%75%12');
    expect(card.getByText(/คำนวณย้อนหลังจากบันทึกการปรับ/)).toBeInTheDocument();
  });

  it('shows which cabinet the app hears nothing from, and leads to counting it', async () => {
    seedCollection('txs', ROWS.filter((r) => r.type !== 'transfer_to_floor'));
    await open();
    const card = within(await screen.findByTestId('results-cabinets'));
    expect(card.getAllByRole('row')[1]).toHaveTextContent(/^A1 ตัว0 ตัว \(0%\)1 จาก 3$/);
    fireEvent.click(card.getByRole('button', { name: /ไปนับทีละตู้/ }));
    expect(await screen.findByTestId('count-first-note')).toBeInTheDocument();
  });

  it('a step opens the report with its entries, and coming back keeps the period', async () => {
    seedCollection('txs', ROWS);
    await open();
    await screen.findByTestId('results-steps');
    fireEvent.click(screen.getByTestId('dash-kind-month'));
    await waitFor(() => expect(screen.getByTestId('results-title')).toHaveTextContent('ธันวาคม 2569'));
    await screen.findByTestId('results-steps');
    fireEvent.click(step(5));
    await waitFor(() => expect(screen.queryByTestId('results-tab')).toBeNull());
    expect(screen.getByTestId('report-now')).toHaveTextContent('แดชบอร์ดคืนยา');
    fireEvent.click(screen.getByRole('button', { name: '🏆 ผลการใช้แอป' }));
    expect(await screen.findByTestId('results-title')).toHaveTextContent('ธันวาคม 2569');
  });

  it('says so when the history cannot be read, and reads it again on request', async () => {
    seedCollection('txs', ROWS);
    const real = vi.mocked(getDocs).getMockImplementation()!; let down = true;
    vi.mocked(getDocs).mockImplementation((q) => (down ? Promise.reject(new Error('offline')) : real(q)));
    try {
      await open();
      expect(await screen.findByText('โหลดข้อมูลไม่สำเร็จ')).toBeInTheDocument();
      expect(screen.getByTestId('results-print')).toBeDisabled();
      down = false; fireEvent.click(screen.getByRole('button', { name: '↻ โหลดใหม่' }));
      expect(await screen.findByTestId('results-steps')).toBeInTheDocument();
    } finally { vi.mocked(getDocs).mockImplementation(real); }
  });
});

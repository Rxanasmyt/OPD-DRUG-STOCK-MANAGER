// รายงาน "📥 สมุดรับยาจากคลัง": every delivery entered, who took it in, and what of the dispensed goods never came in through the app.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { getDocs } from 'firebase/firestore';
import App from '../../App';
import { renderWithApp } from '../../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../../test-utils/firebaseTestDouble';
import { clearGoodsInCache } from './GoodsInTab';
import { editedReason } from '../../utils/receiptEdit';
import * as csv from '../../utils/csv';
import * as doc from '../../utils/printDoc';

const NOW = Date.parse('2026-12-15T10:00:00+07:00'), DAY = 86400000;
const MEDS = [{ id: 'a', code: 'A', name: 'Testazole 400 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, category: 'pain', had: false, active: true, parSub: 500, parFloor: 100, floor: 60, bin: 'A1', binSub: 'S1' },
  { id: 'b', code: 'B', name: 'Mockpril 5 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, category: 'pain', had: false, active: true, parSub: 100, parFloor: 20, floor: 6, bin: 'A2', binSub: 'S2' }];
const row = (id: string, medId: string, qty: number, ts: number, no: string, by: string, o = {}) => ({ id, type: 'receive_from_central', medId, name: medId, unit: 'เม็ด', qty, ts, to: 'substock', by, note: 'ใบเบิก ' + no + ' · lot L' + id + ' exp 1 ม.ค. 71 · 3 กล่อง', ...o });
const ROWS = [row('1', 'a', 300, NOW - 7 * DAY, '7001', 'ภก. สมมติ หนึ่ง'), row('2', 'b', 50, NOW - 7 * DAY, '7001', 'ภก. สมมติ หนึ่ง'), row('3', 'a', 100, NOW - 6 * DAY, '7002', 'จพ. สมมติ สอง'),
  { id: 'h', type: 'reconcile_hosxp', medId: 'b', name: 'b', unit: 'เม็ด', qty: -200, reportedQty: 200, ts: NOW - 5 * DAY, by: 'x', coveredFrom: '2026-12-09', coveredTo: '2026-12-09' }];

async function open(txs: unknown[] = []) {
  renderWithApp(<App />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS as never); fireCollection('lots', []); fireCollection('txs', txs as never);
  fireEvent.click(await screen.findByRole('button', { name: /เพิ่มเติม/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^รายงาน/ }));
  fireEvent.click(await screen.findByRole('button', { name: '📥 สมุดรับยาจากคลัง' }));
}
const list = () => screen.getAllByTestId('goods-receipt').map((r) => r.textContent);

describe('สมุดรับยาจากคลัง', () => {
  beforeEach(() => { clearGoodsInCache(); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); });

  it('lists the deliveries with slip number and receiver, opens the lines, finds by drug, number, lot and person', async () => {
    seedCollection('txs', ROWS); await open();
    await waitFor(() => expect(list()).toEqual([expect.stringMatching(/ใบเบิก 7002.*จพ\. สมมติ สอง.*1 รายการ200 บาท/), expect.stringMatching(/ใบเบิก 7001.*ภก\. สมมติ หนึ่ง.*2 รายการ650 บาท/)]));
    fireEvent.click(screen.getAllByTestId('goods-receipt')[1]!);
    expect(within(screen.getByTestId('goods-lines')).getByText('Mockpril 5 mg').closest('.gi-line')).toHaveTextContent('lot L2 · หมดอายุ 1 ม.ค. 7150 เม็ด50 บาท');
    const box = screen.getByLabelText('ค้นหาในสมุดรับยา'), type = (v: string) => fireEvent.change(box, { target: { value: v } });
    type('mockpril'); expect(list()).toHaveLength(1); type('7002'); expect(list()).toHaveLength(1); type('l3'); expect(list()).toEqual([expect.stringContaining('7002')]); type('หนึ่ง'); expect(list()).toEqual([expect.stringContaining('7001')]); type('ไม่มี'); expect(screen.queryAllByTestId('goods-receipt')).toHaveLength(0);
  });

  it('names the goods that must have come in without a receipt', async () => {
    seedCollection('txs', ROWS); await open();
    await waitFor(() => expect(screen.getByTestId('goods-gaps')).toHaveTextContent('Mockpril 5 mg')); // 200 dispensed, 50 received, 120 fit in both places
    expect(screen.getByTestId('goods-gaps')).toHaveTextContent('จ่าย 200 · ลงรับ 50'); expect(screen.getByTestId('goods-gaps')).toHaveTextContent('อย่างน้อย 30 เม็ด');
    expect(screen.getByTestId('goods-gaps')).not.toHaveTextContent('Testazole');
  });

  it('does not call a month in order when little came in and stock at hand may explain it', async () => {
    seedCollection('txs', [row('2', 'b', 20, NOW - 7 * DAY, '7001', 'ภก. สมมติ หนึ่ง'), { ...ROWS.find((r) => r.id === 'h')!, qty: -110, reportedQty: 110 }]); await open(); // 18%, and 120 fit in both places
    await waitFor(() => expect(screen.getByText('ช่วงสั้นไป ดูรายไตรมาส')).toBeInTheDocument());
    expect(screen.getByText('18%')).toBeInTheDocument(); expect(screen.queryByText('ไม่พบในช่วงนี้')).toBeNull(); expect(screen.queryByTestId('goods-gaps')).toBeNull();
  });

  it('shows what was received and cancelled since the history was read', async () => {
    seedCollection('txs', ROWS); await open([row('5', 'a', 10, NOW - 60000, '7003', 'ทดสอบ')]);
    await waitFor(() => expect(list()).toHaveLength(3));
    fireCollection('txs', [row('5', 'a', 10, NOW - 60000, '7003', 'ทดสอบ'), { id: '5x', type: 'count', medId: 'a', name: 'a', unit: 'เม็ด', qty: -10, ts: NOW, by: 'ทดสอบ', loc: 'substock', reason: '↩ ยกเลิกรายการคืน · ลงผิด', note: '#5 ' }] as never);
    await waitFor(() => expect(list()[0]).toContain('ยกเลิกทั้งใบแล้ว'));
  });

  it('"แก้ไข" stands on the own lines of the last 35 days only, for an admin on all of them; a corrected line says so', async () => {
    const by = 'ทดสอบ', at = NOW - 2 * DAY, rows = [row('1', 'a', 300, at, '7001', by), row('2', 'b', 50, at, '7001', 'ภก. สมมติ หนึ่ง'), row('4', 'b', 10, at, '7001', by),
      { id: '4x', type: 'count', medId: 'b', name: 'b', unit: 'เม็ด', qty: -10, ts: NOW - 5, by, loc: 'substock', reason: '↩ ยกเลิกรายการคืน · รับเข้า', note: '#4 · ยกเลิกรับเข้า' }, { ...row('4e', 'b', 7, NOW - 4, '7001', by), reason: editedReason(at), note: row('4', 'b', 7, at, '7001', by).note + ' · รับล่วงหน้า รอใบจริง · แก้จาก 10 เม็ด' }];
    seedCollection('txs', rows); seedCollection('advances', [{ id: '4e', medId: 'b', name: 'b', unit: 'เม็ด', qty: 7, settled: 0, open: true, slip: '7001', lotNo: '', txId: '4e', ts: at, by }]); await open();
    await waitFor(() => expect(list()).toHaveLength(1)); fireEvent.click(screen.getAllByTestId('goods-receipt')[0]!);
    const lines = [...screen.getByTestId('goods-lines').querySelectorAll('.gi-line')].map((l) => l.textContent!); expect(lines).toHaveLength(3);
    expect(lines.map((l) => l.includes('แก้ไข'))).toEqual(lines.map((l) => !l.includes('50 เม็ด'))); expect(lines.find((l) => l.includes('7 เม็ด'))).toContain('แก้จาก 10 เม็ด');
    fireEvent.click(screen.getByRole('button', { name: 'แก้ไขรับเข้า Testazole 400 mg' })); expect(await screen.findByRole('dialog', { name: 'แก้ไขรายการรับเข้า' })).toBeInTheDocument();
  });

  it('exports and prints every line, the cancelled ones only in the file', async () => {
    const file = vi.spyOn(csv, 'downloadCsv').mockResolvedValue('downloaded' as never), paper = vi.spyOn(doc, 'printDoc').mockReturnValue(true);
    seedCollection('txs', [...ROWS, { id: '3x', type: 'count', medId: 'a', name: 'a', unit: 'เม็ด', qty: -100, ts: NOW - 6 * DAY + 1000, by: 'x', loc: 'substock', reason: '↩ ยกเลิกรายการคืน · ลงผิด', note: '#3 ' }]); await open();
    await waitFor(() => expect(list()).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
    await waitFor(() => expect(file).toHaveBeenCalled());
    expect(file.mock.calls[0]![0].slice(1).map((r) => [r[2], r[3], r[4], r[6], r[10], r[11]])).toEqual([['7001', 'Testazole 400 mg', 300, 'L1', 'ภก. สมมติ หนึ่ง', ''], ['7001', 'Mockpril 5 mg', 50, 'L2', 'ภก. สมมติ หนึ่ง', ''], ['7002', 'Testazole 400 mg', 100, 'L3', 'จพ. สมมติ สอง', 'ยกเลิกแล้ว']]);
    fireEvent.click(screen.getByRole('button', { name: /พิมพ์ทะเบียนรับยา/ }));
    await waitFor(() => expect(paper).toHaveBeenCalled());
    const d = paper.mock.calls[0]![0]; expect(d.facts).toEqual(['1 ครั้ง · 2 รายการ', 'รวม 650 บาท']); expect(d.body).not.toContain('7002');
    file.mockRestore(); paper.mockRestore();
  });

  it('says so when the history cannot be read, and reads again on request', async () => {
    seedCollection('txs', ROWS); const real = vi.mocked(getDocs).getMockImplementation()!; let down = true;
    vi.mocked(getDocs).mockImplementation((q) => (down ? Promise.reject(new Error('offline')) : real(q)));
    try {
      await open(); const again = await screen.findByRole('button', { name: 'ลองใหม่' });
      down = false; fireEvent.click(again);
      await waitFor(() => expect(list()).toHaveLength(2));
    } finally { vi.mocked(getDocs).mockImplementation(real); }
  });
});

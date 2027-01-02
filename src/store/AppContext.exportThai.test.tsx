// What the exports say: Thai headings, Thai time (they were UTC, seven hours early: an entry of 06:00 stood under the day before), and no expiry of the year 2126 for a lot whose
// date nobody has read.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { stampText } from '../utils/format';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, seedCollection, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

vi.mock('../utils/csv', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/csv')>()), downloadCsv: vi.fn(async () => 'saved' as const) }));
import { downloadCsv } from '../utils/csv';
const sheets: Record<string, (string | number)[][]> = {};
vi.mock('xlsx', () => ({ utils: { book_new: () => ({}), aoa_to_sheet: (rows: unknown) => rows, book_append_sheet: (_: unknown, rows: (string | number)[][], name: string) => { sheets[name] = rows; } }, writeFile: vi.fn() }));

const SIX = Date.parse('2026-12-26T06:00:00+07:00'); // still the 25th in UTC
const MED = { id: 'm1', code: 'MED-1', name: 'ยา ก', unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, had: false, active: true, parSub: 50, parFloor: 10, floor: 5, bin: 'A1', used30: 9, usedPrev30: 0, volatility: 1 };
function Buttons() { const { exportAudit, exportAllReports, exportReportCsv, setReportTab } = useApp(); return <><button onClick={exportAudit}>audit</button><button onClick={exportAllReports}>all</button><button onClick={() => setReportTab('disc')}>tab</button><button onClick={exportReportCsv}>csv</button></>; }

describe('exports', () => {
  beforeEach(() => { vi.mocked(downloadCsv).mockClear(); });
  async function open() {
    seedCollection('auditLog', [{ type: 'login', by: 'ก', ts: SIX, note: 'n' }]);
    seedCollection('txs', [{ type: 'adjust', by: 'ก', ts: SIX, name: 'ยา ก', medId: 'm1', qty: -3, unit: 'เม็ด', loc: 'floor', reason: 'r', note: '' }]);
    const user = userEvent.setup();
    renderWithApp(<Buttons />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('lots')).toBe(true));
    fireCollection('meds', [MED]);
    seedCollection('lots', [{ id: 'l1', medId: 'm1', qty: 4, lotNo: 'X', exp: Date.now() + 100 * 365 * 86400000 }, { id: 'l2', medId: 'm1', qty: 4, lotNo: 'Y', exp: Date.parse('2028-05-31T00:00:00+07:00') },
      { id: 'l3', medId: 'm1', qty: 0, lotNo: 'USED', exp: Date.parse('2026-05-31T00:00:00+07:00') }]);
    seedCollection('floorLots', [{ id: 'f1', medId: 'm1', qty: 2, lotNo: 'Z', exp: Date.parse('2027-05-31T00:00:00+07:00') }]);
    fireCollection('lots', [{ id: 'l1', medId: 'm1', qty: 4, lotNo: 'X', exp: Date.now() + 100 * 365 * 86400000 }, { id: 'l2', medId: 'm1', qty: 4, lotNo: 'Y', exp: Date.parse('2028-05-31T00:00:00+07:00') }]);
    return user;
  }
  it('stampText is Thailand\'s date and time', () => { expect(stampText(SIX)).toBe('2026-12-26 06:00'); expect(stampText(NaN)).toBe(''); });
  it('audit log', async () => {
    const user = await open();
    await user.click(screen.getByText('audit'));
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    const [rows] = vi.mocked(downloadCsv).mock.calls[0]!;
    expect(rows[0]).toEqual(['วันเวลา', 'เหตุการณ์', 'ผู้ทำรายการ', 'รายละเอียด']);
    expect(rows.slice(1).map((r) => r[0])).toEqual(['2026-12-26 06:00', '2026-12-26 06:00']);
    expect(rows.slice(1).map((r) => r[3])).toContain('ยา ก —  (-3 เม็ด)'); // how many, as on the screen
  });
  it('the report being looked at: types and places in words', async () => {
    const user = await open();
    await user.click(screen.getByText('tab')); await user.click(screen.getByText('csv'));
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    const [rows, file] = vi.mocked(downloadCsv).mock.calls[0]!;
    expect(file).toBe('ปรับยอดและคลาดเคลื่อน.csv');
    expect(rows[1]).toEqual(['2026-12-26', 'ยา ก', 'ปรับยอด', -3, 'เม็ด', 'หน้างาน', 'r', '', 'ก']);
  });
  it('everything in one workbook', async () => {
    const user = await open();
    await user.click(screen.getByText('all'));
    await waitFor(() => expect(sheets['การตั้งค่า']).toBeTruthy());
    expect(sheets['ธุรกรรมทั้งหมด']![1]).toEqual(['2026-12-26 06:00', 'ปรับยอด', 'ยา ก', -3, 'เม็ด', '', '', 'หน้างาน', 'r', '', 'ก']);
    expect(sheets['Lot ทั้งหมด']!.slice(1).map((r) => r.slice(1))).toEqual([ // used-up lots and those on the shelf too
      ['substock', 'USED', '2026-05-31', 0, 'หมด/ตัดออกแล้ว'], ['หน้างาน', 'Z', '2027-05-31', 2, 'คงเหลือ'], ['substock', 'Y', '2028-05-31', 4, 'คงเหลือ'], ['substock', 'X', '-', 4, 'คงเหลือ']]);
    for (const [name, rows] of Object.entries(sheets)) { expect(name.length, name).toBeLessThanOrEqual(31); expect(rows.slice(1).every((r) => r.length === rows[0]!.length), name).toBe(true); expect(String(rows[0]![0]), name).toMatch(/[ก-๙]/); }
  });
});

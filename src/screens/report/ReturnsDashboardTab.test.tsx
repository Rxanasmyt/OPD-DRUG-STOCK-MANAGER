// Executive dashboard for presenting to the director: month / quarter / fiscal-year summaries of the returns report, with comparisons.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DrugReturnRecord } from '../../types';
import { ReturnsDashboardTab, clearDashboardCache } from './ReturnsDashboardTab';
import type { DispensedMonth } from '../../utils/returnRates';
import { parseDashDeepLink } from '../../utils/deepLink';

const rec = (o: Partial<DrugReturnRecord>): DrugReturnRecord => ({ id: 'r' + Math.random(), medId: 'm1', medName: 'PARACETAMOL 500 mg', medCode: 'M1', unit: 'เม็ด', category: 'pain', hn: '123456', qty: 10, unitPrice: 2, value: 100, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-11-10', ts: 1, by: 'x', ...o });
// "now" = 20 Dec 2026 → current FY 2570 (ต.ค. 2569 – ก.ย. 2570), last completed month = พ.ย. 2569, last completed quarter = Q4/2569
const NOW = Date.parse('2026-12-20T03:00:00Z');
const RECORDS = [
  rec({ id: 'a', date: '2026-11-10', value: 600, qty: 60, medId: 'm2', medName: 'AMLODIPINE 10 mg', category: 'cardio', reason: 'Non-compliance' }),
  rec({ id: 'b', date: '2026-11-12', value: 200 }),
  rec({ id: 'c', date: '2026-10-05', value: 400 }),
  rec({ id: 'd', date: '2026-08-05', value: 300 }), // Q4 of FY 2569
  rec({ id: 'e', date: '2025-11-05', value: 500 }), // same month last year
];

beforeEach(() => clearDashboardCache());

function setup() {
  const fetchRecords = vi.fn(async (_from: string, _to: string) => RECORDS);
  const toast = vi.fn();
  render(<ReturnsDashboardTab fetchRecords={fetchRecords} toast={toast} nowMs={NOW} />);
  return { fetchRecords, toast };
}

describe('ReturnsDashboardTab', () => {
  it('opens on the CURRENT fiscal year with totals, comparison and no patient identifiers', async () => {
    const { fetchRecords } = setup();
    await screen.findByTestId('dash-compare');
    expect(screen.getByTestId('dash-title').textContent).toBe('ปีงบประมาณ 2570');
    // one fetch spanning this FY and the previous one
    expect(fetchRecords).toHaveBeenCalledTimes(1);
    expect(fetchRecords).toHaveBeenCalledWith('2025-10-01', '2027-09-30');
    // FY 2570 = Oct 2026 – Sep 2027 → records a, b, c = 1,200 baht, 3 returns
    expect(screen.getAllByText('1,200').length).toBeGreaterThanOrEqual(2); // KPI tile + comparison table
    expect(screen.getByTestId('returns-dash').textContent).not.toContain('123456'); // HN never shown
    expect(screen.getByTestId('dash-meds').textContent).toContain('AMLODIPINE 10 mg');
  });

  it('switching to quarter and month picks the last COMPLETED period and refetches nothing extra when the span is cached', async () => {
    const user = userEvent.setup();
    const { fetchRecords } = setup();
    await screen.findByTestId('dash-compare');
    await user.click(screen.getByTestId('dash-kind-month'));
    await waitFor(() => expect(screen.getByTestId('dash-title').textContent).toBe('พฤศจิกายน 2569'));
    await waitFor(() => expect(screen.getByTestId('dash-compare').textContent).toContain('800')); // a + b in Nov 2026
    const cmp = screen.getByTestId('dash-compare');
    expect(cmp.textContent).toContain('500'); // same month last year (Nov 2025)
    await user.click(screen.getByTestId('dash-kind-quarter'));
    await waitFor(() => expect(screen.getByTestId('dash-title').textContent).toContain('ไตรมาส 4 ปีงบประมาณ 2569'));
    expect(fetchRecords.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('reload refetches once, and afterwards the cache works again (no refetch when going back to a period already loaded)', async () => {
    const user = userEvent.setup();
    const { fetchRecords } = setup();
    await screen.findByTestId('dash-compare');
    expect(fetchRecords).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('dash-reload'));
    await waitFor(() => expect(fetchRecords).toHaveBeenCalledTimes(2));
    await user.click(screen.getByTestId('dash-kind-month')); // different span → one more fetch
    await waitFor(() => expect(fetchRecords).toHaveBeenCalledTimes(3));
    await user.click(screen.getByTestId('dash-kind-fy')); // back to the FY span, loaded before → served from cache
    await waitFor(() => expect(screen.getByTestId('dash-title').textContent).toBe('ปีงบประมาณ 2570'));
    expect(fetchRecords).toHaveBeenCalledTimes(3);
  });

  it('shows a clear empty state for a period with no returns', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByTestId('dash-compare');
    await user.selectOptions(screen.getByTestId('dash-period'), '2568'); // FY 2568: no records in the fixture
    await screen.findByText('ช่วงนี้ไม่มีรายการคืนยา', { selector: 'div' });
  });

  it('a failed load says so and offers a reload; print and link buttons exist', async () => {
    const toast = vi.fn();
    const fetchRecords = vi.fn(async () => { throw new Error('offline'); });
    render(<ReturnsDashboardTab fetchRecords={fetchRecords} toast={toast} nowMs={NOW} />);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('โหลดข้อมูลแดชบอร์ดไม่สำเร็จ')));
    expect(screen.getByTestId('dash-reload')).toBeInTheDocument();
    expect(screen.getByTestId('dash-print')).toBeInTheDocument();
    expect(within(screen.getByTestId('returns-dash')).getByTestId('dash-copy')).toBeInTheDocument();
  });
});

describe('dashboard deep link (?r=dash&k=…&p=…)', () => {
  it('accepts valid month / quarter / fiscal-year links and rejects anything else', () => {
    expect(parseDashDeepLink('?r=dash&k=fy&p=2569')).toEqual({ kind: 'fy', key: '2569' });
    expect(parseDashDeepLink('?r=dash&k=quarter&p=2569-2')).toEqual({ kind: 'quarter', key: '2569-2' });
    expect(parseDashDeepLink('?r=dash&k=month&p=2026-11')).toEqual({ kind: 'month', key: '2026-11' });
    for (const bad of ['?r=dash&k=quarter&p=2569-5', '?r=dash&k=month&p=2026-13', '?r=dash&k=fy&p=abc', '?r=dash&k=day&p=2026-11-01', '?r=returns&m=2026-11', '']) expect(parseDashDeepLink(bad)).toBeNull();
  });
});

describe('ReturnsDashboardTab — return rate (returned ÷ dispensed)', () => {
  const NOV: DispensedMonth = { month: '2026-11', coverage: 1, meds: [
    { medId: 'm2', name: 'AMLODIPINE 10 mg', unit: 'เม็ด', category: 'cardio', qty: 1000, value: 10000 },
    { medId: 'm1', name: 'PARACETAMOL 500 mg', unit: 'เม็ด', category: 'pain', qty: 40, value: 2000 },
  ] };
  async function openNovember(fetchDispensed: (m: string[]) => Promise<DispensedMonth[]>) {
    const user = userEvent.setup();
    render(<ReturnsDashboardTab fetchRecords={async () => RECORDS} fetchDispensed={fetchDispensed} toast={vi.fn()} nowMs={NOW} />);
    await screen.findByTestId('dash-compare');
    await user.click(screen.getByTestId('dash-kind-month'));
    await waitFor(() => expect(screen.getByTestId('dash-title').textContent).toBe('พฤศจิกายน 2569'));
  }

  it('shows the overall rate, ranks drugs by rate and flags the ones far above average — and never shows an HN', async () => {
    const fetchDispensed = vi.fn(async (_months: string[]) => [NOV]);
    await openNovember(fetchDispensed);
    // returned value in Nov 2026 = 600 + 200 = 800; dispensed value = 12,000 → 6.7%
    await waitFor(() => expect(screen.getByTestId('dash-rate-overall').textContent).toBe('6.7%'));
    const drugs = screen.getByTestId('dash-rate-drugs');
    expect(drugs.textContent).toContain('PARACETAMOL 500 mg'); expect(drugs.textContent).toContain('25%'); // 10 of 40
    expect(drugs.textContent).toContain('สูงกว่าค่าเฉลี่ยอย่างน้อย 2 เท่า');
    expect(screen.getByTestId('dash-rate').textContent).not.toContain('123456');
    expect(fetchDispensed).toHaveBeenCalled();
    expect(fetchDispensed.mock.calls[0]?.[0]).toEqual(expect.arrayContaining(['2026-11', '2026-10'])); // the period and the previous one
  });

  it('a month with incomplete dispensing data is left out and the card says so', async () => {
    await openNovember(async () => [{ ...NOV, coverage: 0.5 }]);
    await waitFor(() => expect(screen.getByTestId('dash-rate-empty')).toBeInTheDocument());
    expect(screen.queryByTestId('dash-rate-overall')).toBeNull();
  });

  it('no dispensing summary at all → an explanation, not a wrong number', async () => {
    await openNovember(async () => []);
    await waitFor(() => expect(screen.getByTestId('dash-rate-empty').textContent).toContain('ยังไม่มีสรุปยอดจ่ายรายเดือน'));
    clearDashboardCache();
  });
});

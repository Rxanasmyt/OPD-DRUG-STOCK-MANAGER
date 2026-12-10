// The redesigned dashboard: hero headline + comparison pills, daily trend for a month, busiest weekday, reasons donut legend,
// saved-vs-lost ratio. Still no HN anywhere.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DrugReturnRecord } from '../../types';
import { ReturnsDashboardTab, clearDashboardCache } from './ReturnsDashboardTab';

const rec = (o: Partial<DrugReturnRecord>): DrugReturnRecord => ({ id: 'r' + Math.random(), medId: 'm1', medName: 'PARACETAMOL 500 mg', medCode: 'M1', unit: 'เม็ด', category: 'pain', hn: '987654', qty: 10, unitPrice: 2, value: 100, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-11-10', ts: 1, by: 'x', ...o });
const NOW = Date.parse('2026-12-20T03:00:00Z');
const RECORDS = [
  rec({ id: 'a', date: '2026-11-02', value: 600, reason: 'Non-compliance' }), // Monday
  rec({ id: 'b', date: '2026-11-09', value: 200 }), // Monday
  rec({ id: 'c', date: '2026-11-11', value: 100 }), // Wednesday
  rec({ id: 'p', date: '2026-10-05', value: 450 }),
];
beforeEach(() => clearDashboardCache());

describe('ReturnsDashboardTab — visual layer', () => {
  it('month view: hero value + pills, daily trend, busiest weekday, donut legend, saved-vs-lost ratio; no HN', async () => {
    const user = userEvent.setup();
    const fetchLosses = vi.fn(async () => ({ damaged: 100, expired: 125 }));
    render(<ReturnsDashboardTab fetchRecords={async () => RECORDS} fetchLosses={fetchLosses} toast={() => {}} nowMs={NOW} />);
    await screen.findByTestId('dash-compare');
    await user.click(screen.getByTestId('dash-kind-month'));
    await waitFor(() => expect(screen.getByTestId('dash-title').textContent).toBe('พฤศจิกายน 2569'));
    const hero = screen.getByTestId('dash-hero-kpi');
    expect(hero).toHaveTextContent('900');
    expect(hero).toHaveTextContent('▲ 100%'); // 900 vs 450 in October
    expect(screen.getByTestId('dash-trend')).toHaveTextContent('รายวัน');
    expect(screen.getByRole('img', { name: /มูลค่ายาคืนรายวัน/ })).toBeInTheDocument();
    expect(screen.getByTestId('dash-weekday')).toHaveTextContent('วันจันทร์ มีการคืนมากที่สุด (2 ครั้ง)');
    expect(screen.getByTestId('dash-reasons')).toHaveTextContent('67%'); // 600 of 900 baht
    await waitFor(() => expect(screen.getByTestId('dash-ratio')).toHaveTextContent('นำกลับมาใช้ได้ 80%')); // 900 / (900 + 225)
    expect(screen.getByTestId('returns-dash').textContent).not.toContain('987654');
  });
});

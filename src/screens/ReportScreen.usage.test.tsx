// รายงาน "📈 สถิติการใช้ยา": what HOSxP really dispensed, by month / quarter / fiscal year. It used to read a file import nobody used, and stayed empty.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { getDocs } from 'firebase/firestore';
import App from '../App';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { clearUsageCache } from './report/UsageTab';
import { nf } from '../utils/format';

const NOW = Date.parse('2026-12-15T10:00:00+07:00'), Y = '2026-12-14';
const med = (id: string, name: string, price: number, category: string) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price, category, had: false, active: true, parSub: 500, parFloor: 100, floor: 60, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 });
const MEDS = [med('a', 'Testazole 400 mg', 1, 'pain'), med('b', 'Demomycin 250 mg', 9, 'antimicrobial')];
const cut = (id: string, medId: string, qty: number) => ({ id, type: 'reconcile_hosxp', medId, name: medId, qty: -qty, unit: 'เม็ด', by: 'x', ts: NOW - 3600000, coveredFrom: Y, coveredTo: Y });

async function open() {
  renderWithApp(<App />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS); fireCollection('lots', []); fireCollection('txs', []);
  fireEvent.click(await screen.findByRole('button', { name: /เพิ่มเติม/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^รายงาน/ }));
  fireEvent.click(await screen.findByRole('button', { name: '📈 สถิติการใช้ยา' }));
}
const names = () => screen.getAllByTestId('usage-row').map((r) => /Testazole|Demomycin/.exec(r.textContent!)![0]);

describe('สถิติการใช้ยา', () => {
  beforeEach(() => { clearUsageCache(); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); });
  it('shows what HOSxP dispensed without importing anything: total, order by value or amount, search, and the drug card', async () => {
    seedCollection('txs', [cut('1', 'a', 100), cut('2', 'b', 20)]);
    await open();
    await waitFor(() => expect(names()).toEqual(['Demomycin', 'Testazole'])); // 180 baht before 100
    const box = screen.getByTestId('usage-report');
    expect(box).toHaveTextContent(nf(280) + ' บาท'); expect(box).toHaveTextContent('2 รายการ'); expect(box).toHaveTextContent('1/1');
    expect(within(screen.getByTestId('usage-cats')).getByText('64.3% ของมูลค่าทั้งหมด')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'จำนวน' }));
    expect(names()).toEqual(['Testazole', 'Demomycin']);
    fireEvent.change(screen.getByRole('textbox', { name: 'ค้นหายาในรายงาน' }), { target: { value: 'demo' } });
    await waitFor(() => expect(names()).toEqual(['Demomycin']));
    expect(screen.getByTestId('usage-row')).toHaveTextContent(/^2/); // keeps its place in the whole list
    fireEvent.click(screen.getByTestId('usage-row'));
    await waitFor(() => expect(screen.queryByTestId('usage-report')).toBeNull());
  });
  it('another period inside what was read costs no further reading', async () => {
    seedCollection('txs', [cut('1', 'a', 100)]);
    await open();
    await screen.findAllByTestId('usage-row');
    const n = vi.mocked(getDocs).mock.calls.length;
    fireEvent.click(screen.getByTestId('dash-kind-month'));
    fireEvent.change(screen.getByTestId('dash-period'), { target: { value: '2026-12' } });
    await waitFor(() => expect(screen.getByTestId('usage-report')).toHaveTextContent('Testazole'));
    expect(vi.mocked(getDocs).mock.calls.length).toBe(n);
  });
  it('says so when the period has no file', async () => {
    seedCollection('txs', []);
    await open();
    expect(await screen.findByText('ไม่มีไฟล์ HOSxP ในช่วงนี้')).toBeInTheDocument();
  });
});

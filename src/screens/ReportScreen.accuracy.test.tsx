// "ยอดบนชั้นตรงกับการจ่าย" over time (ตัวชี้วัดย้อนหลัง), and switched-off drugs in ยอดคงคลังย้อนหลัง.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import ReportScreen from './ReportScreen';
import { shelfAccuracy, shelfShortages } from '../store/selectors';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { isoDate } from '../utils/format';
import type { Med } from '../types';

const DAY = 86400000;
const med = (id: string, o = {}) => ({ id, code: 'MED-' + id, name: 'Drug ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, had: false, active: true, parSub: 0, parFloor: 100, floor: 40, bin: 'A' + id, used30: 10, usedPrev30: 0, volatility: 0, ...o });
const row = (ago: number, o = {}) => ({ date: isoDate(Date.now() - ago * DAY), generatedAt: 0, totalStockValue: 1000, dispensedQty: 5, receivedQty: 0, receivedCount: 0, parErrorCount: 0, parReviewCount: 0, activeUserCount: 2, stockoutCount: 0, usedMedCount: 200, reconciledToday: true, receiveApprovedCount: 0, receiveLeadTimeAvgHours: null, ...o });

async function open(tab: string, meds: unknown[], lots: unknown[] = []) {
  renderWithApp(<ReportScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', meds as never); fireCollection('lots', lots as never);
  fireEvent.click(screen.getByRole('button', { name: tab }));
}

describe('shelf accuracy', () => {
  it('counts only drugs in use, and a count after the shortage clears it', () => {
    const now = Date.now(); const s = { shortDays14: 2, shortQty14: 9, shortLastTs: now - DAY };
    const meds = [med('1'), med('2', s), med('3', { ...s, lastCountTs: now }), med('4', { ...s, used30: 0 }), med('5', { ...s, active: false })] as unknown as Med[];
    expect(shelfAccuracy(meds, shelfShortages(meds, []))).toEqual({ used: 3, wrong: 1, pct: 67 });
    expect(shelfAccuracy([], new Map()).pct).toBeNull();
  });
  it('shows today and the change since the first day that has the figure; older days show a dash', async () => {
    seedCollection('dailyMetrics', [row(3), row(2, { shelfWrongCount: 80 }), row(1, { shelfWrongCount: 60 })] as never);
    await open('📅 ตัวชี้วัดย้อนหลัง', [med('1')]);
    const card = await screen.findByTestId('kpi-accuracy');
    expect(card).toHaveTextContent('70%');
    expect(card).toHaveTextContent('ดีขึ้น 10 จุด');
    expect(screen.getAllByText('–').length).toBe(1);
  });
  it('no card at all while no day has the figure yet', async () => {
    seedCollection('dailyMetrics', [row(1)] as never);
    await open('📅 ตัวชี้วัดย้อนหลัง', [med('1')]);
    await screen.findByText('แนวโน้มรายวัน');
    expect(screen.queryByTestId('kpi-accuracy')).toBeNull();
  });
});

it('ยอดคงคลังย้อนหลัง lists a switched-off drug only while it holds stock, and says how much of the total it is', async () => {
  seedCollection('txs', []);
  await open('📜 ยอดคงคลังย้อนหลัง', [med('1'), med('2', { active: false, floor: 30 }), med('3', { active: false, floor: 0 })]);
  expect(await screen.findByTestId('asof-inactive')).toHaveTextContent('1 ตัว 60 บาท');
  expect(screen.getByText('Drug 2')).toBeInTheDocument();
  expect(screen.queryByText('Drug 3')).toBeNull();
});

it('ยอดคงคลังย้อนหลัง of today equals the live stock, lots of a "no substock" drug included', async () => {
  seedCollection('txs', []);
  await open('📜 ยอดคงคลังย้อนหลัง', [med('1', { noSubstock: true })], [{ id: 'l', medId: '1', qty: 25, lotNo: 'X', exp: Date.now() + DAY * 400 }]);
  await screen.findByText('Drug 1');
  await waitFor(() => expect(screen.getByText('130 บาท')).toBeInTheDocument()); // (40 + 25) × 2
});

// คืนยา daily-use layer: today hero with the 4-step guide, the "บันทึกคืนยาแล้ว" card with "+ คืนเพิ่ม HN เดิม",
// today's most-returned drugs as one-tap picks; and the dashboard's daily trend / weekday helpers.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustScreen from './AdjustScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import { signInAs, fireCollection, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';
import { byWeekday, dailySeries } from '../utils/returnsDashboard';
import { isoDate } from '../utils/format';
import type { DrugReturnRecord } from '../types';

const MED = { id: 'm1', code: 'MED-1', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const rec = (o: Partial<DrugReturnRecord>): DrugReturnRecord => ({ medId: 'm1', medName: MED.name, medCode: 'MED-1', unit: 'เม็ด', category: 'x', hn: '111', qty: 10, unitPrice: 2, value: 20, reason: 'ไม่ประสงค์รับยา', note: '', date: isoDate(Date.now()), ts: Date.now(), by: 'x', ...o } as DrugReturnRecord);

async function open(today: (DrugReturnRecord & { id: string })[] = []) {
  seedCollection('returns', today as unknown as Record<string, unknown>[]);
  const user = userEvent.setup();
  renderWithApp(<><AdjustScreen only="return" /><SayYes /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  await screen.findByTestId('rt-hero');
  return user;
}
const step = () => screen.getByTestId('rt-hero').querySelector('[aria-current="step"]')?.textContent;

describe('คืนยา — daily layer', () => {
  it('hero shows today\'s value and patients, and the step guide follows the entry', async () => {
    const user = await open([{ ...rec({ hn: '111', value: 20 }), id: 'a' }, { ...rec({ hn: '222', value: 30 }), id: 'b' }]);
    await waitFor(() => expect(screen.getByTestId('rt-hero-value')).toHaveTextContent('50'));
    expect(screen.getByTestId('rt-hero')).toHaveTextContent('2 คน');
    expect(step()).toContain('HN ผู้ป่วย');
    await user.type(screen.getByPlaceholderText('เช่น 1234567'), '333');
    expect(step()).toContain('เลือกยา');
  });

  it('today\'s most-returned drug is a one-tap pick once HN is in', async () => {
    const user = await open([{ ...rec({}), id: 'a' }, { ...rec({ hn: '222' }), id: 'b' }]);
    await user.type(screen.getByPlaceholderText('เช่น 1234567'), '333');
    const picks = await screen.findByTestId('frequent-returns');
    await user.click(within(picks).getByRole('button', { name: /Paracetamol 500mg/ }));
    expect(step()).toContain('จำนวน + เหตุผล');
    expect(screen.getByText(/จำนวนที่คืน/)).toBeInTheDocument();
  });

  it('after saving: a "บันทึกคืนยาแล้ว" card with the value, and "+ คืนเพิ่ม HN เดิม" brings that HN back', async () => {
    const user = await open();
    await user.type(screen.getByPlaceholderText('เช่น 1234567'), '1234567');
    await user.type(await screen.findByPlaceholderText('ค้นหาชื่อยา'), MED.name);
    await user.click(await screen.findByText(MED.name));
    const qtyLabel = screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement;
    await user.type(within(qtyLabel).getByRole('textbox'), '5');
    await user.click(screen.getByRole('button', { name: 'ไม่ประสงค์รับยา' }));
    expect(step()).toContain('บันทึก');
    await user.click(screen.getByRole('button', { name: 'บันทึกรับคืน' }));
    const card = await screen.findByTestId('return-saved');
    expect(card).toHaveTextContent('+10 บาท'); // 5 × 2 บาท
    expect(card).toHaveTextContent('HN 1234567');
    expect(screen.getByPlaceholderText('เช่น 1234567')).toHaveValue('');
    await user.click(within(card).getByRole('button', { name: '+ คืนเพิ่ม HN เดิม' }));
    expect(screen.getByPlaceholderText('เช่น 1234567')).toHaveValue('1234567');
    expect(screen.queryByTestId('return-saved')).toBeNull();
  });

  it('the saved card goes away as soon as a new HN is typed', async () => {
    const user = await open();
    await user.type(screen.getByPlaceholderText('เช่น 1234567'), '1234567');
    await user.type(await screen.findByPlaceholderText('ค้นหาชื่อยา'), MED.name);
    await user.click(await screen.findByText(MED.name));
    await user.type(within(screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement).getByRole('textbox'), '1');
    await user.click(screen.getByRole('button', { name: 'ไม่ประสงค์รับยา' }));
    await user.click(screen.getByRole('button', { name: 'บันทึกรับคืน' }));
    await screen.findByTestId('return-saved');
    await user.type(screen.getByPlaceholderText('เช่น 1234567'), '9');
    await waitFor(() => expect(screen.queryByTestId('return-saved')).toBeNull());
  });
});

describe('dashboard helpers', () => {
  const rows = [
    rec({ id: 'a', date: '2026-11-02', value: 100 }), // Monday
    rec({ id: 'b', date: '2026-11-02', value: 50 }),
    rec({ id: 'c', date: '2026-11-04', value: 70 }), // Wednesday
    rec({ id: 'x', date: '2026-11-04', reason: '↩ ยกเลิกรายการคืน · ไม่ประสงค์รับยา', note: '#c', qty: -10, value: -70 }),
  ];
  it('dailySeries: net value per day of the month, stopping at today', () => {
    const s = dailySeries(rows, { kind: 'month', key: '2026-11' }, '2026-11-05');
    expect(s.map((d) => d.value)).toEqual([0, 150, 0, 0, 0]);
    expect(dailySeries(rows, { kind: 'month', key: '2026-11' }, '2026-12-20')).toHaveLength(30);
    expect(dailySeries(rows, { kind: 'fy', key: '2570' }, '2026-12-20')).toEqual([]);
  });
  it('byWeekday: live returns per weekday (a cancelled one does not count)', () => {
    const w = byWeekday(rows, { kind: 'month', key: '2026-11' });
    expect(w[1]).toMatchObject({ label: 'จันทร์', count: 2, value: 150 });
    expect(w[3]!.count).toBe(0);
  });
});

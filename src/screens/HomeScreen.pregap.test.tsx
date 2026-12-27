// Friday checklist row: shelves under 85% of Max should be topped up before the weekend (shown only on Fridays, Bangkok time).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import HomeScreen from './HomeScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'ยา ครึ่งชั้น', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 70, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const FRIDAY = Date.UTC(2026, 11, 4, 3); // Fri 10:00 Bangkok
const WEDNESDAY = Date.UTC(2026, 11, 2, 3);

async function open(now: number, coveredTo?: string) {
  const real = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => now + (real() % 1000));
  renderWithApp(<HomeScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); fireCollection('lots', []);
  if (coveredTo) { await waitFor(() => expect(hasListener('txs')).toBe(true)); fireCollection('txs', [{ id: 't1', type: 'reconcile_hosxp', medId: 'm1', ts: now - 86400000, coveredFrom: coveredTo, coveredTo }]); }
}
afterEach(() => vi.restoreAllMocks());

describe('HomeScreen — เติมก่อนหยุด row', () => {
  it('appears on Friday with the count', async () => {
    await open(FRIDAY);
    expect(await screen.findByTestId('plan-pregap')).toHaveTextContent(/เติมก่อนหยุดสุดสัปดาห์.*1 ตัว/);
  });
  it('says "วันหยุด" on the eve of a holiday (Wed 30 Dec)', async () => {
    await open(Date.UTC(2026, 11, 30, 3));
    expect(await screen.findByTestId('plan-pregap')).toHaveTextContent('เติมก่อนวันหยุด');
  });
  it('does not appear on other days', async () => {
    await open(WEDNESDAY);
    await screen.findByTestId('today-plan');
    expect(screen.queryByTestId('plan-pregap')).not.toBeInTheDocument();
  });
});

describe('HomeScreen — which day the HOSxP file is for', () => {
  it.each([
    ['after New Year the 30th and the days off after it, not "yesterday"', Date.UTC(2027, 0, 4, 2), '2026-12-29', 'ตัดยอด HOSxP ของ 30 ธ.ค. 2569 – 3 ม.ค. 2570'],
    ['on a Monday Friday to Sunday', Date.UTC(2026, 11, 28, 2), '2026-12-24', 'ตัดยอด HOSxP ของ 25–27 ธ.ค. 2569'],
    ['on an ordinary day yesterday\'s', Date.UTC(2026, 11, 30, 2), '2026-12-28', 'ตัดยอด HOSxP ของเมื่อวาน'],
  ])('%s', async (_, now, covered, title) => {
    await open(now, covered);
    await waitFor(() => expect(screen.getByTestId('today-plan')).toHaveTextContent(title));
  });
});

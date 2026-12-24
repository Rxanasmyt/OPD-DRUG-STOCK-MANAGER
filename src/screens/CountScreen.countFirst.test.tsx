// "ควรนับก่อน": the worklist of drugs whose shelf number is proved too low, on หน้านับสต็อก and reached from หน้าหลัก.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import App from '../App';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const DAY = 86400000;
const med = (id: string, name: string, o = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 60, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0, ...o });
const now = Date.now();
const MEDS = [
  med('1', 'Fineone 10mg'),
  med('2', 'Shorttwo 10mg', { shortDays14: 2, shortQty14: 50, shortLastTs: now - DAY }),
  med('3', 'Shortfive 10mg', { shortDays14: 5, shortQty14: 80, shortLastTs: now - DAY }),
  med('4', 'Counted 10mg', { shortDays14: 5, shortQty14: 80, shortLastTs: now - 2 * DAY, lastCountTs: now - DAY }),
];

async function open() {
  renderWithApp(<App />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS); fireCollection('lots', []);
}
const names = () => [...document.querySelectorAll('.count-row')].map((r) => /(Fineone|Shorttwo|Shortfive|Counted)/.exec(r.textContent!)![1]);

describe('count these first', () => {
  it('หน้าหลัก says how many and opens straight on the list, worst first, with the reason on each row', async () => {
    await open();
    const row = await screen.findByRole('button', { name: /ยอดบนชั้นไม่ตรง — ควรนับก่อน/ });
    expect(row.textContent).toContain('2 รายการ');
    fireEvent.click(row);
    await waitFor(() => expect(names()).toEqual(['Shortfive', 'Shorttwo']));
    expect(screen.getByTestId('first-chip')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('count-first-note').textContent).toContain('เหลือ 2 ตัว');
    expect(screen.getByTestId('count-goal')).toHaveAccessibleName('วันนี้นับแล้ว 0 จากเป้า 10 ตัว');
    fireCollection('meds', MEDS.map((m) => (m.id === '3' ? { ...m, lastCountTs: Date.now() } : m)));
    await waitFor(() => expect(screen.getByTestId('count-goal')).toHaveAccessibleName('วันนี้นับแล้ว 1 จากเป้า 10 ตัว'));
    fireCollection('meds', MEDS);
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(screen.getAllByTestId('count-short')[0]!.textContent).toContain('จ่ายเกินยอดบนชั้น 5 วัน รวม 80 เม็ด');
  });

  it('does not carry the shelf-only list over to the substock side', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: /ยอดบนชั้นไม่ตรง — ควรนับก่อน/ }));
    await waitFor(() => expect(names()).toHaveLength(2));
    fireEvent.click(screen.getByTestId('loc-sub'));
    await waitFor(() => expect(names()).toHaveLength(4));
    expect(within(document.querySelector('main')!).queryByTestId('first-chip')).toBeNull();
    expect(screen.queryByTestId('count-short')).toBeNull();
  });
});

// "แผนวันนี้" on Home: the day in order, each drug counted once, and "เติมได้เลย" holds only what can really be refilled now.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import HomeScreen from './HomeScreen';
import TransferScreen from './TransferScreen';
import { useApp } from '../store/AppContext';
import { countTodoIds, refillSplit, shelfShortages } from '../store/selectors';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import type { Med } from '../types';

const DAY = 86400000;
const med = (id: string, name: string, floor: number, extra = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floorMin: 50, floor, bin: 'C' + id, used30: 200, usedPrev30: 0, volatility: 1, ...extra });
const MEDS = [
  med('1', 'READY 1 mg', 20),
  med('2', 'WRONG 2 mg', 20, { shortDays14: 3, shortQty14: 90, shortLastTs: Date.now() - DAY }),
  med('3', 'ZERO 3 mg', 0),
  med('4', 'NOSTOCK 4 mg', 20),
  med('5', 'FULL 5 mg', 90),
  med('6', 'ZEROOK 6 mg', 0, { lastCountTs: Date.now() - 2 * DAY }), // counted two days ago: the 0 is believed
];
const LOTS = ['1', '2', '3', '5', '6'].map((m) => ({ id: 'l' + m, medId: m, qty: 300, lotNo: 'X', exp: Date.now() + 900 * DAY }));
function Screens() { const { state } = useApp(); return state.screen === 'transfer' ? <TransferScreen /> : <HomeScreen />; }
async function open() {
  renderWithApp(<Screens />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS);
  await waitFor(() => expect(hasListener('lots')).toBe(true));
  fireCollection('lots', LOTS);
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  fireCollection('txs', []);
}

describe('แผนวันนี้', () => {
  it('splits "below Min" into what can be done, every drug in one place only', () => {
    const meds = MEDS as unknown as Med[];
    const todo = countTodoIds(meds, shelfShortages(meds, []));
    expect(todo).toEqual(['2', '3']);
    const r = refillSplit(meds, new Set(todo), (id) => (LOTS.some((l) => l.medId === id) ? 300 : 0));
    expect(r.ready.map((m) => m.id)).toEqual(['1', '6']);
    expect(r.countFirst.map((m) => m.id)).toEqual(['2', '3']);
    expect(r.noStock.map((m) => m.id)).toEqual(['4']);
  });
  it('shows HOSxP as the next step, and "เติมหน้างาน" opens only the drugs that can be refilled', async () => {
    await open();
    const plan = await screen.findByTestId('today-plan');
    expect(plan.querySelector('li[data-next]')).toHaveTextContent('ตัดยอด HOSxP ของเมื่อวาน');
    await waitFor(() => expect(screen.getByTestId('plan-refill')).toHaveTextContent('2 ตัว'));
    expect(screen.getByTestId('plan-count')).toHaveTextContent('ยอดที่ไม่น่าเชื่อเหลือ 2 ตัว');
    fireEvent.click(screen.getByTestId('plan-refill'));
    const note = await screen.findByTestId('ready-note');
    expect(note).toHaveTextContent('ควรนับชั้นก่อน 2 ตัว');
    expect(note).toHaveTextContent('substock หมด 1 ตัว');
    expect(screen.getAllByText(/READY/).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/WRONG|NOSTOCK|FULL/)).toHaveLength(0);
  });
});

// Substock below its Min → "🚨 เตรียมเบิกฉุกเฉิน" badge, listed before drugs that are merely under par.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReceiveScreen from './ReceiveScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const LOW = { ...base, id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg' };   // substock 100  → below Min (200 = 40%)
const MID = { ...base, id: 'm2', code: 'MED-0002', name: 'Cefalexin 500mg' };     // substock 400  → below par, above Min
const lot = (id: string, medId: string, qty: number) => ({ id, medId, qty, lotNo: 'L' + id, exp: Date.now() + 400 * 86400000 });

describe('Receive — substock Min', () => {
  it('flags and floats the below-Min drug; a drug only under par gets no emergency badge', async () => {
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    // MID is deeper-ratio-wise LATER than LOW anyway; put MID first in the data so the sort (not insertion order) must do the work
    fireCollection('meds', [MID, LOW]);
    fireCollection('lots', [lot('a', 'm1', 100), lot('b', 'm2', 400)]);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    fireCollection('pendingReceives', []);
    const badges = await screen.findAllByTestId('below-submin');
    expect(badges).toHaveLength(1);
    const lowRow = badges[0]!.closest('.row-interactive') as HTMLElement;
    expect(within(lowRow).getAllByText(/Amoxicillin/).length).toBeGreaterThan(0); // a MedNameBar renders the name as pieces plus one full-name text
    const rows = [...document.querySelectorAll('.row-interactive')];
    expect(rows[0]).toBe(lowRow);
  });

  it('a below-Min drug already on the last printed requisition shows ⏳ รอของ instead of 🚨 — until the delivery is overdue', async () => {
    const run = async (printedDaysAgo: number) => {
      seedDoc('whRequestRounds/tab', { printedAt: Date.now() - printedDaysAgo * 86400000, printedBy: 'x', lines: { m1: { qty: 400, curBalanceAtPrint: 150 } } });
      const { unmount } = renderWithApp(<ReceiveScreen />);
      await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
      await waitFor(() => expect(hasListener('meds')).toBe(true));
      fireCollection('meds', [LOW]); fireCollection('lots', [lot('a', 'm1', 100)]); fireCollection('pendingReceives', []);
      fireEvent.click(await screen.findByTestId('recv-tab-order'));
      return unmount;
    };
    const un1 = await run(3);
    expect(await screen.findByTestId('awaiting-delivery')).toBeInTheDocument();
    expect(screen.queryByTestId('below-submin')).not.toBeInTheDocument();
    un1();
    const un2 = await run(10); // 10 days > 7 + 2 → overdue → emergency again
    expect(await screen.findByTestId('below-submin')).toBeInTheDocument();
    un2();
  });

  it('below Min but enough on hand to reach the next regular delivery → "พอใช้ถึงรอบเบิก", not 🚨', async () => {
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    // substock 100 < Min 200, but it uses ~1 a day (used30 30) → 110 on hand lasts far beyond the next delivery
    fireCollection('meds', [{ ...LOW, used30: 30 }]); fireCollection('lots', [lot('a', 'm1', 100)]); fireCollection('pendingReceives', []);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    expect(await screen.findByTestId('below-min-ok')).toHaveTextContent('พอใช้ถึงรอบเบิก');
    expect(screen.queryByTestId('below-submin')).not.toBeInTheDocument();
  });
});

describe('Receive — what stands at the top of the list', () => {
  it('what runs out first and is dispensed on most days, then what nobody was given in 30 days: count that before ordering', async () => {
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const d = (id: string, name: string, o: object) => ({ ...base, id, code: id, name, ...o });
    fireCollection('meds', [d('m1', 'Never 1mg', { floor: 0 }), d('m2', 'Rare 1mg', { floor: 0, used30: 30, dispenseDays30: 2 }), d('m3', 'Later 1mg', { floor: 60, used30: 600, dispenseDays30: 20 }), d('m4', 'Daily 1mg', { floor: 0, used30: 600, dispenseDays30: 20 }),
      d('m5', 'Counted 1mg', { floor: 0, lastSubCountTs: Date.now() - 86400000, lastCountTs: Date.now() - 86400000 })]);
    fireCollection('lots', [lot('c', 'm3', 1)]); fireCollection('pendingReceives', []);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    await waitFor(() => expect(screen.getAllByTestId('below-submin')).toHaveLength(5));
    const rows = [...document.querySelectorAll('.recv-list--needs .row-interactive')] as HTMLElement[];
    expect(rows.map((r) => /Never|Rare|Later|Daily|Counted/.exec(r.textContent!)![0])).toEqual(['Daily', 'Rare', 'Later', 'Never', 'Counted']);
    expect(rows[3]).toHaveTextContent('ต่ำกว่า Min · ไม่มีการจ่ายใน 30 วัน — ถ้านับแล้วไม่มีจริงให้เบิก');
    expect(within(rows[3]!).getByTestId('count-before-order')).toBeInTheDocument();
    expect(within(rows[4]!).queryByTestId('count-before-order')).toBeNull();
  });
});

describe('Receive — an emergency worked out from a doubtful shelf number', () => {
  it('asks for a count first, only on the drug whose shelf is doubtful, and opens that drug on the counting screen', async () => {
    const seen: { screen?: string } = {};
    function Probe() { const { state } = useApp(); seen.screen = state.screen; return state.screen === 'count' ? <div>count</div> : <ReceiveScreen />; }
    renderWithApp(<Probe />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...LOW, used30: 900, shortDays14: 4, shortQty14: 50, shortLastTs: Date.now() - 86400000 }, { ...MID, used30: 900 }]);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    fireCollection('lots', []); fireCollection('pendingReceives', []);
    await waitFor(() => expect(screen.getAllByTestId('below-submin')).toHaveLength(2));
    const chip = screen.getByTestId('count-before-order');
    expect(within(chip.closest('.row-interactive') as HTMLElement).getAllByText(/Amoxicillin/).length).toBeGreaterThan(0);
    fireEvent.click(chip);
    await waitFor(() => expect(seen.screen).toBe('count'));
  });
});

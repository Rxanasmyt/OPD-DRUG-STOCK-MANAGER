// คืนยา as its own screen (separate from ยาเสีย / ยาหมดอายุ), per-HN history, deduplicated reasons, dashboard patterns.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustScreen from './AdjustScreen';
import MoreScreen from './MoreScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { summarizeHnReturns } from '../components/HnReturnHistory';
import { returnPatterns } from '../utils/returnsDashboard';
import { isoDate } from '../utils/format';
import type { DrugReturnRecord } from '../types';

const MED = { id: 'm1', code: 'MED-1', name: 'Amlodipine 5 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 100, parFloor: 50, floor: 20, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 1 };
const rec = (o: Partial<DrugReturnRecord>): DrugReturnRecord => ({ medId: 'm1', medName: 'Amlodipine 5 mg', medCode: 'MED-1', unit: 'เม็ด', category: 'x', hn: '111', qty: 10, unitPrice: 1, value: 10, reason: 'ยาโรคเรื้อรังเหลือเยอะ', date: isoDate(Date.now()), ts: Date.now(), by: 'x', ...o } as DrugReturnRecord);

function Screen({ only }: { only: 'return' | 'loss' }) {
  const { state } = useApp();
  return <><div data-testid="type">{state.adjType ?? ''}</div><AdjustScreen only={only} /></>;
}

describe('คืนยา screen', () => {
  it('opens straight on returns with no type picker; the loss screen has no คืนยา tile', async () => {
    renderWithApp(<Screen only="return" />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    await waitFor(() => expect(screen.getByTestId('type')).toHaveTextContent('return'));
    expect(screen.queryByRole('button', { name: /ยาเสีย \/ ตัดออก/ })).toBeNull();
  });
  it('the ยาเสีย / ยาหมดอายุ screen starts on ยาเสีย and offers only the two loss types', async () => {
    renderWithApp(<Screen only="loss" />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    await waitFor(() => expect(screen.getByTestId('type')).toHaveTextContent('damaged'));
    expect(screen.queryByRole('button', { name: /^คืนยา/ })).toBeNull();
    expect(screen.getByRole('button', { name: /ยาหมดอายุ/ })).toBeInTheDocument();
  });
  it('the เพิ่มเติม menu leads with a big คืนยา button', async () => {
    const user = userEvent.setup();
    function Nav() { const { state } = useApp(); return <><div data-testid="screen">{state.screen}</div><MoreScreen /></>; }
    renderWithApp(<Nav />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await user.click(await screen.findByTestId('more-returns'));
    expect(screen.getByTestId('screen')).toHaveTextContent('returns');
  });
});

describe('per-HN history and dashboard patterns', () => {
  it('summarizes the last 30 days, skips cancelled and older ones, flags a drug returned twice', () => {
    const now = Date.now(); const old = isoDate(now - 40 * 86400000);
    const rows = [rec({ id: 'a', date: isoDate(now - 2 * 86400000) }), rec({ id: 'b', date: isoDate(now - 9 * 86400000) }), rec({ id: 'c', date: old }),
      rec({ id: 'd', medId: 'm2', medName: 'Metformin 500', value: 5 }), rec({ id: 'x', medId: 'm2', medName: 'Metformin 500', reason: 'ยกเลิกรายการคืน d', qty: -10, value: -5 } as Partial<DrugReturnRecord>)];
    const s = summarizeHnReturns(rows, now);
    expect(s.visits).toBeGreaterThanOrEqual(2);
    expect(s.repeated.map((r) => r.name)).toContain('Amlodipine 5 mg');
    expect(s.live.some((r) => r.date === old)).toBe(false);
  });
  it('patterns: a drug returned by ≥ 5 patients, a patient returning on ≥ 3 days', () => {
    const ym = isoDate(Date.now()).slice(0, 7); const d = (n: number) => ym + '-0' + n;
    const rows = [1, 2, 3, 4, 5].map((i) => rec({ id: 'p' + i, hn: 'H' + i, date: d(1) }))
      .concat([1, 2, 3].map((i) => rec({ id: 'r' + i, hn: 'REPEAT', medId: 'm3', medName: 'Losartan', date: d(i + 1) })));
    const p = returnPatterns(rows, { kind: 'month', key: ym });
    expect(p.oftenReturned[0]).toMatchObject({ name: 'Amlodipine 5 mg', patients: 5 });
    expect(p.repeatPatients[0]).toMatchObject({ hn: 'REPEAT', visits: 3, topMed: 'Losartan' });
  });
});

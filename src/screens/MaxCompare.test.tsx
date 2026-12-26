// "ใช้ข้อมูล max จากชีท และ max จากการคำนวณในการใช้จริงในแอป มาเปรียบเทียบกัน" — the sheet's Max next to the Max the
// app derives from real usage, on the Receive screen.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReceiveScreen from './ReceiveScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { compareSheetMax, suggestPar } from '../store/selectors';
import { SHEET_MAX } from '../data/sheetMax';
import type { Med } from '../types';

const base = { code: 'MED-0001', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', usedPrev30: 0, volatility: 0, reqCategory: 'tab' };
// ids come from the generated sheet table (scripts/data/sheet-max.csv): M029 = Acyclovir (630), M030 = ALBENdazole (100), M036 = ALLOPURINOL (2500)
const MEDS = [
  { ...base, id: 'M029', name: 'Acyclovir 400 mg', used30: 3000 },
  { ...base, id: 'M030', name: 'ALBENdazole 200 mg', used30: 3 },
  { ...base, id: 'M036', name: 'ALLOPURINOL 100 mg', used30: 0 },
];

describe('compareSheetMax', () => {
  it('sheet Max far below / far above / near the app figure, and no usage statistics', () => {
    const m = MEDS[0] as unknown as Med;
    const app = suggestPar(m, 3, 14)!.sub;
    expect(app).toBeGreaterThan(0);
    expect(compareSheetMax(m, Math.round(app * 0.3), 3, 14).verdict).toBe('sheet_low');
    expect(compareSheetMax(m, Math.round(app * 3), 3, 14).verdict).toBe('sheet_high');
    expect(compareSheetMax(m, app, 3, 14)).toMatchObject({ verdict: 'close', appMax: app });
    const none = compareSheetMax(MEDS[2] as unknown as Med, 2500, 3, 14);
    expect(none).toMatchObject({ verdict: 'no_usage', appMax: null, ratio: null });
  });
  it('the generated sheet table keeps the ids used above', () => {
    expect(SHEET_MAX.M029).toMatchObject({ max: 630, sheetNo: 1, category: 'tab' });
    expect(SHEET_MAX.M030?.max).toBe(100);
    expect(SHEET_MAX.M036?.max).toBe(2500);
  });
});

describe('Receive — เทียบ Max ชีต', () => {
  it('opens the comparison, counts each verdict and filters by it', async () => {
    const user = userEvent.setup();
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', MEDS); fireCollection('lots', []); fireCollection('pendingReceives', []);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    await user.click(await screen.findByTestId('open-max-compare'));
    const panel = await screen.findByTestId('max-compare');
    expect(within(panel).getAllByTestId('mc-row')).toHaveLength(3);
    expect(within(panel).getByTestId('mc-no_usage')).toHaveTextContent('ไม่มีสถิติ 1');
    // 3,000 used in 30 days against a sheet Max of 630 → the sheet is the low one
    const low = within(panel).getAllByTestId('mc-row').find((r) => r.getAttribute('data-verdict') === 'sheet_low');
    expect(low).toHaveTextContent('Acyclovir');
    await user.click(within(panel).getByTestId('mc-sheet_low'));
    expect(within(panel).getAllByTestId('mc-row').every((r) => r.getAttribute('data-verdict') === 'sheet_low')).toBe(true);
    // the worst rows come first when nothing is filtered
  });
});

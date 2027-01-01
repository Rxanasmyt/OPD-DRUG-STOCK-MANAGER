// "ต้องการใช้แอปนี้ให้สามารถแทนที่ gg sheet ระบบเก่าได้อย่างครอบคลุมถูกต้อง" — the printed requisition must list everything the old
// sheet listed, in the old sheet's order, with the sheet's columns, using the app's own Min/par for the quantities.
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import * as printModule from '../utils/print';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener, seedDoc, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';
import { reqCategoryOf, requisitionCodeOf, sheetOrderOf } from './selectors';
import type { Med } from '../types';

vi.mock('../utils/print', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/print')>();
  return { ...actual, printPickListSheet: vi.fn(() => true) };
});

// M036 = ALLOPURINOL (sheet No. 3, code 1100009, ยาเม็ด); M029 = Acyclovir (No. 1, 1100002). Neither carries reqCategory/whCode in the app.
const mk = (id: string, name: string, parSub: number) => ({ id, code: id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub, parFloor: 100, floorMin: 50, floor: 80, bin: 'Z' + id, binSub: 'S' + id, noSubstock: false, used30: 0, usedPrev30: 0, volatility: 0 });
const ALLOPURINOL = mk('M036', 'ALLOPURINOL 100 mg', 600);
const ACYCLOVIR = mk('M029', 'Acyclovir 400 mg', 300);
const NOT_ON_SHEET = mk('X999', 'Not on the old sheet', 100);

function Harness() {
  const { printWarehouseRequestByCategory } = useApp();
  return <button onClick={() => printWarehouseRequestByCategory('tab')}>print-tab</button>;
}

describe('sheet fallbacks (selectors)', () => {
  it('category, code and order come from the old sheet when the med has none of its own', () => {
    const m = ALLOPURINOL as unknown as Med;
    expect(reqCategoryOf(m)).toBe('tab');
    expect(requisitionCodeOf(m)).toBe('1100009');
    expect(sheetOrderOf(m)).toBe(3);
    expect(reqCategoryOf({ ...m, reqCategory: 'liquid' })).toBe('liquid'); // the med's own value always wins
    expect(reqCategoryOf(NOT_ON_SHEET as unknown as Med)).toBeUndefined();
  });
});

describe('printWarehouseRequestByCategory — replaces the Google Sheet', () => {
  it('says so when this very person issued the category a moment ago and only the answer was lost, instead of blaming a colleague', async () => {
    const user = userEvent.setup();
    const Late = () => { const { printWarehouseRequestByCategory } = useApp(); return <button onClick={() => void printWarehouseRequestByCategory('tab', { seen: null })}>late</button>; };
    renderWithApp(<><Late /><Toast /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [ALLOPURINOL]); fireCollection('lots', []);
    seedDoc('whRequestRounds/tab', { printedAt: Date.now() - 60000, printedBy: 'ทดสอบ Admin', lines: {}, sheetId: 's' });
    await user.click(screen.getByRole('button', { name: 'late' }));
    expect(await screen.findByText(/คุณออกใบไปแล้วเมื่อครู่ — กด “ดูใบ \/ พิมพ์ซ้ำ”/)).toBeInTheDocument();
    expect(getAllTransactionLogs().flatMap((x) => x.writes)).toEqual([]);
  });
  it('prints sheet-listed meds with no reqCategory, in sheet order, plus hand-fill rows for sheet lines that have no drug in the app', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    // deliberately fed in the opposite order of the sheet
    fireCollection('meds', [ALLOPURINOL, NOT_ON_SHEET, ACYCLOVIR]);
    await waitFor(() => expect(hasListener('lots')).toBe(true));
    fireCollection('lots', []);
    const before = vi.mocked(printModule.printPickListSheet).mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'print-tab' }));
    await waitFor(() => expect(vi.mocked(printModule.printPickListSheet).mock.calls.length).toBeGreaterThan(before));
    const call = vi.mocked(printModule.printPickListSheet).mock.calls[before]!;
    const rows = call[0];
    const named = (n: string) => rows.find((r) => r.name.startsWith(n))!;
    // not on the sheet (and no category of its own) → still excluded, as before
    expect(rows.some((r) => r.name === NOT_ON_SHEET.name)).toBe(false);
    // on the sheet → included with the sheet's order and warehouse code
    expect(named('Acyclovir')).toMatchObject({ order: 1, whCode: '1100002' });
    expect(named('ALLOPURINOL')).toMatchObject({ order: 3, whCode: '1100009' });
    // a sheet line no app drug matches → a hand-fill row (qty 0, its own note) in its sheet position
    const handFill = named('Levetiracetam');
    expect(handFill).toMatchObject({ qty: 0, order: 72, par: 60 });
    expect(handFill.note).toMatch(/ไม่มียานี้ในแอป/);
    // quantities come from the app's own par (ALLOPURINOL: parSub 600, nothing in substock → 600), not from the sheet's Max (2,500)
    expect(named('ALLOPURINOL').par).toBe(600);
    expect(named('ALLOPURINOL').qty).toBe(600);
    // header carries the round + today's date, and the sheet has the empty "อนุมัติ" column
    expect(call[2]).toMatch(/^พิมพ์วันที่ /);
    expect(call[7]).toMatchObject({ approveCol: true, series: expect.stringMatching(/^ประจำเดือน\S+ 25\d\d รอบที่ [12]$/), signers: [{ role: 'ผู้ขอเบิก' }, { role: 'ผู้จ่าย' }, { role: 'ผู้อนุมัติ' }, { role: 'ผู้รับของ' }] });
  });

  it('counts the shelf surplus (floor above Max) as supply: the quantity shrinks and the row says so, while the printed balance stays what lies in substock', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    // ALLOPURINOL: par 600 / shelf Max 100, but the shelf holds 350 → surplus 250, substock empty
    fireCollection('meds', [{ ...ALLOPURINOL, floor: 350 }]);
    await waitFor(() => expect(hasListener('lots')).toBe(true));
    fireCollection('lots', []);
    const before = vi.mocked(printModule.printPickListSheet).mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'print-tab' }));
    await waitFor(() => expect(vi.mocked(printModule.printPickListSheet).mock.calls.length).toBeGreaterThan(before));
    const row = vi.mocked(printModule.printPickListSheet).mock.calls[before]![0].find((r) => r.name.startsWith('ALLOPURINOL'))!;
    expect(row.curBalance).toBe(0);
    expect(row.qty).toBe(350); // 600 − 250, rounded to the usual step
    expect(row.note).toMatch(/หักบนชั้น 250/);
  });

  it('a drug set to have no substock while some still lies there: that rest is taken off and the row says so', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('lots')).toBe(true));
    fireCollection('meds', [{ ...ALLOPURINOL, noSubstock: true, parFloor: 600, floor: 100, packSize: 50 }]);
    fireCollection('lots', [{ id: 'l1', medId: 'M036', lotNo: 'X', qty: 150, exp: 0 }]);
    const before = vi.mocked(printModule.printPickListSheet).mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'print-tab' }));
    await waitFor(() => expect(vi.mocked(printModule.printPickListSheet).mock.calls.length).toBeGreaterThan(before));
    const row = vi.mocked(printModule.printPickListSheet).mock.calls[before]![0].find((r) => r.name.startsWith('ALLOPURINOL'))!;
    expect(row.note).toBe('หักที่ค้างใน substock 150');
    expect(row.qty).toBe(350); // 600 − 100 on the shelf − 150 left in the substock
  });
});

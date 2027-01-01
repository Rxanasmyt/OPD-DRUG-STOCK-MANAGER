// "ลงตามใบ": the lines of the printed sheet under their own numbers; what was picked is written in and saved once.
import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import RefillSheetScreen from './RefillSheetScreen';
import ConfirmDialog from '../components/ConfirmDialog';
import { useApp } from '../store/AppContext';
import { REVERSAL_PREFIX } from '../utils/returnReasons';
import { LATE_REFILL_REASON } from '../store/selectors';
import { sheetKey } from '../utils/refillSheet';
import { renderWithApp } from '../test-utils/renderWithApp';
import { fireCollection, getAllTransactionLogs, hasListener, seedCollection, seedDoc, signInAs } from '../test-utils/firebaseTestDouble';

const DAY = 86400000, at = Date.now() - 60000;
const med = (id: string, name: string, p = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 5000, parFloor: 1000, floorMin: 500, floor: 100, bin: 'A' + id, binSub: 'S' + id, packSize: 100, used30: 0, usedPrev30: 0, volatility: 1, route: 'oral', ...p });
const MEDS = [med('1', 'Alphadol'), med('2', 'Betadol'), med('3', 'Gammadol')];
const lot = (m: string, qty = 5000) => ({ id: 'lot' + m, medId: m, code: 'L' + m, lotNo: 'N' + m, qty, exp: Date.now() + 300 * DAY });
const line = (id: string, q = 900) => ({ id, q, h: 100, f: 5000, mn: 500, mx: 1000, g: 'oral' });
const SHEET = { at, by: 'ผู้พิมพ์', lines: [line('2'), line('3'), line('1')], none: [], direct: [], held: [] };
let app: ReturnType<typeof useApp>;
function Probe() { app = useApp(); return null; }
async function open(o: { sheets?: unknown[]; meds?: unknown[]; lots?: unknown[]; txs?: unknown[] } = {}) {
  seedDoc('meta/refillSheets', { sheets: o.sheets ?? [SHEET] });
  const meds = (o.meds ?? MEDS) as { id: string }[], lots = (o.lots ?? MEDS.map((m) => lot(m.id))) as { id: string }[];
  for (const m of meds) seedDoc('meds/' + m.id, m as never); for (const l of lots) seedDoc('lots/' + l.id, l as never);
  seedCollection('lots', lots as never);
  renderWithApp(<><Probe /><RefillSheetScreen /><ConfirmDialog /></>);
  await signInAs('u1', { role: 'tech', name: 'ผู้ลง', username: 'u' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  await act(async () => { fireCollection('meds', meds as never); fireCollection('lots', lots as never); fireCollection('txs', (o.txs ?? []) as never); });
}
const row = (n: number) => document.querySelector(`[data-line="${n}"]`) as HTMLElement;
const writes = () => getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.path.startsWith('meds/'));
const yes = async () => { fireEvent.click(await screen.findByTestId('review-yes')); };

describe('ลงตามใบ', () => {
  beforeEach(() => localStorage.clear());
  it('keeps the numbers of the printed sheet and fills nothing in beforehand', async () => {
    await open();
    await waitFor(() => expect(row(1)).toHaveTextContent('Betadol'));
    expect(row(2)).toHaveTextContent('Gammadol'); expect(row(3)).toHaveTextContent('Alphadol');
    expect(screen.getByTestId('sheet-done')).toHaveTextContent('0 / 3'); expect(screen.queryByTestId('sheet-bar')).toBeNull();
    expect(screen.getAllByRole('checkbox').every((c) => c.getAttribute('aria-checked') === 'false')).toBe(true);
  });
  it('saves what was ticked and what was written, remembers a full shelf, and leaves the rest', async () => {
    await open();
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(within(row(1)).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'หยิบจริง Gammadol' }));
    const plus = screen.getByRole('button', { name: 'เพิ่มจำนวน Gammadol' }); fireEvent.click(plus); fireEvent.click(plus);
    fireEvent.click(screen.getByRole('button', { name: 'ชั้นเต็มแล้ว' }));
    fireEvent.click(screen.getByTestId('sheet-save'));
    const q = await screen.findByTestId('save-review');
    expect(q).toHaveTextContent('2 รายการ'); expect(q).toHaveTextContent('9 กล่อง'); expect(q).toHaveTextContent('2 กล่อง · ชั้นเต็ม'); expect(q).toHaveTextContent('1 รายการ — ไม่บันทึก');
    expect(writes()).toHaveLength(0);
    await yes();
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map((w) => [w.path, w.data])).toEqual([['meds/2', { floor: 1000 }], ['meds/3', { floor: 300, shelfCap: 300 }]]);
    await waitFor(() => expect(screen.getByTestId('sheet-done')).toHaveTextContent('2 / 3'));
    expect(within(row(1)).queryByRole('checkbox')).toBeNull(); expect(screen.queryByTestId('sheet-bar')).toBeNull();
  });
  it('corrects a wrong shelf without leaving the sheet: a count that holds the picked boxes does not book them twice', async () => {
    await open();
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'หยิบจริง Betadol' }));
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'เพิ่มจำนวน Betadol' }));
    fireEvent.click(screen.getByRole('button', { name: 'แก้ยอดชั้น' }));
    const save = screen.getByTestId('sheet-count-save');
    fireEvent.change(screen.getByLabelText('นับได้กี่กล่อง Betadol'), { target: { value: '3' } }); fireEvent.change(screen.getByLabelText('นับได้กี่เม็ด Betadol'), { target: { value: '40' } });
    expect(save).toBeDisabled(); // before or after the refill: asked, not guessed
    fireEvent.click(screen.getByRole('button', { name: /นับหลังเติม/ }));
    fireEvent.click(save);
    const q = await screen.findByTestId('save-review'); expect(q).toHaveTextContent('นับได้ 340 รวมที่เพิ่งเติม 300'); await yes();
    await waitFor(() => expect(writes().map((w) => w.data['floor'])).toEqual([40]));
    seedDoc('meds/2', { ...MEDS[1], floor: 40 } as never);
    await act(async () => { fireCollection('meds', MEDS.map((m) => (m.id === '2' ? { ...m, floor: 40 } : m)) as never); });
    await waitFor(() => expect(screen.queryByTestId('sheet-count')).toBeNull());
    fireEvent.click(screen.getByTestId('sheet-save')); await yes();
    await waitFor(() => expect(writes().map((w) => w.data['floor'])).toEqual([40, 340]));
  });
  it('refuses a count smaller than what was just put up', async () => {
    await open();
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'หยิบจริง Betadol' })); fireEvent.click(screen.getByRole('button', { name: 'เพิ่มจำนวน Betadol' }));
    fireEvent.click(screen.getByRole('button', { name: 'แก้ยอดชั้น' }));
    fireEvent.change(screen.getByLabelText('นับได้กี่เม็ด Betadol'), { target: { value: '40' } }); fireEvent.click(screen.getByRole('button', { name: /นับหลังเติม/ }));
    expect(screen.getByTestId('sheet-count-save')).toBeDisabled(); expect(screen.getByTestId('sheet-count')).toHaveTextContent('น้อยกว่าที่เพิ่งเติม');
  });
  it('more picked than the app says the substock holds: the real pick stays written, and the substock is corrected in place', async () => {
    await open({ lots: [lot('1'), lot('2', 200), lot('3')] });
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'หยิบจริง Betadol' }));
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'เพิ่มจำนวน Betadol' }));
    expect(row(1)).toHaveTextContent('4 กล่อง'); expect(screen.getByTestId('sheet-save')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'ของจริงมีมากกว่า' }));
    fireEvent.change(screen.getByLabelText('นับได้กี่กล่อง Betadol'), { target: { value: '6' } }); fireEvent.click(screen.getByRole('button', { name: /นับหลังหยิบ/ }));
    fireEvent.click(screen.getByTestId('sheet-count-save'));
    const q = await screen.findByTestId('save-review'); expect(q).toHaveTextContent('นับได้ 1,000'); expect(q).toHaveTextContent('หลังหยิบออก 400'); await yes();
    await waitFor(() => expect(getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.path.startsWith('lots/')).length).toBeGreaterThan(0));
    await act(async () => { fireCollection('lots', [lot('1'), lot('2', 1000), lot('3')] as never); });
    await waitFor(() => expect(screen.getByTestId('sheet-save')).toBeEnabled());
  });
  it('a line refilled since the sheet, here or elsewhere, is done; once cancelled it is open again', async () => {
    const tx = { id: 't1', type: 'transfer_to_floor', medId: '2', name: 'Betadol', qty: 200, unit: 'เม็ด', by: 'คนอื่น', ts: at + 1000 };
    await open({ txs: [tx, { ...tx, id: 't0', medId: '1', ts: at - 1000 }] });
    await waitFor(() => expect(row(1)).toHaveTextContent('ลงแล้ว'));
    expect(within(row(1)).queryByRole('checkbox')).toBeNull(); expect(within(row(3)).getByRole('checkbox')).toBeTruthy(); // refilled before it was printed
    await act(async () => fireCollection('txs', [tx, { ...tx, id: 'x1', type: 'count', qty: -200, reason: REVERSAL_PREFIX + 'เติมผิด', note: '#t1 ยกเลิก', ts: at + 2000 }] as never));
    await waitFor(() => expect(within(row(1)).getByRole('checkbox')).toBeTruthy());
  });
  it('more than the substock holds is not sent', async () => {
    await open({ lots: [lot('1'), lot('2', 300), lot('3')] });
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(within(row(1)).getByRole('checkbox'));
    expect(row(1)).toHaveTextContent('substock ในแอปเหลือ 300 เม็ด'); expect(screen.getByTestId('sheet-save')).toBeDisabled();
  });
  it('what was written is still there after leaving the page', async () => {
    await open();
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(within(row(1)).getByRole('checkbox'));
    await waitFor(() => expect(localStorage.getItem('opd-refill-written-u1')).toContain('"2":900'));
  });
  it('a high-alert drug goes to the page that asks for its label, never straight to the shelf', async () => {
    await open({ meds: [MEDS[0], med('2', 'Betadol', { had: true }), MEDS[2]] });
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(within(row(1)).getByRole('checkbox'));
    fireEvent.click(screen.getByTestId('sheet-save'));
    await waitFor(() => expect(app.state.screen).toBe('tconfirm'));
    expect(app.state.cart).toEqual({ 2: 900 }); expect(writes()).toHaveLength(0);
  });
  it('nothing printed today: the sheet of this moment; nothing below Min: says so', async () => {
    await open({ sheets: [] });
    await waitFor(() => expect(row(3)).toHaveTextContent('Gammadol')); expect(screen.getByTestId('refill-sheet')).toHaveTextContent('ยอดเมื่อ');
  });
  it('nothing below Min and nothing printed: says so', async () => {
    await open({ sheets: [], meds: MEDS.map((m) => ({ ...m, floor: 900 })) });
    expect(await screen.findByText('วันนี้ไม่มียาที่ต่ำกว่า Min')).toBeTruthy();
  });

  // ---- found in the audit of 3.460.0 ----
  const tick = (n: number) => fireEvent.click(within(row(n)).getByRole('checkbox'));
  const txWrites = () => getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.path.startsWith('txs/'));
  const moved = (medId: string, p = {}) => ({ id: 'x' + medId, type: 'transfer_to_floor', medId, name: 'n', qty: 900, unit: 'เม็ด', by: 'คนอื่น', ts: Date.now(), ...p });
  it('a line another device saves while the question is open is left out, the rest is saved', async () => {
    await open(); await waitFor(() => expect(row(1)).toBeTruthy());
    tick(1); tick(2); fireEvent.click(screen.getByTestId('sheet-save')); await screen.findByTestId('save-review');
    await act(async () => { fireCollection('txs', [moved('2')] as never); });
    await yes();
    await waitFor(() => expect(writes().map((w) => w.path)).toEqual(['meds/3']));
    await waitFor(() => expect(app.state.toast).toContain('ไม่ลงซ้ำ'));
  });
  it('two devices that press at the same moment book a line once: the row has the same id on both', async () => {
    await open(); await waitFor(() => expect(row(1)).toBeTruthy());
    seedDoc('txs/' + sheetKey(at) + 'c2', moved('2', { id: undefined }) as never); // on the server, not yet in this device's list
    tick(1); tick(2); fireEvent.click(screen.getByTestId('sheet-save')); await yes();
    await waitFor(() => expect(writes().map((w) => w.path)).toEqual(['meds/3']));
    expect(txWrites().map((w) => w.path)).toEqual(['txs/' + sheetKey(at) + 'c3']);
  });
  it('a saved line that was cancelled can be saved again, under a new id', async () => {
    const id = sheetKey(at) + 'c2';
    await open({ txs: [moved('2', { id, ts: at - 5 * 60000 }), { id: 'z', type: 'count', medId: '2', name: 'n', qty: -900, unit: 'เม็ด', reason: REVERSAL_PREFIX + 'ผิด', note: '#' + id + ' · x', by: 'a', ts: Date.now() }] });
    seedDoc('txs/' + id, moved('2') as never);
    await waitFor(() => expect(within(row(1)).getByRole('checkbox')).toBeTruthy());
    tick(1); fireEvent.click(screen.getByTestId('sheet-save')); await yes();
    await waitFor(() => expect(txWrites().map((w) => w.path)).toEqual(['txs/' + sheetKey(at, 1) + 'c2']));
  });
  it('is not taken for done by a refill booked late with a HOSxP file, but is by a row of this sheet saved by a device whose clock is behind', async () => {
    await open({ txs: [moved('2', { reason: LATE_REFILL_REASON }), moved('3', { id: sheetKey(at) + 'c3', ts: at - 9 * 60000 })] });
    await waitFor(() => expect(screen.getByTestId('sheet-done')).toHaveTextContent('1 / 3'));
    expect(within(row(1)).getByRole('checkbox')).toBeTruthy(); expect(within(row(2)).queryByRole('checkbox')).toBeNull();
  });
  it('a batch past its expiry does not count as something to pick', async () => {
    await open({ lots: [lot('1'), { ...lot('2', 5000), exp: Date.now() - DAY }, lot('3')] });
    await waitFor(() => expect(row(1)).toHaveTextContent('lot หมดอายุ 5,000'));
    tick(1); expect(screen.getByTestId('sheet-save')).toBeDisabled(); expect(row(1)).toHaveTextContent('ที่ยังไม่หมดอายุ ในแอปเหลือ 0');
  });
  it('“เหลือเท่านั้น” never leaves an empty page once the last line is done', async () => {
    await open({ txs: [moved('2')] });
    await waitFor(() => expect(screen.getByTestId('hide-done')).toBeTruthy());
    fireEvent.click(screen.getByTestId('hide-done')); expect(document.querySelectorAll('[data-line]')).toHaveLength(2);
    await act(async () => { fireCollection('txs', ['1', '2', '3'].map((x) => moved(x)) as never); });
    expect(document.querySelectorAll('[data-line]')).toHaveLength(3);
  });
  it('a new sheet takes along what was written in the one it replaces', async () => {
    await open({ sheets: [] }); await waitFor(() => expect(row(1)).toBeTruthy());
    const name = /Alphadol|Betadol|Gammadol/.exec(row(2).textContent!)![0];
    tick(2); fireEvent.click(screen.getByTestId('sheet-now'));
    await waitFor(() => expect(screen.getByTestId('sheet-bar')).toHaveTextContent('1'));
    expect(screen.getByRole('checkbox', { name: new RegExp(name) })).toHaveAttribute('aria-checked', 'true');
  });
  it('a sheet printed meanwhile takes the place of one the page made itself, but not of one already written in', async () => {
    await open({ sheets: [] }); await waitFor(() => expect(row(1)).toBeTruthy());
    expect(screen.getByTestId('refill-sheet')).toHaveTextContent('ยอดเมื่อ');
    const again = async () => { seedDoc('meta/refillSheets', { sheets: [{ ...SHEET, at: Date.now() }] }); await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); };
    tick(1); await again(); await waitFor(() => expect(screen.getAllByRole('button', { name: /ใบพิมพ์|พิมพ์/ }).length).toBeGreaterThan(0));
    expect(screen.getByTestId('refill-sheet')).toHaveTextContent('ยอดเมื่อ');
    tick(1); await waitFor(() => expect(screen.getByTestId('refill-sheet')).toHaveTextContent('พิมพ์เมื่อ'));
  });
  it('a line found to be saved elsewhere opens again when that one is cancelled', async () => {
    await open(); await waitFor(() => expect(row(1)).toBeTruthy());
    tick(1); fireEvent.click(screen.getByTestId('sheet-save')); await screen.findByTestId('save-review');
    const t = { ...moved('2'), id: 'other1' }; await act(async () => { fireCollection('txs', [t] as never); }); await yes();
    await waitFor(() => expect(app.state.toast).toContain('ไม่ลงซ้ำ')); expect(writes()).toHaveLength(0);
    await act(async () => { fireCollection('txs', [t, { id: 'z', type: 'count', medId: '2', name: 'n', qty: -900, unit: 'เม็ด', reason: REVERSAL_PREFIX + 'ผิด', note: '#other1 · x', by: 'a', ts: Date.now() }] as never); });
    await waitFor(() => expect(within(row(1)).getByRole('checkbox')).toHaveAttribute('aria-checked', 'false'));
  });
  it('says so when a new sheet would be empty, and keeps the one on screen', async () => {
    await open({ meds: MEDS.map((m) => ({ ...m, floor: 1000 })) }); await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(screen.getByTestId('sheet-now'));
    expect(app.state.toast).toContain('ไม่มีใบใหม่'); expect(row(1)).toBeTruthy();
  });
  it('a full shelf of a high-alert drug is still remembered after the scan page', async () => {
    await open({ meds: MEDS.map((m) => (m.id === '2' ? { ...m, had: true } : m)) }); await waitFor(() => expect(row(1)).toBeTruthy());
    act(() => { app.addToCart({ '2': 300 }, ['2']); });
    await act(async () => { await app.commitTransfer(); });
    if (screen.queryByTestId('review-yes')) await yes();
    await waitFor(() => expect(writes().map((w) => w.data)).toEqual([{ floor: 400, shelfCap: 400 }]));
  });
  it('an error names the drug: no message of success covers it', async () => {
    await open(); await waitFor(() => expect(row(1)).toBeTruthy());
    seedCollection('lots', [lot('2', 100)] as never); seedDoc('lots/lot2', lot('2', 100) as never); // taken by someone else, not seen here yet
    tick(1); fireEvent.click(screen.getByTestId('sheet-save')); await yes();
    await waitFor(() => expect(app.state.toast).toContain('Betadol')); expect(writes()).toHaveLength(0);
    expect(within(row(1)).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  });
});

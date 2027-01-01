// The team's requisition day: check the room against the app, put it right, send one sheet; later compare what came with what was asked.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { updateDoc } from 'firebase/firestore';
import ReceiveScreen from '../screens/ReceiveScreen';
import ConfirmDialog from './ConfirmDialog';
import Toast from './Toast';
import { reqCategoryOf, sheetHandRows } from '../store/selectors';
import { useApp } from '../store/AppContext';
import type { Med } from '../types';
import * as printModule from '../utils/print';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import { signInAs, fireCollection, fireDoc, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';

vi.mock('../utils/print', async (orig) => ({ ...(await orig<typeof import('../utils/print')>()), printPickListSheet: vi.fn(() => true), printRequisitionCheckSheet: vi.fn(() => true) }));
const sheet = vi.mocked(printModule.printPickListSheet), check = vi.mocked(printModule.printRequisitionCheckSheet);
const now = Date.now(), DAY = 86400000;
const med = (id: string, name: string, o = {}) => ({ id, code: id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floorMin: 50, floor: 80, bin: 'F' + id, binSub: 'S' + id, noSubstock: false, reqCategory: 'liquid', packSize: 100, used30: 0, usedPrev30: 0, volatility: 0, lastSubCountTs: now - 9 * DAY, ...o });
const A = med('qa', 'Aaazole 10 mg'), B = med('qb', 'Bbbpril 5 mg');
const PREV = { printedAt: now - 20 * DAY, printedBy: 'x', lines: { qa: { qty: 500, curBalanceAtPrint: 0, receivedQty: 300 }, qb: { qty: 400, curBalanceAtPrint: 0 } } };
const writes = () => getAllTransactionLogs().flatMap((l) => l.writes);
const round = () => writes().filter((w) => w.path === 'whRequestRounds/liquid').pop()!.data as { sheetId: string; printedAt: number; lines: Record<string, { qty: number; carried?: number }> };
let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
async function open(meds = [A, B], prev: Record<string, unknown> | null = PREV, role = 'tech') {
  if (prev) seedDoc('whRequestRounds/liquid', prev);
  const lots = [{ id: 'la', medId: 'qa', qty: 400, lotNo: 'L' }];
  seedCollection('lots', []); lots.forEach((l) => seedDoc('lots/' + l.id, l)); meds.forEach((m) => seedDoc('meds/' + m.id, m));
  renderWithApp(<><Probe /><ReceiveScreen /><ConfirmDialog /><Toast /><SayYes /></>);
  await signInAs('u1', { role, name: 'ทดสอบ จพ.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', meds); fireCollection('lots', lots); fireCollection('pendingReceives', []);
  fireEvent.click(await screen.findByTestId('recv-tab-order'));
  document.querySelectorAll('details').forEach((d) => { if (d.dataset.testid === 'print-block') d.open = true; });
  await screen.findByTestId('req-liquid');
}
const row = (name: string) => sheet.mock.calls[sheet.mock.calls.length - 1]![0].find((r) => r.name.startsWith(name))!;

describe('requisition day', () => {
  beforeEach(() => { localStorage.clear(); sheet.mockClear(); check.mockClear(); });

  it('the check sheet records nothing and shows what lies in substock, not a sum with the shelf', async () => {
    await open([{ ...A, floor: 350 }, B]);
    fireEvent.click(within(screen.getByTestId('req-liquid')).getByRole('button', { name: 'หรือพิมพ์ใบตรวจนับ' }));
    expect(check.mock.calls[0]![0].find((r) => r.name === A.name)).toMatchObject({ qty: 400, bin: 'Sqa', shelf: false, counted: false });
    expect(writes()).toHaveLength(0); expect(sheet).not.toHaveBeenCalled();
  });

  it('the sheet can be read before it is issued: the same lines and quantities as the one that is printed, and looking records nothing', async () => {
    await open([A, B, { ...med('qc', 'Cccvir 1 mg'), lastSubCountTs: now, parSub: 0 }]);
    fireEvent.click(screen.getByTestId('req-issue-liquid')); await waitFor(() => expect(screen.getByTestId('issue-sheet')).toHaveTextContent('ค้างจากใบก่อน 2 ตัว'));
    fireEvent.click(screen.getByRole('checkbox', { name: /Bbbpril/ })); fireEvent.click(screen.getByTestId('issue-look'));
    const line = (id: string) => document.querySelector(`[data-req="${id}"]`) as HTMLElement;
    expect(line('qa')).toHaveTextContent('600'); expect(line('qb')).toHaveTextContent('600'); expect(line('qa')).toHaveTextContent('ยังไม่ได้นับยืนยัน');
    expect(line('qc')).toBeNull(); expect(screen.getByTestId('req-view-mark')).toHaveTextContent('2');
    fireEvent.click(screen.getByTestId('req-view-all')); expect(line('qc')).not.toHaveTextContent('ยังไม่ได้นับยืนยัน');
    fireEvent.change(screen.getByLabelText('หายาในใบขอเบิก'), { target: { value: 'cccv' } }); expect(line('qa')).toBeNull(); expect(line('qc')).toBeTruthy();
    expect(writes()).toHaveLength(0); expect(sheet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'กลับ' })); expect(screen.getByRole('checkbox', { name: /Bbbpril/ })).toBeChecked(); // what was ticked is still ticked
    fireEvent.click(screen.getByTestId('issue-look')); fireEvent.click(screen.getByTestId('issue-go'));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(row('Aaa').qty).toBe(600); expect(row('Bbb').qty).toBe(600); expect(round().lines).toMatchObject({ qa: { qty: 600 }, qb: { qty: 1000, carried: 400 } });
  });

  it('an issued sheet opens as it was printed, with what has come of each drug', async () => {
    const at = now - 3600000, rows = [{ id: 'qa', bin: 'S1', name: 'Aaazole', strength: '10 mg', unit: 'เม็ด', par: 1000, curBalance: 400, qty: 600 }, { id: 'qb', bin: 'S2', name: 'Bbbpril', strength: '5 mg', unit: 'เม็ด', par: 1000, curBalance: 0, qty: 1000 }];
    seedDoc('whRequests/liquid-1', { category: 'liquid', printedAt: at, printedBy: 'x', sheet: JSON.stringify({ rows, held: [], heading: 'ใบทดสอบ', sub: '', dated: true }) });
    await open([A, B], { printedAt: at, printedBy: 'x', sheetId: 'liquid-1', lines: { qa: { qty: 600, curBalanceAtPrint: 400, receivedQty: 600 }, qb: { qty: 1000, curBalanceAtPrint: 0, receivedQty: 300 } } });
    fireEvent.click(await screen.findByTestId('req-look-liquid'));
    await screen.findByText('ใบทดสอบ');
    expect(within(document.querySelector('[data-req=qa]') as HTMLElement).getByLabelText('ได้ครบ')).toBeTruthy();
    fireEvent.click(screen.getByTestId('req-view-mark')); expect(document.querySelector('[data-req=qa]')).toBeNull(); expect(document.querySelector('[data-req=qb]')).toHaveTextContent('300');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'พิมพ์ซ้ำใบเดิม' })); await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1)); expect(writes()).toHaveLength(0);
  });

  it('a drug whose old goods are still on their way is complete only when those have come too', async () => {
    const at = now - 3600000, rows = [{ id: 'qa', bin: 'S1', name: 'Aaazole', strength: '10 mg', unit: 'เม็ด', par: 1000, curBalance: 400, qty: 600 }, { id: 'qb', bin: 'S2', name: 'Bbbpril', strength: '5 mg', unit: 'เม็ด', par: 1000, curBalance: 600, qty: 0 }];
    seedDoc('whRequests/liquid-1', { category: 'liquid', printedAt: at, printedBy: 'x', sheet: JSON.stringify({ rows, held: [], heading: 'ใบทดสอบ', sub: '', dated: true }) });
    await open([A, B], { printedAt: at, printedBy: 'x', sheetId: 'liquid-1', lines: { qa: { qty: 1000, carried: 400, curBalanceAtPrint: 400, receivedQty: 600 }, qb: { qty: 400, carried: 400, curBalanceAtPrint: 600, receivedQty: 0 } } });
    expect(await screen.findByTestId('req-got-liquid')).toHaveTextContent('ครบ 0/2');
    fireEvent.click(screen.getByTestId('req-look-liquid')); await screen.findByText('ใบทดสอบ');
    fireEvent.click(screen.getByTestId('req-view-mark')); expect(screen.getByTestId('req-view-mark')).toHaveTextContent('ยังไม่ครบ 2'); // the desk and the sheet say the same
    expect(document.querySelector('[data-req=qa]')).toHaveTextContent('600'); expect(screen.queryByLabelText('ได้ครบ')).toBeNull();
  });

  it('another device issues the sheet while this one is reading the preview: it says so there', async () => {
    await open([A, B], null);
    fireEvent.click(screen.getByTestId('req-issue-liquid')); await waitFor(() => screen.getByTestId('issue-look')); fireEvent.click(screen.getByTestId('issue-look'));
    expect(screen.getByRole('dialog')).not.toHaveTextContent('แทนใบนั้น');
    seedDoc('whRequestRounds/liquid', { printedAt: now - 1000, printedBy: 'อีกเครื่อง', lines: { qa: { qty: 600, curBalanceAtPrint: 0 } } });
    await act(async () => { await app.refreshWhRequested(true); });
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('แทนใบนั้น'));
  });

  it('from the preview to the count of one drug and back: its line is open, and what was ticked is still ticked, once', async () => {
    await open(); fireEvent.click(screen.getByTestId('req-issue-liquid')); await waitFor(() => screen.getByRole('checkbox', { name: /Bbbpril/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Bbbpril/ })); fireEvent.click(screen.getByTestId('issue-look')); fireEvent.click(screen.getByRole('button', { name: /^นับ Aaazole/ }));
    expect(app.state.screen).toBe('reqcount'); expect(app.state.reqCountMed).toBe('qa');
    const again = async () => { fireEvent.click(screen.getByRole('button', { name: 'ปิด' })); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); fireEvent.click(screen.getByTestId('req-issue-liquid')); return screen.findByRole('checkbox', { name: /Bbbpril/ }); };
    fireEvent.click(screen.getByRole('button', { name: 'กลับ' })); expect(await again()).toBeChecked(); expect(await again()).not.toBeChecked();
  });

  it('after a check print the issued sheet still says what the OLD sheet owes; the new one asks for the full shortage and replaces it', async () => {
    await open();
    fireEvent.click(within(screen.getByTestId('req-liquid')).getByRole('button', { name: 'หรือพิมพ์ใบตรวจนับ' }));
    fireEvent.click(screen.getByTestId('req-issue-liquid'));
    await waitFor(() => expect(screen.getByTestId('issue-sheet')).toHaveTextContent('ค้างจากใบก่อน 2 ตัว'));
    expect(screen.getByTestId('issue-sheet')).toHaveTextContent('ยังไม่ได้นับยืนยัน 2 จาก 2 ตัว');
    fireEvent.click(screen.getByTestId('issue-go'));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(row('Aaa')).toMatchObject({ curBalance: 400, qty: 600, carryOver: 200 }); expect(row('Bbb')).toMatchObject({ qty: 1000, carryOver: 400 });
    expect(sheet.mock.calls[0]![7]!.banner).toMatch(/ใบนี้แทนใบขอเบิกรอบก่อนทั้งหมด/);
    expect(round().lines).toMatchObject({ qa: { qty: 600 }, qb: { qty: 1000 } });
    expect(writes().find((w) => w.path === 'whRequests/liquid-' + PREV.printedAt)!.data).toMatchObject({ asked: 2, full: 0, part: 1, sheet: '' }); // the old one is kept, closed
    expect(writes().find((w) => w.path === 'whRequests/' + round().sheetId)!.data.sheet).toContain('Aaazole');
  });

  it('from 3 days before the next round, the room can be counted for it although this round is already sent', async () => {
    const at = (iso: string) => Date.parse(iso + 'T09:00:00+07:00');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const sent = { printedAt: at('2026-12-15'), printedBy: 'x', lines: { qa: { qty: 100, curBalanceAtPrint: 0 } } };
      vi.setSystemTime(at('2027-01-02')); await open([A, B], sent);
      await waitFor(() => expect(screen.getByTestId('req-liquid')).toHaveTextContent('พิมพ์แล้ว ยังไม่ส่ง'));
      expect(screen.getByTestId('req-early-liquid')).toHaveTextContent('นับล่วงหน้ารอบ 04 ม.ค. 70');
      fireEvent.click(screen.getByTestId('req-early-liquid'));
      expect(app.state.screen).toBe('reqcount');
    } finally { vi.useRealTimers(); }
  });

  it('leaves a drug that comes in a large container for writing by hand, and shows a box larger than Max before the sheet goes out', async () => {
    const oil = med('M387', 'OLIVE OIL 30 ml. ขวด', { unit: 'ขวด', noSubstock: true, parFloor: 21, floor: 0 });
    const syrup = med('qs', 'Syrupine 100 mg/5ml ขวด', { unit: 'ขวด', noSubstock: true, parFloor: 39, floor: 4, packSize: 500 });
    await open([oil, syrup], null);
    fireEvent.click(within(screen.getByTestId('req-liquid')).getByRole('button', { name: 'หรือพิมพ์ใบตรวจนับ' }));
    expect(check.mock.calls[0]![0].find((r) => r.name === 'OLIVE OIL')).toMatchObject({ qty: null, unit: 'ขวด (450 ml)' }); // the container to count, not the 30 ml bottle
    fireEvent.click(screen.getByTestId('req-issue-liquid'));
    expect(await screen.findByTestId('issue-bigbox')).toHaveTextContent('1 กล่องใหญ่กว่า Max 1 ตัว — ดูว่าขนาดกล่องถูกไหมSyrupine 100 mg/5ml ขวดขาด 35 · ขอ 1 กล่อง (500 ขวด)');
    fireEvent.click(screen.getByTestId('issue-go'));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(row('OLIVE')).toMatchObject({ hand: true, qty: 0, par: 1, unit: 'ขวด (450 ml)' }); expect(row('OLIVE').curBalance).toBeUndefined();
    expect(row('Syrupine')).toMatchObject({ qty: 500, boxes: 1 }); // the warehouse hands over full boxes
    expect(Object.keys(round().lines)).toEqual(['qs']); // nothing is "still owed" for a line the app did not work out
  });

  it('a drug the warehouse says is on its way is not asked for again, but is still expected', async () => {
    await open();
    fireEvent.click(screen.getByTestId('req-issue-liquid'));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Bbbpril/ }));
    fireEvent.click(screen.getByTestId('issue-go'));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(row('Bbb').qty).toBe(600); expect(row('Bbb').note).toMatch(/กำลังส่งมา 400/);
    expect(round().lines.qb).toMatchObject({ qty: 1000, carried: 400 });
  });

  it('writes nothing over a sheet another device issued meanwhile', async () => {
    await open(); fireEvent.click(screen.getByTestId('req-issue-liquid')); await screen.findByText(/ค้างจากใบก่อน/);
    seedDoc('whRequestRounds/liquid', { ...PREV, printedAt: now - 1000 });
    fireEvent.click(screen.getByTestId('issue-go'));
    await screen.findByText(/มีคนออกใบหมวดนี้ไปก่อนแล้ว/);
    expect(sheet).not.toHaveBeenCalled(); expect(writes().some((w) => w.path.startsWith('whRequest'))).toBe(false);
  });

  it('an issued sheet is printed again as it was, without touching what has been received', async () => {
    const body = { rows: [{ bin: 'S', name: 'Kept row', qty: 7, unit: 'เม็ด' }], heading: 'ใบขอเบิก', sub: 'รอบที่ 1', held: [] };
    seedDoc('whRequests/s1', { category: 'liquid', printedAt: now - 1000, printedBy: 'ก', sheet: JSON.stringify(body) });
    await open([A, B], { ...PREV, printedAt: now - 1000, sheetId: 's1' });
    fireEvent.click(await screen.findByTestId('req-look-liquid')); fireEvent.click(await screen.findByRole('button', { name: 'พิมพ์ซ้ำใบเดิม' }));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(sheet.mock.calls[0]![0]).toEqual(body.rows); expect(sheet.mock.calls[0]![2]).toMatch(/^สำเนา ออกใบเมื่อ/);
    expect(writes()).toHaveLength(0);
  });

  it('a copy names the round as it stands now, in case it was put right after printing', async () => {
    seedDoc('whRequests/s1', { category: 'liquid', printedAt: now - 1000, printedBy: 'ก', period: '2026-11-2', sheet: JSON.stringify({ rows: [], heading: 'ใบขอเบิก', dated: true, sub: 'นับแล้ว', held: [] }) });
    await open([A, B], { ...PREV, printedAt: now - 1000, sheetId: 's1' });
    fireEvent.click(await screen.findByTestId('req-look-liquid')); fireEvent.click(await screen.findByRole('button', { name: 'พิมพ์ซ้ำใบเดิม' }));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    expect(sheet.mock.calls[0]![7]).toMatchObject({ series: 'ประจำเดือนพฤศจิกายน 2569 รอบที่ 2' }); expect(sheet.mock.calls[0]![2]).toMatch(/^สำเนา ออกใบเมื่อ .* โดย ก · นับแล้ว$/);
  });

  it('opens the check sheet of its category on a page of its own', async () => {
    await open([A, med('qc', 'Cccsyrup 60 ml', { noSubstock: true, floor: 12 })]);
    fireEvent.click(screen.getByTestId('req-count-liquid')); expect(app.state.screen).toBe('reqcount'); expect(app.state.reqCountCat).toBe('liquid');
  });

  it('decides on what is owed now, not on a copy read before the last delivery', async () => {
    await open();
    seedDoc('whRequestRounds/liquid', { ...PREV, lines: { ...PREV.lines, qa: { ...PREV.lines.qa, receivedQty: 500 } } });
    fireEvent.click(screen.getByTestId('req-issue-liquid'));
    await waitFor(() => expect(screen.getByTestId('issue-sheet')).toHaveTextContent('ค้างจากใบก่อน 1 ตัว'));
  });

  it('writes a line by hand only while the app cannot fill it in', () => {
    const lev = med('ql', 'Levetiracetam 500 mg. เม็ด') as unknown as Med, terra = { ...med('M492', 'Terramycin'), active: false, reqCategory: undefined } as unknown as Med;
    const names = (ms: Med[]) => sheetHandRows(ms).map((r) => r.name.split(' ')[0]!.toLowerCase() + (r.off ? ' off' : ''));
    expect(names([])).toEqual(['levetiracetam', 'terramycin', 'povidine', 'ลูกประคบสมุนไพร', 'bemiparin']);
    expect(names([lev, terra, med('qx', 'Bemiparin 5,000 IU') as unknown as Med])).toEqual(['terramycin off', 'povidine', 'ลูกประคบสมุนไพร', 'bemiparin']);
    expect(names([{ ...terra, active: true }])).not.toContain('terramycin'); expect(reqCategoryOf(terra)).toBe('external');
  });

  it('prints the four names an admin has set, on the sheet and on its copy, and leaves the line open when there is none', async () => {
    await open([A, B], PREV, 'admin');
    fireDoc('meta/settings', { reqSigners: { request: 'นางสาวตัวอย่าง หนึ่ง', issue: 'นายตัวอย่าง สอง' } });
    const box = screen.getByTestId('req-signers'); await waitFor(() => expect(box).toHaveTextContent('ผู้ขอเบิกนางสาวตัวอย่าง หนึ่ง'));
    fireEvent.click(within(box).getByRole('button', { name: 'แก้ชื่อ' }));
    fireEvent.change(within(box).getByLabelText('ผู้อนุมัติ'), { target: { value: '  นายตัวอย่าง สาม ' } });
    fireEvent.click(within(box).getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(vi.mocked(updateDoc).mock.calls.some((c) => JSON.stringify(c[1]) === JSON.stringify({ reqSigners: { request: 'นางสาวตัวอย่าง หนึ่ง', issue: 'นายตัวอย่าง สอง', approve: 'นายตัวอย่าง สาม' } }))).toBe(true));
    fireEvent.click(screen.getByTestId('req-issue-liquid')); fireEvent.click(await screen.findByTestId('issue-go'));
    await waitFor(() => expect(sheet).toHaveBeenCalledTimes(1));
    const want = [{ role: 'ผู้ขอเบิก', name: 'นางสาวตัวอย่าง หนึ่ง' }, { role: 'ผู้จ่าย', name: 'นายตัวอย่าง สอง' }, { role: 'ผู้อนุมัติ', name: '' }, { role: 'ผู้รับของ', name: '' }];
    expect(sheet.mock.calls[0]![7]!.signers).toEqual(want);
    expect(JSON.parse(String(writes().find((w) => w.path === 'whRequests/' + round().sheetId)!.data.sheet)).signers).toEqual(want);
  });

  it('names what came short, what never came and what nobody asked for', async () => {
    const D = med('qd', 'Dddcillin 1 mg', { whCode: '9200004' });
    await open([{ ...A, whCode: '9200001' } as typeof A, B, D]);
    const csv = 'ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099009\n9200001,Aaazole 10mg,1 X 100,50.00,50.00,25/5/2572,X,L1,6\n9200004,Dddcillin 1mg,2 X 100,50.00,100.00,25/5/2572,X,L2,6\nรายการรวม,2,รายการ,มูลค่ารวม,150.00';
    const f = new File([csv], 's.csv'); Object.defineProperty(f, 'arrayBuffer', { value: async () => { const u = new TextEncoder().encode(csv); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); } });
    fireEvent.click(screen.getByTestId('recv-tab-in'));
    fireEvent.change(screen.getByTestId('slip-file'), { target: { files: [f] } });
    await screen.findByTestId('wh-slip');
    const cmp = await screen.findByTestId('slip-compare');
    expect(cmp).toHaveTextContent('ครบ 0 · ไม่ครบ 1 · ไม่ได้ขอ 1 · ขอแล้วไม่มา 1');
    expect(cmp).toHaveTextContent('Aaazole 10 mgค้างส่ง 200 · ใบนี้ 100 · ขาด 100 เม็ด'); expect(cmp).toHaveTextContent('Bbbpril 5 mgค้างส่ง 400');
    expect(screen.getByText('0/2')).toBeInTheDocument(); fireEvent.click(screen.getByTestId('slip-seen-all')); expect(screen.getByText('2/2')).toBeInTheDocument();
  });
});

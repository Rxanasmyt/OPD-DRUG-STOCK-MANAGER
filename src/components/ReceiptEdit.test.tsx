// The sheet behind "แก้ไข" and the lists it opens from: what it says before anybody saves, and what the lists show afterwards.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDocs } from 'firebase/firestore';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import RecentMoves from '../screens/RecentMoves';
import { UnacceptedTab } from '../screens/UnacceptedTab';
import { signInAs, fireCollection, hasListener, seedCollection, getAllTransactionLogs, seedDoc } from '../test-utils/firebaseTestDouble';
import { expLabel, hhmmBkk, thDate } from '../utils/format';
import { editedReason } from '../utils/receiptEdit';

type Row = Record<string, unknown> & { id: string };
let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const EXP = Date.UTC(new Date().getUTCFullYear() + 2, 4, 31), HOUR = 3600000, T = Date.now() - HOUR;
const med = (id = 'a', o = {}): Row => ({ id, code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 50, bin: 'A1', used30: 0, usedPrev30: 0, packSize: 100, ...o });
const note = (o = '') => 'ใบเบิก 7099001 · lot L1 exp ' + expLabel(EXP) + ' · ใบคลัง 1' + o;
const receipt = (o = {}): Row => ({ id: 'r1', type: 'receive_from_central', name: 'ยา a', medId: 'a', qty: 1000, unit: 'เม็ด', by: 'ทดสอบ', ts: T, from: 'คลังยาใหญ่', to: 'substock', note: note(), ...o });
const waits = (o = {}): Row => ({ id: 'r1', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: 1000, settled: 0, open: true, slip: '7099001', lotNo: 'L1', txId: 'r1', ts: T, by: 'ทดสอบ', ...o });
async function boot(ui: JSX.Element, o: { txs?: Row[]; lots?: Row[]; advances?: Row[]; meds?: Row[] } = {}, role = 'pharm') {
  const w = { meds: [med(), med('b')], floorLots: [], lots: [{ id: 'l1', medId: 'a', lotNo: 'L1', exp: EXP, qty: 1000 }], txs: [receipt()], advances: [], ...o } as Record<string, Row[]>;
  for (const [k, v] of Object.entries(w)) { seedCollection(k, v as never); for (const { id, ...d } of v) seedDoc(k + '/' + id, d as never); }
  renderWithApp(<><Probe />{ui}<SayYes /></>); await signInAs('u1', { role, name: 'ทดสอบ', username: 'test' } as never);
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { for (const k of ['meds', 'lots', 'floorLots', 'txs']) if (hasListener(k)) fireCollection(k, w[k] as never); });
  await act(async () => { await app.refreshAdvances(); });
}
const openList = async () => { fireEvent.click(await screen.findByRole('button', { name: /รับเข้าล่าสุดของฉัน/ })); };
const sheet = async (name = 'แก้ไขรับเข้า ยา a') => { fireEvent.click(await screen.findByRole('button', { name })); return within(await screen.findByTestId('receipt-edit')); };
const result = () => screen.getByTestId('receipt-edit-result').textContent!.replace(/\s+/g, ' ');
/** `v` units, typed as boxes of 100 and what is over */
const type = (v: string) => { const [box, loose] = [...screen.getByTestId('receipt-edit').querySelectorAll('.bq input')] as HTMLInputElement[], n = Number(v); fireEvent.change(box!, { target: { value: String(Math.floor(n / 100)) } }); fireEvent.change(loose!, { target: { value: n % 100 ? String(n % 100) : '' } }); };
const save = () => screen.getByRole('button', { name: 'บันทึกการแก้ไข' });

beforeEach(() => { localStorage.clear(); });

describe('หน้าแก้ไขรายการรับเข้า', () => {
  it('says which line it is and what saving will do, and only saves a change', async () => {
    await boot(<RecentMoves kind="receive" />); await openList(); const s = await sheet();
    expect(s.getByText(/^รับเข้า/)).toHaveTextContent('ใบเบิก 7099001 · lot L1 · โดย ทดสอบ'); expect(s.getByText('ลงไว้ 10 กล่อง × 100 = 1,000 เม็ด')).toBeInTheDocument();
    expect(save()).toBeDisabled(); expect(s.getByRole('button', { name: 'ผ่านตรวจรับแล้ว' })).toHaveAttribute('aria-pressed', 'true');
    type('100'); expect(result()).toBe('ยอดใน substock 1,000 → 100 เม็ด (ลด 900)ยอดค้างส่งในใบขอเบิกและสมุดรับยาแก้ตามให้เอง'); expect(save()).toBeEnabled();
    type('1200'); expect(result()).toContain('1,000 → 1,200 เม็ด (เพิ่ม 200)');
    type('0'); expect(result()).toContain('ให้กด “ยกเลิก” แทน'); expect(save()).toBeDisabled();
    type('1000'); expect(save()).toBeDisabled();
    fireEvent.click(s.getByRole('button', { name: 'ยังไม่ผ่านตรวจรับ' })); expect(result()).toBe('ยอดใน substock ไม่เปลี่ยน'); expect(save()).toBeEnabled();
    const n = getAllTransactionLogs().length; await act(async () => { fireEvent.click(save()); });
    await waitFor(() => expect(screen.queryByTestId('receipt-edit')).toBeNull());
    expect(getAllTransactionLogs().slice(n).flatMap((l) => l.writes).filter((w) => w.path.startsWith('txs/'))).toEqual([]);
  });
  it('part of it is on the shelf: how far down it can go, and the way to the count', async () => {
    await boot(<RecentMoves kind="receive" />, { lots: [{ id: 'l1', medId: 'a', lotNo: 'L1', exp: EXP, qty: 300 }] }); await openList(); const s = await sheet();
    expect(s.queryByRole('button', { name: 'ไปนับสต็อกยานี้' })).toBeNull();
    type('700'); expect(result()).toContain('300 → 0 เม็ด'); expect(save()).toBeEnabled();
    type('600'); expect(result()).toContain('แก้ต่ำกว่า 700 ไม่ได้'); expect(save()).toBeDisabled(); expect(screen.getByTestId('receipt-edit-result')).toHaveAttribute('data-stop', '1');
    fireEvent.click(s.getByRole('button', { name: 'ไปนับสต็อกยานี้' })); await waitFor(() => expect(app.state.screen).toBe('count')); expect(screen.queryByTestId('receipt-edit')).toBeNull();
  });
  it('counted since: only the record changes, and it says when the count was', async () => {
    const at = T + 1800000;
    await boot(<RecentMoves kind="receive" />, { txs: [receipt(), { id: 'c', type: 'count', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: -5, loc: 'substock', reason: 'นับสต็อก', ts: at, by: 'x' }] }); await openList(); await sheet();
    type('100'); expect(result()).toContain('ยอดใน substock ไม่เปลี่ยน — นับ substock หลังรับเข้าแล้วเมื่อ ' + thDate(at) + ' ' + hhmmBkk(at) + ' น.'); expect(save()).toBeEnabled();
  });
  it('the shelf was put right by hand since: asked first, and only then can it be saved', async () => {
    await boot(<RecentMoves kind="receive" />, { meds: [med('a', { noSubstock: true, floor: 1000 })], lots: [], txs: [receipt({ to: 'floor' }), { id: 'j', type: 'adjust', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: -900, ts: T + 1000, by: 'x', reason: 'ปรับยอด' }] });
    await openList(); const s = await sheet();
    expect(s.queryByText(/มีการปรับยอดยานี้ไปแล้ว/)).toBeNull(); type('100'); expect(s.getByText(/มีการปรับยอดยานี้ไปแล้ว/)).toHaveTextContent('-900 เม็ด'); expect(save()).toBeDisabled();
    fireEvent.click(s.getByRole('button', { name: 'ยอดถูกอยู่แล้ว' })); expect(result()).toContain('ยอดในหน้างานไม่เปลี่ยน'); expect(save()).toBeEnabled();
    fireEvent.click(s.getByRole('button', { name: 'ปรับยอดด้วย' })); expect(result()).toContain('ยอดในหน้างาน 1,000 → 100 เม็ด');
  });
  it('set against a real slip: no fields, the reason instead', async () => {
    await boot(<RecentMoves kind="receive" />, { advances: [waits({ settled: 400 })] }); await openList(); const s = await sheet();
    expect(result()).toContain('หักกับใบจริงหรือคืนไปแล้ว 400 เม็ด'); expect(s.queryByText('การตรวจรับของคลัง')).toBeNull(); expect(screen.queryByRole('button', { name: 'บันทึกการแก้ไข' })).toBeNull();
  });
  it('a row this device has already: everything is read at once; one from the goods-in book only: in two steps', async () => {
    const real = vi.mocked(getDocs).getMockImplementation()!, first = async (id: string) => { const gates: (() => void)[] = []; vi.mocked(getDocs).mockImplementation(((q: never) => new Promise((ok) => { gates.push(() => ok(real(q))); })) as never); let f: unknown; act(() => { void app.loadReceipt(id).then((x) => { f = x; }); }); const n = gates.length; for (let k = 0; k < 2; k++) await act(async () => { gates.splice(0).forEach((g) => g()); await new Promise((ok) => setTimeout(ok, 0)); }); vi.mocked(getDocs).mockImplementation(real as never); return [n, !!f]; };
    await boot(<RecentMoves kind="receive" />); expect(await first('r1')).toEqual([4, true]);
    seedCollection('txs', [receipt(), receipt({ id: 'old' })] as never); expect(await first('old')).toEqual([1, true]);
  });
  it('no connection: says so, and tries again', async () => {
    await boot(<RecentMoves kind="receive" />); await openList(); vi.mocked(getDocs).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'แก้ไขรับเข้า ยา a' })); fireEvent.click(await screen.findByRole('button', { name: 'ลองใหม่' })); expect(await screen.findByTestId('receipt-edit')).toBeInTheDocument();
  });
});

describe('รายการที่ปุ่มอยู่', () => {
  it('the corrected line stands in the place of the wrong one, in its own slip and at its own time', async () => {
    const other = receipt({ id: 'r2', medId: 'b', name: 'ยา b' }), at = Date.now();
    await boot(<RecentMoves kind="receive" />, { txs: [receipt(), other,
      { id: 'r1x', type: 'count', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: -1000, loc: 'substock', ts: at - 1, by: 'ทดสอบ', reason: '↩ ยกเลิกรายการคืน · รับเข้า', note: '#r1 · ยกเลิกรับเข้า (แก้จำนวนเป็น 100)' },
      receipt({ id: 'r1e', qty: 100, ts: at, reason: editedReason(T), note: note(' · รับล่วงหน้า รอใบจริง · แก้จาก 1,000 เม็ด') })], advances: [waits({ id: 'r1e', txId: 'r1e', qty: 100 })] });
    await openList(); fireEvent.click(within(await screen.findByTestId('recent-slip')).getAllByRole('button')[0]!);
    const lines = [...document.querySelectorAll('.rt-row-main')].map((r) => r.textContent); expect(lines).toHaveLength(2);
    expect(lines.find((t) => t!.includes('ยา a'))).toContain(hhmmBkk(T) + ' น. · รับเข้า 100 เม็ด · แก้จาก 1,000 เม็ด · รอตรวจรับ'); expect(screen.getAllByRole('button', { name: /^แก้ไขรับเข้า/ })).toHaveLength(2);
  });
  it('a refill has no "แก้ไข", only "ยกเลิก"', async () => {
    await boot(<RecentMoves kind="transfer" />, { txs: [{ id: 't', type: 'transfer_to_floor', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: 10, ts: T, by: 'ทดสอบ', note: 'FEFO: ' + 'L1 ×10' }] });
    fireEvent.click(await screen.findByRole('button', { name: /เติมหน้างานล่าสุดของฉัน/ })); expect(screen.queryByRole('button', { name: /^แก้ไข/ })).toBeNull(); expect(screen.getByRole('button', { name: /เติมหน้างานล่าสุดของฉัน/ })).toHaveTextContent('ลงผิด กด “ยกเลิก” ได้ที่นี่');
  });
  it('goods that wait for their slip: "แก้ไข" opens the same sheet, not once part of them is settled', async () => {
    await boot(<UnacceptedTab onAttach={() => {}} />, { advances: [waits(), waits({ id: 'w2', txId: 'r2', medId: 'b', name: 'ยา b', settled: 10 })], txs: [receipt(), receipt({ id: 'r2', medId: 'b', name: 'ยา b' })] });
    fireEvent.click(await screen.findByRole('tab', { name: 'ตามใบ' })); expect(within(await screen.findByTestId('una-slip')).getAllByRole('button', { name: /^ตรวจรับแล้ว / })).toHaveLength(2);
    const b = await screen.findAllByRole('button', { name: /^แก้ไข / }); expect(b).toHaveLength(1); fireEvent.click(b[0]!);
    const s = within(await screen.findByTestId('receipt-edit')); expect(s.getByText('ยา a')).toBeInTheDocument(); expect(s.getByRole('button', { name: 'ยังไม่ผ่านตรวจรับ' })).toHaveAttribute('aria-pressed', 'true');
  });
});

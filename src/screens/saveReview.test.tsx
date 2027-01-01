// Owner's request, Jan 2027: pressing save asks first, and the question says exactly what is being entered.
import { describe, it, expect } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { fireAuth, fireCollection, getAllTransactionLogs, hasListener, seedCollection, seedDoc, signInAs } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';
import { entered, receiveReview } from '../utils/saveReview';
import TransferScreen from './TransferScreen';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const A = asMedId('a');
const MED = { id: 'a', code: 'MED-a', name: 'ยาเอ 10 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 300, floor: 40, bin: 'A1', binSub: 'S1', packSize: 100, used30: 300, usedPrev30: 300, route: 'oral', wards: ['opd'] };
async function boot(med: object = {}) {
  const m = { ...MED, ...med }, lot = { id: '1', code: 'L1', medId: 'a', qty: 500, loc: 'x' };
  renderWithApp(<><Probe /><TransferScreen /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', [m]); fireCollection('lots', [lot]); fireCollection('floorLots', []); fireCollection('txs', []); });
  seedDoc('meds/a', m); seedDoc('lots/1', lot); seedCollection('lots', [lot]);
}
const rows = () => getAllTransactionLogs().flatMap((t) => t.writes).filter((w) => w.path.startsWith('txs/'));
const box = () => screen.findByTestId('save-review');
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('the question before a save', () => {
  it('a refill: drug, boxes, units and both balances; nothing is written until the answer, and going back keeps what was put in', async () => {
    await boot(); act(() => app.setCartQty(A, '100'));
    fireEvent.click(await screen.findByTestId('card-save'));
    const q = await box();
    expect(q).toHaveTextContent('เติมชั้นหน้างาน ถูกต้องไหม?'); expect(q).toHaveTextContent(/ยาเอ/);
    expect(within(q).getByText('1 กล่อง')).toBeInTheDocument(); expect(within(q).getByText('= 100 เม็ด')).toBeInTheDocument();
    expect(q).toHaveTextContent('substock500→400'); expect(q).toHaveTextContent('ชั้นหน้างาน40→140');
    expect(rows()).toHaveLength(0);
    press('กลับไปแก้');
    await waitFor(() => expect(screen.queryByTestId('save-review')).toBeNull());
    expect(rows()).toHaveLength(0); expect(app.state.cart[A]).toBe(100);
    fireEvent.click(screen.getByTestId('card-save')); await box();
    press('ยืนยันเติม 1 กล่อง');
    await waitFor(() => expect(rows().map((w) => w.data.qty)).toEqual([100]));
  });

  it('the second tap of a double tap does not answer it', async () => {
    await boot(); act(() => app.setCartQty(A, '100'));
    fireEvent.click(await screen.findByTestId('card-save')); await box();
    fireEvent.click(screen.getByTestId('review-yes'), { detail: 2 });
    expect(screen.getByTestId('save-review')).toBeInTheDocument(); expect(rows()).toHaveLength(0);
  });

  it('what looks wrong stands in the same question, not in one of its own', async () => {
    await boot({ floor: 290 }); act(() => app.setCartQty(A, '500'));
    fireEvent.click(await screen.findByTestId('card-save'));
    expect(within(await box()).getAllByRole('alert').length).toBeGreaterThan(0);
    press('ยืนยันเติม 5 กล่อง');
    await waitFor(() => expect(rows().map((w) => w.data.qty)).toEqual([500]));
    expect(screen.queryAllByRole('alertdialog').every((d) => d.contains(screen.queryByTestId('save-review')))).toBe(true);
  });

  it('a whole sheet of counts: the drug with an odd number comes first, with its warning on its own line', async () => {
    await boot(); act(() => fireCollection('meds', [MED, { ...MED, id: 'b', code: 'MED-b', name: 'ยาบี 5 mg', floor: 20 }]));
    act(() => { app.setCountInput(A, '38'); app.setCountInput(asMedId('b'), '9000'); }); act(() => { void app.commitAllCounts(true); });
    const li = within(await box()).getAllByRole('listitem'); expect(li).toHaveLength(2);
    expect(li[0]).toHaveTextContent(/ยาบี/); expect(within(li[0]!).getByRole('alert')).toBeInTheDocument(); expect(within(li[1]!).queryByRole('alert')).toBeNull();
  });

  it('a count is asked about when the balance changes, and not when it agrees', async () => {
    await boot();
    await act(async () => { await app.commitCount(A, true, 40, true, undefined, true); });
    expect(screen.queryByTestId('save-review')).toBeNull(); expect(rows()).toHaveLength(1);
    act(() => { void app.commitCount(A, true, 32, true, undefined, true); });
    const q = await box();
    expect(q).toHaveTextContent('แก้ยอดชั้นหน้างานตามที่นับได้'); expect(q).toHaveTextContent('40→32'); expect(q).toHaveTextContent('ลด 8 เม็ด');
    press('ยืนยันยอด 32'); await waitFor(() => expect(rows()).toHaveLength(2));
  });

  it('a write-off over the balance says so, with the reason', async () => {
    await boot();
    act(() => { app.pickAdjType('damaged'); }); act(() => { app.pickAdjMed(A); app.setAdjQty('60'); app.setAdjReason('แตก/หก'); });
    act(() => { app.commitAdjust(true); });
    const q = await box();
    expect(q).toHaveTextContent('บันทึกยาเสีย / ตัดออก'); expect(q).toHaveTextContent('40→0'); expect(q).toHaveTextContent('แตก/หก'); expect(q).toHaveTextContent('ในแอปมีบนชั้นแค่ 40 เม็ด');
    press('กลับไปแก้'); await waitFor(() => expect(app.state.confirmDialog).toBeNull()); expect(rows()).toHaveLength(0);
  });

  it('a return names the HN, drug and amount', async () => {
    await boot();
    act(() => { app.pickAdjType('return'); }); act(() => { app.pickAdjMed(A); app.setAdjQty('10'); app.setAdjReason('แพ้ยา'); app.setAdjHn('990001'); });
    act(() => { app.commitSingleReturn(true); });
    const q = await box(); expect(q).toHaveTextContent('HN990001'); expect(q).toHaveTextContent('40→50'); expect(screen.getByTestId('review-yes')).toHaveTextContent('ยืนยันรับคืน 10 เม็ด');
  });
});

describe('while the question stands open', () => {
  it('a colleague books the same drug: the balances follow, and it says so', async () => {
    await boot(); act(() => app.setCartQty(A, '100'));
    fireEvent.click(await screen.findByTestId('card-save')); await box();
    act(() => fireCollection('meds', [{ ...MED, floor: 10 }]));
    expect(await box()).toHaveTextContent('ชั้นหน้างาน10→110'); expect(screen.getByTestId('save-review')).toHaveTextContent('เครื่องอื่นเพิ่งบันทึกยานี้');
    act(() => fireCollection('lots', [{ id: '1', code: 'L1', medId: 'a', qty: 60, loc: 'x' }]));
    expect(await box()).toHaveTextContent('substock เหลือ 60 เม็ด ไม่พอ');
  });

  it('a counted number stands, and is asked to be counted again', async () => {
    await boot(); act(() => { void app.commitCount(A, true, 32, true, undefined, true); }); await box();
    act(() => fireCollection('meds', [{ ...MED, floor: 140 }]));
    expect(await box()).toHaveTextContent('140→32'); expect(screen.getByTestId('save-review')).toHaveTextContent('นับใหม่อีกครั้งก่อนยืนยัน');
  });

  it('the sign-in ends: the question is gone, nothing is saved, and the next person can save', async () => {
    await boot(); act(() => app.setCartQty(A, '100'));
    fireEvent.click(await screen.findByTestId('card-save')); await box();
    await act(async () => { fireAuth(null); });
    await waitFor(() => expect(app.state.confirmDialog).toBeNull()); await waitFor(() => expect(app.state.busy).toEqual({})); expect(rows()).toHaveLength(0);
  });

  it('counting in the other place than a moment ago is a line in the same question; turned back, that place is not remembered', async () => {
    await boot();
    await act(async () => { await app.commitCount(A, true, 40, true, undefined, true); });
    act(() => { void app.commitSubCount(A, true, 480, false, undefined, true); });
    expect(await box()).toHaveTextContent('สลับที่นับ'); press('กลับไปแก้'); await waitFor(() => expect(app.state.confirmDialog).toBeNull());
    act(() => { void app.commitCount(A, true, 32, false, undefined, true); });
    expect(await box()).not.toHaveTextContent('สลับที่นับ');
  });
});

describe('the words', () => {
  it('boxes, a broken box, loose units', () => {
    expect(entered(250, MED)).toEqual({ amount: '2 กล่อง + 50 เม็ด', eq: '= 250 เม็ด' });
    expect(entered(30, MED)).toEqual({ amount: '30 เม็ด' });
  });
  it('a receipt: one drug with its balance, several as a list, and what kind it is', () => {
    const one = receiveReview([{ medId: 'a', name: MED.name, unit: 'เม็ด', qty: 200, advance: '', lender: 'รพ.ตัวอย่าง' }], [MED as never], () => 500);
    expect(one.moves).toEqual([{ place: 'substock', from: 500, to: 700, by: 200, unit: 'เม็ด' }]); expect(one.facts).toContainEqual(['ประเภท', 'ยืมจาก รพ.ตัวอย่าง']);
    expect(receiveReview([{ medId: 'a', name: MED.name, unit: 'เม็ด', qty: 200, counted: true }], [MED as never], () => 500).moves![0]!.to).toBe(500);
    const two = receiveReview([{ medId: 'a', name: 'ก', unit: 'เม็ด', qty: 200, no: '7' }, { medId: 'zz', name: 'ข', unit: 'ขวด', qty: 3, no: '7' }], [MED as never], () => 0);
    expect(two.items!.map((x) => x.text)).toEqual(['2 กล่อง = 200 เม็ด', '3 ขวด']); expect(two.facts).toEqual([['ประเภท', 'ผ่านตรวจรับแล้ว'], ['เลขที่ใบ', '7']]);
  });
});

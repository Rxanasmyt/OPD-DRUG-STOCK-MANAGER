// Attaching the warehouse's slip on รับเข้า: read, decide on the doubtful lines, into the receipt, saved as lots.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReceiveScreen from './ReceiveScreen';
import ReceiveConfirmSheet from '../components/ReceiveConfirmSheet';
import ConfirmDialog from '../components/ConfirmDialog';
import PromptDialog from '../components/PromptDialog';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import { setDoc } from 'firebase/firestore';
import { REVERSAL_PREFIX } from '../utils/returnReasons';
import { signInAs, fireCollection, fireDoc, hasListener, seedDoc, seedCollection, getAllTransactionLogs, getLastBatchWrites, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string, whCode: string, o = {}) => ({ id, code: 'MED-' + id, name, whCode, unit: 'เม็ด', dosageForm: 'เม็ด', price: 3, had: false, active: true, parSub: 9000, parFloor: 100, floor: 40, bin: 'A' + id, used30: 0, usedPrev30: 0, volatility: 0, ...o });
const MEDS = [med('1', 'Testazole 400 mg', '9100001'), med('2', 'Demopril 10 mg', '9100099'), med('3', 'Demopril 25 mg', '9100002'), med('4', 'Oldazine 5 mg', '9100004', { active: false })];
const CSV = `ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099001
9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,T1,6
,,1 X 70,140.00,140.00,1/8/2571,ADV,T2,0
9100002,Demopril 10mg tab 10mg,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3
9100004,Oldazine 5mg tab 5mg,1 X 100,50.00,50.00,29/5/2572,ANB001,O1,3
รายการรวม,4,รายการ,มูลค่ารวม,"1,090.00"`;
const attach = (text = CSV) => { const f = new File([text], 'slip.csv'); Object.defineProperty(f, 'arrayBuffer', { value: async () => { const u = new TextEncoder().encode(text); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); } }); fireEvent.change(screen.getByTestId('slip-file'), { target: { files: [f] } }); };
function Leave() { const [on, setOn] = useState(true); return <>{on && <ReceiveScreen />}<ReceiveConfirmSheet /><ConfirmDialog /><PromptDialog /><button onClick={() => setOn(!on)}>ไปกลับ</button></>; }
async function open() {
  MEDS.forEach((m) => seedDoc('meds/' + m.id, m));
  renderWithApp(<><Leave /><SayYes /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS); fireCollection('lots', []); fireCollection('pendingReceives', []);
}

describe('แนบไฟล์ใบเบิกจากคลัง', () => {
  beforeEach(() => localStorage.clear());
  it('will not go on until the wrong-strength line is settled, then saves every lot with its number, date and origin', async () => {
    await open(); attach();
    const box = within(await screen.findByTestId('wh-slip'));
    expect(box.getByText('ใบเบิก 7099001')).toBeInTheDocument();
    expect(box.getByText(/อ่านครบทุกบรรทัด/)).toBeInTheDocument();
    expect(box.getByText('พร้อมรับ 2 รายการ')).toBeInTheDocument();
    expect(box.getByText('ไม่รับ 1 รายการ')).toBeInTheDocument(); // switched off in the app
    const todo = screen.getByTestId('slip-todo');
    expect(todo).toHaveTextContent('ความแรงไม่ตรง — รหัสนี้ในแอปคือ Demopril 25 mg');
    fireEvent.click(screen.getByTestId('slip-add'));
    expect(screen.queryByTestId('recv-cart')).toBeNull();
    fireEvent.click(within(todo).getByRole('button', { name: 'Demopril 10 mg' }));
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 3 รายการ'));
    fireEvent.click(screen.getByTestId('slip-ready'));
    fireEvent.click(screen.getByRole('button', { name: /^แก้จำนวน Testazole 400 mg lot T2/ }));
    fireEvent.change(screen.getByLabelText('จำนวนกล่อง Testazole 400 mg lot T2'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('เศษ (เม็ด) Testazole 400 mg lot T2'), { target: { value: '60' } });
    fireEvent.click(screen.getByTestId('slip-add')); // one press: no second list to confirm
    await waitFor(() => expect(getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.data.type === 'receive_from_central')).toHaveLength(3));
    expect(getAllTransactionLogs().filter((l) => l.writes.length)).toHaveLength(1); // the whole slip in one commit
    await waitFor(() => expect(screen.queryByTestId('wh-slip')).toBeNull());
    expect(screen.queryByTestId('recv-cart')).toBeNull();
    const w = getAllTransactionLogs().flatMap((l) => l.writes);
    const lots = w.filter((x) => 'lotNo' in x.data).map((x) => [x.data.medId, x.data.lotNo, x.data.qty, x.data.exp]).sort();
    expect(lots).toEqual([['1', 'T1', 350, Date.UTC(2028, 4, 25)], ['1', 'T2', 60, Date.UTC(2028, 7, 1)], ['2', 'D1', 1000, Date.UTC(2029, 4, 29)]]);
    expect(w.find((x) => x.data.type === 'receive_from_central' && x.data.medId === '2')!.data.note).toBe('ใบเบิก 7099001 · lot D1 exp 29 พ.ค. 72 · ใบคลัง 2x500 · ANB001 · คลังเหลือ lot นี้ 3 แพ็ค');
  });

  it('keeps what the warehouse charged, the maker, lot and expiry of every line, apart from the selling price', async () => {
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ'));
    fireEvent.click(screen.getByTestId('slip-add'));
    const saved = () => getLastBatchWrites().filter((w) => w.path === 'medPrices/1');
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]!.data!.points).toEqual([expect.objectContaining({ no: '7099001', p: 140, k: 70, q: 350, c: 'ADV', lot: 'T1', e: '2028-05-25' }), expect.objectContaining({ p: 140, k: 70, q: 70, lot: 'T2' })]);
    expect(getAllTransactionLogs().flatMap((l) => l.writes).some((w) => w.path === 'meds/1' && 'price' in w.data)).toBe(false);
    await waitFor(() => expect(localStorage.getItem('opd-price-queue')).toBeNull());
  });
  it('says what became dearer or cheaper since the last slip', async () => {
    seedCollection('medPrices', [{ id: '1', name: 'Testazole 400 mg', unit: 'เม็ด', points: [{ t: 'x', d: '2026-11-02', no: '7000001', p: 125, k: 70, q: 700 }] }]);
    await open(); attach(CSV.split('\n').slice(0, 2).join('\n'));
    expect(await screen.findByTestId('slip-prices')).toHaveTextContent('ขึ้น 1 · ลง 0');
    fireEvent.click(screen.getByTestId('slip-ready'));
    expect(screen.getByTestId('slip-row')).toHaveTextContent('▲ ราคาขึ้น 12%');
    expect(screen.getByTestId('slip-row')).toHaveTextContent('บริษัท ADV · 140.00 บาท/แพ็ค');
  });
  it('a file that was not read whole cannot be received before somebody compared it with the paper', async () => {
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n') + '\nรายการรวม,4,รายการ,มูลค่ารวม,"1,090.00"');
    expect(await screen.findByText(/อ่านได้ 2 รายการ แต่ท้ายใบบอก 4 รายการ/)).toBeInTheDocument();
    expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(screen.getByTestId('slip-checked'));
    expect(screen.getByTestId('slip-add')).toBeEnabled();
  });

  it('a drug the warehouse sends in one large container: asks how many bottles it was divided into, and books that', async () => {
    const big = med('M387', 'OLIVE OIL 30 ml. ขวด', '1300191', { unit: 'ขวด', noSubstock: true, price: 27 });
    await open(); fireCollection('meds', [...MEDS, big]); seedDoc('meds/M387', big);
    attach('ใบเบิก,เลขที่ใบเบิก,7099055\n1300191,OLIVE OIL 450 ml,1 X 1,120.00,120.00,25/5/2571,ADV,B1,2');
    const todo = await screen.findByTestId('slip-todo');
    if (!/แบ่งเป็น/.test(todo.textContent ?? '')) fireEvent.click(within(todo).getByRole('button', { name: /OLIVE OIL/ }));
    expect(await screen.findByTestId('slip-todo')).toHaveTextContent('คลังจ่ายเป็นขวด (450 ml) แบ่งเป็นขวดได้กี่ขวด');
    fireEvent.change(screen.getByLabelText('จำนวนที่แบ่งได้ OLIVE OIL 30 ml. ขวด'), { target: { value: '14' } });
    fireEvent.click(screen.getByRole('button', { name: 'รับตามจำนวนนี้' }));
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 1 รายการ'));
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().find((w) => w.data.type === 'receive_from_central')?.data).toMatchObject({ qty: 14, unit: 'ขวด', to: 'floor' }));
  });

  const had = (id: string, medId: string, qty: number, lot: string, o = {}) => ({ id, type: 'receive_from_central', name: 'x', medId, qty, unit: 'เม็ด', by: 'ภก. ก', ts: Date.now() - 3 * 86400000, note: 'ใบเบิก 7099001 · lot ' + lot, ...o });
  const T1 = had('r1', '1', 350, 'T1 exp 25 พ.ค. 71'), T2 = had('r2', '1', 70, 'T2 exp 1 ส.ค. 71');
  it('stops a slip that was already received until somebody says it is meant', async () => {
    seedCollection('txs', [T1, T2]);
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    expect(await screen.findByText('เคยรับเข้าแล้ว')).toBeInTheDocument();
    expect(screen.getByTestId('wh-slip')).toHaveTextContent('โดย ภก. ก');
    expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(screen.getByTestId('slip-sure'));
    expect(screen.getByTestId('slip-add')).toBeEnabled();
    fireEvent.click(screen.getByTestId('slip-add')); // answered: not asked once more at saving
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central')).toHaveLength(2));
  });
  it('half a slip received: says how much, and receives only the rest', async () => {
    seedCollection('txs', [T1]);
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    expect(await screen.findByTestId('slip-part')).toHaveTextContent('ใบนี้รับไปแล้ว 1 จาก 2 รายการ');
    expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 1 รายการ');
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central').map((w) => w.data.qty)).toEqual([70]));
    expect(screen.queryByText(/ถูกรับเข้าไปแล้ว/)).toBeNull();
  });
  it('a line received short can be topped up with what was missing, and a cancelled receipt does not count', async () => {
    seedCollection('txs', [{ ...T1, qty: 300 }, T2, { id: 'r2x', type: 'count', name: 'x', medId: '1', qty: -70, unit: 'เม็ด', by: 'x', ts: Date.now(), reason: REVERSAL_PREFIX + 'รับเข้า', note: '#r2 · ยกเลิกรับเข้า' }]);
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    const done = await screen.findByTestId('slip-in');
    expect(done).toHaveTextContent('รับแล้ว 300 จาก 350');
    expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 1 รายการ');
    fireEvent.click(within(done).getByRole('button', { name: 'รับเพิ่ม 50' }));
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central').map((w) => w.data.qty).sort()).toEqual([50, 70]));
  });
  it('another device was first while the card stood open: asks, and answered with no the card itself says so', async () => {
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ')); await waitFor(() => expect(screen.getByTestId('slip-add')).toBeEnabled());
    seedCollection('txs', [T1, T2]);
    fireEvent.click(screen.getByTestId('slip-add'));
    expect((await screen.findByRole('alertdialog')).textContent).toContain('ถูกรับเข้าไปแล้ว ระหว่างที่เปิดหน้านี้ค้างไว้');
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('ใบนี้เคยรับแล้ว'));
    expect(screen.getByTestId('slip-add')).toBeDisabled(); expect(writes()).toEqual([]);
  });
  it('clearing the box to type another number keeps the line where it is, and never leaves it out without a word', async () => {
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    fireEvent.click(await screen.findByTestId('slip-ready'));
    const row = () => screen.getByRole('button', { name: /^แก้จำนวน Testazole 400 mg lot T1/ }), box = () => screen.getByLabelText('จำนวนกล่อง Testazole 400 mg lot T1') as HTMLInputElement;
    expect(row()).toHaveTextContent('350');
    fireEvent.click(row()); expect(box().value).toBe('5'); // 5 X 70 on the slip: the box of the slip, whatever the app holds
    fireEvent.change(box(), { target: { value: '' } });
    expect(box().value).toBe(''); expect(screen.getAllByTestId('slip-row')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('slip-add')); // a phone that keeps the box in focus while the button is pressed
    expect(writes()).toEqual([]);
    fireEvent.change(box(), { target: { value: '4' } }); expect(row()).toHaveTextContent('280'); expect(screen.getByTestId('qty-sum')).toHaveTextContent('รวม280เม็ด4 กล่อง × 70');
    fireEvent.change(box(), { target: { value: '' } }); fireEvent.click(screen.getByRole('button', { name: 'เสร็จ' })); expect(row()).toHaveTextContent('350'); // left empty: the slip's own number again
    fireEvent.click(row()); fireEvent.change(box(), { target: { value: '0' } }); fireEvent.keyDown(box(), { key: 'Enter' }); // none came
    expect(screen.queryByRole('button', { name: /^แก้จำนวน Testazole 400 mg lot T1/ })).toBeNull();
    expect(screen.getByText('ไม่รับ 1 รายการ')).toBeInTheDocument();
    expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 1 รายการ');
  });
  it('asks about a drug once, however many lots of it are on the slip, and tells every device what was answered', async () => {
    await open(); attach(`ใบเบิก,เลขที่ใบเบิก,7099077\n9100055,Demopril 10mg tab 10mg,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3\n,,1 X 500,100.00,100.00,30/6/2572,ANB001,D2,0`);
    const todo = await screen.findByTestId('slip-todo');
    expect(todo).toHaveTextContent('2 lot · 2 × 500 + 1 × 500'); expect(screen.getByTestId('slip-add')).toHaveTextContent('ตัดสินใจอีก 1 รายการก่อน');
    fireEvent.click(within(todo).getByRole('button', { name: 'Demopril 10 mg' }));
    expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ');
    expect(vi.mocked(setDoc)).toHaveBeenCalledWith(expect.objectContaining({ path: 'meta/whPairs' }), { pairs: { 9100055: '2' } }, { merge: true });
  });
  it('warns when the drug chosen has another form than the slip states, and does not remember that pair', async () => {
    const two = [med('1', 'Demophine 10 mg เม็ด', '9100001'), { ...med('2', 'Demophine inj 10 mg', '9100002'), unit: 'Amp', dosageForm: 'INJECTION' }];
    two.forEach((m) => seedDoc('meds/' + m.id, m));
    renderWithApp(<><Leave /><SayYes /></>); await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true)); fireCollection('meds', two); fireCollection('lots', []); fireCollection('pendingReceives', []);
    vi.mocked(setDoc).mockClear();
    attach(`ใบเบิก,เลขที่ใบเบิก,7099079\n9100077,Demophine tab 10mg เม็ด,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3`);
    const todo = await screen.findByTestId('slip-todo'), wrong = within(todo).queryByRole('button', { name: /Demophine inj.*คนละ/ });
    if (wrong) fireEvent.click(wrong);
    else { fireEvent.click(within(todo).getByRole('button', { name: 'ค้นหายาอื่น' })); fireEvent.change(screen.getByLabelText(/^ค้นหายาสำหรับ/), { target: { value: 'demophine inj' } }); fireEvent.click(screen.getByRole('button', { name: /^Demophine inj/ })); }
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 1 รายการ'));
    expect(screen.getByTestId('slip-odd')).toHaveTextContent('ยาที่เลือกไม่ตรงกับในใบ 1 ตัว'); // in sight without opening the list
    fireEvent.click(screen.getByTestId('slip-ready')); expect(screen.getByTestId('slip-row')).toHaveTextContent('ในใบเป็นเม็ด/แคปซูล');
    expect(vi.mocked(setDoc).mock.calls.filter(([r]) => (r as unknown as { path: string }).path === 'meta/whPairs')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^เปลี่ยนยาที่เลือกให้/ })); expect(screen.getByTestId('slip-todo')).toBeInTheDocument(); expect(screen.queryByTestId('slip-odd')).toBeNull();
  });
  it('a wrong drug can be changed while its amount is being asked, and the answer given for it is not used for the next one', async () => {
    await open(); attach(`ใบเบิก,เลขที่ใบเบิก,7099080\n9100088,Demozole 10mg tab 10mg,2 X 500,1.00,2.00,29/5/2572,ANB001,D1,3`);
    const choose = (n: string) => { fireEvent.click(screen.getByRole('button', { name: 'ค้นหายาอื่น' })); fireEvent.change(screen.getByLabelText(/^ค้นหายาสำหรับ/), { target: { value: n } }); fireEvent.click(screen.getAllByRole('button', { name: n }).pop()!); };
    await screen.findByTestId('slip-todo'); choose('Testazole 400 mg');
    if (screen.queryByRole('button', { name: '2 เม็ด' })) {
      fireEvent.click(screen.getByRole('button', { name: 'เลือกยาผิด — เปลี่ยนยา' })); expect(screen.getByLabelText(/^ค้นหายาสำหรับ/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/^ค้นหายาสำหรับ/), { target: { value: 'Testazole 400 mg' } }); fireEvent.click(screen.getAllByRole('button', { name: 'Testazole 400 mg' }).pop()!);
      fireEvent.click(screen.getByRole('button', { name: '2 เม็ด' }));
    } else throw new Error('the amount was not asked');
    fireEvent.click(within(await screen.findByTestId('slip-odd')).getByRole('button', { name: /^เปลี่ยนยาที่เลือกให้/ }));
    fireEvent.change(screen.getByLabelText(/^ค้นหายาสำหรับ/), { target: { value: 'Demopril 10 mg' } }); fireEvent.click(screen.getAllByRole('button', { name: 'Demopril 10 mg' }).pop()!);
    expect(screen.getByRole('button', { name: '1,000 เม็ด' })).toBeInTheDocument(); // asked again
  });
  it('knows a pair that was confirmed on another device', async () => {
    seedDoc('meta/whPairs', { pairs: { 9100055: '2' } });
    await open(); attach(`ใบเบิก,เลขที่ใบเบิก,7099077\n9100055,Demopril 10mg tab 10mg,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3`);
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 1 รายการ'));
    expect(screen.queryByTestId('slip-todo')).toBeNull();
  });
  it('several drugs the app is nearly sure of are looked over in one list', async () => {
    await open(); attach(`ใบเบิก,เลขที่ใบเบิก,7099078\n9100055,Demopril 10mg tab 10mg,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3\n9100056,Testazole 400mg tab 400mg,1 X 70,140.00,140.00,29/5/2572,ADV,D2,3`);
    const box = await screen.findByTestId('slip-pairs');
    expect(box).toHaveTextContent('จับคู่ยา 2 ตัว'); expect(screen.queryByTestId('slip-todo')).toBeNull();
    fireEvent.click(within(box).getByRole('button', { name: /เปลี่ยนยาที่จับคู่กับ Demopril/ }));
    expect(await screen.findAllByTestId('slip-todo')).toHaveLength(2); // one of them wrong: both by themselves again, the wrong one with its search box
    expect(screen.getByLabelText(/ค้นหายาสำหรับ Demopril/)).toBeInTheDocument();
  });

  it('keeps each slip number on its own lines when two slips share a receipt, and leaves the typed number field alone', async () => {
    await open(); attach(REAL); await screen.findByTestId('slip-add');
    failNextTransactionCommitWritingPathPrefix('lots/', 2); // the first slip could not be saved: its lines wait in the receipt
    fireEvent.click(screen.getByTestId('slip-add')); await screen.findByTestId('recv-cart');
    attach(REAL); expect(await screen.findByText('อยู่ในใบรับด้านล่างแล้ว')).toBeInTheDocument(); expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'เอาไฟล์ออก' }));
    attach(CSV.split('\n').slice(0, 3).join('\n').replace('T1', 'T8')); fireEvent.click(await screen.findByTestId('slip-add'));
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central' && String(w.data.note).startsWith('ใบเบิก 7099001'))).toHaveLength(2));
    expect(screen.getByTestId('recv-cart').children).toHaveLength(1); // still waiting, untouched by the other slip
    clear(); save();
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central')).toHaveLength(1));
    expect(writes().filter((w) => w.data.type === 'receive_from_central').map((w) => String(w.data.note).split(' · ').slice(0, 2).join(' ').split(' exp')[0])).toEqual(['ใบเบิก 7099002 lot T1']);
  });

  const round = (received: number, o = {}) => seedDoc('whRequestRounds/tab', { printedAt: Date.now() - 5 * 86400000, printedBy: 'x', lines: { 1: { qty: 420, curBalanceAtPrint: 0, ...(received ? { receivedQty: received } : {}) }, 3: { qty: 500, curBalanceAtPrint: 0 }, ...o } });
  const TWO = CSV.split('\n').slice(0, 3).join('\n'); // 350 + 70 of one drug, in two lots

  it('asks before counting goods twice that were typed in by hand on an earlier day, and takes off what is already in', async () => {
    round(400); await open(); attach(TWO);
    const q = await screen.findByTestId('slip-twice');
    expect(q).toHaveTextContent('ขอไว้ 420 · รับเข้าไปแล้ว 400 · ใบนี้ 420 เม็ด');
    fireEvent.click(screen.getByTestId('slip-add')); expect(screen.queryByTestId('recv-cart')).toBeNull();
    fireEvent.click(within(q).getByRole('button', { name: 'ใช่ — รับเพิ่มอีก 20' }));
    expect(screen.getByTestId('slip-already')).toHaveTextContent('ไม่รับซ้ำ 1 รายการ');
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central').map((w) => w.data.qty)).toEqual([20]));
    expect(writes().find((w) => w.data.type === 'receive_from_central')!.data.note).toContain('หักที่รับแล้ว 50');
  });

  it('has nothing to add when all of it is already in, and takes the full slip when it is another delivery', async () => {
    round(420); await open(); attach(TWO);
    fireEvent.click(within(await screen.findByTestId('slip-twice')).getByRole('button', { name: 'ใช่ — ไม่ต้องรับซ้ำ' }));
    expect(screen.getByText(/รับเข้าไปครบแล้ว/)).toBeInTheDocument(); expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(within(screen.getByTestId('slip-already')).getAllByRole('button', { name: 'เปลี่ยนคำตอบ' })[0]!);
    fireEvent.click(within(await screen.findByTestId('slip-twice')).getByRole('button', { name: 'ไม่ใช่ ของใหม่ — รับเต็ม 420' }));
    expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ');
    expect(screen.getByTestId('slip-compare')).toHaveTextContent('ไม่ได้ขอ 0'); // it was asked for: too much, not unasked
    expect(screen.getByTestId('slip-compare')).toHaveTextContent('มาเกินที่ขอ 1 ตัว');
  });

  describe('attached after the place had been counted', () => {
    const DATED = 'ใบเบิก,เลขที่ใบเบิก,7099077,วันที่,28/12/2569\n9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,T1,6\n9100002,Demopril 25mg tab 25mg,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3';
    const cnt = (id: string, medId: string, qty: number, ts: number) => ({ id, type: 'count', name: 'x', medId, qty, unit: 'เม็ด', by: 'ภก. ก', ts, loc: 'substock', reason: 'นับสต็อก substock ประจำรอบ' });
    const at = (iso: string) => Date.parse(iso + ':00+07:00');
    async function counted(...rows: ReturnType<typeof cnt>[]) { await open(); act(() => { fireCollection('meds', MEDS.map((m) => ({ ...m, lastSubCountTs: Math.max(0, ...rows.filter((r) => r.medId === m.id).map((r) => r.ts)) }))); fireCollection('txs', rows); }); attach(DATED); }
    const received = () => writes().filter((w) => w.data.type === 'receive_from_central').map((w) => [w.data.medId, w.data.qty, w.data.reportedQty ?? null]).sort();
    beforeEach(() => { vi.useFakeTimers({ now: at('2027-01-05T14:00'), toFake: ['Date'] }); });
    afterEach(() => { vi.useRealTimers(); });

    it('one question for the whole slip; “already there” keeps the receipt and leaves the balance', async () => {
      await counted(cnt('c1', '1', 350, at('2027-01-03T10:00')), cnt('c2', '3', 0, at('2027-01-03T10:05')));
      const q = await screen.findByTestId('slip-counted');
      expect(q).toHaveTextContent('ยา 2 ตัวในใบนี้ถูกนับไปแล้ว'); expect(q).toHaveTextContent('1 ตัวนับได้เพิ่มใกล้เคียงจำนวนในใบ'); expect(q).toHaveTextContent('ได้เพิ่ม 350 · ใบนี้ 350 เม็ด'); expect(q).toHaveTextContent('ไม่พบของเกิน · ใบนี้ 1,000 เม็ด');
      expect(screen.getByTestId('slip-add')).toHaveTextContent('ตัดสินใจอีก 1 รายการก่อน');
      fireEvent.click(screen.getByTestId('slip-counted-yes'));
      expect(screen.getByTestId('slip-add')).toHaveTextContent('ลงรับ 2 รายการ (ยอดไม่เพิ่ม)');
      fireEvent.click(screen.getByTestId('slip-add'));
      await waitFor(() => expect(received()).toEqual([['1', 0, 350], ['3', 0, 1000]]));
      await waitFor(() => expect(getLastBatchWrites().some((w) => w.path === 'medPrices/1')).toBe(true)); // price and lot are kept all the same
    });
    it('answered drug by drug, and an answer can be changed', async () => {
      await counted(cnt('c1', '1', 350, at('2027-01-03T10:00')), cnt('c2', '3', 0, at('2027-01-03T10:05')));
      fireEvent.click(await screen.findByRole('button', { name: 'Testazole 400 mg นับรวมไว้แล้ว' }));
      fireEvent.click(screen.getByTestId('slip-counted-no'));
      expect(screen.getByTestId('slip-counted-n')).toHaveTextContent('1 รายการนับรวมไว้แล้ว');
      fireEvent.click(screen.getByTestId('slip-ready')); fireEvent.click(screen.getAllByRole('button', { name: 'เปลี่ยนคำตอบเรื่องการนับ' })[0]!);
      expect(screen.getByTestId('slip-counted')).toHaveTextContent('Testazole 400 mg'); fireEvent.click(screen.getByTestId('slip-counted-yes'));
      fireEvent.click(screen.getByTestId('slip-add'));
      await waitFor(() => expect(received()).toEqual([['1', 0, 350], ['3', 1000, null]]));
    });
    it('is asked last: a line still looking for its drug may bring one more that was counted', async () => {
      await counted(cnt('c1', '1', 350, at('2027-01-03T10:00'))); fireEvent.click(await screen.findByRole('button', { name: /เอาไฟล์ออก/ }));
      attach(DATED + '\n9100777,Unknownide 7mg tab 7mg,1 X 10,10.00,10.00,29/5/2572,ANB001,U1,3');
      const todo = await screen.findByTestId('slip-todo');
      expect(screen.queryByTestId('slip-counted')).toBeNull(); expect(screen.getByTestId('slip-add')).toHaveTextContent('ตัดสินใจอีก 2 รายการก่อน');
      fireEvent.click(within(todo).getByRole('button', { name: 'ไม่รับรายการนี้' }));
      expect(await screen.findByTestId('slip-counted')).toHaveTextContent('Testazole 400 mg');
    });
    it('counted before the slip was issued, or on its day without finding anything: received as always, without a question', async () => {
      await counted(cnt('c1', '1', 350, at('2026-12-27T10:00')), cnt('c2', '3', 0, at('2026-12-28T08:00')));
      await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ')); expect(screen.queryByTestId('slip-counted')).toBeNull();
      fireEvent.click(screen.getByTestId('slip-add'));
      await waitFor(() => expect(received()).toEqual([['1', 350, null], ['3', 1000, null]]));
    });
  });

  it('coming back to a slip left open asks the requisition again: another device may have cancelled what had come', async () => {
    round(400); await open(); attach(TWO);
    expect(await screen.findByTestId('slip-twice')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ไปกลับ' })); round(0);
    fireEvent.click(screen.getByRole('button', { name: 'ไปกลับ' }));
    await waitFor(() => expect(screen.queryByTestId('slip-twice')).toBeNull());
    expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ');
  });
  it('follows what another device does with the same slip while it stays on screen', async () => {
    const NO = '7099001', TAB = 'whRequestRounds/tab';
    const doc = (received: number) => ({ printedAt: Date.now() - 5 * 86400000, printedBy: 'x', lines: { 1: { qty: 420, curBalanceAtPrint: 0, receivedQty: received } } });
    round(400); await open(); attach(TWO);
    expect(await screen.findByTestId('slip-twice')).toBeInTheDocument();
    act(() => fireDoc(TAB, doc(400))); seedDoc(TAB, doc(0)); act(() => fireDoc(TAB, doc(0))); // cancelled over there
    await waitFor(() => expect(screen.queryByTestId('slip-twice')).toBeNull());
    expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ');
    const row = (id: string, medId: string, qty: number) => ({ id, type: 'receive_from_central', name: 'x', medId, qty, unit: 'เม็ด', by: 'ภก. ข', ts: Date.now(), to: 'substock', note: 'ใบเบิก ' + NO + ' · lot A exp 31 พ.ค. 71 · ใบคลัง' });
    expect(screen.queryByText(/เคยรับเข้าแล้ว/)).toBeNull();
    const theirs = [row('Z1', '1', 420)]; seedCollection('txs', theirs); act(() => fireCollection('txs', theirs)); // and received there again
    await waitFor(() => expect(screen.getByText(/เคยรับเข้าแล้ว/)).toBeInTheDocument(), { timeout: 4000 });
  });
  it('does not ask when the rest of a part delivery arrives, nor once per drug for a slip received before', async () => {
    round(0, { 1: { qty: 840, curBalanceAtPrint: 0, receivedQty: 420 } }); await open(); attach(TWO);
    await waitFor(() => expect(screen.getByTestId('slip-compare')).toHaveTextContent('ครบ 1'));
    expect(screen.queryByTestId('slip-twice')).toBeNull(); expect(screen.getByTestId('slip-add')).toHaveTextContent('รับเข้า substock 2 รายการ');
  });

  it('asks once about the slip itself when that slip was received before', async () => {
    round(420); seedCollection('txs', [T1, T2]);
    await open(); attach(TWO); await screen.findByText('เคยรับเข้าแล้ว');
    expect(screen.queryByTestId('slip-twice')).toBeNull(); expect(screen.getByTestId('slip-add')).toBeDisabled();
  });

  it('still warns about a slip received before when somebody leaves the screen and comes back', async () => {
    seedCollection('txs', [T1, T2]);
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n')); await screen.findByText('เคยรับเข้าแล้ว');
    fireEvent.click(screen.getByRole('button', { name: 'ไปกลับ' })); expect(screen.queryByTestId('wh-slip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ไปกลับ' }));
    expect(await screen.findByText('เคยรับเข้าแล้ว')).toBeInTheDocument(); expect(screen.getByTestId('slip-add')).toBeDisabled();
  });

  it('says why a file cannot be used and leaves the button there', async () => {
    await open(); attach('สวัสดี\nไม่ใช่ใบเบิก');
    expect(await screen.findByRole('alert')).toHaveTextContent('slip.csvไม่พบตารางยาจาก HOSxP หรือใบเบิกจากคลังในไฟล์นี้');
    expect(screen.getByTestId('slip-drop')).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'ปิดข้อความนี้' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('opens several slips one after another, and shows what is still waiting', async () => {
    await open();
    const file = (no: string, lot: string) => { const t = `ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,${no}\n9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,${lot},6\nรายการรวม,1,รายการ,มูลค่ารวม,700.00`, f = new File([t], no + '.csv'); Object.defineProperty(f, 'arrayBuffer', { value: async () => { const u = new TextEncoder().encode(t); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); } }); return f; };
    fireEvent.change(screen.getByTestId('slip-file'), { target: { files: [file('7099011', 'A1'), file('7099012', 'A2'), file('7099013', 'A3')] } });
    expect(await screen.findByText('ใบเบิก 7099011')).toBeInTheDocument();
    expect(screen.getByTestId('attach-queue')).toHaveTextContent('รอคิวอีก 2 ไฟล์');
    fireEvent.click(screen.getByRole('button', { name: 'เอา 7099012.csv ออกจากคิว' }));
    await waitFor(() => expect(screen.getByTestId('slip-add')).toBeEnabled());
    fireEvent.click(screen.getByTestId('slip-add'));
    expect(await screen.findByText('ใบเบิก 7099013')).toBeInTheDocument();
    expect(screen.queryByTestId('attach-queue')).toBeNull();
    expect(writes().filter((w) => w.data.type === 'receive_from_central').map((w) => String(w.data.note).slice(0, 14))).toEqual(['ใบเบิก 7099011']); // saved; no summary in between
  });
});

const ADV = `ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง · เบิกนอกรอบ · จ่ายก่อนตรวจรับ,,เลขที่ใบเบิก,OOC-20990101-001
9100001,Testazole 400mg tab 400mg,2 X 70,140.00,280.00,,,,
รายการรวม,1,รายการ,มูลค่ารวม,280.00`;
const REAL = `ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099002
9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,T1,6
รายการรวม,1,รายการ,มูลค่ารวม,700.00`;
const record = (o = {}) => ({ medId: '1', name: 'Testazole 400 mg', unit: 'เม็ด', qty: 140, settled: 0, open: true, slip: 'OOC-20990101-001', lotNo: 'รอใบ OOC-20990101-001', txId: 't0', ts: Date.now() - 86400000, by: 'x', ...o });
const waiting = (o = {}) => { const r = record(o); seedDoc('advances/a1', r); seedCollection('advances', [{ id: 'a1', ...r }]); seedCollection('lots', [{ id: 'L0', medId: '1', lotNo: 'รอใบ OOC-20990101-001', qty: 90, loc: 'ชั้น bulk', code: 'c' }]); seedDoc('lots/L0', { medId: '1', lotNo: 'รอใบ OOC-20990101-001', qty: 90 }); };
const writes = () => getAllTransactionLogs().flatMap((l) => l.writes);
const clear = () => { for (const l of getAllTransactionLogs()) l.writes.length = 0; };
const save = () => fireEvent.click(screen.getByRole('button', { name: 'รับเข้า substock' }));

describe('รับล่วงหน้า รอใบจริง', () => {
  beforeEach(() => localStorage.clear());
  it('receives goods handed over before acceptance at once and writes down that the slip is awaited', async () => {
    await open(); attach(ADV);
    expect(await screen.findByTestId('slip-advance')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central')).toHaveLength(1));
    const rec = writes().find((w) => w.path.startsWith('advances/'))!, tx = writes().find((w) => w.data.type === 'receive_from_central')!;
    expect(rec.data).toMatchObject({ medId: '1', qty: 140, settled: 0, open: true, slip: 'OOC-20990101-001', lotNo: 'รอใบ OOC-20990101-001', txId: tx.path.split('/')[1] });
    expect(tx.data.note).toContain('รับล่วงหน้า รอใบจริง');
  });

  /** Types one drug into the receipt below, by hand. */
  const type = async (name: string, qty: string) => {
    fireEvent.change(screen.getByPlaceholderText('ค้นหา / สแกนชื่อยา'), { target: { value: name } });
    fireEvent.click((await screen.findAllByText(name))[0]!);
    fireEvent.change(await screen.findByLabelText('จำนวน (เม็ด)'), { target: { value: qty } });
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มลงใบรับ' }));
    await screen.findByTestId('recv-cart');
  };
  const got = () => writes().filter((w) => w.data.type === 'receive_from_central');
  const kind = (k: 'ok' | 'wait' | 'loan') => fireEvent.click(screen.getByTestId('recv-kind-' + k));

  it('receives a slip ahead of acceptance although other drugs stand typed below, and leaves those as they were', async () => {
    await open(); await type('Demopril 10 mg', '60'); attach(ADV);
    expect(await screen.findByTestId('slip-typed')).toHaveTextContent('ยาที่พิมพ์ไว้เอง 1 ตัว');
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(got().map((w) => [w.data.medId, w.data.qty])).toEqual([['1', 140]]));
    expect(writes().filter((w) => w.path.startsWith('advances/'))).toHaveLength(1);
    expect(screen.getByTestId('recv-cart').children).toHaveLength(1); expect(screen.getByTestId('recv-cart')).toHaveTextContent('Demopril 10 mg');
    clear(); save(); await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(got()).toHaveLength(0); expect(screen.getByTestId('recv-kind')).toBeInTheDocument(); // nothing is assumed about typed goods
    kind('ok'); save();
    await waitFor(() => expect(got().map((w) => [w.data.medId, w.data.qty])).toEqual([['2', 60]]));
    expect(writes().some((w) => w.path.startsWith('advances/'))).toBe(false); // typed goods are ordinary goods
  });

  it('receives an ordinary slip although goods ahead of their slip stand typed below', async () => {
    await open(); await type('Demopril 10 mg', '60'); kind('wait'); attach(REAL);
    fireEvent.click(await screen.findByTestId('slip-add'));
    await waitFor(() => expect(got().map((w) => [w.data.medId, w.data.qty])).toEqual([['1', 350]]));
    expect(writes().some((w) => w.path.startsWith('advances/'))).toBe(false);
    clear(); save();
    await waitFor(() => expect(writes().find((w) => w.path.startsWith('advances/'))?.data).toMatchObject({ medId: '2', qty: 60 }));
  });

  it('keeps what each line is when a slip ahead could not be saved and waits among the typed ones', async () => {
    await open(); await type('Demopril 10 mg', '60'); attach(ADV); await screen.findByTestId('slip-typed');
    failNextTransactionCommitWritingPathPrefix('advances/', 2);
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(screen.getByTestId('recv-cart').children).toHaveLength(2));
    kind('wait'); kind('ok'); // the choice is for typed lines only
    clear(); save();
    await waitFor(() => expect(got()).toHaveLength(2));
    expect(writes().filter((w) => w.path.startsWith('advances/')).map((w) => [w.data.medId, w.data.slip])).toEqual([['1', 'OOC-20990101-001']]);
  });

  it('asks when the drug on the slip is one of those typed below, and takes only the rest', async () => {
    await open(); await type('Testazole 400 mg', '60'); attach(ADV);
    const q = await screen.findByTestId('slip-twice');
    expect(q).toHaveTextContent('พิมพ์ไว้ด้านล่างแล้ว 60 ยังไม่ได้กดรับ · ใบนี้ 140 เม็ด');
    fireEvent.click(screen.getByTestId('slip-add')); expect(got()).toHaveLength(0);
    fireEvent.click(within(q).getByRole('button', { name: 'ใช่ — รับเพิ่มอีก 80' }));
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(got().map((w) => w.data.qty)).toEqual([80]));
  });

  it('asks whether the real slip is the same goods; yes books only the rest and gives the earlier units their real lot', async () => {
    waiting(); await open(); attach(REAL);
    const q = await screen.findByTestId('slip-overlap');
    expect(q).toHaveTextContent('รับล่วงหน้าไว้ 140 เม็ด · OOC-20990101-001 · ใบนี้ 350 เม็ด');
    fireEvent.click(screen.getByTestId('slip-add')); expect(screen.queryByTestId('recv-cart')).toBeNull();
    fireEvent.click(within(q).getByRole('button', { name: 'ใช่ — รับเพิ่มอีก 210' }));
    fireEvent.click(screen.getByTestId('slip-ready'));
    expect(screen.getByTestId('slip-row')).toHaveTextContent('รับล่วงหน้าแล้ว 140 · เข้าเพิ่ม 210');
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central')).toHaveLength(1));
    expect(writes().find((w) => w.data.type === 'receive_from_central')!.data.qty).toBe(210);
    expect(writes().find((w) => w.path === 'advances/a1')!.data).toMatchObject({ settled: 140, open: false, real: ['7099002'], closedNote: 'ใบเบิก 7099002' });
    expect(writes().find((w) => w.path === 'lots/L0')!.data.qty).toBe(0);
    expect(writes().filter((w) => w.data.lotNo === 'T1' && w.path.startsWith('lots/')).map((w) => w.data.qty)).toContain(90); // 50 of the 140 had already left substock
  });

  it('a slip fully covered by the earlier goods adds nothing to stock', async () => {
    waiting({ qty: 500 }); await open(); attach(REAL);
    fireEvent.click(within(await screen.findByTestId('slip-overlap')).getByRole('button', { name: 'ใช่ — ไม่ต้องรับเพิ่ม' }));
    expect(screen.getByTestId('slip-add')).toHaveTextContent('ลงรับ 1 รายการ (ยอดไม่เพิ่ม)'); // not "receive": that reads as receiving twice
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().find((w) => w.path === 'advances/a1')?.data).toMatchObject({ settled: 350, open: true, real: ['7099002'] }));
    await waitFor(() => expect(screen.queryByTestId('recv-cart')).toBeNull());
    expect(writes().some((w) => w.data.type === 'receive_from_central')).toBe(false);
  });

  it('a different delivery of the same drug is received in full and leaves the earlier one waiting', async () => {
    waiting(); await open(); attach(REAL);
    fireEvent.click(within(await screen.findByTestId('slip-overlap')).getByRole('button', { name: /ของใหม่ — รับเต็ม 350/ }));
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(writes().find((w) => w.data.type === 'receive_from_central')?.data.qty).toBe(350));
    expect(writes().some((w) => w.path === 'advances/a1')).toBe(false);
  });

  it('knows a slip that only settled earlier goods, which leaves no receipt of its own', async () => {
    waiting({ settled: 140, open: false, real: ['7099002'] }); await open(); attach(REAL);
    expect(await screen.findByText('เคยรับเข้าแล้ว')).toBeInTheDocument();
    expect(screen.getByTestId('slip-add')).toBeDisabled();
  });

  describe('a drug that goes straight to the shelf', () => {
    const shelf = async (floor: number, lots: { id: string; exp: number; qty: number }[], o = {}) => {
      waiting(o); await open(); const m = { ...MEDS[0]!, noSubstock: true, floor }, fl = lots.map((l) => ({ ...l, medId: '1', lotNo: l.id }));
      seedDoc('meds/1', m); fl.forEach((l) => seedDoc('floorLots/' + l.id, l)); seedCollection('floorLots', fl);
      act(() => { fireCollection('meds', [m, ...MEDS.slice(1)]); fireCollection('floorLots', fl); });
    };
    it('handed back: the expiry notes of the shelf go down with it', async () => {
      await shelf(150, [{ id: 'A', exp: 1893456000000, qty: 150 }]);
      fireEvent.click(screen.getByTestId('recv-tab-wait')); fireEvent.click(await screen.findByRole('tab', { name: 'ตามใบ' }));
      fireEvent.click(screen.getByRole('button', { name: 'คืนของ Testazole 400 mg' }));
      fireEvent.click(await screen.findByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
      await waitFor(() => expect(writes().find((w) => w.path === 'meds/1')?.data.floor).toBe(10));
      await waitFor(() => expect(writes().find((w) => w.path === 'floorLots/A')?.data.qty).toBe(10));
    });
    it('the real slip gives its expiry only to what stands on the shelf without one', async () => {
      await shelf(150, [{ id: 'A', exp: 1893456000000, qty: 120 }]); attach(REAL);
      fireEvent.click(within(await screen.findByTestId('slip-overlap')).getByRole('button', { name: 'ใช่ — รับเพิ่มอีก 210' }));
      fireEvent.click(screen.getByTestId('slip-add'));
      await waitFor(() => expect(writes().some((w) => w.path === 'advances/a1')).toBe(true));
      expect(writes().find((w) => w.path.startsWith('floorLots/'))!.data.qty).toBe(30);
    });
  });
  it('a slip accepted by hand under its number is known when its file comes: nothing goes in twice', async () => {
    waiting({ open: false, closedTs: Date.now(), real: ['7099002'], closedNote: 'ใบเบิก 7099002' }); await open(); attach(REAL);
    expect(await screen.findByText('เคยรับเข้าแล้ว')).toBeInTheDocument();
    expect(screen.getByTestId('slip-add')).toBeDisabled();
  });
  it('accepted by hand without a number: the file that comes afterwards asks whether it is the same goods', async () => {
    waiting({ open: false, closedTs: Date.now(), closedNote: 'ปิดเอง' }); await open(); attach(REAL);
    const q = await screen.findByTestId('slip-twice');
    expect(q).toHaveTextContent('รับล่วงหน้าและกดตรวจรับแล้ว 140 (ไม่ได้ใส่เลขที่ใบ) · ใบนี้ 350 เม็ด');
    fireEvent.click(within(q).getByRole('button', { name: 'ใช่ — รับเพิ่มอีก 210' }));
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(got().map((w) => w.data.qty)).toEqual([210]));
  });

  it('รอตรวจรับ: which drug, how many, on which paper; accepting it by hand never touches stock', async () => {
    waiting({ settled: 40 }); seedDoc('advances/a1', record({ settled: 40 })); await open();
    const tab = screen.getByTestId('recv-tab-wait');
    await waitFor(() => expect(tab).toHaveTextContent('รอตรวจรับ / ยืม1'));
    fireEvent.click(tab); fireEvent.click(await screen.findByRole('tab', { name: 'ตามยา' }));
    const row = await screen.findByTestId('una-med');
    expect(row).toHaveTextContent('Testazole 400 mg'); expect(row).toHaveTextContent('100 เม็ด'); expect(row).toHaveTextContent('OOC-20990101-001');
    fireEvent.click(within(row).getByRole('button', { expanded: false }));
    expect(screen.getByTestId('advance-row')).toHaveTextContent('100 เม็ด (จาก 140) · OOC-20990101-001');
    fireEvent.click(screen.getByRole('button', { name: 'ตรวจรับแล้ว Testazole 400 mg' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '7099002' } });
    fireEvent.click(await screen.findByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
    await waitFor(() => expect(screen.queryByTestId('una-med')).toBeNull());
    expect(writes().find((w) => w.path === 'advances/a1')!.data).toMatchObject({ open: false, real: ['7099002'], closedNote: 'ใบเบิก 7099002' });
    expect(writes().some((w) => w.path.startsWith('lots/'))).toBe(false);
  });

  it('รอตรวจรับ: giving borrowed goods back takes them out of substock, provisional lot first, and ends the line', async () => {
    waiting({ qty: 60, slip: '' , lotNo: 'รอใบ' }); seedDoc('advances/a1', record({ qty: 60, slip: '', lotNo: 'รอใบ' }));
    seedCollection('lots', [{ id: 'L0', medId: '1', lotNo: 'รอใบ', qty: 50, loc: 'ชั้น bulk' }, { id: 'L1', medId: '1', lotNo: 'B', exp: 1893456000000, qty: 40, loc: 'ชั้น bulk' }]);
    seedDoc('lots/L0', { medId: '1', lotNo: 'รอใบ', qty: 50 }); seedDoc('lots/L1', { medId: '1', lotNo: 'B', exp: 1893456000000, qty: 40 });
    await open(); act(() => { fireCollection('lots', [{ id: 'L0', medId: '1', lotNo: 'รอใบ', qty: 50 }, { id: 'L1', medId: '1', lotNo: 'B', exp: 1893456000000, qty: 40 }]); });
    fireEvent.click(screen.getByTestId('recv-tab-wait')); fireEvent.click(await screen.findByRole('tab', { name: 'ตามใบ' }));
    expect(screen.getByTestId('una-slip')).toHaveTextContent('ไม่มีเลขที่ใบ');
    fireEvent.click(screen.getByRole('button', { name: 'คืนของ Testazole 400 mg' }));
    expect(await screen.findByText(/substock: 90 → 30/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
    await waitFor(() => expect(writes().find((w) => w.path === 'advances/a1')?.data).toMatchObject({ settled: 60, open: false }));
    expect(writes().find((w) => w.path === 'lots/L0')!.data.qty).toBe(0); expect(writes().find((w) => w.path === 'lots/L1')!.data.qty).toBe(30);
    expect(writes().find((w) => w.data.type === 'count')!.data).toMatchObject({ qty: -60, loc: 'substock', reason: '↩ ยกเลิกรายการคืน · คืนของที่ยืม (ยังไม่ผ่านตรวจรับ)', note: expect.stringMatching(/^คืนของที่ยืม · ไม่มีเลขที่ใบ · รับเมื่อ \d{4}-\d\d-\d\d \d\d:\d\d$/) });
  });

  it('typed goods: borrowed ones need the name of the hospital, and are written down under it', async () => {
    await open(); await type('Demopril 10 mg', '60'); kind('loan'); clear(); save();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); expect(got()).toHaveLength(0);
    fireEvent.change(screen.getByTestId('recv-lender'), { target: { value: 'โรงพยาบาล สมมติ · หนึ่ง' } }); save();
    await waitFor(() => expect(got()).toHaveLength(1));
    expect(got()[0]!.data).toMatchObject({ qty: 60, from: 'รพ.สมมติ หนึ่ง', reason: 'ยืมจาก รพ.สมมติ หนึ่ง', note: expect.stringContaining(' · ยืมจาก รพ.สมมติ หนึ่ง') });
    expect(got()[0]!.data.note).not.toContain('รอใบจริง');
    expect(writes().find((w) => w.path.startsWith('advances/'))!.data).toMatchObject({ medId: '2', qty: 60, open: true, settled: 0, slip: '', lender: 'รพ.สมมติ หนึ่ง', lotNo: 'ยืม รพ.สมมติ หนึ่ง' });
    expect(writes().some((w) => w.path.startsWith('whRequestRounds/'))).toBe(false); // the warehouse still owes what it owes
  });

  it('a slip of the warehouse never settles what another hospital lent', async () => {
    waiting({ lender: 'รพ.สมมติ', slip: '' }); await open(); attach(REAL);
    await screen.findByTestId('slip-add'); expect(screen.queryByTestId('slip-twice')).toBeNull();
    fireEvent.click(screen.getByTestId('slip-add'));
    await waitFor(() => expect(got().map((w) => w.data.qty)).toEqual([350]));
    expect(writes().some((w) => w.path === 'advances/a1')).toBe(false);
  });

  const loanTab = async (o = {}) => {
    waiting({ qty: 60, slip: '', lender: 'รพ.สมมติ', lotNo: 'ยืม รพ.สมมติ', ...o }); seedDoc('advances/a1', record({ qty: 60, slip: '', lender: 'รพ.สมมติ', lotNo: 'ยืม รพ.สมมติ', ...o }));
    seedDoc('lots/L0', { medId: '1', lotNo: 'ยืม รพ.สมมติ', qty: 90 }); seedCollection('lots', [{ id: 'L0', medId: '1', lotNo: 'ยืม รพ.สมมติ', qty: 90 }]);
    await open(); act(() => { fireCollection('lots', [{ id: 'L0', medId: '1', lotNo: 'ยืม รพ.สมมติ', qty: 90 }]); });
    fireEvent.click(screen.getByTestId('recv-tab-wait')); fireEvent.click(await screen.findByRole('tab', { name: 'ตามโรงพยาบาล' }));
  };
  it('a slip with every line accepted closes in one press, stock untouched; a line closed elsewhere stays as it was', async () => {
    const rows = [['a1', 'Testazole 400 mg', {}], ['a2', 'Demopril 10 mg', { medId: '2' }], ['a3', 'Demopril 10 mg', { medId: '2', slip: 'OOC-20990101-009' }]] as const;
    waiting(); seedCollection('advances', rows.map(([id, name, o]) => ({ id, ...record({ name, ...o }) })));
    seedDoc('advances/a2', record({ name: 'Demopril 10 mg', medId: '2' })); seedDoc('advances/a3', record({ name: 'Demopril 10 mg', medId: '2', slip: 'OOC-20990101-009' }));
    await open(); clear(); fireEvent.click(screen.getByTestId('recv-tab-wait'));
    expect(await screen.findAllByTestId('una-slip')).toHaveLength(2); // by slip from the start; a slip of one line needs no such button
    fireEvent.click(screen.getByTestId('una-all'));
    expect(await screen.findByText(/ผ่านตรวจรับครบทั้ง 2 รายการเท่านั้น/)).toHaveTextContent('• Demopril 10 mg 140 เม็ด');
    seedDoc('advances/a2', record({ name: 'Demopril 10 mg', medId: '2', open: false, closedBy: 'x', closedTs: 5 }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7099002' } }); fireEvent.click(screen.getByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
    await waitFor(() => expect(writes().map((w) => w.path)).toEqual(['advances/a1']));
    expect(writes()[0]!.data).toMatchObject({ open: false, real: ['7099002'], closedNote: 'ใบเบิก 7099002' });
  });

  it('a loan gets the day it goes back, for everything from that hospital; a day in the past is refused', async () => {
    await loanTab(); clear();
    fireEvent.click(screen.getByTestId('loan-due')); const box = screen.getByLabelText('วันที่ต้องคืน'), day = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);
    fireEvent.change(box, { target: { value: day(-1) } }); expect(screen.getByTestId('loan-due-save')).toBeDisabled();
    fireEvent.change(box, { target: { value: day(2) } }); fireEvent.click(screen.getByTestId('loan-due-save'));
    expect(await screen.findByText(/อีก 2 วันครบกำหนดคืน/)).toBeInTheDocument();
    expect(writes().map((w) => [w.path, w.data])).toEqual([['advances/a1', { due: day(2) }]]);
  });

  it('borrowed goods stand apart, under the hospital, and go back in parts', async () => {
    await loanTab(); clear();
    expect(screen.getByTestId('una-kind-wait')).toHaveTextContent('ยังไม่ผ่านตรวจรับ 0'); expect(screen.getByTestId('una-kind-loan')).toHaveTextContent('ยืมจาก รพ.อื่น 1');
    expect(screen.getByTestId('una-slip')).toHaveTextContent('รพ.สมมติ'); expect(screen.queryByRole('button', { name: /^ตรวจรับแล้ว / })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'คืนของ Testazole 400 mg' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '61' } }); fireEvent.click(screen.getByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); expect(writes()).toHaveLength(0); // more than was lent
    fireEvent.click(screen.getByRole('button', { name: 'คืนของ Testazole 400 mg' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '20' } }); fireEvent.click(screen.getByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
    await waitFor(() => expect(writes().find((w) => w.path === 'advances/a1')?.data).toMatchObject({ settled: 20, open: true }));
    expect(writes().find((w) => w.path === 'lots/L0')!.data.qty).toBe(70);
    expect(writes().find((w) => w.data.type === 'count')!.data).toMatchObject({ qty: -20, note: 'คืนของที่ยืม · รพ.สมมติ' });
  });
  it('a loan that need not go back is closed without touching stock', async () => {
    await loanTab(); clear();
    fireEvent.click(screen.getByRole('button', { name: 'ไม่ต้องคืน Testazole 400 mg' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'คลังคืนให้แล้ว' } }); fireEvent.click(screen.getByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
    await waitFor(() => expect(writes().find((w) => w.path === 'advances/a1')?.data).toMatchObject({ settled: 60, open: false, closedNote: 'ไม่ต้องคืน — คลังคืนให้แล้ว' }));
    expect(writes().some((w) => w.path.startsWith('lots/'))).toBe(false);
  });
});

// Attaching the warehouse's slip on รับเข้า: read, decide on the doubtful lines, into the receipt, saved as lots.
import { describe, it, expect, beforeEach } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReceiveScreen from './ReceiveScreen';
import ConfirmDialog from '../components/ConfirmDialog';
import PromptDialog from '../components/PromptDialog';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, getLastBatchWrites } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string, whCode: string, o = {}) => ({ id, code: 'MED-' + id, name, whCode, unit: 'เม็ด', dosageForm: 'เม็ด', price: 3, had: false, active: true, parSub: 9000, parFloor: 100, floor: 40, bin: 'A' + id, used30: 0, usedPrev30: 0, volatility: 0, ...o });
const MEDS = [med('1', 'Testazole 400 mg', '9100001'), med('2', 'Demopril 10 mg', '9100099'), med('3', 'Demopril 25 mg', '9100002'), med('4', 'Oldazine 5 mg', '9100004', { active: false })];
const CSV = `ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099001
9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,T1,6
,,1 X 70,140.00,140.00,1/8/2571,ADV,T2,0
9100002,Demopril 10mg tab 10mg,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3
9100004,Oldazine 5mg tab 5mg,1 X 100,50.00,50.00,29/5/2572,ANB001,O1,3
รายการรวม,4,รายการ,มูลค่ารวม,"1,090.00"`;
const attach = (text = CSV) => { const f = new File([text], 'slip.csv'); Object.defineProperty(f, 'arrayBuffer', { value: async () => { const u = new TextEncoder().encode(text); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); } }); fireEvent.change(screen.getByTestId('slip-file'), { target: { files: [f] } }); };
function Leave() { const [on, setOn] = useState(true); return <>{on && <ReceiveScreen />}<ConfirmDialog /><PromptDialog /><button onClick={() => setOn(!on)}>ไปกลับ</button></>; }
async function open() {
  MEDS.forEach((m) => seedDoc('meds/' + m.id, m));
  renderWithApp(<Leave />);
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
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('เพิ่มลงใบรับ 3 รายการ'));
    fireEvent.click(screen.getByTestId('slip-ready'));
    fireEvent.change(screen.getByLabelText('จำนวนรับ Testazole 400 mg lot T2'), { target: { value: '60' } });
    fireEvent.click(screen.getByTestId('slip-add'));
    const cart = await screen.findByTestId('recv-cart');
    expect(cart).toHaveTextContent('lot T1 · exp 25 พ.ค. 71 · 350 เม็ด');
    expect(screen.queryByTestId('wh-slip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'รับเข้า substock' }));
    await waitFor(() => expect(getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.data.type === 'receive_from_central')).toHaveLength(3));
    const w = getAllTransactionLogs().flatMap((l) => l.writes);
    const lots = w.filter((x) => 'lotNo' in x.data).map((x) => [x.data.medId, x.data.lotNo, x.data.qty, x.data.exp]).sort();
    expect(lots).toEqual([['1', 'T1', 350, Date.UTC(2028, 4, 25)], ['1', 'T2', 60, Date.UTC(2028, 7, 1)], ['2', 'D1', 1000, Date.UTC(2029, 4, 29)]]);
    expect(w.find((x) => x.data.type === 'receive_from_central' && x.data.medId === '2')!.data.note).toBe('ใบเบิก 7099001 · lot D1 exp 29 พ.ค. 72 · ใบคลัง 2x500 · ANB001 · คลังเหลือ lot นี้ 3 แพ็ค');
  });

  it('keeps what the warehouse charged, the maker, lot and expiry of every line, apart from the selling price', async () => {
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('เพิ่มลงใบรับ 2 รายการ'));
    fireEvent.click(screen.getByTestId('slip-add'));
    await screen.findByTestId('recv-cart');
    fireEvent.click(screen.getByRole('button', { name: 'รับเข้า substock' }));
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
    await waitFor(() => expect(screen.getByTestId('slip-add')).toHaveTextContent('เพิ่มลงใบรับ 1 รายการ'));
    fireEvent.click(screen.getByTestId('slip-add'));
    expect(await screen.findByTestId('recv-cart')).toHaveTextContent('14 ขวด');
  });

  it('stops a slip that was already received until somebody says it is meant', async () => {
    seedCollection('txs', [{ id: 'r1', type: 'receive_from_central', name: 'Testazole 400 mg', medId: '1', qty: 350, unit: 'เม็ด', by: 'x', ts: Date.now() - 3 * 86400000, note: 'ใบเบิก 7099001 · lot T1 exp 25 พ.ค. 71' }]);
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    expect(await screen.findByText('เคยรับเข้าแล้ว')).toBeInTheDocument();
    expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(screen.getByTestId('slip-sure'));
    expect(screen.getByTestId('slip-add')).toBeEnabled();
  });

  it('keeps each slip number on its own lines when two slips share a receipt, and leaves the typed number field alone', async () => {
    await open(); attach(REAL); fireEvent.click(await screen.findByTestId('slip-add')); await screen.findByTestId('recv-cart');
    attach(REAL); expect(await screen.findByText('อยู่ในใบรับด้านล่างแล้ว')).toBeInTheDocument(); expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'เอาไฟล์ออก' }));
    attach(CSV.split('\n').slice(0, 3).join('\n').replace('T1', 'T8')); fireEvent.click(await screen.findByTestId('slip-add'));
    await waitFor(() => expect(screen.getByTestId('recv-cart').children).toHaveLength(3));
    save();
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central')).toHaveLength(3));
    expect(writes().filter((w) => w.data.type === 'receive_from_central').map((w) => String(w.data.note).split(' · ').slice(0, 2).join(' ').split(' exp')[0]).sort()).toEqual(['ใบเบิก 7099001 lot T2', 'ใบเบิก 7099001 lot T8', 'ใบเบิก 7099002 lot T1']);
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
    const cart = await screen.findByTestId('recv-cart'); expect(cart.children).toHaveLength(1); expect(cart).toHaveTextContent('20 เม็ด');
    save();
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central').map((w) => w.data.qty)).toEqual([20]));
    expect(writes().find((w) => w.data.type === 'receive_from_central')!.data.note).toContain('หักที่รับแล้ว 50');
  });

  it('has nothing to add when all of it is already in, and takes the full slip when it is another delivery', async () => {
    round(420); await open(); attach(TWO);
    fireEvent.click(within(await screen.findByTestId('slip-twice')).getByRole('button', { name: 'ใช่ — ไม่ต้องรับซ้ำ' }));
    expect(screen.getByText(/รับเข้าไปครบแล้ว/)).toBeInTheDocument(); expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(within(screen.getByTestId('slip-already')).getAllByRole('button', { name: 'เปลี่ยนคำตอบ' })[0]!);
    fireEvent.click(within(await screen.findByTestId('slip-twice')).getByRole('button', { name: 'ไม่ใช่ ของใหม่ — รับเต็ม 420' }));
    expect(screen.getByTestId('slip-add')).toHaveTextContent('เพิ่มลงใบรับ 2 รายการ');
    expect(screen.getByTestId('slip-compare')).toHaveTextContent('ไม่ได้ขอ 0'); // it was asked for: too much, not unasked
    expect(screen.getByTestId('slip-compare')).toHaveTextContent('มาเกินที่ขอ 1 ตัว');
  });

  it('does not ask when the rest of a part delivery arrives, nor once per drug for a slip received before', async () => {
    round(0, { 1: { qty: 840, curBalanceAtPrint: 0, receivedQty: 420 } }); await open(); attach(TWO);
    await waitFor(() => expect(screen.getByTestId('slip-compare')).toHaveTextContent('ครบ 1'));
    expect(screen.queryByTestId('slip-twice')).toBeNull(); expect(screen.getByTestId('slip-add')).toHaveTextContent('เพิ่มลงใบรับ 2 รายการ');
  });

  it('asks once about the slip itself when that slip was received before', async () => {
    round(420); seedCollection('txs', [{ id: 'r1', type: 'receive_from_central', name: 'Testazole 400 mg', medId: '1', qty: 350, unit: 'เม็ด', by: 'x', ts: Date.now() - 3 * 86400000, note: 'ใบเบิก 7099001 · lot T1 exp 25 พ.ค. 71' }]);
    await open(); attach(TWO); await screen.findByText('เคยรับเข้าแล้ว');
    expect(screen.queryByTestId('slip-twice')).toBeNull(); expect(screen.getByTestId('slip-add')).toBeDisabled();
  });

  it('still warns about a slip received before when somebody leaves the screen and comes back', async () => {
    seedCollection('txs', [{ id: 'r1', type: 'receive_from_central', name: 'Testazole 400 mg', medId: '1', qty: 350, unit: 'เม็ด', by: 'x', ts: Date.now() - 86400000, note: 'ใบเบิก 7099001 · lot T1 exp 25 พ.ค. 71' }]);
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
    expect(screen.getByTestId('recv-cart')).toHaveTextContent('lot A1');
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
const save = () => fireEvent.click(screen.getByRole('button', { name: 'รับเข้า substock' }));

describe('รับล่วงหน้า รอใบจริง', () => {
  beforeEach(() => localStorage.clear());
  it('receives goods handed over before acceptance at once and writes down that the slip is awaited', async () => {
    await open(); attach(ADV);
    expect(await screen.findByTestId('slip-advance')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('slip-add'));
    expect(await screen.findByTestId('recv-cart')).toHaveTextContent('รอใบจริง');
    save();
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central')).toHaveLength(1));
    const rec = writes().find((w) => w.path.startsWith('advances/'))!, tx = writes().find((w) => w.data.type === 'receive_from_central')!;
    expect(rec.data).toMatchObject({ medId: '1', qty: 140, settled: 0, open: true, slip: 'OOC-20990101-001', lotNo: 'รอใบ OOC-20990101-001', txId: tx.path.split('/')[1] });
    expect(tx.data.note).toContain('รับล่วงหน้า รอใบจริง');
  });

  it('asks whether the real slip is the same goods; yes books only the rest and gives the earlier units their real lot', async () => {
    waiting(); await open(); attach(REAL);
    const q = await screen.findByTestId('slip-overlap');
    expect(q).toHaveTextContent('รับล่วงหน้าไว้ 140 เม็ด · OOC-20990101-001 · ใบนี้ 350 เม็ด');
    fireEvent.click(screen.getByTestId('slip-add')); expect(screen.queryByTestId('recv-cart')).toBeNull();
    fireEvent.click(within(q).getByRole('button', { name: 'ใช่ — รับเพิ่มอีก 210' }));
    fireEvent.click(screen.getByTestId('slip-add'));
    expect(await screen.findByTestId('recv-cart')).toHaveTextContent('หักรับล่วงหน้า 140 · เข้าเพิ่ม 210');
    save();
    await waitFor(() => expect(writes().filter((w) => w.data.type === 'receive_from_central')).toHaveLength(1));
    expect(writes().find((w) => w.data.type === 'receive_from_central')!.data.qty).toBe(210);
    expect(writes().find((w) => w.path === 'advances/a1')!.data).toMatchObject({ settled: 140, open: false, real: ['7099002'], closedNote: 'ใบเบิก 7099002' });
    expect(writes().find((w) => w.path === 'lots/L0')!.data.qty).toBe(0);
    expect(writes().filter((w) => w.data.lotNo === 'T1' && w.path.startsWith('lots/')).map((w) => w.data.qty)).toContain(90); // 50 of the 140 had already left substock
  });

  it('a slip fully covered by the earlier goods adds nothing to stock', async () => {
    waiting({ qty: 500 }); await open(); attach(REAL);
    fireEvent.click(within(await screen.findByTestId('slip-overlap')).getByRole('button', { name: 'ใช่ — ไม่ต้องรับเพิ่ม' }));
    fireEvent.click(screen.getByTestId('slip-add')); await screen.findByTestId('recv-cart'); save();
    await waitFor(() => expect(writes().find((w) => w.path === 'advances/a1')?.data).toMatchObject({ settled: 350, open: true, real: ['7099002'] }));
    await waitFor(() => expect(screen.queryByTestId('recv-cart')).toBeNull());
    expect(writes().some((w) => w.data.type === 'receive_from_central')).toBe(false);
  });

  it('a different delivery of the same drug is received in full and leaves the earlier one waiting', async () => {
    waiting(); await open(); attach(REAL);
    fireEvent.click(within(await screen.findByTestId('slip-overlap')).getByRole('button', { name: /ของใหม่ — รับเต็ม 350/ }));
    fireEvent.click(screen.getByTestId('slip-add')); await screen.findByTestId('recv-cart'); save();
    await waitFor(() => expect(writes().find((w) => w.data.type === 'receive_from_central')?.data.qty).toBe(350));
    expect(writes().some((w) => w.path === 'advances/a1')).toBe(false);
  });

  it('knows a slip that only settled earlier goods, which leaves no receipt of its own', async () => {
    waiting({ settled: 140, open: false, real: ['7099002'] }); await open(); attach(REAL);
    expect(await screen.findByText('เคยรับเข้าแล้ว')).toBeInTheDocument();
    expect(screen.getByTestId('slip-add')).toBeDisabled();
  });

  it('รอตรวจรับ: which drug, how many, on which paper; accepting it by hand never touches stock', async () => {
    waiting({ settled: 40 }); seedDoc('advances/a1', record({ settled: 40 })); await open();
    const tab = screen.getByTestId('recv-tab-wait');
    await waitFor(() => expect(tab).toHaveTextContent('รอตรวจรับ1'));
    fireEvent.click(tab);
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
    expect(screen.getByTestId('una-slip')).toHaveTextContent('ยืม · ไม่มีใบ');
    fireEvent.click(screen.getByRole('button', { name: 'คืนของ Testazole 400 mg' }));
    expect(await screen.findByText(/substock: 90 → 30/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^(ยืนยัน|ตกลง)/ }));
    await waitFor(() => expect(writes().find((w) => w.path === 'advances/a1')?.data).toMatchObject({ settled: 60, open: false }));
    expect(writes().find((w) => w.path === 'lots/L0')!.data.qty).toBe(0); expect(writes().find((w) => w.path === 'lots/L1')!.data.qty).toBe(30);
    expect(writes().find((w) => w.data.type === 'count')!.data).toMatchObject({ qty: -60, loc: 'substock', reason: '↩ ยกเลิกรายการคืน · คืนของที่ยืม (ยังไม่ผ่านตรวจรับ)', note: 'คืนของที่ยืม · ไม่มีเลขที่ใบ' });
  });
});

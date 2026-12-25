// Attaching the warehouse's slip on รับเข้า: read, decide on the doubtful lines, into the receipt, saved as lots.
import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReceiveScreen from './ReceiveScreen';
import ConfirmDialog from '../components/ConfirmDialog';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string, whCode: string, o = {}) => ({ id, code: 'MED-' + id, name, whCode, unit: 'เม็ด', dosageForm: 'เม็ด', price: 3, had: false, active: true, parSub: 9000, parFloor: 100, floor: 40, bin: 'A' + id, used30: 0, usedPrev30: 0, volatility: 0, ...o });
const MEDS = [med('1', 'Testazole 400 mg', '9100001'), med('2', 'Demopril 10 mg', '9100099'), med('3', 'Demopril 25 mg', '9100002'), med('4', 'Oldazine 5 mg', '9100004', { active: false })];
const CSV = `ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099001
9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,T1,6
,,1 X 70,140.00,140.00,1/8/2571,ADV,T2,0
9100002,Demopril 10mg tab 10mg,2 X 500,100.00,200.00,29/5/2572,ANB001,D1,3
9100004,Oldazine 5mg tab 5mg,1 X 100,50.00,50.00,29/5/2572,ANB001,O1,3
รายการรวม,4,รายการ,มูลค่ารวม,"1,090.00"`;
const attach = (text = CSV) => { const f = new File([text], 'slip.csv'); Object.defineProperty(f, 'arrayBuffer', { value: async () => { const u = new TextEncoder().encode(text); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); } }); fireEvent.change(screen.getByTestId('slip-file'), { target: { files: [f] } }); };
async function open() {
  MEDS.forEach((m) => seedDoc('meds/' + m.id, m));
  renderWithApp(<><ReceiveScreen /><ConfirmDialog /></>);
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

  it('stops a slip that was already received until somebody says it is meant', async () => {
    seedCollection('txs', [{ id: 'r1', type: 'receive_from_central', name: 'Testazole 400 mg', medId: '1', qty: 350, unit: 'เม็ด', by: 'x', ts: Date.now() - 3 * 86400000, note: 'ใบเบิก 7099001 · lot T1 exp 25 พ.ค. 71' }]);
    await open(); attach(CSV.split('\n').slice(0, 3).join('\n'));
    expect(await screen.findByText('เคยรับเข้าแล้ว')).toBeInTheDocument();
    expect(screen.getByTestId('slip-add')).toBeDisabled();
    fireEvent.click(screen.getByTestId('slip-sure'));
    expect(screen.getByTestId('slip-add')).toBeEnabled();
  });

  it('says why a file cannot be used and leaves the button there', async () => {
    await open(); attach('ชื่อยา,จำนวน\nA,5');
    expect(await screen.findByRole('alert')).toHaveTextContent('ไม่พบรายการยาในไฟล์นี้');
    expect(screen.getByTestId('slip-drop')).toBeEnabled();
  });
});

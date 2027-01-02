// Scanning a shelf label to refill: "ยืนยัน · สแกนตัวต่อไป" only ever put the drug in the basket. Now the sheet saves, and says so when it does not.
import { describe, it, expect } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import ScanConfirmSheet from './ScanConfirmSheet';
import ConfirmDialog from './ConfirmDialog';
import Toast from './Toast';
import { useApp } from '../store/AppContext';
import { encodeQr } from '../utils/qr';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import { signInAs, fireCollection, fireDoc, hasListener, seedCollection, seedDoc, getAllTransactionLogs, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';

const MED = { id: 'a', code: 'MED-0001', name: 'Testazole 400 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: true, active: true, parSub: 1000, parFloor: 500, floor: 10, bin: 'A1', packSize: 50, used30: 0, usedPrev30: 0, volatility: 0 };
const LOT = { id: 'l1', medId: 'a', qty: 300 };
let app: ReturnType<typeof useApp>;
const Page = () => { app = useApp(); return <><ScanConfirmSheet /><ConfirmDialog /><Toast /></>; };
const booked = () => getAllTransactionLogs().flatMap((t) => t.writes).filter((w) => w.path.startsWith('txs/')).map((w) => w.data.qty);
async function scan(code = encodeQr('med', MED.code), found = 'scan-save-next') {
  renderWithApp(<><Page /><SayYes /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  act(() => { fireCollection('meds', [MED]); fireCollection('lots', [LOT]); fireDoc('meta/settings', { requireHadScan: true }); });
  seedDoc('meds/a', MED); seedDoc('lots/l1', LOT); seedCollection('lots', [LOT]);
  act(() => { app.openScanSearch('transfer'); });
  await act(async () => { await app.qrDecoded(code); });
  return screen.findByTestId(found);
}

describe('the sheet after a scan', () => {
  it('saves that drug and goes back to the camera; a high-alert drug was proved by the scan itself', async () => {
    const save = await scan();
    expect(save).toHaveTextContent('บันทึกเติม 1 กล่อง แล้วสแกนต่อ');
    await act(async () => { fireEvent.click(save); });
    await waitFor(() => expect(booked()).toEqual([50]));
    await waitFor(() => expect(app.state.cart).toEqual({}));
    expect(app.state.qrOpen).toBe(true); expect(app.state.scanConfirmMedId).toBeNull();
    expect(await screen.findByText('เติม Testazole 400 mg 1 กล่อง แล้ว')).toBeInTheDocument();
  });
  it('"ใส่ตะกร้าไว้ก่อน" books nothing and says so on the button', async () => {
    await scan();
    const later = screen.getByRole('button', { name: /ใส่ตะกร้าไว้ก่อน/ });
    expect(later).toHaveTextContent('ยังไม่บันทึก');
    fireEvent.click(later);
    expect(booked()).toEqual([]); expect(app.state.cart).toEqual({ a: 50 }); expect(app.state.qrOpen).toBe(false);
  });
  it('a refused save leaves the drug in the basket', async () => {
    await scan(); failNextTransactionCommitWritingPathPrefix('meds/a', 2);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'บันทึกแล้วกลับ' })); });
    await waitFor(() => expect(app.state.busy['refill:a']).toBeFalsy());
    expect(app.state.cart).toEqual({ a: 50 }); expect(screen.queryByText(/กล่อง แล้ว$/)).toBeNull();
  });
  it('the label of a shelf does not prove a high-alert drug: its own label is asked for before anything can be saved', async () => {
    const ask = await scan(encodeQr('loc', 'LOC-A1'), 'scan-had-first');
    expect(app.state.hadOk).toEqual({}); expect(screen.queryByTestId('scan-save-next')).toBeNull();
    expect(screen.getByRole('button', { name: 'บันทึกแล้วกลับ' })).toBeDisabled();
    fireEvent.click(ask);
    expect(app.state.qrOpen).toBe(true);
    await act(async () => { await app.qrDecoded(encodeQr('med', 'MED-0999')); });
    expect(app.state.hadOk).toEqual({});
    await act(async () => { await app.qrDecoded(encodeQr('med', MED.code)); });
    await act(async () => { fireEvent.click(await screen.findByTestId('scan-save-next')); });
    await waitFor(() => expect(booked()).toEqual([50]));
  });
});

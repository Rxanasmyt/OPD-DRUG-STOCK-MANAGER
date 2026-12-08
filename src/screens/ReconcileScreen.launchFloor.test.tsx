// A covered date older than the app itself (a file stating Buddhist year 2555 → 2012) must never start the "missing working days" arithmetic:
// the banner once read "ล่าสุดถึงวันที่ 04 ก.ค. 55 — ค้างอีก 3763 วันทำการ".
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as XLSX from 'xlsx';
import ReconcileScreen from './ReconcileScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'Drug A 10 mg เม็ด', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
  parSub: 500, parFloor: 100, floor: 500, bin: 'A1', used30: 600, usedPrev30: 600, volatility: 0,
};

function oldFile(): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['รายงานการใช้ยา 4 กรกฎาคม 2555 - 4 กรกฎาคม 2555'], ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน'],
    [1, 'Drug A', '10 mg', 'เม็ด', 3, 5],
  ]), 'P1');
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], 'old.xlsx');
}
function Harness() {
  const { processHosxpFile } = useApp();
  return (<><button onClick={() => processHosxpFile(oldFile())}>attach</button><ReconcileScreen /></>);
}

describe('reconcile dates before the app existed', () => {
  it('a stored reconcile "covering" 2012 is not counted: no missing-days warning, treated as never reconciled', async () => {
    renderWithApp(<ReconcileScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    fireCollection('txs', [{ id: 't1', type: 'reconcile_hosxp', medId: 'm1', ts: Date.now() - 86400000, coveredFrom: '2012-07-04', coveredTo: '2012-07-04' }]);
    await screen.findByText('ยังไม่มีประวัติการตัดยอด HOSxP ในระบบนี้เลย');
    expect(screen.queryByText(/ค้างอีก/)).not.toBeInTheDocument();
  });

  it('a file whose own title date is before the app existed does not become the covered range', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    await user.click(screen.getByRole('button', { name: 'attach' }));
    await screen.findByTestId('hosxp-file-verify');
    const from = (await screen.findByLabelText('จากวันที่')) as HTMLInputElement;
    expect(from.value).not.toContain('2012');
    // nothing proven → the pharmacist has to pick the day; the commit stays closed until then
    expect(screen.getByRole('button', { name: /ตัดยอดหน้างานตามไฟล์นี้/ })).toBeDisabled();
  });
});

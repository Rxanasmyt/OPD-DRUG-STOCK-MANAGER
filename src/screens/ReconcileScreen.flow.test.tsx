// The guided HOSxP flow: stepper, one status card, accept-all-safe, persistent result card with
// clamped warnings, and undo.
import { describe, it, expect, vi } from 'vitest';
import * as csvMod from '../utils/csv';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import ReconcileScreen from './ReconcileScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import Toast from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getLastTransactionWrites } from '../test-utils/firebaseTestDouble';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'AMLODIPINE 10 mg เม็ด', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 100, bin: 'C4-6', used30: 3000, usedPrev30: 3000, volatility: 0,
};

function Harness({ text }: { text: string }) {
  const { state, setHosxpText, processHosxp } = useApp();
  useEffect(() => { if (!state.hosxpText) setHosxpText(text); }, [state.hosxpText, setHosxpText, text]);
  return (<><button onClick={() => void processHosxp()}>process</button><ReconcileScreen /><Toast /><ConfirmDialog /></>);
}

async function setup(text: string, floor = 100) {
  const user = userEvent.setup();
  renderWithApp(<Harness text={text} />);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [{ ...MED, floor }]);
  seedDoc('meds/m1', { floor });
  await user.click(screen.getByRole('button', { name: 'process' }));
  return user;
}

describe('ReconcileScreen — guided flow', () => {
  it('shows a stepper and ONE status card: blocked until the safe suggestion is accepted, then ready', async () => {
    const user = await setup('AMLODIPINE 10 mg tablet film,40');
    const status = await screen.findByTestId('reconcile-status');
    expect(status).toHaveAttribute('data-ready', '0');
    expect(status).toHaveTextContent('ยังมี 1 รายการที่ต้องตัดสินใจ');
    expect(screen.getByTestId('reconcile-stepper').querySelector('[aria-current="step"]')).toHaveTextContent('2. แก้รายการ');

    await user.click(screen.getByTestId('accept-safe-all'));
    await waitFor(() => expect(screen.getByTestId('reconcile-status')).toHaveAttribute('data-ready', '1'));
    expect(screen.getByTestId('reconcile-status')).toHaveTextContent('พร้อมตัดยอด');
    expect(screen.getByTestId('reconcile-status')).toHaveTextContent(/40\s*หน่วยที่จะตัด/);
    expect(screen.getByTestId('reconcile-stepper').querySelector('[aria-current="step"]')).toHaveTextContent('3. ตรวจสรุป');
  });

  it('warns BEFORE commit when the floor cannot cover the file, then keeps a persistent result with the clamp and an undo', async () => {
    const user = await setup('AMLODIPINE 10 mg เม็ด,150', 100);
    await screen.findByText(/ยอดหน้างานมีแค่ 100 เม็ด แต่ไฟล์จ่าย 150/);
    expect(screen.getByTestId('reconcile-status')).toHaveTextContent(/1\s*ยอดหน้างานไม่พอ/);

    await user.click(screen.getByRole('button', { name: /ตัดยอดหน้างานตามไฟล์นี้/ }));
    const result = await screen.findByTestId('reconcile-result');
    expect(result).toHaveTextContent('ตัดยอดเสร็จแล้ว');
    expect(result).toHaveTextContent('จ่าย 150 · ตัดได้ 100 · ขาด 50 เม็ด');
    const floorAfterCommit = getLastTransactionWrites().find((w) => 'floor' in (w.data as object));
    expect((floorAfterCommit!.data as { floor: number }).floor).toBe(0);

    // undo gives back exactly what was taken (100), as a reversal tx with negative reportedQty
    seedDoc('meds/m1', { floor: 0 });
    // undo first reads the covered range's rows back from the server (to refuse a second reversal): in real Firestore the deduction just written is there
    const forward = getLastTransactionWrites().find((w) => w.kind === 'set' && w.path.startsWith('txs/'))!.data;
    seedCollection('txs', [forward]);
    await user.click(screen.getByRole('button', { name: /ย้อนการตัดยอดครั้งนี้/ }));
    await user.click(await screen.findByRole('button', { name: /ตกลง|ยืนยัน|ดำเนินการ|ใช่/ }));
    await waitFor(() => expect(screen.getByTestId('reconcile-result')).toHaveTextContent('ย้อนการตัดยอดแล้ว'));
    const writes = getLastTransactionWrites();
    expect((writes.find((w) => 'floor' in (w.data as object))!.data as { floor: number }).floor).toBe(100);
    const rev = writes.find((w) => (w.data as { reason?: string }).reason === 'ย้อนการตัดยอด HOSxP')!.data as { qty: number; reportedQty: number };
    expect(rev.qty).toBe(100);
    expect(rev.reportedQty).toBe(-150);
  });

  it('counting a short drug from here and coming back: no shortage any more, and nothing is taken off the fresh count', async () => {
    await setup('AMLODIPINE 10 mg เม็ด,150', 100);
    await screen.findByText(/ยอดหน้างานมีแค่ 100 เม็ด แต่ไฟล์จ่าย 150/);
    fireCollection('meds', [{ ...MED, floor: 80, lastCountTs: Date.now() }]);
    expect(await screen.findByTestId('counted-note')).toHaveTextContent('1 รายการนับหน้างานหลังช่วงนี้แล้ว — ไม่ตัดซ้ำ');
    expect(screen.queryByText(/ยอดหน้างานมีแค่/)).toBeNull();
    expect(screen.getByTestId('reconcile-status')).toHaveTextContent(/0\s*หน่วยที่จะตัด/);
  });

  it('blocks the commit until a far-above-normal quantity is acknowledged', async () => {
    // normal ~150/weekday → 2,000 in a one-day range is a wrong-range/unit/typo candidate
    const user = await setup('AMLODIPINE 10 mg เม็ด,2000', 5000);
    const status = await screen.findByTestId('reconcile-status');
    expect(status).toHaveAttribute('data-ready', '0');
    expect(status).toHaveTextContent('ยืนยันตัวเลขที่สูงผิดปกติ 1 รายการ');
    expect(await screen.findByTestId('unusual-row')).toHaveTextContent(/สูงกว่าปกติ/);
    expect(screen.getByRole('button', { name: /ตัดยอดหน้างานตามไฟล์นี้/ })).toBeDisabled();

    await user.click(within(screen.getByTestId('ack-unusual')).getByRole('checkbox'));
    await waitFor(() => expect(screen.getByTestId('reconcile-status')).toHaveAttribute('data-ready', '1'));
    expect(screen.getByRole('button', { name: /ตัดยอดหน้างานตามไฟล์นี้/ })).not.toBeDisabled();
  });

  it('exports the match result as a CSV with the reason an unmatched row did not match', async () => {
    const downloaded: (string | number)[][][] = [];
    vi.spyOn(csvMod, 'downloadCsv').mockImplementation(async (rows) => { downloaded.push(rows as (string | number)[][]); return 'saved'; });
    const user = await setup('AMLODIPINE 10 mg tablet film,40\nTOTALLY UNKNOWN DRUG,7');
    await user.click(await screen.findByTestId('export-match-csv'));
    await waitFor(() => expect(downloaded.length).toBe(1));
    const rows = downloaded[0];
    expect(rows[0]).toContain('ชื่อในไฟล์');
    const amlo = rows.find((r) => String(r[1]).startsWith('AMLODIPINE'))!;
    expect(String(amlo[3])).toBe('จับคู่ไม่ได้');
    expect(String(amlo[9])).toMatch(/คล้าย "AMLODIPINE 10 mg เม็ด".*ปลอดภัยที่จะยอมรับ/);
    const unk = rows.find((r) => String(r[1]).startsWith('TOTALLY'))!;
    expect(String(unk[9])).toBe('ไม่มียาที่คล้าย');
  });
});

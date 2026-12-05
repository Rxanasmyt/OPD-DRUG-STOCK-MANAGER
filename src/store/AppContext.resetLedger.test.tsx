// resetAllQuantities (admin "go-live" wipe) must leave every stock card consistent: one 'count' row per stage that actually held stock, taking it to 0,
// written in the same batches as the wipe — otherwise the cards disagree with the live stock forever and the daily drift check cries wolf.
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import PromptDialog from '../components/PromptDialog';
import { signInAs, fireCollection, hasListener, seedCollection, getLastBatchWrites } from '../test-utils/firebaseTestDouble';

const MEDS = [
  { id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 },
  { id: 'm2', code: 'MED-0002', name: 'Empty Drug', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 0, bin: 'A2', used30: 0, usedPrev30: 0, volatility: 0 },
];
function Harness() { const { resetAllQuantities } = useApp(); return <button onClick={() => void resetAllQuantities()}>reset-all</button>; }

describe('resetAllQuantities — keeps the stock cards consistent', () => {
  it('writes a count row per stage that held stock (floor 40, substock 300+120) and none for an empty drug', async () => {
    const user = userEvent.setup();
    renderWithApp(<><Harness /><ConfirmDialog /><PromptDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', MEDS);
    seedCollection('meds', MEDS);
    seedCollection('lots', [{ id: 'l1', medId: 'm1', qty: 300, lotNo: 'A' }, { id: 'l2', medId: 'm1', qty: 120, lotNo: 'B' }, { id: 'l3', medId: 'm2', qty: 0, lotNo: 'C' }]);
    seedCollection('floorLots', []);
    await user.click(screen.getByRole('button', { name: 'reset-all' }));
    await user.click(await screen.findByRole('button', { name: /ตกลง|ยืนยัน|ดำเนิน/ }));
    await user.type(await screen.findByRole('textbox'), 'RESET');
    await user.click(await screen.findByRole('button', { name: /ตกลง|ยืนยัน|ดำเนิน/ }));
    await waitFor(() => expect(getLastBatchWrites().some((w) => w.kind === 'set' && w.path.startsWith('txs/'))).toBe(true));
    const rows = getLastBatchWrites().filter((w) => w.kind === 'set' && w.path.startsWith('txs/')).map((w) => w.data as { medId: string; qty: number; loc: string; type: string; reason: string });
    expect(rows.map((r) => [r.medId, r.loc, r.qty]).sort()).toEqual([['m1', 'floor', -40], ['m1', 'substock', -420]]);
    expect(rows.every((r) => r.type === 'count' && r.reason === 'รีเซ็ตจำนวนทั้งหมด (Admin)')).toBe(true);
    // the wipe itself still happens
    expect(getLastBatchWrites().filter((w) => w.kind === 'delete').length).toBe(3);
    void vi;
  });
});

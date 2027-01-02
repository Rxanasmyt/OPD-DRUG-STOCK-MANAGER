// Regression test for a real audit finding: updateMedFull always wrote the edit form's FULL
// snapshot straight over the live doc, with no check for whether it had changed since the form
// opened. Two admins editing the SAME med around the same time, each touching a DIFFERENT field,
// meant whoever saved second silently reverted the other's change back to their own form's
// stale snapshot — a true lost update, with no warning. See AppContext.tsx's own "Bug fix
// (lost-update race, audit finding)" comment on updateMedFull.
import { describe, it, expect, vi } from 'vitest';
import { getDoc, updateDoc } from 'firebase/firestore';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import Toast from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import { signInAs, fireCollection, getAllTransactionLogs, getLastBatchWrites, hasListener, keepTransactionWrites, loseNextTransactionAnswer, seedCollection, seedDoc } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';

const MED = {
  id: asMedId('m1'), code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floorMin: 10, floor: 40, bin: 'A1',
  ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 0, usedPrev30: 0,
};

function UpdateHarness({ baseline, price }: { baseline: typeof MED | null; price: number }) {
  const { updateMedFull } = useApp();
  return (
    <button onClick={() => updateMedFull(MED.id, {
      name: MED.name, unit: MED.unit, dosageForm: MED.dosageForm, price, had: MED.had,
      bin: MED.bin, parSub: MED.parSub, parFloor: MED.parFloor, floorMin: MED.floorMin,
      ward: MED.ward, noSubstock: MED.noSubstock, volatility: MED.volatility,
    }, baseline as never)}>
      save
    </button>
  );
}

describe('updateMedFull — lost-update race regression', () => {
  it('warns before overwriting a field someone else changed since the form opened, and blocks on cancel', async () => {
    const user = userEvent.setup();
    renderWithApp(<><UpdateHarness baseline={MED} price={5} /><Toast /><ConfirmDialog /></>);
    await signInAs('admin0', { role: 'admin', name: 'แอดมิน หนึ่ง', username: 'admin0' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    // Another admin already bumped the live price to 3 (bin unchanged) since this form's
    // baseline (price 1) was captured — this admin's own form still shows price 5 for a
    // DIFFERENT reason (a quarterly update), unaware of the other change.
    seedDoc('meds/m1', { ...MED, price: 3 });

    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText(/มีคนอื่นแก้ไข.*ราคา/);
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));

    // Blocked before ever writing — confirmed via the toast never showing a save-succeeded message.
    expect(screen.queryByText(/บันทึกข้อมูล.*แล้ว/)).not.toBeInTheDocument();
  });

  it('saves directly with no warning when nothing changed since the form opened', async () => {
    const user = userEvent.setup();
    renderWithApp(<><UpdateHarness baseline={MED} price={5} /><Toast /><ConfirmDialog /></>);
    await signInAs('admin0', { role: 'admin', name: 'แอดมิน หนึ่ง', username: 'admin0' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    seedDoc('meds/m1', MED); // live doc still matches the baseline exactly

    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText('บันทึกข้อมูล Paracetamol 500mg แล้ว');
    expect(screen.queryByText(/มีคนอื่นแก้ไข/)).not.toBeInTheDocument();
  });

  it('saves directly with no baseline at all (e.g. a caller that opts out of the check)', async () => {
    const user = userEvent.setup();
    renderWithApp(<><UpdateHarness baseline={null} price={5} /><Toast /><ConfirmDialog /></>);
    await signInAs('admin0', { role: 'admin', name: 'แอดมิน หนึ่ง', username: 'admin0' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    seedDoc('meds/m1', { ...MED, price: 3 }); // would conflict if a baseline were provided

    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText('บันทึกข้อมูล Paracetamol 500mg แล้ว');
  });

  it('proceeds with the overwrite once confirmed', async () => {
    const user = userEvent.setup();
    renderWithApp(<><UpdateHarness baseline={MED} price={5} /><Toast /><ConfirmDialog /></>);
    await signInAs('admin0', { role: 'admin', name: 'แอดมิน หนึ่ง', username: 'admin0' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    seedDoc('meds/m1', { ...MED, price: 3 });

    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText(/มีคนอื่นแก้ไข.*ราคา/);
    await user.click(screen.getByRole('button', { name: 'ยืนยัน' }));
    await screen.findByText('บันทึกข้อมูล Paracetamol 500mg แล้ว');
  });

  const open = async (price: number, meds: (typeof MED)[] = [MED]) => {
    const user = userEvent.setup();
    renderWithApp(<><UpdateHarness baseline={MED} price={price} /><Toast /><ConfirmDialog /></>);
    await signInAs('admin0', { role: 'admin', name: 'แอดมิน หนึ่ง', username: 'admin0' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', meds);
    return user;
  };

  it('says that nothing was saved when the connection drops before the save, and saves on the next press', async () => {
    const user = await open(5);
    seedDoc('meds/m1', MED);
    vi.mocked(getDoc).mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText(/ยังไม่ได้บันทึก ที่กรอกไว้ยังอยู่/);
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText('บันทึกข้อมูล Paracetamol 500mg แล้ว');
  });

  it('does not take its own earlier save, whose answer was lost, for somebody else’s', async () => {
    const user = await open(5);
    seedDoc('meds/m1', { ...MED, price: 5 });
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText('บันทึกข้อมูล Paracetamol 500mg แล้ว');
    expect(screen.queryByText(/มีคนอื่นแก้ไข/)).not.toBeInTheDocument();
  });

  it('a shelf shared with another drug is not asked about again when only the price changes', async () => {
    const user = await open(5, [MED, { ...MED, id: asMedId('m2'), code: 'MED-0002', name: 'Ibuprofen 400mg' }]);
    seedDoc('meds/m1', MED);
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByText('บันทึกข้อมูล Paracetamol 500mg แล้ว');
    expect(screen.queryByText(/ใช้ซ้ำเสี่ยง/)).not.toBeInTheDocument();
  });
});

function AddHarness() {
  const { addMed } = useApp();
  return <button onClick={() => void addMed({ name: 'ยาทดลอง 10 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, bin: 'Z9', parSub: 10, parFloor: 5, ward: 'opd', noSubstock: false })}>add</button>;
}
describe('addMed', () => {
  it('adds the drug once when the answer to the save is lost', async () => {
    const user = userEvent.setup();
    renderWithApp(<><AddHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('admin0', { role: 'admin', name: 'แอดมิน หนึ่ง', username: 'admin0' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    keepTransactionWrites(); loseNextTransactionAnswer();
    await user.click(screen.getByRole('button', { name: 'add' }));
    await screen.findByText('เพิ่ม ยาทดลอง 10 mg แล้ว');
    const added = getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.kind === 'set' && w.data.name === 'ยาทดลอง 10 mg');
    expect(added).toHaveLength(1);
  });
});

function SwitchHarness() {
  const { toggleMedActive, deleteAllInactiveMeds } = useApp();
  return <><button onClick={() => void toggleMedActive(asMedId('off'))}>on</button><button onClick={() => void deleteAllInactiveMeds()}>purge</button></>;
}
describe('a drug that is switched off', () => {
  const OFF = { ...MED, id: asMedId('off'), code: 'MED-0009', name: 'ยาทดลอง  10 MG', active: false, floor: 0 };
  const open = async (meds: (typeof MED)[]) => {
    const user = userEvent.setup();
    renderWithApp(<><AddHarness /><SwitchHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('admin0', { role: 'admin', name: 'แอดมิน หนึ่ง', username: 'admin0' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', meds); fireCollection('lots', []);
    return user;
  };
  it('is pointed out before the same drug is added as a second record', async () => {
    const user = await open([OFF]);
    await user.click(screen.getByRole('button', { name: 'add' }));
    await screen.findByText(/MED-0009.*ปิดใช้งานอยู่/);
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(getAllTransactionLogs().flatMap((l) => l.writes)).toHaveLength(0);
  });
  it('asks before it is switched on beside a drug of the same name, and not otherwise', async () => {
    const user = await open([OFF, { ...MED, id: asMedId('m3'), code: 'MED-0003', name: 'ยาทดลอง 10 mg' }]);
    const before = vi.mocked(updateDoc).mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'on' }));
    await screen.findByText(/MED-0003.*ใช้งานอยู่แล้ว/);
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(vi.mocked(updateDoc).mock.calls.length).toBe(before);
    fireCollection('meds', [OFF]);
    await user.click(screen.getByRole('button', { name: 'on' }));
    await screen.findByText(/เปิดใช้งาน ยาทดลอง.*แล้ว/);
  });
  it('takes its shelf lots with it when all of them are deleted at once', async () => {
    const user = await open([OFF]);
    seedDoc('meds/off', OFF); seedCollection('floorLots', [{ id: 'fl1', medId: 'off', qty: 3 }]);
    await user.click(screen.getByRole('button', { name: 'purge' }));
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(getLastBatchWrites().filter((w) => w.kind === 'delete').map((w) => w.path)).toEqual(['meds/off', 'floorLots/fl1']));
  });
});

// The add/edit form: missing fields per section, similar names while typing, and no silent duplicate (add or rename).
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import MedsScreen from './MedsScreen';
import ConfirmDialog from '../components/ConfirmDialog';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, getLastTransactionWrites, seedDoc } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string, extra = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'C' + id, binSub: 'S1', category: 'cardio', route: 'oral', reqCategory: 'เม็ด', ward: 'opd', used30: 0, usedPrev30: 0, volatility: 1.1, ...extra });
async function open() {
  renderWithApp(<><MedsScreen /><ConfirmDialog /></>);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  const list = [med('1', 'AMLODIPINE 10 mg'), med('2', 'AMLODIPINE 5 mg'), med('3', 'WARFARIN 3 mg', { active: false })];
  fireCollection('meds', list);
  list.forEach((m) => seedDoc('meds/' + m.id, m));
  await screen.findAllByText(/AMLODIPINE 10 mg/);
}

describe('drug form', () => {
  it('adding: shows similar drugs (also switched-off ones), counts what is missing, asks before a duplicate', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /เพิ่มยาใหม่/ }));
    const dlg = await screen.findByRole('dialog');
    const name = within(dlg).getByLabelText(/ชื่อยา \+ ขนาด/);
    fireEvent.change(name, { target: { value: 'warfarin 3' } });
    expect(await within(dlg).findByTestId('similar-meds')).toHaveTextContent(/WARFARIN 3 mg.*ปิดใช้งานอยู่/);
    expect(within(dlg).getByRole('button', { name: /Min \/ Max \/ par/ })).toHaveTextContent('2');
    fireEvent.change(name, { target: { value: 'amlodipine  10 MG.' } });
    fireEvent.change(within(dlg).getByLabelText('หน่วย'), { target: { value: 'เม็ด' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'บันทึก' }));
    expect(await screen.findByText(/มียา "AMLODIPINE 10 mg" ที่เปิดใช้งานอยู่แล้ว/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'ยกเลิก' }));
    expect(getLastTransactionWrites()).toHaveLength(0);
  });
  it('a unit must be a word: "1" is refused', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /เพิ่มยาใหม่/ }));
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(within(dlg).getByLabelText(/ชื่อยา \+ ขนาด/), { target: { value: 'ZZZ 1 g' } });
    fireEvent.change(within(dlg).getByLabelText('หน่วย'), { target: { value: '1' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'บันทึก' }));
    await waitFor(() => expect(within(dlg).getByRole('button', { name: 'บันทึก' })).not.toBeDisabled());
    expect(getLastTransactionWrites()).toHaveLength(0);
  });
  it('editing: other strengths are not flagged, renaming onto another drug is', async () => {
    await open();
    fireEvent.click(screen.getAllByRole('button', { name: /แก้ไขข้อมูล/ })[0]!);
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).queryByTestId('similar-meds')).toBeNull();
    const name = within(dlg).getByLabelText(/ชื่อยา \+ ขนาด/) as HTMLInputElement;
    const other = name.value.includes('10') ? 'Amlodipine 5 MG' : 'Amlodipine 10 MG';
    fireEvent.change(name, { target: { value: other } });
    expect(await within(dlg).findByTestId('similar-meds')).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole('button', { name: 'บันทึกการแก้ไข' }));
    expect(await screen.findByText(/ไฟล์ HOSxP จะจับคู่ไม่ได้ว่าเป็นตัวไหน/)).toBeInTheDocument();
  });
});

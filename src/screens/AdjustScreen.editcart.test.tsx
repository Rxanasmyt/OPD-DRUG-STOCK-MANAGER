// Editing a line of the ตะกร้าคืนยา before saving: "แก้ไข" loads it back into the form (qty / reason / note), "บันทึกการแก้ไข" replaces it
// in place, "ยกเลิกแก้ไข" leaves the original untouched, and the whole cart can't be saved while a line is half-edited.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustScreen from './AdjustScreen';
import Toast from '../components/Toast';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { dosageForm: 'เม็ด', unit: 'เม็ด', had: false, active: true, parSub: 500, parFloor: 100, used30: 0, usedPrev30: 0, volatility: 0 };
const MED = { ...base, id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', price: 1, floor: 40, bin: 'A1' };
const MED2 = { ...base, id: 'm2', code: 'MED-0002', name: 'Amoxicillin 500mg', price: 2, floor: 20, bin: 'A2' };

async function open(hn = '1234567') {
  const user = userEvent.setup();
  renderWithApp(<><AdjustScreen /><Toast /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED, MED2]);
  await user.click(screen.getByRole('button', { name: /^คืนยา/ }));
  await user.click(screen.getByRole('button', { name: 'ทีละหลายตัว' }));
  if (hn) await user.type(screen.getByPlaceholderText('เช่น 1234567'), hn);
  return user;
}
async function add(user: ReturnType<typeof userEvent.setup>, name: string, qty: string, reason = 'ไม่ประสงค์รับยา') {
  const search = await screen.findByPlaceholderText('ค้นหาชื่อยา');
  await user.clear(search); await user.type(search, name);
  await user.click(await screen.findByText(name));
  const qtyLabel = screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement;
  const f = within(qtyLabel).getByRole('textbox');
  await user.clear(f); await user.type(f, qty);
  await user.click(screen.getByRole('button', { name: reason }));
  await user.click(screen.getByRole('button', { name: '+ เพิ่มลงตะกร้า' }));
}

describe('ตะกร้าคืนยา — edit a line before saving', () => {
  it('the save bar shows what will be saved: a line being edited counts once, with its new number', async () => {
    const user = await open();
    await add(user, MED.name, '5');
    const bar = () => screen.getByTestId('return-bar').querySelector('b')!.textContent;
    const line = MED.price * 5; expect(bar()).toBe(line + ' บาท');
    await user.click(screen.getByRole('button', { name: 'แก้ไข ' + MED.name }));
    expect(bar()).toBe(line + ' บาท');
    const f = within(screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement).getByRole('textbox');
    await user.clear(f); await user.type(f, '12');
    expect(bar()).toBe(MED.price * 12 + ' บาท');
  });
  it('typing goes on by itself: HN → drug → number → reasons', async () => {
    const user = await open('');
    const hn = screen.getByPlaceholderText('เช่น 1234567');
    await user.type(hn, '1234567{Enter}');
    expect(screen.getByPlaceholderText('ค้นหาชื่อยา')).toHaveFocus();
    await user.keyboard(MED.name);
    await user.click(await screen.findByText(MED.name));
    const f = within(screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement).getByRole('textbox');
    expect(f).toHaveFocus();
    await user.keyboard('5{Enter}');
    expect(f).not.toHaveFocus(); expect(document.activeElement).toHaveTextContent('เหตุผล (บังคับ)');
  });
  it('loads the line into the form and replaces it IN PLACE (order kept, no duplicate)', async () => {
    const user = await open();
    await add(user, MED.name, '5');
    await add(user, MED2.name, '3');
    await user.click(screen.getByRole('button', { name: 'แก้ไข ' + MED.name }));
    expect(await screen.findByTestId('return-edit-banner')).toHaveTextContent('รายการที่ 1');
    const qtyLabel = screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement;
    const f = within(qtyLabel).getByRole('textbox') as HTMLInputElement;
    expect(f.value).toBe('5');
    await user.clear(f); await user.type(f, '12');
    await user.click(screen.getByRole('button', { name: 'Non-compliance' }));
    await user.click(screen.getByRole('button', { name: '✓ บันทึกการแก้ไข' }));
    expect(screen.queryByTestId('return-edit-banner')).not.toBeInTheDocument();
    expect(screen.getByText(/12 เม็ด · Non-compliance/)).toBeInTheDocument();
    expect(screen.queryByText(/5 เม็ด · ไม่ประสงค์รับยา/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'บันทึกรับคืนทั้งหมด (2 รายการ)' })).toBeEnabled(); // still 2 lines
  });

  it('"ยกเลิกแก้ไข" leaves the original line untouched', async () => {
    const user = await open();
    await add(user, MED.name, '5');
    await user.click(screen.getByRole('button', { name: 'แก้ไข ' + MED.name }));
    const qtyLabel = screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement;
    const f = within(qtyLabel).getByRole('textbox');
    await user.clear(f); await user.type(f, '99');
    await user.click(screen.getByRole('button', { name: 'ยกเลิกแก้ไข' }));
    expect(screen.queryByTestId('return-edit-banner')).not.toBeInTheDocument();
    expect(screen.getByText(/5 เม็ด · ไม่ประสงค์รับยา/)).toBeInTheDocument();
  });

  it('refuses to save the whole cart while a line is being edited (would keep the OLD values)', async () => {
    const user = await open();
    await add(user, MED.name, '5');
    await user.click(screen.getByRole('button', { name: 'แก้ไข ' + MED.name }));
    expect(screen.getByRole('button', { name: /^บันทึกรับคืนทั้งหมด/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'ยกเลิกแก้ไข' }));
    expect(screen.getByRole('button', { name: /^บันทึกรับคืนทั้งหมด/ })).toBeEnabled();
  });

  it('removing the line being edited abandons the edit and clears the form', async () => {
    const user = await open();
    await add(user, MED.name, '5');
    await user.click(screen.getByRole('button', { name: 'แก้ไข ' + MED.name }));
    const row = screen.getByText(MED.name, { selector: 'div' }).closest('[data-editing]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'ลบ' }));
    await waitFor(() => expect(screen.queryByTestId('return-edit-banner')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /^บันทึกรับคืนทั้งหมด/ })).not.toBeInTheDocument();
  });
});

describe('คืนยา — เหตุผลที่ใช้บ่อยวันนี้', () => {
  it('offers the reasons already used this shift as one-tap chips for the next drug', async () => {
    const user = await open();
    // nothing used yet → no quick row
    await user.type(await screen.findByPlaceholderText('ค้นหาชื่อยา'), MED.name);
    await user.click(await screen.findByText(MED.name));
    expect(screen.queryByTestId('quick-reasons')).not.toBeInTheDocument();
    const qtyLabel = screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement;
    await user.type(within(qtyLabel).getByRole('textbox'), '5');
    await user.click(screen.getByRole('button', { name: 'Non-compliance' }));
    await user.click(screen.getByRole('button', { name: '+ เพิ่มลงตะกร้า' }));
    // next drug: the used reason is offered on top
    await user.type(await screen.findByPlaceholderText('ค้นหาชื่อยา'), MED2.name);
    await user.click(await screen.findByText(MED2.name));
    const quick = await screen.findByTestId('quick-reasons');
    await user.click(within(quick).getByRole('button', { name: 'Non-compliance' }));
    expect(within(quick).getByRole('button', { name: 'Non-compliance' })).toHaveAttribute('data-active', '1');
    // shown once: the full list no longer repeats a reason that is already in the quick row
    expect(screen.getAllByRole('button', { name: 'Non-compliance' })).toHaveLength(1);
  });
});

// ปรับยอด / ยาเสีย / คืนยา: the quantity box is a DELTA — a live "ยอดหน้างานจะเป็น 40 → 35" line shows the result before saving (and flags a quantity larger than the shelf).
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustScreen from './AdjustScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = { dosageForm: 'เม็ด', unit: 'เม็ด', had: false, active: true, parSub: 500, parFloor: 100, used30: 0, usedPrev30: 0, volatility: 0, id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', price: 1, floor: 40, bin: 'A1' };

async function open(type: RegExp) {
  const user = userEvent.setup();
  renderWithApp(<AdjustScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  await user.click(screen.getByRole('button', { name: type }));
  if (type.source.includes('คืนยา')) await user.type(screen.getByPlaceholderText('เช่น 1234567'), '1234567');
  await user.type(await screen.findByPlaceholderText('ค้นหาชื่อยา'), 'Paracetamol');
  await user.click(await screen.findByText(MED.name));
  return user;
}
const qtyBox = () => screen.getAllByRole('textbox').find((e) => (e as HTMLInputElement).inputMode === 'numeric' && !(e as HTMLInputElement).placeholder) as HTMLInputElement;

describe('AdjustScreen — result preview', () => {
  it('ปรับยอด shows before → after and flags a quantity larger than the shelf', async () => {
    const user = await open(/^ปรับยอด/);
    expect(screen.queryByTestId('adj-preview')).not.toBeInTheDocument();
    await user.type(qtyBox(), '5');
    expect(screen.getByTestId('adj-preview')).toHaveTextContent('40 → 35');
    await user.clear(qtyBox()); await user.type(qtyBox(), '90');
    expect(screen.getByTestId('adj-preview')).toHaveTextContent('40 → 0');
    expect(screen.getByTestId('adj-preview')).toHaveTextContent('เกินยอดในระบบ');
  });
  it('the amber note says this page can only reduce stock', async () => {
    await open(/^ปรับยอด/);
    expect(screen.getByText(/ลดยอดได้อย่างเดียว/)).toBeInTheDocument();
  });
  it('คืนยา adds to the shelf in the preview', async () => {
    const user = await open(/^คืนยา/);
    await user.type(qtyBox(), '7');
    expect(screen.getByTestId('adj-preview')).toHaveTextContent('40 → 47');
  });
});

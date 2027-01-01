// "ปรับยอด" tile was folded away: the two removal-only reasons live under ยาเสีย / ตัดออก but are still BOOKED as type 'adjust' (so the stock card and reports keep
// calling them ปรับยอด); real breakage reasons stay 'damaged'.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustScreen from './AdjustScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import { signInAs, fireCollection, hasListener, seedDoc, getLastTransactionWrites } from '../test-utils/firebaseTestDouble';

const MED = { dosageForm: 'เม็ด', unit: 'เม็ด', had: false, active: true, parSub: 500, parFloor: 100, used30: 0, usedPrev30: 0, volatility: 0, id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', price: 1, floor: 40, bin: 'A1' };

async function save(reason: string) {
  const user = userEvent.setup();
  renderWithApp(<><AdjustScreen /><SayYes /></>);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  seedDoc('meds/m1', { floor: MED.floor });
  await user.click(await screen.findByRole('button', { name: /^ยาเสีย/ }));
  await user.type(await screen.findByPlaceholderText('ค้นหาชื่อยา'), 'Paracetamol');
  await user.click(await screen.findByText(MED.name));
  await user.type(screen.getAllByRole('textbox').find((e) => (e as HTMLInputElement).inputMode === 'numeric' && !(e as HTMLInputElement).placeholder)!, '5');
  await user.click(screen.getByRole('button', { name: reason }));
  await user.click(screen.getByRole('button', { name: 'บันทึกตัดออก' }));
  await waitFor(() => expect(getLastTransactionWrites().length).toBeGreaterThan(0));
  return getLastTransactionWrites().find((w) => w.path.startsWith('txs/'))!.data as { type: string; qty: number };
}

describe('AdjustScreen — transaction type after the tile merge', () => {
  it('"เบิกใช้ในหน่วยงาน" is booked as type adjust (shown as ปรับยอด on the card)', async () => {
    const tx = await save('เบิกใช้ในหน่วยงาน');
    expect(tx.type).toBe('adjust');
    expect(tx.qty).toBe(-5);
  });
  it('a breakage reason stays type damaged', async () => {
    const tx = await save('ภาชนะแตก/หก');
    expect(tx.type).toBe('damaged');
  });
});

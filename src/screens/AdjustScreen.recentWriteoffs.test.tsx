// ยาเสีย / ยาหมดอายุ: the page shows what was written off last, newest first, for the chosen kind only.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import AdjustScreen from './AdjustScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const tx = (id: string, type: string, name: string, qty: number, ago: number) => ({ id, type, name, medId: 'm1', qty, unit: 'เม็ด', by: 'ทดสอบ', reason: 'แตก/หัก', ts: Date.now() - ago * 60000 });

async function open(txs: Record<string, unknown>[]) {
  renderWithApp(<AdjustScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  fireCollection('meds', [MED]);
  fireCollection('txs', txs);
  screen.getByRole('button', { name: /^ยาเสีย/ }).click();
}

describe('recent write-offs', () => {
  it('lists only this kind, newest first, with amount, reason and who', async () => {
    await open([tx('a', 'damaged', 'ยาเก่า', -5, 300), tx('b', 'expired', 'ยาหมดอายุ ก', -9, 10), tx('c', 'damaged', 'ยาใหม่', -12, 5), tx('d', 'return', 'ยาคืน', 3, 1)]);
    const box = await screen.findByTestId('recent-writeoffs');
    expect(within(box).getAllByText(/^ยา(เก่า|ใหม่)$/).map((e) => e.textContent)).toEqual(['ยาใหม่', 'ยาเก่า']);
    expect(box.textContent).toContain('−12 เม็ด');
    expect(box.textContent).toContain('แตก/หัก · ทดสอบ');
    expect(box.textContent).not.toContain('ยาหมดอายุ ก');
  });

  it('is not there when nothing was written off', async () => {
    await open([tx('d', 'return', 'ยาคืน', 3, 1)]);
    await waitFor(() => expect(screen.getByPlaceholderText('ค้นหาชื่อยา')).toBeInTheDocument());
    expect(screen.queryByTestId('recent-writeoffs')).toBeNull();
  });
});

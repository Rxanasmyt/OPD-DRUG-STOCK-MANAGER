// A drug marked "ยาขาดชั่วคราว" never stands among the drugs to refill (an early user report). While the substock still has some it is listed
// in a group of its own instead (owner's decision, Jan 2027); with none left it is only named in the banner.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import TransferScreen from './TransferScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const NORMAL_MED = {
  id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floorMin: 50, floor: 10, bin: 'C7',
  used30: 0, usedPrev30: 0, volatility: 0,
};
const HELD_MED = {
  id: 'm2', code: 'MED-0002', name: 'Cefixime 100mg', unit: 'แคปซูล', dosageForm: 'แคปซูล',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floorMin: 50, floor: 10, bin: 'D8',
  used30: 0, usedPrev30: 0, volatility: 0,
  outOfStockSince: Date.now() - 86400000, outOfStockReason: 'บริษัทเลิกผลิต',
};
const HELD_LOT = { id: 'lot-held-1', medId: HELD_MED.id, code: 'LOT-H1', lotNo: 'H1', qty: 200, exp: Date.now() + 300 * 86400000 };
const LOT = { ...HELD_LOT, id: 'lot-1', medId: NORMAL_MED.id, code: 'LOT-1', lotNo: 'N1' };
async function open(meds: unknown[], lots: unknown[]) {
  renderWithApp(<TransferScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true)); fireCollection('meds', meds as never);
  await waitFor(() => expect(hasListener('lots')).toBe(true)); fireCollection('lots', lots as never);
}

describe('TransferScreen — drugs marked as temporarily short', () => {
  it('stand in a group of their own after the others, with the reason, and are never filled by the list to refill', async () => {
    await open([HELD_MED, NORMAL_MED], [HELD_LOT, LOT]);
    const head = await screen.findByTestId('held-group');
    expect(head).toHaveTextContent('ยาขาดชั่วคราว — substock ยังมีให้เติม (1)');
    expect(screen.getByTestId('held-line')).toHaveTextContent('บริษัทเลิกผลิต');
    const plus = screen.getAllByRole('button', { name: /^เพิ่มจำนวน/ }).map((b) => b.getAttribute('aria-label'));
    expect(plus).toEqual(['เพิ่มจำนวน Amoxicillin 500mg', 'เพิ่มจำนวน Cefixime 100mg']);
    expect(screen.getByTestId('ready-chip')).toHaveTextContent('เติมได้เลย (1)');
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มจำนวน Amoxicillin 500mg' }));
    expect(screen.getAllByTestId('card-save')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('held-chip')); // the other one stays: it is in the basket
    fireEvent.click(screen.getByRole('button', { name: 'เพิ่มจำนวน Cefixime 100mg' }));
    expect(screen.getAllByTestId('card-save')).toHaveLength(2);
  });
  it('with an empty substock: only in the banner, no group and no filter', async () => {
    await open([HELD_MED, NORMAL_MED], [LOT]);
    await screen.findByRole('button', { name: 'เพิ่มจำนวน Amoxicillin 500mg' });
    expect(screen.getAllByText(HELD_MED.name)).toHaveLength(1);
    expect(screen.queryByTestId('held-group')).toBeNull(); expect(screen.queryByTestId('held-chip')).toBeNull();
  });
});

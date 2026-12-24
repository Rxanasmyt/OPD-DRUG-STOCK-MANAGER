// Searching must never answer "not found" for a drug that is in the app but outside the current filter, and Enter must never pick a look-alike name.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import TransferScreen from './TransferScreen';
import ReceiveScreen from './ReceiveScreen';
import CountScreen from './CountScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string, floor: number, extra = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floorMin: 50, floor, bin: 'C7', used30: 0, usedPrev30: 0, volatility: 0, ...extra });
const MEDS = [med('0001', 'AMOXICILLIN 500 mg', 10), med('0002', 'LORATADINE TAB 10 mg', 90), med('0003', 'PREDNISOLONE 5 mg', 90), med('0004', 'CEFIXIME 100 mg', 90, { outOfStockSince: Date.now() - 86400000, outOfStockReason: 'x' })];
async function open(ui: React.ReactElement) {
  renderWithApp(ui);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', MEDS);
  await waitFor(() => expect(hasListener('lots')).toBe(true));
  fireCollection('lots', []);
}
const type = (v: string) => fireEvent.change(screen.getAllByPlaceholderText(/ค้นหาชื่อยา|สแกนชื่อยา/)[0]!, { target: { value: v } });

describe('drug search on the working screens', () => {
  it('เติมหน้างาน: a well-stocked drug is shown although the screen filters on "ต่ำกว่า Min"', async () => {
    await open(<TransferScreen />);
    await screen.findAllByText(/AMOXICILLIN/);
    expect(screen.queryAllByText(/LORATADINE/)).toHaveLength(0);
    type('loratadine 10');
    expect((await screen.findAllByText(/LORATADINE/)).length).toBeGreaterThan(0);
    expect(screen.getByTestId('search-widened')).toBeInTheDocument();
    type('cefixime'); // temporarily out: say so instead of "not found"
    expect(await screen.findByText(/CEFIXIME 100 mg ทำเครื่องหมาย “ขาดชั่วคราว” อยู่/)).toBeInTheDocument();
  });
  it('นับสต็อก: words in any order', async () => {
    await open(<CountScreen />);
    type('10 lora');
    await waitFor(() => expect(screen.queryAllByText(/AMOXICILLIN/)).toHaveLength(0));
    expect(screen.getAllByText(/LORATADINE/).length).toBeGreaterThan(0);
  });
  it('รับเข้า: a near spelling is offered with a warning, and Enter does not pick it', async () => {
    await open(<ReceiveScreen />);
    type('prednisone');
    expect(await screen.findByTestId('near-spelling')).toHaveTextContent('ตรวจชื่อและความแรงก่อนเลือก');
    fireEvent.keyDown(screen.getAllByPlaceholderText(/สแกนชื่อยา/)[0]!, { key: 'Enter' });
    expect(screen.getByTestId('near-spelling')).toBeInTheDocument(); // still choosing
    type('prednisolone 5');
    await waitFor(() => expect(screen.queryByTestId('near-spelling')).toBeNull());
  });
});

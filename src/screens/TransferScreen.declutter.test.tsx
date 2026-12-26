// เติมหน้างาน: shortage banner, "ตามชั้น substock" sort, folded rows that need nothing, and the box caption while typing.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransferScreen from './TransferScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, used30: 0, usedPrev30: 0, volatility: 0 };
const LOW = { ...base, id: 'low', code: 'MED-0001', name: 'Lowdrug 10mg', parSub: 500, parFloor: 100, floor: 20, floorMin: 50, bin: 'A1', binSub: 'S9' };
const LOW2 = { ...base, id: 'low2', code: 'MED-0002', name: 'Lowtwo 10mg', parSub: 500, parFloor: 100, floor: 20, floorMin: 50, bin: 'A2', binSub: 'S2' };
const FULL = { ...base, id: 'full', code: 'MED-0003', name: 'Fulldrug 10mg', parSub: 500, parFloor: 100, floor: 100, floorMin: 50, bin: 'A3', binSub: 'S5', packSize: 30 };
const lot = (medId: string, qty: number) => ({ id: 'l' + medId, medId, lotNo: 'L1', qty, exp: Date.now() + 300 * 86400000 });

async function setup(meds: Record<string, unknown>[], lots: Record<string, unknown>[]) {
  renderWithApp(<TransferScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', meds);
  fireCollection('lots', lots);
}

describe('substock shortage banner', () => {
  it('says how many drugs under Min substock cannot fill, and lists them with the missing amount only when opened', async () => {
    const user = userEvent.setup();
    await setup([LOW, LOW2], [lot('low', 30), lot('low2', 999)]); // LOW wants 80, substock has 30
    await user.click(await screen.findByRole('button', { name: /ต่ำกว่า Min/ }));
    const note = await screen.findByTestId('shortfall-note');
    expect(note.textContent).toContain('1 รายการ');
    expect(screen.queryByText(/ขาด 50/)).toBeNull();
    await user.click(within(note).getByRole('button', { name: /substock ไม่พอ/ }));
    expect(note.textContent).toContain('Lowdrug 10mg — ต้องการ 80 · substock มี 30 · ขาด 50 เม็ด');
    expect(note.textContent).not.toContain('Lowtwo');
  });
  it('flags drugs with nothing in substock at all', async () => {
    await setup([LOW], []);
    expect((await screen.findByTestId('shortfall-note')).textContent).toContain('บางตัวไม่มีเลย');
  });
  it('is absent when substock covers everything', async () => {
    await setup([LOW], [lot('low', 999)]);
    await screen.findByText(LOW.name);
    expect(screen.queryByTestId('shortfall-note')).toBeNull();
  });
});

describe('sort by substock shelf', () => {
  it('walks the substock shelves in order, drugs with no substock code last', async () => {
    const user = userEvent.setup();
    const NOBIN = { ...LOW, id: 'nobin', code: 'MED-0009', name: 'Nobin 10mg', binSub: undefined };
    await setup([LOW, LOW2, NOBIN], [lot('low', 999), lot('low2', 999), lot('nobin', 999)]);
    await screen.findByText(LOW.name);
    await user.click(screen.getByTestId('sort-pick'));
    await waitFor(() => {
      const html = document.body.innerHTML;
      expect(html.indexOf(LOW2.name)).toBeGreaterThan(-1);
      expect(html.indexOf(LOW2.name)).toBeLessThan(html.indexOf(LOW.name));   // S2 before S9
      expect(html.indexOf(LOW.name)).toBeLessThan(html.indexOf(NOBIN.name));  // no code last
    });
  });
});

describe('rows that need nothing are folded', () => {
  it('shows one quiet line for a drug at/above Min, and the full picture after "รายละเอียด"', async () => {
    const user = userEvent.setup();
    await setup([LOW, FULL], [lot('low', 999), lot('full', 999)]);
    await user.click(await screen.findByRole('button', { name: 'ทั้งหมด' }));
    const calm = await screen.findByTestId('calm-row');
    expect(calm.textContent).toContain('พอแล้ว');
    expect(calm.textContent).toContain('กล่องละ 30'); // the box size stays visible
    // the low drug keeps its two-tile card, the full one has none yet
    expect(screen.getAllByTestId('snap-floor')).toHaveLength(1);
    await user.click(within(calm).getByRole('button', { name: /รายละเอียด/ }));
    await waitFor(() => expect(screen.getAllByTestId('snap-floor')).toHaveLength(2));
    expect(screen.queryByTestId('calm-row')).toBeNull();
  });
  it('never folds a drug whose Max is not set yet (an unconfigured level is not "พอแล้ว")', async () => {
    const user = userEvent.setup();
    const NOMAX = { ...FULL, id: 'nomax', code: 'MED-0007', name: 'Nomax 10mg', parFloor: 0, floorMin: undefined, packSize: undefined };
    await setup([NOMAX], [lot('nomax', 999)]);
    await user.click(await screen.findByRole('button', { name: 'ทั้งหมด' }));
    await screen.findByText(NOMAX.name);
    expect(screen.queryByTestId('calm-row')).toBeNull();
    expect(screen.getByTestId('snap-floor').textContent).toContain('ยังไม่ได้ตั้ง Max');
  });
  it('unfolds by itself once a quantity is put in the cart', async () => {
    const user = userEvent.setup();
    await setup([FULL], [lot('full', 999)]);
    await user.click(await screen.findByRole('button', { name: 'ทั้งหมด' }));
    await screen.findByTestId('calm-row');
    const input = screen.getByLabelText('จำนวน ' + FULL.name);
    await user.click(input);
    await user.type(input, '60'); // typing a quantity (the + button asks to confirm first on a full shelf)
    await waitFor(() => expect(screen.queryByTestId('calm-row')).toBeNull());
    expect(screen.getByTestId('snap-floor')).toBeInTheDocument();
  });
});

describe('box caption while typing', () => {
  it('shows "= N กล่อง + M เม็ด" under a focused boxed quantity and removes it on blur; never for a plain drug', async () => {
    const user = userEvent.setup();
    const BOXED = { ...LOW, id: 'bx', code: 'MED-0004', name: 'Boxed 10mg', packSize: 30 };
    await setup([BOXED, LOW2], [lot('bx', 999), lot('low2', 999)]);
    const boxedInput = await screen.findByLabelText('จำนวน Boxed 10mg');
    await user.click(boxedInput);
    await user.clear(boxedInput);
    await user.type(boxedInput, '70');
    expect((await screen.findByTestId('typed-boxes')).textContent).toBe('= 2 กล่อง + 10 เม็ด');
    fireEvent.blur(boxedInput);
    await waitFor(() => expect(screen.queryByTestId('typed-boxes')).toBeNull());
    const plain = screen.getByLabelText('จำนวน ' + LOW2.name);
    await user.click(plain);
    await user.type(plain, '40');
    expect(screen.queryByTestId('typed-boxes')).toBeNull();
  });
});

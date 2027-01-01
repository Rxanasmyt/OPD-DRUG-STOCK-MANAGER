// "นับหน้างาน" / "นับ substock" on every เติมหน้างาน row counts that one drug in a sheet over the list. Live data: 130 of 482 refills in a month had the same drug
// counted just before, each time by leaving the list for the counting page and finding the place again afterwards.
import { describe, it, expect } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransferScreen from './TransferScreen';
import { useApp } from '../store/AppContext';
import Toast from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import { signInAs, fireCollection, fireDoc, hasListener, seedCollection, seedDoc, getLastTransactionWrites } from '../test-utils/firebaseTestDouble';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 100, parFloor: 100, bin: 'A1', used30: 60, usedPrev30: 0, volatility: 0 };
const A = { ...base, id: 'a1', code: 'MED-0001', name: 'ALPHA DRUG 5 mg', floor: 10 };
const B = { ...base, id: 'b1', code: 'MED-0002', name: 'BRAVO DRUG 5 mg', floor: 20 };

let app: ReturnType<typeof useApp>;
function Page() { app = useApp(); return <><TransferScreen /><Toast /><ConfirmDialog /></>; }

describe('เติมหน้างาน → count one drug without leaving the list', () => {
  const LOT = { id: 'lotB', medId: 'b1', qty: 80, lotNo: 'LB', exp: Date.now() + 200 * 86400000 };
  async function boot() {
    const user = userEvent.setup();
    renderWithApp(<><Page /><SayYes /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    act(() => { fireCollection('meds', [A, B]); fireCollection('lots', [LOT]); });
    seedDoc('meds/b1', { floor: 20 }); seedDoc('meds/a1', { floor: 10 });
    seedCollection('lots', [LOT]); seedDoc('lots/lotB', LOT);
    await screen.findByText(B.name);
    await act(async () => { app.go('transfer'); });
    return user;
  }

  it('the shelf: the sheet shows that drug only, the cursor is in its box, saving closes it and the list is still there', async () => {
    const user = await boot();
    await user.click(screen.getByRole('button', { name: 'นับหน้างาน ' + B.name }));
    const box = await screen.findByLabelText('นับได้ ' + B.name);
    expect(screen.getByTestId('count-walk')).toHaveAttribute('data-loc', 'floor');
    expect(screen.queryByLabelText('นับได้ ' + A.name)).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(box));
    await user.type(box, '25');
    await user.click(screen.getByTestId('walk-save'));
    await waitFor(() => expect(getLastTransactionWrites().some((w) => w.path === 'meds/b1' && w.data.floor === 25)).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('walk-save')).not.toBeInTheDocument());
    expect(app.state.screen).toBe('transfer');
    expect(await screen.findByText(new RegExp(B.name + ' — '))).toBeInTheDocument(); // the sheet is gone, so the message says what was saved
  });

  it('the substock: a row has the button even with nothing there, and the count goes to the substock', async () => {
    const user = await boot();
    await user.click(screen.getByRole('button', { name: /ต่ำกว่า Min/ })); // the screen opens on what can be refilled now; ALPHA has nothing in substock
    expect(await screen.findByRole('button', { name: 'นับ substock ' + A.name })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'นับ substock ' + B.name }));
    expect(await screen.findByTestId('count-walk')).toHaveAttribute('data-loc', 'sub');
    await user.type(screen.getByLabelText('นับได้ ' + B.name), '80');
    await user.click(screen.getByTestId('walk-save'));
    await waitFor(() => expect(getLastTransactionWrites().some((w) => w.path === 'meds/b1' && 'lastSubCountTs' in w.data)).toBe(true));
    expect(app.state.screen).toBe('transfer');
  });

  it('"ไม่นับแล้ว" closes the sheet and leaves nothing typed behind', async () => {
    const user = await boot();
    await user.click(screen.getByRole('button', { name: 'นับหน้างาน ' + B.name }));
    await user.type(await screen.findByLabelText('นับได้ ' + B.name), '3');
    await user.click(screen.getByRole('button', { name: 'ไม่นับแล้ว' }));
    expect(app.state.countInputs.b1 ?? '').toBe('');
    expect(getLastTransactionWrites()).toHaveLength(0);
  });
});

describe('เติมหน้างาน → save one drug on its own card', () => {
  const lots = [{ id: 'l1', medId: 'a1', qty: 90 }, { id: 'l2', medId: 'b1', qty: 80 }];
  async function boot(x: object = {}) {
    const user = userEvent.setup();
    renderWithApp(<><Page /><SayYes /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    act(() => { fireCollection('meds', [{ ...A, packSize: 30, binSub: 'C2', ...x }, { ...B, binSub: 'C1' }]); fireCollection('lots', lots); fireCollection('txs', []); });
    seedDoc('meds/a1', { floor: 10 }); seedDoc('lots/l1', lots[0]!); seedCollection('lots', [lots[0]!]);
    await screen.findByText(A.name);
    await act(async () => { app.go('transfer'); });
    return user;
  }

  it('what can be refilled now stands in the order of the substock shelves; the emptiest-first order is still there for the other lists', async () => {
    const user = await boot();
    const order = () => screen.getAllByRole('button', { name: /^เพิ่มจำนวน / }).map((b) => b.getAttribute('aria-label'));
    expect(order()).toEqual(['เพิ่มจำนวน ' + B.name, 'เพิ่มจำนวน ' + A.name]);
    await user.click(screen.getByRole('button', { name: /ต่ำกว่า Min/ }));
    await waitFor(() => expect(order()).toEqual(['เพิ่มจำนวน ' + A.name, 'เพิ่มจำนวน ' + B.name]));
  });

  it('no button before something is put in; then it says how much, saves that drug, and says so with a way back', async () => {
    const user = await boot();
    expect(screen.queryByTestId('card-save')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'เพิ่มจำนวน ' + A.name }));
    const save = screen.getByTestId('card-save');
    expect(save).toHaveTextContent('บันทึกเติม 1 กล่อง');
    await user.click(save);
    const bar = await screen.findByTestId('filled-bar');
    expect(bar).toHaveTextContent('เติม 1 กล่อง แล้ว');
    const row = getLastTransactionWrites().find((w) => w.path.startsWith('txs/'))!;
    expect(row.data).toMatchObject({ medId: 'a1', qty: 30, type: 'transfer_to_floor' });
    expect(app.state.screen).toBe('transfer'); expect(app.state.cart).toEqual({});
    act(() => { fireCollection('txs', [{ id: row.path.slice(4), ...row.data }]); });
    await user.click(await screen.findByRole('button', { name: 'ยกเลิก' }));
    expect(await screen.findByText(/ยกเลิกเติมหน้างานนี้\?/)).toBeInTheDocument();
  });

  it('a drug in the basket keeps its card when somebody else fills that shelf meanwhile', async () => {
    const user = await boot();
    await user.click(screen.getByRole('button', { name: 'เพิ่มจำนวน ' + A.name }));
    act(() => { fireCollection('meds', [{ ...A, packSize: 30, binSub: 'C2', floor: 100 }, { ...B, binSub: 'C1' }]); });
    expect(screen.getByTestId('card-save')).toHaveTextContent('บันทึกเติม 1 กล่อง');
    await user.click(screen.getByRole('button', { name: 'ลดจำนวน ' + A.name }));
    await waitFor(() => expect(screen.queryByText(A.name)).not.toBeInTheDocument());
  });

  it('a high-alert drug that has to be scanned is not saved from the card', async () => {
    const user = await boot({ had: true });
    act(() => { fireDoc('meta/settings', { requireHadScan: true }); });
    await user.click(screen.getByRole('button', { name: 'เพิ่มจำนวน ' + A.name }));
    await waitFor(() => expect(screen.queryByTestId('card-save')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /สแกน QR ก่อนบันทึก/ }));
    expect(app.state.screen).toBe('tconfirm');
  });
});

// What the HOSxP file proved wrong is counted right there: shelf after shelf, then the substock of what the shelves had too much of.
import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import ReconcileScreen from './ReconcileScreen';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, keepTransactionWrites } from '../test-utils/firebaseTestDouble';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const med = (id: string, name: string, bin: string, x: object = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 10, bin, binSub: 'S' + bin, used30: 3000, ...x });
let meds = [med('a', 'Alphazol 10mg', 'B10'), med('b', 'Bravozol 20mg', 'A2'), med('c', 'Charlizol 30mg', 'C1', { floor: 500 })];
let txs: object[] = [];
const LOTS = [{ id: 'la', medId: 'a', code: 'LA', lotNo: 'L1', exp: 4e12, qty: 800 }];
const counts = () => getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.data.type === 'count').map((w) => [w.data.medId, w.data.loc, w.data.qty]);
/** what the listeners would say once a count has landed */
const heard = (id: string, x: object, delta: number, loc: string) => act(() => {
  meds = meds.map((m) => (m.id === id ? { ...m, ...x } : m)); txs = [{ id: 'x' + txs.length, type: 'count', medId: id, name: id, qty: delta, unit: 'เม็ด', loc, by: 'ทดสอบ', ts: Date.now() }, ...txs];
  fireCollection('meds', meds as never); fireCollection('txs', txs as never);
});

describe('counting what the HOSxP file proved wrong', () => {
  beforeEach(() => localStorage.clear());
  it('walks the shelves from the result, then the substock, and never leaves the screen', async () => {
    renderWithApp(<><Probe /><ReconcileScreen /><SayYes /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    act(() => { fireCollection('meds', meds as never); fireCollection('lots', LOTS as never); fireCollection('floorLots', []); fireCollection('txs', []); });
    for (const m of meds) seedDoc('meds/' + m.id, m as never);
    for (const l of LOTS) seedDoc('lots/' + l.id, l as never);
    seedCollection('lots', LOTS as never); keepTransactionWrites();
    act(() => { app.setHosxpText('Alphazol 10mg,150\nBravozol 20mg,60\nCharlizol 30mg,20'); });
    await act(async () => { await app.processHosxp(); }); await act(async () => { await app.commitReconcile(); });
    const at = app.state.screen;
    act(() => { meds = meds.map((m) => ({ ...m, floor: m.id === 'c' ? 480 : 0 })); fireCollection('meds', meds as never); });
    await new Promise((r) => setTimeout(r, 5));
    fireEvent.click(await screen.findByRole('button', { name: 'นับ Bravozol 20mg' })); // one drug: the same sheet, right here, with the rest one press away
    expect(await screen.findByTestId('walk-progress')).toHaveTextContent('0 / 1'); fireEvent.click(screen.getByRole('button', { name: 'ข้าม' }));
    expect(await screen.findByRole('button', { name: 'นับชุดถัดไป' })).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'เสร็จแล้ว' }));
    await waitFor(() => expect(screen.queryByTestId('count-walk')).toBeNull()); expect(app.state.screen).toBe(at);
    fireEvent.click(await screen.findByTestId('short-walk')); expect(screen.getByTestId('short-walk')).toHaveTextContent('เดินนับทีละชั้น 2 ตัว');
    const w = within(await screen.findByTestId('count-walk'));
    expect(w.getByText('A2')).toBeInTheDocument(); // shelf order, not worst first
    const type = (name: string, v: string) => { fireEvent.change(w.getByLabelText('นับได้ ' + name), { target: { value: v } }); fireEvent.click(screen.getByTestId('walk-save')); };
    type('Bravozol 20mg', '0'); await w.findByLabelText('นับได้ Alphazol 10mg');
    heard('b', { floor: 0, lastCountTs: Date.now() }, 0, 'floor');
    type('Alphazol 10mg', '90'); await screen.findByTestId('walk-end');
    expect(screen.queryByTestId('walk-back')).toBeNull(); // not known yet
    heard('a', { floor: 90, lastCountTs: Date.now() }, 90, 'floor');
    const back = await screen.findByTestId('walk-back'); expect(back).toHaveTextContent('นับ substock ต่อ 1 ตัว');
    fireEvent.click(back);
    expect(await w.findByText('SB10')).toBeInTheDocument(); expect(w.getByText(/น่าจะหยิบไปขึ้นชั้น/)).toHaveTextContent(/ราว \d+ โดยไม่ได้ลง — substock น่าจะเหลือราว \d+/);
    expect(screen.getByRole('button', { name: 'ไม่มีของใน substock (0)' })).toBeInTheDocument();
    type('Alphazol 10mg', '700');
    await waitFor(() => expect(counts()).toEqual([['b', 'floor', 0], ['a', 'floor', 90], ['a', 'substock', -100]])); // no "did you switch tabs?": the walk itself went there
    heard('a', { lastSubCountTs: Date.now() + 1 }, -100, 'substock');
    expect(await screen.findByTestId('walk-end')).toHaveTextContent('นับแล้ว 1 ตัว'); expect(screen.queryByTestId('walk-back')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'เสร็จแล้ว' }));
    expect(app.state.screen).toBe(at); expect(await screen.findByText('นับครบทุกตัวที่ยอดไม่พอแล้ว')).toBeInTheDocument();
  }, 20000); // a whole walk in one go: 1.5 s alone, past the usual 5 s on a busy machine
});

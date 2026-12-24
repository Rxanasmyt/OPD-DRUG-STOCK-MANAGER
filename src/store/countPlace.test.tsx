// Real incident: during a substock count session, 8 counts in a row were saved on the หน้างาน tab. Prevention (switch confirm,
// over_shelf in entryGuard.test.ts) and correction ("ลงผิดที่ → ย้ายไป…", and never undoing a count a later count replaced).
import { describe, it, expect, vi } from 'vitest';
import { useEffect } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { asMedId, type Tx } from '../types';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getLastTransactionWrites } from '../test-utils/firebaseTestDouble';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { countedFromNote, COUNTED_TAG } from '../utils/countNote';
import { REVERSAL_PREFIX } from '../utils/returnReasons';

const ME = 'ทดสอบ ภก.';
const MED = { id: asMedId('m1'), code: 'MED-0001', name: 'Aspirin 81mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 8000, parFloor: 4000, floor: 420, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const countTx = (o: Partial<Tx>): Tx => ({ id: 't1', type: 'count', name: MED.name, medId: MED.id, qty: 6580, unit: 'เม็ด', reason: 'นับสต็อกหน้างานประจำรอบ', note: 'นับได้มากกว่าระบบ 6,580 เม็ด' + COUNTED_TAG + '7,000 เม็ด', loc: 'floor', by: ME, ts: Date.now() - 10 * 60000, ...o } as Tx);

function Harness({ value, tx }: { value?: string; tx?: Tx }) {
  const { state, setCountInput, commitCount, reverseCount, moveCountPlace } = useApp();
  useEffect(() => { if (value) setCountInput(MED.id, value); }, [setCountInput, value]);
  return (
    <div>
      <button onClick={() => void commitCount(MED.id)}>commit-floor</button>
      {tx && <button onClick={() => void reverseCount(tx)}>reverse</button>}
      {tx && <button onClick={() => void moveCountPlace(tx)}>move</button>}
      <div data-testid="screen">{state.screen}</div>
      <div data-testid="subInput">{state.subCountInputs[MED.id] ?? ''}</div>
      <div data-testid="focus">{(state.countFocusId ?? '') + '|' + state.countFocusLoc}</div>
      <ConfirmDialog /><Toast />
    </div>
  );
}
async function setup(el: React.ReactElement, txs: Tx[]) {
  renderWithApp(el);
  await signInAs('u1', { role: 'pharm', name: ME, username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); fireCollection('lots', []); fireCollection('txs', txs as unknown as Record<string, unknown>[]);
  seedDoc('meds/m1', { floor: MED.floor });
}

describe('countedFromNote', () => {
  it('reads the absolute count back from a note', () => {
    expect(countedFromNote('นับได้มากกว่าระบบ 6,580 เม็ด' + COUNTED_TAG + '7,000 เม็ด')).toBe(7000);
    expect(countedFromNote('นับได้มากกว่าระบบ 6,580 เม็ด — ควรตรวจสอบย้อนหลัง')).toBeNull(); // older notes have no tag
  });
});

describe('switching place asks first', () => {
  it('a shelf count right after my substock count asks "สลับที่นับ" and saves nothing on cancel', async () => {
    const user = userEvent.setup();
    await setup(<Harness value="430" />, [countTx({ id: 's1', loc: 'substock', reason: 'นับสต็อก substock', ts: Date.now() - 60000 })]);
    await user.click(screen.getByRole('button', { name: 'commit-floor' }));
    expect(await screen.findByText(/สลับที่นับ/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(getLastTransactionWrites().length).toBe(0);
  });
  it('no question when the last count was in the same place', async () => {
    const user = userEvent.setup();
    await setup(<Harness value="430" />, [countTx({ id: 'f0', ts: Date.now() - 60000 })]);
    await user.click(screen.getByRole('button', { name: 'commit-floor' }));
    await waitFor(() => expect(getLastTransactionWrites().length).toBeGreaterThan(0));
    expect(screen.queryByText(/สลับที่นับ/)).toBeNull();
  });
});

describe('saving without a connection', () => {
  it('says at once that nothing can be saved, instead of spinning for 15 seconds', async () => {
    const user = userEvent.setup();
    await setup(<Harness value="430" />, []);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await user.click(screen.getByRole('button', { name: 'commit-floor' }));
    expect(await screen.findByText(/ออฟไลน์อยู่ — ยังบันทึกไม่ได้/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(getLastTransactionWrites().length).toBe(0);
    online.mockRestore();
    await user.click(screen.getByRole('button', { name: 'commit-floor' })); // back online: the same tap saves
    await waitFor(() => expect(getLastTransactionWrites().length).toBeGreaterThan(0));
  });
});

describe('fixing a count saved in the wrong place', () => {
  it('never undoes a count that a LATER count of the same drug and place already replaced', async () => {
    const user = userEvent.setup();
    const wrong = countTx({ id: 'wrong1' });
    const later = countTx({ id: 'later1', qty: -6600, ts: Date.now() - 2 * 60000 });
    seedCollection('txs', [wrong, later] as unknown as Record<string, unknown>[]);
    await setup(<Harness tx={wrong} />, [wrong, later]);
    await user.click(screen.getByRole('button', { name: 'reverse' }));
    expect(await screen.findByText(/ยกเลิกไม่ได้ — .*ถูกนับหน้างานใหม่แล้ว/)).toBeInTheDocument();
    expect(getLastTransactionWrites().length).toBe(0);
  });
  it('"ย้ายไป substock" undoes the shelf count and opens the substock tab with the same number filled in', async () => {
    const user = userEvent.setup();
    const wrong = countTx({ id: 'wrong2' });
    seedCollection('txs', [wrong] as unknown as Record<string, unknown>[]);
    await setup(<Harness tx={wrong} />, [wrong]);
    seedDoc('meds/m1', { floor: MED.floor, lastCountTs: wrong.ts });
    await user.click(screen.getByRole('button', { name: 'move' }));
    expect(await screen.findByText(/ลงผิดที่ — ย้ายการนับนี้ไป 📦 substock/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(screen.getByTestId('screen')).toHaveTextContent('count'));
    expect(screen.getByTestId('subInput')).toHaveTextContent('7000');
    expect(screen.getByTestId('focus')).toHaveTextContent('m1|sub');
    const w = getLastTransactionWrites();
    expect(w.some((x) => x.kind === 'update' && x.path === 'meds/m1')).toBe(true); // floor put back
    expect(w.find((x) => x.kind === 'update' && x.path === 'meds/m1')!.data.lastCountTs).toBe(0); // the cancelled count no longer stops a HOSxP deduction
    expect(w.some((x) => x.kind === 'set' && String(x.data.reason).startsWith('↩'))).toBe(true); // reversal row, history kept
  });
  it('a later count that was itself cancelled does not block undoing the earlier one', async () => {
    const user = userEvent.setup();
    const wrong = countTx({ id: 'wrong3' });
    const later = countTx({ id: 'later3', qty: -10, ts: Date.now() - 3 * 60000 });
    const laterUndo = countTx({ id: 'undo3', qty: 10, reason: REVERSAL_PREFIX + 'x', note: '#later3 · ย้อนยอดหน้างานกลับ 10 เม็ด', ts: Date.now() - 2 * 60000 });
    seedCollection('txs', [wrong, later, laterUndo] as unknown as Record<string, unknown>[]);
    await setup(<Harness tx={wrong} />, [wrong, later, laterUndo]);
    await user.click(screen.getByRole('button', { name: 'reverse' }));
    expect(await screen.findByText(/ยกเลิกการนับ หน้างาน นี้\?/)).toBeInTheDocument(); // reached the confirm, not refused
  });
  it('a drug without substock cannot be moved to substock (the count is left untouched)', async () => {
    const user = userEvent.setup();
    const wrong = countTx({ id: 'wrong4' });
    seedCollection('txs', [wrong] as unknown as Record<string, unknown>[]);
    renderWithApp(<Harness tx={wrong} />);
    await signInAs('u1', { role: 'pharm', name: ME, username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...MED, noSubstock: true }]); fireCollection('lots', []); fireCollection('txs', [wrong] as unknown as Record<string, unknown>[]);
    await user.click(screen.getByRole('button', { name: 'move' }));
    expect(await screen.findByText(/ไม่มี substock/)).toBeInTheDocument();
    expect(getLastTransactionWrites().length).toBe(0);
    expect(screen.getByTestId('screen')).not.toHaveTextContent('count');
  });
});

describe('switch prompt survives the 300-tx window', () => {
  function Both() {
    const { setCountInput, setSubCountInput, commitCount, commitSubCount } = useApp();
    return (<div>
      <button onClick={() => { setSubCountInput(MED.id, '500'); }}>type-sub</button>
      <button onClick={() => void commitSubCount(MED.id)}>save-sub</button>
      <button onClick={() => { setCountInput(MED.id, '430'); }}>type-floor</button>
      <button onClick={() => void commitCount(MED.id)}>save-floor</button>
      <ConfirmDialog /><Toast />
    </div>);
  }
  it('asks on the switch even when the earlier count is not in the live txs list', async () => {
    const user = userEvent.setup();
    await setup(<Both />, []); // txs listener never shows the substock count (as after a big HOSxP import)
    await user.click(screen.getByRole('button', { name: 'type-sub' }));
    await user.click(screen.getByRole('button', { name: 'save-sub' }));
    await waitFor(() => expect(getLastTransactionWrites().length).toBeGreaterThan(0));
    await user.click(screen.getByRole('button', { name: 'type-floor' }));
    await user.click(screen.getByRole('button', { name: 'save-floor' }));
    expect(await screen.findByText(/สลับที่นับ/)).toBeInTheDocument();
  });
});

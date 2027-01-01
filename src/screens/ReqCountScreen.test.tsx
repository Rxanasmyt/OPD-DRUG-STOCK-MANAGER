// "ใบตรวจนับก่อนเบิก" on the screen: same order as on paper, and every tap books a count in the place where the drug is kept.
import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReqCountScreen from './ReqCountScreen';
import ConfirmDialog from '../components/ConfirmDialog';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { failNextTransactionCommitWritingPathPrefix, signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';

const DAY = 86400000, now = Date.now();
const med = (id: string, name: string, o = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floorMin: 50, floor: 80, bin: 'F' + id, binSub: 'S' + id, noSubstock: false, reqCategory: 'liquid', packSize: 100, ...o });
const A = med('a', 'Aaazole 10 mg', { binSub: 'S3' }), B = med('b', 'Bbbpril 5 mg', { binSub: 'S1' }), C = med('c', 'Cccsyrup 60 ml', { noSubstock: true, floor: 12, unit: 'ขวด', packSize: undefined, bin: 'A1' });
const D = med('d', 'Dddinject 1 g', { reqCategory: 'injection' }), OLD = med('e', 'Eeezine', { binSub: 'S2', lastSubCountTs: now - 2 * DAY });
let app: ReturnType<typeof useApp>;
const Page = () => { app = useApp(); return app.state.myUid ? <ReqCountScreen /> : null; };
async function open(meds: { id: string }[] = [A, B, C, D, OLD]) {
  const lots = [{ id: 'la', medId: 'a', qty: 400, lotNo: 'L' }];
  seedCollection('lots', []); lots.forEach((l) => seedDoc('lots/' + l.id, l)); meds.forEach((m) => seedDoc('meds/' + m.id, m as never));
  renderWithApp(<><Page /><ConfirmDialog /></>);
  await signInAs('u1', { role: 'tech', name: 'ผู้นับ', username: 'u' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  await act(async () => { fireCollection('meds', meds as never); fireCollection('lots', lots as never); });
  act(() => { app.goReqCount('liquid'); });
}
const row = (id: string) => document.querySelector(`[data-count="${id}"]`) as HTMLElement, ids = () => [...document.querySelectorAll('[data-count]')].map((x) => x.getAttribute('data-count'));
const counts = () => getAllTransactionLogs().flatMap((l) => l.writes).filter((w) => w.data['type'] === 'count').map((w) => [w.data['medId'], w.data['loc'], w.data['qty']]);

describe('ใบตรวจนับก่อนเบิกในแอป', () => {
  beforeEach(() => localStorage.clear());
  it('the substock room along its shelves, then what stands on a dispensing shelf only; counted within 3 days is ticked already', async () => {
    await open(); expect(ids()).toEqual(['b', 'e', 'a', 'c']); expect(row('e')).toHaveAttribute('data-state', 'done');
    expect(row('a')).toHaveTextContent('4 กล่อง'); expect(row('c')).toHaveTextContent('12 ขวด'); expect(screen.getByTestId('count-done')).toHaveTextContent('1 / 4');
    expect(screen.getAllByTestId('count-table').map((t) => t.dataset['loc'])).toEqual(['sub', 'floor']);
  });
  it('one tap when it is right, each in the place where it is kept', async () => {
    await open(); seedCollection('lots', [{ id: 'la', medId: 'a', qty: 400, lotNo: 'L' }]); fireEvent.click(within(row('a')).getByRole('checkbox')); fireEvent.click(within(row('c')).getByRole('checkbox'));
    await waitFor(() => expect(counts().sort()).toEqual([['a', 'substock', 0], ['c', 'floor', 0]])); expect(screen.queryByTestId('save-review')).toBeNull();
  });
  it('a number when it is not: read back, then the next one still to count opens, from the room to the shelf', async () => {
    await open(); seedCollection('lots', [{ id: 'la', medId: 'a', qty: 400, lotNo: 'L' }]); fireEvent.click(screen.getByRole('button', { name: 'นับได้จริง Aaazole 10 mg' }));
    fireEvent.change(screen.getByLabelText('นับได้กี่กล่อง Aaazole 10 mg'), { target: { value: '3' } }); fireEvent.change(screen.getByLabelText('นับได้กี่เม็ด Aaazole 10 mg'), { target: { value: '50' } });
    expect(screen.getByTestId('sheet-count-save')).toHaveTextContent('บันทึก 350 เม็ด'); fireEvent.click(screen.getByTestId('sheet-count-save')); fireEvent.click(await screen.findByTestId('review-yes'));
    await waitFor(() => expect(counts()).toEqual([['a', 'substock', -50]])); await waitFor(() => expect(row('c')).toHaveAttribute('data-open', '1'));
  });
  it('a label scanned opens its line, in whichever category it stands', async () => {
    await open(); act(() => { app.openScanSearch('sheet'); }); act(() => { app.qrDecoded(JSON.stringify({ t: 'med', id: 'MED-d' })); });
    await waitFor(() => expect(row('d')).toHaveAttribute('data-open', '1')); expect(app.state.reqCountCat).toBe('injection');
  });
  it('goods carried and not entered are named first: a count would not agree with them', async () => {
    await open(); expect(screen.queryByTestId('count-first')).toBeNull();
    act(() => { app.setCartQty('a' as never, '100'); }); expect(screen.getByTestId('count-first')).toHaveTextContent('เติมที่ยังไม่บันทึก 1 ตัว');
  });
  it('everything counted: the way on is the requisition', async () => {
    await open([{ ...A, lastSubCountTs: now }, { ...C, lastCountTs: now }] as never); const b = screen.getByTestId('to-desk'); expect(b).toHaveTextContent('นับครบแล้ว');
    fireEvent.click(b); expect(app.state.screen).toBe('receive'); expect(app.state.recvTab).toBe('order');
  });
  const tx = (id: string, medId: string, qty: number, counted: number, o = {}) => ({ id, type: 'count', medId, name: 'x', qty, unit: 'เม็ด', by: 'ผู้นับ', ts: now, loc: 'substock', reason: 'นับสต็อก substock ประจำรอบ', note: 'n · ยอดที่นับ ' + counted + ' เม็ด', ...o });
  const withCounts = async (rows: { id: string }[]) => {
    await open([{ ...A, lastSubCountTs: now }, { ...B, lastSubCountTs: now }, C, D] as never); rows.forEach((t) => seedDoc('txs/' + t.id, t as never)); seedCollection('txs', rows as never);
    await act(async () => { fireCollection('txs', rows as never); });
  };
  it('a corrected line says what was counted and by how much it differed, and can be looked at alone', async () => {
    await withCounts([tx('t1', 'a', -50, 350), tx('t2', 'b', 0, 0)]);
    expect(row('a')).toHaveTextContent('350'); expect(row('a')).toHaveTextContent('−50'); expect(row('a')).toHaveAttribute('data-diff', '1'); expect(within(row('a')).getByRole('checkbox')).not.toBeChecked();
    expect(row('b')).not.toHaveAttribute('data-diff'); expect(within(row('b')).getByRole('checkbox')).toBeChecked();
    fireEvent.click(screen.getByTestId('show-diff')); expect(ids()).toEqual(['a']); fireEvent.click(screen.getByTestId('hide-done')); expect(ids()).toEqual(['c']);
  });
  it('the wrong tick is taken back: no balance changes, and the drug is no longer counted', async () => {
    await withCounts([tx('t2', 'b', 0, 0)]);
    fireEvent.click(within(row('b')).getByRole('checkbox')); expect(screen.getByTestId('count-was')).toHaveTextContent('นับโดย ผู้นับ');
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิกการนับนี้' }));
    await waitFor(() => expect(getAllTransactionLogs().flatMap((l) => l.writes).find((w) => w.path === 'meds/b')?.data).toMatchObject({ lastSubCountTs: 0 })); expect(counts()).toEqual([['b', 'substock', 0]]);
  });
  it("somebody else's count is shown, not offered for cancelling; a cancelled one is no count", async () => {
    await withCounts([tx('t2', 'b', 0, 0, { by: 'คนอื่น' }), tx('t1', 'a', -50, 350), tx('r1', 'a', 50, 0, { reason: 'ยกเลิก: x', note: '#t1 · y' })]);
    fireEvent.click(within(row('b')).getByRole('checkbox')); expect(screen.getByTestId('count-was')).toHaveTextContent('คนอื่น'); expect(screen.queryByRole('button', { name: 'ยกเลิกการนับนี้' })).toBeNull();
  });
  it('leads to the next drug without counting it, then on to the category that is left', async () => {
    await open(); fireEvent.click(screen.getByTestId('count-next')); expect(row('b')).toHaveAttribute('data-hot', '1'); expect(counts()).toEqual([]);
    await act(async () => { fireCollection('meds', [{ ...A, lastSubCountTs: now }, D] as never); });
    expect(screen.getByRole('status')).toHaveTextContent('นับครบ 1 รายการ'); fireEvent.click(screen.getByTestId('count-end')); expect(app.state.reqCountCat).toBe('injection');
  });
  it('a number typed and not saved stays on its line, also after leaving the page, and a tap on the tick does not overwrite it', async () => {
    await open(); fireEvent.click(screen.getByRole('button', { name: 'นับได้จริง Aaazole 10 mg' })); fireEvent.change(screen.getByLabelText('นับได้กี่กล่อง Aaazole 10 mg'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'นับได้จริง Bbbpril 5 mg' })); expect(row('a')).toHaveTextContent('300'); expect(row('a')).toHaveTextContent('ยังไม่บันทึก');
    fireEvent.click(within(row('a')).getByRole('checkbox')); expect(counts()).toEqual([]); expect(screen.getByLabelText('นับได้กี่กล่อง Aaazole 10 mg')).toHaveValue('3');
    fireEvent.click(within(row('a')).getByRole('button', { name: 'ยกเลิก' })); expect(row('a')).not.toHaveTextContent('ยังไม่บันทึก');
  });
  it('a count that is refused keeps its number on the line', async () => {
    await open(); seedCollection('lots', [{ id: 'la', medId: 'a', qty: 400, lotNo: 'L' }]); fireEvent.click(screen.getByRole('button', { name: 'นับได้จริง Aaazole 10 mg' })); fireEvent.change(screen.getByLabelText('นับได้กี่กล่อง Aaazole 10 mg'), { target: { value: '3' } });
    failNextTransactionCommitWritingPathPrefix('txs/', 3); fireEvent.click(screen.getByTestId('sheet-count-save')); fireEvent.click(await screen.findByTestId('review-yes'));
    await waitFor(() => expect(row('c')).toHaveAttribute('data-open', '1')); await waitFor(() => expect(row('a')).toHaveTextContent('ยังไม่บันทึก')); expect(row('a')).not.toHaveAttribute('data-state');
  });
  it('the list stands still: a line counted while only the uncounted are shown keeps its place', async () => {
    await open(); fireEvent.click(screen.getByTestId('hide-done')); expect(ids()).toEqual(['b', 'a', 'c']);
    await act(async () => { fireCollection('meds', [A, { ...B, lastSubCountTs: Date.now() }, C, D, OLD] as never); });
    expect(ids()).toEqual(['b', 'a', 'c']); expect(row('b')).toHaveAttribute('data-state', 'done');
    fireEvent.click(screen.getByTestId('show-all')); fireEvent.click(screen.getByTestId('hide-done')); expect(ids()).toEqual(['a', 'c']);
  });
});

// "ใบตรวจนับก่อนเบิก" on the screen: same order as on paper, and every tap books a count in the place where the drug is kept.
import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReqCountScreen from './ReqCountScreen';
import ConfirmDialog from '../components/ConfirmDialog';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';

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
});

// More than 300 rows in one day: the HOSxP deduction of the morning must still speak for the shelves after a long count.
import { describe, it, expect } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { useApp } from './AppContext';
import { shelfShortages } from './selectors';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { dayStartOf } from '../utils/liveWindow';

function Seen() {
  const { state } = useApp();
  return <p data-testid="seen">{state.txs.length}/{shelfShortages(state.meds, state.txs).size}</p>;
}
const T = dayStartOf(Date.now());
const cut = { id: 'cut', type: 'reconcile_hosxp', medId: 'm1', name: 'ยาสมมติ', qty: -10, reportedQty: 60, unit: 'เม็ด', by: 'x', ts: T };
const other = (i: number) => ({ id: 'c' + i, type: 'count', loc: 'substock', medId: 'm2', name: 'ยาอื่น', qty: 0, unit: 'เม็ด', by: 'x', ts: T + 1 + i });
const newest = (n: number) => Array.from({ length: n }, (_, i) => other(n - 1 - i));
const start = async () => {
  renderWithApp(<Seen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  act(() => { fireCollection('meds', [{ id: 'm1', name: 'ยาสมมติ', unit: 'เม็ด', active: true, floor: 0, parFloor: 100, floorMin: 50, parSub: 500, used30: 300 }]); });
};

describe('the live list on a day with more than 300 rows', () => {
  it('keeps the rows newer ones push out', async () => {
    await start();
    act(() => { fireCollection('txs', [...newest(299), cut]); });
    await waitFor(() => expect(screen.getByTestId('seen')).toHaveTextContent('300/1'));
    act(() => { fireCollection('txs', newest(340).slice(0, 300)); });
    await waitFor(() => expect(screen.getByTestId('seen')).toHaveTextContent('341/1'));
  });
  it('reads the rest of today once when the app is opened late', async () => {
    await start();
    seedCollection('txs', [...newest(340), cut]);
    act(() => { fireCollection('txs', newest(340).slice(0, 300)); });
    await waitFor(() => expect(screen.getByTestId('seen')).toHaveTextContent('341/1'));
  });
});

// A refill that ends under Min by the app although the substock has more (live: 232 of 559 in 35 days, most of them drugs whose number was wrong to begin with):
// the person still stands at the shelf, so the page says it and has the count one press away. It never names a quantity to add.
import { describe, it, expect } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransferScreen from './TransferScreen';
import DoneScreen from './DoneScreen';
import CountScreen from './CountScreen';
import { useApp } from '../store/AppContext';
import { stillBelowMin } from '../store/selectors';
import { asMedId, type Med } from '../types';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection, seedDoc } from '../test-utils/firebaseTestDouble';

const med = (id: string, x: object = {}) => ({ id, code: 'MED-' + id, name: 'ยา ' + id, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 400, floorMin: 200, floor: 0, bin: 'A' + id, packSize: 100, used30: 0, usedPrev30: 0, volatility: 0, ...x });
const lot = (medId: string, qty: number) => ({ id: 'l' + medId, code: 'L-' + medId, medId, qty, loc: 'ชั้น bulk' });
const moved = (medId: string, qty: number) => ({ id: 't' + medId + qty, ts: Date.now(), type: 'transfer_to_floor', medId, qty, user: 'ทดสอบ' });
let app: ReturnType<typeof useApp>;
const Probe = ({ done }: { done?: boolean }) => { app = useApp(); return done ? <DoneScreen /> : <TransferScreen />; };
async function boot(done?: boolean) {
  const meds = [med('1'), med('2')], lots = [lot('1', 900)];
  renderWithApp(<Probe done={!!done} />);
  await signInAs('u1', { role: 'tech', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  act(() => { fireCollection('meds', meds); fireCollection('lots', lots); fireCollection('floorLots', []); fireCollection('txs', []); });
  for (const m of meds) seedDoc('meds/' + m.id, m);
  for (const l of lots) seedDoc('lots/' + l.id, l);
  seedCollection('lots', lots);
}

describe('after a refill', () => {
  it('still under Min with more in the substock: says so and counts that shelf; counted, or nothing left to add, it is quiet', () => {
    const m = med('1', { floor: 100 }) as unknown as Med, now = Date.now();
    expect(stillBelowMin(m, 500, now)).toBe(true);
    expect(stillBelowMin(m, 0, now)).toBe(false);
    expect(stillBelowMin({ ...m, floor: 200 }, 500, now)).toBe(false);
    expect(stillBelowMin({ ...m, lastCountTs: now - 3600000 }, 500, now)).toBe(false);
    expect(stillBelowMin({ ...m, lastCountTs: now - 30 * 3600000 }, 500, now)).toBe(true);
  });
  it('on the card: the line under "เติมแล้ว" opens the count of that one shelf', async () => {
    const user = userEvent.setup(); await boot();
    act(() => { app.setCartQty(asMedId('1'), '100'); });
    await act(async () => { expect(await app.refillOne(asMedId('1'))).toBe(true); });
    expect(app.state.lastRefill).toMatchObject({ id: '1', qty: 100 });
    act(() => { fireCollection('txs', [moved('1', 100)]); fireCollection('meds', [med('1', { floor: 100 }), med('2')]); fireCollection('lots', [lot('1', 800)]); });
    const line = await screen.findByTestId('still-below');
    expect(line).toHaveTextContent('ยอดในแอปยังต่ำกว่า Min (200)');
    expect(line.textContent).not.toMatch(/อีก \d/); // no quantity: people would type it instead of looking
    await user.click(within(line).getByRole('button', { name: 'นับชั้นนี้' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('ยา 1');
    act(() => fireCollection('meds', [med('1', { floor: 100, lastCountTs: Date.now() }), med('2')]));
    expect(screen.queryByTestId('still-below')).toBeNull();
  });
  it('enough on the shelf: only "เติมแล้ว"', async () => {
    await boot(); act(() => { app.setCartQty(asMedId('1'), '300'); });
    await act(async () => { await app.refillOne(asMedId('1')); });
    act(() => { fireCollection('txs', [moved('1', 300)]); fireCollection('meds', [med('1', { floor: 300 }), med('2')]); fireCollection('lots', [lot('1', 600)]); });
    expect(await screen.findByTestId('filled-bar')).toHaveTextContent('บนชั้น 300');
    expect(screen.queryByTestId('still-below')).toBeNull();
  });
  it('a whole basket: the last page counts the ones still under Min', async () => {
    const user = userEvent.setup(); await boot(true);
    act(() => { app.setCartQty(asMedId('1'), '100'); });
    await act(async () => { await app.commitTransfer(); });
    act(() => { fireCollection('meds', [med('1', { floor: 100 }), med('2')]); fireCollection('lots', [lot('1', 800)]); });
    const box = await screen.findByTestId('done-below');
    expect(box).toHaveTextContent('ยอดในแอปยังต่ำกว่า Min 1 ตัว');
    await user.click(within(box).getByRole('button', { name: 'นับชั้นนี้' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('ยา 1');
  });
});

describe('CountScreen — substock left behind by a drug that was set to have none', () => {
  it('can be counted there; without any left the drug is not in the substock list', async () => {
    const Page = () => { app = useApp(); return <CountScreen />; };
    const user = userEvent.setup(); renderWithApp(<Page />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('lots')).toBe(true));
    act(() => { fireCollection('meds', [med('1'), med('2', { noSubstock: true }), med('3', { noSubstock: true })]); fireCollection('lots', [lot('1', 5), lot('2', 15)]); });
    await user.click((await screen.findAllByRole('button', { name: /substock/ }))[0]!);
    expect(await screen.findByText('ยา 2')).toBeInTheDocument();
    expect(screen.queryByText('ยา 3')).toBeNull();
  });
});

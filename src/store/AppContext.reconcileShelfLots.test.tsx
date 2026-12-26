// Live data, 26 Dec 2026: 5 drugs whose shelf lots added up to more than the shelf itself (one showed 11 on an empty shelf). The per-lot step after a HOSxP
// deduction is best-effort; a run it missed left the lots too high for good. The next deduction of that drug now brings them back to the shelf's balance.
import { describe, it, expect } from 'vitest';
import { useEffect } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection, seedDoc, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
function Harness() {
  const { state, setHosxpText, processHosxp, commitReconcile } = useApp();
  useEffect(() => { setHosxpText('Paracetamol 500mg,10'); }, [setHosxpText]);
  return <><button onClick={processHosxp}>process</button><button onClick={commitReconcile} disabled={!state.hosxpRows}>commit</button></>;
}
/** 10 dispensed from a shelf of 40; returns what each shelf lot was left with. */
async function run(lots: { id: string; qty: number; exp: number }[], live: object = {}) {
  const user = userEvent.setup();
  renderWithApp(<Harness />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); fireCollection('txs', []);
  await user.click(screen.getByText('process'));
  await waitFor(() => expect(screen.getByText('commit')).not.toBeDisabled());
  seedDoc('meds/m1', { floor: MED.floor, ...live });
  seedCollection('floorLots', lots.map((l) => ({ ...l, medId: 'm1' })));
  lots.forEach((l) => seedDoc('floorLots/' + l.id, { medId: 'm1', qty: l.qty, exp: l.exp }));
  await user.click(screen.getByText('commit'));
  await waitFor(() => expect(getAllTransactionLogs().some((t) => t.reads.some((r) => r.startsWith('floorLots/')))).toBe(true));
  const left = Object.fromEntries(lots.map((l) => [l.id, l.qty]));
  for (const t of getAllTransactionLogs()) for (const w of t.writes) if (w.path.startsWith('floorLots/')) left[w.path.slice(10)] = w.data.qty as number;
  return left;
}

describe('shelf lots after a HOSxP deduction', () => {
  it('lots that agree with the shelf lose what was dispensed, soonest expiry first', async () => {
    expect(await run([{ id: 'late', qty: 35, exp: 9e12 }, { id: 'soon', qty: 5, exp: 2e12 }])).toEqual({ soon: 0, late: 30 });
  });
  it('lots left too high by an earlier miss come back down to what is on the shelf', async () => {
    expect(await run([{ id: 'soon', qty: 25, exp: 2e12 }, { id: 'late', qty: 30, exp: 9e12 }])).toEqual({ soon: 0, late: 30 }); // 55 on paper, 30 on the shelf
  });
  it('a shelf counted after the days in the file is not deducted, and neither are its lots', async () => {
    const lots = [{ id: 'soon', qty: 15, exp: 2e12 }, { id: 'late', qty: 25, exp: 9e12 }];
    expect(await run(lots, { lastCountTs: Date.now() })).toEqual({ soon: 15, late: 25 });
  });
});

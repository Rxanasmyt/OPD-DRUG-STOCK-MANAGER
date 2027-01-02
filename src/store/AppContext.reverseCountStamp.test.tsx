// Cancelling a shelf count: three things the balance alone did not show. The count before it stands again, a file that was skipped because of it blocks
// the cancelling, and the shelf's lots never add up to more than the shelf.
import { describe, it, expect } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { useApp, useChrome } from './AppContext';
import { asMedId, type Tx } from '../types';
import { renderWithApp } from '../test-utils/renderWithApp';
import { REVERSAL_PREFIX } from '../utils/returnReasons';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';
import { COUNTED_AFTER_REASON } from './selectors';
import { DAY, isoDate } from '../utils/format';

const ME = 'ทดสอบ ภก.', H = 3600000, now = Date.now();
const MED = { id: asMedId('m1'), code: 'MED-0001', name: 'Demo 10 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 800, parFloor: 400, floor: 130, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const row = (o: Partial<Tx>): Tx => ({ id: 'c1', type: 'count', name: MED.name, medId: MED.id, qty: 30, unit: 'เม็ด', reason: 'นับสต็อกหน้างานประจำรอบ', note: '', loc: 'floor', by: ME, ts: now - 2 * H, ...o } as Tx);
let app: ReturnType<typeof useApp>, chrome: ReturnType<typeof useChrome>;
const Probe = () => { app = useApp(); chrome = useChrome(); return null; };
const raw = (x: readonly Tx[]) => x as unknown as Record<string, unknown>[];
const writes = () => getAllTransactionLogs().flatMap((l) => l.writes);

async function cancel(txs: Tx[], lots: { id: string; qty: number; exp: number }[] = []) {
  renderWithApp(<Probe />);
  await signInAs('u1', { role: 'pharm', name: ME, username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [{ ...MED, lastCountTs: now - 2 * H }]); fireCollection('lots', []); fireCollection('txs', raw(txs)); seedCollection('txs', raw(txs));
  fireCollection('floorLots', lots.map((l) => ({ ...l, medId: 'm1' })));
  for (const l of lots) seedDoc('floorLots/' + l.id, { ...l, medId: 'm1' });
  seedDoc('meds/m1', { floor: MED.floor, lastCountTs: now - 2 * H });
  await waitFor(() => { expect(app.state.meds).toHaveLength(1); expect(app.state.txs).toHaveLength(txs.length); expect(app.state.floorLots).toHaveLength(lots.length); });
  let done: Promise<void>;
  act(() => { done = app.reverseCount(txs[0]!); });
  await waitFor(() => expect(chrome.confirmDialog || chrome.toast).toBeTruthy());
  if (chrome.confirmDialog) act(() => chrome.respondConfirm(true));
  await act(async () => { await done; });
}
const stamp = () => writes().find((w) => w.path === 'meds/m1')?.data.lastCountTs;

describe('cancelling a shelf count', () => {
  it('goes back to the time of the count before it', async () => {
    await cancel([row({}), row({ id: 'c0', qty: -5, ts: now - 5 * H }), row({ id: 's0', loc: 'substock', ts: now - 3 * H })]);
    expect(stamp()).toBe(now - 5 * H);
  });
  it('not to one that was cancelled itself', async () => {
    await cancel([row({}), row({ id: 'c0', ts: now - 5 * H }), row({ id: 'c0x', qty: -30, ts: now - 4 * H, reason: REVERSAL_PREFIX + 'x', note: '#c0 · ย้อน' })]);
    expect(stamp()).toBe(0);
  });
  it('leaves no more in the shelf lots than is on the shelf', async () => {
    await cancel([row({})], [{ id: 'm1__A', qty: 120, exp: now + 90 * DAY }]);
    await waitFor(() => expect(writes().find((w) => w.path === 'floorLots/m1__A')?.data.qty).toBe(100));
  });
  const skipped = (day: string) => row({ id: 'h1', type: 'reconcile_hosxp', qty: 0, reportedQty: 40, reason: COUNTED_AFTER_REASON, coveredFrom: day, coveredTo: day, ts: now - H });
  it('is refused once a HOSxP file was skipped because of it', async () => {
    await cancel([row({}), skipped(isoDate(now - 2 * H - DAY))]);
    expect(chrome.toast).toMatch(/ไฟล์ HOSxP ที่แนบหลังจากนั้นไม่ได้ตัดยานี้/);
    expect(writes()).toHaveLength(0);
  });
  it('unless an earlier count covers that file as well', async () => {
    await cancel([row({}), skipped(isoDate(now - 5 * DAY)), row({ id: 'c0', ts: now - 3 * DAY })]);
    expect(stamp()).toBe(now - 3 * DAY);
  });
});

// Every kind of save, in any order, on the invented hospital of the practice site (its database really stores what is written). After every step the balances must be
// what the movements say, and what is cancelled straight away must leave shelf, substock and every lot as they were.
import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppProvider, useApp } from '../src/store/AppContext';
import { onSide } from '../src/utils/ledger';
import type { MedId, Tx } from '../src/types';
import { signInAs, startPractice } from './store';

vi.mock('firebase/app', () => import('../scripts/manual-shots/shims/app'));
vi.mock('firebase/auth', () => import('../scripts/manual-shots/shims/auth'));
vi.mock('firebase/firestore', () => import('../scripts/manual-shots/shims/firestore'));
vi.mock('../src/firebase', () => import('../scripts/manual-shots/shims/firebase'));

type R = Record<string, unknown> & { id: string };
const dump = (p: string) => (window as unknown as { __demo: { dump: (p: string) => R[] } }).__demo.dump(p);
let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const MEDS = ['p1', 'p3', 'p7'];
const held = (path: string) => dump(path).filter((l) => MEDS.includes(l.medId as string) && (l.qty as number) !== 0);
const sum = (l: R[], id: string) => l.filter((x) => x.medId === id).reduce((n, x) => n + (x.qty as number), 0);
const floorOf = (id: string) => dump('meds').find((m) => m.id === id)!.floor as number;
/** Two lots with the same number and expiry are the same goods, whichever of them the units stand in. */
const goods = (path: string) => { const o: Record<string, number> = {}; for (const l of held(path)) { const k = [l.medId, l.lotNo ?? '', l.exp ?? ''].join('|'); o[k] = (o[k] ?? 0) + (l.qty as number); } return Object.fromEntries(Object.entries(o).sort()); };
const look = () => ({
  floor: Object.fromEntries(MEDS.map((id) => [id, floorOf(id)])),
  lots: goods('lots'), shelf: goods('floorLots'),
});
const wait = (ms: number) => act(async () => { await new Promise((ok) => setTimeout(ok, ms)); });

async function press(run: () => unknown, pick = true as boolean | number) {
  let done = false; await act(async () => { void Promise.resolve(run()).then(() => { done = true; }); });
  for (let n = 0; n < 200 && !done; n++) { await act(async () => { const d = app.state.confirmDialog; if (d) app.respondConfirm(d.options ? (typeof pick === 'number' ? pick : 0) : true); else if (app.state.promptDialog) app.respondPrompt(''); await new Promise((ok) => setTimeout(ok, 1)); }); }
  expect(done).toBe(true); await wait(6);
}

it('balances follow the movements through every save, and a cancelled one leaves no trace', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} }); vi.stubGlobal('scrollTo', () => {});
  startPractice(); render(<AppProvider><Probe /></AppProvider>);
  await act(async () => { signInAs('d-pharm'); });
  await waitFor(() => expect(app.state.dbReady && app.state.lots.length > 0 && app.state.txs.length > 0).toBe(true));
  let r = Number(process.env.MIX_SEED ?? 20270101); const rnd = (n: number) => { r = (r * 1103515245 + 12345) & 0x7fffffff; return (r >>> 12) % n; };
  const old = new Set(dump('txs').map((t) => t.id)), from = MEDS.map((id) => [id, floorOf(id), sum(held('lots'), id)] as const);
  const did: Record<string, number> = {}; let steps = '';
  const fresh = () => dump('txs').filter((t) => !old.has(t.id)) as unknown as Tx[];
  const check = () => {
    for (const [id, f, s] of from) {
      const mine = fresh().filter((t) => t.medId === id), add = (side: 'floor' | 'sub') => mine.filter((t) => onSide(t, side)).reduce((n, t) => n + (side === 'sub' && t.type === 'transfer_to_floor' ? -Math.abs(t.qty) : t.qty), 0);
      expect(floorOf(id) - f, id + ' shelf: ' + steps).toBe(add('floor'));
      expect(sum(held('lots'), id) - s, id + ' substock: ' + steps).toBe(add('sub'));
      expect(sum(held('floorLots'), id), id + ' lots on the shelf: ' + steps).toBeLessThanOrEqual(floorOf(id));
      expect(app.sub(id as MedId)).toBe(sum(held('lots'), id));
    }
    expect([...held('lots'), ...held('floorLots')].every((l) => (l.qty as number) > 0), steps).toBe(true);
  };
  // A lot made by a count, used up, and another made by a later count: both are called the same. What is refilled out of the second must be cancellable.
  for (const v of [0, 500, 0, 24]) { await press(() => app.commitSubCount('p3' as MedId, true, v, true)); await wait(3); }
  const at24 = look(), ids = new Set(fresh().map((t) => t.id)); act(() => app.setCartQty('p3' as MedId, '24')); await press(() => app.refillOne('p3' as MedId)); expect(app.sub('p3' as MedId)).toBe(0);
  await press(() => app.reverseMove(app.state.txs.find((t) => t.type === 'transfer_to_floor' && !ids.has(t.id))!)); expect(look(), String(app.state.toast)).toEqual(at24); check();
  let day = 1;
  for (let s = 0; s < Number(process.env.MIX_STEPS ?? 60); s++) {
    const id = MEDS[rnd(3)]! as MedId, before = look(), known = new Set(fresh().map((t) => t.id)), op = rnd(9), med = app.state.meds.find((m) => m.id === id)!;
    const made = () => fresh().filter((t) => !known.has(t.id));
    let undo: (() => unknown) | null = null, name = '';
    const inSub = app.sub(id), one = () => app.state.txs.find((t) => t.id === made()[0]?.id)!;
    if (op === 0 && inSub > 0) { name = 'refill'; act(() => app.setCartQty(id, String(1 + rnd(Math.min(inSub, 900))))); await press(() => app.refillOne(id)); undo = () => app.reverseMove(one()); }
    else if (op === 1) { name = 'countShelf'; const v = rnd(2) ? Math.max(0, med.floor - 1 - rnd(300)) : med.floor + 1 + rnd(300); await press(() => app.commitCount(id, true, v, true)); undo = () => app.reverseCount(one()); }
    else if (op === 2) { name = 'countSub'; const v = rnd(2) ? Math.max(0, inSub - 1 - rnd(900)) : inSub + 1 + rnd(900); await press(() => app.commitSubCount(id, true, v, true)); undo = () => app.reverseCount(one()); }
    else if (op === 3) { name = 'receive'; act(() => app.pickRecvMed(id)); act(() => { app.setRecvQty(String(1 + rnd(900))); app.setRecvLot(['', 'N1'][rnd(2)]!); app.setRecvExp(''); }); await press(() => app.addRecv()); act(() => app.setRecvKind('ok')); await press(() => app.commitReceive(), 1); undo = () => app.reverseMove(one()); }
    else if (op === 4) { name = 'return'; act(() => app.pickAdjType('return')); act(() => app.pickAdjMed(id)); act(() => { app.setAdjHn('9900001'); app.setAdjQty(String(1 + rnd(40))); app.setAdjReason('ไม่ประสงค์รับยา'); }); const had = new Set(dump('returns').map((x) => x.id)); await press(() => app.commitSingleReturn()); const rec = dump('returns').find((x) => !had.has(x.id)); undo = rec ? () => app.reverseReturn(rec as never) : null; }
    else if (op === 5 && med.floor > 0) { name = 'damaged'; act(() => app.pickAdjType('damaged')); act(() => app.pickAdjMed(id)); act(() => { app.setAdjQty(String(1 + rnd(med.floor))); app.setAdjReason('แตก/หก'); }); await press(() => app.commitAdjust()); }
    else if (op === 6) { const l = app.state.lots.filter((x) => x.medId === id && x.qty > 0 && x.qty < 1200)[0]; if (l) { name = 'scrapSub'; await press(() => app.scrapLot(l.id)); } }
    else if (op === 7) { const l = app.state.floorLots.filter((x) => x.medId === id && x.qty > 0)[0]; if (l) { const k = rnd(2); name = k ? 'scrapShelfNote' : 'scrapShelf'; await press(() => app.scrapFloorLot(l.id), k); expect(floorOf(id), steps).toBe(k ? med.floor : med.floor - l.qty); } }
    else if (op === 8) {
      name = 'hosxp'; const iso = new Date(Date.now() - (40 - day++) * 86400000).toISOString().slice(0, 10);
      act(() => app.setHosxpText(MEDS.map((x) => app.state.meds.find((m) => m.id === x)!.name + ',' + (1 + rnd(400))).join('\n'))); await press(() => app.processHosxp());
      act(() => { app.setHosxpCoveredFrom(iso); app.setHosxpCoveredTo(iso); app.setHosxpDateConfirmed(true); app.setHosxpConfirmFuzzy(true); });
      await press(() => app.commitReconcile()); undo = () => app.undoLastReconcile();
    }
    if (!name) continue;
    steps += name + ':' + id; did[name] = (did[name] ?? 0) + (made().length || name === 'scrapShelfNote' ? 1 : 0); await waitFor(() => expect(app.state.txs.length).toBeGreaterThan(0)); check();
    if (undo && made().length && rnd(3)) { await wait(4); await press(undo); steps += '(x)'; did[name + 'X'] = (did[name + 'X'] ?? 0) + 1; check(); expect(look(), 'left behind by the cancelled ' + steps.slice(-300) + ' said: ' + JSON.stringify(app.state.toast)).toEqual(before); }
    steps += ' ';
  }
  if (!process.env.MIX_STEPS) for (const k of ['refill', 'refillX', 'countShelf', 'countShelfX', 'countSub', 'countSubX', 'receive', 'receiveX', 'return', 'returnX', 'damaged', 'scrapSub', 'scrapShelf', 'hosxp', 'hosxpX']) expect(did[k] ?? 0, k + ' never happened: ' + JSON.stringify(did)).toBeGreaterThan(0);
  if (process.env.MIX_STEPS) console.log(JSON.stringify(did));
}, 60000);

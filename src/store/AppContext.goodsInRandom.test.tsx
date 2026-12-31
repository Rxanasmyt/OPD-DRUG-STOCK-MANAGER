// Goods typed in as accepted, not accepted yet or borrowed; corrected, handed back, closed, cancelled, refilled and counted — in any order. What really lies in substock
// is kept here and nowhere in the app; after every single step the lots, the ledger and the lists of what is still open must agree with it.
import { expect, it, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { updateDoc } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs } from '../test-utils/firebaseTestDouble';
import { editedId, type ReceiptFacts } from '../utils/receiptEdit';
import { lenderOf } from '../utils/loans';
import { compareLines, deliveredByMed } from '../utils/deliveries';
import { subQty } from './selectors';

type Row = Record<string, unknown> & { id: string };
let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const EXP = Date.UTC(new Date().getUTCFullYear() + 2, 4, 31), expIso = new Date(EXP).toISOString().slice(0, 10);
const world = { meds: [] as Row[], lots: [] as Row[], floorLots: [] as Row[], txs: [] as Row[], advances: [] as Row[] };
type Name = keyof typeof world;
let seen = 0;
const publish = () => act(() => { for (const k of Object.keys(world) as Name[]) { seedCollection(k, world[k]); if (k !== 'advances' && hasListener(k)) fireCollection(k, k === 'lots' ? world.lots.filter((l) => (l.qty as number) > 0) : world[k]); for (const r of world[k]) { const { id, ...d } = r; seedDoc(k + '/' + id, d); } } });
let auto = 0;
/** What the requisition says has come. Written apart from the stock, as a difference each time. */
let received = 0; const sheetAt = Date.now() - 86400000;
const sheet = () => { for (const [ref, d] of vi.mocked(updateDoc).mock.calls.splice(0)) if ((ref as { path?: string }).path === 'whRequestRounds/tab') received += (d as unknown as Record<string, number>)['lines.a.receivedQty'] ?? 0;
  seedDoc('whRequestRounds/tab', { printedAt: sheetAt, printedBy: 'x', lines: { a: { qty: 5000, curBalanceAtPrint: 0, receivedQty: received } } }); };
/** `adds`: saving a receipt adds to a lot that is there (the double hands increment(n) on as n); everything else writes the new number. */
const land = (adds: boolean) => {
  const names = new Map<string, string>();
  for (const w of getAllTransactionLogs().slice(seen).flatMap((l) => l.writes)) {
    const [k, raw] = w.path.split('/') as [Name, string], l = world[k]; if (!l) continue;
    const id = raw ?? names.get(w.path) ?? 'n' + auto++, old = l.find((r) => r.id === id);
    if (old && adds && k === 'lots') old.qty = (old.qty as number) + (w.data.qty as number); else if (old) Object.assign(old, w.data); else l.push({ id, ...w.data });
  }
  seen = getAllTransactionLogs().length; publish();
};
const tick = () => act(async () => { await new Promise((ok) => setTimeout(ok, 2)); });
/** The list of open entries, as the query for them would give it (the double does not filter). */
const refresh = async () => { seedCollection('advances', world.advances.filter((a) => a.open)); await act(async () => { await app.refreshAdvances(); }); };
/** Presses the button and answers what is asked. */
async function press(run: () => unknown, typed?: string, adds = false) {
  let done = false; await act(async () => { void Promise.resolve(run()).then(() => { done = true; }); });
  for (let n = 0; n < 60 && !done; n++) await act(async () => { if (app.state.confirmDialog) app.respondConfirm(true); else if (app.state.promptDialog) app.respondPrompt(typed ?? ''); await new Promise((ok) => setTimeout(ok, 1)); });
  expect(done).toBe(true); land(adds); await tick(); await tick(); sheet(); await refresh();
}

it('substock, the ledger and what is still open agree with what really happened, after every step', async () => {
  vi.stubGlobal('scrollTo', () => {}); localStorage.clear();
  let r = 20261231; const rnd = (n: number) => { r = (r * 1103515245 + 12345) & 0x7fffffff; return (r >>> 12) % n; };
  world.meds = [{ id: 'a', code: 'MED-a', name: 'ยา a', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 0, bin: 'A1', used30: 0, usedPrev30: 0, packSize: 100, reqCategory: 'tab' }];
  renderWithApp(<Probe />); await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' } as never);
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  const done: Record<string, number> = {};
  for (let run = 0; run < 12; run++) {
    Object.assign(world, { lots: [], txs: [], advances: [] }); received = 0; vi.mocked(updateDoc).mock.calls.splice(0); sheet(); publish(); await refresh();
    let there = 0, steps = ''; const owed = new Map<string, number>(); // by the id of the waiting entry: what the person still has to give back or get a slip for
    const bal = () => world.lots.reduce((n, l) => n + (l.qty as number), 0), open = () => world.advances.filter((a) => a.open);
    const standing = () => world.txs.filter((t) => t.type === 'receive_from_central' && !world.txs.some((x) => x.id === t.id + 'x'));
    for (let s = 0; s < 10; s++) {
      const op = s === 0 ? 0 : rnd(8), before = JSON.stringify(world.txs.length + '|' + world.advances.map((a) => a.open + ':' + a.settled + ':' + a.closedTs).join());
      const changed = () => before !== JSON.stringify(world.txs.length + '|' + world.advances.map((a) => a.open + ':' + a.settled + ':' + a.closedTs).join());
      const count = (what: string) => { done[what] = (done[what] ?? 0) + 1; steps += what + ' '; };
      if (op <= 2) {
        const qty = 1 + rnd(900), kind = (['ok', 'wait', 'loan'] as const)[rnd(3)]!, lot = ['', 'L1', 'L2'][rnd(3)]!, had = new Set(world.advances.map((a) => a.id));
        act(() => { app.pickRecvMed('a' as never); }); act(() => { app.setRecvQty(String(qty)); app.setRecvLot(lot); app.setRecvExp(lot ? expIso : ''); });
        await press(() => app.addRecv()); expect(app.state.recvItems, steps).toHaveLength(1);
        act(() => { app.setRecvKind(kind); app.setRecvLender('โรงพยาบาลสมมติ ' + rnd(2)); });
        await press(() => app.commitReceive(), undefined, true); count(kind + qty.toString().replace(/\d+/, '')); steps += qty + lot + ' ';
        there += qty; expect(app.state.recvItems, steps).toEqual([]);
        const made = world.advances.filter((a) => !had.has(a.id)); expect(made.length, steps).toBe(kind === 'ok' ? 0 : 1);
        if (made[0]) { owed.set(made[0].id, qty); expect(!!made[0].lender, steps).toBe(kind === 'loan'); }
      } else if (op === 3 && open().length) {
        const a = open()[rnd(open().length)]!, left = (a.qty as number) - (a.settled as number), can = Math.min(left, bal()), n = a.lender && can > 0 ? 1 + rnd(can) : can;
        await press(() => app.returnAdvance(a.id), String(n));
        if (can > 0) { expect(changed(), steps).toBe(true); count(a.lender ? 'back' : 'backw'); steps += n + ' '; there -= n; owed.set(a.id, left - n); }
      } else if (op === 4 && open().length) {
        const a = open()[rnd(open().length)]!; await press(() => app.closeAdvance(a.id), rnd(2) ? '7099' + rnd(99) : ''); expect(changed(), steps).toBe(true); count('close'); owed.set(a.id, 0);
      } else if (op === 5 && bal() > 0) { // a refill
        const l = world.lots.filter((x) => (x.qty as number) > 0)[0]!, n = 1 + rnd(l.qty as number); l.qty = (l.qty as number) - n; there -= n;
        world.txs.push({ id: 'u' + run + '_' + s, type: 'transfer_to_floor', name: 'ยา a', medId: 'a', unit: 'เม็ด', by: 'x', ts: Date.now(), qty: n }); publish(); count('refill'); await tick();
      } else if (standing().length) {
        const t = standing()[rnd(standing().length)]! as Row & { qty: number }, was = t.qty;
        if (op === 6) { seedCollection('advances', world.advances.filter((a) => a.txId === t.id)); await press(() => app.reverseMove(t as never)); if (changed()) { count('cancel'); there -= was; owed.set(t.id, 0); } } else {
          let f: ReceiptFacts | null = null; await act(async () => { seedCollection('advances', world.advances.filter((a) => a.txId === t.id)); f = await app.loadReceipt(t.id); });
          const qty = rnd(4) ? 1 + rnd(900) : was, how = rnd(3), id0 = world.advances.length;
          let said: unknown; await press(async () => { said = await app.editReceipt(f!, { qty, waiting: how > 0, keep: false, ...(how === 2 ? { lender: 'รพ.สมมติ 1' } : {}) }); });
          if (said === 'saved') {
            count('edit'); there += qty - was; const row = world.txs.find((x) => x.id === editedId(t.id)); steps += was + '→' + qty + ' ' + how + ' ';
            for (const a of world.advances.filter((x) => x.txId === t.id)) if (!a.open) owed.set(a.id, 0);
            for (const a of world.advances.slice(id0)) owed.set(a.id, qty);
            if (row) expect(lenderOf(row as never), steps).toBe(how === 2 ? 'รพ.สมมติ 1' : '');
          }
        }
      }
      const ledger = world.txs.reduce((n, t) => n + (t.type === 'transfer_to_floor' ? -1 : 1) * (t.qty as number), 0);
      expect(bal(), 'lots: ' + steps).toBe(there); expect(ledger, 'ledger: ' + steps).toBe(there); expect(subQty(app.state, 'a' as never), 'shown: ' + steps).toBe(there);
      const said = compareLines([{ medId: 'a', received }], deliveredByMed(world.txs as never, world.meds as never, () => sheetAt, Date.now() + 1)).get('a'); expect(said, 'requisition ' + received + ': ' + steps).toMatchObject({ before: 0, off: null });
      expect(world.lots.every((l) => (l.qty as number) >= 0), steps).toBe(true);
      expect(Object.fromEntries(open().map((a) => [a.id, (a.qty as number) - (a.settled as number)])), 'open: ' + steps).toEqual(Object.fromEntries([...owed].filter(([, n]) => n > 0)));
    }
  }
  for (const k of ['ok', 'wait', 'loan', 'back', 'backw', 'close', 'refill', 'cancel', 'edit']) expect(done[k], k + ' never happened: ' + JSON.stringify(done)).toBeGreaterThan(0);
}, 60000);

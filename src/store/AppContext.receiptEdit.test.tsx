// "แก้ไข" on a received line: a wrong quantity, or goods that the warehouse had not accepted (and the other way round). The balance changes by the difference only,
// the requisition's owed list, the price history and the goods waiting for their slip follow, and nothing is changed twice.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { updateDoc } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getAllTransactionLogs, loseNextTransactionAnswer, keepTransactionWrites, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';
import { expLabel } from '../utils/format';
import { receivedTs, type ReceiptFacts } from '../utils/receiptEdit';
import { subQty } from './selectors';

type Row = Record<string, unknown> & { id: string };
let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return null; };
const EXP = Date.UTC(new Date().getUTCFullYear() + 2, 4, 31), HOUR = 3600000;
const med = (o = {}): Row => ({ id: 'a', code: 'MED-a', name: 'ยา a', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 1000, floor: 50, bin: 'A1', used30: 0, usedPrev30: 0, packSize: 100, reqCategory: 'tab', ...o });
const note = (o: { box?: string; tail?: string; no?: string } = {}) => 'ใบเบิก ' + (o.no ?? '7099001') + ' · lot L1 exp ' + expLabel(EXP) + (o.box ? ' · ' + o.box : '') + ' · ใบคลัง 1' + (o.tail ?? '');
const receipt = (o = {}): Row => ({ id: 'r1', type: 'receive_from_central', name: 'ยา a', medId: 'a', qty: 1000, unit: 'เม็ด', by: 'ทดสอบ', ts: Date.now() - HOUR, from: 'คลังยาใหญ่', to: 'substock', note: note({ box: '10x100' }), ...o });
/** Everything the server holds; a commit goes in, and what the app listens to follows. */
const world = { meds: [] as Row[], lots: [] as Row[], floorLots: [] as Row[], txs: [] as Row[], advances: [] as Row[] };
type Name = keyof typeof world;
let seen = 0;
const publish = () => act(() => { for (const k of Object.keys(world) as Name[]) { seedCollection(k, world[k]); if (k !== 'advances' && hasListener(k)) fireCollection(k, k === 'lots' ? world.lots.filter((l) => (l.qty as number) > 0) : world[k]); for (const r of world[k]) { const { id, ...d } = r; seedDoc(k + '/' + id, d); } } });
const writes = () => getAllTransactionLogs().slice(seen).flatMap((l) => l.writes);
const land = () => {
  for (const w of writes()) { const [k, id] = w.path.split('/') as [Name, string], l = world[k]; if (!l) continue; const old = l.find((r) => r.id === id); if (old && w.kind === 'update') Object.assign(old, w.data); else if (old) Object.assign(old, w.data); else l.push({ id, ...w.data }); }
  seen = getAllTransactionLogs().length; publish();
};
async function boot(w: Partial<typeof world>, role = 'pharm') {
  Object.assign(world, { meds: [med()], lots: [{ id: 'l1', medId: 'a', lotNo: 'L1', exp: EXP, qty: 1000 }], floorLots: [], txs: [receipt()], advances: [] }, w); seen = 0;
  seedCollection('advances', world.advances);
  renderWithApp(<><Probe /><ConfirmDialog /><Toast /></>);
  await signInAs('u1', { role, name: 'ทดสอบ', username: 'test' } as never);
  await waitFor(() => expect(hasListener('txs')).toBe(true));
  publish(); seen = getAllTransactionLogs().length;
}
const facts = async (id = 'r1') => { let f: ReceiptFacts | null = null; await act(async () => { f = await app.loadReceipt(id); }); return f as unknown as ReceiptFacts; };
const edit = async (to: { qty: number; waiting?: boolean; keep?: boolean; lender?: string }, id = 'r1', f?: ReceiptFacts) => { const s = f ?? await facts(id); let r: unknown; await act(async () => { r = await app.editReceipt(s, { waiting: !!s.waiting, keep: false, ...to }); }); return r; };
const sum = (place: 'substock' | 'floor') => world.txs.reduce((n, t) => n + (t.type === 'receive_from_central' ? (t.to === place ? (t.qty as number) : 0) : t.type === 'count' && t.loc === place ? (t.qty as number) : 0), 0);
const lots = () => Object.fromEntries(world.lots.map((l) => [l.id, l.qty]));

beforeEach(() => { localStorage.clear(); });

describe('ยืมจาก รพ.อื่น', () => {
  const lender = 'รพ.สมมติ';
  it('a receipt turned into a loan: the balance stays, the new row names the hospital, the waiting entry too', async () => {
    await boot({}); expect(await edit({ qty: 1000, waiting: true, lender })).toBe('saved'); land();
    expect(lots()).toEqual({ l1: 1000 }); expect(sum('substock')).toBe(1000);
    const e = world.txs.find((t) => t.id === 'r1e')!; expect(e).toMatchObject({ qty: 1000, from: lender, reason: expect.stringContaining(' · ยืมจาก ' + lender), note: expect.stringMatching(/ · ยืมจาก รพ\.สมมติ · แก้จาก ผ่านตรวจรับแล้ว$/) });
    expect(e.ts as number).toBeLessThan(world.txs.find((t) => t.id === 'r1x')!.ts as number); // the card never dips
    expect(world.advances).toMatchObject([{ id: 'r1e', qty: 1000, open: true, lender }]);
  });
  it('and back again, or to another hospital: nothing of the old entry stays open', async () => {
    await boot({}); await edit({ qty: 1000, waiting: true, lender }); land();
    expect(await edit({ qty: 1000, waiting: true, lender: 'รพ.สอง' }, 'r1e')).toBe('saved'); land();
    expect(world.advances.filter((a) => a.open)).toMatchObject([{ id: 'r1ee', lender: 'รพ.สอง' }]);
    expect(await edit({ qty: 900, waiting: false }, 'r1ee')).toBe('saved'); land();
    expect(world.advances.filter((a) => a.open)).toEqual([]); expect(lots()).toEqual({ l1: 900 }); expect(sum('substock')).toBe(900);
    const last = world.txs.find((t) => t.id === 'r1eee')!; expect(last.from).toBe('คลังยาใหญ่'); expect(last.reason).not.toContain('ยืมจาก'); expect(last.note).not.toContain(' · ยืมจาก รพ.สอง · ยืม');
    expect((await facts('r1eee')).waiting).toBeNull();
  });
});

describe('แก้จำนวน', () => {
  it('a nought too many: the lot loses the difference, the old row is cancelled and the right one takes its place', async () => {
    await boot({}); expect(await edit({ qty: 100 })).toBe('saved'); land();
    expect(lots()).toEqual({ l1: 100 }); expect(sum('substock')).toBe(100); expect(subQty(app.state, 'a' as never)).toBe(100);
    const [x, e] = ['r1x', 'r1e'].map((id) => world.txs.find((t) => t.id === id)!);
    expect(x).toMatchObject({ type: 'count', qty: -1000, loc: 'substock', by: 'ทดสอบ', note: expect.stringMatching(/^#r1 · ยกเลิกรับเข้า \(แก้จำนวนเป็น 100\)/) });
    expect(e).toMatchObject({ type: 'receive_from_central', qty: 100, to: 'substock', medId: 'a', note: note({ box: '1x100' }) + ' · แก้จาก 1,000 เม็ด' });
    expect(Math.abs(receivedTs(e as never) - (world.txs[0]!.ts as number))).toBeLessThan(60000); expect(x!.ts as number).toBeLessThan(e!.ts as number);
    expect(screen.getByText(/แก้ไขแล้ว · ยา a 1,000 → 100 เม็ด/)).toBeInTheDocument(); expect(world.advances).toEqual([]);
  });
  it('too little: more goes into the same lot; into one that has run out; into a new one when there is none', async () => {
    await boot({}); await edit({ qty: 1300 }); land(); expect(lots()).toEqual({ l1: 1300 });
    await edit({ qty: 1500 }, 'r1e'); land(); expect(lots()).toEqual({ l1: 1500 }); expect(sum('substock')).toBe(1500); expect(world.txs.map((t) => t.id)).toEqual(['r1', 'r1x', 'r1e', 'r1ex', 'r1ee']); // put right twice
    expect(world.txs[4]!.note).toBe(note({ box: '15x100' }) + ' · แก้จาก 1,300 เม็ด'); expect(Math.abs(receivedTs(world.txs[4] as never) - (world.txs[0]!.ts as number))).toBeLessThan(60000);
  });
  it('the lot is used up, or gone altogether', async () => {
    await boot({ lots: [{ id: 'l1', medId: 'a', lotNo: 'L1', exp: EXP, qty: 0 }] }); await edit({ qty: 1200 }); expect(writes().filter((w) => w.path.startsWith('lots/'))).toEqual([{ kind: 'update', path: 'lots/l1', data: { qty: 200 } }]);
  });
  it('no lot left to go into', async () => {
    await boot({ lots: [] }); await edit({ qty: 1200 }); expect(writes().filter((w) => w.path.startsWith('lots/')).map((w) => w.data)).toEqual([expect.objectContaining({ medId: 'a', lotNo: 'L1', qty: 200 })]);
  });
  it('part of it is on the shelf already: allowed down to what has gone, with the new row first so that the card never dips below zero', async () => {
    await boot({ lots: [{ id: 'l1', medId: 'a', lotNo: 'L1', exp: EXP, qty: 700 }] });
    expect(await edit({ qty: 299 })).toBe('changed'); expect(writes()).toEqual([]);
    expect(await edit({ qty: 300 })).toBe('saved'); land(); expect(lots()).toEqual({ l1: 0 });
    const [x, e] = ['r1x', 'r1e'].map((id) => world.txs.find((t) => t.id === id)!); expect(e!.ts as number).toBeLessThan(x!.ts as number);
  });
  it('counted since the goods came: the count put the balance right, so only the record changes — and a later cancel leaves it alone too', async () => {
    const user = userEvent.setup();
    await boot({ lots: [{ id: 'l1', medId: 'a', lotNo: 'L1', exp: EXP, qty: 100 }], txs: [receipt(), { id: 'c1', type: 'count', name: 'ยา a', medId: 'a', qty: -900, unit: 'เม็ด', by: 'x', ts: Date.now() - HOUR / 2, loc: 'substock', reason: 'นับสต็อก' }] });
    expect(await edit({ qty: 100 })).toBe('saved'); land();
    expect(lots()).toEqual({ l1: 100 }); expect(sum('substock')).toBe(100);
    expect(world.txs.find((t) => t.id === 'r1x')).toMatchObject({ qty: 0, reportedQty: -1000 }); expect(world.txs.find((t) => t.id === 'r1e')).toMatchObject({ qty: 0, reportedQty: 100, reason: expect.stringContaining('นับรวมไว้แล้ว') });
    act(() => { void app.reverseMove(app.state.txs.find((t) => t.id === 'r1e')!); }); await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(writes().some((w) => w.path === 'txs/r1ex')).toBe(true)); expect(writes().some((w) => w.path.startsWith('lots/'))).toBe(false);
  });
  it('goods that go straight to the shelf', async () => {
    await boot({ meds: [med({ noSubstock: true, floor: 1050 })], lots: [], floorLots: [{ id: 'f1', medId: 'a', lotNo: 'L1', exp: EXP, qty: 1000 }], txs: [receipt({ to: 'floor', note: note({ box: '10x100', tail: ' — ไม่มี substock ขึ้นหน้างานทันที' }) })] });
    // the first write is the correction; the look at the lots that follows it reads this double's old numbers, where the server would show it there is nothing left to do
    expect(await edit({ qty: 100 })).toBe('saved'); expect(writes().find((w) => w.path === 'floorLots/f1')!.data).toMatchObject({ qty: 100 }); land();
    expect(world.meds[0]!.floor).toBe(150); expect(sum('floor')).toBe(100); expect(world.txs.find((t) => t.id === 'r1e')).toMatchObject({ to: 'floor', note: note({ box: '1x100' }) + ' · แก้จาก 1,000 เม็ด — ไม่มี substock ขึ้นหน้างานทันที' });
  });
  it('the shelf was put right by hand since: the person says so, and it is not taken off twice', async () => {
    await boot({ meds: [med({ noSubstock: true, floor: 150 })], lots: [], txs: [receipt({ to: 'floor' }), { id: 'j', type: 'adjust', name: 'ยา a', medId: 'a', qty: -900, unit: 'เม็ด', by: 'x', ts: Date.now() - 60000, loc: 'floor', reason: 'พิมพ์ผิด' }] });
    expect((await facts()).adjusted).toHaveLength(1); expect(await edit({ qty: 100, keep: true })).toBe('saved'); expect(writes().some((w) => w.path === 'meds/a')).toBe(false);
  });
  it('the owed list changes by the difference, for the requisition the goods came after, never below nothing', async () => {
    const calls = () => vi.mocked(updateDoc).mock.calls.filter(([r]) => (r as { path?: string }).path === 'whRequestRounds/tab').map(([, d]) => d);
    const round = (o = {}) => seedDoc('whRequestRounds/tab', { printedAt: Date.now() - 5 * 86400000, printedBy: 'x', firstReceivedAt: 1, lines: { a: { qty: 1500, curBalanceAtPrint: 0, receivedQty: 1000, ...o } } });
    await boot({}); round(); vi.mocked(updateDoc).mockClear(); await edit({ qty: 100 }); land(); await waitFor(() => expect(calls()).toEqual([{ 'lines.a.receivedQty': -900 }]));
    round({ receivedQty: 100 }); vi.mocked(updateDoc).mockClear(); await edit({ qty: 400 }, 'r1e'); land(); await waitFor(() => expect(calls()).toEqual([{ 'lines.a.receivedQty': 300 }]));
    // a new requisition was printed after the goods had come: they were never counted toward it
    seedDoc('whRequestRounds/tab', { printedAt: Date.now() - HOUR / 2, lines: { a: { qty: 1500, receivedQty: 0 } } }); vi.mocked(updateDoc).mockClear(); await edit({ qty: 500 }, 'r1ee'); await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); expect(calls()).toEqual([]);
    // printed before, but its count of what came began with a later delivery
    land(); seedDoc('whRequestRounds/tab', { printedAt: Date.now() - 5 * 86400000, firstReceivedAt: Date.now(), lines: { a: { qty: 1500, receivedQty: 600 } } }); vi.mocked(updateDoc).mockClear(); await edit({ qty: 200 }, 'r1eee'); await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); expect(calls()).toEqual([]);
  });
  it('the price paid stays, under the row that stands', async () => {
    await boot({}); seedDoc('medPrices/a', { name: 'ยา a', unit: 'เม็ด', points: [{ t: 'r1', d: '2026-12-28', p: 90, k: 100, q: 1000 }, { t: 'old', d: '2026-11-01', p: 80, k: 100, q: 5 }] }); vi.mocked(updateDoc).mockClear();
    await edit({ qty: 100 }); await waitFor(() => { const c = vi.mocked(updateDoc).mock.calls.find(([r]) => (r as { path?: string }).path === 'medPrices/a'); expect(JSON.stringify(c?.[1])).toContain('"t":"r1e"'); expect(JSON.stringify(c?.[1])).toContain('"q":100}'); });
  });
});

describe('สลับสถานะตรวจรับ', () => {
  const old = Date.now() - 6 * 86400000;
  it('accepted by mistake: waits for its slip from the day it came, a week later too, and no stock row is written', async () => {
    await boot({ txs: [receipt({ ts: old })], lots: [] }); expect(await edit({ qty: 1000, waiting: true })).toBe('saved');
    expect(writes()).toEqual([{ kind: 'set', path: 'advances/r1', data: { medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: 1000, settled: 0, open: true, slip: '7099001', lotNo: 'L1', txId: 'r1', ts: old, by: 'ทดสอบ' } }]);
    expect(screen.getByText(/แก้ไขแล้ว · ยา a · รอตรวจรับ · ยอดไม่เปลี่ยน/)).toBeInTheDocument(); land();
    // and back again, and once more: a receipt can only use its own name once
    expect(await edit({ qty: 1000, waiting: false })).toBe('saved'); expect(writes()).toEqual([{ kind: 'update', path: 'advances/r1', data: expect.objectContaining({ open: false, closedBy: 'ทดสอบ' }) }]); land();
    expect(await edit({ qty: 1000, waiting: true })).toBe('saved'); expect(writes().map((w) => w.path)).toEqual(['advances/r1a1']);
  });
  it('quantity and status together: the old entry is closed, a new one waits for the right amount since the same day', async () => {
    const adv = { id: 'r1', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: 1000, settled: 0, open: true, slip: 'OOC-1', lotNo: 'รอใบ OOC-1', txId: 'r1', ts: old, by: 'ทดสอบ' };
    await boot({ advances: [adv], txs: [receipt({ ts: old, note: note({ box: '10x100', tail: ' · รับล่วงหน้า รอใบจริง' }) })] });
    expect(await edit({ qty: 100 })).toBe('saved'); land();
    expect(world.advances).toEqual([expect.objectContaining({ id: 'r1', open: false }), expect.objectContaining({ id: 'r1e', open: true, qty: 100, slip: 'OOC-1', lotNo: 'รอใบ OOC-1', ts: old, txId: 'r1e' })]); expect(world.txs.find((t) => t.id === 'r1e')!.note).toContain('รับล่วงหน้า รอใบจริง');
    seedCollection('advances', world.advances.filter((a) => a.txId === 'r1e'));
    expect(await edit({ qty: 200, waiting: false }, 'r1e')).toBe('saved'); land(); expect(world.advances.filter((a) => a.open)).toEqual([]); expect(world.txs.find((t) => t.id === 'r1ee')!.note).not.toContain('รับล่วงหน้า'); expect(lots()).toEqual({ l1: 200 });
  });
  it('set against a real slip already: refused, nothing written', async () => {
    await boot({ advances: [{ id: 'r1', medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: 1000, settled: 200, open: true, slip: 'OOC-1', lotNo: '', txId: 'r1', ts: old, by: 'x' }] });
    expect(await edit({ qty: 100 })).toBe('changed'); expect(await edit({ qty: 1000, waiting: false })).toBe('changed'); expect(writes()).toEqual([]);
  });
  it('cancelling a receipt that was switched to waiting also ends the waiting, one line or the whole slip', async () => {
    const user = userEvent.setup(), adv = (id: string) => ({ id, medId: 'a', name: 'ยา a', unit: 'เม็ด', qty: 1000, settled: 0, open: true, slip: '7099001', lotNo: 'L1', txId: 'r1', ts: Date.now() - HOUR, by: 'ทดสอบ' });
    await boot({ advances: [{ ...adv('r1'), open: false }, adv('r1a1')] });
    act(() => { void app.reverseMove(app.state.txs[0]!); }); await user.click(await screen.findByRole('button', { name: 'ยืนยัน' })); await waitFor(() => expect(writes().filter((w) => w.path.startsWith('advances/'))).toEqual([{ kind: 'update', path: 'advances/r1a1', data: expect.objectContaining({ open: false }) }]));
    seen = getAllTransactionLogs().length; act(() => { void app.reverseReceipt(app.state.txs, ''); }); await user.click(await screen.findByRole('button', { name: 'ยืนยัน' })); await waitFor(() => expect(writes().filter((w) => w.path.startsWith('advances/')).map((w) => w.path)).toEqual(['advances/r1a1']));
  });
});

describe('any order of corrections, refills, counts and status changes', () => {
  // What really lies there is known here and nowhere in the app: once the right quantity is in, the balance must be exactly that, however it got there.
  it('the balance ends up at what really lies there, the ledger agrees at every step, and at most one entry waits', async () => {
    let r = 20261228; const rnd = (n: number) => { r = (r * 1103515245 + 12345) & 0x7fffffff; return (r >>> 12) % n; };
    await boot({});
    for (let run = 0; run < 25; run++) {
      const real = 1 + rnd(1500), wrong = 1 + rnd(1500), t0 = Date.now() - 2 * HOUR; let there = real, k = 0, id = 'q' + run, steps = '';
      Object.assign(world, { lots: [{ id: 'l1', medId: 'a', lotNo: 'L1', exp: EXP, qty: wrong }], txs: [receipt({ id, qty: wrong, ts: t0 })], advances: [] }); publish();
      const bal = () => world.lots.reduce((n, l) => n + (l.qty as number), 0), book = (o: object) => { world.txs.push({ id: 's' + run + 'n' + k++, name: 'ยา a', medId: 'a', unit: 'เม็ด', by: 'x', ts: Date.now(), ...o } as Row); };
      const count = () => { book({ type: 'count', loc: 'substock', reason: 'นับสต็อก', qty: there - bal() }); Object.assign(world.lots[0]!, { qty: there }); publish(); };
      const put = async (qty: number, waiting: boolean) => { const f = await facts(id), before = f.tx, r1 = await edit({ qty, waiting }, id, f); if (r1 === 'saved') { land(); if (world.txs.some((t) => t.id === before.id + 'e')) id = before.id + 'e'; } return r1; };
      for (let s = 0; s < 6; s++) {
        const op = rnd(4), n = rnd(Math.min(there, bal()) + 1);
        if (op === 0 && n > 0) { steps += 'use ' + n + ' '; there -= n; Object.assign(world.lots[0]!, { qty: bal() - n }); book({ type: 'transfer_to_floor', qty: n }); publish(); }
        else if (op === 1) { steps += 'count '; count(); }
        else { const q = 1 + rnd(1500), w = rnd(2) === 1; steps += 'edit ' + q + (w ? 'w ' : ' '); await put(q, w); }
        await act(async () => { await new Promise((ok) => setTimeout(ok, 2)); });
        expect(sum('substock') - world.txs.reduce((x, t) => x + (t.type === 'transfer_to_floor' ? (t.qty as number) : 0), 0), steps).toBe(bal()); expect(bal(), steps).toBeGreaterThanOrEqual(0); expect(world.advances.filter((a) => a.open).length, steps).toBeLessThanOrEqual(1);
        seedCollection('advances', world.advances.filter((a) => a.txId === id));
      }
      if ((await put(real, false)) !== 'saved' && world.txs.find((t) => t.id === id)!.qty !== real && (world.txs.find((t) => t.id === id)!.reportedQty ?? 0) !== real) { count(); await act(async () => { await new Promise((ok) => setTimeout(ok, 2)); }); expect(await put(real, false), steps).toBe('saved'); }
      expect(bal(), 'run ' + run + ': ' + steps).toBe(there);
    }
  }, 30000);
});

describe('ปลอดภัยเมื่อเน็ตหลุด สองเครื่อง หรือกดผิดคน', () => {
  it('the answer is lost: found again, booked once', async () => {
    await boot({}); keepTransactionWrites(); loseNextTransactionAnswer(); expect(await edit({ qty: 100 })).toBe('saved');
    expect(writes().filter((w) => w.path === 'lots/l1')).toEqual([{ kind: 'update', path: 'lots/l1', data: { qty: 100 } }]); expect(writes().filter((w) => w.path === 'txs/r1e')).toHaveLength(1);
    world.txs = [receipt({ id: 'r2' })]; world.advances = []; publish(); loseNextTransactionAnswer(); expect(await edit({ qty: 1000, waiting: true }, 'r2')).toBe('saved'); expect(writes().filter((w) => w.path === 'advances/r2')).toHaveLength(1);
  });
  it('another device was faster: said, nothing written', async () => {
    await boot({}); const f = await facts(); seedDoc('txs/r1x', { type: 'count', by: 'x', ts: 5, qty: -1000 }); expect(await edit({ qty: 100 }, 'r1', f)).toBe('changed'); expect(writes()).toEqual([]); expect(screen.getByText(/แก้ไขจากเครื่องอื่นแล้ว/)).toBeInTheDocument();
  });
  it('somebody counts while the sheet is open: shown again before anything is saved', async () => {
    await boot({}); const f = await facts(); world.txs.push({ id: 'c9', type: 'count', name: 'ยา a', medId: 'a', qty: -900, unit: 'เม็ด', by: 'x', ts: Date.now(), loc: 'substock', reason: 'นับสต็อก' }); publish();
    expect(await edit({ qty: 100 }, 'r1', f)).toBe('changed'); expect(writes()).toEqual([]);
  });
  it('a refill between the last look and the commit: refused, not taken below zero', async () => {
    await boot({}); const f = await facts(); seedDoc('lots/l1', { medId: 'a', lotNo: 'L1', exp: EXP, qty: 500 }); expect(await edit({ qty: 100 }, 'r1', f)).toBe('changed'); expect(writes()).toEqual([]);
  });
  it('refused by the database: everything stays, and it can be sent again', async () => {
    await boot({}); failNextTransactionCommitWritingPathPrefix('txs/', 2); expect(await edit({ qty: 100 })).toBeUndefined(); expect(await edit({ qty: 100 })).toBe('saved');
  });
  it('own lines only, or an admin; not after 35 days; not without a readable lot', async () => {
    await boot({ txs: [receipt({ by: 'คนอื่น' }), receipt({ id: 'r2', ts: Date.now() - 36 * 86400000 }), receipt({ id: 'r3', note: 'เก่า' })] });
    for (const id of ['r1', 'r2', 'r3']) expect(await edit({ qty: 100 }, id)).toBeUndefined(); expect(writes()).toEqual([]);
  });
  it('an admin puts another person\'s line right, under their own name', async () => {
    await boot({ txs: [receipt({ by: 'คนอื่น' })] }, 'admin'); expect(await edit({ qty: 100 })).toBe('saved'); expect(writes().filter((w) => w.path.startsWith('txs/')).map((w) => w.data.by)).toEqual(['ทดสอบ', 'ทดสอบ']);
  });
  it('an unlikely amount is asked about first', async () => {
    const user = userEvent.setup(); await boot({}); const f = await facts(); let r: unknown = 'open'; act(() => { void app.editReceipt(f, { qty: 100000, waiting: false, keep: false }).then((x) => { r = x; }); });
    expect(await screen.findByText(/มากผิดปกติ/)).toBeInTheDocument(); await user.click(screen.getByRole('button', { name: /ยกเลิก|กลับ/ })); await waitFor(() => expect(r).toBeUndefined()); expect(writes()).toEqual([]);
  });
});

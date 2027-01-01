// Verifies firestore.rules against the real Firestore emulator (not a mock).
// Run:  npm run test:rules   (needs Java; downloads the emulator on first run)
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection, deleteField, increment, query, limit, runTransaction, writeBatch } from 'firebase/firestore';

let env;
before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-opd-rules',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host, port: +port },
  });
});
after(async () => { await env?.cleanup(); });

const MED = { code: 'MED-1', name: 'Paracetamol', unit: 'เม็ด', dosageForm: 'tab', price: 1, had: false, active: true, parSub: 10, parFloor: 5, floor: 5, floorMin: 1, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0, lastCountTs: 1, ward: 'opd', noSubstock: false };
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/admin1'), { name: 'Admin', role: 'admin', active: true });
    await setDoc(doc(db, 'users/pharm1'), { name: 'Pharm', role: 'pharm', active: true });
    await setDoc(doc(db, 'users/pharm2'), { name: 'Pharm2', role: 'pharm', active: true });
    await setDoc(doc(db, 'users/tech1'), { name: 'Tech', role: 'tech', active: true });
    await setDoc(doc(db, 'users/pending1'), { name: 'Pending', role: 'tech', active: false });
    await setDoc(doc(db, 'meds/m1'), { ...MED, lastSubCountTs: 1 });
    await setDoc(doc(db, 'lots/l1'), { code: 'MED-1', medId: 'm1', lotNo: 'A', qty: 10, exp: 5, loc: 'sub' });
    await setDoc(doc(db, 'txs/t1'), { type: 'adjust', name: 'x', medId: 'm1', qty: 1, by: 'Tech', ts: 1 });
    await setDoc(doc(db, 'returns/r1'), { medId: 'm1', medName: 'x', medCode: 'c', unit: 'u', category: 'c', hn: '1', qty: 1, unitPrice: 1, value: 1, reason: 'r', note: '', date: '2026-11-20', ts: 1, by: 'Tech' });
  });
});
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

test('unauthenticated and pending (inactive) users cannot read stock data', async () => {
  await assertFails(getDoc(doc(anon(), 'meds/m1')));
  await assertFails(getDoc(doc(as('pending1'), 'meds/m1')));
  await assertFails(getDoc(doc(as('pending1'), 'txs/t1')));
  await assertSucceeds(getDoc(doc(as('tech1'), 'meds/m1')));
});

test('self-registration can only create an inactive tech profile', async () => {
  await assertSucceeds(setDoc(doc(as('newbie'), 'users/newbie'), { name: 'N', role: 'tech', active: false }));
  await assertFails(setDoc(doc(as('newbie2'), 'users/newbie2'), { name: 'N', role: 'admin', active: false }));
  await assertFails(setDoc(doc(as('newbie3'), 'users/newbie3'), { name: 'N', role: 'tech', active: true }));
});

test('a tech cannot self-promote or approve others; an admin can, with a valid role', async () => {
  await assertFails(updateDoc(doc(as('tech1'), 'users/tech1'), { role: 'admin' }));
  await assertFails(updateDoc(doc(as('tech1'), 'users/pending1'), { active: true }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'users/pending1'), { active: true }));
  await assertFails(updateDoc(doc(as('admin1'), 'users/tech1'), { role: 'superuser' }));
});

test('meds: a tech may change floor/lastCountTs only; never par, name, or Infinity', async () => {
  await assertSucceeds(updateDoc(doc(as('tech1'), 'meds/m1'), { floor: 7, lastCountTs: 99 }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { parFloor: 99 }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { name: 'hacked' }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { floor: Infinity }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { floor: -1 }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { floor: NaN }));
});

test('meds: subMin (substock Min) — admin may set a non-negative number; tech and bad values are refused', async () => {
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { subMin: 4 }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { subMin: 0 }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { subMin: -1 }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { subMin: 'x' }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { subMin: 4 }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { subMin: deleteField() })); // blank Min = back to the 50% default
});

test('meds: a tech cannot wipe lastCountTs (bulk-reset payload) but an admin can', async () => {
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { floor: 0, lastCountTs: deleteField(), lastSubCountTs: deleteField() }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { floor: 0, lastCountTs: deleteField(), lastSubCountTs: deleteField() }));
});

test('meds: only an admin can create/delete; med code is immutable even for admin', async () => {
  await assertFails(setDoc(doc(as('pharm1'), 'meds/m2'), MED));
  await assertSucceeds(setDoc(doc(as('admin1'), 'meds/m2'), MED));
  await assertFails(setDoc(doc(as('admin1'), 'meds/m3'), { ...MED, extra: 1 }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { code: 'MED-9' }));
  await assertFails(deleteDoc(doc(as('pharm1'), 'meds/m1')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'meds/m1')));
});

test('lots: qty updates ok, but lotNo/exp are immutable and qty cannot go negative', async () => {
  await assertSucceeds(updateDoc(doc(as('tech1'), 'lots/l1'), { qty: 4 }));
  await assertFails(updateDoc(doc(as('tech1'), 'lots/l1'), { qty: -1 }));
  await assertFails(updateDoc(doc(as('tech1'), 'lots/l1'), { lotNo: 'B' }));
  await assertFails(updateDoc(doc(as('tech1'), 'lots/l1'), { exp: 6 }));
  await assertFails(deleteDoc(doc(as('tech1'), 'lots/l1')));
});

test('lots: "ใส่วันหมดอายุ" — units move into a lot with the real date in one transaction (the old lot keeps its own date)', async () => {
  const db = as('tech1');
  await assertSucceeds(runTransaction(db, async (trx) => {
    const from = await trx.get(doc(db, 'lots/l1'));
    trx.update(doc(db, 'lots/l1'), { qty: from.data().qty - 6 });
    trx.set(doc(db, 'lots/dated'), { code: 'MED-1', medId: 'm1', exp: 1900000000000, qty: 6, loc: 'sub' }); // no lot number: allowed
  }));
});

test('txs: append-only. Create must be by the signed-in name; no update; only admin deletes', async () => {
  const ok = { type: 'adjust', name: 'x', medId: 'm1', qty: 1, by: 'Tech', ts: 2 };
  await assertSucceeds(addDoc(collection(as('tech1'), 'txs'), ok));
  await assertFails(addDoc(collection(as('tech1'), 'txs'), { ...ok, by: 'Someone Else' }));
  await assertFails(addDoc(collection(as('tech1'), 'txs'), { ...ok, surprise: 1 }));
  await assertFails(updateDoc(doc(as('tech1'), 'txs/t1'), { qty: 999 }));
  await assertFails(updateDoc(doc(as('admin1'), 'txs/t1'), { qty: 999 }));
  await assertFails(deleteDoc(doc(as('tech1'), 'txs/t1')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'txs/t1')));
});

test('returns: append-only, non-negative qty/value, by = own name', async () => {
  const ok = { medId: 'm1', medName: 'x', medCode: 'c', unit: 'u', category: 'c', hn: '1', qty: 1, unitPrice: 1, value: 1, reason: 'r', note: '', date: '2026-11-20', ts: 2, by: 'Tech' };
  await assertSucceeds(addDoc(collection(as('tech1'), 'returns'), ok));
  await assertFails(addDoc(collection(as('tech1'), 'returns'), { ...ok, qty: -1 }));
  await assertFails(addDoc(collection(as('tech1'), 'returns'), { ...ok, by: 'Other' }));
  await assertFails(updateDoc(doc(as('tech1'), 'returns/r1'), { qty: 5 }));
  await assertFails(deleteDoc(doc(as('admin1'), 'returns/r1')));
});

test('auditLog is append-only and attributed to the writer', async () => {
  await assertSucceeds(addDoc(collection(as('tech1'), 'auditLog'), { type: 't', by: 'Tech', ts: 1, note: 'n' }));
  await assertFails(addDoc(collection(as('tech1'), 'auditLog'), { type: 't', by: 'Admin', ts: 1, note: 'n' }));
});

test('meta/whPairs: anybody who receives may keep a pair, and only pairs', async () => {
  const ref = (u) => doc(as(u), 'meta/whPairs');
  await assertSucceeds(setDoc(ref('tech1'), { pairs: { 9100001: 'm1' } }, { merge: true }));
  await assertSucceeds(setDoc(ref('pharm1'), { pairs: { 9100002: 'm2' } }, { merge: true }));
  await assertSucceeds(setDoc(ref('tech1'), { pairs: { 9100001: deleteField() } }, { merge: true }));
  await assertFails(setDoc(ref('tech1'), { pairs: {}, usageStatsRecomputedAt: 1 }));
  await assertFails(setDoc(ref('tech1'), { pairs: 'x' }));
  await assertFails(deleteDoc(ref('tech1')));
  await assertFails(setDoc(doc(as('tech1'), 'meta/other'), { pairs: {} }));
});

test('meta/refillSheets: anybody who prints may leave the last sheets, at most four, and nothing else', async () => {
  const ref = (u) => doc(as(u), 'meta/refillSheets'), sheet = { at: 1, by: 'Tech', lines: [{ id: 'm1', q: 100, h: 1, f: 2, mn: 3, mx: 4, g: 'oral' }], none: [], direct: [], held: [] };
  await assertSucceeds(setDoc(ref('tech1'), { sheets: [sheet] }));
  await assertSucceeds(setDoc(ref('pharm1'), { sheets: [sheet, sheet, sheet, sheet] }));
  await assertFails(setDoc(ref('tech1'), { sheets: [sheet, sheet, sheet, sheet, sheet] }));
  await assertFails(setDoc(ref('tech1'), { sheets: [sheet], other: 1 }));
  await assertFails(setDoc(ref('tech1'), { sheets: 'x' }));
  await assertFails(deleteDoc(ref('tech1')));
});

test('meds.shelfCap: whoever refills the shelf says what it holds; a number only, and only an admin takes it away', async () => {
  const set = (u, d) => updateDoc(doc(as(u), 'meds/m1'), d);
  await assertSucceeds(set('tech1', { floor: 120, shelfCap: 120 }));
  await assertFails(set('tech1', { shelfCap: -1 })); await assertFails(set('tech1', { shelfCap: 'x' })); await assertFails(set('tech1', { shelfCap: deleteField() }));
  await assertFails(set('tech1', { shelfCap: 5, parFloor: 777 }));
  await assertSucceeds(set('admin1', { shelfCap: 90 })); await assertSucceeds(set('admin1', { shelfCap: deleteField() }));
});

test('meta: admin writes; pharm may only stamp usageStatsRecomputedAt; tech nothing', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'meta/stats'), { usageStatsRecomputedAt: 1, other: 1 }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meta/stats'), { other: 2 }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meta/stats'), { usageStatsRecomputedAt: 5 }));
  await assertFails(updateDoc(doc(as('pharm1'), 'meta/stats'), { other: 3 }));
  await assertFails(updateDoc(doc(as('tech1'), 'meta/stats'), { usageStatsRecomputedAt: 6 }));
});

test('pendingReceives: requester cannot approve their own; another pharm can; qty frozen', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'pendingReceives/p1'), { recvNo: 'R1', medId: 'm1', name: 'x', unit: 'u', qty: 10, requestedBy: 'Pharm', requestedByUid: 'pharm1', status: 'pending', ts: 1 }));
  await assertFails(updateDoc(doc(as('pharm1'), 'pendingReceives/p1'), { status: 'approved', resolvedBy: 'Pharm', resolvedTs: 2 }));
  await assertFails(updateDoc(doc(as('pharm2'), 'pendingReceives/p1'), { qty: 99, status: 'approved' }));
  await assertSucceeds(updateDoc(doc(as('pharm2'), 'pendingReceives/p1'), { status: 'approved', resolvedBy: 'Pharm2', resolvedTs: 2 }));
});

test('username claims: single get allowed, listing blocked, no overwrite', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'usernames/bob'), { uid: 'x' }));
  await assertSucceeds(getDoc(doc(anon(), 'usernames/bob')));
  await assertFails(setDoc(doc(as('tech1'), 'usernames/bob'), { uid: 'tech1' }));
});

test('dailyMetrics are read-only for every client, even admin', async () => {
  await assertFails(setDoc(doc(as('admin1'), 'dailyMetrics/2026-11-20'), { a: 1 }));
});

// ---- Round 2: collections / paths that had no coverage (role matrix) ----

test('users: an active user can read only their own profile; listing and cross-reads are admin-only', async () => {
  await assertSucceeds(getDoc(doc(as('tech1'), 'users/tech1')));
  await assertFails(getDoc(doc(as('tech1'), 'users/admin1')));
  await assertFails(getDocs(query(collection(as('tech1'), 'users'), limit(5))));
  await assertSucceeds(getDocs(query(collection(as('admin1'), 'users'), limit(5))));
  await assertSucceeds(getDoc(doc(as('admin1'), 'users/tech1')));
});

test('users: a profile can never be deleted; a user may only stamp their own lastLogin', async () => {
  await assertFails(deleteDoc(doc(as('admin1'), 'users/tech1')));
  await assertFails(deleteDoc(doc(as('tech1'), 'users/tech1')));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'users/tech1'), { lastLogin: 5 }));
  await assertFails(updateDoc(doc(as('tech1'), 'users/tech1'), { lastLogin: 5, name: 'Someone Else' }));
  await assertFails(updateDoc(doc(as('tech1'), 'users/pharm1'), { lastLogin: 5 })); // not their own doc
});

test('users: pharm and tech cannot change anyone\'s role or active flag', async () => {
  await assertFails(updateDoc(doc(as('pharm1'), 'users/tech1'), { role: 'pharm' }));
  await assertFails(updateDoc(doc(as('pharm1'), 'users/pending1'), { active: true }));
  await assertFails(updateDoc(doc(as('pharm1'), 'users/pharm1'), { role: 'admin' }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'users/tech1'), { role: 'pharm' }));
});

test('users: an inactive (pending) account cannot activate itself or change its role', async () => {
  await assertFails(updateDoc(doc(as('pending1'), 'users/pending1'), { active: true }));
  await assertFails(updateDoc(doc(as('pending1'), 'users/pending1'), { role: 'admin' }));
});

test('lots: create needs the exact field set; only an admin deletes', async () => {
  const lot = { code: 'MED-1', medId: 'm1', lotNo: 'B', qty: 4, exp: 9, loc: 'sub' };
  await assertSucceeds(setDoc(doc(as('tech1'), 'lots/l2'), lot));
  await assertFails(setDoc(doc(as('tech1'), 'lots/l3'), { ...lot, extra: 1 }));
  await assertFails(setDoc(doc(as('tech1'), 'lots/l4'), { ...lot, qty: -1 }));
  await assertFails(setDoc(doc(as('tech1'), 'lots/l5'), { ...lot, qty: Infinity }));
  await assertFails(setDoc(doc(anon(), 'lots/l6'), lot));
  await assertFails(deleteDoc(doc(as('tech1'), 'lots/l1')));
  await assertFails(deleteDoc(doc(as('pharm1'), 'lots/l1')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'lots/l1')));
});

test('floorLots: same shape rules as lots (qty only, immutable lotNo/exp), admin-only delete', async () => {
  const fl = { medId: 'm1', lotNo: 'A', qty: 3, exp: 5 };
  await assertSucceeds(setDoc(doc(as('tech1'), 'floorLots/f1'), fl));
  await assertFails(setDoc(doc(as('tech1'), 'floorLots/f2'), { ...fl, extra: true }));
  await assertFails(setDoc(doc(as('tech1'), 'floorLots/f3'), { ...fl, qty: -5 }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'floorLots/f1'), { qty: 1 }));
  await assertFails(updateDoc(doc(as('tech1'), 'floorLots/f1'), { lotNo: 'ZZ' }));
  await assertFails(updateDoc(doc(as('tech1'), 'floorLots/f1'), { exp: 99 }));
  await assertFails(deleteDoc(doc(as('tech1'), 'floorLots/f1')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'floorLots/f1')));
  await assertFails(getDoc(doc(anon(), 'floorLots/f1')));
});

test('pendingReceives: a tech can only file a request as themself, status pending, and cannot resolve any request', async () => {
  const base = { recvNo: 'R9', medId: 'm1', name: 'x', unit: 'u', qty: 5, requestedBy: 'Tech', requestedByUid: 'tech1', status: 'pending', ts: 1 };
  await assertSucceeds(setDoc(doc(as('tech1'), 'pendingReceives/a'), base));
  await assertFails(setDoc(doc(as('tech1'), 'pendingReceives/b'), { ...base, requestedBy: 'Pharm' }));       // as someone else
  await assertFails(setDoc(doc(as('tech1'), 'pendingReceives/c'), { ...base, requestedByUid: 'pharm1' }));    // on someone else's behalf
  await assertFails(setDoc(doc(as('tech1'), 'pendingReceives/d'), { ...base, status: 'approved' }));         // pre-approved
  await assertFails(setDoc(doc(as('tech1'), 'pendingReceives/e'), { ...base, qty: -1 }));
  await assertFails(updateDoc(doc(as('tech1'), 'pendingReceives/a'), { status: 'approved', resolvedBy: 'Tech', resolvedTs: 2 })); // tech never resolves
  await assertFails(updateDoc(doc(as('pharm1'), 'pendingReceives/a'), { status: 'approved', resolvedBy: 'Pharm', resolvedTs: 2, qty: 6 })); // qty frozen
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'pendingReceives/a'), { status: 'rejected', resolvedBy: 'Pharm', resolvedTs: 2, rejectReason: 'x' }));
  await assertFails(updateDoc(doc(as('pharm2'), 'pendingReceives/a'), { status: 'approved', resolvedBy: 'Pharm2', resolvedTs: 3 })); // already resolved
  await assertFails(deleteDoc(doc(as('admin1'), 'pendingReceives/a')));
});

test('passwordResets: only an admin reads or deletes; nobody writes from a client', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'passwordResets/tech1'), { tempPassword: 'x', createdAt: 1 }));
  await assertFails(getDoc(doc(as('tech1'), 'passwordResets/tech1')));
  await assertFails(getDoc(doc(as('pharm1'), 'passwordResets/tech1')));
  await assertSucceeds(getDoc(doc(as('admin1'), 'passwordResets/tech1')));
  await assertFails(setDoc(doc(as('admin1'), 'passwordResets/tech1'), { tempPassword: 'y', createdAt: 2 }));
  await assertFails(deleteDoc(doc(as('pharm1'), 'passwordResets/tech1')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'passwordResets/tech1')));
});

test('whRequestRounds: the receive commit may increment lines.<med>.receivedQty with a dotted-path update (what noteReceiptsAgainstRounds sends)', async () => {
  const round = { printedAt: 1, printedBy: 'x', lines: { m1: { qty: 100, curBalanceAtPrint: 5 } } };
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), round));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'whRequestRounds/tab'), { 'lines.m1.receivedQty': increment(30) }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'whRequestRounds/tab'), { 'lines.m1.receivedQty': increment(20) }));
  const snap = await getDoc(doc(as('tech1'), 'whRequestRounds/tab'));
  if (snap.data().lines.m1.receivedQty !== 50) throw new Error('receivedQty should accumulate to 50, got ' + snap.data().lines.m1.receivedQty);
  await assertFails(updateDoc(doc(as('pending1'), 'whRequestRounds/tab'), { 'lines.m1.receivedQty': increment(1) })); // inactive user
  await assertFails(updateDoc(doc(as('tech1'), 'whRequestRounds/tab'), { somethingElse: 1 })); // shape still enforced
});

test('whRequestRounds: firstReceivedAt (number) and leadHistory (list ≤ 24) are allowed; wrong types or oversize are refused', async () => {
  const round = { printedAt: 1, printedBy: 'x', lines: { m1: { qty: 1, curBalanceAtPrint: 0 } } };
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { ...round, leadHistory: [6.5, 7, 8] }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'whRequestRounds/tab'), { firstReceivedAt: 123, 'lines.m1.receivedQty': increment(1) }));
  await assertFails(updateDoc(doc(as('tech1'), 'whRequestRounds/tab'), { firstReceivedAt: 'yesterday' }));
  await assertFails(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { ...round, leadHistory: 'x' }));
  await assertFails(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { ...round, leadHistory: Array.from({ length: 25 }, () => 7) }));
  await assertFails(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { ...round, secret: 1 }));
});

test('whRequestRounds: any active user may overwrite a round; shape enforced; only admin deletes', async () => {
  const round = { printedAt: 1, printedBy: 'Tech', lines: { m1: 3 } };
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), round));
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { ...round, printedAt: 2 }));
  await assertFails(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { ...round, extra: 1 }));
  await assertFails(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { ...round, lines: 'x' }));
  await assertFails(setDoc(doc(anon(), 'whRequestRounds/tab'), round));
  await assertFails(deleteDoc(doc(as('tech1'), 'whRequestRounds/tab')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'whRequestRounds/tab')));
});

test('usageHistory: admin-only create with exact shape; append-only', async () => {
  const row = { medId: 'm1', medName: 'x', unit: 'u', category: 'c', qty: 1, value: 1, periodFrom: '2026-10-01', periodTo: '2026-10-31', periodDays: 31, importedAt: 1, monthKey: '2026-10' };
  await assertFails(setDoc(doc(as('pharm1'), 'usageHistory/u1'), row));
  await assertFails(setDoc(doc(as('tech1'), 'usageHistory/u1'), row));
  await assertSucceeds(setDoc(doc(as('admin1'), 'usageHistory/u1'), row));
  await assertFails(setDoc(doc(as('admin1'), 'usageHistory/u2'), { ...row, qty: -1 }));
  await assertFails(setDoc(doc(as('admin1'), 'usageHistory/u3'), { ...row, extra: 1 }));
  await assertFails(updateDoc(doc(as('admin1'), 'usageHistory/u1'), { qty: 2 }));
  await assertFails(deleteDoc(doc(as('admin1'), 'usageHistory/u1')));
  await assertSucceeds(getDoc(doc(as('tech1'), 'usageHistory/u1')));
});

test('parAdjustments: admin-only, attributed to the writer, append-only', async () => {
  const row = { medId: 'm1', medName: 'x', category: 'c', beforeFloor: 1, beforeSub: 1, afterFloor: 2, afterSub: 2, used30AtAdjust: 1, usedPrev30AtAdjust: 1, adjustedAt: 1, adjustedBy: 'Admin' };
  await assertFails(setDoc(doc(as('pharm1'), 'parAdjustments/a1'), { ...row, adjustedBy: 'Pharm' }));
  await assertFails(setDoc(doc(as('admin1'), 'parAdjustments/a2'), { ...row, adjustedBy: 'Someone Else' })); // forged attribution
  await assertFails(setDoc(doc(as('admin1'), 'parAdjustments/a3'), { ...row, afterFloor: -1 }));
  await assertSucceeds(setDoc(doc(as('admin1'), 'parAdjustments/a4'), row));
  await assertSucceeds(setDoc(doc(as('admin1'), 'parAdjustments/a5'), { ...row, beforeMin: 1, afterMin: 2 })); // "ใช้ค่าแนะนำทั้งหมด" keeps the Min too
  await assertFails(setDoc(doc(as('admin1'), 'parAdjustments/a6'), { ...row, afterMin: -1 }));
  await assertFails(updateDoc(doc(as('admin1'), 'parAdjustments/a4'), { afterFloor: 9 }));
  await assertFails(deleteDoc(doc(as('admin1'), 'parAdjustments/a4')));
});

test('_preResetSnapshots: admin-only, read and write', async () => {
  await assertFails(setDoc(doc(as('pharm1'), '_preResetSnapshots/s1'), { a: 1 }));
  await assertFails(getDoc(doc(as('tech1'), '_preResetSnapshots/s1')));
  await assertSucceeds(setDoc(doc(as('admin1'), '_preResetSnapshots/s1'), { a: 1 }));
  await assertSucceeds(getDoc(doc(as('admin1'), '_preResetSnapshots/s1')));
});

test('anything not listed in the rules is denied by default (e.g. a new collection or the drift-snapshot scratch doc)', async () => {
  await assertFails(setDoc(doc(as('admin1'), 'madeUpCollection/x'), { a: 1 }));
  await assertFails(getDoc(doc(as('admin1'), '_stockDriftSnapshots/latest')));
  await assertFails(setDoc(doc(as('admin1'), '_stockDriftSnapshots/latest'), { a: 1 }));
});

test('txs and returns: reads need an ACTIVE profile (pending/anonymous denied)', async () => {
  await assertFails(getDoc(doc(anon(), 'returns/r1')));
  await assertFails(getDoc(doc(as('pending1'), 'returns/r1')));
  await assertSucceeds(getDoc(doc(as('tech1'), 'returns/r1')));
});

test('meds: demandP95ByWindow (usage history) — admin and pharm may write a list or delete it; tech and non-list values are refused', async () => {
  const w = Array.from({ length: 20 }, (_, i) => (i + 1) * 3);
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { peakDayQty: 9, peakDayP90Qty: 5, usageCv: 0.4, demandP95ByWindow: w }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/m1'), { demandP95ByWindow: w.map((x) => x + 1) }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/m1'), { demandP95ByWindow: deleteField() }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { demandP95ByWindow: 'x' }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { demandP95ByWindow: w }));
});

test('meds: recentDailyRate — admin and pharm may write a non-negative number or delete it; tech and bad values are refused', async () => {
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { recentDailyRate: 12.5, demandP95ByWindow: [1, 2] }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/m1'), { recentDailyRate: 3 }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/m1'), { recentDailyRate: deleteField() }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { recentDailyRate: -1 }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { recentDailyRate: 3 }));
});

test('txArchive: active staff read it; nobody writes it from the app; only an admin deletes it', async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'txArchive/2026-12-a'), { from: 1, to: 2, n: 0, builtAt: 1, rows: '{}' }));
  await assertSucceeds(getDoc(doc(as('tech1'), 'txArchive/2026-12-a')));
  await assertFails(getDoc(doc(as('pending1'), 'txArchive/2026-12-a')));
  await assertFails(setDoc(doc(as('admin1'), 'txArchive/2026-12-b'), { from: 1, to: 2, n: 0, builtAt: 1, rows: '{}' }));
  await assertFails(updateDoc(doc(as('admin1'), 'txArchive/2026-12-a'), { n: 5 }));
  await assertFails(deleteDoc(doc(as('pharm1'), 'txArchive/2026-12-a')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'txArchive/2026-12-a')));
});

test('meds: demandDayP90 / demandP95Long — admin and pharm may write or delete them; tech and bad values are refused', async () => {
  const long = Array.from({ length: 30 }, (_, i) => (i + 1) * 10);
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { demandDayP90: 120, demandP95Long: long }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/m1'), { demandDayP90: 80, demandP95Long: long.map((x) => x + 1) }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/m1'), { demandDayP90: deleteField(), demandP95Long: deleteField() }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { demandDayP90: -1 }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { demandP95Long: 5 }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { demandDayP90: 3 }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/m1'), { outflow: { perDay: 1.5, at: 1 } }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { outflow: deleteField() }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { outflow: 5 }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), { parLocked: true }));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { parLocked: 'yes' }));
  await assertFails(updateDoc(doc(as('pharm1'), 'meds/m1'), { parLocked: false }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { outflow: { perDay: 1, at: 1 } }));
});

test('advances: opened by whoever receives, settled upwards only, closed under the own name, never reopened', async () => {
  const me = (await getDoc(doc(as('tech1'), 'users/tech1'))).data().name;
  const row = { medId: 'm1', name: 'x', unit: 'เม็ด', qty: 100, settled: 0, open: true, slip: 'OOC-1', lotNo: 'รอใบ OOC-1', txId: 't', ts: 1, by: me };
  await assertFails(setDoc(doc(as('pending1'), 'advances/a1'), row));
  await assertFails(setDoc(doc(as('tech1'), 'advances/a1'), { ...row, by: 'Someone Else' }));
  await assertFails(setDoc(doc(as('tech1'), 'advances/a1'), { ...row, settled: 5 }));
  await assertFails(setDoc(doc(as('tech1'), 'advances/a1'), { ...row, extra: 1 }));
  await assertSucceeds(setDoc(doc(as('tech1'), 'advances/a1'), row));
  await assertSucceeds(setDoc(doc(as('tech1'), 'advances/a2'), { ...row, slip: '', lender: 'รพ.สมมติ' })); // lent by another hospital
  await assertFails(setDoc(doc(as('tech1'), 'advances/a3'), { ...row, lender: 5 }));
  await assertFails(setDoc(doc(as('tech1'), 'advances/a3'), { ...row, lender: '' }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a2'), { lender: 'รพ.อื่น' }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'advances/a2'), { due: '2027-01-15' })); // the day a loan goes back
  await assertSucceeds(updateDoc(doc(as('tech1'), 'advances/a2'), { due: '' }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a2'), { due: 'tomorrow' }));
  await assertFails(updateDoc(doc(as('pending1'), 'advances/a2'), { due: '2027-01-15' }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a1'), { due: '2027-01-15' })); // goods of the warehouse are not on loan
  await assertSucceeds(setDoc(doc(as('tech1'), 'advances/a4'), { ...row, lender: 'รพ.สมมติ', due: '2027-01-15' }));
  await assertFails(setDoc(doc(as('tech1'), 'advances/a5'), { ...row, due: '2027-01-15' }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a1'), { qty: 500 }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a1'), { settled: 101 }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'advances/a1'), { settled: 40, open: true, real: ['7'] }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a1'), { settled: 30 }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a1'), { settled: 100, open: false, closedBy: 'Someone Else', closedTs: 2, closedNote: 'n' }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'advances/a1'), { settled: 100, open: false, real: ['7', '8'], closedBy: me, closedTs: 2, closedNote: 'n' }));
  await assertFails(updateDoc(doc(as('tech1'), 'advances/a1'), { open: true }));
  await assertFails(deleteDoc(doc(as('tech1'), 'advances/a1')));
  await assertFails(getDoc(doc(as('pending1'), 'advances/a1')));
  await assertSucceeds(getDoc(doc(as('tech1'), 'advances/a1')));
});

test('medPrices: price lines are added, never changed or taken away', async () => {
  const p = (t, price) => ({ t, d: '2026-12-25', no: '7099001', p: price, k: 100, q: 200, c: 'ADV' });
  const row = { name: 'Drug A', unit: 'tab', points: [p('t1', 50)] };
  await assertFails(setDoc(doc(as('pending1'), 'medPrices/m1'), row));
  await assertFails(setDoc(doc(as('tech1'), 'medPrices/m1'), { ...row, extra: 1 }));
  await assertSucceeds(setDoc(doc(as('tech1'), 'medPrices/m1'), row));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'medPrices/m1'), { points: [p('t1', 50), p('t2', 55)] }));
  await assertFails(updateDoc(doc(as('tech1'), 'medPrices/m1'), { points: [p('t1', 50)] }));
  await assertFails(updateDoc(doc(as('tech1'), 'medPrices/m1'), { points: [p('t1', 1), p('t2', 55)] }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'medPrices/m1'), { void: ['t2'] }));
  await assertFails(updateDoc(doc(as('tech1'), 'medPrices/m1'), { void: [] }));
  await assertFails(deleteDoc(doc(as('tech1'), 'medPrices/m1')));
  await assertFails(getDoc(doc(as('pending1'), 'medPrices/m1')));
  await assertSucceeds(getDoc(doc(as('tech1'), 'medPrices/m1')));
});

test('whRequests: an issued requisition is never edited; it is closed once, under the own name', async () => {
  const s = { category: 'tab', printedAt: 1, printedBy: 'Tech', sheet: '{}' };
  await assertFails(setDoc(doc(as('pending1'), 'whRequests/tab-1'), s));
  await assertFails(setDoc(doc(as('tech1'), 'whRequests/tab-1'), { ...s, category: 'other' }));
  await assertFails(setDoc(doc(as('tech1'), 'whRequests/tab-1'), { ...s, extra: 1 }));
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequests/tab-1'), s));
  await assertFails(updateDoc(doc(as('tech1'), 'whRequests/tab-1'), { sheet: 'x' }));
  await assertFails(updateDoc(doc(as('tech1'), 'whRequests/tab-1'), { closedAt: 2, closedBy: 'Someone Else' }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'whRequests/tab-1'), { closedAt: 2, closedBy: 'Tech', asked: 3, full: 1, part: 1 }));
  await assertFails(updateDoc(doc(as('tech1'), 'whRequests/tab-1'), { closedAt: 3, closedBy: 'Tech' }));
  await assertFails(deleteDoc(doc(as('tech1'), 'whRequests/tab-1')));
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequestRounds/tab'), { printedAt: 1, printedBy: 'Tech', lines: {}, sheetId: 'tab-1' }));
});

test('requisition dates: round and sending day may be put right later, under the own name; a called-off sheet stays called off; the one before opens again', async () => {
  const s = { category: 'tab', printedAt: 5, printedBy: 'Tech', sheet: '{}', period: '2027-01-1', before: '{}' }, ref = () => doc(as('tech1'), 'whRequests/tab-5');
  await assertFails(setDoc(ref(), { ...s, period: '2027-13-1' }));
  await assertFails(setDoc(ref(), { ...s, before: 1 }));
  await assertSucceeds(setDoc(ref(), s));
  await assertSucceeds(updateDoc(ref(), { sentOn: '2027-01-04', sentBy: 'Tech' }));
  await assertFails(updateDoc(ref(), { sentOn: 'yesterday' }));
  await assertFails(updateDoc(ref(), { sentOn: '2027-01-05', sentBy: 'Someone Else' }));
  await assertSucceeds(updateDoc(ref(), { period: '2026-12-2', sentOn: 'unknown', editedAt: 6, editedBy: 'Tech' }));
  await assertFails(updateDoc(ref(), { period: '2026-12-1', editedAt: 7, editedBy: 'Someone Else' }));
  await assertFails(updateDoc(ref(), { before: '{"x":1}' }));
  await assertSucceeds(updateDoc(ref(), { sentOn: deleteField(), sentBy: deleteField() }));
  await assertSucceeds(updateDoc(ref(), { closedAt: 8, closedBy: 'Tech', asked: 3, full: 1, part: 1 }));
  await assertSucceeds(updateDoc(ref(), { sentOn: '2027-01-06', sentBy: 'Tech' })); // a replaced sheet can still be corrected
  await assertFails(updateDoc(ref(), { full: 3 }));
  await assertSucceeds(updateDoc(ref(), { closedAt: deleteField(), closedBy: deleteField(), asked: deleteField(), full: deleteField(), part: deleteField() }));
  await assertSucceeds(updateDoc(ref(), { closedAt: 9, closedBy: 'Tech', asked: 3, full: 1, part: 1 }));
  await assertFails(updateDoc(ref(), { voidedAt: 10, voidedBy: 'Someone Else' }));
  await assertSucceeds(updateDoc(ref(), { voidedAt: 10, voidedBy: 'Tech' }));
  await assertFails(updateDoc(ref(), { sentOn: '2027-01-07', sentBy: 'Tech' }));
  const r = { printedAt: 1, printedBy: 'Tech', lines: {}, period: '2027-01-1', sentOn: 'unknown', sentBy: 'Tech' };
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequestRounds/liquid'), r));
  await assertFails(setDoc(doc(as('tech1'), 'whRequestRounds/liquid'), { ...r, period: 'Jan' }));
  await assertSucceeds(setDoc(doc(as('tech1'), 'whRequestRounds/liquid'), { printedAt: 1, printedBy: 'Tech', lines: {}, voidedAt: 2, voidedBy: 'Tech' }));
});

test('receiving a whole slip of shelf-only drugs: 100 lines in one batch, shelf lots created, then topped up; another med or expiry is refused', async () => {
  const ids = Array.from({ length: 100 }, (_, i) => 'n' + i);
  await env.withSecurityRulesDisabled(async (ctx) => { const b = writeBatch(ctx.firestore()); for (const id of ids) b.set(doc(ctx.firestore(), 'meds/' + id), { ...MED, noSubstock: true }); await b.commit(); });
  const receive = (db) => { const b = writeBatch(db); for (const id of ids) {
    b.update(doc(db, 'meds/' + id), { floor: increment(10) });
    b.set(doc(db, 'floorLots/' + id + '__L1__1900000000000'), { medId: id, lotNo: 'L1', exp: 1900000000000, qty: increment(10) }, { merge: true });
    b.set(doc(collection(db, 'txs')), { type: 'receive_from_central', name: 'x', medId: id, qty: 10, unit: 'u', from: 'w', to: 'floor', note: 'lot L1', by: 'Pharm', ts: 1 });
  } return b.commit(); };
  await assertSucceeds(receive(as('pharm1')));
  await assertSucceeds(receive(as('pharm1')));
  await env.withSecurityRulesDisabled(async (ctx) => { const l = (await getDoc(doc(ctx.firestore(), 'floorLots/n7__L1__1900000000000'))).data(); if (l.qty !== 20) throw new Error('qty ' + l.qty); });
  await assertFails(setDoc(doc(as('pharm1'), 'floorLots/n7__L1__1900000000000'), { medId: 'n7', lotNo: 'L1', exp: 5, qty: increment(1) }, { merge: true }));
});

test('meds: a drug that carries EVERY field can still be edited, counted, received and recomputed (the rules stay under Firestore\'s 1000-expression limit)', async () => {
  const full = { ...MED, fridge: true, subMin: 2, shared: false, binIpd: 'I1', binSub: 'S1', category: 'c', packSize: 100, route: 'oral', outOfStockSince: 1, outOfStockReason: 'r', outOfStockExpectedReturn: 2, weekdayPeakFactor: 1, weekdayPeakDay: 1, weekdayPeakOccurrences: 1, weekdayPattern: [1], peakDayQty: 1, peakDayDate: 'd', peakDayP90Qty: 1, hosxpAliases: ['a'], dispenseDays30: 1, usageCv: 1, demandP95ByWindow: [1], recentDailyRate: 1, demandDayP90: 1, demandP95Long: [1], outflow: { perDay: 1, at: 1 }, parLocked: true, shelfCap: 50, whCode: '1', reqCategory: 'tab', mergedInto: 'x', lastSubCountTs: 1 };
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'meds/full'), full));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/full'), { parFloor: 9, parSub: 99, name: 'n', reqCategory: 'liquid', subMin: 3 }));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/full'), { floor: increment(5), lastCountTs: 9 }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/full'), { floor: increment(5) }));
  await assertSucceeds(updateDoc(doc(as('tech1'), 'meds/full'), { floor: 3, lastSubCountTs: 9 }));
  await assertSucceeds(updateDoc(doc(as('pharm1'), 'meds/full'), { used30: 3, usedPrev30: 1, recentDailyRate: 2, demandP95Long: [1, 2] }));
});

test('meds: an admin adds a drug with Min left blank (the app then uses half of Max); a bad Min is still refused', async () => {
  const { floorMin, ...blank } = MED; void floorMin;
  await assertSucceeds(setDoc(doc(as('admin1'), 'meds/new1'), { ...blank, reqCategory: 'tab', category: 'c', route: 'oral' }));
  await assertFails(setDoc(doc(as('admin1'), 'meds/new2'), { ...blank, floorMin: -1 }));
  await assertFails(setDoc(doc(as('pharm1'), 'meds/new3'), blank));
});

test('a HOSxP file is deducted eight drugs at a time: every transaction passes the rules, nothing is lost and nothing is taken twice', async () => {
  const N = 160, LANES = 8;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    for (let i = 0; i < N; i += 100) {
      const b = writeBatch(d);
      for (let k = i; k < Math.min(N, i + 100); k++) {
        b.set(doc(d, 'meds', 'lane' + k), { code: 'L' + k, name: 'Lane ' + k, unit: 'เม็ด', floor: 100, active: true });
        b.set(doc(d, 'floorLots', 'lane' + k + '_A'), { medId: 'lane' + k, lotNo: 'A', exp: 1893456000000, qty: 100 });
      }
      await b.commit();
    }
  });
  const d = as('pharm1');
  // two lines for each of the first ten drugs: the second must see what the first one left
  const jobs = Array.from({ length: N }, (_, i) => ({ id: 'lane' + i, qtys: i < 10 ? [30, 20] : [7] }));
  let next = 0;
  await Promise.all(Array.from({ length: LANES }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      for (const q of j.qtys) {
        await runTransaction(d, async (t) => {
          const ref = doc(d, 'meds', j.id), before = (await t.get(ref)).data().floor;
          t.update(ref, { floor: before - q });
          t.set(doc(collection(d, 'txs')), { type: 'reconcile_hosxp', name: 'Lane', medId: j.id, qty: -q, unit: 'เม็ด', reason: 'นำเข้าจากไฟล์ HOSxP', note: 'x', loc: 'floor', by: 'Pharm', ts: Date.now(), coveredFrom: '2026-12-24', coveredTo: '2026-12-24' });
        });
        await runTransaction(d, async (t) => { const l = doc(d, 'floorLots', j.id + '_A'); const have = (await t.get(l)).data().qty; t.update(l, { qty: have - q }); });
      }
    }
  }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    const s = await getDocs(collection(ctx.firestore(), 'meds')), l = await getDocs(collection(ctx.firestore(), 'floorLots'));
    for (const x of [...s.docs.filter((m) => m.id.startsWith('lane')).map((m) => [m.id, m.data().floor]), ...l.docs.filter((m) => m.id.startsWith('lane')).map((m) => [m.id.replace('_A', ''), m.data().qty])]) assert.equal(x[1], Number(x[0].slice(4)) < 10 ? 50 : 93);
  });
});
test('advances: handing borrowed goods back — lot, waiting line and ledger row — passes in one transaction for a technician', async () => {
  const d = as('tech1'), me = (await getDoc(doc(d, 'users/tech1'))).data().name;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const x = ctx.firestore();
    await setDoc(doc(x, 'lots/loan'), { medId: 'm1', lotNo: 'รอใบ OOC-1', qty: 90, loc: 'ชั้น bulk', code: 'c' });
    await setDoc(doc(x, 'advances/loan'), { medId: 'm1', name: 'x', unit: 'เม็ด', qty: 60, settled: 0, open: true, slip: 'OOC-1', lotNo: 'รอใบ OOC-1', txId: 't', ts: 1, by: me });
  });
  await assertSucceeds(runTransaction(d, async (t) => {
    const lot = (await t.get(doc(d, 'lots/loan'))).data();
    t.update(doc(d, 'lots/loan'), { qty: lot.qty - 60 });
    t.update(doc(d, 'advances/loan'), { settled: 60, open: false, closedBy: me, closedTs: Date.now(), closedNote: 'คืนของแล้ว 60' });
    t.set(doc(collection(d, 'txs')), { type: 'count', name: 'x', medId: 'm1', qty: -60, unit: 'เม็ด', reason: '↩ ยกเลิกรายการคืน · คืนของที่ยืม (ยังไม่ผ่านตรวจรับ)', note: 'คืนของที่ยืม · OOC-1', loc: 'substock', by: me, ts: Date.now() });
  }));
  assert.equal((await getDoc(doc(d, 'lots/loan'))).data().qty, 30);
});
test('a received line put right — lot, cancelled row, new row, the waiting entry closed and a new one opened — passes in one transaction for a technician, and the price moves along', async () => {
  const d = as('tech1'), me = (await getDoc(doc(d, 'users/tech1'))).data().name, wait = { medId: 'm1', name: 'x', unit: 'เม็ด', qty: 1000, settled: 0, open: true, slip: '7', lotNo: 'L1', txId: 'fix', ts: 1, by: me };
  const row = { type: 'receive_from_central', name: 'x', medId: 'm1', qty: 1000, unit: 'เม็ด', from: 'คลังยาใหญ่', to: 'substock', note: 'ใบเบิก 7 · lot L1 exp 31 พ.ค. 71 · ใบคลัง 10x100', by: me, ts: Date.now() }, price = { t: 'fix', q: 1000 };
  await env.withSecurityRulesDisabled(async (ctx) => { const x = ctx.firestore();
    await setDoc(doc(x, 'lots/fix'), { medId: 'm1', lotNo: 'L1', qty: 1000, loc: 'ชั้น bulk', code: 'c' }); await setDoc(doc(x, 'advances/fix'), wait); await setDoc(doc(x, 'txs/fix'), row); await setDoc(doc(x, 'medPrices/fix'), { name: 'x', unit: 'เม็ด', points: [price] }); });
  await assertSucceeds(runTransaction(d, async (t) => {
    const lot = (await t.get(doc(d, 'lots/fix'))).data();
    t.update(doc(d, 'lots/fix'), { qty: lot.qty - 900 });
    t.update(doc(d, 'advances/fix'), { open: false, closedBy: me, closedTs: Date.now(), closedNote: 'แก้จำนวนเป็น 100' }); t.set(doc(d, 'advances/fixe'), { ...wait, qty: 100, txId: 'fixe' });
    t.set(doc(d, 'txs/fixx'), { type: 'count', name: 'x', medId: 'm1', qty: -1000, unit: 'เม็ด', reason: '↩ ยกเลิกรายการคืน · รับเข้า', note: '#fix · ยกเลิกรับเข้า (แก้จำนวนเป็น 100)', loc: 'substock', by: me, ts: Date.now() });
    t.set(doc(d, 'txs/fixe'), { ...row, qty: 100, reason: 'แก้ไขรายการรับของวันที่ 2026-12-28 10:00', note: row.note + ' · แก้จาก 1,000 เม็ด', ts: Date.now() + 1 });
  }));
  assert.equal((await getDoc(doc(d, 'lots/fix'))).data().qty, 100);
  await assertSucceeds(updateDoc(doc(d, 'medPrices/fix'), { points: [price, { t: 'fixe', q: 100 }], void: ['fix'] }));
  await assertFails(updateDoc(doc(d, 'txs/fix'), { qty: 100 })); // the row itself is never changed
  await assertFails(updateDoc(doc(d, 'advances/fix'), { open: true })); // nor is a closed entry opened again
});
test('a line sent again after a lost answer is booked once: the row is looked for under its own id, and eight lines fit one transaction', async () => {
  const d = as('tech1'), me = (await getDoc(doc(d, 'users/tech1'))).data().name, ids = Array.from({ length: 8 }, (_, i) => 'once' + i);
  await env.withSecurityRulesDisabled(async (ctx) => { for (const id of ids) await setDoc(doc(ctx.firestore(), 'meds', id), { ...MED, code: id, name: id, floor: 10, noSubstock: true }); });
  const row = (id) => ({ type: 'receive_from_central', name: id, medId: id, qty: 5, unit: 'เม็ด', from: 'คลังยาใหญ่', to: 'floor', note: 'ใบเบิก 7', by: me, ts: 1 });
  const send = () => runTransaction(d, async (t) => {
    const seen = await Promise.all(ids.map((id) => t.get(doc(d, 'txs', 'k' + id))));
    ids.forEach((id, i) => { if (seen[i].exists()) return; t.set(doc(d, 'floorLots', id + '_A'), { medId: id, lotNo: 'A', exp: 1893456000000, qty: increment(5) }, { merge: true }); t.set(doc(d, 'txs', 'k' + id), row(id)); t.update(doc(d, 'meds', id), { floor: increment(5) }); });
  });
  await assertSucceeds(send()); await assertSucceeds(send()); // the second try finds the rows and does nothing
  for (const id of ids) assert.equal((await getDoc(doc(d, 'meds', id))).data().floor, 15);
  // without looking first it is refused, not booked twice
  await assertFails(runTransaction(d, async (t) => { t.update(doc(d, 'meds', ids[0]), { floor: increment(5) }); t.set(doc(d, 'txs', 'k' + ids[0]), row(ids[0])); }));
  assert.equal((await getDoc(doc(d, 'meds', ids[0]))).data().floor, 15);
});
test('twenty borrowed lines — lot, waiting entry with the lender, ledger row — fit one transaction', async () => {
  const d = as('tech1'), me = (await getDoc(doc(d, 'users/tech1'))).data().name;
  await assertSucceeds(runTransaction(d, async (t) => { for (let i = 0; i < 20; i++) {
    const lot = 'ยืม รพ.สมมติ', id = 'lend' + i;
    t.set(doc(d, 'lots', id), { code: 'c' + i, medId: 'm1', lotNo: lot, qty: 5, loc: 'ชั้น bulk' });
    t.set(doc(d, 'advances', id), { medId: 'm1', name: 'x', unit: 'เม็ด', qty: 5, settled: 0, open: true, slip: '', lotNo: lot, txId: id, ts: 1, by: me, lender: 'รพ.สมมติ' });
    t.set(doc(d, 'txs', id), { type: 'receive_from_central', name: 'x', medId: 'm1', qty: 5, unit: 'เม็ด', from: 'รพ.สมมติ', to: 'substock', reason: 'ยืมจาก รพ.สมมติ', note: 'ไม่ระบุเลขที่ · lot ' + lot + ' exp ไม่ระบุ · ยืมจาก รพ.สมมติ', by: me, ts: 1 });
  } }));
});
test('two devices at the same moment: a day is deducted once, a return is cancelled once, borrowed goods are settled once', async () => {
  const d1 = as('tech1'), d2 = as('pharm1');
  const name = async (d, u) => (await getDoc(doc(d, 'users/' + u))).data().name, me = { d1: await name(d1, 'tech1'), d2: await name(d2, 'pharm1') };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const x = ctx.firestore();
    await setDoc(doc(x, 'meds', 'pairMed'), { ...MED, code: 'pairMed', name: 'pairMed', floor: 100 });
    await setDoc(doc(x, 'advances', 'pairAdv'), { medId: 'pairMed', name: 'pairMed', unit: 'เม็ด', qty: 50, settled: 0, open: true, slip: 'OOC', lotNo: '', txId: 't', ts: 1, by: 'x' });
  });
  /** What the app does: look for the row under its fixed id, change the stock only when it is not there. */
  const again = (fn) => (...x) => fn(...x).catch(() => fn(...x)); // as utils/sendOnce: the slower device is refused (the row is there now), looks again and finds it
  const once = again((d, by, id, row, write) => runTransaction(d, async (t) => {
    const med = await t.get(doc(d, 'meds', 'pairMed')), seen = await t.get(doc(d, 'txs', id));
    if (seen.exists()) return false;
    write(t, med.data().floor); t.set(doc(d, 'txs', id), { name: 'pairMed', medId: 'pairMed', unit: 'เม็ด', by, ts: Date.now(), loc: 'floor', ...row }); return true;
  }));
  const cut = (d, by) => once(d, by, 'h2026122520261225pairMedn0', { type: 'reconcile_hosxp', qty: -10, coveredFrom: '2026-12-25', coveredTo: '2026-12-25' }, (t, f) => t.update(doc(d, 'meds', 'pairMed'), { floor: f - 10 }));
  assert.deepEqual((await Promise.all([cut(d1, me.d1), cut(d2, me.d2)])).sort(), [false, true]);
  assert.equal((await getDoc(doc(d1, 'meds', 'pairMed'))).data().floor, 90);
  const cancel = (d, by) => once(d, by, 'R1x', { type: 'return', qty: -7, reason: 'ยกเลิก', note: '#R1' }, (t, f) => {
    t.update(doc(d, 'meds', 'pairMed'), { floor: f - 7 });
    t.set(doc(d, 'returns', 'R1x'), { medId: 'pairMed', medName: 'pairMed', medCode: 'x', unit: 'เม็ด', category: 'x', hn: '1', qty: 7, unitPrice: 1, value: 7, reason: 'ยกเลิก', note: '#R1', date: '2026-12-26', ts: Date.now(), by });
  });
  assert.deepEqual((await Promise.all([cancel(d1, me.d1), cancel(d2, me.d2)])).sort(), [false, true]);
  assert.equal((await getDoc(doc(d1, 'meds', 'pairMed'))).data().floor, 83);
  // settling leaves no stock movement, so the audit line written with it is what a second try looks for
  const settle = () => runTransaction(d1, async (t) => {
    const mark = doc(d1, 'auditLog', 'ridOnes'); if ((await t.get(mark)).exists()) return;
    const a = (await t.get(doc(d1, 'advances', 'pairAdv'))).data();
    t.update(doc(d1, 'advances', 'pairAdv'), { settled: a.settled + 20, open: true, real: ['7'] });
    t.set(mark, { type: 'med_edited', note: 'หักรับล่วงหน้า', by: me.d1, ts: Date.now() });
  });
  await assertSucceeds(settle()); await assertSucceeds(settle());
  assert.equal((await getDoc(doc(d1, 'advances', 'pairAdv'))).data().settled, 20);
});

test('meds: renaming a drug from the edit form (sends the former names too) — admin yes, also on a drug carrying every optional field; tech, pharm and non-list values no', async () => {
  const full = {
    ...MED, fridge: true, subMin: 2, lastSubCountTs: 1, shared: true, binIpd: 'I1', binSub: 'S1', category: 'c', packSize: 100, route: 'oral', hosxpAliases: ['a', 'b'], whCode: 'W1', reqCategory: 'tab', parLocked: true,
    outOfStockSince: 1, outOfStockReason: 'r', outOfStockExpectedReturn: 2, weekdayPeakFactor: 1.2, weekdayPeakDay: 1, weekdayPeakOccurrences: 5, weekdayPattern: [{ wd: 1, avg: 2 }], peakDayQty: 9, peakDayDate: '2026-12-01',
    peakDayP90Qty: 5, dispenseDays30: 9, usageCv: 0.4, demandP95ByWindow: [1, 2], recentDailyRate: 3, demandDayP90: 4, demandP95Long: [1, 2], outflow: { perDay: 1 }, prevNames: ['older'], parForecast: { shelf: { min: 1 } },
  };
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'meds/full'), full); });
  // the exact fields updateMedFull writes (src/store/AppContext.tsx)
  const form = (names) => ({
    name: 'ชื่อใหม่', unit: 'เม็ด', dosageForm: 'tab', price: 2, had: false, fridge: deleteField(), bin: 'A2', parSub: 10, parFloor: 5, floorMin: 2, subMin: deleteField(), parLocked: deleteField(), ward: 'opd', noSubstock: false,
    volatility: 1.1, shared: true, binIpd: 'I2', binSub: 'S2', category: 'c', packSize: 50, route: 'oral', hosxpAliases: ['a'], whCode: 'W2', reqCategory: 'tab', prevNames: names,
  });
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/m1'), form(['Paracetamol'])));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'meds/full'), form(['older', 'Paracetamol'])));
  await assertFails(updateDoc(doc(as('admin1'), 'meds/m1'), { prevNames: 'x' }));
  await assertFails(updateDoc(doc(as('tech1'), 'meds/m1'), { prevNames: ['x'] }));
  await assertFails(updateDoc(doc(as('pharm1'), 'meds/m1'), { prevNames: ['x'] }));
});

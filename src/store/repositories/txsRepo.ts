// Repository module for the `txs` Firestore collection — see auditLogRepo.ts/usernamesRepo.ts
// for the first rounds of this same collection-at-a-time pattern. `txs` is the stock-affecting
// transaction ledger every commit action in this file appends to (never updates/deletes a doc,
// only resetAllStockLedgers()'s own one-time "start the system over" admin action does) — by far
// the most-referenced collection in AppContext.tsx.
import { LIVE_TXS } from '../../utils/liveWindow';
import {
  collection, doc, documentId, onSnapshot, orderBy, query, where, limit,
  type DocumentReference, type FirestoreError, type Query, type QuerySnapshot, type Unsubscribe,
} from 'firebase/firestore';
import { getDocs } from './serverRead';
import { db } from '../../firebase';
import type { Tx } from '../../types';

function txsCollection() {
  return collection(db, 'txs');
}

/** One existing txs doc by id — only resetAllStockLedgers()'s bulk delete needs this; every
 * other write is a brand-new doc via newTxRef(). */
export function txRef(id: string): DocumentReference {
  return doc(db, 'txs', id);
}

/** A fresh auto-id ref for one new txs doc — every commit action (commitTransfer, commitReceive,
 * approvePendingReceive, commitAdjust, commitSingleReturn/commitReturnCart, scrapLot,
 * commitWardMove, commitCount/commitSubCount, commitReconcile) trx.set()s one of these as part
 * of its own transaction, logging the stock-affecting change it just made. */
export function newTxRef(): DocumentReference {
  return doc(txsCollection());
}

/** The live, on-screen "recent activity" feed — capped at the most recent 300 entries (AppContext adds the rest of today: utils/liveWindow). */
export function subscribeRecentTxs(
  onNext: (snap: QuerySnapshot) => void,
  onError: (e: FirestoreError) => void,
): Unsubscribe {
  return onSnapshot(query(txsCollection(), orderBy('ts', 'desc'), limit(LIVE_TXS)), onNext, onError);
}

/** Every txs doc ever written, newest first — the full-history export query (exportReportCsv's
 * discrepancy-log branch, exportAllReports, exportAudit all use this), never the capped live
 * feed above. */
export function queryAllTxs(): Query {
  return query(txsCollection(), orderBy('ts', 'desc'));
}

/** Every txs doc whose `ts` is at or after `sinceMs` — printExecutiveSummary()/
 * fetchExecTxsThisMonth() each pass this straight to getCountFromServer() rather than fetching
 * the actual docs, since only the count is needed. */
export function queryTxsSince(sinceMs: number): Query {
  return query(txsCollection(), where('ts', '>=', sinceMs));
}

/** Every txs doc that exists — resetAllStockLedgers()'s own pre-delete snapshot + bulk delete
 * needs the full collection. */
export function fetchAllTxs() {
  return getDocs(txsCollection());
}

/** A row keeps the drug's name of its day, so a renamed drug is looked up under its earlier names too (same index either way). */
const byNames = (name: string, prevNames: readonly string[] | undefined) => (prevNames?.length ? where('name', 'in', [name, ...prevNames.filter((n) => n !== name)]) : where('name', '==', name));

/** Every txs doc logged against one med's name — fetchSubstockLedger()/fetchFloorLedger() each
 * build their own running-balance ledger from this (matched by name, not medId, since this
 * collection predates medId on every tx row — see their own OPD/IPD name-twin comments). Only
 * their own 'full' mode (an explicit "load full history" action) uses this unbounded form —
 * their default 'recent' mode uses fetchTxsByNameSince below instead. */
export function fetchTxsByName(name: string, prevNames?: readonly string[]) {
  return getDocs(query(txsCollection(), byNames(name, prevNames)));
}

/** Every txs doc logged against one med's name, at or after `sinceMs` — the bounded counterpart
 * to fetchTxsByName above. Needs a composite index (txs: name Ascending + ts Ascending) — same
 * one-time Firebase Console step as every other compound query this app added after its first
 * (see firestore-backup.yml/collect-daily-metrics.mjs's own comments on the pendingReceives one);
 * until it's created, Firestore's own error includes a direct "create this index" link. Bug fix
 * (Firestore quota incident, real-world report: "ถึง limit อีกแล้ว" — Firestore Usage showed
 * 114K reads/day, 228% over the free-tier cap — root-caused to fetchTxsByName's full, ever-
 * growing per-med history being re-read on every single SubstockCardScreen open, the single most
 * routine action in the app): fetchSubstockLedger()/fetchFloorLedger()'s default 'recent' mode
 * uses this instead, bounding the common case to the last ~13 months (LEDGER_RECENT_DAYS in
 * AppContext.tsx) regardless of how many years of history a long-running, high-turnover med has
 * accumulated — a medication filled daily for years can carry thousands of rows, all re-read in
 * full every time anyone just glances at its card. */
export function fetchTxsByNameSince(name: string, sinceMs: number, prevNames?: readonly string[]) {
  return getDocs(query(txsCollection(), byNames(name, prevNames), where('ts', '>=', sinceMs)));
}

const rowsOf = (docs: readonly { id: string; data: () => unknown }[]): Tx[] => docs.map((d) => ({ ...(d.data() as Omit<Tx, 'id'>), id: d.id }));
/** Rows whose note begins with `prefix`: everything received under one slip number, however long ago and on whatever device. Reads those rows only. */
export async function fetchTxsByNotePrefix(prefix: string): Promise<Tx[]> {
  return rowsOf((await getDocs(query(txsCollection(), where('note', '>=', prefix), where('note', '<', prefix + '\uf8ff')))).docs);
}
/** The rows that exist among these ids. */
export async function fetchTxsByIds(ids: readonly string[]): Promise<Tx[]> {
  const parts = Array.from({ length: Math.ceil(ids.length / 30) }, (_, k) => ids.slice(k * 30, k * 30 + 30));
  return (await Promise.all(parts.map((p) => getDocs(query(txsCollection(), where(documentId(), 'in', p)))))).flatMap((s) => rowsOf(s.docs));
}

/** Every txs doc logged strictly after `dateMs` — fetchStockAsOf()'s own point-in-time
 * reconstruction walks the ledger backward from this set. Also reused by recomputeUsageStats()/
 * analyzeWeekdayUsage() (AppContext.tsx) to bound their own HOSxP-history scan to a fixed
 * lookback window instead of the unbounded, ever-growing fetchReconcileHosxpTxs() this repo used
 * to export for exactly that — a single-field `ts`-range filter needs no composite index, where
 * combining it with `where('type','==','reconcile_hosxp')` would; both callers filter `type`
 * back out client-side instead (see their own comments). */
export function fetchTxsAfter(dateMs: number) {
  return getDocs(query(txsCollection(), where('ts', '>', dateMs)));
}

/** Every txs doc whose `ts` falls within [from, to] — searchHistory's bounded date-range
 * browse. */
export function queryTxsByDateRange(from: number, to: number): Query {
  return query(txsCollection(), where('ts', '>=', from), where('ts', '<=', to));
}

/** Every txs doc stamped with EXACTLY this covered range (only commitReconcile writes those fields).
 * Two equality filters need no composite index. Used to know what a range already took even when those
 * txs have scrolled out of the live 300-row window. */
export function fetchTxsByCoveredRange(from: string, to: string) {
  return getDocs(query(txsCollection(), where('coveredFrom', '==', from), where('coveredTo', '==', to)));
}

/** Every txs doc of a file that reaches `from` or later (and at most a month past `to`): all files that can share a day with from–to are in it. For the
 * ordinary import (yesterday) that is nothing; one field, so no composite index. The caller drops the files that begin after `to`. */
export function fetchTxsCoveringSince(from: string, to: string) {
  const last = new Date(Date.parse(to + 'T12:00:00Z') + 31 * 86400000).toISOString().slice(0, 10);
  return getDocs(query(txsCollection(), where('coveredTo', '>=', from), where('coveredTo', '<=', last)));
}

/** Which days the files of the last weeks cover: one read per file, walking back by first day. Of files with the same first day the widest comes first (the
 * row ids begin with both days). `undone` = the row read is a reversal, so whether those days are still deducted is not known from it. */
export async function fetchCoveredSpans(sinceIso: string): Promise<{ from: string; to: string; undone: boolean }[]> {
  const out: { from: string; to: string; undone: boolean }[] = [];
  for (let before = '9999', i = 0; i < 40; i++) {
    const snap = await getDocs(query(txsCollection(), where('coveredFrom', '<', before), orderBy('coveredFrom', 'desc'), limit(1)));
    const r = snap.docs[0]?.data() as { coveredFrom?: string; coveredTo?: string; reason?: string } | undefined;
    if (!r?.coveredFrom || !r.coveredTo || !(r.coveredFrom < before)) break;
    out.push({ from: r.coveredFrom, to: r.coveredTo, undone: (r.reason ?? '').startsWith('ย้อนการตัดยอด') });
    if (r.coveredFrom <= sinceIso) break;
    before = r.coveredFrom;
  }
  return out;
}

/** The newest txs row that carries a `coveredTo` (= a reconcile_hosxp row), ONE read, via the automatic single-field index.
 * The live txs window (300 rows) can lose the last reconcile after a busy stretch — this is the cheap way to still know it. */
export async function fetchLatestReconcileRow(): Promise<{ coveredTo: string; ts: number; reason: string } | null> {
  // A deduction and its "ย้อนการตัดยอด HOSxP" reversal row carry the SAME coveredTo, so which of them sorts first is arbitrary — with limit(1) the cancelled original
  // could win and be trusted as proof of coverage. Read a few more and, among the rows sharing the newest coveredTo, prefer a reversal if there is one (the caller
  // then treats the answer as "uncertain").
  const snap = await getDocs(query(txsCollection(), orderBy('coveredTo', 'desc'), limit(25)));
  const rows = snap.docs.map((x) => x.data() as { coveredTo?: string; ts?: number; reason?: string }).filter((x) => !!x.coveredTo);
  const newest = rows[0];
  if (!newest?.coveredTo) return null;
  const same = rows.filter((x) => x.coveredTo === newest.coveredTo);
  const pick = same.find((x) => (x.reason ?? '').startsWith('ย้อนการตัดยอด')) ?? newest;
  return { coveredTo: newest.coveredTo, ts: pick.ts ?? 0, reason: pick.reason ?? '' };
}

/** Every ยาเสีย / ยาหมดอายุ write-off ever logged — a single-field `in` query (no composite index); small by nature. The returns dashboard's
 * "นำกลับมาใช้ได้ เทียบกับ สูญเสีย" card filters the period client-side. */
export function fetchLossTxs() {
  return getDocs(query(txsCollection(), where('type', 'in', ['damaged', 'expired'])));
}

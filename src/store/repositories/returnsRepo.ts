// Repository module for the `returns` Firestore collection — see auditLogRepo.ts/
// usernamesRepo.ts for the first two rounds of this same collection-at-a-time pattern.
import { collection, doc, onSnapshot, orderBy, query, where, type DocumentReference } from 'firebase/firestore';
import { getDocs } from './serverRead';
import { db } from '../../firebase';
import type { DrugReturnRecord } from '../../types';

/** fetchDrugReturns()'s own query — every returns doc whose `date` falls within
 * [fromDate, toDate], ascending. */
export async function fetchDrugReturnsByDateRange(fromDate: string, toDate: string): Promise<DrugReturnRecord[]> {
  const snap = await getDocs(query(
    collection(db, 'returns'),
    where('date', '>=', fromDate), where('date', '<=', toDate), orderBy('date', 'asc'),
  ));
  return snap.docs.map((d) => ({ ...(d.data() as DrugReturnRecord), id: d.id }));
}

/** One day's returns, kept current while somebody looks at them: a return entered or cancelled on another device counts at once (duplicate warning, today's total). */
export function watchReturnsOf(date: string, onNext: (rows: DrugReturnRecord[]) => void, onError: (e: unknown) => void): () => void {
  return onSnapshot(query(collection(db, 'returns'), where('date', '==', date)), (s) => {
    if (s.docs.length === 0 && s.metadata?.fromCache) return; // nothing known yet is not "nothing returned"
    onNext(s.docs.map((d) => ({ ...(d.data() as DrugReturnRecord), id: d.id })));
  }, onError);
}

/** Every returns doc of one patient (HN) — a single-field equality query (no composite index); the caller filters the date window. Used by the
 * คืนยา screen's "ผู้ป่วยรายนี้เคยคืนยา" history, so a pharmacist sees a pattern (the same chronic drug coming back every month). */
export async function fetchDrugReturnsByHn(hn: string): Promise<DrugReturnRecord[]> {
  const snap = await getDocs(query(collection(db, 'returns'), where('hn', '==', hn)));
  return snap.docs.map((d) => ({ ...(d.data() as DrugReturnRecord), id: d.id }));
}

/** One returns doc by id. It carries the id of its own ledger row (`txs`), written in the same transaction: see bookOnce()/cancelOnce() in AppContext. */
export function drugReturnRef(id: string): DocumentReference {
  return doc(db, 'returns', id);
}

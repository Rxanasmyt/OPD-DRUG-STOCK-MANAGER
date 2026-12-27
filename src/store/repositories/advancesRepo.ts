import { collection, doc, query, where, type DocumentReference } from 'firebase/firestore';
import { getDocs } from './serverRead';
import { db } from '../../firebase';
import type { Advance } from '../../types';

/** Goods received before the real slip (see Advance in types.ts). Only open lines are ever read, a handful at a time. */
const advancesCollection = () => collection(db, 'advances');
export const advanceRef = (id: string): DocumentReference => doc(db, 'advances', id);
/** The line that one receipt opened, whatever its state now. */
export async function fetchAdvancesByTx(txId: string): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('txId', '==', txId)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => a.txId === txId);
}
/** The lines a real slip has already been set against. A slip that only settled advances leaves no stock transaction, so this is its only trace. */
export async function fetchSettledBySlip(slipNo: string): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('real', 'array-contains', slipNo)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => a.real?.includes(slipNo));
}
export async function fetchOpenAdvances(): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('open', '==', true)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => a.open).sort((a, b) => a.ts - b.ts);
}
/** Lines that were settled, returned or closed since `ts`, newest first. */
export async function fetchClosedAdvances(ts: number): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('closedTs', '>=', ts)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => !a.open && (a.closedTs ?? 0) >= ts).sort((a, b) => (b.closedTs ?? 0) - (a.closedTs ?? 0));
}

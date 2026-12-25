import { collection, doc, getDocs, query, where, type DocumentReference } from 'firebase/firestore';
import { db } from '../../firebase';
import type { Advance } from '../../types';

/** Goods received before the real slip (see Advance in types.ts). Only open lines are ever read, a handful at a time. */
const advancesCollection = () => collection(db, 'advances');
export const newAdvanceRef = (): DocumentReference => doc(advancesCollection());
export const advanceRef = (id: string): DocumentReference => doc(db, 'advances', id);
/** The line that one receipt opened, whatever its state now. */
export async function fetchAdvancesByTx(txId: string): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('txId', '==', txId)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => a.txId === txId);
}
/** How many lines a real slip has already been set against. A slip that only settled advances leaves no stock transaction, so this is its only trace. */
export async function countSettledBySlip(slipNo: string): Promise<number> {
  const snap = await getDocs(query(advancesCollection(), where('real', 'array-contains', slipNo)));
  return snap.docs.filter((d) => (d.data() as Advance).real?.includes(slipNo)).length;
}
export async function fetchOpenAdvances(): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('open', '==', true)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => a.open).sort((a, b) => a.ts - b.ts);
}

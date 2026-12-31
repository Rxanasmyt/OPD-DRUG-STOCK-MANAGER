import { collection, doc, onSnapshot, query, where, type DocumentReference } from 'firebase/firestore';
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
/** The same for many receipts. */
export async function fetchAdvancesByTxs(ids: readonly string[]): Promise<Advance[]> {
  const parts = Array.from({ length: Math.ceil(ids.length / 30) }, (_, k) => ids.slice(k * 30, k * 30 + 30)), want = new Set(ids);
  return (await Promise.all(parts.map((p) => getDocs(query(advancesCollection(), where('txId', 'in', p)))))).flatMap((s) => s.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id }))).filter((a) => want.has(a.txId));
}
/** The lines a real slip has already been set against. A slip that only settled advances leaves no stock transaction, so this is its only trace. */
export async function fetchSettledBySlip(slipNo: string): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('real', 'array-contains', slipNo)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => a.real?.includes(slipNo));
}
const openOf = (docs: readonly { id: string; data: () => unknown }[]): Advance[] => docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => a.open).sort((a, b) => a.ts - b.ts);
export async function fetchOpenAdvances(): Promise<Advance[]> {
  return openOf((await getDocs(query(advancesCollection(), where('open', '==', true)))).docs);
}
/** The same list, kept current: what one device receives, accepts or hands back shows on the others at once. */
export const watchOpenAdvances = (onNext: (open: Advance[]) => void, onError: (e: unknown) => void): (() => void) =>
  onSnapshot(query(advancesCollection(), where('open', '==', true)), (s) => { if (!(s.docs.length === 0 && s.metadata?.fromCache)) onNext(openOf(s.docs)); }, onError);
/** Lines that were settled, returned or closed since `ts`, newest first. */
export async function fetchClosedAdvances(ts: number): Promise<Advance[]> {
  const snap = await getDocs(query(advancesCollection(), where('closedTs', '>=', ts)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Advance, 'id'>), id: d.id })).filter((a) => !a.open && (a.closedTs ?? 0) >= ts).sort((a, b) => (b.closedTs ?? 0) - (a.closedTs ?? 0));
}

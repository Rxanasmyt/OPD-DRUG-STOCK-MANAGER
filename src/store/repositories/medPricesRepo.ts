import { arrayUnion, collection, doc, getDoc, updateDoc, writeBatch, type DocumentReference } from 'firebase/firestore';
import { getDocs } from './serverRead';
import { db } from '../../firebase';
import type { MedPrices, PricePoint } from '../../types';

/** What the central warehouse charged for a drug, one line per lot received (see MedPrices in types.ts). One document per drug, only ever added to. */
const medPricesCollection = () => collection(db, 'medPrices');
const medPricesRef = (medId: string): DocumentReference => doc(db, 'medPrices', medId);

export interface PriceLine { medId: string; name: string; unit: string; point: PricePoint }

/** Adding the same line twice changes nothing (arrayUnion), so a retry is always safe. */
export async function addPricePoints(lines: readonly PriceLine[]): Promise<void> {
  const byMed = new Map<string, PriceLine[]>();
  for (const l of lines) byMed.set(l.medId, [...(byMed.get(l.medId) ?? []), l]);
  const batch = writeBatch(db);
  for (const [medId, ls] of byMed) batch.set(medPricesRef(medId), { name: ls[0]!.name, unit: ls[0]!.unit, points: arrayUnion(...ls.map((l) => l.point)) }, { merge: true });
  await batch.commit();
}
/** A receipt was cancelled: its line stays in the document, marked as not counting. */
export const voidPricePoint = (medId: string, txId: string): Promise<void> => updateDoc(medPricesRef(medId), { void: arrayUnion(txId) });
/** A receipt's quantity was put right: the same price under the row that took its place. */
export async function movePricePoint(medId: string, from: string, to: string, q: number): Promise<void> {
  const d = (await getDoc(medPricesRef(medId))).data() as Omit<MedPrices, 'medId'> | undefined, old = d?.points?.find((p) => p.t === from);
  if (old && !d?.void?.includes(from)) await updateDoc(medPricesRef(medId), { points: arrayUnion({ ...old, t: to, q }), void: arrayUnion(from) });
}
/** The same for a whole receipt, in one go. A drug whose price was never kept is passed over. */
export async function voidPricePoints(rows: readonly { medId: string; txId: string }[]): Promise<void> {
  const by = new Map<string, string[]>(); for (const r of rows) by.set(r.medId, [...(by.get(r.medId) ?? []), r.txId]);
  try {
    const batch = writeBatch(db); for (const [medId, ids] of by) batch.update(medPricesRef(medId), { void: arrayUnion(...ids) });
    await batch.commit();
  } catch { for (const [medId, ids] of by) await updateDoc(medPricesRef(medId), { void: arrayUnion(...ids) }).catch(() => undefined); }
}
export async function fetchMedPrices(): Promise<MedPrices[]> {
  const snap = await getDocs(medPricesCollection());
  return snap.docs.map((d) => ({ ...(d.data() as Omit<MedPrices, 'medId'>), medId: d.id }));
}

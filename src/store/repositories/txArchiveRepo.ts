// The packed transaction history — see utils/txArchive.ts for what it is and why. Written only by the nightly job; a client reads it, and an admin may delete it
// (it is rebuilt from `txs` the next night).
import { collection, query, where, type QueryConstraint } from 'firebase/firestore';
import { getDocs, NotFromServer } from './serverRead';
import { db } from '../../firebase';
import { archiveRowOf, stitchArchive, type ArchiveDoc, type ArchiveRow } from '../../utils/txArchive';

/** Every transaction with since ≤ ts < until, from the archive where it reaches and live for the rest. Oldest first. */
export async function loadTxRows(since: number, until = Infinity): Promise<ArchiveRow[]> {
  let docs: ArchiveDoc[] = [];
  try { docs = (await getDocs(query(collection(db, 'txArchive'), where('to', '>', since)))).docs.map((d) => d.data() as ArchiveDoc); }
  catch (e) { if (e instanceof NotFromServer) throw e; /* no connection is no reason to read months of rows one by one; no archive yet is */ }
  const { rows, gaps } = stitchArchive(docs, since, until);
  const live = await Promise.all(gaps.map((g) => {
    const c: QueryConstraint[] = [where('ts', '>=', g.from)];
    if (g.to !== Infinity) c.push(where('ts', '<', g.to));
    return getDocs(query(collection(db, 'txs'), ...c));
  }));
  const packed = new Set(rows.map((r) => r.id));
  for (const snap of live) for (const d of snap.docs) { const r = packed.has(d.id) ? null : archiveRowOf(d.id, d.data()); if (r) rows.push(r); }
  return rows.filter((r) => r.ts >= since && r.ts < until).sort((a, b) => a.ts - b.ts);
}

export const fetchTxArchiveRefs = async () => (await getDocs(collection(db, 'txArchive'))).docs.map((d) => d.ref);

// The packed transaction history — see utils/txArchive.ts for what it is and why. Written only by the nightly job; a client reads it, and an admin may delete it
// (it is rebuilt from `txs` the next night).
import { collection, query, where, type QueryConstraint } from 'firebase/firestore';
import { getDocs, NotFromServer } from './serverRead';
import { db } from '../../firebase';
import { archiveRowOf, stitchArchive, type ArchiveDoc, type ArchiveRow } from '../../utils/txArchive';

/** The packed documents last downloaded. They change once a night, but every report took the same megabytes again (about 5 s each on a slow line). What was written
 * since is never kept: the stretch after the last document is read live every time. */
const KEEP_MS = 10 * 60000;
let kept: { since: number; at: number; docs: Promise<ArchiveDoc[]> } | null = null;
export const forgetTxArchive = (): void => { kept = null; };
function archiveDocs(since: number): Promise<ArchiveDoc[]> {
  if (kept && kept.since <= since && Date.now() - kept.at < KEEP_MS && Date.now() >= kept.at) return kept.docs;
  const mine = { since, at: Date.now(), docs: getDocs(query(collection(db, 'txArchive'), where('to', '>', since))).then((s) => s.docs.map((d) => d.data() as ArchiveDoc)) };
  kept = mine;
  mine.docs.then((d) => { if (!d.length && kept === mine) kept = null; }, () => { if (kept === mine) kept = null; }); // a failure, or nothing there yet, is asked again
  return mine.docs;
}

/** Every transaction with since ≤ ts < until, from the archive where it reaches and live for the rest. Oldest first. */
export async function loadTxRows(since: number, until = Infinity): Promise<ArchiveRow[]> {
  let docs: ArchiveDoc[] = [];
  try { docs = await archiveDocs(since); }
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

export const fetchTxArchiveRefs = async () => { forgetTxArchive(); return (await getDocs(collection(db, 'txArchive'))).docs.map((d) => d.ref); };

// Packs `txs` into half-month documents and reads history back from them — what and why: src/utils/txArchive.ts. Called by the nightly jobs that need months of
// history (recompute-usage-stats.mjs, compute-dispensed-monthly.mjs). Everything it logs is counts only: this log is public.
import { loadAppModule } from './auto-par.mjs';

/** Every transaction since `since`, oldest first, as { id, type, medId, name, qty, reportedQty, ts, … } — bringing the archive up to date on the way. */
async function fromArchive(db, since, now) {
  const A = await loadAppModule('src/utils/txArchive.ts');
  const txs = db.collection('txs');
  const read = async (from, to) => {
    let q = txs.where('ts', '>=', from); if (to !== Infinity) q = q.where('ts', '<', to);
    const docs = (await q.get()).docs; reads += docs.length;
    return { n: docs.length, rows: docs.map((d) => A.archiveRowOf(d.id, d.data())).filter(Boolean) };
  };
  let reads = 0, kept = 0, extended = 0, rebuilt = 0;
  const have = new Map((await db.collection('txArchive').where('to', '>', since).get()).docs.map((d) => [d.id, d.data()]));
  const docs = [];
  for (const p of A.archivePeriods(since, now)) {
    const to = Math.min(p.to, now - A.ARCHIVE_LAG_MS);
    if (to <= p.from) continue;
    const cur = have.get(p.id);
    let next = null; // n counts the stored documents, a malformed one included, so that it can be compared with the count above
    if (cur && cur.from === p.from && cur.to > p.from) {
      // a row deleted or written late shows up as a different count: rebuild that document
      const n = (await txs.where('ts', '>=', p.from).where('ts', '<', cur.to).count().get()).data().count;
      if (n === cur.n) {
        if (cur.to >= to) { docs.push(cur); kept++; continue; }
        const more = await read(cur.to, to);
        next = { n: cur.n + more.n, rows: [...A.decodeRows(cur.rows), ...more.rows] }; extended++;
      }
    }
    if (!next) { next = await read(p.from, to); rebuilt++; }
    const doc = { from: p.from, to, n: next.n, builtAt: now, rows: A.encodeRows(next.rows) };
    if (Buffer.byteLength(doc.rows) > A.ARCHIVE_MAX_BYTES) continue; // too large for one document: this stretch stays live
    await db.collection('txArchive').doc(p.id).set(doc);
    docs.push(doc);
  }
  const { rows, gaps } = A.stitchArchive(docs, since);
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const g of gaps) for (const r of (await read(g.from, g.to)).rows) byId.set(r.id, r);
  console.log(`History: ${byId.size} rows; archive documents ${kept} kept, ${extended} extended, ${rebuilt} built; ${reads} rows read.`);
  return [...byId.values()].sort((a, b) => a.ts - b.ts);
}

/** The same rows without the archive, one read each: how it was done before, and what is left when the archive cannot be used. */
async function rowByRow(db, since) {
  return (await db.collection('txs').where('ts', '>=', since).get()).docs.map((d) => ({ ...d.data(), id: d.id }));
}
export async function loadTxRows(db, since, now = Date.now()) {
  try { return await fromArchive(db, since, now); }
  catch (err) { console.error('History archive not usable, reading row by row:', err); return rowByRow(db, since); }
}

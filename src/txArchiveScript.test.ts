// @vitest-environment node
// scripts/tx-archive.mjs against an in-memory Firestore that counts what it reads.
import { describe, it, expect, vi } from 'vitest';

for (const k of ['localStorage', 'sessionStorage']) if (!(k in globalThis)) (globalThis as unknown as Record<string, unknown>)[k] = { clear: () => undefined };
type Doc = Record<string, unknown>;
const DAY = 86400000, NOW = Date.parse('2026-12-26T05:00:00+07:00');

function fakeDb(txs: Record<string, Doc>) {
  const store: Record<string, Record<string, Doc>> = { txs, txArchive: {} };
  const seen = { txs: 0, writes: 0 };
  const q = (c: string, f: ((d: Doc) => boolean)[]) => {
    const hit = () => Object.entries(store[c]!).filter(([, d]) => f.every((g) => g(d)));
    return {
      where: (k: string, op: string, v: number) => q(c, [...f, (d) => (op === '>=' ? (d[k] as number) >= v : op === '<' ? (d[k] as number) < v : (d[k] as number) > v)]),
      get: async () => { const h = hit(); if (c === 'txs') seen.txs += h.length; return { docs: h.map(([id, d]) => ({ id, data: () => d })) }; },
      count: () => ({ get: async () => ({ data: () => ({ count: hit().length }) }) }),
      doc: (id: string) => ({ set: async (d: Doc) => { seen.writes++; store[c]![id] = d; } }),
    };
  };
  return { db: { collection: (c: string) => q(c, []) }, store, seen };
}
const history = (): Record<string, Doc> => Object.fromEntries(Array.from({ length: 400 }, (_, i) => ['t' + i, { type: 'reconcile_hosxp', name: 'A', medId: 'a', qty: -1, ts: NOW - (i / 5) * DAY, by: 'someone' }])); // 80 days, 5 a day
const load = async () => ((await import(/* @vite-ignore */ process.cwd() + '/scripts/tx-archive.mjs')) as { loadTxRows: (db: unknown, since: number, now: number) => Promise<{ id: string; ts: number }[]> }).loadTxRows;
const idsSince = (h: Record<string, Doc>, since: number) => Object.entries(h).filter(([, d]) => (d.ts as number) >= since).sort((a, b) => (a[1].ts as number) - (b[1].ts as number)).map(([id]) => id);

describe('scripts/tx-archive.mjs', () => {
  it('gives exactly the rows a plain query gives; from the second night on it reads only the new ones', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const loadTxRows = await load(); const h = history(); const { db, seen, store } = fakeDb(h); const since = NOW - 60 * DAY;
    expect((await loadTxRows(db, since, NOW)).map((r) => r.id)).toEqual(idsSince(h, since));
    expect(JSON.stringify(store.txArchive)).not.toContain('someone');
    for (let i = 0; i < 6; i++) h['new' + i] = { type: 'transfer_to_floor', name: 'A', medId: 'a', qty: 3, ts: NOW + i * 3600000 };
    seen.txs = 0; seen.writes = 0;
    const next = NOW + DAY;
    expect((await loadTxRows(db, since + DAY, next)).map((r) => r.id)).toEqual(idsSince(h, since + DAY));
    expect(seen.txs).toBeLessThan(20); expect(seen.writes).toBe(1);
  }, 30000);
  it('a row deleted, or written late with an old time, is noticed the next night', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const loadTxRows = await load(); const h = history(); const { db } = fakeDb(h); const since = NOW - 60 * DAY;
    await loadTxRows(db, since, NOW);
    delete h.t100; h.late = { type: 'count', name: 'A', medId: 'a', qty: 1, ts: NOW - 40 * DAY };  h.late2 = { type: 'count', name: 'A', medId: 'a', qty: 1, ts: NOW - 40 * DAY };
    expect((await loadTxRows(db, since, NOW)).map((r) => r.id).sort()).toEqual(idsSince(h, since).sort());
  }, 30000);
  it('a malformed row does not make it rebuild every night', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const loadTxRows = await load(); const h: Record<string, Doc> = { ...history(), bad: { type: 'count', qty: 'x', ts: NOW - 30 * DAY } }; const { db, seen } = fakeDb(h);
    await loadTxRows(db, NOW - 60 * DAY, NOW); seen.txs = 0;
    await loadTxRows(db, NOW - 60 * DAY, NOW); expect(seen.txs).toBeLessThan(10);
  }, 30000);
  it('falls back to plain reading when the archive cannot be used', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const loadTxRows = await load(); const h = history(); const { db } = fakeDb(h);
    const broken = { collection: (c: string) => { if (c === 'txArchive') throw new Error('no permission'); return db.collection(c); } };
    expect((await loadTxRows(broken, NOW - 10 * DAY, NOW))).toHaveLength(51);
  }, 30000);
});

// The packed history is downloaded once for several reports; what was written since is read every time.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeRows, type ArchiveRow } from '../../utils/txArchive';

const asked: string[] = [];
let packed: unknown[] = [], live: { id: string; row: object }[] = [], fail = false;
vi.mock('firebase/firestore', () => ({ collection: (_: unknown, n: string) => n, where: () => null, query: (n: string) => n }));
vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('./serverRead', () => {
  class NotFromServer extends Error {}
  return { NotFromServer, getDocs: async (n: string) => {
    asked.push(n); if (fail) throw new NotFromServer();
    return { docs: n === 'txArchive' ? packed.map((d) => ({ data: () => d })) : live.map((x) => ({ id: x.id, data: () => x.row })) };
  } };
});
import { forgetTxArchive, loadTxRows } from './txArchiveRepo';

const row = (id: string, ts: number): ArchiveRow => ({ id, type: 'count', name: 'X', qty: 1, ts });
beforeEach(() => { forgetTxArchive(); asked.length = 0; fail = false; packed = [{ from: 0, to: 100, n: 2, builtAt: 1, rows: encodeRows([row('a', 10), row('b', 50)]) }]; live = [{ id: 'c', row: { type: 'count', name: 'X', qty: 1, ts: 150 } }]; });
const ids = async (since: number) => (await loadTxRows(since)).map((r) => r.id).join();

describe('loadTxRows keeps the packed part', () => {
  it('takes the documents once, and always asks for what is newer', async () => {
    expect(await ids(5)).toBe('a,b,c');
    live = [...live, { id: 'd', row: { type: 'count', name: 'X', qty: 1, ts: 160 } }];
    expect(await ids(20)).toBe('b,c,d');
    expect(asked).toEqual(['txArchive', 'txs', 'txs']);
  });
  it('asks again for an earlier start, after ten minutes, and after a failure', async () => {
    await ids(20); await ids(5);
    expect(asked.filter((n) => n === 'txArchive')).toHaveLength(2);
    const at = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60000);
    await ids(5); at.mockRestore();
    expect(asked.filter((n) => n === 'txArchive')).toHaveLength(3);
    forgetTxArchive(); fail = true; await expect(loadTxRows(5)).rejects.toThrow();
    fail = false; expect(await ids(5)).toBe('a,b,c');
  });
});

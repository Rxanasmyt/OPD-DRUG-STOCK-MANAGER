import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sdk = vi.hoisted(() => ({ getDocs: vi.fn(), disableNetwork: vi.fn(async () => undefined), enableNetwork: vi.fn(async () => undefined) }));
vi.mock('firebase/firestore', () => ({ ...sdk, collection: vi.fn(), query: vi.fn((...a: unknown[]) => a), where: vi.fn() }));
vi.mock('../../firebase', () => ({ db: {} }));
import { getDocs, NotFromServer } from './serverRead';
import { loadTxRows } from './txArchiveRepo';
import { isLost } from '../../utils/sendOnce';

const answer = (fromCache: boolean, docs: unknown[] = []) => ({ docs, metadata: { fromCache } });
const q = {} as Parameters<typeof getDocs>[0];
const online = (v: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v);

describe('a query the server did not answer is a failure, never "nothing found"', () => {
  beforeEach(() => { vi.useFakeTimers(); sdk.getDocs.mockReset(); sdk.disableNetwork.mockClear(); sdk.enableNetwork.mockClear(); online(true); });
  afterEach(async () => { await vi.advanceTimersByTimeAsync(6000); vi.useRealTimers(); vi.restoreAllMocks(); });

  it('passes the server\'s answer on, an empty one too', async () => {
    sdk.getDocs.mockResolvedValue(answer(false));
    expect((await getDocs(q)).docs).toEqual([]); expect(sdk.getDocs).toHaveBeenCalledTimes(1); expect(sdk.disableNetwork).not.toHaveBeenCalled();
  });
  it('asks once more over a new connection when the device answered by itself', async () => {
    sdk.getDocs.mockResolvedValueOnce(answer(true)).mockResolvedValueOnce(answer(false, ['x']));
    expect((await getDocs(q)).docs).toEqual(['x']); expect(sdk.disableNetwork).toHaveBeenCalledTimes(1); expect(sdk.enableNetwork).toHaveBeenCalledTimes(1);
  });
  it('fails like a lost connection when that does not help, and at once when the phone knows it is offline', async () => {
    sdk.getDocs.mockResolvedValue(answer(true, ['stale']));
    const e = await getDocs(q).catch((x: unknown) => x); expect(e).toBeInstanceOf(NotFromServer); expect(isLost(e)).toBe(true);
    sdk.getDocs.mockClear(); online(false);
    await expect(getDocs(q)).rejects.toBeInstanceOf(NotFromServer); expect(sdk.getDocs).toHaveBeenCalledTimes(1);
  });
  it('several reads at once open the connection once', async () => {
    let n = 0; sdk.getDocs.mockImplementation(async () => answer(n++ < 3));
    await Promise.all([getDocs(q), getDocs(q), getDocs(q)]); expect(sdk.disableNetwork).toHaveBeenCalledTimes(1);
  });
  it('does not read months of rows one by one because the packed history could not be reached', async () => {
    online(false); sdk.getDocs.mockResolvedValue(answer(true));
    await expect(loadTxRows(0)).rejects.toBeInstanceOf(NotFromServer); expect(sdk.getDocs).toHaveBeenCalledTimes(1);
  });
});

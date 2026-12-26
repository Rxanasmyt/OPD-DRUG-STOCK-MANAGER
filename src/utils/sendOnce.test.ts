import { describe, it, expect, vi } from 'vitest';
import { isLost, newKey, sendOnce } from './sendOnce';
import { TimeoutError } from './timeout';

const refused = () => Object.assign(new Error('no'), { code: 'permission-denied' });
describe('sendOnce', () => {
  it('sends again by itself while the connection is lost, and says so', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new TimeoutError()).mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'unavailable' })).mockResolvedValue('ok'), wait = vi.fn();
    await expect(sendOnce(fn, wait)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls.map((c) => c[0])).toEqual([true, false, true, false]);
  });
  it('gives up in the end instead of waiting for ever', async () => {
    const fn = vi.fn().mockRejectedValue(new TimeoutError());
    await expect(sendOnce(fn)).rejects.toBeInstanceOf(TimeoutError);
    expect(fn).toHaveBeenCalledTimes(3);
  });
  it('a refusal is tried once more only, a mistake in the data not at all', async () => {
    const fn = vi.fn().mockImplementation(() => Promise.reject(refused()));
    await expect(sendOnce(fn)).rejects.toMatchObject({ code: 'permission-denied' });
    expect(fn).toHaveBeenCalledTimes(2);
    const bad = vi.fn().mockRejectedValue(new Error('insufficient:ยา ก'));
    await expect(sendOnce(bad)).rejects.toThrow('insufficient');
    expect(bad).toHaveBeenCalledTimes(1);
  });
  it('keys can be quoted as "#id" in a note', () => {
    const k = new Set(Array.from({ length: 300 }, newKey));
    expect(k.size).toBe(300);
    for (const x of k) expect(x).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(isLost(refused())).toBe(false);
  });
});

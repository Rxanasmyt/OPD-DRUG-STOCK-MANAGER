import { afterEach, describe, expect, it, vi } from 'vitest';
import { SaveWatch } from './quiet';

afterEach(() => { vi.useRealTimers(); });
describe('SaveWatch', () => {
  it('waits while something is being saved and for the pause after it, but not for ever', async () => {
    vi.useFakeTimers();
    const w = new SaveWatch(); let went = false, saved = () => {};
    void w.track(new Promise<void>((r) => { saved = r; }));
    void w.quiet(25000).then(() => { went = true; });
    await vi.advanceTimersByTimeAsync(60000); expect(went).toBe(false); // still under way
    saved(); await vi.advanceTimersByTimeAsync(20000); expect(went).toBe(false);
    void w.track(Promise.resolve()); await vi.advanceTimersByTimeAsync(20000); expect(went).toBe(false); // the next drug of the walk
    await vi.advanceTimersByTimeAsync(7000); expect(went).toBe(true);
    went = false; void w.track(new Promise(() => {})); void w.quiet(25000).then(() => { went = true; });
    await vi.advanceTimersByTimeAsync(5 * 60000 + 2000); expect(went).toBe(true);
  });
  it('a refused save is over too, and does not hide its error', async () => {
    const w = new SaveWatch();
    await expect(w.track(Promise.reject(new Error('no')))).rejects.toThrow('no');
    await w.quiet(0);
  });
});

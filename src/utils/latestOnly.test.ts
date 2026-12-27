import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { latestOnly } from './latestOnly';

describe('latestOnly', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
  afterEach(() => vi.useRealTimers());
  const log: string[] = [];
  beforeEach(() => { log.length = 0; });
  const put = (x: string) => () => { log.push(x); };

  it('lets a single call through at once, and keeps only the newest of a burst per key', () => {
    const l = latestOnly(200);
    l.run('meds', put('m1')); expect(log).toEqual(['m1']);
    l.run('meds', put('m2')); l.run('txs', put('t1')); l.run('meds', put('m3')); l.run('txs', put('t2'));
    expect(log).toEqual(['m1']);
    vi.advanceTimersByTime(199); expect(log).toEqual(['m1']);
    vi.advanceTimersByTime(1); expect(log).toEqual(['m1', 'm3', 't2']);
    vi.advanceTimersByTime(200); l.run('meds', put('m4')); expect(log[log.length - 1]).toBe('m4'); // quiet again: at once
  });
  it('150 changes in three seconds are about fifteen redraws, and the last one always arrives', () => {
    const l = latestOnly(200);
    for (let i = 1; i <= 150; i++) { l.run('meds', put(String(i))); vi.advanceTimersByTime(20); }
    vi.advanceTimersByTime(200);
    expect(log.length).toBeLessThan(17); expect(log[log.length - 1]).toBe('150');
  });
  it('flush runs what waits now, stop drops it', () => {
    const l = latestOnly(200);
    l.run('a', put('1')); l.run('a', put('2')); l.flush(); expect(log).toEqual(['1', '2']);
    l.run('a', put('3')); l.stop(); vi.advanceTimersByTime(500); expect(log).toEqual(['1', '2']);
  });
});

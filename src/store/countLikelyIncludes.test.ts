import { describe, it, expect } from 'vitest';
import { countLikelyIncludes } from './selectors';
import type { Tx } from '../types';

const NOW = Date.parse('2026-12-24T14:00:00+07:00'), MIN = 60000;
const tx = (o: Partial<Tx>): Tx => ({ id: 'c1', type: 'count', name: 'A', medId: 'a', qty: 300, unit: 'เม็ด', by: 'x', ts: NOW - 30 * MIN, loc: 'floor', ...o } as Tx);
const none = new Set<string>();

describe('countLikelyIncludes — the goods were counted before the move was recorded', () => {
  it('asks when a count within two hours added about what is being refilled', () => {
    expect(countLikelyIncludes([tx({})], none, 'a', 'floor', 'transfer_to_floor', 300, NOW)?.id).toBe('c1');
    expect(countLikelyIncludes([tx({ qty: 275 })], none, 'a', 'floor', 'transfer_to_floor', 300, NOW)).not.toBeNull();
  });
  it('stays quiet for a smaller difference, an old, cancelled or other-place count, and after a later refill', () => {
    const q = (list: Tx[], cancelled = none) => countLikelyIncludes(list, cancelled, 'a', 'floor', 'transfer_to_floor', 300, NOW);
    expect(q([tx({ qty: 100 })])).toBeNull();
    expect(q([tx({ qty: -300 })])).toBeNull();
    expect(q([tx({ ts: NOW - 121 * MIN })])).toBeNull();
    expect(q([tx({ loc: 'substock' })])).toBeNull();
    expect(q([tx({})], new Set(['c1']))).toBeNull();
    expect(q([tx({}), tx({ id: 't', type: 'transfer_to_floor', ts: NOW - 5 * MIN })])).toBeNull();
    expect(q([tx({}), tx({ id: 'c2', qty: 0, ts: NOW - 5 * MIN })])).toBeNull(); // counted again since: the latest count decides
  });
  it('a receipt looks at the whole day, a refill at two hours', () => {
    const c = tx({ loc: 'substock', ts: NOW - 5 * 60 * MIN });
    expect(countLikelyIncludes([c], none, 'a', 'substock', 'receive_from_central', 300, NOW)).not.toBeNull();
    expect(countLikelyIncludes([tx({ loc: 'substock', ts: NOW - 20 * 60 * MIN })], none, 'a', 'substock', 'receive_from_central', 300, NOW)).toBeNull(); // yesterday
  });
});

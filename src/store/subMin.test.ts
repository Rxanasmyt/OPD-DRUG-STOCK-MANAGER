import { describe, it, expect } from 'vitest';
import { subMinOf, isBelowSubMin } from './selectors';
import type { Med } from '../types';

const med = (o: Partial<Med>): Med => ({
  id: 'm' as Med['id'], code: 'M', name: 'x', unit: 'เม็ด', dosageForm: '', price: 1, had: false, active: true,
  parSub: 1000, parFloor: 100, floor: 0, bin: 'A', used30: 0, usedPrev30: 0, volatility: 1, ...o,
} as Med);

describe('substock Min', () => {
  it('defaults to 50% of par substock, never 0 for a par ≥ 1', () => {
    expect(subMinOf(med({ parSub: 1000 }))).toBe(500);
    expect(subMinOf(med({ parSub: 1 }))).toBe(1);
    expect(subMinOf(med({ parSub: 0 }))).toBe(0);
  });
  it('honours a stored Min (even 0), but falls back when it exceeds par', () => {
    expect(subMinOf(med({ parSub: 1000, subMin: 300 }))).toBe(300);
    expect(subMinOf(med({ parSub: 1000, subMin: 0 }))).toBe(0);
    expect(subMinOf(med({ parSub: 1000, subMin: 5000 }))).toBe(500);
  });
  it('flags only below Min (not merely below par), only for a substock med that is not on hold', () => {
    const m = med({ parSub: 1000 });
    expect(isBelowSubMin(m, 800)).toBe(false); // below par, above Min → normal round, not an emergency
    expect(isBelowSubMin(m, 500)).toBe(false); // exactly at Min
    expect(isBelowSubMin(m, 499)).toBe(true);
    expect(isBelowSubMin(m, 0)).toBe(true);
    expect(isBelowSubMin(med({ parSub: 1000, noSubstock: true }), 0)).toBe(false);
    expect(isBelowSubMin(med({ parSub: 0 }), 0)).toBe(false);
    expect(isBelowSubMin(med({ parSub: 1000, outOfStockSince: Date.now() }), 0)).toBe(false);
  });
});

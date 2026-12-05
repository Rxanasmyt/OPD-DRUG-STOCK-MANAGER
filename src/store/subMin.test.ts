import { describe, it, expect } from 'vitest';
import { subMinOf, isBelowSubMin, isAwaitingDelivery, WH_LEAD_DAYS } from './selectors';
import type { Med } from '../types';

const med = (o: Partial<Med>): Med => ({
  id: 'm' as Med['id'], code: 'M', name: 'x', unit: 'เม็ด', dosageForm: '', price: 1, had: false, active: true,
  parSub: 1000, parFloor: 100, floor: 0, bin: 'A', used30: 0, usedPrev30: 0, volatility: 1, ...o,
} as Med);

describe('substock Min', () => {
  it('defaults to 40% of par substock, never 0 for a par ≥ 1', () => {
    expect(subMinOf(med({ parSub: 1000 }))).toBe(400);
    expect(subMinOf(med({ parSub: 100 }))).toBe(40);
    expect(subMinOf(med({ parSub: 10 }))).toBe(4); // raw 4 (< 10 → step 1)
    expect(subMinOf(med({ parSub: 1 }))).toBe(1);
    expect(subMinOf(med({ parSub: 0 }))).toBe(0);
  });
  it('honours a stored Min (even 0), but falls back when it exceeds par', () => {
    expect(subMinOf(med({ parSub: 1000, subMin: 300 }))).toBe(300);
    expect(subMinOf(med({ parSub: 1000, subMin: 0 }))).toBe(0);
    expect(subMinOf(med({ parSub: 1000, subMin: 5000 }))).toBe(400);
  });
  it('flags only below Min (not merely below par), only for a substock med that is not on hold', () => {
    const m = med({ parSub: 1000 });
    expect(isBelowSubMin(m, 800)).toBe(false); // below par, above Min → normal round, not an emergency
    expect(isBelowSubMin(m, 400)).toBe(false); // exactly at Min
    expect(isBelowSubMin(m, 399)).toBe(true);
    expect(isBelowSubMin(m, 0)).toBe(true);
    expect(isBelowSubMin(med({ parSub: 1000, noSubstock: true }), 0)).toBe(false);
    expect(isBelowSubMin(med({ parSub: 0 }), 0)).toBe(false);
    expect(isBelowSubMin(med({ parSub: 1000, outOfStockSince: Date.now() }), 0)).toBe(false);
  });
});

describe('awaiting delivery (par 21 d · round every 14 d · delivery ≈ 7 d after the request)', () => {
  const NOW = Date.UTC(2026, 11, 5);
  const D = 86400000;
  it('is awaiting for WH_LEAD_DAYS + 2 days after the requisition was printed, then overdue', () => {
    expect(WH_LEAD_DAYS).toBe(7);
    expect(isAwaitingDelivery(NOW - 1 * D, NOW)).toBe(true);
    expect(isAwaitingDelivery(NOW - 8.9 * D, NOW)).toBe(true);
    expect(isAwaitingDelivery(NOW - 9 * D, NOW)).toBe(false); // overdue → 🚨 again
    expect(isAwaitingDelivery(NOW - 20 * D, NOW)).toBe(false);
  });
  it('is not awaiting when the drug was never requested (or a clock-skewed future stamp)', () => {
    expect(isAwaitingDelivery(undefined, NOW)).toBe(false);
    expect(isAwaitingDelivery(NOW + D, NOW)).toBe(false);
  });
});

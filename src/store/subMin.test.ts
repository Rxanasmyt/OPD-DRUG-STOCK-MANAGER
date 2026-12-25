import { describe, it, expect } from 'vitest';
import { subMinOf, isBelowSubMin, isAwaitingDelivery, isAwaitingRequest, isDeliveryOverdue, whOutstanding, whLeadStatsOf, whLeadDaysOf, recommendedSubCoverDays, preGapLevelOf, needsPreGapTopUp, isPreGapDay, WH_LEAD_DAYS } from './selectors';
import type { Med } from '../types';

const med = (o: Partial<Med>): Med => ({
  id: 'm' as Med['id'], code: 'M', name: 'x', unit: 'เม็ด', dosageForm: '', price: 1, had: false, active: true,
  parSub: 1000, parFloor: 100, floor: 0, bin: 'A', used30: 0, usedPrev30: 0, volatility: 1, ...o,
} as Med);

describe('substock Min', () => {
  it('defaults to 40% of par substock, never 0 for a par ≥ 1', () => {
    // a small shelf (Max 2 → shelf Min 1), so only the 40 % rule is in play here
    expect(subMinOf(med({ parSub: 1000, parFloor: 2 }))).toBe(400);
    expect(subMinOf(med({ parSub: 100, parFloor: 2 }))).toBe(40);
    expect(subMinOf(med({ parSub: 10, parFloor: 2 }))).toBe(4); // raw 4 (< 10 → step 1)
    expect(subMinOf(med({ parSub: 1, parFloor: 2 }))).toBe(1);
    expect(subMinOf(med({ parSub: 0, parFloor: 2 }))).toBe(0);
  });
  it('is never below the shelf\'s own Min (live audit: 8 lumpy drugs had substock Min < shelf Min), but stays below par', () => {
    expect(subMinOf(med({ parSub: 180, parFloor: 150, floorMin: 126 }))).toBe(126); // 40 % would be 70
    expect(subMinOf(med({ parSub: 130, parFloor: 130, floorMin: 129 }))).toBe(129);
    expect(subMinOf(med({ parSub: 100, parFloor: 200, floorMin: 150 }))).toBe(99);  // never reaches par
    expect(subMinOf(med({ parSub: 180, parFloor: 150, floorMin: 126, noSubstock: true }))).toBe(70); // no substock stage → plain 40 %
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

describe('requisition vs receipt (ขอ / รับ / ค้างส่ง)', () => {
  const NOW = Date.UTC(2026, 11, 5);
  const D = 86400000;
  const line = (daysAgo: number, qty: number, received: number) => ({ printedAt: NOW - daysAgo * D, qty, received });
  it('outstanding = asked − received, never negative', () => {
    expect(whOutstanding(line(1, 500, 300))).toBe(200);
    expect(whOutstanding(line(1, 500, 500))).toBe(0);
    expect(whOutstanding(line(1, 500, 700))).toBe(0);
    expect(whOutstanding(undefined)).toBe(0);
  });
  it('awaiting only while something is owed AND inside the 9-day window; overdue after it', () => {
    expect(isAwaitingRequest(line(3, 500, 300), NOW)).toBe(true);
    expect(isDeliveryOverdue(line(3, 500, 300), NOW)).toBe(false);
    expect(isAwaitingRequest(line(12, 500, 300), NOW)).toBe(false);
    expect(isDeliveryOverdue(line(12, 500, 300), NOW)).toBe(true);
    // received in full: neither awaited nor overdue
    expect(isAwaitingRequest(line(3, 500, 500), NOW)).toBe(false);
    expect(isDeliveryOverdue(line(12, 500, 500), NOW)).toBe(false);
  });
});

describe('measured warehouse lead time', () => {
  it('stats ignore junk, need ≥ 3 samples to override the told 7 days, and use p90', () => {
    expect(whLeadStatsOf([])).toBeNull();
    expect(whLeadStatsOf([0, -1, NaN, 99])).toBeNull();
    expect(whLeadDaysOf(whLeadStatsOf([5, 6]))).toBe(WH_LEAD_DAYS); // too few → the told 7
    const st = whLeadStatsOf([6, 7, 7, 8, 9, 10, 7, 6, 8, 14])!;
    expect(st.n).toBe(10);
    expect(st.max).toBe(14);
    expect(st.p90).toBe(10); // 9th of 10 sorted values
    expect(whLeadDaysOf(st)).toBe(10);
  });
  it('the awaiting / overdue window follows the measured lead (+2 days slack)', () => {
    const NOW = Date.UTC(2026, 11, 5); const D = 86400000;
    const r = { printedAt: NOW - 11 * D, qty: 100, received: 0 };
    expect(isDeliveryOverdue(r, NOW)).toBe(true);        // with the told 7 → 9-day window: overdue
    expect(isDeliveryOverdue(r, NOW, 10)).toBe(false);   // this warehouse really takes ~10 days → 12-day window
    expect(isAwaitingRequest(r, NOW, 10)).toBe(true);
    expect(isDeliveryOverdue({ ...r, printedAt: NOW - 13 * D }, NOW, 10)).toBe(true);
  });
  it('recommended par cover = review period + the slow delivery (p90)', () => {
    expect(recommendedSubCoverDays(14, null)).toBe(21);
    expect(recommendedSubCoverDays(14, whLeadStatsOf([6, 7, 7, 8, 9, 10, 7, 6, 8, 14]))).toBe(24);
  });
});

describe('เติมก่อนหยุด (pre-gap top-up)', () => {
  const m = (parFloor: number, floor: number, extra: Record<string, unknown> = {}) => ({ ...med({}), parFloor, floor, ...extra }) as Med;
  it('level is 85% of Max rounded up; a shelf under it needs top-up', () => {
    expect(preGapLevelOf(m(100, 0))).toBe(85);
    expect(preGapLevelOf(m(3, 0))).toBe(3);
    expect(needsPreGapTopUp(m(100, 84))).toBe(true);
    expect(needsPreGapTopUp(m(100, 85))).toBe(false);
    expect(needsPreGapTopUp(m(100, 0))).toBe(true);
  });
  it('never for a med with no substock stage, on supplier hold, or without a Max', () => {
    expect(needsPreGapTopUp(m(100, 10, { noSubstock: true }))).toBe(false);
    expect(needsPreGapTopUp(m(100, 10, { outOfStockSince: Date.now() }))).toBe(false);
    expect(needsPreGapTopUp(m(0, 0))).toBe(false);
  });
  it('Friday in Bangkok (even late evening UTC-wise) is the pre-gap day; other days are not', () => {
    expect(isPreGapDay(Date.UTC(2026, 11, 4, 2))).toBe(true);   // Fri 09:00 Bangkok
    expect(isPreGapDay(Date.UTC(2026, 11, 4, 17))).toBe(false); // Sat 00:00 Bangkok (Fri 17:00 UTC) → already Saturday there
    expect(isPreGapDay(Date.UTC(2026, 11, 3, 18))).toBe(true);  // Fri 01:00 Bangkok (Thu 18:00 UTC)
    expect(isPreGapDay(Date.UTC(2026, 11, 2, 2))).toBe(false);  // Wed
  });
  it('the eve of a national holiday is one too; the holiday itself is not', () => {
    expect(isPreGapDay(Date.UTC(2026, 11, 30, 2))).toBe(true);  // Wed 30 Dec: closed until Mon 4 Jan
    expect(isPreGapDay(Date.UTC(2026, 11, 31, 2))).toBe(false);
    expect(isPreGapDay(Date.UTC(2027, 0, 1, 2))).toBe(false);   // a Friday, but nobody refills today
  });
});

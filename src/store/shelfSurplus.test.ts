import { describe, it, expect } from 'vitest';
import { shelfSurplus, subSupplyOf, needsWarehouseRequest, isBelowSubMin } from './selectors';
import type { Med } from '../types';

const m = (o: Partial<Med>) => ({ id: 'x', name: 'X', unit: 'เม็ด', active: true, noSubstock: false, parFloor: 90, floorMin: 45, parSub: 130, floor: 90, used30: 90, usedPrev30: 0, ...o }) as unknown as Med;

describe('shelf surplus counts as substock supply for the warehouse request', () => {
  it('surplus is the shelf stock above Max, only for a drug with a substock stage', () => {
    expect(shelfSurplus(m({ floor: 560 }))).toBe(470);
    expect(shelfSurplus(m({ floor: 60 }))).toBe(0);
    expect(shelfSurplus(m({ floor: 560, noSubstock: true }))).toBe(0);
    expect(shelfSurplus(m({ floor: 560, parFloor: 0 }))).toBe(0);
    expect(subSupplyOf(m({ floor: 560 }), 10)).toBe(480);
  });
  it('an empty substock with a heavy shelf is neither "needs request" nor "below Min" — a really empty one still is', () => {
    const heavy = m({ floor: 560 });
    expect(needsWarehouseRequest(heavy, 0)).toBe(false);
    expect(isBelowSubMin(heavy, 0)).toBe(false);
    const empty = m({ floor: 60 });
    expect(needsWarehouseRequest(empty, 0)).toBe(true);
    expect(isBelowSubMin(empty, 0)).toBe(true);
  });
  it('partial: the surplus lowers what is missing but does not hide a real shortfall', () => {
    const some = m({ floor: 130 }); // surplus 40 → supply 40 < Min 52 and < par 130
    expect(needsWarehouseRequest(some, 0)).toBe(true);
    expect(isBelowSubMin(some, 0)).toBe(true);
    expect(isBelowSubMin(some, 20)).toBe(false); // 60 ≥ Min 52
  });
});

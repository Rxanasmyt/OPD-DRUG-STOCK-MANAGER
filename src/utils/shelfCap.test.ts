// The shelf place of a drug holds less than the app suggests (owner's report, Jan 2027: "ให้แอปแนะนำ 20 กล่อง แต่ชั้นจุแค่ 10"): once somebody said it is full, nothing above that is suggested.
import { describe, expect, it } from 'vitest';
import { shelfMaxOf, shelfMinOf, shelfParOf, smallShelfDays, wantTransferQty } from '../store/selectors';
import type { Med } from '../types';

const med = (p: Partial<Med> = {}): Med => ({ id: 'm', code: 'MED-1', name: 'Testolol', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, bin: 'A1', parSub: 5000, parFloor: 2000, floorMin: 1000, floor: 100, used30: 3000, usedPrev30: 3000, volatility: 1, packSize: 100, ...p }) as Med;

describe('shelf capacity', () => {
  it('without one nothing changes; above Max it does not matter', () => {
    expect(shelfParOf(med())).toEqual(shelfParOf(med({ shelfCap: 2000 }))); expect(wantTransferQty(med())).toBe(1900);
    expect(shelfMaxOf(med({ shelfCap: 9999 }))).toBe(2000); expect(wantTransferQty(med({ shelfCap: 9999 }))).toBe(1900);
  });
  it('limits Max, the suggestion and the Min of today, not what is stored', () => {
    const m = med({ shelfCap: 1000 });
    expect([shelfMinOf(m), shelfMaxOf(m)]).toEqual([700, 1000]); expect(wantTransferQty(m)).toBe(900); expect(m.parFloor).toBe(2000);
  });
  it('more than the capacity standing there proves that it holds more', () => { expect(shelfMaxOf(med({ shelfCap: 1000, floor: 1300 }))).toBe(1300); });
  it('whatever the numbers, a shelf below Min gets something, and never more than fits', () => {
    for (const packSize of [undefined, 1, 10, 28, 30, 100, 500, 1000]) for (const cap of [1, 5, 30, 50, 120, 250, 999, 1500]) for (const parFloor of [1, 10, 90, 400, 2000]) for (let floor = 0; floor <= cap; floor += Math.max(1, Math.floor(cap / 13))) {
      const m = med({ packSize, shelfCap: cap, parFloor, floorMin: Math.floor(parFloor / 2), floor } as Partial<Med>), q = wantTransferQty(m);
      expect(floor + q, JSON.stringify({ packSize, cap, parFloor, floor })).toBeLessThanOrEqual(Math.max(cap, floor));
      if (floor < shelfMinOf(m)) expect(q, 'nothing fits ' + JSON.stringify({ packSize, cap, parFloor, floor })).toBeGreaterThan(0);
      expect(q % 1).toBe(0); expect(shelfMinOf(m)).toBeLessThanOrEqual(shelfMaxOf(m));
    }
  });
  it('says when a full place does not last one and a half busy days', () => {
    expect(smallShelfDays(med({ shelfCap: 250, peakDayP90Qty: 250 } as Partial<Med>))).toBe(1);
    expect(smallShelfDays(med({ shelfCap: 1000, peakDayP90Qty: 250 } as Partial<Med>))).toBeNull(); expect(smallShelfDays(med({ peakDayP90Qty: 9000 } as Partial<Med>))).toBeNull();
  });
});

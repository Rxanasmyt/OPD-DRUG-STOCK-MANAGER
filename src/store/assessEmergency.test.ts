import { describe, it, expect } from 'vitest';
import { assessEmergency } from './selectors';
import type { Med } from '../types';

// used30 300, no previous month → 10 units per calendar day; substock-backed
const m = (o: Partial<Med> = {}) => ({ id: 'x', name: 'X', unit: 'เม็ด', active: true, noSubstock: false, parFloor: 50, parSub: 300, floor: 0, used30: 300, usedPrev30: 0, ...o }) as unknown as Med;
const WED_9_DEC = Date.parse('2026-12-09T03:00:00Z'); // 10:00 Bangkok, between rounds (next round Mon 14 Dec)
const MON_14_DEC = Date.parse('2026-12-14T01:00:00Z');

describe('assessEmergency — will the stock on hand last until the next delivery lands?', () => {
  it('between rounds: horizon = next round + 7 days; emergency only when on-hand < the use until then', () => {
    const a = assessEmergency(m({ floor: 10 }), 100, { now: WED_9_DEC });   // 110 on hand = 11 days
    expect(a).toMatchObject({ horizonDays: 12, arrivalIso: '2026-12-21', basis: 'next-round', daysLeft: 11, emergency: true }); // 110 < 120
    expect(assessEmergency(m({ floor: 20 }), 100, { now: WED_9_DEC }).emergency).toBe(false); // 120 ≥ 120 — lasts exactly until it lands
  });
  it('a stock under 40 % of par is NOT an emergency when it lasts until the delivery (the old rule said 🚨)', () => {
    const a = assessEmergency(m({ floor: 50 }), 100, { now: MON_14_DEC }); // substock 100 < Min 120, but 150 on hand vs 7 × 10 = 70
    expect(a).toMatchObject({ horizonDays: 7, emergency: false });
  });
  it('already ordered: only has to last until that delivery', () => {
    const request = { printedAt: WED_9_DEC - 4 * 86400000, qty: 300, received: 0 }; // printed 5 Dec → lands 12 Dec
    const a = assessEmergency(m({ floor: 10 }), 40, { now: WED_9_DEC, request });
    expect(a).toMatchObject({ basis: 'ordered', horizonDays: 3, emergency: false }); // 50 ≥ 39
  });
  it('no usage statistics: falls back to the substock Min, unless already ordered', () => {
    expect(assessEmergency(m({ used30: 0 }), 0, { now: WED_9_DEC })).toMatchObject({ basis: 'no-usage', emergency: true });
    expect(assessEmergency(m({ used30: 0 }), 200, { now: WED_9_DEC }).emergency).toBe(false);
  });
  it('a drug on a supplier stock-hold is never an emergency requisition', () => {
    expect(assessEmergency(m({ outOfStockSince: WED_9_DEC } as Partial<Med>), 0, { now: WED_9_DEC }).emergency).toBe(false);
  });
});

describe('assessEmergency — how much to ask for in an emergency', () => {
  it('enough to reach the regular delivery AFTER the next one at today\'s rate, not just "up to par"', () => {
    // Wed 9 Dec: next round Mon 14 Dec → lands 21 Dec; the round after (Mon 4 Jan — Fri 1 Jan is New Year's Day) → lands 11 Jan = 33 days at 10/day = 330
    const a = assessEmergency(m({ floor: 10, parSub: 120 }), 50, { now: WED_9_DEC });
    expect(a.emergency).toBe(true);
    expect(a.emergencyQty).toBe(330 - 60);
    expect(a.emergencyQty).toBeGreaterThan(120 - 50); // the old "up to par" figure
  });
  it('never less than topping the substock up to par; rounded up to whole boxes; 0 when not an emergency', () => {
    expect(assessEmergency(m({ floor: 10, parSub: 2000 }), 50, { now: WED_9_DEC }).emergencyQty).toBe(1950);
    expect(assessEmergency(m({ floor: 10, parSub: 120, packSize: 100 } as Partial<Med>), 50, { now: WED_9_DEC }).emergencyQty).toBe(300);
    expect(assessEmergency(m({ floor: 200 }), 150, { now: WED_9_DEC }).emergencyQty).toBe(0);
  });
});

describe('assessEmergency — drugs with no substock (received straight onto the shelf)', () => {
  it('are assessed on their shelf stock and get an emergency quantity (they used to be skipped)', () => {
    const a = assessEmergency(m({ noSubstock: true, floor: 60, parFloor: 400, parSub: 0 }), 0, { now: WED_9_DEC }); // 6 days on the shelf, delivery in 12
    expect(a.emergency).toBe(true);
    expect(a.emergencyQty).toBe(Math.max(330 - 60, 400 - 60));
    expect(assessEmergency(m({ noSubstock: true, floor: 200, parFloor: 400, parSub: 0 }), 0, { now: WED_9_DEC }).emergency).toBe(false);
  });
  it('what is still left in the substock counts, now that the refill card can take it up: nothing is asked for that lies in the next room; counted as 0, it is an emergency again', () => {
    const d = m({ noSubstock: true, floor: 60, parFloor: 400, parSub: 0 });
    expect(assessEmergency(d, 500, { now: WED_9_DEC })).toMatchObject({ emergency: false });
    expect(assessEmergency(d, 30, { now: WED_9_DEC })).toMatchObject({ emergency: true, emergencyQty: 400 - 90 });
    expect(assessEmergency(d, 0, { now: WED_9_DEC }).emergency).toBe(true);
  });
});

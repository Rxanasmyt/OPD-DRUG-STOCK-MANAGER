import { describe, expect, it } from 'vitest';
import { comingWeekdays, dayFactor, dayProfileOf, plainWeekdays, weekdayProfile } from './dayPar';
import { busyDayAhead, needsPreGapTopUp, shelfMaxOf, shelfMinOf, shelfParFor, shelfParOf, shelfRoomOf, suggestedChange, wantTransferQty } from '../store/selectors';
import type { Med } from '../types';
import { assessCount } from './entryGuard';

/** 12 plain weeks, Mon 2026-08-31 on. */
const days: string[] = [];
for (let w = 0; w < 12; w++) for (let d = 0; d < 5; d++) days.push(new Date(Date.UTC(2026, 7, 31 + w * 7 + d)).toISOString().slice(0, 10));
const wd = (i: number) => (i % 5) + 1;
const at = (iso: string) => Date.parse(iso + 'T03:00:00Z');
const thursday = { p: [0.5, 0.5, 0.5, 3, 0.5], q: [10, 10, 10, 60, 10], cover: 4 };
const med = (o: Partial<Med> = {}): Med => ({ id: 'm1', name: 'ยาทดสอบ', unit: 'เม็ด', active: true, floor: 50, parFloor: 100, floorMin: 60, parSub: 500, used30: 400, usedPrev30: 400, volatility: 1, price: 1,
  parForecast: { cls: 'B', min: 70, max: [60, 70, 85, 100], rate: 20, sd: 20, z: 1.5, cycle: { w: 17, need: 450, own: 0 }, days: 60, wd: thursday }, ...o } as unknown as Med);

describe('weekday profile', () => {
  it('finds the clinic day and keeps the average at 1', () => {
    const w = weekdayProfile(days.map((_, i) => (wd(i) === 4 ? 60 : 10) + (i % 3)), days)!;
    expect(w.p.indexOf(Math.max(...w.p))).toBe(3);
    expect(w.q[3]!).toBeGreaterThan(59);
    expect(w.p.reduce((a, b) => a + b, 0) / 5).toBeCloseTo(1, 1);
  });
  it('is silent for steady use, one freak day, too few weeks and a drug never used', () => {
    expect(weekdayProfile(days.map((_, i) => 20 + ((i * 7) % 11)), days)).toBeNull();
    expect(weekdayProfile(days.map((_, i) => (i === 23 ? 5000 : 20 + ((i * 7) % 11))), days)).toBeNull();
    expect(weekdayProfile(days.map((_, i) => (wd(i) === 4 ? 22 : 20)), days)).toBeNull(); // a real but trifling difference
    expect(weekdayProfile(days.slice(0, 15).map((_, i) => (wd(i) === 4 ? 60 : 10)), days.slice(0, 15))).toBeNull();
    expect(weekdayProfile(days.map(() => 0), days)).toBeNull();
  });
  it('refuses a malformed stored profile', () => {
    for (const v of [null, 1, {}, { p: [1], q: [1], cover: 4 }, { ...thursday, p: [1, 1, 1, NaN, 1] }, { ...thursday, cover: 0 }]) expect(dayProfileOf(v)).toBeNull();
  });
  it('counts working days ahead: weekends and public holidays are skipped', () => {
    expect(comingWeekdays('2026-11-11', 4)).toEqual([3, 4, 5, 1]);
    expect(comingWeekdays('2026-11-14', 2)).toEqual([1, 2]); // Saturday
    expect(comingWeekdays('2026-12-30', 2)).toEqual([3, 1]); // 31 Dec and 1 Jan are holidays
    expect(plainWeekdays(4, 4)).toEqual([4, 5, 1, 2]);
    expect(dayFactor([0, 0, 0, 5, 0], [4])).toBe(2);
    expect(dayFactor([0, 0, 0, 5, 0], [1])).toBe(0.4);
  });
});

describe('shelf Min/Max of the day', () => {
  it('rises on the eve of the clinic, falls once it is over, and Min stays below Max', () => {
    const on = (iso: string) => shelfParOf(med(), at(iso));
    const mon = on('2026-11-09'), wed = on('2026-11-11'), thu = on('2026-11-12'), fri = on('2026-11-13');
    expect(wed.min).toBeGreaterThan(mon.min);
    expect(thu.min).toBeGreaterThan(60);
    expect(fri.min).toBeLessThan(60);
    expect(fri.max).toBeLessThan(100); // Fri Mon Tue Wed: no Thursday among them
    for (const wk of [1, 2, 3, 4, 5]) { const p = shelfParFor(med(), (n) => plainWeekdays(wk, n)); expect(p.min).toBeLessThan(p.max); expect(p.min).toBeGreaterThan(0); }
  });
  it('leaves the week\'s figures alone when locked, without a substock, without a pattern or on a tiny shelf', () => {
    const wed = at('2026-11-11'), none = med(); none.parForecast = { ...none.parForecast!, wd: undefined as never };
    for (const m of [med({ parLocked: true }), med({ noSubstock: true }), none, med({ parFloor: 3, floorMin: 1 })]) expect(shelfParOf(m, wed)).toEqual({ min: m.floorMin, max: m.parFloor, byDay: false });
    expect(shelfMinOf(med({ floorMin: 0 }), wed)).toBe(0); // "never flag" stays
  });
  it('keeps Min well under a Max that came down on its own', () => {
    const p = [0.06, 1.01, 1.82, 0.73, 1.37], m = med({ parFloor: 1096, floorMin: 742, packSize: 30, parForecast: { ...med().parForecast!, min: 742, wd: { p, q: p, cover: 3 } } });
    const thu = shelfParFor(m, (n) => plainWeekdays(4, n));
    expect(thu.max).toBeLessThan(900);
    expect(thu.min).toBeLessThanOrEqual(Math.floor(thu.max * 0.7));
  });
  it('a shelf rightly filled for the clinic day is not taken for a substock count', () => {
    const m = med({ floorMin: 40 }), eve = shelfMaxOf(m, at('2026-11-11'));
    expect(shelfRoomOf(m)).toBeGreaterThanOrEqual(eve);
    const m2 = med({ parForecast: { ...med().parForecast!, wd: { p: [0.1, 0.1, 0.1, 4.6, 0.1], q: [1, 1, 1, 46, 1], cover: 2 } } }), full = shelfMaxOf(m2, at('2026-11-11'));
    expect(full).toBeGreaterThan(150);
    const over = (par: number) => assessCount({ name: 'x', unit: 'เม็ด', scope: 'floor', counted: full, system: full - 5, other: 0, par }).some((f) => f.code === 'over_shelf');
    expect(over(m2.parFloor)).toBe(true); // what it said against the week's Max
    expect(over(shelfRoomOf(m2))).toBe(false);
    expect(shelfRoomOf(med({ parLocked: true }))).toBe(100);
  });
  it('still holds one ordinary big prescription on a light day, in whole boxes', () => {
    expect(shelfMaxOf(med({ peakDayP90Qty: 90 }), at('2026-11-13'))).toBeGreaterThanOrEqual(90);
    expect(shelfMaxOf(med({ packSize: 10 }), at('2026-11-13')) % 10).toBe(0);
  });
  it('drives the refill but not the setting', () => {
    const m = med({ floor: 65 });
    expect(m.floor < shelfMinOf(m, at('2026-11-11'))).toBe(true);
    expect(m.floor < shelfMinOf(m, at('2026-11-13'))).toBe(false);
    const { wd: _wd, ...plain } = m.parForecast!;
    expect(suggestedChange(m, 4, 24)).toEqual(suggestedChange({ ...m, parForecast: plain }, 4, 24));
    expect(wantTransferQty(m)).toBeGreaterThanOrEqual(0);
    expect(needsPreGapTopUp(med({ floor: 0 }))).toBe(true);
  });
  it('names the busy day on the day before and on the day itself', () => {
    expect(busyDayAhead(med(), at('2026-11-10'))).toBeNull();
    expect(busyDayAhead(med(), at('2026-11-11'))).toEqual({ in: 1, weekday: 4 });
    expect(busyDayAhead(med(), at('2026-11-12'))).toEqual({ in: 0, weekday: 4 });
    expect(busyDayAhead(med({ parLocked: true }), at('2026-11-12'))).toBeNull();
  });
});

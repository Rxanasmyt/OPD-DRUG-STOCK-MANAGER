import { describe, it, expect } from 'vitest';
import { autoParChange, autoParDataProblem, autoParDue, autoParRunOf, summarizeAutoPar, weekStart } from './autoPar';
import { parBreakdown } from '../store/selectors';
import type { Med } from '../types';

const windows = (perDay: number) => Array.from({ length: 20 }, (_, i) => perDay * (i + 1));
// 12 a business day → the formula wants Max 40-ish on the shelf and ~250 in the substock
const base = { id: 'x', name: 'x', active: true, floor: 0, volatility: 1, used30: 240, usedPrev30: 240, dispenseDays30: 20, demandP95ByWindow: windows(12) };
const want = parBreakdown({ ...base, parFloor: 0, parSub: 0 } as unknown as Med, 3, 24)!;
type Over = { [K in keyof Med]?: Med[K] | undefined };
const med = (o: Over = {}) => ({ ...base, parFloor: want.floor, floorMin: want.min, parSub: want.sub, ...o }) as unknown as Med;
const run = (o: Over = {}) => autoParChange(med(o), 3, 24);

describe('autoParChange', () => {
  it('leaves a drug that already matches, or is within the small weekly wobble', () => {
    expect(run()).toBeNull();
    expect(run({ parSub: Math.ceil(want.sub / 1.09) })).toBeNull(); // 9 % short
    expect(run({ parSub: Math.floor(want.sub / 0.8) })).toBeNull(); // 20 % over: comes down later, if it stays
  });
  it('up from 10 %, down from 25 %', () => {
    expect(run({ parSub: Math.floor(want.sub / 1.12) })!.after.parSub).toBe(want.sub);
    expect(run({ parSub: Math.ceil(want.sub / 0.7) })!.after.parSub).toBe(want.sub);
    expect(run({ parFloor: Math.floor(want.floor / 1.3), floorMin: 5 })!.after).toEqual({ floorMin: want.min, parFloor: want.floor, parSub: want.sub });
  });
  it('never more than double or half in one week', () => {
    const up = run({ parSub: Math.round(want.sub / 5) })!;
    expect(up.after.parSub).toBe(Math.round(want.sub / 5) * 2); expect(up.limited).toBe(true);
    const down = run({ parSub: want.sub * 5 })!;
    expect(down.after.parSub).toBe(Math.ceil(want.sub * 2.5)); expect(down.limited).toBe(true);
  });
  it('fills in a Max that was never set', () => { expect(run({ parFloor: 0, floorMin: undefined, parSub: 0 })!.after).toEqual({ floorMin: want.min, parFloor: want.floor, parSub: want.sub }); });
  it('leaves alone: locked, on stock-hold, switched off, never dispensed, too little history', () => {
    const off = { parSub: 1 };
    expect(run(off)).not.toBeNull();
    for (const o of [{ parLocked: true }, { outOfStockSince: 1 }, { active: false }, { used30: 0 }, { demandP95ByWindow: undefined }] as Over[]) expect(run({ ...off, ...o })).toBeNull();
  });
  it('a drug dispensed on a few days only may go up, not down', () => {
    expect(run({ dispenseDays30: 3, parSub: want.sub * 3 })).toBeNull();
    expect(run({ dispenseDays30: 3, parSub: Math.round(want.sub / 1.5) })!.after.parSub).toBe(want.sub);
  });
  it('always leaves a usable pair, whatever was stored before', () => {
    let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 4000; i++) {
      const k = Math.ceil(rnd() * 400), noSub = rnd() > 0.7;
      const m = med({ used30: Math.round(rnd() * 4000), usedPrev30: Math.round(rnd() * 4000), demandP95ByWindow: windows(k), demandDayP90: Math.round(k * rnd() * 2), parFloor: Math.round(rnd() * 900), floorMin: rnd() > 0.3 ? Math.round(rnd() * 900) : undefined, parSub: Math.round(rnd() * 6000), noSubstock: noSub, had: rnd() > 0.8 });
      const c = autoParChange(m, 3, 24); if (!c) continue;
      const a = c.after;
      expect(a.parFloor).toBeGreaterThan(0); expect(a.floorMin).toBeGreaterThan(0); expect(Number.isInteger(a.floorMin) && Number.isInteger(a.parFloor) && Number.isInteger(a.parSub)).toBe(true);
      if (a.parFloor > 1) expect(a.floorMin).toBeLessThan(a.parFloor);
      if (!noSub) expect(a.parSub).toBeGreaterThanOrEqual(a.parFloor); else expect(a.parSub).toBe(c.before.parSub);
    }
  });
});

describe('when it runs', () => {
  const at = (iso: string) => Date.parse(iso + ':00+07:00');
  it('once per week, first thing Monday, Bangkok time', () => {
    expect(weekStart(at('2026-12-28T00:30'))).toBe(at('2026-12-28T00:00'));
    expect(weekStart(at('2027-01-03T23:59'))).toBe(at('2026-12-28T00:00'));
    expect(autoParDue(undefined, at('2026-12-27T00:30'))).toBe(true);
    expect(autoParDue(at('2026-12-28T00:30'), at('2026-12-29T00:30'))).toBe(false);
    expect(autoParDue(at('2026-12-28T00:30'), at('2027-01-04T00:30'))).toBe(true);
    expect(autoParDue(at('2026-12-23T00:30'), at('2026-12-30T00:30'))).toBe(true); // Monday's run was lost
  });
  it('holds back while HOSxP files are missing: an unimported day looks like a day nothing was used', () => {
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
    const mon = at('2026-12-28T00:30');
    expect(autoParDataProblem(days, mon)).toBeNull();
    expect(autoParDataProblem(days.slice(0, 7), mon)).toBeNull(); // the latest are still to come
    expect(autoParDataProblem(days.slice(0, 6), mon)).toContain('4 จาก 10');
    expect(autoParDataProblem([], mon)).toContain('10 จาก 10');
  });
});

describe('the summary', () => {
  it('counts ups and downs by the Max that moved, and survives a round trip', () => {
    const c = [run({ parSub: Math.round(want.sub / 5) })!, run({ parSub: want.sub * 2 })!];
    const s = summarizeAutoPar(c, 5);
    expect(s).toEqual({ at: 5, changed: 2, up: 1, down: 1, limited: 1 });
    expect(autoParRunOf(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(autoParRunOf({ at: 1, problem: 'x' })).toEqual({ at: 1, changed: 0, up: 0, down: 0, limited: 0, problem: 'x' });
    for (const bad of [undefined, null, 5, {}, { at: 'x' }]) expect(autoParRunOf(bad)).toBeNull();
  });
});

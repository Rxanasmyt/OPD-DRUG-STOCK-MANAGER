import { describe, it, expect } from 'vitest';
import { parBreakdown, suggestPar } from './selectors';
import { demandDayP90, demandP95Long, DEMAND_LONG_WINDOW_MAX } from '../utils/demandWindows';
import type { Med } from '../types';

const m = (o: Partial<Med> = {}) => ({ id: 'x', name: 'X', unit: 'เม็ด', active: true, noSubstock: false, parFloor: 0, parSub: 0, floor: 0, used30: 200, usedPrev30: 0, volatility: 1, ...o }) as unknown as Med;

describe('demandDayP90 / demandP95Long', () => {
  it('P90 of one business day, zero days included; null under 20 days', () => {
    expect(demandDayP90(Array(19).fill(5))).toBeNull();
    const s = Array.from({ length: 20 }, (_, i) => i + 1); // 1..20 → P90 = 18.1 → 19
    expect(demandDayP90(s)).toBe(19);
    expect(demandDayP90(Array.from({ length: 20 }, (_, i) => (i % 2 ? 10 : 0)))).toBe(10); // a med used every other day keeps its zero days
  });
  it('the long figure needs ~3 months (60 business days) and covers windows 1…30', () => {
    expect(demandP95Long(Array(59).fill(10))).toBeNull();
    const l = demandP95Long(Array(60).fill(10))!;
    expect(l).toHaveLength(DEMAND_LONG_WINDOW_MAX);
    expect(l[16]).toBe(170);
  });
});

describe('suggestPar — P90 × cover days on a substock-backed shelf', () => {
  it('Max ≥ P90 × shelf days and Min ≥ P90 × 2 (below Max)', () => {
    const base = suggestPar(m(), 4, 24)!;
    const b = parBreakdown(m({ demandDayP90: 30 }), 4, 24)!;
    expect(base.floor).toBeLessThan(120);
    expect(b.floor).toBe(120);
    expect(b.floorDrivenBy).toBe('p90');
    expect(b.min).toBe(60);
    expect(b.sub).toBeGreaterThanOrEqual(b.floor);
  });
  it('a P90 below the formula never lowers Max or Min', () => {
    const a = suggestPar(m(), 4, 24)!, b = suggestPar(m({ demandDayP90: 1 }), 4, 24)!;
    expect(b).toEqual(a);
  });
  it('not applied to a no-substock shelf (P90 × a weeks-long cycle overstates the need)', () => {
    const a = suggestPar(m({ noSubstock: true }), 4, 24)!, b = parBreakdown(m({ noSubstock: true, demandDayP90: 500 }), 4, 24)!;
    expect(b.floor).toBe(a.floor);
    expect(b.p90Max).toBeNull();
  });
});

describe('suggestPar — substock par ≥ P95 of real use over its cycle', () => {
  it('uses the 17-business-day figure for a 24-day cycle when it is higher', () => {
    const long = Array.from({ length: 30 }, (_, i) => (i + 1) * 100);
    const base = suggestPar(m(), 4, 24)!;
    const b = parBreakdown(m({ demandP95Long: long }), 4, 24)!;
    expect(base.sub).toBeLessThan(1700);
    expect(b.sub).toBe(1700);
    expect(b.subDrivenBy).toBe('history');
    expect(b.floor).toBe(base.floor);
  });
  it('absent or short long history → unchanged', () => {
    expect(suggestPar(m({ demandP95Long: [1, 2, 3] }), 4, 24)).toEqual(suggestPar(m(), 4, 24));
  });
});

describe('suggestPar — the P90 floor is capped at 1.25 × the real busiest run', () => {
  it('a clinic-day drug (P90 far above the real 4-day run) gets at most 1.25 × that run', () => {
    // real busiest 4 days = 400, 2 days = 250; P90 of one day = 212 → uncapped 848 / 424
    const hist = Array.from({ length: 20 }, (_, i) => (i === 0 ? 212 : i === 1 ? 250 : i === 2 ? 330 : 400 + (i - 3) * 50));
    const b = parBreakdown(m({ demandDayP90: 212, demandP95ByWindow: hist }), 4, 24)!;
    expect(b.p90Max).toBe(500);
    expect(b.floor).toBe(500);
    expect(b.p90Min).toBe(320); // min(424, 312.5) → rounded up
    expect(b.min).toBeLessThan(b.floor);
  });
});

describe('suggestPar — substock par from the ~8-week history before 3 months exist', () => {
  it('uses the 17-business-day P95 of demandP95ByWindow when demandP95Long is absent', () => {
    const hist = Array.from({ length: 20 }, (_, i) => (i + 1) * 120);
    const base = suggestPar(m(), 4, 24)!;
    const b = parBreakdown(m({ demandP95ByWindow: hist }), 4, 24)!;
    expect(base.sub).toBeLessThan(2040);
    expect(b.sub).toBe(2100); // 17 × 120 = 2040, rounded up to the next 100
    expect(b.subDrivenBy).toBe('history');
  });
  it('the ~6-month figure wins once it exists', () => {
    const hist = Array.from({ length: 20 }, (_, i) => (i + 1) * 120);
    const long = Array.from({ length: 30 }, (_, i) => (i + 1) * 100);
    expect(parBreakdown(m({ demandP95ByWindow: hist, demandP95Long: long }), 4, 24)!.historySub).toBe(1700);
  });
});

import { backtestMed } from './parBacktest';
describe('back-test tab replays the live rule', () => {
  it('the suggestion it builds from history includes the daily-P90 shelf floor', () => {
    // clinic-day pattern: 60 on Mondays, 5 otherwise — P90 of a day is high, the average is low
    const demand = Array.from({ length: 80 }, (_, i) => (i % 5 === 0 ? 60 : 5));
    const row = backtestMed(m({ parFloor: 50, used30: 300 }), demand, { testDays: 20, floorCoverDays: 4, subCoverDays: 24 })!;
    expect(row.basis).toBe('out-of-sample');
    // without demandDayP90 the shelf Max came from the average (~16/day × 4 × buffer); with it, min(P90 × 4, 1.25 × busiest 4 days)
    expect(row.suggested!.max).toBeGreaterThanOrEqual(Math.round(1.25 * (60 + 5 * 3)) - 10);
  });
});

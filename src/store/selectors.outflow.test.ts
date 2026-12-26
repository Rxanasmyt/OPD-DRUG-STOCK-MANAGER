// "คำนวณ max substock จากข้อมูลการเบิก + HOSxP + การเติมหน้างาน" — HOSxP sizes everything; what really left the substock may only raise its Max.
import { describe, it, expect } from 'vitest';
import { HISTORY_MIN_CAP, OUTFLOW_BUFFER, SUB_MIN_CAP, SUB_MIN_DAYS, parBreakdown, subMinOf, suggestPar } from './selectors';
import type { Med } from '../types';

const windows = (perDay: number) => Array.from({ length: 20 }, (_, i) => perDay * (i + 1));
const med = (o: Partial<Med> = {}) => ({ id: 'x', name: 'x', active: true, parSub: 0, parFloor: 0, floor: 0, volatility: 1, used30: 200, usedPrev30: 200, demandP95ByWindow: windows(12), ...o }) as unknown as Med;

describe('substock Max from what really left the substock', () => {
  const plain = parBreakdown(med(), 3, 24)!;
  it('raises the Max when more left than HOSxP shows, and says so', () => {
    const b = parBreakdown(med({ outflow: { perDay: 20, at: 1 } }), 3, 24)!;
    expect(b.sub).toBe(20 * 24 * OUTFLOW_BUFFER); expect(b.outflowMax).toBe(b.sub); expect(b.subDrivenBy).toBe('outflow');
    expect([b.floor, b.min]).toEqual([plain.floor, plain.min]); // the shelf is HOSxP only
  });
  it('never lowers it', () => {
    const b = parBreakdown(med({ outflow: { perDay: 1, at: 1 } }), 3, 24)!;
    expect(b.sub).toBe(plain.sub); expect(b.outflowMax).toBeNull();
  });
  it('a drug with no substock: its shelf Max is what the warehouse fills', () => {
    const b = parBreakdown(med({ noSubstock: true, outflow: { perDay: 20, at: 1 } }), 3, 24)!;
    expect(b.floor).toBe(600); expect(b.floorDrivenBy).toBe('outflow');
  });
  it('no HOSxP use at all: still no suggestion', () => { expect(suggestPar(med({ used30: 0, outflow: { perDay: 20, at: 1 } }), 3, 24)).toBeNull(); });
});

describe('shelf Min', () => {
  it('stays at or under 70 % of Max even when two busy days need more', () => {
    const b = parBreakdown(med({ demandDayP90: 500, demandP95ByWindow: windows(0).map(() => 1000) }), 3, 24)!;
    expect(b.p90Min!).toBeGreaterThan(b.floor * HISTORY_MIN_CAP);
    expect(b.min).toBeLessThanOrEqual(b.floor * HISTORY_MIN_CAP); expect(b.min).toBeGreaterThan(b.floor * 0.6);
  });
});

describe('substock Min', () => {
  it('is what 10 days of busy use take', () => { expect(SUB_MIN_DAYS).toBe(10); expect(subMinOf(med({ parSub: 400 }))).toBe(84); }); // 7 business days × 12
  it('never above 60 % of the Max, never below the shelf Min', () => {
    expect(subMinOf(med({ parSub: 100 }))).toBe(100 * SUB_MIN_CAP);
    expect(subMinOf(med({ parSub: 400, parFloor: 200, floorMin: 140 }))).toBe(140);
  });
  it('a typed Min wins; a drug without history keeps 40 %', () => {
    expect(subMinOf(med({ parSub: 400, subMin: 30 }))).toBe(30);
    const { demandP95ByWindow, ...bare } = med({ parSub: 400 }); void demandP95ByWindow;
    expect(subMinOf(bare as Med)).toBe(160);
  });
});

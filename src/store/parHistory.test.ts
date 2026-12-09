import { describe, it, expect } from 'vitest';
import { parBreakdown, suggestPar } from './selectors';
import type { Med } from '../types';

// steady 10/business day on average, but the history shows busy runs: P95 of 4 days = 80, of 2 days = 45
const hist = Array.from({ length: 20 }, (_, i) => (i === 0 ? 30 : i === 1 ? 45 : i === 3 ? 80 : (i + 1) * 20));
for (let i = 1; i < hist.length; i++) hist[i] = Math.max(hist[i]!, hist[i - 1]!);
const m = (o: Partial<Med> = {}) => ({ id: 'x', name: 'X', unit: 'เม็ด', active: true, noSubstock: false, parFloor: 0, parSub: 0, floor: 0, used30: 200, usedPrev30: 0, volatility: 1, ...o }) as unknown as Med;

describe('suggestPar — the real history sets a floor under Max and Min', () => {
  it('without history: unchanged formula', () => {
    const b = parBreakdown(m(), 4, 24)!;
    expect(b.historyMax).toBeNull();
    expect(b.floorDrivenBy).not.toBe('history');
  });
  it('with a busy-run history above the average-based figure, Max = the history figure and Min ≥ the 2-day figure', () => {
    const base = suggestPar(m(), 4, 24)!;
    const b = parBreakdown(m({ demandP95ByWindow: hist }), 4, 24)!;
    expect(base.floor).toBeLessThan(80);
    expect(b.floor).toBe(80);
    expect(b.floorDrivenBy).toBe('history');
    expect(b.min).toBe(Math.min(45, Math.round(80 * 0.7))); // 2-day figure, capped at 70 % of Max
    expect(b.min).toBeLessThan(b.floor);
    expect(b.sub).toBeGreaterThanOrEqual(b.floor);
  });
  it('a history BELOW the formula never lowers Max or Min', () => {
    const low = Array.from({ length: 20 }, (_, i) => i + 1);
    const a = suggestPar(m(), 4, 24)!, b = suggestPar(m({ demandP95ByWindow: low }), 4, 24)!;
    expect(b.floor).toBe(a.floor);
    expect(b.min).toBe(a.min);
  });
  it('a no-substock shelf uses its warehouse-cycle window (24 calendar days → 17 business days)', () => {
    const b = parBreakdown(m({ noSubstock: true, demandP95ByWindow: hist.map((v, i) => (i === 16 ? 5000 : v)).map((v, i, a) => Math.max(v, i ? a[i - 1]! : 0)) }), 4, 24)!;
    expect(b.historyMax).toBe(5000);
  });
});

import { roundToBoxOrStep } from './selectors';
describe('roundToBoxOrStep — Max/par on whole boxes when the box is small next to them', () => {
  it('rounds up to a box of 60 for 624 (not to 700); keeps the 1/10/100 step when the box is big', () => {
    expect(roundToBoxOrStep(624, 60)).toBe(660);
    expect(roundToBoxOrStep(624)).toBe(700);
    expect(roundToBoxOrStep(62, 1000)).toBe(62);   // a 1,000-tablet box never inflates a slow drug (step 1 below 100)
    expect(roundToBoxOrStep(320, 100)).toBe(400);  // box ≤ ⅓ → whole boxes
    expect(roundToBoxOrStep(250, 100)).toBe(250);  // box > ⅓ → the plain step
  });
});

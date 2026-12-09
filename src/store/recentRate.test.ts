import { describe, it, expect } from 'vitest';
import { parSuggestionDailyRate, monthlyDailyRate, parBreakdown } from './selectors';
import type { Med } from '../types';

const m = (o: Partial<Med> = {}) => ({ id: 'x', name: 'X', unit: 'เม็ด', active: true, noSubstock: false, parFloor: 0, parSub: 0, floor: 0, used30: 199.5, usedPrev30: 0, volatility: 1, ...o }) as unknown as Med;

describe('recent 10-business-day rate — up fast, down slowly', () => {
  it('a hotter recent rate wins over the month', () => {
    expect(monthlyDailyRate(m())).toBeCloseTo(10, 2);
    expect(parSuggestionDailyRate(m({ recentDailyRate: 14 }))).toBe(14);
    expect(parBreakdown(m({ recentDailyRate: 14 }), 4, 24)!.monthlyRule).toBe('recent');
  });
  it('a quieter recent rate never lowers it', () => {
    expect(parSuggestionDailyRate(m({ recentDailyRate: 4 }))).toBeCloseTo(10, 2);
  });
  it('without any 30-day usage a recent figure alone does not create a par', () => {
    expect(parSuggestionDailyRate(m({ used30: 0, recentDailyRate: 5 }))).toBe(0);
    expect(parBreakdown(m({ used30: 0, recentDailyRate: 5 }), 4, 24)).toBeNull();
  });
});

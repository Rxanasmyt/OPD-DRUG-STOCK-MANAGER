// Min / Max / substock Max as suggested from the nightly model (Med.parForecast), and when the older rules still decide.
import { describe, it, expect } from 'vitest';
import { modelPar, parBreakdown, suggestPar } from './selectors';
import { forecastsFor } from '../utils/parModel';
import type { Med } from '../types';

const forecast = (series: number[], over: { price?: number; hasSubstock?: boolean } = {}) => forecastsFor([{ id: 'x', price: 1, highAlert: false, hasSubstock: true, series, ...over }], 24).get('x')!;
const steady = forecast(Array(60).fill(10));
const mk = (over: Record<string, unknown> = {}) => ({ id: 'x', name: 'x', active: true, price: 1, parFloor: 30, parSub: 100, floor: 0, used30: 210, usedPrev30: 210, volatility: 1.2, parForecast: steady, ...over }) as unknown as Med;

describe('suggestions from the nightly model', () => {
  it('Max = a busy run of the cover days, Min = a busy 2-day run, substock = a busy cycle', () => {
    expect(suggestPar(mk(), 4, 24)).toEqual({ floor: 40, min: 20, sub: 170 }); expect(parBreakdown(mk(), 4, 24)!).toMatchObject({ floorDrivenBy: 'model', subDrivenBy: 'model' });
  });
  it('whole boxes when the box is small, and the substock never under the shelf', () => {
    expect(suggestPar(mk({ packSize: 12 }), 4, 24)).toMatchObject({ floor: 48, sub: 180 });
    const s = suggestPar(mk(), 7, 5)!; expect(s.sub).toBeGreaterThanOrEqual(s.floor);
  });
  it('Min stays at 70 % of Max at most, and under Max on a tiny shelf', () => {
    expect(suggestPar(mk(), 2, 24)).toMatchObject({ floor: 20, min: 14 }); // 2-day cover: the 2-day need alone would equal Max
    for (const n of [0.2, 0.4, 0.7]) { const p = modelPar(mk({ parForecast: forecast(Array(60).fill(n)) }), 4, 24)!; expect(p.min).toBeGreaterThanOrEqual(1); expect(p.floor === 1 ? p.min : p.floor - p.min).toBeGreaterThanOrEqual(1); }
  });
  it('one ordinary big prescription always fits, and a multiplier somebody typed above 1.5 still counts', () => {
    expect(modelPar(mk({ peakDayP90Qty: 270 }), 4, 24)).toMatchObject({ floor: 270, sub: 270, floorBy: 'case' });
    expect(modelPar(mk({ volatility: 1.4 }), 4, 24)).toMatchObject({ floor: 40, floorBy: 'run' }); // every drug was seeded with 1.05–1.40: not a decision
    expect(modelPar(mk({ volatility: 2 }), 4, 24)).toMatchObject({ floor: 80, floorBy: 'typed' });
  });
  it('a shelf that really ran dry on 3+ days gets 30 % more', () => { expect(suggestPar(mk({ recentStockoutDays30: 3 }), 4, 24)).toMatchObject({ floor: 52, sub: 230 }); });
  it('a shelf without a substock holds the whole cycle, Min half of it', () => {
    expect(suggestPar(mk({ noSubstock: true, parForecast: forecast(Array(60).fill(10), { hasSubstock: false }) }), 4, 24)).toMatchObject({ floor: 170, min: 85 });
  });
  it('the outflow measured from the substock still raises its Max', () => { expect(parBreakdown(mk({ outflow: { perDay: 20, at: 1 } }), 4, 24)).toMatchObject({ sub: 600, floor: 40, subDrivenBy: 'outflow' }); });
  it('no figure without use in the last 30 days, and the older rules decide without a (sound) forecast', () => {
    expect(suggestPar(mk({ used30: 0 }), 4, 24)).toBeNull();
    const old = parBreakdown(mk({ parForecast: undefined }), 4, 24)!;
    expect(old.model).toBeNull(); expect(parBreakdown(mk(), 4, 24, { withoutModel: true })).toEqual(old);
    for (const bad of [null, 5, {}, { max: [] }, { ...steady, max: [1, NaN] }, { ...steady, cycle: undefined }, { ...steady, rate: 'x' }]) expect(parBreakdown(mk({ parForecast: bad }), 4, 24)).toEqual(old);
  });
});

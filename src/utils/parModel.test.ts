// The nightly Min/Max model: what it says on clear-cut histories, and that no history makes it say something absurd.
import { describe, it, expect } from 'vitest';
import { buildParModel, cycleNeed, forecastsFor, modelSeries, parModelInfoOf, shelfNeed, Z_CYCLE, type ParModelDrug } from './parModel';

const drug = (id: string, series: number[], over: Partial<ParModelDrug> = {}): ParModelDrug => ({ id, price: 1, highAlert: false, hasSubstock: true, series, ...over });
const rep = <T,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const runs = (h: number[], w: number) => rep(h.length - w + 1, (i) => h.slice(i, i + w).reduce((a, b) => a + b, 0));
const one = (series: number[], over: Partial<ParModelDrug> = {}, sub = 24) => forecastsFor([drug('x', series, over)], sub).get('x');

describe('buildParModel', () => {
  it('says nothing before 20 business days, nor about a drug never used', () => {
    expect(one(rep(19, () => 10))).toBeUndefined(); expect(one(rep(60, () => 0))).toBeUndefined(); expect(one(rep(20, () => 10))).toBeDefined();
  });
  it('a perfectly steady drug needs exactly its use: 2 days for Min, 4 for Max, 17 for a 24-day cycle', () => {
    const f = one(rep(60, () => 10))!;
    expect([f.min, shelfNeed(f, 4), cycleNeed(f, 17), f.rate, f.sd]).toEqual([20, 40, 170, 10, 0]);
    expect(shelfNeed(f, 20)).toBe(200); // a cover longer than what is stored
    expect(cycleNeed(f, 5)).toBe(50); // a cover changed in the settings today
    // the night's cap and own cycles are carried over: a drug capped at 60 where the formula says 180 does not jump to the formula's figure
    const capped = { rate: 5, sd: 20, z: 1.2, cycle: { w: 17, need: 60, own: 0 } }, plain = (w: number) => 5 * w + 1.2 * 20 * Math.sqrt(w);
    expect(cycleNeed(capped, 17)).toBe(60);
    expect(cycleNeed(capped, 15)).toBeLessThanOrEqual(60);
    expect(cycleNeed(capped, 15)).toBeGreaterThan(50);
    expect(cycleNeed(capped, 20)).toBeGreaterThan(60);
    expect(cycleNeed(capped, 20)).toBeLessThan(plain(20) / 2);
    expect(cycleNeed({ ...capped, cycle: { w: 17, need: 0, own: 0 } }, 15)).toBe(Math.ceil(plain(15)));
  });
  it('covers the busy runs of an uneven drug, and longer windows never need less', () => {
    const h = rep(60, (i) => [5, 40, 0, 12, 25, 3, 60][i % 7]!), f = one(h)!;
    for (let w = 1; w <= 10; w++) { const over = runs(h, w).filter((s) => s > f.max[w - 1]!).length; expect(over / (61 - w)).toBeLessThanOrEqual(0.06); }
    expect([...f.max].sort((a, b) => a - b)).toEqual(f.max); expect(f.min).toBeLessThanOrEqual(f.max[3]!);
  });
  it('never asks for more than 1.5 × the busiest run on the shelf or 2 × the busiest cycle: a drug used twice in three months stays small', () => {
    const h = rep(60, (i) => (i === 12 || i === 48 ? 14 : 0)), f = one(h)!, d = one(h, { hasSubstock: false })!;
    expect(f.max[3]).toBeLessThanOrEqual(21); expect(f.cycle.need).toBeLessThanOrEqual(28); expect(d.cycle.need).toBeLessThanOrEqual(35); expect(f.max[3]).toBeGreaterThanOrEqual(1);
  });
  it('rising use is followed within two weeks, falling use slowly', () => {
    expect(one(rep(60, (i) => (i >= 50 ? 20 : 10)))!.rate).toBe(20);
    expect(one(rep(60, (i) => (i >= 50 ? 5 : 10)))!.rate).toBeCloseTo(8.75);
  });
  it('the substock figure moves from the formula to the drug\'s own busiest cycles as history grows', () => {
    const own = (n: number) => one(rep(n, (i) => 8 + (i % 5)))!.cycle.own;
    expect([own(40), own(60), own(80), own(112), own(200)]).toEqual([0, 0.25, 0.5, 0.9, 0.9]);
  });
  it('classes by money used: few dear drugs A, high-alert ones at least B, cheap or unpriced ones C; C gets the widest buffer', () => {
    const s = rep(60, (i) => 6 + (i % 9));
    const f = forecastsFor([drug('dear', s, { price: 100 }), drug('mid', s, { price: 30 }), drug('cheap', s, { price: 1 }), drug('free', s, { price: 0 })], 24);
    expect(['dear', 'mid', 'cheap', 'free'].map((id) => f.get(id)!.cls)).toEqual(['A', 'B', 'C', 'C']);
    expect(f.get('dear')!.cycle.need).toBeLessThan(f.get('mid')!.cycle.need); expect(f.get('mid')!.cycle.need).toBeLessThan(f.get('cheap')!.cycle.need);
    expect(forecastsFor([drug('dear', s, { price: 100, highAlert: true }), drug('b', s, { price: 30 })], 24).get('dear')!.cls).toBe('B');
    expect(forecastsFor([drug('a', s, { price: 100, hasSubstock: false })], 24).get('a')!.z).toBe(forecastsFor([drug('a', s, { price: 100 })], 24).get('a')!.z);
    expect(Z_CYCLE).toEqual({ A: 1, B: 2, C: 3 }); // the owner's choice
  });
  it('learns from its own misses: when every drug of a kind has just used more than forecast, their Max goes up by that, at most ×1.6', () => {
    const lvl = (last: number) => rep(12, (k) => drug('d' + k, rep(60, (i) => (i >= 52 ? last : 1) * (10 + ((i * 7 + k) % 5)))));
    const calm = buildParModel(lvl(1), 4, 24), busy = buildParModel(lvl(1.8), 4, 24);
    expect(calm.info.k[3]).toBeLessThan(1.05); expect(busy.info.k[3]).toBeGreaterThan(1.2); expect(busy.info.k[3]).toBeLessThanOrEqual(1.6);
    expect(busy.forecasts.get('d0')!.max[3]).toBeGreaterThan(calm.forecasts.get('d0')!.max[3]! * 1.2);
  });
  it('checks itself on the last weeks with only what was known then', () => {
    const steady = buildParModel([drug('a', rep(60, () => 10))], 4, 24).info;
    expect(steady).toMatchObject({ days: 60, drugs: 1, check: { shelf: { n: 4, ok: 4 }, sub: { n: 4, ok: 4 } } });
    // a jump no history could show is reported as a miss, not hidden
    expect(buildParModel([drug('a', rep(60, (i) => (i >= 56 ? 40 : 10)))], 4, 24).info.check!.shelf).toEqual({ n: 4, ok: 3 });
    expect(buildParModel([drug('a', rep(21, () => 10))], 4, 24).info.check).toBeNull();
    expect(buildParModel([], 4, 24).info).toMatchObject({ days: 0, drugs: 0, check: null });
  });
  it('random histories: finite, not negative, Min under a 2-day and Max over an average 4-day need', () => {
    let s = 5; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const drugs = rep(80, (k) => { const p = rnd(), size = 1 + rnd() * 200; return drug('r' + k, rep(70, () => (rnd() < p ? Math.round(rnd() * size * (rnd() < 0.05 ? 8 : 1)) : 0)), { price: rnd() < 0.1 ? 0 : rnd() * 50, highAlert: rnd() < 0.1, hasSubstock: rnd() > 0.2 }); });
    const f = forecastsFor(drugs, 24); expect(f.size).toBeGreaterThan(70);
    for (const d of drugs) { const x = f.get(d.id); if (!x) continue; for (const v of [x.min, x.rate, x.sd, x.z, x.cycle.need, ...x.max]) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); } expect(x.min).toBeLessThanOrEqual(x.max[3]! + 1); expect(x.max[3]! + 1).toBeGreaterThan(4 * (d.series.reduce((a, b) => a + b, 0) / 70) * 0.9); }
  });
});

describe('modelSeries', () => {
  // December 2026: the 7th and 10th are public holidays
  const wk = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14'];
  it('use on a public holiday counts on the working day before it', () => {
    const { days, seriesOf } = modelSeries(new Map([['a', new Map(wk.map((d) => [d, 10]))]]));
    expect(days).toEqual(wk.filter((d) => d !== '2026-12-07' && d !== '2026-12-10')); expect(seriesOf('a')).toEqual([10, 10, 10, 20, 10, 20, 10, 10]); expect(seriesOf('nobody')).toEqual(Array(8).fill(0));
  });
  it('a day without a file, or with a partial one, is missing rather than a day of no use', () => {
    const perDrug = new Map(rep(10, (k) => ['m' + k, new Map(wk.filter((d) => d !== '2026-12-02' && (d !== '2026-12-03' || k === 0)).map((d) => [d, 5]))] as const));
    expect(modelSeries(perDrug).days).toEqual(['2026-12-01', '2026-12-04', '2026-12-08', '2026-12-09', '2026-12-11', '2026-12-14']);
    expect(modelSeries(new Map()).days).toEqual([]);
  });
});

describe('parModelInfoOf', () => {
  it('reads back what was written and turns anything else down', () => {
    const { info } = buildParModel([drug('a', rep(60, () => 10))], 4, 24), stored = JSON.parse(JSON.stringify({ ...info, at: 5 }));
    expect(parModelInfoOf(stored)).toEqual({ ...info, at: 5 });
    for (const bad of [undefined, null, 3, {}, { days: 1, drugs: 2 }, { days: 1, drugs: 2, k: [1, 2] }, { days: 'x', drugs: 2, k: [1, 1, 1, 1] }]) expect(parModelInfoOf(bad)).toBeNull();
    expect(parModelInfoOf({ days: 1, drugs: 2, k: [1, 1, 1, 1], check: { shelf: 'x' } })!.check).toEqual({ shelf: { n: 0, ok: 0 }, sub: { n: 0, ok: 0 } });
  });
});

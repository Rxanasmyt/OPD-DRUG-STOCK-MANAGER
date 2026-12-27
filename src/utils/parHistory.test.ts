import { describe, expect, it } from 'vitest';
import { fitOfPeriod, maxAt, mondayOf, nextParHistory, packParHistory, parWeek, readParHistory, seedParHistory, type NightInput } from './parHistory';
import type { ParAdjustmentRecord } from '../types';

// three working weeks from Monday 30 Nov 2026, no holiday given here: the calendar is whatever the caller counted
const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15'];
const drug = (id: string, q: number | number[], o: object = {}) => ({ id, price: 2, hasSubstock: true, series: typeof q === 'number' ? days.map(() => q) : q, ...o });
const night = (o: Partial<NightInput> = {}): NightInput => ({ week: '2026-12-14', now: { a: [40, 100] }, changed: false, days, drugs: [drug('a', 10)], floorDays: 4, subDays: 14, ...o }); // 14 calendar days = 10 working days
const change = (medId: string, at: string, before: [number, number], after: [number, number]) => ({ medId, adjustedAt: Date.parse(at), beforeFloor: before[0], beforeSub: before[1], afterFloor: after[0], afterSub: after[1] }) as ParAdjustmentRecord;

describe('one week', () => {
  it('counts the runs that begin in it and are over, for the shelf and for the substock', () => {
    expect(mondayOf('2026-12-06')).toBe('2026-11-30'); expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(parWeek('2026-11-30', { a: [40, 100] }, days, [drug('a', 10)], 4, 14)).toEqual({ w: '2026-11-30', shelf: [5, 5], sub: [3, 3], value: [80, 200] });
    expect(parWeek('2026-11-30', { a: [39, 99] }, days, [drug('a', 10)], 4, 14)).toMatchObject({ shelf: [0, 5], sub: [0, 3] });
    expect(parWeek('2026-12-07', { a: [40, 100] }, days, [drug('a', 10)], 4, 14)).toMatchObject({ shelf: [4, 4], sub: [0, 0] }); // Friday's four days and every ten are not over
  });
  it('a run that used nothing, a drug with no Max and one it does not know prove nothing', () => {
    const once = days.map((_, i) => (i === 0 ? 50 : 0));
    expect(parWeek('2026-11-30', { a: [40, 100], b: [0, 9] }, days, [drug('a', once), drug('b', 3), drug('c', 3)], 4, 14)).toEqual({ w: '2026-11-30', shelf: [0, 1], sub: [1, 1], value: [80, 218] });
  });
  it('a shelf without a substock has to last the whole cycle', () => {
    expect(parWeek('2026-11-30', { a: [99, 0] }, days, [drug('a', 10, { hasSubstock: false })], 4, 14)).toEqual({ w: '2026-11-30', shelf: [0, 3], sub: [0, 0], value: [198, 0] });
  });
});

describe('night after night', () => {
  it('remembers what was set on Monday, and only the weekly update changes it', () => {
    const one = nextParHistory(null, night({ week: '2026-11-30', days: days.slice(0, 1), drugs: [drug('a', [10])] }));
    expect(one).toEqual({ weeks: [{ w: '2026-11-30', shelf: [0, 0], sub: [0, 0], value: [80, 200] }], max: { '2026-11-30': { a: [40, 100] } }, since: '2026-11-30' });
    const two = nextParHistory(one, night({ week: '2026-11-30', now: { a: [5, 5] } }));
    expect(two.max['2026-11-30']).toEqual({ a: [40, 100] }); expect(two.weeks[0]).toMatchObject({ shelf: [5, 5] }); // the days after it have come in
    expect(nextParHistory(two, night({ week: '2026-11-30', now: { a: [5, 5] }, changed: true })).weeks[0]).toMatchObject({ shelf: [0, 5] });
  });
  it('a week whose snapshot is gone stays as it was written', () => {
    let h = nextParHistory(null, night({ week: '2026-10-05' }));
    h = { ...h, weeks: [{ w: '2026-10-05', shelf: [7, 9], sub: [1, 2], value: [3, 4] }] };
    for (const week of ['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']) h = nextParHistory(h, night({ week, days: week < '2026-11-30' ? ['2026-10-05'] : days }));
    expect(Object.keys(h.max)).toHaveLength(8); expect(h.max['2026-10-05']).toBeUndefined();
    const before = h.weeks[0]; h = nextParHistory(h, night({ week: '2026-12-07' }));
    expect(h.weeks[0]).toEqual(before); expect(h.weeks).toHaveLength(10);
  });
});

describe('the weeks before the first night', () => {
  const changes = [change('a', '2026-12-08T10:00:00+07:00', [20, 50], [40, 100]), change('a', '2026-12-02T10:00:00+07:00', [10, 30], [15, 40])];
  it('takes from the next change what was set before it', () => {
    expect(maxAt(changes, { a: [40, 100], b: [1, 2] }, Date.parse('2026-11-30T08:00:00+07:00'))).toEqual({ a: [10, 30], b: [1, 2] });
    expect(maxAt(changes, { a: [40, 100] }, Date.parse('2026-12-07T08:00:00+07:00'))).toEqual({ a: [20, 50] });
    expect(maxAt(changes, { a: [40, 100] }, Date.parse('2026-12-09T08:00:00+07:00'))).toEqual({ a: [40, 100] });
  });
  it('fills every week of the history, tonight\'s included', () => {
    const h = seedParHistory(changes, night());
    expect(h.weeks.map((k) => [k.w, k.shelf])).toEqual([['2026-11-30', [0, 5]], ['2026-12-07', [0, 4]], ['2026-12-14', [0, 0]]]); expect(h.since).toBe('2026-12-14');
  });
});

describe('reading it', () => {
  const h = seedParHistory([], night());
  it('comes back as it was written; anything else is no history', () => {
    expect(readParHistory(packParHistory(h))).toEqual(h);
    for (const x of [undefined, null, {}, { weeks: [], since: 'x' }, { weeks: '{', since: '2026-12-14' }, { weeks: 'null', since: '2026-12-14' }]) expect(readParHistory(x)).toBeNull();
    expect(readParHistory({ weeks: '[{"w":"2026-12-14","shelf":"x"},{}]', since: '2026-12-14' })?.weeks).toEqual([{ w: '2026-12-14', shelf: [0, 0], sub: [0, 0], value: [0, 0] }]);
  });
  it('a period is the weeks that begin in it', () => {
    const w = (k: string, shelf: [number, number], sub: [number, number]) => ({ w: k, shelf, sub, value: [0, 0] as [number, number] });
    const all = [w('2026-11-30', [1, 2], [0, 0]), w('2026-12-07', [9, 10], [3, 4]), w('2026-12-14', [0, 0], [0, 0])];
    expect(fitOfPeriod(all, '2026-12-01', '2026-12-31')).toEqual({ shelfPct: 90, subPct: 75, weeks: 1 });
    expect(fitOfPeriod(all, '2026-11-01', '2026-12-31')).toMatchObject({ shelfPct: 83.3, weeks: 2 });
    expect(fitOfPeriod(all, '2026-10-01', '2026-10-31')).toEqual({ shelfPct: null, subPct: null, weeks: 0 });
  });
});

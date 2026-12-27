import { describe, it, expect } from 'vitest';
import { shelfShortages, countFirstIds, refillSplit, countedAfterRange, COUNTED_AFTER_REASON } from './selectors';
import type { Med, MedId, Tx } from '../types';

const DAY = 86400000;
const NOW = Date.parse('2026-12-23T10:00:00+07:00');
const med = (id: string, o: Partial<Med> = {}) => ({ id, name: id, active: true, floor: 0, unit: 'เม็ด', ...o }) as unknown as Med;
/** a HOSxP deduction `ago` days back: `reported` dispensed, `had` on the shelf */
const rec = (medId: string, ago: number, reported: number, had: number, o: Partial<Tx> = {}) => {
  const ts = NOW - ago * DAY; const day = new Date(ts + 7 * 3600000).toISOString().slice(0, 10);
  return { id: medId + ago, type: 'reconcile_hosxp', medId, name: medId, qty: -Math.min(reported, had), ...(reported > had ? { reportedQty: reported } : {}), ts, coveredFrom: day, coveredTo: day, by: 'x', unit: 'เม็ด', ...o } as Tx;
};

describe('shelfShortages — "ควรนับก่อน"', () => {
  it('counts the days HOSxP dispensed more than the shelf had, and the units short', () => {
    const s = shelfShortages([med('a'), med('b')], [rec('a', 1, 50, 20), rec('a', 2, 30, 30), rec('a', 3, 10, 0), rec('b', 1, 5, 5)]);
    expect(s.get('a')).toEqual({ days: 2, qty: 40 });
    expect(s.has('b')).toBe(false);
  });

  it('a floor count clears a drug at once; only what happened after it matters', () => {
    const txs = [rec('a', 1, 50, 20), rec('a', 4, 50, 20)];
    expect(shelfShortages([med('a', { lastCountTs: NOW })], txs).size).toBe(0);
    expect(shelfShortages([med('a', { lastCountTs: NOW - 2 * DAY })], txs).get('a')).toEqual({ days: 1, qty: 30 });
  });

  it('adds the days after the nightly figures without counting a stored day twice', () => {
    const stored = { shortDays14: 3, shortQty14: 100, shortLastTs: NOW - 1 * DAY };
    const txs = [rec('a', 0, 25, 5), rec('a', 1, 50, 20), rec('a', 2, 9, 0)];
    expect(shelfShortages([med('a', stored)], txs).get('a')).toEqual({ days: 4, qty: 120 });
    // stored figures from before the last count are ignored
    expect(shelfShortages([med('a', { ...stored, lastCountTs: NOW - 3600000 * 12 })], txs).get('a')).toEqual({ days: 1, qty: 20 });
  });

  it('ignores an undone deduction, inactive drugs, and reads the full amount of a drug whose shelf was empty', () => {
    const fwd = rec('a', 1, 50, 20);
    const undo = { ...fwd, id: 'u', qty: 20, reportedQty: -50, ts: fwd.ts + 1000 } as Tx;
    expect(shelfShortages([med('a')], [undo, fwd]).size).toBe(0);
    expect(shelfShortages([med('a', { active: false })], [fwd]).size).toBe(0);
    expect(shelfShortages([med('z')], [rec('z', 1, 12, 0)]).get('z')).toEqual({ days: 1, qty: 12 });
  });

  const short = new Map([['one', { days: 1, qty: 900 }], ['few', { days: 2, qty: 5 }], ['many', { days: 2, qty: 50 }], ['often', { days: 6, qty: 6 }]]), four = ['one', 'few', 'many', 'often'];
  it('lists from two days up, most days first, then most units', () => {
    expect(countFirstIds(four.map((id) => med(id)), short, () => 100)).toEqual(['often', 'many', 'few']);
  });
  it('those that only a count can put right come first: no substock, or none left in the app', () => {
    expect(countFirstIds(four.map((id) => med(id, id === 'few' ? { noSubstock: true } : {})), short, () => 100)).toEqual(['few', 'often', 'many']);
    expect(countFirstIds(four.map((id) => med(id)), short, (id) => (id === ('many' as MedId) ? 0 : 100))).toEqual(['many', 'often', 'few']);
  });
  it('a number that is not to be believed is counted before the drug is called used up; one that was counted is sent on to the requisition', () => {
    const low = (id: string) => med(id, { floor: 0, parFloor: 100, floorMin: 50 }), meds = [low('a'), low('b'), low('c')], sub = (id: MedId) => (id === ('c' as MedId) ? 50 : 0);
    const r = refillSplit(meds, new Set(['a']), sub);
    expect([r.countFirst, r.noStock, r.ready].map((l) => l.map((m) => m.id))).toEqual([['a'], ['b'], ['c']]);
  });
});

describe('countedAfterRange', () => {
  it('is true only from midnight (Bangkok) after the last covered day', () => {
    const at = (iso: string) => new Date(iso + '+07:00').getTime();
    expect(countedAfterRange(at('2026-12-24T00:00:00'), '2026-12-23')).toBe(true);
    expect(countedAfterRange(at('2026-12-23T23:59:59'), '2026-12-23')).toBe(false); // counted during the range: cannot tell
    expect(countedAfterRange(undefined, '2026-12-23')).toBe(false);
    expect(countedAfterRange(0, '2026-12-23')).toBe(false); // a cancelled count
  });
  it('a row left alone because of a count is not a shortage', () => {
    expect(shelfShortages([med('a')], [{ ...rec('a', 1, 50, 0), reason: COUNTED_AFTER_REASON }]).size).toBe(0);
    expect(shelfShortages([med('a')], [rec('a', 1, 50, 0)]).size).toBe(1);
  });
});

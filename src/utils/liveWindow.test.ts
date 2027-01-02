import { describe, it, expect } from 'vitest';
import { LIVE_TXS, dayCut, dayStartOf, mergeRows, withToday } from './liveWindow';

const NOW = Date.parse('2027-01-04T15:00:00+07:00'), T = dayStartOf(NOW);
/** rows n … m-1 of the day, one a minute, newest first */
const rows = (n: number, m: number, at = T) => Array.from({ length: m - n }, (_, i) => ({ id: 'r' + (m - 1 - i), ts: at + (m - 1 - i) * 60000 }));

const FROM = NOW - 86400000;
describe('everything of the last 24 hours stays at hand', () => {
  it('a window that reaches back more than 24 hours is used as it is', () => {
    expect(dayStartOf(NOW)).toBe(Date.parse('2027-01-04T00:00:00+07:00'));
    const w = rows(0, LIVE_TXS, FROM - 60 * 60000);
    expect(withToday(w, rows(0, 5), NOW, true)).toEqual({ rows: w, missing: null });
    expect(withToday(rows(0, 20), [], NOW, false).missing).toBeNull();
  });
  it('rows pushed out by newer ones are kept, without reading anything', () => {
    const first = withToday(rows(0, 290), [], NOW, false), next = withToday(rows(40, 340), first.rows, NOW, !first.missing);
    expect(next.missing).toBeNull(); expect(next.rows.map((r) => r.id)).toEqual(rows(0, 340).map((r) => r.id));
    expect(withToday(rows(100, 400), next.rows, NOW, true).rows).toHaveLength(400);
  });
  it('asks for what it never saw: opened late on a long day, or asleep while more than a window was written', () => {
    expect(withToday(rows(200, 500), [], NOW, false).missing).toEqual({ from: FROM, to: T + 200 * 60000 });
    const gap = withToday(rows(300, 600), rows(0, 250), NOW, true);
    expect(gap.missing).toEqual({ from: FROM, to: T + 300 * 60000 });
    expect(mergeRows(gap.rows, rows(0, 301)).map((r) => r.id)).toEqual(rows(0, 600).map((r) => r.id));
  });
  it('yesterday afternoon can still be cancelled in the morning; what is older than that is not carried along', () => {
    const had = [...rows(0, 10), { id: 'eve', ts: T - 3600000 }, { id: 'old', ts: FROM - 1 }], got = withToday(rows(5, 305), had, NOW, true).rows.map((r) => r.id);
    expect(got).toContain('eve'); expect(got).not.toContain('old');
  });
});

it('knows when an earlier day is only partly at hand', () => {
  const y = T - 86400000;
  expect(dayCut(rows(0, 300, y + 3600000), y, NOW)).toBe(true);
  expect(dayCut([...rows(1, 300, y), { id: 'a', ts: y - 5 }], y, NOW)).toBe(false);
  expect(dayCut(rows(0, 20, y + 3600000), y, NOW)).toBe(false); // everything there is
  expect(dayCut(rows(0, 300), T, NOW)).toBe(false);
});

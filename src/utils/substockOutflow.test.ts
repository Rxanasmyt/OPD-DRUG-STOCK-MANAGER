import { describe, it, expect } from 'vitest';
import { REVERSAL_PREFIX } from './returnReasons';
import { FROM_SHEETS_AT, outflowUpdate, substockOutflow, OUTFLOW_SINCE, type OutflowRow } from './substockOutflow';

const DAY = 86400000, T0 = OUTFLOW_SINCE + 10 * 3600000, NOW = T0 + 60 * DAY;
let n = 0;
const row = (type: string, day: number, qty: number, o: Partial<OutflowRow> = {}): OutflowRow => ({ id: 't' + n++, type, medId: 'm', ts: T0 + day * DAY, qty, ...o });
const count = (day: number, qty: number, o: Partial<OutflowRow> = {}) => row('count', day, qty, { loc: 'substock', ...o });
const per = (rows: OutflowRow[], now = NOW) => substockOutflow(rows, now).get('m')?.perDay;

describe('substockOutflow', () => {
  it('a drug never refilled through the app: what the counts found missing, per calendar day', () => {
    expect(per([count(0, 300), count(20, -100), count(42, -110)])).toBe(5); // the first count sets the start, 210 ÷ 42 days
  });
  it('a drug refilled to the shelf: the refills between the counts; a count that found less is not added on top', () => {
    const refills = [row('transfer_to_floor', -0.1, 999), row('transfer_to_floor', 5, 100), row('transfer_to_floor', 30, 110), row('transfer_to_floor', 50, 500)];
    expect(per([...refills, count(0, 0), count(20, -80), count(42, 0)])).toBe(5);
    expect(per([...refills, count(0, 0), count(20, 84), count(42, 0)])).toBe(3); // found 84 more: those refills never left
  });
  it('needs three counts over at least 40 days, all on the substock', () => {
    expect(per([count(0, 0), count(42, -210)])).toBeUndefined();
    expect(per([count(0, 0), count(20, -100), count(39, -110)])).toBeUndefined();
    expect(per([count(0, 0), count(20, -100, { loc: 'floor' }), count(42, -110)])).toBeUndefined();
    expect(per([count(-5, 0), count(20, -100), count(42, -110)])).toBeUndefined(); // the first is before the team counted each round
  });
  it('leaves out cancelled refills and counts, and says nothing when nothing left', () => {
    const wrong = row('transfer_to_floor', 10, 4200);
    const undo = count(10, 4200, { reason: REVERSAL_PREFIX + 'เติมหน้างาน', note: '#' + wrong.id + ' ยกเลิก' });
    const base = [count(0, 0), count(20, 0), count(42, 0)];
    expect(per([...base, row('transfer_to_floor', 5, 42), wrong, undo])).toBe(1);
    expect(per(base)).toBeUndefined();
  });
});

describe('refills alone, before the substock has been counted often enough', () => {
  const fill = (day: number, qty = 100, o: Partial<OutflowRow> = {}) => row('transfer_to_floor', day, qty, o);
  it('units per calendar day from the first refill to the last; the last one is for the days to come', () => {
    expect(per([fill(0), fill(10), fill(20), fill(30, 900)], T0 + 31 * DAY)).toBe(10);
  });
  it('needs four different days over four weeks', () => {
    expect(per([fill(0), fill(20), fill(20), fill(40)])).toBeUndefined();
    expect(per([fill(0), fill(5), fill(10), fill(27)])).toBeUndefined();
  });
  it('a drug no longer refilled slows down with the days that pass instead of keeping its old pace', () => {
    const rs = [fill(0), fill(10), fill(20), fill(30)];
    expect(per(rs, T0 + 38 * DAY)).toBe(10); // the last refill is still being used
    expect(per(rs, T0 + 80 * DAY)).toBe(5);
  });
  it('a cancelled refill is no refill, and counts decide once there are enough', () => {
    const wrong = fill(20, 4200), undo = count(20, 4200, { reason: REVERSAL_PREFIX + 'เติมหน้างาน', note: '#' + wrong.id + ' ยกเลิก' });
    expect(per([fill(0), fill(10), fill(15), fill(30), wrong, undo], T0 + 31 * DAY)).toBe(10);
    expect(per([fill(0.1), fill(10), fill(20), fill(30), count(0, 0), count(21, 0), count(42, 0)])).toBe(9.524); // 400 in 42 days
  });
});

describe('what the night run writes', () => {
  const f = (perDay: number, at = NOW) => ({ perDay, at });
  it('a figure that moved, not one that only wobbles', () => {
    expect(outflowUpdate(undefined, f(10), NOW)).toEqual(f(10));
    expect(outflowUpdate(f(10), f(10.4), NOW)).toBeUndefined();
    expect(outflowUpdate(f(10), f(9), NOW)).toEqual(f(9));
  });
  it('keeps a higher figure from the old requisition sheets while it is recent, and clears what is too old', () => {
    expect(outflowUpdate(f(10, FROM_SHEETS_AT), f(8), NOW)).toBeUndefined();
    expect(outflowUpdate(f(10, FROM_SHEETS_AT), f(12), NOW)).toEqual(f(12));
    expect(outflowUpdate(f(10), undefined, NOW)).toBeUndefined();
    expect(outflowUpdate(f(10), undefined, NOW + 121 * DAY)).toBe('clear');
  });
});

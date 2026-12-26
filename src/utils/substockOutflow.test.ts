import { describe, it, expect } from 'vitest';
import { REVERSAL_PREFIX } from './returnReasons';
import { substockOutflow, OUTFLOW_SINCE, type OutflowRow } from './substockOutflow';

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

import { describe, it, expect } from 'vitest';
import { subToPairCount } from './selectors';
import type { Med, MedId, Tx } from '../types';

const NOW = Date.parse('2026-12-24T10:00:00+07:00'), H = 3600000;
const med = (id: string, o: Partial<Med> = {}) => ({ id, code: id, name: id, unit: 'เม็ด', active: true, parFloor: 400, parSub: 1000, floor: 0, price: 1, ...o } as unknown as Med);
const cnt = (medId: string, qty: number, o: Partial<Tx> = {}) => ({ id: 'c' + medId, type: 'count', name: medId, medId, qty, unit: 'เม็ด', by: 'x', ts: NOW, loc: 'floor', ...o } as unknown as Tx);
const sub = (n: number) => (_: MedId) => n;
const none = new Set<string>();

describe('subToPairCount — the shelf had more than the app, so the substock probably has less', () => {
  it('lists the drug with what was probably taken, never more than substock shows', () => {
    expect(subToPairCount([med('a', { shortQty14: 168, shortLastTs: NOW - H })], [cnt('a', 300)], none, sub(900))).toMatchObject([{ over: 300, taken: 468 }]);
    expect(subToPairCount([med('a')], [cnt('a', 300)], none, sub(100))[0]!.taken).toBe(100);
  });
  it('leaves out what needs no second count', () => {
    const q = (m: Med, t: Tx, s = 900, c = none) => subToPairCount([m], [t], c, sub(s)).length;
    expect(q(med('a'), cnt('a', 79))).toBe(0); // under a fifth of Max
    expect(q(med('a'), cnt('a', -300))).toBe(0);
    expect(q(med('a'), cnt('a', 300), 0)).toBe(0);
    expect(q(med('a', { noSubstock: true }), cnt('a', 300))).toBe(0);
    expect(q(med('a', { lastSubCountTs: NOW + H }), cnt('a', 300))).toBe(0); // counted after
    expect(q(med('a', { lastSubCountTs: NOW - H / 2 }), cnt('a', 300))).toBe(0); // same round, substock first
    expect(q(med('a', { lastSubCountTs: NOW - 5 * H }), cnt('a', 300))).toBe(1);
    expect(q(med('a'), cnt('a', 300), 900, new Set(['ca']))).toBe(0); // cancelled
  });
  it('only the latest shelf count decides', () => {
    expect(subToPairCount([med('a')], [cnt('a', 300), cnt('a', 0, { id: 'c2', ts: NOW + H })], none, sub(900))).toHaveLength(0);
  });
});

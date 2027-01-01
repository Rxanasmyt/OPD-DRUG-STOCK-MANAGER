import { describe, expect, it } from 'vitest';
import { latestMoveTs, onSide, reanchor } from './ledger';

describe('onSide', () => {
  it('an expired pack thrown away belongs to the side it stood on', () => {
    expect([onSide({ type: 'expired', loc: 'floor' }, 'floor'), onSide({ type: 'expired', loc: 'floor' }, 'sub')]).toEqual([true, false]);
    expect([onSide({ type: 'expired', loc: 'substock' }, 'floor'), onSide({ type: 'expired', loc: 'substock' }, 'sub')]).toEqual([false, true]);
  });
  it('puts every movement on the side whose balance it changed', () => {
    const t = (type: string, x: object = {}) => ({ type, ...x });
    expect([t('receive_from_central', { to: 'substock' }), t('receive_from_central', { to: 'floor' }), t('transfer_to_floor'), t('reconcile_hosxp'), t('count', { loc: 'substock' }), t('count', { loc: 'floor' }), t('expired', { loc: 'substock' }), t('med_edited')]
      .map((x) => [onSide(x, 'sub'), onSide(x, 'floor')])).toEqual([[true, false], [true, true], [true, true], [false, true], [true, false], [false, true], [true, false], [false, false]]);
  });
});

describe('reanchor', () => {
  const rows = [{ ts: 1, balance: 1600 }, { ts: 2, balance: 1300 }];
  it('moves the balances to the live one when nothing newer is known', () => {
    expect(reanchor(rows, 1000, 2).map((r) => r.balance)).toEqual([1300, 1000]);
    expect(reanchor(rows, 1300, 2)).toBe(rows);
  });
  it('leaves them alone when a newer movement explains the difference', () => {
    expect(reanchor(rows, 1000, latestMoveTs([{ type: 'transfer_to_floor', medId: 'a', ts: 3 }, { type: 'transfer_to_floor', medId: 'b', ts: 9 }], 'a', 'sub'))).toBe(rows);
    expect(reanchor([], 5, 0)).toEqual([]);
  });
});

import { describe, it, expect } from 'vitest';
import { assessCount, assessTransfer, assessReceive, describeFindings } from './entryGuard';

const base = { name: 'AMLODIPINE', unit: 'เม็ด' };
describe('assessCount', () => {
  it('flags a floor count that is really the substock number (the "counted the wrong place" mistake)', () => {
    const f = assessCount({ ...base, scope: 'floor', counted: 1300, system: 90, other: 1300, par: 400 });
    expect(f[0]?.code).toBe('scope_mixup');
    expect(f[0]?.severity).toBe('stop');
    expect(f[0]?.message).toContain('substock');
  });
  it('flags the opposite mix-up for a substock count', () => {
    const f = assessCount({ ...base, scope: 'sub', counted: 92, system: 1300, other: 90, par: 1500 });
    expect(f[0]?.code).toBe('scope_mixup');
  });
  it('does not call a normal count a mix-up (close to its own system value)', () => {
    expect(assessCount({ ...base, scope: 'floor', counted: 88, system: 90, other: 1300, par: 400 })).toEqual([]);
  });
  it('does not call it a mix-up when both stores hold similar quantities', () => {
    expect(assessCount({ ...base, scope: 'floor', counted: 500, system: 450, other: 480, par: 400 }).map((f) => f.code)).not.toContain('scope_mixup');
  });
  it('flags a 10× / 1/10 typo', () => {
    expect(assessCount({ ...base, scope: 'floor', counted: 900, system: 90, other: 0, par: 1000 })[0]?.code).toBe('extra_digit');
    expect(assessCount({ ...base, scope: 'floor', counted: 9, system: 90, other: 0, par: 400 })[0]?.code).toBe('extra_digit');
  });
  it('flags 0 when stock exists, but not 0 vs 0', () => {
    expect(assessCount({ ...base, scope: 'floor', counted: 0, system: 40, other: 0, par: 400 })[0]?.code).toBe('zero_count');
    expect(assessCount({ ...base, scope: 'floor', counted: 0, system: 0, other: 0, par: 400 })).toEqual([]);
  });
  it('keeps the original far-from-par backstop', () => {
    expect(assessCount({ ...base, scope: 'sub', counted: 5000, system: 100, other: 0, par: 100 })[0]?.code).toBe('big_delta');
  });
  // Real incident: substock being set up (system substock 0 → the mix-up rule has nothing to compare with) and the substock
  // count typed on the หน้างาน tab — 7,000 on a shelf whose Max is 4,000.
  it('stops a shelf count well above the shelf Max even when substock is still 0 (over_shelf)', () => {
    const f = assessCount({ ...base, scope: 'floor', counted: 7000, system: 420, other: 0, par: 4000 });
    expect(f[0]?.code).toBe('over_shelf');
    expect(f[0]?.severity).toBe('stop');
    expect(f[0]?.message).toContain('Substock');
    expect(assessCount({ ...base, scope: 'floor', counted: 5000, system: 420, other: 0, par: 4000 }).map((x) => x.code)).not.toContain('over_shelf'); // ≤ 1.5 × Max
    expect(assessCount({ ...base, scope: 'sub', counted: 7000, system: 0, other: 420, par: 4000 }).map((x) => x.code)).not.toContain('over_shelf'); // substock tab
    expect(assessCount({ ...base, scope: 'floor', counted: 300, system: 400, other: 0, par: 100 }).map((x) => x.code)).not.toContain('over_shelf'); // count went DOWN
    // a whole box/bottle on a small shelf is normal (PROPRANOLOL: Max 62, bottle of 1,000) — only past Max + one box is flagged
    expect(assessCount({ ...base, scope: 'floor', counted: 1000, system: 40, other: 0, par: 62, pack: 1000 }).map((x) => x.code)).not.toContain('over_shelf');
    expect(assessCount({ ...base, scope: 'floor', counted: 2100, system: 40, other: 0, par: 62, pack: 1000 })[0]?.code).toBe('over_shelf');
  });
  it('ignores invalid numbers', () => {
    expect(assessCount({ ...base, scope: 'floor', counted: NaN, system: 1, other: 1, par: 1 })).toEqual([]);
  });
});

describe('assessTransfer / assessReceive', () => {
  it('flags a refill that overfills the shelf past Max', () => {
    expect(assessTransfer({ ...base, qty: 500, floor: 200, parFloor: 400 })[0]?.code).toBe('over_max');
    expect(assessTransfer({ ...base, qty: 200, floor: 100, parFloor: 400 })).toEqual([]);
  });
  it('flags a receive that doubles par, and a non-whole-box receive', () => {
    expect(assessReceive({ ...base, qty: 3000, sub: 500, parSub: 1500 })[0]?.code).toBe('over_par');
    expect(assessReceive({ ...base, qty: 5, sub: 0, parSub: 1500, packSize: 100 })[0]).toMatchObject({ code: 'pack_multiple', message: expect.stringContaining('ถ้าหมายถึง 5 กล่อง') });
    expect(assessReceive({ ...base, qty: 130, sub: 0, parSub: 1500, packSize: 100 })).toEqual([]); // a box and 30 loose: typed in two fields, so meant
    expect(assessReceive({ ...base, qty: 200, sub: 0, parSub: 1500, packSize: 100 })).toEqual([]);
  });
  it('describeFindings reads the numbers back and is firmer for "stop"', () => {
    const f = assessCount({ ...base, scope: 'floor', counted: 1300, system: 90, other: 1300, par: 400 });
    const txt = describeFindings('AMLODIPINE', f);
    expect(txt).toContain('⛔');
    expect(txt).toContain('1,300');
  });
});

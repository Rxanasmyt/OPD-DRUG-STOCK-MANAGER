// scripts/set-warehouse-codes-2026-12.mjs writes straight to production — its static pairing table must stay well-formed.
import { describe, it, expect } from 'vitest';
// @ts-expect-error — plain .mjs script, no type declarations
import { SURE, REVIEW } from '../scripts/set-warehouse-codes-2026-12.mjs';

type Row = string[];
describe('set-warehouse-codes-2026-12 data', () => {
  it('has well-formed rows: MED-NNNN, 7-digit warehouse code, a name guard and a sheet label', () => {
    for (const r of [...(SURE as Row[]), ...(REVIEW as Row[])]) {
      expect(r[0]).toMatch(/^MED-\d{4}$/);
      expect(r[1]).toMatch(/^1[1-6]\d{5}$|^2\d{6}$/);
      expect(r[2].trim()).not.toBe('');
      expect(r[3].trim()).not.toBe('');
    }
    for (const r of REVIEW as Row[]) expect(r[4].trim()).not.toBe(''); // every REVIEW row says why it needs a look
  });
  it('never pairs the same med twice, and only the sheet’s own shared codes appear on two meds', () => {
    const all = [...(SURE as Row[]), ...(REVIEW as Row[])];
    expect(new Set(all.map((r) => r[0])).size).toBe(all.length);
    const byCode = new Map<string, number>();
    for (const r of all) byCode.set(r[1], (byCode.get(r[1]) ?? 0) + 1);
    expect(all.length).toBeGreaterThan(50);
    const shared = [...byCode].filter(([, n]) => n > 1).map(([c]) => c);
    expect(shared).toEqual(['1400091']); // Calcium gluconate + Digoxin share one code on the sheet itself
  });
});

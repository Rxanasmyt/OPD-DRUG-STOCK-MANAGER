// scripts/add-missing-meds-2026-12.mjs writes straight to production — its static data must only use values the app understands.
import { describe, it, expect } from 'vitest';
import { REQ_CATEGORIES } from './data/reqCategories';
import { ROUTES } from './data/routes';
// @ts-expect-error — plain .mjs script, no type declarations
import { NEW_MEDS, OCT_MEDS, nameKey, keyWords } from '../scripts/add-missing-meds-2026-12.mjs';

describe('add-missing-meds-2026-12 data', () => {
  it('uses only valid request categories and routes, and only the 2 meds HOSxP lists but the app never had', () => {
    expect(NEW_MEDS).toHaveLength(2);
    for (const m of NEW_MEDS as { name: string; unit: string; reqCategory: string; route: string }[]) {
      expect(REQ_CATEGORIES.map((c) => c.id)).toContain(m.reqCategory);
      expect(ROUTES.map((r) => r.id)).toContain(m.route);
      expect(m.name.trim()).not.toBe('');
      expect(m.unit.trim()).not.toBe('');
    }
    const names = (NEW_MEDS as { name: string }[]).map((m) => m.name);
    expect(names).toEqual([expect.stringMatching(/Levetiracetam \(Keppra\) 500/), expect.stringMatching(/Bemiparin 7,500/)]);
  });
  it('matches names ignoring case, spacing and punctuation, and lists the five 2026-10 meds', () => {
    expect(nameKey('Levetiracetam 500 mg')).toBe(nameKey('LEVETIRACETAM  500 mg.'));
    expect(OCT_MEDS).toHaveLength(5);
  });
  it('hints at same-drug neighbours by their distinguishing words', () => {
    expect(keyWords('Human Rabies Immunoglobulin (HRIG) 400 U/2 ml')).toEqual(['rabies', 'hrig']);
    expect(keyWords('Cefalexin syrup 125 mg/5 ml')).toEqual(['cefalexin']);
    expect(keyWords('Levetiracetam (Keppra) 500 mg.')).toEqual(['levetiracetam', 'keppra']);
  });
});

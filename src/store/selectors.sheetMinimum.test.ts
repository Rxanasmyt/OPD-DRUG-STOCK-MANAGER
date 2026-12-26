// "ทำให้แอปจำค่าขั้นต่ำจากชีทไว้" — the warehouse sheet's Max is a minimum under the suggested Max.
import { describe, it, expect } from 'vitest';
import { compareSheetMax, parBreakdown, sheetMinimumOf, suggestPar } from './selectors';
import { SHEET_MAX } from '../data/sheetMax';
import type { Med } from '../types';

// M030 is on the sheet with Max 100
const med = (o: Partial<Med>) => ({ id: 'M030', name: 'x', active: true, parSub: 0, parFloor: 0, floor: 0, volatility: 1, used30: 0, usedPrev30: 0, ...o }) as unknown as Med;

describe('sheet Max as the minimum of the suggested Max', () => {
  it('the id used here is still Max 100 on the sheet', () => { expect(SHEET_MAX.M030?.max).toBe(100); });

  it('an emergency drug set to the sheet Max stays there after a single use', () => {
    const m = med({ parSub: 100, used30: 1 });
    expect(parBreakdown(m, 4, 24, { ignoreSheet: true })!.sub).toBeLessThan(5);
    expect(suggestPar(m, 4, 24)!.sub).toBe(100);
  });
  it('also when the team set it above the sheet: may come down to the sheet, not under it', () => {
    expect(suggestPar(med({ parSub: 300, used30: 1 }), 4, 24)!.sub).toBe(100);
  });
  it('a slow mover the team keeps below the sheet is not pushed up', () => {
    const m = med({ parSub: 20, used30: 10, usedPrev30: 10 }); // 100 would last 300 days
    expect(sheetMinimumOf(m)).toBeNull();
    expect(suggestPar(m, 4, 24)).toEqual({ ...suggestPar({ ...m, id: 'not-on-sheet' } as Med, 4, 24) });
  });
  it('a med below the sheet whose sheet Max is used up within 90 days keeps its own Max: the sheet alone never raises one', () => {
    const at = (monthly: number, parSub = 20) => sheetMinimumOf(med({ parSub, used30: monthly, usedPrev30: monthly }));
    expect(at(34)).toBe(20); // 88 days
    expect(at(33)).toBeNull(); // 91 days
    expect(at(34, 0)).toBeNull(); // no Max set yet: nothing to keep
  });
  it('never lowers a suggestion that is already above the sheet', () => {
    const m = med({ parSub: 100, used30: 900, usedPrev30: 900 });
    expect(suggestPar(m, 4, 24)).toEqual(suggestPar({ ...m, id: 'not-on-sheet' } as Med, 4, 24));
    expect(parBreakdown(m, 4, 24)!.sheetMin).toBeNull();
  });
  it('with a substock only the substock Max moves; without one the shelf Max does; Min stays usage-based', () => {
    const base = suggestPar(med({ id: 'not-on-sheet' as Med['id'], used30: 1 }), 4, 24)!;
    expect(suggestPar(med({ parSub: 100, used30: 1 }), 4, 24)).toEqual({ ...base, sub: 100 });
    const shelf = suggestPar(med({ parFloor: 100, noSubstock: true, used30: 1 }), 4, 24)!;
    expect(shelf.floor).toBe(100);
    expect(shelf.min).toBeLessThan(shelf.floor);
  });
  it('a drug with no usage at all still gets no suggestion, so nothing overwrites what the team set', () => {
    expect(suggestPar(med({ parSub: 100 }), 4, 24)).toBeNull();
  });
  it('the sheet-vs-app comparison keeps showing the usage-based figure', () => {
    expect(compareSheetMax(med({ parSub: 100, used30: 1 }), 100, 4, 24).appMax).toBeLessThan(5);
  });
});

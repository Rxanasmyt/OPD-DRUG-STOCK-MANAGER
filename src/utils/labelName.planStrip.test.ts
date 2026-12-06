import { describe, it, expect } from 'vitest';
import { planStripTitle } from './labelName';

// Stand-in for the canvas measurement: fits to width at 0.55 em per character, clamped to [min, max].
const fakeFit = (text: string, width: number, max: number, min: number) => Math.min(max, Math.max(min, (width * 0.97) / (Math.max(1, text.trim().length) * 0.55)));
const W = 243; // ≈ 64.25 mm in px
const MAX = 32; // 24 pt in px

describe('planStripTitle (shelf strip title)', () => {
  it('keeps a short name on one line at the maximum', () => {
    expect(planStripTitle('Mucillin 5 g', W, MAX, 9.3, false, fakeFit)).toEqual({ lines: 1, px: MAX });
  });
  it('puts a long name over its strength on two lines, at a larger size than the one-line fit', () => {
    const t = 'Clotrimazole Troche-อม 10 mg';
    const one = fakeFit(t, W, MAX, 9.3);
    const plan = planStripTitle(t, W, MAX, 9.3, false, fakeFit);
    expect(plan.lines).toBe(2);
    expect(plan.px).toBeGreaterThan(one * 1.12);
    expect(plan.px).toBeLessThanOrEqual(MAX * 0.79);
  });
  it('stays smaller when a HIGH ALERT/fridge tag shares the strip', () => {
    const t = 'ISOSORBIDE dinitrate 5 mg';
    expect(planStripTitle(t, W, MAX, 9.3, true, fakeFit).px).toBeLessThanOrEqual(MAX * 0.625);
  });
  it('never splits a title with no strength (nothing to put on line 2)', () => {
    expect(planStripTitle('Very long drug name without any number at all here', W, MAX, 9.3, false, fakeFit).lines).toBe(1);
  });
});

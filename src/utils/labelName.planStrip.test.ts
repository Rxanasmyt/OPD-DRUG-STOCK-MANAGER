import { describe, it, expect } from 'vitest';
import { planStripTitle, MIN_CONDENSE } from './labelName';

// Stand-in for the canvas measurement: natural width = 0.55 em per character, fitted into `width` and clamped to [min, max].
const fakeFit = (text: string, width: number, max: number, min: number) => Math.min(max, Math.max(min, (width * 0.97) / (Math.max(1, text.trim().length) * 0.55)));
const W = 256; // ≈ 67.65 mm in px
const MAX = 32; // 24 pt in px
const MIN = 9.3;

describe('planStripTitle (one-line shelf strip title, squeezed)', () => {
  it('keeps a short name at full size, unsqueezed', () => {
    expect(planStripTitle('Mucillin 5 g', W, MAX, MIN, fakeFit)).toEqual({ px: MAX, scaleX: 1 });
  });
  it('squeezes a name that is up to 1.25× too wide, keeping the full height', () => {
    const plan = planStripTitle('x'.repeat(17), W, MAX, MIN, fakeFit); // 17 chars ≈ 1.2× the box at full height
    expect(plan.px).toBe(MAX);
    expect(plan.scaleX).toBeLessThan(1);
    expect(plan.scaleX).toBeGreaterThanOrEqual(MIN_CONDENSE);
  });
  it('past the squeeze limit it stops at the minimum squeeze and shrinks the height instead', () => {
    const plan = planStripTitle('x'.repeat(40), W, MAX, MIN, fakeFit);
    expect(plan.scaleX).toBe(MIN_CONDENSE);
    expect(plan.px).toBeLessThan(MAX);
    expect(plan.px).toBeGreaterThanOrEqual(MIN);
  });
  it('the squeezed title always fits its box: natural width × scale × height ratio ≤ box', () => {
    for (const len of [8, 12, 15, 18, 22, 28, 40]) {
      const t = 'x'.repeat(len); const { px, scaleX } = planStripTitle(t, W, MAX, MIN, fakeFit);
      const natural = len * 0.55 * px * scaleX;
      expect(natural).toBeLessThanOrEqual(W * 0.97 + 0.5);
    }
  });
});

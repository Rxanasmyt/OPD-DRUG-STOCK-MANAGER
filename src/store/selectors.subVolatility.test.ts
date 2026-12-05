// "ตัวเลข min max par ดูเยอะผิดปกติ": the volatility buffer (1 + usageCv) used to be applied in full to the 28-day substock par.
import { describe, it, expect } from 'vitest';
import { parBreakdown } from './selectors';
import type { Med } from '../types';

const base = { id: 'x', name: 'x', used30: 600, usedPrev30: 600, volatility: 1, had: false, floor: 0 } as unknown as Med;

describe('substock par volatility buffer', () => {
  it('a steady drug is unchanged (no volatility → plain 28-day need)', () => {
    expect(parBreakdown(base, 4, 28)!.sub).toBe(600);
  });
  it('a lumpy drug (CV 1.0) no longer gets ~2x the 28-day need, but still gets a buffer', () => {
    const b = parBreakdown({ ...base, usageCv: 1 } as Med, 4, 28)!;
    expect(b.sub).toBeGreaterThan(600);
    expect(b.sub).toBeLessThan(900); // was 1200
    expect(b.floor).toBe(190); // shelf buffer is capped at x1.5 for the auto part (was 250 at x2.0) — the substock number above is untouched
  });
  it('a med with no substock stage keeps its full buffer (floorDays === subDays)', () => {
    const b = parBreakdown({ ...base, usageCv: 1, noSubstock: true } as Med, 4, 28)!;
    expect(b.floor).toBe(1200); // 28 CALENDAR days (600/30 × 28 = 560) × 2.0 full buffer; was 1700 when the weekday rate (×1.5) was applied to the calendar span
  });
});

describe('shelf buffer — the volatility and the weekday peak are not stacked (substock behind the shelf)', () => {
  const m = { ...base, usageCv: 1, weekdayPeakFactor: 1.96, weekdayPeakDay: 1 } as Med;
  it('uses the bigger of (auto volatility capped at 1.5) and the weekday peak, not their product', () => {
    const b = parBreakdown(m, 4, 21)!;
    expect(b.shelfBuffer).toBe(1.5);        // volatility 2.0 → capped 1.5; weekday peak over a 4-day window = 1.24
    const old = parBreakdown({ ...m, noSubstock: true } as Med, 4, 21)!; // a med with no substock keeps the full product
    expect(old.shelfBuffer).toBeCloseTo(2 * (1 + 0.96 / 21), 5);
    const noCv = parBreakdown({ ...base, usageCv: 0, weekdayPeakFactor: 3 } as Med, 4, 21)!;
    expect(noCv.shelfBuffer).toBeCloseTo(1 + 2 / 4, 5); // weekday peak alone can still be the larger one
  });
  it('a hand-typed volatility above the cap still wins (a known future risk)', () => {
    expect(parBreakdown({ ...base, volatility: 2.4, usageCv: 1 } as Med, 4, 21)!.shelfBuffer).toBe(2.4);
  });
  it('the example from the field: rate 483/day, 4 days — Max drops from ×2.48 to ×1.5 of the plain need, substock par unchanged', () => {
    const med = { ...base, used30: Math.round(483.2 * 19.95), usedPrev30: 0, usageCv: 1, weekdayPeakFactor: 1.96, weekdayPeakDay: 1, volatility: 1 } as Med;
    const b = parBreakdown(med, 4, 21)!;
    expect(b.floor).toBeGreaterThanOrEqual(2800);
    expect(b.floor).toBeLessThanOrEqual(3000);   // was ≈ 4,800
    expect(b.sub).toBeGreaterThan(b.floor * 2.5); // sub par / Max is now ≈ 3.3x instead of 2.0x
  });
});

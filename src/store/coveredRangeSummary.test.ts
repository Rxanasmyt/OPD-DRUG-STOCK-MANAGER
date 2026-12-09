import { describe, it, expect } from 'vitest';
import { summarizeCoveredRange } from './selectors';
import { thRangeLabelIso } from '../utils/format';

describe('thRangeLabelIso', () => {
  it('formats single day, same month, cross month and cross year in Buddhist years', () => {
    expect(thRangeLabelIso('2026-12-04', '2026-12-04')).toBe('4 ธ.ค. 2569');
    expect(thRangeLabelIso('2026-12-04', '2026-12-07')).toBe('4–7 ธ.ค. 2569');
    expect(thRangeLabelIso('2026-11-30', '2026-12-02')).toBe('30 พ.ย. – 2 ธ.ค. 2569');
    expect(thRangeLabelIso('2026-12-30', '2027-01-02')).toBe('30 ธ.ค. 2569 – 2 ม.ค. 2570');
  });
});

describe('summarizeCoveredRange', () => {
  it('counts calendar days and working days (Fri 4 – Mon 7 Dec 2026 = 4 days, 2 working days)', () => {
    const r = summarizeCoveredRange({ fromIso: '2026-12-04', toIso: '2026-12-07', lastCoveredTo: '2026-12-03', yesterdayIso: '2026-12-07' });
    expect(r).toMatchObject({ days: 4, workdays: 2, skippedBefore: null, shortOfYesterday: null, overlapDays: 0 });
  });
  it('warns when the range stops before yesterday and a working day is left over', () => {
    const r = summarizeCoveredRange({ fromIso: '2026-12-04', toIso: '2026-12-07', lastCoveredTo: '2026-12-03', yesterdayIso: '2026-12-08' });
    expect(r?.shortOfYesterday).toMatchObject({ workdays: 1, fromIso: '2026-12-08', toIso: '2026-12-08', hasHoliday: false });
  });
  it('flags a holiday gap inside the uncovered stretch', () => {
    const r = summarizeCoveredRange({ fromIso: '2026-12-03', toIso: '2026-12-03', lastCoveredTo: '2026-12-02', yesterdayIso: '2026-12-08' });
    expect(r?.shortOfYesterday).toMatchObject({ workdays: 3, hasHoliday: true });
  });
  it('ignores an uncovered stretch that is only a weekend', () => {
    const r = summarizeCoveredRange({ fromIso: '2026-12-04', toIso: '2026-12-04', lastCoveredTo: '2026-12-03', yesterdayIso: '2026-12-06' });
    expect(r?.shortOfYesterday).toBeNull();
  });
  it('reports working days skipped before the range and overlap with already-covered days', () => {
    const skip = summarizeCoveredRange({ fromIso: '2026-12-07', toIso: '2026-12-07', lastCoveredTo: '2026-12-02', yesterdayIso: '2026-12-07' });
    expect(skip?.skippedBefore).toMatchObject({ workdays: 2, fromIso: '2026-12-03', toIso: '2026-12-06' });
    const ov = summarizeCoveredRange({ fromIso: '2026-12-03', toIso: '2026-12-07', lastCoveredTo: '2026-12-04', yesterdayIso: '2026-12-07' });
    expect(ov?.overlapDays).toBe(2);
  });
  it('returns null for an invalid range', () => {
    expect(summarizeCoveredRange({ fromIso: '2026-12-08', toIso: '2026-12-07', lastCoveredTo: null, yesterdayIso: '2026-12-08' })).toBeNull();
  });
});

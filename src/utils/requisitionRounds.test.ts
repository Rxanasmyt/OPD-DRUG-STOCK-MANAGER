import { describe, it, expect } from 'vitest';
import { requisitionDueDates, requisitionRoundFor } from './requisitionRounds';

describe('requisitionDueDates — first working day of week 1 and week 3', () => {
  it('matches the sheet tabs: Nov 2026 (1st is a Sunday) and Dec 2026', () => {
    expect(requisitionDueDates(2026, 11).map((d) => d.iso)).toEqual(['2026-11-02', '2026-11-16']);
    expect(requisitionDueDates(2026, 12).map((d) => d.iso)).toEqual(['2026-12-01', '2026-12-14']);
  });
  it('a month starting on a Monday, and one starting on a Saturday', () => {
    expect(requisitionDueDates(2026, 6).map((d) => d.iso)).toEqual(['2026-06-01', '2026-06-15']);
    expect(requisitionDueDates(2026, 8).map((d) => d.iso)).toEqual(['2026-08-03', '2026-08-17']);
  });
});

describe('requisitionRoundFor', () => {
  it('on the due day, between rounds and before the first round of a month', () => {
    const a = requisitionRoundFor('2026-12-01');
    expect(a).toMatchObject({ isDueToday: true, current: { round: 1, iso: '2026-12-01' }, next: { round: 2, iso: '2026-12-14' }, daysToNext: 13 });
    const b = requisitionRoundFor('2026-12-09');
    expect(b).toMatchObject({ isDueToday: false, daysSinceDue: 8, current: { round: 1 }, next: { iso: '2026-12-14' } });
    const c = requisitionRoundFor('2026-12-31');
    expect(c).toMatchObject({ current: { round: 2, iso: '2026-12-14' }, next: { round: 1, iso: '2027-01-04' } }); // Fri 1 Jan is New Year's Day → Mon 4 Jan
    expect(requisitionDueDates(2027, 1).map((d) => d.iso)).toEqual(['2027-01-04', '2027-01-18']); // two weeks apart, not the 11th
  });
});

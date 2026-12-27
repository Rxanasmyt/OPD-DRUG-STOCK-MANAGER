import { describe, it, expect } from 'vitest';
import { thaiHolidaysOf, isWorkingDay, nextWorkingIso } from './thaiHolidays';
import { requisitionDueDates } from './requisitionRounds';

describe('Thai fixed-date holidays and requisition rounds', () => {
  it('weekend holidays get the next working day as substitution', () => {
    const h = thaiHolidaysOf(2026);
    expect(h.has('2026-12-05')).toBe(true); // Sat — วันพ่อ
    expect(h.has('2026-12-07')).toBe(true); // its substitution Monday (the real 2026 one)
    expect(isWorkingDay('2026-12-08')).toBe(true);
    expect(isWorkingDay('2026-12-10')).toBe(false); // วันรัฐธรรมนูญ (Thu)
  });
  it('lunar holidays of 2027 and their substitution days', () => {
    expect(['2027-02-22', '2027-05-20', '2027-07-19'].map(isWorkingDay)).toEqual([false, false, false]);
    expect(['2027-02-23', '2027-05-21', '2028-02-22'].map(isWorkingDay)).toEqual([true, true, true]);
  });
  it('the next working day skips weekends and holidays', () => {
    expect(nextWorkingIso('2026-12-30')).toBe('2027-01-04');
    expect(nextWorkingIso('2026-12-22')).toBe('2026-12-23');
  });
  it('a round on a holiday moves to the next working day; ordinary months unchanged', () => {
    expect(requisitionDueDates(2027, 1).map((d) => d.iso)).toEqual(['2027-01-04', '2027-01-18']); // Fri 1 Jan (New Year) leaves that week no working day, so week 1 starts Mon 4 Jan and week 3 Mon 18 Jan
    expect(requisitionDueDates(2026, 12).map((d) => d.iso)).toEqual(['2026-12-01', '2026-12-14']);
    expect(requisitionDueDates(2026, 11).map((d) => d.iso)).toEqual(['2026-11-02', '2026-11-16']);
    expect(requisitionDueDates(2027, 4).map((d) => d.iso)).toEqual(['2027-04-01', '2027-04-12']); // week 3 starts Mon 12 Apr, a working day (Songkran is 13–15)
  });
});
describe('a round whose first weekday is a holiday', () => {
  it('Songkran week: moves past 13–15 Apr when the round falls inside it', () => {
    // April 2026: weeks from Wed 1, Mon 6 (Chakri Day — moves to Tue 7), Mon 13 (Songkran 13–15 → Thu 16)
    expect(requisitionDueDates(2026, 4).map((d) => d.iso)).toEqual(['2026-04-01', '2026-04-16']);
  });
});

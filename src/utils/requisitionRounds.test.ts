import { describe, it, expect } from 'vitest';
import { isRoundKey, requisitionDueDates, requisitionRoundFor, roundKeyOn, roundLabel, roundLong, sentLabel, shiftRound } from './requisitionRounds';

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

describe('the month and round a sheet belongs to', () => {
  it('follows the calendar, also across the new year', () => {
    expect(['2026-12-01', '2026-12-13', '2026-12-14', '2027-01-03', '2027-01-04', '2027-01-18'].map(roundKeyOn)).toEqual(['2026-12-1', '2026-12-1', '2026-12-2', '2026-12-2', '2027-01-1', '2027-01-2']);
  });
  it('steps forward and back, and every step sorts in the order of time', () => {
    expect([shiftRound('2026-12-2', 1), shiftRound('2027-01-1', -1), shiftRound('2026-12-1', -24), shiftRound('2026-01-1', 47)]).toEqual(['2027-01-1', '2026-12-2', '2025-12-1', '2027-12-2']);
    const all = Array.from({ length: 60 }, (_, i) => shiftRound('2026-01-1', i)); expect(all.every(isRoundKey)).toBe(true); expect([...all].sort()).toEqual(all);
  });
  it('reads as the staff say it', () => {
    expect(roundLabel('2026-12-2')).toBe('ธ.ค. 69 · รอบที่ 2'); expect(roundLong('2027-01-1')).toBe('ประจำเดือนมกราคม 2570 รอบที่ 1');
    expect([sentLabel(undefined), sentLabel('unknown'), sentLabel('2027-01-04')]).toEqual(['ยังไม่บันทึก', 'ไม่ทราบวันส่ง', '04 ม.ค. 70']);
    expect(['2026-13-1', '2026-12-3', '', undefined, 5].some(isRoundKey)).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
// @ts-expect-error untyped script
import { checkInputs, rewriteDayReportNote } from '../scripts/fix-reconcile-covered-range.mjs';
import { parseHosxpDayReport } from './store/selectors';

const ok = { badFrom: '2012-07-04', badTo: '2012-07-04', newFrom: '2026-12-04', newTo: '2026-12-07', batchDate: '2026-12-08', todayIso: '2026-12-10' };
describe('fix-reconcile-covered-range.mjs', () => {
  it('accepts the real 4–7 Dec repair', () => { expect(checkInputs(ok)).toBeNull(); });
  it('refuses bad dates, a range before go-live, ending today or after the batch day, and a no-op', () => {
    expect(checkInputs({ ...ok, newFrom: '4-12-2026' })).toMatch(/YYYY-MM-DD/);
    expect(checkInputs({ ...ok, newFrom: '2026-12-08', newTo: '2026-12-07' })).toMatch(/after/);
    expect(checkInputs({ ...ok, newFrom: '2012-07-05', newTo: '2012-07-05' })).toMatch(/went live/);
    expect(checkInputs({ ...ok, newTo: '2026-12-10' })).toMatch(/before today/);
    expect(checkInputs({ ...ok, newTo: '2026-12-08' })).toMatch(/batch was saved/);
    expect(checkInputs({ ...ok, newFrom: ok.badFrom, newTo: ok.badTo, todayIso: '2027-01-01' })).not.toBeNull();
  });
  it('moves a day report to the new range so the calendar reads it there; leaves other reports alone', () => {
    const note = 'ตัดยอด HOSxP 2012-07-04..2012-07-04 · ยาปกติจ่ายแต่ไม่ถูกตัด 1 รายการ · ชื่อในไฟล์จับคู่ไม่ได้ 0 รายการ\n2012-07-04..2012-07-04\n[zero_qty] X\n\nfp';
    const out = rewriteDayReportNote(note, '2012-07-04', '2012-07-04', '2026-12-04', '2026-12-07')!;
    const r = parseHosxpDayReport(out, 1)!;
    expect([r.fromIso, r.toIso]).toEqual(['2026-12-04', '2026-12-07']);
    expect(out.split('\n')[0]).toContain('2026-12-04..2026-12-07');
    expect(r.reasons.get('X')).toBe('zero_qty');
    expect(rewriteDayReportNote(note.replace(/2012-07-04/g, '2026-12-03'), '2012-07-04', '2012-07-04', '2026-12-04', '2026-12-07')).toBeNull();
  });
});

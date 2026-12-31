import { describe, expect, it } from 'vitest';
import { asKind, cleanLender, isTyped, knownLenders, lenderOf } from './loans';

describe('ยืมจาก รพ.อื่น', () => {
  it('one spelling for one hospital, without the signs that separate a note', () => {
    for (const s of ['สมมติ', 'รพ.สมมติ', 'รพ. สมมติ', 'รพสมมติ', 'โรงพยาบาลสมมติ', '  โรงพยาบาล  สมมติ ']) expect(cleanLender(s)).toBe('รพ.สมมติ');
    expect(cleanLender('ก · ข — ค')).toBe('รพ.ก ข ค'); expect(cleanLender('รพ.')).toBe(''); expect(cleanLender('  ')).toBe(''); expect(cleanLender('สสจ.สมมติ')).toBe('สสจ.สมมติ');
    expect(cleanLender('รพ.สต.สมมติ')).toBe('รพ.สต.สมมติ'); expect(cleanLender(cleanLender('โรงพยาบาล ก'))).toBe('รพ.ก');
  });
  it('reads the lender from the reason, and from the note when there is no reason', () => {
    expect(lenderOf({ reason: 'แก้ไขรายการรับของวันที่ 2026-12-28 10:00 · ยืมจาก รพ.ก ข' })).toBe('รพ.ก ข');
    expect(lenderOf({ note: 'ใบเบิก 7 · lot A exp ไม่ระบุ · ยืมจาก รพ.ก — ไม่มี substock' })).toBe('รพ.ก');
    expect(lenderOf({ note: 'ใบเบิก 7 · lot A' })).toBe(''); expect(lenderOf({ reason: '↩ ยกเลิกรายการคืน · คืนของที่ยืม (ยังไม่ผ่านตรวจรับ)' })).toBe('');
    expect(lenderOf({ reason: 'แก้ไข', note: 'lot A exp B · รับล่วงหน้า รอใบจริง · แก้จาก ยืมจาก รพ.ก' })).toBe('');
  });
  it('changing the kind leaves nothing of the kind before, and never touches a lot that was typed', () => {
    const it0 = { medId: 'm', name: 'x', unit: 'u', qty: 5 }, loan = asKind(it0, 'loan', '', 'รพ.ก'), wait = asKind(loan, 'wait', ' 12 ', '');
    expect(loan).toMatchObject({ advance: '', lender: 'รพ.ก', lotNo: 'ยืม รพ.ก' }); expect(wait).toMatchObject({ advance: '12', lotNo: 'รอใบ 12' }); expect(wait.lender).toBeUndefined();
    expect(asKind(wait, 'ok', '', '')).toEqual({ ...it0, lotNo: undefined }); expect(asKind({ ...it0, lotNo: 'B7' }, 'loan', '', 'รพ.ก').lotNo).toBe('B7');
  });
  it('lines of an attached slip are never asked about', () => { expect([{}, { src: 'ใบคลัง' }, { settle: 5 }, { no: '7' }].map(isTyped)).toEqual([true, false, false, false]); });
  it('suggests the names used before, the latest first', () => {
    const a = { lender: 'รพ.ก', ts: 1 } as never, t = (ts: number, n: string) => ({ type: 'receive_from_central', ts, reason: 'ยืมจาก ' + n });
    expect(knownLenders([a], [t(3, 'รพ.ข'), t(2, 'รพ.ก')])).toEqual(['รพ.ข', 'รพ.ก']); expect(knownLenders(null, [])).toEqual([]);
  });
});

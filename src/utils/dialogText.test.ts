import { describe, it, expect } from 'vitest';
import { readDialogText } from './dialogText';
import { assessCount, describeFindings } from './entryGuard';

describe('readDialogText', () => {
  it('splits a message into headline, text and bullets, and drops the leading mark (the icon says it)', () => {
    const t = readDialogText('⚠️ ตรวจก่อนบันทึก — เติมหน้างาน\n• ยา ก — เกิน Max\n\nยืนยันว่าถูกต้อง?');
    expect(t.tone).toBe('warn');
    expect(t.title).toBe('ตรวจก่อนบันทึก — เติมหน้างาน');
    expect(t.body).toEqual([{ kind: 'bullet', text: 'ยา ก — เกิน Max' }, { kind: 'text', text: 'ยืนยันว่าถูกต้อง?' }]);
  });

  it('a plain question is "ask"; something that cannot be undone is "stop"', () => {
    expect(readDialogText('ล้างตะกร้าเติมหน้างานทั้งหมด?').tone).toBe('ask');
    expect(readDialogText('ตัด lot A ออกจาก substock ถาวร?\nกู้คืนไม่ได้').tone).toBe('stop');
    expect(readDialogText('🔁 สลับที่นับ — ตรวจก่อนบันทึก\nตั้งใจใช่ไหม?').tone).toBe('warn');
  });

  it('the "counted the wrong place" guard reaches the person as "stop"', () => {
    const f = assessCount({ name: 'Sertraline', unit: 'เม็ด', scope: 'floor', counted: 810, system: 354, other: 810, par: 500 });
    expect(readDialogText(describeFindings('นับหน้างาน — Sertraline', f)).tone).toBe('stop');
  });

  it('a one-line message is split after its question', () => {
    const t = readDialogText('ล้างตะกร้าทั้งหมด? จำนวนที่ใส่ไว้จะหายไป');
    expect(t.title).toBe('ล้างตะกร้าทั้งหมด?');
    expect(t.body).toEqual([{ kind: 'text', text: 'จำนวนที่ใส่ไว้จะหายไป' }]);
  });

  it('never loses words', () => {
    const msg = 'HN 1 เพิ่งคืนยาเหล่านี้ไปแล้ววันนี้:\n• ก (คืนไปแล้ว 5)\nบันทึกคืนซ้ำอีกครั้งใช่ไหม?';
    const t = readDialogText(msg);
    expect([t.title, ...t.body.map((b) => b.text)].join(' ')).toBe(msg.replace('• ', '').replace(/\n/g, ' '));
  });
});

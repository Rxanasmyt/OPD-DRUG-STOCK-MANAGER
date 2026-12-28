// App-wide polish: toast tone, collapsible screen intro.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toastTone } from './Toast';
import { ScreenIntro } from './ScreenIntro';

describe('toastTone', () => {
  it('reads failure, warning, success and neutral messages', () => {
    expect(toastTone('บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง')).toBe('err');
    expect(toastTone('คัดลอกไม่ได้ — คัดลอกลิงก์จากแถบที่อยู่')).toBe('err');
    expect(toastTone('ต้องกรอก HN ผู้ป่วยสำหรับการคืนยา')).toBe('warn');
    expect(toastTone('กำลังแก้ไขรายการในตะกร้าอยู่ — กด “บันทึกการแก้ไข” ก่อน')).toBe('warn');
    expect(toastTone('บันทึกรับคืนแล้ว · Paracetamol +5 เม็ด')).toBe('ok');
    expect(toastTone('กำลังโหลด…')).toBe('info');
    // a finished action that goes on with advice is still a confirmation
    expect(toastTone('ใส่จำนวนตาม par ให้ทุกรายการที่ต่ำกว่าเกณฑ์แล้ว — ปรับได้ก่อนยืนยัน')).toBe('ok');
    expect(toastTone('ยังไม่ได้เลือกยา')).toBe('err'); // "ไม่ได้" wins
    expect(toastTone('ยังไม่มีรายการ')).toBe('warn');
    // says why nothing was done: "แล้ว" in it is no confirmation (a refused receipt used to come with a green tick)
    for (const t of ['ใบรับมีของที่รับล่วงหน้าค้างอยู่ — กดรับเข้าหรือลบออกก่อน แล้วค่อยใส่รายการนี้', 'มีรายการที่ถูกลบออกจากระบบไปแล้ว — กลับไปลบรายการนั้นออกจากรายการรับเข้าก่อน', 'substock เหลือไม่พอสำหรับ X — ยังไม่ตัดยอด ตรวจรายการแล้วกดอีกครั้ง', 'X ถูกปิดใช้งานแล้ว — ติดต่อแอดมินก่อนรับ/เติมยานี้']) expect(toastTone(t)).toBe('warn');
    for (const t of ['ยกเลิกรายการคืนแล้ว · X −5 เม็ด (ชั้นเหลือไม่พอ หักได้เท่านี้)', 'รับเข้าสำเร็จ · ใบเบิก 1 · 4 รายการ', 'เพิ่มลงใบรับแล้ว 4 ตัว — ตรวจแล้วกด “รับเข้า substock” ด้านล่าง']) expect(toastTone(t)).toBe('ok');
  });
});

describe('ScreenIntro', () => {
  it('shows the one-line headline, keeps the full text one tap away', async () => {
    const user = userEvent.setup();
    render(<ScreenIntro icon="🔃" title="หัวข้อสั้น">คำอธิบายยาวทั้งหมด</ScreenIntro>);
    const d = screen.getByTestId('screen-intro') as HTMLDetailsElement;
    expect(d.open).toBe(false);
    expect(screen.getByText('หัวข้อสั้น')).toBeInTheDocument();
    await user.click(screen.getByText('อ่านเพิ่ม'));
    expect(d.open).toBe(true);
    expect(screen.getByText('คำอธิบายยาวทั้งหมด')).toBeInTheDocument();
  });
});

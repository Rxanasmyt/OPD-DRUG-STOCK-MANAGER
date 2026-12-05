// "ปรับยอด" is no longer a separate tile on the คืนยา / ยาเสีย / ยาหมดอายุ screen (counting differences belong to นับสต็อก, which sets the real number and can also ADD).
// Two reasons that only ever made sense as a removal live on under "ยาเสีย / ตัดออก" — they are still booked as type 'adjust' so the stock card / reports keep calling them
// "ปรับยอด" (not "ยาเสีย/ชำรุด").
export const ADJUST_STYLE_REASONS = ['เบิกใช้ในหน่วยงาน', 'บันทึกจ่ายผิดรายการ'];

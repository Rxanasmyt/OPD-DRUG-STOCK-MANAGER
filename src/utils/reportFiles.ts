import type { ReportTab } from '../types';

/** The file each report's "Export CSV" saves; the button names it. The tabs without that button (own date range, own export) keep an entry for the type only. */
export const REPORT_FILES: Record<ReportTab, string> = {
  exec: 'ภาพรวมผู้บริหาร.csv', aging: 'อายุยาคงคลัง.csv', category: 'มูลค่าแยกหมวดยา.csv', turn: 'อัตราหมุนเวียน.csv', disc: 'ปรับยอดและคลาดเคลื่อน.csv', insights: 'วิเคราะห์การใช้ยา.csv',
  kpi: 'ตัวชี้วัด.csv', usage: 'สถิติการใช้ยา.csv', stockasof: 'ยอดคงคลังย้อนหลัง.csv', returns: 'คืนยา.csv', rdash: 'แดชบอร์ดคืนยา.csv', results: 'ผลการใช้แอป.csv', replenish: 'เติมหน้างาน.csv', refcheck: 'เบิกเทียบจ่าย.csv', parsim: 'ทดสอบMinMax.csv', prices: 'ราคายา.csv', goodsin: 'สมุดรับยา.csv',
};

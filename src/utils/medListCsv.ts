import type { Med } from '../types';
import { reqCategoryLabel } from '../data/reqCategories';

/** The formulary as a sheet: identity columns only (no stock, price or par) — for checking the app's drug list against a requisition sheet / HOSxP list,
 * or sharing it, without exposing any quantities. Inactive meds are included and flagged so "missing" and "deactivated" can be told apart. */
export const MED_LIST_HEADER = ['รหัสยา (แอป)', 'ชื่อยา', 'หน่วย', 'รูปแบบยา', 'ใบเบิก', 'รหัสคลังใหญ่', 'สถานะ', 'ชั้นวาง'];
export function medListRows(meds: readonly Med[]): (string | number)[][] {
  const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  return [...meds]
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .map((m) => [m.code, clean(m.name), clean(m.unit), clean(m.dosageForm), m.reqCategory ? reqCategoryLabel(m.reqCategory).replace(/^\S+\s/, '') : '', clean(m.whCode), m.active ? 'ใช้งาน' : 'ปิดใช้งาน', clean(m.bin)]);
}

// The screens behind "เพิ่มเติม", grouped. One list for the two places that show it: the เพิ่มเติม page and the side menu on wide screens.
import { MENU } from './navLabels';
import type { Role, Screen } from './types';

export interface MenuItem { icon: string; tone?: 'red' | 'amber' | undefined; label: string; sub: string; screen: Screen; badge?: number }
export interface MenuGroup { title: string; items: MenuItem[] }

export function moreMenuGroups(role: Role | null | undefined, pendingUsers: number): MenuGroup[] {
  const admin = role === 'admin';
  return [
    {
      title: 'งานประจำวัน',
      items: [
        { icon: '🗑', tone: 'red', label: MENU.adjust, sub: 'ยาเสีย/ชำรุด · ตัดหมดอายุ — บันทึกเหตุผลทุกครั้ง', screen: 'adjust' },
        { icon: '🔢', label: MENU.count, sub: 'ใช้เมื่อสงสัยยอดคลาดเคลื่อน — ไม่บังคับ', screen: 'count' },
      ],
    },
    {
      title: 'จัดการยาและชั้นวาง',
      items: [
        // Editing the master drug record is Admin-only: hidden for everyone else, same as MedsScreen's own block.
        ...(admin ? [{ icon: '💊', label: MENU.meds, sub: 'ชื่อ ขนาด หน่วย ราคา par ชั้นวาง — แก้ทุกอย่างของยาที่นี่', screen: 'meds' as Screen }] : []),
        { icon: '📈', label: MENU.par, sub: 'คำนวณ par แนะนำจากสถิติการใช้ · ตั้งวันแจ้งเตือนหมดอายุ', screen: 'settings' },
      ],
    },
    {
      title: 'รายงานและเอกสาร',
      items: [
        { icon: '📊', label: MENU.report, sub: 'วันหมดอายุ · การใช้ยา · ส่วนต่างจากการนับ', screen: 'report' },
        { icon: '🗂️', tone: 'amber', label: MENU.substockcard, sub: 'รับ-จ่าย-คงเหลือ real-time แทนบัตรกระดาษ — ทุกยา รวมยาที่ไม่มี substock', screen: 'substockcard' },
        { icon: '▣', label: MENU.labels, sub: 'พิมพ์ฉลากตัวยา lot และชั้นวาง', screen: 'labels' },
      ],
    },
    ...(admin ? [{
      title: 'ผู้ดูแลระบบ',
      items: [{ icon: '🛡️', label: MENU.admin, sub: 'ควบคุมบัญชีผู้ใช้ ตามรอยทุกธุรกรรมในระบบ', screen: 'admin' as Screen, badge: pendingUsers }],
    }] : []),
  ];
}

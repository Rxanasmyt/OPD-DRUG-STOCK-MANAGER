// The exercises of the practice site, in the order of a working day. Names of tabs and buttons come from the app itself where it has them in one place.
import { TAB, MENU } from '../src/navLabels';
import type { Screen } from '../src/types';
import { LATE_REFILL_REASON } from '../src/store/selectors';
import { isReversalReason } from '../src/utils/returnReasons';
import { OOC_NO, SLIP_NO, type FileKind } from './data';

type Row = Record<string, unknown> & { id: string };
export type Look = (collection: string) => Row[];
export interface Lesson {
  id: string; when: string; title: string; steps: string[]; screen: Screen; tab?: 'in' | 'wait' | 'order'; file?: FileKind;
  /** Done when the practice data shows it, `since` this practice began. */
  done: (look: Look, since: number) => boolean;
}
const fresh = (look: Look, since: number, type: string, more: (t: Row) => boolean = () => true) => look('txs').some((t) => t.type === type && (t.ts as number) > since && !isReversalReason(t.reason as string | undefined) && more(t));
const note = (t: Row) => String(t.note ?? '');

export const LESSONS: Lesson[] = [
  { id: 'hosxp', when: 'ทุกเช้า', title: 'ตัดยอดตามไฟล์ HOSxP', screen: 'reconcile', file: 'hosxp',
    steps: [`เปิดแท็บ “${TAB.reconcile}” แล้วแนบไฟล์ของเมื่อวาน`, 'ดูรายการที่แอปถาม เช่น ยาที่ไม่มีในแอป แล้วเลือกข้ามหรือจับคู่', 'ถ้าชั้นมีไม่พอ แอปตัดเท่าที่ชั้นมี (ติ๊ก “เติมแล้วลืมลง” เฉพาะยาที่เติมไปจริง)', 'กดปุ่มตัดยอดด้านล่าง แล้วดูสรุปว่าตัดไปกี่รายการ และนับชั้นของยาที่ยอดไม่พอ'],
    done: (l, s) => fresh(l, s, 'reconcile_hosxp') },
  { id: 'refill', when: 'หลังตัดยอด', title: 'เติมยาจาก substock ขึ้นชั้นวาง', screen: 'transfer',
    steps: [`แท็บ “${TAB.transfer}” เรียงตัวที่ต้องเติมไว้ให้แล้ว`, 'กดเพิ่มทีละกล่องตามจำนวนที่หยิบจริง', 'กด “บันทึกเติม” อ่านที่แอปทวนแล้วยืนยัน — ยอด substock ลด ยอดชั้นวางเพิ่ม', 'หลายตัวพร้อมกัน ลอง “ลงตามใบ”: หน้าเหมือนใบที่พิมพ์ ครบแตะ ✓ ไม่ครบใส่ที่หยิบจริง แล้วบันทึกครั้งเดียว ยอดไม่ตรงกดปุ่มบนสุด “นับชั้นวางยา” หรือ “นับ substock”', 'ในใบเลือก “เรียงตาม” ชั้น substock ตอนหยิบ หรือชั้นวางยาตอนเติมได้ ลงผิดแตะบรรทัดนั้นแล้วกด “ลงผิด ยกเลิก”'],
    done: (l, s) => fresh(l, s, 'transfer_to_floor', (t) => t.reason !== LATE_REFILL_REASON) },
  { id: 'return', when: 'เวรบ่าย', title: 'ลงยาที่ผู้ป่วยคืน', screen: 'returns',
    steps: [`“${TAB.more}” → “${MENU.returns}”`, 'ใส่ HN สมมติ เช่น 9900009 (อย่าใช้ HN จริง)', 'เลือกยา ใส่จำนวน เลือกเหตุผล แล้วบันทึก อ่านที่แอปทวนแล้วกดยืนยัน — ยากลับเข้าชั้นวาง'],
    done: (l, s) => l('returns').some((r) => (r.ts as number) > s) },
  { id: 'writeoff', when: 'เมื่อพบ', title: 'ลงยาเสียหรือยาหมดอายุ', screen: 'adjust',
    steps: [`“${TAB.more}” → “${MENU.adjust}”`, 'เลือกยาและจำนวน แล้วเลือกเหตุผล', 'บันทึก อ่านที่แอปทวนแล้วกดยืนยัน ดูว่ายอดลดลง'],
    done: (l, s) => fresh(l, s, 'damaged') || fresh(l, s, 'expired') },
  { id: 'count', when: 'ก่อนออกใบขอเบิก', title: 'นับสต็อก', screen: 'count',
    steps: [`“${TAB.more}” → “${MENU.count}”`, 'เลือกนับหน้างานหรือ substock', 'ใส่จำนวนที่นับได้สัก 2–3 ตัว แล้วบันทึก (ยอดไหนจะเปลี่ยน แอปให้ยืนยันก่อน)'],
    done: (l, s) => fresh(l, s, 'count') },
  { id: 'order', when: 'สัปดาห์ที่ 1 และ 3', title: 'ออกใบขอเบิกจากคลังใหญ่', screen: 'receive', tab: 'order',
    steps: [`แท็บ “${TAB.receive}” → แท็บย่อย “ขอเบิก”`, 'เปิด “ใบขอเบิกจากคลังใหญ่ (แยกตามหมวด)” แล้วลอง “1. นับในแอป”: ใบตรวจนับในแอป ตรงแตะ ✓ ไม่ตรงใส่ที่นับได้ แตะผิดบรรทัดกด “ยกเลิกการนับนี้”', 'กลับมากด “2. ออกใบขอเบิก” ในหมวดที่ยังไม่ได้ออก', 'เลือกรอบ กด “ดูใบก่อนออก” ตรวจจำนวนที่ขอ แล้วกดออกใบ (ของจริงให้นับยาให้ครบก่อน)', 'หน้าพิมพ์จะเปิดขึ้น (มีตัวหนังสือ “โหมดฝึก” กำกับ) ปิดได้เลยไม่ต้องพิมพ์จริง'],
    done: (l, s) => l('whRequestRounds').some((r) => (r.printedAt as number) > s) },
  { id: 'slip', when: 'เมื่อของมาถึง', title: 'รับยาเข้าทั้งใบด้วยไฟล์ใบเบิก', screen: 'receive', tab: 'in', file: 'slip',
    steps: [`แท็บ “${TAB.receive}” แล้วแนบไฟล์ใบเบิกจากคลัง`, 'เปิด “ดูรายการ” เทียบจำนวนกับของจริง', 'กด “รับเข้า substock … รายการ” แล้วยืนยัน เข้าทั้งใบในครั้งเดียว'],
    done: (l, s) => fresh(l, s, 'receive_from_central', (t) => note(t).includes(SLIP_NO)) },
  { id: 'typed', when: 'ถ้าไม่มีไฟล์', title: 'รับยาเข้าทีละตัว', screen: 'receive', tab: 'in',
    steps: ['พิมพ์ชื่อยาในช่องค้นหา แล้วแตะชื่อยา', 'ช่องบนใส่จำนวนกล่อง ช่อง “เศษ” ใส่เม็ดที่ไม่เต็มกล่อง ดูยอด “รวม” (lot และวันหมดอายุเว้นได้) แล้วกด “เพิ่มลงใบรับ”', 'เลือกประเภทการรับเข้า: ผ่านตรวจรับแล้ว ยังไม่ผ่าน หรือยืมจาก รพ.อื่น (ใส่ชื่อ รพ. สมมติ)', 'กด “รับเข้า substock” — ถ้าไม่กดปุ่มนี้ ยายังไม่เข้าระบบ'],
    done: (l, s) => fresh(l, s, 'receive_from_central', (t) => !note(t).includes('ใบคลัง')) },
  { id: 'ooc', when: 'ของมาก่อนใบจริง', title: 'รับใบที่จ่ายก่อนตรวจรับ (OOC)', screen: 'receive', tab: 'in', file: 'ooc',
    steps: ['แนบไฟล์ใบที่จ่ายก่อนตรวจรับ แอปรู้เองว่าเป็นใบล่วงหน้า', 'กดรับเข้า ยาใช้ได้ทันที', 'เปิดแท็บ “รอตรวจรับ / ยืม” ดูว่ายาอะไรยังรอใบจริง'],
    done: (l, s) => fresh(l, s, 'receive_from_central', (t) => note(t).includes(OOC_NO)) },
  { id: 'real', when: 'ใบจริงมาถึง', title: 'แนบใบจริงของยาที่รับไปก่อน', screen: 'receive', tab: 'in', file: 'real',
    steps: ['ทำข้อ “รับใบที่จ่ายก่อนตรวจรับ” ก่อน แล้วแนบไฟล์ใบจริง', 'แอปถามว่าเป็นของชุดเดิมไหม ตอบ “ใช่”', 'กดรับเข้า — ยอดไม่เพิ่มซ้ำ และแท็บ “รอตรวจรับ / ยืม” ว่างลง'],
    done: (l) => l('advances').some((a) => (a.real as string[] | undefined)?.length) },
  { id: 'undo', when: 'เมื่อลงผิด', title: 'แก้ไขหรือยกเลิกรายการที่ลงผิด', screen: 'receive', tab: 'in',
    steps: ['ท้ายหน้าเติมหน้างาน รับเข้า หรือนับสต็อก มีรายการล่าสุดของฉัน', 'เปิดดู แล้วกด “ยกเลิก” หรือ “ยกเลิกทั้งใบ” ถ้ารับเข้าผิดแค่จำนวนหรือประเภทการรับเข้า กด “แก้ไข”', 'ยอดกลับเป็นตามจริง และประวัติยังอยู่ครบ'],
    done: (l, s) => l('txs').some((t) => (t.ts as number) > s && isReversalReason(t.reason as string | undefined)) },
];

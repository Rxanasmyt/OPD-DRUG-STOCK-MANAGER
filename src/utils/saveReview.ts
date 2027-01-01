// The words of the question before a save (SaveReview, shown by components/SaveReviewBody.tsx).
import type { AdjType, Med, RecvItem, SaveReview } from '../types';
import { usesSubstock } from '../store/selectors';
import { boxSum, isBoxed } from './boxQty';
import { expLabel, lotLabel, nf } from './format';

const short = (unit: string): string => unit.replace(/\s*\(.*\)\s*$/, '').trim() || unit;
/** An amount the way it was picked up, in boxes, with the same in the drug's own unit beside it: both stand there, so a box typed as a tablet shows. */
export function entered(q: number, m: Pick<Med, 'packSize' | 'unit'>): { amount: string; eq?: string } {
  const pack = m.packSize, u = short(m.unit);
  if (!isBoxed(pack) || q < pack) return { amount: nf(q) + ' ' + u };
  const rest = q % pack;
  return { amount: nf(Math.floor(q / pack)) + ' กล่อง' + (rest ? ' + ' + nf(rest) + ' ' + u : ''), eq: '= ' + nf(q) + ' ' + u };
}
/** Far more than the drug ever holds: usually a digit too many. null when it is not. */
export const hugeQty = (q: number, m: Pick<Med, 'packSize' | 'unit' | 'parFloor'>): string | null =>
  q > Math.max(m.parFloor, 20) * 8 ? nf(q) + ' ' + m.unit + (boxSum(q, m.packSize) ? ' (' + boxSum(q, m.packSize) + ')' : '') + ' มากผิดปกติเมื่อเทียบกับ Max ' + nf(m.parFloor) + ' — พิมพ์จำนวนถูกแล้วใช่ไหม?' : null;
export const adjTypeLabel = (t: AdjType): string => ({ damaged: 'ยาเสีย / ตัดออก', expired: 'ยาหมดอายุ', adjust: 'ปรับยอด', return: 'คืนยา' })[t];

/** A receipt line that is only written down: nothing is added to the balance. */
export const staysPut = (it: Pick<RecvItem, 'qty' | 'counted'>): boolean => it.qty <= 0 || !!it.counted;

export function receiveReview(items: readonly RecvItem[], meds: readonly Med[], sub: (id: Med['id']) => number): SaveReview {
  const nos = [...new Set(items.flatMap((it) => (it.no || it.advance ? [it.no || it.advance!] : [])))], lenders = [...new Set(items.flatMap((it) => (it.lender ? [it.lender] : [])))];
  const waiting = items.filter((it) => it.advance !== undefined && !it.lender).length, lent = items.filter((it) => it.lender).length, ok = items.length - waiting - lent;
  const kinds = [ok ? 'ผ่านตรวจรับแล้ว' : '', waiting ? 'ยังไม่ผ่านตรวจรับ' : '', lent ? 'ยืมจาก ' + lenders.join(', ') : ''].filter(Boolean);
  const facts: [string, string][] = [['ประเภท', kinds.join(' · ')], ...(nos.length ? [['เลขที่ใบ', nos.join(', ')] as [string, string]] : [])];
  // The real slip of goods received earlier, or goods already counted: written down, and the balance stays. Saying "receive" there reads as receiving twice.
  const still = items.every(staysPut), early = items.filter((it) => it.qty > 0 && (it.settle ?? 0) > 0);
  const one = items.length === 1 ? items[0]! : null, m = one && meds.find((x) => x.id === one.medId);
  if (one && m && one.qty > 0) {
    const stage = usesSubstock(m), from = stage ? sub(m.id) : m.floor, said = entered(one.qty, m);
    if (one.lotNo && !one.lender && one.advance === undefined) facts.push(['Lot', lotLabel(one.lotNo)]);
    if (one.exp) facts.push(['หมดอายุ', expLabel(one.exp)]);
    if (early.length) facts.push(['รับล่วงหน้าแล้ว', nf(one.settle!) + ' ' + m.unit + ' ไม่บวกซ้ำ']);
    if (one.counted) facts.push(['ยอดคงเหลือ', 'นับรวมไว้แล้ว ไม่บวกซ้ำ']);
    return { title: still ? 'ลงรับโดยยอดไม่เพิ่ม ถูกต้องไหม?' : 'รับยาเข้า' + (stage ? ' substock' : 'ชั้นหน้างาน') + ' ถูกต้องไหม?', drug: { id: m.id, name: m.name, code: m.code }, ...said, facts, yes: (still ? 'ยืนยันลงรับ ' : 'ยืนยันรับเข้า ') + said.amount,
      moves: [{ place: stage ? 'substock' : 'ชั้นหน้างาน', from, to: one.counted ? from : from + one.qty, by: one.counted ? 0 : one.qty, unit: m.unit }] };
  }
  return { title: (still ? 'ลงรับ ' : 'รับยาเข้า ') + nf(items.length) + ' รายการ' + (still ? ' ยอดไม่เพิ่ม' : '') + ' ถูกต้องไหม?', facts, yes: (still ? 'ยืนยันลงรับ ' : 'ยืนยันรับเข้า ') + nf(items.length) + ' รายการ',
    items: items.map((it) => {
      const d = meds.find((x) => x.id === it.medId), said = d ? entered(it.qty, d) : { amount: nf(it.qty) + ' ' + it.unit };
      return { id: it.medId, name: it.name, text: it.qty > 0 ? said.amount + ('eq' in said && said.eq ? ' ' + said.eq : '') + (it.counted ? ' (นับรวมแล้ว)' : '') + (it.settle ? ' (รับล่วงหน้าแล้ว ' + nf(it.settle) + ')' : '') : 'รับล่วงหน้าแล้ว ' + nf(it.settle ?? 0) + ' ' + short(it.unit) + ' ไม่บวกซ้ำ' };
    }) };
}

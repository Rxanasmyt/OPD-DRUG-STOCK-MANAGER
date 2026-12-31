// Return (คืนยา) reasons, grouped so a long list stays quick to pick from, plus the reversal convention.
// Stored strings are the reason text itself (txs.reason / returns.reason) — existing ones must never be renamed:
// ADR_RETURN_REASON drives the repeat-ADR report (selectors.ts), and old records carry these exact strings.
import type { DrugReturnRecord } from '../types';
import { thDate } from './format';

export const ADR_RETURN_REASON = 'แพ้ยา/ผลข้างเคียงการรักษา';

export interface ReasonGroup { key: string; icon: string; label: string; reasons: string[] }

export const RETURN_REASON_GROUPS: ReasonGroup[] = [
  { key: 'treat', icon: '🩺', label: 'การรักษา', reasons: ['ปรับเปลี่ยนการรักษา', ADR_RETURN_REASON, 'แพทย์สั่งหยุดยา', 'อาการดีขึ้น/หายแล้ว'] },
  { key: 'patient', icon: '👤', label: 'ผู้ป่วย', reasons: ['Non-compliance', 'ไม่ประสงค์รับยา', 'ผู้ป่วยเสียชีวิต', 'ย้ายสถานพยาบาล/จำหน่ายผู้ป่วย'] },
  { key: 'qty', icon: '📦', label: 'ปริมาณยาเหลือ', reasons: ['ได้ยาเกินจากวันนัดรอบก่อน', 'ยาตามอาการเหลือ', 'ยาโรคเรื้อรังเหลือเยอะ'] },
  { key: 'error', icon: '⚠️', label: 'ความคลาดเคลื่อน', reasons: ['จ่ายยาผิดตัว/ผิดความแรง', 'จ่ายยาเกิน/ผิดจำนวน', 'ยกเลิกใบสั่งยา (ยังไม่ได้ส่งมอบ)'] },
  { key: 'unit', icon: '🏥', label: 'หน่วยงาน', reasons: ['ยาเหลือจากหน่วยงาน/ตึกผู้ป่วย', 'ยาตู้ฉุกเฉิน/รถ Refer ไม่ได้ใช้'] },
];

export const RETURN_REASONS: string[] = RETURN_REASON_GROUPS.flatMap((g) => g.reasons);

/** A cancelled return is recorded as a NEW row (txs/returns are append-only in firestore.rules), never an edit/delete:
 * its reason is REVERSAL_PREFIX + the original reason, and its note carries "#<original returns doc id>". */
export const REVERSAL_PREFIX = '↩ ยกเลิกรายการคืน · ';
export const isReversalReason = (reason: string | undefined): boolean => !!reason && reason.startsWith(REVERSAL_PREFIX);
/** How a tx's reason reads on screen. Every undo (a cancelled count, refill, receive or return) is stored with REVERSAL_PREFIX —
 * the one marker all the netting code keys on — but "ยกเลิกรายการคืน" is only right for a cancelled RETURN; on a cancelled
 * count/refill/receive it read as if a return had been cancelled. Display only: the stored reason never changes. */
/** Borrowed goods handed back (RETURN_LOAN). Stored as a count-type row like every undo, WITH the undo marker, so nothing that looks at counts — recount lists,
 * "counted just now", discrepancy totals, the substock outflow behind par — takes it for somebody having counted the drug. Its note never starts with "#": it cancels no row. */
export const RETURN_LOAN = 'คืนของที่ยืม';
/** Goods of the warehouse itself handed back: its note ends with the minute they had come, as that decides which requisition they had been counted for. */
export const cameNote = (ts: number): string => ' · รับเมื่อ ' + new Date(ts + 7 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
/** When they had come (the end of that minute), null for any other row. */
export function handedBackCame(t: { type?: string | undefined; note?: string | undefined }): number | null {
  const m = isLoanReturn(t) ? / · รับเมื่อ (\d{4}-\d\d-\d\d) (\d\d:\d\d)$/.exec(t.note!) : null;
  return m ? Date.parse(m[1] + 'T' + m[2] + ':59.999+07:00') : null;
}
export const RETURN_LOAN_REASON = REVERSAL_PREFIX + RETURN_LOAN + ' (ยังไม่ผ่านตรวจรับ)';
export const isLoanReturn = (t: { type?: string | undefined; note?: string | undefined }): boolean => t.type === 'count' && !!t.note?.startsWith(RETURN_LOAN);
/** "… 2026-12-28 09:51", as a corrected receipt keeps the day the goods came (utils/receiptEdit), the Thai way. */
const readStamp = (r: string): string => r.replace(/(\d{4}-\d\d-\d\d) (\d\d:\d\d)$/, (_, d: string, h: string) => thDate(Date.parse(d)) + ' ' + h + ' น.');
export function txReasonLabel(t: { type?: string; reason?: string }): string {
  const r = t.reason ?? '';
  if (!isReversalReason(r) || t.type === 'return') return readStamp(r);
  const rest = r.slice(REVERSAL_PREFIX.length).trim();
  if (rest.startsWith(RETURN_LOAN)) return rest;
  return '↩ ยกเลิกรายการ' + (rest ? ' · ' + rest : '');
}
export const reversalNote = (origId: string, removed: number, unit: string): string => '#' + origId + ' · หักยอดหน้างานจริง ' + removed + ' ' + unit;
export const reversalTargetId = (note: string | undefined): string | null => {
  const m = /^#([A-Za-z0-9]+)\b/.exec(note ?? '');
  return m ? (m[1] ?? null) : null;
};

/** ids of originals that a reversal row in `records` cancels. */
export function reversedIds(records: DrugReturnRecord[]): Set<string> {
  const out = new Set<string>();
  for (const r of records) if (isReversalReason(r.reason)) { const id = reversalTargetId(r.note); if (id) out.add(id); }
  return out;
}

/** For reports: a reversal row counts NEGATIVE (qty and value), so cancelled returns net to zero. */
export function netReturnRecords(records: DrugReturnRecord[]): DrugReturnRecord[] {
  return records.map((r) => (isReversalReason(r.reason) ? { ...r, qty: -Math.abs(r.qty), value: -Math.abs(r.value) } : r));
}

/** Originals that were NOT cancelled — what "how many returns / which patients" should count. */
export function liveReturnRecords(records: DrugReturnRecord[]): DrugReturnRecord[] {
  const cancelled = reversedIds(records);
  return records.filter((r) => !isReversalReason(r.reason) && !(r.id && cancelled.has(r.id)));
}

/** The return rows of the stock ledger that were cancelled. Since 3.422.0 a return and its line in the returns log share one id, which the cancelling row names; in
 * older rows it names the log's id, which no ledger row has — those belong to the newest return before them of the same drug, reason and amount. */
export function cancelledReturnRows<T extends { id: string; type: string; medId?: string | null | undefined; qty: number; ts: number; reason?: string | undefined; note?: string | undefined }>(rows: readonly T[]): Set<string> {
  const out = new Set<string>(), returns = rows.filter((r) => r.type === 'return'), back = returns.filter((r) => isReversalReason(r.reason));
  if (!back.length) return out;
  const given = returns.filter((r) => !isReversalReason(r.reason)), ids = new Set(given.map((r) => r.id)), loose: T[] = [];
  for (const u of back) { const id = reversalTargetId(u.note); if (id && ids.has(id)) out.add(id); else loose.push(u); }
  for (const u of loose) {
    const why = u.reason!.slice(REVERSAL_PREFIX.length), exact = (r: T) => (r.qty === -u.qty ? 1 : 0); // less came off the shelf than was returned when it had been used since
    const own = given.filter((r) => !out.has(r.id) && r.medId === u.medId && r.reason === why && r.ts <= u.ts && r.qty >= -u.qty).sort((a, b) => exact(b) - exact(a) || b.ts - a.ts)[0];
    if (own) out.add(own.id);
  }
  return out;
}

// "แก้ไข" on a received line: the quantity was wrong, or whether the warehouse had accepted the goods. Rows are append-only, so a new quantity is the old row
// cancelled and a new one in its place, saved in one step; the lots change by the difference only. When the place has been counted since, the count has put the
// balance right already: then the record alone is corrected. Accepted or not lives in the list of goods waiting for their slip and moves no stock at all.
// Pure: the store reads and writes, this decides.
import type { Advance, Tx } from '../types';
import { expLabel, hhmmBkk, isoDate, lotLabel, nf } from './format';
import { parseReceiveNote } from './moveUndo';
import { isReversalReason } from './returnReasons';
import { lenderOf, loanText } from './loans';
import { countedAfter, isCountedIn, receivedOf, undoneIn, type CountRow } from './countedGoods';

/** "สมุดรับยาจากคลัง" reads this many days beyond its period for what was put right later. */
export const EDIT_DAYS = 35;
/** The row that takes the place of a corrected one. Its id follows from the old one's, like the cancelling row's (`x`). */
export const editedId = (id: string): string => id + 'e';
/** Rows that another row has taken the place of. */
export const replacedIds = (rows: readonly { id: string }[]): Set<string> => { const all = new Set(rows.map((r) => r.id)); return new Set(rows.flatMap((r) => (all.has(editedId(r.id)) ? [r.id] : []))); };

const EDITED = 'แก้ไขรายการรับของวันที่ ', STAMP = /แก้ไขรายการรับของวันที่ (\d{4}-\d\d-\d\d) (\d\d:\d\d)/;
/** The row is new, the goods are not: when they came in stands in the reason, which the packed history keeps too. (Never in coveredFrom — that says which days HOSxP has been deducted for.) */
export const editedReason = (ts: number): string => EDITED + isoDate(ts) + ' ' + hhmmBkk(ts);
/** When the goods came in, also for a line that was put right on a later day. */
export function receivedTs(t: { ts: number; reason?: string | undefined }): number {
  const m = STAMP.exec(t.reason ?? ''), at = m ? Date.parse(m[1] + 'T' + m[2] + ':00+07:00') : NaN;
  return Number.isFinite(at) ? at : t.ts;
}
/** The same to the very millisecond where the row it took the place of is at hand, so that the line stays among those it was saved with. */
export function cameAt(t: { id: string; ts: number; reason?: string | undefined }, byId: ReadonlyMap<string, { id: string; ts: number; reason?: string | undefined }>): number {
  let x = t; for (let old = byId.get(x.id.slice(0, -1)); old && editedId(old.id) === x.id; old = byId.get(x.id.slice(0, -1))) x = old;
  return receivedTs(x);
}

export const WAITING_NOTE = 'รับล่วงหน้า รอใบจริง';
const FROM = 'แก้จาก ';
/** What the line said before it was put right. */
export const editedFrom = (note: string | undefined): string | null => / · แก้จาก (.+?)(?: · | — |$)/.exec(note ?? '')?.[1] ?? null;
/** The note of the new row: the same slip, lot and source; the boxes, the status and what follows the dash belong to the new quantity. */
export function editedNote(note: string, o: { from: string; boxesFrom?: string | undefined; boxesTo?: string | undefined; waiting: boolean; lender?: string | undefined; tail: string }): string {
  const parts = note.split(' — ')[0]!.split(' · ').filter((p) => p !== WAITING_NOTE && !p.startsWith(loanText('')) && !p.startsWith(FROM) && p !== o.boxesFrom);
  const lot = parts.findIndex((p) => p.startsWith('lot '));
  if (o.boxesTo) parts.splice(lot + 1, 0, o.boxesTo);
  return [...parts, ...(o.lender ? [loanText(o.lender)] : o.waiting ? [WAITING_NOTE] : []), FROM + o.from].join(' · ') + o.tail;
}

export interface LotQty { id: string; qty: number; lotNo?: string | undefined; exp?: number | undefined }
/** The lots a receipt went into: name and expiry as in its note, then the same lot with an expiry that was filled in later. */
export function lotsOfReceipt<L extends LotQty>(lots: readonly L[], note: string | undefined): L[] {
  const n = parseReceiveNote(note); if (!n) return [];
  const same = lots.filter((l) => lotLabel(l.lotNo) === n.lotLabel), exact = (l: L) => expLabel(l.exp) === n.expText, most = (a: L, b: L) => b.qty - a.qty;
  return [...same.filter(exact).sort(most), ...(n.lotLabel === lotLabel(undefined) ? [] : same.filter((l) => !exact(l)).sort(most))];
}
/** The lots after the correction. `add`: units that have no lot to go into. Null: fewer of them are left than have to go. */
export function changeLots(mine: readonly LotQty[], by: number): { set: [string, number][]; add: number } | null {
  if (by === 0) return { set: [], add: 0 };
  if (by > 0) return mine.length ? { set: [[mine[0]!.id, mine[0]!.qty + by]], add: 0 } : { set: [], add: by };
  let need = -by; const set: [string, number][] = [];
  for (const l of mine) { const take = Math.min(need, l.qty); if (take > 0) { set.push([l.id, l.qty - take]); need -= take; } if (!need) return { set, add: 0 }; }
  return null;
}

/** Everything a correction depends on, read from the server when the sheet opens and once more when it is saved. */
export interface ReceiptFacts {
  tx: Tx; medId: string; place: 'substock' | 'floor'; /** cancelled or put right already */ gone: boolean;
  advances: Advance[]; /** the open one */ waiting: Advance | null; /** some of it was set against a real slip, or given back */ used: number;
  /** the place was counted after the goods came: its balance is right */ countedTs: number | null;
  /** by hand since then, on the shelf */ adjusted: { ts: number; qty: number }[];
  /** where the goods went, as far as the lots still tell */ lots: LotQty[];
  /** units of it that can still come out */ left: number;
}
/** `floor`: what is on the shelf now, for goods that went straight there. */
export function factsOf(tx: Tx, after: readonly CountRow[], advances: readonly Advance[], all: readonly LotQty[], floor: number): ReceiptFacts {
  const lots = lotsOfReceipt(all, tx.note), left = tx.to === 'floor' ? floor : lots.reduce((n, l) => n + l.qty, 0);
  const place = tx.to === 'floor' ? 'floor' as const : 'substock' as const, undone = undoneIn(after);
  return {
    tx, medId: tx.medId!, place, gone: undone.has(tx.id), advances: [...advances], waiting: advances.find((a) => a.open) ?? null, used: advances.reduce((n, a) => n + a.settled, 0),
    countedTs: countedAfter(after, { medId: tx.medId!, loc: place, ts: tx.ts }, undone), lots, left,
    adjusted: place === 'floor' ? after.filter((r) => r.medId === tx.medId && r.type === 'adjust' && r.ts > tx.ts && !isReversalReason(r.reason)).map((r) => ({ ts: r.ts, qty: r.qty })) : [],
  };
}

/** What saving would do, for the sheet to show before anybody presses anything. */
export interface EditPlan { qtyChanged: boolean; /** a new row takes its place: the quantity, or who the goods came from */ rowChanged: boolean; statusChanged: boolean; /** by how much the balance changes */ by: number; /** no balance changes, though the quantity does: why */ keep: 'counted-in' | 'counted' | 'asked' | null; /** why it cannot be saved */ stop: string | null; /** a count would settle it */ count?: boolean }
export function planEdit(f: ReceiptFacts, to: number, waiting: boolean, keepAsked: boolean, lender = ''): EditPlan {
  const from = receivedOf(f.tx), qtyChanged = to !== from, lent = (waiting ? lender : '') !== lenderOf(f.tx), rowChanged = qtyChanged || lent, statusChanged = lent || waiting !== !!f.waiting;
  const keep = !rowChanged ? null : isCountedIn(f.tx) ? 'counted-in' as const : f.countedTs != null ? 'counted' as const : qtyChanged && keepAsked && f.adjusted.length ? 'asked' as const : null;
  const by = qtyChanged && !keep ? to - from : 0, base = { qtyChanged, rowChanged, statusChanged, by, keep };
  if (f.gone) return { ...base, stop: 'รายการนี้ถูกยกเลิกหรือแก้ไขไปแล้ว' };
  if (f.used > 0) return { ...base, stop: 'ของชุดนี้หักกับใบจริงหรือคืนไปแล้ว ' + nf(f.used) + ' ' + f.tx.unit + ' จึงแก้ที่นี่ไม่ได้ — ถ้ายอดไม่ตรง ให้นับสต็อก' };
  if (!(to > 0)) return { ...base, stop: 'ใส่จำนวนที่รับจริง — ถ้าไม่ได้รับยานี้เลย ให้กด “ยกเลิก” แทน' };
  if (by < 0 && -by > f.left) return { ...base, count: true, stop: 'ของชุดนี้เหลือใน' + (f.place === 'floor' ? 'หน้างาน ' : ' substock ') + nf(f.left) + ' ' + f.tx.unit + ' ที่เหลือถูกเติมหรือใช้ไปแล้ว จึงแก้ต่ำกว่า ' + nf(from - f.left) + ' ไม่ได้ — นับสต็อกยานี้ก่อน แล้วกลับมาแก้ได้' };
  return { ...base, stop: null };
}
/** The person who entered it, or an admin, within the days a receipt can still be put right. */
export const mayEditReceipt = (l: { by?: string | undefined; cancelled: boolean; booked: number }, me: string, admin: boolean, now: number): boolean => !l.cancelled && l.by !== undefined && (l.by === me || admin) && now - l.booked <= EDIT_DAYS * 86400000;

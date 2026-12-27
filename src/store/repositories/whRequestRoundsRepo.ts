// Repository module for the `whRequestRounds` Firestore collection — one doc per requisition
// category (tab/liquid/injection/external, see data/reqCategories.ts), overwritten every time
// printWarehouseRequestByCategory() (AppContext.tsx) prints that category. Real-world request:
// the hospital's original Google-Sheet-based requisition had a "ยาที่ค้าง" (still outstanding
// from last time) column — see printWarehouseRequestByCategory's own doc comment for the exact
// carryover calculation this backs. Doc id = the category itself, so there's always exactly one
// "last round" per category to compare against — no growing history, no query/index needed to
// find the most recent one.
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query, type DocumentReference } from 'firebase/firestore';
import { getDocs } from './serverRead';
import type { PickListRow, SheetSigner } from '../../utils/print';
import { db } from '../../firebase';
import { REQ_CATEGORIES, type ReqCategory } from '../../data/reqCategories';
import { isoDate } from '../../utils/format';
import { SENT_UNKNOWN, isRoundKey, roundKeyOn, type RoundKey } from '../../utils/requisitionRounds';
import { whSince } from '../selectors';

export interface WhRequestRoundLine {
  /** Units expected from the warehouse because of this sheet: what it asks for, plus `carried`. */
  qty: number;
  /** Part of `qty` still on its way from the sheet before, which this one therefore does not ask for again. */
  carried?: number;
  /** This med's curBalance at the moment this round was printed — see
   * printWarehouseRequestByCategory's own doc comment for why carryover is estimated from this
   * instead of a tx-history scan (state.txs is capped to the 300 most-recent rows app-wide,
   * not reliably deep enough to cover a ~2-week requisition cycle). */
  curBalanceAtPrint: number;
  /** Units of this drug actually RECEIVED (รับเข้า) since the round was printed — incremented by the receive commit, so "ขอ 500 รับ 300 ค้างส่ง 200"
   * is exact instead of inferred from the balance. Absent on rounds printed before this existed (the carry-over then falls back to the estimate). */
  receivedQty?: number;
}

/** What is known about one sheet besides its lines. Written on the current round and on its archived copy alike. */
export interface WhRequestDates {
  /** the month and round it belongs to; absent on sheets issued before 3.431.0 (then the day it was printed decides: periodOf) */
  period?: RoundKey;
  /** the day it was handed to the warehouse, 'YYYY-MM-DD', or SENT_UNKNOWN; absent = nobody has recorded it yet */
  sentOn?: string; sentBy?: string;
  /** the last correction of the two above */
  editedAt?: number; editedBy?: string;
  /** printed by mistake or never sent: nothing on it is owed */
  voidedAt?: number; voidedBy?: string;
}
export const periodOf = (r: { printedAt: number; period?: RoundKey }): RoundKey => (isRoundKey(r.period) ? r.period : roundKeyOn(isoDate(r.printedAt)));
/** Days from handing the sheet over to the first goods, or null when that cannot be told. */
export function roundLeadDays(r: { printedAt: number; sentOn?: string; firstReceivedAt?: number }): number | null {
  if (typeof r.firstReceivedAt !== 'number' || typeof r.printedAt !== 'number' || r.sentOn === SENT_UNKNOWN) return null;
  const d = Math.round(((r.firstReceivedAt - whSince(r)) / 86400000) * 10) / 10;
  return d > 0 ? d : null;
}

export interface WhRequestRound extends WhRequestDates {
  printedAt: number;
  printedBy: string;
  lines: Record<string, WhRequestRoundLine>;
  /** When the FIRST drug of this round was received (set by the receive commit) — the warehouse's real delivery lead time is this − printedAt. */
  firstReceivedAt?: number;
  /** The last ≤ 12 measured lead times (days), carried from print to print: each new print appends the finished previous round's lead. */
  leadHistory?: number[];
  /** The archived sheet this round was issued with (whRequests/{sheetId}); absent on rounds issued before sheets were kept. */
  sheetId?: string;
}

export function whRequestRoundRef(category: ReqCategory): DocumentReference {
  return doc(db, 'whRequestRounds', category);
}

/** One issued requisition, kept as it was printed so it can be printed again word for word, and closed with what had arrived when the next one replaced it. */
export interface WhRequestSheet extends WhRequestDates {
  id: string; category: ReqCategory; printedAt: number; printedBy: string;
  /** JSON of WhSheetBody; '' for a round issued before sheets were kept */
  sheet: string;
  closedAt?: number; closedBy?: string;
  /** when it was replaced: drugs asked for, delivered in full, delivered in part */
  asked?: number; full?: number; part?: number;
  /** JSON of the WhRequestRound this sheet replaced, so that calling the sheet off brings that one back */
  before?: string;
}
export interface WhSheetBody { rows: PickListRow[]; heading: string; sub: string; /** `sub` holds only the counts; the round (`series`) and the day are added when it is printed, as they stand then */ dated?: true; series?: string; banner?: string; /** who signs, as named on the day it was issued */ signers?: SheetSigner[]; held: { name: string; reason: string; since: string; expectedReturn?: string | undefined }[] }

export const whRequestSheetId = (category: ReqCategory, printedAt: number): string => category + '-' + printedAt;
export const whRequestSheetRef = (id: string): DocumentReference => doc(db, 'whRequests', id);
export async function fetchWhRequestSheet(id: string): Promise<WhRequestSheet | null> {
  const s = await getDoc(whRequestSheetRef(id));
  return s.exists() ? { ...(s.data() as Omit<WhRequestSheet, 'id'>), id } : null;
}
export async function fetchWhRequestSheets(n = 24): Promise<WhRequestSheet[]> {
  const s = await getDocs(query(collection(db, 'whRequests'), orderBy('printedAt', 'desc'), limit(n)));
  return s.docs.map((d) => ({ ...(d.data() as Omit<WhRequestSheet, 'id'>), id: d.id })).sort((a, b) => b.printedAt - a.printedAt).slice(0, n);
}

/** Says when any of the four requisitions changed on the server — not what they say, and nothing for how they stand now. Several changes at once are one call. */
export function watchWhRounds(onChange: () => void): () => void {
  let t = 0;
  const off = REQ_CATEGORIES.map((c) => { let first = true; return onSnapshot(whRequestRoundRef(c.id), () => { if (first) { first = false; return; } window.clearTimeout(t); t = window.setTimeout(onChange, 400); }, () => { /* no signal: what was read when the slip was attached still stands */ }); });
  return () => { window.clearTimeout(t); off.forEach((f) => f()); };
}

// Repository module for the `whRequestRounds` Firestore collection — one doc per requisition
// category (tab/liquid/injection/external, see data/reqCategories.ts), overwritten every time
// printWarehouseRequestByCategory() (AppContext.tsx) prints that category. Real-world request:
// the hospital's original Google-Sheet-based requisition had a "ยาที่ค้าง" (still outstanding
// from last time) column — see printWarehouseRequestByCategory's own doc comment for the exact
// carryover calculation this backs. Doc id = the category itself, so there's always exactly one
// "last round" per category to compare against — no growing history, no query/index needed to
// find the most recent one.
import { doc, type DocumentReference } from 'firebase/firestore';
import { db } from '../../firebase';
import type { ReqCategory } from '../../data/reqCategories';

export interface WhRequestRoundLine {
  qty: number;
  /** This med's curBalance at the moment this round was printed — see
   * printWarehouseRequestByCategory's own doc comment for why carryover is estimated from this
   * instead of a tx-history scan (state.txs is capped to the 300 most-recent rows app-wide,
   * not reliably deep enough to cover a ~2-week requisition cycle). */
  curBalanceAtPrint: number;
  /** Units of this drug actually RECEIVED (รับเข้า) since the round was printed — incremented by the receive commit, so "ขอ 500 รับ 300 ค้างส่ง 200"
   * is exact instead of inferred from the balance. Absent on rounds printed before this existed (the carry-over then falls back to the estimate). */
  receivedQty?: number;
}

export interface WhRequestRound {
  printedAt: number;
  printedBy: string;
  lines: Record<string, WhRequestRoundLine>;
  /** When the FIRST drug of this round was received (set by the receive commit) — the warehouse's real delivery lead time is this − printedAt. */
  firstReceivedAt?: number;
  /** The last ≤ 12 measured lead times (days), carried from print to print: each new print appends the finished previous round's lead. */
  leadHistory?: number[];
}

export function whRequestRoundRef(category: ReqCategory): DocumentReference {
  return doc(db, 'whRequestRounds', category);
}

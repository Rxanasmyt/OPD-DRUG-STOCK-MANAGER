// Pure helpers behind the stock card's "ตรวจสอบยอดย้อนหลัง": the card is the paper card's replacement, so its whole history must be checkable —
// per fiscal year (opening → in → out → closing, with year-to-year continuity) and against the live stock.
import { fiscalYear } from './format';
import { isLoanReturn } from './returnReasons';

export interface AuditRow { ts: number; type: string; qty: number; note: string; balance: number }

/** How a row counts in the in / out totals. A cancellation ("ยกเลิก…" / "ย้อน…", logged as a count row whose note starts "#<id> ·") nets against what it
 * cancelled — a cancelled receive reduces RECEIVED, a cancelled refill reduces ISSUED — instead of being filed as a stock-count adjustment. */
export type RowClass = 'in' | 'out' | 'expired' | 'adjust';
export function classifyRow(r: Pick<AuditRow, 'type' | 'qty' | 'note'>, hasSub = true): RowClass {
  if (r.type === 'count' && /^#[A-Za-z0-9]+ · (ย้อนยอด|ยกเลิก)/.test(r.note)) {
    if (/ยกเลิกรับเข้า/.test(r.note)) return 'in';          // −qty cancels a receipt
    // a refill is ISSUED on the substock card (+qty cancels it) but RECEIVED on the shelf card (−qty cancels it)
    if (/ยกเลิกเติมหน้างาน/.test(r.note)) return hasSub ? 'out' : 'in';
    return 'adjust';                                          // a cancelled COUNT: stays an adjustment
  }
  if (isLoanReturn(r)) return 'out'; // borrowed goods handed back really left
  if (r.type === 'count' || r.type === 'adjust') return 'adjust'; // a recount / manual correction is neither a receipt nor an issue
  if (r.type === 'expired') return 'expired';
  if (r.type === 'receive_from_central') return 'in'; // also one of 0: goods a count had taken in already
  return r.qty > 0 ? 'in' : 'out';
}

/** Which column of the card a row belongs in — the SAME rule the totals use, so a column's rows always add up to its total. A recount / manual correction is
 * neither a receipt nor an issue: it goes in its own "ปรับ" column (signed). A cancelled receipt stays in รับ as a NEGATIVE amount, a cancelled refill in จ่าย. */
export type CardCol = 'in' | 'out' | 'adj';
export interface CardCell { col: CardCol; /** in/out: positive normally, negative for a cancellation; adj: signed change to the balance */ amount: number }
export function cardCellOf(r: Pick<AuditRow, 'type' | 'qty' | 'note'>, hasSub = true): CardCell {
  const c = classifyRow(r, hasSub);
  if (c === 'adjust') return { col: 'adj', amount: r.qty };
  if (c === 'in') return { col: 'in', amount: r.qty };
  return { col: 'out', amount: -r.qty }; // 'out' | 'expired'
}

export interface Totals { received: number; dispensed: number; expired: number; counted: number; net: number }
export function totalsOf(rows: Pick<AuditRow, 'type' | 'qty' | 'note'>[], hasSub = true): Totals {
  let received = 0, dispensed = 0, expired = 0, counted = 0;
  for (const r of rows) {
    const c = classifyRow(r, hasSub);
    if (c === 'adjust') counted += r.qty;
    else if (c === 'expired') expired += -r.qty;
    else if (c === 'in') received += r.qty;      // a cancelled receipt arrives here as a NEGATIVE qty → nets down
    else dispensed += -r.qty;                    // a cancelled refill arrives as a POSITIVE qty on the substock side → nets down
  }
  return { received, dispensed, expired, counted, net: received - dispensed - expired + counted };
}

export interface YearAudit { fy: number; opening: number; closing: number; count: number; totals: Totals; continuesFromPrev: boolean | null }
/** One line per fiscal year present in the (chronological) rows. `continuesFromPrev` = this year's opening equals the previous year's closing
 * (always true for a ledger whose balances are chained, so a false is a real red flag); null for the first year. */
export function yearAudits(rows: AuditRow[], hasSub = true): YearAudit[] {
  const by = new Map<number, AuditRow[]>();
  for (const r of rows) { const fy = fiscalYear(r.ts); const a = by.get(fy); if (a) a.push(r); else by.set(fy, [r]); }
  const out: YearAudit[] = [];
  for (const fy of [...by.keys()].sort((a, b) => a - b)) {
    const rs = by.get(fy)!;
    const opening = rs[0]!.balance - rs[0]!.qty;
    const prev = out[out.length - 1];
    out.push({ fy, opening, closing: rs[rs.length - 1]!.balance, count: rs.length, totals: totalsOf(rs, hasSub), continuesFromPrev: prev ? prev.closing === opening : null });
  }
  return out;
}

export interface CardAudit {
  rows: number; firstTs: number | null; lastTs: number | null;
  computed: number; live: number; diff: number; ok: boolean;
  /** first entry after which the running balance is below zero — where the log stops explaining the stock (a missing receipt/opening count) */
  firstNegative: { ts: number; balance: number; index: number } | null;
  years: YearAudit[];
}
export function auditCard(rows: AuditRow[], live: number, hasSub = true): CardAudit {
  const computed = rows.length ? rows[rows.length - 1]!.balance : 0;
  const idx = rows.findIndex((r) => r.balance < 0);
  return {
    rows: rows.length, firstTs: rows.length ? rows[0]!.ts : null, lastTs: rows.length ? rows[rows.length - 1]!.ts : null,
    computed, live, diff: live - computed, ok: live === computed,
    firstNegative: idx >= 0 ? { ts: rows[idx]!.ts, balance: rows[idx]!.balance, index: idx } : null,
    years: yearAudits(rows, hasSub),
  };
}

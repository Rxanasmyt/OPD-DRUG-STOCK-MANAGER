// The ledger drawn as the REAL paper stock card (บัตรคุมยา) — shared by บัตรสต็อก (SubstockCardScreen) and the transfer review screen.
import { Fragment } from 'react';
import type { Med } from '../types';
import { boxBreakdownLabel } from '../store/selectors';
import { nf, thShortDate } from '../utils/format';
import { cardCellOf } from '../utils/cardAudit';
import { lenderOf } from '../utils/loans';
import { RETURN_LOAN, isLoanReturn } from '../utils/returnReasons';

export interface LedgerRow { ts: number; type: string; qty: number; note: string; by: string; balance: number }

// Traceability fix: "จ่าย" alone doesn't say WHY stock left substock — เติมหน้างาน (normal
// dispensing to the floor) and ตัดหมดอายุ (writing off an expired lot) both showed as an
// identical red number with nothing to tell them apart, which is exactly the kind of thing a
// real stock-card review needs to distinguish at a glance. One small icon+label per row fixes
// it without touching the color-coded รับ/จ่าย columns already in place.
//
// Real-world request: "อยากให้ข้อมูลแต่ละประเภทแถบสีคนละสีเพื่อแยกให้ชัดเจน" — the icon above was
// already a per-type signal, but small enough (and similar enough at a glance — 🔢 vs ⚖️, ↘️ vs
// ↗️) that a quick scan down a long history still took real reading, not just looking. `color`
// adds a second, bigger channel (the icon's chip background, and the row's left accent bar — see
// the table body below) that reads at a glance even before the icon/label registers. See
// styles.css's own comment on --tx-receive/--tx-reconcile/--tx-return/--tx-loss for why those
// three are genuinely new tokens rather than reusing --ipd/--fridge/--had (different, unrelated
// flags already live on this exact screen) — transfer_to_floor/count/adjust/ward_move reuse
// var(--green)/var(--amber)/var(--muted) instead, deliberately, for the same reason stated there.
export const TYPE_META: Record<string, { icon: string; label: string; color: string; bg: string }> = {
  receive_from_central: { icon: '📥', label: 'รับจากคลังใหญ่', color: 'var(--tx-receive)', bg: 'var(--tx-receive-bg)' },
  transfer_to_floor: { icon: '🚚', label: 'เติมหน้างาน', color: 'var(--green)', bg: 'var(--green-tint)' },
  expired: { icon: '🗑️', label: 'ตัดหมดอายุ', color: 'var(--tx-loss)', bg: 'var(--tx-loss-bg)' },
  // Generic fallback label for 'count' — labelFor() below always overrides this with a
  // substock-vs-หน้างาน-specific wording instead, since which one applies depends on which
  // ledger side is open (not knowable from the type string alone). Kept here only as the
  // icon/color source and a safety-net label for any caller that doesn't go through labelFor().
  count: { icon: '🔢', label: 'นับสต็อก (ปรับยอด)', color: 'var(--amber)', bg: 'var(--amber-bg)' },
  // The rest only ever show up on a FLOOR ledger (noSubstock med — see fetchFloorLedger) —
  // adjust/return/damaged/reconcile_hosxp/ward_move all only ever touch floor, never substock.
  reconcile_hosxp: { icon: '🧾', label: 'ตัดยอด HOSxP', color: 'var(--tx-reconcile)', bg: 'var(--tx-reconcile-bg)' },
  adjust: { icon: '⚖️', label: 'ปรับยอด', color: 'var(--amber)', bg: 'var(--amber-bg)' },
  return: { icon: '↩️', label: 'คืนยา', color: 'var(--tx-return)', bg: 'var(--tx-return-bg)' },
  damaged: { icon: '💥', label: 'ยาเสีย/ชำรุด', color: 'var(--tx-loss)', bg: 'var(--tx-loss-bg)' },
  ward_move_in: { icon: '↘️', label: 'ย้ายมาจากชั้นอื่น', color: 'var(--muted)', bg: 'var(--border-soft)' },
  ward_move_out: { icon: '↗️', label: 'ย้ายไปชั้นอื่น', color: 'var(--muted)', bg: 'var(--border-soft)' },
};

// Real-world request: "นับสต็อคหน้างานใหม่แล้วคลาดเคลื่อนจากเดิม นับสต็อคsubstockใหม่แล้ว
// คลาดเคลื่อนจากเดิม" — a floor recount and a substock recount both logged as the same flat
// "นับสต็อก (ปรับยอด)" label (TYPE_META.count above), giving no hint which stage was actually
// recounted when read out of context (a printed sheet or CSV row, away from this screen's own
// substock/หน้างาน toggle). Both are always logged type:'count' (commitCount vs commitSubCount
// in AppContext.tsx) and only ever SHOWN on the ledger side that matches which one they are
// (the loc:'substock'/loc:'floor' guard in fetchSubstockLedger/fetchFloorLedger already keeps
// them from bleeding into each other's ledger) — so `hasSub`, already known at every call site
// below, is enough on its own to pick the right wording, with no new data needed.
export function labelFor(type: string, hasSub: boolean, note?: string): string {
  // A cancel (ยกเลิกการนับ / เติมหน้างาน / รับเข้า) is logged as a 'count' row whose note starts "#<id> · ย้อนยอด…/ยกเลิก…" —
  // it is a reversal, not a recount, so the card must not call it "นับสต็อกใหม่".
  if (type === 'count' && note && /^#[A-Za-z0-9]+ · (ย้อนยอด|ยกเลิก)/.test(note)) return 'ยกเลิกรายการ (ย้อนยอด)';
  if (isLoanReturn({ type, note })) return RETURN_LOAN;
  if (type === 'count') return hasSub ? 'นับสต็อก substock ใหม่ (ปรับยอด)' : 'นับสต็อกหน้างานใหม่ (ปรับยอด)';
  return TYPE_META[type]?.label || type;
}


/** Short wording for the "หน่วยเบิก" column (where the quantity came from / went to), like the paper card's own column. */
const SOURCE_SHORT: Record<string, string> = {
  receive_from_central: 'คลังยาใหญ่', transfer_to_floor: 'หน้างาน', expired: 'หมดอายุ', count: 'นับสต็อก', reconcile_hosxp: 'HOSxP',
  adjust: 'ปรับยอด', return: 'คืนยา', damaged: 'เสีย/ชำรุด', ward_move_in: 'ย้ายชั้น', ward_move_out: 'ย้ายชั้น',
};
const PAPER_MIN_LINES = 12; // the paper card is a pre-ruled sheet: blank lines wait below the last entry

/** The ledger drawn like the REAL paper stock card (white sheet, blue ruled grid): hospital / fiscal-year header, the red drug band with the
 * warehouse code + name, ขนาดบรรจุ / ราคา, then วันที่ · รับ · หน่วยเบิก · จ่าย · คงเหลือ with a "ยอดยกมา" first line and quantities written the
 * way the staff write them ("2×500" = 2 boxes of 500). Dates and receipts in blue ink, issues and balance in black, in a handwriting face.
 * Same data and numbers as the list view and the printed card; under each entry a small pencil line keeps the traceable "label — note · by".
 * Screen only — the printed card (printSubstockCardSheet) is unchanged. */
export function PaperLedger({ rows, med, hasSub, yearLabel, minLines = PAPER_MIN_LINES }: { rows: LedgerRow[]; med: Med; hasSub: boolean; yearLabel: string; /** pre-ruled lines on the sheet (blank ones wait below the last entry) */ minLines?: number }) {
  const opening = rows.length ? rows[0]!.balance - rows[0]!.qty : 0;
  // same "2x500" notation as everywhere else in the app
  const box = (n: number) => { const b = boxBreakdownLabel(med, Math.abs(n), true); return b && b.includes('x') ? b : null; };
  // balances keep their sign: a negative running balance means the log and the live stock disagree and must not look like a normal number
  const qtyCell = (n: number, signed = false) => { const b = box(n); const sign = signed && n < 0 ? '-' : ''; return b ? <>{sign}{b.split('+')[0]}{b.includes('+') && <><wbr />+{b.split('+')[1]}</>}<small>{sign}{nf(Math.abs(n))}</small></> : sign + nf(Math.abs(n)); };
  const blanks = Math.max(minLines >= PAPER_MIN_LINES ? 3 : 1, minLines - rows.length - 1);
  return (
    <div className="pcard" data-testid="paper-ledger">
      <div className="pc-h1"><span>โรงพยาบาลกรงปินัง</span><span>ปีงบ.{yearLabel}</span><span /><span /></div>
      <div className="pc-band"><b>{med.whCode || med.code}</b><span>{med.name}</span></div>
      <div className="pc-h2"><span>ขนาดบรรจุ <i>{med.packSize && med.packSize > 1 ? nf(med.packSize) + ' ' + med.unit : med.unit}</i></span><span>ราคา <i>{med.price ? nf(med.price) : ''}</i></span></div>
      <table className="pcard-table">
        <thead>
          <tr>
            <th className="pc-date" scope="col">วันที่</th>
            <th className="pc-num" scope="col">รับ</th>
            <th className="pc-src" scope="col">หน่วยเบิก</th>
            <th className="pc-num" scope="col">จ่าย</th>
            <th className="pc-num pc-bal" scope="col">คงเหลือ</th>
          </tr>
        </thead>
        <tbody>
          <tr className="pc-open"><td className="pc-date">ยอดยกมา</td><td /><td /><td /><td className="pc-num pc-bal">{qtyCell(opening, true)}</td></tr>
          {rows.map((r, i) => {
            const label = labelFor(r.type, hasSub, r.note);
            const text = label + (r.note ? ' — ' + r.note : '');
            const src = label.startsWith('ยกเลิก') ? 'ยกเลิก' : label === RETURN_LOAN ? 'คืนของยืม' : r.type === 'receive_from_central' && lenderOf(r) ? 'ยืม ' + lenderOf(r) : SOURCE_SHORT[r.type] ?? label;
            const cell = cardCellOf(r, hasSub);
            return (
              <Fragment key={i}>
                <tr title={text} className={i === rows.length - 1 ? 'pc-row pc-last' : 'pc-row'} data-type={r.type} style={{ ['--pc-i' as string]: Math.min(i, 14) }}>
                  <td className="pc-date pc-ink-blue">{thShortDate(r.ts)}</td>
                  <td className="pc-num pc-in">{cell.col === 'in' ? qtyCell(cell.amount, true) : null}</td>
                  <td className="pc-src">{src}{cell.col === 'adj' && <small className="pc-adjd" data-testid="paper-adj">ปรับ {r.qty > 0 ? '+' : '−'}{nf(Math.abs(r.qty))}</small>}</td>
                  <td className="pc-num pc-out">{cell.col === 'out' ? qtyCell(cell.amount, true) : null}</td>
                  <td className="pc-num pc-bal">{qtyCell(r.balance, true)}</td>
                </tr>
                {/* the paper has no room for notes, but this card must stay traceable: ONE text run "label — note", exactly as the list view and the printed card say it */}
                <tr className="pc-noterow"><td colSpan={5}><span>{text}</span><em> · โดย {r.by}</em></td></tr>
              </Fragment>
            );
          })}
          {Array.from({ length: blanks }, (_, i) => <tr key={'b' + i} className="pc-blank" aria-hidden="true"><td /><td /><td /><td /><td /></tr>)}
        </tbody>
      </table>
    </div>
  );
}


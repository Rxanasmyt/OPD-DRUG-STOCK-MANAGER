import type { Advance, RecvItem, RecvKind } from '../types';
import { ADVANCE_LOT, advanceLot } from './whSlip';

/** Goods lent by another hospital. They wait for being handed back, not for a slip of the central warehouse: no slip settles them and no requisition counts them as
 * delivered. Who lent them stands on the waiting entry (`Advance.lender`), and in the receipt's reason, which the packed history keeps too. */
const FROM = 'ยืมจาก ', LOT = 'ยืม ', MAX = 60;
const OTHER = /^(สสจ|สสอ|ศูนย์|คลินิก|ร้าน|บริษัท|หน่วย|กรม|สำนัก)/;

/** One spelling for one hospital: "โรงพยาบาลก", "รพ. ก" and "ก" are the same lender. The signs that separate the parts of a note are taken out. */
export function cleanLender(typed: string): string {
  const s = typed.replace(/[·—|\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX), bare = s.replace(/^(โรงพยาบาล|รพ\.?)\s*/, '').trim();
  return !bare ? '' : OTHER.test(bare) ? bare : 'รพ.' + bare;
}
export const loanLot = (lender: string): string => LOT + lender;
export const loanText = (lender: string): string => FROM + lender;
/** Who lent the goods of a receipt; '' when they came from the central warehouse. */
export const lenderOf = (t: { reason?: string | undefined; note?: string | undefined }): string => /(?:^| · )ยืมจาก (.+?)(?: · | — |$)/.exec(t.reason ?? '')?.[1] ?? /(?:^| · )ยืมจาก (.+?)(?: · | — |$)/.exec(t.note ?? '')?.[1] ?? '';

/** Names used before, the latest first, to pick from instead of typing. */
export function knownLenders(advances: readonly Advance[] | null, txs: readonly { ts: number; reason?: string | undefined; note?: string | undefined; type: string }[]): string[] {
  const all = [...(advances ?? []).flatMap((a) => (a.lender ? [{ ts: a.ts, n: a.lender }] : [])), ...txs.flatMap((t) => { const n = t.type === 'receive_from_central' ? lenderOf(t) : ''; return n ? [{ ts: t.ts, n }] : []; })];
  return [...new Set(all.sort((a, b) => b.ts - a.ts).map((x) => x.n))];
}

/** A line of the receipt that was typed: the person says what kind of receipt it is. A line of an attached slip (it has the slip's number, or what the slip said) brings its own answer. */
export const isTyped = (it: Pick<RecvItem, 'src' | 'settle' | 'no'>): boolean => !it.src && !it.settle && !it.no;
/** The typed line as the chosen kind has it. Goods without a lot get one that tells them apart, so the same boxes are found again when they are accepted or handed back. */
export function asKind(it: RecvItem, kind: RecvKind, slip: string, lender: string): RecvItem {
  const { advance: _a, lender: _l, ...rest } = it; void _a; void _l;
  const lotNo = rest.lotNo?.startsWith(ADVANCE_LOT) || rest.lotNo?.startsWith(LOT) ? undefined : rest.lotNo;
  if (kind === 'ok') return { ...rest, lotNo };
  return kind === 'loan' ? { ...rest, advance: slip.trim(), lender, lotNo: lotNo || loanLot(lender) } : { ...rest, advance: slip.trim(), lotNo: lotNo || advanceLot(slip) };
}

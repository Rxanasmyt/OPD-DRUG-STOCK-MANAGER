// Which movements belong on which side's stock card, and what "เหลือ" is anchored to. One definition for the ledger reads, the full card and the small card.
import type { Med } from '../types';
type Move = { type: string; loc?: string | undefined; to?: string | undefined };
export type LedgerSide = 'sub' | 'floor';

const SUB = new Set(['receive_from_central', 'transfer_to_floor', 'expired', 'count']);
const FLOOR = new Set(['receive_from_central', 'transfer_to_floor', 'reconcile_hosxp', 'adjust', 'return', 'damaged', 'ward_move_in', 'ward_move_out', 'count', 'expired']);

/** Did this movement change the balance of that side? */
export function onSide(t: Move, side: LedgerSide): boolean {
  if (side === 'sub') return SUB.has(t.type) && ((t.type !== 'expired' && t.type !== 'count') || t.loc === 'substock');
  return FLOOR.has(t.type) && (t.type !== 'receive_from_central' || t.to === 'floor') && ((t.type !== 'count' && t.type !== 'expired') || t.loc === 'floor');
}

/** When that side of the drug last moved, going by the live list of movements; 0 = not in it. */
export function latestMoveTs(txs: readonly (Move & { ts: number; medId?: string | undefined })[], medId: string, side: LedgerSide): number {
  let ts = 0;
  for (const t of txs) if (t.medId === medId && t.ts > ts && onSide(t, side)) ts = t.ts;
  return ts;
}

/** The balances of a recent ledger are counted back from the balance of that moment. Right after a save the history can be there before the new balance is, and the
 * last line then said "เหลือ 1,300" beside a card that said 1,000. With nothing newer than its last line, that line's balance IS the live one. */
export function reanchor<T extends { ts: number; balance: number }>(rows: T[], live: number, latest: number): T[] {
  const last = rows[rows.length - 1];
  const off = last && latest <= last.ts ? live - last.balance : 0;
  return off ? rows.map((r) => ({ ...r, balance: r.balance + off })) : rows;
}

/** Which rows, found by name, belong on the card of `m`. A row that says whose it is goes by that: this drug, or one that was merged into it. So a name taken over
 * from a drug that has since been renamed does not bring that drug's movements along. A row without a drug id counts only while nobody else could be meant. */
export function ownLedgerRows(m: Med, meds: readonly Med[]): (row: { name?: string | undefined; medId?: string | undefined }) => boolean {
  const mergedIn = new Set<string>(meds.filter((x) => x.id !== m.id && x.mergedInto === m.id && !x.active).map((x) => x.id));
  const others = new Set<string>(meds.filter((x) => x.id !== m.id && !mergedIn.has(x.id)).map((x) => x.id));
  const twin = meds.some((x) => others.has(x.id) && x.name === m.name);
  return (row) => (row.medId != null && (row.medId === m.id || mergedIn.has(row.medId)))
    || (!twin && (row.name === undefined || row.name === m.name) && (row.medId == null || !others.has(row.medId)));
}

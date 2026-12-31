// What has come of a requisition, receipt by receipt. The sheet's own line keeps a running number of units received; the receipts say which slip, which day and who. The
// two are written separately (a receipt never waits for the requisition), so they are also compared here. Pure: the screen reads, this counts.
import type { ArchiveRow } from './txArchive';
import type { Med } from '../types';
import { goodsLines, type FullRow, type GoodsLine } from './goodsIn';
import { undoneIn } from './countedGoods';
import { handedBackCame } from './returnReasons';
import { isoDate } from './format';

/** The receipt itself carries the moment it was sent, the sheet the moment it was noted there: slow wifi and a queue lie between the two. */
const NOTED_LATER_MS = 30 * 60000;
/** Receipts from this moment on count for the sheet. Goods that came before the first one noted on it belong to the round before, also when the sheet was printed already. */
export const countsFrom = (r: { printedAt: number; firstReceivedAt?: number | undefined }): number => Math.max(r.printedAt, (r.firstReceivedAt ?? 0) - NOTED_LATER_MS);

/** `back`: handed back to the warehouse before it was accepted, less than nothing in quantity */
export type DeliveryLine = GoodsLine & { back?: boolean };
export interface Delivered { /** the newest first; cancelled ones and loans are left out */ lines: DeliveryLine[]; sum: number }
/** `since`: from when a drug's receipts count, undefined for a drug on no sheet. */
export function deliveredByMed(rows: readonly ArchiveRow[], meds: readonly Med[], since: (medId: string) => number | undefined, now: number, full?: ReadonlyMap<string, FullRow>): Map<string, Delivered> {
  const first = meds.reduce((n, m) => Math.min(n, since(m.id) ?? n), now), out = new Map<string, Delivered>();
  for (const l of goodsLines(rows, meds, isoDate(first), isoDate(now), full)) {
    const from = since(l.medId); if (from === undefined || l.ts < from || l.cancelled || l.lender) continue;
    const d = out.get(l.medId) ?? { lines: [], sum: 0 }; d.lines.unshift(l); d.sum += l.qty; out.set(l.medId, d);
  }
  const gone = undoneIn(rows), byId = new Map(meds.map((m) => [m.id as string, m]));
  for (const r of rows) {
    const came = r.medId && !gone.has(r.id) ? handedBackCame(r) : null, from = came === null ? undefined : since(r.medId!), d = out.get(r.medId ?? ''); if (came === null || from === undefined || came < from || !d) continue;
    const m = byId.get(r.medId!); d.lines.unshift({ id: r.id, ts: came, booked: r.ts, medId: r.medId!, name: m?.name ?? r.name, unit: m?.unit ?? '', qty: r.qty, value: 0, counted: false, cancelled: false, toShelf: false, back: true }); d.sum += r.qty;
  }
  return out;
}

export type LineState = 'none' | 'part' | 'full';
export const lineState = (l: { qty: number; received: number }): LineState => (l.received >= l.qty ? 'full' : l.received > 0 ? 'part' : 'none');

/** What one drug's receipts say about its line: `before`, received earlier and never part of this requisition; `off`, what the line should say, null when it is right. */
export interface Compared { before: number; /** receipts older than this are the ones in `before` */ from: number; off: number | null }
/** Compares the lines of one category with their receipts. A requisition whose numbers were started afresh (its quantities replaced while goods had come already) knows only
 * the receipts from then on, for every drug alike: the one moment that explains most of the differences is that start, and those drugs are not wrong. Whatever no such
 * moment explains is a receipt that never reached the requisition. */
export function compareLines(lines: readonly { medId: string; received: number }[], got: ReadonlyMap<string, Delivered>): Map<string, Compared> {
  const sumFrom = (id: string, from: number) => (got.get(id)?.lines ?? []).reduce((n, l) => n + (l.ts >= from ? l.qty : 0), 0);
  const wrong = lines.filter((l) => l.received !== (got.get(l.medId)?.sum ?? 0));
  let start = 0, best = 0;
  for (const c of [...new Set(wrong.flatMap((l) => (got.get(l.medId)?.lines ?? []).map((x) => x.ts + 1)))].sort((a, b) => a - b)) {
    const n = wrong.filter((l) => sumFrom(l.medId, c) === l.received).length; if (n > best) { best = n; start = c; }
  }
  return new Map(lines.map((l) => {
    const sum = got.get(l.medId)?.sum ?? 0, later = sumFrom(l.medId, start);
    return [l.medId, sum === l.received ? { before: 0, from: 0, off: null } : later === l.received ? { before: sum - later, from: start, off: null } : { before: 0, from: 0, off: sum }];
  }));
}

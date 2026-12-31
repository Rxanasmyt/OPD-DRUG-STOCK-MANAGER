// "สมุดรับยาจากคลัง": every receipt of a period, as the paper register of goods in would have it — slip number, day, who, what, how much — beside what was dispensed
// in the same days. The packed history says when, what and how much; the slip number, the lot and the name of who received stand in the full rows only, which the
// screen reads for the receipts it shows. Pure: the screen fetches, this counts.
import type { ArchiveRow } from './txArchive';
import type { Med } from '../types';
import { isCountedIn, receivedOf, undoneIn } from './countedGoods';
import { dispensedReport } from './dispensedReport';
import { lenderOf } from './loans';
import { parseReceiveNote, slipNoOf } from './moveUndo';
import { cameAt, editedFrom, receivedTs, replacedIds } from './receiptEdit';
import { expLabel, isoDate, lotLabel } from './format';
import { usesSubstock } from '../store/selectors';

/** What only the full row knows. */
export interface FullRow { id: string; by?: string | undefined; note?: string | undefined; unit?: string | undefined }
export interface GoodsLine { id: string; ts: number; medId: string; name: string; unit: string; qty: number; value: number; /** in stock before the receipt was entered: recorded, not added */ counted: boolean; cancelled: boolean; toShelf: boolean; /** lent by this hospital */ lender?: string | undefined; lot?: string | undefined; exp?: string | undefined; no?: string | undefined; by?: string | undefined; /** put right since: what it said before */ was?: string | undefined; /** when the row was booked, which for a corrected line is later than the goods came */ booked: number }
export interface Receipt { key: string; ts: number; lines: GoodsLine[]; /** '' none on it, undefined: not read yet */ no: string | undefined; by: string | undefined; /** of the lines that stand */ value: number; standing: number }

export function goodsLines(rows: readonly ArchiveRow[], meds: readonly Med[], from: string, to: string, full: ReadonlyMap<string, FullRow> = new Map()): GoodsLine[] {
  const byId = new Map(meds.map((m) => [m.id as string, m])), gone = undoneIn(rows), replaced = replacedIds(rows), all = new Map(rows.map((r) => [r.id, r]));
  // A corrected line stands on the day the goods came, in place of the one it corrects.
  return rows.filter((r) => { if (r.type !== 'receive_from_central' || replaced.has(r.id)) return false; const d = isoDate(receivedTs(r)); return d >= from && d <= to; }).map((r) => {
    const m = byId.get(r.medId ?? ''), f = full.get(r.id), lot = f ? parseReceiveNote(f.note) : null, qty = receivedOf(r);
    return { id: r.id, ts: cameAt(r, all), booked: r.ts, medId: r.medId ?? '', name: m?.name ?? r.name, unit: m?.unit ?? f?.unit ?? '', qty, value: qty * (m?.price || 0), counted: isCountedIn(r), ...(lenderOf(r) ? { lender: lenderOf(r) } : {}), cancelled: gone.has(r.id), toShelf: r.to === 'floor', ...(lot && lot.lotLabel !== lotLabel(undefined) ? { lot: lot.lotLabel } : {}), ...(lot && lot.expText !== expLabel(undefined) ? { exp: lot.expText } : {}), ...(f ? { no: slipNoOf(f.note), by: f.by ?? '', ...(editedFrom(f.note) ? { was: editedFrom(f.note)! } : {}) } : {}) };
  }).sort((a, b) => a.ts - b.ts);
}

/** One slip number, one entry, however many people entered it in however many savings. Without a number: saved within this long of the line before, by the same
 * person. Until December 2026 a receipt was saved line by line. */
const TOGETHER_MS = 3 * 60000;
/** Newest first. */
export function receiptsOf(lines: readonly GoodsLine[]): Receipt[] {
  const out: (Receipt & { last: number })[] = [];
  for (const l of lines) {
    let near: (typeof out)[number] | undefined;
    for (let i = out.length - 1; i >= 0 && !near; i--) { const r = out[i]!; if (l.no ? r.no === l.no : l.ts - r.last <= TOGETHER_MS && r.no === l.no && r.by === l.by) near = r; else if (!l.no && l.ts - r.ts > 24 * 3600000) break; }
    const r = near ?? { key: l.id, ts: l.ts, last: l.ts, lines: [], no: l.no, by: l.by, value: 0, standing: 0 };
    if (!near) out.push(r);
    if (l.by && r.by && !r.by.split(', ').includes(l.by)) r.by += ', ' + l.by;
    r.lines.push(l); r.last = l.ts; if (!l.cancelled) { r.value += l.value; r.standing++; }
  }
  return out.reverse().map(({ last: _l, ...r }) => { void _l; return r; });
}

/** More of this drug was dispensed than shelf and substock hold together when both are at Max, returns and receipts in the app added: goods came that nobody entered.
 * `missing` is the least it can be, as nothing else is known about what lay there on the first day. */
export interface GoodsGap { med: Med; out: number; in: number; missing: number; value: number }
export interface GoodsFigures {
  receipts: number; lines: number; drugs: number; value: number; /** of `value`, what had been counted before */ countedValue: number; cancelled: number;
  dispensedValue: number; /** received as a share of dispensed, both at today's price; null when nothing was dispensed */ pct: number | null;
  /** the dearest first */ gaps: GoodsGap[]; gapValue: number;
  /** Far less came in than went out and yet no drug stands out: in a few weeks full shelves can cover all of it (Max is 28 days), so "none" would be saying too much. */ tooShort: boolean;
}
export function goodsFigures(rows: readonly ArchiveRow[], meds: readonly Med[], lines: readonly GoodsLine[], from: string, to: string, today: string): GoodsFigures {
  const live = lines.filter((l) => !l.cancelled), out = dispensedReport(rows, meds, from, to, today), sum = (l: readonly { value: number }[]) => l.reduce((n, x) => n + x.value, 0);
  const got = new Map<string, number>(), add = (id: string, n: number) => got.set(id, (got.get(id) ?? 0) + n);
  for (const l of live) add(l.medId, l.qty);
  const gone = undoneIn(rows), back = new Map<string, number>();
  for (const r of rows) if (r.type === 'return' && r.medId && !gone.has(r.id) && isoDate(r.ts) >= from && isoDate(r.ts) <= to) back.set(r.medId, (back.get(r.medId) ?? 0) + r.qty);
  const gaps = out.drugs.flatMap(({ med, qty }): GoodsGap[] => {
    const room = (med.parFloor || 0) + (usesSubstock(med) ? med.parSub || 0 : 0); if (!med.active || !(room > 0)) return [];
    const missing = Math.floor(qty - (got.get(med.id) ?? 0) - (back.get(med.id) ?? 0) - room + 1e-6);
    return missing > 0 ? [{ med, out: Math.round(qty), in: got.get(med.id) ?? 0, missing, value: missing * (med.price || 0) }] : [];
  }).sort((a, b) => b.value - a.value || b.missing - a.missing);
  const value = sum(live), pct = out.value > 0 ? Math.round((value / out.value) * 100) : null;
  const days = Math.round((Date.parse(to < today ? to : today) - Date.parse(from)) / 86400000) + 1;
  return {
    receipts: receiptsOf(live).length, lines: live.length, drugs: got.size, value, countedValue: sum(live.filter((l) => l.counted)), cancelled: lines.length - live.length,
    dispensedValue: out.value, pct, gaps, gapValue: sum(gaps), tooShort: !gaps.length && pct != null && pct < 70 && days < 45,
  };
}

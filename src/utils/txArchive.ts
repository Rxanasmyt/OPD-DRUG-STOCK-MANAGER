// The transaction history in a few large documents instead of one document per row.
//
// Every usage figure (used30, the busy-day percentiles, the weekly Min/Max) is worked out from months of history. Read row by row that was ~9,300 + ~14,100
// Firestore reads after EVERY HOSxP import and ~14,100 more each night, growing by ~200 rows a working day — against a free quota of 50,000 a day. In December
// 2026 the figures failed to refresh after 7 of 13 imports, silently: the download did not finish inside its 15 seconds. The nightly job
// (scripts/tx-archive.mjs) now packs the history into half-month documents, `txArchive/{2026-12-a|b}`; a reader takes those (~13 reads for six months) plus
// the rows written since. Rows are only ever appended to `txs`; the job compares row counts every night and rebuilds a document that no longer matches.
import { withLegacyReported } from './legacyReported';

const BKK = 7 * 3600000;
/** Rows younger than this are left to the live query: a device whose clock runs behind can still write one with an older time. */
export const ARCHIVE_LAG_MS = 6 * 3600000;
/** Firestore refuses a document over 1 MiB; past this the period is simply read row by row. */
export const ARCHIVE_MAX_BYTES = 900_000;

/** What the usage figures and calendars read from a row. No staff name, no free-text note (except the id a cancellation points at). */
export interface ArchiveRow {
  id: string; type: string; name: string; qty: number; ts: number;
  medId?: string; reportedQty?: number; coveredFrom?: string; coveredTo?: string; loc?: string; to?: string; reason?: string; note?: string;
}
export interface ArchiveDoc { /** ms, inclusive */ from: number; /** ms, exclusive: every row before it is in here */ to: number; n: number; builtAt: number; rows: string }

const STRINGS = ['type', 'name', 'medId', 'coveredFrom', 'coveredTo', 'loc', 'to', 'reason', 'note'] as const;

/** Half-month periods (Bangkok calendar) that overlap [since, now]. */
export function archivePeriods(since: number, now: number): { id: string; from: number; to: number }[] {
  const out: { id: string; from: number; to: number }[] = [];
  const d = new Date(since + BKK);
  let y = d.getUTCFullYear(), m = d.getUTCMonth(), half = d.getUTCDate() <= 15 ? 0 : 1;
  for (;;) {
    const from = Date.UTC(y, m, half ? 16 : 1) - BKK, to = (half ? Date.UTC(y, m + 1, 1) : Date.UTC(y, m, 16)) - BKK;
    if (from > now) return out;
    out.push({ id: `${y}-${String(m + 1).padStart(2, '0')}-${half ? 'b' : 'a'}`, from, to });
    if (half) { half = 0; m++; if (m > 11) { m = 0; y++; } } else half = 1;
  }
}

/** A stored row → what the archive keeps of it. */
export function archiveRowOf(id: string, data: Record<string, unknown>): ArchiveRow | null {
  const x = withLegacyReported(data as { type?: string; qty?: number; reportedQty?: number; note?: string });
  const r = x as Record<string, unknown>;
  if (typeof r.type !== 'string' || typeof r.qty !== 'number' || typeof r.ts !== 'number') return null;
  const out: Record<string, unknown> = { id, type: r.type, name: typeof r.name === 'string' ? r.name : '', qty: r.qty, ts: r.ts };
  if (typeof r.reportedQty === 'number') out.reportedQty = r.reportedQty;
  for (const k of ['medId', 'coveredFrom', 'coveredTo', 'loc', 'to', 'reason']) if (typeof r[k] === 'string' && r[k] !== '') out[k] = r[k];
  const target = typeof r.note === 'string' ? /^#[A-Za-z0-9]+/.exec(r.note)?.[0] : undefined;
  if (target) out.note = target;
  return out as unknown as ArchiveRow;
}

export function encodeRows(rows: readonly ArchiveRow[]): string {
  const index = new Map<string, number>(), s: string[] = [];
  const at = (v: string | undefined): number => { if (v === undefined) return -1; let i = index.get(v); if (i === undefined) { i = s.length; s.push(v); index.set(v, i); } return i; };
  const r = rows.map((x) => [x.id, x.ts, x.qty, x.reportedQty ?? null, ...STRINGS.map((k) => at(x[k]))]);
  return JSON.stringify({ s, r });
}
export function decodeRows(text: string): ArchiveRow[] {
  const { s, r } = JSON.parse(text) as { s: string[]; r: (string | number | null)[][] };
  return r.map((a) => {
    const out: Record<string, unknown> = { id: a[0], ts: a[1], qty: a[2] };
    if (a[3] !== null) out.reportedQty = a[3];
    STRINGS.forEach((k, i) => { const v = a[4 + i] as number; if (v >= 0) out[k] = s[v]; });
    return out as unknown as ArchiveRow;
  });
}

/** Which rows the archive documents give for [since, until), and the stretches they do not cover — those are read live. */
export function stitchArchive(docs: readonly ArchiveDoc[], since: number, until = Infinity): { rows: ArchiveRow[]; gaps: { from: number; to: number }[] } {
  const rows: ArchiveRow[] = [], gaps: { from: number; to: number }[] = [];
  let at = since;
  for (const d of docs.filter((x) => typeof x?.from === 'number' && typeof x?.to === 'number' && x.to > since && x.from < until).sort((a, b) => a.from - b.from)) {
    if (at >= until) break;
    let got: ArchiveRow[];
    try { got = decodeRows(d.rows); } catch { continue; } // unreadable: that stretch becomes a gap
    if (d.from > at) gaps.push({ from: at, to: d.from });
    for (const r of got) if (r.ts >= at && r.ts < until && r.ts < d.to) rows.push(r);
    at = Math.max(at, d.to);
  }
  if (at < until) gaps.push({ from: at, to: until });
  return { rows, gaps };
}

/** The rows with each drug's name as it is NOW. The figures are added up by name; a renamed drug used to lose its whole history with the old name. */
export function withCurrentNames<T extends { name: string; medId?: string | undefined }>(rows: readonly T[], meds: readonly { id: string; name: string }[]): T[] {
  const nameOf = new Map(meds.map((m) => [m.id as string, m.name]));
  return rows.map((r) => { const n = r.medId ? nameOf.get(r.medId) : undefined; return n !== undefined && n !== r.name ? { ...r, name: n } : r; });
}

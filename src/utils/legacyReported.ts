/**
 * Older "นำเข้า HOSxP" rows that were clamped at the shelf's balance (HOSxP said 88 dispensed, the shelf only held 70 → booked −70, or −0 when the shelf was
 * empty) were written BEFORE `reportedQty` existed (it first appears on 2026-10-31). They still carry the truth in their note — "จ่ายจริง 88 เม็ด ตามไฟล์
 * HOSxP" — but every usage statistic (used30 / usedPrev30 / weekday pattern / peak day / back-test) read only qty, so the dispensing a clamp swallowed was
 * counted as 0..70 instead of 88. Measured on the live log: 435 of 7,843 reconcile rows (5.5 %), 273 of them inside the last 60 days, ≈12,000 units.
 * txs are append-only (the rules forbid editing them), so the fix is on the READ side: this returns what `reportedQty` would have been.
 *
 * Only for a reconcile row that (a) has no reportedQty, (b) was booked ≤ 0, and (c) whose note states a larger "จ่ายจริง N" than was booked — anything else is
 * returned untouched. Hand-kept copy for the scripts: scripts/legacy-reported.mjs (src/legacyReported.test.ts keeps them identical).
 */
const NOTE = /^\s*จ่ายจริง\s+([\d,]+)/;

export function legacyReportedQty(x: { type?: string | undefined; qty?: number | undefined; reportedQty?: number | undefined; note?: string | undefined }): number | undefined {
  if (x.reportedQty !== undefined) return x.reportedQty;
  if (x.type !== 'reconcile_hosxp' || typeof x.qty !== 'number' || x.qty > 0) return undefined;
  const m = NOTE.exec(String(x.note ?? ''));
  if (!m) return undefined;
  const n = parseInt(m[1]!.replace(/,/g, ''), 10);
  return Number.isFinite(n) && n > Math.abs(x.qty) ? n : undefined;
}

/** The same row with `reportedQty` filled in from the note when (and only when) it was clamped before that field existed. */
export function withLegacyReported<T extends { type?: string | undefined; qty?: number | undefined; reportedQty?: number | undefined; note?: string | undefined }>(x: T): T {
  if (x.reportedQty !== undefined) return x;
  const r = legacyReportedQty(x);
  return r === undefined ? x : { ...x, reportedQty: r };
}

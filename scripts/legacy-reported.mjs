// Hand-kept copy of src/utils/legacyReported.ts (scripts run outside the Vite build) — src/legacyReported.test.ts keeps the two identical.
// See that file for the full "why": reconcile rows clamped before `reportedQty` existed keep the real dispensed amount only in their note.
const NOTE = /^\s*จ่ายจริง\s+([\d,]+)/;

export function legacyReportedQty(x) {
  if (x.reportedQty !== undefined) return x.reportedQty;
  if (x.type !== 'reconcile_hosxp' || typeof x.qty !== 'number' || x.qty > 0) return undefined;
  const m = NOTE.exec(String(x.note ?? ''));
  if (!m) return undefined;
  const n = parseInt(m[1].replace(/,/g, ''), 10);
  return Number.isFinite(n) && n > Math.abs(x.qty) ? n : undefined;
}

export function withLegacyReported(x) {
  if (x.reportedQty !== undefined) return x;
  const r = legacyReportedQty(x);
  return r === undefined ? x : { ...x, reportedQty: r };
}

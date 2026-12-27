#!/usr/bin/env node
// Monthly dispensed-quantity summary per drug, from the daily "นำเข้า HOSxP" (reconcile_hosxp) history — the one source the app fills EVERY working day.
// Feeds the return RATE on the executive returns dashboard (returned ÷ dispensed). Written to meta/dispensed-YYYY-MM (the app may read meta/*), so the
// dashboard reads ONE small document per month instead of thousands of tx rows (this project has had Firestore quota incidents).
//   doc: { month, computedAt, daysInMonth, expectedDays, coveredDays, coverage, meds: { <medId>: { name, unit, category, qty, value } } }
// A HOSxP file covers coveredFrom..coveredTo (a Monday file covers the weekend): its quantity is shared out over those days (a weekend day
// or a holiday 0.15 of a working day: src/utils/refillIntervals.ts) and only the days inside the month count. `coverage` = covered days ÷ days that should be covered by now, weighted the same way, so the app can
// ignore a month whose data is still incomplete instead of inflating the rate. value = qty × the drug's CURRENT price (an estimate, like every usage value).
// A cancelled reconcile (reversal row: positive qty + negative reportedQty) is subtracted, like the usage stats do; a drug's month total never goes below 0.
//   node scripts/compute-dispensed-monthly.mjs                # current month, plus last month on days 1–10
//   MONTHS=2026-09,2026-10 node scripts/compute-dispensed-monthly.mjs   # backfill
import { loadTxRows } from './tx-archive.mjs';
import { withLegacyReported } from './legacy-reported.mjs';
import { isWorkingDay } from './moph-notify.mjs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const DAY = 86400000;
const BKK = 7 * 3600000;
const isoDate = (ms) => new Date(ms + BKK).toISOString().slice(0, 10);
const dayMs = (iso) => Date.parse(iso + 'T00:00:00+07:00');
const monthStartIso = (ym) => ym + '-01';
const daysInMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const shiftYm = (ym, d) => { const [y, m] = ym.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1 + d, 1)); return x.getUTCFullYear() + '-' + String(x.getUTCMonth() + 1).padStart(2, '0'); };

/** Months this run should (re)compute: the current month, plus the previous one in the first 10 days — or an explicit list. The last file of a month comes in
 * after its weekend or holidays: 30 December's on 4 January, when three days were already over and December stayed without it. */
export function monthsToCompute(now = Date.now(), explicit = '') {
  const list = String(explicit || '').split(',').map((x) => x.trim()).filter((x) => /^\d{4}-(0[1-9]|1[0-2])$/.test(x));
  if (list.length) return [...new Set(list)];
  const cur = isoDate(now).slice(0, 7);
  return Number(isoDate(now).slice(8, 10)) <= 10 ? [shiftYm(cur, -1), cur] : [cur];
}

const OFF_DAY_WEIGHT = 0.15; // src/utils/refillIntervals.ts (src/utils/dispensedReport.test.ts compares the two)
const weightOf = (iso) => (isWorkingDay(iso) ? 1 : OFF_DAY_WEIGHT);

/** Pure: aggregate reconcile txs into one month's document. `meds` = [{id,name,unit,category,price}]. */
export function aggregateDispensed(txs, meds, month, now = Date.now()) {
  const byId = new Map(meds.map((m) => [m.id, m]));
  const byName = new Map(); const dup = new Set();
  for (const m of meds) { if (byName.has(m.name)) dup.add(m.name); byName.set(m.name, m); }
  const dim = daysInMonth(month);
  const first = dayMs(monthStartIso(month));
  const lastDay = first + (dim - 1) * DAY;
  const qtyBy = new Map(); const covered = new Set();
  for (const x of txs) {
    if (x.type !== 'reconcile_hosxp' || typeof x.ts !== 'number' || !x.name) continue;
    // Same tests as recompute-usage-stats.mjs / AppContext.tsx (kept identical on purpose):
    //  • a row counts when qty < 0 (dispensed), OR when reportedQty is set — a clamp at 0 leaves qty = 0 but reportedQty > 0 is the real amount
    //  • a REVERSAL (cancelled reconcile) is stored as positive qty + NEGATIVE reportedQty: it subtracts, so the month nets out
    if (typeof x.qty !== 'number') continue;
    const rq = x.reportedQty ?? 0;
    if (x.qty >= 0 && !(rq > 0) && !(rq < 0)) continue;
    const dispensed = rq < 0 ? rq : Math.abs(x.reportedQty ?? x.qty); // negative for a reversal
    const med = (x.medId && byId.get(x.medId)) || (!dup.has(x.name) ? byName.get(x.name) : null);
    if (!med) continue;
    const from = dayMs(x.coveredFrom || isoDate(x.ts)); const to = dayMs(x.coveredTo || isoDate(x.ts));
    if (!(from <= to)) continue;
    let inMonth = 0, all = 0;
    for (let d = from; d <= to; d += DAY) { const iso = isoDate(d), w = weightOf(iso); all += w; if (d >= first && d <= lastDay) { inMonth += w; if (dispensed > 0) covered.add(iso); } } // a reversal does not make its days "covered"
    if (!inMonth) continue;
    qtyBy.set(med.id, (qtyBy.get(med.id) || 0) + (dispensed * inMonth) / all);
  }
  const meds2 = {};
  for (const [id, qty] of qtyBy) { const m = byId.get(id); const q = Math.round(qty * 10) / 10; if (q > 0) meds2[id] = { name: m.name, unit: m.unit || '', category: m.category || 'other', qty: q, value: Math.round(q * (m.price || 0)) }; }
  // days that SHOULD be covered by now: the whole month once it is over, else up to yesterday
  const yesterday = dayMs(isoDate(now)) - DAY;
  const expectedDays = yesterday >= lastDay ? dim : yesterday < first ? 0 : Math.round((yesterday - first) / DAY) + 1;
  const coveredDays = covered.size;
  let due = 0, have = 0; for (let i = 0; i < expectedDays; i++) { const iso = isoDate(first + i * DAY), w = weightOf(iso); due += w; if (covered.has(iso)) have += w; }
  return { month, computedAt: now, daysInMonth: dim, expectedDays, coveredDays, coverage: due > 0 ? have / due : 0, meds: meds2 };
}

export async function main() {
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) { console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set.'); process.exit(1); }
  initializeApp({ credential: cert(JSON.parse(keyJson)) });
  const db = getFirestore();
  const now = Date.now();
  const months = monthsToCompute(now, process.env.MONTHS);
  const medSnap = await db.collection('meds').get();
  const meds = medSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  for (const month of months) {
    // a file imported up to ~10 days after the month ended can still cover its last days; `ts` is a single-field range (no composite index)
    const from = dayMs(monthStartIso(month)); const to = from + (daysInMonth(month) + 10) * DAY;
    const rows = (await loadTxRows(db, from, now)).filter((r) => r.ts < to);
    const doc = aggregateDispensed(rows.map((r) => withLegacyReported(r)), meds, month, now);
    await db.doc('meta/dispensed-' + month).set(doc);
    console.log(`${month}: ${rows.length} rows → ${Object.keys(doc.meds).length} drugs, covered ${doc.coveredDays}/${doc.expectedDays} days (coverage ${Math.round(doc.coverage * 100)}%)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error('Dispensed-monthly failed:', err); process.exit(1); });
}

#!/usr/bin/env node
// Real-world request: "ระบบตัวชี้วัดอัตโนมัติ เก็บข้อมูล ดึงเป็นรายงานได้ทุกช่วง" — an automatic
// daily KPI snapshot so the app's "ตัวชี้วัดย้อนหลัง" report tab can show a real trend over any
// custom date range, not just "right now". Firestore only ever holds CURRENT meds/lots state —
// there's no built-in history — so a real trend needs each day's numbers captured as they
// happen and stored somewhere, which is exactly what this script does. Same free-tier
// "GitHub Actions IS the server" pattern as backup-firestore.mjs/notify-low-stock.mjs (see
// those files' own doc comments for why: this is a static site with no backend of its own to
// run a schedule on).
//
// Run automatically every day by .github/workflows/daily-metrics.yml, shortly after midnight
// Asia/Bangkok, computing the day that JUST ended. To run locally (or backfill a specific past
// date):
//   FIREBASE_SERVICE_ACCOUNT_KEY="$(cat serviceAccountKey.json)" node scripts/collect-daily-metrics.mjs [--date=YYYY-MM-DD]
//
// IMPORTANT LIMITATION (documented rather than hidden): the "คงคลัง" section (totalFloorQty,
// totalStockValue, lowStockCount, ...) reads meds/lots as they are RIGHT NOW, at the moment
// this script runs — there is no way to ask Firestore "what was the stock on 2026-01-15"
// after the fact. For the automatic daily run (computing "yesterday" right after midnight)
// that's an accurate end-of-day snapshot. Backfilling an OLDER date via --date will still label
// the row with that date, but the stock-snapshot fields will reflect TODAY's stock, not that
// day's — only the transaction-derived fields (dispensing/receiving/accuracy/staff-activity,
// all read from `txs`/`auditLog` filtered to that day's real timestamps) are accurate for any
// past date, since those are genuine historical records. The report screen surfaces this same
// caveat next to the stock-value chart.
//
// Bug fix (doc accuracy): one field doesn't follow that "receiving fields are date-accurate"
// rule above — receivePendingBacklog (below) counts pendingReceives docs with status==='pending'
// RIGHT NOW, the same "as of script run time" limitation as the คงคลัง section, since a pending
// request has no historical resolved-date to filter by. Backfilling an old date still labels
// that row with today's live backlog count, not that day's. See its own comment below.
//
// Idempotent: writes with .set() (full overwrite) keyed by date, so re-running for the same
// date (a backfill, or a retried workflow run) just recomputes and replaces that one day —
// never creates a duplicate or double-counts.

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { loadAppModule } from './auto-par.mjs';
import { logPrivate } from './public-log.mjs';
import { todayMinOr, withTodayMin } from './today-shelf-min.mjs';

const DAY = 86400000;
const CANCEL = '↩ ยกเลิกรายการคืน · '; // REVERSAL_PREFIX, src/utils/returnReasons.ts
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Bangkok is a fixed UTC+7, no DST

// ---- kept in sync BY HAND with src/store/selectors.ts (same convention notify-low-stock.mjs
// already uses — this script runs outside the TS/Vite build, so it can't import those
// directly). If floorMinOf/usesSubstock change there, update here too. ----
function usesSubstock(m) { return !m.noSubstock; }
function halfOfMaxRounded(parFloor) {
  const raw = parFloor * 0.5;
  if (raw <= 0) return 0;
  const step = raw >= 500 ? 100 : raw >= 100 ? 10 : raw >= 10 ? 5 : 1;
  // Clamp to at most one below parFloor, same as selectors.ts (tiny parFloor rounds back up).
  return Math.min(Math.round(raw / step) * step, parFloor - 1);
}
// A stored floorMin above parFloor is never plausible — same guard as selectors.ts's floorMinOf().
function floorMinOf(m) {
  // Same as selectors.ts: a stored number is honoured; the unset fallback is floored at 1 for Max >= 1.
  if (typeof m.floorMin === 'number' && m.floorMin <= m.parFloor) return m.floorMin;
  const half = halfOfMaxRounded(m.parFloor);
  return m.parFloor >= 1 ? Math.max(1, half) : half;
}
// Mirrors selectors.ts's isOnStockHold() — held meds are excluded from the app's low-stock lists.
function isOnStockHold(m) { return typeof m.outOfStockSince === 'number'; }
// "par errors / par to review" come from the app's own scan (selectors.ts parAnomalies), bundled on the spot — it reads the nightly Min/Max model, and a hand copy of
// that formula here had to be corrected every time the formula changed.
function bangkokIsoDate(ms) {
  return new Date(ms + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}
/** Start of the given Asia/Bangkok calendar day, as a real UTC ms timestamp. */
function bangkokDayStartMs(isoDate) {
  return Date.parse(isoDate + 'T00:00:00.000Z') - BANGKOK_OFFSET_MS;
}

/** Everything that comes from dated records (transactions, audit log, approvals): right for any day, whenever it is worked out. */
async function eventsOfDay(db, date, meds) {
  const dayStart = bangkokDayStartMs(date), dayEnd = dayStart + DAY;
  // ---- อัตราการจ่าย/เบิก + กิจกรรมผู้ใช้งาน (real historical records — accurate for any date) ----
  const txSnap = await db.collection('txs')
    .where('ts', '>=', dayStart).where('ts', '<', dayEnd)
    .get();
  const txs = txSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
  let receivedQty = 0, receivedCount = 0, transferredQty = 0, dispensedQty = 0, adjustQty = 0;
  let damagedLossValue = 0, expiredLossValue = 0;
  let countDiscrepancyCount = 0, reconciledToday = false, reconcileNet = 0;
  const txByUser = {};
  // Real-world request: "ความถี่การเติมหน้างานต่อยา (ไม่ใช่แค่ยอดรวม)" — transferredQty above is
  // one mixed-unit total across every drug refilled that day, so a drug that needs refilling 5
  // times a day in small amounts (a real par-too-low signal) looks identical to one refilled once
  // in bulk. Counting EVENTS per medId (not qty) lets a client-side report sum this map across
  // however many days it fetched (see recurringStockouts' identical stockoutMedIds pattern in
  // selectors.ts) and flag a drug refilled unusually often.
  const floorRefillCounts = {};
  // A refill, a receipt or a count that was cancelled ("↩ …" count row, its note begins with '#<id of the original>') did not happen: cancelled the same day it is left
  // out, cancelled the day after (24 hours are allowed) it is taken off that day, so that a month adds up. Returns net themselves out below.
  const originalOf = (t) => (t.type === 'count' && String(t.reason || '').startsWith('↩') ? /^#([A-Za-z0-9]+)/.exec(t.note || '')?.[1] : undefined);
  const today = new Set(txs.map((t) => t.id)), cancelled = new Set(txs.map(originalOf).filter(Boolean));
  for (const t of txs) {
    if (t.by) txByUser[t.by] = (txByUser[t.by] || 0) + 1;
    if (cancelled.has(t.id) && t.type !== 'return') continue;
    const of = originalOf(t);
    if (of && !today.has(of)) {
      if (t.reason === CANCEL + 'รับเข้า') { receivedQty -= Math.abs(t.reportedQty ?? t.qty ?? 0); receivedCount--; }
      else if (t.reason === CANCEL + 'เติมหน้างาน' && t.loc === 'floor') { transferredQty -= Math.abs(t.qty || 0); if (t.medId) floorRefillCounts[t.medId] = (floorRefillCounts[t.medId] || 0) - 1; } // its second row puts the units back in the substock
    }
    if (t.type === 'receive_from_central') { receivedQty += t.reportedQty ?? t.qty ?? 0; receivedCount++; } // reportedQty: goods a count had taken in already, entered for the record (utils/countedGoods.ts)
    else if (t.type === 'transfer_to_floor') {
      transferredQty += t.qty || 0;
      if (t.medId) floorRefillCounts[t.medId] = (floorRefillCounts[t.medId] || 0) + 1;
    }
    // Bug fix (data integrity): reportedQty — when set — is the real HOSxP-reported amount;
    // `qty` alone understates it whenever AppContext.tsx's commitReconcile floor clamp fired
    // (see Tx.reportedQty's own doc comment, src/types.ts). Falls back to qty for every row
    // from before this field existed, or where the clamp never fired.
    else if (t.type === 'reconcile_hosxp') { dispensedQty += ((t.reportedQty ?? 0) < 0 ? t.reportedQty : Math.abs(t.reportedQty ?? t.qty ?? 0)); reconcileNet += ((t.reportedQty ?? 0) < 0 ? t.reportedQty : Math.abs(t.reportedQty ?? t.qty ?? 0)); reconciledToday = true; }
    else if (['adjust', 'damaged', 'return', 'expired', 'ward_move_out', 'ward_move_in'].includes(t.type)) {
      // A cancelled return (คืนยา → ยกเลิก) is a NEGATIVE-qty 'return' row: it nets the original back out.
      adjustQty += (t.type === 'return' && (t.qty || 0) < 0) ? -Math.abs(t.qty) : Math.abs(t.qty || 0);
      // Real-world request: realized waste/loss บาท — same `meds.find()` lookup style as the
      // nearExpiryValue/expiredValue loop above, but valued off THIS DAY's actual damaged/
      // expired txs instead of the live lots snapshot, so it stays correct on a `--date=`
      // backfill the same way the rest of this ---- อัตราการจ่าย/เบิก section already does.
      if (t.type === 'damaged' || t.type === 'expired') {
        const m = meds.find((x) => x.id === t.medId);
        const value = Math.abs(t.qty || 0) * (m ? (m.price || 0) : 0);
        if (t.type === 'damaged') damagedLossValue += value;
        else expiredLossValue += value;
      }
    } else if (t.type === 'count' && (t.qty || 0) !== 0 && !String(t.reason || '').startsWith('↩')) {
      // undo rows ("↩ ยกเลิก…": a cancelled count, or the two count-type rows a cancelled refill/receive writes) are corrections,
      // not counting discrepancies — counting them made one undone refill look like two discrepancies
      countDiscrepancyCount++;
    }
  }
  // A day whose only HOSxP import was undone (net dispensed ≤ 0) is not "reconciled".
  if (reconcileNet <= 0) reconciledToday = false;
  // Filters `type` client-side rather than adding it as a second `.where()` — combining an
  // equality clause with the `ts` range clause above would need a composite index created by
  // hand in the Firebase console first; reading one day's worth of audit rows and filtering in
  // JS avoids that entirely, and the volume (one hospital pharmacy's daily audit log) is trivial.
  const auditSnap = await db.collection('auditLog')
    .where('ts', '>=', dayStart).where('ts', '<', dayEnd)
    .get();
  let hosxpUnmatchedCount = 0;
  for (const d of auditSnap.docs) {
    const data = d.data();
    if (data.type !== 'hosxp_unmatched') continue;
    const m = (data.note || '').match(/จับคู่ไม่ได้ (\d+) รายการ/);
    if (m) hosxpUnmatchedCount += parseInt(m[1], 10);
  }

  // ---- เวลารอเบิกยา (เบิก→อนุมัติ, see DailyMetrics.receiveLeadTimeAvgHours's own doc comment
  // for why this only ever measures the tech-submitted/pharm-approved flow) ----
  // Bug fix (Firestore quota incident, same round as the lots fix above — pendingReceives is
  // another collection `status` never prunes: a request sits here forever once resolved, same
  // as a spent `lots` doc). This used to read the ENTIRE collection — every pending, approved,
  // AND rejected request ever submitted — every single run (16-25x/day via what's now
  // intraday-metrics.yml). Of the 3 real statuses (PendingReceive['status'], types.ts), a
  // 'rejected' request is never read below at all, so excluding it at the query level (instead of
  // after downloading it) costs nothing.
  //
  // Bug fix (Firestore quota incident, follow-up — real-world report: "วันนี้ก็ถึง limit firestore
  // ทั้งที่ไม่ได้มีการเติมยาเยอะเลย"): the 'approved' half used to scan EVERY approved request ever
  // resolved, unbounded — a collection that only ever grows, never shrinks, so this got steadily
  // more expensive every month regardless of real stock-fill activity on any given day. Now
  // bounded by `resolvedTs` directly in the query (the exact same day-range filter this script
  // already applies client-side to `txs`/`auditLog` above), reading only the handful of requests
  // actually resolved on the one target day instead of the whole collection's history.
  //
  // REQUIRES a one-time Firestore composite index: pendingReceives, fields `status` (Ascending) +
  // `resolvedTs` (Ascending) — create it at Firebase Console → Firestore Database → Indexes →
  // Composite → Add index (or just run this script/workflow once un-indexed; the resulting error
  // in the GitHub Actions log includes a direct "create this index" link). Until that index
  // exists, this specific query fails and the whole run errors out (same loud "the scheduled
  // workflow failed, GitHub emails the repo owner" behavior stock-drift-check.yml already relies
  // on) — intentional, so a missing index is never silently guessed around.
  const approvedSnap = await db.collection('pendingReceives').where('status', '==', 'approved')
    .where('resolvedTs', '>=', dayStart).where('resolvedTs', '<', dayEnd).get();
  let leadTimeSumHours = 0, receiveApprovedCount = 0;
  // The day-range filter is now in the query itself (see its own comment above) — only a
  // malformed doc (no real resolvedTs) needs skipping here.
  for (const d of approvedSnap.docs) {
    const p = d.data();
    if (typeof p.resolvedTs !== 'number') continue;
    leadTimeSumHours += (p.resolvedTs - p.ts) / (60 * 60 * 1000);
    receiveApprovedCount++;
  }
  const receiveLeadTimeAvgHours = receiveApprovedCount > 0 ? leadTimeSumHours / receiveApprovedCount : null;
  return {
    receivedQty, receivedCount, transferredQty, dispensedQty, adjustQty, damagedLossValue, expiredLossValue, txCount: txs.length,
    receiveLeadTimeAvgHours, receiveApprovedCount, countDiscrepancyCount, hosxpUnmatchedCount, reconciledToday,
    activeUserCount: Object.keys(txByUser).length, txByUser, floorRefillCounts,
  };
}

const HEAL_DAYS = 35;
/** Days whose last figures were taken before the day was over. The nightly run works out "yesterday" at the moment it starts, and GitHub sometimes starts it more
 * than a day late: 2 Dec 2026 was never finished and stood in the reports as a day with no dispensing, no refills and no HOSxP file. The stock figures of such a
 * day stay as they were taken during it; a day of the last three without any figures gets this run's (`latest`). */
async function finishOpenDays(db, meds, today, latest) {
  const from = bangkokIsoDate(bangkokDayStartMs(today) - HEAL_DAYS * DAY);
  const docs = (await db.collection('dailyMetrics').where('date', '>=', from).get()).docs.map((d) => d.data());
  const open = docs.filter((d) => d.date < today && (d.generatedAt || 0) < bangkokDayStartMs(d.date) + DAY);
  const have = new Set(docs.map((d) => d.date)), first = [...have].sort()[0];
  for (let i = 2; i <= 4; i++) { const date = bangkokIsoDate(bangkokDayStartMs(today) - i * DAY); if (date > first && !have.has(date)) open.push({ ...latest, date }); }
  for (const d of open) await db.collection('dailyMetrics').doc(d.date).set({ ...d, ...await eventsOfDay(db, d.date, meds), generatedAt: Date.now() });
  if (open.length) console.log(`Finished ${open.length} earlier day(s) left incomplete: ${open.map((d) => d.date).join(', ')}`);
}

async function main() {
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) {
    console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set. See this file\'s header comment for how to run it.');
    process.exit(1);
  }
  const dateArg = process.argv.find((a) => a.startsWith('--date='));
  const targetDate = dateArg ? dateArg.slice('--date='.length) : bangkokIsoDate(Date.now() - DAY);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    console.error('--date must be YYYY-MM-DD, got:', targetDate);
    process.exit(1);
  }
  const serviceAccount = JSON.parse(keyJson);
  initializeApp({ credential: cert(serviceAccount) });
  const db = getFirestore();

  console.log(`Collecting KPI snapshot for ${targetDate} (project "${serviceAccount.project_id}")...`);

  // Bug fix (Firestore quota incident, same class as the client app's lots/floorLots fix — see
  // src/store/repositories/lotsRepo.ts's own doc comment): this used to read EVERY `lots` doc
  // unfiltered, including every lot long since dispensed/scrapped down to qty 0, which `lots`
  // never deletes. The only use below (subByMed) already discards qty<=0 rows implicitly (adding
  // 0 changes nothing), so this costs nothing functionally — but this script runs via
  // intraday-metrics.yml (originally hourly, 24x/day) PLUS daily-metrics.yml, so reading the full
  // dead-lot backlog here, every single run, every day, was likely the single largest contributor
  // to the project exceeding its free Firestore quota — bigger than anything a live client
  // session does. `meds`/`lots` here are still read in FULL every run even after that fix and
  // intraday-metrics.yml's later cadence cuts (24→16→3 runs/day — see that workflow's own doc
  // comment for the most recent round, a direct real-world report of hitting quota again) —
  // genuinely needed for this script's own job (a fresh total-stock-value/par-anomaly snapshot
  // needs every active med/lot's CURRENT state, not a partial one), so cutting the run FREQUENCY
  // was the lever actually pulled, not the per-run read shape of these two queries.
  const [medsSnap, lotsSnap, settingsSnap] = await Promise.all([
    db.collection('meds').get(),
    db.collection('lots').where('qty', '>', 0).get(),
    db.collection('meta').doc('settings').get(),
  ]);
  const meds = medsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const lots = lotsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const settings = settingsSnap.exists ? settingsSnap.data() : {};
  const expiryWarnDays = typeof settings.expiryWarnDays === 'number' ? settings.expiryWarnDays : 30;
  const floorCoverDays = typeof settings.parFloorCoverDays === 'number' ? settings.parFloorCoverDays : 4;
  const subCoverDays = typeof settings.parSubCoverDays === 'number' ? settings.parSubCoverDays : 28;

  // ---- คงคลัง (see this file's header comment on the "as of script run time" limitation) ----
  const activeMeds = await withTodayMin(meds.filter((m) => m.active));
  const activeIds = new Set(activeMeds.map((m) => m.id));
  const subByMed = new Map();
  for (const l of lots) subByMed.set(l.medId, (subByMed.get(l.medId) || 0) + (l.qty || 0));

  let totalFloorQty = 0, totalSubQty = 0, totalStockValue = 0, lowStockCount = 0, urgentLowCount = 0;
  let stockoutCount = 0, stockoutUnsure = 0, usedMedCount = 0, shelfWrongCount = 0;
  const stockoutMedIds = [];
  for (const m of activeMeds) {
    const floor = m.floor || 0;
    const sub = subByMed.get(m.id) || 0;
    totalFloorQty += floor;
    totalSubQty += sub;
    totalStockValue += (floor + sub) * (m.price || 0);
    const min = todayMinOr(m, floorMinOf(m));
    if (!isOnStockHold(m)) {
      if (floor < min) lowStockCount++;
      // <= matches selectors.ts's isUrgentLow() exactly (a med at exactly half its Min is urgent).
      if (floor < min && floor <= min * 0.5) urgentLowCount++;
    }
    // Shelf at 0 while in real use, see DailyMetrics.stockoutCount's own doc comment for why this is distinct from
    // lowStockCount/urgentLowCount above — and stockoutUnsure for the ones that are a wrong record, not an empty shelf.
    if (m.used30 > 0) {
      usedMedCount++;
      // Same as selectors.ts shelfAccuracy(): HOSxP dispensed more than the shelf number had, and nobody has counted since.
      const wrong = (m.shortDays14 || 0) > 0 && (m.shortLastTs || 0) > (m.lastCountTs || 0);
      if (wrong) shelfWrongCount++;
      if (floor === 0) { stockoutCount++; stockoutMedIds.push(m.id); if (wrong) stockoutUnsure++; }
    }
  }
  const now = Date.now();
  // Calendar-day difference in Asia/Bangkok time, not a raw 24h-window count — mirrors
  // src/utils/format.ts's daysUntil(), which was fixed for exactly this reason (a raw
  // floor((exp-now)/DAY) ticks over 24h after the exact instant this runs, not at local
  // midnight, so this cron — scheduled ~00:05 Bangkok — could flag/miss a lot expiring "today"
  // depending on the runner's UTC clock rather than the hospital's own calendar day).
  const todayStartMs = bangkokDayStartMs(bangkokIsoDate(now));
  let nearExpiryValue = 0, expiredValue = 0;
  for (const l of lots) {
    if (!activeIds.has(l.medId) || !(l.qty > 0)) continue;
    const m = meds.find((x) => x.id === l.medId);
    if (!m) continue;
    // A lot received without an expiry (Lot.exp is optional by design) can't be aged — skipping it
    // matches the app's own aging report; `l.exp || 0` used to turn it into 1970 = "expired".
    if (l.exp == null) continue;
    const expStartMs = bangkokDayStartMs(bangkokIsoDate(l.exp));
    const daysLeft = Math.round((expStartMs - todayStartMs) / DAY);
    const value = l.qty * (m.price || 0);
    // Bug fix (consistency): a lot expiring TODAY (daysLeft===0) is already unsafe to dispense —
    // the app's own aging report and HomeScreen tile both already treat day 0 as expired (see
    // that fix's own "Bug fix (consistency)" comments in AppContext.tsx/HomeScreen.tsx), but
    // this script still used the pre-fix `< 0` boundary, so the daily KPI history this writes
    // would silently disagree with what the app itself shows for the exact same day.
    if (daysLeft <= 0) expiredValue += value;
    else if (daysLeft < expiryWarnDays) nearExpiryValue += value;
  }

  // ---- ความแม่นยำข้อมูล ----
  const { parAnomalies } = await loadAppModule('src/store/selectors.ts');
  const anomalies = parAnomalies(meds, floorCoverDays, subCoverDays);
  const parErrorCount = anomalies.filter((a) => a.severity === 'error').length, parReviewCount = anomalies.filter((a) => a.severity === 'review').length;
  // receivePendingBacklog: current backlog count, not date-scoped — see the file header's
  // "Bug fix (doc accuracy)" note. A pending request has no resolved-date to filter on, so this
  // can only ever reflect "right now", same caveat as the คงคลัง stock-snapshot section.
  const receivePendingBacklog = (await db.collection('pendingReceives').where('status', '==', 'pending').get()).size;

  const metrics = {
    date: targetDate,
    generatedAt: now,
    activeMedCount: activeMeds.length,
    totalFloorQty, totalSubQty, totalStockValue, lowStockCount, urgentLowCount,
    nearExpiryValue, expiredValue,
    ...await eventsOfDay(db, targetDate, meds),
    receivePendingBacklog, parErrorCount, parReviewCount,
    stockoutCount, stockoutUnsure, usedMedCount, stockoutMedIds, shelfWrongCount,
  };

  await db.collection('dailyMetrics').doc(targetDate).set(metrics);
  if (!dateArg) await finishOpenDays(db, meds, bangkokIsoDate(now), metrics);
  logPrivate(`Wrote dailyMetrics/${targetDate}: ` + JSON.stringify(metrics, null, 2), `Wrote dailyMetrics/${targetDate}: ${metrics.txCount} transactions, ${metrics.activeUserCount} users, ${metrics.activeMedCount} drugs.`);
}

main().catch((e) => { console.error(e); process.exit(1); });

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
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logPrivate } from './public-log.mjs';

const DAY = 86400000;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Bangkok is a fixed UTC+7, no DST

// ---- kept in sync BY HAND with src/store/selectors.ts (same convention notify-low-stock.mjs
// already uses — this script runs outside the TS/Vite build, so it can't import those
// directly). If floorMinOf/usesSubstock/suggestPar/roundStep change there, update here too. ----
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
function roundStep(v) {
  const step = v >= 500 ? 100 : v >= 100 ? 10 : 1;
  return Math.max(step, Math.ceil(v / step) * step);
}
// Mirrors selectors.ts's own WEEKDAYS_PER_30_DAYS exactly — see its doc comment for the
// Thai-public-holiday real-world request this accounts for.
const WEEKDAYS_PER_30_DAYS = 30 * (5 / 7) * (1 - 18 / (365 * (5 / 7)));
// ---- Hand-kept copy of selectors.ts's par suggestion (suggestPar / parBreakdown). It used to be a naive `daily × days × volatility`, so the daily
// "par to review" KPI disagreed with what the app itself suggests (no prior-month blend, p90 cap, weekday-peak, usageCv, stockout boost, sub scaling…).
// src/scriptSelectorParity.test.ts sweeps thousands of random meds against the real selector — a drift now fails there instead of silently skewing the KPI. ----
function clampVolatility(v) {
  if (!isFinite(v) || v <= 0) return 1;
  return Math.round(Math.min(3, Math.max(1, v)) * 100) / 100;
}
const STOCKOUT_FEEDBACK_MIN_DAYS = 3;
const STOCKOUT_FEEDBACK_FACTOR = 1.3;
const SHELF_AUTO_VOLATILITY_CAP = 1.5;
const DEMAND_WINDOW_MAX = 20;
const DEMAND_LONG_WINDOW_MAX = 30;
const P90_HISTORY_CAP = 1.25;
function monthlyDailyRate(m) {
  if (!(m.usedPrev30 > 0)) return m.used30 / WEEKDAYS_PER_30_DAYS;
  const blended = m.used30 * 0.7 + m.usedPrev30 * 0.3;
  const average = (m.used30 + m.usedPrev30) / 2;
  return Math.max(blended, average) / WEEKDAYS_PER_30_DAYS;
}
// the higher of the monthly rate and the last-10-business-days rate (Med.recentDailyRate) — selectors.ts
function parSuggestionDailyRate(m) {
  const recent = m.used30 > 0 && typeof m.recentDailyRate === 'number' && Number.isFinite(m.recentDailyRate) ? m.recentDailyRate : 0;
  return Math.max(monthlyDailyRate(m), recent);
}
function roundToBoxOrStep(v, packSize) {
  if (packSize && packSize > 1 && v > 0 && packSize <= v / 3) return Math.ceil(v / packSize) * packSize;
  return roundStep(v);
}
// medId -> the warehouse sheet's Max (the same CSV src/data/sheetMax.ts is generated from)
const SHEET_MAX = Object.fromEntries(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'data', 'sheet-max.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => { const c = l.split(','); return [c[0], Number(c[5])]; }));
const SHEET_MIN_COVER_DAYS = 90;
const OUTFLOW_BUFFER = 1.25;
const BULK = ['M271', 'M387', 'M536']; // src/data/warehouseBulk.ts: counted in another unit on the sheet
function sheetMinimumOf(m) {
  const sheet = SHEET_MAX[m.id] ?? 0;
  if (!(sheet > 0) || BULK.includes(m.id)) return null;
  const current = usesSubstock(m) ? m.parSub : m.parFloor;
  if (current >= sheet) return sheet;
  const daily = ((m.used30 || 0) + (m.usedPrev30 || 0)) / 60;
  return current > 0 && sheet <= daily * SHEET_MIN_COVER_DAYS ? current : null;
}
function suggestPar(m, floorCoverDays, subCoverDays) {
  if (!(m.used30 > 0)) return null;
  const rawDaily = parSuggestionDailyRate(m);
  const daily = m.peakDayP90Qty != null ? Math.min(rawDaily, m.peakDayP90Qty) : rawDaily;
  const floorDays = usesSubstock(m) ? floorCoverDays : subCoverDays;
  const weekdayFactor = m.weekdayPeakFactor || 1;
  const peakOnce = (windowDays) => 1 + (weekdayFactor - 1) / Math.max(1, windowDays);
  const criticalityFactor = m.had ? 1.5 : 1;
  const autoVolatilityFloor = m.usageCv != null ? clampVolatility(1 + m.usageCv) : 1;
  const effectiveVolatility = Math.max(Number.isFinite(m.volatility) ? m.volatility : 1, autoVolatilityFloor);
  const stockoutBoost = (m.recentStockoutDays30 ?? 0) >= STOCKOUT_FEEDBACK_MIN_DAYS ? STOCKOUT_FEEDBACK_FACTOR : 1;
  // shelf buffer with a substock behind it: the bigger of (typed volatility, auto volatility capped at 1.5) and the weekday peak — not their product (selectors.ts)
  const shelfVolatility = usesSubstock(m) ? Math.max(Number.isFinite(m.volatility) ? m.volatility : 1, Math.min(autoVolatilityFloor, SHELF_AUTO_VOLATILITY_CAP)) : effectiveVolatility;
  const shelfBuffer = usesSubstock(m) ? Math.max(shelfVolatility, peakOnce(floorDays)) : shelfVolatility * peakOnce(floorDays);
  const floorRate = usesSubstock(m) ? daily : daily * (WEEKDAYS_PER_30_DAYS / 30); // a shelf with no substock is sized on calendar days (selectors.ts)
  const boxRound = (v) => roundToBoxOrStep(v, m.packSize);
  const avgFloor = boxRound(floorRate * floorDays * shelfBuffer * criticalityFactor * stockoutBoost);
  const dailyCalendar = daily * (WEEKDAYS_PER_30_DAYS / 30);
  const subVolatility = 1 + (effectiveVolatility - 1) * Math.sqrt(Math.min(1, floorDays / Math.max(1, subCoverDays)));
  const avgSub = boxRound(dailyCalendar * subCoverDays * subVolatility * stockoutBoost);
  const peakBasis = m.peakDayP90Qty ?? m.peakDayQty;
  const peakFloor = peakBasis ? boxRound(peakBasis) : 0;
  // real-history floors (Med.demandP95ByWindow / demandDayP90 / demandP95Long) — selectors.ts parBreakdown
  const hist = Array.isArray(m.demandP95ByWindow) && m.demandP95ByWindow.length >= DEMAND_WINDOW_MAX ? m.demandP95ByWindow : null;
  const histWindow = Math.min(DEMAND_WINDOW_MAX, Math.max(1, Math.round(usesSubstock(m) ? floorDays : floorDays * 5 / 7)));
  const longWindow = Math.max(1, Math.round(subCoverDays * 5 / 7));
  const long = Array.isArray(m.demandP95Long) && m.demandP95Long.length >= DEMAND_LONG_WINDOW_MAX && longWindow <= DEMAND_LONG_WINDOW_MAX ? m.demandP95Long : null;
  const busyShelf = Math.max(hist?.[histWindow - 1] ?? 0, usesSubstock(m) ? 0 : long?.[longWindow - 1] ?? 0);
  const historyMax = busyShelf > 0 ? boxRound(busyShelf) : null;
  const dayP90 = usesSubstock(m) && typeof m.demandDayP90 === 'number' && m.demandDayP90 > 0 ? m.demandDayP90 : null;
  const capBy = (raw, histVal) => (hist && histVal != null && histVal > 0 ? Math.min(raw, histVal * P90_HISTORY_CAP) : raw);
  const p90Max = dayP90 != null ? boxRound(capBy(dayP90 * floorDays, hist ? hist[histWindow - 1] : undefined)) : null;
  const floor = Math.max(avgFloor, peakFloor, historyMax ?? 0, p90Max ?? 0);
  const subFromShort = !long && hist && longWindow <= DEMAND_WINDOW_MAX ? hist[longWindow - 1] : null;
  const subP95 = long ? long[longWindow - 1] : subFromShort;
  const historySub = subP95 != null && subP95 > 0 ? boxRound(subP95) : null;
  const sub = usesSubstock(m) ? Math.max(avgSub, peakFloor, floor, historySub ?? 0) : Math.max(avgSub, peakFloor, historySub ?? 0);
  const hosxpMax = usesSubstock(m) ? sub : floor;
  const flow = m.outflow && m.outflow.perDay > 0 && !BULK.includes(m.id) ? boxRound(m.outflow.perDay * subCoverDays * OUTFLOW_BUFFER) : 0;
  const usageMax = Math.max(hosxpMax, flow);
  const sheet = sheetMinimumOf(m) ?? 0;
  return { floor: usesSubstock(m) ? floor : Math.max(usageMax, sheet), sub: Math.max(sub, sheet > usageMax ? sheet : 0, flow > hosxpMax ? flow : 0) };
}
function parAnomalyCounts(meds, floorCoverDays, subCoverDays) {
  let errors = 0, reviews = 0;
  for (const m of meds) {
    if (!m.active) continue;
    // RAW stored Min on purpose (selectors.ts parAnomaliesFor): floorMinOf() hides a Min >= Max, and surfacing that bad data is this check's whole job.
    if (m.parFloor > 0 && typeof m.floorMin === 'number' && m.floorMin >= m.parFloor && !(m.parFloor === 1 && m.floorMin === 1)) errors++;
    if (usesSubstock(m) && m.parFloor > 0 && m.parSub > 0 && m.parSub < m.parFloor) errors++;
    if (usesSubstock(m) && m.parSub > 0 && typeof m.subMin === 'number' && m.subMin >= m.parSub) errors++;
    if (m.used30 > 0 && m.parFloor === 0) errors++;
    if (usesSubstock(m) && m.used30 > 0 && m.parSub === 0) errors++;
    // Kept in sync with selectors.ts's parAnomaliesFor 'floor_zero_no_par' check — a med at
    // literally zero stock with no par ever configured and no recorded usage, the one gap the
    // two used30>0 checks above don't cover.
    if (m.floor === 0 && m.parFloor === 0 && !(m.used30 > 0)) reviews++;
    const suggested = suggestPar(m, floorCoverDays, subCoverDays);
    if (suggested) {
      if (m.parFloor > 0 && (suggested.floor >= m.parFloor * 3 || suggested.floor * 3 <= m.parFloor)) reviews++;
      if (usesSubstock(m) && m.parSub > 0 && (suggested.sub >= m.parSub * 3 || suggested.sub * 3 <= m.parSub)) reviews++;
    }
  }
  return { errors, reviews };
}

function bangkokIsoDate(ms) {
  return new Date(ms + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}
/** Start of the given Asia/Bangkok calendar day, as a real UTC ms timestamp. */
function bangkokDayStartMs(isoDate) {
  return Date.parse(isoDate + 'T00:00:00.000Z') - BANGKOK_OFFSET_MS;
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
  const dayStart = bangkokDayStartMs(targetDate);
  const dayEnd = dayStart + DAY;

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
  const activeMeds = meds.filter((m) => m.active);
  const activeIds = new Set(activeMeds.map((m) => m.id));
  const subByMed = new Map();
  for (const l of lots) subByMed.set(l.medId, (subByMed.get(l.medId) || 0) + (l.qty || 0));

  let totalFloorQty = 0, totalSubQty = 0, totalStockValue = 0, lowStockCount = 0, urgentLowCount = 0;
  let stockoutCount = 0, usedMedCount = 0, shelfWrongCount = 0;
  const stockoutMedIds = [];
  for (const m of activeMeds) {
    const floor = m.floor || 0;
    const sub = subByMed.get(m.id) || 0;
    totalFloorQty += floor;
    totalSubQty += sub;
    totalStockValue += (floor + sub) * (m.price || 0);
    const min = floorMinOf(m);
    if (!isOnStockHold(m)) {
      if (floor < min) lowStockCount++;
      // <= matches selectors.ts's isUrgentLow() exactly (a med at exactly half its Min is urgent).
      if (floor < min && floor <= min * 0.5) urgentLowCount++;
    }
    // "อัตราขาดสต็อกจริง" — genuinely out (not just below its reorder point) while actually in
    // real use, see DailyMetrics.stockoutCount's own doc comment for why this is distinct from
    // lowStockCount/urgentLowCount above.
    if (m.used30 > 0) {
      usedMedCount++;
      // Same as selectors.ts shelfAccuracy(): HOSxP dispensed more than the shelf number had, and nobody has counted since.
      if ((m.shortDays14 || 0) > 0 && (m.shortLastTs || 0) > (m.lastCountTs || 0)) shelfWrongCount++;
      if (floor === 0) { stockoutCount++; stockoutMedIds.push(m.id); }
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

  // ---- อัตราการจ่าย/เบิก + กิจกรรมผู้ใช้งาน (real historical records — accurate for any date) ----
  const txSnap = await db.collection('txs')
    .where('ts', '>=', dayStart).where('ts', '<', dayEnd)
    .get();
  const txs = txSnap.docs.map((d) => d.data());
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
  for (const t of txs) {
    if (t.by) txByUser[t.by] = (txByUser[t.by] || 0) + 1;
    if (t.type === 'receive_from_central') { receivedQty += t.qty || 0; receivedCount++; }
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

  // ---- ความแม่นยำข้อมูล ----
  const { errors: parErrorCount, reviews: parReviewCount } = parAnomalyCounts(meds, floorCoverDays, subCoverDays);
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
  const [pendingSnap, approvedSnap] = await Promise.all([
    db.collection('pendingReceives').where('status', '==', 'pending').get(),
    db.collection('pendingReceives').where('status', '==', 'approved')
      .where('resolvedTs', '>=', dayStart).where('resolvedTs', '<', dayEnd).get(),
  ]);
  // receivePendingBacklog: current backlog count, not date-scoped — see the file header's
  // "Bug fix (doc accuracy)" note. A pending request has no resolved-date to filter on, so this
  // can only ever reflect "right now", same caveat as the คงคลัง stock-snapshot section.
  const receivePendingBacklog = pendingSnap.size;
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

  const metrics = {
    date: targetDate,
    generatedAt: now,
    activeMedCount: activeMeds.length,
    totalFloorQty, totalSubQty, totalStockValue, lowStockCount, urgentLowCount,
    nearExpiryValue, expiredValue,
    receivedQty, receivedCount, transferredQty, dispensedQty, adjustQty,
    damagedLossValue, expiredLossValue, txCount: txs.length,
    receiveLeadTimeAvgHours, receiveApprovedCount, receivePendingBacklog,
    parErrorCount, parReviewCount, countDiscrepancyCount, hosxpUnmatchedCount, reconciledToday,
    activeUserCount: Object.keys(txByUser).length,
    txByUser,
    stockoutCount, usedMedCount, stockoutMedIds, shelfWrongCount,
    floorRefillCounts,
  };

  await db.collection('dailyMetrics').doc(targetDate).set(metrics);
  logPrivate(`Wrote dailyMetrics/${targetDate}: ` + JSON.stringify(metrics, null, 2), `Wrote dailyMetrics/${targetDate}: ${metrics.txCount} transactions, ${metrics.activeUserCount} users, ${metrics.activeMedCount} drugs.`);
}

main().catch((e) => { console.error(e); process.exit(1); });

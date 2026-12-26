#!/usr/bin/env node
// Real-world request: "วิเคราะห์ระบบ Min Max...ให้เหมาะกับการใช้งานหน้างานจริง" — used30/usedPrev30
// (the ONLY inputs suggestPar()'s whole Min/Max/par substock calculation reads — see
// src/store/selectors.ts) used to be recomputed from real HOSxP dispensing history purely by a
// manual "คำนวณสถิติการใช้ใหม่จากประวัติ HOSxP ↺" button in SettingsScreen (AppContext.tsx's
// recomputeUsageStats()) — if nobody remembered to click it, every par suggestion in the app kept
// aging off whatever usage rate happened to be on record, with no signal anywhere that it had
// gone stale. This script is the exact same aggregation, run automatically every day instead of
// depending on a person remembering a button — the manual button still exists (useful right after
// a big HOSxP catch-up import), this just means par suggestions never go more than a day stale on
// their own.
//
// Real-world request (this round): "อยากให้รันอัตโนมัติ โดยไม่ต้องพึ่งคนกด เนื่องจากบางทีลืมกดทำให้
// min max par ไม่ปรับตามการใช้ยาจริง" — the SAME problem existed for the OTHER manual button in
// SettingsScreen, "วิเคราะห์รูปแบบการใช้ยารายวัน/วันจ่ายสูงสุด ↺" (analyzeWeekdayUsage() in
// AppContext.tsx), which writes Med.weekdayPeakFactor/weekdayPeakDay/weekdayPeakOccurrences/
// weekdayPattern/peakDayQty/peakDayDate — every multiplier suggestPar() applies on TOP of the
// flat used30/usedPrev30 rate. This script now runs that SAME aggregation too, right after the
// one above, reusing the SAME already-fetched meds + reconcile_hosxp tx snapshot instead of
// issuing a second identical query against the same collection — one extra daily read of the same
// data for two outputs, not two (matters given this project's own history of Firestore free-tier
// quota incidents — see CHANGELOG.md's PR #116-121 entries). Hand-kept in sync with
// analyzeWeekdayUsage() (src/store/AppContext.tsx) — same bangkokWeekday/isoDate Bangkok-anchored
// date math (src/utils/format.ts), same 91/180-day lookback windows, same confidence thresholds.
// If either source function's logic changes, update here too (same convention every other script
// in this directory already follows for its in-app counterpart).
//
// Neither half of this script writes an audit-log entry (admin SDK writes bypass the app's
// logAudit() helper entirely) — same as this script always has for used30/usedPrev30; only the
// manual in-app buttons log to auditLog, same precedent.
//
// Run automatically every day by .github/workflows/recompute-usage-stats.yml. To run locally:
//   FIREBASE_SERVICE_ACCOUNT_KEY="$(cat serviceAccountKey.json)" node scripts/recompute-usage-stats.mjs

import { runAutoPar } from './auto-par.mjs';
import { runParModel } from './par-model.mjs';
import { loadTxRows } from './tx-archive.mjs';
import { withLegacyReported } from './legacy-reported.mjs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const DAY = 24 * 60 * 60 * 1000;

// Same fixed-UTC+7-offset trick as src/utils/format.ts's bangkokWeekday()/isoDate() — Thailand has
// no DST, so this gives the correct Bangkok wall-clock weekday/calendar-day for any real UTC
// instant regardless of what timezone this script's own host happens to run in (GitHub Actions
// runners are UTC, but this keeps the two implementations provably equivalent rather than relying
// on that).
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
function bangkokWeekday(ms) {
  return new Date(ms + BANGKOK_OFFSET_MS).getUTCDay(); // 0=อาทิตย์..6=เสาร์
}
function isoDate(ms) {
  const shifted = new Date(ms + BANGKOK_OFFSET_MS);
  const y = shifted.getUTCFullYear(), m = shifted.getUTCMonth() + 1, d = shifted.getUTCDate();
  return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

// Mirrors percentile() in src/store/selectors.ts exactly — see its own doc comment for the full
// "why" (a real-world report: METFORMIN - PL 500 mg., a single 11,514-เม็ด day driving Max
// straight to roundStep(11,514) via the old raw-peak clamp). Nearest-rank: sort ascending, pick
// the value at index ceil(p × n) − 1 (clamped into range) — always one of the real recorded
// values, never an interpolated number that was never actually dispensed.
function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

// Mirrors coefficientOfVariation() in src/store/selectors.ts exactly — see Med.usageCv's own doc
// comment (src/types.ts) for the full "why" (replacing a hand-typed volatility guess with a real
// population coefficient of variation computed from actual per-day dispense history).
function coefficientOfVariation(values) {
  const n = values.length;
  if (n < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (!(mean > 0)) return 0;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  return Math.sqrt(variance) / mean;
}

// Hand-kept copy of src/utils/demandWindows.ts (this script runs outside the Vite build) — src/scriptSelectorParity.test.ts keeps them identical.
const DEMAND_WINDOW_MAX = 20;
const DEMAND_MIN_HISTORY = 20;
const DEMAND_LOOKBACK_BDAYS = 40;
const DATA_GAP_MIN_BDAYS = 5;
function missingDays(series) {
  const none = series.map(() => false);
  const nz = series.filter((v) => v > 0).sort((a, b) => a - b);
  if (nz.length < 5) return none;
  const tiny = nz[Math.floor(nz.length / 2)] * 0.1;
  const runs = [];
  for (let i = 0; i < series.length;) {
    if (series[i] <= tiny) { let j = i; while (j < series.length && series[j] <= tiny) j++; if (j - i >= DATA_GAP_MIN_BDAYS) runs.push([i, j]); i = j; } else i++;
  }
  if (!runs.length || runs.length > Math.max(1, Math.floor(series.length / 40))) return none;
  const rest = series.filter((_, i) => !runs.some(([a, b]) => i >= a && i < b));
  const used = rest.filter((v) => v > tiny).length / Math.max(1, rest.length);
  if (rest.length < 5 || used < 0.6) return none;
  const gaps = runs.filter(([a, b]) => rest.length * Math.pow(1 - used, b - a) < 0.005);
  return none.map((_, i) => gaps.some(([a, b]) => i >= a && i < b));
}
function dropDataGaps(series) {
  const gone = missingDays(series);
  return series.filter((_, i) => !gone[i]);
}
function quantileLinear(values, q) {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return 0;
  const k = (s.length - 1) * Math.min(1, Math.max(0, q));
  const f = Math.floor(k);
  return s[f] + (s[Math.min(s.length - 1, f + 1)] - s[f]) * (k - f);
}
function demandP95ByWindow(series) {
  const h = dropDataGaps(series.slice(-DEMAND_LOOKBACK_BDAYS).map((v) => Math.max(0, v)));
  if (h.length < DEMAND_MIN_HISTORY || !h.some((v) => v > 0)) return null;
  return rollingP95(h, DEMAND_WINDOW_MAX);
}
function rollingP95(h, maxW) {
  const out = [];
  for (let L = 1; L <= maxW; L++) {
    if (L > h.length - 4) { out.push(Math.ceil((out[out.length - 1] / (L - 1)) * L)); continue; }
    const sums = [];
    let run = 0;
    for (let i = 0; i < h.length; i++) { run += h[i]; if (i >= L) run -= h[i - L]; if (i >= L - 1) sums.push(run); }
    out.push(Math.ceil(quantileLinear(sums, 0.95) - 1e-9));
  }
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1]);
  return out;
}
function demandDayP90(series) {
  const h = dropDataGaps(series.slice(-DEMAND_LOOKBACK_BDAYS).map((v) => Math.max(0, v)));
  if (h.length < DEMAND_MIN_HISTORY || !h.some((v) => v > 0)) return null;
  return Math.ceil(quantileLinear(h, 0.9) - 1e-9);
}
const DEMAND_LONG_WINDOW_MAX = 30;
const DEMAND_LONG_MIN_HISTORY = 60;
const DEMAND_LONG_LOOKBACK_BDAYS = 130;
function demandP95Long(series) {
  const h = dropDataGaps(series.slice(-DEMAND_LONG_LOOKBACK_BDAYS).map((v) => Math.max(0, v)));
  if (h.length < DEMAND_LONG_MIN_HISTORY || !h.some((v) => v > 0)) return null;
  return rollingP95(h, DEMAND_LONG_WINDOW_MAX);
}

const RECENT_RATE_BDAYS = 10;
function recentDailyMean(series, n = RECENT_RATE_BDAYS) {
  const v = series.map((x) => Math.max(0, x)), gone = missingDays(v), clean = v.filter((_, i) => !gone[i]);
  if (clean.length < n) return null;
  const now = v.filter((_, i) => i >= v.length - n && !gone[i]), tail = now.length >= n / 2 ? now : clean.slice(-n);
  return Math.round((tail.reduce((x, y) => x + y, 0) / tail.length) * 100) / 100;
}
function usableCalendar(days, drugsPerDay) {
  const counts = days.map((d) => drugsPerDay.get(d) ?? 0).sort((a, b) => a - b);
  if (!counts.length) return [];
  const median = counts[Math.floor(counts.length / 2)];
  return days.filter((d) => (drugsPerDay.get(d) ?? 0) >= median * 0.3);
}

// Hand-kept copy of src/utils/refillIntervals.ts (this script runs outside the Vite build) — src/scriptSelectorParity.test.ts keeps them identical.
// Splits one HOSxP file's quantity over the BUSINESS days it covers by REFILL INTERVAL: the shelf is refilled on business mornings, so every weekend day belongs
// to the weekday before it (a Fri–Sun file, attached on Monday, lands entirely on Friday). Shares add up to 1; days after `nowMs` are not counted.
function refillIntervalShares(fromIso, toIso, nowMs) {
  const fromTs = new Date(fromIso + 'T00:00:00+07:00').getTime();
  const toTs = new Date(toIso + 'T00:00:00+07:00').getTime();
  const count = Math.max(1, Math.round((toTs - fromTs) / DAY) + 1);
  const days = [];
  for (let i = 0; i < count; i++) {
    const ts = fromTs + i * DAY;
    if (ts > nowMs) continue;
    const wd = bangkokWeekday(ts);
    days.push({ iso: isoDate(ts), weekday: wd !== 0 && wd !== 6 });
  }
  if (!days.length) return [];
  const target = (idx) => {
    const d = days[idx];
    if (d.weekday) return d.iso;
    for (let j = idx - 1; j >= 0; j--) if (days[j].weekday) return days[j].iso;
    for (let j = idx + 1; j < days.length; j++) if (days[j].weekday) return days[j].iso;
    let ts = fromTs - DAY;
    while (bangkokWeekday(ts) === 0 || bangkokWeekday(ts) === 6) ts -= DAY;
    return isoDate(ts);
  };
  const counts = new Map();
  days.forEach((_, i) => { const t = target(i); counts.set(t, (counts.get(t) || 0) + 1); });
  return Array.from(counts.entries()).sort(([a], [b]) => (a < b ? -1 : 1)).map(([iso, c]) => ({ iso, share: c / days.length }));
}

/** How many of the days the app showed an empty shelf were real shortages. A shelf that reads 0 while HOSxP keeps dispensing the drug as usual is a wrong
 * record (a refill nobody entered), not a shortage: on 26 Dec 2026, 118 drugs had 3+ such days and got 30 % on top of Min/Max, 4 of them for a reason.
 * Counted as real only when the drug was dispensed on less than half as many of the days after a zero as it normally is. 0 when it was not, or cannot be told. */
function realStockoutDays(zeroDays, calendar, dayMap) {
  if (zeroDays.size < 3 || !dayMap) return 0;
  const normal = calendar.filter((iso) => (dayMap.get(iso) || 0) > 0).length / calendar.length;
  let empty = 0, dispensed = 0;
  calendar.forEach((iso, i) => { if (!zeroDays.has(iso) || i + 1 >= calendar.length) return; empty++; if ((dayMap.get(calendar[i + 1]) || 0) > 0) dispensed++; });
  return empty >= 3 && normal * empty >= 2 && dispensed / empty < normal / 2 ? zeroDays.size : 0;
}

async function main() {
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) {
    console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set. See this file\'s header comment for how to run it.');
    process.exit(1);
  }
  const serviceAccount = JSON.parse(keyJson);
  initializeApp({ credential: cert(serviceAccount) });
  const db = getFirestore();

  console.log(`Recomputing usage stats (project "${serviceAccount.project_id}")...`);

  const now = Date.now();
  // Bug fix (Firestore read volume): this used to query `where('type', '==', 'reconcile_hosxp')`
  // alone — every reconcile_hosxp tx this hospital has EVER logged, unbounded, growing by
  // roughly one row per active med per day forever, even though neither Part 1 (60-day bucket)
  // nor Part 2 (180-day peak window, the longer of its own two lookbacks — PEAK_LOOKBACK_DAYS
  // below) ever uses anything older than that. Bounding the query itself by `ts` instead (same
  // single-field range filter Firestore serves with no new composite index — combining it with
  // the `type` equality filter above would need one) cuts this script's one daily read down to
  // a fixed ~180-day window instead of this hospital's whole multi-year history. `type` is
  // filtered back out client-side below in both loops, restoring exactly what the removed
  // server-side filter used to guarantee. Mirrors the identical fix in recomputeUsageStats()/
  // analyzeWeekdayUsage() (src/store/AppContext.tsx) — kept in sync per this file's own header
  // comment's convention.
  const PEAK_LOOKBACK_DAYS_FOR_QUERY = 181; // the longer of Part 2's two windows (180) + 1-day pad
  const [medsSnap, txRows] = await Promise.all([
    db.collection('meds').get(),
    loadTxRows(db, now - PEAK_LOOKBACK_DAYS_FOR_QUERY * DAY, now), // from the packed history (scripts/tx-archive.mjs): a few hundred reads instead of one per row
  ]);
  const meds = medsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  // A row carries the name its drug had that day; the sums below go by name, so a renamed drug would lose its history (withCurrentNames in src/utils/txArchive.ts).
  const nameNow = new Map(meds.map((m) => [m.id, m.name]));
  const txSnap = { docs: txRows.map((r) => ({ data: () => (r.medId && nameNow.has(r.medId) ? { ...r, name: nameNow.get(r.medId) } : r) })) };

  // Same OPD/IPD name-twin hazard both halves below share — aggregating by name alone would sum
  // both wards' dispensing into one number and write that same (wrong) total onto both copies.
  const dupNames = new Set();
  const seenNames = new Set();
  for (const m of meds) {
    if (seenNames.has(m.name)) dupNames.add(m.name);
    seenNames.add(m.name);
  }
  const targets = meds.filter((m) => m.active);

  // ---------------------------------------------------------------------------------------------
  // Part 1: flat used30/usedPrev30 (30/60-day totals), plus dispenseDays30 (this round — see
  // Med.dispenseDays30's own doc comment, src/types.ts, for the full "why": a real-world report
  // of 100+ false-positive "ตัดไม่ครบ" items a day, almost all sporadically-used emergency/ICU
  // drugs that the old plain `used30 > 0` bar wrongly treated as "expected every day"). Tracks
  // the DISTINCT real calendar days (not raw tx count) each med got a reconcile_hosxp deduction
  // within the current 30-day bucket, spreading a multi-day covered batch across its real days
  // — same convention Part 2's weekday/peak-day maps below already use. Mirrors
  // recomputeUsageStats()'s identical fix (src/store/AppContext.tsx) — kept in sync per this
  // file's own header comment's convention.
  // ---------------------------------------------------------------------------------------------
  const curByName = {};
  const prevByName = {};
  const curById = {};
  const prevById = {};
  const curDaysByName = {};
  const curDaysById = {};
  // A cancelled deduction ("ย้อนการตัดยอด HOSxP": reversal row = positive qty + NEGATIVE reportedQty, same drug + covered range) must not leave its days behind as
  // "dispensing days" — net the signed total per drug+range, count a day only while it is still positive (same rule as the app's recomputeUsageStats / liveReconcileRows).
  const cdKey = (t) => (t.medId ?? t.name) + '|' + (t.coveredFrom ?? '') + '|' + (t.coveredTo ?? '');
  const cdNet = new Map(); const cdReversed = new Set();
  for (const d of txSnap.docs) {
    const t = withLegacyReported(d.data());
    if (t.type !== 'reconcile_hosxp' || typeof t.qty !== 'number') continue;
    cdNet.set(cdKey(t), (cdNet.get(cdKey(t)) ?? 0) + (t.reportedQty ?? -t.qty));
    if ((t.reportedQty ?? 0) < 0) cdReversed.add(cdKey(t));
  }
  for (const d of txSnap.docs) {
    const x = withLegacyReported(d.data());
    // txSnap is now `ts`-range-bounded but type-UNfiltered (see the comment at its own fetch
    // above) — every other tx type in this window must be excluded here, same as Part 2 below.
    if (x.type !== 'reconcile_hosxp') continue;
    if (!x.name || typeof x.qty !== 'number' || (x.qty >= 0 && !((x.reportedQty ?? 0) > 0) && !((x.reportedQty ?? 0) < 0)) || typeof x.ts !== 'number') continue; // only dispensed (negative) entries
    const ageDays = (now - x.ts) / DAY;
    if (ageDays < 0) continue;
    const bucket = ageDays <= 30 ? 30 : ageDays <= 60 ? 60 : 0;
    if (!bucket) continue;
    // Bug fix (data integrity): reportedQty — when set — is the real HOSxP-reported amount;
    // `qty` alone understates it whenever AppContext.tsx's commitReconcile floor clamp fired
    // (see Tx.reportedQty's own doc comment, src/types.ts, and this file's hand-kept-in-sync
    // note at the top). Falls back to qty for every row from before this field existed, or
    // where the clamp never fired — the same number this always read.
    const dispensedQty = ((x.reportedQty ?? 0) < 0 ? x.reportedQty : Math.abs(x.reportedQty ?? x.qty));
    if (dupNames.has(x.name)) {
      if (!x.medId) continue;
      const map = bucket === 30 ? curById : prevById;
      map[x.medId] = (map[x.medId] || 0) + dispensedQty;
    } else {
      const map = bucket === 30 ? curByName : prevByName;
      map[x.name] = (map[x.name] || 0) + dispensedQty;
    }
    if (bucket !== 30) continue; // dispenseDays30 only ever covers the current 30-day bucket
    if ((x.reportedQty ?? 0) < 0 || (cdReversed.has(cdKey(x)) && (cdNet.get(cdKey(x)) ?? 0) <= 0)) continue; // a reversal row / a cancelled deduction is not a dispensing day
    const fromIso = x.coveredFrom || isoDate(x.ts);
    const toIso = x.coveredTo || isoDate(x.ts);
    const fromTs = new Date(fromIso + 'T00:00:00+07:00').getTime();
    const toTs = new Date(toIso + 'T00:00:00+07:00').getTime();
    const daysCovered = Math.max(1, Math.round((toTs - fromTs) / DAY) + 1);
    for (let i = 0; i < daysCovered; i++) {
      const dayTs = fromTs + i * DAY;
      if (dayTs > now) continue;
      const dIso = isoDate(dayTs);
      if (dupNames.has(x.name)) {
        if (!x.medId) continue;
        if (!curDaysById[x.medId]) curDaysById[x.medId] = new Set();
        curDaysById[x.medId].add(dIso);
      } else {
        if (!curDaysByName[x.name]) curDaysByName[x.name] = new Set();
        curDaysByName[x.name].add(dIso);
      }
    }
  }

  // "ควรนับก่อน": days (last 14) on which HOSxP dispensed more than the app had on the shelf, since that drug's last floor count — reported > deducted. Same
  // rows as above, so no extra read; mirrors shelfShortages() in src/store/selectors.ts, which adds the days after this run and hides a drug once counted.
  const shortById = {};
  const medById = Object.fromEntries(meds.map((m) => [m.id, m]));
  for (const d of txSnap.docs) {
    const x = withLegacyReported(d.data());
    if (x.type !== 'reconcile_hosxp' || !x.medId || typeof x.qty !== 'number' || typeof x.ts !== 'number') continue;
    if ((x.reportedQty ?? 0) < 0 || (cdReversed.has(cdKey(x)) && (cdNet.get(cdKey(x)) ?? 0) <= 0)) continue;
    const short = (x.reportedQty ?? -x.qty) + x.qty;
    if (short <= 0 || x.reason === 'นับหลังช่วงของไฟล์ — ไม่ตัดซ้ำ' /* COUNTED_AFTER_REASON */ || x.ts > now || now - x.ts > 14 * DAY || x.ts <= (medById[x.medId]?.lastCountTs ?? 0)) continue;
    const e = (shortById[x.medId] ??= { days: new Set(), qty: 0, last: 0 });
    e.days.add(isoDate(x.ts)); e.qty += short; e.last = Math.max(e.last, x.ts);
  }
  const shortFieldsOf = (m) => {
    const e = shortById[m.id];
    if (e) return { shortDays14: e.days.size, shortQty14: Math.round(e.qty), shortLastTs: e.last };
    return m.shortDays14 === undefined ? {} : { shortDays14: FieldValue.delete(), shortQty14: FieldValue.delete(), shortLastTs: FieldValue.delete() };
  };

  let batch = db.batch();
  let opsInBatch = 0;
  let written = 0;
  for (const m of targets) {
    const used30 = dupNames.has(m.name) ? (curById[m.id] || 0) : (curByName[m.name] || 0);
    const usedPrev30 = dupNames.has(m.name) ? (prevById[m.id] || 0) : (prevByName[m.name] || 0);
    const dispenseDays30 = dupNames.has(m.name) ? (curDaysById[m.id]?.size || 0) : (curDaysByName[m.name]?.size || 0);
    // A cancelled reconcile (reversal: negative contribution) landing in a window where its original is NOT could push a total below 0 — never write a
    // negative usage rate (same clamp as recomputeUsageStats() in src/store/AppContext.tsx).
    const figures = { used30: Math.max(0, Math.round(used30)), usedPrev30: Math.max(0, Math.round(usedPrev30)), dispenseDays30, ...shortFieldsOf(m) };
    if (Object.entries(figures).every(([k, v]) => v === m[k])) continue; // unchanged: a write would cost one read on every open device
    batch.update(db.collection('meds').doc(m.id), figures);
    opsInBatch++;
    written++;
    if (opsInBatch >= 400) {
      await batch.commit();
      batch = db.batch();
      opsInBatch = 0;
    }
  }
  if (opsInBatch > 0) await batch.commit();

  // ---------------------------------------------------------------------------------------------
  // Part 2: weekday usage pattern (floor-par weekday-peak multiplier) + single-day peak dispense
  // clamp — ported from analyzeWeekdayUsage() (src/store/AppContext.tsx). See that function's own
  // doc comment for the full "why"; kept here only as much comment as explains THIS port, not a
  // re-derivation of the reasoning that already lives there.
  // ---------------------------------------------------------------------------------------------
  const LOOKBACK_DAYS = 91; // ~13 weeks — up to 13 real occurrences of each weekday to average
  const MIN_OCC_PER_WEEKDAY = 4; // below this, a weekday's own average isn't trustworthy yet
  const MEANINGFUL_FACTOR = 1.15; // peak-vs-average ratio below this reads as flat/noise
  const PEAK_LOOKBACK_DAYS = 180; // ~26 weeks — reliably covers at least one quarterly refill cycle
  const cutoff = now - LOOKBACK_DAYS * DAY;
  const peakCutoff = now - PEAK_LOOKBACK_DAYS * DAY;

  // key -> [bucket per weekday 0..6] -> Map<isoDate, summed qty that day>
  const byKeyWeekday = new Map();
  // key -> Map<isoDate, summed qty that day> over the longer PEAK_LOOKBACK_DAYS window, not split
  // by weekday — just "how much went out THIS day" per med.
  const byKeyDay = new Map();
  // Per-CALENDAR-day shares (weekdays only) — what usageCv is measured on; byKeyDay above holds demand per REFILL INTERVAL for the peak / p90.
  const byKeyDayShare = new Map();
  // every business day some HOSxP file covered (any drug) — the calendar a drug's zero days are counted on
  const coveredBDays = new Set();
  for (const d of txSnap.docs) {
    const x = withLegacyReported(d.data());
    // Same type-filter restoration as Part 1 above.
    if (x.type !== 'reconcile_hosxp') continue;
    if (!x.name || typeof x.qty !== 'number' || (x.qty >= 0 && !((x.reportedQty ?? 0) > 0) && !((x.reportedQty ?? 0) < 0)) || typeof x.ts !== 'number') continue; // dispensed only
    if (x.ts > now) continue;
    const key = dupNames.has(x.name) ? (x.medId ? 'id:' + x.medId : null) : 'name:' + x.name;
    if (!key) continue;
    // Real-world explanation: "เช้าวันจันทร์จะตัดยอดหน้างานโดยแนบไฟล์ ของวันศุกร์ เสาร์และอาทิตย์
    // เป็นจำนวน 3 วัน" — a batch's qty can represent SEVERAL real calendar days combined, not just
    // the one `ts` happened to land on (always "today," even for a catch-up). Spread it evenly
    // across every real day in its covered range (coveredFrom/coveredTo — falls back to a single
    // day at x.ts for a tx row from before this field existed), mirroring analyzeWeekdayUsage()
    // (src/store/AppContext.tsx) exactly.
    const fromIso = x.coveredFrom || isoDate(x.ts);
    const toIso = x.coveredTo || isoDate(x.ts);
    const fromTs = new Date(fromIso + 'T00:00:00+07:00').getTime();
    const toTs = new Date(toIso + 'T00:00:00+07:00').getTime();
    const daysCovered = Math.max(1, Math.round((toTs - fromTs) / DAY) + 1);
    // Bug fix (data integrity): same reportedQty-over-qty preference as Part 1 above.
    const perDayQty = ((x.reportedQty ?? 0) < 0 ? x.reportedQty : Math.abs(x.reportedQty ?? x.qty)) / daysCovered;
    for (let i = 0; i < daysCovered; i++) {
      const dayTs = fromTs + i * DAY;
      if (dayTs > now) continue;
      const wd = bangkokWeekday(dayTs);
      if (wd === 0 || wd === 6) continue; // this hospital never reconciles on a weekend
      const dayKey = isoDate(dayTs);
      if (dayTs >= peakCutoff) {
        let shareMap = byKeyDayShare.get(key);
        if (!shareMap) { shareMap = new Map(); byKeyDayShare.set(key, shareMap); }
        shareMap.set(dayKey, (shareMap.get(dayKey) || 0) + perDayQty);
      }
      if (dayTs < cutoff) continue;
      let buckets = byKeyWeekday.get(key);
      if (!buckets) { buckets = [0, 1, 2, 3, 4, 5, 6].map(() => new Map()); byKeyWeekday.set(key, buckets); }
      buckets[wd].set(dayKey, (buckets[wd].get(dayKey) || 0) + perDayQty);
    }
    // Peak / p90 population: this file's whole quantity by REFILL INTERVAL (weekend days belong to the Friday before them).
    const totalQty = perDayQty * daysCovered;
    for (const { iso, share } of refillIntervalShares(fromIso, toIso, now)) {
      if (new Date(iso + 'T00:00:00+07:00').getTime() < peakCutoff) continue;
      coveredBDays.add(iso);
      let dayMap = byKeyDay.get(key);
      if (!dayMap) { dayMap = new Map(); byKeyDay.set(key, dayMap); }
      dayMap.set(iso, (dayMap.get(iso) || 0) + totalQty * share);
    }
  }

  // the business days the history is read on: every day a file covered, minus partial imports — same as analyzeWeekdayUsage()
  const drugsPerDay = new Map();
  byKeyDay.forEach((dm) => dm.forEach((q, iso) => { if (q > 0) drugsPerDay.set(iso, (drugsPerDay.get(iso) ?? 0) + 1); }));
  const calendar = usableCalendar(Array.from(coveredBDays).sort(), drugsPerDay);
  let analyzed = 0;
  let patterned = 0;
  let peaksFound = 0;
  const writes = [];
  for (const m of targets) {
    const key = dupNames.has(m.name) ? 'id:' + m.id : 'name:' + m.name;
    let weekday;
    let peak;

    const dayMap = byKeyDay.get(key);
    if (dayMap && dayMap.size > 0) {
      let peakQty = 0, peakDate = '';
      for (const [day, qty] of dayMap) { if (qty > peakQty) { peakQty = qty; peakDate = day; } }
      const roundedPeak = Math.round(peakQty);
      // Real-world report (METFORMIN - PL 500 mg.): see percentile()'s own comment above and
      // Med.peakDayP90Qty's (src/types.ts) — the 90th percentile of this SAME dayMap's values.
      const p90Qty = Math.round(percentile(Array.from(dayMap.values()), 0.9));
      // Mirrors AppContext.tsx's analyzeWeekdayUsage() exactly — see Med.usageCv's own doc
      // comment (src/types.ts) and that function's own comment on winsorizing at p90Qty (bug fix,
      // real-world report follow-up: a single outlier day used to inflate usageCv itself, which
      // then inflated suggestPar()'s effectiveVolatility on top of the same outlier already
      // inflating used30/avgFloor separately). Needs ≥2 real days to mean anything.
      // Measured on the per-calendar-day SHARES (a Friday that carries the whole weekend is structural, not randomness), capped at those shares' own p90.
      const shareVals = Array.from(byKeyDayShare.get(key)?.values() ?? []);
      const shareP90 = shareVals.length ? Math.round(percentile(shareVals, 0.9)) : 0;
      const winsorized = shareVals.map((v) => Math.min(v, shareP90));
      const cvVal = shareVals.length >= 2 ? Math.round(coefficientOfVariation(winsorized) * 1000) / 1000 : undefined;
      if (roundedPeak > 0 && (roundedPeak !== m.peakDayQty || peakDate !== m.peakDayDate || p90Qty !== m.peakDayP90Qty || cvVal !== m.usageCv)) {
        peak = { qty: roundedPeak, date: peakDate, p90: p90Qty, cv: cvVal };
        peaksFound++;
      }
    } else if (m.peakDayQty || m.peakDayP90Qty || m.usageCv != null) {
      // No reconcile_hosxp history at all left within the (longer) peak window — the old
      // peak/variability figures are no longer traceable to any real remaining data; clear them
      // all rather than let stale numbers linger forever with nothing backing them.
      peak = 'clear';
    }

    const buckets = byKeyWeekday.get(key);
    if (buckets) {
      const weekdayAvgs = [];
      for (let wd = 1; wd <= 5; wd++) {
        const days = buckets[wd];
        if (days.size < MIN_OCC_PER_WEEKDAY) { weekdayAvgs.length = 0; break; }
        const sum = Array.from(days.values()).reduce((s, v) => s + v, 0);
        weekdayAvgs.push({ wd, avg: sum / days.size, occ: days.size });
      }
      if (weekdayAvgs.length === 5) { // not enough confirmed history for every weekday otherwise
        analyzed++;
        const overallAvg = weekdayAvgs.reduce((s, w) => s + w.avg, 0) / 5;
        if (overallAvg > 0) {
          const pattern = weekdayAvgs.map((w) => Math.round((w.avg / overallAvg) * 100) / 100);
          const peakDay = weekdayAvgs.reduce((a, b) => (b.avg > a.avg ? b : a));
          const factor = peakDay.avg / overallAvg;
          if (factor >= MEANINGFUL_FACTOR) {
            const minOcc = Math.min(...weekdayAvgs.map((w) => w.occ));
            weekday = { factor: Math.round(factor * 100) / 100, day: peakDay.wd, occ: minOcc, pattern };
            patterned++;
          } else if (m.weekdayPeakFactor || m.weekdayPattern) {
            weekday = 'clear'; // pattern flattened out since the last run
          }
        }
      }
    }

    // demand over N business days in a row (P95) — same as AppContext.tsx analyzeWeekdayUsage()
    const series = calendar.map((iso) => (dayMap && dayMap.get(iso)) || 0);
    const hist = demandP95ByWindow(series);
    const rec = recentDailyMean(series);
    const recW = rec != null ? (rec !== m.recentDailyRate ? rec : undefined) : (m.recentDailyRate != null ? 'clear' : undefined);
    const histW = hist ? (JSON.stringify(hist) !== JSON.stringify(m.demandP95ByWindow ?? null) ? hist : undefined) : (m.demandP95ByWindow ? 'clear' : undefined);
    const p90 = demandDayP90(series);
    const p90W = p90 != null ? (p90 !== m.demandDayP90 ? p90 : undefined) : (m.demandDayP90 != null ? 'clear' : undefined);
    const long = demandP95Long(series);
    const longW = long ? (JSON.stringify(long) !== JSON.stringify(m.demandP95Long ?? null) ? long : undefined) : (m.demandP95Long ? 'clear' : undefined);
    if (weekday || peak || histW || recW !== undefined || p90W !== undefined || longW) writes.push({ id: m.id, weekday, peak, hist: histW, rec: recW, p90: p90W, long: longW });
  }

  for (let i = 0; i < writes.length; i += 400) {
    const b = db.batch();
    writes.slice(i, i + 400).forEach((w) => {
      const fields = {};
      if (w.weekday === 'clear') {
        fields.weekdayPeakFactor = FieldValue.delete(); fields.weekdayPeakDay = FieldValue.delete();
        fields.weekdayPeakOccurrences = FieldValue.delete(); fields.weekdayPattern = FieldValue.delete();
      } else if (w.weekday) {
        fields.weekdayPeakFactor = w.weekday.factor; fields.weekdayPeakDay = w.weekday.day;
        fields.weekdayPeakOccurrences = w.weekday.occ; fields.weekdayPattern = w.weekday.pattern;
      }
      if (w.peak === 'clear') {
        fields.peakDayQty = FieldValue.delete(); fields.peakDayDate = FieldValue.delete(); fields.peakDayP90Qty = FieldValue.delete(); fields.usageCv = FieldValue.delete();
      } else if (w.peak) {
        fields.peakDayQty = w.peak.qty; fields.peakDayDate = w.peak.date; fields.peakDayP90Qty = w.peak.p90;
        if (w.peak.cv !== undefined) fields.usageCv = w.peak.cv;
      }
      if (w.hist === 'clear') fields.demandP95ByWindow = FieldValue.delete();
      else if (w.hist) fields.demandP95ByWindow = w.hist;
      if (w.rec === 'clear') fields.recentDailyRate = FieldValue.delete();
      else if (typeof w.rec === 'number') fields.recentDailyRate = w.rec;
      if (w.p90 === 'clear') fields.demandDayP90 = FieldValue.delete();
      else if (typeof w.p90 === 'number') fields.demandDayP90 = w.p90;
      if (w.long === 'clear') fields.demandP95Long = FieldValue.delete();
      else if (w.long) fields.demandP95Long = w.long;
      b.update(db.collection('meds').doc(w.id), fields);
    });
    await b.commit();
  }

  // ---------------------------------------------------------------------------------------------
  // Part 3: real-world ground-truth feedback — recentStockoutDays30 (Med) + effectiveLeadTimeDays
  // (meta/settings). See both fields' own doc comments (src/types.ts) for the full "why": every
  // signal above is still a FORECAST; this is the opposite — what actually happened. Deliberately
  // NOT ported into the client's analyzeWeekdayUsage() — `dailyMetrics` itself only ever updates
  // once a day (collect-daily-metrics.mjs), so recomputing this more often than once a day (this
  // script's own schedule) would just re-read the same rows for no new information. One bounded
  // 30-day query — same window ReportScreen's stability tab already fetches for its own
  // recurringStockouts()/leadTimeTrend() insight cards (src/store/selectors.ts) — feeds both
  // outputs.
  // ---------------------------------------------------------------------------------------------
  const STOCKOUT_WINDOW_DAYS = 30;
  const STOCKOUT_FEEDBACK_MIN_DAYS = 3; // mirrors suggestPar()'s own threshold (selectors.ts)
  const dailyMetricsSnap = await db.collection('dailyMetrics')
    .where('date', '>=', isoDate(now - STOCKOUT_WINDOW_DAYS * DAY))
    .get();
  const stockoutDays = {};
  let leadTimeHoursTotal = 0;
  let leadTimeApprovedTotal = 0;
  dailyMetricsSnap.docs.forEach((d) => {
    const row = d.data();
    for (const medId of row.stockoutMedIds || []) (stockoutDays[medId] ??= new Set()).add(row.date);
    const approved = row.receiveApprovedCount || 0;
    if (approved > 0 && typeof row.receiveLeadTimeAvgHours === 'number') {
      leadTimeHoursTotal += row.receiveLeadTimeAvgHours * approved;
      leadTimeApprovedTotal += approved;
    }
  });

  let stockoutWrites = 0;
  for (let i = 0; i < targets.length; i += 400) {
    const b = db.batch();
    let any = false;
    targets.slice(i, i + 400).forEach((m) => {
      const dayCount = stockoutDays[m.id] ? realStockoutDays(stockoutDays[m.id], calendar, byKeyDay.get(dupNames.has(m.name) ? 'id:' + m.id : 'name:' + m.name)) : 0;
      const nextVal = dayCount >= STOCKOUT_FEEDBACK_MIN_DAYS ? dayCount : undefined;
      if (nextVal === m.recentStockoutDays30) return; // unchanged — skip the write
      b.update(db.collection('meds').doc(m.id), { recentStockoutDays30: nextVal === undefined ? FieldValue.delete() : nextVal });
      any = true;
      stockoutWrites++;
    });
    if (any) await b.commit();
  }

  // ceil (not round) — a real lead time of e.g. 4.2 days must never round DOWN to a subCoverDays
  // floor that's shorter than what was actually observed.
  const effectiveLeadTimeDays = leadTimeApprovedTotal > 0 ? Math.ceil(leadTimeHoursTotal / leadTimeApprovedTotal / 24) : null;

  // Same shared meta/settings doc expiryWarnDays/parFloorCoverDays/parSubCoverDays already live
  // in (see AppContext.tsx) — SettingsScreen reads this to warn when the numbers behind every par
  // suggestion are stale. Now covers BOTH halves of this script (used30/usedPrev30 AND the
  // weekday/peak analysis run right after it in the same job), so the one existing staleness
  // indicator in SettingsScreen stays accurate for both without needing a second field.
  await db.collection('meta').doc('settings').set(
    { usageStatsRecomputedAt: now, ...(effectiveLeadTimeDays !== null ? { effectiveLeadTimeDays } : { effectiveLeadTimeDays: FieldValue.delete() }) },
    { merge: true },
  );

  // txSnap.size now counts every tx TYPE in the query's date window (see its own fetch comment
  // above) — no longer a meaningful "how much reconcile_hosxp history did this use" number on
  // its own, so count just the reconcile_hosxp rows for this log line instead.
  const reconcileRowCount = txSnap.docs.reduce((n, d) => n + (d.data().type === 'reconcile_hosxp' ? 1 : 0), 0);
  console.log(`✓ Recomputed used30/usedPrev30 for ${written} active med(s) from ${reconcileRowCount} reconcile_hosxp tx row(s).`);
  console.log(`✓ Weekday-pattern/peak-day analysis: ${analyzed} med(s) had enough history to analyze, ${patterned} with a meaningful weekday pattern, ${peaksFound} with a new single-day peak.`);
  console.log(`✓ Ground-truth feedback: ${stockoutWrites} med(s) had a recentStockoutDays30 change from ${dailyMetricsSnap.size} dailyMetrics row(s); effectiveLeadTimeDays = ${effectiveLeadTimeDays ?? '(no sample)'}.`);

  // Last, and on its own: whatever goes wrong here, the usage figures above are already saved. The job still ends red so it gets noticed.
  // The model first — the weekly update sizes Min/Max from it.
  try {
    const drugs = targets.map((m) => ({ med: m, key: dupNames.has(m.name) ? 'id:' + m.id : 'name:' + m.name }));
    console.log(await runParModel(db, drugs, byKeyDay, effectiveLeadTimeDays, now, FieldValue.delete()));
  } catch (err) { console.error('Min/Max model FAILED (usage figures are saved, last night\'s model stays):', err); process.exitCode = 1; }
  try { console.log(await runAutoPar(db, calendar, effectiveLeadTimeDays, now)); }
  catch (err) { console.error('Automatic Min/Max FAILED (usage figures are saved):', err); process.exitCode = 1; }
}

main().catch((err) => {
  console.error('Usage stats recompute FAILED:', err);
  process.exit(1);
});

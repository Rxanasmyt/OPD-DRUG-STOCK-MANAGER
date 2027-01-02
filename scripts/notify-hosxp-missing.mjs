#!/usr/bin/env node
// Afternoon reminder (Mon–Fri) when nobody has done "นำเข้า HOSxP" (ตัดยอด) today. A skipped day lets every shelf number in the
// app drift from the real shelf silently — and every alert (Min / par / emergency) is computed from those numbers.
// Rule = same as the app's Home screen: done means no working day up to yesterday is left without a file. A `reconcile_hosxp` transaction dated today is the quick
// first look; when there is none, the last covered day decides (Friday's file attached on Saturday leaves nothing to do on Monday).
// Reads only today's transactions (single-field `ts` range — no composite index needed; `type` is filtered here).
// Fixed-date national holidays (and their substitution days) are known; list lunar and special ones in the repo variable HOLIDAYS (comma-separated
// YYYY-MM-DD).
//   FIREBASE_SERVICE_ACCOUNT_KEY=... MOPH_NOTIFY_CLIENT_KEY=... MOPH_NOTIFY_SECRET_KEY=... node scripts/notify-hosxp-missing.mjs [--dry-run]
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { alertFlex, sendIfConfigured, waitUntilBangkokTime, stampRun, inOfficeHours, alreadySentToday, isWorkingDay, extraHolidays, skippedForDayOff } from './moph-notify.mjs';

const BKK = 7 * 3600000;
const bkkDay = (ms) => new Date(ms + BKK).toISOString().slice(0, 10);
/** Start of the Bangkok calendar day containing `ms`, as epoch ms. */
export const bkkDayStart = (ms) => Date.parse(bkkDay(ms) + 'T00:00:00+07:00');

/** Pure decision: should we remind? `txs` = today's transactions. */
export function needsReminder({ txs, now = Date.now(), holidays = [], missing = null, coveredKnown = false }) {
  const today = bkkDay(now);
  const dow = new Date(now + BKK).getUTCDay(); // 0 = Sunday … 6 = Saturday (Bangkok)
  if (dow === 0 || dow === 6) return { remind: false, reason: 'weekend' };
  if (!isWorkingDay(today) || holidays.includes(today)) return { remind: false, reason: 'holiday' };
  // Defence in depth (real case: a reminder arrived at 00:51): LINE only inside office hours, Mon–Fri 08:30–16:30.
  if (!inOfficeHours(now)) return { remind: false, reason: 'off-hours' };
  // A malformed tx without a numeric ts must not crash the check (new Date(NaN).toISOString() throws).
  // An undone import ("ย้อนการตัดยอด HOSxP" = reversal row: positive qty + NEGATIVE reportedQty, same drug + covered range) is no longer a reconcile.
  const key = (t) => (t.medId ?? t.name) + '|' + (t.coveredFrom ?? '') + '|' + (t.coveredTo ?? '');
  const net = new Map(); const reversed = new Set();
  for (const t of txs) if (t.type === 'reconcile_hosxp') { net.set(key(t), (net.get(key(t)) ?? 0) + (t.reportedQty ?? -t.qty)); if ((t.reportedQty ?? 0) < 0) reversed.add(key(t)); }
  const done = txs.some((t) => t.type === 'reconcile_hosxp' && Number.isFinite(t.ts) && bkkDay(t.ts) === today && !((t.reportedQty ?? 0) < 0)
    && !(reversed.has(key(t)) && (net.get(key(t)) ?? 0) <= 0));
  if (!done && coveredKnown && missing?.n === 0) return { remind: false, reason: 'nothing-owed' };
  if (!done) return { remind: true, reason: 'not-reconciled' };
  // An import today is not enough: it must also reach YESTERDAY. A file attached under a wrong/older covered date (real case: a header printed as
  // พ.ศ. 2555 → 2012, or a catch-up of an old day) leaves working days uncovered even though "something was imported today" — say so.
  if (missing && missing.n > 0) return { remind: true, reason: 'covered-short' };
  return { remind: false, reason: 'already-reconciled' };
}

/** The app's first release day — no reconcile can honestly cover an earlier day (same constant as APP_LIVE_FROM_ISO in src/store/selectors.ts). */
export const APP_LIVE_FROM_ISO = '2026-08-25';

const TH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thShort = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${TH_SHORT[m - 1]}`; };
// The app's "ย้อนการตัดยอด HOSxP" reversal rows carry reason 'ย้อนการตัดยอด HOSxP' (src/store/AppContext.tsx checks startsWith('ย้อนการตัดยอด')). This used to compare
// against the RETURNS reversal prefix ('↩ ยกเลิกรายการคืน · '), which a HOSxP reversal never has — so a cancelled range was trusted as the last covered date.
const HOSXP_REVERSAL_PREFIX = 'ย้อนการตัดยอด';

/** Working days (Mon–Fri, minus national and listed holidays) between the day after the last covered date and YESTERDAY — the same rule as the app's
 * reconcileReminder() (src/store/selectors.ts). `lastCoveredTo` = newest `coveredTo` of any reconcile row (YYYY-MM-DD). */
export function missingWorkdays(lastCoveredTo, now = Date.now(), holidays = []) {
  const none = { n: 0, first: null, last: null };
  if (!lastCoveredTo) return none;
  const yesterday = bkkDay(now - 86400000);
  if (lastCoveredTo >= yesterday) return none;
  let n = 0, first = null, last = null;
  for (let d = Date.parse(lastCoveredTo + 'T00:00:00Z') + 86400000; d <= Date.parse(yesterday + 'T00:00:00Z'); d += 86400000) {
    const iso = new Date(d).toISOString().slice(0, 10);
    if (!isWorkingDay(iso) || holidays.includes(iso)) continue;
    n++; first = first ?? iso; last = iso;
  }
  return { n, first, last };
}

/** round 1 = the 15:00 reminder; round 2 = the 16:30 follow-up. `missing` = missingWorkdays(); n >= 2 is escalated (red, with the dates). */
export function reminderMessage(now = Date.now(), { round = 1, missing = { n: 0, first: null, last: null }, reconciledToday = false, lastCoveredTo = null } = {}) {
  const time = new Date(now + BKK).toISOString().slice(11, 16);
  if (reconciledToday) {
    // imported today, but the covered range stops short of yesterday
    return alertFlex({
      icon: '⚠️', tone: 'orange', title: `ตัดยอด HOSxP แล้ว แต่ยังไม่ครอบคลุมถึงเมื่อวาน (ค้าง ${missing.n} วันทำการ)`,
      lines: [
        `มีการนำเข้าไฟล์วันนี้แล้ว แต่ช่วงวันที่ที่บันทึกล่าสุดคือ ${lastCoveredTo ? thShort(lastCoveredTo) : 'ไม่ทราบ'}`,
        `ยังไม่ครอบคลุม ${thShort(missing.first)}${missing.last && missing.last !== missing.first ? ' – ' + thShort(missing.last) : ''} — อาจเลือกวันที่ผิดตอนนำเข้า หรือยังไม่ได้แนบไฟล์ของวันนั้น`,
        'เมนู “นำเข้า HOSxP” → ดูแถบสถานะด้านบน → แนบไฟล์ที่ขาด หรือย้อนการตัดยอดที่ใส่วันผิด',
      ],
      buttonLabel: 'ไปที่นำเข้า HOSxP',
      footnote: 'ถ้าวันที่ขาดเป็นวันหยุดราชการ ให้เพิ่มวันที่ในตัวแปร HOLIDAYS ของ GitHub repo เพื่อไม่ให้เตือนซ้ำ',
    });
  }
  const long = missing.n >= 2;
  const title = round === 2 ? `เตือนครั้งที่ 2 · ยังไม่ได้ตัดยอด HOSxP${long ? ' ' + missing.n + ' วันทำการ' : ''}`
    : long ? `ยังไม่ได้ตัดยอด HOSxP ${missing.n} วันทำการ` : 'วันนี้ยังไม่ได้ตัดยอด HOSxP';
  return alertFlex({
    icon: round === 2 || long ? '🚨' : '🧾', tone: round === 2 || long ? 'red' : 'orange', title,
    lines: [
      round === 2 ? `ถึงเวลา ${time} น. — เตือนครั้งแรกเมื่อ 15:00 ยังไม่มีการนำเข้าไฟล์ HOSxP` : `ถึงเวลา ${time} น. ยังไม่มีการนำเข้าไฟล์ HOSxP ของวันนี้`,
      ...(long ? [`ค้างตัดยอด ${missing.n} วันทำการ (${thShort(missing.first)} – ${thShort(missing.last)})`] : []),
      'ถ้าข้ามไป ยอดหน้างานในแอปจะคลาดจากของจริง และการแจ้งเตือนยาต่ำ/ยาจะหมดจะคำนวณจากเลขที่ไม่ตรง',
      'เมนู “นำเข้า HOSxP” → แนบไฟล์ → ตรวจ → ตัดยอด',
    ],
    buttonLabel: 'ไปที่นำเข้า HOSxP',
    footnote: 'ถ้าวันนี้เป็นวันหยุดราชการ ให้เพิ่มวันที่ในตัวแปร HOLIDAYS ของ GitHub repo เพื่อไม่ให้เตือน',
  });
}

export async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) { console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set.'); process.exit(1); }
  const round = process.env.REMINDER_ROUND === '2' ? 2 : 1;
  initializeApp({ credential: cert(JSON.parse(keyJson)) });
  const db = getFirestore();
  if (await skippedForDayOff(db, 'hosxp', { dryRun })) return;
  const w = await waitUntilBangkokTime(process.env.TARGET_TIME_BKK, { lateUntil: '16:30' }); // start early, send on the exact Bangkok minute
  if (w.skip) { console.log('::warning::Skipped — the scheduled run was not on time, nothing was sent.'); return; }
  if (process.env.TARGET_TIME_BKK && !dryRun && await alreadySentToday(db, 'hosxp', { round })) { console.log('This round was already sent today (another trigger ran first) — nothing to do.'); return; }
  try {
    const now = Date.now();
    const snap = await db.collection('txs').where('ts', '>=', bkkDayStart(now)).get();
    const txs = snap.docs.map((d) => d.data());
    const holidays = extraHolidays();
    const base = needsReminder({ txs, now, holidays });
    // How many working days are outstanding? ONE read (single-field index on coveredTo). A newest row that is a reversal is "uncertain" → say nothing about the count.
    // Only checked when it can change the answer: nothing imported today (maybe nothing is owed) or an import that might not reach yesterday.
    let missing = { n: 0, first: null, last: null };
    let lastCoveredTo = null;
    if (base.remind || base.reason === 'already-reconciled') {
      try {
        const latest = await db.collection('txs').orderBy('coveredTo', 'desc').limit(25).get();
        // A deduction and its reversal share the same coveredTo, so which sorts first is arbitrary: look at every row with the newest coveredTo and treat the answer
        // as uncertain if ANY of them is a reversal.
        const rows = latest.docs.map((x) => x.data()).filter((x) => typeof x.coveredTo === 'string' && x.coveredTo >= APP_LIVE_FROM_ISO);
        const row = rows[0];
        const reversed = !!row && rows.some((x) => x.coveredTo === row.coveredTo && String(x.reason || '').startsWith(HOSXP_REVERSAL_PREFIX));
        if (row && !reversed) {
          // days an admin marked in the app's calendar as deducted already (a file saved under another date) are not missing, as on the app's own screens
          const acks = (await db.doc('meta/settings').get().catch(() => null))?.data()?.reconcileAcks;
          const acked = Array.isArray(acks) ? acks.map((a) => a?.iso).filter((x) => typeof x === 'string') : [];
          lastCoveredTo = row.coveredTo; missing = missingWorkdays(row.coveredTo, now, [...holidays, ...acked]);
        }
      } catch (e) { console.error('could not read the last covered date:', e.message || e); }
    }
    const verdict = base.remind || base.reason === 'already-reconciled' ? needsReminder({ txs, now, holidays, missing, coveredKnown: lastCoveredTo !== null }) : base;
    console.log(`Today's txs: ${txs.length} · verdict: ${verdict.reason} · round ${round}`);
    if (!verdict.remind) { if (!dryRun) await stampRun(db, 'hosxp', 'nothing', { why: verdict.reason }); return; }
    // Both rounds can start late and land close together: never send round 2 right after round 1 was sent (< 45 min).
    if (round === 2 && !dryRun) {
      try {
        const st = (await db.doc('meta/notifyStatus').get()).data()?.hosxp;
        if (st?.result === 'sent' && Number.isFinite(st.ranAt) && now - st.ranAt < 45 * 60000) { console.log('Round 1 was sent less than 45 min ago — not sending round 2.'); return; }
      } catch (e) { console.error('could not read notifyStatus:', e.message || e); }
    }
    console.log(`Outstanding working days: ${missing.n}`);
    if (dryRun) { console.log('(--dry-run — would send reminder)'); return; }
    await sendIfConfigured([reminderMessage(now, { round, missing, reconciledToday: verdict.reason === 'covered-short', lastCoveredTo })], process.env, { required: true });
    await stampRun(db, 'hosxp', 'sent', { round, missingDays: missing.n });
  } catch (e) {
    if (!dryRun) await stampRun(db, 'hosxp', 'failed', { error: String(e.message || e).slice(0, 200) });
    throw e;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error('HOSxP reminder failed:', err); process.exit(1); });
}

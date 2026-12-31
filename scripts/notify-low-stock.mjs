#!/usr/bin/env node
// Real-world request: "แจ้งเตือนผ่าน LINE เมื่อยาต่ำกว่า par" — this app is a static site with
// no backend (see src/utils/notify.ts's own doc comment on why: no paid Cloud Functions plan
// just to run a schedule), so nothing in the browser can push a real notification once the tab
// is closed. Same free-tier answer as scripts/backup-firestore.mjs: GitHub Actions IS the
// server. This script reads today's real stock numbers via the Firebase Admin SDK (read-only)
// and broadcasts a LINE message via the Messaging API's Broadcast endpoint — sent to every
// account that has added the hospital's LINE Official Account as a friend, so there is no
// per-user/group ID to manage: everyone who wants the alert just adds the OA once.
//
// Skips sending entirely (not even an empty "all clear" ping) when nothing is actually low —
// a notification only earns its interruption when there's real work attached to it.
//
// Auth: FIREBASE_SERVICE_ACCOUNT_KEY (same secret backup-firestore.mjs uses) +
// LINE_CHANNEL_ACCESS_TOKEN (from the LINE Developers Console — see this repo's
// .github/workflows/low-stock-notify.yml for the one-time setup steps).
//
// To run locally:
//   FIREBASE_SERVICE_ACCOUNT_KEY="$(cat serviceAccountKey.json)" \
//   LINE_CHANNEL_ACCESS_TOKEN="..." node scripts/notify-low-stock.mjs
//   Add --dry-run to print the message instead of actually sending it.

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { logPrivate } from './public-log.mjs';
import { todayMinOr, withTodayMin } from './today-shelf-min.mjs';
import { alertFlex, mophNotify, waitUntilBangkokTime, stampRun, alreadySentToday, skippedForDayOff, isWorkingDay } from './moph-notify.mjs';

const APP_URL = 'https://rxanasmyt.github.io/OPD-DRUG-STOCK-MANAGER/';
const MAX_ROWS_PER_SECTION = 15; // keeps the broadcast readable — the app itself has the full list

// Kept in sync BY HAND with src/store/selectors.ts (floorMinOf/isUrgentLow/usesSubstock) — this
// script runs outside the TS/Vite build, so it can't import those directly. If those formulas
// change, update this block too.
//
// Bug fix (audit finding — false LINE alert): this used to trust ANY stored `m.floorMin`, even
// one greater than the med's own `parFloor` (Max) — a real, reachable data state (legacy data,
// a manual Firestore edit, or an old pre-guard write; see AppContext.tsx's applyOnePar/
// applyAllSuggested, which both explicitly re-derive floorMin whenever applying a par suggestion
// would otherwise leave it above the new Max, precisely because this state is known to happen).
// selectors.ts's real floorMinOf() guards against it (`m.floorMin <= m.parFloor`), falling back
// to the 50%-of-Max default — this copy didn't, so a med sitting in that stale state would get a
// too-high Min here while the app itself (and its "ต่ำกว่า Min" screens) already uses the
// correct, lower one, producing a false "ต่ำกว่า Min" broadcast to every LINE OA follower for a
// med the app itself does not consider low.
// Same as selectors.ts WH_LEAD_DAYS / isAwaitingDelivery(): a drug on the last printed requisition (qty > 0) less than 7 + 2 days ago is awaited, not an emergency.
function isAwaitingDelivery(requestedAt, now, leadDays = 7) {
  return typeof requestedAt === 'number' && now - requestedAt >= 0 && now - requestedAt < (leadDays + 2) * 86400000;
}
// Same as selectors.ts whLeadDaysOf(whLeadStatsOf(samples)): the measured p90 delivery lead time once there are >= 3 samples, else the told 7 days.
/** When the warehouse's time started for a requisition: the day it was handed over, else the moment it was printed (whSince in src/store/selectors.ts). */
function requisitionSince(r) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(r.sentOn || '')) return Date.parse(r.sentOn + 'T07:00:00+07:00');
  return typeof r.printedAt === 'number' ? r.printedAt : null;
}
function whLeadDaysFromSamples(samples) {
  const xs = samples.filter((x) => Number.isFinite(x) && x > 0 && x <= 60).sort((a, b) => a - b);
  if (xs.length < 3) return 7;
  return Math.max(1, Math.ceil(xs[Math.max(0, Math.ceil(0.9 * xs.length) - 1)]));
}
// Same as selectors.ts subMinOf(): the substock "Min" (Med.subMin, else 10 days of busy use, else 40% of parSub, never 0 for a par >= 1) — below it an EMERGENCY requisition
// should be prepared. Marked 🚨 inside the "ต่ำกว่า par" section of the LINE report.
const BDAYS_IN_30 = 30 * (5 / 7) * (1 - 18 / (365 * (5 / 7))); // working days in 30 days (selectors.ts WEEKDAYS_PER_30_DAYS)
// Same as selectors.ts parSuggestionDailyRate(): the nightly model's rate, or the higher of the month and the last 10 working days while there is none.
function workingDailyUse(m) {
  const f = m.parForecast;
  if (m.used30 > 0 && f && Array.isArray(f.max) && f.max.length > 0 && [f.min, f.rate, f.sd, f.z, f.cycle?.w, f.cycle?.need, ...f.max].every((v) => typeof v === 'number' && Number.isFinite(v))) return f.rate;
  const cur = m.used30 || 0, prev = m.usedPrev30 || 0;
  return Math.max((prev > 0 ? Math.max(cur * 0.7 + prev * 0.3, (cur + prev) / 2) : cur) / BDAYS_IN_30, cur > 0 && Number.isFinite(m.recentDailyRate) ? m.recentDailyRate : 0);
}
function subMinOf(m) {
  if (typeof m.subMin === 'number' && m.subMin <= m.parSub) return m.subMin;
  const busy = m.demandP95ByWindow?.[6];
  if (usesSubstock(m) && m.parSub > 0 && m.used30 > 0 && busy != null) {
    const step = (v) => { const st = v >= 500 ? 100 : v >= 100 ? 10 : 1; return Math.max(st, Math.ceil(v / st) * st); };
    const rate = Math.min(workingDailyUse(m), m.peakDayP90Qty ?? Infinity);
    const use = Math.min(step(Math.max(busy, rate * (BDAYS_IN_30 / 30) * 10)), Math.floor(m.parSub * 0.6));
    return Math.max(1, Math.min(m.parSub - 1, Math.max(use, (m.parFloor || 0) > 0 ? floorMinOf(m) : 0)));
  }
  const raw = (m.parSub || 0) * 0.4;
  if (raw <= 0) return 0;
  const step = raw >= 500 ? 100 : raw >= 100 ? 10 : raw >= 10 ? 5 : 1;
  const half = Math.min(Math.round(raw / step) * step, m.parSub - 1);
  // never below the shelf's own Min (same as selectors.ts subMinOf)
  const shelfMin = usesSubstock(m) && (m.parFloor || 0) > 0 ? floorMinOf(m) : 0;
  const v = Math.min(m.parSub - 1, Math.max(half, shelfMin));
  return m.parSub >= 1 ? Math.max(1, v) : v;
}
function floorMinOf(m) {
  // Same as selectors.ts: a stored Min <= 0 means "never set"; the fallback is floored at 1 for Max >= 1
  // so an empty shelf is always "low".
  if (typeof m.floorMin === 'number' && m.floorMin <= m.parFloor) return m.floorMin;
  const raw = (m.parFloor || 0) * 0.5;
  if (raw <= 0) return 0;
  const step = raw >= 500 ? 100 : raw >= 100 ? 10 : raw >= 10 ? 5 : 1;
  // Clamp to at most one below parFloor, same as selectors.ts (a tiny parFloor rounds back up).
  const half = Math.min(Math.round(raw / step) * step, m.parFloor - 1);
  return m.parFloor >= 1 ? Math.max(1, half) : half;
}
function usesSubstock(m) { return !m.noSubstock; }
/** Shelf code(s) shown next to a drug — copy of selectors.ts binDisplayAll(): "A1", or "A1/B2" for a shared med with a distinct IPD-side bin. */
export function binOf(m) {
  const b = typeof m.bin === 'string' ? m.bin.trim() : '';
  return m.shared && m.binIpd && m.binIpd !== m.bin ? `${b}/${m.binIpd}` : b;
}
// Mirrors selectors.ts's isOnStockHold(): a med flagged "ยาขาดชั่วคราว" is never worth a LINE
// alert — nothing refilling/requisitioning can fix a broken supply chain, and the app itself
// excludes it from every low-stock list.
function isOnStockHold(m) { return typeof m.outOfStockSince === 'number'; }

async function lineBroadcast(token, text) {
  const res = await fetch('https://api.line.me/v2/bot/message/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ messages: [{ type: 'text', text }] }),
    signal: AbortSignal.timeout(30000), // same reason as moph-notify.mjs: fail fast instead of hanging until the job timeout
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`LINE broadcast failed: ${res.status} ${res.statusText} — ${body}`);
  }
}

// Second channel (same one the EB Notify app uses): MOPH Notify → LINE group with the "หมอพร้อม" bot — see moph-notify.mjs.
export { mophNotify };

/** Goods on loan that must go back within two days, or are late: one line per hospital, the earliest day first. Same rule as the plan on the app's home screen. */
export function loansDue(advances, now = Date.now()) {
  const by = new Map(), today = Date.parse(bkkDay(now));
  for (const a of advances) {
    if (!a.open || !a.lender || !(a.qty > (a.settled || 0)) || !/^\d{4}-\d{2}-\d{2}$/.test(a.due || '')) continue;
    const d = Math.round((Date.parse(a.due) - today) / 86400000); if (d > 2) continue;
    const g = by.get(a.lender) ?? { lender: a.lender, d, meds: new Set() }; g.d = Math.min(g.d, d); g.meds.add(a.medId); by.set(a.lender, g);
  }
  return [...by.values()].sort((a, b) => a.d - b.d).map((g) => ({ late: g.d < 0, text: `${g.lender} — ${g.meds.size} รายการ · ${g.d < 0 ? 'เลยกำหนด ' + -g.d + ' วัน' : g.d === 0 ? 'ครบกำหนดวันนี้' : 'อีก ' + g.d + ' วัน'}` }));
}

const DAY_MS = 86400000;
/** Whole CALENDAR days from today to `exp` in Thailand — identical to the app's daysUntil() (src/utils/format.ts): a lot labelled to expire on
 * a date is good through the end of that date, and the count ticks over at Bangkok midnight, not 24 h after the moment the script runs. */
export function daysUntilBkk(exp, now = Date.now()) {
  const start = (ms) => Math.floor((ms + BKK) / DAY_MS) * DAY_MS - BKK;
  return Math.round((start(exp) - start(now)) / DAY_MS);
}
const BKK = 7 * 3600000;
const bkkDay = (ms) => new Date(ms + BKK).toISOString().slice(0, 10);
const nf = (n) => Number(n || 0).toLocaleString('en-US');

// Same rule as selectors.ts's needsZeroFloorCheck(): an active, non-hold med whose shelf shows 0 although it normally has stock
// (parFloor / recent usage), unless somebody already counted it today (Bangkok date).
function needsZeroFloorCheck(m, now) {
  if (!m.active || isOnStockHold(m) || m.floor !== 0) return false;
  if (!((m.parFloor || 0) > 0 || (m.used30 || 0) > 0)) return false;
  const last = m.lastCountTs;
  if (typeof last === 'number' && isFinite(last) && bkkDay(last) === bkkDay(now)) return false;
  return true;
}

// Same as selectors.ts countTodoIds(): shelves whose number in the app should not be trusted, each once and in the app's own order — proved too low by HOSxP
// on two or more days since the last count (first those that only a count can put right: no substock, or none left in the app; then the most days), then shelves at 0
// nobody confirmed within a week. The app also adds today's file; at 08:30 there is none.
function countTodoIds(meds, subOf, now) {
  const only = (m) => Number(!usesSubstock(m) || subOf(m.id) <= 0);
  const daysShort = (m) => ((m.shortDays14 || 0) > 0 && (m.shortLastTs || 0) > (m.lastCountTs || 0) ? m.shortDays14 : 0);
  const first = meds.filter((m) => m.active && daysShort(m) >= 2).sort((a, b) => only(b) - only(a) || b.shortDays14 - a.shortDays14 || (b.shortQty14 || 0) - (a.shortQty14 || 0));
  const seen = new Set(first.map((m) => m.id));
  const zero = meds.filter((m) => !seen.has(m.id) && needsZeroFloorCheck(m, now) && !(typeof m.lastCountTs === 'number' && now - m.lastCountTs < 7 * 86400000))
    .sort((a, b) => (b.used30 || 0) - (a.used30 || 0) || String(a.name).localeCompare(String(b.name), 'th'));
  return [...first, ...zero].map((m) => m.id);
}
// Same as selectors.ts refillSplit(): below Min split by what can be done about it right now.
function refillSplit(meds, doubtful, subOf) {
  const out = { ready: [], countFirst: [], noStock: [] };
  for (const m of meds) {
    if (!m.active || !(usesSubstock(m) || subOf(m.id) > 0) || isOnStockHold(m) || !((m.floor || 0) < todayMinOr(m, floorMinOf(m)))) continue;
    (doubtful.has(m.id) ? out.countFirst : subOf(m.id) <= 0 ? out.noStock : out.ready).push(m);
  }
  return out;
}
/** Why this shelf should be counted, in the words the app uses. */
function countWhy(m) {
  const short = (m.shortDays14 || 0) >= 2 && (m.shortLastTs || 0) > (m.lastCountTs || 0);
  return short ? `HOSxP จ่ายเกินยอดในแอป ${m.shortDays14} วัน` : 'ยอด 0 ยังไม่มีใครนับยืนยัน';
}
const COUNT_GOAL = 10; // selectors.ts COUNT_GOAL

/** Pure: everything the notification says, computed from already-read data. Exported for tests. */
// Emergency requisition: the warehouse is requisitioned about every 2 weeks and stock arrives ~1 week after the request, so a drug
// whose TOTAL on-hand (shelf + substock) will run out before the next regular delivery cannot wait for the normal round.
// `horizonDays` = days until the next regular delivery lands — by default worked out from the requisition schedule (1st working day of week 1/3 +
// the measured warehouse lead time, see daysToNextRegularDelivery); REQ_HORIZON_DAYS or NEXT_DELIVERY_DATE still override it. A drug is flagged when
// its stock on hand lasts less than that (EMERGENCY_SAFETY 1.0) — or less than the days until ITS own already-ordered delivery.
// Daily use is the app's own rate (workingDailyUse) spread over calendar days — it used to be the month's average here, so a drug whose use had just picked up
// was an emergency on screen and missing from the message.

// Same rule as src/utils/requisitionRounds.ts (keep in sync): regular requisitions go out on the first working day of week 1 and week 3 of every
// month (Monday-based weeks that have a working day inside the month). Returns the calendar days from `now` until the next regular delivery lands
// (that requisition day + the warehouse lead time) — the default emergency horizon when NEXT_DELIVERY_DATE / REQ_HORIZON_DAYS are not set.
export function requisitionDueIsos(y, m) {
  const last = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const iso = (d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const firsts = []; let lastWeekStart = -999;
  for (let d = 1; d <= last; d++) {
    const w = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
    if (w === 0 || w === 6 || !isWorkingDay(iso(d))) continue;
    const ws = d - ((w + 6) % 7);
    if (ws !== lastWeekStart) { firsts.push(d); lastWeekStart = ws; }
  }
  return [iso(firsts[0]), iso(firsts[2])];
}
export function daysToNextRegularDelivery(now, leadDays = 7) {
  const DAYMS = 86400000;
  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  const [y, m] = today.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const dues = [...requisitionDueIsos(y, m), ...requisitionDueIsos(ny, nm)];
  const orderIso = dues.find((d) => d >= today);
  const arrival = Date.parse(orderIso + 'T00:00:00+07:00') + leadDays * DAYMS;
  return Math.max(1, Math.ceil((arrival - now) / DAYMS));
}
// Days until the regular delivery AFTER the next one — the emergency request asks for enough to reach it (selectors.ts assessEmergency emergencyQty).
export function daysToFollowingDelivery(now, leadDays = 7) {
  const DAYMS = 86400000;
  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  const [y, m] = today.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const ny2 = nm === 12 ? ny + 1 : ny, nm2 = nm === 12 ? 1 : nm + 1;
  const dues = [...requisitionDueIsos(y, m), ...requisitionDueIsos(ny, nm), ...requisitionDueIsos(ny2, nm2)];
  const k = dues.findIndex((d) => d >= today);
  const arrival = Date.parse(dues[k + 1] + 'T00:00:00+07:00') + leadDays * DAYMS;
  return Math.max(1, Math.ceil((arrival - now) / DAYMS));
}
// Same as selectors.ts EMERGENCY_SAFETY / assessEmergency(): emergency = stock on hand will not last the days until the next delivery lands.
export const EMERGENCY_SAFETY = 1.0;

/** Urgency ladder for the emergency list, by whole days of cover left. */
export function urgencyLevel(coverDays) {
  if (coverDays <= 1) return { n: 1, label: 'วิกฤต', sub: 'หมดวันนี้–พรุ่งนี้', ink: '#B71C1C', bg: '#FFCDD2', dot: '🔴' };
  if (coverDays <= 3) return { n: 2, label: 'เร่งด่วนมาก', sub: 'หมดใน 2–3 วัน', ink: '#D84315', bg: '#FFE0B2', dot: '🟠' };
  return { n: 3, label: 'เร่งด่วน', sub: 'หมดก่อนของรอบปกติมา', ink: '#9A5B00', bg: '#FFF8C4', dot: '🟡' };
}

// Which drug categories the LINE stock alert covers. Chosen by an admin in the app (หน้าตั้งค่า → meta/settings.lineNotifyCategories); ids are the
// same as Med.reqCategory (src/data/reqCategories.ts) plus 'none' for drugs whose category is not set yet. null / empty / unknown = every category.
export const NOTIFY_CATEGORY_LABELS = { tab: 'ยาเม็ด', liquid: 'ยาน้ำ', injection: 'ยาฉีด', external: 'ยาใช้ภายนอก', none: 'ยังไม่ระบุหมวด' };
export function normalizeNotifyCategories(raw) {
  if (!Array.isArray(raw)) return null;
  const ids = [...new Set(raw.filter((x) => typeof x === 'string' && Object.prototype.hasOwnProperty.call(NOTIFY_CATEGORY_LABELS, x)))];
  return ids.length && ids.length < Object.keys(NOTIFY_CATEGORY_LABELS).length ? ids : null; // all five selected = no filter
}
export function filterMedsByCategories(meds, raw) {
  const ids = normalizeNotifyCategories(raw);
  if (!ids) return { meds, scope: '' };
  const set = new Set(ids);
  return { meds: meds.filter((m) => set.has(Object.prototype.hasOwnProperty.call(NOTIFY_CATEGORY_LABELS, m.reqCategory) ? m.reqCategory : 'none')), scope: ids.map((i) => NOTIFY_CATEGORY_LABELS[i]).join(' · ') };
}

export function buildReport({ meds, lots, floorLots = [], expiryWarnDays = 30, now = Date.now(), horizonDays = 7, usageStatsRecomputedAt = null, scope = '', requestedAt = {}, leadDays = 7 }) {
  const active = meds.filter((m) => m.active);
  const byId = new Map(active.map((m) => [m.id, m]));
  const subByMed = new Map();
  const expiring = [];
  // A drug without substock is received straight onto the shelf and keeps its lots there: those expire as well (same rule as the home screen).
  const ownShelf = floorLots.filter((l) => { const m = byId.get(l.medId); return m && !usesSubstock(m); }).map((l) => ({ ...l, shelf: true }));
  for (const l of [...lots, ...ownShelf]) {
    if (!(l.qty > 0)) continue;
    if (!l.shelf) subByMed.set(l.medId, (subByMed.get(l.medId) || 0) + l.qty);
    const m = byId.get(l.medId);
    // The "ปรับยอด (นับสต็อก)" placeholder lot has no real expiry (set ~100 years out) — never worth an expiry alert.
    if (!m || typeof l.exp !== 'number' || l.exp > now + 50 * 365 * DAY_MS) continue;
    const days = daysUntilBkk(l.exp, now);
    if (days < expiryWarnDays) expiring.push({ id: m.id, name: m.name, unit: m.unit, bin: binOf(m), lotNo: l.lotNo, qty: l.qty, days });
  }
  expiring.sort((a, b) => a.days - b.days);
  const subQty = (id) => subByMed.get(id) || 0;
  // Same as selectors.ts shelfSurplus()/subSupplyOf(): shelf stock above its Max counts as substock supply when judging whether the warehouse must send more.
  const surplusOf = (m) => (usesSubstock(m) && (m.parFloor || 0) > 0 ? Math.max(0, (m.floor || 0) - m.parFloor) : 0);
  const supplyOf = (m) => subQty(m.id) + surplusOf(m);
  const hadOf = new Map(active.map((m) => [m.id, !!m.had]));
  const todoIds = countTodoIds(active, subQty, now);
  const split = refillSplit(active, new Set(todoIds), subQty);
  const readyIds = new Set(split.ready.map((m) => m.id));
  const belowMinAll = active.filter((m) => !isOnStockHold(m) && (m.floor || 0) < todayMinOr(m, floorMinOf(m)))
    .map((m) => ({ id: m.id, name: m.name, unit: m.unit, bin: binOf(m), cur: m.floor || 0, ref: todayMinOr(m, floorMinOf(m)), ready: readyIds.has(m.id), how: readyIds.has(m.id) ? 'เติมได้เลย' : usesSubstock(m) ? 'substock หมด รอเบิก' : 'ไม่มี substock เบิกจากคลังใหญ่' }));
  const belowSubParAll = active.filter((m) => !isOnStockHold(m) && (usesSubstock(m) ? supplyOf(m) < (m.parSub || 0) : (m.floor || 0) + subQty(m.id) < (m.parFloor || 0)))
    .map((m) => usesSubstock(m)
      ? { id: m.id, name: m.name, unit: m.unit, bin: binOf(m), cur: supplyOf(m), ref: m.parSub || 0, urgent: supplyOf(m) < subMinOf(m) && !isAwaitingDelivery(requestedAt[m.id], now, leadDays) }
      : { id: m.id, name: m.name, unit: m.unit, bin: binOf(m), cur: (m.floor || 0) + subQty(m.id), ref: m.parFloor || 0 });
  const wholeBoxes = (m, q) => (m.packSize > 1 && q > 0 ? Math.ceil(q / m.packSize) * m.packSize : Math.ceil(q));
  const followDays = Math.max(horizonDays + 7, daysToFollowingDelivery(now, leadDays));
  const emergencyAll = active
    .filter((m) => !isOnStockHold(m) && m.used30 > 0)
    .map((m) => {
      const daily = workingDailyUse(m) * (BDAYS_IN_30 / 30);
      const onHand = (m.floor || 0) + subQty(m.id);
      return { m, daily, onHand, cover: onHand / daily };
    })
    // a drug already on the last requisition waits only for THAT delivery (handed over + lead), not for the next regular round
    .map((x) => ({ ...x, horizon: isAwaitingDelivery(requestedAt[x.m.id], now, leadDays) ? Math.max(1, Math.min(horizonDays, Math.ceil((requestedAt[x.m.id] + leadDays * 86400000 - now) / 86400000))) : horizonDays }))
    .filter((x) => x.cover < x.horizon * EMERGENCY_SAFETY)
    .map((x) => ({
      id: x.m.id, name: x.m.name, unit: x.m.unit, bin: binOf(x.m), onHand: x.onHand, cover: Math.max(0, Math.floor(x.cover)), level: urgencyLevel(Math.max(0, Math.floor(x.cover))),
      // enough to reach the regular delivery AFTER the one this emergency bridges to (same as the app's assessEmergency emergencyQty), never less than topping substock up to par
      needQty: wholeBoxes(x.m, Math.max(0, Math.ceil(x.daily * followDays) - x.onHand, usesSubstock(x.m) ? (x.m.parSub || 0) - supplyOf(x.m) : (x.m.parFloor || 0) - x.onHand)),
    }));
  const zeroFloorAll = todoIds.map((id) => byId.get(id)).map((m) => ({ id: m.id, name: m.name, unit: m.unit, bin: binOf(m), cur: m.floor || 0, why: countWhy(m) }));

  // ONE card per drug: a drug that qualifies for several alerts is shown only in the most urgent one (emergency > ยอด 0 > Min > par),
  // with small "also" tags for what else is wrong with it — otherwise the same drug reads as 2–3 separate problems.
  const ALSO = { emergency: 'เบิกฉุกเฉิน', zeroFloor: 'ควรนับก่อน', belowMin: 'ต่ำกว่า Min', belowSubPar: 'ต่ำกว่า par' };
  const order = ['emergency', 'zeroFloor', 'belowMin', 'belowSubPar'];
  const all = { emergency: emergencyAll, zeroFloor: zeroFloorAll, belowMin: belowMinAll, belowSubPar: belowSubParAll };
  const idsIn = Object.fromEntries(order.map((k) => [k, new Set(all[k].map((r) => r.id))]));
  const placed = {};
  const seen = new Set();
  for (const k of order) {
    placed[k] = all[k].filter((r) => !seen.has(r.id)).map((r) => ({
      ...r, had: hadOf.get(r.id) || false,
      also: order.slice(order.indexOf(k) + 1).filter((o) => idsIn[o].has(r.id)).map((o) => (o === 'belowMin' && readyIds.has(r.id) ? 'เติมได้เลย' : ALSO[o])),
    }));
    placed[k].forEach((r) => seen.add(r.id));
  }
  // High-alert (HAD) drugs first within each card; emergency keeps its urgency level first, then fewest days left.
  const hadFirst = (a, b) => (b.had ? 1 : 0) - (a.had ? 1 : 0);
  const emergency = placed.emergency.sort((a, b) => a.level.n - b.level.n || hadFirst(a, b) || a.cover - b.cover);
  const zeroFloor = placed.zeroFloor; // the app's own order, so the first ten here are the first ten on its counting screen
  const belowMinShown = placed.belowMin.sort((a, b) => Number(b.ready) - Number(a.ready) || hadFirst(a, b) || (a.cur / (a.ref || 1)) - (b.cur / (b.ref || 1)));
  // below-Min (🚨 prepare an emergency requisition) first, then the most depleted
  const belowSubPar = placed.belowSubPar.sort((a, b) => (Number(!!b.urgent) - Number(!!a.urgent)) || hadFirst(a, b) || (a.cur / (a.ref || 1)) - (b.cur / (b.ref || 1)));
  // The emergency list is only as good as used30/usedPrev30, which a daily job refreshes. If that job stopped, say so on the message.
  const usageStaleDays = typeof usageStatsRecomputedAt === 'number' ? Math.floor((now - usageStatsRecomputedAt) / DAY_MS) : null;
  // The same flagged drugs, regrouped by category (one LINE card per category): each drug once, most urgent reason first.
  const byCategory = {};
  const catOfMed = (id) => { const c = byId.get(id)?.reqCategory; return Object.prototype.hasOwnProperty.call(NOTIFY_CATEGORY_LABELS, c) ? c : 'none'; };
  const lists = { emergency, zeroFloor, belowMin: belowMinShown, belowSubPar, expiring };
  for (const key of ['emergency', 'zeroFloor', 'belowMin', 'belowSubPar', 'expiring']) {
    for (const r of lists[key]) (byCategory[catOfMed(r.id)] ||= []).push({ key, row: r });
  }
  const todoSet = new Set(todoIds);
  const plan = { ready: split.ready.length, count: todoIds.length, noStock: split.noStock.length, emergency: emergencyAll.length, emergencyUnsure: emergencyAll.filter((r) => todoSet.has(r.id)).length };
  return { scope, plan, byCategory, usageStaleDays, emergency, horizonDays, belowMin: belowMinShown, belowSubPar, zeroFloor, expiring, expiryWarnDays, empty: !emergency.length && !belowMinShown.length && !belowSubPar.length && !zeroFloor.length && !expiring.length };
}

/** The day's work in the order the app's "แผนวันนี้" lists it, with the same numbers. */
export function planSteps(report) {
  const p = report.plan || { ready: 0, count: 0, noStock: 0, emergency: 0 };
  return [
    { icon: '🧾', text: 'ตัดยอด HOSxP ของวันก่อน', n: '' },
    ...(p.ready ? [{ icon: '🚚', text: 'เติมหน้างานที่เติมได้เลย', n: `${nf(p.ready)} ตัว` }] : []),
    ...(p.count ? [{ icon: '🔢', text: p.count > COUNT_GOAL ? `นับชั้น (เหลือทั้งหมด ${nf(p.count)})` : 'นับชั้นที่ยอดไม่น่าเชื่อ', n: `${nf(Math.min(COUNT_GOAL, p.count))} ตัว` }] : []),
    ...(p.emergency ? [{ icon: '🚨', text: p.emergencyUnsure ? `เบิกฉุกเฉิน (นับชั้นยืนยันก่อน ${nf(p.emergencyUnsure)})` : 'เบิกฉุกเฉินจากคลังใหญ่', n: `${nf(p.emergency)} ตัว` }] : []),
  ];
}

const SECTIONS = [
  { key: 'emergency', icon: '🚨', color: '#B71C1C', title: 'เบิกฉุกเฉิน — จะหมดก่อนถึงรอบเบิกปกติ', fmt: (r) => `${r.level.dot} ${r.level.label} · เหลือใช้ ~${r.cover} วัน · คงเหลือ ${nf(r.onHand)} ${r.unit} · ควรขอ ~${nf(r.needQty)}`, valueText: (r) => `${r.level.label} · ~${r.cover} วัน` },
  { key: 'belowMin', icon: '🔴', color: '#C62828', title: 'ต่ำกว่า Min — เติมหน้างาน', fmt: (r) => `${r.ready ? '✅ ' : ''}${r.how} · ${nf(r.cur)}/${nf(r.ref)} ${r.unit}`, valueText: (r) => `${nf(r.cur)}/${nf(r.ref)}` },
  { key: 'zeroFloor', icon: '🔢', color: '#6A1B9A', title: 'ควรนับก่อน — ยอดบนชั้นไม่น่าเชื่อ', fmt: (r) => r.why, valueText: (r) => nf(r.cur) },
  { key: 'belowSubPar', icon: '🟡', color: '#B26A00', title: 'ต่ำกว่า par — ควรเบิกจากคลังใหญ่ (⚠ = ต่ำกว่า Min แต่ยังพอถึงของรอบปกติ — เบิกตามรอบ)', fmt: (r) => `${r.urgent ? '⚠ ' : ''}${nf(r.cur)}/${nf(r.ref)} ${r.unit}`, valueText: (r) => `${r.urgent ? '⚠ ' : ''}${nf(r.cur)}/${nf(r.ref)}` },
  { key: 'expiring', icon: '⏳', color: '#E65100', title: 'ใกล้หมดอายุ', fmt: (r) => `${r.lotNo ? 'lot ' + r.lotNo + ' · ' : ''}${nf(r.qty)} ${r.unit} · ${r.days < 0 ? 'หมดอายุแล้ว ' + Math.abs(r.days) + ' วัน' : 'อีก ' + r.days + ' วัน'}` },
];

export function dateLabelBkk(now = Date.now()) {
  // Runs on a UTC GitHub runner — without an explicit timeZone the date would be a day behind in Bangkok for part of the day.
  return new Date(now).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
}

/** Plain-text version (LINE OA broadcast + dry-run printout). */
export function buildText(report, dateLabel) {
  let text = `📋 แจ้งเตือนสต็อกยา รพ.กรงปินัง\n${dateLabel}` + (report.scope ? `\nเฉพาะหมวด: ${report.scope}` : '');
  text += '\n\n✅ แผนวันนี้\n' + planSteps(report).map((s, i) => `${i + 1}. ${s.text}${s.n ? ': ' + s.n : ''}`).join('\n');
  for (const sec of SECTIONS) {
    const rows = report[sec.key];
    if (!rows.length) continue;
    const shown = rows.slice(0, MAX_ROWS_PER_SECTION);
    const more = rows.length > shown.length ? `\n…และอีก ${rows.length - shown.length} รายการ` : '';
    const title = sec.key === 'expiring' ? `${sec.title} (< ${report.expiryWarnDays} วัน)` : sec.title;
    text += `\n\n${sec.icon} ${title} (${rows.length} รายการ)\n` + shown.map((r) => `• ${r.had ? '⚠HAD ' : ''}${r.name}${r.bin ? ' [' + r.bin + ']' : ''}: ${sec.fmt(r)}${r.also && r.also.length ? ' (+' + r.also.join(', ') + ')' : ''}`).join('\n') + more;
  }
  const stale = report.usageStaleDays != null && report.usageStaleDays > 3 ? `\n\n⚠️ ข้อมูลอัตราการใช้ยาไม่ได้อัปเดตมา ${report.usageStaleDays} วัน — รายการ “เบิกฉุกเฉิน” อาจคลาดเคลื่อน` : '';
  const tail = stale + `\n\nเปิดแอพ: ${APP_URL}`;
  // LINE rejects a text message over 5,000 characters — keep the tail (app link) and trim the middle if ever needed.
  return text.length + tail.length > 4900 ? text.slice(0, 4900 - tail.length - 12) + '\n…(ตัดข้อความ)' + tail : text + tail;
}

// ---- Flex message design (MOPH Notify → LINE group) -------------------------------------------------------------------------
// LINE renders Flex natively: no custom fonts, CSS or animation are possible (the phone's own font is used). What IS
// available — and used here — is colour, gradients, size/weight hierarchy, emoji and simple bars. A carousel: first card is
// a colour-coded summary of the day, then one card per kind of alert, each in its own colour so severity reads at a glance.
const THEME = {
  emergency: { c1: '#FF1744', c2: '#8E0000', soft: '#FFEBEE', ink: '#B71C1C', label: 'เบิกฉุกเฉิน', sub: 'จะหมดก่อนถึงรอบเบิกปกติ' },
  belowMin: { c1: '#FF5F6D', c2: '#C62828', soft: '#FFEBEE', ink: '#B71C1C', label: 'ต่ำกว่า Min', sub: 'เติมหน้างาน · ตัวที่เติมได้เลยอยู่บน' },
  zeroFloor: { c1: '#B388FF', c2: '#6A1B9A', soft: '#F3E5F5', ink: '#6A1B9A', label: 'ควรนับก่อน', sub: 'ยอดบนชั้นไม่น่าเชื่อ · นับวันละ 10 ตัว' },
  belowSubPar: { c1: '#FFC107', c2: '#E08A00', soft: '#FFF8E1', ink: '#9A5B00', label: 'ต่ำกว่า par', sub: 'ควรเบิกจากคลังใหญ่' },
  expiring: { c1: '#FF9A5A', c2: '#E64A19', soft: '#FBE9E7', ink: '#BF360C', label: 'ใกล้หมดอายุ', sub: 'ตรวจและส่งคืน/ใช้ก่อน' },
};
const grad = (c1, c2) => ({ type: 'linearGradient', angle: '135deg', startColor: c1, endColor: c2 });
const ROWS_PER_CARD = 7;
// LINE's limits: a card's JSON ≤ 10 KB, the whole carousel ≤ 50 KB (UTF-8 bytes; the monthly report already goes out at up to 38 KB through the same channel).
const FLEX_MAX_BYTES = 40000;
const BUBBLE_MAX_BYTES = 9500;

// Proportional strip of the emergency list by urgency level (🔴 วิกฤต / 🟠 เร่งด่วนมาก / 🟡 เร่งด่วน) + a counts line.
function levelStrip(report) {
  const reps = [urgencyLevel(0), urgencyLevel(3), urgencyLevel(7)];
  const counts = reps.map((lv) => report.emergency.filter((e) => e.level.n === lv.n).length);
  const segs = reps.map((lv, i) => counts[i] ? { type: 'box', layout: 'vertical', flex: counts[i], backgroundColor: lv.ink, contents: [{ type: 'filler' }] } : null).filter(Boolean);
  return [
    { type: 'box', layout: 'horizontal', height: '8px', margin: 'sm', cornerRadius: '4px', spacing: 'xs', contents: segs },
    { type: 'text', size: 'xs', weight: 'bold', wrap: true, color: '#B71C1C', text: reps.map((lv, i) => counts[i] ? `${lv.dot} ${lv.label} ${counts[i]}` : '').filter(Boolean).join('   ') },
  ];
}

function summaryBubble(report, dateLabel, withCats) {
  const tile = (key) => {
    const t = THEME[key]; const n = report[key].length;
    return {
      type: 'box', layout: 'vertical', flex: 1, cornerRadius: '14px', paddingAll: '12px', background: n ? grad(t.c1, t.c2) : grad('#CFD8DC', '#B0BEC5'),
      contents: [
        { type: 'text', text: String(n), size: '3xl', weight: 'bold', color: '#FFFFFF', align: 'center' },
        { type: 'text', text: t.label, size: 'xs', color: '#FFFFFF', align: 'center', weight: 'bold', wrap: true },
      ],
    };
  };
  const total = ['emergency', 'belowMin', 'zeroFloor', 'belowSubPar', 'expiring'].reduce((a, k) => a + report[k].length, 0);
  return {
    type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'vertical', paddingAll: '16px', background: grad('#02B0AE', '#004C4B'), contents: [
      { type: 'text', text: 'สต็อกยา · ห้องยา', color: '#B2F0EE', size: 'xs', weight: 'bold' },
      { type: 'text', text: 'แจ้งเตือนประจำวัน', color: '#FFFFFF', size: 'xl', weight: 'bold', margin: 'xs' },
      { type: 'text', text: `${dateLabel} · อัปเดต ${new Date(Date.now() + BKK).toISOString().slice(11, 16)} น.`, color: '#E1F7F6', size: 'xs', wrap: true, margin: 'xs' },
    ] },
    body: { type: 'box', layout: 'vertical', paddingAll: '14px', spacing: 'md', contents: [
      { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '12px', cornerRadius: '14px', backgroundColor: '#E6F6F5', contents: [
        { type: 'text', text: 'แผนวันนี้', size: 'sm', weight: 'bold', color: '#004C4B' },
        ...planSteps(report).map((s) => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
          { type: 'text', text: s.icon, size: 'sm', flex: 0 },
          { type: 'text', text: s.text, size: 'sm', color: '#12211A', flex: 1, wrap: true },
          ...(s.n ? [{ type: 'text', text: s.n, size: 'sm', weight: 'bold', color: '#007371', flex: 0, align: 'end' }] : []),
        ] })),
      ] },
      { type: 'text', text: `รายละเอียด ${total} รายการ (ยาแต่ละตัวอยู่ในการ์ดเดียว)`, size: 'xs', weight: 'bold', color: '#455A64', wrap: true },
      ...(catsWithItems(report).length >= 2 ? [{ type: 'text', text: 'แยกตามหมวด: ' + catsWithItems(report).map((c) => `${CAT_THEME[c].icon} ${NOTIFY_CATEGORY_LABELS[c].replace(/^ยา/, '')} ${report.byCategory[c].length}`).join(' · '), size: 'xs', color: '#455A64', weight: 'bold', wrap: true }] : []),
      ...(report.scope ? [{ type: 'text', text: `เฉพาะหมวด: ${report.scope}`, size: 'xs', color: '#007371', weight: 'bold', wrap: true }] : []),
      ...(report.emergency.length ? [{ type: 'box', layout: 'horizontal', contents: [tile('emergency')] }, ...levelStrip(report)] : []),
      { type: 'box', layout: 'horizontal', spacing: 'md', contents: [tile('belowMin'), tile('zeroFloor')] },
      { type: 'box', layout: 'horizontal', spacing: 'md', contents: [tile('belowSubPar'), tile('expiring')] },
      ...(report.usageStaleDays != null && report.usageStaleDays > 3 ? [{ type: 'text', text: `⚠️ ข้อมูลอัตราการใช้ยาไม่ได้อัปเดตมา ${report.usageStaleDays} วัน — “เบิกฉุกเฉิน” อาจคลาดเคลื่อน`, size: 'xxs', color: '#C62828', weight: 'bold', wrap: true }] : []),
      { type: 'text', text: 'ปัดการ์ดไปทางซ้ายเพื่อดูรายการ' + (withCats ? ' แล้วต่อด้วยการ์ดแยกตามหมวดยา' : ''), size: 'xxs', color: '#8A918B', wrap: true },
    ] },
    footer: { type: 'box', layout: 'vertical', contents: [
      { type: 'button', style: 'primary', color: '#007371', height: 'sm', action: { type: 'uri', label: 'เปิดแอปสต็อกยา', uri: APP_URL } },
    ] },
  };
}

const pill = (text, bg, color = '#FFFFFF') => ({
  type: 'box', layout: 'vertical', flex: 0, backgroundColor: bg, cornerRadius: '20px', paddingStart: '8px', paddingEnd: '8px', paddingTop: '2px', paddingBottom: '2px',
  contents: [{ type: 'text', text, size: 'xxs', weight: 'bold', color, wrap: false }],
});
const bar = (pct, color) => ({ type: 'box', layout: 'horizontal', height: '6px', margin: 'sm', backgroundColor: '#FFFFFFAA', cornerRadius: '3px', contents: [
  { type: 'box', layout: 'vertical', width: Math.max(4, Math.min(100, pct)) + '%', backgroundColor: color, cornerRadius: '3px', contents: [{ type: 'filler' }] },
] });

// One row = coloured accent stripe + content. The accent colour is the row's severity, so a glance down the card reads top-to-bottom.
function rowFlex(sec, key, r, horizonDays) {
  const t = THEME[key];
  const accent = key === 'emergency' ? r.level.ink : t.c2;
  const bg = key === 'emergency' ? r.level.bg : t.soft;
  const nameText = { type: 'text', text: r.name, size: 'sm', weight: 'bold', wrap: true, color: '#12211A' };
  // Small tags under the name: ⚠ HAD (high-alert drug) and what ELSE is wrong with this drug (it is shown only once, in its most urgent card).
  // (short labels + their own row: three long pills in one row do not fit a card and get clipped)
  const SHORT = { 'เบิกฉุกเฉิน': 'ฉุกเฉิน', 'ควรนับก่อน': 'นับก่อน', 'ต่ำกว่า Min': 'Min', 'ต่ำกว่า par': 'par' };
  const alsoRow = (r.also && r.also.length) ? [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: [{ type: 'text', text: 'ยังเข้าเกณฑ์:', size: 'xxs', color: '#78909C', flex: 0, gravity: 'center' }, ...r.also.map((a) => pill(SHORT[a] || a, '#ECEFF1', '#455A64')), { type: 'filler' }] }] : [];
  const tagList = [...(r.bin ? [pill('📍 ' + r.bin, '#37474F')] : []), ...(r.had ? [pill('⚠ HAD', '#8E0000')] : [])];
  const tags = [...(tagList.length ? [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: [...tagList, { type: 'filler' }] }] : []), ...alsoRow];
  let content;
  if (key === 'emergency') {
    content = { type: 'box', layout: 'horizontal', flex: 1, contents: [
      { type: 'box', layout: 'vertical', flex: 1, spacing: 'xs', contents: [
        nameText,
        { type: 'box', layout: 'horizontal', spacing: 'xs', contents: [pill(`${r.level.dot} ${r.level.label}`, r.level.ink), ...(r.bin ? [pill('📍 ' + r.bin, '#37474F')] : []), ...(r.had ? [pill('⚠ HAD', '#8E0000')] : []), { type: 'filler' }] },
        ...alsoRow,
        { type: 'text', text: `คงเหลือ ${nf(r.onHand)} ${r.unit} · ควรขอ ~${nf(r.needQty)} ${r.unit}`, size: 'xs', color: '#555555', wrap: true },
        bar(Math.round((r.cover / Math.max(1, horizonDays)) * 100), r.level.ink),
      ] },
      { type: 'box', layout: 'vertical', flex: 0, width: '54px', justifyContent: 'center', contents: [
        { type: 'text', text: String(r.cover), size: 'xxl', weight: 'bold', color: r.level.ink, align: 'center' },
        { type: 'text', text: r.cover === 0 ? 'วันนี้' : 'วัน', size: 'xxs', color: r.level.ink, align: 'center', weight: 'bold' },
      ] },
    ] };
  } else if (key === 'expiring') {
    const hot = r.days <= 7; const ink = hot ? '#C62828' : t.ink;
    content = { type: 'box', layout: 'vertical', flex: 1, spacing: 'xs', contents: [
      nameText,
      { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [pill(r.days < 0 ? `หมดอายุแล้ว ${Math.abs(r.days)} วัน` : `อีก ${r.days} วัน`, ink), ...(r.bin ? [pill('📍 ' + r.bin, '#37474F')] : []), { type: 'filler' }] },
      { type: 'text', text: `${r.lotNo ? 'lot ' + r.lotNo + ' · ' : ''}${nf(r.qty)} ${r.unit}`, size: 'xs', color: '#555555', wrap: true },
    ] };
  } else if (key === 'zeroFloor') {
    content = { type: 'box', layout: 'vertical', flex: 1, spacing: 'xs', contents: [
      nameText,
      { type: 'box', layout: 'horizontal', spacing: 'xs', contents: [pill('ในแอป ' + nf(r.cur) + ' ' + r.unit, accent), ...(r.bin ? [pill('📍 ' + r.bin, '#37474F')] : []), ...(r.had ? [pill('⚠ HAD', '#8E0000')] : []), { type: 'filler' }] },
      ...alsoRow,
      { type: 'text', text: r.why, size: 'xxs', color: '#6D736D', wrap: true },
    ] };
  } else {
    const pct = r.ref > 0 ? Math.round((r.cur / r.ref) * 100) : 0;
    content = { type: 'box', layout: 'vertical', flex: 1, spacing: 'xs', contents: [
      { type: 'box', layout: 'horizontal', contents: [
        { ...nameText, flex: 5 },
        { type: 'text', text: `${nf(r.cur)}/${nf(r.ref)}`, size: 'sm', weight: 'bold', color: t.ink, align: 'end', flex: 3 },
      ] },
      ...tags,
      ...(key !== 'belowMin' ? [] : [{ type: 'text', text: (r.ready ? '✅ ' : '') + r.how, size: 'xxs', color: r.ready ? '#00695C' : '#6D736D', weight: r.ready ? 'bold' : 'regular' }]),
      bar(pct, t.c2),
    ] };
  }
  return { type: 'box', layout: 'horizontal', margin: 'md', backgroundColor: bg, cornerRadius: '10px', contents: [
    { type: 'box', layout: 'vertical', width: '5px', backgroundColor: accent, cornerRadius: '10px', contents: [{ type: 'filler' }] },
    { type: 'box', layout: 'vertical', flex: 1, paddingAll: '10px', contents: [content] },
  ] };
}

/** One short line pair per drug, about a third of the size of a full row: used on a busy day, when full rows would leave two drugs on each card. */
function compactRow(key, r) {
  const t = THEME[key];
  const sub = key === 'emergency' ? `${(r.also || []).includes('ควรนับก่อน') ? '🔢 นับก่อน · ' : ''}ขอ ~${nf(r.needQty)} · เหลือ ${nf(r.onHand)} ${r.unit}` : key === 'belowMin' ? (r.ready ? '✅ ' : '') + (r.how || '') : key === 'zeroFloor' ? r.why : key === 'expiring' ? `${nf(r.qty)} ${r.unit}` : r.urgent ? '⚠ ต่ำกว่า Min' : '';
  const value = key === 'emergency' ? (r.cover === 0 ? 'วันนี้' : r.cover + ' วัน') : key === 'expiring' ? (r.days < 0 ? 'หมดแล้ว' : r.days + ' วัน') : key === 'zeroFloor' ? nf(r.cur) : `${nf(r.cur)}/${nf(r.ref)}`;
  const line = [r.bin, sub].filter(Boolean).join(' · ');
  return { type: 'box', layout: 'horizontal', margin: 'md', spacing: 'sm', contents: [
    { type: 'box', layout: 'vertical', flex: 1, contents: [
      { type: 'text', text: (r.had ? '⚠HAD ' : '') + r.name, size: 'sm', weight: 'bold', wrap: true, color: '#12211A' }, // wraps: a cut-off name loses its strength
      ...(line ? [{ type: 'text', text: line, size: 'xxs', color: r.ready ? '#00695C' : '#607D8B' }] : []),
    ] },
    { type: 'text', text: value, size: 'sm', weight: 'bold', color: key === 'emergency' ? r.level.ink : t.ink, flex: 0, align: 'end', gravity: 'center' },
  ] };
}

function sectionBubble(sec, report, rowsPerCard = ROWS_PER_CARD, compact = false) {
  const key = sec.key; const t = THEME[key]; const rows = report[key];
  const shown = rows.slice(0, rowsPerCard);
  const body = shown.map((r) => (compact ? compactRow(key, r) : rowFlex(sec, key, r, report.horizonDays)));
  if (rows.length > shown.length) body.push({ type: 'text', text: `…และอีก ${rows.length - shown.length} รายการ — ดูทั้งหมดในแอป`, size: 'xs', color: '#8A918B', margin: 'md', wrap: true });
  return {
    type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'horizontal', paddingAll: '14px', background: grad(t.c1, t.c2), contents: [
      { type: 'text', text: sec.icon, size: 'xxl', flex: 0, gravity: 'center' },
      { type: 'box', layout: 'vertical', margin: 'md', flex: 1, contents: [
        { type: 'text', text: `${t.label} · ${rows.length} รายการ`, color: '#FFFFFF', weight: 'bold', size: 'md', wrap: true },
        { type: 'text', text: key === 'expiring' ? `ภายใน ${report.expiryWarnDays} วัน · ${t.sub}` : key === 'emergency' ? `ของไม่พอถึงของรอบปกติ (อีก ${report.horizonDays} วัน) · เรียงตามความเร่งด่วน` : t.sub, color: '#FFFFFFD9', size: 'xs', wrap: true },
      ] },
    ] },
    body: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: body },
  };
}

const CAT_THEME = {
  tab: { icon: '💊', c1: '#26A69A', c2: '#00695C' },
  liquid: { icon: '🧪', c1: '#42A5F5', c2: '#0D47A1' },
  injection: { icon: '💉', c1: '#AB47BC', c2: '#4A148C' },
  external: { icon: '🧴', c1: '#FFA726', c2: '#BF360C' },
  none: { icon: '❔', c1: '#90A4AE', c2: '#455A64' },
};
const CAT_ORDER = ['tab', 'liquid', 'injection', 'external', 'none'];
const SEC_ICON = { emergency: '🚨', zeroFloor: '🔢', belowMin: '🔴', belowSubPar: '🟡', expiring: '⏳' };
const catsWithItems = (report) => CAT_ORDER.filter((c) => (report.byCategory?.[c] || []).length);

/** One compact card per drug category: every flagged drug of that category (all alert types together, most urgent first). */
function categoryBubble(catId, report, rowsPerCard) {
  const t = CAT_THEME[catId]; const entries = report.byCategory[catId];
  const shown = entries.slice(0, rowsPerCard);
  const body = shown.map(({ key, row }) => {
    const sec = SECTIONS.find((x) => x.key === key);
    const status = key === 'emergency' ? `${row.level.label} · เหลือ ~${row.cover} วัน` : key === 'zeroFloor' ? 'ควรนับก่อน · ' + row.why : key === 'expiring' ? sec.fmt(row).replace(/^lot \S+ · /, '') : `${sec.title.split(' — ')[0]} ${nf(row.cur)}/${nf(row.ref)}`;
    return { type: 'box', layout: 'horizontal', spacing: 'sm', margin: 'sm', contents: [
      { type: 'text', text: SEC_ICON[key], size: 'sm', flex: 0 },
      { type: 'box', layout: 'vertical', flex: 1, contents: [
        { type: 'text', text: (row.had ? '⚠ ' : '') + row.name, size: 'sm', weight: 'bold', wrap: true, color: '#12211A' },
        { type: 'text', text: status + (row.bin ? ' · 📍' + row.bin : ''), size: 'xxs', color: '#607D8B', wrap: true },
      ] },
    ] };
  });
  if (entries.length > shown.length) body.push({ type: 'text', text: `…และอีก ${entries.length - shown.length} รายการ — ดูทั้งหมดในแอป`, size: 'xs', color: '#8A918B', margin: 'md', wrap: true });
  return {
    type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'horizontal', paddingAll: '14px', background: grad(t.c1, t.c2), contents: [
      { type: 'text', text: t.icon, size: 'xxl', flex: 0, gravity: 'center' },
      { type: 'box', layout: 'vertical', margin: 'md', flex: 1, contents: [
        { type: 'text', text: `${NOTIFY_CATEGORY_LABELS[catId]} · ${entries.length} รายการ`, color: '#FFFFFF', weight: 'bold', size: 'md', wrap: true },
        { type: 'text', text: 'หมวดนี้ทั้งหมดในที่เดียว · เรียงตามความเร่งด่วน', color: '#FFFFFFD9', size: 'xs', wrap: true },
      ] },
    ] },
    body: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: body },
    footer: { type: 'box', layout: 'vertical', contents: [
      { type: 'button', style: 'link', height: 'sm', action: { type: 'uri', label: 'เปิดแอปสต็อกยา', uri: APP_URL } },
    ] },
  };
}

/** Flex carousel for MOPH Notify: summary card + one coloured card per non-empty alert type + (when 2+ categories are involved) one card per drug category. */
export function buildFlex(report, dateLabel) {
  const counts = SECTIONS.map((s) => report[s.key].length ? `${s.icon}${report[s.key].length}` : '').filter(Boolean).join(' ');
  const cats = catsWithItems(report);
  const make = ([rows, compact, withCats]) => {
    const bubbles = [summaryBubble(report, dateLabel, withCats)];
    for (const sec of SECTIONS) if (report[sec.key].length) bubbles.push(sectionBubble(sec, report, rows, compact));
    if (withCats) for (const c of cats) bubbles.push(categoryBubble(c, report, Math.min(rows, 8)));
    return {
      type: 'flex',
      altText: `แจ้งเตือนสต็อกยา ${dateLabel} ${counts}`.slice(0, 400),
      contents: { type: 'carousel', contents: bubbles },
    };
  };
  // Over LINE's limit the whole message is rejected, so take the first layout that fits: full rows with the per-category cards, then short rows (every drug
  // still named), and only then fewer rows. Before 3.396 the only step was fewer full rows, which left two drugs a card on a real day (24 Dec 2026).
  const fits = (f) => Buffer.byteLength(JSON.stringify(f)) <= FLEX_MAX_BYTES && f.contents.contents.every((b) => Buffer.byteLength(JSON.stringify(b)) <= BUBBLE_MAX_BYTES);
  const many = cats.length >= 2;
  const layouts = [[ROWS_PER_CARD, false, many], ...[14, 12].map((n) => [n, true, many]), ...[15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((n) => [n, true, false])];
  let flex;
  for (const l of layouts) { flex = make(l); if (fits(flex)) break; }
  return flex;
}

export async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  const lineToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const mophKey = process.env.MOPH_NOTIFY_CLIENT_KEY;
  const mophSecret = process.env.MOPH_NOTIFY_SECRET_KEY;
  const hasMoph = !!(mophKey && mophSecret);
  if (!keyJson) { console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set.'); process.exit(1); }
  if (!dryRun && !lineToken && !hasMoph) { console.error('Set LINE_CHANNEL_ACCESS_TOKEN and/or MOPH_NOTIFY_CLIENT_KEY + MOPH_NOTIFY_SECRET_KEY (or pass --dry-run to test without them).'); process.exit(1); }

  // Scheduled runs start early and wait for the exact Bangkok time (see moph-notify.mjs); data is read AFTER the wait.
  initializeApp({ credential: cert(JSON.parse(keyJson)) });
  const db = getFirestore();
  if (await skippedForDayOff(db, 'stock', { dryRun })) return;
  const w = await waitUntilBangkokTime(process.env.TARGET_TIME_BKK, { lateUntil: '16:30' }); // GitHub often starts hours late: still useful in working hours
  if (w.skip) { console.log('::warning::Skipped — the scheduled run was not on time, nothing was sent.'); return; }
  if (process.env.TARGET_TIME_BKK && !dryRun && await alreadySentToday(db, 'stock')) { console.log('Already sent today (another trigger ran first) — nothing to do.'); return; }

  try {
    // Only lots with qty > 0 are read (server-side filter) — `lots` never deletes spent lots, so an unfiltered read grows forever.
    console.log('Reading meds/lots/settings...');
    const [medSnap, lotSnap, floorLotSnap, settingsSnap] = await Promise.all([
      db.collection('meds').get(),
      db.collection('lots').where('qty', '>', 0).get(),
      db.collection('floorLots').where('qty', '>', 0).get().catch((e) => { console.error('could not read floorLots (expiry of shelf-only drugs is left out):', e.message || e); return { docs: [] }; }),
      db.doc('meta/settings').get().catch(() => null),
    ]);
    const allMeds = await withTodayMin(medSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
    const lots = lotSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const floorLots = floorLotSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const settings = settingsSnap && typeof settingsSnap.data === 'function' ? (settingsSnap.data() || {}) : {};
    const { meds, scope } = filterMedsByCategories(allMeds, settings.lineNotifyCategories);
    if (scope) console.log('Category filter: ' + scope + ' (' + meds.length + '/' + allMeds.length + ' meds)');
    const expiryWarnDays = typeof settings.expiryWarnDays === 'number' ? settings.expiryWarnDays : 30;

    // Days until the next regular warehouse delivery: NEXT_DELIVERY_DATE (YYYY-MM-DD, set as a repo variable) when given and in the
    // future, else REQ_HORIZON_DAYS, else 7.
    // null → computed below from the requisition schedule (next regular round + the measured warehouse lead time)
    let horizonDays = Number(process.env.REQ_HORIZON_DAYS) > 0 ? Number(process.env.REQ_HORIZON_DAYS) : null;
    const nd = process.env.NEXT_DELIVERY_DATE;
    if (nd && /^\d{4}-\d{2}-\d{2}$/.test(nd)) {
      const diff = Math.ceil((Date.parse(nd + 'T00:00:00+07:00') - Date.now()) / DAY_MS);
      if (diff > 0) horizonDays = diff;
    }
    // Drugs already on the last printed requisitions (4 small docs) — a below-Min drug awaiting its delivery is not an emergency. Non-critical.
    const requestedAt = {};
    const leadSamples = [];
    try {
      const rs = await db.collection('whRequestRounds').get();
      for (const d of rs.docs) {
        const r = d.data() || {};
        if (Array.isArray(r.leadHistory)) leadSamples.push(...r.leadHistory);
        const since = requisitionSince(r);
        if (r.voidedAt || since === null) continue; // called off: nothing is on its way because of it
        if (typeof r.firstReceivedAt === 'number' && r.sentOn !== 'unknown' && r.firstReceivedAt > since) leadSamples.push(Math.round(((r.firstReceivedAt - since) / 86400000) * 10) / 10);
        for (const [medId, line] of Object.entries(r.lines || {})) if (line && line.qty > (line.receivedQty || 0)) requestedAt[medId] = Math.max(requestedAt[medId] || 0, since); // still owed (not fully received)
      }
    } catch (e) { console.error('could not read whRequestRounds (🚨 shown without the awaiting-delivery check):', e.message || e); }
    const leadDaysMeasured = whLeadDaysFromSamples(leadSamples);
    if (horizonDays == null) horizonDays = daysToNextRegularDelivery(Date.now(), leadDaysMeasured);
    const report = buildReport({ meds, lots, floorLots, scope, expiryWarnDays, horizonDays, requestedAt, leadDays: whLeadDaysFromSamples(leadSamples), usageStatsRecomputedAt: typeof settings.usageStatsRecomputedAt === 'number' ? settings.usageStatsRecomputedAt : null });
    let loans = [];
    try { loans = loansDue((await db.collection('advances').where('open', '==', true).get()).docs.map((d) => d.data())); } catch (e) { console.error('could not read advances (loans to hand back are left out):', e.message || e); }
    const loanCard = loans.length ? alertFlex({ icon: '🏢', title: 'ถึงกำหนดคืนยาที่ยืม', tone: loans.some((l) => l.late) ? 'red' : 'orange', lines: loans.map((l) => l.text).slice(0, 12), buttonLabel: 'เปิดแอปสต็อกยา', footnote: 'ดูรายการยาที่แท็บ “รับเข้า” → “รอตรวจรับ / ยืม” → “ยืมจาก รพ.อื่น”' }) : null;
    if (report.empty && !loanCard) {
      console.log('Nothing below par today — skipping notification (no alert fatigue for a clean day).');
      if (!dryRun) await stampRun(db, 'stock', 'nothing');
      return;
    }
    const dateLabel = dateLabelBkk();
    const loanText = loans.length ? '🏢 ถึงกำหนดคืนยาที่ยืม\n' + loans.map((l) => '• ' + l.text).join('\n') : '';
    const text = [report.empty ? '' : buildText(report, dateLabel), loanText].filter(Boolean).join('\n\n');
    logPrivate('--- message ---\n' + text + '\n---------------', `Message ready: ${text.length} characters (not printed — public log).`);
    if (dryRun) { console.log('(--dry-run — not sending)'); return; }

    // Send to every configured channel; one failing must not stop the other, but the run still fails so it is noticed.
    const failures = [];
    if (hasMoph) {
      try {
        await mophNotify(mophKey, mophSecret, [...(report.empty ? [] : [buildFlex(report, dateLabel)]), ...(loanCard ? [loanCard] : [])]);
        console.log('MOPH Notify: sent to LINE group.');
      } catch (e) { failures.push(e); console.error(String(e.message || e)); }
    }
    if (lineToken) { try { await lineBroadcast(lineToken, text); console.log('LINE OA broadcast: sent.'); } catch (e) { failures.push(e); console.error(String(e.message || e)); } }
    if (failures.length) throw new Error(`${failures.length} notification channel(s) failed: ` + failures.map((e) => e.message).join(' | '));
    await stampRun(db, 'stock', 'sent', { items: report.belowMin.length + report.belowSubPar.length + report.zeroFloor.length + report.emergency.length + report.expiring.length });
    console.log(`Sent — Min ${report.belowMin.length}, par ${report.belowSubPar.length}, zero ${report.zeroFloor.length}, expiring ${report.expiring.length}.`);
  } catch (e) {
    if (!dryRun) await stampRun(db, 'stock', 'failed', { error: String(e.message || e).slice(0, 200) });
    throw e;
  }
}

// Only auto-run when this file is actually run as a script — NOT when it's imported (tests drive `main` with mocks).
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Low-stock notify failed:', err);
    process.exit(1);
  });
}

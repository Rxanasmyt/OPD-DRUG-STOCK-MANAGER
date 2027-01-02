import { isCutReversal, undoneCuts } from '../utils/undoneCuts';
import { WAREHOUSE_SHEET_ORDER } from '../data/warehouseSheetOrder';
import { SHEET_MAX, SHEET_ONLY } from '../data/sheetMax';
import { WAREHOUSE_BULK } from '../data/warehouseBulk';
import { REQ_CATEGORIES } from '../data/reqCategories';
import { SENT_UNKNOWN, roundKeyOn, requisitionRoundFor } from '../utils/requisitionRounds';
import { binCompare } from '../utils/binRange';
import { isWorkingDay } from '../utils/thaiHolidays';
import { DEMAND_LONG_WINDOW_MAX, DEMAND_WINDOW_MAX } from '../utils/demandWindows';
import { comingWeekdays, dayFactor, dayProfileOf, plainWeekdays } from '../utils/dayPar';
import { MIN_WINDOW, businessDaysIn, cycleNeed, shelfNeed, type ParForecast } from '../utils/parModel';
/** The history-based shelf Min never goes above this share of Max (see parBreakdown). */
export const HISTORY_MIN_CAP = 0.7;
/** The P90 × days shelf floor never exceeds this × the real busiest run of the same length (parBreakdown). */
export const P90_HISTORY_CAP = 1.25;
import { formClash, isTablet, measureClash } from '../utils/drugForm';
import { ADR_RETURN_REASON, REVERSAL_PREFIX, cancelledReturnRows, isReversalReason, reversalTargetId } from '../utils/returnReasons';
import type { AppState, User, FileCompleteness, HosxpLeftOut, HosxpMatch, Lot, Med, MedId, Role, Ward, Tx, TxType, DailyMetrics, ParAdjustmentRecord, DayMissKind, ReconcileMonthDay, ReconcileAck } from '../types';
import { asMedId } from '../types';
import { COUNTED_TAG } from '../utils/countNote';
import { hasRealExp, DAY, daysUntil, isoDate, nf, thRangeLabelIso } from '../utils/format';
import { UNCATEGORIZED, DRUG_CATEGORIES, categoryLabel } from '../data/categories';
import { suggestRoute } from '../data/routeSuggest';
import type { RouteType } from '../data/routes';
import type { ReqCategory } from '../data/reqCategories';

/** Pure, stateless helpers derived from AppState — no mutation, safe to call during render. */

/** `ward` is optional on Med — every drug seeded before wards existed has none. Default to
 * 'opd' rather than requiring a one-time migration write: this whole formulary was OPD-only
 * before IPD support existed, so that default is also just... correct. Always go through
 * this instead of reading `m.ward` directly. */
export function wardOf(m: Med): Ward {
  return m.ward === 'ipd' ? 'ipd' : 'opd';
}

export function wardLabel(w: Ward): string {
  return w === 'ipd' ? 'ผู้ป่วยใน (IPD)' : 'ผู้ป่วยนอก (OPD)';
}

/** Same optional-field-with-a-default pattern as wardOf() — most meds do have a substock
 * stage between the central warehouse and the shelf; only liquids/inhalers/sprays skip it. */
export function usesSubstock(m: Med): boolean {
  return !m.noSubstock;
}
/** There is something to take up to the shelf, or could be: the drug has a substock, or was set to have none while some still lay there. That rest used to be
 * out of reach (live: 9 drugs, 7 of them with an empty shelf): shown with "ย้ายขึ้นชั้นด้วย เติมหน้างาน", yet the refill and the count both left the drug out. */
export const hasSubToMove = (m: Med, curSub: number): boolean => usesSubstock(m) || curSub > 0;

/** True while a med's supply chain is flagged as temporarily broken (manufacturer delay,
 * discontinuation pending a replacement, central warehouse closed for fiscal year-end) — see
 * Med.outOfStockSince's own doc comment and startStockHold()/endStockHold() in AppContext.tsx.
 * Always go through this instead of reading `m.outOfStockSince` directly, same convention as
 * every other optional-field-with-meaning on Med (wardOf, usesSubstock, floorMinOf, ...). */
export function isOnStockHold(m: Med): boolean {
  return typeof m.outOfStockSince === 'number';
}

/** True once a med's OPD and IPD stock have been merged into one pooled record (see
 * mergeWardMeds() in AppContext.tsx and Med.binIpd in types.ts) — the real workflow for most
 * one-day-dose drugs, where IPD just pulls off the OPD shelf rather than keeping its own. */
export function isSharedMed(m: Med): boolean {
  return !!m.shared;
}

/** Whether `m` belongs under ward tab/filter `filter` — a shared med always matches every
 * filter (both wards draw from the same floor/par), everything else uses its single ward. */
export function matchesWard(m: Med, filter: 'all' | Ward): boolean {
  return filter === 'all' || isSharedMed(m) || wardOf(m) === filter;
}

/** Same optional-field-with-a-default pattern as wardOf()/usesSubstock() — every med added
 * before drug categories existed (and any doc whose stored category no longer matches the
 * fixed list in data/categories.ts) falls back to the same "ยังไม่ระบุหมวด" bucket instead of
 * silently vanishing from a category filter/group. */
export function categoryOf(m: Med): string {
  return m.category || UNCATEGORIZED;
}

/** Same optional-field-with-a-default pattern as categoryOf() above — a med with no `route` set
 * yet (every med added before this feature existed, or one genuinely never classified) reads as
 * 'other' rather than undefined, so it still lands in a visible "📦 อื่นๆ" bucket in a
 * route-grouped view instead of silently vanishing. */
export function routeOf(m: Med): RouteType {
  return m.route || 'other';
}

// Real-world follow-up: pharmacists found almost nothing actually grouped on TransferScreen on
// first use, because routeOf() above never guesses — the ENTIRE existing formulary (every med
// added before this feature existed) has no `route` set, and manually tapping through every
// drug one by one ("มานั่งปรับทีละตัว") or remembering to run the bulk-classify button in Admin
// first is exactly the friction the user then asked to remove. For DISPLAY grouping specifically
// (never for anything that writes data, and never overriding a med's own explicit `route`), this
// falls back to the SAME suggestRoute() heuristic the bulk action and the form's one-tap chip
// already use, so a drug whose name/unit/dosageForm clearly says "Vial"/"Amp"/"เม็ด" groups
// correctly the moment it's added — no admin action required. A pharmacist who disagrees with a
// specific guess still has the explicit field (MedsScreen's route chips — see data/routes.ts for
// the full list) to permanently override it, which always wins here since this only ever guesses
// when `m.route` is unset.
export function effectiveRouteOf(m: Med): RouteType {
  if (m.route) return m.route;
  return suggestRoute(m) || 'other';
}

/** `m.reqCategory` is undefined (not a guessed value) for a med whose whCode never matched a
 * row in scripts/data/warehouse-codes.csv — deliberately never guessed from dosageForm/unit
 * (see Med.reqCategory's own doc comment on why: user asked for the sheet's own category, not
 * a new heuristic). Callers that print/group by it treat undefined as its own visible bucket
 * (reqCategoryLabel(undefined) already reads "ยังไม่ระบุหมวด") rather than something to infer. */
export function reqCategoryOf(m: Med): ReqCategory | undefined {
  // Fallback: a med the old Google-Sheet requisition already listed keeps that sheet's own category until someone sets one on
  // the med itself (data/sheetMax.ts, keyed by med id) — so the 4 printed sheets are complete without writing anything to the DB.
  return m.reqCategory ?? SHEET_MAX[m.id]?.category;
}

/** Position of `m` in the old sheet's own row order (its category's "No." column), or undefined when the sheet never listed it. */
export function sheetOrderOf(m: Med): number | undefined {
  return SHEET_MAX[m.id]?.sheetNo;
}

/** The warehouse code to print for `m`: its own whCode, else the code the old sheet printed for it. */
export function requisitionCodeOf(m: Med): string | undefined {
  return m.whCode || SHEET_MAX[m.id]?.whCode || undefined;
}

/** Shelf/bin code to display for `m` when looking at it from ward `w` — the IPD-side code on
 * a shared med when `w` is 'ipd', its one `bin` otherwise (including for a shared med viewed
 * from OPD, since `bin` IS its OPD-side code). */
export function binFor(m: Med, w: Ward): string {
  return w === 'ipd' && m.binIpd ? m.binIpd : m.bin;
}

/** Every real shelf-bin code `m` actually sits in, combined into one string for a context
 * (like a pick list) that isn't tied to one ward's view — "A1" for a normal med, "A1/B2" for a
 * shared med with a genuinely distinct IPD-side spot. Bug fix: printPickList/
 * printTodayReplenishList used to pick ONE side via a ward filter that, since the OPD/IPD tab
 * UI was removed, could never actually resolve to 'ipd' any more — silently always showing the
 * OPD-side code and never mentioning a shared med's separate IPD shelf spot existed at all. */
export function binDisplayAll(m: Med): string {
  return isSharedMed(m) && m.binIpd && m.binIpd !== m.bin ? m.bin + '/' + m.binIpd : m.bin;
}

/** 50% of `parFloor` ("Max"), rounded to a nice step (1/5/10/100 depending on size) the same
 * way roundStep() rounds Max itself — a naive Math.round(parFloor*0.5) alone would give an
 * odd-looking number like 43 instead of a clean 45. Pulled out of floorMinOf() below so
 * AppContext.tsx's bulk "ตั้ง Min ทั้งหมดเป็น 50% ของ Max" admin action can compute this same
 * default EXPLICITLY for a med that already has its own hand-set floorMin — floorMinOf() itself
 * always prefers that hand-set value and would just hand it back unchanged. */
export function halfOfMaxRounded(parFloor: number): number {
  const raw = parFloor * 0.5;
  if (raw <= 0) return 0;
  const step = raw >= 500 ? 100 : raw >= 100 ? 10 : raw >= 10 ? 5 : 1;
  const rounded = Math.round(raw / step) * step;
  // Bug fix (edge case): for a tiny parFloor (1 or 2), Math.round(raw/step)*step can round
  // back UP to parFloor itself (e.g. halfOfMaxRounded(1): raw=0.5, rounds to 1) — silently
  // breaking this function's own "always strictly below a positive Max" contract that
  // suggestPar()'s min-vs-floor safety net (and AppContext.tsx's bulk "ตั้ง Min ทั้งหมดเป็น 50%
  // ของ Max" action) both rely on. Clamp to at most one below parFloor itself.
  return Math.min(rounded, parFloor - 1);
}

/** The automatic shelf Min for a Max: 50% rounded, but never 0 for a Max ≥ 1 (a stored 0 means "never flag low", so an empty shelf of a Max-1 drug must stay flagged).
 * ONE place for this rule — floorMinOf(), the bulk "Min = 50% of Max" button and the apply-suggestion fallbacks all use it. */
export function defaultFloorMin(parFloor: number): number {
  const half = halfOfMaxRounded(parFloor);
  return parFloor >= 1 ? Math.max(1, half) : half;
}

/** Real min-max par: `parFloor` is the shelf's capacity ("Max" — fill up TO this), `floorMin`
 * is the separate reorder point ("Min" — BELOW this is when it actually needs refilling).
 * Every med added before Min-Max existed has no floorMin — default it to 50% of Max (real-
 * world request: raised from the original 30%, a more conservative reorder point that flags a
 * refill sooner) rather than requiring a one-time migration write.
 * Bug fix (nonsensical Min > Max): MedsScreen's own edit form blocks SAVING a Min higher than
 * Max, but a med's Max can also change later through a completely different write path —
 * applyOnePar/applyAllSuggested ("ใช้ par ที่แนะนำ", AppContext.tsx) updates parFloor alone from
 * real usage statistics with no cross-check against the med's existing hand-set floorMin, so a
 * drug whose usage dropped (Max correctly shrinks) can leave a stale, now-too-high floorMin
 * behind — a real, observed case: "Min 400 / Max 110" on screen, which reads as permanently
 * "ต่ำกว่า Min" no matter how full the shelf actually is, and every "suggested qty to add"
 * computation downstream (HomeScreen's quick-add, TransferScreen's bump()) goes negative for it.
 * Bug fix (follow-up — clamping to exactly Max is ALSO nonsensical): the first fix here used to
 * clamp a too-high floorMin down to `m.parFloor` exactly (Math.min), so "Min 400 / Max 110"
 * rendered as "Min 110 / Max 110" — no longer *above* Max, but Min === Max is just as useless in
 * practice (the shelf would read "ต้องเติม" the instant it's not 100% full). Worse, MedsScreen's
 * edit form pre-fills its Min field from this function's return value (see its own `floorMin:
 * String(floorMinOf(m))`), so simply opening and saving that med's edit form for an unrelated
 * reason would silently BAKE that Min===Max value in as an explicit stored floorMin. A stored
 * floorMin greater than parFloor is never plausible (same as it being unset) — fall through to
 * the same 50%-of-Max default in both cases, instead of clamping to a number that's merely no
 * longer *greater* than Max. applyOnePar/applyAllSuggested separately keep the STORED floorMin
 * consistent too (closer to this same default), so this is a display-time backstop, not the only
 * fix — same "never show/compute a nonsensical derived number" rule this app already applies
 * elsewhere (daysOfStockLeft, balancePct). */
export function floorMinOf(m: Med): number {
  // A stored number (even 0 — an explicit "never flag low") is honoured. The add/edit form used to turn a
  // BLANK Min into a stored 0, which silently meant "never low"; it now leaves a blank Min unset (see
  // AppContext addMed/updateMedFull), so this default applies. The default on a Max of 1 is floored at 1:
  // halfOfMaxRounded(1) is 0 (strictly below Max) and would never flag an empty shelf.
  if (typeof m.floorMin === 'number' && m.floorMin <= m.parFloor) return m.floorMin;
  return defaultFloorMin(m.parFloor);
}

/** The shelf Min/Max of ONE day. The stored figures are the week's; a drug clearly used more on some weekdays (a clinic day) has them scaled to the working days that
 * are about to come — see utils/dayPar.ts for why and what it scored. Everything about refilling the shelf TODAY reads these; the setting itself (drug form, weekly
 * update, substock, requisition) stays on floorMinOf()/parFloor. Left at the week's figures: no clear weekday pattern, a figure locked by the team, no substock,
 * and a Max below 4 (one unit more or less is noise). */
export interface ShelfPar { min: number; max: number; /** differs from the week's figures */ byDay: boolean; /** Max brought down to what the place holds; `need` = the Min without that */ capped?: { need: number } }
/** What the shelf place of this drug holds, as far as anybody has said; more than that standing there now proves it holds more. */
export const shelfCapOf = (m: Med): number | null => (typeof m.shelfCap === 'number' && m.shelfCap > 0 ? Math.max(m.shelfCap, m.floor) : null);
export function shelfParFor(m: Med, coming: (n: number) => number[]): ShelfPar {
  const p = needParFor(m, coming), cap = shelfCapOf(m);
  if (cap === null || p.max <= cap) return p;
  // Below Min there must be room for a whole box, or the drug would be listed with nothing that fits.
  const box = m.packSize && m.packSize > 1 ? m.packSize : 1;
  return { min: p.min <= 0 ? p.min : Math.min(p.min, Math.max(1, Math.min(Math.floor(cap * HISTORY_MIN_CAP), cap - box + 1))), max: cap, byDay: p.byDay, capped: { need: p.min } };
}
/** How many busy working days a full place lasts, when that is the thing to look at: the place holds less than Max and runs out before the second working day is over.
 * Filling up every morning does not help such a drug; a larger place, or a second refill, does. */
export function smallShelfDays(m: Med): number | null {
  const p = shelfParOf(m), rate = m.peakDayP90Qty ?? parDailyRate(m);
  if (!p.capped || !(rate > 0)) return null;
  const days = p.max / rate;
  return days < 1.5 ? Math.round(days * 10) / 10 : null;
}
function needParFor(m: Med, coming: (n: number) => number[]): ShelfPar {
  const week = { min: floorMinOf(m), max: m.parFloor, byDay: false }, w = m.parLocked || !usesSubstock(m) || !(m.parFloor >= 4) ? null : dayProfileOf(m.parForecast?.wd);
  if (!w) return week;
  const forMax = dayFactor(w.p, coming(w.cover)), forMin = dayFactor(w.p, coming(MIN_WINDOW)), same = (f: number) => Math.abs(f - 1) < 0.1; // within 10 %: not worth a number that moves every day
  // One ordinary big prescription always fits, as in the week's Max. A box count that did not change stays exactly the week's figure.
  const max = same(forMax) ? m.parFloor : roundToBoxOrStep(Math.max(m.parFloor * forMax, Math.min(m.parFloor, m.peakDayP90Qty ?? 0)), m.packSize);
  // The week's Min is cut at 70 % of Max, and so is the day's when only Max comes down: a Min right under Max asks for a small refill every morning. Before a busy day the whole two-day need counts, up to 90 %.
  const need = forMin > 1 ? Math.max(week.min, m.parForecast?.min ?? 0) * forMin : week.min * forMin;
  const min = same(forMin) ? (max < week.max ? Math.min(week.min, Math.max(1, Math.floor(max * HISTORY_MIN_CAP))) : week.min) : week.min <= 0 ? week.min : Math.max(1, Math.min(roundStep(need), Math.floor(max * (forMin > 1 ? 0.9 : HISTORY_MIN_CAP))));
  return { min, max, byDay: min !== week.min || max !== week.max };
}
export const shelfParOf = (m: Med, now: number = Date.now()): ShelfPar => shelfParFor(m, (n) => comingWeekdays(isoDate(now), n));
export const shelfMinOf = (m: Med, now?: number): number => shelfParOf(m, now).min;
export const shelfMaxOf = (m: Med, now?: number): number => shelfParOf(m, now).max;
/** The most the shelf is ever filled to in a week: what a shelf count is checked against, or a shelf rightly filled for a clinic day looks like a substock count typed on the wrong tab. */
export const shelfRoomOf = (m: Med): number => Math.max(m.parFloor, ...[1, 2, 3, 4, 5].map((wd) => shelfParFor(m, (n) => plainWeekdays(wd, n)).max));
/** The first of the next two working days on which this drug is used at least a quarter more than usual: 0 = the working day the shelf is filled for now, 1 = the one after. */
export function busyDayAhead(m: Med, now: number = Date.now()): { in: 0 | 1; weekday: number } | null {
  const w = m.parLocked || !usesSubstock(m) ? null : dayProfileOf(m.parForecast?.wd);
  if (!w) return null;
  const next = comingWeekdays(isoDate(now), 2), i = next.findIndex((wd) => w.p[wd - 1]! >= 1.25);
  return i < 0 ? null : { in: i as 0 | 1, weekday: next[i]! };
}

/** Hospital requisition rhythm (told by the owner, 2026-12): a normal round every 14 days, and the central warehouse delivers about 7 days
 * after the request is sent. With par = 21 days of cover the stock of a normally-used drug is ~half of par at request time and keeps falling
 * until the delivery lands, so a plain "% of par" cannot tell a normal cycle from a real shortage on its own — see isBelowSubMin()/
 * isAwaitingDelivery(). */
/** The Min that "ตั้ง Min ตามอัตราการใช้จริง" writes. suggestPar()'s Min is sized against the SUGGESTED Max; on its own it could land at or above the drug's
 * current Max (floorMinOf() then ignores it), so it is kept strictly below. Shared by the button's count and the action itself. */
export const minFromSuggestion = (m: Med, sugMin: number): number => (sugMin < m.parFloor || m.parFloor <= 1 ? sugMin : defaultFloorMin(m.parFloor));

export const WH_ROUND_DAYS = 14;
export const WH_LEAD_DAYS = 7;
/** Default substock Min as a fraction of par for a drug without usage history: ≈ lead time (7 d) + ~3–4 days safety, out of a par of 21 d × the
 * volatility buffer par already carries (≈ 1.2–1.3) → about 40%. Per-drug override: Med.subMin. */
export const SUB_MIN_FRACTION = 0.4;
/** Days the substock Min covers: the 7-day wait for a delivery + 3 spare (of the 24 the Max covers, the other 14 are the requisition round). */
export const SUB_MIN_DAYS = WH_LEAD_DAYS + 3;
/** A usage-based substock Min never goes above this share of par: closer to par it would read "ต่ำกว่า Min" right after a delivery. */
export const SUB_MIN_CAP = 0.6;

/** "Min" of the substock stage (see Med.subMin): a stored number ≤ parSub is honoured; otherwise what SUB_MIN_DAYS of busy use take (from the HOSxP
 * history), or SUB_MIN_FRACTION (40%) of parSub while a drug has no such history. Never 0 for a par ≥ 1 (an empty substock is always below Min). */
export function subMinOf(m: Med): number {
  if (typeof m.subMin === 'number' && m.subMin <= m.parSub) return m.subMin;
  const busy = m.demandP95ByWindow?.[Math.round(SUB_MIN_DAYS * 5 / 7) - 1];
  if (usesSubstock(m) && m.parSub > 0 && m.used30 > 0 && busy != null) {
    const use = Math.min(roundStep(Math.max(busy, parDailyRate(m) * (WEEKDAYS_PER_30_DAYS / 30) * SUB_MIN_DAYS)), Math.floor(m.parSub * SUB_MIN_CAP));
    return Math.max(1, Math.min(m.parSub - 1, Math.max(use, m.parFloor > 0 ? floorMinOf(m) : 0)));
  }
  const raw = (m.parSub || 0) * SUB_MIN_FRACTION;
  if (raw <= 0) return 0;
  const step = raw >= 500 ? 100 : raw >= 100 ? 10 : raw >= 10 ? 5 : 1;
  const half = Math.min(Math.round(raw / step) * step, m.parSub - 1); // strictly below a positive par
  // Never below the shelf's own Min (live audit: 8 lumpy drugs had a substock Min under the shelf Min — the substock could look "fine" while it
  // could not even cover the next shelf refill). Still strictly below par.
  const shelfMin = usesSubstock(m) && m.parFloor > 0 ? floorMinOf(m) : 0;
  const v = Math.min(m.parSub - 1, Math.max(half, shelfMin));
  return m.parSub >= 1 ? Math.max(1, v) : v;
}

/** Substock has dropped below its Min. Only for a med that really has a substock stage, a par, and is not on a supplier stock-hold (nothing to
 * requisition while the warehouse itself has none). Whether it is ALSO already on its way is isAwaitingDelivery()'s job. */
export function isBelowSubMin(m: Med, curSub: number): boolean {
  return usesSubstock(m) && m.parSub > 0 && !isOnStockHold(m) && subSupplyOf(m, curSub) < subMinOf(m);
}

/** The drug was on the last printed requisition (qty > 0) less than WH_LEAD_DAYS (+2 days of slack) ago — the delivery is still expected, so
 * "below Min" is the NORMAL state of waiting for it, not a reason to prepare an emergency requisition. After that window it is overdue →
 * back to 🚨. */
export function isAwaitingDelivery(requestedAt: number | undefined, now: number, leadDays: number = WH_LEAD_DAYS): boolean {
  return typeof requestedAt === 'number' && now - requestedAt >= 0 && now - requestedAt < (leadDays + 2) * DAY;
}

/** Measured warehouse delivery lead time (days from handing the requisition over to the first receipt), from the last ≤ 12 rounds. */
export interface WhLeadStats { n: number; avg: number; p90: number; max: number }
export function whLeadStatsOf(samples: number[]): WhLeadStats | null {
  const xs = samples.filter((x) => Number.isFinite(x) && x > 0 && x <= 60).sort((a, b) => a - b);
  if (!xs.length) return null;
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
  const p90 = xs[Math.max(0, Math.ceil(0.9 * xs.length) - 1)]!;
  return { n: xs.length, avg: Math.round(avg * 10) / 10, p90, max: xs[xs.length - 1]! };
}
/** The delivery window the app should use: the measured p90 once there are ≥ 3 samples (a slow delivery must not be called "overdue" while it is
 * normal for this warehouse), otherwise the told-by-the-owner 7 days. */
export function whLeadDaysOf(stats: WhLeadStats | null): number {
  return stats && stats.n >= 3 ? Math.max(1, Math.ceil(stats.p90)) : WH_LEAD_DAYS;
}
/** What "par covers N days" should be for this rhythm: one full review period + the slow-delivery lead (p90), so a late truck does not empty the shelf. */
export function recommendedSubCoverDays(roundDays: number, stats: WhLeadStats | null): number {
  return roundDays + whLeadDaysOf(stats);
}

/** One drug's line on the latest printed requisition: asked, received since, still owed by the warehouse. `sentOn`: see WhRequestDates. */
export interface WhRequestLine { printedAt: number; sentOn?: string | undefined; qty: number; received: number }
const isDay = (d: string | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
/** When the warehouse's time started: the day the sheet was handed over, or the moment it was printed as long as nobody has recorded that day. */
export const whSince = (r: { printedAt: number; sentOn?: string | undefined }): number => (isDay(r.sentOn) ? Date.parse(r.sentOn + 'T07:00:00+07:00') : r.printedAt);
export const whOutstanding = (r: WhRequestLine | undefined): number => (r ? Math.max(0, r.qty - r.received) : 0);
/** The categories with no sheet yet for the round the calendar is in. */
export const reqCatsLeft = (rounds: Partial<Record<string, { period: string }>>, todayIso: string) => { const key = roundKeyOn(todayIso); return REQ_CATEGORIES.filter((c) => (rounds[c.id]?.period ?? '') < key); };
/** Still owed AND the delivery window (WH_LEAD_DAYS + 2) has passed → time to chase the warehouse. Never for a sheet nobody knows the sending day of: "late" would be a guess. */
export function isDeliveryOverdue(r: WhRequestLine | undefined, now: number, leadDays: number = WH_LEAD_DAYS): boolean {
  return !!r && r.sentOn !== SENT_UNKNOWN && whOutstanding(r) > 0 && now - whSince(r) >= (leadDays + 2) * DAY;
}
/** Waiting for a delivery that is not yet due: something is still owed and we are inside the window. A fully received request is NOT awaited. */
export function isAwaitingRequest(r: WhRequestLine | undefined, now: number, leadDays: number = WH_LEAD_DAYS): boolean {
  return !!r && whOutstanding(r) > 0 && isAwaitingDelivery(whSince(r), now, leadDays);
}

/** Before a gap with no refill (Saturday–Sunday, or any holiday the staff know of) a shelf must hold enough to last until the next working day —
 * but "refill only when below Min" leaves a shelf that is merely half full on Friday to run dry over the weekend. Simulated (synthetic steady demand,
 * Max ≈ 3 days): shelf empty on 3.9% of days with refill-below-Min, 0.0% when everything under 85% of Max is topped up on Friday, for ~0.8 extra
 * refills per drug per week; a weekend-heavy drug goes 14.4% → 8.4% (Max 4 days: 7.1% → 1.2%). 85% is that tested level. */
export const PRE_GAP_TOPUP_FRACTION = 0.85;
/** The shelf level below which a pre-gap refill is suggested (the whole shortfall to Max is then refilled). */
export function preGapLevelOf(m: Med): number {
  return Math.ceil(shelfMaxOf(m) * PRE_GAP_TOPUP_FRACTION);
}
/** "เติมก่อนหยุด": a drug with a substock stage that is not on a supplier hold and whose shelf is under the pre-gap level (includes everything already below Min). */
export function needsPreGapTopUp(m: Med): boolean {
  return usesSubstock(m) && !isOnStockHold(m) && m.parFloor > 0 && m.floor < preGapLevelOf(m);
}
/** The last working day before a gap: Friday, or the eve of a national holiday. Special holidays are not known; the chip is available
 * every day for those. */
export function isPreGapDay(now: number): boolean {
  return isWorkingDay(isoDate(now)) && !isWorkingDay(isoDate(now + DAY));
}

/** A shelf already at/below half of its own reorder point (Min) — not just "below Min" in
 * general, but genuinely close to running out. Used to split "ต่ำกว่า Min" (needs refilling
 * at some point today/this week) from "เร่งด่วนวันนี้" (needs refilling before anything else) on
 * TransferScreen, so a short-staffed team can knock out just the truly urgent subset on a busy
 * day instead of either doing everything below Min at once or guessing which ones matter most.
 * Same threshold DeficitBadge's `urgent` prop already used inline — pulled out here so the
 * chip filter and the badge agree on one definition.
 * Always one of the drugs below Min: an empty shelf with no Max set yet (Min 0) is not "urgent" — 8 such drugs stood in the list on 26 Dec 2026. */
export function isUrgentLow(m: Med): boolean {
  const min = shelfMinOf(m);
  return m.floor < min && m.floor <= min * 0.5;
}

/** Whether `m` belongs on the "ควรเบิกจากคลังใหญ่" central-warehouse request — same rule
 * printWarehouseRequestList() (AppContext.tsx) and ReceiveScreen's needsReceive list use, and
 * why: a med with a real substock stage is judged against substock/parSub; one without
 * (noSubstock — see usesSubstock()) has no substock number to be low in, so its shelf
 * (floor/parFloor) stands in for it instead — its shelf effectively IS its substock for
 * requisitioning purposes (see suggestPar()'s doc comment). Pulled out as one function so the
 * print sheet, the on-screen list, and any summary count (HomeScreen) can't drift apart on the
 * definition of "needs requesting". `curSub` is the caller's already-computed subQty(state, m.id)
 * — passed in rather than recomputed here so this stays a pure, state-independent function.
 * Real-world request: a med flagged isOnStockHold() (manufacturer delay/discontinuation,
 * warehouse closed for fiscal year-end) never belongs on this list — nothing a requisition can
 * do gets it back on the shelf until supply itself resumes, so requesting it over and over is
 * pure noise that also buries the requests that CAN actually be fulfilled today. */
/** A med whose floor reads 0 but that the hospital normally stocks (it has a Max, or recent use) and that nobody has
 * counted TODAY. A 0 in the app is often an artefact (a HOSxP deduction larger than the recorded floor clamps at 0), so it
 * should be physically checked before anyone trusts it. Counting it today (even to confirm 0) clears the flag. */
export function needsZeroFloorCheck(m: Med, now: number = Date.now()): boolean {
  if (!m.active || isOnStockHold(m) || m.floor !== 0) return false;
  if (!(m.parFloor > 0 || m.used30 > 0)) return false;
  const last = m.lastCountTs;
  if (typeof last === 'number' && isFinite(last) && new Date(last + 7 * 3600000).toISOString().slice(0, 10) === new Date(now + 7 * 3600000).toISOString().slice(0, 10)) return false;
  return true;
}

/** Stock sitting on the shelf ABOVE its Max (live data: 75 of 212 substock drugs hold > 1.5× Max there — counts recorded the whole stock on the floor and
 * left the substock at 0). The shelf cannot refill itself from that surplus, but it is real stock that will feed the shelf the moment it drops below Min, so
 * for every "does the central warehouse need to send more?" question it counts as substock supply. Without it a drug with 187 days on the shelf and an empty
 * substock was requested at full par and flagged 🚨 "prepare an emergency requisition". 0 for a drug with no substock stage or no shelf Max. */
export function shelfSurplus(m: Med): number {
  return usesSubstock(m) && m.parFloor > 0 ? Math.max(0, m.floor - m.parFloor) : 0;
}
/** What the warehouse request must be judged against: the substock balance plus the shelf surplus. */
export function subSupplyOf(m: Med, curSub: number): number {
  return curSub + shelfSurplus(m);
}

export function needsWarehouseRequest(m: Med, curSub: number): boolean {
  if (isOnStockHold(m)) return false;
  return usesSubstock(m) ? subSupplyOf(m, curSub) < m.parSub : m.floor + curSub < m.parFloor;
}

/** ISO date (YYYY-MM-DD) of the most recent 'reconcile_hosxp' transaction, or null if there
 * isn't one in `txs` at all (a brand-new deployment, or one that's never used "นำเข้า HOSxP" —
 * see ReconcileScreen). `txs` is expected already sorted newest-first (the same order the
 * live onSnapshot query — AppContext.tsx — already delivers it in), so this is just the first
 * match, not a full scan-and-compare. Used to show "ยังไม่ได้ตัดยอด HOSxP วันนี้" on HomeScreen —
 * a real, recurring risk for a short-staffed team: skip a day's reconcile and the app's floor
 * numbers silently drift from what's actually on the shelf, with nothing else to catch it. */
export function lastReconcileDateIso(txs: Tx[]): string | null {
  const ts = liveReconcileRows(txs).reduce((a, r) => Math.max(a, r.ts), 0);
  return ts ? isoDate(ts) : null;
}

/** The 'reconcile_hosxp' rows that are still IN EFFECT, in the order given (newest first). "ย้อนการตัดยอด HOSxP" does not delete anything (txs are
 * append-only): it writes a reversal row (positive qty + NEGATIVE reportedQty) for the same drug and covered range. Counting that row — or the original it
 * cancelled — as "a reconcile happened" made the app and the LINE reminder believe a day/range was accounted for right after it was undone. */
export function liveReconcileRows(txs: readonly Tx[]): Tx[] {
  const undone = undoneCuts(txs);
  return txs.filter((t) => t.type === 'reconcile_hosxp' && !isCutReversal(t) && !undone.has(t));
}

/** On a refill that was entered only when the HOSxP file showed the shelf had been too low. */
export const LATE_REFILL_REASON = 'ลงย้อนหลังตอนตัดยอด HOSxP';
/** Reason on the 'reconcile_hosxp' row of a drug whose shelf was counted AFTER the days the file covers: the count already excludes what was dispensed, so
 * the shelf is left alone (qty 0) and only the dispensed amount (reportedQty) is kept for the usage statistics. Not a shortage. scripts/recompute-usage-stats.mjs keeps its own copy. */
export const COUNTED_AFTER_REASON = 'นับหลังช่วงของไฟล์ — ไม่ตัดซ้ำ';
/** Was the shelf counted on a later day than the last day this file covers (Bangkok time)? A count made DURING the range cannot be told apart, so it stays false. */
export function countedAfterRange(lastCountTs: number | null | undefined, coveredToIso: string): boolean {
  if (typeof lastCountTs !== 'number' || !coveredToIso) return false;
  return lastCountTs >= new Date(coveredToIso + 'T00:00:00+07:00').getTime() + DAY;
}

/** A shelf count that ADDED stock shortly before a refill of about the same size is recorded: the units were very likely already on the shelf when it was
 * counted, so recording the refill as well puts them in twice. Live data (three months): 11 of 1,352 refills — rare enough to ask. (Receipts: utils/countedGoods.ts.)
 * Returns the count, or null. Quiet once a refill followed the count (the question was already answered), and for a cancelled count. */
export function countLikelyIncludes(txs: readonly Tx[], cancelled: ReadonlySet<string>, medId: string, qty: number, now: number = Date.now()): Tx | null {
  let last: Tx | null = null;
  for (const t of txs) if (t.type === 'count' && t.medId === medId && t.loc !== 'substock' && t.ts <= now && !cancelled.has(t.id) && !t.reason?.startsWith('↩') && (!last || t.ts > last.ts)) last = t;
  if (!last || qty <= 0 || last.qty < qty * 0.9) return null;
  if (now - last.ts > 2 * 3600000) return null;
  if (txs.some((t) => t.type === 'transfer_to_floor' && t.medId === medId && t.ts > last!.ts && !cancelled.has(t.id))) return null;
  return last;
}

export interface PairCount { med: Med; /** units the shelf count was above the app; 0 or less = only HOSxP's figure says something came from the substock */ over: number; /** units probably taken from substock without being recorded, never more than substock shows; 0 = the app has none there at all */ taken: number }
/** Shelf counted HIGHER than the app, or HOSxP dispensed more than the app had there → the extra usually came out of substock without a refill being recorded, so the app's substock is now too high. Live data,
 * three months: 534 such counts, only 168 had the substock counted within three days. Lists drugs whose latest shelf count (in the recent feed) was over and
 * whose substock has not been counted since; small differences (under a fifth of the shelf Max) are ignored. A substock the app has at 0 is asked for as well: what the
 * shelf had too much of was delivered without being recorded, and the rest of that delivery lies there. */
export function subToPairCount(meds: readonly Med[], txs: readonly Tx[], cancelled: ReadonlySet<string>, subOf: (id: MedId) => number): PairCount[] {
  const last = new Map<string, Tx>();
  for (const t of txs) if (t.type === 'count' && t.medId && t.loc !== 'substock' && !cancelled.has(t.id) && !t.reason?.startsWith('↩') && t.ts > (last.get(t.medId)?.ts ?? 0)) last.set(t.medId, t);
  // Dispensed beyond the app's shelf between the two latest counts: also came from the substock. The stored figure is written at night, so a count made right
  // after the deduction found it missing and the hint left too much in the substock.
  const liveShort = new Map<string, number>();
  const prev = new Map<string, number>();
  for (const t of txs) if (t.type === 'count' && t.medId && t.loc !== 'substock' && !cancelled.has(t.id) && !t.reason?.startsWith('↩') && t.ts < last.get(t.medId)!.ts) prev.set(t.medId, Math.max(prev.get(t.medId) ?? 0, t.ts));
  const byId = new Map(meds.map((m) => [m.id as string, m]));
  for (const t of liveReconcileRows(txs)) {
    const c = t.medId ? last.get(t.medId) : undefined, m = t.medId ? byId.get(t.medId) : undefined, short = (t.reportedQty ?? -t.qty) + t.qty;
    if (!c || !m || short <= 0 || t.reason === COUNTED_AFTER_REASON || t.ts >= c.ts || t.ts <= (prev.get(m.id) ?? 0) || c.ts - t.ts > 14 * DAY) continue;
    if ((m.shortQty14 ?? 0) > 0 && m.shortLastTs! < c.ts && isoDate(t.ts) <= isoDate(m.shortLastTs!)) continue; // already in the stored figure
    liveShort.set(m.id, (liveShort.get(m.id) ?? 0) + short);
  }
  const out: PairCount[] = [];
  for (const m of meds) {
    const c = last.get(m.id);
    if (!c || !m.active || !usesSubstock(m) || (m.lastSubCountTs ?? 0) > c.ts - 3600000) continue; // counted together, substock first
    const inSub = Math.max(0, subOf(m.id));
    const short = ((m.shortLastTs ?? 0) < c.ts ? m.shortQty14 ?? 0 : 0) + (liveShort.get(m.id) ?? 0);
    if (c.qty + short < Math.max(1, m.parFloor * 0.2)) continue;
    // Counted as the app had it, or less: what HOSxP dispensed beyond the app's shelf came from somewhere all the same (an empty shelf after a refill nobody entered).
    if (c.qty <= 0 && (inSub <= 0 || !c.note?.includes(COUNTED_TAG))) continue;
    out.push({ med: m, over: c.qty, taken: Math.min(inSub, c.qty + short) });
  }
  return out.sort((a, b) => b.taken * b.med.price - a.taken * a.med.price || a.med.name.localeCompare(b.med.name, 'th'));
}

/** Stock that will sit for this many working days (~4 months) can expire before it is used. */
export const SLOW_STOCK_DAYS = 90;
/** Is the expiry worth writing down? The owner's rule (Nov 2026): lot and expiry stay optional because the ward is short of hands — fill them for drugs that
 * move slowly. Slow = what is on hand lasts SLOW_STOCK_DAYS, or nothing was dispensed in 30 days. */
export function expiryMatters(m: Med, onHand: number): boolean {
  const rate = dailyUsageRate(m);
  return !(rate > 0) || onHand / rate >= SLOW_STOCK_DAYS;
}
/** Substock whose expiry nobody knows (no date, or a count's placeholder), and how much of it is slow stock — the part worth chasing. */
export function unknownExpiry(meds: readonly Med[], lots: readonly Lot[]): { lots: number; total: number; value: number; slow: number } {
  const byId = new Map(meds.filter((m) => m.active).map((m) => [m.id as string, m]));
  const onHand = new Map<string, number>();
  for (const l of lots) if (l.qty > 0) onHand.set(l.medId, (onHand.get(l.medId) ?? 0) + l.qty);
  const out = { lots: 0, total: 0, value: 0, slow: 0 };
  for (const l of lots) {
    const m = byId.get(l.medId);
    if (!m || !(l.qty > 0)) continue;
    out.total++;
    if (hasRealExp(l.exp)) continue;
    out.lots++; out.value += l.qty * m.price;
    if (expiryMatters(m, m.floor + (onHand.get(l.medId) ?? 0))) out.slow++;
  }
  return out;
}

export interface ShelfShortage { days: number; qty: number }
/** Counting before this many days would flag a one-off (a late refill entry); from two days on the shelf number itself is wrong. */
export const COUNT_FIRST_MIN_DAYS = 2;
/** Drugs whose shelf number in the app has proved too low: HOSxP dispensed more than the app had there (reported > deducted) on one or more days since
 * the last floor count. Live data, 14–23 Dec 2026: 97 drugs, 52 of them on three days or more — while "ยอด 0" flagged only the ones sitting at exactly 0.
 * Two sources: the 14-day figures the nightly job stores on the med, plus the recent-activity feed for days after them, so a file attached this morning
 * counts at once. A new floor count clears a drug immediately. */
export function shelfShortages(meds: readonly Med[], txs: readonly Tx[]): Map<string, ShelfShortage> {
  const fresh = new Map<string, Map<string, number>>(); // medId → day → units short
  const byId = new Map(meds.map((m) => [m.id as string, m]));
  const storedFor = (m: Med) => ((m.shortDays14 ?? 0) > 0 && (m.shortLastTs ?? 0) > (m.lastCountTs ?? 0) ? m : null);
  for (const t of liveReconcileRows(txs)) {
    const m = t.medId ? byId.get(t.medId) : undefined;
    const short = (t.reportedQty ?? -t.qty) + t.qty;
    if (!m || short <= 0 || t.reason === COUNTED_AFTER_REASON || t.ts <= (m.lastCountTs ?? 0)) continue;
    const st = storedFor(m);
    if (st && isoDate(t.ts) <= isoDate(st.shortLastTs!)) continue; // already in the stored figures
    const days = fresh.get(m.id) ?? new Map<string, number>();
    days.set(isoDate(t.ts), (days.get(isoDate(t.ts)) ?? 0) + short);
    fresh.set(m.id, days);
  }
  const out = new Map<string, ShelfShortage>();
  for (const m of meds) {
    if (!m.active) continue;
    const st = storedFor(m); const live = fresh.get(m.id);
    const days = (st?.shortDays14 ?? 0) + (live?.size ?? 0);
    if (days > 0) out.set(m.id, { days, qty: (st?.shortQty14 ?? 0) + [...(live?.values() ?? [])].reduce((a, b) => a + b, 0) });
  }
  return out;
}
/** How many of the drugs in use have a shelf number that agrees with what HOSxP dispensed (no shortage since the last count). */
export function shelfAccuracy(meds: readonly Med[], short: ReadonlyMap<string, ShelfShortage>): { used: number; wrong: number; pct: number | null } {
  const used = meds.filter((m) => m.active && m.used30 > 0);
  const wrong = used.filter((m) => short.has(m.id)).length;
  return { used: used.length, wrong, pct: used.length ? Math.round((1 - wrong / used.length) * 100) : null };
}
/** Nothing but a count puts this shelf right. A forgotten refill is entered with the next HOSxP file (ticked on its row before the deduction) as long as the app's substock has
 * the units; a drug without a substock, or with none left in the app, came in without being recorded. Live, 20 working days: 51 drugs, 265 of 678 short lines. */
export const onlyCountHelps = (m: Med, curSub: number): boolean => !usesSubstock(m) || curSub <= 0;
/** Proved too low on two days or more. Those only a count can help come first, then the most days: of the short lines nothing else would put right, twenty counts in
 * this order reach 126 of 179, by days alone 60. */
export const countFirstIds = (meds: readonly Med[], short: ReadonlyMap<string, ShelfShortage>, subOf: (id: MedId) => number): string[] => meds
  .flatMap((m) => { const v = short.get(m.id); return v && v.days >= COUNT_FIRST_MIN_DAYS ? [{ id: m.id as string, v, only: Number(onlyCountHelps(m, subOf(m.id))) }] : []; })
  .sort((a, b) => b.only - a.only || b.v.days - a.v.days || b.v.qty - a.v.qty).map((x) => x.id);
/** Shelf counts to do in a day, about 15 minutes. */
export const COUNT_GOAL = 10;
/** Every drug whose shelf number should not be trusted, each once: proved too low (countFirstIds, worst first), then shelves standing at 0 that nobody has
 * confirmed in the last week. The two lists used to be shown side by side although 56 of their drugs were the same. */
export function countTodoIds(meds: readonly Med[], short: ReadonlyMap<string, ShelfShortage>, subOf: (id: MedId) => number, now: number = Date.now()): string[] {
  const first = countFirstIds(meds, short, subOf);
  const seen = new Set(first);
  return [...first, ...meds.filter((m) => !seen.has(m.id) && needsZeroFloorCheck(m, now) && !(typeof m.lastCountTs === 'number' && now - m.lastCountTs < 7 * DAY))
    .sort((a, b) => b.used30 - a.used30 || a.name.localeCompare(b.name, 'th')).map((m) => m.id as string)];
}
/** One walk: the first `n` of a worst-first list, put in the order the shelves are walked. */
export function countBatch(meds: readonly Med[], worstFirst: readonly string[], n: number = COUNT_GOAL): string[] {
  const byId = new Map(meds.map((m) => [m.id as string, m]));
  return worstFirst.slice(0, n).flatMap((id) => byId.get(id) ?? []).sort((a, b) => binCompare(binDisplayAll(a), binDisplayAll(b)) || a.name.localeCompare(b.name, 'th')).map((m) => m.id as string);
}
/** Refilled, yet by the app still under Min although the substock has more: either the shelf holds more than the app knows, or more should go up, and whoever stands
 * there now can tell. Live, 35 days: 232 of 559 refills ended so; 37 % of those could not cover what was dispensed within 5 days, against 1 % of the others. */
export const stillBelowMin = (m: Med, curSub: number, now: number): boolean => m.floor < shelfMinOf(m, now) && curSub > 0 && !(typeof m.lastCountTs === 'number' && now - m.lastCountTs < 12 * 3600000);
/** Below Min split by what can be done about it right now. A number that is not to be believed is counted before anything else: with none in the substock either, the
 * drug used to be sent on to the requisition as used up (live: 37 of the 50 there), and a full Max of goods that were on the shelf would have been asked for. */
export function refillSplit(meds: readonly Med[], doubtful: ReadonlySet<string>, subOf: (id: MedId) => number): { ready: Med[]; countFirst: Med[]; noStock: Med[] } {
  const out = { ready: [] as Med[], countFirst: [] as Med[], noStock: [] as Med[] };
  for (const m of meds) {
    if (!m.active || !hasSubToMove(m, subOf(m.id)) || isOnStockHold(m) || !(m.floor < shelfMinOf(m))) continue;
    (doubtful.has(m.id) ? out.countFirst : subOf(m.id) <= 0 ? out.noStock : out.ready).push(m);
  }
  return out;
}

/** ISO date (YYYY-MM-DD) of the LAST REAL DISPENSING DAY the most recent 'reconcile_hosxp' tx
 * actually covers — Tx.coveredTo when set (a multi-day catch-up file, e.g. a Monday file
 * covering Fri-Sat-Sun), falling back to isoDate(last.ts) for an old tx row from before
 * coveredFrom/coveredTo existed (where the tx's own ts IS the single day it covers).
 * Deliberately NOT the same as lastReconcileDateIso() above, which answers "was a reconcile
 * COMMITTED today" (ts-based) — this answers "what's the latest day already ACCOUNTED FOR,"
 * the number ReconcileScreen/commitReconcile need to (1) default hosxpCoveredFrom to pick up
 * exactly where the last file left off instead of a blind "yesterday" that silently drops a
 * Fri/Sat catch-up range, and (2) warn before a NEW file's covered range leaves a gap or
 * overlaps what's already been accounted for. See their own doc comments (AppContext.tsx). */
export function lastReconcileCoveredToIso(txs: Tx[]): string | null {
  // an undone reconcile must not count as "already accounted for"; a row whose covered day predates the app (see APP_LIVE_FROM_ISO) is not real coverage either
  // The NEWEST day, not the day of the row entered last: when a missing older file is attached afterwards, everything up to the newer file is still done
  // (taking the last entry brought the "not attached yet" banner back and switched the overlap warning off).
  let last: string | null = null;
  for (const r of liveReconcileRows(txs)) {
    const day = r.coveredTo || isoDate(r.ts);
    if (isPlausibleCoveredDay(day) && (last === null || day > last)) last = day;
  }
  return last;
}

/** The app's first release (CHANGELOG 1.0.0). No HOSxP file can have been reconciled in it before this day, so an older covered date is a
 * mistake (e.g. a file stating Buddhist year 2555 read as 2012) — it must never make the app claim thousands of "missing" working days. */
export const APP_LIVE_FROM_ISO = '2026-08-25';
export function isPlausibleCoveredDay(iso: string | null | undefined): iso is string {
  return !!iso && iso >= APP_LIVE_FROM_ISO;
}

// Bug fix (perf): subQty() used to do a full linear scan of state.lots on every call — called
// 2-4x per rendered row across HomeScreen/TransferScreen/MedsScreen/AdjustScreen (and several
// more places in AppContext.tsx/ReportScreen), this made every list render O(meds × lots): at
// this hospital's real scale (~580 meds, likely 1000+ lots), on the order of a million+
// array-scan iterations per render — genuinely perceptible jank on a ward tablet, not a
// theoretical inefficiency. state.lots gets a fresh array reference only when Firestore's
// onSnapshot listener actually delivers new lot data (see AppContext.tsx's setState calls), so a
// WeakMap keyed on that reference gives each render's lots array a build-once, O(1)-lookup-after
// index without needing every one of subQty's ~15 call sites (several outside AppContext.tsx
// entirely) to thread a memoized map through themselves.
const subQtyIndexCache = new WeakMap<Lot[], Map<string, number>>();
function subQtyIndex(lots: Lot[]): Map<string, number> {
  let idx = subQtyIndexCache.get(lots);
  if (!idx) {
    idx = new Map<string, number>();
    for (const l of lots) idx.set(l.medId, (idx.get(l.medId) ?? 0) + l.qty);
    subQtyIndexCache.set(lots, idx);
  }
  return idx;
}
export function subQty(state: AppState, medId: MedId): number {
  return subQtyIndex(state.lots).get(medId) ?? 0;
}

export interface UsageAnomaly { med: Med; changePct: number; direction: 'up' | 'down' }

/** Flags a drug whose usage rate this 30-day window (used30) has swung sharply from the
 * previous one (usedPrev30) — a real, cheap "smart insight" computed entirely from data
 * already synced (recomputeUsageStats), no AI API or network call needed.
 * A genuine ±40%+ swing is worth a pharmacist's attention either direction: up could mean a
 * real outbreak/seasonal spike (par needs raising before it runs out), down could mean a
 * protocol changed or dispensing moved elsewhere (par is now oversized, tying up shelf space
 * and expiry risk for no reason). Requires a real previous-period baseline (usedPrev30 > 0) —
 * a drug with nothing to compare against isn't an "anomaly", it's just new/rare usage data,
 * and flagging it would just be noise.
 */
export function usageAnomalies(meds: Med[], threshold = 0.4): UsageAnomaly[] {
  return meds
    .filter((m) => m.active && m.usedPrev30 > 0)
    .map((m) => ({ med: m, changePct: (m.used30 - m.usedPrev30) / m.usedPrev30 }))
    .filter((x) => Math.abs(x.changePct) >= threshold)
    .map((x) => ({ med: x.med, changePct: x.changePct, direction: (x.changePct > 0 ? 'up' : 'down') as 'up' | 'down' }))
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
}

/** Entries where something was not as it should be: goods lost, handed back or adjusted, a count that did not match, a HOSxP line the shelf could not cover. An
 * ordinary deduction is none (it made "หมวดยาที่มีรายการผิดปกติบ่อย" a list of what is dispensed most: live, 147 of 232 rows), nor is a count that matched, nor
 * anything that was cancelled together with the row that cancels it. */
export function discrepancyRows(txs: readonly Tx[]): Tx[] {
  const off = new Set([...txs.flatMap((t) => (isReversalReason(t.reason) ? [reversalTargetId(t.note)] : [])), ...cancelledReturnRows(txs)]), cuts = new Set(liveReconcileRows(txs));
  return txs.filter((t) => !isReversalReason(t.reason) && !off.has(t.id) && (t.type === 'reconcile_hosxp'
    ? cuts.has(t) && t.reason !== COUNTED_AFTER_REASON && (t.reportedQty ?? -t.qty) > -t.qty
    : t.type !== 'count' || t.qty !== 0));
}

export interface CategoryDiscAgg { category: string; count: number; byType: Partial<Record<TxType, number>> }

/** Real-world request: "หมวดไหนเสียบ่อยผิดปกติ (อาจบ่งชี้ปัญหา process ไม่ใช่แค่สุ่ม)" — the
 * Discrepancy log (ReportScreen's "disc" tab) already lists every adjust/return/damaged/expired/
 * count/reconcile_hosxp row, but only as a flat, user-filtered list — nothing summed it up by
 * drug category to surface a pattern a reader skimming one row at a time would never notice.
 * `rows` should be the discrepancy-type rows BEFORE the user's own type/search filter (this is a
 * pattern-insight over the whole recent dataset, not whatever slice they currently have picked),
 * same "pure aggregation, caller decides the input range" shape as dispensedReport (utils). A row's medId is trusted when present; an untagged older row only gets attributed by
 * name when that name is unambiguous (no live twin) — same "incomplete-but-correct beats
 * complete-but-wrong" disambiguation fetchStockAsOf (AppContext.tsx) already uses, rather than
 * risk crediting the wrong category when two active meds share a name (see Ward/wardOf). */
export function discrepancyByCategory(rows: Tx[], meds: Med[]): CategoryDiscAgg[] {
  const medById = new Map(meds.map((m) => [m.id, m]));
  const medsByName = new Map<string, Med[]>();
  for (const m of meds) {
    const arr = medsByName.get(m.name) || [];
    arr.push(m);
    medsByName.set(m.name, arr);
  }
  const byCat = new Map<string, CategoryDiscAgg>();
  for (const x of rows) {
    let med = x.medId ? medById.get(asMedId(x.medId)) : undefined;
    if (!med) {
      const candidates = medsByName.get(x.name);
      if (candidates && candidates.length === 1) med = candidates[0];
    }
    if (!med) continue;
    const category = categoryOf(med);
    const cur = byCat.get(category) || { category, count: 0, byType: {} };
    cur.count += 1;
    cur.byType[x.type] = (cur.byType[x.type] || 0) + 1;
    byCat.set(category, cur);
  }
  return Array.from(byCat.values()).sort((a, b) => b.count - a.count);
}

// Shared with AdjustScreen's reason chips via utils/returnReasons.ts (one source: must stay byte-identical to the stored reason).

export interface AdrReturnAgg { medId: string; medName: string; count: number; totalQty: number; lastTs: number }

/** Real-world request: "ควรมีข้อมูลอะไรอีกครับที่ควรเก็บข้อมูลแล้วสามารถดึงรายงานมาวิเคราห์ผลได้" —
 * tracing the data lifecycle found the return-reason picker (AdjustScreen) already writes a
 * structured ADR/side-effect reason onto every return-type Tx and DrugReturnRecord, but nothing
 * anywhere ever reads it back out. A single ADR return can be one patient's one-off reaction: not
 * useful signal. The SAME drug showing up 2+ times is a different story — possibly a batch/lot
 * problem, a formulation a lot of patients can't tolerate, or a prescribing pattern worth a
 * pharmacist's attention — and today nothing on any report screen would ever surface that, since
 * the "returns" tab only prints `reason` as small per-row inline text with no aggregation.
 * `rows` takes the same "caller already decided the input range/type, this never re-filters by
 * date" shape as discrepancyByCategory above (ReportScreen passes the same `discAllTyped`), and
 * reuses its exact medId-primary/name-fallback-if-unambiguous disambiguation — skip a row rather
 * than risk crediting the wrong med when two active meds share a name. */
export function repeatAdrReturns(rows: Tx[], meds: Med[]): AdrReturnAgg[] {
  const medById = new Map(meds.map((m) => [m.id, m]));
  const medsByName = new Map<string, Med[]>();
  for (const m of meds) {
    const arr = medsByName.get(m.name) || [];
    arr.push(m);
    medsByName.set(m.name, arr);
  }
  const byMed = new Map<string, AdrReturnAgg>();
  for (const x of rows) {
    if (x.type !== 'return') continue;
    // A cancelled return is its own row (reason = REVERSAL_PREFIX + original reason) that nets the original out.
    const isReversal = x.reason === REVERSAL_PREFIX + ADR_RETURN_REASON;
    if (x.reason !== ADR_RETURN_REASON && !isReversal) continue;
    let med = x.medId ? medById.get(asMedId(x.medId)) : undefined;
    if (!med) {
      const candidates = medsByName.get(x.name);
      if (candidates && candidates.length === 1) med = candidates[0];
    }
    if (!med) continue;
    const cur = byMed.get(med.id) || { medId: med.id, medName: med.name, count: 0, totalQty: 0, lastTs: 0 };
    cur.count += isReversal ? -1 : 1;
    cur.totalQty += isReversal ? -Math.abs(x.qty) : Math.abs(x.qty);
    cur.lastTs = Math.max(cur.lastTs, x.ts);
    byMed.set(med.id, cur);
  }
  return Array.from(byMed.values())
    .filter((a) => a.count >= 2)
    .sort((a, b) => b.count - a.count || b.lastTs - a.lastTs);
}

export interface LeadTimeTrend {
  recentAvgHours: number;
  priorAvgHours: number;
  changePct: number;
  degraded: boolean;
}

// A degradation worth surfacing proactively, not noise from a slow week with only 1-2 approvals.
const LEAD_TIME_DEGRADED_THRESHOLD = 0.5;

/** Real-world request: "เตือนเมื่อเบิก/เติมช้าลงผิดปกติ" — dailyMetrics.receiveLeadTimeAvgHours
 * already exists per-day, but nobody notices it creeping up unless they happen to open the kpi
 * tab and eyeball it. Splits the fetched rows into "last 7 days" vs "everything before that"
 * and compares their APPROVAL-COUNT-WEIGHTED averages (a day with 1 approval must not count
 * equally against a day with 20 — same reasoning ReportScreen.tsx's own kpiLeadTimeWeightedHours
 * already applies). Returns null when either window has zero approvals to average — "no data"
 * is not the same claim as "lead time is fine". */
export function leadTimeTrend(rows: DailyMetrics[], recentDays = 7): LeadTimeTrend | null {
  const sorted = rows.slice().sort((a, b) => a.date.localeCompare(b.date));
  const recent = sorted.slice(-recentDays);
  const prior = sorted.slice(0, -recentDays);
  const weightedAvg = (set: DailyMetrics[]) => {
    const totalApproved = set.reduce((s, r) => s + r.receiveApprovedCount, 0);
    if (totalApproved === 0) return null;
    const totalHours = set.reduce((s, r) => s + (r.receiveLeadTimeAvgHours ?? 0) * r.receiveApprovedCount, 0);
    return totalHours / totalApproved;
  };
  const recentAvgHours = weightedAvg(recent);
  const priorAvgHours = weightedAvg(prior);
  if (recentAvgHours == null || priorAvgHours == null || priorAvgHours === 0) return null;
  const changePct = (recentAvgHours - priorAvgHours) / priorAvgHours;
  return { recentAvgHours, priorAvgHours, changePct, degraded: changePct >= LEAD_TIME_DEGRADED_THRESHOLD };
}

/** Working days without a HOSxP reconcile. A weekend or holiday has no file of its own (the next one covers it), and today's may still come. */
export const missedReconcileDays = (rows: readonly Pick<DailyMetrics, 'date' | 'reconciledToday'>[], todayIso: string): number =>
  rows.filter((r) => !r.reconciledToday && r.date < todayIso && isWorkingDay(r.date)).length;

/** Drugs in use whose shelf was really empty that day; null for days saved before the wrong records were told apart. */
export const emptyShelves = (r: Pick<DailyMetrics, 'stockoutCount' | 'stockoutUnsure'>): number | null => (r.stockoutUnsure == null ? null : Math.max(0, r.stockoutCount - r.stockoutUnsure));

export interface RecurringStockout { med: Med; dayCount: number; totalDays: number; real: boolean }

/** Real-world request: "เตือนเมื่อขาดสต็อกจริงซ้ำๆ" — a single day's dailyMetrics.stockoutCount
 * is just a headcount with no memory; this counts, across however many days were fetched, how
 * many DIFFERENT days each medId shows up in stockoutMedIds (see DailyMetrics' own doc comment
 * in types.ts for why that field is optional/forward-only). A drug appearing on `minDays` or
 * more separate days is a real recurring-shortage pattern, not one unlucky day — cross-
 * referenced against the live `meds` list so a med deleted/deactivated since never shows up
 * (nothing actionable left to do about it). `real`: the nightly job found real shortages among those days (Med.recentStockoutDays30); without it
 * the shelf read 0 while the drug kept being dispensed as usual, which a count puts right. */
export function recurringStockouts(rows: DailyMetrics[], meds: Med[], minDays = 3): RecurringStockout[] {
  const byId = new Map(meds.filter((m) => m.active).map((m) => [m.id, m]));
  const counts = new Map<string, number>();
  for (const r of rows) {
    for (const id of r.stockoutMedIds || []) counts.set(id, (counts.get(id) || 0) + 1);
  }
  const out: RecurringStockout[] = [];
  for (const [medId, dayCount] of counts) {
    const med = byId.get(asMedId(medId));
    if (med && dayCount >= minDays) out.push({ med, dayCount, totalDays: rows.length, real: (med.recentStockoutDays30 ?? 0) > 0 });
  }
  return out.sort((a, b) => b.dayCount - a.dayCount);
}

export interface FrequentFloorRefill { med: Med; eventCount: number; totalDays: number; perDay: number }

/** Real-world request: "ความถี่การเติมหน้างานต่อยา (ไม่ใช่แค่ยอดรวม)" — dailyMetrics.transferredQty
 * is one mixed-unit total across every drug refilled that day, so it can never show WHICH drug
 * needed refilling, or how often. `floorRefillCounts` (collect-daily-metrics.mjs) counts
 * transfer_to_floor EVENTS per medId each day; this sums that map across however many days were
 * fetched — same shape as recurringStockouts above, just counting every refill event instead of
 * "did it happen at all that day". `perDay` (a rate, not a raw count) is what the caller should
 * actually threshold/sort on — it stays meaningful whether 7 or 90 days were fetched, the same
 * reasoning kpiStockoutRatePct already uses for not storing/averaging a raw percentage. A drug
 * needing refilling on average more than once every two days is being topped up constantly, which
 * usually means its floor par is set too low for how fast it's actually drawn down — cross-
 * referenced against the live `meds` list so a med deleted/deactivated since never shows up. */
export function frequentFloorRefills(rows: DailyMetrics[], meds: Med[], minPerDay = 0.5): FrequentFloorRefill[] {
  const byId = new Map(meds.filter((m) => m.active).map((m) => [m.id, m]));
  const counts = new Map<string, number>();
  for (const r of rows) {
    for (const [medId, n] of Object.entries(r.floorRefillCounts || {})) counts.set(medId, (counts.get(medId) || 0) + n);
  }
  const totalDays = rows.length;
  const out: FrequentFloorRefill[] = [];
  if (totalDays === 0) return out;
  for (const [medId, eventCount] of counts) {
    const med = byId.get(asMedId(medId));
    const perDay = eventCount / totalDays;
    if (med && perDay >= minPerDay) out.push({ med, eventCount, totalDays, perDay });
  }
  return out.sort((a, b) => b.perDay - a.perDay);
}

export interface ReplenishMedRow { medId: string; medName: string; unit: string; category: string; eventCount: number; totalQty: number; totalValue: number; perDay: number }

/** Real-world request: "สร้าง dashboard สรุปผลการเติมยา" — a per-drug rollup of real
 * transfer_to_floor history over a caller-chosen date range, for ReportScreen's "เติมหน้างาน"
 * tab. Deliberately built from the LIVE `txs` collection (the caller fetches this range directly
 * via queryTxsByDateRange, same shape as fetchDrugReturns/fetchUsageHistory), not from
 * dailyMetrics' own floorRefillCounts map (which frequentFloorRefills above already uses for its
 * narrower "too-frequent" flag, scoped to a fixed 30-day window and with no qty/value at all) —
 * this needs real qty and a real บาท value PER DRUG, over whatever range the user actually picks,
 * which the daily-aggregate map was never built to carry. `rows` should already be filtered to
 * type === 'transfer_to_floor' (the caller's job, same "caller decides the input range/type"
 * convention discrepancyByCategory/repeatAdrReturns above already use) — never re-filters by date
 * here. Same medId-primary/name-fallback-if-unambiguous disambiguation as those two: a row is
 * skipped entirely rather than risk crediting the wrong drug when two active meds share a name.
 * `perDay` (eventCount / totalDays in range) is what a caller should sort/threshold "too frequent"
 * on — same reasoning frequentFloorRefills' own perDay already uses, so a 7-day and a 90-day pull
 * stay comparable. Sorted by totalValue desc — the single number this whole feature exists to
 * surface (ประหยัดมูลค่า), not just a raw qty mixing units across unrelated drugs. */
export function replenishByMed(rows: Tx[], meds: Med[], totalDays: number): ReplenishMedRow[] {
  const medById = new Map(meds.map((m) => [m.id, m]));
  const medsByName = new Map<string, Med[]>();
  for (const m of meds) {
    const arr = medsByName.get(m.name) || [];
    arr.push(m);
    medsByName.set(m.name, arr);
  }
  const byMed = new Map<string, ReplenishMedRow>();
  for (const x of rows) {
    let med = x.medId ? medById.get(asMedId(x.medId)) : undefined;
    if (!med) {
      const candidates = medsByName.get(x.name);
      if (candidates && candidates.length === 1) med = candidates[0];
    }
    if (!med) continue;
    const cur = byMed.get(med.id) || { medId: med.id, medName: med.name, unit: med.unit, category: categoryOf(med), eventCount: 0, totalQty: 0, totalValue: 0, perDay: 0 };
    cur.eventCount += 1;
    cur.totalQty += Math.abs(x.qty);
    cur.totalValue += Math.abs(x.qty) * med.price;
    byMed.set(med.id, cur);
  }
  const days = Math.max(1, totalDays);
  return Array.from(byMed.values())
    .map((r) => ({ ...r, perDay: r.eventCount / days }))
    .sort((a, b) => b.totalValue - a.totalValue);
}

export type ParAdjustmentStatus = 'too_recent' | 'stable' | 'still_volatile' | 'med_gone';
export interface ParAdjustmentOutcome { record: ParAdjustmentRecord; med: Med | undefined; daysSinceAdjust: number; status: ParAdjustmentStatus }

// A par change needs real usage time to prove out — judging it before this many days have
// passed would just be re-measuring the same data suggestPar already saw when it suggested it.
const PAR_OUTCOME_MATURITY_DAYS = 14;

/** Real-world request: "ติดตามผลหลังปรับ par ว่านิ่งจริงไหม" — closes the loop v3.105.0's
 * unstable-usage WARNING (shown BEFORE applying) left open: nothing ever looked back at a
 * change already applied to see whether the drug actually calmed down. Keeps only the LATEST
 * ParAdjustmentRecord per med (an earlier superseded adjustment has nothing left to judge), then
 * classifies each by re-running the exact same ±40% swing check usageAnomalies() uses, but
 * against the med's CURRENT used30/usedPrev30 (today's real data) rather than the snapshot the
 * adjustment itself was based on — `still_volatile` means "even after that change, this drug is
 * STILL swinging hard today", not "it was volatile back when we adjusted it" (that part already
 * triggered the original warning). */
export function parAdjustmentOutcomes(records: ParAdjustmentRecord[], meds: Med[], threshold = 0.4): ParAdjustmentOutcome[] {
  const latestByMed = new Map<string, ParAdjustmentRecord>();
  for (const r of records) {
    const cur = latestByMed.get(r.medId);
    if (!cur || r.adjustedAt > cur.adjustedAt) latestByMed.set(r.medId, r);
  }
  const byId = new Map(meds.map((m) => [m.id, m]));
  const now = Date.now();
  return Array.from(latestByMed.values()).map((record): ParAdjustmentOutcome => {
    const med = byId.get(asMedId(record.medId));
    const daysSinceAdjust = Math.floor((now - record.adjustedAt) / DAY);
    let status: ParAdjustmentStatus;
    if (!med || !med.active) status = 'med_gone';
    else if (daysSinceAdjust < PAR_OUTCOME_MATURITY_DAYS) status = 'too_recent';
    else {
      const changePct = med.usedPrev30 > 0 ? Math.abs(med.used30 - med.usedPrev30) / med.usedPrev30 : 0;
      status = changePct >= threshold ? 'still_volatile' : 'stable';
    }
    return { record, med, daysSinceAdjust, status };
  }).sort((a, b) => b.record.adjustedAt - a.record.adjustedAt);
}

/** One thing wrong with a med's own Min/Max/par substock numbers — not a stock LEVEL problem
 * (that's isUrgentLow/needsWarehouseRequest, which compare a number against its par), but the
 * par NUMBERS THEMSELVES not making internal sense, almost always a typo (an extra/missing
 * zero, Min and Max swapped, par substock left at 0 for a drug that's actually dispensed
 * every day). `severity: 'error'` is an internal contradiction — always wrong, no judgment
 * call. `severity: 'review'` is a real number that just looks implausible next to this med's
 * own real usage rate — worth a human glance, not necessarily wrong (a genuinely new drug with
 * a deliberately generous starting par is a legitimate reason for a big gap). */
export interface ParAnomaly { med: Med; code: string; severity: 'error' | 'review'; note: string }

export function parAnomaliesFor(m: Med, floorCoverDays: number, subCoverDays: number): ParAnomaly[] {
  if (!m.active) return [];
  const out: ParAnomaly[] = [];
  // Min (reorder point) at or above Max (shelf capacity) — the shelf can never sit anywhere
  // between "needs refilling" and "full" as designed; a fresh top-up already reads as at/below
  // its own reorder point, so it re-triggers every single day regardless of real usage.
  // Bug fix: this used to check floorMinOf(m) — but floorMinOf() now falls back to a sane 50%-
  // of-Max default the moment a stored floorMin is implausible (greater than parFloor), so it
  // never itself reports a value >= parFloor for that case any more, and this scan would stop
  // seeing the underlying bad data in Firestore at all. This anomaly check's whole job is
  // surfacing bad STORED data for an admin to fix, so it must read the raw m.floorMin field
  // directly — never through the same function that's deliberately designed to hide it from
  // everyday display/computation.
  if (m.parFloor > 0 && typeof m.floorMin === 'number' && m.floorMin >= m.parFloor && !(m.parFloor === 1 && m.floorMin === 1)) { // a shelf for one unit can only be refilled when it is empty: Min 1 is right there, and also the default
    out.push({ med: m, code: 'min_ge_max', severity: 'error', note: 'Min (' + nf(m.floorMin) + ') ≥ Max (' + nf(m.parFloor) + ') — ตั้งจุดเติม (Min) เท่ากับหรือสูงกว่าความจุชั้น (Max)' });
  }
  // A substock-backed med whose substock par can't even refill its own shelf to Max once —
  // structurally under-provisioned: substock exists specifically to top the shelf back up (see
  // suggestPar()'s doc comment on why subCoverDays > floorCoverDays), so this almost always
  // means the two fields got mixed up when they were typed in.
  if (usesSubstock(m) && m.parFloor > 0 && m.parSub > 0 && m.parSub < m.parFloor) {
    out.push({ med: m, code: 'sub_lt_floor', severity: 'error', note: 'par substock (' + nf(m.parSub) + ') < par หน้างาน (' + nf(m.parFloor) + ') — substock เติมชั้นให้เต็ม Max ไม่ได้แม้แต่ครั้งเดียว' });
  }
  // The substock twin of min_ge_max: a stored Min substock at/above par is ignored (subMinOf falls back to the 40% default) or reads "below Min" the moment
  // substock is not exactly full — either way not what whoever typed it meant.
  if (usesSubstock(m) && m.parSub > 0 && typeof m.subMin === 'number' && m.subMin >= m.parSub) {
    out.push({ med: m, code: 'submin_ge_par', severity: 'error', note: 'Min substock (' + nf(m.subMin) + ') ≥ par substock (' + nf(m.parSub) + ') — ตั้ง Min ต่ำกว่า par (หรือเว้นว่างให้ใช้ค่าอัตโนมัติ 40% ของ par)' });
  }
  // Actively dispensed (real usage on record) but Max was never set at all — every stock-level
  // check this app makes (isUrgentLow, needsWarehouseRequest, transfer suggestions) silently
  // reads as "never low" against a par of 0, so this drug quietly gets skipped by every
  // refill/reorder prompt in the app despite genuinely being in active use.
  if (m.used30 > 0 && m.parFloor === 0) {
    out.push({ med: m, code: 'no_par_floor', severity: 'error', note: 'มีการจ่ายจริง (' + nf(m.used30) + ' หน่วย/30 วัน) แต่ยังไม่ได้ตั้ง par หน้างาน (Max) — ระบบจะไม่แจ้งเตือนต่ำกว่า Min ให้เลย' });
  }
  if (usesSubstock(m) && m.used30 > 0 && m.parSub === 0) {
    out.push({ med: m, code: 'no_par_sub', severity: 'error', note: 'มีการจ่ายจริง (' + nf(m.used30) + ' หน่วย/30 วัน) แต่ยังไม่ได้ตั้ง par substock — ระบบจะไม่แจ้งเตือนให้เบิกจากคลังใหญ่' });
  }
  // The one case no_par_floor above doesn't already cover: a med with literally zero stock on
  // the shelf, no par ever configured, AND no recorded usage (used30 === 0 — so no_par_floor's
  // own `m.used30 > 0` guard doesn't fire). isUrgentLow/needsWarehouseRequest both read this as
  // "0 < 0", i.e. never low — a brand-new or never-dispensed drug could sit out of stock
  // indefinitely with nothing in the app ever surfacing it. 'review', not 'error': this could
  // just as well be a legitimately-inactive-in-practice drug nobody's gotten around to
  // formally disabling yet, so it's worth a glance, not necessarily wrong.
  if (m.floor === 0 && m.parFloor === 0 && !(m.used30 > 0)) {
    out.push({ med: m, code: 'floor_zero_no_par', severity: 'review', note: 'หน้างานว่างเปล่า (0) และยังไม่เคยตั้ง par หน้างานเลย — ควรตรวจสอบว่าควรมีสต็อกยานี้หรือไม่' });
  }
  // A real, current usage-rate baseline exists — compare the CURRENT par against what that
  // rate would suggest today. A wide gap either direction is worth a look: a par several times
  // smaller than what real usage needs will chronically run out; one several times larger ties
  // up shelf/substock space (and expiry risk) for stock that just sits there. 'review' (not
  // 'error') — a deliberately generous starting par or a recent real change in prescribing
  // habits (see usageAnomalies() above) are both legitimate reasons real usage and the
  // currently-set par could genuinely disagree this much.
  const suggested = suggestPar(m, floorCoverDays, subCoverDays);
  if (suggested) {
    if (m.parFloor > 0 && (suggested.floor >= m.parFloor * 3 || suggested.floor * 3 <= m.parFloor)) {
      out.push({ med: m, code: 'floor_far_from_suggested', severity: 'review', note: 'par หน้างานปัจจุบัน ' + nf(m.parFloor) + ' ต่างจากค่าแนะนำจากอัตราการใช้จริง (' + nf(suggested.floor) + ') มาก — ควรตรวจสอบ' });
    }
    if (usesSubstock(m) && m.parSub > 0 && (suggested.sub >= m.parSub * 3 || suggested.sub * 3 <= m.parSub)) {
      out.push({ med: m, code: 'sub_far_from_suggested', severity: 'review', note: 'par substock ปัจจุบัน ' + nf(m.parSub) + ' ต่างจากค่าแนะนำจากอัตราการใช้จริง (' + nf(suggested.sub) + ') มาก — ควรตรวจสอบ' });
    }
  }
  return out;
}

export function parAnomalies(meds: Med[], floorCoverDays: number, subCoverDays: number): ParAnomaly[] {
  return meds.flatMap((m) => parAnomaliesFor(m, floorCoverDays, subCoverDays));
}

/** One row of the "แยกตามหมวด" report — everything that matters about a therapeutic group at
 * a glance: how much of the formulary it is, what it's worth sitting on the shelf right now,
 * and how much of it is in trouble (below Min, or expiring soon). Pure and state-derived, so
 * it's unit-testable and identical between the on-screen table and the CSV export. */
export interface CategoryStat {
  id: string;
  label: string;
  meds: number;
  /** Meds in this group currently below their reorder point (Min) — the "needs attention" number. */
  low: number;
  /** Stock value on hand = (floor + substock) × unit price, in baht. */
  value: number;
  /** Value of lots in this group expiring within `expiryWarnDays` (including already expired). */
  atRisk: number;
  /** Units dispensed in the last 30 days across the group — how "busy" the group is, which is
   * the thing that separates a big-but-idle group from a small-but-constantly-moving one. */
  used30: number;
}

export function categoryStats(state: AppState, meds: Med[], expiryWarnDays: number): CategoryStat[] {
  const byCat = new Map<string, CategoryStat>();
  const rowFor = (id: string) => {
    let r = byCat.get(id);
    if (!r) { r = { id, label: categoryLabel(id), meds: 0, low: 0, value: 0, atRisk: 0, used30: 0 }; byCat.set(id, r); }
    return r;
  };
  meds.forEach((m) => {
    const r = rowFor(categoryOf(m));
    r.meds++;
    if (m.floor < shelfMinOf(m)) r.low++;
    r.value += (m.floor + subQty(state, m.id)) * (m.price || 0);
    r.used30 += m.used30 || 0;
  });
  // At-risk value comes from real lots, not from the med's own floor number: only substock
  // lots carry an expiry date at all, so this is deliberately lot-derived rather than a
  // fraction of the value above.
  const medById = new Map(meds.map((m) => [m.id, m]));
  state.lots.forEach((l) => {
    const m = medById.get(l.medId);
    // A lot received without an expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวัน
    // หมดอายุ...") has no date to assess risk against — excluded here rather than guessed at,
    // same reasoning as fefoLot/fefoFloorLot's own missing-exp handling below.
    if (!m || l.qty <= 0 || l.exp == null) return;
    if (daysUntil(l.exp) <= expiryWarnDays) rowFor(categoryOf(m)).atRisk += l.qty * (m.price || 0);
  });
  // Fixed display order (DRUG_CATEGORIES' own order, "ยังไม่ระบุหมวด" last as listed there)
  // rather than sorted by value — a report someone reads every week shouldn't reshuffle its
  // rows just because one group's stock moved.
  const order = DRUG_CATEGORIES.map((c) => c.id);
  return order.filter((id) => byCat.has(id)).map((id) => byCat.get(id)!);
}

// Bug fix: every "daily usage rate" in this app used to be a flat `used30 / 30` — used30 is a
// 30-calendar-day dispensing total, but this is an OPD/IPD hospital pharmacy that dispenses on
// weekdays, not evenly across the week; Saturday/Sunday usage is noticeably lower than a normal
// weekday's. Dividing by all 30 calendar days blends those quiet weekend days into the average,
// underestimating the rate that actually matters — how fast a shelf empties DURING the working
// week it has to survive. A par (Max) sized off that diluted average can run out mid-week even
// though it "covered" its nominal number of days, since the days that emptied it fastest were
// weighted the same as the slow weekend ones that barely used anything.
// Fix: divide by the number of WEEKDAYS in a 30-day window instead of all 30 days — this
// hospital has no per-day usage breakdown to compute an exact split (used30 is a single
// imported period total, see usageImport.ts), so this assumes the standard 5/7 weekday
// fraction and that weekend dispensing is small enough to treat as part of that same weekday
// total, which is the conservative (safer, not smaller) direction: it raises the daily rate
// used for every par/runway calculation below, rather than lowering it.
//
// Real-world request: "min max par ต้องตัดวันหยุดนักขัตฤกษ์ด้วยมั้ย เนื่องจากมีการใช้ยาน้อย...
// เราสามารถคาดการณ์วันหยุดนักขัตฤกษ์ได้มั้ย การมาใส่ตารางเองเป็นการเพิ่มงาน" — the plain 5/7 weekday
// fraction above still counts every Mon-Fri as a working day, including Thai public holidays
// that land on one (Songkran, New Year, the lunar Buddhist holidays, ...) — those genuinely
// have little-to-no real dispensing, the same direction of error this whole constant already
// exists to correct for (see the "Fix" paragraph above), just a second, smaller source of it on
// top. A real per-day Thai holiday calendar would be the precise fix, but needs a government
// calendar an admin would have to type in and keep current every single year (lunar-calculated
// Buddhist holidays shift date annually, and "วันหยุดพิเศษ" bridge days are announced ad hoc with
// no predictable rule at all) — real ongoing work for a correction this small. A flat statistical
// average instead: Thai public holidays run ~16-20/year; ~5/7 of any fixed or lunar date falls on
// a weekday by pure chance, so roughly HOLIDAY_WEEKDAYS_PER_YEAR of them (already covering
// weekend-to-Monday compensation days, which only ever move a holiday from a non-working weekend
// onto a working weekday) land on what would otherwise be a working day. Dividing that count by
// the weekday total for the year gives the fraction of NOMINAL working days this constant was
// still over-counting, and applying it here needs zero maintenance — no calendar, no admin data
// entry, nothing to update as the actual dates shift year to year, just one number to revisit if
// the real holiday count ever changes materially.
const WEEKDAYS_PER_YEAR = 365 * (5 / 7); // ≈ 260.71
const HOLIDAY_WEEKDAYS_PER_YEAR = 18;
const WEEKDAYS_PER_30_DAYS = 30 * (5 / 7) * (1 - HOLIDAY_WEEKDAYS_PER_YEAR / WEEKDAYS_PER_YEAR); // ≈ 19.95
export function dailyUsageRate(m: Med): number {
  return m.used30 / WEEKDAYS_PER_30_DAYS;
}

// Real-world request: "การคำนวณ min max และ par ต้องมีความแม่นยำมากๆ ไม่มีข้อผิดพลาด" — suggestPar()
// used to read `used30` alone, with `usedPrev30` sitting right next to it on the same Med doc but
// only ever used for the SEPARATE usageAnomalies() ≥40%-swing warning, never folded into the
// suggestion itself. That means a single off month — a short stockout that suppressed real demand,
// a one-off outbreak, a data-entry gap in that period's HOSxP reconcile — fully drives the
// suggested par the moment someone clicks "ใช้ค่าแนะนำ", with the anomaly flag as the only
// (easy-to-miss, especially on a bulk "ใช้ค่าแนะนำทั้งหมด") warning that it might be skewed.
// Blends the two months 70/30 (recent-weighted, not a flat average) whenever a real prior-month
// baseline exists — still reacts quickly to a genuine, sustained change in usage (70% weight on
// the latest month gets most of the way there in one recompute), while damping a single month's
// fluke to less than a third of its naive effect on the suggested number. Falls back to plain
// `used30` alone (unchanged from before) when there's no usedPrev30 yet — a newly added or
// recently-reconciled drug with only one real month on record has nothing to blend against.
// Exported (not just suggestPar()'s own internal helper) — real-world request: "อยากให้ที่หัว
// มุมรายการยาทุกตัวให้มีข้อมูลว่ายาตัวนี้ 1 วันใช้ยาจำนวนยาเท่าไร โดยใช้ข้อมูลที่คำนวณมาได้ที่ใช้
// สำหรับคำนวน min max par เลยครับ" — this is the exact daily rate suggestPar() sizes Min/Max/par
// off of (the blended 70/30 rate, not the plain dailyUsageRate() used elsewhere for "เหลือใช้กี่
// วัน"), so every med row showing "~N หน่วย/วัน" shows the SAME number that justifies its own
// Min/Max, not a second, subtly different usage figure someone would have to reconcile by hand.
export function parSuggestionDailyRate(m: Med): number {
  if (m.used30 > 0 && isForecast(m.parForecast)) return m.parForecast.rate; // the rate Min/Max are sized from (utils/parModel.ts): one figure on every screen
  return ruleDailyRate(m);
}
/** The rate without the nightly model: a drug under ~4 weeks of history, and the rules before 3.424. */
function ruleDailyRate(m: Med): number {
  // the last 10 business days, when they run hotter than the month (see Med.recentDailyRate) — only for a drug that has a 30-day rate at all
  const recent = m.used30 > 0 && typeof m.recentDailyRate === 'number' && Number.isFinite(m.recentDailyRate) ? m.recentDailyRate : 0;
  return Math.max(monthlyDailyRate(m), recent);
}
/** parSuggestionDailyRate held under the 90th percentile of a real dispensing day, so one huge dispense cannot inflate every number sized from it. */
export function parDailyRate(m: Med, withoutModel = false): number {
  const raw = withoutModel ? ruleDailyRate(m) : parSuggestionDailyRate(m);
  return m.peakDayP90Qty != null ? Math.min(raw, m.peakDayP90Qty) : raw;
}
/** The month-based part of parSuggestionDailyRate (before the recent-10-days override). */
export function monthlyDailyRate(m: Med): number {
  if (!(m.usedPrev30 > 0)) return dailyUsageRate(m);
  // Monthly demand swings (a busy month, then a quiet one): the 70/30 recent-weighted blend reacts
  // quickly UPWARD to a rising month, but after a quiet month it falls BELOW the plain two-month
  // average — sizing par for the quiet month right before the next busy one. Stock-out is the costly
  // direction, so never go below the simple average of the two months: up fast, down slowly.
  const blended = m.used30 * 0.7 + m.usedPrev30 * 0.3;
  const average = (m.used30 + m.usedPrev30) / 2;
  return Math.max(blended, average) / WEEKDAYS_PER_30_DAYS;
}

/** Units used per CALENDAR day at the rate Min/Max are sized from. Every "lasts N days" on screen divides by this one: a rate per working day answered in
 * working days, so the same drug read "เหลือใช้ ~4 วัน" beside "พอใช้อีก ~6 วัน", and stock that would outlive its expiry looked a third shorter than it was. */
export const calendarDailyRate = (m: Med): number => parSuggestionDailyRate(m) * (WEEKDAYS_PER_30_DAYS / 30);
/** Days on hand at the last 30 days' use, for the reports that print both numbers side by side; Infinity without use. */
export const daysOnHand = (m: Med, onHand: number): number => Math.round((onHand * USAGE_WINDOW_DAYS) / m.used30);

/** Whole calendar days until a drug's combined on-hand (floor + substock) runs out at its
 * current usage rate (see calendarDailyRate()) — null when there's no real
 * usage rate to project from (used30 <= 0), rather than the misleading Infinity a raw division
 * would give. Same "how much runway is left" math already used in ReportScreen's turnover tab,
 * factored out so the insights tab (and anything else) can reuse it without duplicating the
 * divide-by-zero guard. */
// Bug fix (CountScreen regression): `onHandOverride` lets a caller project runway off a number
// that ISN'T what's live in Firestore yet — specifically, a just-typed (not-yet-committed) count.
// Without it, CountScreen's own days-left badge kept showing the runway computed off the STALE
// system quantity right up until "บันทึก" was tapped — e.g. still reading "~12 วัน" (off a stale
// floor of 40) while someone had just typed "5" and the row's own delta line already said
// "น้อยกว่าระบบ 35" — answering the wrong question at the exact moment (weighing whether to
// escalate right now) the real, just-verified number matters most.
export function daysOfStockLeft(state: AppState, m: Med, onHandOverride?: number): number | null {
  if (!(m.used30 > 0)) return null;
  const onHand = onHandOverride ?? (m.floor + subQty(state, m.id));
  return Math.floor(onHand / calendarDailyRate(m));
}

export function fefoLot(state: AppState, medId: MedId) {
  // Bug fix (FEFO correctness): a lot doc missing `exp` at runtime (legacy import, manual
  // Firestore edit — the TS type says `number` but real data can still violate that) used to
  // produce NaN from `a.exp - b.exp`, and Array.sort's behavior with a NaN comparator is
  // unspecified — this "recommended lot" UI hint could then silently disagree with what
  // commitTransfer's live query actually draws from (which explicitly falls back missing exp to
  // Infinity, sorting it last, not first). Same fallback here keeps both in agreement.
  //
  // Deliberately still returns an already-expired lot (exp <= now) rather than skipping it —
  // this is the UI's own early-warning read (see TransferScreen.tsx's FEFO line and its expTone()
  // call), which exists specifically to flag "the lot that would be picked is itself expired"
  // BEFORE a transfer happens. commitTransfer's own live lot ordering is the one that actually
  // excludes an expired lot from what it draws from for a real transfer (see its own "Bug fix
  // (patient safety)" comment) — keeping this selector unfiltered is what lets that warning still
  // show even when every lot for a med is expired (nothing else would surface that at all).
  return state.lots
    .filter((l) => l.medId === medId && l.qty > 0)
    .sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity))[0];
}

// Deterministic Firestore doc id for a floorLots record — see FloorLot in types.ts for why this
// is a separate collection from `lots`. Keyed by (medId, lotNo, exp) so repeated transfers of the
// SAME real physical batch (same lotNo AND same exp) accumulate into one doc instead of creating
// duplicates. lotNo is sanitized since Firestore doc ids can't contain '/', and a missing lotNo
// still needs a stable, non-colliding id.
// Bug fix (real-world report): exp used to be left OUT of this key — fine for a real
// warehouse-received lot (one lotNo always carries one fixed real exp), but every "ปรับยอด
// (นับสต็อก)" adjustment lot (commitSubCount/commitAllSubCounts, a substock count surplus) reuses
// that exact same literal lotNo string every single time one gets created, while its exp is a
// freshly-computed Date.now()+100y — different on every occurrence. Two separate count-surplus
// events for the same med, both later transferred to the floor, collapsed onto the SAME floorLots
// doc id despite being two genuinely different (fake) batches with two different exp values — the
// second transfer then tried to silently overwrite the first's stored exp, which firestore.rules
// correctly rejects (a floorLots doc's exp is immutable once created, same as `lots`). That
// permission-denied surfaced as a flat, deterministically-repeating "เติมหน้างานไม่สำเร็จ
// ลองใหม่อีกครั้ง" — retrying could never help, since the same collision happens every attempt.
// Folding exp into the key makes two batches that only coincidentally share a lotNo (adjustment
// lots always do; a real warehouse restock from the same manufacturer batch number occasionally
// might) land in separate floorLots docs instead of colliding — correct either way, since they
// really are different physical stock with different real expiries.
// lotNo/exp are optional (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวันหมดอายุ...") —
// every batch received without one lands in the SAME "nolot"/"noexp" bucket for a given med,
// merging their quantities together rather than colliding by accident; since there's no real way
// to tell two untracked batches of the same med apart anyway, pooling them is the honest
// representation, not a bug (deliberately different from how two lots that both HAVE a real,
// different lotNo/exp never merge — see this function's call site in commitTransfer).
export function floorLotDocId(medId: MedId, lotNo: string | undefined, exp: number | undefined): string {
  return medId + '__' + (lotNo ? lotNo.replace(/[/]/g, '_') : 'nolot') + '__' + (exp ?? 'noexp');
}

export function floorLotsFor(state: AppState, medId: MedId) {
  return state.floorLots.filter((l) => l.medId === medId && l.qty > 0);
}

/** Soonest-expiring floor lot for a med with stock remaining, or undefined when there's no
 * floor-lot data at all (either nothing transferred yet under this feature, or every floor lot
 * for this med has been fully dispensed/scrapped). Mirrors fefoLot()'s own missing-exp fallback
 * (Infinity, sorts last — never treated as most-urgent) for the same reason. */
export function fefoFloorLot(state: AppState, medId: MedId) {
  return floorLotsFor(state, medId).sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity))[0];
}

export function roleLabelFor(role: Role | null): string {
  return role === 'pharm' ? 'เภสัชกร' : role === 'tech' ? 'จพ.เภสัชกรรม' : role === 'admin' ? 'Admin' : '';
}

// CSS custom properties, not literal hex — these feed straight into inline `background`/
// `color` styles (see HomeScreen/TransferScreen), so a literal hex here would show the
// light-mode color even in dark mode, unlike every other themed color in the app.
// Bug fix: `floor / Math.max(1, parFloor)` guards divide-by-zero, but for a med whose par was
// never configured at all (parFloor === 0 — a real, common state; see parAnomaliesFor's
// no_par_floor), that guard makes the ratio degenerate to the raw floor qty itself (floor/1)
// instead of a real proportion — a med sitting at floor:50 with no par set read as 50 >= 0.75
// and showed a confidently "green/healthy" tone despite par never having been set. Treat an
// unconfigured par as "needs a look" (amber), never a false "healthy" green.
export function toneFor(m: Med): string {
  if (m.parFloor === 0) return 'var(--amber)';
  const r = m.floor / shelfMaxOf(m);
  return r < 0.34 ? 'var(--red)' : r < 0.75 ? 'var(--amber)' : 'var(--green)';
}

// Same severity bands as toneFor(), applied to substock/par instead of floor/parFloor — the
// ratio that actually matters on screens about the substock stage (ReceiveScreen's request
// list, SubstockCardScreen's live-balance tile) rather than the shelf. Pulled out as a shared
// export instead of staying duplicated per-screen, same reasoning as needsWarehouseRequest().
// Same unconfigured-par fix as toneFor() above.
export function subTone(cur: number, par: number): string {
  if (par === 0) return 'var(--amber)';
  const r = cur / par;
  return r < 0.34 ? 'var(--red)' : r < 0.75 ? 'var(--amber)' : 'var(--green)';
}

export function expTone(d: number, warnDays: number): string {
  return d < 0 ? 'var(--red)' : d < 30 ? 'var(--red)' : d < warnDays ? 'var(--amber)' : 'var(--green)';
}

// `packSize` is optional, kept for any caller that genuinely wants a box-rounded number — every
// current caller (seed data, suggestPar()) passes none and gets the plain generic magnitude-based
// step (1/10/100) instead; see suggestPar()'s own comment for why its Min/Max/par no longer round
// to a box multiple at all (that's suggestTransferQty()'s job now, not the par number itself).
export function roundStep(v: number, packSize?: number): number {
  const step = packSize && packSize > 1 ? packSize : (v >= 500 ? 100 : v >= 100 ? 10 : 1);
  return Math.max(step, Math.ceil(v / step) * step);
}

/** The whole-number step any requisition quantity for this med must land on — either its real
 * box/pack size (Med.packSize, when the drug can only be ordered/received in whole boxes) or,
 * for everything else, the same generic magnitude-based step roundStep() already uses (1/10/100
 * depending on how big Max is). Shared by suggestTransferQty() below (เติมยาหน้างาน) and the
 * central-warehouse requisition list (printWarehouseRequestList, AppContext.tsx) so a product's
 * box size is honored everywhere a quantity gets suggested, not just one screen. */
/** Rounds a Max / par figure UP to a whole box when the box is small next to it (≤ ⅓ of the figure — refilling and ordering really happen in
 * boxes), otherwise to roundStep()'s 1/10/100 step. The ⅓ guard keeps a big box from inflating a slow drug (a 1,000-tablet box for 30 a month).
 * Real case: ACETYLCYSTEINE (60 sachets/box) — 624 used to become 700 (step 100); now 660 (11 boxes). */
export function roundToBoxOrStep(v: number, packSize?: number): number {
  if (packSize && packSize > 1 && v > 0 && packSize <= v / 3) return Math.ceil(v / packSize) * packSize;
  return roundStep(v);
}

export function packStep(m: Med): number {
  if (m.packSize && m.packSize > 1) return m.packSize;
  return m.parFloor >= 500 ? 100 : m.parFloor >= 100 ? 10 : 1;
}

/** Real-world request: "ในใบคุมสต็อก หรือใบหน้างาน ให้เขียนเป็นรูปแบบเช่น 1x60 แปลว่าเบิกยา 1 กล่อง
 * กล่องละ 60 เม็ด" — the compact box-count×box-size notation pharmacy staff already use on paper,
 * shared by every print sheet/ledger note that needs to say how many whole boxes (plus any loose
 * remainder) a quantity breaks down into for a box-only med (Med.packSize set). Returns undefined
 * for a med with no real box size, or a non-positive qty — callers fall back to a plain unit
 * count in that case (same as before this existed). Never rounds qty itself (that's
 * suggestTransferQty()/packStep()'s own job) — just describes whatever whole-box/remainder split
 * the given qty actually has, including a non-whole-box qty (e.g. substock didn't have enough to
 * cover a full last box) — "0x60 + 17 เม็ด" would be a confusing way to say "17 เม็ด" with no real
 * box in it, so a qty under one full box shows as a plain unit count instead. */
// `compact` (default false) drops the spaces/unit word around a remainder — "1x60+54" instead of
// "1x60 + 54 เม็ด" — for a narrow on-screen field (TransferScreen's qty stepper) where the full
// wording would overflow; a printed sheet/ledger note has room and uses the full wording instead.
export function boxBreakdownLabel(m: Pick<Med, 'packSize' | 'unit'>, qty: number, compact = false): string | undefined {
  if (!m.packSize || m.packSize <= 1 || qty <= 0) return undefined;
  const boxes = Math.floor(qty / m.packSize);
  const rem = qty % m.packSize;
  if (boxes <= 0) return nf(rem) + (compact ? '' : ' ' + m.unit);
  if (rem <= 0) return nf(boxes) + 'x' + nf(m.packSize);
  return nf(boxes) + 'x' + nf(m.packSize) + (compact ? '+' + nf(rem) : ' + ' + nf(rem) + ' ' + m.unit);
}

// Real-world request (v3.121.0): "พอคำนวนออกมาได้ 1 กล่องกับเศษนิดหน่อย ปัดเป็น 2 ทำให้ยาที่เติม
// เยอะเกินไปครับเนื่องจากบางตัวยากล่องละ 1000 หากเบิกมา 2 กล่อง ยาก็จะเยอะเกินไป" — this used to
// round the deficit to the NEAREST whole box instead of always up, specifically because `parFloor`
// (Max) was ALSO being rounded up to a box multiple by suggestPar()/roundStep() back then, which
// could inflate the "real" target before this function ever saw it.
//
// Reverted (v3.12x): once suggestPar() stopped box-rounding Max/Min/par, this went back to always
// rounding UP, reasoning that with no pre-inflated target left to compound against, ceil was the
// one way to guarantee a fill never leaves floor short of its real Max.
//
// Reverted AGAIN (this round, real-world report): "ยาต้องเติม 101 เม็ด แต่ยา 1 กล่อง มี 100 เม็ด
// แต่ตอนนี้ระบบแนะนำให้เติม 2 กล่องคือ 200 เม็ด ซึ่งมากกว่าที่ควรจะเติม 99 เม็ด ไม่สมเหตุสมผล...มี
// กรณีแบบนี้กับยาหลายตัว" — turns out double-rounding was never the only way ceil-always overfills:
// ANY deficit landing just over a box boundary does the same thing regardless of whether Max
// itself is pre-rounded, and for a large box size that's a near-100%-oversupply, not a rounding
// nicety. Back to nearest-box for a med with a REAL box size (Med.packSize) — still never 0 boxes
// when there's a real deficit (Math.max(step, …) below), since floor being under Max always means
// at least one box is worth moving; accepted tradeoff per this decision: a fill can now land
// slightly under Max when the deficit is less than half a box, in exchange for never overfilling
// by nearly a full box for a 1-unit remainder. The generic magnitude step (10/100, used when a med
// has no real packSize) stays rounding UP as before: that step is a round-number display
// convenience, not a physical "can only move whole units of this size" constraint, so there's no
// overfill risk there worth trading "never falls short" away for.
/** What the shelf SHOULD be given to reach Max (rounded the way suggestTransferQty explains), before looking at what substock holds. */
export function wantTransferQty(m: Med): number {
  const need = Math.max(0, shelfMaxOf(m) - m.floor);
  if (need <= 0) return 0;
  const step = packStep(m), boxed = !!m.packSize && m.packSize > 1;
  const want = boxed ? Math.max(step, Math.round(need / step) * step) : Math.ceil(need / step) * step;
  const cap = shelfCapOf(m), room = cap === null ? Infinity : Math.max(0, cap - m.floor);
  if (want <= room) return want;
  return Math.floor(room / step) * step || (boxed && m.floor >= shelfMinOf(m) ? 0 : Math.min(need, room)); // never more than the place holds: whole boxes, and loose units only when the shelf is below Min and not even one box fits
}
/** The large container this drug comes in from the warehouse, when it is divided into the app's own unit here (data/warehouseBulk.ts). */
export const bulkOf = (m: Pick<Med, 'id'>): { unit: string; strength?: string } | undefined => WAREHOUSE_BULK[m.id];

/** How much to ask the warehouse for when `need` is missing: the nearest whole box (at least one), or the round step of a drug with no box. The warehouse hands over
 * full boxes only, so a slow mover whose box is larger than its Max is still asked for by the box — see boxOverMax. */
export function orderQty(m: Med, need: number): number {
  if (!(need > 0)) return 0;
  const step = packStep(m);
  return m.packSize && m.packSize > 1 ? Math.max(step, Math.round(need / step) * step) : Math.ceil(need / step) * step;
}
/** One box is more than the drug's whole Max. Normal for a slow mover, but also what a wrongly typed box size looks like (live, 15 Dec 2026: a syrup short of 35
 * bottles, box size typed as 500, was requested as 500), so these are shown before a sheet goes out. */
export const boxOverMax = (m: Med): boolean => !!m.packSize && m.packSize > 1 && m.packSize > (usesSubstock(m) ? m.parSub : m.parFloor);
export function suggestTransferQty(state: AppState, m: Med): number {
  return Math.min(subQty(state, m.id), wantTransferQty(m));
}

/**
 * Drugs the "เติมตาม par" fill would include (shelf under its Min) whose substock CANNOT cover what they want — the fill quietly puts in
 * only what exists, or nothing at all when substock is 0, so the list is how the screen says "these will not be filled completely".
 * `gap` = how much is still missing after everything substock has is moved. Worst gap first.
 */
export function transferShortfalls(state: AppState): { med: Med; want: number; avail: number; gap: number }[] {
  const out: { med: Med; want: number; avail: number; gap: number }[] = [];
  for (const m of state.meds) {
    if (!m.active || !usesSubstock(m) || isOnStockHold(m)) continue;
    if (!(m.floor < shelfMinOf(m))) continue;
    const want = wantTransferQty(m);
    if (want <= 0) continue;
    const avail = subQty(state, m.id);
    if (avail >= want) continue;
    out.push({ med: m, want, avail, gap: want - avail });
  }
  return out.sort((a, b) => b.gap / Math.max(1, b.want) - a.gap / Math.max(1, a.want) || b.gap - a.gap);
}

// Real-world request: "อยากให้มีระบบตรวจชื่อยาจากใบ hosxp และชื่อยาจากแอพที่แม่นยำมากกว่านี้" — closes
// the gap between two names that are really the SAME drug but differ only in formatting
// (doubled/odd whitespace from a pasted Excel cell, a full-width parenthesis/comma some Thai
// hospital software exports instead of the plain ASCII one, a dosage number typed in Thai
// digits). Deliberately conservative — this only ever makes two ALREADY-equal-ish strings
// compare equal; it never does semantic/fuzzy matching that could merge two DIFFERENT drugs
// together, since a wrong match here means deducting stock from the wrong drug (see
// matchHosxpMed's own doc comment on why 'ambiguous' is never guessed through).
const normCache = new Map<string, string>();
function normalizeMedName(raw: string): string {
  const hit = normCache.get(raw);
  if (hit !== undefined) return hit;
  const out = normalizeMedNameUncached(raw);
  if (normCache.size > 20000) normCache.clear();
  normCache.set(raw, out);
  return out;
}
function normalizeMedNameUncached(raw: string): string {
  return raw
    .replace(/[๐-๙]/g, (ch) => String(ch.charCodeAt(0) - 0x0E50)) // Thai digits → Arabic
    .replace(/[（]/g, '(').replace(/[）]/g, ')') // full-width parens → half-width
    .replace(/[，]/g, ',') // full-width comma → half-width
    // HOSxP prefixes high-alert drugs with "(HAD) " in its name column; the app keeps that as Med.had, not in the name
    .replace(/^\s*\(\s*had\s*\)\s*/i, '')
    // a period that is not a decimal point ("mg." vs "mg") → space (no lookbehind: Safari < 16.4 cannot parse it)
    .replace(/\./g, (m, off: number, str: string) => (/\d/.test(str[off - 1] || '') && /\d/.test(str[off + 1] || '') ? m : ' '))
    .replace(/\s*([()/,+])\s*/g, '$1') // spacing around brackets/slashes/commas/plus is not significant
    .replace(/\s+/g, ' ') // any run of whitespace (incl. doubled spaces from a pasted cell) → one space
    .trim()
    .toLowerCase();
}

// Order- and punctuation-insensitive identity of a drug name. Two names with the SAME signature differ
// only by characters (periods, hyphens, spacing, case), word order, or a spelling synonym of the same
// dosage form — never by anything clinically meaningful — so they are the same product. Strength stays
// glued to its unit ("5mg" ≠ "5mcg" ≠ "5ml"), container words stay (vial ≠ amphule), and combination
// products ("A 5 + B 50") are excluded because reordering would scramble which strength belongs to which drug.
const SIG_FILLER = new Set(['of', 'and', 'for', 'use', 'pre', 'filled', 'oral', 'external', 'dose', 'pl', 'box', 'ยา']);
const SIG_UNIT: Record<string, string> = { mg: 'mg', 'มก': 'mg', mcg: 'mcg', ug: 'mcg', g: 'g', gm: 'g', gram: 'g', 'กรัม': 'g', ml: 'ml', 'มล': 'ml', iu: 'iu', unit: 'iu', units: 'iu' };
const SIG_SYN: Record<string, string> = { tab: 'tablet', tabs: 'tablet', tablets: 'tablet', 'เม็ด': 'tablet', cap: 'capsule', caps: 'capsule', capsules: 'capsule', 'แคปซูล': 'capsule', amp: 'ampoule', ampule: 'ampoule', ampoules: 'ampoule', inj: 'injection', soln: 'solution', sol: 'solution', susp: 'suspension', btl: 'bottle', 'ขวด': 'bottle', 'หลอด': 'tube' };
const sigCache = new Map<string, string | null>();
function strictSignature(raw: string): string | null {
  const hit = sigCache.get(raw);
  if (hit !== undefined) return hit;
  const out = strictSignatureUncached(raw);
  if (sigCache.size > 20000) sigCache.clear();
  sigCache.set(raw, out);
  return out;
}
function strictSignatureUncached(raw: string): string | null {
  const n = normalizeMedName(raw).replace(/แค.?บซูล/g, 'แคปซูล');
  if (/[a-z\u0E00-\u0E7F]\s*\+\s*[a-z\u0E00-\u0E7F]/.test(n)) return null;
  const toks = n.match(/[a-z\u0E00-\u0E7F]+|\d+(?:\.\d+)?/g) || [];
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (/^\d/.test(t)) {
      const nx = toks[i + 1];
      if (nx && SIG_UNIT[nx]) { out.push(t + SIG_UNIT[nx]); i++; } else out.push(t);
    } else if (!SIG_FILLER.has(t)) out.push(SIG_UNIT[t] ?? SIG_SYN[t] ?? t);
  }
  if (!out.length) return null;
  return [...new Set(out)].sort().join('|');
}

// A med matches a normalized file name either by its own `name` or by one of its admin-
// registered `hosxpAliases` (see Med.hosxpAliases's own doc comment) — same normalize-then-
// compare rule either way, just one more string allowed to count as "this drug."
function medNameCandidates(m: Med): string[] {
  return [m.name, ...(m.hosxpAliases || [])];
}

/**
 * Resolves one HOSxP file row's drug name against the active formulary. Prefers an exact
 * (case-insensitive, whitespace/punctuation-normalized — see normalizeMedName()) name match
 * against a med's `name` OR any of its `hosxpAliases`; only falls back to a substring match
 * when there's exactly one candidate — a substring match against *two or more* drugs (e.g. a
 * file listing "Amoxicillin 250" when both "Amoxicillin 250 mg" and "Amoxicillin 500 mg" exist)
 * is reported as ambiguous rather than silently picking the first one Array.find() happens to
 * hit, since guessing wrong here means deducting stock from the wrong drug.
 */
// Per-formulary lookup index, cached by the identity of the meds array (state.meds keeps its identity
// until a med actually changes). Turns the per-row match from "scan every med and re-normalise every
// name" (O(meds) regex work — a 250-row file × hundreds of miss-diagnoses froze the reconcile screen for
// tens of seconds) into O(1) map lookups; the final substring fallback still scans but on pre-normalised
// strings. Results are memoised per file name too.
interface MatchIndex {
  exact: Map<string, Med[]>;
  sig: Map<string, Med[]>;
  /** name + the drug's own unit ("Bemiparin 5,000 IU" + "Syringe"): HOSxP exports the unit in its own column, and it is joined onto the name. */
  unit: Map<string, Med[]>;
  cands: Array<{ m: Med; norms: string[] }>;
  results: Map<string, HosxpMatch>;
}
const matchIndexCache = new WeakMap<Med[], MatchIndex>();
function matchIndexOf(meds: Med[]): MatchIndex {
  let idx = matchIndexCache.get(meds);
  if (idx) return idx;
  idx = { exact: new Map(), sig: new Map(), unit: new Map(), cands: [], results: new Map() };
  const push = (map: Map<string, Med[]>, key: string, m: Med) => {
    const arr = map.get(key);
    if (!arr) map.set(key, [m]); else if (!arr.includes(m)) arr.push(m);
  };
  for (const m of meds) {
    if (!m.active) continue;
    const norms: string[] = [];
    for (const c of medNameCandidates(m)) {
      const nc = normalizeMedName(c);
      norms.push(nc);
      push(idx.exact, nc, m);
      if (m.unit) push(idx.unit, normalizeMedName(c + ' ' + m.unit), m);
      const sg = strictSignature(c);
      if (sg) push(idx.sig, sg, m);
    }
    idx.cands.push({ m, norms });
  }
  matchIndexCache.set(meds, idx);
  return idx;
}

/** Meds that are switched OFF in the app (active=false) whose name or HOSxP alias equals this file name (same
 * normalisation / strict-signature rule as an exact match — never a fuzzy guess). matchHosxpMed deliberately ignores
 * inactive meds (a closed drug must never be deducted), so such a row reads "not found"; this lets the screen say the
 * truer thing: "it exists but is turned off". */
export function inactiveMatchesFor(meds: Med[], rawName: string): Med[] {
  if (!normalizeMedName(rawName)) return [];
  return meds.filter((m) => !m.active && (sameHosxpName(m, rawName) || medNameCandidates(m).some((c) => {
    // Same drug, spelled a little differently (the app's name is a subset of the file's, strength agrees or is absent on a
    // side). Only ever used to SKIP a row that is not deducted anyway, so it is allowed to be a little looser than an active match.
    if (looksLikeCombination(rawName)) return false;
    const a = tokenizeMedName(c), f = tokenizeMedName(rawName);
    if (!a.words.length || (a.words.length < 2 && !a.numbers.length)) return false; // a lone short word proves nothing
    return a.words.every((w) => f.words.some((x) => sameWord(w, x))) && a.numbers.every((x) => f.numbers.includes(x));
  })));
}
/** The drug's name or a HOSxP name remembered for it, by the same rule as an automatic match. */
function sameHosxpName(m: Med, rawName: string): boolean {
  const n = normalizeMedName(rawName), sig = strictSignature(rawName);
  return medNameCandidates(m).some((c) => normalizeMedName(c) === n || (!!sig && strictSignature(c) === sig));
}

/** Stable key for a HOSxP file name (same normalisation as matching) — what hosxpIgnoredNames stores. */
export function hosxpNameKey(rawName: string): string { return normalizeMedName(rawName); }

/** Why an UNMATCHED file row needs no daily decision: its drug exists but is switched off in the app ('inactive'), or an admin
 * told the app this name is not stock-tracked ('ignored'). null = the pharmacist must still decide. */
export function autoSkipReason(meds: Med[], ignoredKeys: readonly string[], rawName: string): 'inactive' | 'ignored' | 'unregistered' | null {
  const off = inactiveMatchesFor(meds, rawName);
  // A switched-off drug that only resembles the name does not decide it when a drug in use resembles it as well, in the same strength and form.
  if (off.length && (off.some((m) => sameHosxpName(m, rawName)) || !suggestMedsForFileName(meds, rawName, 3).some((x) => x.diff.numbers === 'equal' && !x.diff.form))) return 'inactive';
  if (ignoredKeys.includes(normalizeMedName(rawName))) return 'ignored';
  // Nothing in the app (active) even resembles this name → the hospital does not track it here: no decision needed. A name
  // that DOES resemble an active med (possible spelling variant / different strength) still asks, so stock never drifts silently.
  // Sharing the drug's own name is enough to ask (once; the answer is remembered). Live, Dec 2026: two drugs just added to the app were skipped without a word
  // because HOSxP writes "ไม่มีในบัญชี รพ." into their names.
  return suggestMedsForFileName(meds, rawName, 1).length === 0 && !sharesDrugName(meds, rawName) ? 'unregistered' : null;
}

/** Words that many different drugs have in their names: having one in common proves nothing. */
const COMMON_WORDS = /^(?:vaccines?|injection|solutions?|suspension|ointment|cream|lotion|sodium|potassium|calcium|chloride|sul(?:f|ph)ate|hydrochloride|acetate|maleate|fumarate|citrate|phosphate|acid|vitamin|irrigation|infusion|syringe|inhaler|evohaler|accuhaler|nebules?|forte|inj|tab|cap|syr|eye|ear|drops?|gel|cr|oint|liq|mdi|ped|per|meq|units?|ยูนิต|ซีซี|หยด|กระปุก|แผง|ถุง|syrup|sterile|water|paediatric|pediatric|children|สารสกัด|สำหรับ|เตรียม|วัคซีน|เม็ด.*|แค.*ซูล|น้ำยา|ชนิด.*)$/;
/** An active drug whose name has the same distinctive word, borne by at most three drugs of the list; a word under five letters (KCl, CPM) must be identical. */
function sharesDrugName(meds: Med[], rawName: string): boolean {
  const words = tokenizeMedName(rawName).words.filter((w) => w.length >= 3 && !COMMON_WORDS.test(w));
  return words.some((w) => {
    let n = 0;
    for (const m of meds) if (m.active && medNameCandidates(m).some((c) => tokenizeMedName(c).words.some((x) => (x.length >= 5 && w.length >= 5 ? sameWord(x, w) : x === w)))) n++;
    return n > 0 && n <= 3;
  });
}

export function matchHosxpMed(meds: Med[], rawName: string): HosxpMatch {
  const idx = matchIndexOf(meds);
  const memo = idx.results.get(rawName);
  if (memo) return memo;
  const r = matchHosxpMedUncached(idx, rawName);
  idx.results.set(rawName, r);
  return r;
}

/** Everything the file's name states is also in the app's name: no word, strength or dosage form of its own. */
function saysNoOther(appName: string, fileName: string): boolean {
  const d = compareMedNames(appName, fileName);
  return !!d && d.onlyInFile.length === 0 && d.fileNumbers.every((x) => d.appNumbers.includes(x)) && !d.form && !looksLikeCombination(fileName);
}

function matchHosxpMedUncached(idx: MatchIndex, rawName: string): HosxpMatch {
  const n = normalizeMedName(rawName);
  if (!n) return { kind: 'none' };

  // A name is no longer guaranteed unique across the whole formulary — OPD and IPD versions of the same
  // drug are deliberately separate records that can share an identical name (see wardOf/Ward). Two-or-more
  // exact matches are 'ambiguous', never a silent pick of whichever record comes first.
  const exactMatches = idx.exact.get(n) || [];
  if (exactMatches.length === 1) return { kind: 'exact', medId: exactMatches[0].id };
  if (exactMatches.length > 1) return { kind: 'ambiguous', candidateIds: exactMatches.map((m) => m.id) };

  // Same drug, different characters / word order / synonym spelling → deterministic match (see strictSignature).
  const sig = strictSignature(rawName);
  if (sig) {
    const sigMatches = idx.sig.get(sig) || [];
    if (sigMatches.length === 1) return { kind: 'exact', medId: sigMatches[0].id };
    if (sigMatches.length > 1) return { kind: 'ambiguous', candidateIds: sigMatches.map((m) => m.id) };
  }

  // Exactly the app's name with exactly that drug's own unit behind it is the same drug — combination products ("0.1+3.0 %") have no strict
  // signature, so without this they were asked about although nothing differs.
  const unitMatches = idx.unit.get(n) || [];
  if (unitMatches.length === 1) return { kind: 'exact', medId: unitMatches[0].id };

  const candidates = idx.cands.filter(({ norms }) => norms.some((cn) => cn.indexOf(n) >= 0 || n.indexOf(cn) >= 0)).map((c) => c.m);
  // One tick confirms every fuzzy row at once, so a fuzzy row must already look like the same product: "Vitamin B 1" sits inside "Vitamin B 12", and
  // "Paracetamol 500 mg tab XR" contains "Paracetamol 500 mg tab". Those go to the list where a person picks the drug row by row.
  if (candidates.length === 1) return medNameCandidates(candidates[0]).some((c) => saysNoOther(c, rawName)) ? { kind: 'fuzzy', medId: candidates[0].id } : { kind: 'none' };
  if (candidates.length > 1) return { kind: 'ambiguous', candidateIds: candidates.map((m) => m.id) };
  return { kind: 'none' };
}

// Real-world request: "ต้องมีรายละเอียดบอกให้ชัดเจนเลยครับว่ายาในแอพตัวใดไม่ได้ถูกตัดจ่าย ต้องมีเหตุผล
// กำกับ เช่นจำนวนยาที่จ่าย =0 จึงไม่ได้ถูกตัดจำนวน หรือไม่พบชื่อยาในใบ Hosxp หรือสาเหตุอื่นๆ" —
// notDeductedLatestDay (ReconcileScreen.tsx) already flags WHICH regularly-dispensed meds got no
// deduction, but only after commit, and only by name — no reason. This runs on the SAME raw rows
// the match-preview table already has, BEFORE commit, so a pharmacist can actually investigate
// the real HOSxP export while there's still something to fix. Scoped to active && used30 > 0,
// same "plenty of genuinely-rare drugs go days without being dispensed" reasoning every other
// miss-detector in this app already uses (see fetchReconcileGaps' own doc comment).
export type HosxpMissReason =
  // Resolved to this med, but the file itself says 0 — correctly NOT a problem; shown so it
  // reads as "explained," not as a silent gap someone has to go double-check.
  | { kind: 'zero_qty' }
  // Nothing in the file — not even a substring — resembles this med's name at all.
  | { kind: 'not_in_file' }
  // The file's row named it as a candidate, but normalizeMedName() still found 2+ active meds
  // it could mean — the common case being the SAME name shared between an OPD and IPD record.
  | { kind: 'ambiguous'; fileText: string; otherNames: string[]; wardClash: boolean };

export interface HosxpMissEntry {
  med: Med;
  reason: HosxpMissReason;
}

// Real-world report: a screenshot of 100+ "ตัดไม่ครบ" items a day, almost all sporadically-used
// emergency/ICU injectables — see Med.dispenseDays30's own doc comment (types.ts) for the full
// story. The plain `used30 > 0` bar every "should this have been deducted today" detector used
// to share was true for ANY med with even one dispense in the last 30 days, which drowned out
// genuine name-mismatch problems under a flood of real-but-rare drugs. This is the ONE place
// that turns the raw dispenseDays30 count into a yes/no verdict — every detector in this app
// (hosxpMissReasons below, fetchReconcileGaps/notDeductedLatestDay in AppContext.tsx/
// ReconcileScreen.tsx) reads through this instead of checking used30 or dispenseDays30 directly,
// so the threshold only ever needs tuning here.
//
// REGULAR_DAYS_THRESHOLD = 10: 30 calendar days hold roughly 21-22 real business days at this
// hospital (it never reconciles weekends — see fetchReconcileGaps' own doc comment). Requiring
// at least 10 of them is "moved on about half the recent business days or more" — comfortably
// excludes a drug kept in stock for the occasional refer-back case from รพ.ยะลา (maybe 1-3 real
// dispenses a month) while still catching a genuine daily staple whose HOSxP name just stopped
// matching.
//
// Falls back to the OLD `used30 > 0` bar only when dispenseDays30 is still undefined — a med
// that predates this field, or hasn't had a recomputeUsageStats() run since it shipped. Since
// that function now runs automatically after every single HOSxP reconcile (same-day, every
// day), this fallback is self-correcting within about a day for any med with real reconcile
// history; it's deliberately the noisier OLD behavior rather than "never flag anything" during
// that short window, so a genuinely new problem is never silently invisible while this settles.
const REGULAR_DAYS_THRESHOLD = 10;
export function isRegularlyDispensed(m: Med): boolean {
  if (typeof m.dispenseDays30 === 'number') return m.dispenseDays30 >= REGULAR_DAYS_THRESHOLD;
  return m.used30 > 0;
}

export function hosxpMissReasons(meds: Med[], rows: { name: string; qty: number; match: HosxpMatch }[]): HosxpMissEntry[] {
  const regularMeds = meds.filter((m) => m.active && isRegularlyDispensed(m));
  const result: HosxpMissEntry[] = [];
  for (const m of regularMeds) {
    const resolvedRow = rows.find((r) => (r.match.kind === 'exact' || r.match.kind === 'fuzzy') && r.match.medId === m.id);
    if (resolvedRow) {
      if (resolvedRow.qty === 0) result.push({ med: m, reason: { kind: 'zero_qty' } });
      continue; // qty > 0 and resolved — deducted normally, not a miss at all
    }
    const ambiguousRow = rows.find((r) => r.match.kind === 'ambiguous' && r.match.candidateIds.includes(m.id));
    if (ambiguousRow && ambiguousRow.match.kind === 'ambiguous') {
      const otherIds = ambiguousRow.match.candidateIds.filter((id) => id !== m.id);
      const otherNames = otherIds.map((id) => meds.find((x) => x.id === id)?.name).filter((x): x is string => !!x);
      const wardClash = otherIds.length === 1 && otherNames[0] === m.name;
      result.push({ med: m, reason: { kind: 'ambiguous', fileText: ambiguousRow.name, otherNames, wardClash } });
      continue;
    }
    result.push({ med: m, reason: { kind: 'not_in_file' } });
  }
  return result;
}

/** What makes it unsure that every line of an attached HOSxP file was read, in words for the person holding the report. Empty for a normal file. */
export function hosxpReadWarnings(f: NonNullable<AppState['hosxpFileInfo']>): string[] {
  const out: string[] = [];
  if (f.totals?.wrong) out.push('แถว "รวม" ในไฟล์คือ ' + nf(f.totals.wrong.stated) + ' แต่อ่านได้ ' + nf(f.totals.wrong.read) + ' — อ่านไม่ครบหรือไฟล์ถูกแก้');
  if (f.missingNos?.length) out.push('ลำดับที่ ' + f.missingNos.slice(0, 5).join(', ') + (f.missingNos.length > 5 ? ' … (' + f.missingNos.length + ' แถว)' : '') + ' หายไปจากไฟล์');
  if (f.unread?.length) out.push('อ่านไม่ได้ ' + nf(f.unread.length) + ' แถว: ' + f.unread.slice(0, 3).join(' / ') + (f.unread.length > 3 ? ' …' : ''));
  return out;
}

/** One parsed 'hosxp_day_report' audit entry (see AuditType in types.ts for the note format). */
export interface HosxpDayReport {
  ts: number;
  fromIso: string;
  toIso: string;
  reasons: Map<string, DayMissKind>; // key: med name
  unmatchedNames: string[];
  /** Row count : total qty : first name of the file this run committed ('' for a pasted batch). */
  fingerprint: string;
  leftOut?: HosxpLeftOut[] | undefined;
}

/** The lines left out, kept on one line of the day report. A name never decides the format: it is JSON. */
export const leftOutNote = (l: readonly HosxpLeftOut[]): string => JSON.stringify(l.map((x) => [x.why, x.qty, x.name]));
function parseLeftOut(line: string | undefined): HosxpLeftOut[] | undefined {
  if (!line) return undefined;
  try { return (JSON.parse(line) as [HosxpLeftOut['why'], number, string][]).map(([why, qty, name]) => ({ why, qty, name })); } catch { return undefined; }
}

export function parseHosxpDayReport(note: string, ts: number): HosxpDayReport | null {
  const lines = note.split('\n');
  const range = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec((lines[1] || '').trim());
  if (!range) return null;
  const reasons = new Map<string, DayMissKind>();
  for (const entry of (lines[2] || '').split(' | ').map((x) => x.trim()).filter(Boolean)) {
    const m = /^\[(zero_qty|not_in_file|ambiguous)\]\s*(.+)$/.exec(entry);
    if (m) reasons.set(m[2], m[1] as DayMissKind);
  }
  const unmatchedNames = (lines[3] || '').split(' | ').map((x) => x.trim()).filter(Boolean);
  return { ts, fromIso: range[1], toIso: range[2], reasons, unmatchedNames, fingerprint: (lines[4] || '').trim(), leftOut: parseLeftOut(lines[5]) };
}

/** Whether one day's HOSxP file looks complete, judged against the med list's own usual behaviour.
 * The file lists only DISPENSED drugs, so a drug with no row is normal on a day it wasn't given — this
 * can't prove completeness, but it gives real evidence:
 *  - expected absences: each regular drug is dispensed on ~dispenseDays30/21 of business days, so on a
 *    normal day ~Σ(1 − p) of them have no row (with a binomial spread);
 *  - typical size: how many drugs recent comparable days deducted.
 * 'incomplete' when the file has materially fewer drugs than usual, or far more absences than chance
 * explains; 'complete' when both look normal; 'unknown' when there's no baseline to compare. */
/** A file covering several days (Mon file for Fri–Sun) shows up as consecutive days with the SAME drug count; counted once per file, not once per day,
 * or one big catch-up file drags the "typical size" baseline up and makes every normal single-day file look short. */
export function dedupeConsecutiveCounts(counts: number[]): number[] {
  return counts.filter((n, i) => i === 0 || n !== counts[i - 1]);
}

export function assessFileCompleteness(args: {
  deductedCount: number; actualAbsent: number; regularMeds: Med[]; recentDeductedCounts: number[];
}): FileCompleteness {
  const { deductedCount, actualAbsent, regularMeds, recentDeductedCounts } = args;
  let expectedAbsent = 0, variance = 0;
  for (const m of regularMeds) {
    // dispenseDays30 counts CALENDAR days (a Monday file covering Fri–Sun counts all three), so its base is the 30-day window, not the ~21 business days —
    // dividing by 21 over-stated how often each drug moves and under-predicted the normal "no row today" count (20 expected vs ~47 real on a normal day),
    // which flagged nearly every real file as incomplete.
    const p = typeof m.dispenseDays30 === 'number' ? Math.min(1, Math.max(0, m.dispenseDays30 / 30)) : 0.7;
    expectedAbsent += 1 - p; variance += p * (1 - p);
  }
  const sorted = recentDeductedCounts.slice().sort((a, b) => a - b);
  const typical = sorted.length >= 3 ? sorted[Math.floor(sorted.length / 2)] : null;
  const tooFewDrugs = typical !== null && deductedCount < 0.85 * typical;
  const tooManyAbsent = actualAbsent > expectedAbsent + 2 * Math.sqrt(variance) + 3;
  const verdict: FileCompleteness['verdict'] = tooFewDrugs || tooManyAbsent ? 'incomplete'
    : typical === null && regularMeds.length === 0 ? 'unknown' : typical === null ? 'unknown' : 'complete';
  return { verdict, typicalDeducted: typical, expectedAbsent: Math.round(expectedAbsent), actualAbsent };
}

/** Builds every calendar day of `monthIso` ('YYYY-MM') for ReconcileScreen's attach calendar:
 * which days a HOSxP file covers, which have none, and — for days where a regularly-dispensed med
 * got no deduction — WHY (from the persisted per-run reports; 'unknown' when none explains it).
 * Weekends and national holidays with no coverage are 'weekend' (this hospital never reconciles them); a weekend a
 * Monday catch-up file DID cover shows as attached like any other day. `deductedByDay` maps a
 * calendar day to the med ids deducted for it (every day a tx's coveredFrom..coveredTo spans). */
export function buildReconcileMonth(args: {
  monthIso: string;
  todayIso: string;
  deductedByDay: Map<string, Set<string>>;
  regularMeds: Med[];
  reports: HosxpDayReport[];
  /** Days an admin marked as already reconciled (no import recorded under their date) — shown as attached, with the mark attached. */
  acks?: ReconcileAck[];
}): ReconcileMonthDay[] {
  const { monthIso, todayIso, deductedByDay, regularMeds, reports } = args;
  const ackByDay = new Map((args.acks ?? []).map((a) => [a.iso, a] as const));
  const [y, mo] = monthIso.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const out: ReconcileMonthDay[] = [];
  // deducted-drug counts of the earlier attached days of this month — the baseline for "is today's file a normal size"
  const firstOfMonth = monthIso + '-01';
  const recentCounts: number[] = dedupeConsecutiveCounts(Array.from(deductedByDay.keys()).filter((k) => k < firstOfMonth).sort().map((k) => deductedByDay.get(k)!.size)).slice(-10);
  for (let d = 1; d <= daysInMonth; d++) {
    const dateIso = monthIso + '-' + String(d).padStart(2, '0');
    const wd = new Date(dateIso + 'T12:00:00+07:00').getUTCDay();
    const isWeekend = !isWorkingDay(dateIso);
    if (dateIso > todayIso) { out.push({ dateIso, status: 'future', deductedCount: 0, missing: [], unmatchedNames: [] }); continue; }
    const deducted = deductedByDay.get(dateIso);
    if (dateIso === todayIso && !deducted) { out.push({ dateIso, status: 'today', deductedCount: 0, missing: [], unmatchedNames: [] }); continue; }
    if (!deducted) {
      const ack = ackByDay.get(dateIso);
      if (ack && wd !== 0 && wd !== 6) { // a holiday marked before the app knew holidays keeps its mark
        out.push({ dateIso, status: 'attached', deductedCount: 0, missing: [], unmatchedNames: [], acknowledged: ack }); continue; }
      out.push({ dateIso, status: isWeekend ? 'weekend' : 'missing', deductedCount: 0, missing: [], unmatchedNames: [] });
      continue;
    }
    const covering = reports.filter((r) => r.fromIso <= dateIso && dateIso <= r.toIso).sort((a, b) => b.ts - a.ts)[0];
    const missing = regularMeds
      .filter((m) => !deducted.has(m.id))
      .map((m) => ({ med: m, reason: (covering?.reasons.get(m.name) ?? 'unknown') as DayMissKind }));
    const completeness = assessFileCompleteness({ deductedCount: deducted.size, actualAbsent: missing.length, regularMeds, recentDeductedCounts: recentCounts.slice(-10) });
    if (recentCounts[recentCounts.length - 1] !== deducted.size) recentCounts.push(deducted.size);
    // 'attached' = nothing missing, or the file demonstrably looks complete (a normal number of drugs, and no more absences than chance explains). A few
    // regularly-dispensed drugs with no row is normal (not dispensed that day) — it used to turn EVERY day amber, so the calendar could never show "แนบแล้ว".
    // 'unknown' (no baseline to compare with) stays amber: never claim complete without evidence.
    out.push({ dateIso, status: missing.length && completeness.verdict !== 'complete' ? 'partial' : 'attached', deductedCount: deducted.size, missing, unmatchedNames: covering?.unmatchedNames ?? [], leftOut: covering?.leftOut, completeness });
  }
  return out;
}

// Real-world request (this round): "การโชว์แสดง min max par ให้โชว์ตัวเลขจริงๆที่คำนวนได้จริง แต่
// หลักการเติมยา หรือเบิกยาจากคลังจะต้องเติมเป็นกล่องอยู่แล้ว ดังนั้นตอนคำนวนการเติมยา ก็ให้คำนวน
// เป็นกล่องแล้วยาถึง max พอดี หรือเกิน max ได้ตามความเหมาะสมของจำนวนยา 1 กล่องของแต่ละรายการยา" —
// an earlier fix (see the commented-out history this replaces) had roundStep() snap Min/Max/par
// themselves to whole-box multiples, on the reasoning that a mid-box target is never physically
// achievable. The user now wants the OPPOSITE split: Min/Max/par shown/stored here should be the
// real, un-rounded (except for the plain cosmetic 1/10/100 magnitude step every par already got)
// calculated numbers — the actual target a shelf is trying to reach — while the physical ACT of
// filling it (suggestTransferQty()/packStep() below, and the central-warehouse request list,
// AppContext.tsx) is what rounds up to whole boxes. That still guarantees a fill never falls short
// of the real target (suggestTransferQty always ceils now — see its own comment), it just no
// longer inflates the target ITSELF to a box multiple before that rounding even happens.
// Real-world report: METFORMIN - PL 500 mg. — a single 11,514-เม็ด day (~17x every other real
// day on record for that drug, all under 700) drove its Max straight to roundStep(11,514) via
// the old peakDayQty clamp below, completely overriding the admin's own ~4-day shelf-coverage
// intent. Nearest-rank percentile: sort ascending, pick the value at index
// ceil(p × n) − 1 (clamped into range) — plain, no interpolation, so the result is always one of
// the REAL recorded values (never a number that was never actually dispensed). With the ~20-25
// real dispense days a typical drug has in analyzeWeekdayUsage()'s 180-day peak window, p=0.9
// naturally excludes only the single most extreme day or two while staying fully responsive to
// several genuinely elevated days (a real recurring risk, not a one-off) — see Med.peakDayP90Qty's
// own doc comment (types.ts) for the full story and why this replaced a raw single-day max as
// suggestPar()'s own clamp input below.
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

/** `volatility` is the hidden safety-margin multiplier `suggestPar()` applies on top of the
 * plain daily-usage × cover-days math — previously a fixed 1.1 for every newly-added med and a
 * random 1.05–1.40 for the original seeded formulary, with no UI to see or change it, so a
 * suggested par could never be reproduced by hand. User-editable since; keep it inside a sane
 * range regardless of what gets typed in — 1.0 (no buffer) to 3.0 (a very erratic-demand drug)
 * covers every real case, and never let it collapse to 0 or negative (which would zero out or
 * invert the suggestion). Also reused as-is on the auto-computed floor derived from usageCv (see
 * its own doc comment, types.ts) — same valid range, same reasoning, one function instead of two
 * copies drifting apart. Moved here from AppContext.tsx (where it stayed a bare unexported
 * helper for addMed/updateMedFull's own sanitizing) so suggestPar() itself can use the exact same
 * clamp on the data-driven floor without duplicating it. */
export function clampVolatility(v: number): number {
  if (!isFinite(v) || v <= 0) return 1;
  return Math.round(Math.min(3, Math.max(1, v)) * 100) / 100;
}

// Real-world request (follow-up): "แทนที่ volatility (พิมพ์มือ) ด้วยค่าคำนวณจากความแปรปรวนจริง" —
// population coefficient of variation (stdev ÷ mean) of a real set of per-day dispensed
// quantities. 0 for fewer than 2 values (no real variance to measure) or a non-positive mean
// (shouldn't occur for real dispense quantities, but never divide by ≤0). See Med.usageCv's own
// doc comment (types.ts) for how this feeds suggestPar()'s volatility floor below.
export function coefficientOfVariation(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (!(mean > 0)) return 0;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  return Math.sqrt(variance) / mean;
}

// Real-world request (follow-up): "ให้จำนวนยาที่เบิกจากคลังมีจำนวนตามความเหมาะสม...ไม่น้อยเกินไป" —
// see GlobalSettings.effectiveLeadTimeDays's own doc comment (types.ts) for the full story. Every
// suggestPar() call site should use THIS instead of reading parSubCoverDays off state/settings
// directly, so an admin's possibly-stale manual setting can never quietly undersize substock par
// against a real, currently-measured central-warehouse lead time — one function instead of each
// call site repeating its own Math.max.
export function effectiveSubCoverDays(parSubCoverDays: number, effectiveLeadTimeDays: number | null | undefined): number {
  return Math.max(parSubCoverDays, effectiveLeadTimeDays || 0);
}

// Matches ReportScreen's own recurringStockouts() default minDays — 3+ separate real days within
// the last 30 is treated as a genuine recurring pattern, not one unlucky day. See
// Med.recentStockoutDays30's own doc comment (types.ts) and suggestPar()'s own use below.
const STOCKOUT_FEEDBACK_MIN_DAYS = 3;
const STOCKOUT_FEEDBACK_FACTOR = 1.3;
/** Shelf-with-substock safety buffer: the auto volatility (1 + usageCv, up to 3) already contains the weekday swing, so it is NOT multiplied by the weekday-peak factor
 * any more (the bigger of the two applies), and the auto part is capped here — the shelf is topped up every working day from a substock behind it, so it does not need
 * to hold a 3x buffer (real case: Max 4,800 = 2.5x of 4 days' use while the 21-day substock carried only 1.4x). A hand-typed volatility above this still wins. */
export const SHELF_AUTO_VOLATILITY_CAP = 1.5;

/** Every intermediate number suggestPar() used, so the UI can show "ทำไมได้เลขนี้" — the SAME computation
 * (suggestPar below just returns floor/sub/min from it), never a second copy that could drift. */
export interface ParBreakdown {
  floor: number; sub: number; min: number;
  used30: number; usedPrev30: number;
  /** how the monthly figure was formed: only one month, the 70/30 blend, or the plain 2-month average (after a quiet month) */
  monthlyRule: 'single' | 'blend' | 'average' | 'recent';
  rawDaily: number; daily: number; cappedByP90: boolean; p90: number | null;
  floorDays: number; subDays: number; hasSubstock: boolean;
  volatility: { manual: number; auto: number | null; effective: number };
  /** the busiest weekday ÷ the average (stored, from the weekday analysis) — what the settings/pattern screens show */
  weekdayFactor: number;
  /** what the shelf par actually applies: the busiest weekday counts ONCE per cover window (see suggestPar) */
  weekdayEffective: number;
  /** the safety multiplier the SHELF (Max) actually used for its cover window — max(volatility, weekday peak), not their product, when a substock stands behind it */
  shelfBuffer: number;
  criticalityFactor: number; stockoutBoost: number;
  avgFloor: number; avgSub: number; peakFloor: number;
  /** from real history (Med.demandP95ByWindow): P95 used over the shelf's cover window / over 2 days — null without enough history */
  historyMax: number | null; historyMin: number | null;
  /** Med.demandDayP90 (substock-backed shelves only) and the shelf Max / Min it implies: P90 × cover days, P90 × 2 — null when not applied */
  dayP90: number | null; p90Max: number | null; p90Min: number | null;
  /** from Med.demandP95Long: P95 really used over the substock cycle — null until ~3 months of history */
  historySub: number | null;
  /** Med.outflow (what really left the substock) × the substock cover days × OUTFLOW_BUFFER, when it raised the warehouse-facing Max — null otherwise */
  outflowMax: number | null;
  /** the warehouse-facing Max each source asks for on its own: HOSxP, the refills out of the substock, the sheet as it stands — null where there is nothing to go by */
  sources: { hosxp: number; refills: number | null; sheet: number | null };
  /** the warehouse sheet's Max when it raised the figure above what usage alone gives (sheetMinimumOf) — null when it changed nothing */
  sheetMin: number | null; usageMax: number;
  floorDrivenBy: 'average' | 'peak' | 'history' | 'p90' | 'outflow' | 'model'; subDrivenBy: 'average' | 'peak' | 'floor' | 'history' | 'outflow' | 'model';
  /** the nightly model the figures came from (utils/parModel.ts) — null while the drug has under ~4 weeks of history and the rules above decide */
  model: ModelPar | null;
  rawMin: number; minBy: 'usage' | 'half-of-max';
}

/** A sheet Max that would last longer than this is not pushed onto a med the team has set lower. */
export const SHEET_MIN_COVER_DAYS = 90;
// Real-world request: "ทำให้แอปจำค่าขั้นต่ำจากชีทไว้". The warehouse sheet's hand-set Max (data/sheetMax.ts) is a minimum under the suggested Max, so
// "ใช้ค่าแนะนำทั้งหมด" can never undo it. It counts when
//   (a) the med's own Max already sits at or above the sheet's — once the team has taken the sheet's figure, one quiet month (or an emergency drug's single use,
//       which alone would suggest Max 1) must not pull it back under; or
//   (b) the sheet's figure would be used up within SHEET_MIN_COVER_DAYS at the last two months' rate — then the team's own lower Max is the minimum.
// It only ever stops a Max from going down: the team sizes the substock for 24 days of use, so the sheet alone never raises one above what is set.
/** The minimum the warehouse sheet puts under this med's suggested Max, or null when none applies. */
export function sheetMinimumOf(m: Med): number | null {
  const sheet = SHEET_MAX[m.id]?.max ?? 0;
  if (!(sheet > 0) || bulkOf(m)) return null; // counted in another unit
  const current = usesSubstock(m) ? m.parSub : m.parFloor;
  if (current >= sheet) return sheet;
  const daily = ((m.used30 || 0) + (m.usedPrev30 || 0)) / 60;
  return current > 0 && sheet <= daily * SHEET_MIN_COVER_DAYS ? current : null;
}
/** Med.outflow is a plain average: over 24 days the busiest real stretch ran 1.24 × the average one (HOSxP history, Oct–Dec 2026). */
export const OUTFLOW_BUFFER = 1.25;
/** Largest "round" number (steps of 100 / 10 / 1) not above v. */
const roundDownStep = (v: number): number => { const step = v >= 500 ? 100 : v >= 100 ? 10 : 1; return Math.floor(v / step) * step; };

/** Hand-typed safety multipliers were seeded at 1.05–1.40 for every drug, so only one typed above this is somebody's decision: it then keeps Max at that many times the plain need. */
export const TYPED_BUFFER_FROM = 1.5;
export interface ModelPar {
  forecast: ParForecast; floor: number; sub: number; min: number;
  /** units a busy run uses: over the shelf's cover days, over 2 days, over the requisition cycle (cycleDays business days) */
  shelfNeed: number; minNeed: number; cycleNeed: number; cycleDays: number;
  /** what set the figure apart from the busy run: one big prescription (peakDayP90Qty), a hand-typed multiplier */
  floorBy: 'run' | 'case' | 'typed'; subBy: 'run' | 'case' | 'typed' | 'floor';
}
const isForecast = (f: unknown): f is ParForecast => { const x = f as Partial<ParForecast> | null | undefined; return !!x && typeof x === 'object' && Array.isArray(x.max) && x.max.length > 0 && [x.min, x.rate, x.sd, x.z, x.cycle?.w, x.cycle?.need, ...x.max].every((v) => typeof v === 'number' && Number.isFinite(v)); };
/** Max / Min / substock from the nightly model (Med.parForecast): a busy run of the cover days, in whole boxes. A shelf with no substock lives the whole requisition cycle. */
export function modelPar(m: Med, floorCoverDays: number, subCoverDays: number, boost = 1): ModelPar | null {
  const f = m.parForecast;
  if (!isForecast(f)) return null;
  const box = (v: number) => roundToBoxOrStep(v, m.packSize), backed = usesSubstock(m), W = businessDaysIn(subCoverDays);
  const typed = Number.isFinite(m.volatility) && m.volatility > TYPED_BUFFER_FROM ? m.volatility : 0;
  const one = m.peakDayP90Qty && m.peakDayP90Qty > 0 ? m.peakDayP90Qty : 0; // one ordinary big prescription always fits
  const cycle = cycleNeed(f, W) * boost, cycleTyped = typed ? f.rate * W * (backed ? 1 + (typed - 1) * Math.sqrt(Math.min(1, floorCoverDays / Math.max(1, subCoverDays))) : typed) : 0;
  const shelf = backed ? shelfNeed(f, floorCoverDays) * boost : cycle, shelfTyped = backed ? (typed ? f.rate * floorCoverDays * typed : 0) : cycleTyped;
  const floor = box(Math.max(shelf, shelfTyped, one)), sub = backed ? Math.max(box(Math.max(cycle, cycleTyped, one)), floor) : floor;
  // Min: a busy 2-day run is left; with nothing behind the shelf, half a cycle. At most 70 % of Max, or every morning asks for a small refill.
  const minNeed = (backed ? f.min : f.rate * (W / 2) + f.z * f.sd * Math.sqrt(W / 2)) * boost;
  const min = floor <= 1 ? floor : floor < 4 ? Math.max(1, Math.min(floor - 1, Math.ceil(minNeed))) : Math.max(1, Math.min(roundStep(minNeed), roundDownStep(floor * HISTORY_MIN_CAP)));
  const by = (need: number, t: number): 'run' | 'case' | 'typed' => (t > need && t >= one ? 'typed' : one > need ? 'case' : 'run');
  return { forecast: f, floor, sub, min, shelfNeed: shelf, minNeed, cycleNeed: cycle, cycleDays: W, floorBy: by(shelf, shelfTyped), subBy: backed && box(Math.max(cycle, cycleTyped, one)) < floor ? 'floor' : by(cycle, cycleTyped) };
}

/** What "ใช้ค่าแนะนำทั้งหมด" would write on this drug, or null: the one rule behind the button and the count on it. Same drugs left alone as in the weekly update:
 * locked by the team, or on a supplier hold (its use has dropped because there is none, not because nobody needs it). A shelf-only drug has no substock Max. */
export function suggestedChange(m: Med, floorCoverDays: number, subCoverDays: number): { floorMin: number; parFloor: number; parSub: number } | null {
  if (!m.active || m.parLocked || isOnStockHold(m)) return null;
  const s = suggestPar(m, floorCoverDays, subCoverDays);
  if (!s) return null;
  const parSub = usesSubstock(m) ? s.sub : m.parSub;
  return s.min === floorMinOf(m) && s.floor === m.parFloor && parSub === m.parSub ? null : { floorMin: s.min, parFloor: s.floor, parSub };
}
export function suggestPar(m: Med, floorCoverDays: number, subCoverDays: number): { floor: number; sub: number; min: number } | null {
  const b = parBreakdown(m, floorCoverDays, subCoverDays);
  return b ? { floor: b.floor, sub: b.sub, min: b.min } : null;
}

/** `opts.ignoreSheet` leaves out the sheet's minimum — for screens that compare the usage-based figure WITH the sheet.
 * `opts.withoutModel` gives the figures of the rules used before 3.424, which still decide for a drug the model has too little history for. */
export function parBreakdown(m: Med, floorCoverDays: number, subCoverDays: number, opts: { ignoreSheet?: boolean; withoutModel?: boolean } = {}): ParBreakdown | null {
  if (!(m.used30 > 0)) return null; // ไม่มีสถิติการใช้จริง ห้ามแนะนำ par (roundStep(0) จะได้ 1 เสมอ ทำให้ค่าแนะนำผิดเพี้ยน)
  const rawDaily = opts.withoutModel ? ruleDailyRate(m) : parSuggestionDailyRate(m);
  // Max / par land on whole boxes when the box is small next to them (staff fill shelves and order in boxes) — otherwise the coarse 1/10/100 step
  const boxRound = (v: number) => roundToBoxOrStep(v, m.packSize);
  // Bug fix (real-world report, follow-up — METFORMIN - PL 500 mg. AGAIN, same drug): the
  // peakDayP90Qty clamp above only ever protects the PEAK-day component of Max (peakFloor). It
  // does nothing for the AVERAGED-rate component (avgFloor below) — and that average comes
  // straight from used30/usedPrev30, which are raw 30/60-day SUMS with no outlier protection of
  // their own. If the same huge one-off dispense that used to dominate peakFloor directly also
  // happened to land within the last 30-60 days (not just the longer 180-day peak window), it's
  // STILL baked into used30 — inflating `daily` itself, which then inflates avgFloor/avgSub/
  // rawMin independently of the peak-clamp fix, reproducing the exact "Max in the tens of
  // thousands" symptom the whole fix was supposed to prevent. Caught because a user reported Max
  // back at ~11,900 even though the med's own p90 figure (SettingsScreen's peak-day panel) was
  // correctly low (hundreds) — proving the AVERAGE component, not the peak clamp, was the culprit.
  //
  // Fix: the 90th-percentile real single-day amount (peakDayP90Qty) is already a ceiling on what
  // a NORMAL busy day looks like — an averaged daily RATE mathematically can't exceed it unless
  // an extreme outlier beyond that ceiling is still contaminating the raw used30 sum. Capping
  // `daily` there removes that contamination from every multiplier below at once, not just the
  // peak clamp — while the exported parSuggestionDailyRate() (the "~N หน่วย/วัน" badge elsewhere)
  // deliberately stays UNCAPPED, since that badge's whole job is showing the honest recent rate,
  // not the par-sizing-safe one.
  const daily = parDailyRate(m, opts.withoutModel);
  // Bug fix: a med with no substock stage (usesSubstock() false — see Med.noSubstock) skips
  // straight from the central-warehouse to the OPD/IPD shelf; its shelf stock has to survive
  // the full ~2-week central-warehouse refill cycle (subCoverDays) on its own, not the short
  // few-day substock-to-shelf top-up cycle (floorCoverDays) that assumes a substock room is
  // right there to refill it quickly. Sizing its floor par off floorCoverDays (as every med
  // with a real substock buffer correctly does) chronically undersized it — there's no buffer
  // behind it to absorb the difference. Give it the same cover-days basis a substock par would
  // get, since its shelf effectively *is* its substock for stocking purposes.
  const floorDays = usesSubstock(m) ? floorCoverDays : subCoverDays;
  // Real-world request: "การใช้ยาแต่ละวันในคลินิกที่แตกต่างกัน ยาที่ใช้ในแต่ละวันก็จะต่างกัน...
  // การคำนวณ min max และ par ต้องมีความแม่นยำมากๆ" — see Med.weekdayPeakFactor's own doc comment
  // for the full reasoning. Applied to FLOOR par only (daily refill, must survive the real
  // busiest clinic day), never to substock par (its much longer ~2-week cycle already absorbs a
  // single weekday's spike on its own — see Med.weekdayPeakFactor again). Defaults to 1 (no
  // change at all) for every med this analysis hasn't run for yet.
  const weekdayFactor = m.weekdayPeakFactor || 1;
  // The shelf only has to survive ONE busiest weekday per cover window — a window of N days holds that weekday once (the week repeats it, a window of
  // ≤ 5 days cannot hold it twice), so scale just that one day: daily × (N − 1 + f) = daily × N × (1 + (f − 1) / N). The old code multiplied the WHOLE
  // window by f, as if every one of the N days were the peak day: on synthetic history (Monday-heavy / weekend-heavy clinics, refilled each business
  // morning) it held 30–40% more stock than the 1-peak-day rule and had the same 0% stockouts (and 0.2% for the weekend-heavy case it was supposed to protect).
  const peakOnce = (windowDays: number) => 1 + (weekdayFactor - 1) / Math.max(1, windowDays);
  // Real-world request: "วิเคราะห์ Min Max...ให้เหมาะกับการใช้งานหน้างานจริง" — a HIGH ALERT drug
  // (Med.had) running out on the floor is a worse failure than a non-HAD one (it's already flagged
  // this way everywhere else — printed labels, the TransferScreen "High alert" filter chip — this
  // just extends the same existing signal into the sizing math instead of leaving every HAD drug's
  // extra margin to whatever volatility someone happened to type in by hand). Floor only, same
  // reasoning as weekdayFactor — substock's long cycle already carries enough slack on its own.
  const criticalityFactor = m.had ? 1.5 : 1;
  // Real-world request (follow-up): "แทนที่ volatility (พิมพ์มือ) ด้วยค่าคำนวณจากความแปรปรวนจริง" —
  // m.volatility alone is still whatever an admin happened to type (clampVolatility()'s own doc
  // comment) — nothing stops it from sitting at the default 1.0 for a drug whose real dispensing
  // is actually quite erratic, just because nobody's gotten around to tuning it. usageCv (Med, see
  // its own doc comment) is the REAL coefficient of variation of this drug's actual per-day
  // amounts; mapped onto the same [1, 3] range m.volatility already uses (1 + cv, clamped) and
  // taken as a FLOOR under whatever the admin typed — never lets a stale/optimistic manual number
  // undercut what the real history says, but a deliberately higher manual value for a known
  // future risk (no history could show that yet) always still wins.
  const autoVolatilityFloor = m.usageCv != null ? clampVolatility(1 + m.usageCv) : 1;
  // A missing/NaN stored volatility (legacy or malformed doc) must not poison every number below with NaN.
  const effectiveVolatility = Math.max(Number.isFinite(m.volatility) ? m.volatility : 1, autoVolatilityFloor);
  // Real-world request (follow-up): "ไม่ให้ต้องเบิกยาฉุกเฉินจากคลังบ่อย" — every factor above is
  // still a FORECAST; recentStockoutDays30 (Med, see its own doc comment — real ones only since 3.413) is GROUND TRUTH
  // that a forecast already failed — this drug's floor stock actually ran dry for real, repeatedly,
  // no matter what any formula said was "enough" at the time. STOCKOUT_FEEDBACK_MIN_DAYS matches
  // ReportScreen's own recurringStockouts() threshold (3+ real days = a genuine recurring pattern,
  // not one unlucky day) — once crossed, boost BOTH floor and sub (a drug that keeps running out
  // despite a "sufficient" par might be undersized at either stage, and there's no way to tell
  // which from this signal alone, so the safer response raises both). Applied on top of (not
  // instead of) every other factor — real evidence always gets the final say.
  const stockoutBoost = (m.recentStockoutDays30 ?? 0) >= STOCKOUT_FEEDBACK_MIN_DAYS ? STOCKOUT_FEEDBACK_FACTOR : 1;
  // Real-world request: "ยาบางตัว min max par ไม่เหมาะสม...จำนวนยาในการใช้ 1 ครั้ง เยอะกว่าค่า min
  // max ปัจจุบันอย่างมาก" (เช่น phenytoin สั่ง 3 เดือน 270 เม็ดใน 1 เคส) — every multiplier above is
  // still just scaling an AVERAGED daily rate, which a genuinely large one-off dispense (infrequent
  // enough to barely move a 30-day average) can blow straight through no matter how it's scaled.
  //
  // Bug fix (real-world report, METFORMIN - PL 500 mg.): this used to clamp straight to the raw
  // peakDayQty — the single highest real day ever recorded, no matter how anomalous. For a drug
  // whose ordinary days are otherwise nowhere close (one 11,514-เม็ด day vs. every other real day
  // under 700), that ONE day dictated Max/Min entirely, completely overriding the admin's own
  // intended shelf-coverage days. peakDayP90Qty (Med, see its own doc comment and percentile()
  // just above) is a 90th-percentile figure over the same real per-day history instead — still a
  // real recorded value, still protects against a genuinely elevated/recurring demand level, but
  // no longer gets dictated by one single anomalous day. Falls back to the raw peakDayQty only
  // when p90 hasn't been computed yet for this med (same self-healing transition every field like
  // this uses elsewhere in this app).
  const weekdayEffective = peakOnce(floorDays);
  // Shelf buffer. With a substock behind the shelf: the bigger of (hand-typed volatility, auto volatility capped at SHELF_AUTO_VOLATILITY_CAP) and the weekday peak —
  // both guard the same day-to-day swing, so they are not stacked. A med with no substock keeps the full product (its shelf has to survive the whole warehouse cycle).
  const shelfVolatility = usesSubstock(m) ? Math.max(Number.isFinite(m.volatility) ? m.volatility : 1, Math.min(autoVolatilityFloor, SHELF_AUTO_VOLATILITY_CAP)) : effectiveVolatility;
  const shelfBufferFor = (windowDays: number) => (usesSubstock(m) ? Math.max(shelfVolatility, peakOnce(windowDays)) : shelfVolatility * peakOnce(windowDays));
  const shelfBuffer = shelfBufferFor(floorDays);
  // A shelf with NO substock behind it lives off the warehouse cycle: its cover (subCoverDays) is CALENDAR days, and weekends/holidays consume almost nothing — so it is
  // sized off the calendar-day rate, exactly like the substock par below. The weekday-only rate over 21+ days overstated that need by ~30/19.95 ≈ 1.5x (the same
  // day-unit mix-up the METFORMIN fix removed from the substock par). A shelf WITH a substock keeps the weekday rate over its few weekday-refill days.
  const floorRate = usesSubstock(m) ? daily : daily * (WEEKDAYS_PER_30_DAYS / 30);
  const avgFloor = boxRound(floorRate * floorDays * shelfBuffer * criticalityFactor * stockoutBoost);
  // Real-world report (METFORMIN - PL 500 mg., AGAIN): "par substock ดูเยอะเกินความจำเป็นมั้ยครับ
  // อัตราการใช้เฉลี่ย 994.9เม็ด/วัน ถ้า25วัน ก็ 24872.5 เองครับ รู้สึกว่าเลขไม่สมเหตุสมผล" — confirmed
  // the live SUGGESTED sub par (not just a stale stored one) really did land near 2.3x that naive
  // figure. `daily` above is WEEKDAYS_PER_30_DAYS-adjusted (see dailyUsageRate()'s own doc
  // comment) — a deliberately inflated "rate on an actual dispensing day", so a SHORT floor
  // refill window (a few days) can't get caught out landing entirely on busy weekdays. That's
  // exactly the same "long cycle already absorbs a single weekday's spike on its own" territory
  // weekdayFactor/criticalityFactor are already floor-only for (see their own comments above) —
  // but the weekday-only `daily` rate itself still fed straight into avgSub, over substock's much
  // longer multi-week cover window where real weekends/holidays genuinely fall inside that span
  // and consume near-zero. Multiplying a weekday-only rate by a CALENDAR day count overstated
  // real total consumption over that span by roughly 30/WEEKDAYS_PER_30_DAYS (~1.5x) — on top of
  // (not instead of) every real risk signal below (volatility/stockout boost/peak-day floor),
  // compounding into a substock par several times its real calendar need for a high-volume drug.
  // Converts back to a true calendar-day average before scaling by subCoverDays; every other
  // signal (peak-day floor, volatility, stockout boost) is untouched — those are real risk
  // signals, not a day-unit mismatch.
  const dailyCalendar = daily * (WEEKDAYS_PER_30_DAYS / 30);
  // Real-world report: "ตัวเลข min max par ดูเยอะผิดปกติ". `effectiveVolatility` (1 + usageCv, up to 3) is a buffer for the
  // day-to-day swing over a SHORT shelf window; applied unchanged to a 28-day substock window it doubled/tripled a figure that
  // already carries a full cycle of cover (e.g. CV 1.0 → par = 2.1x the plain 28-day need), because day-to-day swings largely
  // cancel out over a long window (the relative spread of an N-day total shrinks ~1/sqrt(N)). Scale the EXTRA buffer by
  // sqrt(floorDays/subDays) for the substock stage; the shelf (floor) number is untouched, and a med with no substock stage
  // (floorDays === subDays) gets the factor 1, i.e. identical to before.
  const subVolatility = 1 + (effectiveVolatility - 1) * Math.sqrt(Math.min(1, floorDays / Math.max(1, subCoverDays)));
  const avgSub = boxRound(dailyCalendar * subCoverDays * subVolatility * stockoutBoost);
  const peakBasis = m.peakDayP90Qty ?? m.peakDayQty;
  const peakFloor = peakBasis ? boxRound(peakBasis) : 0;
  // Real history (utils/demandWindows.ts): the shelf must hold what was actually used over its own cover window on a busy run of days (P95),
  // and must be refilled before less than a busy 2-day run is left. Business-day windows: a substock-backed shelf covers floorDays business days;
  // a no-substock shelf lives off the warehouse cycle (calendar days → × 5/7).
  const hist = Array.isArray(m.demandP95ByWindow) && m.demandP95ByWindow.length >= DEMAND_WINDOW_MAX ? m.demandP95ByWindow : null;
  const histWindow = Math.min(DEMAND_WINDOW_MAX, Math.max(1, Math.round(usesSubstock(m) ? floorDays : floorDays * 5 / 7)));
  const longWindow = Math.max(1, Math.round(subCoverDays * 5 / 7));
  const long = Array.isArray(m.demandP95Long) && m.demandP95Long.length >= DEMAND_LONG_WINDOW_MAX && longWindow <= DEMAND_LONG_WINDOW_MAX ? m.demandP95Long : null;
  const busyShelf = Math.max(hist?.[histWindow - 1] ?? 0, usesSubstock(m) ? 0 : long?.[longWindow - 1] ?? 0); // a shelf-only drug lives the substock's cycle: ~6 months count too
  const historyMax = busyShelf > 0 ? boxRound(busyShelf) : null;
  const historyMin = hist && hist[1]! > 0 ? hist[1]! : null;
  // Real-world request: "เกณฑ์ไหนถึงจะดีที่สุด" — a substock-backed shelf also holds P90 of one real business day × its cover days, and is refilled
  // before less than P90 × 2 is left: every day until the next top-up treated as a busy one (Med.demandDayP90, utils/demandWindows.ts).
  // Not for a no-substock shelf: over a weeks-long cycle P90 × days overstates the need (busy and quiet days cancel out).
  const dayP90 = usesSubstock(m) && typeof m.demandDayP90 === 'number' && m.demandDayP90 > 0 ? m.demandDayP90 : null;
  // …but never more than P90_HISTORY_CAP × what the busiest run of those days really used (demandP95ByWindow): for a clinic-day drug (one big day a
  // week) "every day is a busy day" doubled Max over anything ever used (THEOPHYLLINE: P90 212/day → 900 against a real busiest 4 days of ~420).
  // Replayed out-of-sample the cap kept most of the gain (shelf stockout days 22 → 13, 7 → 5, 24 → 15, 51 → 48 against the current rule) with
  // about half the extra stock.
  const capBy = (raw: number, histVal: number | undefined) => (hist && histVal != null && histVal > 0 ? Math.min(raw, histVal * P90_HISTORY_CAP) : raw);
  const p90Max = dayP90 != null ? boxRound(capBy(dayP90 * floorDays, hist?.[histWindow - 1])) : null;
  const p90Min = dayP90 != null ? roundStep(capBy(dayP90 * 2, hist?.[1])) : null;
  const model = opts.withoutModel ? null : modelPar(m, floorCoverDays, subCoverDays, stockoutBoost);
  const floor = model ? model.floor : Math.max(avgFloor, peakFloor, historyMax ?? 0, p90Max ?? 0);
  // The substock par never below the P95 of what was really used over its own cycle in business days (24 calendar days → 17): from ~6 months
  // (Med.demandP95Long) once ~3 months of history exist, before that from the ~8-week figures (Med.demandP95ByWindow, windows up to 20).
  // Full-chain replay on the real history (see EMERGENCY_SAFETY): without any emergency requisition, days without stock for patients 27 → 11
  // (10 → 4 drugs) over 15 business days; together with safety 1.0, emergency requisitions 73 → 39 (15 days) and 105 → 48 (20 days) with days
  // without stock for patients 3 → 2; substock +10 %.
  const subFromShort = !long && hist && longWindow <= DEMAND_WINDOW_MAX ? hist[longWindow - 1]! : null;
  const subP95 = long ? long[longWindow - 1]! : subFromShort;
  const historySub = subP95 != null && subP95 > 0 ? boxRound(subP95) : null;
  // A substock par below the shelf's own par can't refill the shelf even once — keep sub >= floor for a med that has a substock stage.
  const sub = model ? model.sub : usesSubstock(m) ? Math.max(avgSub, peakFloor, floor, historySub ?? 0) : Math.max(avgSub, peakFloor, historySub ?? 0);
  // Real-world request: "Min ควรอิงอัตราการใช้จริงเหมือน Max ไม่ใช่สัดส่วนคงที่ของ Max" — floorMinOf()
  // (selectors.ts) falls back to a flat 50%-of-Max default when no Min is explicitly set, which
  // makes Min track whatever Max happens to be rather than this drug's own real usage rate — a
  // fast-moving drug's Min could end up triggering too late to actually refill in time, a slow
  // mover's too early. Sized the same way Max is (daily rate × days × volatility × the same
  // weekday/criticality factors), just over HALF the days-of-cover Max represents — a reorder
  // point partway through the refill cycle, the same spirit the old 50%-of-Max fallback had, but
  // now driven by this drug's actual demand instead of a blind fraction of an unrelated number.
  //
  // Bug fix (follow-up — intermittent/lumpy-demand drugs, e.g. the METFORMIN/phenytoin cases):
  // rawMin below is always built off the same AVERAGED daily rate as avgFloor, just half the
  // days — for a drug whose Max actually comes from the peak clamp (peakFloor > avgFloor, i.e. a
  // drug that dispenses in rare large one-off events rather than a steady trickle), that averaged
  // rate is tiny almost by definition, so rawMin would trigger a reorder FAR too late for exactly
  // the drug most at risk of a sudden large case. When the peak clamp is what's actually driving
  // Max, size Min off that real Max itself instead (half of it, via halfOfMaxRounded — the same
  // "big one-off risk, not a steady trickle" framing the Max clamp itself already uses), not off a
  // near-zero averaged rate that was never representative of this drug's real demand shape.
  // Unaffected for every regular-demand drug (peakFloor <= avgFloor) — identical to before.
  //
  // Never allowed to land at or above the Max computed above (roundStep's box/magnitude rounding
  // could otherwise coincidentally round both to the same number for a low-use boxed drug) — falls
  // back to the same halfOfMaxRounded() default the rest of the app already uses in that case,
  // which is always strictly below a positive Max.
  const rawMin = roundStep(floorRate * (floorDays / 2) * shelfBufferFor(floorDays / 2) * criticalityFactor * stockoutBoost);
  const minBasis = peakFloor > avgFloor ? halfOfMaxRounded(floor) : rawMin;
  // A Max of 1 has no "below half": Min 1 (= flag when the shelf is empty). It used to come out 0 here — and 0 is an explicit "never flag low", so the bulk
  // "ตั้ง Min ตามอัตราการใช้จริง" / "ใช้ค่าแนะนำ" wrote Min 0 on every rarely-used drug with Max 1 and its empty shelf never alerted.
  const minModel = floor <= 1 ? floor : minBasis < floor ? minBasis : halfOfMaxRounded(floor);
  // never below a busy 2-day run from the real history (the shelf is refilled the next business morning), always strictly below Max
  // …capped at 70 % of Max: a Min right under Max means a tiny refill every morning. Replayed out-of-sample the 70 % cap kept the same shelf
  // stockout days (19 / 13) as no cap, with 7 % fewer refills; 60 % started losing stockout days again.
  const minHist = historyMin != null && floor > 1 ? Math.max(minModel, Math.min(floor - 1, historyMin, Math.round(floor * HISTORY_MIN_CAP))) : minModel;
  const minBusy = p90Min != null && floor > 1 ? Math.max(minHist, Math.min(floor - 1, p90Min)) : minHist;
  // The same 70 % cap on the final figure (METFORMIN: Min 9,500 under Max 10,500 asked for a small refill every single morning). Replayed on days the
  // figures had not seen, 3-day shelf: same shelf stockout days with and without the cap, fewer refills with it.
  const min = model ? model.min : usesSubstock(m) && floor >= 4 ? Math.max(1, Math.min(minBusy, roundDownStep(floor * HISTORY_MIN_CAP))) : minBusy;
  // The sheet's minimum goes on last and on the Max the warehouse requisition is sized from (par substock, or the shelf Max of a med with no substock): Min stays usage-based.
  // What really left the substock (requisitions + refills) raises that same Max where HOSxP sees less than was used; never lowers it.
  const hosxpMax = usesSubstock(m) ? sub : floor;
  const flow = m.outflow && m.outflow.perDay > 0 && !bulkOf(m) ? boxRound(m.outflow.perDay * subCoverDays * OUTFLOW_BUFFER) : 0;
  const outflowMax = flow > hosxpMax ? flow : null;
  const usageMax = outflowMax ?? hosxpMax;
  const sheet = opts.ignoreSheet ? null : sheetMinimumOf(m);
  const sheetMin = sheet != null && sheet > usageMax ? sheet : null;
  return {
    floor: usesSubstock(m) ? floor : sheetMin ?? usageMax, sub: Math.max(sub, sheetMin ?? 0, outflowMax ?? 0), min,
    sheetMin, usageMax, outflowMax, sources: { hosxp: hosxpMax, refills: flow || null, sheet: bulkOf(m) ? null : SHEET_MAX[m.id]?.max || null },
    used30: m.used30, usedPrev30: m.usedPrev30 > 0 ? m.usedPrev30 : 0,
    monthlyRule: rawDaily > monthlyDailyRate(m) ? 'recent' : !(m.usedPrev30 > 0) ? 'single' : (m.used30 * 0.7 + m.usedPrev30 * 0.3) >= (m.used30 + m.usedPrev30) / 2 ? 'blend' : 'average',
    rawDaily, daily, cappedByP90: m.peakDayP90Qty != null && rawDaily > m.peakDayP90Qty, p90: m.peakDayP90Qty ?? null,
    floorDays, subDays: subCoverDays, hasSubstock: usesSubstock(m),
    volatility: { manual: Number.isFinite(m.volatility) ? m.volatility : 1, auto: m.usageCv != null ? autoVolatilityFloor : null, effective: effectiveVolatility },
    weekdayFactor, weekdayEffective, shelfBuffer, criticalityFactor, stockoutBoost,
    avgFloor, avgSub, peakFloor,
    historyMax, historyMin, dayP90, p90Max, p90Min, historySub,
    model,
    floorDrivenBy: outflowMax != null && !usesSubstock(m) ? 'outflow' : model ? 'model' : p90Max != null && p90Max > Math.max(avgFloor, peakFloor, historyMax ?? 0) ? 'p90' : historyMax != null && historyMax > Math.max(avgFloor, peakFloor) ? 'history' : peakFloor > avgFloor ? 'peak' : 'average',
    subDrivenBy: outflowMax != null && usesSubstock(m) ? 'outflow' : model ? 'model' : historySub != null && sub === historySub && historySub > Math.max(avgSub, peakFloor, usesSubstock(m) ? floor : 0) ? 'history' : !usesSubstock(m) ? 'average' : sub === floor && floor > Math.max(avgSub, peakFloor) ? 'floor' : peakFloor > avgSub ? 'peak' : 'average',
    rawMin, minBy: minBasis < floor && !(peakFloor > avgFloor) ? 'usage' : 'half-of-max',
  };
}

// Real-world request: "อยากให้เมื่อมีการ merge เข้า main แล้ว อยากให้มีการอัพเดตเวอชั่นที่รวดเร็ว
// ตอนนี้ต้องรอนานกว่าจะขึ้นป็อปอัพให้อัพเดต" — see AppContext.tsx's meta/settings onSnapshot
// handler for the full design (scripts/publish-app-version.mjs pushes the just-deployed version
// into Firestore right after a deploy, so every open tab's live subscription to that doc gets it
// in real time instead of waiting on the service worker's own up-to-3-minute poll). Pulled out as
// its own pure predicate so this one real decision — "is there actually a newer build than the
// one I'm running?" — is unit-testable on its own, without needing to mock the service worker
// registration (not available at all in this project's test environment — virtual:pwa-register
// only exists in the real built PWA) or a live Firestore connection just to exercise one `&&`.
export function isNewerVersionAvailable(latestVersion: string | undefined, currentVersion: string): boolean {
  return !!latestVersion && latestVersion !== currentVersion;
}

export { daysUntil, DAY };


/** Lifecycle status of a user account — drives which list it appears in on the Admin screen. */
export type UserStatus = 'active' | 'pending' | 'disabled' | 'rejected';

/** Legacy docs have none of the stamp fields: a non-active one is treated as `pending` (it lands
 * in the approval queue where an Admin judges it) rather than guessed to be "disabled" from
 * lastLogin, which is also set by a pending account's own login attempts. */
export function userStatusOf(u: Pick<User, 'active' | 'approvedAt' | 'disabledAt' | 'rejectedAt'>): UserStatus {
  if (u.active) return 'active';
  if (u.rejectedAt) return 'rejected';
  if (u.approvedAt || u.disabledAt) return 'disabled';
  return 'pending';
}

export interface UserActivity { logins: number; lastActionTs: number | null; actions: number }

/** A display name as stored: runs of whitespace collapsed, trimmed. */
export function normalizeDisplayName(s: string): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}
/** Case/space-insensitive key — two accounts must never share one (history rows carry only the name). */
export function displayNameKey(s: string): string {
  return normalizeDisplayName(s).toLowerCase();
}
/** Activity for one account: its current name plus every earlier name it carried (history rows keep the name that was current when they were written). */
export function activityForUser(map: ReadonlyMap<string, UserActivity>, u: { name: string; previousNames?: readonly string[] | undefined }): UserActivity | undefined {
  const parts = [u.name, ...(u.previousNames ?? [])].map((n) => map.get(n)).filter((a): a is UserActivity => !!a);
  if (!parts.length) return undefined;
  return parts.reduce<UserActivity>((acc, a) => ({
    logins: acc.logins + a.logins,
    actions: acc.actions + a.actions,
    lastActionTs: a.lastActionTs == null ? acc.lastActionTs : acc.lastActionTs == null ? a.lastActionTs : Math.max(acc.lastActionTs, a.lastActionTs),
  }), { logins: 0, actions: 0, lastActionTs: null });
}

/** Per-user activity derived from the live (capped) auth log + tx feed, matched by display name
 * (the only identity those rows carry). It describes the recent window, not all time. */
export function userActivityByName(
  authLog: ReadonlyArray<{ type: string; by: string; ts: number }>,
  txs: ReadonlyArray<{ by?: string; ts: number }>,
): Map<string, UserActivity> {
  const out = new Map<string, UserActivity>();
  const get = (n: string) => { let a = out.get(n); if (!a) { a = { logins: 0, lastActionTs: null, actions: 0 }; out.set(n, a); } return a; };
  for (const e of authLog) if (e.type === 'login' && e.by) get(e.by).logins++;
  for (const t of txs) {
    if (!t.by) continue;
    const a = get(t.by);
    a.actions++;
    if (a.lastActionTs == null || t.ts > a.lastActionTs) a.lastActionTs = t.ts;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// HOSxP miss diagnosis. "ไม่พบในไฟล์" alone doesn't tell anyone what to do: either the drug really
// wasn't dispensed that day (HOSxP lists only dispensed drugs, so no row is the NORMAL outcome),
// or it was dispensed under a name the app can't match. This compares a missed med against the
// file names that matched NO med and says which of those it is, and exactly where the names
// differ. It only ever SUGGESTS — a wrong alias would deduct stock from the wrong drug, so the
// final add is a person's tap, and a name whose strength differs is flagged, never suggested.
// ---------------------------------------------------------------------------------------------
const NAME_STOP = new Set([
  'mg', 'mcg', 'g', 'gm', 'ml', 'iu', 'tab', 'tabs', 'tablet', 'cap', 'caps', 'capsule', 'amp', 'ampoule', 'amphule', 'vial', 'inj', 'syrup', 'susp', 'soln', 'sol',
  'pl', 'dose', 'box', 'btl', 'bottle', 'tube', 'sachet', 'strip', 'pre', 'filled', 'film', 'coated', 'of', 'and', 'for', 'oral', 'external', 'use',
  'เม็ด', 'แคปซูล', 'ขวด', 'หลอด', 'ซอง', 'กล่อง', 'มก', 'มล', 'กรัม', 'แผง', 'ชุด', 'ยา',
]);

export interface NameTokens { words: string[]; numbers: string[] }
const tokCache = new Map<string, NameTokens>();
export function tokenizeMedName(raw: string): NameTokens {
  const hit = tokCache.get(raw);
  if (hit) return hit;
  const out = tokenizeMedNameUncached(raw);
  if (tokCache.size > 20000) tokCache.clear();
  tokCache.set(raw, out);
  return out;
}
/** What this hospital writes INTO a HOSxP name about a drug it does not list ("- ไม่มียานี้ในบัญชียา รพ.กรงปินัง", "- ยา refer back", "- เฉพาะราย"): a remark, not
 * part of the drug's name. Used on normalised text (lower case, no full stops). */
const LIST_REMARK = /(?:ยา\s*)?ไม่มี[ก-๙\s]*?(?:รพ(?:\s*กรงปินัง)?|กรงปินัง)(?![ก-๙])|ยา\s*refer\s*back|เฉพาะราย|ประชาชนกลุ่มเสี่ยง/g;
function tokenizeMedNameUncached(raw: string): NameTokens {
  const n = normalizeMedName(raw).replace(LIST_REMARK, ' ').replace(/แค.?[ปบ]ซูล/g, 'แคปซูล');
  const all = n.match(/[a-z฀-๿]+|\d+(?:\.\d+)?/g) || [];
  const words: string[] = [];
  const numbers: string[] = [];
  for (const t of all) {
    if (/^\d/.test(t)) { if (!numbers.includes(t)) numbers.push(t); } else if (!NAME_STOP.has(t) && !words.includes(t)) words.push(t);
  }
  return { words, numbers };
}

function lev1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
// "same word" for matching purposes: identical, one a prefix of the other (≥4 chars — a brand
// truncated by HOSxP), or a single-character typo on a ≥5-char word.
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.startsWith(s)) return true;
  return s.length >= 5 && lev1(a, b);
}

export interface NameDiff {
  fileName: string;
  score: number;
  /** words only the app's name has / only the file's name has (the "ตรงไหนไม่ตรง"). */
  onlyInApp: string[];
  onlyInFile: string[];
  appNumbers: string[];
  fileNumbers: string[];
  /** 'equal' = both sides state a strength and they agree; 'unknown' = one side states none; 'differs' = different strength. */
  numbers: 'equal' | 'unknown' | 'differs';
  /** The dosage form the file states when the app's name states another one (tablet against ampoule), or the measure it counts in; '' when they agree. */
  form: string;
  /** True ONLY when it is safe to offer a one-tap alias: strength stated on both sides and equal with its unit (10 mg is not 10 mcg), the same words on both
   * sides (an "SR" or "forte" that only the file has needs a person; a brand in brackets does not), the same dosage form, and the file name is not a combination product.
   * Anything else is shown for a human to judge — a wrong alias deducts stock from the wrong drug. */
  safe: boolean;
}

// "X + Y" / "X/Y" between two drug words marks a combination product (Amoxicillin+Clavulanate):
// never the same product as its single-ingredient component.
function looksLikeCombination(fileName: string): boolean {
  return /[a-z\u0E00-\u0E7F]\s*\+\s*[a-z\u0E00-\u0E7F]/i.test(fileName);
}

/** Every figure with its unit, "500 mg." → 500mg; a figure without one stays bare and agrees with the same figure in any unit. */
function doseTokens(raw: string): string[] {
  const toks = normalizeMedName(raw).match(/[a-z\u0E00-\u0E7F]+|\d+(?:\.\d+)?|%/g) || [];
  return toks.flatMap((t, i) => (/^\d/.test(t) ? [t + (toks[i + 1] === '%' ? '%' : SIG_UNIT[toks[i + 1] ?? ''] ?? '')] : []));
}
function sameDoses(a: string, b: string): boolean {
  const x = doseTokens(a), y = doseTokens(b);
  const has = (t: string, all: string[]) => all.some((o) => o === t || (parseFloat(o) === parseFloat(t) && (/^[\d.]+$/.test(o) || /^[\d.]+$/.test(t))));
  return x.every((t) => has(t, y)) && y.every((t) => has(t, x));
}

export function compareMedNames(appName: string, fileName: string): NameDiff | null {
  const a = tokenizeMedName(appName);
  const f = tokenizeMedName(fileName);
  if (!a.words.length || !f.words.length) return null;
  const matchedF = new Set<number>();
  let overlap = 0;
  let strong = false;
  const onlyInApp: string[] = [];
  for (const w of a.words) {
    const idx = f.words.findIndex((x, i) => !matchedF.has(i) && sameWord(w, x));
    if (idx >= 0) { matchedF.add(idx); overlap++; if (w.length >= 4) strong = true; } else onlyInApp.push(w);
  }
  if (!overlap || !strong) return null;
  const onlyInFile = f.words.filter((_, i) => !matchedF.has(i));
  const score = (overlap / Math.min(a.words.length, f.words.length)) * 0.6 + ((2 * overlap) / (a.words.length + f.words.length)) * 0.4;
  const numbers = !a.numbers.length || !f.numbers.length
    ? 'unknown'
    : a.numbers.every((x) => f.numbers.includes(x)) || f.numbers.every((x) => a.numbers.includes(x)) ? 'equal' : 'differs';
  const rounded = Math.round(score * 100) / 100;
  const form = formClash(fileName, appName) || measureClash(fileName, appName);
  const inBrackets = tokenizeMedName((fileName.match(/\([^()]*\)/g) || []).join(' ')).words;
  const extra = onlyInFile.filter((w) => !inBrackets.includes(w) || /^(?:sr|xr|cr|er|mr|la|xl|ds|forte|plus)$/.test(w));
  const safe = numbers === 'equal' && onlyInApp.length === 0 && !extra.length && rounded >= 0.6 && !form && sameDoses(appName, fileName) && !looksLikeCombination(fileName);
  return { fileName, score: rounded, onlyInApp, onlyInFile, appNumbers: a.numbers, fileNumbers: f.numbers, numbers, form, safe };
}

/** Per med, how much a reconcile_hosxp for EXACTLY this covered range already took (the file's reported
 * qty, not the clamped floor delta). Re-attaching the same day's file then deducts only the remainder. */
export function priorReconcileByMed(txs: readonly Tx[], from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!from || !to) return out;
  for (const t of txs) {
    if (t.type !== 'reconcile_hosxp' || !t.medId || t.coveredFrom !== from || t.coveredTo !== to) continue;
    // A reversal (undo) row carries a NEGATIVE reportedQty, so summing signed values nets it out.
    const reported = t.reportedQty ?? -t.qty;
    out.set(t.medId, (out.get(t.medId) || 0) + reported);
  }
  for (const [k, v] of out) if (v <= 0) out.delete(k);
  return out;
}
/** Days a file covers, both ends included. */
export interface CoveredSpan { from: string; to: string }
export interface ReconcileCoverage {
  /** Per drug, what files lying WHOLLY inside the chosen days already took (the same days again, or a single day of them): the new file then takes only what it
   * has above that. */
  byMed: Map<string, number>;
  /** Files that share a day with the chosen range but reach outside it. A file is one total for all its days, so how much of it falls on the shared days is not
   * known: deducting the new file takes those days twice. */
  crossing: CoveredSpan[];
}
/** What earlier files already took of the days from–to. An undone file (its rows net to nothing) covers nothing. */
export function reconcileCoverage(txs: readonly Tx[], from: string, to: string): ReconcileCoverage {
  const byMed = new Map<string, number>(), crossing: CoveredSpan[] = [];
  if (!from || !to) return { byMed, crossing };
  const spans = new Map<string, CoveredSpan>();
  for (const t of txs) if (t.type === 'reconcile_hosxp' && t.coveredFrom && t.coveredTo && t.coveredFrom <= to && t.coveredTo >= from) spans.set(t.coveredFrom + '|' + t.coveredTo, { from: t.coveredFrom, to: t.coveredTo });
  for (const s of spans.values()) {
    const taken = priorReconcileByMed(txs, s.from, s.to);
    if (!taken.size) continue;
    if (s.from >= from && s.to <= to) for (const [id, q] of taken) byMed.set(id, (byMed.get(id) ?? 0) + q);
    else crossing.push(s);
  }
  return { byMed, crossing: crossing.sort((a, b) => a.from.localeCompare(b.from)) };
}
/** How a deduction says that it took only what a file has above an earlier one of the same days. */
export const DELTA_NOTE = 'ส่วนต่างจากที่เคยตัดไว้';
/** Files of other days that share a day with from–to and were deducted WHILE this one was: none of their rows was there when this deduction looked. Both took the
 * shared days, which neither could see beforehand. Only drugs this deduction took too (`mine`); a file undone meanwhile nets to nothing and is left out,
 * and so is a line that says it is the difference to what these days had already taken: that device did see this one. */
export function racedFiles(txs: readonly Tx[], seen: ReadonlySet<string>, from: string, to: string, mine: ReadonlySet<string>): { files: CoveredSpan[]; drugs: number } {
  const fresh = txs.filter((t) => !seen.has(t.id) && !!t.medId && mine.has(t.medId) && !t.note?.includes(DELTA_NOTE)), files: CoveredSpan[] = [], drugs = new Set<string>();
  const spans = new Map(fresh.filter((t) => t.type === 'reconcile_hosxp' && t.coveredFrom && t.coveredTo && t.coveredFrom <= to && t.coveredTo >= from && !(t.coveredFrom === from && t.coveredTo === to)).map((t) => [t.coveredFrom + '|' + t.coveredTo, { from: t.coveredFrom!, to: t.coveredTo! }]));
  for (const x of spans.values()) {
    const took = priorReconcileByMed(fresh, x.from, x.to);
    if (took.size) { files.push(x); for (const id of took.keys()) drugs.add(id); }
  }
  return { files: files.sort((x, y) => x.from.localeCompare(y.from)), drugs: drugs.size };
}
/** The days of from–to that the given files cover, and those they do not, each as stretches. */
export function splitCovered(from: string, to: string, files: readonly CoveredSpan[]): { shared: CoveredSpan[]; free: CoveredSpan[] } {
  const shared: CoveredSpan[] = [], free: CoveredSpan[] = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) {
    const into = files.some((f) => f.from <= d && f.to >= d) ? shared : free, last = into[into.length - 1];
    if (last && addDaysIso(last.to, 1) === d) last.to = d; else into.push({ from: d, to: d });
  }
  return { shared, free };
}
/** Stretches BETWEEN two files that hold a working day no file covers and nobody has explained ("ตัดไปแล้วในไฟล์อื่น"). "Deducted up to the 3rd" says nothing of
 * them: attached out of order, the days in the middle left the home screen the moment the newer file was in. */
export function uncoveredStretches(files: readonly CoveredSpan[], acked: ReadonlySet<string> = new Set(), sinceIso = ''): CoveredSpan[] {
  const out: CoveredSpan[] = [];
  let upTo = '';
  for (const f of [...files].filter((x) => isPlausibleCoveredDay(x.from) && isPlausibleCoveredDay(x.to)).sort((a, b) => a.from.localeCompare(b.from))) {
    if (upTo) {
      const a = addDaysIso(upTo, 1), b = addDaysIso(f.from, -1);
      let open = false;
      for (let d = a; d <= b; d = addDaysIso(d, 1)) if (d >= sinceIso && isWorkingDay(d) && !acked.has(d)) open = true;
      if (open) out.push({ from: a, to: b });
    }
    if (f.to > upTo) upTo = f.to;
  }
  return out;
}

/** What an earlier run of the same days still covers once this file's own finished rows are taken off — for a run that stopped half-way. Without it, the
 * rows still to do would be deducted in full although an earlier file (or a save that only LOOKED failed) already took them. */
export function priorLeftAfter(prior: ReadonlyMap<string, number>, rows: readonly { qty: number; match: HosxpMatch }[], applied: ReadonlySet<number>): Map<string, number> {
  const left = new Map(prior);
  for (const i of applied) {
    const r = rows[i];
    if (!r || (r.match.kind !== 'exact' && r.match.kind !== 'fuzzy')) continue;
    const n = (left.get(r.match.medId) ?? 0) - r.qty;
    if (n > 0) left.set(r.match.medId, n); else left.delete(r.match.medId);
  }
  return left;
}

/** A file to deduct is for some days, at most a long holiday or a catch-up of some weeks. A longer range is a slip of the date field. */
export const coveredTooLong = (from: string, to: string): boolean => Date.parse(to) - Date.parse(from) > 62 * DAY;
/** The covered days the app knows of: what fetchCoveredSpans read (three weeks back), plus the files in the live window (another device may just have added one). */
export function reconcileHoles(spans: readonly CoveredSpan[] | null, txs: readonly Tx[], acks: readonly { iso: string }[], nowTs: number): CoveredSpan[] {
  if (!spans) return []; // not read yet: never claim a missing day that cannot be proved
  const live = liveReconcileRows(txs).flatMap((t) => (t.coveredFrom && t.coveredTo ? [{ from: t.coveredFrom, to: t.coveredTo }] : []));
  return uncoveredStretches([...spans, ...live], new Set(acks.map((a) => a.iso)), isoDate(nowTs - HOLE_LOOKBACK_DAYS * DAY));
}
export const HOLE_LOOKBACK_DAYS = 21;
/** Why a file that shares days with an earlier one must not simply be deducted, and what to pull from HOSxP instead. */
export function crossingText(from: string, to: string, crossing: readonly CoveredSpan[]): { title: string; text: string } {
  const { shared, free } = splitCovered(from, to, crossing), say = (x: readonly CoveredSpan[]) => x.map((r) => thRangeLabelIso(r.from, r.to)).join(' และ ');
  return free.length
    ? { title: 'บางวันในไฟล์นี้ตัดยอดไปแล้ว', text: say(shared) + ' ตัดยอดไปแล้วในไฟล์ของ ' + say(crossing) + ' ถ้าตัดไฟล์นี้จะหักซ้ำ — ดึงรายงาน HOSxP ใหม่เฉพาะ ' + say(free) + ' แล้วแนบแทน' }
    : { title: 'ไฟล์นี้ตัดยอดไปแล้ว', text: say(shared) + ' ตัดยอดไปแล้วในไฟล์ของ ' + say(crossing) + ' — ไม่ต้องตัดอีก ถ้าตัดจะหักซ้ำ' };
}

export type HosxpDateStatus = 'verified' | 'off_schedule' | 'mismatch' | 'unreadable';
/** Is this attached file provably the one for the range about to be deducted? 'verified' only when the file's
 * OWN stated date equals the covered range AND that range is exactly what is due (the day after the last
 * reconcile … yesterday). Anything else needs an explicit human confirmation — the app never assumes. */
export function hosxpDateCheck(fileRange: { from: string; to: string } | null, coveredFrom: string, coveredTo: string, expectedFrom: string, expectedTo: string): HosxpDateStatus {
  if (!fileRange) return 'unreadable';
  if (fileRange.from !== coveredFrom || fileRange.to !== coveredTo) return 'mismatch';
  if (fileRange.from < expectedFrom || fileRange.to > expectedTo) return 'off_schedule';
  return 'verified';
}
/** The same check with everything else that is known. A file that fills a stretch left open between two others is the right one by its own date. The real HOSxP
 * report prints no covered day at all, only its name states it: that is proof when it names the days that are due (or missing) — a
 * single day out of three is not: it may as well be the day the file was saved. And whatever the dates say, a report printed on a day it is meant to cover was pulled
 * before that day was over. */
export function hosxpDateStatus(file: Pick<NonNullable<AppState['hosxpFileInfo']>, 'dateRange' | 'nameRange' | 'printedOn'>, coveredFrom: string, coveredTo: string, expectedFrom: string, expectedTo: string, holes: readonly CoveredSpan[]): HosxpDateStatus {
  if (printedTooEarly(file, coveredTo)) return 'off_schedule';
  if (!file.dateRange && file.nameRange) {
    const same = (x: CoveredSpan) => x.from === coveredFrom && x.to === coveredTo;
    // a range written out by hand that begins where the last file ended is meant, even when more days follow in the next file
    const next = coveredFrom === expectedFrom && coveredTo > coveredFrom && coveredTo <= expectedTo;
    return same(file.nameRange) && (next || [{ from: expectedFrom, to: expectedTo }, ...holes].some(same)) ? 'verified' : 'unreadable';
  }
  const st = hosxpDateCheck(file.dateRange, coveredFrom, coveredTo, expectedFrom, expectedTo);
  return st === 'off_schedule' && holes.some((h) => h.from <= coveredFrom && h.to >= coveredTo) ? 'verified' : st;
}
/** Printed on a day it should cover, before the clinic had closed (16:00): what was dispensed later that day is not in it. */
export const printedTooEarly = (file: Pick<NonNullable<AppState['hosxpFileInfo']>, 'printedOn'>, coveredTo: string): boolean => !!file.printedOn && !!coveredTo && file.printedOn < coveredTo + 'T16:00';

/** How many working days an inclusive ISO range holds, at least 1 — the unit a med's daily usage rate is in. */
export function weekdaysInRange(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso || fromIso > toIso) return 1;
  let n = 0;
  for (let t = new Date(fromIso + 'T12:00:00Z').getTime(); t <= new Date(toIso + 'T12:00:00Z').getTime(); t += DAY) {
    if (isWorkingDay(new Date(t).toISOString().slice(0, 10))) n++;
  }
  return Math.max(1, n);
}

export interface UnusualDispense { kind: 'high' | 'no_history'; qty: number; expected: number; ratio: number }
/** Is this file quantity far above what the drug normally moves? Catches a multi-day file attached to a one-day range, a wrong unit (40 units booked as 40
 * vials) or a typo — BEFORE the floor is deducted. "Normal" is the amount on a day the drug IS given (many are given twice a week, in one go), or the average
 * over working days when that is more. Measured on 33 real files of Nov–Dec 2026: the old rule (4× the working-day average, 30 units above) asked 8 times per
 * file, nearly always about an ordinary clinic day, and let 20 vials of a one-vial-a-day drug through; this one asks 1.7 times. A drug with no 30-day history is
 * flagged from 100 tablets or 30 of anything else. */
export function unusualDispense(med: Med, qty: number, businessDays: number, calendarDays = businessDays): UnusualDispense | null {
  if (!(qty > 0)) return null;
  if (med.used30 <= 0) return qty >= (isTablet(med.name + ' ' + med.unit) ? 100 : 30) ? { kind: 'no_history', qty, expected: 0, ratio: Infinity } : null;
  const known = typeof med.dispenseDays30 === 'number' && med.dispenseDays30 > 0;
  const expected = Math.max(dailyUsageRate(med) * Math.max(1, businessDays), known ? (med.used30 / med.dispenseDays30!) * Math.max(1, calendarDays) : 0);
  if (qty >= expected * 5 && qty - expected >= (known ? 8 : 30)) return { kind: 'high', qty, expected, ratio: qty / Math.max(expected, 0.01) };
  return null;
}

/** The reverse of diagnoseMiss: a file row that matched NO med → which app meds could it be, and
 * exactly which words/strength differ. Safe-to-alias first, then needs-a-human, then different
 * strength; best score first within each. Never decides anything itself. */
export function suggestMedsForFileName(meds: Med[], fileName: string, limit = 3): Array<{ med: Med; diff: NameDiff }> {
  const out: Array<{ med: Med; diff: NameDiff }> = [];
  for (const m of meds) {
    if (!m.active) continue;
    const d = compareMedNames(m.name, fileName);
    if (d && d.score >= 0.5) out.push({ med: m, diff: d });
  }
  const rank = (c: NameDiff) => (c.safe ? 0 : c.numbers === 'differs' || c.form ? 2 : 1);
  out.sort((x, y) => rank(x.diff) - rank(y.diff) || y.diff.score - x.diff.score);
  return out.slice(0, limit);
}

export type MissVerdict =
  /** A file name is the same drug spelled differently AND passes every safety check (see NameDiff.safe) → one-tap alias. */
  | 'rename_candidate'
  /** A similar name exists but it can't be confirmed as the same product (e.g. Insulin NPH vs Insulin Glargine,
   * or a combination product) — shown for a pharmacist to judge, never one-tap. */
  | 'needs_review'
  /** A file name has the same drug name but a different strength — likely a different product. */
  | 'strength_mismatch'
  /** No file name resembles it; it was probably simply not dispensed that day. */
  | 'likely_no_dispense'
  /** No similar name, yet the drug is dispensed almost every day — check the file. */
  | 'suspicious';

export interface MissDiagnosis {
  verdict: MissVerdict;
  /** best-first, at most 3 */
  candidates: NameDiff[];
  /** how often this drug is normally dispensed: CALENDAR days out of the last 30 (a Monday file covers Fri–Sun and counts for all three) */
  dispenseDays30: number | null;
}

/** What Med.dispenseDays30 counts out of. It used to be compared with the 21 business days of a month: "normally dispensed 29 of ~21 days", and a drug given on 6 days of 10 was
 * reported as suspicious whenever it was missing from a file. */
export const USAGE_WINDOW_DAYS = 30;
export function diagnoseMiss(med: Med, fileNames: readonly string[], meds: Med[]): MissDiagnosis {
  const seen = new Set<string>();
  const cands: NameDiff[] = [];
  for (const fn of fileNames) {
    const key = normalizeMedName(fn);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // A name that already resolves to a med is not a candidate (it's matched, just not THIS med).
    if (matchHosxpMed(meds, fn).kind !== 'none') continue;
    const d = compareMedNames(med.name, fn);
    if (d && d.score >= 0.5) cands.push(d);
  }
  // Rank: safe-to-alias, then needs-a-human, then different-strength; best score first within each.
  const rank = (c: NameDiff) => (c.safe ? 0 : c.numbers === 'differs' ? 2 : 1);
  cands.sort((x, y) => rank(x) - rank(y) || y.score - x.score);
  const top = cands.slice(0, 3);
  const days = typeof med.dispenseDays30 === 'number' ? Math.min(USAGE_WINDOW_DAYS, med.dispenseDays30) : null;
  let verdict: MissVerdict;
  if (top[0]?.safe) verdict = 'rename_candidate';
  else if (top[0] && top[0].numbers !== 'differs') verdict = 'needs_review';
  else if (top[0]) verdict = 'strength_mismatch';
  else if (days !== null && days >= 26) verdict = 'suspicious';
  else verdict = 'likely_no_dispense';
  return { verdict, candidates: top, dispenseDays30: days };
}


export interface ReconcileReminder {
  /** 'ok' = nothing to do; 'due' = yesterday's file not attached yet; 'overdue' = 2+ working days behind */
  level: 'ok' | 'due' | 'overdue';
  /** working days (Mon–Fri, national holidays left out) after the last covered day, up to yesterday, that no file has covered */
  missingWeekdays: number;
  /** first / last missing working day (ISO) */
  firstMissingIso: string | null;
  lastMissingIso: string | null;
}

/** The working days that wait for a file: after the last covered day, up to yesterday. A national holiday is like a Saturday: its dispensing comes with the
 * file of the working day before it, so it is not a day somebody forgot (31 Dec and 1 Jan used to be counted, and the red banner greeted 4 January). */
export function missingReconcileDays(lastCoveredTo: string, nowTs: number, acks: readonly { iso: string }[] = []): string[] {
  const out: string[] = [], acked = new Set(acks.map((a) => a.iso)); // an admin said these were deducted already, in a file saved under another date
  const yesterdayIso = isoDate(nowTs - DAY);
  for (let ts = new Date(lastCoveredTo + 'T12:00:00+07:00').getTime() + DAY; isoDate(ts) <= yesterdayIso; ts += DAY) if (isWorkingDay(isoDate(ts)) && !acked.has(isoDate(ts))) out.push(isoDate(ts));
  return out;
}

/** "Has the daily HOSxP file been attached?" — pure. This hospital never reconciles on Sat/Sun or a holiday (a Monday file covers Fri–Sun), so
 * those days never nag and are never counted as missing. One missing day = 'due' (shown from 08:00 Bangkok, when
 * yesterday's file exists); two or more = 'overdue' (shown any time). `lastCoveredTo` null = never reconciled / unknown → 'ok'
 * (never claim a delay we cannot prove). */
export function reconcileReminder(lastCoveredTo: string | null, nowTs: number, acks: readonly { iso: string }[] = []): ReconcileReminder {
  const none: ReconcileReminder = { level: 'ok', missingWeekdays: 0, firstMissingIso: null, lastMissingIso: null };
  if (!lastCoveredTo) return none;
  if (!isWorkingDay(isoDate(nowTs))) return none;
  const days = missingReconcileDays(lastCoveredTo, nowTs, acks);
  const n = days.length, first = days[0] ?? null, last = days[n - 1] ?? null;
  if (n === 0) return none;
  if (n === 1) {
    const hour = Number(new Date(nowTs).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }));
    if (hour < 8) return { level: 'ok', missingWeekdays: n, firstMissingIso: first, lastMissingIso: last };
    return { level: 'due', missingWeekdays: n, firstMissingIso: first, lastMissingIso: last };
  }
  return { level: 'overdue', missingWeekdays: n, firstMissingIso: first, lastMissingIso: last };
}

/** Last day a reconcile covers: the live txs window first, else the one-off server read (see AppContext's fetchLatestReconcileRow).
 * An "uncertain" fetched row (the newest one was a reversal) is ignored — never claim coverage we cannot prove. Days right after it that an admin marked as
 * deducted already (with the days off before them) are behind us too: the next file starts after them, or they would be taken twice. */
export function effectiveLastCoveredTo(txs: Tx[], fetched: { coveredTo: string | null; uncertain: boolean } | null, acks: readonly { iso: string }[] = []): string | null {
  let last = lastReconcileCoveredToIso(txs) ?? (fetched && !fetched.uncertain && isPlausibleCoveredDay(fetched.coveredTo) ? fetched.coveredTo : null);
  const acked = new Set(acks.map((a) => a.iso));
  while (last) {
    let d = addDaysIso(last, 1);
    while (!acked.has(d) && !isWorkingDay(d)) d = addDaysIso(d, 1);
    if (!acked.has(d)) break;
    last = d;
  }
  return last;
}


// ---------------------------------------------------------------------------------------------
// "What will this file actually deduct for?" — the plain-language read-back shown before a HOSxP import is committed, and the checks that catch a
// range that is shorter / later / earlier than what is outstanding. Pure (ISO 'YYYY-MM-DD' in, counts out). Weekends carry no files of their own in
// this hospital (a Monday file covers Fri–Sun), so an uncovered stretch made only of Sat/Sun is never a problem.
// ---------------------------------------------------------------------------------------------
export interface CoveredRangeSummary {
  /** calendar days in the chosen range (inclusive) */
  days: number;
  /** working days in it (Mon–Fri, national holidays left out) */
  workdays: number;
  /** working days between the last covered day and the chosen start that no file covers (the range starts too late) */
  skippedBefore: { workdays: number; fromIso: string; toIso: string } | null;
  /** working days between the chosen end and yesterday that stay uncovered (the range stops short of yesterday) */
  shortOfYesterday: { workdays: number; fromIso: string; toIso: string; hasHoliday: boolean } | null;
  /** Only days off (weekend, holiday) between the last covered day and this range, or between it and today, and no file has them. What was dispensed on them would never be deducted. */
  daysOffLeft: { days: number; fromIso: string; toIso: string } | null;
  /** calendar days the range shares with what the last import already covered (would be deducted twice) */
  overlapDays: number;
}
function addDaysIso(iso: string, n: number): string { return new Date(Date.parse(iso + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10); }
function workdaysBetween(fromIso: string, toIso: string): number { // same calendar as missingReconcileDays: on 4 January "2 working days not deducted" meant 31 Dec and 1 Jan
  let n = 0;
  for (let d = fromIso; d <= toIso; d = addDaysIso(d, 1)) if (isWorkingDay(d)) n++;
  return n;
}
export function summarizeCoveredRange(args: { fromIso: string; toIso: string; lastCoveredTo: string | null; yesterdayIso: string }): CoveredRangeSummary | null {
  const { fromIso, toIso, lastCoveredTo, yesterdayIso } = args;
  if (!fromIso || !toIso || fromIso > toIso) return null;
  const days = Math.round((Date.parse(toIso + 'T12:00:00Z') - Date.parse(fromIso + 'T12:00:00Z')) / DAY) + 1;
  const workdays = workdaysBetween(fromIso, toIso);
  let skippedBefore: CoveredRangeSummary['skippedBefore'] = null, daysOffLeft: CoveredRangeSummary['daysOffLeft'] = null;
  const off = (a: string, b: string) => ({ days: Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY) + 1, fromIso: a, toIso: b });
  let overlapDays = 0;
  if (lastCoveredTo) {
    const next = addDaysIso(lastCoveredTo, 1);
    if (fromIso > next) {
      const w = workdaysBetween(next, addDaysIso(fromIso, -1));
      if (w > 0) skippedBefore = { workdays: w, fromIso: next, toIso: addDaysIso(fromIso, -1) }; else daysOffLeft = off(next, addDaysIso(fromIso, -1));
    } else if (fromIso <= lastCoveredTo) {
      const end = toIso < lastCoveredTo ? toIso : lastCoveredTo;
      overlapDays = Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(fromIso + 'T12:00:00Z')) / DAY) + 1;
    }
  }
  let shortOfYesterday: CoveredRangeSummary['shortOfYesterday'] = null;
  const done = lastCoveredTo && lastCoveredTo > toIso ? lastCoveredTo : toIso; // a late file: the days after it are in already
  if (done < yesterdayIso) {
    const a = addDaysIso(done, 1);
    const w = workdaysBetween(a, yesterdayIso);
    if (w > 0) {
      let hasHoliday = false;
      for (let d = a; d <= yesterdayIso; d = addDaysIso(d, 1)) if (!isWorkingDay(d)) { hasHoliday = true; break; }
      shortOfYesterday = { workdays: w, fromIso: a, toIso: yesterdayIso, hasHoliday };
    } else daysOffLeft = off(a, yesterdayIso);
  }
  return { days, workdays, skippedBefore, shortOfYesterday, daysOffLeft, overlapDays };
}

// ---------------------------------------------------------------------------------------------
// Sheet Max vs. the Max the app derives from real usage
// ---------------------------------------------------------------------------------------------
// Real-world request: "ใช้ข้อมูล max จากชีท และ max จากการคำนวณในการใช้จริงในแอป มาเปรียบเทียบกัน".
// The hospital's old Google-Sheet requisition had a hand-typed Max per drug (data/sheetMax.ts); the app
// sizes its own par from HOSxP usage (suggestPar). The warehouse requisition asks for
// "par − what is in substock", so the figure that does the same job as the sheet's Max is the substock
// par (`sub`) — not floor + sub, which would count the shelf twice (checked against the sheet: median
// sheet Max ÷ substock par ≈ 0.8, ÷ (floor+sub) ≈ 0.56).
export type SheetMaxVerdict = 'sheet_low' | 'close' | 'sheet_high' | 'no_usage';
export interface SheetMaxComparison {
  sheetMax: number;
  /** null while the med has no real usage statistics (suggestPar refuses to guess) */
  appMax: number | null;
  /** the substock par currently saved on the med (what the requisition really uses today) */
  currentPar: number;
  /** sheetMax ÷ appMax */
  ratio: number | null;
  verdict: SheetMaxVerdict;
}
export const SHEET_MAX_LOW_RATIO = 0.7;
export const SHEET_MAX_HIGH_RATIO = 1.5;
export function compareSheetMax(m: Med, sheetMax: number, floorCoverDays: number, subCoverDays: number): SheetMaxComparison {
  const sug = parBreakdown(m, floorCoverDays, subCoverDays, { ignoreSheet: true });
  const currentPar = usesSubstock(m) ? m.parSub : m.parFloor;
  if (!sug) return { sheetMax, appMax: null, currentPar, ratio: null, verdict: 'no_usage' };
  const appMax = usesSubstock(m) ? sug.sub : Math.max(sug.floor, sug.sub);
  const ratio = appMax > 0 ? sheetMax / appMax : null;
  const verdict: SheetMaxVerdict = ratio == null ? 'no_usage' : ratio < SHEET_MAX_LOW_RATIO ? 'sheet_low' : ratio > SHEET_MAX_HIGH_RATIO ? 'sheet_high' : 'close';
  return { sheetMax, appMax, currentPar, ratio, verdict };
}

// ---------------------------------------------------------------------------------------------
// Emergency requisition: "will this drug run out before the next regular delivery arrives?"
// ---------------------------------------------------------------------------------------------
// Real-world request: "พัฒนาระบบการคำนวณ min max ... ให้ฉลาดที่สุด ใช้งานได้จริง / ลดการเบิกฉุกเฉินได้จริง". The old 🚨 fired whenever the
// substock fell under a fixed 40 % of par — which every normally-used drug does a few days before each regular round, so most 🚨 were not
// emergencies at all. Replayed on the real HOSxP history (19 Oct – 8 Dec 2026, 192 drugs, rounds every 14 days, delivery 7 days later) the
// fixed-Min rule raised 28 emergency requisitions; this rule raised 4, with the substock running dry on 0 days under both (same shelf stockouts).
// The question it asks is the real one: all stock on hand (substock + shelf) against the real usage rate × the days until the next delivery
// actually lands — the delivery already ordered for this drug when it is on the last requisition, otherwise the next regular round
// (utils/requisitionRounds.ts) + the warehouse lead time.
// Safety margin 1.0 (was 1.3): the rate it uses is already the HIGHER of the 30-day and the last-10-business-days rate, updated after every
// HOSxP import. A full-chain replay on the real history (28 Sep – 8 Dec 2026, 176 drugs, Min/Max/par built only from the days before the test
// window, shelf refilled each business morning, rounds every 14 days + 7 days delivery, emergency delivery 2 business days) gave the SAME days
// without stock for patients at 1.0, 1.15 and 1.3 (15- and 20-day windows), while 1.3 raised ~40 % more emergency requisitions (73 vs 51 / 105 vs 67).
export const EMERGENCY_SAFETY = 1.0;
export interface EmergencyAssessment {
  emergency: boolean;
  /** whole days the stock on hand lasts at the usage rate (null without usage statistics) */
  daysLeft: number | null;
  /** calendar days until the next delivery is expected */
  horizonDays: number;
  /** ISO date the next delivery is expected */
  arrivalIso: string;
  basis: 'ordered' | 'next-round' | 'no-usage';
  /** Emergency requisitions only: how much to ask for so the stock lasts until the REGULAR delivery after the one it bridges to, at today's
   * rate (never less than topping the substock up to par). 0 when not an emergency or without usage statistics. */
  emergencyQty: number;
}
export function assessEmergency(m: Med, curSub: number, opts: { now: number; request?: WhRequestLine | undefined; leadDays?: number }): EmergencyAssessment {
  const lead = opts.leadDays ?? WH_LEAD_DAYS;
  const todayIso = isoDate(opts.now);
  const dayStart = (iso: string) => Date.parse(iso + 'T00:00:00+07:00');
  const round = requisitionRoundFor(todayIso);
  const ordered = isAwaitingRequest(opts.request, opts.now, lead);
  let arrivalMs: number;
  let basis: EmergencyAssessment['basis'];
  if (ordered && opts.request) {
    arrivalMs = Math.max(whSince(opts.request) + lead * DAY, opts.now + DAY);
    basis = 'ordered';
  } else {
    // This round still to be printed today → it can ride on today's requisition; otherwise it waits for the next round.
    const orderIso = round.isDueToday ? todayIso : round.next.iso;
    arrivalMs = dayStart(orderIso) + lead * DAY;
    basis = 'next-round';
  }
  const horizonDays = Math.max(1, Math.ceil((arrivalMs - opts.now) / DAY));
  const arrivalIso = isoDate(arrivalMs);
  if (!(m.used30 > 0)) {
    // no usage statistics → no forecast: keep the old Min rule so a drug that is really empty is still flagged
    const em = isBelowSubMin(m, curSub) && !ordered;
    return { emergency: em, daysLeft: null, horizonDays, arrivalIso, basis: 'no-usage', emergencyQty: em ? Math.max(0, m.parSub - subSupplyOf(m, curSub)) : 0 };
  }
  if (isOnStockHold(m)) return { emergency: false, daysLeft: null, horizonDays, arrivalIso, basis, emergencyQty: 0 };
  // A drug with NO substock (liquids, inhalers, lotions — received straight onto the shelf) is assessed the same way on its shelf stock alone.
  // It used to be skipped entirely, so it could run out before the next regular delivery without any 🚨 (the LINE alert already flagged it).
  // Full-chain replay on the real history for these 52 drugs: days without stock for patients 23–27 → 0 with this rule.
  const noSub = !usesSubstock(m);
  const dailyCalendar = calendarDailyRate(m);
  const onHand = curSub + m.floor;
  const daysLeft = Math.floor(onHand / dailyCalendar);
  const emergency = onHand < dailyCalendar * horizonDays * EMERGENCY_SAFETY;
  // Real-world request: "ลดการเบิกฉุกเฉิน" — asking only for "up to par" repeated the emergency for a drug whose use had jumped (par still sized on
  // the old rate): the next regular order, again sized on that par, fell short too. Ask for enough to reach the regular delivery AFTER the one
  // this emergency bridges to, at today's rate. Full-chain replay on the real history (see EMERGENCY_SAFETY): emergency requisitions 39 → 21
  // (15 business days) and 48 → 33 (20), same days without stock for patients, substock +2 %.
  let emergencyQty = 0;
  if (emergency) {
    const orderIso = ordered ? todayIso : round.isDueToday ? todayIso : round.next.iso;
    const followIso = requisitionRoundFor(orderIso).next.iso;
    const followArrival = dayStart(followIso) + lead * DAY;
    const outstanding = ordered && opts.request ? Math.max(0, opts.request.qty - opts.request.received) : 0;
    const cover = Math.ceil(dailyCalendar * Math.ceil((followArrival - opts.now) / DAY)) - onHand - outstanding;
    const raw = Math.max(0, cover, noSub ? m.parFloor - onHand : m.parSub - subSupplyOf(m, curSub));
    emergencyQty = m.packSize && m.packSize > 1 && raw > 0 ? Math.ceil(raw / m.packSize) * m.packSize : Math.ceil(raw);
  }
  return { emergency, daysLeft, horizonDays, arrivalIso, basis, emergencyQty };
}

/** Where a requisition's balance for this drug is counted: the substock room, or the dispensing shelf when it has no substock. */
export const reqCountPlace = (m: Med): 'sub' | 'floor' => (usesSubstock(m) ? 'sub' : 'floor');
/** A count this recent still stands behind the numbers on a requisition: the sheet is checked on the day, or a day or two before over a weekend. */
export const REQ_COUNT_FRESH_MS = 3 * 86400000;
export const reqCountedTs = (m: Med): number => (reqCountPlace(m) === 'sub' ? m.lastSubCountTs : m.lastCountTs) ?? 0;
export const reqCountFresh = (m: Med, now: number): boolean => now - reqCountedTs(m) < REQ_COUNT_FRESH_MS;
/** The drugs of one requisition category in the order of its paper sheet. */
export function requisitionMeds(meds: readonly Med[], category: ReqCategory): Med[] {
  const pos = (m: Med) => sheetOrderOf(m) ?? (m.whCode && m.whCode in WAREHOUSE_SHEET_ORDER ? 1000 + WAREHOUSE_SHEET_ORDER[m.whCode]! : 9999);
  return meds.filter((m) => m.active && !isOnStockHold(m) && reqCategoryOf(m) === category).sort((a, b) => pos(a) - pos(b) || a.name.localeCompare(b.name, 'th'));
}

/** Lines of the old sheet the app cannot fill in: the drug is not in the app, or is switched off. Printed for writing by hand, until the drug is there — then its
 * own row takes over, so nothing is asked for twice. */
export function sheetHandRows(meds: readonly Med[], category?: ReqCategory): ((typeof SHEET_ONLY)[number] & { off: boolean })[] {
  const word = (s: string) => /[a-z]+|[ก-๙]+/.exec(s.trim().toLowerCase())?.[0] ?? '', digits = (s: string) => s.replace(/\D/g, '');
  return SHEET_ONLY.filter((so) => !category || so.category === category).flatMap((so) => {
    const same = meds.filter((m) => (so.whCode ? requisitionCodeOf(m) === so.whCode : word(m.name) === word(so.name) && digits(m.name) === digits(so.name)));
    return same.some((m) => m.active) ? [] : [{ ...so, off: same.length > 0 }];
  });
}

import { MedText } from '../components/SameName';
import { countTodoIds, refillSplit, shelfShortages, suggestTransferQty } from '../store/selectors';
import { useGrowing } from '../utils/useGrowing';
import { drugSearch } from '../utils/drugSearch';
import { FilterNote, NearSpelling, hiddenDrugReason } from '../components/SearchNotes';
import { Glyph, iconText } from '../components/Glyph';
import { StockSnapshot } from '../components/StockSnapshot';
import { MedNameBar } from '../components/MedNameBar';
import RecentMoves from './RecentMoves';
import { CountWalk } from '../components/CountWalk';
import { cancelledMoveIds } from '../utils/moveUndo';
import { isReversalReason } from '../utils/returnReasons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import type { Med, MedId } from '../types';
import { usesSubstock, hasSubToMove, shelfMinOf, shelfMaxOf, busyDayAhead, isUrgentLow, needsPreGapTopUp, isPreGapDay, categoryOf, effectiveRouteOf, binDisplayAll, transferShortfalls, daysOfStockLeft, expTone, isOnStockHold, boxBreakdownLabel, needsZeroFloorCheck, stillBelowMin } from '../store/selectors';
import { nf, lotLabel, expLabel, digitsOnly, isoDate, daysUntil, bangkokWeekday, thDateWithWeekday } from '../utils/format';
import { binCompare } from '../utils/binRange';
import { isWorkingDay, nextWorkingIso } from '../utils/thaiHolidays';
import { medColor } from '../utils/color';
import { boxBreakdown, DeficitBadge, PackSizeBadge, StockInfoLine, shortUnit } from '../components/Qty';
import { HadTag } from '../components/Badge';
import { MedMiniCard } from '../components/MedMiniCard';
import { EmptyState } from '../components/EmptyState';
import { SearchInput } from '../components/SearchInput';
import { CategoryPicker } from '../components/CategoryPicker';
import { FilterRow } from '../components/FilterRow';
import { flipList } from '../utils/flipList';
import { categoryLabel } from '../data/categories';
import { WEEKDAY_CLINICS, WEEKDAY_NAME } from '../data/clinics';
import { ROUTES, routeGroupLabel } from '../data/routes';
import StockHoldBanner, { holdLine } from '../components/StockHoldBanner';

const SORT_LABEL = { need: 'ขาดมากสุดก่อน', bin: 'ตามชั้นวาง', pick: 'ตามชั้น substock', name: 'ตามชื่อยา' } as const;

// Bug fix (flow friction): these two banners used to be plain useState(true) — the intent (per
// the comments at their call sites below) was "a fresh nudge each time this SCREEN is opened",
// meaning roughly once a day on a shared device. But the real เติมหน้างาน loop (build cart →
// confirm → commit → "ทำรายการต่อ" → back to this screen) unmounts and remounts this exact
// component several times in a single shift for someone doing several small refill batches
// back to back — each remount reset the ✕'d-away banner right back to visible, costing a real
// extra tap every single time for information already acknowledged minutes earlier. Keying the
// dismissal by today's calendar date in sessionStorage (cleared on browser/tab close, same as
// the daily-reset-on-shared-device behavior the original comment wanted) makes "opened" mean
// what it was supposed to mean — once per day — without reaching for global AppContext state
// for something this screen-local and disposable.

/** Live "how many more boxes" guide for the qty stepper (+ adds one box — packStep). Never fills anything by itself. */
function pressGuide(m: { packSize?: number | undefined; parFloor: number; unit: string }, inCart: number, need: number, subQty: number): { text: string; tone: 'todo' | 'done' | 'over' } {
  const step = m.packSize && m.packSize > 1 ? m.packSize : m.parFloor >= 500 ? 100 : m.parFloor >= 100 ? 10 : 1;
  const boxed = !!m.packSize && m.packSize > 1;
  const word = boxed ? 'กล่อง' : 'ครั้ง';
  const target = Math.min(need, subQty);
  const unit = shortUnit(m.unit);
  if (inCart > need) return { text: '⚠ เกิน Max ' + nf(inCart - need) + ' ' + unit + ' — กด − ลดได้', tone: 'over' };
  const left = target - inCart;
  if (left <= 0) return { text: target < need ? '✓ หมด substock แล้ว (' + nf(target) + ' ' + unit + ')' : '✓ ครบถึง Max แล้ว', tone: 'done' };
  const presses = Math.floor(left / step);
  const rest = left - presses * step;
  if (presses === 0) return { text: 'ขาดอีก ' + nf(rest) + ' ' + unit + (boxed ? ' (ไม่ครบกล่อง — พิมพ์จำนวนเองได้)' : ''), tone: 'todo' };
  return { text: 'กด + อีก ' + nf(presses) + ' ' + word + (rest > 0 ? ' (+' + nf(rest) + ' ' + unit + ')' : '') + (inCart === 0 ? ' ถึง Max' : ''), tone: 'todo' };
}

function readDismissedToday(key: string): boolean {
  try { return sessionStorage.getItem(key) === isoDate(Date.now()); } catch { return false; }
}
function dismissToday(key: string) {
  try { sessionStorage.setItem(key, isoDate(Date.now())); } catch { /* ignore */ }
}

// Real-world request: "กด + แล้วยังขึ้นเป็นจำนวนเม็ด ไม่ใช่จำนวนกล่องที่เราคุยกันไว้" — the cart
// qty field (between the −/+ buttons) always showed the raw tablet total, even for a box-only
// med whose whole point was to think in boxes. Shows the compact "NxSIZE[+remainder]" form
// (boxBreakdownLabel, compact mode — no spaces/unit word, fits this narrow field) while the field
// ISN'T focused, so every tap of +/- immediately reads back as boxes; switches to the plain raw
// number the moment someone taps in to type a value by hand (that compact string isn't itself
// parseable back into a number), and back to the box label on blur. A non-boxed med (no
// packSize) just shows the plain number always — nothing to translate into boxes for.
function CartQtyInput({ med, value, onChange }: { med: { packSize?: number | undefined; unit: string; name: string }; value: number; onChange: (v: string) => void }) {
  const [focused, setFocused] = useState(false);
  const boxed = !!med.packSize && med.packSize > 1;
  const label = boxed && !focused ? boxBreakdownLabel(med, value, true) : undefined;
  // While typing a raw number into a boxed med, say what it comes to in boxes ("= 3 กล่อง + 20 เม็ด") — a floating note, so nothing below it moves
  const typedBoxes = boxed && focused && value > 0 ? boxBreakdown(value, med.packSize, med.unit) : null;
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <input
        value={label ?? (value || '')}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => onChange(digitsOnly(e.target.value))}
        inputMode="numeric"
        aria-label={'จำนวน ' + med.name}
        enterKeyHint="done"
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); /* closes the phone keypad, stays on the list */ }}
        // Bug fix (mobile fit): under 16px, iOS Safari zooms the whole page in on focus — this is
        // the highest-traffic numeric field on the busiest screen in the app (walking the shelf,
        // bumping cart quantities item by item).
        style={{ width: boxed ? 80 : 62, height: 44, textAlign: 'center', background: 'var(--bg-card)', color: 'var(--ink)', border: '1px solid var(--border)', borderRadius: 10, fontSize: boxed ? 14 : 16, fontWeight: 600 }}
      />
      {typedBoxes && (
        <span data-testid="typed-boxes" role="status" style={{ position: 'absolute', top: '100%', right: 0, marginTop: 2, zIndex: 5, whiteSpace: 'nowrap', fontSize: 11, fontWeight: 700, color: 'var(--green)', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, padding: '2px 8px', boxShadow: '0 4px 12px -6px rgba(0,0,0,.35)' }}>
          = {typedBoxes}
        </span>
      )}
    </span>
  );
}

// Bug fix (performance audit): ROUTES.map() here never depended on anything component-specific
// (ROUTES/routeGroupLabel are both module-level) — it was recomputed inline on every render for
// no reason. Hoisted to module scope so it's computed exactly once, ever.
const routeGroups = [...ROUTES.map((r) => ({ key: r.id as string, label: routeGroupLabel(r.id) })), { key: 'held', label: '⏸ ยาขาดชั่วคราว — substock ยังมีให้เติม' }];
/** Drugs marked as temporarily short stand in a group of their own, after all the others (owner's decision, Jan 2027: "ให้ขึ้นแยกว่ายาขาด"). */
const groupOf = (m: Med): string => (isOnStockHold(m) ? 'held' : effectiveRouteOf(m));

/** Length of the longest whitespace-separated word — a name with one long word cannot wrap between words. */
function longestWord(name: string): number {
  return name.split(/\s+/).reduce((n, w) => Math.max(n, w.length), 0);
}

export default function TransferScreen() {
  const { state, sub, fefo, fefoFloor, setSearch, setFilter, bump, refillOne, reverseMove, toast, setCartQty, fillAll, fillUrgent, fillPreGap, fillThese, clearCart, printPickList, printTodayReplenishList, go, openScanSearch, goSubstockCardFor, goReceiveFor, goCountList, setRecvTab } = useApp();
  // Real-world request: "ให้ทุกหน้าที่แสดงชื่อยาจำนวนยา...ให้สามารถดูบัตรสต็อคได้" — this screen
  // already had an indirect path (tap "ดูภาพรวม" to expand MedMiniCard, which has its own "ดู
  // บัตรสต็อกเต็ม →" link at the bottom), but that's an extra tap before the extra tap. Making
  // the whole row itself open the card directly — same rowToCard/stopRowNav pattern
  // HomeScreen's own rows use (see its "Bug fix (flow clarity)" comment) — gets there in one
  // tap instead of two. stopRowNav keeps the −/qty input/+ buttons and "ดูภาพรวม" toggle working
  // exactly as before (a tap on any of THEM must not also navigate away).
  const rowToCard = (medId: MedId) => ({
    onClick: () => goSubstockCardFor(medId),
    title: 'ดูบัตรสต็อกยานี้',
  });
  const stopRowNav = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  // Only one row's "เคลื่อนไหวล่าสุด" panel expanded at a time (opt-in, not automatic) — the
  // list can render up to 60 rows, and MedMiniCard fetches a real Firestore query per drug, so
  // expanding all of them at once would fire dozens of queries for a screen someone's trying
  // to move through quickly. One at a time keeps it fast and never surprises with a slow
  // screen after a search or filter change.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // หมวดกลุ่มยา — ตัวกรองแยกต่างหากจากตัวกรอง low/all/had ด้านบน (คนละมิติกัน ใช้ร่วมกันได้):
  // กลุ่มที่จ่ายออกทุกวัน (ยาแก้ปวด/ปฏิชีวนะ) ไล่ดูรวดเดียวได้ ส่วนกลุ่มที่ใช้นาน ๆ ครั้ง (ยาฉุกเฉิน)
  // ก็กรองดูเฉพาะกลุ่มนั้นได้โดยไม่ต้องไล่สายตาผ่านรายการทั้งหมดทุกเช้า. Local view state, not
  // global AppContext state — same pattern as MedsScreen's wardTab, a pure display filter with
  // nothing else in the app needing to read it.
  const [catTab, setCatTab] = useState<'all' | string>('all');
  // How the list is ordered. 'need' (default) keeps the original behavior — emptiest shelves
  // relative to their own Max first, so the most urgent refills are always on top. 'bin' walks
  // the list in shelf-code order instead, which is what someone actually pushing a cart down
  // the aisle wants: one pass past each shelf rather than criss-crossing the room in urgency
  // order. 'name' is for when someone is looking up a specific drug in a familiar list.
  // Nothing chosen: what can be refilled now stands in the order the substock shelves are walked, like the printed sheet; every other list, emptiest first.
  const [sortBy, setSort] = useState<'need' | 'bin' | 'pick' | 'name' | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const reorder = (change: () => void) => flipList(listRef.current, change);
  // Rows whose shelf is at/above Min are folded to one line (nothing to fill); this is the set the user opened for the full picture
  const [showShort, setShowShort] = useState(false);
  const [openCalm, setOpenCalm] = useState<Set<string>>(() => new Set());
  // Collapsible, dismissed for the rest of TODAY (see readDismissedToday's doc comment above) —
  // a fresh "should I check today's clinics" nudge once a day, not once per screen visit.
  const [showClinicInfo, setShowClinicInfo] = useState(() => !readDismissedToday('opd-clinic-banner-dismissed'));
  // Thai weekday (not the device's own): a tablet with a wrong OS timezone would otherwise show yesterday's/tomorrow's clinics near midnight.
  const todayClinics = isWorkingDay(isoDate(Date.now())) ? WEEKDAY_CLINICS[bangkokWeekday(Date.now())] : undefined; // no clinic on a national holiday
  // The nudge on the last working day before a gap (Friday, or the eve of a national holiday), separate from the clinic-info banner above (this one is
  // actionable, not just FYI) — the shelf isn't topped up again until the next working day, so whatever's left after Friday's
  // fill has to survive a real 3-day gap (Fri+Sat+Sun). Filling only up to Min on Friday (the
  // everyday habit the rest of the week) leaves a shelf just barely above its weekday reorder
  // point to somehow last three days with nobody there to top it up if it runs low — filling all
  // the way to Max specifically on Friday is what actually closes that gap.
  const [showFridayNudge, setShowFridayNudge] = useState(() => !readDismissedToday('opd-friday-nudge-dismissed'));
  // Follow-up to the weekday-usage-pattern analysis (analyzeWeekdayUsage, AppContext.tsx) —
  // ผู้ใช้ถามว่า "มีอะไรตกหล่นบ้าง" หลัง merge รอบแรก แล้วขอให้ทำทั้งหมด: the detected pattern
  // previously only ever showed up in the Admin-only SettingsScreen insight card — invisible to
  // whoever is actually walking the floor doing today's real เติมหน้างาน. bangkokWeekday() (not
  // the device-local new Date().getDay()) so this agrees with how
  // analyzeWeekdayUsage() itself computed weekdayPeakDay in the first place.
  const todayWeekday = bangkokWeekday(Date.now());
  // noSubstock meds (liquids/sprays — received straight to the shelf, see ReceiveScreen)
  // have nothing to transfer from; showing them here with permanently-stuck-at-0 +/- buttons
  // would just be confusing clutter, not a real "เติมหน้างาน" candidate.
  // A med flagged isOnStockHold() ("ยาขาดชั่วคราว") is not in `meds`/`shown`: it is listed apart while the substock still has some (see heldStock below).
  // OPD/IPD ward tabs removed — one combined list (wardFilter stays 'all').
  // Bug fix (performance audit): this whole pipeline (filter → filter-by-status → sort →
  // group-by-route) used to be plain `const`s recomputed from scratch on every render — every
  // keystroke in the search box (no debounce) re-ran a full filter+sort+8-route-scan over the
  // whole substock-using formulary, on the busiest, most walked-around screen in the app.
  // useMemo + the now correctly-narrowed sub()/fefo()/fefoFloor() dependencies (see their own
  // "Bug fix" comments in AppContext.tsx) means this now only recomputes when the inputs that
  // actually matter change.
  const meds = useMemo(() => state.meds.filter((m) => m.active && hasSubToMove(m, sub(m.id)) && !isOnStockHold(m)), [state.meds, sub]);
  // What the list SHOWS: also the meds with no substock stage (they are restocked by "รับเข้า" straight onto the floor,
  // not by a transfer) — the same usage / Min-Max / days-left information, just a รับเข้า button instead of a cart stepper.
  // `meds` above stays the cart-able set (fill-all / fill-urgent / the pick list never include them).
  const shown = useMemo(() => state.meds.filter((m) => m.active && !isOnStockHold(m)), [state.meds]);
  // Marked as short, yet the substock still has some: listed apart from the rest, never counted with it nor filled by the "ทั้งหมด" buttons.
  const heldStock = useMemo(() => state.meds.filter((m) => m.active && isOnStockHold(m) && sub(m.id) > 0), [state.meds, sub]);
  const heldLow = heldStock.filter((m) => m.floor < shelfMinOf(m)).length;
  const listed = useMemo(() => [...shown, ...heldStock], [shown, heldStock]);
  const lowShown = useMemo(() => shown.filter((m) => m.floor < shelfMinOf(m)), [shown]);
  const urgentShown = useMemo(() => shown.filter(isUrgentLow), [shown]);
  // Shelves under 85% of Max — what to top up BEFORE a gap with no refill (weekend/holiday); see needsPreGapTopUp() in selectors.ts.
  const preGapShown = useMemo(() => shown.filter(needsPreGapTopUp), [shown]);
  const preGapDay = isPreGapDay(Date.now());
  const low = useMemo(() => meds.filter((m) => m.floor < shelfMinOf(m)), [meds]);
  // Subset of `low` already at/below half of Min — see isUrgentLow()'s doc comment
  // (selectors.ts) for why this exists: a short-staffed day needs a way to do just the
  // can't-wait items without either doing everything below Min or guessing which ones matter.
  const urgent = useMemo(() => meds.filter(isUrgentLow), [meds]);
  const q = state.search.trim().toLowerCase();
  const search = useMemo(() => drugSearch(listed, q), [listed, q]);
  // What can be refilled right now: below Min, substock has some, and the shelf number has not been proved wrong (see refillSplit).
  const split = useMemo(() => refillSplit(shown, new Set(countTodoIds(state.meds, shelfShortages(state.meds, state.txs), sub)), sub), [shown, state.meds, state.txs, state.lots]); // eslint-disable-line react-hooks/exhaustive-deps
  const readyIds = useMemo(() => new Set<string>(split.ready.map((m) => m.id)), [split]);
  const readyToFill = split.ready.filter((m) => !state.cart[m.id] && suggestTransferQty(state, m) > 0).map((m) => m.id);
  // Nobody has chosen a filter yet: open on what can be done now. The list used to open on every drug below Min, whose first rows had nothing in substock to take.
  const filter = state.filter === 'auto' ? (split.ready.length || heldLow ? 'ready' : 'low') : state.filter === 'held' && !heldStock.length ? 'ready' : state.filter;
  const usual = filter === 'ready' ? 'pick' : 'need', sort = sortBy ?? usual;
  // A drug in the basket keeps its card although the shelf was filled meanwhile (another device, or its own last refill): the bar below said "1 ตัว" and no card had it.
  const inFilter = (m: Med) => (!!state.cart[m.id] && filter !== 'had' && filter !== 'fridge') || (filter === 'held' ? isOnStockHold(m) : filter === 'ready' ? readyIds.has(m.id) || (isOnStockHold(m) && m.floor < shelfMinOf(m)) : filter === 'low' ? m.floor < shelfMinOf(m) : filter === 'urgent' ? isUrgentLow(m) : filter === 'pregap' ? needsPreGapTopUp(m)
    : filter === 'had' ? m.had : filter === 'fridge' ? !!m.fridge : true);
  // The screen opens on "ต่ำกว่า Min", so searching a well-stocked drug used to answer "ไม่พบ" as if it were not in the app. Nothing in the filter → show it from all drugs.
  const searchHits = useMemo(() => (search.active ? listed.filter(search.has) : []), [listed, search]);
  const hitsInFilter = searchHits.filter((m) => inFilter(m) && (catTab === 'all' || categoryOf(m) === catTab)).length;
  const widened = searchHits.length > 0 && hitsInFilter === 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filteredByStatus = useMemo(() => listed.filter((m) => search.has(m) && (widened || inFilter(m))), [listed, search, filter, widened, readyIds, state.cart]);
  // Counts per category under the low/all/had + search filter above but BEFORE the category
  // tab itself narrows anything — same reasoning as MedsScreen's catCounts: seeing "ยาแก้ปวด…
  // (18)" next to "ยาฉุกเฉิน… (2)" is what makes a high-volume vs. low-volume group visible at
  // a glance, before even tapping a chip.
  const catCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    filteredByStatus.forEach((m) => { const c = categoryOf(m); counts[c] = (counts[c] || 0) + 1; });
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredByStatus]);
  const filtered = useMemo(() => filteredByStatus
    .filter((m) => widened || catTab === 'all' || categoryOf(m) === catTab)
    // Bug fix: a brand-new med with parFloor still 0 (Max not set yet) made this divide by
    // zero — 0/0 is NaN, and a sort comparator that ever returns NaN breaks the sort's
    // ordering guarantee for the WHOLE list, not just that one row (V8 doesn't handle NaN
    // comparisons predictably). Math.max(1, ...) matches the same guard toneFor() already
    // uses for this exact ratio elsewhere.
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'th');
      if (sort === 'bin') {
        // Blank shelf codes sort last rather than first — an unassigned bin is not "shelf A",
        // it's "nobody has told the app where this lives yet", and floating those to the top
        // of a walking route would be actively wrong.
        return binCompare(binDisplayAll(a), binDisplayAll(b)) || a.name.localeCompare(b.name, 'th');
      }
      if (sort === 'pick') {
        // The route someone walks to PICK the stock: substock shelf order (blank substock codes last, same reasoning as 'bin').
        return binCompare(a.binSub || '', b.binSub || '') || a.name.localeCompare(b.name, 'th');
      }
      return a.floor / Math.max(1, shelfMaxOf(a)) - b.floor / Math.max(1, shelfMaxOf(b));
    }), [filteredByStatus, catTab, sort, widened]);

  // Real-world request: "แยกยากินกับยาฉีด...เพื่อง่ายต่อการเบิกยาจริงหน้างาน เพื่อไม่ให้ความสับสน" —
  // walking between the oral shelf and the locked injectable cabinet back and forth while
  // picking is exactly the confusion this exists to remove. Route always wins over `sort` as
  // the PRIMARY grouping (nobody picking a cart wants ยากิน/ยาฉีด interleaved no matter which
  // sort is active) — `sort` still orders rows WITHIN each route group exactly as before.
  // Array.prototype.filter preserves relative order, so one filter per route (see data/routes.ts
  // for the full list — ยากิน/ยาฉีด/ยาพ่น/ยาทาภายนอก/ยาหยอดตา/ยาหยอดหู/ยาป้าย/อื่นๆ) over the
  // already-sorted `filtered` is enough to stable-partition it without re-sorting anything.
  // Drawn a screenful at a time (useGrowing), never cut off: a fixed 60 used to hide every group after the first ones. Counted over
  // one combined list so a short group never gets silently dropped just because enough rows
  // from an earlier group filled the whole cap first. Uses effectiveRouteOf() (not the plain
  // routeOf()) specifically so this actually groups the FIRST time it's seen, for the entire
  // existing formulary that has no explicit `route` set yet — see effectiveRouteOf()'s own doc
  // comment in selectors.ts for why requiring a manual per-med chip or an admin bulk-action
  // click first was real friction users hit immediately ("ให้มานั่งปรับทีละตัวยาก").
  // Drugs under Min that substock cannot fully cover — what "เติมตาม par" will leave short (see transferShortfalls)
  const shortfalls = useMemo(() => transferShortfalls(state), [state.meds, state.lots]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibleRows = useMemo(() => routeGroups.flatMap((g) => filtered.filter((m) => groupOf(m) === g.key)), [filtered]);
  const [shownN, moreRows] = useGrowing(visibleRows.length, ['transfer', filter, sort, catTab, q].join('|'), 5, 24, listRef);
  const drawn = useMemo(() => new Set(visibleRows.slice(0, shownN).map((m) => m.id)), [visibleRows, shownN]);
  // A header for every non-empty group only when there's more than one to tell apart — a
  // filtered view that happens to contain just one route (e.g. ตู้เย็น often being all ยาฉีด)
  // shouldn't show a single redundant "💉 ยาฉีด" header above literally everything on screen.
  const nonEmptyRouteGroupCount = useMemo(() => routeGroups.filter((g) => visibleRows.some((m) => groupOf(m) === g.key)).length, [visibleRows]);

  const cartIds = Object.keys(state.cart);
  // One drug, one card: put in the boxes, save, next. The basket and its two pages stay for whoever carries many at once.
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const openedAt = useRef(Date.now()), filled = state.lastRefill && state.lastRefill.at > openedAt.current - 60000 ? state.lastRefill : null; // from a card here, or after a scan just before
  const here = useRef(true), basket = useRef(0); basket.current = cartIds.length;
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const amountOf = (m: Med, qty: number) => { const b = boxBreakdown(qty, m.packSize, shortUnit(m.unit)); return b && !b.startsWith('ไม่ครบ') ? b : nf(qty) + ' ' + shortUnit(m.unit); };
  const saveOne = (m: Med) => {
    const qty = state.cart[m.id] ?? 0;
    void refillOne(m.id, () => setSending((x) => new Set(x).add(m.id)), true).then((ok) => {
      setSending((x) => { const n = new Set(x); n.delete(m.id); return n; });
      if (ok && (!here.current || basket.current > 1)) toast('เติม ' + m.name + ' ' + amountOf(m, qty) + ' แล้ว'); // others are waiting in the basket: its bar has the place where the answer would stand
    });
  };
  const filledMed = filled ? state.meds.find((m) => m.id === filled.id) : undefined;
  const filledTx = filled ? state.txs.find((t) => t.type === 'transfer_to_floor' && t.medId === filled.id && t.qty === filled.qty && t.ts >= filled.at - 60000) : undefined;
  const undone = !!filledTx && cancelledMoveIds(state.txs, isReversalReason).has(filledTx.id);
  const low1 = !!filledTx && !undone && !!filledMed && stillBelowMin(filledMed, sub(filledMed.id), Date.now());
  const [counting, setCounting] = useState<{ ids: string[]; at: 'floor' | 'sub' } | null>(null); // the count sheet, over this list: leaving for another page lost the place
  const shortages = useMemo(() => shelfShortages(state.meds, state.txs), [state.meds, state.txs]);
  const countHere = (id: MedId, at: 'floor' | 'sub' = 'floor') => setCounting({ ids: [id], at });
  const chip = (active: boolean) => ({ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--grad-brand)' : 'var(--bg-card)', color: active ? '#fff' : 'var(--ink)' });

  return (
    <div className="work-screen" style={{ animation: 'fade .18s' }}>
      <StockHoldBanner />
      {/* เตือนเฉยๆ ไม่กรอง/ไม่ซ่อนอะไร — คลินิกวันนี้อาจทำให้ยากลุ่มนี้ใช้เร็วกว่าปกติ เผื่อดูก่อน
          รายการอื่นที่เหลือ ("ตรวจทั่วไป" ใช้ยาแทบทุกหมวดอยู่แล้วทุกวัน ไม่ต้องระบุแยก) */}
      {todayClinics && showClinicInfo && (
        <div style={{ margin: '10px 14px 0', padding: '4px 12px', background: 'var(--bg-subtle)', border: '1px solid var(--border-soft)', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
          <Glyph e="📅" size={20} />
          <span className="muted clip1" style={{ flex: 1 }} title="ยากลุ่มนี้อาจใช้เร็วกว่าปกติ">คลินิกวันนี้ — {todayClinics}</span>
          <button onClick={() => { dismissToday('opd-clinic-banner-dismissed'); setShowClinicInfo(false); }} aria-label="ปิดข้อความนี้" style={{ flex: 'none', border: 0, background: 'transparent', color: 'var(--muted)', fontSize: 15, padding: '10px 12px', margin: '-8px -8px -8px 0', lineHeight: 1 }}>✕</button>
        </div>
      )}
      {/* Actionable (not just FYI) — เฉพาะวันทำการสุดท้ายก่อนหยุด (ศุกร์ หรือก่อนวันหยุดราชการ): ของที่เติมวันนี้
          ต้องอยู่ได้ถึงวันทำการถัดไป เติมแค่ถึง Min แบบวันธรรมดาทั่วไปไม่พอ */}
      {preGapDay && showFridayNudge && (
        <div style={{ margin: '10px 14px 0', padding: '9px 12px', background: 'var(--amber-bg)', border: '1px solid var(--amber)', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
          <span style={{ flex: 'none', color: 'var(--amber-ink)' }}><Glyph e="⚠️" size={20} /></span>
          <span style={{ flex: 1, lineHeight: 1.4, color: 'var(--amber-ink)' }}>พรุ่งนี้เป็นวันหยุด — เติมหน้างานครั้งต่อไป {thDateWithWeekday(nextWorkingIso(isoDate(Date.now())))} แนะนำเติมให้เต็ม Max แทนแค่ถึง Min เผื่อของอยู่ได้ถึงวันนั้น</span>
          <button onClick={() => { dismissToday('opd-friday-nudge-dismissed'); setShowFridayNudge(false); }} aria-label="ปิดข้อความนี้" style={{ flex: 'none', border: 0, background: 'transparent', color: 'var(--amber-ink)', fontSize: 15, padding: '10px 12px', margin: '-8px -8px -8px 0', lineHeight: 1 }}>✕</button>
        </div>
      )}
      <div style={{ padding: '12px 14px 10px' }} className="sticky-bar">
        {/* Search + the quick filters stay pinned. Sort order and category fold behind "กรอง" (see FilterRow): set once in a while, they used to take three
            rows and push the first drug halfway down a phone. */}
        <FilterRow
          search={<SearchInput value={state.search} onChange={setSearch} placeholder="ค้นหาชื่อยา / สแกน QR" />}
          extra={<button onClick={() => openScanSearch('transfer')} title="สแกน QR เติมหน้างาน" aria-label="สแกน QR เติมหน้างาน" className="frow-scan"><Glyph e="scan" size={22} /></button>}
          active={[
            ...(sort !== usual ? [{ label: 'เรียง' + SORT_LABEL[sort], clear: () => reorder(() => setSort(null)) }] : []),
            ...(filter === 'had' || filter === 'fridge' ? [{ label: filter === 'had' ? 'High alert' : 'ตู้เย็น', clear: () => reorder(() => setFilter('auto')) }] : []),
            ...(catTab !== 'all' ? [{ label: categoryLabel(catTab), clear: () => reorder(() => setCatTab('all')) }] : []),
          ]}
        >
          {/* ลำดับการแสดง — "ตามชั้นวาง" คือลำดับสำหรับเดินหยิบของจริงรอบเดียวจบ ไม่ต้องเดินย้อนไปมา */}
          <div className="frow-grp" role="group" aria-label="เรียงลำดับ">
            <span className="frow-h">เรียง</span>
            {(['need', 'bin', 'pick', 'name'] as const).map((k) => (
              <button
                key={k} type="button" className="chip" aria-pressed={sort === k} data-testid={k === 'pick' ? 'sort-pick' : undefined} style={chip(sort === k)} onClick={() => reorder(() => setSort(k))}
                title={k === 'pick' ? 'เรียงตามชั้น substock ที่ต้องไปหยิบ — เดินรอบเดียวจบ' : undefined}
              >{SORT_LABEL[k]}</button>
            ))}
          </div>
          <div className="frow-grp" role="group" aria-label="แสดงเฉพาะ">
            <span className="frow-h">เฉพาะ</span>
            <button className="chip" style={chip(filter === 'had')} onClick={() => reorder(() => setFilter('had'))}>High alert</button>
            <button className="chip" style={{ ...chip(filter === 'fridge'), ...(filter === 'fridge' ? { background: 'var(--fridge)', borderColor: 'var(--fridge)', color: 'var(--ink-soft)' } : {}) }} onClick={() => reorder(() => setFilter('fridge'))}>{iconText('🧊 ตู้เย็น')}</button>
          </div>
          {/* หมวดกลุ่มยา — คนละมิติกับตัวกรอง low/all/had ด้านล่าง ใช้ร่วมกันได้ */}
          <CategoryPicker value={catTab} onChange={(v) => reorder(() => setCatTab(v))} counts={catCounts} total={Object.values(catCounts).reduce((a, b) => a + b, 0)} />
        </FilterRow>
        <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, marginTop: 9, overflowX: 'auto', paddingBottom: 2 }}>
          {/* Which list to look at, the doable one first; what to do with it is the panel under this bar, not more chips scrolled out of sight. */}
          <button className="chip" data-testid="ready-chip" style={chip(filter === 'ready')} onClick={() => reorder(() => setFilter('ready'))}>เติมได้เลย ({split.ready.length})</button>
          {heldStock.length > 0 && <button className="chip" data-testid="held-chip" style={{ ...chip(filter === 'held'), ...(filter === 'held' ? { background: 'var(--red)', border: '1px solid var(--red)', color: 'var(--ink-soft)' } : { color: 'var(--red)', border: '1px solid var(--red)' }) }} onClick={() => reorder(() => setFilter('held'))}>{iconText('⏸ ยาขาด (')}{heldStock.length})</button>}
          <button className="chip" style={{ ...chip(filter === 'urgent'), ...(filter === 'urgent' ? { background: 'var(--red)', borderColor: 'var(--red)', color: 'var(--ink-soft)' } : { color: urgentShown.length ? 'var(--red)' : undefined, borderColor: urgentShown.length ? 'var(--red)' : undefined }) }} onClick={() => reorder(() => setFilter('urgent'))}>{iconText('🔴 เร่งด่วนวันนี้ (')}{urgentShown.length})</button>
          <button className="chip" style={chip(filter === 'low')} onClick={() => reorder(() => setFilter('low'))}>ต่ำกว่า Min ({lowShown.length})</button>
          {/* เติมก่อนหยุด — น้อยกว่า 85% ของ Max (ศุกร์/ก่อนวันหยุด): กันชั้นว่างช่วงที่ไม่มีการเติม */}
          <button
            className="chip" data-testid="pregap-chip"
            style={{ ...chip(filter === 'pregap'), ...(preGapDay && filter !== 'pregap' && preGapShown.length ? { borderColor: 'var(--amber)', color: 'var(--amber-ink)', fontWeight: 700 } : {}) }}
            onClick={() => reorder(() => setFilter('pregap'))}
            title="ชั้นวางที่ต่ำกว่า 85% ของ Max — เติมก่อนวันหยุด (เสาร์–อาทิตย์/นักขัตฤกษ์) เพื่อไม่ให้ชั้นว่างช่วงที่ไม่มีการเติม"
          >{iconText('🗓 เติมก่อนหยุด (')}{preGapShown.length})</button>
          <button className="chip" style={chip(filter === 'all')} onClick={() => reorder(() => setFilter('all'))}>ทั้งหมด</button>
        </div>
      </div>
      <div ref={listRef} style={{ padding: '10px 14px 96px' }}>
        {shortfalls.length > 0 && filter !== 'ready' && (
          <div data-testid="shortfall-note" style={{ marginBottom: 10, border: '1px solid var(--amber)', background: 'var(--amber-bg)', borderRadius: 11, padding: '8px 11px' }}>
            <button type="button" aria-expanded={showShort} onClick={() => setShowShort((v) => !v)} style={{ border: 0, background: 'transparent', width: '100%', textAlign: 'left', cursor: 'pointer', fontSize: 12.5, fontWeight: 800, color: 'var(--amber-ink)', minHeight: 32, padding: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ flex: 1 }}>{iconText('⚠ substock ไม่พอสำหรับ ')}{nf(shortfalls.length)} รายการที่ต่ำกว่า Min — เติมได้ไม่ครบ{shortfalls.some((x) => x.avail <= 0) ? ' (บางตัวไม่มีเลย)' : ''}</span>
              <span aria-hidden="true">{showShort ? '▲' : '▾'}</span>
            </button>
            {showShort && <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 5 }}>
              {shortfalls.slice(0, 8).map(({ med: sm, want, avail, gap }) => (
                <div key={sm.id} style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--ink)' }}>
                  {sm.name + ' — ต้องการ ' + nf(want) + ' · substock มี ' + nf(avail) + ' · '}<span style={{ color: 'var(--red)', fontWeight: 700 }}>ขาด {nf(gap)} {sm.unit}</span>
                </div>
              ))}
              {shortfalls.length > 8 && <div className="muted" style={{ fontSize: 11.5 }}>และอีก {nf(shortfalls.length - 8)} รายการ</div>}
              <button type="button" onClick={() => { setRecvTab('order'); go('receive'); }} style={{ alignSelf: 'flex-start', border: '1px solid var(--amber)', background: 'var(--bg-card)', color: 'var(--amber-ink)', fontSize: 12.5, fontWeight: 700, padding: '6px 12px', borderRadius: 9, minHeight: 40 }}>ไปขอเบิกจากคลังใหญ่ →</button>
            </div>}
          </div>
        )}
        {!q && (filter === 'ready' || filter === 'urgent' || filter === 'low' || filter === 'pregap') && (() => {
          // One panel says what this list is and holds the one thing to do with it.
          const bulk = filter === 'ready' ? (readyToFill.length ? { text: 'ใส่จำนวนให้' + (readyToFill.length === split.ready.length ? 'ทั้ง ' : 'อีก ') + nf(readyToFill.length) + ' ตัว', run: () => fillThese(readyToFill), id: 'ready-fill', hint: undefined } : null)
            : filter === 'urgent' ? (urgent.length ? { text: 'เติมเฉพาะเร่งด่วนวันนี้', run: fillUrgent, id: 'urgent-fill', hint: 'เติมเฉพาะรายการที่ต่ำกว่าครึ่งหนึ่งของ Min — ที่เหลือรอได้' } : null)
              : filter === 'pregap' ? (preGapShown.length ? { text: 'เติมก่อนหยุดทั้งหมด', run: fillPreGap, id: 'pregap-fill', hint: 'ใส่จำนวนเติมให้ถึง Max ทุกรายการที่ชั้นต่ำกว่า 85% ของ Max' } : null)
                : low.length ? { text: 'เติมตาม par ทั้งหมด', run: fillAll, id: 'low-fill', hint: 'ใส่จำนวนให้ทุกตัวที่ต่ำกว่า Min เท่าที่ substock มี' } : null;
          return (
            <div className="ready-note" role="status" data-testid="ready-note">
              {filter === 'ready' && split.ready.length > 0 && readyToFill.length === 0
                ? <span className="ready-done"><Glyph e="ok" size={17} /> ใส่จำนวนครบแล้ว กด “ตรวจสอบ” ด้านล่าง</span>
                : <b>{filter === 'ready' ? (split.ready.length ? 'ต่ำกว่า Min และ substock มีให้เติม' : heldLow ? 'เหลือเฉพาะยาขาดชั่วคราวที่ substock ยังมี' : 'ไม่มีตัวที่เติมได้ตอนนี้') : filter === 'urgent' ? 'ต่ำกว่าครึ่งหนึ่งของ Min — เติมก่อน' : filter === 'pregap' ? 'ชั้นที่ต่ำกว่า 85% ของ Max — เติมให้พอถึงวันทำการหน้า' : 'ทุกตัวที่ต่ำกว่า Min (บางตัว substock ไม่มี)'}</b>}
              <div className="ready-acts">
                {bulk && <button type="button" className="btn-primary ready-fill" data-testid={bulk.id} title={bulk.hint} onClick={bulk.run}><Glyph e="🚚" size={18} /> {bulk.text}</button>}
                <button type="button" className="btn-outline ready-print" onClick={printTodayReplenishList} disabled={low.length + heldLow === 0} aria-label="พิมพ์ใบเติมหน้างานวันนี้" title="พิมพ์รายการที่ต้องเติมวันนี้ — ไม่กระทบตะกร้า"><Glyph e="🖨" size={18} /> พิมพ์ใบเติม</button>
              </div>
              {filter === 'ready' && (split.countFirst.length > 0 || split.noStock.length > 0) && <span>ไม่รวม{split.countFirst.length > 0 && <> ควรนับชั้นก่อน <button type="button" onClick={() => goCountList('first')}>{nf(split.countFirst.length)} ตัว ›</button></>}{split.noStock.length > 0 && <>{split.countFirst.length > 0 ? ' · ' : ' '}substock หมด <button type="button" onClick={() => { setRecvTab('order'); go('receive'); }}>{nf(split.noStock.length)} ตัว ›</button></>}</span>}
            </div>
          );
        })()}
        <NearSpelling show={search.fuzzy && searchHits.length > 0} q={q} />
        <FilterNote widened={widened} outside={searchHits.length - hitsInFilter} onShowAll={() => { setFilter('all'); setCatTab('all'); }} />
        {routeGroups.map((group) => {
          const groupRows = visibleRows.filter((m) => groupOf(m) === group.key);
          const drawnRows = groupRows.filter((m) => drawn.has(m.id));
          if (!drawnRows.length) return null;
          return (
            <div key={group.key} className="tf-grid">
              {(nonEmptyRouteGroupCount > 1 || group.key === 'held') && (
                <div className="muted tf-grid-head" data-testid={group.key === 'held' ? 'held-group' : undefined} style={{ fontSize: group.key === 'held' ? 13 : 11.5, color: group.key === 'held' ? 'var(--red)' : undefined, fontWeight: 700, margin: '4px 2px 7px', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>{iconText(group.label)} ({groupRows.length})</span>
                </div>
              )}
              {drawnRows.map((m, i) => {
                const f = fefo(m.id);
                const ff = fefoFloor(m.id);
                const inCart = !!state.cart[m.id];
                // At/above Min and not in the cart: nothing to decide here, so fold the detail (tiles, FEFO, badges, actions) into one quiet line until asked for
                // (a drug with no Max set yet is never "พอแล้ว" — an unconfigured level needs a look, same rule as the snapshot's tone)
                const calm = !inCart && m.parFloor > 0 && m.floor >= shelfMinOf(m) && expandedId !== m.id && !openCalm.has(m.id);
                return (
                  <div
                    key={m.id}
                    data-flip={m.id}
                    className={'card row-interactive tf-head-wrap' + (inCart ? ' tf-in-cart' : '')}
                    {...rowToCard(m.id)}
                    style={{
                      padding: '11px 12px 11px 14px', marginBottom: 8,
                      // one border colour per side: with a separate `borderLeft`, ticking the drug repainted all four sides and the drug's own colour strip was lost
                      borderColor: `${inCart ? 'var(--green) var(--green) var(--green)' : 'var(--border) var(--border) var(--border)'} ${medColor(m.code)}`, borderLeftWidth: 4, animation: 'pop .22s var(--ease-out) both', animationDelay: Math.min(i, 10) * 18 + 'ms', cursor: 'pointer',
                    }}
                  >
                    {/* tf-head: on a narrow card (≤ 320 px; ≤ 350 px when the name has a word of 11+ letters, which is where 390 px phones broke) the qty stepper drops under the name instead of squeezing a drug
                        name into ~120 px, where a single long word (ACETYLCYSTEINE) was broken mid-word — see .tf-head in styles.css. */}
                    <div className={'tf-head' + (longestWord(m.name) >= 11 ? ' tf-head--longword' : '')} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <div className="tf-head-name" style={{ minWidth: 0, flex: 1 }}>
                        {/* Bug fix (real-device report, mobile overlap): this title line had no
                            flexWrap — a long drug name plus the bin badges next to it could add
                            up to more than the column's own width, and since a flex item defaults
                            to min-width:auto (won't shrink below its own content's natural
                            width), the whole line just overflowed sideways past the column edge
                            instead of wrapping, visually landing UNDER the qty stepper painted
                            next to it. flexWrap lets it drop onto a second line instead. */}
                        {/* Name bar first (name big, strength+form as a tinted pill, HAD / fridge marks), the where-is-it chips on a line of their own under it. */}
                        <MedNameBar name={m.name} code={m.code} onOpen={() => goSubstockCardFor(m.id)} openTitle="ดูบัตรสต็อกยานี้">
                          {m.had && <HadTag />}
                          {m.fridge && <span title="ยาตู้เย็น — ต้องแช่เย็น" style={{ color: 'var(--fridge)', fontSize: 14 }}>{iconText('🧊')}</span>}
                        </MedNameBar>
                        {/* Where-is-it lives in the two tiles below (floor tile title = destination shelf, substock tile title = "หยิบ <bin>") — no separate chip row repeating it. */}
                      </div>
                      {/* stopPropagation here (not per-button) since it also covers the plain qty
                          <input> in between, which has no click handler of its own to wrap — a tap to
                          focus it and type a quantity must never also fire the row's own onClick. */}
                      <div className="tf-head-qty" onClick={(e) => e.stopPropagation()} style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 6 }}>
                        {/* Bug fix (accessibility): these two were 40px, under the 44px minimum touch
                            target — tapped repeatedly per line item while building a transfer, unlike
                            every other actionable button on this screen (scan/clear/print/submit),
                            which already used 44px+. */}
                        {!hasSubToMove(m, sub(m.id)) && !inCart ? (
                          <button onClick={() => goReceiveFor(m.id)} className="btn-outline press-spring" title="ยานี้ไม่มี substock — รับเข้าแล้วขึ้นหน้างานทันที" aria-label={'รับเข้า ' + m.name} style={{ padding: '9px 13px', borderRadius: 10, fontSize: 13, fontWeight: 700, minHeight: 44, border: '1px solid var(--amber)', color: 'var(--amber-ink)' }}>รับเข้า</button>
                        ) : sub(m.id) <= 0 && !inCart ? (
                          <span className="tf-none" data-testid="no-substock" title="ในแอปไม่มีของใน substock ให้หยิบ — ถ้าของจริงมี กด “นับ substock”">substock หมด</span>
                        ) : (<>
                        <button onClick={() => bump(m.id, -1)} aria-label={'ลดจำนวน ' + m.name} className="press-spring" style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', width: 44, height: 44, borderRadius: 10, fontSize: 19, lineHeight: 1 }}>−</button>
                        <CartQtyInput med={m} value={state.cart[m.id] || 0} onChange={(v) => setCartQty(m.id, v)} />
                        <button onClick={() => bump(m.id, 1, { step: true })} aria-label={'เพิ่มจำนวน ' + m.name} className="press-spring" style={{ border: '1px solid var(--green)', background: 'var(--green-tint)', color: 'var(--green)', width: 44, height: 44, borderRadius: 10, fontSize: 19, lineHeight: 1 }}>+</button>
                        </>)}
                      </div>
                    </div>
                    {isOnStockHold(m) && <div data-testid="held-line" style={{ marginTop: 6, fontSize: 12, fontWeight: 600, lineHeight: 1.45, color: 'var(--red)' }}>{iconText('⏸ ยาขาดชั่วคราว')} · {holdLine(m)}</div>}
                    {/* Right under − / +, not at the foot of the card: there it stood behind the bar at the bottom whenever the card was the last one on the screen, and + must not move while it is being pressed. */}
                    {inCart && (m.had && state.requireHadScan && !state.hadOk[m.id]
                      ? <button type="button" className="btn-outline tf-save" onClick={stopRowNav(() => go('tconfirm'))}><Glyph e="scan" size={18} /> ยา high alert — สแกน QR ก่อนบันทึก</button>
                      : <button type="button" className="btn-primary tf-save" data-testid="card-save" disabled={sending.has(m.id)} onClick={stopRowNav(() => saveOne(m))}><Glyph e="ok" size={18} /> {sending.has(m.id) ? 'กำลังบันทึก…' : 'บันทึกเติม ' + amountOf(m, state.cart[m.id] ?? 0)}</button>)}
                    {calm ? (
                      <div data-testid="calm-row" style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, color: 'var(--muted)' }}>
                        <span>หน้างาน <b style={{ color: 'var(--ink)' }}>{nf(m.floor)}</b> / Max {nf(shelfMaxOf(m))} {m.unit}</span>
                        <span>· {hasSubToMove(m, sub(m.id)) ? <>substock <b style={{ color: 'var(--ink)' }}>{nf(sub(m.id))}</b></> : 'ไม่มี substock'}</span>
                        <span style={{ color: 'var(--green)', fontWeight: 700 }}>✓ พอแล้ว</span>
                        <PackSizeBadge packSize={m.packSize} unit={m.unit} />
                        <button type="button" className="tf-quiet tf-quiet--muted" onClick={stopRowNav(() => setOpenCalm((p) => { const n = new Set(p); n.add(m.id); return n; }))}>รายละเอียด ▾</button>
                      </div>
                    ) : (
                    <div style={{ marginTop: 8 }}>
                        {/* The same two-tile picture the scan/confirm sheet shows (หน้างาน | substock, big number, bar with the Min tick, Min/Max or par,
                            and "หลังเติม" once a quantity is in the cart) — so the whole list reads like the sheet, not a line of numbers to parse. */}
                        <div style={{ marginTop: 7 }}>
                          <StockSnapshot compact med={m} mode="transfer" qty={state.cart[m.id] || 0} />
                          {!usesSubstock(m) && sub(m.id) <= 0 && <div style={{ color: 'var(--amber-ink)', fontWeight: 700, fontSize: 11.5, marginTop: 4 }}>ไม่มี substock (รับเข้าขึ้นหน้างานตรง)</div>}
                        </div>
                        {/* Bug fix (patient safety): this line always rendered flat green — FEFO's
                            own sort-by-soonest-expiry was already correct, but "sorts by expiry" and
                            "warns you when the soonest-expiring lot is itself already expired or
                            about to be" are two different things, and only the first existed.
                            Nothing here ever purges/blocks an expired lot (that's scrapLot's own
                            manual job) — a FEFO transfer will still draw from it, so this is the one
                            moment before that write actually happens to flag it. expTone() already
                            existed in selectors.ts for exactly this color scale but had no call site
                            anywhere in the app until now. */}
                        {f && (() => {
                          // Bug fix (type-safety audit): a lot doc missing `exp` (a real past
                          // bug per this codebase's own comments elsewhere) used to make
                          // daysUntil()/thDate() render "Invalid Date"/NaN-driven styling here —
                          // treat a missing exp the same as "no lot data" for the days-based
                          // warning, same as the floor-lot block below already does by hiding
                          // entirely when there's nothing reliable to show.
                          const fefoDays = f.exp != null ? daysUntil(f.exp) : null;
                          if (!(inCart || expandedId === m.id || (fefoDays !== null && fefoDays < state.expiryWarnDays))) return null; // which lot to take matters once something is taken, or when it is about to expire
                          const tone = fefoDays !== null ? expTone(fefoDays, state.expiryWarnDays) : 'var(--green)';
                          return (
                            <div style={{ fontSize: 11.5, color: tone, marginTop: 5, fontWeight: fefoDays !== null && fefoDays < 30 ? 700 : undefined }}>
                              หยิบ lot {lotLabel(f.lotNo)} · exp {expLabel(f.exp)}
                              <span className="muted" style={{ color: 'inherit', opacity: fefoDays !== null && fefoDays < 30 ? 1 : undefined }}> (เหลือ {nf(f.qty)})</span>
                              {fefoDays !== null && fefoDays < 0 && <span> — ⚠ หมดอายุแล้ว ควรตัดออกก่อนเติม</span>}
                              {fefoDays !== null && fefoDays >= 0 && fefoDays < 30 && <span> — ⚠ ใกล้หมดอายุมาก</span>}
                            </div>
                          );
                        })()}
                        {/* Floor-lot tracking follow-up (see FloorLot in types.ts): once stock
                            moves to the floor it previously had zero lot/expiry detail at all —
                            this is the one place that matters most, since it's where the drug is
                            actually about to be handed to a patient. Best-effort by nature (floor
                            batches are tracked from transfers in and deducted via a FEFO guess on
                            daily HOSxP dispensing, which has no real batch detail of its own), so
                            this stays a secondary warning alongside the substock FEFO line above,
                            never a replacement for it — hidden entirely when there's no floor-lot
                            data yet for this med (nothing transferred under this feature, or it's
                            all been dispensed/scrapped). Bug fix: a floor lot received without
                            an expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวันหมด
                            อายุ...") used to hide this whole line entirely (the old `ff.exp !=
                            null` guard on the block itself) — now shown the same "ไม่ทราบวันหมด
                            อายุ" way the substock FEFO line above already handles it, instead of
                            silently dropping the only floor-side signal this med has. */}
                        {ff && (() => {
                          const ffDays = ff.exp != null ? daysUntil(ff.exp) : null;
                          // quiet unless it needs attention (near expiry / expired) — the full lot detail is one tap away under "ดูภาพรวม" and on the stock card
                          if (!(expandedId === m.id || (ffDays !== null && ffDays < 30))) return null;
                          const tone = ffDays !== null ? expTone(ffDays, state.expiryWarnDays) : 'var(--green)';
                          return (
                            <div style={{ fontSize: 11.5, color: tone, marginTop: 3, fontWeight: ffDays !== null && ffDays < 30 ? 700 : undefined }}>
                              บนชั้น: lot {lotLabel(ff.lotNo)} · exp {expLabel(ff.exp)}
                              <span className="muted" style={{ color: 'inherit', opacity: ffDays !== null && ffDays < 30 ? 1 : undefined }}> (เหลือ {nf(ff.qty)})</span>
                              {ffDays !== null && ffDays < 0 && <span> — ⚠ หมดอายุแล้วบนชั้น</span>}
                              {ffDays !== null && ffDays >= 0 && ffDays < 30 && <span> — ⚠ ใกล้หมดอายุมาก</span>}
                            </div>
                          );
                        })()}
                        {/* Card hierarchy: what needs doing now — the shortfall and the "ยอด 0 — นับ" check. Reference numbers (rate, box size, days left, lot) wait behind "รายละเอียด".
                            Real request: no one-tap "fill the whole shortfall" and no pre-filled hint in the qty field ("กลัวทุกคนจะใส่จำนวนผิด — ให้กดเพิ่มทีละกล่อง"):
                            the quantity is still built with + one box at a time, and a live guide next to the chip says how many more presses reach Max,
                            when it is reached, and when the cart has gone past it. */}
                        {(() => {
                          const need = Math.max(0, shelfMaxOf(m) - m.floor);
                          const badge = <DeficitBadge amount={need} unit={shortUnit(m.unit)} urgent={isUrgentLow(m)} packSize={m.packSize} />;
                          const guide = need > 0 && sub(m.id) > 0 ? pressGuide(m, state.cart[m.id] || 0, need, sub(m.id)) : null;
                          const ahead = busyDayAhead(m), busy = ahead ? 'มักใช้มากวัน' + WEEKDAY_NAME[ahead.weekday] : m.weekdayPeakDay === todayWeekday ? 'มักใช้มากวันนี้' : ''; // the shelf's Min/Max already allow for it
                          return (need > 0 || needsZeroFloorCheck(m) || busy) ? (
                            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              {need > 0 && badge}
                              {guide && <span data-testid="press-guide" data-tone={guide.tone} className={'tf-guide tf-guide--' + guide.tone} role="status">{guide.text}</span>}
                              {needsZeroFloorCheck(m) && (
                                <button data-testid="zero-check" onClick={stopRowNav(() => countHere(m.id))} title="ยอดหน้างานในแอปเป็น 0 — ไปนับยืนยันว่ายาหมดจริงหรือไม่" className="tf-zero-check">
                                  {iconText('⚠ ยอด 0 — ยังไม่ได้นับ? นับ ›')}
                                </button>
                              )}
                              {busy && (
                                <span data-testid="busy-day" title="ยานี้มักใช้มากกว่าปกติในวันนี้ของสัปดาห์ จากสถิติ HOSxP ย้อนหลัง" style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', fontSize: 11, fontWeight: 700, color: 'var(--ipd)', background: 'var(--ipd-bg)', borderRadius: 20, padding: '2.5px 8px' }}>
                                  {iconText('📅 ' + busy)}
                                </span>
                              )}
                            </div>
                          ) : null;
                        })()}
                        {/* Secondary actions as ONE quiet line of text buttons (they were two outlined buttons + a link, a second row of visual weight under every drug). Tap targets stay 36px+. */}
                        <div style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                          <button
                            data-testid="count-shortcut"
                            onClick={stopRowNav(() => countHere(m.id))}
                            title="ไปนับยอดหน้างานของยานี้ทันที"
                            aria-label={'นับหน้างาน ' + m.name}
                            className="tf-quiet"
                          >
                            {iconText('🔢 นับหน้างาน')}
                          </button>
                          {hasSubToMove(m, sub(m.id)) && <button
                            data-testid="count-sub-shortcut"
                            onClick={stopRowNav(() => countHere(m.id, 'sub'))}
                            title="ไปนับยอด substock ของยานี้ — ทวนสอบตอนไปหยิบยา"
                            aria-label={'นับ substock ' + m.name}
                            className="tf-quiet"
                          >
                            {iconText('📦 นับ substock')}
                          </button>}
                          <button
                            onClick={stopRowNav(() => setExpandedId(expandedId === m.id ? null : m.id))}
                            className="tf-quiet tf-quiet--muted tf-quiet--end" aria-expanded={expandedId === m.id}
                          >
                            {expandedId === m.id ? 'ซ่อน ▲' : 'รายละเอียด ▾'}
                          </button>
                        </div>
                        {expandedId === m.id && <><StockInfoLine m={m} days={daysOfStockLeft(state, m)} /><MedMiniCard medId={m.id} unit={m.unit} /></>}
                    </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        {moreRows}
        {visibleRows.length === 0 && <EmptyState icon="💊" title={q ? 'ไม่พบรายการยาที่ค้นหา' : 'ไม่มียาในตัวกรองนี้'} sub={hiddenDrugReason(state.meds, q) || (q ? 'ลองพิมพ์ชื่อยาแบบสั้นลง' : 'เปลี่ยนตัวกรองด้านบนเพื่อดูยาอื่น')} />}
        <RecentMoves kind="transfer" />
      </div>

      {/* Real-world report: "เมื่อกดบวกจะกดตรวจสอบ ต้องกดเลื่อนล่างสุด ซึ่งใช้งานยาก" — this bar was position:absolute at the bottom of the
          whole (long) list, so after tapping + on a row near the top the "ตรวจสอบ →" button was a full scroll away. Sticky to the bottom of the
          visible area (same as คืนยา's .rt-bar / the HOSxP commit bar): it rides above the tab bar wherever the list is scrolled. */}
      {filled && filledMed && cartIds.length === 0 && (
        <div className="tf-bar tf-filled" data-testid="filled-bar" role="status" key={filled.id + filled.at} data-off={undone ? '1' : undefined}>
          <Glyph e={undone ? '↩️' : 'ok'} size={24} />
          <span><b><MedText m={filledMed} /></b><small>{undone ? 'ยกเลิกการเติมแล้ว' : 'เติม ' + amountOf(filledMed, filled.qty) + ' แล้ว'} {filledTx ? ' · บนชั้น ' + nf(filledMed.floor) + ' · substock ' + nf(sub(filledMed.id)) : ''}</small></span>
          {filledTx && !undone && <button type="button" className="btn-outline" disabled={!!state.busy['moveReverse']} onClick={() => void reverseMove(filledTx)}>ยกเลิก</button>}
          {low1 && <div className="tf-below" data-testid="still-below"><span>ยอดในแอปยังต่ำกว่า Min ({nf(shelfMinOf(filledMed))}) — ชั้นยังไม่เต็ม เติมเพิ่มได้ · ชั้นเต็มแล้ว นับให้ตรงตอนนี้เลย</span><button type="button" className="btn-outline" onClick={() => countHere(filledMed.id)}>นับชั้นนี้</button></div>}
        </div>
      )}
      {cartIds.length > 0 && (
        <div className="tf-bar" data-testid="transfer-cart-bar" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div className="muted" style={{ fontSize: 12.5, flex: 1, lineHeight: 1.35 }}>
            {cartIds.length} รายการ · {nf(cartIds.reduce((s, id) => s + state.cart[id], 0))} หน่วย
            {cartIds.some((id) => meds.find((m) => m.id === id)?.had) && (
              <span style={{ display: 'block', color: 'var(--had)', fontWeight: 600 }}>มียา high alert — ต้องสแกน QR ยืนยัน</span>
            )}
          </div>
          <button onClick={clearCart} title="ล้างตะกร้าทั้งหมด" aria-label="ล้างตะกร้าทั้งหมด" style={{ flex: 'none', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--muted)', width: 50, height: 50, borderRadius: 12, display: 'grid', placeItems: 'center' }}><Glyph e="🗑" size={21} /></button>
          <button onClick={printPickList} title="พิมพ์ใบจัดยาเติมชั้น" aria-label="พิมพ์ใบจัดยาเติมชั้น" style={{ flex: 'none', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', width: 50, height: 50, borderRadius: 12, display: 'grid', placeItems: 'center' }}><Glyph e="🖨" size={21} /></button>
          <button onClick={() => go('tconfirm')} className={cartIds.length > 1 ? 'btn-primary' : 'btn-outline'} style={{ padding: '14px 22px', borderRadius: 12, fontSize: 15, fontWeight: 600, minHeight: 50, ...(cartIds.length > 1 ? { boxShadow: '0 6px 18px -6px rgba(23,85,47,.7)' } : {}) }}>ตรวจสอบ →</button>
        </div>
      )}
      <CountWalk ids={counting?.ids ?? null} place={counting?.at} shortages={shortages} onClose={() => setCounting(null)} onMore={null} />
    </div>
  );
}

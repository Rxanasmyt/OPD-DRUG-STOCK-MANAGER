import { MedText } from '../components/SameName';
import { cancelledMoveIds } from '../utils/moveUndo';
import { isReversalReason } from '../utils/returnReasons';
import { COUNT_GOAL, countTodoIds, effectiveLastCoveredTo, missingReconcileDays, reconcileHoles, refillSplit, unknownExpiry } from '../store/selectors';
import { TodayPlan, type PlanStep } from '../components/TodayPlan';
import { UnsavedWork } from '../components/UnsavedWork';
import ReturnsReportBanner from '../components/ReturnsReportBanner';
import { Glyph, iconText } from '../components/Glyph';
import { MedNameBar } from '../components/MedNameBar';
import { RowName } from '../components/RowName';
import { StockSnapshot } from '../components/StockSnapshot';
import { LineSendButtons } from '../components/LineSendButtons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import type { MedId } from '../types';
import { shelfShortages, toneFor, daysUntil, usesSubstock, hasSubToMove, shelfMinOf, shelfMaxOf, isUrgentLow, assessEmergency, isDeliveryOverdue, reqCatsLeft, whLeadDaysOf, needsPreGapTopUp, isPreGapDay, needsZeroFloorCheck, lastReconcileDateIso, suggestTransferQty, isOnStockHold } from '../store/selectors';
import { nf, lotLabel, expLabel, isoDate, bangkokHour, bangkokWeekday, thRangeLabelIso } from '../utils/format';
import { DUE_SOON_DAYS, LATE_DAYS, daysToDue, dueOf, dueText, loansOnly, unacceptedByMed, waitedDays, waitingOnly } from '../utils/unaccepted';
import { MedDot } from '../components/MedDot';
import { DeficitBadge, UsageRateBadge } from '../components/Qty';
import { HadTag } from '../components/Badge';
import HospitalCrest from '../components/HospitalCrest';
import { DrugFinder } from '../components/DrugFinder';
import { MENU, MENU_SHORT } from '../navLabels';
import StockHoldBanner from '../components/StockHoldBanner';
import BackupReminder from '../components/BackupReminder';
import NotifyHealthBanner from '../components/NotifyHealthBanner';
import { requisitionRoundFor, roundKeyOf, roundLabel } from '../utils/requisitionRounds';
import { isWorkingDay } from '../utils/thaiHolidays';

const GREETING_DATE_FMT: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' };

// Bug fix (real-world request): "อรุณสวัสดิ์" + a mood weather icon (🌤️☀️🌇🌙) read as a
// consumer lifestyle-app greeting, not a hospital pharmacy system — and this is the very
// first thing anyone sees on every single login. Kept the time-of-day awareness (still useful
// context) but swapped the wording for the plain, neutral "สวัสดีตอนเช้า/บ่าย/เย็น/ค่ำ" register
// used in official correspondence, and dropped the weather icon badge entirely — see its
// replacement with the hospital crest itself below.
function greetingFor(hour: number): string {
  if (hour < 11) return 'สวัสดีตอนเช้า';
  if (hour < 16) return 'สวัสดีตอนบ่าย';
  if (hour < 19) return 'สวัสดีตอนเย็น';
  return 'สวัสดีตอนค่ำ';
}

// Real-world request: "ปรับสีสันให้ดูน่าใช้งาน" — StatTile's solid-filled gradient background (the small icon badge on top of it uses a pale tint — see StatTile below). Same severity meaning as
// every tone everywhere else in this app (never decorative) — just a bolder treatment for the
// FIRST thing a pharmacist sees logging in. No tone (the neutral "ธุรกรรมวันนี้" case) gets the
// app's own brand gradient, not a grey/neutral one — a neutral count isn't bad news, so it reads
// as calm/on-brand rather than washed out next to its red/amber/green siblings.
function toneGradient(tone?: string): string {
  if (tone === 'var(--red)') return 'var(--grad-red)';
  if (tone === 'var(--amber)') return 'var(--grad-amber)';
  return 'var(--grad-brand)'; // covers both explicit var(--green) and "no tone"
}

// Shared "elevated, borderless" surface style for this screen's cards — shadow does the job a
// flat 1px border used to do, which is most of what made the previous layout read as a grid of
// plain boxes rather than a designed dashboard. Kept local to HomeScreen (not a global .card
// override) so the rest of the app's existing bordered-card look is untouched.
const surface: React.CSSProperties = { background: 'var(--bg-card)', borderRadius: 18, boxShadow: 'var(--shadow-xs)' };

export default function HomeScreen() {
  const { state, goReceiveTracker, goCountList, myProfile, toast, sub, bump, goReceiveFor, go, warn, pickAdjType, seedDatabase, roleLabel, goSubstockCardFor, refreshWhRequested, setFilter, setRecvTab } = useApp();
  // Bug fix (flow clarity): every med row in the three lists below (ต้องเติมหน้างาน/ควรเบิกจาก
  // คลังยาใหญ่/ใกล้หมดอายุ) already carries the "row-interactive" class — the same hover-
  // highlight + press-scale styling ReportScreen's own goSubstockCardFor() rows use to signal
  // "tap me" — but had no onClick of their own at all; only the small action button inside each
  // row did anything. A person scanning the dashboard's most-used lists could tap the drug's
  // NAME expecting its ledger/บัตรสต็อก (exactly what the identical styling on ReportScreen
  // already does) and get nothing. `rowToCard(medId)` wires that tap through to
  // goSubstockCardFor() everywhere below; `stopRowNav` on each nested action button keeps a tap
  // on THAT button from also firing the row's own click (button clicks bubble to the row div).
  const rowToCard = (medId: MedId) => ({
    onClick: () => goSubstockCardFor(medId),
    title: 'ดูบัตรสต็อกยานี้',
  });
  const stopRowNav = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  const expRef = useRef<HTMLDivElement>(null);
  const now = new Date();
  const greeting = greetingFor(bangkokHour(now.getTime())); // Thai hour, whatever the device's timezone

  // Bug fix (performance audit): these used to be plain `const`s recomputed in full on every
  // render — up to 10 separate filter/sort passes over the whole active formulary (585 meds in
  // this hospital's real seed data) and the lot/tx history, re-run on every keystroke anywhere
  // in the app while Home is mounted, not just on a Home-relevant change, since this screen
  // reads the whole AppContext. useMemo + the now correctly-narrowed sub()/warn() dependencies
  // (see their own "Bug fix" comments in AppContext.tsx) means this only actually recomputes
  // when state.meds/state.lots/state.txs themselves change. Moved above the empty-state early
  // return below since React hooks must run unconditionally on every render.
  //
  // OPD/IPD ward tabs removed — every med now shows in one combined list (see
  // shareAllMeds()/matchesWard() in AppContext.tsx/selectors.ts; wardFilter stays 'all').
  const meds = useMemo(() => state.meds.filter((m) => m.active), [state.meds]);
  // "Min" (reorder point) is a separate number from "Max" (parFloor, the shelf's fill
  // target) — below Min is when it actually needs refilling this morning, not just "any bit
  // under capacity".
  // Bug fix (user-reported): a med flagged isOnStockHold() ("ยาขาดชั่วคราว") still showed up
  // in these tiles/lists (ต้องเติมหน้างาน, เร่งด่วนวันนี้, ต่ำกว่า par substock) even though
  // nothing here can actually fix it — same gap TransferScreen's own list had. StockHoldBanner
  // already surfaces it elsewhere with the reason and a resolve action.
  const low = useMemo(() => meds.filter((m) => m.floor < shelfMinOf(m) && !isOnStockHold(m)), [meds]);
  // Meaningless for noSubstock meds (liquids/sprays) — they have no substock stage to be
  // low in; excluded here rather than always showing a permanent, unactionable "0/par" row.
  const lowSub = useMemo(() => meds.filter((m) => usesSubstock(m) && sub(m.id) < m.parSub && !isOnStockHold(m)), [meds, sub]);
  // "สรุปงานวันนี้" checklist — combines the handful of things someone covering this app alone
  // has to currently piece together from several separate screens every morning (เร่งด่วนวันนี้
  // on TransferScreen, pending approvals on ReceiveScreen, ตัดยอด HOSxP status on
  // ReconcileScreen, the warehouse-request count) into one glance here instead.
  // Drugs whose substock is exactly 0 (par > 0, not on stock-hold) — what the LINE "ส่งแจ้งเตือน" card below reports (same rule as scripts/notify-substock-zero.mjs).
  const zeroSub = useMemo(() => meds.filter((m) => usesSubstock(m) && m.parSub > 0 && sub(m.id) === 0 && !isOnStockHold(m)), [meds, sub]);
  const urgent = useMemo(() => meds.filter((m) => usesSubstock(m) && isUrgentLow(m) && !isOnStockHold(m)), [meds]);
  const zeroFloor = useMemo(() => meds.filter((m) => needsZeroFloorCheck(m)), [meds]);
  const countTodo = useMemo(() => countTodoIds(state.meds, shelfShortages(state.meds, state.txs), sub), [state.meds, state.txs, sub]);
  const countFirst = countTodo.length;
  const refill = useMemo(() => refillSplit(meds, new Set(countTodo), sub), [meds, countTodo, sub]);
  // What the list below offers: only shelves that can be refilled now (emptiest first), then drugs with no substock, which are received instead. It used to
  // open with drugs whose shelf number should be counted first, right under a plan that said so.
  const refillRows = useMemo(() => [...refill.ready].sort((a, b) => a.floor / (shelfMinOf(a) || 1) - b.floor / (shelfMinOf(b) || 1)).concat(low.filter((m) => !hasSubToMove(m, sub(m.id)))), [refill, low, sub]);
  // Friday = last working day before the weekend: shelves under 85% of Max should be topped up now, not only those below Min (see needsPreGapTopUp()).
  const preGapDay = isPreGapDay(Date.now());
  const preGapCount = useMemo(() => (preGapDay ? meds.filter((m) => m.active && needsPreGapTopUp(m)).length : 0), [meds, preGapDay]);
  // Emergency requisition: the stock on hand will not last until the next regular delivery lands (assessEmergency — not a fixed % of par,
  // which every normally-used drug crosses a few days before each round). One not dispensed in 30 days cannot be said to run out: like the LINE message, not
  // counted here (it did: 139 on this screen, 108 in the message); the list to order from still has it.
  const belowSubMin = useMemo(() => meds.filter((m) => m.active && assessEmergency(m, sub(m.id), { now: Date.now(), request: state.whRequested[m.id], leadDays: whLeadDaysOf(state.whLeadStats) }).emergency && m.used30 > 0), [meds, sub, state.whRequested, state.whLeadStats]);
  // Requested from the warehouse, still owed, and past the normal delivery window → someone should chase it.
  const overdueDeliveries = useMemo(() => meds.filter((m) => m.active && isDeliveryOverdue(state.whRequested[m.id], Date.now(), whLeadDaysOf(state.whLeadStats))), [meds, state.whRequested, state.whLeadStats]);
  useEffect(() => { void refreshWhRequested(); }, [refreshWhRequested]);
  const W = warn();
  const medIds = useMemo(() => new Set(meds.map((m) => m.id)), [meds]);
  const wardLots = useMemo(() => state.lots.filter((l) => medIds.has(l.medId)), [state.lots, medIds]);
  // A lot received without an expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวัน
  // หมดอายุ...") can't be judged near-expiry at all — excluded here, same reasoning as
  // AdjustScreen's own scrapRows/categoryStats (selectors.ts).
  // A drug without substock keeps its lots on the shelf itself (recorded when a receipt carries an expiry).
  const shelfLots = useMemo(() => { const own = new Set(meds.filter((m) => !usesSubstock(m)).map((m) => m.id)); return state.floorLots.filter((l) => own.has(l.medId)); }, [state.floorLots, meds]);
  const expLots = useMemo(() => [...wardLots.map((l) => ({ ...l, shelf: false })), ...shelfLots.map((l) => ({ ...l, shelf: true }))]
    .filter((l) => l.qty > 0 && l.exp != null && daysUntil(l.exp) < W)
    .sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity)), [wardLots, shelfLots, W]);
  // Bug fix (consistency): a lot expiring TODAY (daysUntil===0) is already unsafe to dispense —
  // the aging/turnover report's "หมดอายุแล้ว" bucket already counts it as expired (its `<= hi`
  // bound with hi=0) — but this tile used `< 0`, so the SAME lot read as "already expired" on
  // the Report screen and merely "near expiry, not yet due" here, and the quick-scrap shortcut
  // below funneled it into the wrong flow (ordinary transfer instead of expired write-off).
  const unknownExp = useMemo(() => unknownExpiry(meds, state.lots), [meds, state.lots]);
  const expiredCount = useMemo(() => expLots.filter((l) => daysUntil(l.exp ?? Infinity) <= 0).length, [expLots]);
  // Bug fix: daysUntil() computes days remaining until a *future* timestamp (right for
  // expiry dates) — for a tx.ts, which is always in the past, it was always negative, so
  // this tile silently showed 0 for every transaction ever logged. Compare calendar dates.
  const todayIso = isoDate(Date.now());
  const txToday = useMemo(() => state.txs.filter((x) => isoDate(x.ts) === todayIso).length, [state.txs, todayIso]);
  // Whether today's HOSxP reconcile (the main way this app's floor numbers stay honest — see
  // the tip banner below) has actually run yet. A real, recurring risk for a short-staffed
  // team: skip a day and the app quietly drifts from what's actually on the shelf, with
  // nothing else here to catch it. lastReconcileDateIso() reads state.txs (already loaded,
  // newest-first), so this needs no extra query.
  const reconciledToday = useMemo(() => lastReconcileDateIso(state.txs) === todayIso, [state.txs, todayIso]);
  // Working days no file covers yet. Done means none is left — a file attached today for last Tuesday does not finish the job, and a weekend asks for nothing.
  const lastCovered = useMemo(() => effectiveLastCoveredTo(state.txs, state.lastReconcileFetched, state.reconcileAcks), [state.txs, state.lastReconcileFetched, state.reconcileAcks]);
  const owedDays = useMemo(() => (lastCovered ? missingReconcileDays(lastCovered, Date.parse(todayIso + 'T12:00:00+07:00'), state.reconcileAcks) : []), [lastCovered, todayIso, state.reconcileAcks]);
  const yesterdayIso = isoDate(Date.now() - 86400000);
  const dueFrom = lastCovered ? isoDate(Date.parse(lastCovered + 'T12:00:00+07:00') + 86400000) : yesterdayIso;
  // Days in the middle that never got a file (a newer one was attached first): the job is not done until they are in, or marked as deducted already.
  const holes = useMemo(() => reconcileHoles(state.hosxpSpans, state.txs, state.reconcileAcks, Date.parse(todayIso + 'T12:00:00+07:00')), [state.hosxpSpans, state.txs, state.reconcileAcks, todayIso]);
  const holesLabel = holes.map((h) => thRangeLabelIso(h.from, h.to)).join(' และ ');
  // On a day off the last working day's file is not due yet — which is not the same as done: Sunday's plan ticked off a file nobody had attached. Older ones stay late.
  const hosxpLater = owedDays.length === 1 && !holes.length && !isWorkingDay(todayIso);
  const hosxpDone = lastCovered ? owedDays.length === 0 && !holes.length : reconciledToday;

  // Overview ring — same red/amber/green severity toneFor() already uses for a single med's
  // floor-vs-par row (TransferScreen etc.), rolled up across the whole active formulary into
  // one glanceable picture instead of making someone infer it from four separate numbers.
  const healthyCount = useMemo(() => meds.filter((m) => toneFor(m) === 'var(--green)').length, [meds]);
  const warnCount = useMemo(() => meds.filter((m) => toneFor(m) === 'var(--amber)').length, [meds]);
  const criticalCount = meds.length - healthyCount - warnCount;

  if (state.meds.length === 0) {
    return (
      <div style={{ padding: '16px 14px 24px', animation: 'fade .18s' }}>
        <div style={{ ...surface, padding: '32px 22px', textAlign: 'center' }}>
          <div style={{ width: 60, height: 60, borderRadius: 18, background: 'var(--green-tint)', display: 'flex', color: 'var(--green)', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}><Glyph e="📦" size={32} /></div>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 7 }}>ยังไม่มีข้อมูลยาในระบบ</div>
          {myProfile?.role === 'admin' ? (
            <>
              <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.6, marginBottom: 18 }}>กดเพื่อโหลดข้อมูลตั้งต้น — บัญชีเวชภัณฑ์ยา รพ.กรงปินัง 585 รายการ</div>
              <button onClick={seedDatabase} disabled={!!state.busy['seedDatabase']} className="btn-primary press-spring" style={{ padding: '13px 22px', borderRadius: 13, fontSize: 14, fontWeight: 700, opacity: state.busy['seedDatabase'] ? 0.7 : 1 }}>{state.busy['seedDatabase'] ? 'กำลังโหลด…' : 'โหลดข้อมูลตั้งต้น'}</button>
            </>
          ) : (
            <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.6 }}>รอ Admin โหลดข้อมูลตั้งต้นเข้าระบบก่อนใช้งาน</div>
          )}
        </div>
      </div>
    );
  }

  const pendingApprovals = myProfile?.role !== 'tech' ? state.pending : 0;

  const cancelledMoves = cancelledMoveIds(state.txs, isReversalReason);
  const refilledToday = new Set(state.txs.filter((t) => t.type === 'transfer_to_floor' && t.medId && !cancelledMoves.has(t.id) && isoDate(t.ts) === todayIso).map((t) => t.medId)).size;
  const countedToday = state.meds.filter((m) => m.active && !!m.lastCountTs && isoDate(m.lastCountTs) === todayIso).length;
  const chase = overdueDeliveries.length, urgentOrder = belowSubMin.length;
  const todoSet = new Set(countTodo), urgentUnsure = belowSubMin.filter((m) => todoSet.has(m.id)).length;
  // Two requisition rounds a month: on the list from the round's first working day until all four sheets are out.
  const reqRound = requisitionRoundFor(todayIso);
  const reqLeft = Object.keys(state.whRounds).length ? reqCatsLeft(state.whRounds, todayIso).length : 0;
  const goOrder = () => { setRecvTab('order'); go('receive'); }, goArrive = () => { setRecvTab('in'); go('receive'); };
  const waiting = unacceptedByMed(waitingOnly(state.advances)), loans = unacceptedByMed(loansOnly(state.advances));
  const loanDue = dueOf(loansOnly(state.advances)), dueLines = loansOnly(state.advances).filter((a) => a.due && a.qty > a.settled && daysToDue(a.due) <= DUE_SOON_DAYS);
  const waitingLate = waiting.filter((u) => waitedDays(u.since) >= LATE_DAYS).length;
  const plan: PlanStep[] = [
{
      id: 'hosxp', icon: '🧾', left: null, late: owedDays.length > 1 || holes.length > 0, done: hosxpDone, later: hosxpLater ? 'วันทำการหน้า' : undefined, cta: 'แนบไฟล์', onGo: () => go('reconcile'),
      // The days the report has to be pulled for: from the day after the last file, days off included (the HOSxP screen names the same ones).
      title: !owedDays.length && holes.length ? 'ตัดยอด HOSxP ของ ' + holesLabel + ' ที่ยังขาด' : owedDays.length > 1 ? 'ตัดยอด HOSxP ค้าง ' + nf(owedDays.length) + ' วันทำการ' : 'ตัดยอด HOSxP ของ' + (owedDays[0] && dueFrom < yesterdayIso ? ' ' + thRangeLabelIso(dueFrom, yesterdayIso) : 'เมื่อวาน'),
      note: hosxpLater ? 'วันนี้วันหยุด แนบก่อนก็ได้' : hosxpDone ? (reconciledToday ? 'ยอดบนชั้นเป็นปัจจุบันแล้ว' : 'ไม่มีวันค้างตัดยอด')
        : !owedDays.length && holes.length ? 'วันหลังจากนั้นตัดแล้ว แต่วันเหล่านี้ยังไม่มีไฟล์'
          : (owedDays.length > 1 ? 'ดึงรายงานของ ' + thRangeLabelIso(dueFrom, yesterdayIso) : 'ทำก่อน ตัวเลขข้อถัดไปจะแม่นขึ้น') + (holes.length ? ' · ยังขาดไฟล์ของ ' + holesLabel : ''),
    },
    { id: 'refill', icon: '🚚', title: 'เติมหน้างาน', left: refill.ready.length, done: refill.ready.length === 0, note: (refill.ready.length ? 'เฉพาะตัวที่เติมได้เลย' : 'ไม่มีตัวที่ต้องเติมตอนนี้') + (refilledToday ? ' · วันนี้เติมแล้ว ' + nf(refilledToday) + ' ตัว' : ''), cta: 'เติม', onGo: () => { setFilter(refill.ready.length ? 'ready' : 'low'); go('transfer'); } },
    ...(countFirst > 0 || countedToday > 0 ? [{ id: 'count', icon: '🔢', title: 'นับชั้นวันละ ' + COUNT_GOAL + ' ตัว', left: Math.min(countFirst, Math.max(0, COUNT_GOAL - countedToday)), done: countFirst === 0 || countedToday >= COUNT_GOAL, progress: countedToday / COUNT_GOAL, note: 'วันนี้นับแล้ว ' + nf(countedToday) + (countFirst ? ' · ยอดที่ไม่น่าเชื่อเหลือ ' + nf(countFirst) + ' ตัว' : ' · ไม่มียอดที่น่าสงสัยแล้ว'), cta: 'นับ', onGo: () => goCountList('first') } satisfies PlanStep] : []),
    ...(reqLeft > 0 ? [{ id: 'requisition', icon: '📝', title: 'ออกใบขอเบิก ' + roundLabel(roundKeyOf(reqRound.current)), left: reqLeft, unit: 'หมวด', done: false, note: 'นับให้ตรงก่อน แล้วออกใบส่งคลังใหญ่', cta: 'ออกใบ', onGo: () => { setRecvTab('order'); go('receive'); } } satisfies PlanStep] : []),
    ...(preGapCount > 0 ? [{ id: 'pregap', icon: '🗓', title: bangkokWeekday(Date.now()) === 5 ? 'เติมก่อนหยุดสุดสัปดาห์' : 'เติมก่อนวันหยุด', left: preGapCount, done: false, note: 'ชั้นต่ำกว่า 85% ของ Max', cta: 'เติม', onGo: () => { setFilter('pregap'); go('transfer'); } } satisfies PlanStep] : []),
    ...(myProfile?.role !== 'tech' && pendingApprovals > 0 ? [{ id: 'approve', icon: '📥', title: 'อนุมัติคำขอรับเข้า', left: pendingApprovals, unit: 'รายการ', done: false, note: 'ยอดจะเข้าเมื่ออนุมัติ', cta: 'อนุมัติ', onGo: () => goArrive() } satisfies PlanStep] : []),
    ...(dueLines.length > 0 ? [{ id: 'loan', icon: '🏢', title: 'คืนยาที่ยืม ' + [...new Set(dueLines.map((a) => a.lender))].join(', '), left: new Set(dueLines.map((a) => a.medId)).size, done: false, note: dueText(loanDue!), cta: 'ดูรายการ', onGo: () => { setRecvTab('wait'); go('receive'); } } satisfies PlanStep] : []),
    ...(waitingLate > 0 ? [{ id: 'accept', icon: '⏳', title: 'ตามใบที่ยังไม่ผ่านตรวจรับ', left: waitingLate, done: false, note: 'รับมาเกิน ' + LATE_DAYS + ' วัน ใบจริงยังไม่มา', cta: 'ดูรายการ', onGo: () => { setRecvTab('wait'); go('receive'); } } satisfies PlanStep] : []),
    { id: 'warehouse', icon: '📭', title: 'ตามของจากคลังใหญ่', left: chase || urgentOrder, done: chase === 0 && urgentOrder === 0, note: chase || urgentOrder ? [chase ? 'ค้างส่งเกินกำหนด ' + nf(chase) : '', urgentOrder ? 'จะหมดก่อนของรอบปกติมา ' + nf(urgentOrder) + (urgentUnsure ? ' (นับชั้นยืนยันก่อน ' + nf(urgentUnsure) + ')' : '') : ''].filter(Boolean).join(' · ') : 'ไม่มีของค้างเกินกำหนด', cta: 'ตามของ', onGo: () => { if (chase) goReceiveTracker('overdue'); else { setRecvTab('order'); go('receive'); } } },
  ];

  return (
    <div className="home-screen" style={{ padding: '16px 14px 24px', animation: 'fade .18s' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '0 2px 12px' }}>
        <div style={{ width: 40, height: 40, borderRadius: 13, background: 'radial-gradient(circle at 35% 30%, #ffffff, #f4f2ec)', border: '1px solid var(--border-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 7, flex: 'none' }}>
          <HospitalCrest size={28} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 17.5, fontWeight: 800, lineHeight: 1.25, letterSpacing: '-.01em' }}>
            {greeting}{myProfile?.name ? ', ' + myProfile.name.replace(/^(ภญ\.|ภก\.|จพ\.|กภ\.)\s*/, '') : ''}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {now.toLocaleDateString('th-TH', GREETING_DATE_FMT)} · {roleLabel()}
          </div>
        </div>
      </div>
      {/* phone: one column in this order, so that the plan is the first thing on the screen; from 720px: the plan on the left, the shelf picture beside it */}
      <UnsavedWork />
      <div className="home-top">
      <TodayPlan steps={plan} />

      {/* The daily pages that are not tabs, one tap from here on a phone (the side menu already lists them on wide screens). คืนยา alone is used
          dozens of times a day and was two taps away. The two big buttons that used to close this page only repeated the tab bar. */}
      <div className="home-quick" role="group" aria-label="ทางลัด">
        {([['returns', MENU.returns, '↩️'], ['count', MENU_SHORT.count!, '🔢'], ['substockcard', MENU.substockcard, '🗂️'], ['report', 'รายงาน', '📊']] as const).map(([sc, label, icon]) => (
          <button key={sc} type="button" onClick={() => go(sc)} data-tone={sc === 'substockcard' ? 'amber' : undefined}><span aria-hidden="true"><Glyph e={icon} size={24} /></span>{label}</button>
        ))}
      </div>
      <div className="home-find"><DrugFinder /></div>
      {/* worth knowing, but not today's work: under the plan, never above it */}
      <div className="home-notes">
        <StockHoldBanner margin="0 0 12px" />
        <ReturnsReportBanner />
        <BackupReminder />
        <NotifyHealthBanner />
      </div>

      <div className="home-health" style={{ ...surface, position: 'relative', overflow: 'hidden', padding: '19px 18px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 18 }}>
        <div
          aria-hidden="true"
          style={{ position: 'absolute', inset: 0, background: 'radial-gradient(120% 140% at 102% -12%, rgba(var(--green-rgb), .09), transparent 55%)', pointerEvents: 'none' }}
        />
        <HealthRing healthy={healthyCount} warn={warnCount} critical={criticalCount} size={84} stroke={11} />
        <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
          <div className="section-eyebrow" style={{ marginBottom: 10 }}>
            ภาพรวมหน้างาน · {nf(meds.length)} รายการ
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <HealthLegendRow color="var(--green)" label="ปกติ (≥ 75% ของ Max)" count={healthyCount} />
            <HealthLegendRow color="var(--amber)" label="เริ่มต่ำ (< 75% ของ Max)" count={warnCount} />
            <HealthLegendRow color="var(--red)" label="ต่ำมาก (< ⅓ ของ Max)" count={criticalCount} onClick={criticalCount ? () => go('transfer') : undefined} />
          </div>
        </div>
      </div>

      {/* "สรุปงานวันนี้" — รวมสิ่งที่ต้องเช็คทุกเช้าจากหลายหน้าแยกกัน (เร่งด่วนวันนี้ที่หน้าเติม
          หน้างาน, ตัดยอด HOSxP แล้วหรือยัง, คำขอรับเข้าที่รออนุมัติ, ควรเบิกจากคลังใหญ่) ไว้ที่
          เดียว ให้คนเดียวที่คุมทั้งระบบเห็นภาพงานวันนี้ได้ในแวบเดียวไม่ต้องไล่แตะทีละแท็บ */}
      <details className="home-todo" style={{ ...surface, padding: '6px 15px', marginBottom: 16 }}>
        <summary className="disclosure home-allnums">ตัวเลขอื่น ๆ <small>นอกจากแผนวันนี้</small></summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <ChecklistRow
            icon="🔴" label="ยาเร่งด่วนวันนี้" value={urgent.length ? urgent.length + ' รายการ' : 'ไม่มี'}
            tone={urgent.length ? 'var(--red)' : 'var(--green)'} onClick={() => go('transfer')}
          />
          <ChecklistRow
            icon="0️⃣" label="ยอดหน้างานเป็น 0 — ควรนับจริง" value={zeroFloor.length ? zeroFloor.length + ' รายการ' : 'ไม่มี'}
            tone={zeroFloor.length ? 'var(--amber)' : 'var(--green)'} onClick={() => (zeroFloor.length ? goCountList('zero') : go('count'))}
          />
          {countFirst > 0 && (
            <ChecklistRow
              icon="🔢" label="ยอดบนชั้นไม่ตรง — ควรนับก่อน" value={countFirst + ' รายการ'}
              tone="var(--red)" onClick={() => goCountList('first')}
            />
          )}
          {waiting.length > 0 && (
            <ChecklistRow
              icon="⏳" label={'ยังไม่ผ่านตรวจรับ' + (waitingLate ? ' — เกิน ' + LATE_DAYS + ' วัน ' + nf(waitingLate) + ' ตัว' : '')} value={waiting.length + ' ตัว'}
              tone="var(--amber)" onClick={() => { setRecvTab('wait'); go('receive'); }}
            />
          )}
          {loans.length > 0 && (
            <ChecklistRow
              icon="🏢" label={'ยืมจาก รพ.อื่น ยังไม่ได้คืน — ' + (loanDue ? dueText(loanDue) : 'นานสุด ' + nf(waitedDays(loans[0]!.since)) + ' วัน')} value={loans.length + ' ตัว'}
              tone="var(--amber)" onClick={() => { setRecvTab('wait'); go('receive'); }}
            />
          )}
        </div>
      </details>

      <div className="grid-2 tablet-4 stagger home-tiles" style={{ marginBottom: 16 }}>
        <StatTile icon="🔻" label="ต่ำกว่าจุดต้องเติม (Min)" value={low.length} tone={low.length ? 'var(--red)' : 'var(--green)'} note={low.length ? 'เติมได้เลย ' + nf(refill.ready.length) + ' ตัว' : 'ครบแล้ว'} onClick={low.length ? () => go('transfer') : undefined} />
        <StatTile icon="⏳" label={`ใกล้หมดอายุ < ${W} วัน`} value={expLots.length} tone={expLots.length || unknownExp.slow ? 'var(--amber)' : 'var(--green)'} note={unknownExp.slow ? `ยาใช้ช้าไม่รู้วัน ${nf(unknownExp.slow)} lot` : `รวมที่หมดแล้ว ${expiredCount}`} onClick={expLots.length || unknownExp.slow ? () => expRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : undefined} />
        <StatTile icon="📋" label="ธุรกรรมวันนี้" value={txToday} note="มีประวัติทุกรายการ" />
        <StatTile icon="📦" label="ต่ำกว่า par substock" value={lowSub.length} tone={lowSub.length ? 'var(--red)' : 'var(--green)'} note="ควรเบิกจากคลังใหญ่" onClick={lowSub.length ? () => goOrder() : undefined} />
      </div>
      </div>

      <div className="home-lists">
      <div>
      <SectionHeader title="ต้องเติมหน้างาน" actionLabel="ดูทั้งหมด" onAction={() => { setFilter(refill.ready.length ? 'ready' : 'low'); go('transfer'); }} accent="var(--red)" />
      <div className="stagger" style={{ ...surface, overflow: 'hidden', marginBottom: 22 }}>
        {refillRows.slice(0, 3).map((m) => (
          <div key={m.id} className="row-interactive" {...rowToCard(m.id)} style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-soft)', cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              {/* Bug fix (real-device report, mobile overlap): no flexWrap here — a long drug
                  name could overflow sideways past the column edge (flex items default to
                  min-width:auto, so they won't shrink below their own content's natural width)
                  and land UNDER the action button painted next to it. flexWrap lets it drop to a
                  second line instead. */}
              <MedNameBar name={m.name} code={m.code} onOpen={() => goSubstockCardFor(m.id)} openTitle="ดูบัตรสต็อกยานี้">
                {m.had && <HadTag />}
                {m.fridge && <span title="ยาตู้เย็น — ต้องแช่เย็น" style={{ color: 'var(--fridge)', fontSize: 14 }}>{iconText('🧊')}</span>}
              </MedNameBar>
            </div>
            {hasSubToMove(m, sub(m.id)) ? (
              <button
                onClick={stopRowNav(() => { bump(m.id, 1); go('transfer'); })}
                className="btn-outline press-spring"
                style={{ padding: '9px 13px', borderRadius: 10, fontSize: 13, fontWeight: 700, flex: 'none', minHeight: 40, border: '1px solid var(--green)' }}
              >
                {/* Bug fix (value-mismatch): this used to show the raw, unrounded deficit
                    (parFloor - floor, capped by substock) — but tapping this button calls
                    bump(m.id, 1), which for an empty cart sets the quantity to
                    suggestTransferQty() instead, rounding the deficit UP to this med's pack/
                    magnitude step (packStep() in selectors.ts — e.g. any med with a boxed
                    packSize, or any med with parFloor ≥ 100 rounding to a step of 10). A med
                    with e.g. parFloor 120, floor 85 showed "+ 35" here, but tapping it landed
                    40 in the cart on TransferScreen/TConfirmScreen — a real, visible mismatch
                    between what was tapped and what actually gets committed. Now shows the
                    same suggestTransferQty() value bump() itself uses, so the number on this
                    button always matches what lands in the cart. */}
                {state.cart[m.id] ? 'ในรายการ' : '+ ' + nf(suggestTransferQty(state, m))}
              </button>
            ) : (
              <button
                onClick={stopRowNav(() => goReceiveFor(m.id))}
                className="btn-outline press-spring"
                title="ยานี้ไม่มี substock — รับเข้าแล้วขึ้นหน้างานทันที"
                style={{ padding: '9px 13px', borderRadius: 10, fontSize: 13, fontWeight: 700, flex: 'none', minHeight: 40, border: '1px solid var(--amber)', color: 'var(--amber-ink)' }}
              >
                รับเข้า
              </button>
            )}
            </div>
            {/* The two-tile picture (หน้างาน | substock) at full row width — same card as the confirm sheet, so a low item reads the same everywhere. */}
            <div style={{ marginTop: 8 }}><StockSnapshot compact med={m} mode="view" qty={0} /></div>
            {/* Bug fix (real-device report, mobile overlap): UsageRateBadge used to sit in the
                  title line above via marginLeft:auto — a non-wrapping flex row that a long drug
                  name already fills on a real phone, so the badge had nowhere to go but overflow
                  sideways onto the action button next to it. Moved into this wrapping row instead. */}
              <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <UsageRateBadge m={m} />
                <DeficitBadge amount={Math.max(0, shelfMaxOf(m) - m.floor)} unit={m.unit} urgent={isUrgentLow(m)} packSize={m.packSize} />
              </div>
          </div>
        ))}
        {refillRows.length === 0 && <div style={{ padding: 18, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>{low.length === 0 ? 'ไม่มีรายการต่ำกว่า par หน้างาน' : 'ยังไม่มีตัวที่เติมได้ตอนนี้ — ที่ต่ำกว่า Min ควรนับชั้นก่อน หรือ substock หมด'}</div>}
      </div>

      </div>
      <div>
      <SectionHeader title="ควรเบิกจากคลังยาใหญ่" actionLabel="ไปหน้ารับเข้า" onAction={() => goOrder()} accent="var(--amber)" />
      <div className="stagger" style={{ ...surface, overflow: 'hidden', marginBottom: 22 }}>
        {lowSub.slice(0, 3).map((m) => (
          <div key={m.id} className="row-interactive" {...rowToCard(m.id)} style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-soft)', cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <MedNameBar name={m.name} code={m.code} onOpen={() => goSubstockCardFor(m.id)} openTitle="ดูบัตรสต็อกยานี้">
                {m.had && <HadTag />}
                {m.fridge && <span title="ยาตู้เย็น — ต้องแช่เย็น" style={{ color: 'var(--fridge)', fontSize: 14 }}>{iconText('🧊')}</span>}
              </MedNameBar>
            </div>
            <button onClick={stopRowNav(() => goReceiveFor(m.id))} className="btn-outline press-spring" style={{ padding: '9px 13px', borderRadius: 10, fontSize: 13, fontWeight: 700, flex: 'none', minHeight: 40, border: '1px solid var(--green)' }}>รับเข้า</button>
            </div>
            <div style={{ marginTop: 8 }}><StockSnapshot compact med={m} mode="view" qty={0} /></div>
            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <UsageRateBadge m={m} />
                <DeficitBadge amount={Math.max(0, m.parSub - sub(m.id))} unit={m.unit} urgent={sub(m.id) === 0} packSize={m.packSize} />
              </div>
          </div>
        ))}
        {lowSub.length === 0 && <div style={{ padding: 18, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>substock ยังสูงกว่า par ทุกรายการ</div>}
      </div>

      {(myProfile?.role === 'admin' || myProfile?.role === 'pharm') && zeroSub.length > 0 && <LineSendButtons count={zeroSub.length} toast={toast} />}

      </div>
      </div>

      <div ref={expRef} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: '0 2px 9px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span aria-hidden="true" style={{ width: 4, height: 14, borderRadius: 2, background: 'var(--amber)', flex: 'none' }} />
          <span style={{ fontSize: 14.5, fontWeight: 700 }}>ใกล้หมดอายุ</span>
        </div>
        {expLots.length > 0 && (
          <div style={{ display: 'flex', gap: 10, fontSize: 11 }}>
            {expiredCount > 0 && <span style={{ color: 'var(--red)', fontWeight: 700 }}>● หมดแล้ว {nf(expiredCount)}</span>}
            {expLots.length - expiredCount > 0 && <span style={{ color: 'var(--amber-ink)', fontWeight: 700 }}>● ใกล้ครบ {nf(expLots.length - expiredCount)}</span>}
          </div>
        )}
      </div>
      <div className="stagger" style={{ ...surface, overflow: 'hidden' }}>
        {expLots.slice(0, 5).map((l) => {
          const m = meds.find((x) => x.id === l.medId);
          if (!m) return null;
          const d = daysUntil(l.exp ?? Infinity);
          return (
            <div key={l.id} className="row-interactive" {...rowToCard(m.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid var(--border-soft)', cursor: 'pointer' }}>
              <div style={{ width: 52, flex: 'none', textAlign: 'center', background: d < 30 ? 'var(--red-bg)' : 'var(--amber-bg)', color: d < 30 ? 'var(--red)' : 'var(--amber-ink)', borderRadius: 11, padding: '6px 2px' }}>
                <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1 }}>{d <= 0 ? Math.abs(d) : d}</div>
                <div style={{ fontSize: 11, lineHeight: 1.3 }}>{d <= 0 ? 'วันที่เกิน' : 'วัน'}</div>
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 'var(--fs-med-name)', fontWeight: 700, lineHeight: 1.3, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  <MedDot code={m.code} />
                  <RowName title="ดูบัตรสต็อกยานี้" onOpen={() => goSubstockCardFor(m.id)}><MedText m={m} /></RowName>
                </div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>{l.shelf ? 'บนชั้น · ' : ''}lot {lotLabel(l.lotNo)} · exp {expLabel(l.exp)} · เหลือ {nf(l.qty)} {m.unit}</div>
              </div>
              {(d <= 0 || !l.shelf) && <button
                onClick={stopRowNav(() => { if (d <= 0) { pickAdjType('expired'); go('adjust'); } else { bump(m.id, 1); go('transfer'); } })}
                className="press-spring"
                style={{ border: '1px solid var(--border)', background: 'var(--bg-subtle)', color: 'var(--ink)', padding: '8px 11px', borderRadius: 10, fontSize: 12.5, fontWeight: 600, flex: 'none', minHeight: 44 }}
              >
                {d <= 0 ? 'ตัดออก' : 'ใช้ก่อน'}
              </button>}
            </div>
          );
        })}
        {expLots.length === 0 && <div style={{ padding: 18, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>{unknownExp.lots ? 'ไม่มี lot ใกล้หมดอายุ ในจำนวน ' + nf(unknownExp.total - unknownExp.lots) + ' lot ที่รู้วัน' : 'ไม่มี lot ที่ใกล้หมดอายุ'}</div>}
      </div>
      {unknownExp.slow > 0 && (
        <div className="pairb" data-testid="home-unknown-exp">
          <Glyph e="📅" size={22} />
          <div><b>ยาใช้ช้า {nf(unknownExp.slow)} lot ไม่รู้วันหมดอายุ</b><small>อยู่ได้เกิน ~4 เดือนหรือไม่มีการจ่าย จึงเสี่ยงหมดอายุก่อนใช้หมด ใส่ตอนนับ substock ไปพร้อมกันได้</small></div>
          <button type="button" onClick={() => { pickAdjType('expired'); go('adjust'); }}>ใส่วันหมดอายุ</button>
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: 'var(--amber-bg)', border: '1px solid var(--amber-border)', borderRadius: 16, padding: '12px 14px', marginTop: 18 }}>
        <span aria-hidden="true" style={{ flex: 'none', color: 'var(--amber-ink)', display: 'flex' }}><Glyph e="💡" size={20} /></span>
        <span style={{ fontSize: 12, color: 'var(--amber-ink)', lineHeight: 1.55 }}>
          แอปนี้ไม่บันทึกการจ่ายยา — การจ่ายจริงบันทึกใน HOSxP อยู่แล้ว ใช้แท็บ "นำเข้า HOSxP" เป็นประจำเพื่อตัดยอดหน้างานให้ตรง (เร็วกว่านับของจริง) ส่วน "นับสต็อกหน้างาน" เป็นฟังก์ชันเสริมไว้ใช้เมื่อสงสัยยอดคลาดเคลื่อน
        </span>
      </div>
    </div>
  );
}

// Clickable whenever there's actually something to jump to (onClick passed) — the exact
// number a person wants to act on shouldn't be a dead end; tapping it should go straight to
// the list behind it instead of making them scroll to find the same information again.
function StatTile({ icon, label, value, tone, note, onClick }: { icon?: string | undefined; label: string; value: number; tone?: string | undefined; note: string; onClick?: (() => void) | undefined }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      className={'stat-tile' + (onClick ? ' press-spring' : '')}
      onClick={onClick}
      style={{
        position: 'relative', overflow: 'hidden',
        border: 0, borderRadius: 18, padding: '14px 14px 13px', textAlign: 'left', width: '100%', cursor: onClick ? 'pointer' : 'default',
        background: toneGradient(tone), boxShadow: 'var(--shadow-md)',
      }}
    >
      <div className="tile-sheen" />
      <div className="tile-shimmer" />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 11 }}>
        {icon && (
          // White-on-tint icon badge (not toneTint's own pale severity tint, which would
          // disappear against a same-hue gradient behind it) — same "icon in a soft circle"
          // language the reference dashboard uses for its own colored stat cards.
          <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 10, background: 'rgba(255,255,255,.22)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <Glyph e={icon} size={19} />
          </span>
        )}
        {onClick && <span style={{ color: 'rgba(255,255,255,.95)', fontSize: 13 }}>→</span>}
      </div>
      <div style={{ fontSize: 25, fontWeight: 800, lineHeight: 1, color: '#fff', letterSpacing: '-.01em' }}>{value.toLocaleString('en-US')}</div>
      <div className="clip1" style={{ fontSize: 11, marginTop: 'calc(6px - .34em)', lineHeight: 1.4, color: 'rgba(255,255,255,.95)' }}>{label}</div>
      <div style={{ fontSize: 11, marginTop: 1, lineHeight: 1.4, color: 'rgba(255,255,255,.95)' }}>{note}</div>
    </Tag>
  );
}

function SectionHeader({ title, actionLabel, onAction, accent }: { title: string; actionLabel: string; onAction: () => void; accent?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '0 2px 9px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span aria-hidden="true" style={{ width: 4, height: 14, borderRadius: 2, background: accent || 'var(--green)', flex: 'none' }} />
        <span style={{ fontSize: 14.5, fontWeight: 700 }}>{title}</span>
      </div>
      <button onClick={onAction} className="press-spring" style={{ display: 'flex', alignItems: 'center', gap: 3, border: 0, background: 'transparent', color: 'var(--green)', fontSize: 12.5, fontWeight: 700, padding: '12px 6px', margin: '-12px -6px', minHeight: 44 }}>
        {actionLabel} <span aria-hidden="true" style={{ fontSize: 11 }}>→</span>
      </button>
    </div>
  );
}

// Whole-formulary "how healthy is the shelf right now" at a glance — the same red/amber/green
// severity toneFor() already computes per med, rolled into one ring instead of making someone
// mentally combine four separate stat-tile numbers to get the same picture.
// True 3-segment donut (critical/warn/healthy, drawn in that order so the more urgent slices
// anchor at the top) instead of a single-color arc against a flat track — showing the actual
// proportional split at a glance is the whole point of "เห็นภาพชัดเจน", not just one number.
// A small surface gap between segments (dataviz convention for adjacent stacked marks) keeps
// each slice visually distinct instead of reading as one blended ring.
function HealthRing({ healthy, warn, critical, size = 76, stroke = 10 }: { healthy: number; warn: number; critical: number; size?: number; stroke?: number }) {
  // draws in from empty on first paint (CSS transition on the dash) — reduced-motion users get it at once (styles.css)
  const [drawn, setDrawn] = useState(false);
  useEffect(() => { const id = window.requestAnimationFrame(() => setDrawn(true)); return () => window.cancelAnimationFrame(id); }, []);
  const total = healthy + warn + critical;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const gapPx = 3;
  const segs = [
    { value: critical, color: 'var(--red)' },
    { value: warn, color: 'var(--amber)' },
    { value: healthy, color: 'var(--green)' },
  ].filter((s) => s.value > 0);
  let acc = 0;
  const healthyPct = total ? Math.round((healthy / total) * 100) : 100;
  const centerTone = healthyPct >= 80 ? 'var(--green)' : healthyPct >= 50 ? 'var(--amber)' : 'var(--red)';
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border-soft)" strokeWidth={stroke} />
        {total === 0 ? null : segs.map((s, i) => {
          const frac = s.value / total;
          const len = drawn ? Math.max(0, frac * c - (segs.length > 1 ? gapPx : 0)) : 0;
          const dashoffset = -acc;
          acc += frac * c;
          return (
            <circle
              key={i}
              cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={stroke} strokeLinecap="round"
              strokeDasharray={`${len} ${c - len}`} strokeDashoffset={dashoffset}
              className="health-seg"
              style={{ transition: 'stroke-dasharray var(--dur-slow) var(--ease-out), stroke-dashoffset var(--dur-slow) var(--ease-out)', transitionDelay: drawn ? i * 90 + 'ms' : undefined }}
            />
          );
        })}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
        <div style={{ fontSize: Math.round(size * 0.2), fontWeight: 800, lineHeight: 1, color: centerTone }}><CountUp value={healthyPct} />%</div>
        <div className="muted" style={{ fontSize: Math.max(11, Math.round(size * 0.1)), marginTop: 1 }}>ปกติ</div>
      </div>
    </div>
  );
}

/** A number that counts up from 0 on first paint (≈ .6 s), then follows changes. Reduced motion → shown at once. */
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setShown(value); return; }
    const start = performance.now(); const from = 0; let raf = 0;
    const tick = (t: number) => { const k = Math.min(1, (t - start) / 600); setShown(Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown}</>;
}

function HealthLegendRow({ color, label, count, onClick }: { color: string; label: string; count: number; onClick?: (() => void) | undefined }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={onClick ? 'press-spring' : ''}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', border: 0, background: 'transparent', padding: 0,
        minHeight: onClick ? 32 : undefined, // tap target ≥ 24px (WCAG 2.2 · 2.5.8) — was 20px tall
        textAlign: 'left', cursor: onClick ? 'pointer' : 'default',
      }}
    >
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: color, flex: 'none' }} />
      <span className="clip1" style={{ fontSize: 12.5, flex: 1, minWidth: 0 }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 800, color, flex: 'none' }}>{nf(count)}</span>
      {onClick && <span aria-hidden="true" style={{ color: 'var(--muted)', fontSize: 11, flex: 'none' }}>→</span>}
    </Tag>
  );
}

/** One row of the "สรุปงานวันนี้" checklist card — an icon, a label, and a tone-colored value
 * (a count, or a plain "ทำแล้ว ✓"/"ยังไม่ได้ทำ" status), tappable straight to the screen that
 * handles it. Deliberately plainer than StatTile (no big number, no separate note line) — this
 * card is meant to be scanned as a short list, not a grid of tiles competing for attention. */
function ChecklistRow({ icon, label, value, tone, onClick }: { icon: string; label: string; value: string; tone: string; onClick: () => void }) {
  // a row that needs doing (red / amber value) gets a soft tint so it stands out from the "ไม่มี" / "ทำแล้ว ✓" ones
  const todo = tone === 'var(--red)' ? 'red' : tone === 'var(--amber)' || tone === 'var(--amber-ink)' ? 'amber' : null;
  return (
    <button
      onClick={onClick}
      className={'press-spring checklist-row' + (todo ? ' checklist-row--' + todo : '')}
      data-todo={todo ?? undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', border: 0, background: 'transparent', padding: '7px 6px', textAlign: 'left', cursor: 'pointer', borderRadius: 9 }}
    >
      <span className="ico-tile ico-tile--sm" data-tone={todo ?? 'done'} aria-hidden="true"><Glyph e={icon} size={18} /></span>
      <span style={{ fontSize: 12.5, flex: 1, minWidth: 0 }}>{label}</span>
      <span style={{ fontSize: 12, fontWeight: 700, color: tone, flex: 'none' }}>{value}</span>
      <span aria-hidden="true" style={{ color: 'var(--muted)', fontSize: 11, flex: 'none' }}>→</span>
    </button>
  );
}

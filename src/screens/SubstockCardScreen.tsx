import { useState, useEffect, useMemo, useRef, Fragment, type ReactNode, type CSSProperties } from 'react';
import { useApp } from '../store/AppContext';
import type { Med, MedId } from '../types';
import { subQty, wardOf, subTone, usesSubstock, toneFor, boxBreakdownLabel } from '../store/selectors';
import { nf, thDate, thShortDate, fiscalYear } from '../utils/format';
import { totalsOf, auditCard, cardCellOf } from '../utils/cardAudit';
import { printSubstockCardSheet } from '../utils/print';
import { downloadCsv } from '../utils/csv';
import { MedDot } from '../components/MedDot';
import { Qty, UsageRateBadge, PAR_LABEL_COLOR } from '../components/Qty';
import { WardBadge } from '../components/WardBadge';
import { SkeletonList } from '../components/Skeleton';
import { EmptyState } from '../components/EmptyState';
import { SearchInput } from '../components/SearchInput';

interface LedgerRow { ts: number; type: string; qty: number; note: string; by: string; balance: number }

// Traceability fix: "จ่าย" alone doesn't say WHY stock left substock — เติมหน้างาน (normal
// dispensing to the floor) and ตัดหมดอายุ (writing off an expired lot) both showed as an
// identical red number with nothing to tell them apart, which is exactly the kind of thing a
// real stock-card review needs to distinguish at a glance. One small icon+label per row fixes
// it without touching the color-coded รับ/จ่าย columns already in place.
//
// Real-world request: "อยากให้ข้อมูลแต่ละประเภทแถบสีคนละสีเพื่อแยกให้ชัดเจน" — the icon above was
// already a per-type signal, but small enough (and similar enough at a glance — 🔢 vs ⚖️, ↘️ vs
// ↗️) that a quick scan down a long history still took real reading, not just looking. `color`
// adds a second, bigger channel (the icon's chip background, and the row's left accent bar — see
// the table body below) that reads at a glance even before the icon/label registers. See
// styles.css's own comment on --tx-receive/--tx-reconcile/--tx-return/--tx-loss for why those
// three are genuinely new tokens rather than reusing --ipd/--fridge/--had (different, unrelated
// flags already live on this exact screen) — transfer_to_floor/count/adjust/ward_move reuse
// var(--green)/var(--amber)/var(--muted) instead, deliberately, for the same reason stated there.
const TYPE_META: Record<string, { icon: string; label: string; color: string; bg: string }> = {
  receive_from_central: { icon: '📥', label: 'รับจากคลังใหญ่', color: 'var(--tx-receive)', bg: 'var(--tx-receive-bg)' },
  transfer_to_floor: { icon: '🚚', label: 'เติมหน้างาน', color: 'var(--green)', bg: 'var(--green-tint)' },
  expired: { icon: '🗑️', label: 'ตัดหมดอายุ', color: 'var(--tx-loss)', bg: 'var(--tx-loss-bg)' },
  // Generic fallback label for 'count' — labelFor() below always overrides this with a
  // substock-vs-หน้างาน-specific wording instead, since which one applies depends on which
  // ledger side is open (not knowable from the type string alone). Kept here only as the
  // icon/color source and a safety-net label for any caller that doesn't go through labelFor().
  count: { icon: '🔢', label: 'นับสต็อก (ปรับยอด)', color: 'var(--amber)', bg: 'var(--amber-bg)' },
  // The rest only ever show up on a FLOOR ledger (noSubstock med — see fetchFloorLedger) —
  // adjust/return/damaged/reconcile_hosxp/ward_move all only ever touch floor, never substock.
  reconcile_hosxp: { icon: '🧾', label: 'ตัดยอด HOSxP', color: 'var(--tx-reconcile)', bg: 'var(--tx-reconcile-bg)' },
  adjust: { icon: '⚖️', label: 'ปรับยอด', color: 'var(--amber)', bg: 'var(--amber-bg)' },
  return: { icon: '↩️', label: 'คืนยา', color: 'var(--tx-return)', bg: 'var(--tx-return-bg)' },
  damaged: { icon: '💥', label: 'ยาเสีย/ชำรุด', color: 'var(--tx-loss)', bg: 'var(--tx-loss-bg)' },
  ward_move_in: { icon: '↘️', label: 'ย้ายมาจากชั้นอื่น', color: 'var(--muted)', bg: 'var(--border-soft)' },
  ward_move_out: { icon: '↗️', label: 'ย้ายไปชั้นอื่น', color: 'var(--muted)', bg: 'var(--border-soft)' },
};

// Real-world request: "นับสต็อคหน้างานใหม่แล้วคลาดเคลื่อนจากเดิม นับสต็อคsubstockใหม่แล้ว
// คลาดเคลื่อนจากเดิม" — a floor recount and a substock recount both logged as the same flat
// "นับสต็อก (ปรับยอด)" label (TYPE_META.count above), giving no hint which stage was actually
// recounted when read out of context (a printed sheet or CSV row, away from this screen's own
// substock/หน้างาน toggle). Both are always logged type:'count' (commitCount vs commitSubCount
// in AppContext.tsx) and only ever SHOWN on the ledger side that matches which one they are
// (the loc:'substock'/loc:'floor' guard in fetchSubstockLedger/fetchFloorLedger already keeps
// them from bleeding into each other's ledger) — so `hasSub`, already known at every call site
// below, is enough on its own to pick the right wording, with no new data needed.
function labelFor(type: string, hasSub: boolean, note?: string): string {
  // A cancel (ยกเลิกการนับ / เติมหน้างาน / รับเข้า) is logged as a 'count' row whose note starts "#<id> · ย้อนยอด…/ยกเลิก…" —
  // it is a reversal, not a recount, so the card must not call it "นับสต็อกใหม่".
  if (type === 'count' && note && /^#[A-Za-z0-9]+ · (ย้อนยอด|ยกเลิก)/.test(note)) return 'ยกเลิกรายการ (ย้อนยอด)';
  if (type === 'count') return hasSub ? 'นับสต็อก substock ใหม่ (ปรับยอด)' : 'นับสต็อกหน้างานใหม่ (ปรับยอด)';
  return TYPE_META[type]?.label || type;
}

// Must match fetchSubstockLedger's/fetchFloorLedger's own *_LEDGER_TYPES (AppContext.tsx)
// exactly — used below only to detect when a NEW relevant row has arrived via the live txs
// listener, not to filter what's shown (the fetch functions already do the real filtering
// server-round-trip).
const SUBSTOCK_LEDGER_TYPES = new Set(['receive_from_central', 'transfer_to_floor', 'expired', 'count']);
const FLOOR_LEDGER_TYPES = new Set(['receive_from_central', 'transfer_to_floor', 'reconcile_hosxp', 'adjust', 'return', 'damaged', 'ward_move_in', 'ward_move_out', 'count']);

/** The digital replacement for the paper "บัตรคุมสต็อกยา" (yellow stock card) — same
 * วันที่/รับ/จ่าย/คงเหลือ layout staff already read off the physical card, generated from real
 * substock transaction history instead of copied there by hand. Pick a med, see it on screen
 * live, or print an A4 sheet in the same shape as the card for anyone who still wants a
 * physical printout on file. */
export default function SubstockCardScreen() {
  // Ledger look: the familiar yellow paper card ("บัตรกระดาษ", default) or the plain list. Per-device convenience only (never needed to render).
  const [cardView, setCardViewState] = useState<'paper' | 'list'>(() => { try { return localStorage.getItem('opd-card-view') === 'list' ? 'list' : 'paper'; } catch { return 'paper'; } });
  const setCardView = (v: 'paper' | 'list') => { setCardViewState(v); try { localStorage.setItem('opd-card-view', v); } catch { /* private mode etc. — just not remembered */ } };
  const { state, fetchSubstockLedger, fetchFloorLedger, toast, setSubstockFocusId, go, setAdminTab, setAuditFilter, userName, goCountFor, goReceiveFor, setSearch: setAppSearch, pickAdjType, pickAdjMed } = useApp();
  const [search, setSearch] = useState('');
  const [medId, setMedId] = useState<MedId | null>(null);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  // Bug fix (Firestore quota incident — see AppContext.tsx's LEDGER_RECENT_DAYS comment for the
  // full story): opening a card now fetches only the last ~13 months by default ('recent') —
  // 'full' is an explicit, user-requested load of the med's entire history, triggered by the
  // "โหลดประวัติทั้งหมด" button below. Reset to 'recent' on every openCard/switchSide; "all
  // years" below means "every year in whatever's currently loaded," not "every year this med
  // has ever had activity," unless ledgerMode is 'full'.
  const [ledgerMode, setLedgerMode] = useState<'recent' | 'full'>('recent');
  // Mirrors ledgerMode for the live-refetch effect below (a plain ref, not state, so that effect
  // doesn't need ledgerMode in its own dependency array — it only ever needs the CURRENT mode at
  // the moment a new relevant tx arrives, same pattern as loadReqId/seenTxTs below).
  const ledgerModeRef = useRef<'recent' | 'full'>('recent');
  // ปีงบประมาณที่กำลังดู — 'all' ดูทุกปีที่มีข้อมูลใน ledgerMode ปัจจุบัน (บัตรกระดาษเดิมต้อง
  // เปลี่ยนแผ่นทุกปีงบประมาณ, แต่ที่นี่สลับดูย้อนหลังได้ทันทีโดยไม่ต้องโหลดใหม่ ภายในขอบเขตที่
  // โหลดมาแล้ว — คำนวณคงเหลือสะสมจากประวัติที่โหลดมาเสมอ ไม่ว่าจะกรองปีไหนอยู่ ยอดคงเหลือในแต่ละ
  // แถวจึงถูกต้องเสมอ)
  const [year, setYear] = useState<number | 'all'>('all');
  // Real-world request: "ยาหน้างาน ไม่มีประวัติว่าแต่ละวันถูกตัดยอดไปเท่าไร คงเหลือเท่าไร" — a
  // med WITH a substock stage used to only ever show its substock ledger here; fetchFloorLedger
  // already existed and already worked for ANY med (it was only ever called for a noSubstock
  // one) — the gap was purely that this screen never offered a way to switch to it for a
  // substock-backed med. 'sub' is the default for one (matches the old always-substock
  // behavior); a noSubstock med is forced to 'floor' in openCard below and has no toggle to
  // show (there's only one side for it).
  const [viewSide, setViewSide] = useState<'sub' | 'floor'>('sub');
  // Real-world request: "ยังไม่มีรายละเอียดบอกว่าที่บอกเพิ่มหรือลบคือเกิดจากอะไร...ให้มีรายละเอียด
  // ที่ชัดเจนตรวจสอบย้อนหลังได้" — every row already carried this exact detail in its `note`
  // (FEFO lot used, box breakdown, นับได้มากกว่า/น้อยกว่าระบบ เท่าไร, the typed adjust/return
  // reason, ...), but the only place it ever showed was the row's `title` attribute — a
  // mouse-hover tooltip a touchscreen never triggers. This first shipped as tap-to-expand
  // (a hidden detail row revealed on tap), matching the printed sheet's note column — except the
  // printed sheet (printSubstockCardSheet, print.ts) always shows its note, never hidden behind a
  // tap, so the two disagreed on how "clear" actually looks. A follow-up real-world request asked
  // for exactly that: always-visible, not tap-to-reveal, same as the print sheet already does —
  // see the note line rendered directly under each row's type label below (no more expand state
  // needed; a note-less row simply has no second line to show).

  const med = medId ? state.meds.find((m) => m.id === medId) : null;
  // Real-world request: a noSubstock med (liquids/inhalers/sprays/injectables) has no substock
  // stage, but floor plays substock's role for it (receive from central lands directly on
  // floor, the daily HOSxP usage-cut deducts from floor too — see fetchFloorLedger in
  // AppContext.tsx), so it gets the same card, just built from floor history instead of
  // substock history. No longer excluded from the picker.
  const options = !medId && search.trim()
    ? state.meds.filter((m) => { const s = search.trim().toLowerCase(); return m.active && (m.name.toLowerCase().indexOf(s) >= 0 || m.code.toLowerCase().indexOf(s) >= 0); }).slice(0, 10)
    : [];

  // Bug fix (stale-response race): openCard's fetch is async — opening med A (slow network/
  // large history) then immediately searching and opening med B (small/fast history) before
  // A's fetch finishes used to let A's slower response land AFTER B's and silently overwrite
  // B's already-correct rows with A's ledger, while the header/search box/liveBalance still
  // showed med B — a wrong-drug ledger table. One monotonic counter shared with the live
  // re-fetch effect below: whichever fetch was issued LAST always wins, however they resolve.
  const loadReqId = useRef(0);
  // Bug fix (false mismatch): -1 means "no fetch has completed for the currently open med yet"
  // — distinct from 0, which is latestRelevantTxTs's own legitimate value for "this med truly
  // has no relevant transaction at all". The old code used 0 for both meanings, so a med opened
  // with no relevant history yet (0) looked identical to "not initialized" (also 0) — when its
  // first-ever relevant transaction then landed while the card was open, the live-refetch effect
  // below mistook that brand-new transaction for the one openCard's initial fetch already
  // covered, set the baseline, and returned WITHOUT refetching — liveBalance updated immediately
  // (it's reactive) but the ledger rows stayed empty/stale, firing a false mismatch banner that
  // only ever self-corrected once a SECOND new transaction arrived. See openCard and the effect
  // below for where each end of this fix lives.
  const seenTxTs = useRef(-1);
  // Shared by openCard (first open) and switchSide (flipping substock ⇄ หน้างาน on an
  // already-open card) — identical fetch/stale-response-guard/fiscal-year-default logic either
  // way, just parameterized on which side to pull.
  const loadLedger = async (id: MedId, side: 'sub' | 'floor', mode: 'recent' | 'full' = 'recent') => {
    const reqId = ++loadReqId.current;
    setLoading(true);
    setRows(null);
    setYear('all');
    setLedgerMode(mode);
    ledgerModeRef.current = mode;
    try {
      const ledger = await (side === 'sub' ? fetchSubstockLedger(id, mode) : fetchFloorLedger(id, mode));
      if (loadReqId.current !== reqId) return; // a newer openCard()/switchSide()/live-refetch has since superseded this
      setRows(ledger);
      // Bug fix (false mismatch): baseline the "already covered by this fetch" marker off the
      // ledger's OWN last row ts (0 when it has none), not off latestRelevantTxTs computed from
      // state.txs — see the live-refetch effect below for why relying on that alone dropped the
      // very first new transaction after opening a med with no relevant history yet.
      seenTxTs.current = ledger.length ? ledger[ledger.length - 1].ts : 0;
      // Default to whichever fiscal year is most relevant to look at right now: this year's
      // (ปีงบประมาณปัจจุบัน) if it already has activity, otherwise the most recent year that
      // does — never lands on an empty screen for a drug whose last movement was last year.
      const curFy = fiscalYear();
      const fys = new Set(ledger.map((r) => fiscalYear(r.ts)));
      if (fys.has(curFy)) setYear(curFy);
      else if (fys.size) setYear(Math.max(...fys));
    } catch (e) {
      if (loadReqId.current !== reqId) return;
      console.error(e);
      toast('ดึงประวัติบัตรสต็อกไม่สำเร็จ — ต้องใช้อินเทอร์เน็ต ลองใหม่อีกครั้ง');
    } finally {
      if (loadReqId.current === reqId) setLoading(false);
    }
  };
  const openCard = async (id: MedId) => {
    const m = state.meds.find((x) => x.id === id);
    if (!m) return;
    const side = usesSubstock(m) ? 'sub' : 'floor';
    setMedId(id);
    setSearch(m.name);
    setViewSide(side);
    await loadLedger(id, side);
  };
  // Lets a substock-backed med's card flip over to show its หน้างาน history too — see
  // viewSide's own doc comment. A noSubstock med has only one side (openCard forces 'floor'
  // and the toggle button never renders for it — see canToggle below), so this never fires
  // for one in practice.
  // Explicit "โหลดประวัติทั้งหมด" action — the only thing that switches ledgerMode to 'full'.
  // Re-fetches the currently-open med/side from the very first row instead of the default
  // ~13-month window — see AppContext.tsx's LEDGER_RECENT_DAYS comment for why this costs real
  // reads and is opt-in rather than automatic, and why only this mode's mismatch check means
  // anything (below).
  const loadFullHistory = () => {
    if (!medId) return;
    loadLedger(medId, viewSide, 'full');
  };
  const switchSide = (side: 'sub' | 'floor') => {
    if (!medId || side === viewSide) return;
    setViewSide(side);
    loadLedger(medId, side);
  };

  // All fiscal years that have at least one row, newest first — populates the year dropdown.
  const years = useMemo(() => {
    if (!rows) return [];
    return Array.from(new Set(rows.map((r) => fiscalYear(r.ts)))).sort((a, b) => b - a);
  }, [rows]);

  // Rows to actually render/print/export — the running balance on each row was already
  // computed in fetchSubstockLedger (over the full history in 'full' mode, or anchored backward
  // from the live value within the loaded window in 'recent' mode — either way correct for every
  // row actually present), so filtering down to one fiscal year here for display never has to
  // touch that math again.
  const viewRows = useMemo(() => {
    if (!rows) return null;
    return year === 'all' ? rows : rows.filter((r) => fiscalYear(r.ts) === year);
  }, [rows, year]);

  // totals use the shared classifier so a CANCELLED receipt/refill nets against what it cancelled instead of being filed as a count adjustment
  const yearTotals = useMemo(() => {
    if (!viewRows) return null;
    return totalsOf(viewRows, med ? usesSubstock(med) && viewSide === 'sub' : true);
  }, [viewRows, med, viewSide]);

  useEffect(() => {
    if (!state.substockFocusId) return;
    const id = state.substockFocusId;
    setSubstockFocusId(null);
    openCard(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.substockFocusId]);

  // Bug fix (real-time): the ledger rows were only ever fetched once, on openCard — a receive
  // into substock or a transfer out to the floor happening on ANY device while this card sits
  // open (e.g. left up on a tablet at the shelf) never appeared until the med was re-searched.
  // Worse, the top-line liveBalance above IS reactive (subQty reads the live lots listener), so
  // it would race ahead of the stale ledger and the "mismatch" banner below would fire on a
  // perfectly normal new transaction, not a real discrepancy. state.txs is itself a live-synced
  // listener (capped to the 300 most recent, but a just-happened transaction is always in that
  // window), so watch it for a newer row belonging to this med and silently re-pull the ledger
  // when one shows up — no loading spinner, no resetting search/year, just the rows updating
  // under the reader the way the balance already did.
  // Whether a substock-backed med CAN flip to a floor view — the toggle button only renders
  // for one of these (a noSubstock med has only one side to show at all).
  const canToggle = med ? usesSubstock(med) : false;
  // Which side is actually being DISPLAYED right now — driven by viewSide once a toggle exists,
  // not just usesSubstock(med) directly (that alone would always force the substock side back
  // on, defeating the whole point of the toggle).
  const hasSub = med ? (canToggle && viewSide === 'sub') : true;
  const latestRelevantTxTs = useMemo(() => {
    if (!medId || !med) return 0;
    const useSub = hasSub;
    const types = useSub ? SUBSTOCK_LEDGER_TYPES : FLOOR_LEDGER_TYPES;
    return state.txs.reduce((mx, t) => {
      if (t.medId !== medId || !types.has(t.type)) return mx;
      if (useSub) {
        if ((t.type === 'expired' || t.type === 'count') && t.loc !== 'substock') return mx;
      } else {
        if (t.type === 'receive_from_central' && t.to !== 'floor') return mx;
        if (t.type === 'count' && t.loc !== 'floor') return mx;
      }
      return t.ts > mx ? t.ts : mx;
    }, 0);
  }, [state.txs, medId, med, hasSub]);
  useEffect(() => {
    seenTxTs.current = -1; // reset the baseline whenever a different med's card opens — openCard's own fetch will set the real one
  }, [medId]);
  // Also reset on a side switch — switchSide's own loadLedger call is the authoritative fetch
  // for the newly-displayed side (and sets the real baseline once it resolves); without this,
  // this effect could briefly compare the NEW side's latestRelevantTxTs against the OLD side's
  // leftover baseline right after flipping.
  useEffect(() => {
    seenTxTs.current = -1;
  }, [hasSub]);
  useEffect(() => {
    if (!medId || !latestRelevantTxTs || !med) return;
    // seenTxTs.current still -1 here means openCard's/switchSide's own fetch for this med/side
    // hasn't resolved yet (this effect raced ahead of it) — let that fetch's own completion set
    // the real baseline instead of guessing one here, so its stale-response guard (loadReqId)
    // stays the single source of truth for which fetch's result actually wins.
    if (seenTxTs.current < 0) return;
    if (latestRelevantTxTs <= seenTxTs.current) return;
    seenTxTs.current = latestRelevantTxTs;
    const reqId = ++loadReqId.current;
    // Refetches in whichever mode is CURRENTLY displayed (ledgerModeRef, not the 'recent'
    // default) — a new tx landing while someone has an explicit "โหลดประวัติทั้งหมด" view open
    // must not silently narrow it back down to the last ~13 months.
    (hasSub ? fetchSubstockLedger(medId, ledgerModeRef.current) : fetchFloorLedger(medId, ledgerModeRef.current))
      .then((ledger) => { if (loadReqId.current === reqId) setRows(ledger); })
      .catch((e) => console.error(e));
  }, [latestRelevantTxTs, medId, med, hasSub, fetchSubstockLedger, fetchFloorLedger]);

  const liveBalance = med ? (hasSub ? subQty(state, med.id) : med.floor) : 0;
  const balanceTone = med ? (hasSub ? subTone(liveBalance, med.parSub) : toneFor(med)) : 'var(--green)';
  // Bug fix (misleading number): Math.max(1, par) only guarded the divide-by-zero crash, not a
  // misleading RESULT — a med with no par configured (a real, common state; see
  // parAnomaliesFor's own no_par_sub/no_par_floor checks) silently divided by 1 instead, so a
  // med sitting at 50 units with par 0 showed "5000% ของ par" in bold next to the one number
  // this whole screen exists to show clearly. null (no percentage to show at all), same idea as
  // daysOfStockLeft() returning null rather than a misleading number when there's no real basis
  // for one.
  const par = med ? (hasSub ? med.parSub : med.parFloor) : 0;
  const balancePct = med && par > 0 ? Math.round((liveBalance / par) * 100) : null;
  const lastLedgerBalance = rows && rows.length ? rows[rows.length - 1].balance : 0;
  // The live balance (from current lots) and the ledger's computed running total should
  // always agree — if they don't, something in the tx history is incomplete or a lot was
  // touched outside the normal receive/transfer/scrap paths. Surface the mismatch rather
  // than silently showing two different numbers.
  //
  // Bug fix (Firestore quota incident — see AppContext.tsx's LEDGER_RECENT_DAYS comment): only
  // meaningful in 'full' mode. 'recent' mode's own last-row balance is anchored BACKWARD from
  // liveBalance by construction (AppContext.tsx), so it would always read as "matching" even
  // when something upstream is genuinely wrong — a false reassurance, not a weaker check. Gating
  // this on ledgerMode keeps it exactly as strict as before; it just now only runs when someone
  // has actually loaded the full history to check against.
  const mismatch = ledgerMode === 'full' && rows && rows.length > 0 && liveBalance !== lastLedgerBalance;
  // Same drug on both OPD and IPD shelves (same name, separate records — see wardOf) means
  // the ledger only trusts tx rows explicitly tagged with this med's id, so anything logged
  // before that tagging existed won't appear here even though it's the right drug's history.
  // Worth naming specifically — it looks identical to a real discrepancy otherwise, and "check
  // the audit log" (the generic mismatch message) isn't the actual right next step for it.
  // Bug fix: this used to also match a deactivated ex-sibling left behind by "รวมสต็อก
  // OPD+IPD" (mergeWardMeds/mergeAllWardPairs — see AppContext.tsx) — that record still shares
  // the name but isn't a live ambiguity anymore (it's zeroed out and inactive, its stock
  // already folded into this one), so warning about it here was just wrong once merged.
  // Bug fix (audit finding): but treating EVERY inactive same-name med as "not a twin" went too
  // far the other way — an accidental duplicate deactivated for any unrelated reason would
  // wrongly suppress this warning too, even though its history genuinely is ambiguous. Med.
  // mergedInto (types.ts) now distinguishes the two: only a same-name med actually merged INTO
  // this one skips the warning; any other inactive same-name med still triggers it, same as an
  // active twin would. Must match AppContext.tsx's fetchFloorLedger/fetchSubstockLedger — same
  // check, same reasoning.
  const audit = useMemo(() => (ledgerMode === 'full' && rows ? auditCard(rows, liveBalance, hasSub) : null), [ledgerMode, rows, liveBalance, hasSub]);
  const hasNameTwin = med ? state.meds.some((x) => x.id !== med.id && x.name === med.name && (x.active || x.mergedInto !== med.id)) : false;

  // รับ / จ่าย / ปรับ for one row, by the same rule as the totals (cardCellOf): a recount is neither a receipt nor an issue
  const cardCols = (r: LedgerRow) => { const c = cardCellOf(r, hasSub); return { received: c.col === 'in' ? c.amount : 0, dispensed: c.col === 'out' ? c.amount : 0, adjusted: c.col === 'adj' ? c.amount : 0 }; };

  const printCard = () => {
    if (!med || !viewRows) return;
    const cardRows = viewRows.map((r) => ({
      ts: r.ts, ...cardCols(r), balance: r.balance, by: r.by,
      typeLabel: labelFor(r.type, hasSub, r.note), note: r.note || undefined, type: r.type,
    }));
    // ยอดยกมา — the balance right before this printed period's first row, backed out of that
    // row's own signed qty (same math the running balance itself uses).
    const openingBalance = viewRows.length ? viewRows[0].balance - viewRows[0].qty : undefined;
    // Bug fix (false mismatch on printed sheet): the tie-out block compares the LAST ROW OF
    // THE PRINTED (year-filtered) PERIOD against today's real-time balance — correct only when
    // the period printed is the most recent one with activity. Printing an archival PAST fiscal
    // year (e.g. pulling last year's card for a file, after this year already has its own
    // transactions) would otherwise always show "ไม่สอดคล้องกัน" even though nothing is
    // actually wrong — the two numbers are for different points in time by construction, not a
    // real discrepancy. Only include the live-balance comparison when printing the current/most
    // recent year (or the full unfiltered history), where "last row's balance" and "right now"
    // really are supposed to be the same number.
    const isMostRecentYear = year === 'all' || year === years[0];
    const ok = printSubstockCardSheet(
      hasSub
        ? { code: med.code, name: med.name, parSub: med.parSub, unit: med.unit, ward: wardOf(med), packSize: med.packSize }
        : { code: med.code, name: med.name, parSub: med.parFloor, unit: med.unit, ward: wardOf(med), parLabel: 'par หน้างาน (Max)', heading: 'บัตรคุมยา (ไม่มี substock)', packSize: med.packSize },
      cardRows,
      year,
      { totals: yearTotals ? { received: yearTotals.received, dispensed: yearTotals.dispensed } : undefined, openingBalance, liveBalance: isMostRecentYear ? liveBalance : undefined, printedBy: userName() },
    );
    toast(ok ? 'เปิดหน้าต่างพิมพ์แล้ว' : 'เปิดหน้าต่างพิมพ์ไม่ได้ — เบราว์เซอร์บล็อกป็อปอัป ลองอนุญาตป็อปอัปสำหรับเว็บนี้แล้วลองใหม่');
  };

  const exportCard = async () => {
    if (!med || !viewRows) return;
    // A recount / manual correction is neither a receipt nor an issue → its own "ปรับ (นับ)" column, so รับ and จ่าย add up to the real receipts / issues.
    const header = ['วันที่', 'ประเภท', 'รับ', 'จ่าย', 'ปรับ (นับ/แก้ยอด)', 'คงเหลือ', 'โดย', 'หมายเหตุ'];
    // like the paper card, the sheet starts with the opening balance (the balance before the first line shown)
    const opening = viewRows.length ? [['ยอดยกมา', '', '', '', '', viewRows[0]!.balance - viewRows[0]!.qty, '', '']] : [];
    const body = [...opening, ...viewRows.map((r) => {
      const c = cardCellOf(r, hasSub);
      return [thDate(r.ts), labelFor(r.type, hasSub, r.note), c.col === 'in' ? c.amount : '', c.col === 'out' ? c.amount : '', c.col === 'adj' ? c.amount : '', r.balance, r.by, r.note];
    })];
    const fname = (hasSub ? 'substock_card_' : 'floor_card_') + med.code + '_' + (year === 'all' ? 'ทุกปี' : 'FY' + year) + '.csv';
    const outcome = await downloadCsv([header, ...body], fname);
    toast(outcome === 'saved' ? 'ดาวน์โหลด CSV แล้ว' : outcome === 'declined' ? 'ยกเลิกการบันทึกไฟล์' : 'ดาวน์โหลดไม่สำเร็จ — เบราว์เซอร์นี้ไม่รองรับ');
  };

  return (
    <div style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      {/* Bug fix (real-world request): this onboarding line used to stay on screen even after
          a drug was already picked — pure clutter at that point, pushing the actual card
          (what someone opened this screen to see) further down. Gated the same way the search
          box already is: relevant only before a med is chosen. */}
      {!medId && (
        <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.6, marginBottom: 12 }}>
          เลือกยาเพื่อดูบัตรคุมยาแบบ real-time — รับจากคลังใหญ่ / เติมหน้างาน / ตัดหมดอายุ พร้อมยอดคงเหลือสะสม แทนบัตรกระดาษที่ต้องจดมือ — ยาที่ไม่มี substock (ยาฉีด/ยาน้ำ/ยาพ่น) จะแสดงบัตรอ้างอิงจากยอดหน้างานแทน
        </div>
      )}

      {!medId && (
        <>
          <SearchInput value={search} onChange={setSearch} placeholder="ค้นหาชื่อยา" onEnter={options.length === 1 ? () => openCard(options[0].id) : undefined} />
          {options.length > 0 && (
            <div style={{ border: '1px solid var(--border-soft)', borderRadius: 10, maxHeight: 280, overflowY: 'auto', marginTop: 9 }}>
              {options.map((m) => (
                <button key={m.id} onClick={() => openCard(m.id)} style={{ width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid var(--border-soft)', background: 'var(--bg-card)', padding: '10px 12px', minHeight: 44 }}>
                  <span style={{ fontSize: 'var(--fs-med-name)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}><MedDot code={m.code} /> {m.name} <WardBadge med={m} /></span>
                  <span className="muted" style={{ display: 'block', fontSize: 11.5 }}>
                    {usesSubstock(m) ? 'substock ปัจจุบัน ' + nf(subQty(state, m.id)) : 'หน้างานปัจจุบัน ' + nf(m.floor)} {m.unit}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {med && (
        <>
          {/* Styled after the real hand-written yellow "บัตรคุมสต็อกยา" ledger card — kept the
              amber identity (staff already recognize that color as "this is the stock card"),
              but with a more deliberate, formal chrome: a gradient header with a thin animated
              highlight (same premium-chrome language LoginScreen's card uses), deeper shadow,
              more generous radius — a real elevated instrument panel rather than a flat colored
              box. Data underneath is still live — this is a skin over the same real-time
              subQty()/fetchSubstockLedger() plumbing. */}
          <div style={{ position: 'relative', border: '1px solid var(--amber)', borderRadius: 18, overflow: 'hidden', marginBottom: 14, boxShadow: '0 14px 34px -16px rgba(120,80,10,.35), var(--shadow-sm)' }}>
            <div aria-hidden="true" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: 'linear-gradient(90deg, transparent, #fff, rgba(255,255,255,.4), #fff, transparent)', backgroundSize: '200% 100%', animation: 'aiGradientShift 4.5s ease-in-out infinite', zIndex: 1 }} />
            <div style={{ background: 'linear-gradient(135deg, #f0b429 0%, var(--amber) 100%)', color: '#2a1f0a', padding: '12px 15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 800, letterSpacing: '.02em', display: 'flex', alignItems: 'center', gap: 7 }}>
                <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: 8, background: 'rgba(255,255,255,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>🗂️</span>
                {hasSub ? 'บัตรคุมสต็อกยา' : canToggle ? 'บัตรคุมยา (มุมมองหน้างาน)' : 'บัตรคุมยา (ไม่มี substock)'}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {/* Multi-year history browser — the paper card needed a new sheet every fiscal
                    year; this keeps every year in one record and lets you flip between them,
                    "ทั้งหมด" pooling every year ever recorded for this drug into one view. */}
                <select
                  value={year}
                  onChange={(e) => setYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                  // Bug fix (mobile fit): a <select> under 16px triggers the same iOS Safari
                  // auto-zoom-on-focus as a text input — tapping this year picker zoomed the
                  // whole page in. Padding trimmed slightly to keep the pill's proportions
                  // close to before now that the text itself is bigger.
                  style={{ border: '1px solid rgba(42,31,10,.35)', background: 'rgba(255,255,255,.6)', color: '#2a1f0a', padding: '4px 6px', borderRadius: 8, fontSize: 16, fontWeight: 700, maxWidth: 116, minWidth: 0 }}
                >
                  {years.length === 0 && <option value={fiscalYear()}>ปีงบประมาณ {fiscalYear()}</option>}
                  {years.map((y) => <option key={y} value={y}>ปีงบ {y}</option>)}
                  <option value="all">ทุกปี</option>
                </select>
                <button onClick={() => { setMedId(null); setSearch(''); setRows(null); }} style={{ border: '1px solid rgba(42,31,10,.35)', background: 'rgba(255,255,255,.4)', color: '#2a1f0a', padding: '5px 10px', borderRadius: 8, fontSize: 11.5, fontWeight: 600 }}>เปลี่ยนยา</button>
              </div>
            </div>
            {/* Who this card is for — one compact block (name · badges · code · unit · par) instead of a boxed 4-cell form: the live balance
                right below is the thing people open this screen for, so nothing bulky sits above it. */}
            <div data-testid="card-identity" style={{ background: 'var(--amber-bg)', padding: '11px 14px', borderBottom: '1px solid var(--amber-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 15, fontWeight: 800 }}>
                <MedDot code={med.code} size={9} />{med.name} <WardBadge med={med} size="md" /><UsageRateBadge m={med} />
              </div>
              <div className="muted" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', fontSize: 12, marginTop: 4 }}>
                <span>{med.code}</span>
                <span>หน่วย {med.unit}</span>
                <span style={{ color: hasSub ? PAR_LABEL_COLOR.sub : PAR_LABEL_COLOR.max, fontWeight: 700 }}>{hasSub ? 'par substock' : 'par หน้างาน (Max)'} {nf(hasSub ? med.parSub : med.parFloor)} {med.unit}</span>
              </div>
            </div>
            <div style={{ padding: '12px 14px', background: 'var(--bg-card)', display: 'flex', gap: 10 }}>
              {/* The one number everyone actually walks up to this screen for — sized to read
                  from arm's length, not squeezed next to the print button as small text. Now
                  colored/bar'd against par substock (same red/amber/green bands as the rest of
                  the app's toneFor()-driven screens) instead of a flat green box regardless of
                  whether 6,150 of 15,700 is actually fine or a problem — the raw number alone
                  never said which, and reading that off by mental math isn't "เห็นภาพชัดเจน". */}
              <div style={{ flex: 1, background: 'var(--bg-subtle)', border: '1px solid var(--border-soft)', borderRadius: 12, padding: '11px 13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                  <span className="muted" style={{ fontSize: 11 }}>{hasSub ? 'substock คงเหลือตอนนี้ (real-time)' : 'หน้างานคงเหลือตอนนี้ (real-time)'}</span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: balanceTone }}>{balancePct === null ? 'ยังไม่ตั้ง par' : balancePct + '% ของ par'}</span>
                </div>
                <div style={{ lineHeight: 1.15, marginTop: 2 }}><Qty value={liveBalance} tone={balanceTone} size={30} /> <span style={{ fontSize: 13, fontWeight: 600, color: balanceTone }}>{med.unit}</span></div>
                <div className="bar-track" style={{ height: 5, background: 'var(--border-soft)', borderRadius: 3, marginTop: 8 }}>
                  <div className="bar-fill" style={{ height: '100%', transform: 'scaleX(' + Math.max(3, Math.min(100, balancePct ?? 0)) / 100 + ')', background: balanceTone, borderRadius: 3 }} />
                </div>
              </div>
              <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button
                  onClick={printCard}
                  disabled={!viewRows}
                  title="พิมพ์บัตรสต็อก"
                  aria-label="พิมพ์บัตรสต็อก"
                  className="press-spring"
                  style={{ flex: 1, width: 54, border: '1px solid var(--border)', background: 'var(--bg-card)', color: viewRows ? 'var(--ink)' : 'var(--muted)', borderRadius: 10, fontSize: 19 }}
                >
                  🖨
                </button>
                <button
                  onClick={exportCard}
                  disabled={!viewRows}
                  title="ดาวน์โหลดเป็น CSV"
                  aria-label="ดาวน์โหลดเป็น CSV"
                  className="press-spring"
                  style={{ flex: 1, width: 54, border: '1px solid var(--border)', background: 'var(--bg-card)', color: viewRows ? 'var(--ink)' : 'var(--muted)', borderRadius: 10, fontSize: 17 }}
                >
                  ⬇
                </button>
              </div>
            </div>

            {/* Period summary — the "how much moved this year" picture the flat row-by-row
                ledger doesn't give at a glance, right below the live balance so both read
                together: what's on the shelf now, and what it took to get there. */}
            {yearTotals && viewRows && viewRows.length > 0 && (
              // Bug fix: this used to hardcode either 2 or 3 columns based on whether ANY one
              // of the two optional tiles (ตัดหมดอายุ, ปรับยอดจากนับสต็อก) was showing — true for
              // a med with both an expired-lot scrap AND a substock count adjustment in the same
              // fiscal year (an entirely ordinary combination, not a rare edge case), which then
              // renders 4 SummaryTiles into a 3-column grid: the 4th tile wraps onto its own row
              // alone at 1/3 width instead of lining up with the other three. Count the tiles
              // that will actually render and size the grid to that, so any combination (2, 3,
              // or 4 tiles) always fills its row evenly.
              <div style={{ padding: '0 14px 12px', display: 'grid', gridTemplateColumns: `repeat(${2 + (yearTotals.expired > 0 ? 1 : 0) + (yearTotals.counted !== 0 ? 1 : 0)}, 1fr)`, gap: 8 }}>
                <SummaryTile label="รับเข้ารวม" value={yearTotals.received} unit={med.unit} color="var(--green)" />
                <SummaryTile label={hasSub ? 'เติมหน้างานรวม' : 'จ่ายออก/ปรับยอดรวม'} value={yearTotals.dispensed} unit={med.unit} color="var(--red)" />
                {yearTotals.expired > 0 && <SummaryTile label="ตัดหมดอายุรวม" value={yearTotals.expired} unit={med.unit} color="var(--amber-ink)" />}
                {yearTotals.counted !== 0 && <SummaryTile label="ปรับยอดจากนับสต็อก" value={yearTotals.counted} unit={med.unit} color={yearTotals.counted > 0 ? 'var(--green)' : 'var(--red)'} />}
              </div>
            )}
            {/* Real-world request: "ยาหน้างาน ไม่มีประวัติว่าแต่ละวันถูกตัดยอดไปเท่าไร คงเหลือ
                เท่าไร" — a med with a substock stage used to only ever show its substock
                ledger here, with no way to also see the SAME picture for its หน้างาน side
                (daily deduction/balance, รับจาก substock, ปรับยอด, ฯลฯ) — fetchFloorLedger
                already computed this correctly, it just was never wired up for one. Only
                rendered when there's actually a second side to switch to (canToggle). */}
            {canToggle && (
              <div style={{ display: 'flex', gap: 6, padding: '8px 14px', background: 'var(--amber-bg)', borderTop: '1px solid var(--amber-border)' }}>
                <button
                  onClick={() => switchSide('sub')}
                  className="press-spring"
                  style={{ flex: 1, border: '1px solid ' + (hasSub ? 'var(--amber-ink)' : 'rgba(42,31,10,.3)'), background: hasSub ? 'rgba(255,255,255,.6)' : 'transparent', color: '#2a1f0a', fontWeight: hasSub ? 800 : 600, padding: '7px 10px', borderRadius: 9, fontSize: 12.5 }}
                >
                  substock
                </button>
                <button
                  onClick={() => switchSide('floor')}
                  className="press-spring"
                  style={{ flex: 1, border: '1px solid ' + (!hasSub ? 'var(--amber-ink)' : 'rgba(42,31,10,.3)'), background: !hasSub ? 'rgba(255,255,255,.6)' : 'transparent', color: '#2a1f0a', fontWeight: !hasSub ? 800 : 600, padding: '7px 10px', borderRadius: 9, fontSize: 12.5 }}
                >
                  หน้างาน
                </button>
              </div>
            )}
            {/* Bug fix (Firestore quota incident — see AppContext.tsx's LEDGER_RECENT_DAYS
                comment): the card now loads only ~13 months of history by default, not this
                med's entire past — this row makes that scope visible and offers the explicit
                opt-in to see further back (also the only thing that re-enables the มียอดไม่ตรง
                mismatch check below, since that needs the full history to mean anything). */}
            {ledgerMode === 'recent' && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 14px', background: 'var(--amber-bg)', borderTop: '1px solid var(--amber-border)' }}>
                <span style={{ fontSize: 11.5, color: '#6b4e0a' }}>แสดงประวัติย้อนหลัง ~13 เดือนล่าสุด</span>
                <button
                  onClick={loadFullHistory}
                  disabled={loading}
                  className="press-spring"
                  style={{ border: '1px solid rgba(42,31,10,.3)', background: 'rgba(255,255,255,.5)', color: '#2a1f0a', padding: '4px 9px', borderRadius: 8, fontSize: 11.5, fontWeight: 700, opacity: loading ? 0.6 : 1 }}
                >
                  โหลดประวัติทั้งหมด
                </button>
              </div>
            )}
            {/* Jump straight to the next job for THIS drug — no searching for it again on another screen. */}
            <div data-testid="card-actions" className="card-actions-row" style={{ display: 'flex', gap: 7, flexWrap: 'nowrap', overflowX: 'auto', WebkitOverflowScrolling: 'touch', padding: '10px 12px', background: 'var(--bg-subtle)', borderTop: '1px solid var(--border-soft)', borderBottom: '1px solid var(--border-soft)' }}>
              {([
                ['🔢 นับหน้างาน', () => goCountFor(med.id), true],
                ['📦 นับ substock', () => goCountFor(med.id, 'sub'), usesSubstock(med)],
                ['🔄 เติมหน้างาน', () => { setAppSearch(med.name); go('transfer'); }, usesSubstock(med)],
                ['📦 รับเข้า', () => goReceiveFor(med.id), true],
                ['↩️ คืนยา/ยาเสีย', () => { pickAdjType('return'); pickAdjMed(med.id); go('adjust'); }, true],
              ] as const).filter(([, , show]) => show).map(([label, fn]) => (
                <button key={label} type="button" onClick={fn} className="btn-outline press-spring" style={{ flex: 'none', whiteSpace: 'nowrap', padding: '8px 12px', borderRadius: 10, fontSize: 12.5, fontWeight: 700, minHeight: 40, border: '1px solid var(--green)', color: 'var(--green)', background: 'var(--bg-card)' }}>{label}</button>
              ))}
            </div>
            {mismatch && (
              <div style={{ fontSize: 11, color: 'var(--amber-ink)', background: 'var(--amber-bg)', padding: '9px 14px', lineHeight: 1.5, borderTop: '1px solid var(--amber-border)', display: 'flex', alignItems: 'flex-end', gap: 10 }}>
                <span style={{ flex: 1 }}>
                  {hasNameTwin
                    ? `ยานี้มีทั้งชั้น OPD และ IPD ชื่อเดียวกัน — ยอดจากประวัติ (${nf(lastLedgerBalance)} ${med.unit}) อาจไม่ครบตั้งแต่ก่อนระบบแยกประวัติตาม ward ได้ ยอดคงเหลือจริงด้านบนยังถูกต้องเสมอ`
                    : `ยอดจากประวัติธุรกรรม (${nf(lastLedgerBalance)} ${med.unit}) ไม่ตรงกับยอดจริงตอนนี้ — อาจมีการปรับยอดนอกช่องทางปกติ ลองตรวจสอบใน Audit log`}
                </span>
                {/* Was just an instruction to "go check the Audit log" with no way to actually
                    get there — only wired up for role==='admin' since AdminScreen's user/audit
                    data (state.users, etc.) is only ever subscribed for that role; sending a
                    pharm/tech there would land on a broken/empty screen instead of helping. */}
                {!hasNameTwin && state.role === 'admin' && (
                  <button
                    onClick={() => { setAuditFilter('stock'); setAdminTab('audit'); go('admin'); }}
                    className="press-spring"
                    style={{ flex: 'none', border: '1px solid var(--amber)', background: 'rgba(255,255,255,.5)', color: 'var(--amber-ink)', padding: '5px 10px', borderRadius: 8, fontSize: 11, fontWeight: 700 }}
                  >
                    ไปดู Audit log →
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Real-world request: "ควรมีกราฟมั้ย หรือแผนภูมิ" — screen-only (never printed: the
              official paper card stays a plain, audit-friendly table — see printCard() below,
              untouched). A quick visual read of the trend that the flat ledger table doesn't
              give at a glance, using the SAME viewRows/fiscal-year filter as everything else on
              this screen so it never disagrees with the totals right above it. */}
          {rows && !loading && med && (
            <div data-testid="card-audit" style={{ border: '1px solid var(--border)', borderRadius: 12, background: 'var(--bg-card)', padding: '11px 13px', marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 4 }}>🔎 ตรวจสอบยอดย้อนหลัง</div>
              {!audit ? (
                <>
                  <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 8 }}>
                    ตอนนี้แสดงประวัติ ~13 เดือนล่าสุด (ยอดคงเหลือแต่ละบรรทัดคำนวณย้อนจากยอดจริงปัจจุบัน) — กดเพื่อโหลดประวัติ<b>ตั้งแต่เริ่มใช้</b> รวมยอดไปข้างหน้าทุกรายการ แล้วเทียบกับยอดจริง พร้อมสรุปรายปีงบ
                  </div>
                  <button type="button" data-testid="audit-run" onClick={loadFullHistory} disabled={loading} className="btn-outline press-spring" style={{ padding: '9px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700, minHeight: 42 }}>ตรวจยอดตั้งแต่ต้น (โหลดประวัติทั้งหมด)</button>
                </>
              ) : (
                <>
                  <div role="status" data-testid="audit-verdict" style={{ fontSize: 12.5, lineHeight: 1.6, fontWeight: 700, color: audit.ok ? 'var(--green)' : 'var(--red)', background: audit.ok ? 'var(--green-tint)' : 'var(--red-bg)', borderRadius: 9, padding: '8px 10px', marginBottom: 8 }}>
                    {audit.rows === 0 ? 'ยังไม่มีประวัติให้ตรวจ'
                      : audit.ok ? '✓ ตรวจแล้ว ' + nf(audit.rows) + ' รายการ (' + thDate(audit.firstTs!) + ' → ' + thDate(audit.lastTs!) + ') รวมยอดได้ ' + nf(audit.computed) + ' ' + med.unit + ' ตรงกับยอดจริงทุกหน่วย'
                      : '⚠ รวมจากประวัติทั้งหมดได้ ' + nf(audit.computed) + ' แต่ยอดจริง ' + nf(audit.live) + ' ' + med.unit + ' — ต่างกัน ' + (audit.diff > 0 ? '+' : '−') + nf(Math.abs(audit.diff)) + ' (มีการเปลี่ยนยอดที่ไม่ได้บันทึกในบัตร)'}
                  </div>
                  {!audit.ok && audit.firstNegative && (
                    <div style={{ fontSize: 11.5, lineHeight: 1.6, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 9, padding: '7px 10px', marginBottom: 8 }}>
                      ยอดจากประวัติเริ่มติดลบครั้งแรกเมื่อ <b>{thDate(audit.firstNegative.ts)}</b> (รายการที่ {nf(audit.firstNegative.index + 1)} เหลือ {nf(audit.firstNegative.balance)}) — น่าจะมียอดยกมา/การรับเข้าก่อนหน้านั้นที่ไม่ได้บันทึกในแอป
                    </div>
                  )}
                  {audit.years.length > 0 && (
                    <div style={{ overflowX: 'auto' }}>
                      <table data-testid="audit-years" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5, fontVariantNumeric: 'tabular-nums' }}>
                        <thead>
                          <tr style={{ color: 'var(--muted)' }}>
                            <th style={{ textAlign: 'left', padding: '4px 4px' }}>ปีงบ</th><th style={{ textAlign: 'right' }}>ยอดยกมา</th><th style={{ textAlign: 'right' }}>รับ</th><th style={{ textAlign: 'right' }}>จ่าย</th>
                            <th style={{ textAlign: 'right' }}>หมดอายุ</th><th style={{ textAlign: 'right' }}>ปรับ</th><th style={{ textAlign: 'right' }}>ยกไป</th><th aria-label="ต่อเนื่อง" />
                          </tr>
                        </thead>
                        <tbody>
                          {audit.years.map((y) => (
                            <tr key={y.fy} data-fy={y.fy} style={{ borderTop: '1px solid var(--border-soft)' }}>
                              <td style={{ padding: '5px 4px', fontWeight: 700 }}><button type="button" onClick={() => setYear(y.fy)} style={{ border: 0, background: 'transparent', color: 'var(--green)', fontWeight: 800, padding: 0, textDecoration: 'underline', fontSize: 11.5 }}>{y.fy}</button> <span className="muted">({nf(y.count)})</span></td>
                              <td style={{ textAlign: 'right' }}>{nf(y.opening)}</td>
                              <td style={{ textAlign: 'right', color: 'var(--green)' }}>{nf(y.totals.received)}</td>
                              <td style={{ textAlign: 'right', color: 'var(--red)' }}>{nf(y.totals.dispensed)}</td>
                              <td style={{ textAlign: 'right' }}>{nf(y.totals.expired)}</td>
                              <td style={{ textAlign: 'right' }}>{y.totals.counted > 0 ? '+' : ''}{nf(y.totals.counted)}</td>
                              <td style={{ textAlign: 'right', fontWeight: 800 }}>{nf(y.closing)}</td>
                              <td title={y.continuesFromPrev === false ? 'ยอดยกมาไม่ตรงกับยอดยกไปของปีก่อน' : 'ต่อเนื่องจากปีก่อน'} style={{ textAlign: 'center' }}>{y.continuesFromPrev === null ? '' : y.continuesFromPrev ? '✓' : '⚠'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {viewRows && viewRows.length >= 2 && (
            <BalanceTrendChart rows={viewRows} unit={med.unit} tone={balanceTone} periodLabel={year === 'all' ? 'ทุกปี' : 'ปีงบ ' + year} />
          )}

          {/* Type-icon legend — the ledger table below packs each row's type into a single
              icon (📥🚚🗑️🔢🧾⚖️↩️💥↘️↗️) to keep the grid narrow enough for a phone screen; the
              only place their meaning used to live was each row's `title` attribute, which
              needs a mouse hover that a touchscreen never provides. Spelled out once, plainly,
              here — only the types that actually appear in THIS med's full history, not all 10
              possible ones at once (a floor-ledger med legitimately only ever sees a handful of
              them; showing the rest would just be clutter with no matching rows below). */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', padding: '9px 13px', background: 'var(--bg-subtle)', border: '1px solid var(--border-soft)', borderRadius: 12, marginBottom: 12 }}>
            {Array.from(new Set((rows || []).map((r) => r.type)))
              .filter((t) => !!TYPE_META[t])
              .map((t) => ({ type: t, icon: TYPE_META[t].icon, label: labelFor(t, hasSub), color: TYPE_META[t].color }))
              .map((t) => (
                <span key={t.type} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                  {/* Same color each type's row carries below (left accent bar + icon chip) —
                      doubles as the legend for what each color means, not just each icon. */}
                  <span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: t.color, flexShrink: 0 }} />
                  <span aria-hidden="true">{t.icon}</span>
                  <span className="muted">{t.label}</span>
                </span>
              ))}
          </div>

          {loading && <SkeletonList rows={5} />}

          {/* Bug fix (real-world request): on a phone screen the table's header row is often
              the last thing visible before the bottom nav bar covers the rest — with no count
              anywhere, there's no way to tell "is that the whole history or is there more
              below?" without scrolling to find out. One line settles it up front. */}
          {viewRows && !loading && viewRows.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 7 }}>
              <span className="muted" style={{ fontSize: 11.5 }}>ประวัติทั้งหมด {nf(viewRows.length)} รายการ</span>
              <span role="group" aria-label="รูปแบบบัตร" className="pcard-toggle">
                <button type="button" aria-pressed={cardView === 'paper'} data-testid="view-paper" onClick={() => setCardView('paper')}>📄 บัตรกระดาษ</button>
                <button type="button" aria-pressed={cardView === 'list'} data-testid="view-list" onClick={() => setCardView('list')}>📋 รายการ</button>
              </span>
            </div>
          )}

          {viewRows && !loading && cardView === 'paper' && viewRows.length > 0 && <PaperLedger rows={viewRows} med={med} hasSub={hasSub} yearLabel={year === 'all' ? 'ทุกปี' : String(year % 100).padStart(2, '0')} />}

          {viewRows && !loading && (cardView === 'list' || viewRows.length === 0) && (
            <div style={{ border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }} className="stagger">
              {/* A real ruled grid (vertical + horizontal cell borders), not just underlines —
                  same shape as the physical card: ลำดับ / วันที่ / รับ / จ่าย / คงเหลือ / โดย,
                  chronological oldest-first, read top-to-bottom like the paper it replaces. */}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: 'var(--bg-subtle)' }}>
                    <Th w={28}>#</Th><Th w={26} /><Th w={58}>วันที่</Th><Th w={54} num>รับ</Th><Th w={54} num>จ่าย</Th><Th w={62} num>คงเหลือ</Th><Th>โดย</Th>
                  </tr>
                </thead>
                <tbody>
                  {viewRows.map((r, i) => {
                    const meta = TYPE_META[r.type];
                    const label = labelFor(r.type, hasSub, r.note);
                    const title = label + (r.note ? ' — ' + r.note : '');
                    // Real-world request: "ให้ทุกส่วนที่เติมข้อมูลเรื่องจำนวน...ในส่วนบัตรสต็อค
                    // หรือบัตรหน้างาน เขียนรูปแบบนี้ด้วย" — every row's รับ/จ่าย/คงเหลือ shows the
                    // same "1x60" box breakdown already used on the printed sheet/cart, via the
                    // same boxBreakdownLabel() helper (not just transfer_to_floor rows anymore).
                    const boxLine = boxBreakdownLabel(med, Math.abs(r.qty), true);
                    const cell = cardCellOf(r, hasSub);
                    const balanceBoxLine = boxBreakdownLabel(med, Math.abs(r.balance), true);
                    return (
                      <Fragment key={i}>
                        <tr title={title}>
                          <Td num style={{ color: 'var(--muted)', fontSize: 11, borderLeft: `3px solid ${meta?.color || 'transparent'}` }}>{i + 1}</Td>
                          <Td style={{ textAlign: 'center', fontSize: 12, padding: '5px 6px' }}>
                            <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 7, background: meta?.bg || 'transparent' }}>
                              {meta ? meta.icon : ''}
                            </span>
                          </Td>
                          <Td>{thDate(r.ts)}</Td>
                          {cell.col === 'adj' ? (
                            <td colSpan={2} data-testid="adj-cell" style={{ textAlign: 'center', padding: '4px 4px', border: '1px solid var(--border-soft)', background: 'var(--amber-bg)', color: 'var(--amber-ink)', fontWeight: 800, fontSize: 12.5, lineHeight: 1.25 }}>
                              <span style={{ fontSize: 11, fontWeight: 700 }}>ปรับยอด (ไม่ใช่รับ/จ่าย)</span>
                              <div>{r.qty > 0 ? '+' : '−'}{nf(Math.abs(r.qty))}{boxLine?.includes('x') && <span className="muted" style={{ fontSize: 11, fontWeight: 500 }}> · {boxLine}</span>}</div>
                            </td>
                          ) : (<>
                            <Td num style={{ fontWeight: 700, fontSize: 13, color: 'var(--green)' }}>
                              {cell.col === 'in' ? (cell.amount < 0 ? '−' : '') + nf(Math.abs(cell.amount)) : ''}
                              {cell.col === 'in' && boxLine?.includes('x') && <div className="muted" style={{ fontSize: 11, fontWeight: 500 }}>{boxLine}</div>}
                            </Td>
                            <Td num style={{ fontWeight: 700, fontSize: 13, color: 'var(--red)' }}>
                              {cell.col === 'out' ? (cell.amount < 0 ? '−' : '') + nf(Math.abs(cell.amount)) : ''}
                              {cell.col === 'out' && boxLine?.includes('x') && <div className="muted" style={{ fontSize: 11, fontWeight: 500 }}>{boxLine}</div>}
                            </Td>
                          </>)}
                          <Td num style={{ fontWeight: 800, fontSize: 13.5 }}>
                            {nf(r.balance)}
                            {balanceBoxLine?.includes('x') && <div className="muted" style={{ fontSize: 11, fontWeight: 500 }}>{balanceBoxLine}</div>}
                          </Td>
                          <Td style={{ color: 'var(--muted)', fontSize: 11, maxWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.by}</Td>
                        </tr>
                        {/* Real-world request: "ยังไม่มีรายละเอียดบอกว่าที่บอกเพิ่มหรือลบคือเกิดจาก
                            อะไร...ให้มีรายละเอียดที่ชัดเจนตรวจสอบย้อนหลังได้" — always visible, not
                            hidden behind a tap (that was this screen's first pass at the same
                            request; the printed sheet — printSubstockCardSheet, print.ts — never
                            hid this, so the two disagreed on how "ชัดเจน" actually looks). Every
                            row gets this line, even one with no note, since the type label ALONE
                            ("เติมหน้างาน", "คืนยา", ...) already answers "เพิ่ม/ลดจากอะไร" — a note
                            (FEFO lot, box breakdown, นับได้มากกว่า/น้อยกว่าเท่าไร, the typed
                            adjust/return reason) is extra detail appended after it, not the only
                            thing worth showing. */}
                        <tr>
                          <td colSpan={7} style={{ padding: '1px 10px 6px', fontSize: 11, fontWeight: 600, lineHeight: 1.4, color: 'var(--muted)', background: meta?.bg || 'var(--bg-subtle)', borderLeft: `3px solid ${meta?.color || 'transparent'}`, borderBottom: '1px solid var(--border-soft)' }}>
                            {label}{r.note ? ' — ' + r.note : ''}
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {viewRows.length === 0 && (
                <EmptyState
                  icon="🗂️"
                  title={rows && rows.length > 0 ? 'ไม่มีประวัติใน' + (year === 'all' ? 'ช่วงนี้' : 'ปีงบ ' + year) : 'ยานี้ยังไม่มีประวัติ' + (hasSub ? ' substock' : '')}
                  sub={rows && rows.length > 0 ? 'ลองสลับดูปีงบอื่น หรือเลือก "ทุกปี"' : hasSub ? 'จะเริ่มมีประวัติทันทีที่รับเข้า/เติมหน้างาน/ตัดหมดอายุยานี้ครั้งแรก' : 'จะเริ่มมีประวัติทันทีที่รับเข้า/ตัดยอด HOSxP/ปรับยอดยานี้ครั้งแรก'}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Short wording for the "หน่วยเบิก" column (where the quantity came from / went to), like the paper card's own column. */
const SOURCE_SHORT: Record<string, string> = {
  receive_from_central: 'คลังยาใหญ่', transfer_to_floor: 'หน้างาน', expired: 'หมดอายุ', count: 'นับสต็อก', reconcile_hosxp: 'HOSxP',
  adjust: 'ปรับยอด', return: 'คืนยา', damaged: 'เสีย/ชำรุด', ward_move_in: 'ย้ายชั้น', ward_move_out: 'ย้ายชั้น',
};
const PAPER_MIN_LINES = 12; // the paper card is a pre-ruled sheet: blank lines wait below the last entry

/** The ledger drawn like the REAL paper stock card (white sheet, blue ruled grid): hospital / fiscal-year header, the red drug band with the
 * warehouse code + name, ขนาดบรรจุ / ราคา, then วันที่ · รับ · หน่วยเบิก · จ่าย · คงเหลือ with a "ยอดยกมา" first line and quantities written the
 * way the staff write them ("2×500" = 2 boxes of 500). Dates and receipts in blue ink, issues and balance in black, in a handwriting face.
 * Same data and numbers as the list view and the printed card; under each entry a small pencil line keeps the traceable "label — note · by".
 * Screen only — the printed card (printSubstockCardSheet) is unchanged. */
function PaperLedger({ rows, med, hasSub, yearLabel }: { rows: LedgerRow[]; med: Med; hasSub: boolean; yearLabel: string }) {
  const opening = rows.length ? rows[0]!.balance - rows[0]!.qty : 0;
  // same "2x500" notation as everywhere else in the app
  const box = (n: number) => { const b = boxBreakdownLabel(med, Math.abs(n), true); return b && b.includes('x') ? b : null; };
  // balances keep their sign: a negative running balance means the log and the live stock disagree and must not look like a normal number
  const qtyCell = (n: number, signed = false) => { const b = box(n); const sign = signed && n < 0 ? '-' : ''; return b ? <>{sign}{b}<small>{sign}{nf(Math.abs(n))}</small></> : sign + nf(Math.abs(n)); };
  const blanks = Math.max(3, PAPER_MIN_LINES - rows.length - 1);
  return (
    <div className="pcard" data-testid="paper-ledger">
      <div className="pc-h1"><span>โรงพยาบาลกรงปินัง</span><span>ปีงบ.{yearLabel}</span><span /><span /></div>
      <div className="pc-band"><b>{med.whCode || med.code}</b><span>{med.name}</span></div>
      <div className="pc-h2"><span>ขนาดบรรจุ <i>{med.packSize && med.packSize > 1 ? nf(med.packSize) + ' ' + med.unit : med.unit}</i></span><span>ราคา <i>{med.price ? nf(med.price) : ''}</i></span></div>
      <table className="pcard-table">
        <thead>
          <tr>
            <th className="pc-date" scope="col">วันที่</th>
            <th className="pc-num" scope="col">รับ</th>
            <th className="pc-src" scope="col">หน่วยเบิก</th>
            <th className="pc-num" scope="col">จ่าย</th>
            <th className="pc-num pc-bal" scope="col">คงเหลือ</th>
          </tr>
        </thead>
        <tbody>
          <tr className="pc-open"><td className="pc-date">ยอดยกมา</td><td /><td /><td /><td className="pc-num pc-bal">{qtyCell(opening, true)}</td></tr>
          {rows.map((r, i) => {
            const label = labelFor(r.type, hasSub, r.note);
            const text = label + (r.note ? ' — ' + r.note : '');
            const src = label.startsWith('ยกเลิก') ? 'ยกเลิก' : SOURCE_SHORT[r.type] ?? label;
            const cell = cardCellOf(r, hasSub);
            return (
              <Fragment key={i}>
                <tr title={text} className={i === rows.length - 1 ? 'pc-row pc-last' : 'pc-row'} data-type={r.type} style={{ ['--pc-i' as string]: Math.min(i, 14) }}>
                  <td className="pc-date pc-ink-blue">{thShortDate(r.ts)}</td>
                  <td className="pc-num pc-in">{cell.col === 'in' ? qtyCell(cell.amount, true) : null}</td>
                  <td className="pc-src">{src}{cell.col === 'adj' && <small className="pc-adjd" data-testid="paper-adj">ปรับ {r.qty > 0 ? '+' : '−'}{nf(Math.abs(r.qty))}</small>}</td>
                  <td className="pc-num pc-out">{cell.col === 'out' ? qtyCell(cell.amount, true) : null}</td>
                  <td className="pc-num pc-bal">{qtyCell(r.balance, true)}</td>
                </tr>
                {/* the paper has no room for notes, but this card must stay traceable: ONE text run "label — note", exactly as the list view and the printed card say it */}
                <tr className="pc-noterow"><td colSpan={5}><span>{text}</span><em> · โดย {r.by}</em></td></tr>
              </Fragment>
            );
          })}
          {Array.from({ length: blanks }, (_, i) => <tr key={'b' + i} className="pc-blank" aria-hidden="true"><td /><td /><td /><td /><td /></tr>)}
        </tbody>
      </table>
    </div>
  );
}

// Fixed drawing area — a compact glance-sparkline, not a full analytical chart (the real,
// exact numbers are one scroll away in the ledger table right below it). Width is measured
// live via ResizeObserver since this sits in a responsive card, not a fixed-mm print sheet.
const CHART_H = 72;
const CHART_PAD = 8;

/** Screen-only balance-over-time trend line for the currently viewed period (see its call
 * site's own "Real-world request" comment) — plotted by TRANSACTION INDEX, not real calendar
 * spacing, since substock movements land irregularly (some drugs move daily, some monthly);
 * an evenly-spaced x-axis reads as a clean trend line at a glance, which is this chart's only
 * job — the exact date of any point is one tap (or the ledger table right below) away. Single
 * series, so no legend (the caption above already names it) — just a thin line, a soft area
 * fill, and a highlighted end point in the SAME tone the live-balance number above already
 * uses, so the color means the same thing here as it does everywhere else on this screen. */
function BalanceTrendChart({ rows, unit, tone, periodLabel }: { rows: LedgerRow[]; unit: string; tone: string; periodLabel: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const balances = rows.map((r) => r.balance);
  const minB = Math.min(...balances);
  const maxB = Math.max(...balances);
  // A perfectly flat run (every row the same balance) would divide by zero below — treat it as
  // its own tiny range so the line still draws as one flat, readable stroke instead of NaN.
  const span = Math.max(1, maxB - minB);
  const innerW = Math.max(1, width - CHART_PAD * 2);
  const innerH = CHART_H - CHART_PAD * 2;
  const xAt = (i: number) => CHART_PAD + (rows.length === 1 ? 0 : (i / (rows.length - 1)) * innerW);
  const yAt = (v: number) => CHART_PAD + innerH - ((v - minB) / span) * innerH;
  const points = rows.map((r, i) => [xAt(i), yAt(r.balance)] as const);
  const linePath = points.map(([x, y], i) => (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
  const areaPath = linePath + ` L${points[points.length - 1][0].toFixed(1)},${CHART_H - CHART_PAD} L${points[0][0].toFixed(1)},${CHART_H - CHART_PAD} Z`;
  const gradId = 'sparkfill-' + tone.replace(/[^a-z0-9]/gi, '');

  const pointerToIndex = (clientX: number) => {
    const el = wrapRef.current;
    if (!el || rows.length < 2) return 0;
    const rect = el.getBoundingClientRect();
    const rel = clientX - rect.left - CHART_PAD;
    const frac = Math.min(1, Math.max(0, rel / innerW));
    return Math.round(frac * (rows.length - 1));
  };

  const hovered = hoverIdx !== null ? rows[hoverIdx] : null;
  // Clamp the tooltip's own horizontal position so it never overflows the card's left/right
  // edge for a hovered point right near either end.
  const tooltipLeftPct = hoverIdx !== null ? Math.min(88, Math.max(12, (hoverIdx / (rows.length - 1)) * 100)) : 0;

  return (
    <div style={{ border: '1px solid var(--border-soft)', borderRadius: 12, background: 'var(--bg-subtle)', padding: '10px 12px 8px', marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
        <span style={{ fontSize: 11.5, fontWeight: 700 }}>แนวโน้มยอดคงเหลือ</span>
        <span className="muted" style={{ fontSize: 11 }}>{periodLabel} · {nf(rows.length)} รายการ</span>
      </div>
      <div ref={wrapRef} style={{ position: 'relative', height: CHART_H }}>
        {hovered && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute', left: tooltipLeftPct + '%', transform: 'translateX(-50%)', top: -2,
              background: 'var(--ink)', color: 'var(--ink-soft)', borderRadius: 8, padding: '4px 8px',
              fontSize: 11, lineHeight: 1.4, whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 1, boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div>{thDate(hovered.ts)}</div>
            <div style={{ fontWeight: 800, color: tone }}>{nf(hovered.balance)} {unit}</div>
          </div>
        )}
        {width > 0 && (
          <svg
            width="100%"
            height={CHART_H}
            viewBox={`0 0 ${width} ${CHART_H}`}
            style={{ display: 'block', touchAction: 'none' }}
            onPointerMove={(e) => setHoverIdx(pointerToIndex(e.clientX))}
            onPointerLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={tone} stopOpacity={0.22} />
                <stop offset="100%" stopColor={tone} stopOpacity={0} />
              </linearGradient>
            </defs>
            <path d={areaPath} fill={`url(#${gradId})`} stroke="none" />
            <path d={linePath} fill="none" stroke={tone} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            {/* End point — always shown, unhovered, so the chart reads correctly even before
                any pointer interaction (a touch device may never "hover" at all). */}
            <circle cx={points[points.length - 1][0]} cy={points[points.length - 1][1]} r={3.5} fill={tone} stroke="var(--bg-card)" strokeWidth={1.5} />
            {hoverIdx !== null && (
              <>
                <line x1={points[hoverIdx][0]} x2={points[hoverIdx][0]} y1={CHART_PAD} y2={CHART_H - CHART_PAD} stroke="var(--border)" strokeWidth={1} />
                <circle cx={points[hoverIdx][0]} cy={points[hoverIdx][1]} r={4} fill={tone} stroke="var(--bg-card)" strokeWidth={1.5} />
              </>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

/** One period-total number, big and unambiguous — "how much moved" alongside "how much is
 * left now" (the live balance card above it). */
function SummaryTile({ label, value, unit, color }: { label: string; value: number; unit: string; color: string }) {
  return (
    <div style={{ background: 'var(--bg-subtle)', borderRadius: 10, padding: '9px 11px' }}>
      <div className="muted" style={{ fontSize: 11 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 800, color, lineHeight: 1.2 }}>{nf(value)} <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>{unit}</span></div>
    </div>
  );
}

function Th({ children, w, num }: { children?: ReactNode; w?: number; num?: boolean }) {
  return (
    <th style={{ width: w, textAlign: num ? 'right' : 'left', fontSize: 11, color: 'var(--muted)', fontWeight: 700, padding: '8px 10px', border: '1px solid var(--border-soft)' }}>{children}</th>
  );
}

function Td({ children, num, style }: { children?: ReactNode; num?: boolean; style?: CSSProperties }) {
  return (
    <td style={{ textAlign: num ? 'right' : 'left', fontSize: 12, padding: '7px 10px', border: '1px solid var(--border-soft)', ...style }}>{children}</td>
  );
}

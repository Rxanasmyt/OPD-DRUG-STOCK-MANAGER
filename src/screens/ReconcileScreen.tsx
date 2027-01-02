import { MedText } from '../components/SameName';
import { Glyph, iconText } from '../components/Glyph';
import { ATTACH_ACCEPT, warmReaders } from '../utils/attach';
import { AttachQueue } from '../components/AttachQueue';
import { CountWalk } from '../components/CountWalk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScreenIntro } from '../components/ScreenIntro';
import { useApp } from '../store/AppContext';
import { printCountSheet } from '../utils/print';
import { cancelledMoveIds } from '../utils/moveUndo';
import { isReversalReason } from '../utils/returnReasons';
import { isCutReversal } from '../utils/undoneCuts';
import { dayCut, dayStartOf, mergeRows } from '../utils/liveWindow';
import { getDocs } from '../store/repositories/serverRead';
import { queryTxsByDateRange } from '../store/repositories/txsRepo';
import { hosxpReadWarnings, missingReconcileDays, subToPairCount, countedAfterRange, countBatch, shelfShortages, binDisplayAll, summarizeCoveredRange, effectiveLastCoveredTo, wardOf, hosxpMissReasons, isRegularlyDispensed, liveReconcileRows, reconcileCoverage, reconcileHoles, crossingText, coveredTooLong, printedTooEarly, type ReconcileCoverage, priorLeftAfter, suggestMedsForFileName, diagnoseMiss, unusualDispense, weekdaysInRange, hosxpDateStatus, autoSkipReason, matchHosxpMed, isPlausibleCoveredDay } from '../store/selectors';
import { downloadCsv } from '../utils/csv';
import { thDateWithWeekday } from '../utils/format';
import { smartHosxpCoveredFrom } from '../store/AppContext';
import { nf, thDate, isoDate, thRangeLabelIso } from '../utils/format';
import { isWorkingDay } from '../utils/thaiHolidays';
import type { HosxpMatch, Med, MedId, ReconcileGapDay, ReconcileMonthDay, Tx } from '../types';
import { asMedId } from '../types';
import { Badge } from '../components/Badge';
import ReconcileCalendar, { ReconcileDayDetail } from './ReconcileCalendar';
import { MissDiagnosis } from './MissDiagnosis';
import { FileRowFixer } from './FileRowFixer';
import { FileSum, LEFT_OUT_WHY, ReconcileStepper, ReconcileStatusCard, ReconcileProgress, ReconcileResultCard, ShortfallList, type SumLine } from './ReconcileFlow';

// Real-world request: "ป้องกันการหลุดยาที่มีในระบบแต่ไม่ได้ถูกตัดจำนวนยา และป้องกันการหลุดวันที่
// ยังไม่ได้แนบไฟล์" — how far back fetchReconcileGaps (AppContext.tsx) looks every time this
// screen opens. 7 days: far enough to catch a missed day from a few days ago (a short staffing
// gap, a long weekend) while staying a cheap, bounded Firestore query every mount — not the
// unbounded full-history scan recomputeUsageStats/analyzeWeekdayUsage use for their own very
// different (admin-triggered, infrequent) purpose.
const RECONCILE_GAP_LOOKBACK_DAYS = 7;

const DAY = 24 * 60 * 60 * 1000;

// Shared with the retrospective "ฝั่งแอพ" panel below — same label/color convention as the
// live pre-commit miss-reasons panel (hosxpMissReasons' own render below), minus 'zero_qty'
// (never persisted to the audit log — see commitReconcile's own comment on why, AppContext.tsx).
const MISS_REASON_BADGE: Record<'not_in_file' | 'ambiguous', { label: string; color: string; bg: string }> = {
  not_in_file: { label: 'ไม่พบในไฟล์', color: 'var(--amber-ink)', bg: 'var(--amber-bg)' },
  ambiguous: { label: 'ต้องตรวจสอบ', color: 'var(--red)', bg: 'var(--red-bg)' },
};

const NO_SHORT: ReturnType<typeof shelfShortages> = new Map();
export default function ReconcileScreen() {
  const { state: now, userName, setHosxpDateConfirmed, discardHosxpFile, unresolveHosxpRow, fetchPriorReconcile, resolveHosxpRowsBulk, undoLastReconcile, dismissReconcileResult, attachFiles, nextHosxpFile, ignoreHosxpName, goCountFor, sub, setHosxpConfirmFuzzy, setHosxpCoveredFrom, setHosxpCoveredTo, commitReconcile, fetchReconcileGaps, fetchReconcileMonth, toast, go, setMedsFocusId } = useApp();
  // While a file is being deducted the shelf numbers change five times a second and this screen would work out every row again each time — on a slow phone that,
  // and not the network, was most of the wait. It keeps what it showed when the button was pressed; only the progress moves.
  const cutting = !!(now.busy['reconcile'] || now.busy['reconcile-undo']) && !!now.reconcileProgress;
  const still = useRef(now);
  if (!cutting) still.current = now;
  const state = cutting ? { ...still.current, busy: now.busy, reconcileProgress: now.reconcileProgress } : now;

  // Real-world request: "เพื่อนำไปสู่การแก้ไขปัญหายาที่อาจจะยังมีปัญหาครับ"/"สามารถเชื่อมโยงปัญหานั่น
  // ไปแก้ปัญหาจริงได้" — a miss-reasons row used to just explain what's wrong with no way to act
  // on it from here; this jumps straight to that med's own edit form in หน้าจัดการรายการยา (where
  // the "ชื่อที่ไฟล์ HOSxP อาจใช้เรียกยานี้" alias field and the real name itself both live),
  // reusing the exact same medsFocusId mechanism the QR-scan "ดูข้อมูลยา" flow already uses —
  // see MedsScreen.tsx's own "A QR scan...lands here with medsFocusId set" comment.
  const goFixMed = (medId: MedId) => { setMedsFocusId(medId); go('meds'); };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const medById = (id: string) => state.meds.find((x) => x.id === id);

  // Rows the pharmacist explicitly chose to skip (no drug to map to). Reset whenever a new file loads.
  const [skippedRows, setSkippedRows] = useState<Set<number>>(new Set());
  const [ackUnusual, setAckUnusual] = useState(false);
  useEffect(() => { setSkippedRows(new Set()); setAckUnusual(false); setTicked(new Set()); }, [state.hosxpRows?.length, state.hosxpFileInfo?.fingerprint]);

  // Real-world request: "ป้องกันการแนบไฟล์ผิดวัน หรือสามารถรู้ได้ว่าวันไหนที่ทำการแนบไฟล์ไปแล้ว
  // วันไหนยังไม่แนบ ตอนนี้ไม่รู้อะไรเลย" — gapDays below already answers this, but only AFTER its
  // own async fetchReconcileGaps() round trip resolves, and only for the last
  // RECONCILE_GAP_LOOKBACK_DAYS. This instead reads straight off state.txs (already loaded, no
  // extra Firestore read) for an instant, always-visible answer the moment this screen opens —
  // "ตัดยอดล่าสุดถึงวันที่เท่าไร" — before anyone's even attached a file yet. Same
  // lastReconcileCoveredToIso()/weekday-skip convention commitReconcile's own continuity check
  // and fetchReconcileGaps use (see their own doc comments, selectors.ts/AppContext.tsx).
  const lastCoveredTo = useMemo(() => effectiveLastCoveredTo(state.txs, state.lastReconcileFetched, state.reconcileAcks), [state.txs, state.lastReconcileFetched, state.reconcileAcks]);
  const missingWeekdaysSoFar = useMemo(() => (lastCoveredTo ? missingReconcileDays(lastCoveredTo, Date.now(), state.reconcileAcks).length : 0), [lastCoveredTo, state.reconcileAcks]);
  const behind = missingWeekdaysSoFar > 1 ? { tone: 'red', bg: 'var(--red-bg)', ink: 'var(--red)' } : isWorkingDay(isoDate(Date.now())) ? { tone: 'amber', bg: 'var(--amber-bg)', ink: 'var(--amber-ink)' } : { tone: 'green', bg: 'var(--green-tint)', ink: 'var(--green)' };

  // Bug fix: `before` used to read `med.floor` fresh off live app state for every row
  // independently — correct for the common case (one line per drug), but commitReconcile()
  // below processes rows SEQUENTIALLY, each via its own transaction that re-reads whatever the
  // PRECEDING row in this same batch just wrote. A HOSxP export with two lines that both match
  // the same drug (two package-size rows fuzzy-matching one med, or a genuine duplicate line)
  // used to show both rows against the same original floor — e.g. floor 100, two rows of
  // qty 10 and 5 both previewed as "100 → 90" — silently under-stating the real combined effect
  // (100 → 90 → 85) a pharmacist is about to confirm. Track a running per-med floor across this
  // preview's own rows, mirroring commitReconcile()'s real sequential behavior exactly, so the
  // second (and any later) row for the same med previews against what the first row actually
  // left behind.
  // Real-world request: "แนบไฟล์ไปแล้ว ยืนยันตัดจ่าย แต่เหมือนมีข้อผิดพลาด แล้วจะมีความมั่นใจได้
  // อย่างไรว่าจำนวนถูกตัดไปแล้วหรือยัง" — see state.hosxpAppliedRowIndexes' own doc comment
  // (types.ts) for the retry-safety mechanism this surfaces. A row already in that set was
  // committed for real in an EARLIER attempt on this same loaded file (a partial failure, now
  // safely resumable) — shown as done rather than fed back into the running before/after preview
  // below, which would otherwise visually suggest it's about to be deducted a SECOND time.
  const appliedRowSet = useMemo(() => new Set(state.hosxpAppliedRowIndexes || []), [state.hosxpAppliedRowIndexes]);
  // What the covered range already took, read from Firestore (the live txs window only holds the newest
  // 300 rows, so an earlier reconcile can have scrolled out of it). Falls back to the live window.
  const [fetchedPrior, setFetchedPrior] = useState<{ key: string; map: ReconcileCoverage } | null>(null);
  const priorKey = state.hosxpCoveredFrom + '|' + state.hosxpCoveredTo + '|' + (state.hosxpRows ? 1 : 0);
  useEffect(() => {
    if (!state.hosxpRows || !state.hosxpCoveredFrom || !state.hosxpCoveredTo) { setFetchedPrior(null); return; }
    let cancelled = false;
    fetchPriorReconcile(state.hosxpCoveredFrom, state.hosxpCoveredTo)
      .then((map) => { if (!cancelled) setFetchedPrior({ key: priorKey, map }); })
      .catch(() => { if (!cancelled) setFetchedPrior(null); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priorKey]);
  const liveCoverage = useMemo(() => reconcileCoverage(state.txs, state.hosxpCoveredFrom, state.hosxpCoveredTo), [state.txs, state.hosxpCoveredFrom, state.hosxpCoveredTo]);
  // Files that share a day with this one but reach outside it: those days would be taken twice (see reconcileCoverage).
  const crossing = fetchedPrior && fetchedPrior.key === priorKey ? fetchedPrior.map.crossing : liveCoverage.crossing;
  const reconcileRows = useMemo(() => {
    const running = new Map<string, number>();
    // Same range already reconciled → only the part above what it took is deducted (see commitReconcile).
    const prior = new Map(liveCoverage.byMed);
    if (fetchedPrior && fetchedPrior.key === priorKey) for (const [k, v] of fetchedPrior.map.byMed) prior.set(k, Math.max(prior.get(k) || 0, v));
    const priorLeft = priorLeftAfter(prior, state.hosxpRows || [], appliedRowSet); // the rows this run has finished no longer count as "taken before"
    return (state.hosxpRows || []).map((r, idx) => {
      const med = r.match.kind === 'exact' || r.match.kind === 'fuzzy' ? medById(r.match.medId) : undefined;
      if (appliedRowSet.has(idx)) {
        // med.floor already reflects this row's real deduction live — deliberately NOT seeded
        // into `running`, so the next row for the same med (if any, and if not itself already
        // applied) still starts from that real, already-reduced floor instead of double-counting.
        return { fileText: r.name, qty: r.qty, already: 0, due: 0, counted: false, match: r.match, med, before: med?.floor ?? 0, after: med?.floor ?? 0, applied: true };
      }
      const have = med ? priorLeft.get(med.id) || 0 : 0;
      const already = Math.min(have, r.qty);
      if (med && already > 0) priorLeft.set(med.id, have - already);
      // counted after the days this file covers → the shelf is left alone (see commitReconcile)
      const counted = !!med && r.qty > already && countedAfterRange(med.lastCountTs, state.hosxpCoveredTo);
      const due = counted ? 0 : r.qty - already;
      const before = med ? (running.has(med.id) ? running.get(med.id)! : med.floor) : 0;
      const after = med ? Math.max(0, before - due) : 0;
      if (med) running.set(med.id, after);
      return { fileText: r.name, qty: r.qty, already, due, counted, match: r.match, med, before, after, applied: false };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.hosxpRows, state.meds, state.txs, state.hosxpCoveredFrom, state.hosxpCoveredTo, appliedRowSet, fetchedPrior, priorKey]);
  const unmatchedFileNames = useMemo(() => reconcileRows.filter((r) => !r.med).map((r) => r.fileText), [reconcileRows]);
  // Every drug whose shelf (หน้างาน) holds less than the file says was dispensed, with how much substock could cover — the
  // usual cause is a refill taken from substock and never recorded. Rows of the same drug add up (the preview walks them in order).
  const shortfalls = useMemo(() => {
    const byMed = new Map<string, { med: Med; missing: number }>();
    for (const r of reconcileRows) {
      if (r.applied || !r.med) continue;
      const missing = r.due - r.before;
      if (missing <= 0) continue;
      const cur = byMed.get(r.med.id);
      if (cur) cur.missing += missing; else byMed.set(r.med.id, { med: r.med, missing });
    }
    const all = [...byMed.values()];
    const coverable = all.flatMap(({ med, missing }) => {
      // what is left in the back of a drug that is kept on the shelf only counts too; a lot past its expiry is never carried to the shelf
      const inSub = state.lots.reduce((n, l) => n + (l.medId === med.id && l.qty > 0 && !(l.exp && l.exp <= Date.now()) ? l.qty : 0), 0);
      // substock counted after those days: that count already left out what had been carried away, booking it now would take it off twice
      if (inSub <= 0 || countedAfterRange(med.lastSubCountTs, state.hosxpCoveredTo)) return [];
      const pack = med.packSize && med.packSize > 1 ? med.packSize : 1;
      return [{ medId: med.id, wanted: Math.min(inSub, Math.ceil(missing / pack) * pack) }];
    });
    return { count: all.length, coverable };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconcileRows, state.lots, state.hosxpCoveredTo]);
  // The shelf is deducted as far as it goes and counted afterwards. A refill made and never entered is booked with it only for the drugs somebody ticks: offered for
  // all of them on the main button, it was pressed for refills nobody had made, which took goods out of the substock that still lay there.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const late = shortfalls.coverable.filter((x) => ticked.has(x.medId)).map((x) => ({ medId: x.medId, qty: x.wanted }));
  const pairIds = useMemo(() => new Set<string>(state.reconcileResult ? subToPairCount(state.meds, state.txs, cancelledMoveIds(state.txs, isReversalReason), (id) => sub(id)).map((x) => x.med.id) : []), [state.reconcileResult, state.meds, state.txs, state.lots]); // eslint-disable-line react-hooks/exhaustive-deps
  const [walk, setWalk] = useState<string[] | null>(null), [walkLeft, setWalkLeft] = useState<string[]>([]); // counting what the file proved wrong, without leaving this screen
  const nextWalk = walkLeft.filter((id) => !walk?.includes(id) && (state.meds.find((m) => m.id === id)?.lastCountTs ?? 0) <= (state.reconcileResult?.at ?? 0));
  const [showAllMiss, setShowAllMiss] = useState(false);
  const appliedCount = reconcileRows.filter((r) => r.applied).length;
  const waiting = state.attachQueue.filter((q) => q.door === 'hosxp'), readingFile = state.attachBusy === 'hosxp';
  useEffect(() => { warmReaders('hosxp'); }, []);
  // the next day's file opens by itself once this one is off the screen; after a deduction its result is shown first, with the button to go on
  useEffect(() => { if (waiting.length && !state.hosxpRows?.length && !state.reconcileResult && !state.attachBusy) nextHosxpFile(); }, [waiting.length, state.hosxpRows, state.reconcileResult, state.attachBusy, nextHosxpFile]);
  // A resume (some rows done, some not) skips the same confirms commitReconcile() itself skips
  // for the identical reason — see its own isResuming doc comment (AppContext.tsx).
  const isResuming = appliedCount > 0 && appliedCount < reconcileRows.length;

  // Real-world request: "ต้องมีรายละเอียดบอกให้ชัดเจนเลยครับว่ายาในแอพตัวใดไม่ได้ถูกตัดจ่าย ต้องมี
  // เหตุผลกำกับ" — see hosxpMissReasons' own doc comment (selectors.ts) for the full design; runs
  // on this SAME file, before commit, so there's still something to fix.
  const missEntries = useMemo(() => hosxpMissReasons(state.meds, state.hosxpRows || []), [state.meds, state.hosxpRows]);

  // Unmatched rows ranked by quantity — a big one (e.g. a daily staple) must never be a quiet skip.
  // Rows that need no daily decision: drug switched off in the app, or an admin marked the name "not stock-tracked".
  const autoSkip = useMemo(() => {
    const m = new Map<number, 'inactive' | 'ignored' | 'unregistered'>();
    (state.hosxpRows || []).forEach((r, i) => { if (r.match.kind === 'none') { const why = autoSkipReason(state.meds, state.hosxpIgnoredNames, r.name); if (why) m.set(i, why); } });
    return m;
  }, [state.hosxpRows, state.meds, state.hosxpIgnoredNames]);
  const unmatchedBig = reconcileRows
    .map((r, i) => ({ ...r, i }))
    .filter((r) => (r.match.kind === 'none' || r.match.kind === 'ambiguous') && r.qty > 0 && !r.applied && !skippedRows.has(r.i) && !autoSkip.has(r.i))
    .sort((a, b) => b.qty - a.qty);
  const fuzzyCount = reconcileRows.filter((r) => r.match.kind === 'fuzzy').length;
  // Auto-skipped rows (drug off / not in the app) are not "จับคู่ไม่ได้" — they are expected and reported separately above.
  const skippedLines = reconcileRows.filter((r, i) => !r.med && !r.applied && r.qty > 0 && skippedRows.has(i) && !autoSkip.has(i));
  // Real-world explanation: "เช้าวันจันทร์จะตัดยอดหน้างานโดยแนบไฟล์ ของวันศุกร์ เสาร์และอาทิตย์ เป็น
  // จำนวน 3 วัน" — the old single boolean "confirm this covers 1 day" checkbox was factually
  // wrong every Monday. hosxpCoveredFrom/To now state the real range directly (see their own doc
  // comment, types.ts) — valid when both are set, from ≤ to, and the range doesn't reach into
  // today (today's own dispensing isn't in any file yet — see commitReconcile()'s own check).
  const todayIso = isoDate(Date.now());
  const coveredValid = !!state.hosxpCoveredFrom && !!state.hosxpCoveredTo && state.hosxpCoveredFrom <= state.hosxpCoveredTo && state.hosxpCoveredTo < todayIso && isPlausibleCoveredDay(state.hosxpCoveredFrom) && !coveredTooLong(state.hosxpCoveredFrom, state.hosxpCoveredTo);
  const daysCovered = coveredValid
    ? Math.round((new Date(state.hosxpCoveredTo + 'T00:00:00+07:00').getTime() - new Date(state.hosxpCoveredFrom + 'T00:00:00+07:00').getTime()) / DAY) + 1
    : 0;
  // Is the attached file provably the one due? (see hosxpDateCheck) — otherwise the pharmacist must pick + confirm.
  const dueYesterday = isoDate(Date.now() - DAY);
  const dueFrom = smartHosxpCoveredFrom(lastCoveredTo, dueYesterday);
  const holes = useMemo(() => reconcileHoles(state.hosxpSpans, state.txs, state.reconcileAcks, Date.now()), [state.hosxpSpans, state.txs, state.reconcileAcks]);
  const dateStatus = state.hosxpFileInfo ? hosxpDateStatus(state.hosxpFileInfo, state.hosxpCoveredFrom, state.hosxpCoveredTo, dueFrom, dueYesterday, holes) : 'verified';
  const shared = coveredValid && !isResuming && crossing.length ? crossingText(state.hosxpCoveredFrom, state.hosxpCoveredTo, crossing) : null;
  const dateBlocked = ((!!state.hosxpFileInfo && dateStatus !== 'verified') || !!shared) && !state.hosxpDateConfirmed && !isResuming; // a run that stopped halfway was confirmed when it began
  const rangeSummary = coveredValid ? summarizeCoveredRange({ fromIso: state.hosxpCoveredFrom, toIso: state.hosxpCoveredTo, lastCoveredTo, yesterdayIso: dueYesterday }) : null;
  const dueLabel = dueFrom === dueYesterday ? thDateWithWeekday(dueYesterday) : thDateWithWeekday(dueFrom) + ' – ' + thDateWithWeekday(dueYesterday);
  // Quantities far above what the drug normally moves over this period (wrong-range file, wrong unit, typo).
  const businessDays = weekdaysInRange(state.hosxpCoveredFrom, state.hosxpCoveredTo);
  const unusualByIdx = new Map<number, NonNullable<ReturnType<typeof unusualDispense>>>();
  reconcileRows.forEach((r, i) => {
    if (r.med && !r.applied) { const u = unusualDispense(r.med, r.qty - r.already, businessDays, daysCovered); if (u) unusualByIdx.set(i, u); }
  });
  const unusualCount = unusualByIdx.size;
  const unusualPending = ackUnusual ? 0 : unusualCount;
  const canCommit = reconcileRows.length > 0 && (fuzzyCount === 0 || state.hosxpConfirmFuzzy) && coveredValid && unmatchedBig.length === 0 && unusualPending === 0 && !dateBlocked;

  // ---- guided-flow summary (one status card, a stepper, only-what-needs-attention lists) ----
  const rowsWithIdx = reconcileRows.map((r, i) => ({ ...r, i }));
  const shortRows = rowsWithIdx.filter((r) => r.med && !r.applied && r.due > r.before);
  const matchedCount = reconcileRows.filter((r) => r.med).length;
  const alreadyCount = reconcileRows.filter((r) => r.med && r.already >= r.qty && r.qty > 0).length;
  const totalUnits = reconcileRows.reduce((a, r) => a + (r.med && !r.applied ? r.due : 0), 0);
  const fuzzyPending = state.hosxpConfirmFuzzy ? 0 : fuzzyCount;
  const needDecision = unmatchedBig.length + fuzzyPending;
  // Auto-skipped rows (drug off / not in the app) need no attention: they stay out of "ต้องดู" and appear under "ทั้งหมด".
  const todoIdx = new Set(rowsWithIdx.filter((r) => !r.applied && !autoSkip.has(r.i) && (r.match.kind === 'none' || r.match.kind === 'ambiguous' || r.match.kind === 'fuzzy' || unusualByIdx.has(r.i))).map((r) => r.i));
  const shortIdx = new Set(shortRows.map((r) => r.i));
  // What needs an answer first; then the shelves that hold less than the file (nothing to answer, but worth a count); the full list last.
  const [rowFilter, setRowFilter] = useState<'todo' | 'short' | 'all' | null>(null);
  const has = { todo: todoIdx.size, short: shortIdx.size, all: reconcileRows.length };
  const effectiveFilter: 'todo' | 'short' | 'all' = rowFilter && has[rowFilter] ? rowFilter : todoIdx.size ? 'todo' : shortIdx.size ? 'short' : 'all';
  const step: 1 | 2 | 3 | 4 = state.busy['reconcile'] ? 4 : reconcileRows.length === 0 ? 1 : needDecision > 0 ? 2 : 3;
  const ready = reconcileRows.length > 0 && canCommit;
  const nothingDue = !!lastCoveredTo && missingWeekdaysSoFar === 0;
  const [editRange, setEditRange] = useState(false);
  const fileRange = state.hosxpFileInfo?.dateRange ?? null;
  const tooEarly = !!state.hosxpFileInfo && !isResuming && printedTooEarly(state.hosxpFileInfo, state.hosxpCoveredTo);
  const fileHasToday = !!fileRange && fileRange.to >= todayIso;
  const dateTitle = shared?.title ?? (fileHasToday ? 'ไฟล์นี้รวมวันนี้ด้วย' : tooEarly ? 'รายงานนี้พิมพ์ก่อนหมดวัน' : undefined);
  const rangeMatchesFile = !!fileRange && fileRange.from === state.hosxpCoveredFrom && fileRange.to === state.hosxpCoveredTo;
  const showRangePickers = editRange || (!!state.hosxpFileInfo ? dateStatus !== 'verified' : !rangeMatchesFile);
  // Unmatched rows whose single best suggestion passes every safety check → one-tap "accept all".
  const safePairs = useMemo(() => unmatchedBig.flatMap((r) => {
    const sg = suggestMedsForFileName(state.meds, r.fileText, 3);
    const safe = sg.filter((x) => x.diff.safe);
    return safe.length === 1 && sg[0] === safe[0] ? [{ idx: r.i, medId: safe[0].med.id }] : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [unmatchedBig.map((r) => r.i).join(','), state.meds]);
  // Only the "not in file" meds that deserve a human look; the many that were most likely just not
  // dispensed today are folded into one calm count line.
  const askedKey = unmatchedBig.map((r) => r.fileText).join('\n');
  const missView = useMemo(() => {
    const asked = askedKey.split('\n');
    const worth: typeof missEntries = [];
    let normal = 0;
    for (const e of missEntries) {
      if (e.reason.kind === 'zero_qty') { normal++; continue; }
      if (e.reason.kind === 'ambiguous') { worth.push(e); continue; }
      const d = diagnoseMiss(e.med, unmatchedFileNames, state.meds);
      if (d.verdict === 'likely_no_dispense') normal++;
      // Already being asked about in the list above ("คือยาตัวไหนในแอป?"): the same question is not put twice.
      else if (!(d.candidates.length && d.candidates.every((c) => asked.includes(c.fileName)))) worth.push(e);
    }
    return { worth, normal };
  }, [missEntries, unmatchedFileNames, state.meds, askedKey]);
  const scrollToFix = () => document.getElementById('reconcile-fix-area')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // "ยาที่หลุดบ่อย" — aggregates commitReconcile()'s own 'hosxp_unmatched' audit entries (see
  // its doc comment, AppContext.tsx) across whatever's in the currently-loaded audit log
  // (capped 300, newest first — same window every other audit-derived view in this app already
  // works from). A name that fails to match every single day is easy to miss as "just another
  // skip" in the moment; tallied up over time it's obviously worth fixing (renaming the med, or
  // adding the HOSxP spelling as the med's own name) instead of re-discovering it each morning.
  const unmatchedFreq = useMemo(() => {
    const counts = new Map<string, { count: number; lastTs: number }>();
    for (const e of state.authLog) {
      if (e.type !== 'hosxp_unmatched') continue;
      const names = (e.note.split('\n')[1] || '').split(' | ').map((s) => s.trim()).filter(Boolean);
      for (const name of names) {
        const cur = counts.get(name);
        if (cur) { cur.count++; if (e.ts > cur.lastTs) cur.lastTs = e.ts; } else counts.set(name, { count: 1, lastTs: e.ts });
      }
    }
    // A name that has been dealt with since (added to a drug, or set to be skipped every day) is no longer one to look into, and took the place of one that is.
    const sorted = Array.from(counts.entries()).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.count - a.count || b.lastTs - a.lastTs);
    const open: typeof sorted = [];
    for (const u of sorted) {
      if (open.length >= 10) break;
      if (matchHosxpMed(state.meds, u.name).kind === 'none' && !autoSkipReason(state.meds, state.hosxpIgnoredNames, u.name)) open.push(u);
    }
    return open;
  }, [state.authLog, state.meds, state.hosxpIgnoredNames]);

  // The OTHER direction from unmatchedFreq above — a med THIS APP carries that regularly
  // dispenses but kept getting no deduction, WITH the specific reason, aggregated across
  // recent commitReconcile() runs' own 'hosxp_miss_reasons' audit entries (see that function's
  // doc comment, AppContext.tsx, for the exact note format this parses). Only exists from the
  // moment that logging shipped onward — a run from before it existed simply isn't in this
  // count, same "audit log is the only history, nothing retroactive" limit every other
  // audit-derived view in this app already has.
  const missReasonFreq = useMemo(() => {
    const counts = new Map<string, { name: string; reason: 'not_in_file' | 'ambiguous'; count: number; lastTs: number }>();
    for (const e of state.authLog) {
      if (e.type !== 'hosxp_miss_reasons') continue;
      const entries = (e.note.split('\n')[1] || '').split(' | ').map((s) => s.trim()).filter(Boolean);
      for (const entry of entries) {
        const m = /^\[(not_in_file|ambiguous)\]\s*(.+)$/.exec(entry);
        if (!m) continue;
        const reason = m[1] as 'not_in_file' | 'ambiguous';
        const name = m[2];
        const key = reason + '::' + name;
        const cur = counts.get(key);
        if (cur) { cur.count++; if (e.ts > cur.lastTs) cur.lastTs = e.ts; } else counts.set(key, { name, reason, count: 1, lastTs: e.ts });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || b.lastTs - a.lastTs).slice(0, 10);
  }, [state.authLog]);

  // File names that matched no med in recent runs (from the 'hosxp_unmatched' audit entries) —
  // the pool MissDiagnosis compares a missed med against, so "ไม่พบในไฟล์" can be explained as
  // either "the file spells it differently (here's how)" or "nothing resembles it".
  const recentUnmatchedNames = useMemo(() => {
    const out: string[] = [];
    const seenN = new Set<string>();
    for (const e of state.authLog) {
      if (e.type !== 'hosxp_unmatched') continue;
      for (const n of (e.note.split('\n')[1] || '').split(' | ').map((x) => x.trim()).filter(Boolean)) {
        if (!seenN.has(n)) { seenN.add(n); out.push(n); }
      }
    }
    return out;
  }, [state.authLog]);

  // Real-world request: "ตรวจสอบว่าไหนที่ยังไม่ถูกตัดจำนวนยาที่ใช้ เนื่องจากอาจเกิดจากความผิดพลาด
  // ของไฟล์ที่ดึงข้อมูลมาไม่หมด หรือจำนวนยาที่ใช้เป็น 0 จริง" — the "ยาที่หลุดบ่อย" panel above only
  // covers a row that WAS in a HOSxP file but failed to match a med by name; it says nothing
  // about a drug that's genuinely regularly dispensed but missing from the file ENTIRELY (no row
  // at all — the exact "file didn't pull complete data" risk being asked about), which no
  // existing view surfaces. Finds the most recent calendar day any reconcile_hosxp tx landed
  // (state.txs, same capped-300-newest window every other audit-derived view here already
  // works from — see unmatchedFreq above), collects which meds got a deduction that day, and
  // diffs that against every active med with a real, regular usage history (used30 > 0) — a
  // formulary has plenty of genuinely-rare drugs that go days without being dispensed at all,
  // so limiting to used30 > 0 keeps this focused on "this one normally moves and didn't" instead
  // of listing half the formulary every single day.
  // The file's rows may have been pushed out of the live list by a day of counting, and drugs that HAD been deducted
  // would have been listed): that day is read whole first, and until then nothing is claimed.
  const lastFileDay = useMemo(() => state.txs.reduce((a, t) => (t.type === 'reconcile_hosxp' && !isCutReversal(t) ? Math.max(a, dayStartOf(t.ts)) : a), 0), [state.txs]);
  const [restOfDay, setRestOfDay] = useState<{ day: number; rows: readonly Tx[] } | null>(null);
  const mustRead = lastFileDay > 0 && dayCut(state.txs, lastFileDay, Date.now()) && restOfDay?.day !== lastFileDay;
  useEffect(() => {
    if (!mustRead) return;
    let live = true;
    getDocs(queryTxsByDateRange(lastFileDay, lastFileDay + 86400000 - 1)).then((s) => { if (live) setRestOfDay({ day: lastFileDay, rows: s.docs.map((d) => ({ ...(d.data() as Omit<Tx, 'id'>), id: d.id }) as Tx) }); })
      .catch(() => { /* offline: the list is not shown */ });
    return () => { live = false; };
  }, [mustRead, lastFileDay]);
  const notDeductedLatestDay = useMemo(() => {
    if (!lastFileDay || mustRead) return null;
    const rows = restOfDay?.day === lastFileDay ? mergeRows(state.txs, restOfDay.rows) : state.txs;
    const deductedIds = new Set(liveReconcileRows(rows).flatMap((t) => (t.medId && dayStartOf(t.ts) === lastFileDay ? [t.medId as string] : [])));
    if (!deductedIds.size) return null; // that day's file was taken back
    // isRegularlyDispensed() (selectors.ts), not the old plain `used30 > 0` — see its own doc
    // comment on why: a drug kept for rare emergency use was flooding this exact panel with
    // false positives.
    const missing = state.meds
      .filter((m) => m.active && isRegularlyDispensed(m) && !deductedIds.has(m.id))
      .sort((a, b) => b.used30 - a.used30);
    return { dayLabel: thDate(lastFileDay), missing };
  }, [state.txs, state.meds, lastFileDay, mustRead, restOfDay]);

  // Real-world request: "ป้องกันการหลุดยาที่มีในระบบแต่ไม่ได้ถูกตัดจำนวนยา และป้องกันการหลุดวันที่
  // ยังไม่ได้แนบไฟล์ เพื่อป้องกันจำนวนยาในระบบไม่ตรงกับจำนวนยาที่ใช้ยาจริง" — notDeductedLatestDay
  // above only ever checks the single MOST RECENT day with any reconcile_hosxp tx, so a day
  // skipped entirely (the file never attached — the exact risk being asked about) becomes
  // invisible the moment the next day's file IS attached. This instead scans the whole last
  // RECONCILE_GAP_LOOKBACK_DAYS window independently of whatever's loaded in hosxpRows above —
  // see fetchReconcileGaps' own doc comment (AppContext.tsx) for exactly what it flags.
  const [gapDays, setGapDays] = useState<ReconcileGapDay[] | null>(null);
  const gapReqId = useRef(0);
  // Tap a flagged day to see, per med, WHY it wasn't deducted (same detail as the calendar below).
  // Loaded lazily for that day's month and cached for the life of this list, so reopening is free.
  const [openGap, setOpenGap] = useState<string | null>(null);
  const [gapDetail, setGapDetail] = useState<Record<string, ReconcileMonthDay | 'loading' | 'error'>>({});
  const toggleGap = (dateIso: string) => {
    if (openGap === dateIso) { setOpenGap(null); return; }
    setOpenGap(dateIso);
    if (gapDetail[dateIso] && gapDetail[dateIso] !== 'error') return;
    setGapDetail((g) => ({ ...g, [dateIso]: 'loading' }));
    fetchReconcileMonth(dateIso.slice(0, 7)).then((month) => {
      setGapDetail((g) => {
        const next = { ...g };
        for (const d of month) if (d.dateIso === dateIso || next[d.dateIso] === undefined) next[d.dateIso] = d;
        if (!month.some((d) => d.dateIso === dateIso)) next[dateIso] = 'error';
        return next;
      });
    }).catch(() => setGapDetail((g) => ({ ...g, [dateIso]: 'error' })));
  };
  useEffect(() => {
    // Skip while a commit is mid-flight — refetches once state.busy['reconcile'] goes back to
    // false below, so the panel reflects what the commit that just ran actually wrote instead of
    // going stale until this screen is left and reopened.
    if (state.busy['reconcile']) return;
    const reqId = ++gapReqId.current;
    fetchReconcileGaps(RECONCILE_GAP_LOOKBACK_DAYS).then((days) => {
      if (reqId !== gapReqId.current) return;
      // The expanded per-med detail was computed from the previous commit's data — drop it.
      setGapDetail({});
      setOpenGap(null);
      setGapDays(days);
    }).catch((e) => {
      if (reqId !== gapReqId.current) return;
      toast((e as Error)?.message || 'ตรวจสอบวันที่ขาดการตัดยอดไม่สำเร็จ');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.busy['reconcile']]);

  // The deduction ends at the bottom of a long list; its result is at the top.
  const doneAt = state.reconcileResult?.at;
  useEffect(() => { if (doneAt) document.querySelector('[data-testid=reconcile-result]')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }, [doneAt]);

  const discardFile = async () => {
    const hasDecisions = skippedRows.size > 0 || ackUnusual || state.hosxpConfirmFuzzy || state.hosxpDateConfirmed || (state.hosxpRows || []).some((r) => r.prevMatch);
    await discardHosxpFile(hasDecisions);
  };

  // One row per file line (what it matched, or exactly why not), then the app drugs absent from the file.
  const exportMatchCsv = async () => {
    const statusOf = (r: (typeof reconcileRows)[number], i: number) => r.applied ? 'ตัดแล้ว' : skippedRows.has(i) ? 'ข้ามโดยผู้ใช้'
      : r.match.kind === 'exact' ? 'จับคู่ตรง' : r.match.kind === 'fuzzy' ? 'จับคู่ใกล้เคียง (ต้องยืนยัน)' : r.match.kind === 'ambiguous' ? 'กำกวม (ตรงหลายรายการ)' : 'จับคู่ไม่ได้';
    const rows: (string | number)[][] = [['แถว', 'ชื่อในไฟล์', 'จำนวนในไฟล์', 'สถานะ', 'ยาในแอพที่จับคู่', 'เคยตัดแล้ว', 'จะตัดเพิ่ม', 'ยอดหน้างานก่อน', 'ยอดหลังตัด', 'หมายเหตุ/เหตุผล']];
    reconcileRows.forEach((r, i) => {
      const notes: string[] = [];
      if (r.match.kind === 'none') {
        const sg = suggestMedsForFileName(state.meds, r.fileText, 1)[0];
        notes.push(sg ? 'คล้าย "' + sg.med.name + '" ' + Math.round(sg.diff.score * 100) + '%' + (sg.diff.onlyInApp.length ? ' · แอพมีแต่: ' + sg.diff.onlyInApp.join(' ') : '') + (sg.diff.onlyInFile.length ? ' · ไฟล์มีแต่: ' + sg.diff.onlyInFile.join(' ') : '') + (sg.diff.numbers === 'differs' ? ' · ความแรงต่าง' : sg.diff.safe ? ' · ปลอดภัยที่จะยอมรับ' : '') : 'ไม่มียาที่คล้าย');
      }
      if (r.match.kind === 'ambiguous') notes.push('ตรงกับ: ' + r.match.candidateIds.map((id) => medById(id)?.name || id).join(' | '));
      const u = unusualByIdx.get(i);
      if (u) notes.push(u.kind === 'no_history' ? 'ผิดปกติ: ไม่มีประวัติการใช้' : 'ผิดปกติ: สูงกว่าปกติ ~' + Math.round(u.ratio) + ' เท่า');
      if (r.med && !r.applied && r.due > r.before) notes.push('ยอดหน้างานไม่พอ');
      if (r.counted) notes.push('นับหลังช่วงนี้แล้ว ไม่ตัดซ้ำ');
      if (!Number.isInteger(r.qty)) notes.push('จำนวนมีเศษทศนิยม');
      rows.push([i + 1, r.fileText, r.qty, statusOf(r, i), r.med?.name ?? '', r.already, r.med && !r.applied ? r.due : 0, r.med ? r.before : '', r.med ? r.after : '', notes.join(' ; ')]);
    });
    rows.push([], ['ยาในแอพที่ปกติจ่ายแต่ไม่พบในไฟล์', 'เหตุผล', 'วินิจฉัย', 'จ่ายกี่วันใน 30 วัน']);
    for (const e of missEntries) {
      const d = e.reason.kind === 'not_in_file' ? diagnoseMiss(e.med, unmatchedFileNames, state.meds) : null;
      rows.push([e.med.name, e.reason.kind === 'zero_qty' ? 'ไฟล์ระบุจำนวน 0' : e.reason.kind === 'ambiguous' ? 'ชื่อกำกวม' : 'ไม่พบในไฟล์', d ? d.verdict : '', e.med.dispenseDays30 ?? '']);
    }
    const name = 'hosxp-match-' + (state.hosxpCoveredFrom || 'file') + (state.hosxpCoveredTo && state.hosxpCoveredTo !== state.hosxpCoveredFrom ? '_' + state.hosxpCoveredTo : '') + '.csv';
    const outcome = await downloadCsv(rows, name);
    toast(outcome === 'saved' ? 'ดาวน์โหลดผลการจับคู่แล้ว (' + name + ')' : outcome === 'declined' ? 'ยกเลิกการดาวน์โหลด' : 'ดาวน์โหลดไม่ได้บนอุปกรณ์นี้');
  };

  // A Monday file covers Friday to Sunday, so the days are always a range; it is right by itself nearly every time and shown only when it must be chosen.
  const rangePickers = showRangePickers && (
          <div style={{ background: 'var(--amber-bg)', border: '1px solid var(--amber)', borderRadius: 10, padding: '11px 12px', marginBottom: 12 }}>
            <div style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--amber-ink)', fontWeight: 600, marginBottom: 8 }}>ไฟล์/ข้อมูลนี้ครอบคลุมยอดจ่ายยาวันที่เท่าไรบ้าง?</div>
            <div className="grid-2" style={{ marginBottom: 6 }}>
              <label>
                <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>จากวันที่</span>
                <input type="date" value={state.hosxpCoveredFrom} max={isoDate(Date.now() - DAY)} onChange={(e) => setHosxpCoveredFrom(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 16, minHeight: 40 }} />
              </label>
              <label>
                <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>ถึงวันที่</span>
                <input type="date" value={state.hosxpCoveredTo} max={isoDate(Date.now() - DAY)} onChange={(e) => setHosxpCoveredTo(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 16, minHeight: 40 }} />
              </label>
            </div>
            <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--amber-ink)' }}>
              {coveredValid ? 'รวม ' + daysCovered + ' วัน' + (daysCovered > 1 ? ' — เช่น กรณีตัดยอดเช้าวันจันทร์หลังวันหยุดสุดสัปดาห์' : '') : 'ระบุช่วงวันที่ให้ครบ (ถึงวันที่ต้องไม่ใช่วันนี้ และไม่ยาวเกิน 2 เดือน)'}
            </div>
            {state.hosxpFileInfo && dateStatus !== 'verified' && !shared && (
              <div style={{ marginTop: 9 }}>
                <button type="button" data-testid="use-due-range" onClick={() => { setHosxpCoveredFrom(dueFrom); setHosxpCoveredTo(dueYesterday); }} style={{ border: '1px solid var(--amber)', background: 'transparent', color: 'var(--amber-ink)', borderRadius: 999, padding: '7px 12px', fontSize: 12, fontWeight: 700, minHeight: 38, marginBottom: 8 }}>
                  ใช้วันที่ที่ควรตัด: {dueLabel}
                </button>
                <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', cursor: coveredValid ? 'pointer' : 'not-allowed', opacity: coveredValid ? 1 : 0.55 }}>
                  <input type="checkbox" data-testid="ack-date" disabled={!coveredValid} checked={state.hosxpDateConfirmed} onChange={(e) => setHosxpDateConfirmed(e.target.checked)} style={{ marginTop: 2, flex: 'none', width: 18, height: 18 }} />
                  <span style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--amber-ink)', fontWeight: 600 }}>
                    ยืนยันว่าไฟล์นี้เป็นข้อมูลการจ่ายยาของวันที่ {coveredValid ? (state.hosxpCoveredFrom === state.hosxpCoveredTo ? thDateWithWeekday(state.hosxpCoveredFrom) : thDateWithWeekday(state.hosxpCoveredFrom) + ' – ' + thDateWithWeekday(state.hosxpCoveredTo)) : '(เลือกวันที่ก่อน)'} จริง
                  </span>
                </label>
              </div>
            )}
          </div>
  );

  return (
    <div className="work-screen work-screen--glass" style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      <ScreenIntro icon="🔃" title={<>แนบไฟล์ HOSxP ของ<b>เมื่อวาน</b> → ตัดยอดหน้างานตามที่จ่ายจริง</>}>
        วิธีหลักในการตัดยอดหน้างาน — ใช้เป็นประจำทุกวัน เร็วกว่าการนับสต็อกจริง แนบไฟล์รายงานการใช้ยาจาก HOSxP (.xls/.xlsx) ของ<b>เมื่อวาน</b>โดยตรง (ถ้าเป็นเช้าวันจันทร์หลังวันหยุดสุดสัปดาห์ ครอบคลุมศุกร์-เสาร์-อาทิตย์ได้ตามจริง — ระบุช่วงวันที่ด้านล่างให้ตรง) — ระบบจะตัดยอดหน้างานให้ตรงกับที่จ่ายจริงโดยตรง
      </ScreenIntro>

      {reconcileRows.length > 0 || state.reconcileResult ? null : lastCoveredTo ? (
        missingWeekdaysSoFar > 0 ? (
          // one day outstanding is the ordinary state of every morning: only two or more are late, as on the home screen
          <div data-testid="covered-banner" data-tone={behind.tone} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 13px', background: behind.bg, borderRadius: 10, marginBottom: 12 }}>
            <span style={{ fontSize: 13 }}>{iconText(behind.tone === 'red' ? '⚠' : '📅')}</span>
            <span style={{ fontSize: 12.5, color: behind.ink, fontWeight: 600, lineHeight: 1.5 }}>
              ตัดยอด HOSxP ล่าสุดถึงวันที่ {thDate(new Date(lastCoveredTo + 'T00:00:00+07:00').getTime())} — {behind.tone === 'green' ? 'วันนี้วันหยุด แนบไฟล์ถัดไปวันทำการหน้าได้' : 'ค้างอีก ' + missingWeekdaysSoFar + ' วันทำการ'}
            </span>
          </div>
        ) : holes.length > 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 13px', background: 'var(--amber-bg)', borderRadius: 10, marginBottom: 12 }} data-testid="holes-banner">
            <span style={{ fontSize: 13 }}>{iconText('⚠')}</span>
            <span style={{ fontSize: 12.5, color: 'var(--amber-ink)', fontWeight: 600, lineHeight: 1.5 }}>ตัดยอด HOSxP ถึงวันที่ {thDate(new Date(lastCoveredTo + 'T00:00:00+07:00').getTime())} แล้ว แต่ยังขาดไฟล์ของ {holes.map((h) => thRangeLabelIso(h.from, h.to)).join(' และ ')}</span>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 13px', background: 'var(--green-tint)', borderRadius: 10, marginBottom: 12 }}>
            <span style={{ fontSize: 13 }}>✓</span>
            <span style={{ fontSize: 12.5, color: 'var(--green)', fontWeight: 600 }}>ตัดยอด HOSxP ล่าสุดถึงวันที่ {thDate(new Date(lastCoveredTo + 'T00:00:00+07:00').getTime())} — ล่าสุดเท่าที่ควรแล้ว</span>
          </div>
        )
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 13px', background: 'var(--amber-bg)', borderRadius: 10, marginBottom: 12 }}>
          <span style={{ fontSize: 13 }}>{iconText('ℹ')}</span>
          <span style={{ fontSize: 12.5, color: 'var(--amber-ink)', fontWeight: 600 }}>ยังไม่มีประวัติการตัดยอด HOSxP ในระบบนี้เลย</span>
        </div>
      )}

      <ReconcileStepper step={step} onStep={(n) => {
        if (n === 1) void discardFile();
        else if (n === 2) { setRowFilter(null); scrollToFix(); }
        else document.getElementById('reconcile-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }} />
      {(() => {
        const res = state.reconcileResult;
        if (!res || (res.todo && state.busy['reconcile'])) return null;
        // one of the two devices has to give its file back; once the other one did, nothing is left to do here
        const givenBack = (f: { from: string; to: string }) => state.txs.some((t) => t.type === 'reconcile_hosxp' && t.coveredFrom === f.from && t.coveredTo === f.to && t.ts > res.at && (t.reportedQty ?? -t.qty) < 0);
        const card = (
          <ReconcileResultCard raced={!!res.raced?.files.some((f) => !givenBack(f))} result={res}  busy={!!state.busy['reconcile-undo']} progress={state.busy['reconcile-undo'] ? state.reconcileProgress : null} onUndo={() => void undoLastReconcile()} onDismiss={dismissReconcileResult}
            next={(
              <div className="rc-next" data-testid="reconcile-next">
                <span>ขั้นต่อไป</span>
                {waiting.length > 0
                  ? <button type="button" className="btn-primary" data-testid="next-file" onClick={nextHosxpFile}>ไฟล์ถัดไป{waiting.length > 1 ? ' (รอ ' + nf(waiting.length) + ')' : ''} →</button>
                  : <button type="button" className="btn-primary" onClick={() => go('transfer')}>เติมหน้างาน →</button>}
                <button type="button" onClick={() => go('home')}>กลับหน้าหลัก</button>
              </div>
            )}
            shortfall={(
              <ShortfallList
                result={res} countedAt={(id) => state.meds.find((m) => m.id === id)?.lastCountTs ?? 0} onCount={(id, todo) => { setWalkLeft(todo); setWalk([id]); }} pairs={pairIds} onCountSub={(id) => goCountFor(asMedId(id), 'sub')} onWalk={(ids) => { setWalkLeft(ids); setWalk(countBatch(state.meds, ids)); }}
                onPrint={(ids) => {
                  const rows = ids.flatMap((id) => { const m = state.meds.find((x) => x.id === id); return m ? [{ bin: binDisplayAll(m), name: m.name, unit: m.unit, packSize: m.packSize, note: 'ตัดยอดแล้วชั้นไม่พอ' }] : []; });
                  if (!printCountSheet(rows, { place: 'หน้างาน (ชั้นจ่ายยา)', printedBy: userName() })) toast('เปิดหน้าพิมพ์ไม่ได้ — อนุญาตป๊อปอัปของเว็บนี้ในเบราว์เซอร์แล้วลองใหม่');
                }}
              />
            )}
          />
        );
        // The next file is on the screen: what the last one did steps back to one line (it stood above the new file, a screen and a half tall), undo included.
        return reconcileRows.length > 0 && !res.todo ? <details className="rc-old" data-testid="earlier-result"><summary>ไฟล์ก่อนหน้า {thRangeLabelIso(res.from, res.to)} · ตัดแล้ว {nf(res.entries.length)} รายการ</summary>{card}</details> : card;
      })()}

      <CountWalk ids={walk} shortages={walk ? shelfShortages(state.meds, state.txs) : NO_SHORT} onClose={() => setWalk(null)} onMore={nextWalk.length > 0 ? () => { setWalkLeft(nextWalk); setWalk(countBatch(state.meds, nextWalk)); } : null} />
      <AttachQueue door="hosxp" />
      <input
        ref={fileInputRef}
        type="file"
        accept={ATTACH_ACCEPT} multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void attachFiles([...(e.target.files ?? [])], { replace: true });
          e.target.value = '';
        }}
      />
      {waiting.length > 0 && state.reconcileResult && reconcileRows.length === 0 ? null : !state.hosxpFileInfo && reconcileRows.length === 0 ? (
        <button type="button" className="rc-drop" data-busy={readingFile ? '1' : undefined} disabled={readingFile} data-over={dragOver ? '1' : '0'} data-small={nothingDue ? '1' : '0'} data-testid="hosxp-dropzone"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(false); void attachFiles([...(e.dataTransfer?.files ?? [])]); }}>
          <span className="rc-drop-icon" aria-hidden="true"><Glyph e="📎" size={30} /></span>
          <div className="rc-drop-title">{readingFile ? 'กำลังอ่านไฟล์…' : nothingDue ? (holes[0] ? 'แนบไฟล์ HOSxP ของ ' + thRangeLabelIso(holes[0].from, holes[0].to) + ' ที่ยังขาด' : 'แนบไฟล์อื่นเพิ่ม') : 'แนบไฟล์ HOSxP ของ ' + dueLabel}</div>
          <div className="rc-drop-hint">แตะเพื่อเลือก หรือลากมาวางตรงไหนก็ได้ · เลือกหลายวันพร้อมกันได้ · .xls / .xlsx / .csv<br />ระบบตรวจวันที่ ชื่อยา และตัวเลขให้ก่อนตัดยอดทุกครั้ง</div>
        </button>
      ) : (
        <div className="rc-attach-compact" data-testid="hosxp-attach-compact"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); void attachFiles([...(e.dataTransfer?.files ?? [])]); }}>
          <Glyph e="📎" size={22} />
          <span className="clip1" style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 700 }}>{state.hosxpFileInfo?.name ?? 'ข้อมูลที่วางไว้'}</span>
          {!cutting && <>
          <button type="button" onClick={() => fileInputRef.current?.click()} style={{ flex: 'none', border: 0, background: 'transparent', fontSize: 12, fontWeight: 700, color: 'var(--green)', minHeight: 40, padding: '0 6px' }}>เปลี่ยนไฟล์</button>
          <button type="button" data-testid="hosxp-discard" onClick={() => void discardFile()} style={{ flex: 'none', border: '1px solid var(--red)', background: 'transparent', fontSize: 12, fontWeight: 700, color: 'var(--red)', borderRadius: 9, minHeight: 40, padding: '0 10px' }}>{iconText('🗑 ลบไฟล์')}</button>
          </>}
        </div>
      )}

      {reconcileRows.length > 0 && (() => {
        const fi = state.hosxpFileInfo;
        const lines: SumLine[] = [
          { key: 'cut', label: '✓ จะตัดยอด', rows: reconcileRows.filter((r) => r.med && !r.applied && r.already < r.qty).length, units: reconcileRows.reduce((n, r) => n + (r.med && !r.applied ? r.qty - r.already : 0), 0), tone: 'cut' },
          { key: 'applied', label: '✓ ตัดไปแล้วรอบก่อน', rows: appliedCount, units: reconcileRows.reduce((n, r) => n + (r.applied ? r.qty : 0), 0), tone: 'done' },
          { key: 'done', label: 'เคยตัดแล้ว ไม่ตัดซ้ำ', rows: alreadyCount, units: reconcileRows.reduce((n, r) => n + (r.med && !r.applied ? r.already : 0), 0), tone: 'done' },
          { key: 'left', testid: 'auto-skip-summary', label: 'ไม่ตัด — ยาที่ไม่ได้ตามสต็อก', rows: autoSkip.size, units: [...autoSkip.keys()].reduce((n, i) => n + (reconcileRows[i]?.qty || 0), 0), tone: 'left', items: [...autoSkip].map(([i, why]) => ({ name: reconcileRows[i]!.fileText, qty: reconcileRows[i]!.qty, why: LEFT_OUT_WHY[why] })) },
          { key: 'skipped', label: 'ข้าม — กดข้ามเอง', rows: skippedLines.length, units: skippedLines.reduce((n, r) => n + r.qty, 0), tone: 'left', items: skippedLines.map((r) => ({ name: r.fileText, qty: r.qty })) },
          { key: 'todo', testid: 'unmatched-big-warning', label: 'ยังจับคู่กับยาในแอปไม่ได้', rows: unmatchedBig.length, units: unmatchedBig.reduce((n, r) => n + r.qty, 0), tone: 'todo', items: unmatchedBig.map((r) => ({ name: r.fileText, qty: r.qty })) },
          { key: 'zero', label: 'จำนวน 0', rows: reconcileRows.filter((r, i) => r.qty <= 0 && !r.applied && !autoSkip.has(i)).length, units: 0, tone: 'done' },
        ];
        return (
          !isResuming && <ReconcileStatusCard needDecision={needDecision} ready={ready} onGoFix={scrollToFix} unusualPending={unusualPending} cutting={cutting} dateBlocked={dateBlocked} dateTitle={dateTitle} warnings={fi ? hosxpReadWarnings(fi) : []}
            date={(
              <span data-testid="date-line">
                {coveredValid ? <>ยาที่จ่าย <b>{thRangeLabelIso(state.hosxpCoveredFrom, state.hosxpCoveredTo)}</b>{state.hosxpCoveredFrom === state.hosxpCoveredTo ? ' ' + (/\(.*\)/.exec(thDateWithWeekday(state.hosxpCoveredFrom))?.[0] ?? '') : ''}{rangeSummary && rangeSummary.days > 1 ? ' (' + rangeSummary.days + ' วัน · ' + rangeSummary.workdays + ' วันทำการ)' : ''}</> : 'ยังไม่ได้เลือกวันที่'}
                {fi && (dateStatus === 'verified' ? (fileRange ? ' · ตรงกับวันที่ในไฟล์ ✓' : ' · ตรงกับชื่อไฟล์ ✓') : fileRange ? ' · ในไฟล์เขียน ' + thRangeLabelIso(fileRange.from, fileRange.to) : fi.nameRange ? ' · ชื่อไฟล์เขียน ' + thRangeLabelIso(fi.nameRange.from, fi.nameRange.to) : ' · ไฟล์ไม่ได้ระบุวันที่')}
                {!showRangePickers && !cutting && <button type="button" onClick={() => setEditRange(true)}>แก้วันที่</button>}
              </span>
            )}>
            <FileSum rows={reconcileRows.length} units={reconcileRows.reduce((n, r) => n + r.qty, 0)} lines={lines} />
            {shared && (
              <div className="rc-warn" data-tone="danger" role="alert" data-testid="range-crossing">
                {iconText('⚠ ')}{shared.text}
                <label><input type="checkbox" data-testid="ack-crossing" checked={state.hosxpDateConfirmed} onChange={(e) => setHosxpDateConfirmed(e.target.checked)} /><span>ไฟล์ก่อนหน้าลงวันที่ผิด ให้ตัดไฟล์นี้ได้</span></label>
              </div>
            )}
            {tooEarly && !shared && (
              <div className="rc-warn" role="alert" data-testid="range-printed-early">
                {iconText('⚠ ')}รายงานนี้พิมพ์เมื่อ {thDateWithWeekday(fi!.printedOn!.slice(0, 10))}{fi!.printedOn!.slice(11) ? ' ' + fi!.printedOn!.slice(11) + ' น.' : ''} ซึ่งวันที่ {thRangeLabelIso(state.hosxpCoveredTo, state.hosxpCoveredTo)} ยังจ่ายยาไม่ครบวัน — ดึงรายงานใหม่ ยอดที่จ่ายหลังจากนั้นจะได้ไม่ตกหล่น
              </div>
            )}
            {fileHasToday && !shared && (
              <div className="rc-warn" role="alert" data-testid="range-has-today">
                {iconText('⚠ ')}{fileRange!.from >= todayIso ? 'ไฟล์นี้เป็นของวันนี้ ซึ่งยังจ่ายยาไม่ครบวัน — ตัดได้พรุ่งนี้เช้า' : 'ไฟล์นี้รวมวันนี้ ซึ่งยังจ่ายยาไม่ครบวัน และจะซ้ำกับไฟล์ของพรุ่งนี้ — ดึงรายงาน HOSxP ใหม่ถึงแค่เมื่อวาน (' + thRangeLabelIso(fileRange!.from, dueYesterday) + ')'}
              </div>
            )}
            {rangeSummary?.skippedBefore && !shared && !waiting.length && (
              <div className="rc-warn" data-testid="range-skipped">
                {iconText('⚠ ')}ยังไม่มีไฟล์ของ {thRangeLabelIso(rangeSummary.skippedBefore.fromIso, rangeSummary.skippedBefore.toIso)} ({nf(rangeSummary.skippedBefore.workdays)} วันทำการ) — แนบตามทีหลังได้ แอปจะเตือนไว้ที่หน้าหลัก
              </div>
            )}
            {rangeSummary?.shortOfYesterday && !shared && !waiting.length && (
              <div className="rc-warn" data-testid="range-short-warning">
                {iconText('⚠ ')}ยังเหลืออีก {rangeSummary.shortOfYesterday.workdays} วันทำการที่ไม่ได้ตัด ({thRangeLabelIso(rangeSummary.shortOfYesterday.fromIso, rangeSummary.shortOfYesterday.toIso)})
                {rangeMatchesFile ? ' — ตัดไฟล์นี้ก่อนได้ แล้วแนบไฟล์ของวันที่เหลือต่อ' : rangeSummary.shortOfYesterday.hasHoliday ? ' — ถ้าไฟล์นี้รวมวันหยุดยาวแล้ว ให้กด "แก้วันที่" ขยายให้ครบ' : ''}
              </div>
            )}
            {rangeSummary?.daysOffLeft && !shared && !waiting.length && (
              <div className="rc-warn" data-tone="info" data-testid="range-days-off">
                {iconText('ℹ️ ')}วันหยุด {thRangeLabelIso(rangeSummary.daysOffLeft.fromIso, rangeSummary.daysOffLeft.toIso)} ไม่อยู่ในไฟล์ใด — ถ้ามีการจ่ายยาในวันนั้น ให้ดึงรายงาน HOSxP ให้คลุมวันหยุดด้วย ไม่งั้นยอดชั้นจะสูงกว่าของจริง
              </div>
            )}
            <details className="rc-facts" data-testid="hosxp-file-verify">
              <summary>รายละเอียดไฟล์</summary>
              {fi && (
                <ul>
                  <li>{fi.name} · {nf(fi.rowCount)} รายการ{fi.zeroRows ? ' (จำนวน 0 คือไม่ได้จ่าย อีก ' + nf(fi.zeroRows) + ')' : ''}</li>
                  {(fi.totals?.ok ?? 0) > 0 && !fi.totals?.wrong && <li>✓ ผลรวมตรงกับแถว "รวม" ในไฟล์</li>}
                  {(fi.sheetsRead ?? 0) > 1 && <li>ไฟล์มี {fi.sheetsRead} ชีต อ่านครบทุกชีต</li>}
                  {(fi.sheetsIgnored ?? 0) > 0 && <li>ข้าม {fi.sheetsIgnored} ชีตที่ไม่มีตารางรายงานหรือซ้ำกับชีตอื่น</li>}
                  {(fi.repeatedHeaders ?? 0) > 0 && <li>ข้ามหัวตารางที่ซ้ำทุกหน้า {fi.repeatedHeaders} แถว</li>}
                  {(fi.totalsIgnored ?? 0) > 0 && <li>ข้ามแถว "รวม" {fi.totalsIgnored} แถว (ไม่ใช่ยา)</li>}
                  {(fi.fractional?.length ?? 0) > 0 && <li>{fi.fractional!.length} แถวมีเศษทศนิยม (ปัดเป็นจำนวนเต็ม): {fi.fractional!.slice(0, 3).map((f) => f.name + ' ' + f.qty).join(', ')}{fi.fractional!.length > 3 ? ' …' : ''}</li>}
                </ul>
              )}
              <button type="button" data-testid="export-match-csv" onClick={() => void exportMatchCsv()}>{iconText('⬇ ดาวน์โหลดผลการจับคู่ทุกแถว (CSV)')}</button>
            </details>
          </ReconcileStatusCard>
        );
      })()}

      {reconcileRows.length > 0 && !cutting && rangePickers}

      <div id="reconcile-fix-area" />
      {safePairs.length > 0 && (
        <button type="button" data-testid="accept-safe-all" onClick={async () => { await resolveHosxpRowsBulk(safePairs, true); }}
          className="btn-primary" style={{ width: '100%', padding: 12, borderRadius: 10, fontSize: 13.5, fontWeight: 700, minHeight: 48, marginBottom: 12 }}>
          ✓ จับคู่ให้ทั้ง {safePairs.length} รายการ (ชื่อ ความแรง และรูปแบบยาตรงกัน)
        </button>
      )}

      {reconcileRows.length > 0 && (
        <>
          {isResuming && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 13px', background: 'var(--amber-bg)', borderRadius: 10, marginBottom: 12 }}>
              <span style={{ fontSize: 13 }}>↻</span>
              <span style={{ fontSize: 12.5, color: 'var(--amber-ink)', fontWeight: 600, lineHeight: 1.5 }}>
                ตัดยอดไปแล้ว {appliedCount} จาก {reconcileRows.length} รายการ (รอบที่แล้วเกิดปัญหาระหว่างทาง) — รายการที่ทำไปแล้วจะไม่ถูกตัดซ้ำ กดปุ่มด้านล่างเพื่อทำส่วนที่เหลือต่อ
              </span>
            </div>
          )}
          {!cutting && (<>
          {(todoIdx.size > 0 || shortIdx.size > 0) && (
            <div role="tablist" aria-label="กรองรายการ" style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
              {([['todo', 'ต้องตัดสินใจ'], ['short', 'ชั้นมีไม่พอ'], ['all', 'ทั้งหมด']] as const).filter(([k]) => has[k] > 0).map(([k, label]) => (
                <button key={k} type="button" role="tab" className="rc-chip" aria-selected={effectiveFilter === k} onClick={() => setRowFilter(k)}>{label} ({nf(has[k])})</button>
              ))}
            </div>
          )}
          {effectiveFilter === 'short' && shortfalls.count > 0 && (
            <div data-testid="shortfall-banner" className="rc-note-line">
              <span>ชั้นในแอปมีน้อยกว่าที่จ่าย <b>{nf(shortfalls.count)} ตัว</b> — แอปตัดเท่าที่มี แล้วพาไปนับหลังตัดยอด{shortfalls.coverable.length > 0 && <> · ตัวที่<b>แน่ใจ</b>ว่าหยิบจาก substock มาเติมแล้วลืมลง ให้ติ๊กที่ยาตัวนั้น</>}</span>
            </div>
          )}
          {rowsWithIdx.some((r) => r.counted) && (
            <div data-testid="counted-note" className="rc-note-line">✓ {nf(rowsWithIdx.filter((r) => r.counted).length)} รายการนับหน้างานหลังวันนั้นแล้ว — ไม่ตัดซ้ำ</div>
          )}
          <div id="reconcile-table" className="card stagger" style={{ overflow: 'hidden', marginBottom: 13 }}>
            {/* Bug fix (audit finding): width: 70 (below, both here and on the value row) clips a
                large quantity (e.g. a 4-5 digit จ่ายจริง or ก่อน→หลัง pair) on a narrow phone
                instead of letting the column grow — minWidth + nowrap keeps the right-alignment
                for the common case while still letting a wide number push the column out. */}
            <div style={{ display: 'flex', padding: '9px 13px', background: 'var(--bg-subtle)', fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
              <span style={{ flex: 1 }}>รายการยา</span><span style={{ minWidth: 70, textAlign: 'right', flex: 'none', whiteSpace: 'nowrap' }}>จ่ายจริง</span><span style={{ minWidth: 70, textAlign: 'right', flex: 'none', whiteSpace: 'nowrap' }}>ก่อน → หลัง</span>
            </div>
            {rowsWithIdx.filter((r) => effectiveFilter === 'all' || (effectiveFilter === 'todo' ? todoIdx : shortIdx).has(r.i)).map((r) => { const i = r.i; return (
              <div key={i} className="rc-row" data-tone={r.applied || skippedRows.has(i) || autoSkip.has(i) ? 'ok' : (r.match.kind === 'none' || r.match.kind === 'ambiguous') ? 'bad' : (r.match.kind === 'fuzzy' || unusualByIdx.has(i) || (r.med && r.due > r.before)) ? 'warn' : 'ok'} style={{ opacity: r.applied ? 0.6 : 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.3, fontWeight: r.match.kind === 'exact' ? 400 : 600 }}>
                    {r.med ? r.med.name : r.fileText}
                  </span>
                  {r.applied ? (
                    <Badge flexNone size={11} padding="2px 7px" color="var(--green)" bg="var(--green-tint)">✓ ตัดยอดแล้ว</Badge>
                  ) : (
                    <>
                      <span style={{ minWidth: 70, textAlign: 'right', flex: 'none', fontSize: 13, fontWeight: 600, color: 'var(--red)', whiteSpace: 'nowrap' }}>{r.med ? (r.counted ? nf(r.qty - r.already) : '−' + nf(r.due)) : '—'}</span>
                      <span className="muted" style={{ minWidth: 70, textAlign: 'right', flex: 'none', fontSize: 12.5, whiteSpace: 'nowrap' }}>{r.med ? nf(r.before) + '→' + nf(r.after) : '—'}</span>
                    </>
                  )}
                </div>
                {!r.applied && r.already > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--green)', fontWeight: 600, marginTop: 3 }}>
                    {r.already >= r.qty ? '✓ ช่วงวันที่นี้เคยตัดยอดยานี้ครบแล้ว (' + nf(r.already) + ') — ไม่ตัดซ้ำ' : 'เคยตัดไปแล้ว ' + nf(r.already) + ' จากไฟล์ ' + nf(r.qty) + ' — ตัดเพิ่มเฉพาะส่วนต่าง ' + nf(r.qty - r.already)}
                  </div>
                )}
                {r.counted && (
                  <div data-testid="counted-row" style={{ fontSize: 11, color: 'var(--green)', fontWeight: 600, marginTop: 3 }}>
                    ✓ นับหน้างานหลังช่วงนี้แล้ว — ยอด {nf(r.before)} {r.med?.unit} ถูกต้องอยู่แล้ว ไม่ตัดซ้ำ
                  </div>
                )}
                {!r.applied && unusualByIdx.has(i) && (() => { const u = unusualByIdx.get(i)!; return (
                  <div data-testid="unusual-row" style={{ fontSize: 11, color: 'var(--amber-ink)', fontWeight: 600, marginTop: 3 }}>
                    ⚠ {u.kind === 'no_history' ? 'ยานี้ไม่มีประวัติการใช้ 30 วันล่าสุด แต่ไฟล์จ่าย ' + nf(u.qty) : 'สูงกว่าปกติ ~' + Math.round(u.ratio) + ' เท่า — ไฟล์จ่าย ' + nf(u.qty) + ' แต่ปกติ ~' + nf(Math.round(u.expected)) + ' ต่อ ' + businessDays + ' วันทำการ'} — ตรวจว่าไฟล์ถูกช่วงวันที่/หน่วยถูกต้อง
                  </div>
                ); })()}
                {!r.applied && state.hosxpRows?.[i]?.prevMatch && (
                  <div style={{ fontSize: 11, color: 'var(--green)', fontWeight: 700, marginTop: 3 }}>
                    ✎ จับคู่ด้วยมือ{' '}
                    <button type="button" data-testid="unresolve-row" onClick={() => unresolveHosxpRow(i)} style={{ border: 0, background: 'transparent', color: 'var(--red)', fontWeight: 700, fontSize: 11, textDecoration: 'underline', padding: '6px 4px', minHeight: 32 }}>ยกเลิกการจับคู่</button>
                  </div>
                )}
                {!r.applied && !autoSkip.has(i) && <MatchBadge match={r.match} fileText={r.fileText} medById={medById} />}
                {!r.applied && autoSkip.has(i) && (
                  <div data-testid="auto-skip-row" style={{ marginTop: 4, fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>
                    ⏭ ข้ามอัตโนมัติ — {autoSkip.get(i) === 'inactive' ? 'ยานี้ปิดใช้งานอยู่ในแอพ (ไม่ตัดยอด)' : autoSkip.get(i) === 'unregistered' ? 'ไม่มียานี้ในแอพ (ไม่ได้ตามสต็อก)' : 'ตั้งไว้ว่าไม่ตามสต็อก'} · {r.qty.toLocaleString()} หน่วยไม่ถูกตัดยอด
                    {autoSkip.get(i) === 'ignored' && state.role === 'admin' && <button type="button" onClick={() => void ignoreHosxpName(r.fileText, false)} style={{ border: 0, background: 'transparent', color: 'var(--red)', fontWeight: 700, fontSize: 11, textDecoration: 'underline', padding: '6px 4px', minHeight: 32 }}>เลิกข้ามทุกวัน</button>}
                  </div>
                )}
                {!r.applied && !autoSkip.has(i) && (r.match.kind === 'none' || r.match.kind === 'ambiguous') && (
                  <FileRowFixer idx={i} fileText={r.fileText} qty={r.qty} skipped={skippedRows.has(i)}
                    onSkip={(sk) => setSkippedRows((prev) => { const n = new Set(prev); if (sk) n.add(i); else n.delete(i); return n; })} />
                )}
                {!r.applied && r.med && r.due > r.before && (() => {
                  // The usual cause of "HOSxP paid out more than the shelf holds" is a refill taken from substock and never recorded: exactly the missing amount,
                  // rounded up to whole boxes and capped at what substock holds, can be booked together with the deduction — when it is ticked here.
                  const id = r.med!.id, c = shortfalls.coverable.find((x) => x.medId === id), on = !!c && ticked.has(id);
                  return (
                    <div className="rc-short" data-testid="short-row">
                      <span>ชั้นมี {nf(r.before)} · ขาด <b>{nf(r.due - r.before)}</b> {r.med!.unit}</span>
                      <button type="button" data-testid="count-shortcut" onClick={() => goCountFor(id)}>นับ</button>
                      {c && <button type="button" data-testid="late-transfer" aria-pressed={on} aria-label={'ลงเติมย้อนหลัง ' + r.med!.name} onClick={() => setTicked((prev) => { const n = new Set(prev); if (on) n.delete(id); else n.add(id); return n; })}>{on ? '✓ ลงเติม ' + nf(c.wanted) : 'เติมแล้วลืมลง ' + nf(c.wanted)}</button>}
                    </div>
                  );
                })()}
              </div>
            ); })}
          </div>

          {missView.worth.length > 0 && (
            <div className="card" style={{ padding: 13, marginBottom: 12, border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 2 }}>ยาที่ปกติจ่ายทุกวันแต่ไม่ถูกตัดยอดจากไฟล์นี้ — ควรตรวจ ({missView.worth.length} รายการ)</div>
              <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 10 }}>ตรวจสอบก่อนตัดยอด — รายการที่มีเหตุผล "ควรตรวจสอบ"/"ต้องแก้ไข" อาจทำให้จำนวนยาในระบบไม่ตรงกับที่จ่ายจริง</div>
              <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {(showAllMiss ? missView.worth : missView.worth.slice(0, 30)).map(({ med, reason }) => (
                  <div key={med.id} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-soft)', borderRadius: 9, padding: '8px 10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere', lineHeight: 1.35 }}><MedText m={med} /></span>
                      {reason.kind === 'zero_qty' && <Badge flexNone size={11} padding="2px 7px" color="var(--green)" bg="var(--green-tint)">ปกติ</Badge>}
                      {reason.kind === 'not_in_file' && <Badge flexNone size={11} padding="2px 7px" color="var(--amber-ink)" bg="var(--amber-bg)">ไม่พบในไฟล์</Badge>}
                      {reason.kind === 'ambiguous' && <Badge flexNone size={11} padding="2px 7px" color="var(--red)" bg="var(--red-bg)">ต้องตรวจสอบ</Badge>}
                    </div>
                    <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
                      {reason.kind === 'zero_qty' && 'พบในไฟล์ HOSxP แล้ว แต่จำนวนจ่าย = 0 จึงไม่ตัดยอด — ไม่ใช่ปัญหา'}
                      {reason.kind === 'ambiguous' && reason.wardClash && `พบชื่อ "${reason.fileText}" ในไฟล์ แต่ยานี้มีทั้งชั้น OPD และ IPD ชื่อเดียวกัน — HOSxP บอกไม่ได้ว่าจ่ายจากฝั่งไหน ต้องปรับยอดด้วยมือแยกราย ward`}
                      {reason.kind === 'ambiguous' && !reason.wardClash && `พบชื่อ "${reason.fileText}" ในไฟล์ แต่ตรงกับยาหลายรายการ (${reason.otherNames.join(', ')}) — ระบบแยกไม่ได้ว่าหมายถึงตัวไหน ต้องปรับยอดด้วยมือ`}
                    </div>
                    {reason.kind === 'not_in_file' && (
                      <MissDiagnosis med={med} fileNames={unmatchedFileNames} onFixMed={goFixMed} />
                    )}
                  </div>
                ))}
                {!showAllMiss && missView.worth.length > 30 && (
                  <button type="button" onClick={() => setShowAllMiss(true)} style={{ border: '1px dashed var(--border)', background: 'transparent', borderRadius: 9, padding: '10px', fontSize: 12.5, fontWeight: 600, color: 'var(--green)', minHeight: 44 }}>
                    แสดงอีก {missView.worth.length - 30} รายการ
                  </button>
                )}
              </div>
            </div>
          )}

          {missView.normal > 0 && (
            <div className="muted" data-testid="miss-normal-count" style={{ fontSize: 11.5, lineHeight: 1.5, margin: '0 2px 12px' }}>
              อีก {missView.normal} รายการที่ปกติจ่ายแต่ไม่อยู่ในไฟล์วันนี้ — น่าจะไม่มีการจ่ายจริง (ไฟล์ HOSxP แสดงเฉพาะยาที่มีการจ่าย) ไม่ต้องแก้
            </div>
          )}

          {unusualCount > 0 && (
            <label data-testid="ack-unusual" style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: 'var(--amber-bg)', border: '1px solid var(--amber)', borderRadius: 10, padding: '11px 12px', marginBottom: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={ackUnusual} onChange={(e) => setAckUnusual(e.target.checked)} style={{ marginTop: 2, flex: 'none', width: 17, height: 17 }} />
              <span style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--amber-ink)' }}>ตรวจแล้วว่า {unusualCount} รายการที่ติดป้าย ⚠ "สูงผิดปกติ" ถูกต้อง (ไฟล์เป็นของช่วงวันที่นี้จริง และหน่วยตรงกับหน่วยของยาในแอพ)</span>
            </label>
          )}

          {fuzzyCount > 0 && (
            <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: 'var(--amber-bg)', border: '1px solid var(--amber)', borderRadius: 10, padding: '11px 12px', marginBottom: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={state.hosxpConfirmFuzzy} onChange={(e) => setHosxpConfirmFuzzy(e.target.checked)} style={{ marginTop: 2, flex: 'none', width: 17, height: 17 }} />
              <span style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--amber-ink)' }}>ตรวจสอบแล้วว่า {fuzzyCount} รายการที่ทำเครื่องหมาย ⚠ ด้านบน จับคู่กับยาถูกตัว (ชื่อในไฟล์ไม่ตรงกับชื่อในระบบเป๊ะๆ ระบบเดาให้จากชื่อที่ใกล้เคียงที่สุด)</span>
            </label>
          )}

          </>)}

          <div className="rc-commit" data-testid="commit-bar">
            {unmatchedBig.length > 0 && (
              <div role="status" style={{ fontSize: 12, color: 'var(--red)', fontWeight: 700, marginBottom: 6, lineHeight: 1.5, textAlign: 'center' }}>
                ยังตัดยอดไม่ได้: เหลือ {unmatchedBig.length} รายการที่ยังไม่ได้จับคู่/ข้าม
              </div>
            )}
            {unmatchedBig.length === 0 && dateBlocked && (
              <div role="status" style={{ fontSize: 12, color: 'var(--amber-ink)', fontWeight: 700, marginBottom: 6, lineHeight: 1.5, textAlign: 'center' }}>ยังตัดยอดไม่ได้: {dateTitle ?? 'ยืนยันวันที่ของไฟล์ก่อน'}</div>
            )}
            {unmatchedBig.length === 0 && !dateBlocked && unusualPending > 0 && (
              <div role="status" style={{ fontSize: 12, color: 'var(--amber-ink)', fontWeight: 700, marginBottom: 6, lineHeight: 1.5, textAlign: 'center' }}>ติ๊กยืนยันตัวเลขที่สูงผิดปกติก่อน</div>
            )}
            {canCommit && !state.busy['reconcile'] && (
              <div className="rc-readback" data-testid="commit-readback">
                จะตัด <b>{nf(matchedCount - alreadyCount)}</b> รายการ <b>{nf(totalUnits)}</b> หน่วย · ของวันที่ <b>{thRangeLabelIso(state.hosxpCoveredFrom, state.hosxpCoveredTo)}</b>
              </div>
            )}
            {state.busy['reconcile'] && state.reconcileProgress && <ReconcileProgress done={state.reconcileProgress.done} total={state.reconcileProgress.total} />}
          {canCommit && !state.busy['reconcile'] && shortfalls.count > 0 && (
            <div className="rc-late" data-testid="late-ask">
              <span>{late.length > 0 ? <>ติ๊กลงเติมย้อนหลังไว้ <b>{nf(late.length)} ตัว</b> — ตัวอื่นตัดเท่าที่ชั้นมี</> : <>ชั้นในแอปไม่พอ <b>{nf(shortfalls.count)} ตัว</b> — ตัดเท่าที่มี แล้วนับชั้นต่อหลังตัดยอด</>}</span>
              {effectiveFilter !== 'short' && shortfalls.coverable.length > 0 && <button type="button" onClick={() => { setRowFilter('short'); document.getElementById('reconcile-table')?.scrollIntoView({ block: 'center' }); }}>เติมแล้วลืมลง?</button>}
            </div>
          )}
          <button onClick={() => commitReconcile(late.length ? late : undefined)} disabled={!canCommit || !!state.busy['reconcile']} className="btn-primary rc-commit-btn">
            {state.busy['reconcile']
              ? (state.busy['transfer'] ? 'กำลังลงเติมย้อนหลัง…' : 'กำลังตัดยอด…')
              : canCommit && late.length
                ? 'ลงเติม ' + nf(late.length) + ' ตัว แล้วตัดยอด'
                : isResuming
                  ? `ตัดยอดส่วนที่เหลือต่อ (${reconcileRows.length - appliedCount} รายการ)`
                  : canCommit && shortfalls.count > 0 ? 'ตัดยอดเท่าที่ชั้นมี' : 'ตัดยอดหน้างานตามไฟล์นี้'}
          </button>
          </div>
        </>
      )}

      <details data-testid="reconcile-history" open={gapDays !== null && gapDays.some((g) => g.kind === 'missing')} style={{ marginTop: 18 }}>
        <summary className="disclosure" style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700, padding: '10px 2px', minHeight: 44, display: 'flex', alignItems: 'center' }}>
          ประวัติและการตรวจย้อนหลัง{gapDays !== null && gapDays.length > 0 ? ' — พบ ' + gapDays.length + ' วันที่ตัดไม่ครบ' : ''}
        </summary>
        <div className="rc-history">
        <ReconcileCalendar onFixMed={goFixMed} />
      {gapDays !== null && gapDays.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div className="muted" style={{ fontSize: 12, fontWeight: 600, margin: '0 2px 8px' }}>
            ตรวจสอบความครบถ้วนของการตัดยอด {RECONCILE_GAP_LOOKBACK_DAYS} วันล่าสุด — พบ {gapDays.length} วันที่ควรตรวจสอบ
          </div>
          <div className="card stagger" style={{ overflow: 'hidden' }}>
            {gapDays.map((g) => {
              const open = openGap === g.dateIso;
              const detail = gapDetail[g.dateIso];
              return (
                <div key={g.dateIso} style={{ borderBottom: '1px solid var(--border-soft)' }}>
                  <button type="button" aria-expanded={open} onClick={() => toggleGap(g.dateIso)} style={{ width: '100%', textAlign: 'left', border: 0, background: 'transparent', padding: '10px 13px', display: 'block', color: 'inherit', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: g.kind === 'partial' ? 4 : 0 }}>
                      {g.kind === 'missing'
                        ? <Badge flexNone size={11} padding="2px 8px" color="var(--red)" bg="var(--red-bg)">ไม่มีไฟล์</Badge>
                        : <Badge flexNone size={11} padding="2px 8px" color="var(--amber-ink)" bg="var(--amber-bg)">ตัดไม่ครบ</Badge>}
                      <span style={{ fontSize: 12.5, fontWeight: 600, flex: 1, minWidth: 0 }}>
                        {thDate(new Date(g.dateIso + 'T12:00:00+07:00').getTime())}
                        {g.kind === 'missing' ? ' — ไม่มีการตัดยอด HOSxP เลยทั้งวัน' : ' — ' + g.missingMeds.length + ' รายการที่ปกติจ่ายทุกวันไม่ถูกตัดยอด'}
                      </span>
                      <span className="muted" style={{ flex: 'none', fontSize: 11 }}>{open ? 'ซ่อน ▲' : 'ดูสาเหตุรายตัว ▾'}</span>
                    </div>
                    {g.kind === 'partial' && !open && (
                      <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
                        {g.missingMeds.slice(0, 5).map((m) => m.name).join(', ')}
                        {g.missingMeds.length > 5 ? ' และอีก ' + (g.missingMeds.length - 5) + ' รายการ' : ''}
                      </div>
                    )}
                  </button>
                  {open && (
                    <div style={{ padding: '0 13px 12px' }}>
                      {detail === 'loading' || detail === undefined
                        ? <div className="muted" style={{ fontSize: 12 }}>กำลังโหลดสาเหตุ…</div>
                        : detail === 'error'
                          ? <div style={{ fontSize: 12, color: 'var(--red)' }}>โหลดสาเหตุของวันนี้ไม่สำเร็จ — กดที่แถวเพื่อลองใหม่</div>
                          : <ReconcileDayDetail day={detail} onFixMed={goFixMed} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 6 }}>
            "ไม่มีไฟล์" คือวันที่ไม่มีการตัดยอด HOSxP แม้แต่รายการเดียว — ถ้ายังมีไฟล์ของวันนั้นอยู่ ควรกลับไปแนบให้ครบ
            "ตัดไม่ครบ" คือมีการตัดยอดวันนั้นแล้ว แต่ยาบางตัวที่ปกติจ่ายทุกวันไม่ถูกตัด อาจเพราะไฟล์วันนั้นดึงข้อมูลมาไม่ครบ
            หรือวันนั้นผู้ป่วยไม่ได้ใช้ยาตัวนั้นจริงๆ
          </div>
        </div>
      )}
      {gapDays !== null && gapDays.length === 0 && (
        <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 13px', background: 'var(--green-tint)', borderRadius: 10 }}>
          <span style={{ fontSize: 13 }}>✓</span>
          <span style={{ fontSize: 12.5, color: 'var(--green)', fontWeight: 600 }}>ตัดยอด HOSxP ครบทุกวันใน {RECONCILE_GAP_LOOKBACK_DAYS} วันที่ผ่านมา — ไม่พบวันที่ขาดหรือยาที่หลุด</span>
        </div>
      )}

      {/* Real-world request: "รวมแผง 'ยาที่หลุดบ่อย' (ฝั่งไฟล์) กับแผงใหม่ (ฝั่งยาในแอพ) ให้ดูคู่กัน" —
          these are two genuinely different failure directions (a name IN the file this app
          can't resolve to any med, vs. a med in this app's own formulary that never shows up
          deducted at all), so they stay two separate lists with their own explanations rather
          than one merged algorithm — but grouped under one heading, stacked right next to each
          other, so a pharmacist cross-checking "ยาที่หลุดบ่อย" sees both at a glance instead of
          having to remember a second, disconnected panel exists further down the screen. */}
      {(unmatchedFreq.length > 0 || missReasonFreq.length > 0) && (
        <div style={{ marginTop: 18 }}>
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 700, margin: '0 2px 10px' }}>ยาที่หลุดบ่อย (ย้อนหลัง)</div>

          {unmatchedFreq.length > 0 && (
            <div style={{ marginBottom: missReasonFreq.length > 0 ? 16 : 0 }}>
              <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, margin: '0 2px 6px' }}>ฝั่งไฟล์ — ชื่อในไฟล์ HOSxP ที่จับคู่กับยาในแอพไม่ได้</div>
              <div className="card stagger" style={{ overflow: 'hidden' }}>
                {unmatchedFreq.map((u, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 13px', borderBottom: i < unmatchedFreq.length - 1 ? '1px solid var(--border-soft)' : 0 }}>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.3 }}>{u.name}</span>
                    <Badge flexNone size={11} padding="2px 8px" color="var(--red)" bg="var(--red-bg)">{u.count} ครั้ง</Badge>
                    <span className="muted" style={{ flex: 'none', fontSize: 11 }}>ล่าสุด {thDate(u.lastTs)}</span>
                  </div>
                ))}
              </div>
              {/* Real-world clarification: the HOSxP export naturally lists more drugs than this
                  app carries at all (drugs this hospital never stocks, or carried once but cut
                  from the formulary since) — a name showing up here over and over is very often
                  exactly that, not a mistake needing a fix. Said plainly so this list doesn't
                  read as N alarms every morning; see the ฝั่งแอพ panel below (or
                  notDeductedLatestDay further down) for the panel that actually catches a real
                  missed deduction (checked from this app's own med list, not the file's). */}
              <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 6 }}>
                ส่วนใหญ่เป็นเรื่องปกติ — ไฟล์ HOSxP มียามากกว่าที่ รพ. นี้มีจริงในระบบ (ยาที่ไม่มีใช้ที่ รพ.
                หรือยาที่เคยมีแต่ตัดออกจากบัญชีไปแล้ว) ชื่อพวกนี้จึง "จับคู่ไม่ได้" โดยธรรมชาติ ไม่ต้องแก้ไข
                อะไร — เช็คเฉพาะตัวที่รู้อยู่แล้วว่า รพ. มีใช้จริง ถ้าชื่อนั้นสะกดไม่ตรงกับในไฟล์ ลองแก้ชื่อยา
                ในระบบ (หน้าจัดการรายการยา) ให้ตรงกัน หรือเพิ่มเป็น "ชื่อที่ไฟล์ HOSxP อาจใช้เรียกยานี้"
                ในฟอร์มแก้ไขยาก็ได้
              </div>
            </div>
          )}

          {missReasonFreq.length > 0 && (
            <div>
              <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, margin: '0 2px 6px' }}>ฝั่งแอพ — ยาในแอพที่ไม่ถูกตัดยอดบ่อย พร้อมเหตุผล</div>
              <div className="card stagger" style={{ overflow: 'hidden' }}>
                {missReasonFreq.map((u, i) => {
                  const badge = MISS_REASON_BADGE[u.reason];
                  // The audit log only ever stored the med's NAME (see commitReconcile's own
                  // note format, AppContext.tsx) — resolve it back to a live, active med to
                  // link the fix action. A stale entry (med renamed/deactivated since) simply
                  // gets no button rather than a dead/wrong link.
                  const liveMed = u.reason === 'not_in_file' ? state.meds.find((m) => m.active && m.name === u.name) : undefined;
                  return (
                    <div key={i} style={{ padding: '9px 13px', borderBottom: i < missReasonFreq.length - 1 ? '1px solid var(--border-soft)' : 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.3 }}>{u.name}</span>
                        <Badge flexNone size={11} padding="2px 7px" color={badge.color} bg={badge.bg}>{badge.label}</Badge>
                        <Badge flexNone size={11} padding="2px 8px" color="var(--red)" bg="var(--red-bg)">{u.count} ครั้ง</Badge>
                        <span className="muted" style={{ flex: 'none', fontSize: 11 }}>ล่าสุด {thDate(u.lastTs)}</span>
                      </div>
                      {liveMed && <MissDiagnosis med={liveMed} fileNames={recentUnmatchedNames} onFixMed={goFixMed} />}
                    </div>
                  );
                })}
              </div>
              <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 6 }}>
                ยานี้มาจากประวัติการตัดยอดจริง (ไม่ใช่แค่ไฟล์ล่าสุด) — ตัวที่ขึ้น "ต้องตรวจสอบ" ซ้ำๆ มักเป็น
                ยาชื่อเดียวกันระหว่าง OPD/IPD ที่จับคู่ไม่ได้ว่าเป็นฝั่งไหน ส่วนตัวที่ขึ้น "ไม่พบในไฟล์" ระบบเทียบชื่อ
                กับรายชื่อที่จับคู่ไม่ได้ในไฟล์ล่าสุดให้แล้ว: ถ้ามีชื่อคล้ายจะบอกว่าต่างกันตรงไหนและเพิ่มชื่อได้ในคลิกเดียว
                ถ้าไม่มีชื่อคล้ายเลย แปลว่าส่วนใหญ่วันนั้นไม่มีการจ่ายยานี้
              </div>
            </div>
          )}
        </div>
      )}

      {notDeductedLatestDay && notDeductedLatestDay.missing.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div className="muted" style={{ fontSize: 12, fontWeight: 600, margin: '0 2px 8px' }}>
            ยาที่ปกติมีการจ่ายแต่ยังไม่ถูกตัดยอดจากไฟล์วันที่ {notDeductedLatestDay.dayLabel} ({notDeductedLatestDay.missing.length} รายการ)
          </div>
          <div className="card stagger" style={{ overflow: 'hidden' }}>
            {notDeductedLatestDay.missing.map((m) => (
              <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 13px', borderBottom: '1px solid var(--border-soft)' }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.4, overflowWrap: 'anywhere' }}><MedText m={m} /><span className="muted" style={{ display: 'block', fontSize: 12, fontWeight: 400 }}>ปกติ {nf(m.used30)} {m.unit}/30 วัน</span></span>
              </div>
            ))}
          </div>
          <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 6 }}>
            ยาพวกนี้ปกติมีอัตราการจ่ายจริง (used30 &gt; 0) แต่ไม่มีรายการตัดยอดจากไฟล์ HOSxP ล่าสุดเลย —
            อาจเป็นเพราะ (1) วันนั้นไม่มีคนไข้มาใช้ยาตัวนี้จริงๆ (ปกติ ไม่ต้องทำอะไร) หรือ (2) ไฟล์ที่ดึง
            จาก HOSxP ดึงข้อมูลมาไม่ครบ (เช่น ตัดหน้า/ตัดช่วงวันที่ผิด) — ควรกลับไปเช็คไฟล์ต้นฉบับหรือ
            รายงานจาก HOSxP อีกครั้งถ้ายาตัวไหนในนี้ปกติจ่ายทุกวัน
          </div>
        </div>
      )}
      </div>
      </details>
    </div>
  );
}

function MatchBadge({ match, fileText, medById }: { match: HosxpMatch; fileText: string; medById: (id: string) => Med | undefined }) {
  if (match.kind === 'exact') return null; // clean match — no need to draw attention
  if (match.kind === 'fuzzy') {
    return <div style={{ fontSize: 11, color: 'var(--amber-ink)', fontWeight: 600, marginTop: 3 }}>{iconText('⚠ ไม่ตรงชื่อเป๊ะ — ไฟล์เขียนว่า "')}{fileText}"</div>;
  }
  if (match.kind === 'ambiguous') {
    const candidates = match.candidateIds.map((id) => medById(id)).filter((m): m is Med => !!m);
    const names = candidates.map((m) => m.name).join(', ');
    // The common real case: the exact same drug exists as separate OPD and IPD shelf
    // records (same name, different bin/par) — HOSxP's plain "ชื่อยา,จำนวน" export has no
    // ward info to say which one this row belongs to, so it can never be auto-resolved
    // safely. Name a specific reason instead of a generic "found several" — this is the one
    // case a pharmacist will hit often and should recognize immediately, not puzzle over.
    const isOpdIpdPair = candidates.length === 2 && candidates[0].name === candidates[1].name && wardOf(candidates[0]) !== wardOf(candidates[1]);
    return (
      <div style={{ fontSize: 11, color: 'var(--red)', fontWeight: 600, marginTop: 3 }}>
        {isOpdIpdPair
          ? '✕ ยานี้มีทั้งชั้น OPD และ IPD ชื่อเดียวกัน — HOSxP บอกไม่ได้ว่าจ่ายจากฝั่งไหน ต้องปรับยอดด้วยมือแยกราย ward'
          : '✕ ตรงกับยาหลายตัว: ' + names}
      </div>
    );
  }
  return null; // the row fixer below says why, and what can be done
}

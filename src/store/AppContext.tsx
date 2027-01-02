import { SameNameCtx } from '../components/SameName';
import { sameNames } from '../utils/sameName';
import { markForPrint } from '../utils/print';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { countsFrom } from '../utils/deliveries';
import {
  onAuthStateChanged, updatePassword, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  setPersistence, browserLocalPersistence, browserSessionPersistence,
} from 'firebase/auth';
import {
  onSnapshot, writeBatch, updateDoc, setDoc,
  runTransaction, getDoc, getCountFromServer, increment, deleteField, serverTimestamp, waitForPendingWrites, type Transaction, type Query, type DocumentData, type DocumentReference,
} from 'firebase/firestore';
import { getDocs } from './repositories/serverRead';
import { onSide, ownLedgerRows } from '../utils/ledger';
import { auth, db, usernameToEmail, normalizeUsername, USERNAME_RE } from '../firebase';
import { COUNTED_TAG, countedFromNote } from '../utils/countNote';
import type {
  ReconcileAck, AppState, Med, Role, Screen, AdjType, RecvItem, ReturnCartItem, TxType, Tx, AuditType, User, AuthMode, RecvKind, PendingReceive, Ward, DailyMetrics, ParAdjustmentRecord, MedId, LotId, FloorLotId, ReconcileGapDay, ReconcileMonthDay, MedCountTsIssue,
} from '../types';
import { asMedId } from '../types';
import type { Advance, MedPrices, RecvLine, SaveReview } from '../types';
import { seedInitialData } from '../data/seedFirestore';
import { subscribeRecentAuditLog, appendAuditLogEntry, auditRef, queryAllAuditLog, queryAuditLogByDateRange } from './repositories/auditLogRepo';
import { usernameRef } from './repositories/usernamesRepo';
import { fetchDailyMetricsByDateRange } from './repositories/dailyMetricsRepo';
import { fetchParAdjustmentsSince, addParAdjustmentRecord, newParAdjustmentRef } from './repositories/parAdjustmentsRepo';
import { fetchDrugReturnsByDateRange, drugReturnRef, watchReturnsOf } from './repositories/returnsRepo';
import { assessCount, assessTransfer, assessReceive, describeFindings, summarizeFlagged, type Finding } from '../utils/entryGuard';
import { transferNote, parseTransferNote, parseReceiveNote, cancelledMoveIds, slipNoOf } from '../utils/moveUndo';
import { EDIT_DAYS, WAITING_NOTE, changeLots, editedId, editedNote, editedReason, factsOf, planEdit, receivedTs, type LotQty, type ReceiptFacts } from '../utils/receiptEdit';
import { offDayWeights, refillIntervalShares, weekdayAverages, workingDayShares, type FileUse } from '../utils/refillIntervals';
import { ADJUST_STYLE_REASONS } from '../utils/adjustReasons';
import { handlePop, setScreenDepth } from '../utils/backStack';
import { REVERSAL_PREFIX, cameNote, RETURN_LOAN, RETURN_LOAN_REASON, isReversalReason, reversalNote, reversedIds, netReturnRecords } from '../utils/returnReasons';
import { subscribeRecentPendingReceives, newPendingReceiveRef, pendingReceiveRef } from './repositories/pendingReceivesRepo';
import { addRefillSheet, settingsRef, subscribeSettings, medSeqRef, fetchDispensedMonths as fetchDispensedMonthsRepo } from './repositories/metaRepo';
import { floorLotRef, subscribeFloorLots, fetchAllFloorLots, fetchFloorLotsByMedId } from './repositories/floorLotsRepo';
import { userRef, usersCollection, queryAdminUsers, passwordResetRef } from './repositories/usersRepo';
import { QUIET_MS, SaveWatch } from '../utils/quiet';
import { lotRef, newLotRef, subscribeLots, fetchAllLots, fetchLotsByMedId, fetchLotsByMedIds, fetchActiveLotsByMedId } from './repositories/lotsRepo';
import { advanceRef, fetchSettledBySlip, fetchAdvancesByTx, fetchAdvancesByTxs, fetchOpenAdvances, watchOpenAdvances } from './repositories/advancesRepo';
import { ADVANCE_LOT } from '../utils/whSlip';
import { boxSum } from '../utils/boxQty';
import { adjTypeLabel, entered, hugeQty, receiveReview } from '../utils/saveReview';
import { CLOSED_BY_HAND, unitsOnSlip } from '../utils/unaccepted';
import { asKind, cleanLender, isTyped, lenderOf, loanText } from '../utils/loans';
import { latestOnly } from '../utils/latestOnly';
import { txRef, newTxRef, subscribeRecentTxs, queryAllTxs, queryTxsSince, fetchAllTxs, fetchTxsByName, fetchTxsByNameSince, fetchTxsByNotePrefix, fetchTxsByIds, fetchTxsAfter, queryTxsByDateRange, fetchTxsByCoveredRange, fetchTxsCoveringSince, fetchCoveredSpans, fetchLatestReconcileRow } from './repositories/txsRepo';
import { medRef, newMedRef, subscribeMeds, fetchAllMeds } from './repositories/medsRepo';
import { preResetSnapshotRef } from './repositories/preResetSnapshotsRepo';
import { safeToAutoUpdate, probeActiveElement, probeHands, keepPlace, takePlace, deployedEntryDiffers, forceFreshReload } from '../utils/autoUpdate';
import { reqNameParts, reqUnit } from '../utils/reqColumns';
import { SHEET_MAX } from '../data/sheetMax';
import { liveReconcileRows, whOutstanding,  HOLE_LOOKBACK_DAYS, LATE_REFILL_REASON, coveredTooLong, crossingText, DELTA_NOTE, racedFiles, hosxpDateStatus, reconcileCoverage, reconcileHoles, type ReconcileCoverage, shelfAccuracy, shelfShortages, hasSubToMove, leftOutNote, hosxpReadWarnings, bulkOf, orderQty, sheetHandRows, reqCountFresh, requisitionMeds, unknownExpiry, countLikelyIncludes, COUNTED_AFTER_REASON, countedAfterRange, requisitionCodeOf, shelfSurplus, sheetOrderOf, summarizeCoveredRange, normalizeDisplayName, displayNameKey, assessFileCompleteness, dedupeConsecutiveCounts, whLeadStatsOf, needsPreGapTopUp, effectiveLastCoveredTo, hosxpNameKey, autoSkipReason, subQty, fefoLot, roleLabelFor, suggestPar, suggestedChange, defaultFloorMin, suggestTransferQty, wantTransferQty, daysUntil, matchHosxpMed, DAY, wardOf, wardLabel, usesSubstock, floorMinOf, shelfMinOf, shelfMaxOf, shelfParOf, shelfRoomOf, isUrgentLow, lastReconcileCoveredToIso, isPlausibleCoveredDay, APP_LIVE_FROM_ISO, priorReconcileByMed, priorLeftAfter, minFromSuggestion, isSharedMed, binFor, binDisplayAll, usageAnomalies, daysOfStockLeft, categoryStats, daysOnHand, toneFor, packStep, isOnStockHold, categoryOf, effectiveRouteOf, floorLotDocId, fefoFloorLot, boxBreakdownLabel, isNewerVersionAvailable, hosxpMissReasons, parseHosxpDayReport, buildReconcileMonth, isRegularlyDispensed, percentile, clampVolatility, coefficientOfVariation, effectiveSubCoverDays, reqCategoryOf } from './selectors';
import { nf, hhmmBkk, thDate, thTime, lotLabel, expLabel, hasRealExp, isRealUnit, isoDate, parseIntSafe, digitsOnly, latinDigits, stampText, thRangeLabelIso } from '../utils/format';
import { downloadCsv } from '../utils/csv';
import { withLegacyReported } from '../utils/legacyReported';
import { mergeRows, withToday } from '../utils/liveWindow';
import { addPricePoints, fetchMedPrices, movePricePoint, voidPricePoint, voidPricePoints, type PriceLine } from './repositories/medPricesRepo';
import { encodeQr, parseQr } from '../utils/qr';
import { shortLabelName } from '../utils/labelName';
import { printLabelSheet, printPickListSheet, printReplenishSheet, printRequisitionCheckSheet, printExecutiveSummarySheet, type PickListRow, type ReplenishRow, type PrintLabel, type ExecSummaryStat, type ExecSummaryRow } from '../utils/print';
import { isLost, newKey, sendOnce, slipRowId } from '../utils/sendOnce';
import { inLanes } from '../utils/lanes';
import { inParts } from '../utils/inParts';
import { readDraft, writeDraft } from '../utils/draft';
import { byShelf, keepSheets, pickGroups, refilledSince, type RefillSheet } from '../utils/refillSheet';
import { sortFiles, readerLost, READER_LOST_TEXT } from '../utils/attach';
import { doneWithShared, isParked, leaveShared, sharedRead, takeSharedFiles } from '../utils/sharedFiles';
import { isPlainText, HosxpFormatError, parseHosxpUsageWorkbook, parseUsageCsvTextWithSkipped, parseHosxpUsageCsvTable, decodeTextBytes, splitNameQty, detectDaysFromFilename, type RawUsageRow } from '../utils/usageImport';
import { LOCS, FRIDGE_LOCS } from '../data/locations';
import { binCompare } from '../utils/binRange';
import { isWorkingDay } from '../utils/thaiHolidays';
import { REPORT_FILES } from '../utils/reportFiles';
import { suggestCategoryId } from '../data/categorySuggest';
import { suggestRoute } from '../data/routeSuggest';
import { categoryLabel } from '../data/categories';
import type { RouteType } from '../data/routes';
import { REQ_SIGNERS, type ReqSigners, type ReqCategory, reqCategoryLabel, REQ_CATEGORIES } from '../data/reqCategories';
import { watchWhRounds, whRequestRoundRef, whRequestSheetId, whRequestSheetRef, periodOf, roundLeadDays, type WhRequestRound, type WhRequestRoundLine, type WhRequestSheet, type WhSheetBody } from './repositories/whRequestRoundsRepo';
import { WAREHOUSE_SHEET_ORDER } from '../data/warehouseSheetOrder';
import { autoParRunOf } from '../utils/autoPar';
import { parModelInfoOf } from '../utils/parModel';
import { countLotsOf, keepCountLots } from '../utils/countLots';
import { loadTxRows, fetchTxArchiveRefs } from './repositories/txArchiveRepo';
import { KEPT_COUNT, keptCount, COUNTED_IN_REASON, COUNT_LOT, countedAfter, countedBefore, countedFrom, isCountedIn, receivedOf, undoneIn, type CountRow } from '../utils/countedGoods';
import { withCurrentNames } from '../utils/txArchive';
import { substockOutflow, outflowUpdate, type OutflowRow } from '../utils/substockOutflow';
import { demandDayP90, demandP95ByWindow, demandP95Long, recentDailyMean, usableCalendar } from '../utils/demandWindows';
import { SENT_UNKNOWN, roundKeyOn, roundLabel, roundLong, sentLabel, type RoundKey } from '../utils/requisitionRounds';
import { withTimeout, TimeoutError } from '../utils/timeout';
import { readNotifyEnabled, writeNotifyEnabled, readLowStockNotifyEnabled, writeLowStockNotifyEnabled, requestPermission, currentPermission, maybeNotifyExpiring, maybeNotifyLowStock } from '../utils/notify';
import { hapticSuccess, hapticError } from '../utils/haptic';
// Same "?raw" VERSION import LoginScreen.tsx/MoreScreen.tsx already use — see the
// meta/settings onSnapshot handler below for why this file needs it too.
import versionRaw from '../../VERSION?raw';
import { setMonitoringUser } from '../monitoring';
const APP_VERSION = versionRaw.trim();

// Caps navStack length so a session left open for days (this is a PWA people keep pinned,
// not something reloaded every visit) can't grow it unboundedly — nothing needs more than a
// handful of levels of "back" to make sense.
function pushNav(stack: Screen[], current: Screen): Screen[] {
  const next = stack.concat(current);
  return next.length > 20 ? next.slice(next.length - 20) : next;
}

// Bug fix (real data-loss risk — audit finding): the เติมหน้างาน cart and the รับเข้า recvItems
// list are the two forms where real staff TIME, not just typed text, is at stake — the
// comments right next to both already describe this as "several minutes of walking the
// shelves deciding quantities" — yet both lived purely in this component's in-memory state,
// never written anywhere until the final commit button. A crashed tab, an accidental
// swipe-back/refresh, or the tablet's own hourly SW-update check landing badly meant the whole
// batch vanished with no warning and no way back, forcing a full re-walk of the shelves. Mirrors
// the theme-preference localStorage pattern already used elsewhere in this file, but keyed by
// Firebase uid (not just "this device") so a shared tablet handed to a different person never
// shows them someone else's half-built cart — see readPersisted/writePersisted's own callers for
// exactly where each is read/written and cleared.
const PERSIST_MAX_AGE_MS = 8 * 60 * 60 * 1000; // one work shift — older than this reads as abandoned, not worth restoring
function cartStorageKey(uid: string): string { return 'opd-cart-' + uid; }
function recvStorageKey(uid: string): string { return 'opd-recv-' + uid; }
/** What belongs to the whole receipt: lines that came back after a reload without their slip number were booked without one, and the same paper could then go in again unasked. */
function recvHeadStorageKey(uid: string): string { return 'opd-recvhead-' + uid; }
type RecvHead = Pick<AppState, 'recvNo' | 'recvKind' | 'recvLender'>;
function returnCartStorageKey(uid: string): string { return 'opd-returncart-' + uid; }
// Bug fix (stability audit finding): cart/recvItems/returnCart got crash recovery above, but
// four other in-progress forms that also cost real staff time to rebuild — adjust/คืนยา,
// the pasted/parsed HOSxP reconciliation text, and a parsed usage-import
// file — stayed purely in-memory, same gap the comment above this block already describes for
// cart/recvItems ("a crashed tab, an accidental swipe-back/refresh, or the tablet's own hourly
// SW-update check landing badly"). Same key-per-uid pattern, same 8-hour staleness window.
// นับสต็อก: numbers typed along a shelf but not saved yet (both places) — the one long job that still vanished when a phone reloaded the tab.
function countStorageKey(uid: string): string { return 'opd-count-' + uid; }
type CountPersisted = { floor: AppState['countInputs']; sub: AppState['subCountInputs'] };
function adjStorageKey(uid: string): string { return 'opd-adj-' + uid; }
function hosxpStorageKey(uid: string): string { return 'opd-hosxp-' + uid; }
// The last reconcile's result card + undo data must survive the auto-update reload that can follow right after a commit.
function reconcileResultStorageKey(uid: string): string { return 'opd-hosxp-result-' + uid; }

// Real-world request: "ป้องกันการแนบไฟล์ผิดวัน...ตอนนี้ไม่รู้อะไรเลย" — hosxpCoveredFrom used to
// default to a blind "yesterday only" no matter what the LAST reconcile actually covered,
// relying entirely on the admin noticing and manually widening it for a catch-up (the "เช้าวัน
// จันทร์...ศุกร์ เสาร์และอาทิตย์" case documented throughout this file's commitReconcile/
// fetchReconcileGaps comments) — a real, easy slip that silently drops Friday/Saturday's
// coverage the moment nobody remembers to widen the range by hand. Picks up exactly where the
// last reconcile's own covered range left off instead, so the ordinary Monday case needs zero
// extra taps to get right — matches lastReconcileCoveredToIso()'s own doc comment (selectors.ts).
// Clamped to HOSXP_AUTO_CATCHUP_MAX_DAYS so a very old/long-unreconciled gap doesn't silently
// propose auto-covering weeks of history in one file — that needs a deliberate, manual decision
// by whoever's fixing it, not a guess this function makes on their behalf.
/** Least time between two redraws while many drugs change one after the other (see latestOnly). Tests look at the screen right after each change. */
const REDRAW_MS = import.meta.env.MODE === 'test' ? 0 : 200;
const HOSXP_AUTO_CATCHUP_MAX_DAYS = 14;
/** `lastCoveredTo`: effectiveLastCoveredTo(), the day the home screen counts from — the newest 300 rows alone may hold no deduction after a morning of counting. */
export function smartHosxpCoveredFrom(lastCoveredTo: string | null, yesterdayIso: string): string {
  if (!lastCoveredTo) return yesterdayIso;
  const nextDayTs = new Date(lastCoveredTo + 'T00:00:00+07:00').getTime() + DAY;
  if (nextDayTs < Date.now() - HOSXP_AUTO_CATCHUP_MAX_DAYS * DAY) return yesterdayIso;
  const nextDayIso = isoDate(nextDayTs);
  return nextDayIso <= yesterdayIso ? nextDayIso : yesterdayIso; // already caught up (or ahead) — normal case
}
// Bug fix (audit finding): adjHn (the patient's HN — real identifying info, not just a UI
// field) used to be included here, written to plaintext localStorage for up to
// PERSIST_MAX_AGE_MS (8h) same as everything else in this crash-recovery snapshot. Everything
// else here is just drug/qty/reason/note — nothing patient-identifying — so dropping adjHn is
// enough to close that exposure without losing the rest of this feature's value; see
// writePersisted's own call site below, which no longer includes it. A restored form simply
// asks for the HN again (one field) instead of the whole thing — commitAdjust/commitReturnCart
// both already hard-stop with a toast if it's still empty, so this can't silently commit
// without one.
type AdjPersisted = { adjType: AppState['adjType']; adjSearch: string; adjMed: string | null; adjQty: string; adjReason: string; adjNote: string };
type HosxpPersisted = {
  hosxpText: string; hosxpRows: AppState['hosxpRows']; hosxpConfirmFuzzy: boolean; hosxpCoveredFrom: string; hosxpCoveredTo: string;
  hosxpAppliedRowIndexes: number[]; hosxpKey?: string | null;
  hosxpFileInfo?: AppState['hosxpFileInfo']; hosxpDateConfirmed?: boolean;
};
/** The screens that open on their own, so that a new version taking over can put the person back where they were. */
const AFTER_UPDATE: ReadonlySet<Screen> = new Set<Screen>(['transfer', 'reconcile', 'receive', 'count', 'report', 'settings', 'more', 'meds']);

function writePersisted<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), value }));
  } catch { /* localStorage unavailable (private mode, quota) — in-memory state still works, just unprotected */ }
}
function readPersisted<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; value?: T };
    if (typeof parsed.ts !== 'number' || Date.now() - parsed.ts > PERSIST_MAX_AGE_MS) {
      localStorage.removeItem(key); // stale — clear it so it never resurfaces on some future login
      return null;
    }
    return parsed.value ?? null;
  } catch { return null; }
}

// A lot's `code` is what a printed "ฉลาก lot" QR encodes AND what the damaged-label manual-
// entry fallback looks up by exact string match after forcing the typed input to uppercase
// (see parseQr/resolveMed) — so it needs to be (a) unique forever, not just within the batch
// it was minted in, and (b) stable under that uppercase normalization.
// Both call sites used to build this from `medId.slice(1) + a per-receive-batch loop index`
// (or Date.now()) — the index resets to 0 on every new receive, so receiving the SAME drug on
// two different days could mint the IDENTICAL lot code; and a Firestore auto-id is mixed-
// case, so a correctly hand-typed code (forced uppercase by the manual-entry path) could
// never match the mixed-case original stored in `code` — "กรอกรหัสด้วยมือ" was silently
// broken for most real lots. Built instead from the med's own human-readable `code` (already
// uppercase, already stable) plus the new lot document's own globally-unique ref id.
function genLotCode(medCode: string | undefined, medId: MedId, lotRefId: string): string {
  const base = (medCode || medId).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return 'LOT-' + base + '-' + lotRefId.slice(-6).toUpperCase();
}

// Bug fix (usability): bin/binIpd/binSub text is never itself encoded into a QR — the
// printed labels' QR always carries the med's own code, this is just the display text on
// the tag (and what a scanned FLOOR location QR, a separate fixed LOCS list, gets matched
// against) — so there was never a real QR-format reason to reject Thai script or "-", even
// though staff naturally write shelf codes like "ตู้ยา-1" in Thai. Widened to match sanitizeBin
// (MedsScreen.tsx) exactly, so the client-side preview and this server-side write can never
// disagree about what's a valid shelf code.
function normBin(v: string): string {
  return v.trim().toUpperCase().replace(/[^A-Z0-9\u0E00-\u0E7F-]/g, '').slice(0, 10);
}

// Thai label for every TxType/AuditType this app ever logs — shared by exportAudit() and
// exportAllReports() (both need to turn a raw type string into something a person reading a
// spreadsheet actually understands) so a newly added type only ever needs a label added once,
// in one place. Module-scope (not per-render state) since it's a pure constant.
/** 'floor' as it is called on screen; every other place is already written in words. */
const placeName = (v: string | undefined): string => (v === 'floor' ? 'หน้างาน' : v || '');
/** An expiry in an export: a lot nobody has read the date of has none, not the year 2126. */
const expIso = (exp: number | undefined): string => (exp != null && hasRealExp(exp) ? isoDate(exp) : '-');
const EVENT_TYPE_LABEL: Record<string, string> = {
  login: 'เข้าสู่ระบบ', user_registered: 'สมัครสมาชิก', user_approved: 'อนุมัติบัญชี', user_rejected: 'ปฏิเสธคำขอสมัคร', user_password_reset: 'รีเซ็ตรหัสผ่านผู้ใช้', user_edited: 'แก้ไขข้อมูลบัญชี', user_role_changed: 'เปลี่ยนบทบาท', user_status_changed: 'เปิด/ปิดบัญชี', par_updated: 'ปรับ par level', qr_manual: 'กรอกรหัส QR ด้วยมือ',
  med_added: 'เพิ่มยาใหม่', med_edited: 'แก้ไขข้อมูลยา', med_status_changed: 'เปิด/ปิดใช้งานยา', med_deleted: 'ลบยาถาวร',
  receive_from_central: 'รับเข้า substock', receive_pending: 'รับเข้า (รออนุมัติ)', receive_rejected: 'ปฏิเสธคำขอรับเข้า', transfer_to_floor: 'เติมหน้างาน',
  adjust: 'ปรับยอด', return: 'คืนยา', damaged: 'ยาเสีย/ชำรุด', expired: 'ยาหมดอายุ', count: 'นับสต็อกหน้างาน', reconcile_hosxp: 'นำเข้า HOSxP',
  hosxp_unmatched: 'ยาที่จับคู่ไม่ได้จาก HOSxP',
  hosxp_miss_reasons: 'ยาที่ไม่ถูกตัดยอดจาก HOSxP (พร้อมเหตุผล)',
  hosxp_day_report: 'สรุปเหตุผลรายวันของการตัดยอด HOSxP',
  ward_move_out: 'ย้ายชั้นวาง (ต้นทาง)', ward_move_in: 'ย้ายชั้นวาง (ปลายทาง)',
  stock_drift_detected: 'ตรวจพบความเพี้ยนของยอดคงคลัง (ตรวจสอบอัตโนมัติ)',
  med_data_repair: 'ซ่อมแซมข้อมูลวันที่นับสต็อกที่เสีย',
  reconcile_range_fixed: 'แก้ช่วงวันที่ของรอบตัดยอด HOSxP (สคริปต์ดูแลระบบ)',
};

// Bug fix: เลขที่ใบเบิก used to be pre-filled with an invented number ('REQ-6908-14x'). It looked real, so nobody retyped it and every
// receive on record carried a made-up requisition number that matches no paper slip. The field now starts empty (and is emptied after each
// receive); a receive saved without one says so instead of naming a document that does not exist.
const cleanSigners = (v: unknown): ReqSigners => Object.fromEntries(REQ_SIGNERS.flatMap(({ id }) => { const n = (v as Record<string, unknown> | null | undefined)?.[id]; return typeof n === 'string' && n.trim() ? [[id, n.trim().slice(0, 80)]] : []; }));
const signersFor = (names: ReqSigners) => REQ_SIGNERS.map(({ id, role }) => ({ role, name: names[id] ?? '' }));

/** The requisition as the warehouse gets it: the old sheet's four signatures and an empty column for what is approved. */
/** Note on a requisition line the app cannot work out: the warehouse's large container, divided here (data/warehouseBulk.ts). */
const BULK_NOTE = 'คลังจ่ายเป็นขวดใหญ่ — นับขวดที่ยังไม่แบ่งแล้วกรอกเอง';
/** One sheet, as the screens name it: a category's current one, or an archived one. */
export interface ReqSheetRef { category: ReqCategory; printedAt: number; sheetId?: string | undefined }
const datedBody = (b: WhSheetBody, period: RoundKey, at: number): WhSheetBody => (b.dated ? { ...b, series: roundLong(period), sub: 'พิมพ์วันที่ ' + thDate(at) + ' — ' + b.sub } : b);
const roundTally = (r: WhRequestRound) => { const l = Object.values(r.lines ?? {}).filter((x) => x && x.qty > 0); return { asked: l.length, full: l.filter((x) => (x.receivedQty ?? 0) >= x.qty).length, part: l.filter((x) => (x.receivedQty ?? 0) > 0 && x.receivedQty! < x.qty).length }; };
const printRequisitionBody = (b: WhSheetBody, by: string): boolean => printPickListSheet(b.rows, b.heading, b.sub, { bin: '', qty: 'จำนวนขอเบิก' }, { printedBy: by }, ['ผู้ขอเบิก', 'ผู้จ่าย', 'ผู้อนุมัติ', 'ผู้รับของ'], b.held, { approveCol: true, signers: b.signers ?? signersFor({}), ...(b.banner ? { banner: b.banner } : {}), ...(b.series ? { series: b.series } : {}) });

/** The shelf's record of a batch that goes straight there (a drug with no substock), so that its expiry is watched like any other. Kept only when the date is known. */
const shelfLot = (medId: string, lotNo: string | undefined, exp: number, qty: number) => ({ medId, ...(lotNo ? { lotNo } : {}), exp, qty: increment(qty) });

/** Lines of a receipt, of its cancellation, or of a HOSxP file that travel in one commit. */
const LINES_PER_COMMIT = 20;
/** What rows running side by side left at their own index, in the order of the file. */
const inOrder = <T,>(at: T[]): T[] => at.filter(() => true);
/** a count-type row, so every ledger and the drift check read it as a correction of that place */
const recvNoLabel = (no: string) => 'ใบเบิก ' + (no.trim() || 'ไม่ระบุเลขที่');
/** Of the lines one receipt has opened: what was set against a real slip or given back decides, then the one still open. */
const advanceOf = (l: readonly Advance[]): Advance | undefined => l.find((a) => a.settled > 0) ?? l.find((a) => a.open) ?? l[0];

// Bug fix (type-safety audit): every onSnapshot listener below used to cast a raw Firestore
// doc straight to its TS type (`{ id: d.id, ...d.data() } as Med[]` etc.) with zero runtime
// check — a doc missing/mistyping one of these specific numeric fields (a manual Firestore
// console edit, a partial write, pre-migration data, or simply bad data written before the
// matching firestore.rules tightening) would silently produce an object that LIES about its
// own type, and the resulting NaN/undefined would propagate through every sum/comparison that
// reads it (par suggestions, low-stock flags, printed requisitions, reports) with no error
// anywhere. Guards ONLY the numeric fields that feed arithmetic and have no other fallback —
// deliberately does NOT touch `exp` on Lot/FloorLot/PendingReceive: selectors.ts and this file
// already have an established `?? Infinity` convention for a missing exp (see e.g.
// selectors.ts's FEFO sort), and defaulting it here would conflict with that existing,
// correct handling rather than fix anything. Number.isFinite also rejects Infinity/NaN, so
// this doubles as a client-side backstop for data written before firestore.rules' own
// isNonNegNum() upper-bound fix (see firestore.rules) took effect.
function numOr(raw: Record<string, unknown>, key: string, fallback: number): number {
  const v = raw[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

// Bug fix (audit finding — unbounded export query): exportReportCsv's "ความคลาดเคลื่อน" tab,
// exportAllReports(), and exportAudit() each getDocs() the FULL txs collection (two of them
// also the full auditLog) with no limit() at all — once a hospital has been live long enough,
// that is potentially tens of thousands of documents pulled into memory in a single request,
// with the person who clicked "export" having no idea how big that pull is and no way to back
// out once it starts. Deliberately does NOT cap what actually gets exported — every one of
// those functions' own doc comments already states the point is the FULL history, never a
// truncated sample (see exportReportCsv's "a compliance report can't silently drop everything
// before that cutoff") — this only makes the size visible and gives a cancel option before
// committing to the real fetch. getCountFromServer() reads server-side aggregate metadata only
// (no documents transferred), so checking "is this huge?" first costs next to nothing even
// when the answer turns out to be yes.
const LARGE_EXPORT_WARN_AT = 5000;
/** Price lines that could not be written yet (offline just after a receipt); no patient data. */
const PRICE_QUEUE = 'opd-price-queue';
const readPriceQueue = (): PriceLine[] => { try { const v = JSON.parse(localStorage.getItem(PRICE_QUEUE) ?? '[]') as unknown; return Array.isArray(v) ? v as PriceLine[] : []; } catch { return []; } };
const writePriceQueue = (v: readonly PriceLine[]) => { try { if (v.length) localStorage.setItem(PRICE_QUEUE, JSON.stringify(v)); else localStorage.removeItem(PRICE_QUEUE); } catch { /* storage full: the prices are lost, the stock is not */ } };
/** A stock movement as one line of the audit log: what, its note, how many. */
const txLine = (x: { name?: string; note?: string; qty?: number; unit?: string }) => (x.name ? x.name + ' — ' : '') + (x.note || '') + (x.qty != null ? ' (' + (x.qty > 0 ? '+' : '') + x.qty + ' ' + (x.unit || '') + ')' : '');
/** Reading every movement ever recorded (14,000+ rows by Dec 2026) takes longer than the 15 s an ordinary save is given. */
const WHOLE_HISTORY_TIMEOUT_MS = 90000;
/** Everything one person can leave half-done on a shared device — cleared at every kind of sign-out, so the next person never saves someone else's numbers. */
const CLEARED_WORK: Partial<AppState> = {
  cart: {},
  search: '', filter: 'auto', wardFilter: 'all',
  recvSearch: '', recvMed: null, recvLot: '', recvExp: '', recvQty: '', recvItems: [], recvKind: null, recvLender: '',
  adjType: null, adjSearch: '', adjMed: null, adjQty: '', adjReason: '', adjNote: '', adjHn: '', returnCart: [], returnCartEdit: null, returnCartRestored: false, whRequested: {}, whRequestedFetchedAt: null, whRoundPrintedAt: null, whRounds: {}, whLeadStats: null, todayReturns: [], lastReturnSaved: null, lastReconcileFetched: null, hosxpSpans: null,
  qrOpen: false, qrManualOpen: false, qrCode: '', qrManualReason: '', qrPurpose: null, scanConfirmMedId: null, lookupMedId: null, sheetScan: null, hadOk: {},
  countInputs: {}, subCountInputs: {}, hosxpText: '', hosxpRows: null, hosxpConfirmFuzzy: false, hosxpCoveredFrom: '', hosxpCoveredTo: '', hosxpAppliedRowIndexes: [], hosxpFileInfo: null, hosxpDateConfirmed: false, attachQueue: [], attachBusy: null, attachNotes: [], hosxpKey: null, netWait: 0, reconcileProgress: null, reconcileResult: null,
  labelSelected: {}, medsFocusId: null, substockFocusId: null, countFocusId: null, countFocusLoc: 'floor', countStartScope: null, recvTrackerStart: null, reqCountCat: 'tab', reqCountMed: null, recvTab: 'in', doneKind: null, doneRows: [], doneNote: '', lastRefill: null, recvProgress: null,
};
async function confirmLargeExport(
  confirmAsync: (message: string) => Promise<boolean>,
  queries: Query<DocumentData>[],
): Promise<boolean> {
  try {
    const counts = await Promise.all(queries.map((q) => getCountFromServer(q)));
    const total = counts.reduce((s, c) => s + c.data().count, 0);
    if (total <= LARGE_EXPORT_WARN_AT) return true;
    return confirmAsync(
      'ข้อมูลที่จะดึงมีทั้งหมดประมาณ ' + nf(total) + ' รายการ — การดึงข้อมูลขนาดนี้อาจใช้เวลานาน'
      + ' และใช้โควต้าอ่านข้อมูลฟรีของวันนี้ราว ' + nf(Math.min(100, Math.ceil(total / 500))) + '% (โควต้าเต็มแล้วแอปจะโหลดข้อมูลใหม่ไม่ได้จนถึงบ่าย 3 โมง) ต้องการดำเนินการต่อหรือไม่?'
    );
  } catch {
    // A failed pre-flight count shouldn't block an export that might still succeed on its own —
    // fall through and let the real fetch (which already has its own try/catch) decide.
    return true;
  }
}

// Shared core of mergeWardMeds()/mergeAllWardPairs() — folds ipdMed's floor stock into opdMed's,
// reassigning its lots/floorLots and marking it merged-away. Extracted after an audit finding:
// the two call sites had quietly drifted apart — mergeAllWardPairs' bulk "รวมกันเลย" path
// reassigned `lots` but forgot `floorLots` entirely (a floor-level batch for the IPD med would
// silently orphan, still pointing at a now-inactive, merged-away med id, and drop out of every
// floor-lot-aware view with no error anywhere), while mergeWardMeds' single-pair path already
// handled both correctly. One shared transaction body closes that gap for good, instead of two
// copies that can silently diverge again the next time either one gets its own bug fix.
async function mergeWardPairTx(
  runTx: <T,>(fn: (trx: Transaction) => Promise<T>) => Promise<T>,
  opdMed: Med,
  ipdMed: Med,
): Promise<number> {
  return runTx(async (trx) => {
    const lotSnap = await fetchLotsByMedId(ipdMed.id);
    const floorLotSnap = await fetchFloorLotsByMedId(ipdMed.id);
    // These reads don't depend on each other — firing them concurrently instead of one lot at a
    // time saves real time when a med has several open lots, with no correctness change (each is
    // still read via trx.get(), so Firestore still retries this transaction if any changes before
    // commit).
    await Promise.all([...lotSnap.docs, ...floorLotSnap.docs].map((d) => trx.get(d.ref)));
    const opdSnap = await trx.get(medRef(opdMed.id));
    const ipdSnap = await trx.get(medRef(ipdMed.id));
    const freshOpdFloor = (opdSnap.data() as { floor?: number } | undefined)?.floor ?? opdMed.floor;
    const freshIpdFloor = (ipdSnap.data() as { floor?: number } | undefined)?.floor ?? ipdMed.floor;
    const merged = freshOpdFloor + freshIpdFloor;
    lotSnap.docs.forEach((d) => trx.update(d.ref, { medId: opdMed.id }));
    floorLotSnap.docs.forEach((d) => trx.update(d.ref, { medId: opdMed.id }));
    // Bug fix (audit finding — undersized reorder point after merge): this used to leave
    // opdMed's own parFloor/parSub untouched — fine while each side only had to cover its own
    // ward's demand, but floor/used30/usedPrev30 above are now POOLED OPD+IPD numbers, so a
    // parFloor/parSub sized for OPD-only demand silently undersizes Max for the combined shelf.
    // "ต้องเติมหน้างาน"/urgent-refill thresholds (floorMinOf() is based on parFloor) would then
    // under-alert relative to the drug's real combined usage until someone happens to separately
    // run a par re-suggestion — with nothing here telling anyone that's now needed. Summing both
    // sides' par (same treatment floor/used30/usedPrev30 already get) keeps Max/par sized for the
    // demand it must now cover, with no guessing involved. floorMin is deliberately left as-is:
    // it's always an explicit hand override (never auto-derived) and a wider parFloor can only
    // make an existing floorMin MORE valid relative to it (floorMinOf()'s own stale-floorMin
    // guard — `floorMin <= parFloor` — only gets easier to satisfy as parFloor grows), so there's
    // no new staleness to fix here, and overwriting someone's explicit Min would be presumptuous.
    trx.update(medRef(opdMed.id), {
      shared: true,
      binIpd: ipdMed.bin,
      floor: merged,
      used30: opdMed.used30 + ipdMed.used30,
      usedPrev30: opdMed.usedPrev30 + ipdMed.usedPrev30,
      parFloor: opdMed.parFloor + ipdMed.parFloor,
      parSub: opdMed.parSub + ipdMed.parSub,
      ward: 'opd',
    });
    // Records WHICH surviving med this merge folded into — see Med.mergedInto's own doc comment
    // in types.ts for why fetchFloorLedger/fetchSubstockLedger/SubstockCardScreen's hasNameTwin
    // need this to tell a real ward-merge apart from an unrelated same-name med deactivated for
    // any other reason.
    trx.update(medRef(ipdMed.id), { active: false, floor: 0, mergedInto: opdMed.id });
    return merged;
  });
}

// Every calendar day a 'reconcile_hosxp' tx's covered range (coveredFrom..coveredTo, falling back to
// the single day of its own ts for rows from before those fields existed) spans, mapped to the set
// of med ids deducted for it. Shared by fetchReconcileGaps and fetchReconcileMonth so the two can
// never disagree about which days count as covered. See fetchReconcileGaps' own comment for why a
// Monday catch-up file must mark Fri/Sat/Sun covered, not just "today".
function collectDeductedByDay(docs: { data: () => unknown }[]): Map<string, Set<string>> {
  const deductedByDay = new Map<string, Set<string>>();
  type DedTx = { type: string; medId?: string; qty?: number; reportedQty?: number; ts: number; coveredFrom?: string; coveredTo?: string };
  // "ย้อนการตัดยอด HOSxP" appends a reversal row (positive qty + NEGATIVE reportedQty, same drug + covered range) instead of deleting anything. Without netting,
  // the reversal row itself — and the cancelled original — kept marking those days as deducted, so the gap detector / attach calendar showed a day as done
  // right after it was undone. Net the signed total per drug+range; a day counts only while that total is still positive (same rule as liveReconcileRows).
  const key = (t: DedTx) => t.medId + '|' + (t.coveredFrom ?? '') + '|' + (t.coveredTo ?? '');
  const net = new Map<string, number>(); const reversed = new Set<string>();
  for (const d of docs) {
    const t = d.data() as DedTx;
    if (t.type !== 'reconcile_hosxp' || !t.medId || typeof t.qty !== 'number') continue;
    net.set(key(t), (net.get(key(t)) ?? 0) + (t.reportedQty ?? -t.qty));
    if ((t.reportedQty ?? 0) < 0) reversed.add(key(t));
  }
  for (const d of docs) {
    const x = d.data() as DedTx;
    if (x.type !== 'reconcile_hosxp' || !x.medId) continue;
    if ((x.reportedQty ?? 0) < 0 || (reversed.has(key(x)) && (net.get(key(x)) ?? 0) <= 0)) continue; // a reversal row / a cancelled deduction
    const fromIso = x.coveredFrom || isoDate(x.ts);
    const toIso = x.coveredTo || isoDate(x.ts);
    const fromTs = new Date(fromIso + 'T00:00:00+07:00').getTime();
    const toTs = new Date(toIso + 'T00:00:00+07:00').getTime();
    const daysCovered = Math.max(1, Math.round((toTs - fromTs) / DAY) + 1);
    for (let i = 0; i < daysCovered; i++) {
      const dIso = isoDate(fromTs + i * DAY);
      const set = deductedByDay.get(dIso) || new Set<string>();
      set.add(x.medId);
      deductedByDay.set(dIso, set);
    }
  }
  return deductedByDay;
}

function freshState(): AppState {
  return {
    meds: [], lots: [], floorLots: [], txs: [], users: [], authLog: [], dbReady: false, lotsReady: false,

    authStatus: 'loading', authMode: 'login', myUid: null,
    authUsername: '', authPassword: '', authName: '', authDept: 'เภสัชกรรม', authError: null, authBusy: false, authRemember: true,

    screen: 'login', navStack: [], role: null, online: navigator.onLine, syncing: false, device: 'phone', pending: 0,

    cart: {}, search: '', filter: 'auto', wardFilter: 'all',


    recvNo: '', recvSearch: '', recvMed: null, recvLot: '', recvExp: '', recvQty: '', recvItems: [], recvKind: null, recvLender: '', advances: null,
    pendingReceives: [],

    adjType: null, adjSearch: '', adjMed: null, adjQty: '', adjReason: '', adjNote: '', adjHn: '', returnCart: [], returnCartEdit: null, returnCartRestored: false, whRequested: {}, whRequestedFetchedAt: null, whRoundPrintedAt: null, whRounds: {}, whLeadStats: null, todayReturns: [], lastReturnSaved: null, lastReconcileFetched: null, hosxpSpans: null,

    reportTab: 'aging', labelType: 'med', labelSelected: {}, locScope: 'floor', labelWardScope: 'all',

    qrOpen: false, qrManualOpen: false, qrCode: '', qrManualReason: '', qrPurpose: null, scanConfirmMedId: null, lookupMedId: null, sheetScan: null, hadOk: {},

    doneKind: null, doneRows: [], doneNote: '', lastRefill: null, recvProgress: null, toast: null,

    countInputs: {}, subCountInputs: {}, hosxpText: '', hosxpRows: null, hosxpConfirmFuzzy: false, hosxpCoveredFrom: '', hosxpCoveredTo: '', hosxpAppliedRowIndexes: [], hosxpFileInfo: null, hosxpDateConfirmed: false, attachQueue: [], attachBusy: null, attachNotes: [], hosxpKey: null, netWait: 0, reconcileProgress: null, reconcileResult: null,


    medsFocusId: null,
    substockFocusId: null,
    countFocusId: null, countFocusLoc: 'floor', countStartScope: null, recvTrackerStart: null, reqCountCat: 'tab', reqCountMed: null, recvTab: 'in',

    adminTab: 'users', auditFilter: 'all',
    historyFrom: '', historyTo: '', historyResults: null, historyLoading: false, historyTruncated: false,

    // Bug fix (real-world safety margin): parSubCoverDays was a flat 21 days — exactly the
    // worst-case gap between two central-warehouse deliveries (this hospital's real cycle is
    // weeks 1 and 3 of the month, up to ~2-3 weeks apart depending on the calendar) with ZERO
    // room left for the supplier delay this hospital actually experiences (up to ~1 more week
    // when a manufacturer doesn't ship on time). 21 days meant substock could hit zero exactly
    // when everything was going right, with no buffer for when it doesn't. Bumped to 28 days
    // (~4 weeks: the ~3-week worst-case cycle + about a week of delay buffer, rounded to a
    // clean number) — a fresh/reset deployment starts with real headroom baked in. This is only
    // the default for a project with no meta/settings doc yet; an existing hospital deployment
    // keeps whatever it already has saved until someone updates "par substock สำรอง (วัน)" in
    // หน้าตั้งค่า themselves (see updateGlobalSettings below).
    //
    // parFloorCoverDays similarly bumped 3 → 4: the shelf (หน้างาน) is topped up from substock
    // every weekday but never on เสาร์-อาทิตย์ — a Friday top-up has to last through Friday AND
    // the whole weekend until Monday's top-up, a real 3-calendar-day gap even when everything
    // goes perfectly. 3 days of cover was exactly that gap with zero slack; 4 leaves a day of
    // real margin for the weekend gap plus the ordinary variance of a short-staffed team not
    // always managing every single weekday top-up (see the "เร่งด่วนวันนี้" fill mode above —
    // deferring a merely-below-Min item a day or two is the whole point of that feature, so Max
    // needs enough room to absorb that without the shelf actually running dry).
    expiryWarnDays: 90, parFloorCoverDays: 4, parSubCoverDays: 28, usageStatsRecomputedAt: null, autoPar: true, autoParLast: null, parModel: null, effectiveLeadTimeDays: null,
    idleLogoutMinutes: 30,
    // Real-world request: "ยา HAD ไม่ต้องยืนยันสแกนก่อนครับ ตอนนี้ป้ายชั้นวางยายังไม่ได้ทำ" —
    // TConfirmScreen's high-alert re-scan step (hadPending/startHadScan) needs a physical QR
    // shelf label to scan; a hospital still mid-rollout of its physical labeling has none yet,
    // so the step was unconditionally blocking EVERY high-alert transfer with no way to comply.
    // Defaults to `true` (the gate stays on) — a safety control should fail toward stricter, not
    // silently relax for every fresh session/new deployment before the real Firestore value
    // loads — an admin turns it off explicitly in Settings once they know their labels aren't
    // ready, and back on once they are, same self-service pattern as every other global setting
    // here (see updateGlobalSettings/SettingsScreen.tsx).
    requireHadScan: true,
    lineNotifyCategories: null,
    hosxpIgnoredNames: [],
    reqSigners: {},
    reconcileAcks: [],

    confirmDialog: null,
    promptDialog: null,
    updateAvailable: false,
    checkingUpdate: false,
    idleWarnVisible: false,
    dataSyncPaused: false,
    busy: {},
  } as AppState;
}

/** How a refill sheet is saved. `left`: lines nobody wrote in. `key`: see sheetKey(). `known`: how many refills of this drug the page had already seen. */
export interface SheetSave { full: readonly string[]; left: number; at: number; key: (medId: string) => string; known: (medId: string) => number }

export interface AppCtx {
  state: AppState;
  myProfile: User | null;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  sub: (medId: MedId) => number;
  fefo: (medId: MedId) => ReturnType<typeof fefoLot>;
  fefoFloor: (medId: MedId) => ReturnType<typeof fefoFloorLot>;
  userName: () => string;
  roleLabel: () => string;
  roleLabelOf: (r: Role) => string;
  warn: () => number;
  toast: (t: string) => void;
  /** Answers the currently-shown in-app confirm dialog (state.confirmDialog) — see
   * ConfirmDialog.tsx. */
  respondConfirm: (v: boolean | number) => void;
  /** In-app replacement for window.prompt() — see promptDialog's doc comment in types.ts.
   * Resolves the trimmed text on confirm, null on cancel. Used directly by screens (unlike
   * confirmAsync, which only AppContext's own actions call internally). */
  promptAsync: (message: string) => Promise<string | null>;
  /** the app's own yes/no sheet */
  confirmAsync: (message: string) => Promise<boolean>;
  askSave: (review: SaveReview) => Promise<boolean>;
  /** Answers the currently-shown in-app prompt dialog (state.promptDialog) — see
   * PromptDialog.tsx. */
  respondPrompt: (v: string | null) => void;
  /** Activates the new service worker waiting since state.updateAvailable went true, then
   * reloads once it takes over — see UpdateBanner.tsx. The only place this app ever reloads
   * itself on a version change; never automatic. */
  applyUpdate: () => void;
  /** Dismisses the "มีเวอร์ชันใหม่" banner without applying it — the update stays downloaded
   * and waiting; applyUpdate() (or just closing/reopening the app later) picks it up whenever. */
  dismissUpdate: () => void;
  /** Manual "ตรวจสอบเวอร์ชันล่าสุด" button (MoreScreen.tsx) — re-checks the service worker right
   * now instead of waiting for the hourly/visibility-change timer or the real-time meta/settings
   * push to get around to it. Shows a toast either way: "ใช้งานเวอร์ชันล่าสุดอยู่แล้ว" if nothing
   * new turned up, or nothing extra if it did (state.updateAvailable flipping true and the
   * existing UpdateBanner showing up is signal enough). Never reloads anything itself — same as
   * every other update path, only applyUpdate() does that. */
  checkForUpdateNow: () => Promise<void>;
  /** Dismisses the "จะออกจากระบบอัตโนมัติ" idle warning (IdleLogoutWarning.tsx) and restarts the
   * idle clock from zero — same effect any ordinary activity (click/key/scroll) already has;
   * exposed separately so the warning's own "ยังอยู่" button works even if the person doesn't
   * otherwise touch/click/type anything else on screen. */
  dismissIdleWarning: () => void;
  // ยาใกล้หมดอายุ notification — per-device opt-in, see utils/notify.ts.
  notifyEnabled: boolean;
  notifyPermission: NotificationPermission;
  enableExpiryNotify: () => void;
  disableExpiryNotify: () => void;
  // ยาต่ำกว่า Min notification — same per-device opt-in shape, independent toggle.
  lowStockNotifyEnabled: boolean;
  enableLowStockNotify: () => void;
  disableLowStockNotify: () => void;
  go: (s: Screen) => void;
  back: () => void;
  /** Marks whether a form with real unsaved edits is currently open — see go()'s own doc
   * comment. Call with `true` while dirty, `false` once saved/cancelled/reset (including on
   * unmount, so a stale `true` can't outlive the form itself). */
  setFormDirty: (dirty: boolean) => void;
  /** For any dismiss path other than go() that can close a dirty form — resolves true (safe to
   * proceed) immediately if nothing's dirty, otherwise asks first. See BottomSheet usage in
   * MedsScreen.tsx for the intended caller. */
  confirmLeaveIfDirty: () => Promise<boolean>;

  // auth
  setAuthMode: (m: AuthMode) => void;
  setAuthUsername: (v: string) => void;
  setAuthPassword: (v: string) => void;
  setAuthName: (v: string) => void;
  setAuthDept: (v: string) => void;
  setAuthRemember: (v: boolean) => void;
  signIn: () => void;
  signUp: () => void;
  logout: () => void;
  setDevice: (d: 'phone' | 'tablet') => void;
  seedDatabase: () => void;

  // transfer
  setSearch: (v: string) => void;
  setFilter: (f: AppState['filter']) => void;
  setWardFilter: (w: AppState['wardFilter']) => void;
  /** `opts.step`: the first + on an empty cart adds exactly ONE box/step (the เติมหน้างาน list's own + button) instead of jumping to the suggested fill-to-Max amount (the home quick-add / QR-scan default). */
  bump: (id: MedId, d: number, opts?: { step?: boolean }) => void;
  setCartQty: (id: MedId, raw: string) => void;
  printPickList: () => void;
  printTodayReplenishList: (gap?: boolean) => void;
  printWarehouseRequestList: () => void;
  /** Issues a category's requisition: replaces the round, archives the sheet, prints it. `seen` = the round the person was looking at; `coming` = drugs of the old round already on their way. */
  printWarehouseRequestByCategory: (category: ReqCategory, opts?: { seen?: number | null; coming?: readonly string[]; period?: RoundKey }) => Promise<boolean | undefined>;
  /** Records or corrects the round and the day a sheet was handed over; `sentOn: null` = not handed over yet. */
  editRequisitions: (sheets: readonly ReqSheetRef[], change: { period?: RoundKey; sentOn?: string | null }) => Promise<boolean | undefined>;
  /** Calls off the current sheet of a category; the one it had replaced comes back into force. */
  voidRequisition: (sheet: ReqSheetRef) => Promise<boolean | undefined>;
  /** what the sheet would say if it were issued now; nothing is recorded */
  previewRequisition: (category: ReqCategory, coming?: readonly string[]) => WhSheetBody;
  reprintRequisition: (sheet: WhRequestSheet) => void;
  /** Names under the signature lines of the requisition (admin). */
  saveReqSigners: (names: ReqSigners) => Promise<boolean>;
  printRequisitionCheck: (category: ReqCategory) => void;
  removeFromCart: (id: MedId) => void;
  /** Empties the whole fill cart in one action — the only way out of a mis-built cart used
   * to be removing rows one at a time (or committing a transfer nobody wanted). */
  clearCart: () => void;
  commitTransfer: () => void;
  /** Books one drug of the basket and leaves the rest and the page alone; true = on the shelf. */
  refillOne: (id: MedId, onSend?: () => void, /** read the entry back first */ ask?: boolean) => Promise<boolean | undefined>;
  /** What was picked along a printed sheet, in one save. `full`: drugs whose place holds no more. `left`: lines without an amount. → the drugs saved, null = not confirmed. */
  refillSheet: (cart: Record<string, number>, sheet: SheetSave) => Promise<{ saved: string[]; /** on the shelf before: not booked again */ already: string[] } | null | undefined>;
  refillSheetNow: (gap?: boolean) => RefillSheet | null;

  // receive
  setRecvNo: (v: string) => void;
  setRecvSearch: (v: string) => void;
  pickRecvMed: (medId: MedId) => void;
  setRecvLot: (v: string) => void;
  setRecvExp: (v: string) => void;
  setRecvQty: (v: string) => void;
  /** `scanNext: true` adds the item then reopens the camera for the next receive scan — see
   * ReceiveConfirmSheet.tsx (same "one scan, one confirm" request as ScanConfirmSheet). */
  addRecv: (opts?: { scanNext?: boolean }) => void;
  /** Closes ReceiveConfirmSheet without adding — resets the in-progress pick/lot/exp/qty. */
  cancelReceivePick: () => void;
  removeRecvItem: (i: number) => void;
  commitReceive: (only?: unknown, opts?: { ask?: boolean }) => Promise<boolean | undefined>;
  approvePendingReceive: (id: string) => void;
  rejectPendingReceive: (id: string, reason: string) => void;
  goReceiveFor: (medId: MedId) => void;

  // ward move

  // adjust
  pickAdjType: (t: AdjType) => void;
  setAdjSearch: (v: string) => void;
  pickAdjMed: (medId: MedId) => void;
  setAdjQty: (v: string) => void;
  setAdjReason: (v: string) => void;
  setAdjNote: (v: string) => void;
  setAdjHn: (v: string) => void;
  commitAdjust: (ask?: unknown) => void;
  commitSingleReturn: (ask?: unknown) => void;
  /** Reloads which drugs are on the latest printed requisitions (≤ once / 10 min unless forced) — see AppState.whRequested. */
  refreshWhRequested: (force?: boolean) => Promise<void>;
  setLotExpiry: (lotId: LotId, v: { exp: number; qty: number; lotNo?: string | undefined }) => Promise<boolean | undefined>;
  /** "ใบตรวจนับก่อนเบิก" of one category. */
  /** `med`: the drug whose line is open when the page comes up */
  goReqCount: (cat: ReqCategory, med?: MedId) => void;
  goReceiveTracker: (which: import('../types').TrackerStart | null) => void;
  setRecvTab: (tab: AppState['recvTab']) => void;
  addRecvMany: (lines: readonly RecvLine[], title?: string) => Promise<boolean>;
  /** `mine`: rows of the receipt on this screen, which do not count as "before" */
  slipReceipts: (recvNo: string, mine?: ReadonlySet<string>) => Promise<{ rows: Tx[]; settled: Advance[]; ever: Tx[] }>;
  rowsSince: (since: number) => Promise<readonly CountRow[]>;
  fetchFullRows: (ids: readonly string[]) => Promise<Tx[]>;
  setRoundReceived: (medId: string, seen: number, to: number) => Promise<void | undefined>;
  receiveSlip: (lines: readonly RecvLine[], opts?: { stay?: boolean; sent?: () => void; ask?: boolean }) => Promise<boolean>;
  refreshAdvances: () => Promise<void>;
  loadMedPrices: () => Promise<MedPrices[]>;
  closeAdvance: (id: string) => void;
  /** borrowed goods went back to where they came from: out of substock, no longer owed */
  returnAdvance: (id: string) => void;
  /** the warehouse accepted all of these: one question, one save */ acceptAdvances: (ids: readonly string[], title: string) => void;
  /** the day goods on loan were promised back ('' = none) */ setLoanDue: (ids: readonly string[], due: string) => Promise<boolean>;
  /** Marks the whole receipt as goods received before their real slip, or takes the mark off. */
  setRecvKind: (kind: RecvKind) => void;
  setRecvLender: (name: string) => void;
  addToReturnCart: () => Promise<void>;
  removeReturnCartItem: (i: number) => void;
  /** Loads cart line `i` back into the return form to edit it (qty / reason / note / drug); saved with addToReturnCart (replaces the line in place). */
  editReturnCartItem: (i: number) => Promise<void>;
  cancelReturnCartEdit: () => void;
  /** Hides the "บันทึกคืนยาแล้ว" card; `reuseHn` puts that patient's HN back for another return. */
  dismissReturnSaved: (reuseHn?: boolean) => void;
  commitReturnCart: (ask?: unknown) => void;
  /** Cancels one of the caller's recent stock COUNTS (floor: lossless; substock: only when the count had ADDED stock). Appends a reversal tx — nothing is edited or deleted. */
  reverseCount: (tx: import('../types').Tx) => Promise<void>;
  /** "ลงผิดที่": cancel one count and open the other place's count tab on that drug with the same number filled in. */
  moveCountPlace: (tx: import('../types').Tx) => Promise<void>;
  reverseMove: (tx: import('../types').Tx) => Promise<void>;
  /** What putting a received line right depends on, from the server. Null: there is no such row. */
  loadReceipt: (id: string) => Promise<ReceiptFacts | null>;
  /** "แก้ไข": the right quantity, or whether the warehouse has accepted it. 'changed': something moved since `seen` was read, nothing was saved. */
  editReceipt: (seen: ReceiptFacts, to: { qty: number; waiting: boolean; keep: boolean }) => Promise<'saved' | 'changed' | undefined>;
  /** A whole receipt taken back: by its slip number, or the given rows when it has none. */
  reverseReceipt: (rows: readonly Tx[], no: string) => Promise<void | undefined>;
  /** Loads today's `returns` rows into state.todayReturns (duplicate warning + cancel list). */
  refreshTodayReturns: () => Promise<void>;
  /** Follows today's returns until the returned function is called. */
  followTodayReturns: () => () => void;
  /** Cancels one return: appends a reversal row (txs + returns are append-only) and takes the qty back off the floor. */
  reverseReturn: (rec: import('../types').DrugReturnRecord) => Promise<void>;
  fetchDrugReturns: (fromDate: string, toDate: string) => Promise<import('../types').DrugReturnRecord[]>;
  /** per-month dispensed summaries (meta/dispensed-YYYY-MM) for the return rate on the returns dashboard */
  fetchDispensedMonths: (months: string[]) => Promise<import('../utils/returnRates').DispensedMonth[]>;
  exportDrugReturnsCsv: (records: import('../types').DrugReturnRecord[]) => Promise<void>;
  /** Every transaction saved between two ISO dates, both included. */
  fetchTxsBetween: (fromDate: string, toDate: string) => Promise<Tx[]>;
  fetchFloorRefills: (fromDate: string, toDate: string) => Promise<Tx[]>;
  exportFloorRefillsCsv: (records: Tx[]) => Promise<void>;
  scrapLot: (lotId: LotId) => void;
  scrapFloorLot: (lotId: FloorLotId) => void;

  // report
  setReportTab: (t: AppState['reportTab']) => void;
  exportReportCsv: () => void;
  exportAllReports: () => void;
  printExecutiveSummary: () => void;

  // labels
  setLabelType: (t: AppState['labelType']) => void;
  /** Switches the "ฉลากตัวยา"-style shelf-strip labels the "ฉลากชั้นวาง" tab's substock mode
   * builds between the floor's own bin/binIpd and substock's binSub — see AppState.locScope. */
  setLocScope: (s: AppState['locScope']) => void;
  /** Scopes the "ฉลากตัวยา" tab to one ward's shelf-strip labels only — see
   * AppState.labelWardScope. */
  setLabelWardScope: (s: AppState['labelWardScope']) => void;
  /** Toggle one med in the label picker (see LabelsScreen.tsx). */
  toggleLabelSelected: (medId: MedId) => void;
  /** Check every one of the given med ids at once — used for the picker's "เลือกทั้งหมด" over
   * whatever's currently matching the search box, not literally every med in the formulary. */
  selectAllLabels: (medIds: MedId[]) => void;
  clearLabelSelected: () => void;
  printLabels: () => void;

  // settings / par
  applyOnePar: (medId: MedId, which: 'sub' | 'floor') => void;
  applyAllSuggested: () => void;
  setAllMinHalfOfMax: () => void;
  setAllMinSuggested: () => void;
  setParSub: (medId: MedId, v: string) => void;
  setParFloor: (medId: MedId, v: string) => void;
  setMedBin: (medId: MedId, v: string) => void;
  /** Quick-fix counterpart to setMedBin for the substock shelf code — see its own doc comment
   * at the implementation. Used by MedsScreen's "ข้อมูลยังไม่ครบ" filtered list. */
  setMedBinSub: (medId: MedId, v: string) => void;
  /** Quick-fix counterpart for category — see its own doc comment at the implementation. */
  setMedCategory: (medId: MedId, categoryId: string) => void;
  /** Quick-fix counterpart for route (ยากิน/ยาฉีด/อื่นๆ) — see its own doc comment at the
   * implementation. */
  setMedRoute: (medId: MedId, route: '' | RouteType) => void;
  setMedReqCategory: (medId: MedId, cat: NonNullable<Med['reqCategory']>) => void;
  recomputeUsageStats: () => void;
  /** See its own doc comment at the implementation — computes Med.weekdayPeakFactor/
   * weekdayPeakDay AND Med.peakDayQty/peakDayDate from real reconcile_hosxp history, feeding
   * suggestPar()'s floor/sub par sizing. */
  analyzeWeekdayUsage: () => void;
  ignoreHosxpName: (fileText: string, ignore: boolean) => Promise<void>;
  /** Admin: mark a working day as already reconciled (or undo) although no import is recorded under that date. Display only. */
  ackReconcileDay: (iso: string, ack: boolean, note?: string) => Promise<void>;
  /** Admin: edit another account's display name / department (names must stay unique). */
  editUserProfile: (id: string, input: { name: string; dept: string }) => Promise<boolean>;
  updateGlobalSettings: (patch: Partial<{ expiryWarnDays: number; parFloorCoverDays: number; parSubCoverDays: number; idleLogoutMinutes: number; requireHadScan: boolean; autoPar: boolean; lineNotifyCategories: string[] | null }>) => void;

  // meds (formulary) management
  // Bug fix (flow friction): returns whether the add actually succeeded — MedsScreen's "add
  // med" form used to close (discarding every field just typed) right after firing this,
  // regardless of outcome, since it had no way to tell a failure apart from a success without
  // awaiting a real signal back.
  addMed: (input: { name: string; unit: string; dosageForm: string; price: number; had: boolean; fridge?: boolean | undefined; bin: string; binSub?: string | undefined; parSub: number; parFloor: number; floorMin?: number | undefined; subMin?: number | undefined; ward: Ward; noSubstock: boolean; volatility?: number | undefined; shared?: boolean | undefined; binIpd?: string | undefined; category?: string | undefined; packSize?: number | undefined; route?: RouteType | undefined; hosxpAliases?: string[] | undefined; whCode?: string | undefined; reqCategory?: ReqCategory | undefined }) => Promise<boolean | undefined>;
  // Bug fix (flow friction): same shape as addMed above — MedsScreen's edit-med sheet used to
  // close (discarding every edited field) right after firing this, regardless of outcome.
  // `baseline`: the med record as it looked when the edit form was first opened (frozen by the
  // caller — see MedsScreen.tsx's editBaselineRef — since a live-updating read taken only at
  // submit time would already reflect a concurrent edit, masking the exact race this exists to
  // catch). Pass null when there's no meaningful baseline to compare against (there shouldn't
  // be a legitimate caller of updateMedFull without one, but it's optional rather than required
  // so a future caller can't be forced to fabricate one).
  updateMedFull: (medId: MedId, input: { name: string; unit: string; dosageForm: string; price: number; had: boolean; fridge?: boolean | undefined; bin: string; binSub?: string | undefined; parSub: number; parFloor: number; floorMin?: number | undefined; subMin?: number | undefined; parLocked?: boolean | undefined; shelfCap?: number | undefined; ward: Ward; noSubstock: boolean; volatility: number; shared?: boolean | undefined; binIpd?: string | undefined; category?: string | undefined; packSize?: number | undefined; route?: RouteType | undefined; hosxpAliases?: string[] | undefined; whCode?: string | undefined; reqCategory?: ReqCategory | undefined }, baseline: Med | null) => Promise<boolean | undefined>;
  /** Merges an existing OPD/IPD ward-pair (same name, one 'opd' one 'ipd' record) into a
   * single pooled record — see Med.binIpd. Survives as the OPD-ward record with the IPD
   * record's bin code carried over as `binIpd`; floor/used30/usedPrev30 are summed (not
   * re-derived — see mergeWardMeds() for why); the IPD record's lots are reassigned onto the
   * survivor, then it's deactivated with its floor zeroed. Irreversible from the UI. */
  mergeWardMeds: (medIdA: MedId, medIdB: MedId) => void;
  /** mergeWardMeds() applied to every still-separate OPD/IPD pair in the formulary at once —
   * "รวมกันเลย" instead of clicking through each pair one at a time. */
  mergeAllWardPairs: () => void;
  /** Flips every active, not-yet-shared med to shared in one go — the fix for a formulary
   * that has no separate IPD records at all yet (mergeAllWardPairs finds nothing to fold
   * together there, since there's no second record's stock to combine). */
  shareAllMeds: () => void;
  /** Bulk-fills Med.category from each med's own name via the keyword engine in
   * data/categorySuggest.ts — only touches meds with no category set yet, only when a
   * keyword actually matches. Never overwrites a human's existing choice. */
  autoCategorizeAll: () => void;
  autoRouteAll: () => void;
  toggleMedActive: (medId: MedId) => void;
  /** Flags a med's supply chain as temporarily broken — see Med.outOfStockSince's own doc
   * comment and startStockHold()'s. `reason` is required; `expectedReturnAt` is optional. */
  startStockHold: (medId: MedId, reason: string, expectedReturnAt?: number) => void;
  /** Clears an active hold started by startStockHold() above, with an optional resolution
   * note (e.g. "ได้ของจากบริษัทใหม่แล้ว") carried into the audit log alongside how long it
   * lasted. No-ops if the med has no active hold. */
  endStockHold: (medId: MedId, note?: string) => void;
  deleteMed: (medId: MedId) => void;
  deleteAllInactiveMeds: (medIds?: string[]) => void;
  /** Admin-only, permanently deletes every tx document (substock card ledger, report stats,
   * usage-rate history) without touching current floor/lot quantities — see its doc comment
   * in AppContext.tsx for the full "why" and scope. Double-confirmed (confirmAsync + a typed
   * "RESET" via promptAsync) since it's the widest-blast-radius destructive action in the app. */
  resetAllStockLedgers: () => void;
  /** Admin-only, permanently zeroes every med's floor and deletes every lots document (so
   * substock, floor's exact counterpart, goes to 0 too) — never touches name/code/par/bin/
   * price/etc. See its doc comment in AppContext.tsx. Same double-confirmation as
   * resetAllStockLedgers(). */
  resetAllQuantities: () => void;
  /** Read-only — see its own doc comment in AppContext.tsx for the real incident that prompted
   * this. */
  scanMedCountTsIssues: () => Promise<MedCountTsIssue[]>;
  /** Admin-only. Pass exactly what scanMedCountTsIssues() returned. */
  repairMedCountTsIssues: (issues: MedCountTsIssue[]) => Promise<boolean>;
  setMedsFocusId: (id: MedId | null) => void;
  goSubstockCardFor: (medId: MedId) => void;
  /** Open / close the one-drug overview sheet (stock on shelf + substock, lots & expiry, recent movement, shortcuts). */
  openLookup: (medId: MedId) => void;
  closeLookup: () => void;
  /** Jump to the drug's record in จัดการรายการยา (admin editing). */
  goMedsFor: (medId: MedId) => void;
  /** Open the count screen on the floor (หน้างาน) tab for just this med, so it can be counted right away. */
  goCountFor: (medId: MedId, loc?: 'floor' | 'sub') => void;
  goCountList: (scope: 'first' | 'zero' | null) => void;
  clearCountFocus: () => void;
  setSubstockFocusId: (id: MedId | null) => void;

  // count
  /** mode: 'recent' (default) bounds the read to the last LEDGER_RECENT_DAYS, with each row's
   * balance anchored backward from the live value — see fetchSubstockLedger's own doc comment
   * (below) for why that's both cheaper AND at least as accurate for recent rows. 'full' is the
   * original unbounded behavior (forward-summed from zero), reserved for an explicit "load full
   * history" action — that's also the only mode a mismatch check against the live balance means
   * anything for (see SubstockCardScreen.tsx's own mismatch calc). */
  fetchSubstockLedger: (medId: MedId, mode?: 'recent' | 'full') => Promise<{ ts: number; type: string; qty: number; note: string; by: string; balance: number }[]>;
  fetchFloorLedger: (medId: MedId, mode?: 'recent' | 'full') => Promise<{ ts: number; type: string; qty: number; note: string; by: string; balance: number }[]>;
  /** dateMs: reconstructed stock as of that instant — see fetchStockAsOf's own doc comment for
   * the backward-from-live-value method and its accuracy caveat. */
  fetchStockAsOf: (dateMs: number) => Promise<{ medId: MedId; medName: string; unit: string; category: string; floor: number; sub: number; value: number }[]>;
  exportStockAsOfCsv: (rows: { medName: string; unit: string; category: string; floor: number; sub: number; value: number }[], dateIso: string) => Promise<void>;
  /** date/date2 are inclusive ISO (YYYY-MM-DD) bounds — see DailyMetrics in types.ts and
   * scripts/collect-daily-metrics.mjs for what populates this collection and how. */
  fetchDailyMetrics: (fromDate: string, toDate: string) => Promise<DailyMetrics[]>;
  exportDailyMetricsCsv: (rows: DailyMetrics[]) => Promise<void>;
  /** Every HOSxP deduction that can cover these days (inclusive ISO bounds), cancelled ones with their cancellation. See utils/dispensedReport.ts. */
  fetchDispensing: (fromDate: string, toDate: string) => Promise<import('../utils/dispensedReport').DispenseRow[]>;
  /** Every movement entered between the two days, and up to 36 days later: a HOSxP file is attached after the days it covers, a cancellation after what it cancels. No staff names. */
  fetchHistory: (fromDate: string, toDate: string) => Promise<import('../utils/txArchive').ArchiveRow[]>;
  /** sinceMs: only records adjusted at/after this ms epoch — see ParAdjustmentRecord in
   * types.ts and applyOnePar/applyAllSuggested for what populates this collection and how. */
  fetchParAdjustments: (sinceMs: number) => Promise<ParAdjustmentRecord[]>;
  setCountInput: (medId: MedId, v: string) => void;
  /** `placeKnown`: the app itself sent the person to this place (counting for a requisition), so the "did you switch tabs?" question is not asked. */
  commitCount: (medId: MedId, quiet?: boolean, value?: number, placeKnown?: boolean, onSend?: () => void, ask?: boolean, /** how the number was worked out, shown in the question */ how?: string) => Promise<boolean | undefined>;
  /** Commits every count typed on the นับสต็อก screen in one action — same discrepancy-log
   * line per drug as commitCount(), about twenty drugs to a commit, just without making someone
   * tap "บันทึก" once per row down a 40-item cycle count. */
  commitAllCounts: (ask?: unknown) => void;

  /** Substock's counterpart to the floor count above — same "type what you physically
   * counted, system fixes the difference" idea, but against the aggregate substock quantity
   * (the sum of this med's lots) instead of `floor`. Substock isn't tracked as one plain
   * number the way floor is (see Lot/subQty in selectors.ts) — a lot carries its own real
   * lotNo/exp — so a counted surplus can't be attributed to any specific real lot and lands
   * in one generic adjustment lot instead (see commitSubCount's comment for why its exp is a
   * deliberate "unknown" sentinel, never a guessed date); a counted shortfall is real
   * shrinkage and comes out of the actual lots FEFO, the same order transfer_to_floor already
   * consumes them in. */
  setSubCountInput: (medId: MedId, v: string) => void;
  commitSubCount: (medId: MedId, quiet?: boolean, value?: number, placeKnown?: boolean, onSend?: () => void, ask?: boolean, how?: string) => Promise<boolean | undefined>;
  /** Batch version of commitSubCount(), mirroring commitAllCounts(). */
  commitAllSubCounts: (ask?: unknown) => void;

  // hosxp reconcile
  setHosxpText: (v: string) => void;
  processHosxp: () => Promise<void>;
  processHosxpFile: (file: File) => void;
  /** Files from a picker, a drop anywhere, a paste or the phone's share sheet: each goes to the screen it belongs to, the first is read at once and the rest wait.
   * `replace`: picked with "เปลี่ยนไฟล์", so it takes the place of the HOSxP file on the screen. */
  attachFiles: (files: readonly File[], opts?: { replace?: boolean; front?: readonly File[] }) => Promise<void>;
  /** The next waiting HOSxP file is read. */
  nextHosxpFile: () => void;
  /** Takes the next waiting slip out of the queue. */
  takeSlipFile: () => File | null;
  dropQueued: (file: File) => void;
  attachWaiting: () => Promise<void>;
  clearAttachNotes: () => void;
  setHosxpConfirmFuzzy: (v: boolean) => void;
  setHosxpCoveredFrom: (v: string) => void;
  setHosxpCoveredTo: (v: string) => void;
  /** `late`: refills made earlier and never entered, booked right before the deduction. */
  commitReconcile: (late?: readonly { medId: MedId; qty: number }[]) => void;
  fetchReconcileGaps: (days: number) => Promise<ReconcileGapDay[]>;
  /** Every calendar day of `monthIso` ('YYYY-MM') with its HOSxP attach status and, for days a
   * regularly-dispensed med got no deduction, the best-known reason. Powers ReconcileScreen's calendar. */
  fetchReconcileMonth: (monthIso: string) => Promise<ReconcileMonthDay[]>;

  // qr
  openScanSearch: (purpose: string) => void;
  closeQr: () => void;
  qrDecoded: (raw: string, manual?: boolean) => void;
  qrManual: () => void;
  setQrCode: (v: string) => void;
  setQrManualReason: (v: string) => void;
  startHadScan: (medId: MedId) => void;
  /** ScanConfirmSheet's three actions — see qrDecodedImpl's transfer branch for how
   * scanConfirmMedId gets set in the first place. */
  confirmScanAndNext: () => void;
  confirmScanAndStop: () => void;
  cancelScanConfirm: (medId: MedId) => void;

  // done
  doneAgain: () => void;

  // admin
  setAdminTab: (t: AppState['adminTab']) => void;
  setAuditFilter: (f: AppState['auditFilter']) => void;
  setUserRole: (id: string, r: Role) => void;
  toggleUserActive: (id: string) => void;
  rejectUser: (id: string) => Promise<void>;
  /** The signed-in user sets their own new password (the forced change after an admin reset). */
  changeMyPassword: (newPassword: string) => Promise<boolean>;
  /** Admin-only. Reads the temporary password the reset workflow stored for `uid` (null if none yet). */
  /** Per-business-day dispensed quantity per med over the last `days` calendar days (ending yesterday),
   * from reconcile_hosxp txs — the input of the Min/Max back-test (ParBacktestTab). Same per-day
   * spreading the usage analysis uses (a multi-day file's qty is split across the days it covers). */
  fetchDemandSeries: (days: number) => Promise<{ dates: string[]; byMed: Map<MedId, number[]> }>;
  fetchTempPassword: (uid: string) => Promise<{ tempPassword: string; createdAt: number } | null>;
  /** Admin-only. Deletes that stored temporary password (do this once the user has been told). */
  clearTempPassword: (uid: string) => Promise<boolean>;
  /** Admin-only. Adds `alias` to the med's hosxpAliases (the HOSxP spelling of this drug) so the
   * next file with that name deducts it. Refuses a name that already resolves to some med. */
  addHosxpAlias: (medId: MedId, alias: string) => Promise<boolean>;
  /** Pharmacist explicitly maps one loaded HOSxP-file row to a med (row `idx` of hosxpRows). Optionally also
   * remembers the file's spelling as that med's HOSxP alias (admin only) so it matches by itself next time. */
  resolveHosxpRow: (idx: number, medId: MedId, saveAlias: boolean) => Promise<boolean>;
  /** Maps many file rows at once (the "accept all safe suggestions" button). */
  resolveHosxpRowsBulk: (pairs: { idx: number; medId: MedId }[], saveAlias: boolean) => Promise<number>;
  /** Reverses the LAST reconcile (floor += what it took, one reversal tx per drug). */
  undoLastReconcile: () => Promise<void>;
  dismissReconcileResult: () => void;
  setHosxpDateConfirmed: (v: boolean) => void;
  discardHosxpFile: (hasDecisions: boolean) => Promise<boolean>;
  unresolveHosxpRow: (idx: number) => void;
  /** What a covered range already took per med, read straight from Firestore (the live txs window only holds the newest 300). */
  fetchPriorReconcile: (from: string, to: string) => Promise<ReconcileCoverage>;
  exportAudit: () => void;
  setHistoryFrom: (v: string) => void;
  setHistoryTo: (v: string) => void;
  searchHistory: () => void;
  clearHistorySearch: () => void;
  fetchExecTxsThisMonth: () => Promise<number | null>;
}

const Ctx = createContext<AppCtx | null>(null);

// Bug fix (audit finding — performance): `value` below is one monolithic object covering the
// ENTIRE app's state, memoized with `state` itself as a dependency — so EVERY patch() anywhere
// (a keystroke in a search box, a cart qty bump, anything) produces a brand-new `value` object,
// and every one of this app's ~40 useApp() consumers re-renders because of it, even components
// with nothing to do with whatever actually changed. Splitting the whole context is a much
// bigger, riskier change (every one of those consumers would need re-checking); this narrower
// SECOND context covers only the handful of always-mounted "chrome" components that sit at the
// root for the entire session regardless of which screen is open (Toast, IdleLogoutWarning,
// UpdateBanner, ConfirmDialog, PromptDialog) — exactly the ones paying that re-render cost on
// literally every interaction anywhere in the app, not just while their own small slice of
// state is relevant. Memoized on only the fields/callbacks they actually read, so its value
// object — and therefore these components — stays referentially stable across any OTHER state
// change.
//
// confirmDialog/promptDialog/respondConfirm/respondPrompt (task: "split AppContext.tsx into
// domain contexts", approached incrementally) — ConfirmDialog.tsx/PromptDialog.tsx are the
// exact same shape of always-mounted root component as Toast, just missed when ChromeCtx was
// first created; they used to read these via the wide useApp() and paid Toast's old re-render
// cost until migrated here too.
interface ChromeCtxValue {
  toast: string | null;
  idleWarnVisible: boolean;
  qrOpen: boolean;
  updateAvailable: boolean;
  confirmDialog: { message: string; options?: string[] | undefined; review?: SaveReview | undefined } | null;
  promptDialog: { message: string } | null;
  dismissIdleWarning: () => void;
  applyUpdate: () => void;
  dismissUpdate: () => void;
  respondConfirm: (v: boolean | number) => void;
  respondPrompt: (v: string | null) => void;
}
const ChromeCtx = createContext<ChromeCtxValue | null>(null);

// Bug fix (security): 'auth/user-not-found' used to get its own distinct message
// ("ไม่พบบัญชีนี้") separate from the wrong-password/invalid-credential message — telling an
// unauthenticated attacker (no account needed) exactly whether a guessed username exists at
// all. Combined with the /usernames enumeration gap fixed in firestore.rules, that made
// building a valid-username list, then focusing password-guessing effort on it, trivial. One
// shared message for "no such account" and "wrong password" gives no such signal — this is the
// same reasoning most login forms use ("invalid username or password", never distinguishing
// which half was wrong).
const AUTH_ERROR_MESSAGES: Record<string, string> = {
  'auth/invalid-email': 'ชื่อผู้ใช้ไม่ถูกต้อง',
  'auth/user-disabled': 'บัญชีนี้ถูกปิดใช้งาน',
  'auth/user-not-found': 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
  'auth/wrong-password': 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
  'auth/invalid-credential': 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
  'auth/email-already-in-use': 'ชื่อผู้ใช้นี้มีคนใช้แล้ว',
  'auth/weak-password': 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร',
  'auth/too-many-requests': 'ลองผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่',
  'auth/network-request-failed': 'เชื่อมต่อเครือข่ายไม่ได้ ลองใหม่อีกครั้ง',
};
function authErrorMessage(e: unknown): string {
  if (e instanceof TimeoutError) return e.message;
  const code = (e as { code?: string })?.code || '';
  return AUTH_ERROR_MESSAGES[code] || 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง';
}

/** What a saved count says about itself, for a press that finds it already booked. */
const countOf = (row: Record<string, unknown>) => ({ delta: Number(row.qty ?? 0), note: String(row.note ?? '') });
/** A booking that was sent and not answered yet. `who` (HN) stays in memory. */
interface OpenBooking { sig: string; key: string; at: number; who?: string }
/** How long a message stays: long enough to be read once at an easy pace. A warning of two lines used to vanish as fast as "บันทึกแล้ว". */
export const toastMs = (t: string): number => Math.min(9000, Math.max(2600, 700 + t.length * 45));
/** Bookings that find themselves again (bookOnce, cancelOnce, sendOnce): pressing the button once more after a lost answer is safe, so nobody is asked to judge. */
/** Nothing typed is left in the receipt: the next one is asked about afresh. */
const kindAfter = (left: readonly RecvItem[]): Partial<RecvHead> => ({ ...(left.some(isTyped) ? {} : { recvKind: null, recvLender: '' }), ...(left.some((it) => !it.no) ? {} : { recvNo: '' }) }); // the number typed for one paper is never the next one's
const SENT_ONCE = new Set(['transfer', 'refill', 'receive', 'reconcile', 'reconcile-undo', 'returnSingle', 'returnCart', 'returnReverse', 'adjust', 'count', 'countAll', 'subCount', 'subCountAll', 'countReverse', 'countMove', 'moveReverse', 'scrapLot', 'closeAdvance', 'approveReceive', 'issueReq']);
const OFFLINE_OWN_MESSAGE = new Set(['signIn', 'signUp', 'exportAll']);

/** How long the live figures must stand still before a reminder is made of them. */
const SETTLED_MS = 8000;
export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(freshState);
  const [myProfile, setMyProfile] = useState<User | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  // Bug fix: the continuous เติมหน้างาน QR scan (scanner stays open across items — see
  // qrDecodedImpl) relies on QrScanner's own debounce to not re-fire the SAME decoded code
  // more than once per 1.5s — but that's a "don't spam every video frame" guard, not a "don't
  // double-add this item" one. If a shelf label lingers in frame past 1.5s (pausing to read
  // the confirmation toast, a shaky hand, or deliberately holding on a shelf-location QR),
  // bump() would run again on a cart entry that's no longer 0, ADDING another step on top of
  // the already-set suggested quantity — silently overshooting par with no indication anything
  // doubled up. This tracks the last medId actually bumped by a scan and how long ago, so a
  // lingering repeat of the exact same drug is ignored; scanning it again after actually
  // moving on and coming back (the real "I need more of this" case) still works normally.
  const lastScanBump = useRef<{ medId: MedId; ts: number } | null>(null);
  // Bug fix: cancelScanConfirm() used to zero the med's WHOLE cart quantity, not just undo this
  // one scan's increment — scanning the same med twice (e.g. split across two bins), confirming
  // the first 20, then scanning again and cancelling THAT second scan wiped the already-confirmed
  // 20 along with it, silently shipping 0 of that drug instead of the intended amount. This
  // tracks what the med's cart quantity was right before the scan that's currently pending
  // confirmation, so cancelling restores exactly that (a no-op if this was a debounced repeat
  // that never bumped anything) instead of always zeroing.
  const lastScanConfirm = useRef<{ medId: MedId; prevQty: number } | null>(null);
  const parDebounce = useRef<Record<string, number>>({});
  const binDebounce = useRef<Record<string, number>>({});
  const binSubDebounce = useRef<Record<string, number>>({});
  // par/bin edits are debounced 500ms so typing a new number doesn't fire a write per
  // keystroke — but a debounce is a real data-loss window: someone types a new par level,
  // taps back or locks the phone within that 500ms, and on many mobile browsers a
  // backgrounded tab's pending setTimeout just never fires. Every debounced write below
  // registers its not-yet-fired callback here (keyed the same as its timer) so the
  // visibility/pagehide flush effect further down can run it immediately instead of losing
  // it, whenever the page is about to actually disappear.
  const pendingFlush = useRef<Record<string, () => void>>({});

  // Every write-side commit action below runs its Firestore work through this instead of
  // calling runTransaction directly. A bare runTransaction can hang indefinitely when the
  // browser reports "online" but can't actually reach Firestore (hospital wifi captive
  // portal, a flaky access point) — the SDK just keeps retrying internally with no ceiling of
  // its own, leaving a "กำลังบันทึก" action spinning forever with no way to know if it worked.
  // withTimeout races it against a 15s clock so that failure mode surfaces as a clear error
  // instead of a silent hang.
  /** How many bookings are waiting for the signal to come back (see sendOnce). */
  const netWaiting = useCallback((w: boolean) => setState((s) => ({ ...s, netWait: Math.max(0, s.netWait + (w ? 1 : -1)) })), []);
  /** Firestore runs `fn` again by itself when the answer to its commit was lost, whether or not that commit was saved. `landed` tells the second run that the first one was:
   * without it a refill that emptied the substock came back as "substock เหลือไม่พอ", and an expiry typed for part of a lot moved that part twice. */
  const saves = useRef(new SaveWatch()).current;
  const runTx = useCallback(<T,>(fn: (trx: Transaction) => Promise<T>, landed?: (trx: Transaction) => Promise<boolean>) => {
    let last: { out: T } | null = null;
    return withTimeout(saves.track(runTransaction(db, async (trx) => {
      if (last && landed && (await landed(trx))) return last.out;
      last = null;
      const out = await fn(trx);
      last = { out };
      return out;
    })));
  }, [saves]);
  // The screen on show right now. A save can take a while on hospital wifi; whoever has moved on to another screen stays there and gets a message instead.
  const screenNow = useRef(state.screen);
  screenNow.current = state.screen;

  // ---------- one booking, saved once ----------
  // The connection can drop AFTER the server saved and BEFORE it said so. Every booking therefore has an id fixed beforehand and looks for its own ledger row
  // first: sent again — by the app itself, or by somebody pressing the button a second time — it finds the row and changes nothing.
  // Kept on the device as well: when saving hangs, most people reload the page. The basket comes back, and so must the id it was sent with.
  const openBookings = useRef<Map<string, OpenBooking> | null>(null);
  const bookings = useCallback((): Map<string, OpenBooking> => (openBookings.current ??= new Map(Object.entries(readDraft<Record<string, OpenBooking>>('sent', auth.currentUser?.uid) ?? {}))), []);
  const keepBooking = useCallback((slot: string, b: OpenBooking | null, quiet = false) => {
    const m = bookings(); if (b) m.set(slot, b); else m.delete(slot);
    if (quiet) return;
    const keep = [...m].filter(([k]) => !/^(sub)?count:/.test(k)).map(([k, { who: _hn, ...x }]) => { void _hn; return [k, x] as const; }); // an HN never stays on the device
    writeDraft('sent', auth.currentUser?.uid, keep.length ? Object.fromEntries(keep) : null);
  }, [bookings]);
  /** `slot`: which button; `sig`: everything that was typed. The same press repeated keeps its id. Other numbers after a press that was never answered: first
   * find out whether that one was saved ('booked-before'), unless it does not matter (`absolute`: a count simply sets the shelf). `who`: the patient. */
  const bookOnce = useCallback(async <T,>(slot: string, sig: string, book: (trx: Transaction, row: (i: number) => DocumentReference) => Promise<T>, booked: (row: Record<string, unknown>) => T, { absolute = false, who }: { absolute?: boolean; who?: string } = {}): Promise<T> => {
    const old = bookings().get(slot);
    const same = !!old && old.sig === sig && (old.who === undefined || old.who === who) && Date.now() - old.at < (absolute ? 3 : 30) * 60000;
    if (old && !same) {
      const landed = !absolute && (await withTimeout(getDoc(txRef(old.key + 'r0')))).exists();
      keepBooking(slot, null, absolute);
      if (landed) throw new Error('booked-before');
    }
    const b: OpenBooking = same ? old : { sig, key: newKey(), at: Date.now(), ...(who !== undefined ? { who } : {}) };
    keepBooking(slot, b, absolute);
    const row = (i: number) => txRef(b.key + 'r' + i);
    const out = await sendOnce(() => runTx(async (trx) => { const seen = await trx.get(row(0)); return seen.exists() ? booked(seen.data() as Record<string, unknown>) : book(trx, row); }), netWaiting);
    keepBooking(slot, null, absolute);
    return out;
  }, [runTx, netWaiting, bookings, keepBooking]);
  /** Several `absolute` bookings (see bookOnce) in one commit: a sheet of a hundred counts used to wait for a hundred commits in a row. Each keeps its own row and
   * its own id, so whichever of them landed before is found again and left alone. */
  const bookGroup = useCallback(async <J extends { slot: string; sig: string }, T>(jobs: readonly J[], book: (trx: Transaction, open: readonly { job: J; row: DocumentReference }[]) => Promise<T[]>, booked: (row: Record<string, unknown>) => T): Promise<T[]> => {
    const keys = jobs.map(({ slot, sig }): OpenBooking => { const old = bookings().get(slot); return old && old.sig === sig && Date.now() - old.at < 3 * 60000 ? old : { sig, key: newKey(), at: Date.now() }; });
    jobs.forEach((j, i) => keepBooking(j.slot, keys[i]!, true));
    const out = await sendOnce(() => runTx(async (trx) => {
      const refs = keys.map((k) => txRef(k.key + 'r0')), seen = await Promise.all(refs.map((r) => trx.get(r)));
      const open = jobs.flatMap((job, i) => (seen[i]!.exists() ? [] : [{ job, row: refs[i]! }])), done = open.length ? await book(trx, open) : [];
      let n = 0;
      return seen.map((x) => (x.exists() ? booked(x.data() as Record<string, unknown>) : done[n++]!));
    }), netWaiting);
    jobs.forEach((j) => keepBooking(j.slot, null, true));
    return out;
  }, [runTx, netWaiting, bookings, keepBooking]);
  /** The lines of the attached file (`key`) that are on their way and not answered yet. Also on the device, for whoever reloads a page that hangs.
   * A row found under the same id with the same time is this device's own. */
  type Entry = import('../types').ReconcileResult['entries'][number];
  /** `done`: what this file has taken so far, one entry per line — the list "ย้อนการตัดยอด" gives back, whole even when the app was closed halfway. */
  type Sent = { key: string | null; rows: Record<number, { id: string; ts: number }>; done: Entry[] };
  const hosxpSentRef = useRef<Sent | null>(null);
  const hosxpSent = useCallback((): Sent => (hosxpSentRef.current ??= readDraft<Sent>('hosxp-sent', auth.currentUser?.uid) ?? { key: null, rows: {}, done: [] }), []);
  /** Notes lines of the file as under way (`x`), as answered (`took`), or as finished with (neither), in one write to the device. */
  const noteSent = useCallback((list: readonly { i: number; x?: { id: string; ts: number }; took?: Entry }[]) => {
    const s = hosxpSent();
    for (const { i, x, took } of list) { if (x) s.rows[i] = x; else if (!took) delete s.rows[i]; if (took) s.done.push(took); }
    writeDraft('hosxp-sent', auth.currentUser?.uid, s);
  }, [hosxpSent]);
  /** Cancels one movement. The cancelling row's id follows from the movement's own, so it can only ever be cancelled once — not by two devices at the same
   * moment, not by a second press after a lost answer. False: it had been cancelled already. */
  const cancelOnce = useCallback(async (id: string, book: (trx: Transaction, row: DocumentReference) => Promise<void>): Promise<boolean> => {
    let sent = false, done = true;
    await sendOnce(() => {
      const again = sent; sent = true;
      return runTx(async (trx) => {
        const row = txRef(id + 'x');
        if ((await trx.get(row)).exists()) { done = again; return; }
        done = true; await book(trx, row);
      });
    }, netWaiting);
    return done;
  }, [runTx, netWaiting]);

  // ---------- theme (light/dark) — a per-device UI preference, not app data, so it lives in
  // localStorage rather than Firestore. Defaults to the OS/browser preference on first visit,
  // then whatever the person picked via the toggle from then on. ----------
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('opd-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* localStorage unavailable (private mode etc.) — fall through to OS preference */ }
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('opd-theme', theme); } catch { /* ignore */ }
  }, [theme]);
  const toggleTheme = useCallback(() => setThemeState((t) => (t === 'dark' ? 'light' : 'dark')), []);

  // ---------- ยาใกล้หมดอายุ notification (per-device opt-in, see utils/notify.ts) ----------
  const [notifyEnabled, setNotifyEnabledState] = useState<boolean>(readNotifyEnabled);
  const [notifyPermission, setNotifyPermission] = useState<NotificationPermission>(currentPermission);
  // Same OS permission as above (one browser permission, not per-topic) — independent opt-in.
  const [lowStockNotifyEnabled, setLowStockNotifyEnabledState] = useState<boolean>(readLowStockNotifyEnabled);

  const patch = useCallback((p: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => {
    setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }));
  }, []);

  // None of the commit-style buttons (ยืนยันการเติมหน้างาน, อนุมัติรับเข้า, บันทึกปรับยอด,
  // etc.) disabled themselves while their async Firestore work was in flight — a fast double
  // tap (very real on a touchscreen, more likely still with any network latency before the
  // screen navigates away) could fire the same commit function twice before React ever
  // re-renders, running two independent transactions against the same cart/lot/floor and
  // silently double-deducting real stock. Wrapping the function itself (not just the button)
  // closes this regardless of how a second invocation might happen — a stray double bind, a
  // second event listener, not just a literal double-tap. Keyed so unrelated items (e.g.
  // approving two different pending receives) don't block each other, only a genuine repeat
  // of the exact same action.
  const busyKeys = useRef<Set<string>>(new Set());
  // Bug fix (double-submit on network timeout) support state — declared here (rather than
  // right next to guardOnce/toastErr below, which each need to be defined elsewhere for their
  // own reasons — see their own comments) so both can close over the same refs regardless of
  // definition order. activeGuardKeys tracks which guardOnce key(s) are actively running their
  // wrapped fn() right now; toastErr reads it to attribute a TimeoutError to the right key even
  // though every commit function catches/handles that error INSIDE its own fn body and never
  // rethrows to guardOnce's own try/catch — there'd be nothing for guardOnce to catch otherwise.
  const activeGuardKeys = useRef<string[]>([]);
  const recentTimeouts = useRef<Map<string, number>>(new Map());
  const TIMEOUT_RETRY_WINDOW_MS = 60000;
  // guardOnce itself is defined further down (right after confirmAsync/respondConfirm), since
  // its own timeout-retry-warning fix needs confirmAsync in scope.

  // ---------- network status (real, not simulated) ----------
  useEffect(() => {
    const on = () => {
      patch({ online: true, syncing: true });
      // Bug fix: the offline banner used to flip straight back to a plain "ออนไลน์" the
      // instant the browser's own online event fired — with no signal that any writes queued
      // while offline (via persistentLocalCache — see firebase.ts) were still being flushed to
      // Firestore in the background. waitForPendingWrites() resolves once that flush actually
      // completes, so "กำลังซิงค์..." only clears once it's genuinely safe to close the app.
      waitForPendingWrites(db).catch(() => {}).finally(() => patch({ syncing: false }));
    };
    const off = () => patch({ online: false, syncing: false });
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [patch]);

  // ---------- flush any debounced par/bin write immediately once the page is about to
  // disappear (tab closed, app backgrounded, phone locked) — see pendingFlush above. This is
  // the only defense against losing the tail end of a 500ms debounce; 'pagehide' covers the
  // actual close/navigate-away, 'visibilitychange' additionally covers a phone browser that
  // suspends timers the instant a tab is backgrounded, before pagehide would otherwise fire.
  useEffect(() => {
    const flushAll = () => {
      const fns = Object.values(pendingFlush.current);
      pendingFlush.current = {};
      fns.forEach((fn) => fn());
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flushAll(); };
    window.addEventListener('pagehide', flushAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushAll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // ---------- auth: who is signed in ----------
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        // Bug-hardening for a shared ward/kiosk device: sign-out used to leave the previous
        // account's meds/lots/txs/users/pendingReceives arrays sitting in memory untouched —
        // never actually WRONG data (every approved account reads the same shared formulary,
        // so it's not a privacy leak), but a stale snapshot from before this device's
        // connection resubscribes could in principle flash for a frame while the next person
        // signs in, before their own fresh onSnapshot delivers. Clearing everything here (and
        // dropping dbReady back to false) means every sign-in — same account or a different
        // one — always starts from the same clean "กำลังโหลดข้อมูล…" state and only ever shows
        // data that arrived AFTER this specific session's listeners went live.
        patch({
          authStatus: 'signedOut', myUid: null, role: null, screen: 'login', navStack: [],
          meds: [], lots: [], floorLots: [], txs: [], users: [], authLog: [], pendingReceives: [], pending: 0, dbReady: false, lotsReady: false,
          ...CLEARED_WORK, // a sign-out nobody pressed (password reset, account removed) must not hand this work to the next person either
        });
        setMyProfile(null);
        setMonitoringUser(null, null);
      } else {
        patch({ myUid: fbUser.uid });
      }
    });
    return unsub;
  }, [patch]);

  /** Who is waiting to hear what became of the profile after a correct password: 'ok' = it decided the next screen, 'none' = the server says there is none. */
  const profileAnswer = useRef<((a: 'ok' | 'none') => void) | null>(null);
  // ---------- auth: my own profile doc (works even before approval) ----------
  useEffect(() => {
    if (!state.myUid) return;
    // The Firestore client here runs on a persistent (IndexedDB) local cache, which can
    // legitimately serve a STALE or incomplete cached copy of this exact doc for the very
    // first snapshot — e.g. cached from before this account was approved on this device, or
    // a partial write that hadn't fully synced — and correct itself moments later once the
    // real server snapshot arrives. Left ungated, that shows "รอ Admin อนุมัติบัญชี" for a
    // flash on every single login before self-correcting into the app, which reads as a bug
    // even though it resolves on its own. So: a snapshot that upgrades to signedIn applies
    // immediately (no reason to delay good news), but one that downgrades to pendingApproval/
    // signedOut is debounced — only committed if a better snapshot doesn't show up shortly
    // after to cancel it. A genuine pending/deactivated account still lands there correctly,
    // just briefly later; nothing here can mask a real, lasting deactivation.
    // Bug fix (real report): a flat 600ms debounce assumed the real server round-trip always
    // beats it — true on a fast connection, not out at this hospital's actual signal (5G bars
    // shown, but rural/patchy real throughput), where the corrected snapshot can easily take
    // several seconds. 600ms wasn't a flash-suppressor there, it just always fired first,
    // landing on "รอ Admin อนุมัติบัญชี" for an already-approved account every time. Use
    // snap.metadata.fromCache instead of guessing a bigger flat number: a cache-served
    // snapshot (the actual source of the stale/wrong read) gets real room for the network
    // round-trip; a snapshot the server has already confirmed is trustworthy right away.
    let downgradeTimer: number | undefined;
    const clearDowngrade = () => window.clearTimeout(downgradeTimer);
    const unsub = onSnapshot(
      userRef(state.myUid),
      (snap) => {
        const fromCache = snap.metadata.fromCache;
        const downgradeDelay = fromCache ? 4000 : 300;
        if (!snap.exists()) {
          clearDowngrade();
          downgradeTimer = window.setTimeout(() => { patch({ authStatus: 'signedOut' }); if (!fromCache) profileAnswer.current?.('none'); }, downgradeDelay);
          return;
        }
        const profile = { id: snap.id, ...snap.data() } as User;
        // Bug fix (observed live): under a badly unstable connection, a reconnecting listen
        // stream can deliver a snapshot where exists() is true but the document fields are
        // still incomplete/not yet hydrated (the profile write itself mid-sync) — treated the
        // same as !exists() before this, it went straight through as a real "pending approval"
        // profile with empty name/username, rendering the broken "บัญชี (@) สมัครสำเร็จแล้ว".
        // A real profile (however written) always has a username; treat one without it exactly
        // like a not-yet-existing doc — wait for a snapshot that actually has real data, rather
        // than committing to a state built from a half-synced read.
        if (!profile.username) {
          clearDowngrade();
          downgradeTimer = window.setTimeout(() => patch({ authStatus: 'signedOut' }), downgradeDelay);
          return;
        }
        if (profile.active) {
          clearDowngrade();
          setMyProfile(profile);
          setMonitoringUser(state.myUid, profile.role);
          // Bug fixed previously: authStatus flipping to 'signedIn' never moved `screen` off
          // its initial/post-logout value of 'login', landing on a blank home screen until
          // the person tapped "หน้าหลัก" themselves. Land on 'home' only from that specific
          // state, so a live profile update mid-workflow doesn't yank them back to home.
          const place = takePlace() as Screen | null; // set only by an update that applied itself a moment ago
          patch((st) => ({ role: profile.role, authStatus: 'signedIn', screen: st.screen === 'login' ? (place && AFTER_UPDATE.has(place) ? place : 'home') : st.screen }));
          profileAnswer.current?.('ok');
          return;
        }
        clearDowngrade();
        downgradeTimer = window.setTimeout(() => {
          setMyProfile(profile);
          patch({ role: null, authStatus: 'pendingApproval' });
          profileAnswer.current?.('ok');
        }, downgradeDelay);
      },
      // Bug fix (real report class — see the fromCache/downgradeDelay and half-synced-profile
      // fixes right above): this used to sign out silently on ANY listener error, including a
      // transient one (permission-denied during a token refresh, a backend blip, a flaky
      // connection dropping mid-stream) — indistinguishable from an intentional logout, with
      // nothing telling the person their account wasn't actually disabled. Logs it at least
      // (toast() isn't declared yet at this point in the component body, so this can't reuse
      // it without reordering a lot of other hooks) so a real occurrence shows up in the
      // console instead of vanishing with zero trace.
      (e) => { console.error('onSnapshot(myProfile) failed:', e); clearDowngrade(); patch({ authStatus: 'signedOut' }); },
    );
    return () => { clearDowngrade(); unsub(); };
  }, [state.myUid, patch]);

  // Bug fix (performance audit): these three used to depend on the ENTIRE `state` object even
  // though subQty()/fefoLot()/fefoFloorLot() only ever read state.lots (sub/fefo) or
  // state.floorLots (fefoFloor) — see each function's own body in selectors.ts. Since `patch()`
  // always allocates a brand-new top-level state object on every single call anywhere in the
  // app (even one unrelated to stock at all, e.g. a keystroke in a search box), depending on
  // `state` gave these a new identity on every render regardless — defeating any useMemo in a
  // consumer that depends on them (HomeScreen/TransferScreen's heavy per-med list filters,
  // notably). Narrowing to exactly what each function reads is a pure dependency-array
  // correction — the computation itself is unchanged — and is what actually lets those
  // consumers' memoization do its job.
  const sub = useCallback((medId: MedId) => subQty(state, medId), [state.lots]);
  const fefo = useCallback((medId: MedId) => fefoLot(state, medId), [state.lots]);
  const fefoFloor = useCallback((medId: MedId) => fefoFloorLot(state, medId), [state.floorLots]);
  const userName = useCallback(() => myProfile?.name || '', [myProfile]);
  // Real-world request: editing the master drug record (name/price/par/bin/active) and system
  // settings (par cover days, expiry warning threshold) is Admin-only now — pharm keeps every
  // day-to-day action (floor/count/transfer/adjust/reconcile, approving a tech's receive
  // request) but no longer the formulary/settings edit surface itself. Separate from
  // canApproveReceive below (approving a เบิก request is unrelated and unchanged — still
  // pharm+admin) even though both used to be the same flag; splitting them means this change
  // can't silently also take away pharm's receive-approval ability.
  const canEditMeds = myProfile?.role === 'admin';
  // Real-world request: "ให้ admin และเภสัชกรเป็นคนตัดยอด" — the hospital's daily HOSxP reconcile
  // (commitReconcile) is routinely done by a pharmacist, not just an admin, and the auto-trigger
  // right after it (recomputeUsageStats()/analyzeWeekdayUsage() — see commitReconcile's own doc
  // comment) needs a pharm-performed reconcile to actually write used30/weekdayPeakFactor/etc.,
  // not silently no-op like it did against the admin-only `canEditMeds` above. A narrow carve-out
  // (firestore.rules' own isPharmOrAdmin() OR-branch on `meds` mirrors this exactly) — ONLY these
  // 2 functions use it, and ONLY for the derived usage-stat fields they write; every other
  // formulary/settings edit (par, price, name, bin, ...) stays admin-only via canEditMeds above,
  // unchanged from the "Admin only now (was pharm/admin)" decision its own comment describes.
  const canRecomputeUsageStats = myProfile?.role === 'admin' || myProfile?.role === 'pharm';
  // Real-world request: จพ.เภสัชกรรม (tech) now receives directly from the central warehouse
  // without waiting for approval (short-staffed right now — see commitReceive's `approve`
  // below, now always true). This flag still gates approving/rejecting any already-pending
  // request left over from before that change, or one a future role might submit.
  const canApproveReceive = myProfile?.role !== 'tech';
  const roleLabel = useCallback(() => roleLabelFor(state.role), [state.role]);
  const roleLabelOf = useCallback((r: Role) => roleLabelFor(r), []);
  const warn = useCallback(() => state.expiryWarnDays, [state.expiryWarnDays]);

  const toast = useCallback((t: string) => {
    patch({ toast: t });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => patch({ toast: null }), toastMs(t));
  }, [patch]);

  // ---------- cart/recvItems crash recovery (see PERSIST_MAX_AGE_MS's own comment above for the
  // real risk this closes) ----------
  // One-shot per sign-in: restores whatever this exact uid last had in progress, the moment
  // their uid becomes known — before they've had a chance to add anything new, so this can
  // never clobber a fresh cart with stale data. restoredForUid guards against the effect
  // re-firing on every unrelated state change (it only depends on myUid, but re-running the
  // SAME restore a second time for the same uid would re-apply a cart the person may have
  // already intentionally emptied back out since).
  const restoredForUid = useRef<string | null>(null);
  useEffect(() => {
    if (!state.myUid) { restoredForUid.current = null; openBookings.current = null; hosxpSentRef.current = null; return; } // signing in again in the same tab restores again
    if (restoredForUid.current === state.myUid) return;
    restoredForUid.current = state.myUid;
    try { localStorage.removeItem('opd-usageimport-' + state.myUid); } catch { /* storage blocked */ } // left behind by the usage-file import, removed in 3.420.0
    const cart = readPersisted<Record<string, number>>(cartStorageKey(state.myUid));
    const recvItems = readPersisted<RecvItem[]>(recvStorageKey(state.myUid));
    const recvHead = readPersisted<RecvHead>(recvHeadStorageKey(state.myUid));
    const returnCart = readPersisted<ReturnCartItem[]>(returnCartStorageKey(state.myUid));
    const adj = readPersisted<AdjPersisted>(adjStorageKey(state.myUid));
    const hosxp = readPersisted<HosxpPersisted>(hosxpStorageKey(state.myUid));
    const savedResult = readPersisted<import('../types').ReconcileResult>(reconcileResultStorageKey(state.myUid));
    if (savedResult) patch({ reconcileResult: savedResult });
    const counts = readPersisted<CountPersisted>(countStorageKey(state.myUid));
    const typed = (o: Record<string, string> | undefined) => Object.values(o ?? {}).some((v) => v !== '');
    const hasCounts = !!counts && (typed(counts.floor) || typed(counts.sub));
    const hasCart = cart && Object.keys(cart).length > 0;
    const hasRecv = recvItems && recvItems.length > 0;
    const hasReturnCart = returnCart && returnCart.length > 0;
    const hasAdj = !!adj?.adjMed;
    const hasHosxp = !!(hosxp && ((hosxp.hosxpRows && hosxp.hosxpRows.length > 0) || hosxp.hosxpText.trim()));
    if (!hasCart && !hasRecv && !hasReturnCart && !hasAdj && !hasHosxp && !hasCounts) return;
    patch({
      ...(hasCounts ? { countInputs: counts!.floor ?? {}, subCountInputs: counts!.sub ?? {} } : {}),
      ...(hasCart ? { cart: cart! } : {}), ...(hasRecv ? { recvItems: recvItems!, ...(recvHead ?? {}) } : {}), ...(hasReturnCart ? { returnCart: returnCart!, returnCartRestored: true } : {}),
      ...(hasAdj ? adj! : {}),
      // Bug fix (self-healing field transition): a blob persisted before hosxpAppliedRowIndexes
      // existed has no such key at all — `undefined` here (not `[]`) would make commitReconcile's
      // own retry-skip check silently never match anything, which is harmless (worst case: one
      // extra re-run of an already-interrupted batch, not a double-deduction) but still worth
      // defaulting cleanly rather than leaving a stale `undefined` sitting in state.
      ...(hasHosxp ? { ...hosxp!, hosxpAppliedRowIndexes: hosxp!.hosxpAppliedRowIndexes || [], hosxpFileInfo: hosxp!.hosxpFileInfo ?? null, hosxpDateConfirmed: !!hosxp!.hosxpDateConfirmed, hosxpKey: hosxp!.hosxpKey ?? null } : {}),
    });
    const parts = [
      hasCart && 'ตะกร้าเติมหน้างาน', hasRecv && 'รายการรับเข้า', hasReturnCart && 'ตะกร้าคืนยา',
      hasAdj && 'แบบฟอร์มปรับยอด/คืนยา',
      hasCounts && 'ตัวเลขที่นับไว้', hasHosxp && 'ข้อมูลนำเข้า HOSxP',
    ].filter((x): x is string => !!x);
    const joined = parts.length <= 1 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + 'และ' + parts[parts.length - 1];
    toast('กู้' + joined + 'ที่ยังไม่บันทึกจากก่อนหน้านี้คืนแล้ว');
  }, [state.myUid, patch, toast]);
  // Persists on every change, not debounced — both of these change at most once per button tap
  // (not per keystroke), so there's no meaningful write-volume cost to saving immediately, and
  // immediately is what actually closes the crash/refresh window (a debounced write would just
  // reopen a smaller version of the same gap this exists to close).
  useEffect(() => {
    if (!state.myUid) return;
    writePersisted(cartStorageKey(state.myUid), state.cart);
  }, [state.myUid, state.cart]);
  useEffect(() => {
    if (!state.myUid) return;
    writePersisted<CountPersisted>(countStorageKey(state.myUid), { floor: state.countInputs, sub: state.subCountInputs });
  }, [state.myUid, state.countInputs, state.subCountInputs]);
  useEffect(() => {
    if (!state.myUid) return;
    writePersisted(recvStorageKey(state.myUid), state.recvItems);
  }, [state.myUid, state.recvItems]);
  useEffect(() => {
    if (!state.myUid) return;
    writePersisted<RecvHead>(recvHeadStorageKey(state.myUid), { recvNo: state.recvNo, recvKind: state.recvKind, recvLender: state.recvLender });
  }, [state.myUid, state.recvNo, state.recvKind, state.recvLender, state.recvItems]); // with the lines, so that both grow old together
  useEffect(() => {
    if (!state.myUid) return;
    writePersisted(returnCartStorageKey(state.myUid), state.returnCart);
  }, [state.myUid, state.returnCart]);
  useEffect(() => {
    if (!state.myUid) return;
    const v: AdjPersisted = { adjType: state.adjType, adjSearch: state.adjSearch, adjMed: state.adjMed, adjQty: state.adjQty, adjReason: state.adjReason, adjNote: state.adjNote };
    writePersisted(adjStorageKey(state.myUid), v);
  }, [state.myUid, state.adjType, state.adjSearch, state.adjMed, state.adjQty, state.adjReason, state.adjNote]);
  useEffect(() => {
    if (!state.myUid) return;
    const v: HosxpPersisted = {
      hosxpText: state.hosxpText, hosxpRows: state.hosxpRows, hosxpConfirmFuzzy: state.hosxpConfirmFuzzy,
      hosxpCoveredFrom: state.hosxpCoveredFrom, hosxpCoveredTo: state.hosxpCoveredTo, hosxpAppliedRowIndexes: state.hosxpAppliedRowIndexes, hosxpKey: state.hosxpKey,
      hosxpFileInfo: state.hosxpFileInfo, hosxpDateConfirmed: state.hosxpDateConfirmed,
    };
    writePersisted(hosxpStorageKey(state.myUid), v);
  }, [state.myUid, state.hosxpText, state.hosxpRows, state.hosxpConfirmFuzzy, state.hosxpCoveredFrom, state.hosxpCoveredTo, state.hosxpAppliedRowIndexes, state.hosxpFileInfo, state.hosxpDateConfirmed, state.hosxpKey]);
  useEffect(() => {
    if (!state.myUid) return;
    writePersisted(reconcileResultStorageKey(state.myUid), state.reconcileResult);
  }, [state.myUid, state.reconcileResult]);

  const enableExpiryNotify = useCallback(async () => {
    const perm = await requestPermission();
    setNotifyPermission(perm);
    if (perm === 'granted') {
      writeNotifyEnabled(true);
      setNotifyEnabledState(true);
      toast('เปิดแจ้งเตือนยาใกล้หมดอายุแล้ว — จะแจ้งตอนเปิดแอพถ้ามีรายการที่ต้องดู');
    } else {
      writeNotifyEnabled(false);
      setNotifyEnabledState(false);
      toast(perm === 'denied' ? 'เบราว์เซอร์บล็อกการแจ้งเตือน — ไปเปิดสิทธิ์แจ้งเตือนให้เว็บนี้ในตั้งค่าเบราว์เซอร์ก่อน' : 'ยังไม่ได้อนุญาตการแจ้งเตือน');
    }
  }, [toast]);
  const disableExpiryNotify = useCallback(() => {
    writeNotifyEnabled(false);
    setNotifyEnabledState(false);
  }, []);

  const enableLowStockNotify = useCallback(async () => {
    const perm = await requestPermission();
    setNotifyPermission(perm);
    if (perm === 'granted') {
      writeLowStockNotifyEnabled(true);
      setLowStockNotifyEnabledState(true);
      toast('เปิดแจ้งเตือนยาต่ำกว่า Min แล้ว — จะแจ้งตอนเปิดแอพถ้ามีรายการที่ควรเติมหน้างานวันนั้น');
    } else {
      writeLowStockNotifyEnabled(false);
      setLowStockNotifyEnabledState(false);
      toast(perm === 'denied' ? 'เบราว์เซอร์บล็อกการแจ้งเตือน — ไปเปิดสิทธิ์แจ้งเตือนให้เว็บนี้ในตั้งค่าเบราว์เซอร์ก่อน' : 'ยังไม่ได้อนุญาตการแจ้งเตือน');
    }
  }, [toast]);
  const disableLowStockNotify = useCallback(() => {
    writeLowStockNotifyEnabled(false);
    setLowStockNotifyEnabledState(false);
  }, []);

  // In-app replacement for window.confirm() — see confirmDialog's doc comment in types.ts for
  // why: the native dialog can silently no-op inside some embedded WebView/PWA contexts,
  // which reads to the person tapping the button as "nothing happened", not as an error (there
  // is no error — the promise just resolves false, or the call never even shows a prompt,
  // depending on the host). ConfirmDialog.tsx renders the actual UI; this just parks the
  // resolver until respondConfirm() fires it.
  const confirmResolveRef = useRef<((v: boolean | number) => void) | null>(null);
  const confirmAsync = useCallback((message: string) => {
    return new Promise<boolean>((resolve) => {
      // A second confirm requested while one's already showing would leak the first
      // resolver forever (never called) — resolve it false first so nothing hangs.
      if (confirmResolveRef.current) confirmResolveRef.current(false);
      confirmResolveRef.current = (v) => resolve(v === true);
      patch({ confirmDialog: { message } });
    });
  }, [patch]);
  /** A question with answers of its own instead of yes and no. Which one was chosen, or null when it was closed. */
  const chooseAsync = useCallback((message: string, options: string[]) => new Promise<number | null>((resolve) => {
    if (confirmResolveRef.current) confirmResolveRef.current(false);
    confirmResolveRef.current = (v) => resolve(typeof v === 'number' ? v : null);
    patch({ confirmDialog: { message, options } });
  }), [patch]);
  /** The question before a save: reads the entry back (SaveReview) with whatever looks wrong about it in the same dialog, so one press is asked about once. */
  const askSave = useCallback((review: SaveReview) => new Promise<boolean>((resolve) => {
    if (confirmResolveRef.current) confirmResolveRef.current(false);
    confirmResolveRef.current = (v) => resolve(v === true);
    patch({ confirmDialog: { message: [review.title, review.drug?.name, review.amount].filter(Boolean).join('\n'), review } });
  }), [patch]);
  const respondConfirm = useCallback((v: boolean | number) => {
    const resolve = confirmResolveRef.current;
    confirmResolveRef.current = null;
    patch({ confirmDialog: null });
    if (resolve) resolve(v);
  }, [patch]);

  // Bug fix (double-submit on network timeout): withTimeout's ~15s clock only stops the CLIENT
  // from waiting on a hung Firestore call (runTransaction/batch.commit/etc.) — it has no way to
  // actually cancel that call, so the real write can still land on the server seconds after the
  // client gives up and shows an error toast. guardOnce's busy-guard (below) has to clear the
  // instant that timeout fires, or the button would stay stuck "กำลังบันทึก…" forever on a
  // connection that never recovers — but that means an immediate retry after the error runs as
  // a fully independent write. For an absolute-value write derived from a client-held DELTA
  // (e.g. commitAdjust's floor = before + sign*qty, not a Firestore increment()), a retry that
  // lands on top of an original write that also eventually lands double-applies the delta
  // silently — a real stock-count corruption, not just a duplicate log row. Tracks the most
  // recent timeout per guardOnce key (via activeGuardKeys/recentTimeouts, declared up near
  // busyKeys — see that comment for why toastErr, not this catch block, is what actually
  // records the timeout: every commit function catches/handles its own errors internally and
  // never rethrows here) and asks for confirmation before letting that exact action fire again
  // within a short window — a soft check (only the user knows whether a "บันทึกแล้ว" toast
  // actually landed moments after the error), not a hard block that could itself strand a
  // legitimate retry after a connection that's now fine.
  const guardOnce = useCallback(<A extends unknown[], R>(key: string, fn: (...args: A) => Promise<R>) => {
    return async (...args: A): Promise<R | undefined> => {
      // Bug fix: the ':' + String(args[0]) suffix exists so per-item actions (scrapLot(lotId),
      // commitCount(medId), approveReceive(id)) key on that one item and don't block unrelated
      // items — but String() on anything that isn't already a primitive silently does the
      // wrong thing instead of erroring. deleteAllInactiveMeds(medIds: MedId[]) is the real
      // case this bit: args[0] is an ARRAY, and String(anArray) joins it with commas — a
      // formulary-sized cleanup call turned into a single busyKeys/state.busy entry keyed on a
      // multi-hundred-character comma-joined id list. Not a crash, but it defeated the whole
      // point of a stable, referenceable key (no screen could show busy state for it) and
      // bloated state.busy for no reason. Only a genuine scalar id (string/number) gets the
      // per-item suffix now; anything else (an array, object, undefined) falls back to the
      // plain action key, same as a zero-arg bulk action like mergeAllWardPairs/shareAllMeds.
      const first = args[0];
      const isScalarId = typeof first === 'string' || typeof first === 'number';
      const k = isScalarId ? key + ':' + first : key;
      if (busyKeys.current.has(k)) return;
      // No connection: every one of these writes needs the server's answer, so it would only spin for 15 seconds and fail. Say so at once. Asked, not refused —
      // a few computers report "offline" wrongly. (Sign-in and sign-up have their own message.)
      if (!navigator.onLine && !OFFLINE_OWN_MESSAGE.has(key) && !(await confirmAsync('📴 ออฟไลน์อยู่ — ยังบันทึกไม่ได้\nที่กรอกไว้ยังอยู่บนหน้าจอ รอให้ป้ายมุมบนขึ้น “ออนไลน์” แล้วค่อยกดบันทึก\nกด “ยืนยัน” เฉพาะเมื่อแน่ใจว่าเครื่องนี้มีอินเทอร์เน็ต'))) return;
      const lastTimeout = recentTimeouts.current.get(k);
      if (lastTimeout !== undefined && Date.now() - lastTimeout < TIMEOUT_RETRY_WINDOW_MS && !SENT_ONCE.has(key)) {
        const ok = await confirmAsync('รายการก่อนหน้าอาจยังไม่เสร็จสมบูรณ์ (การเชื่อมต่อช้า/หลุด) ระบบตรวจสอบไม่ได้ว่าบันทึกไปแล้วหรือยัง ถ้าเพิ่งเห็นข้อความ "บันทึกแล้ว" ไม่ต้องทำซ้ำ — ต้องการทำรายการนี้อีกครั้งหรือไม่?');
        if (!ok) return;
      }
      recentTimeouts.current.delete(k);
      busyKeys.current.add(k);
      // Makes `k` visible to toastErr while fn() is running (see the fix's own comment up near
      // busyKeys) — toastErr is what actually calls recentTimeouts.current.set(k, ...) on a
      // TimeoutError, since fn() itself never rethrows one out to this level.
      activeGuardKeys.current.push(k);
      // Bug fix: guardOnce already prevented a double-tap from running the same commit twice
      // (see the comment above) — but nothing about that busy state was ever REACTIVE, so a
      // commit button gave zero visual feedback while its real Firestore round trip was in
      // flight on a slow connection. Mirroring the same key into state.busy lets any screen
      // show "กำลังบันทึก…"/disable the button for exactly as long as guardOnce is actually
      // blocking a repeat — same lifetime, just made visible.
      patch((st) => ({ busy: { ...st.busy, [k]: true } }));
      try {
        return await fn(...args);
      } finally {
        activeGuardKeys.current = activeGuardKeys.current.filter((x) => x !== k);
        busyKeys.current.delete(k);
        patch((st) => { const b = { ...st.busy }; delete b[k]; return { busy: b }; });
      }
    };
  }, [patch, confirmAsync]);

  // Same reasoning as confirmAsync above, for window.prompt() — also unreliable inside the
  // same embedded contexts, also with no visible error when it silently no-ops. Resolves the
  // trimmed text on confirm, null on cancel (matching window.prompt()'s own null-on-cancel
  // contract so call sites didn't need to change their `if (reason !== null)` checks).
  const promptResolveRef = useRef<((v: string | null) => void) | null>(null);
  const promptAsync = useCallback((message: string) => {
    return new Promise<string | null>((resolve) => {
      if (promptResolveRef.current) promptResolveRef.current(null);
      promptResolveRef.current = resolve;
      patch({ promptDialog: { message } });
    });
  }, [patch]);
  const respondPrompt = useCallback((v: string | null) => {
    const resolve = promptResolveRef.current;
    promptResolveRef.current = null;
    patch({ promptDialog: null });
    if (resolve) resolve(v);
  }, [patch]);
  // A question left open when the sign-in ended (idle, password reset) used to wait for the next person: they saw the last patient's HN, and "ยืนยัน" booked the
  // entry under their own name. Nobody answered it, so the answer is no.
  useEffect(() => {
    if (state.authStatus !== 'signedOut') return;
    if (confirmResolveRef.current) respondConfirm(false);
    if (promptResolveRef.current) respondPrompt(null);
  }, [state.authStatus, respondConfirm, respondPrompt]);

  // Bug fix (stability): vite-plugin-pwa's 'autoUpdate' mode used to reload the page the
  // instant it detected a new deployed version, with zero regard for whether someone was
  // mid-scan, mid-form, or mid-transaction right then — this app gets redeployed often, so
  // that was a real, recurring disruption, not a one-off. registerType is now 'prompt' (see
  // vite.config.ts): the new service worker still downloads in the background exactly the
  // same, it just waits for updateSWRef.current() to be called instead of firing itself.
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  // Bug fix (stability): registerSW() only ever checks for a new service worker once, at the
  // moment this hook mounts. This app is a client-routed SPA meant to be opened once on a ward
  // tablet and left on for an entire multi-day shift rotation (see this comment's sibling note
  // on registerType: 'prompt') — with no full-page navigation ever happening, nothing after that
  // first check would ever notice a new deploy, so a stale tablet could run an already-superseded
  // build (missing a since-shipped safety fix) indefinitely with the "มีแอพเวอร์ชันใหม่" banner
  // never appearing. registration.update() re-checks the SW script against the network; calling
  // it hourly and whenever the tab becomes visible again catches a new deploy within one shift
  // without polling so often it's wasteful.
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  useEffect(() => {
    let cancelled = false;
    // Loaded lazily and only in the actual built PWA — this virtual module doesn't exist in
    // plain `vite dev`, so importing it eagerly at module scope would break local dev.
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return;
        updateSWRef.current = registerSW({
          onNeedRefresh() { patch({ updateAvailable: true }); },
          // Real-world request: "หากมีการอัพเดตเวอชั่นในแอพ ช่วยแจ้งเตือนให้เดตเป็นเวอร์ชั่นใหม่
          // ให้รวดเร็ว" — the OLD behavior only ever checked for a new deploy on the hourly
          // timer/visibility-change effect below, so opening the app fresh (the single most
          // common moment a new version has actually just shipped, since this app redeploys via
          // ci.yml on every push to main) could sit for up to a full hour before the very first
          // re-check even happened — a genuinely slow "มีแอพเวอร์ชันใหม่" banner, not a fast one.
          // registration.update() re-checks the SW script against the network the moment the
          // registration itself resolves, so a deploy that already landed before this tab opened
          // (or during the time it was loading) surfaces the banner immediately instead of
          // waiting for the next scheduled poll.
          onRegisteredSW(_swUrl, registration) {
            swRegistrationRef.current = registration ?? null;
            registration?.update().catch(() => {});
          },
        });
      })
      .catch(() => { /* not running as an installed/built PWA (e.g. plain dev server) — no-op */ });
    return () => { cancelled = true; };
  }, [patch]);
  useEffect(() => {
    const checkForUpdate = () => { swRegistrationRef.current?.update().catch(() => {}); };
    // Real-world request: "อยากให้...update version ได้รวดเร็วครับ" — 15 minutes between polls
    // (itself a prior fix, down from 60) still meant a deploy landing mid-shift could sit
    // unnoticed for up to a quarter-hour on a tablet left open and idle on one screen (no
    // visibilitychange to piggyback on in that case). 3 minutes catches a new deploy within
    // minutes of it actually going live instead — the "มีแอพเวอร์ชันใหม่" banner still only ever
    // PROMPTS (see registerType: 'prompt' above — never reloads on its own mid-task), so a
    // faster check just means that banner itself shows up sooner, not a faster/more disruptive
    // reload. A single GET of the SW script every 3 minutes is negligible bandwidth/battery
    // cost for a device left on all shift.
    // Real-world request: updates must apply by themselves, fast — so poll every minute (a tiny
    // no-cache GET of sw.js) and also on focus/online, not only on visibility.
    const intervalId = setInterval(checkForUpdate, 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') checkForUpdate(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', checkForUpdate);
    window.addEventListener('online', checkForUpdate);
    return () => { clearInterval(intervalId); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', checkForUpdate); window.removeEventListener('online', checkForUpdate); };
  }, []);
  const applyUpdate = useCallback(() => {
    patch({ updateAvailable: false });
    const at = stateForUpdateRef.current.screen; if (AFTER_UPDATE.has(at)) keepPlace(at);
    updateSWRef.current?.(true);
  }, [patch]);
  const dismissUpdate = useCallback(() => patch({ updateAvailable: false }), [patch]);

  // Auto-apply: the moment a new version has downloaded and the app is provably idle (see
  // safeToAutoUpdate), reload into it — no banner tap, no waiting. If something is in progress the
  // banner stays up and this re-checks every 1.5 s, applying the instant it finishes.
  const applyUpdateRef = useRef(applyUpdate);
  useEffect(() => { applyUpdateRef.current = applyUpdate; }, [applyUpdate]);
  const stateForUpdateRef = useRef(state);
  useEffect(() => { stateForUpdateRef.current = state; });
  const autoApplyAtRef = useRef(0);
  useEffect(() => {
    if (!state.updateAvailable) return;
    const tick = () => {
      const st = stateForUpdateRef.current;
      if (Date.now() - autoApplyAtRef.current < 20000) return; // an apply is already under way
      const typed = (o: Record<string, string>) => Object.values(o).some(Boolean);
      const inHand = !!st.hosxpRows?.length || !!st.hosxpText.trim() || Object.keys(st.cart).length > 0 || st.recvItems.length > 0 || st.returnCart.length > 0 || !!st.adjMed || typed(st.countInputs) || typed(st.subCountInputs) || unsavedFormRef.current || !!readDraft('whslip', st.myUid);
      if (!safeToAutoUpdate({ busy: { ...st.busy, attach: !!st.attachBusy || st.attachQueue.length > 0 }, qrOpen: st.qrOpen, confirmOpen: !!st.confirmDialog, promptOpen: !!st.promptDialog, ...probeActiveElement(), ...probeHands(), inHand })) return;
      autoApplyAtRef.current = Date.now();
      toast('กำลังอัปเดตเป็นเวอร์ชันใหม่…');
      setTimeout(() => applyUpdateRef.current(), 400);
    };
    tick();
    const id = setInterval(tick, 1500);
    return () => clearInterval(id);
  }, [state.updateAvailable, toast]);

  // Real-world request: "อยากให้มีปุ่มที่ใช้สำหรับการตรวจหาว่ามีเวอร์ชั่นล่าสุดหรือยัง ดีกว่ามานั่งรอ
  // เนื่องจากบางที่เมื่อมีการอัพเดตเวอร์ชั่นใหม่แล้วก็อยากใช้งานทันทีเลยครับ" — every existing check
  // (the hourly/visibility timer above, the real-time meta/settings push) is still a WAIT, even
  // if a short one; this is the one path that actually runs right when someone taps it. A ref,
  // not state, mirrors updateAvailable for the read below — state.updateAvailable captured in
  // this callback's own closure would still read its value from WHEN checkForUpdateNow was
  // called, not after the real registration.update() + grace-period wait that follows.
  const updateAvailableRef = useRef(false);
  useEffect(() => { updateAvailableRef.current = state.updateAvailable; }, [state.updateAvailable]);
  const checkingUpdateRef = useRef(false);
  // The latest version string the deploy pipeline announced (meta/settings.latestVersion) — a second,
  // independent truth source next to the service worker, so the button never says "latest" while a
  // newer build is known to exist.
  const latestDeployedRef = useRef<string | undefined>(undefined);
  const checkForUpdateNow = useCallback(async () => {
    if (checkingUpdateRef.current) return;
    if (updateAvailableRef.current) { toast('กำลังอัปเดตเป็นเวอร์ชันใหม่…'); applyUpdateRef.current(); return; }
    checkingUpdateRef.current = true;
    patch({ checkingUpdate: true });
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    try {
      if (!swRegistrationRef.current) { toast('ยังไม่พร้อมตรวจสอบเวอร์ชัน — ลองใหม่อีกครั้งในอีกสักครู่'); return; }
      await swRegistrationRef.current.update();
      // Is a different build live on the server? Asks the server directly (index.html, never cached)
      // AND consults what the deploy pipeline announced — either one proves a newer version exists.
      let entryDiffers = false;
      try { entryDiffers = await deployedEntryDiffers(); } catch { /* offline/blocked — no signal */ }
      const announcedNewer = () => isNewerVersionAvailable(latestDeployedRef.current, APP_VERSION);
      const newerKnown = () => entryDiffers || announcedNewer();
      // The service worker needs time to download the new build (a couple of MB) before onNeedRefresh
      // fires — waiting only 1.5 s used to conclude "latest" while it was still downloading. Wait up to
      // 25 s when a newer build is known to exist, only ~3 s when nothing suggests one.
      const t0 = Date.now();
      while (!updateAvailableRef.current && Date.now() - t0 < (newerKnown() ? 25000 : 3000)) await sleep(500);
      if (updateAvailableRef.current) { toast('พบเวอร์ชันใหม่ — กำลังอัปเดต…'); applyUpdateRef.current(); return; }
      if (newerKnown()) {
        // Server has a newer build but the update mechanism did not deliver it — bypass it: drop the
        // service worker + caches and reload straight from the network. Sign-in and data are untouched.
        toast('พบเวอร์ชันใหม่' + (latestDeployedRef.current ? ' (' + latestDeployedRef.current + ')' : '') + ' — กำลังโหลดใหม่ทั้งหมด…');
        setTimeout(() => { void forceFreshReload(); }, 900);
        return;
      }
      toast('ใช้งานเวอร์ชันล่าสุดอยู่แล้ว (v' + APP_VERSION + (latestDeployedRef.current ? ' · เซิร์ฟเวอร์ v' + latestDeployedRef.current : '') + ') — ถ้าเพิ่ง merge รอระบบ deploy ประมาณ 3–4 นาที แล้วกดอีกครั้ง');
    } catch {
      toast('ตรวจสอบเวอร์ชันไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง');
    } finally {
      checkingUpdateRef.current = false;
      patch({ checkingUpdate: false });
    }
  }, [patch, toast]);

  // ---------- live data: only once approved ----------
  // A live list the server ends with an error (a passing refusal, a fault in the local copy) is dead for good: the SDK never opens it again, and the screen went on
  // showing old figures until somebody reloaded the page. All of them are opened again after 5 s, then 15 s, 1 min and every 5 min.
  const [syncTry, setSyncTry] = useState(0), syncFails = useRef({ n: 0, at: 0, timer: 0 });
  const listenerFailed = useCallback((label: string, e: unknown) => {
    console.error(`onSnapshot(${label}) failed:`, e);
    const f = syncFails.current; if (f.timer) return; // one attempt serves every list that fell with it
    if (Date.now() - f.at > 30 * 60000) f.n = 0;
    f.at = Date.now(); f.timer = window.setTimeout(() => { f.timer = 0; setSyncTry((n) => n + 1); }, [5000, 15000, 60000][f.n] ?? 300000); f.n++;
    if (f.n <= 1) toast('การเชื่อมข้อมูลบางส่วนหลุด — แอปกำลังต่อใหม่ให้เอง');
    else if (f.n === 4) toast('เชื่อมต่อข้อมูลบางส่วนไม่สำเร็จ — ลองโหลดหน้าใหม่ ถ้ายังไม่หายให้แจ้งผู้ดูแลระบบ');
  }, [toast]);
  useEffect(() => { const f = syncFails.current; return () => window.clearTimeout(f.timer); }, []);
  useEffect(() => {
    // Real-world request: "ลดการอ่านข้อมูลตอนที่ยังไม่ได้ใช้งานแอพ" — state.dataSyncPaused (see its
    // own doc comment, types.ts, and the dedicated pause/resume effect below) tears every listener
    // in this effect down while the device is signed in but genuinely not being looked at right
    // now, and this effect re-runs (re-subscribing everything) the instant it flips back.
    if (state.authStatus !== 'signedIn' || state.dataSyncPaused) return;
    // Every listener here used to have no error callback — a permission-denied (e.g. rules
    // edited without redeploying the app) or a persistent-cache fault would fail the
    // subscription silently, with nothing on screen ever explaining why data stopped
    // updating. The 'meds' one is the worst case: it's what flips dbReady, so a silent
    // failure there left the person stuck on "กำลังโหลดข้อมูล…" forever with no way out
    // short of knowing to reload — the same class of bug as the earlier stuck-loading report,
    // just from a different cause. Now every listener logs and surfaces one shared toast (not
    // one per collection, which would just be noise if several fail from the same root cause),
    // and 'meds' failing still flips dbReady so the person at least reaches a real screen
    // instead of an infinite spinner, where the "ยังไม่มีข้อมูลยาในระบบ"/reload path can recover.
    let toasted = false;
    const onErr = (label: string) => (e: unknown) => {
      toasted = true;
      listenerFailed(label, e);
      if (label === 'meds') patch({ dbReady: true });
      if (label === 'lots') patch({ lotsReady: true });
    };
    const waiting = new Set(['meds', 'lots']), arrived = (label: string) => { waiting.delete(label); if (!waiting.size) window.clearTimeout(stallTimer); };
    // Bug fix (real report): the onErr() safety net above only fires for a snapshot that
    // actively FAILS (permission-denied, rules error) — it does nothing for one that just
    // never fires at all, success or error, which a genuinely stalled connection (this
    // hospital's real rural signal, not the "5G" bars shown) can do to a *first-ever* login on
    // a device with no local IndexedDB cache yet to serve instantly while the network catches
    // up. That left the person stuck on the SkeletonHome loading screen indefinitely with no
    // toast, no error, nothing to act on. A 20s bound is generous for even a slow connection
    // (well past the redirect delay/effect-remount case this is guarding against) but still
    // eventually lands somewhere real instead of never. Cleared the instant 'meds' actually
    // resolves either way, so this never fires on a normal-speed connection.
    const stallTimer = window.setTimeout(() => {
      if (!toasted) {
        toasted = true;
        toast('เชื่อมต่อข้อมูลช้าผิดปกติ — ลองโหลดหน้าใหม่ ถ้ายังไม่หายให้แจ้งผู้ดูแลระบบ');
      }
      patch({ dbReady: true, lotsReady: true });
    }, 20000);
    const redraw = latestOnly(REDRAW_MS);
    const live: { rows: AppState['txs']; all: boolean; busy: boolean; off: boolean } = { rows: [], all: false, busy: false, off: false }; // today's rows beyond the newest 300 (utils/liveWindow)
    const txRow = (d: { id: string; data: () => unknown }) => {
      const raw = d.data() as Record<string, unknown>;
      return withLegacyReported({ id: d.id, ...raw, qty: numOr(raw, 'qty', 0), ts: numOr(raw, 'ts', 0) } as { id: string; type?: string; qty: number; reportedQty?: number; note?: string }) as unknown as AppState['txs'][number];
    };
    const unsubs = [
      subscribeMeds((snap) => { arrived('meds'); redraw.run('meds', () => {
        const meds = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            id: d.id, ...raw,
            floor: numOr(raw, 'floor', 0), parFloor: numOr(raw, 'parFloor', 0), parSub: numOr(raw, 'parSub', 0),
            price: numOr(raw, 'price', 0), used30: numOr(raw, 'used30', 0), usedPrev30: numOr(raw, 'usedPrev30', 0),
            volatility: numOr(raw, 'volatility', 0),
          } as Med;
        });
        patch({ meds, dbReady: true });
      }); }, (e) => { arrived('meds'); onErr('meds')(e); }),
      subscribeLots((snap) => { arrived('lots'); redraw.run('lots', () => {
        const lots = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return { id: d.id, ...raw, qty: numOr(raw, 'qty', 0) };
        }) as AppState['lots'];
        patch({ lots, lotsReady: true });
      }); }, (e) => { arrived('lots'); onErr('lots')(e); }),
      subscribeFloorLots((snap) => redraw.run('floorLots', () => {
        const floorLots = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return { id: d.id, ...raw, qty: numOr(raw, 'qty', 0) };
        }) as AppState['floorLots'];
        patch({ floorLots });
      }), onErr('floorLots')),
      subscribeRecentTxs((snap) => redraw.run('txs', () => {
        const { rows, missing } = withToday(snap.docs.map(txRow), live.rows, Date.now(), live.all);
        live.rows = rows; live.all = !missing;
        patch({ txs: rows });
        if (!missing || live.busy) return;
        live.busy = true;
        getDocs(queryTxsByDateRange(missing.from, missing.to)).then((s) => {
          if (live.off) return;
          live.rows = mergeRows(live.rows, s.docs.map(txRow)); live.all = true;
          patch({ txs: live.rows });
        }).catch(() => { /* the newest rows are there; the next change tries again */ }).finally(() => { live.busy = false; });
      }), onErr('txs')),
      // Bug fix (Firestore quota incident, same round as the lots/floorLots fix — see those
      // repos' own doc comments): the audit log used to live here too, syncing for EVERY
      // signed-in device the whole session regardless of what screen it was actually on. Moved
      // to its own screen-scoped effect just below (only subscribes while state.screen is
      // 'reconcile' or 'admin' — the only two places state.authLog is ever read; verified by
      // grepping every reference app-wide) since the 86K→53K drop from the lots/floorLots fix
      // alone still weren't enough to stay under the free Spark plan's daily cap.
      // Receives submitted by a ผู้ช่วยเภสัชกร (tech) sit here until a pharmacist/admin
      // approves them — everyone who can see the receive screen needs the live list (tech
      // to see their own request's status, pharm/admin to actually act on it).
      subscribeRecentPendingReceives((snap) => {
        const rows = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return { id: d.id, ...raw, qty: numOr(raw, 'qty', 0), ts: numOr(raw, 'ts', 0) };
        }) as PendingReceive[];
        patch({ pendingReceives: rows, pending: rows.filter((r) => r.status === 'pending').length });
      }, onErr('pendingReceives')),
      // Bug fix: expiryWarnDays/parFloorCoverDays/parSubCoverDays used to be pure client-side
      // constants baked into freshState() with no way to ever change them — the "เกณฑ์แจ้งเตือน
      // วันหมดอายุ"/"par อัตโนมัติ" cards in หน้าตั้งค่า displayed them as if they were real,
      // saved settings (that's literally what the screen is called) but were just showing
      // dead numbers. Missing doc on a fresh project is expected and not an error — freshState
      // already has sane defaults, so a snapshot with no data simply leaves them as-is.
      subscribeSettings((snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as Partial<{ expiryWarnDays: number; parFloorCoverDays: number; parSubCoverDays: number; idleLogoutMinutes: number; requireHadScan: boolean; lineNotifyCategories: unknown; hosxpIgnoredNames: unknown; reconcileAcks: unknown; usageStatsRecomputedAt: number; latestVersion: string; effectiveLeadTimeDays: number }>;
        patch((st) => ({
          expiryWarnDays: typeof d.expiryWarnDays === 'number' ? d.expiryWarnDays : st.expiryWarnDays,
          parFloorCoverDays: typeof d.parFloorCoverDays === 'number' ? d.parFloorCoverDays : st.parFloorCoverDays,
          parSubCoverDays: typeof d.parSubCoverDays === 'number' ? d.parSubCoverDays : st.parSubCoverDays,
          idleLogoutMinutes: typeof d.idleLogoutMinutes === 'number' ? d.idleLogoutMinutes : st.idleLogoutMinutes,
          requireHadScan: typeof d.requireHadScan === 'boolean' ? d.requireHadScan : st.requireHadScan,
          autoPar: (snap.data() as { autoPar?: unknown }).autoPar !== false,
          autoParLast: autoParRunOf((snap.data() as { autoParLast?: unknown }).autoParLast),
          parModel: parModelInfoOf((snap.data() as { parModel?: unknown }).parModel),
          lineNotifyCategories: d.lineNotifyCategories === null ? null : Array.isArray(d.lineNotifyCategories) ? d.lineNotifyCategories.filter((x): x is string => typeof x === 'string') : st.lineNotifyCategories,
          reqSigners: cleanSigners((snap.data() as { reqSigners?: unknown }).reqSigners),
          hosxpIgnoredNames: Array.isArray(d.hosxpIgnoredNames) ? d.hosxpIgnoredNames.filter((x): x is string => typeof x === 'string') : st.hosxpIgnoredNames,
          reconcileAcks: Array.isArray(d.reconcileAcks)
            ? d.reconcileAcks.filter((x): x is ReconcileAck => !!x && typeof (x as ReconcileAck).iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test((x as ReconcileAck).iso))
              .map((x) => ({ iso: x.iso, by: String(x.by ?? ''), ts: Number.isFinite(x.ts) ? x.ts : 0, note: String(x.note ?? '') }))
            : st.reconcileAcks,
          // Real-world request: "used30 ไม่มีการคำนวณใหม่อัตโนมัติ...ไม่มีสัญญาณเตือนว่าข้อมูลเก่า
          // แค่ไหนแล้ว" — written by recomputeUsageStats() (this file) and by the scheduled
          // scripts/recompute-usage-stats.mjs GitHub Actions job, whichever last ran. null until
          // either has ever run at all (never defaults to "now" — that would hide genuinely never
          // having been computed).
          usageStatsRecomputedAt: typeof d.usageStatsRecomputedAt === 'number' ? d.usageStatsRecomputedAt : st.usageStatsRecomputedAt,
          // Real-world request (follow-up): "ให้จำนวนยาที่เบิกจากคลังมีจำนวนตามความเหมาะสม...ไม่น้อย
          // เกินไป" — see GlobalSettings.effectiveLeadTimeDays' own doc comment (types.ts). Written
          // ONLY by scripts/recompute-usage-stats.mjs — never by this app directly.
          effectiveLeadTimeDays: typeof d.effectiveLeadTimeDays === 'number' ? d.effectiveLeadTimeDays : st.effectiveLeadTimeDays,
        }));
        // Real-world request: "อยากให้เมื่อมีการ merge เข้า main แล้ว อยากให้มีการอัพเดตเวอชั่นที่
        // รวดเร็ว ตอนนี้ต้องรอนานกว่าจะขึ้นป็อปอัพให้อัพเดต" — the service worker's own update
        // check (checkForUpdate() below) only ever runs on a timer (every 3 min) or on
        // visibility/focus change, so a deploy landing while this tab sits open and idle could
        // still take up to 3 extra minutes to even be NOTICED, on top of however long the deploy
        // itself took. scripts/publish-app-version.mjs writes this exact field right after
        // deploy-pages.yml's build actually goes live, and every open tab already holds a live
        // subscription to this doc (same onSnapshot as the settings above) — Firestore pushes
        // the change to every connected client in real time, no polling needed. Used ONLY to
        // kick off an immediate SW re-check (never to set updateAvailable directly) — the SW
        // still has to actually fetch+install the new build before there's anything real to
        // offer, and onNeedRefresh (registerSW below) is the one source of truth for "ready to
        // apply" so the banner's own "อัปเดตเลย" button never shows before it would actually do
        // something. A version string that happens to equal this build's own is a no-op (every
        // OTHER still-open tab on the OLD version is the one this actually helps).
        latestDeployedRef.current = d.latestVersion;
        if (isNewerVersionAvailable(d.latestVersion, APP_VERSION)) swRegistrationRef.current?.update().catch(() => {});
      }, onErr('settings')),
    ];
    if (myProfile?.role === 'admin') {
      unsubs.push(onSnapshot(usersCollection(), (snap) => {
        // Bug fix (type-safety audit): `active` gates whether a user can do anything at all
        // app-wide — defaulting a missing/malformed value to `false` (never truthy) is the
        // only safe direction for a boolean this central to fail toward.
        const users = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return { id: d.id, ...raw, active: typeof raw.active === 'boolean' ? raw.active : false };
        }) as User[];
        patch({ users });
      }, onErr('users')));
    }
    return () => { live.off = true; window.clearTimeout(stallTimer); redraw.stop(); unsubs.forEach((u) => u()); };
  }, [state.authStatus, state.dataSyncPaused, myProfile?.role, patch, toast, listenerFailed, syncTry]);

  // Audit log — screen-scoped live listener (see the "Bug fix (Firestore quota incident)" comment
  // just above where this used to live, in the always-on bundle). state.authLog is read in
  // exactly two places app-wide — ReconcileScreen's "ยาที่หลุดบ่อย" panel (every role, not just
  // admin) and AdminScreen's own log view (admin only) — so gating on state.screen rather than
  // role covers both correctly. Re-subscribing fresh every time either screen is entered gives
  // the exact same data those screens always showed, just not kept warm in the background for the
  // other screens a device spends most of its session on; the persistent IndexedDB cache
  // (firebase.ts) means a repeat visit within the same session typically has this instantly from
  // cache anyway, same as any other collection here.
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || state.dataSyncPaused) return;
    if (state.screen !== 'reconcile' && state.screen !== 'admin') return;
    const unsub = subscribeRecentAuditLog((snap) => {
      const authLog = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return { id: d.id, ...raw, ts: numOr(raw, 'ts', 0) };
      }) as AppState['authLog'];
      patch({ authLog });
    }, (e) => {
      listenerFailed('auditLog', e);
    });
    return unsub;
  }, [state.authStatus, state.dataSyncPaused, state.screen, patch, listenerFailed, syncTry]);

  // On opening, the figures kept on the device from last time come first and today's arrive a moment later. The one reminder of the day used to be spent on the old
  // ones (a drug already refilled, or nothing at all), so it waits until nothing has changed for a while.
  // Checks real lot data for anything near/past expiry and, if the person opted in and granted
  // OS permission, shows a local notification — at most once a day (see maybeNotifyExpiring's
  // own throttle). Runs once meds/lots have actually loaded; re-running on later data changes
  // is harmless since the day-level throttle makes every call after the first a no-op unless
  // it's a genuinely new day. This is the ONLY place this check happens — see utils/notify.ts's
  // doc comment for why a real background push isn't possible on this static site.
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady || !notifyEnabled) return;
    const active = new Map(state.meds.filter((m) => m.active).map((m) => [m.id, m]));
    // a drug without substock is received straight onto the shelf: its lots are there
    const activeLots = [...state.lots.filter((l) => active.has(l.medId)), ...state.floorLots.filter((l) => { const m = active.get(l.medId); return !!m && !usesSubstock(m); })].filter((l) => l.qty > 0);
    // Bug fix (consistency): matches the aging report's own "หมดอายุแล้ว" bucket boundary (`<=
    // hi` with hi=0) — a lot expiring TODAY is already counted as expired there, but this
    // notification used `< 0`, so a lot that just crossed into "expired" on the report could
    // still be silently bucketed as "near expiry" here and never get the more urgent notice.
    // A lot with no recorded expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวัน
    // หมดอายุ...") can't be judged expired/near-expiry at all — excluded, same reasoning as
    // every other expiry-risk calc (categoryStats, ReportScreen's aging buckets, etc).
    const expiredCount = activeLots.filter((l) => l.exp != null && daysUntil(l.exp) <= 0).length;
    const nearCount = activeLots.filter((l) => { if (l.exp == null) return false; const d = daysUntil(l.exp); return d > 0 && d < state.expiryWarnDays; }).length;
    const t = window.setTimeout(() => void maybeNotifyExpiring(nearCount, expiredCount), SETTLED_MS); return () => window.clearTimeout(t);
  }, [state.authStatus, state.dbReady, state.meds, state.lots, state.floorLots, state.expiryWarnDays, notifyEnabled]);

  // Same shape as the expiry check above, independent topic/opt-in (see utils/notify.ts) —
  // counts active substock-backed meds (see usesSubstock()) at/below their own Min. noSubstock
  // meds are excluded here the same way TransferScreen's own "ต่ำกว่า Min"/"เร่งด่วนวันนี้" lists
  // are — this notification is specifically about "ควรเติมหน้างานวันนี้", which for a noSubstock
  // med isn't a เติมหน้างาน action at all (see ReceiveScreen's warehouse-request list instead).
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady || !lowStockNotifyEnabled) return;
    const floorMeds = state.meds.filter((m) => m.active && usesSubstock(m) && !isOnStockHold(m));
    const belowMinCount = floorMeds.filter((m) => m.floor < shelfMinOf(m)).length;
    const urgentCount = floorMeds.filter(isUrgentLow).length;
    const t = window.setTimeout(() => void maybeNotifyLowStock(belowMinCount, urgentCount), SETTLED_MS); return () => window.clearTimeout(t);
  }, [state.authStatus, state.dbReady, state.meds, lowStockNotifyEnabled]);

  // Bug fix: a form with real unsaved edits (currently just MedForm's add/edit — see
  // setFormDirty below) used to vanish silently the moment someone tapped a different
  // bottom-nav tab, since App.tsx's Screens() switch unmounts the current screen outright on
  // navigation. `go()` is the one function every such navigation funnels through, so gate it
  // here rather than in each individual form: ask once, and only navigate through if confirmed.
  const unsavedFormRef = useRef(false);
  const setFormDirty = useCallback((dirty: boolean) => { unsavedFormRef.current = dirty; }, []);
  // Shared by go() below AND by any other UI that can dismiss a dirty form without going
  // through onCancel — e.g. MedsScreen's BottomSheet backdrop tap/✕ button. Resolves true (safe
  // to proceed) immediately if nothing's dirty; otherwise asks once, same wording either way.
  const confirmLeaveIfDirty = useCallback(async () => {
    if (!unsavedFormRef.current) return true;
    const ok = await confirmAsync('มีข้อมูลที่ยังไม่ได้บันทึก ออกจากหน้านี้เลยไหม? การแก้ไขที่ทำไว้จะหายไป');
    if (ok) unsavedFormRef.current = false;
    return ok;
  }, [confirmAsync]);
  const go = useCallback((s: Screen) => {
    if (unsavedFormRef.current) {
      void (async () => {
        if (!(await confirmLeaveIfDirty())) return;
        setState((st) => ({ ...st, screen: s, navStack: pushNav(st.navStack, st.screen) }));
      })();
      return;
    }
    setState((st) => ({ ...st, screen: s, navStack: pushNav(st.navStack, st.screen) }));
  }, [confirmLeaveIfDirty]);
  // Pops the real history stack instead of a single fixed "came from" pointer — see navStack
  // on AppState. Bug this replaced: back() used to hardcode every screen except tconfirm to
  // return to 'more', which only happened to be right for screens always opened from the More
  // menu — pressing back from ปรับยอด after tapping Home's "ตัดออก" landed on the More menu (a
  // screen the person never visited) instead of back on Home, same for จัดการรายการยา opened
  // from ตั้งค่า, and บัตรสต็อก substock opened from the "สำเร็จ" screen after a เติมหน้างาน.
  const back = useCallback(() => setState((st) => {
    const stack = st.navStack.slice();
    const prev = stack.pop();
    return {
      ...st, screen: prev || 'more', navStack: stack,
      // Bug fix: a real back-navigation (hardware/browser back button, swipe-back gesture, or
      // the in-app ← chevron — all funnel through here, see the popstate handler below) used to
      // leave ScanConfirmSheet/ReceiveConfirmSheet open and covering whatever screen this landed
      // on, since neither is tied to st.screen. Close them the same way their own ✕/backdrop-tap
      // already does: scanConfirmMedId just clears (same as "ยืนยัน · กลับไปหน้ารายการ" — keeps
      // the cart qty already confirmed), recvMed resets the whole in-progress pick (same as
      // ReceiveConfirmSheet's onClose -> cancelReceivePick, since an in-progress lot/exp/qty
      // draft for a med you're now navigating away from isn't safe to leave half-filled).
      scanConfirmMedId: null,
      recvMed: null, recvSearch: '', recvLot: '', recvExp: '', recvQty: '',
    };
  }), []);

  // Bug fix: navStack (above) is a purely in-memory "came from" stack — it never touched the
  // browser's real history, so the physical/hardware back button (or a swipe-back gesture) on
  // mobile bypassed it entirely and left the PWA outright instead of popping one in-app screen,
  // even from three levels deep. Fix: mirror every in-app forward navigation as one real
  // history entry (one push per navStack growth, since a single tap can occasionally chain two
  // screen changes — e.g. goReceiveFor), and treat every real "back" (hardware button, browser
  // back, swipe gesture — all surface as a popstate event) as a pop of the SAME in-app stack.
  // The one in-app back button (App.tsx's ← chevron) now calls history.back() instead of back()
  // directly, so it funnels through this same popstate handler too — one source of truth, no
  // risk of the two stacks drifting out of sync with each other.
  // Open sheets and dialogs take part too, and shrinking for another reason (sign-out) removes the entries: see utils/backStack.ts.
  useEffect(() => { setScreenDepth(state.navStack.length); }, [state.navStack.length]);
  useEffect(() => {
    const onPopState = () => handlePop(back);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [back]);

  // Bug fix: this used a bare (unwrapped) addDoc() — unlike every write that goes through
  // runTx (which wraps runTransaction in withTimeout right at its own definition, above). On a
  // hung connection (the exact hospital-wifi-captive-portal case withTimeout's own doc comment
  // describes) that await would never resolve OR reject, so this function would never reach its
  // catch block, and since logAudit() is called by several commit actions, the calling
  // guardOnce-protected function's busy state would stay stuck forever with no error shown,
  // even though the real stock write moments earlier (via the properly-timed-out runTx)
  // already succeeded. Wrapped in withTimeout so this fails fast with a message instead.
  //
  // Note: every stock-mutating commit function used to also have a standalone logTx() twin of
  // this, called right after its own runTx() resolved — two separate network round trips for
  // what's really one logical write. That left a real gap: a dropped connection between the two
  // could change stock with no matching txs history row (or vice versa). Every such call site
  // has since been folded into the SAME transaction as its stock write (trx.set(doc(collection
  // (db, 'txs')), {...}) inline — see commitTransfer/commitAdjust/commitCount/commitSubCount/
  // commitReconcile/scrapLot/commitWardMove/approvePendingReceive), so logTx() no longer has a
  // reason to exist — audit trail entries (a human-readable note, not a stock-affecting ledger
  // row) are the only thing still logged outside a transaction, via logAudit() below.
  const logAudit = useCallback(async (entry: { type: AuditType; note: string }) => {
    try { await withTimeout(appendAuditLogEntry({ ...entry, by: userName(), ts: Date.now() })); }
    catch (e) { console.error('audit log write failed:', e); toast('บันทึกลง audit log ไม่สำเร็จ — รายการหลักบันทึกแล้ว แต่ประวัตินี้อาจหายไป'); }
  }, [userName, toast]);

  // Shared tail for every commit-style catch block below — logs the real error, but shows
  // the person a TimeoutError's specific "connection stalled" message instead of the
  // function's usual generic failure message, since that one case has a genuinely different
  // recommended action (check your connection) than "something went wrong, try again".
  // Bug fix (offline clarity): a Firestore transaction (runTx — every commit* function uses it)
  // doesn't work offline at all — with zero signal it rejects near-instantly with a plain
  // FirebaseError (code 'unavailable', occasionally 'failed-precondition'), not a TimeoutError,
  // so this used to fall through to each caller's generic fallback message ("บันทึกไม่สำเร็จ ลอง
  // ใหม่อีกครั้ง") — reading like something's wrong with the data, not "you have no signal". The
  // header already shows a persistent offline banner (state.online), but the toast itself gave
  // no such context. Same clear "check your connection" message TimeoutError already gets.
  const toastErr = useCallback((e: unknown, fallback: string) => {
    console.error(e);
    hapticError();
    const code = (e as { code?: string } | null)?.code;
    if ((e as Error | null)?.message === 'booked-before') { toast('ครั้งก่อนบันทึกสำเร็จไปแล้ว (เน็ตหลุดก่อนแอปรู้) — ดูในประวัติก่อน ถ้ารายการนี้เป็นของใหม่จริง กดบันทึกอีกครั้ง'); return; }
    if (isLost(e) && activeGuardKeys.current.some((k) => SENT_ONCE.has(k.split(':')[0]!))) { toast('เน็ตยังไม่กลับมา จึงบันทึกไม่สำเร็จ — ที่กรอกไว้ยังอยู่ มีสัญญาณแล้วกดบันทึกอีกครั้งได้เลย ไม่ลงซ้ำ'); return; }
    if (e instanceof TimeoutError) {
      // Bug fix (double-submit on network timeout): attributes this timeout to whichever
      // guardOnce-wrapped commit function is currently running (see activeGuardKeys' own
      // comment up near busyKeys) so a retry of that SAME action gets the confirm-before-retry
      // warning — this is the only place that error is actually observed, since every commit
      // function's own try/catch handles it right here instead of rethrowing to guardOnce.
      activeGuardKeys.current.forEach((k) => recentTimeouts.current.set(k, Date.now()));
      toast(e.message);
    }
    else if (code === 'unavailable' || code === 'failed-precondition') toast('ไม่มีสัญญาณอินเทอร์เน็ต — ยังไม่ได้บันทึก ลองใหม่อีกครั้งเมื่อเชื่อมต่อได้');
    // Bug fix (real production report, 2026-10-14): 'resource-exhausted' first turned up live as
    // a flat, repeating "เติมหน้างานไม่สำเร็จ (resource-exhausted)" on a single med with no data
    // corruption (scanMedCountTsIssues came back clean) — i.e. not this app's data or rules, but
    // Firestore itself refusing the request. The two real causes this code covers are very
    // different in who can act on them: (a) the project's Firestore quota for the day/window is
    // exhausted — happens on the free Spark plan's hard daily read/write cap, fixed by an admin
    // checking Firebase Console usage and upgrading billing, not by retrying — or (b) this
    // specific device's local IndexedDB cache (persistentLocalCache — see firebase.ts) is full,
    // most often on iOS Safari's tight per-origin storage quota, fixed by that one device's
    // browser storage, not the server. Neither is "try again in a sec and it's probably fine"
    // like a dropped connection — surfacing it distinctly (instead of folding into the generic
    // fallback below) stops staff from re-tapping the same action expecting a different result.
    else if (code === 'resource-exhausted') toast('ระบบ Firestore เกินขีดจำกัดการใช้งานชั่วคราว (resource-exhausted) — อาจเกิดจากโควต้ารายวันของระบบเต็ม หรือพื้นที่เก็บข้อมูลของเครื่องนี้เต็ม ลองใหม่อีกครั้ง ถ้ายังไม่หายให้แจ้งผู้ดูแลระบบ');
    // Bug fix (resilience audit — real debugging gap): every OTHER Firestore error code (most
    // commonly 'permission-denied' — a firestore.rules rejection, from either a real access
    // problem or a malformed field on the doc being written, like scanMedCountTsIssues' own
    // incident — but also 'aborted' on real transaction contention, etc.) used to fall through to
    // this bare fallback with zero distinguishing information. On a phone/tablet with no DevTools
    // console (this app's primary real-world device — see console.error(e) just above, which
    // nobody on the floor can ever actually read), that left "why" as a total guessing game for
    // both staff and whoever's troubleshooting it with them. Appending the raw code turns the
    // toast itself into the diagnostic signal.
    else toast(fallback + (code ? ' (' + code + ')' : ''));
  }, [toast]);

  // ---------- auth actions ----------
  const setAuthMode = useCallback((m: AuthMode) => patch({ authMode: m, authError: null }), [patch]);
  const setAuthUsername = useCallback((v: string) => patch({ authUsername: v }), [patch]);
  const setAuthPassword = useCallback((v: string) => patch({ authPassword: v }), [patch]);
  const setAuthName = useCallback((v: string) => patch({ authName: v }), [patch]);
  const setAuthDept = useCallback((v: string) => patch({ authDept: v }), [patch]);
  const setAuthRemember = useCallback((v: boolean) => patch({ authRemember: v }), [patch]);

  // Bug fix (double-submit consistency): every other write action in this app is wrapped in
  // guardOnce, which blocks a repeat call SYNCHRONOUSLY (a ref checked before any await) — this
  // relied only on state.authBusy (a React state update, applied on next render) to disable the
  // submit button, so a fast double-tap/double-Enter on the login form (realistic on a laggy
  // hospital connection — exactly when someone is likely to tap again) could fire two concurrent
  // sign-in attempts before React ever flushed the disabled state.
  const signIn = useCallback(guardOnce('signIn', async () => {
    const username = normalizeUsername(state.authUsername);
    const password = state.authPassword;
    if (!username || !password) { patch({ authError: 'กรอกชื่อผู้ใช้และรหัสผ่าน' }); return; }
    patch({ authBusy: true, authError: null });
    const answered = new Promise<'ok' | 'none'>((done) => { profileAnswer.current = done; });
    let known = false;
    try {
      // "จดจำการเข้าใช้" — a real choice, not decoration: local persistence survives closing
      // the browser/tab (the default, and what most shared ward devices want); session
      // persistence signs out the moment the tab/browser closes, for a shared/kiosk device
      // where staying logged in would hand the next person someone else's session.
      await setPersistence(auth, state.authRemember ? browserLocalPersistence : browserSessionPersistence);
      // Bug fix: this call itself used to be unwrapped — the very thing it warns about two
      // lines down (a hung connection that never resolves or rejects, leaving `authBusy` stuck
      // forever with no error) applied just as much to signInWithEmailAndPassword itself as to
      // the setDoc that follows it, and this IS the highest-frequency network call in the whole
      // app — every sign-in, every device, every day. Confirmed live: on a badly unstable
      // connection the button spun on "กำลังดำเนินการ" indefinitely with nothing to tell the
      // person to retry or walk away.
      const cred = await withTimeout(signInWithEmailAndPassword(auth, usernameToEmail(username), password));
      // The "last signed in" stamp goes straight to the server and nobody waits for it. As a queued write it was the FIRST thing this phone knew about the profile,
      // so the SDK kept showing { lastLogin } alone until the server took the write: every sign-in waited for one more round trip, and on a day the database took
      // no writes (free quota spent) nobody could get in at all, not even to look, and reloading did not help.
      known = true;
      runTransaction(db, async (trx) => { trx.set(userRef(cred.user.uid), { lastLogin: Date.now() }, { merge: true }); }).catch((e: unknown) => console.warn('lastLogin not stamped:', e));
      // The button stays busy until the profile says which screen comes next; without a word here a correct password looked like a press that did nothing.
      if (await withTimeout(answered) === 'none') { patch({ authError: 'รหัสผ่านถูกต้อง แต่ไม่มีข้อมูลบัญชีนี้ในแอปแล้ว — ติดต่อ Admin ของห้องยา' }); void signOut(auth); }
    } catch (e) {
      patch({ authError: !(e instanceof TimeoutError) ? authErrorMessage(e) : known ? 'รหัสผ่านถูกต้อง แต่ยังโหลดข้อมูลบัญชีไม่ได้ — ตรวจสอบอินเทอร์เน็ต พอต่อได้แอปจะเข้าให้เอง' : 'ต่ออินเทอร์เน็ตไม่ได้หรือช้าเกินไป — ตรวจสอบแล้วกดเข้าสู่ระบบใหม่' });
    } finally {
      patch({ authBusy: false });
    }
  }), [state.authUsername, state.authPassword, state.authRemember, patch, guardOnce]);

  // Bug fix (double-submit consistency): same gap as signIn above.
  const signUp = useCallback(guardOnce('signUp', async () => {
    const username = normalizeUsername(state.authUsername);
    const password = state.authPassword;
    const name = state.authName.trim();
    const dept = state.authDept.trim() || 'เภสัชกรรม';
    if (!username || !password || !name) { patch({ authError: 'กรอกชื่อ ชื่อผู้ใช้ และรหัสผ่านให้ครบ' }); return; }
    if (!USERNAME_RE.test(username)) { patch({ authError: 'ชื่อผู้ใช้ต้องเป็นตัวอักษรอังกฤษเล็ก ตัวเลข . หรือ _ ยาว 3-20 ตัว' }); return; }
    if (password.length < 6) { patch({ authError: 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร' }); return; }
    patch({ authBusy: true, authError: null });
    try {
      const takenSnap = await withTimeout(getDoc(usernameRef(username)));
      if (takenSnap.exists()) { patch({ authError: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว' }); return; }

      // Same fix as signIn(): unwrapped, this could hang forever on a stuck connection with
      // authBusy never clearing and no error shown — the account-creation counterpart of the
      // sign-in bug above.
      const cred = await withTimeout(createUserWithEmailAndPassword(auth, usernameToEmail(username), password));
      try {
        const profile: Omit<User, 'id'> = { username, name, role: 'tech', dept, active: false, createdAt: Date.now(), lastLogin: null };
        const batch = writeBatch(db);
        batch.set(userRef(cred.user.uid), profile);
        batch.set(usernameRef(username), { uid: cred.user.uid });
        await withTimeout(batch.commit());
      } catch (inner) {
        // A TIMEOUT proves nothing about whether the batch landed — the SDK keeps the write queued and sends it once the connection returns. Deleting the Auth
        // account then would leave a pending profile + a claimed username with no login behind them (and a retry would be told "username taken"). Keep the account
        // and tell the person to sign in instead of signing up again.
        if (inner instanceof TimeoutError) {
          patch({ authError: 'การเชื่อมต่อช้า — บัญชีอาจถูกสร้างแล้ว ลองเข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่านเดิมแทนการสมัครซ้ำ (ถ้ายังเข้าไม่ได้ ติดต่อ Admin)' });
          return;
        }
        // The write was REJECTED (e.g. someone else claimed this username in the split second between our check and here) — undo the orphaned
        // Auth account so they can retry.
        await cred.user.delete().catch(() => {});
        throw inner;
      }
    } catch (e) {
      patch({ authError: authErrorMessage(e) });
    } finally {
      patch({ authBusy: false });
    }
  }), [state.authUsername, state.authPassword, state.authName, state.authDept, patch, guardOnce]);

  // Bug fix (shared-device data leak): this used to reset only cart/authUsername/authPassword
  // — every OTHER in-progress form field (recvItems, adjQty/adjNote, wmReason, search/filter,
  // hosxpText, ...) stayed live in this context state straight through to the next
  // person's session on the same tab. This app is routinely handed off between staff on one
  // shared tablet (shift change, mid-task interruption) — a real risk that the next person opens
  // Receive/Adjust/WardMove and finds the previous person's half-entered lot/qty/reason still
  // sitting there, then commits a transaction under their own name using someone else's stale
  // data. Resets every ephemeral form/filter/selection field a screen can leave populated;
  // deliberately leaves meds/lots/txs/users (repopulated by the same live listeners regardless
  // of who's signed in) and settings like expiryWarnDays/device untouched.
  const logout = useCallback((keepDrafts?: unknown) => {
    signOut(auth);
    void leaveShared(keepDrafts === 'keep-drafts');
    // `myUid: null` in the same update keeps the saved drafts (cart, counts, receipt) out of reach of the "save what is on screen" effects, which would
    // otherwise store the cleared screen over them.
    patch({ ...CLEARED_WORK, authUsername: '', authPassword: '', ...(keepDrafts === 'keep-drafts' ? { myUid: null } : {}) });
  }, [patch]);
  const setDevice = useCallback((d: 'phone' | 'tablet') => patch({ device: d }), [patch]);

  // Real-world request: "ตอนนี้ถ้า login นานทิ้งไว้ จะไม่ logout ออกให้อัตโนมัติเลย ซึ่งอันตราย
  // สำหรับข้อมูลยา" — nothing in the app ever signed anyone out for being idle; a tablet left
  // open on a med screen stayed signed in indefinitely. lastActivityRef tracks the real wall-
  // clock time of the last genuine interaction (pointer/key/touch/scroll) — a ref rather than
  // state so it can be updated on every single event firing at normal browsing frequency
  // without re-rendering the whole app each time; only the periodic check effect below ever
  // turns elapsed idle time into an actual state change (idleWarnVisible / logout()).
  const lastActivityRef = useRef(Date.now());
  // Guards against calling logout() more than once for the SAME idle period. signOut(auth) is
  // async — real Firebase Auth only flips state.authStatus away from 'signedIn' once its own
  // onAuthStateChanged listener actually fires some time after this, not synchronously — so
  // without this guard the 15s interval below could tick again (and again) before that happens
  // and re-trigger logout()/logAudit() repeatedly for what's really one single idle timeout.
  const idleFiredRef = useRef(false);
  useEffect(() => {
    if (state.authStatus !== 'signedIn') return;
    const bump = () => {
      lastActivityRef.current = Date.now();
      idleFiredRef.current = false;
      // Real-world request: "ลดการอ่านข้อมูลตอนที่ยังไม่ได้ใช้งานแอพ" — any real activity resumes
      // live data sync the instant it happens (not waiting for the next 15s poll that pauses it
      // — see IDLE_PAUSE_MS below), the same immediacy this ref already gives the idle-logout
      // warning dismissal.
      patch((st) => (st.dataSyncPaused ? { dataSyncPaused: false } : st));
    };
    bump(); // signing in itself counts — otherwise a slow first paint could already look "idle"
    const EVENTS: (keyof DocumentEventMap)[] = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    EVENTS.forEach((ev) => document.addEventListener(ev, bump, { passive: true }));
    return () => EVENTS.forEach((ev) => document.removeEventListener(ev, bump));
  }, [state.authStatus, patch]);
  // Checked on a plain interval rather than one setTimeout rescheduled on every activity event
  // — re-registering a timer on every click/keystroke/scroll tick (far more frequent than this
  // 15s check) would be pure waste for a threshold measured in minutes. The 1-minute warning
  // (IdleLogoutWarning.tsx's "ยังอยู่" button, same non-silent/always-dismissible pattern as
  // UpdateBanner) always has an exactly 60s window before the real logout fires, regardless of
  // idleLogoutMinutes — warnAtMs is just logoutAtMs minus that fixed 60s.
  // Real-world request: "ลดการอ่านข้อมูลตอนที่ยังไม่ได้ใช้งานแอพ" — IDLE_PAUSE_MS is this same
  // 15s poll's second job (see checkIdle below): pause live data sync (state.dataSyncPaused)
  // once genuinely idle but still VISIBLE, well short of logoutAtMs — a backgrounded/hidden tab
  // is instead owned by the dedicated visibilitychange effect further below, on its own shorter
  // grace period (hidden means definitely not being looked at; no need to wait).
  // Bug fix (real-world report): "ช่วยแก้ปัญหาเรื่องการใช้งานหลายๆ เครื่องด้วยครับ ให้ประหยัดการใช้
  // ข้อมูลมากที่สุด" — confirmed via real GitHub Actions log forensics that every scheduled
  // background job combined costs under 10,000 reads/day; the dominant remaining cost on a real
  // multi-device day is this live-listener fan-out itself (every OTHER signed-in device's write
  // bills a read to every device still actively subscribed) — the one lever actually left to
  // pull without hurting real-time correctness is shortening how long a device stays counted as
  // "live" between real actions. 60s (was 3 min) still comfortably covers the gap between two
  // consecutive taps during active floor-fill/counting work (rarely more than a few seconds
  // apart) without false-pausing mid-task, while cutting a device sitting untouched between
  // actions — or between staff members passing a shared tablet — down to a small fraction of
  // its old idle window before it stops contributing to every other device's fan-out cost.
  const IDLE_PAUSE_MS = 60 * 1000; // well short of idleLogoutMinutes' own 5-minute floor
  useEffect(() => {
    if (state.authStatus !== 'signedIn') { patch((st) => (st.idleWarnVisible ? { idleWarnVisible: false } : st)); return; }
    const logoutAtMs = Math.max(5, state.idleLogoutMinutes) * 60 * 1000;
    const warnAtMs = logoutAtMs - 60 * 1000;
    const checkIdle = () => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= logoutAtMs) {
        if (idleFiredRef.current) return;
        idleFiredRef.current = true;
        // The audit write needs the still-signed-in credentials (firestore.rules: isActive()), and
        // logout() drops them immediately — so the row was fired and then orphaned. Give it a brief
        // head start (capped at 3s so an offline tablet still logs out promptly), then sign out.
        void Promise.race([
          logAudit({ type: 'idle_logout', note: 'ไม่มีการใช้งานเกิน ' + state.idleLogoutMinutes + ' นาที' }),
          new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
        ]).finally(() => {
          logout('keep-drafts');
          toast('ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานเป็นเวลานาน — ที่กรอกค้างไว้ยังอยู่ เข้าระบบด้วยบัญชีเดิมภายใน 8 ชั่วโมง');
        });
      } else {
        const shouldWarn = idleMs >= warnAtMs;
        patch((st) => (st.idleWarnVisible === shouldWarn ? st : { idleWarnVisible: shouldWarn }));
      }
      // Every onSnapshot listener in the live-data effect above (meds/lots/floorLots/txs/
      // pendingReceives/settings/users) stays fully subscribed — and bills a Firestore read for
      // every OTHER device's write it gets pushed — for this device's entire idle window even
      // while nobody is actually looking at this tab. Reattaching once real activity resumes
      // (bump() above) costs comparatively little thanks to persistentLocalCache (firebase.ts) —
      // the SDK resumes from its local cache/resume token instead of re-reading the whole result
      // set — so pausing here is close to a pure win, not a tradeoff.
      if (document.visibilityState !== 'hidden' && idleMs >= IDLE_PAUSE_MS) {
        patch((st) => (st.dataSyncPaused ? st : { dataSyncPaused: true }));
      }
    };
    const intervalId = setInterval(checkIdle, 15000);
    return () => clearInterval(intervalId);
  }, [state.authStatus, state.idleLogoutMinutes, patch, logAudit, logout, toast]);
  const dismissIdleWarning = useCallback(() => {
    lastActivityRef.current = Date.now();
    idleFiredRef.current = false;
    patch({ idleWarnVisible: false });
  }, [patch]);

  // ---------- pause live data sync while the tab is backgrounded/hidden ----------
  // Real-world request: "ลดการอ่านข้อมูลตอนที่ยังไม่ได้ใช้งานแอพ" — the other two scenarios
  // reported are covered elsewhere: visible-but-untouched by IDLE_PAUSE_MS above, and (already
  // true before this — see the live-data effect's own `authStatus !== 'signedIn'` guard) before
  // ever signing in at all. A hidden tab means definitely not being looked at, so this uses a
  // much shorter grace period than the idle-visible case — just long enough that a quick alt-tab
  // doesn't thrash the listeners. Resuming is instant the moment the tab is visible again; see
  // state.dataSyncPaused's own doc comment (types.ts) for why reattaching is cheap.
  //
  // Bug fix (real-world report): "ช่วยแก้ปัญหาเรื่องการใช้งานหลายๆ เครื่องด้วยครับ ให้ประหยัดการใช้
  // ข้อมูลมากที่สุด" — a hidden/backgrounded tab is unambiguously not being looked at (unlike the
  // idle-but-visible case, there's no "might still be reading the screen" ambiguity to wait out),
  // so this can be far more aggressive than IDLE_PAUSE_MS above. 15s still absorbs a genuinely
  // quick alt-tab glance without thrashing the listeners, while getting a device someone actually
  // switched away from (checking another app, a phone call, handing the tablet to a colleague)
  // out of the fan-out cost almost immediately instead of a full extra minute.
  const HIDDEN_PAUSE_MS = 15 * 1000;
  useEffect(() => {
    if (state.authStatus !== 'signedIn') return;
    let hiddenTimer: number | undefined;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenTimer = window.setTimeout(() => {
          patch((st) => (st.dataSyncPaused ? st : { dataSyncPaused: true }));
        }, HIDDEN_PAUSE_MS);
      } else {
        if (hiddenTimer != null) { window.clearTimeout(hiddenTimer); hiddenTimer = undefined; }
        patch((st) => (st.dataSyncPaused ? { dataSyncPaused: false } : st));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (hiddenTimer != null) window.clearTimeout(hiddenTimer);
    };
  }, [state.authStatus, patch]);

  // Bug fix: this was the only bulk-write action in the app neither wrapped in guardOnce nor
  // backed by a state.busy[...] flag — every other bulk button (MedsScreen/SettingsScreen)
  // disables itself and shows "กำลัง…" via state.busy while its write is in flight. A double-tap
  // here (easy on a slow first-run connection loading 585 meds across chunked batches) fired
  // seedInitialData() twice concurrently — harmless since seed.ts's doc IDs are deterministic
  // ("M0001"...), so the second run just re-writes the same docs, but still a real missing
  // double-submit guard inconsistent with the rest of the codebase's own pattern.
  const seedDatabase = useCallback(guardOnce('seedDatabase', async () => {
    toast('กำลังโหลดข้อมูลตั้งต้น…');
    try {
      const r = await seedInitialData();
      // ยอดหน้างาน/substock ทุกตัวเริ่มที่ 0 โดยตั้งใจ (ดู seed.ts) — ระบบนี้ไม่มีทางรู้ว่าจริงๆ
      // มีของอยู่บนชั้น/ในคลังย่อยเท่าไรจนกว่าจะมีคนนับจริง บอกไว้ตรงนี้กันคนเข้าใจผิดว่า "โหลด
      // ข้อมูลตั้งต้นแล้วทำไมยอดเป็น 0 หมด" คิดว่าเป็นบัค ทั้งที่เป็นพฤติกรรมที่ถูกต้อง
      toast(`โหลดข้อมูลตั้งต้นแล้ว: ยา ${r.meds} รายการ — ยอดหน้างาน/substock เริ่มที่ 0 ทุกตัว ต้องนับจริงแล้วกรอกเข้าระบบก่อนเริ่มใช้งาน`);
      logAudit({ type: 'par_updated', note: 'เริ่มต้นฐานข้อมูลยา (' + r.meds + ' รายการ) — ยอดหน้างาน/substock เริ่มที่ 0 ทุกตัว รอการนับจริง' });
    } catch (e) {
      toast('โหลดข้อมูลตั้งต้นไม่สำเร็จ: ' + authErrorMessage(e));
    }
  }), [toast, logAudit, guardOnce]);

  // ---------- transfer ----------
  const setSearch = useCallback((v: string) => patch({ search: v }), [patch]);
  const setFilter = useCallback((f: AppState['filter']) => patch({ filter: f }), [patch]);
  const setWardFilter = useCallback((w: AppState['wardFilter']) => patch({ wardFilter: w }), [patch]);

  // Bug fix (silent no-op, reported live): pressing + on a med already at/above its own Max
  // (suggestTransferQty returns 0 — nothing left to top up) or with substock genuinely empty
  // (cap 0) used to do absolutely nothing, with zero on-screen explanation — read as "the button
  // is broken" rather than "there's genuinely nothing to add here". ScanConfirmSheet's own
  // NumberStepper already disables + with a reason in this exact situation (see its "Bug fix
  // (reported live)" comment); this screen's +/- pair never got the equivalent since it's a
  // plain button pair, not that shared component. Uses the live `state` (not a functional
  // setState updater) purely for this UX hint — a rapid double-tap could in theory read one tick
  // stale and show the toast once too many, but the actual cart write below is still the
  // original functional updater, unaffected and always correct either way.
  //
  // Real-world request (follow-up): "ต่อให้ถึงเกณฑ์ที่ไม่ต้องเติมแต่ยาบางตัวอาจจะต้องเบิกมาก่อน
  // เพื่อมาทำ pre-pack ยา...ให้ขึ้นเตือนมาและกดยอมรับถึงจะเพิ่มได้" — floor already at/above Max
  // isn't always "nothing to do here": a pre-pack workflow genuinely needs to pull extra stock
  // ahead of real need. The empty-toast block above now only covers substock being genuinely
  // empty (cap 0 — a hard physical limit no confirmation can override); the at/above-Max case
  // instead asks once via the in-app confirm() replacement every other "are you sure" moment in
  // this app already uses (window.confirm can silently no-op in some embedded WebView/PWA
  // contexts — see confirmAsync's own doc comment), then seeds the cart with one whole
  // box/magnitude step (packStep) once confirmed — there's no real "need" to size a suggestion
  // off here, so a single step is the same reasonable starting point a normal first tap gives,
  // left for the person to bump further or type an exact pre-pack quantity into the field.
  const bump = useCallback(async (id: MedId, d: number, opts?: { step?: boolean }) => {
    if (d > 0 && !(state.cart[id] > 0)) {
      const m = state.meds.find((x) => x.id === id);
      if (m) {
        const cap = subQty(state, id);
        if (cap <= 0) {
          toast('substock ไม่มี ' + m.unit + 'เหลือให้เติม — ต้องรับเข้า substock ก่อนถึงจะเติมหน้างานได้');
          return;
        }
        if (suggestTransferQty(state, m) <= 0) {
          const ok = await confirmAsync(
            'หน้างาน ' + m.name + ' ถึงหรือเกิน Max แล้ว (' + nf(m.floor) + ' / Max ' + nf(shelfMaxOf(m)) + ') — '
            + 'ยืนยันว่าต้องการเบิกเพิ่มจริงๆ ใช่ไหม (เช่น เบิกล่วงหน้าเพื่อทำ pre-pack)?'
          );
          if (!ok) return;
        }
      }
    }
    setState((st) => {
      const m = st.meds.find((x) => x.id === id);
      if (!m) return st;
      const cap = subQty(st, id);
      const step = packStep(m);
      const cur = st.cart[id] || 0;
      let v = cur === 0 && d > 0 && !opts?.step ? (suggestTransferQty(st, m) || step) : cur + d * step;
      v = Math.max(0, Math.min(cap, v));
      const cart = { ...st.cart };
      if (v <= 0) delete cart[id]; else cart[id] = v;
      return { ...st, cart };
    });
  }, [state, toast, confirmAsync]);

  const setCartQty = useCallback((id: MedId, raw: string) => {
    setState((st) => {
      const cap = subQty(st, id);
      const v = Math.max(0, Math.min(cap, parseIntSafe(raw)));
      // Real-world request: "อยากให้การบวกเพิ่มตัวเลขเติมยาชั้นหน้างาน...ให้มีหน่วยเป็น 1 กล่องเป็น
      // หลัก หากมีเสษค่อยใส่จำนวนเม็ด" — bump()'s own +/- stepper still steps by packStep(m) (a
      // whole box for a box-only med) and suggestTransferQty() still SUGGESTS a whole-box amount
      // by default, so boxes stay the normal/expected unit for both. This field is the explicit
      // override for the "กับเศษ" case that convention needs room for — a typed quantity is kept
      // exactly as typed (only capped at what substock actually has), not force-rounded up to the
      // next whole box the way it used to be. boxBreakdownLabel() (selectors.ts) is what then
      // shows that exact split back as "1x60 + 5 เม็ด" everywhere a printed sheet/ledger note
      // reads this quantity, so a remainder typed here is never silently hidden either.
      const cart = { ...st.cart };
      if (v <= 0) delete cart[id]; else cart[id] = v;
      return { ...st, cart };
    });
  }, []);

  const removeFromCart = useCallback((id: MedId) => {
    setState((st) => { const c = { ...st.cart }; delete c[id]; return { ...st, cart: c }; });
  }, []);

  const clearCart = useCallback(async () => {
    // Asks first: a cart can represent several minutes of walking the shelves deciding
    // quantities, and this throws all of it away with no undo (nothing is written to
    // Firestore until commitTransfer, so there is no history to restore it from).
    if (!(await confirmAsync('ล้างตะกร้าเติมหน้างานทั้งหมด? จำนวนที่ใส่ไว้ทุกรายการจะหายไป (ยังไม่ได้บันทึกลงระบบ กู้คืนไม่ได้)'))) return;
    patch({ cart: {}, hadOk: {} });
    toast('ล้างตะกร้าแล้ว');
  }, [patch, toast]);
  // "Auto Pick-List" — a printable, sorted-by-bin checklist of exactly what's in the current
  // fill cart, meant to be carried while walking the substock shelves so nobody has to
  // re-read the app screen-by-screen mid-walk (or worse, re-estimate by eye, the exact habit
  // this whole cart flow exists to replace).
  /** One drug on a fill sheet: where to pick it, where it goes, how much. `short`: what the shelf still lacks after this pick because substock has no more — not
   * the few units left out by picking whole boxes, which used to be printed as "substock ไม่พอ" although there was plenty. */
  const replenishRow = (m: Med, qty: number): ReplenishRow => {
    const par = shelfParOf(m), need = Math.max(0, par.max - m.floor), have = subQty(state, m.id);
    return { id: m.id, bin: binDisplayAll(m), from: m.binSub ?? '', fromQty: have, name: m.name, unit: m.unit, packSize: m.packSize, min: par.min, max: par.max, have: m.floor, qty, short: have < need ? Math.max(0, need - qty) : 0, route: effectiveRouteOf(m), ...(isOnStockHold(m) ? { held: true } : {}) };
  };

  /** What a fill sheet says, as data: the page "ลงตามใบ" shows it under the same numbers. */
  const sheetOf = (rows: ReplenishRow[], direct: ReplenishRow[], held: string[], extra: { cart?: boolean; own?: boolean; gap?: boolean }): RefillSheet => {
    const note = (r: ReplenishRow) => ({ id: r.id, h: r.have, mn: r.min });
    return { at: Date.now(), by: userName(), ...extra, held, direct: [...direct].sort(byShelf).map(note), none: rows.filter((r) => r.qty <= 0).sort(byShelf).map(note),
      lines: pickGroups(rows.filter((r) => r.qty > 0)).flatMap((g) => g.rows.map((r) => ({ id: r.id, q: r.qty, h: r.have, f: r.fromQty, mn: r.min, mx: r.max, ...(r.short > 0 ? { s: r.short } : {}), g: g.key }))) };
  };
  /** Never in the way of printing: kept on this device at once, and handed to the others when the network allows. */
  const rememberSheet = (s: RefillSheet) => {
    writeDraft('refill-sheets', state.myUid, keepSheets([s, ...(readDraft<RefillSheet[]>('refill-sheets', state.myUid) ?? [])], Date.now()));
    void withTimeout(addRefillSheet(s)).catch(() => { /* this device still has it */ });
  };

  const printPickList = useCallback(() => {
    const ids = Object.keys(state.cart);
    if (!ids.length) { toast('ยังไม่มีรายการในตะกร้า — ใส่จำนวนในการ์ดยาก่อน'); return; }
    const rows = ids
      .map((id) => state.meds.find((m) => m.id === id))
      .filter((m): m is Med => !!m)
      .map((m) => replenishRow(m, state.cart[m.id] ?? 0));
    const ok = printReplenishSheet(rows, { cart: true, printedBy: userName() });
    if (ok) rememberSheet(sheetOf(rows, [], [], { cart: true }));
    toast(ok ? 'เปิดหน้าต่างพิมพ์แล้ว' : 'เปิดหน้าต่างพิมพ์ไม่ได้ — เบราว์เซอร์บล็อกป็อปอัป ลองอนุญาตป็อปอัปสำหรับเว็บนี้แล้วลองใหม่');
  }, [state, toast, userName]);

  // The daily version of the above — "วันนี้ต้องเติมอะไรบ้าง" printed straight from current
  // floor-vs-Min numbers, with zero dependence on the cart. A จพ.เภสัช doing the morning walk
  // shouldn't have to open the app, build a cart, then print,
  // just to get a checklist to carry — this is that same suggested-qty logic (same target:
  // parFloor/"Max", same cap: what substock actually has), one tap, cart untouched. Same
  // Bug fix: state.wardFilter has been permanently stuck at 'all' since the OPD/IPD ward tab
  // UI was removed — the matchesWard()/labelWard reads this used to have acted as if it could
  // still be 'opd'/'ipd', which in practice meant "every med" here (harmless) but always
  // showed a shared med's OPD-side bin only, same gap as printPickList above.
  const todayRows = (gap = false) => { // gap: "เติมก่อนหยุด" — also the shelves that would not last until the next working day
    // Marked as short: with something left in the substock it is picked from a group of its own, otherwise it is only named at the foot of the sheet.
    const low = state.meds.filter((m) => m.active && (m.floor < shelfMinOf(m) || (gap && needsPreGapTopUp(m))));
    const items = low.filter((m) => (isOnStockHold(m) ? subQty(state, m.id) > 0 : hasSubToMove(m, subQty(state, m.id))));
    // Received straight onto the shelf: nothing to pick, but a low shelf all the same. They were left off, so the sheet looked complete when it was not.
    const direct = low.filter((m) => !hasSubToMove(m, subQty(state, m.id)) && !isOnStockHold(m));
    const heldMeds = low.filter((m) => isOnStockHold(m) && subQty(state, m.id) <= 0);
    return { low, rows: items.map((m) => replenishRow(m, suggestTransferQty(state, m))), direct: direct.map((m) => replenishRow(m, 0)), heldMeds };
  };
  /** The sheet of this moment without printing it, for whoever walks with a phone. null = nothing below Min. */
  const refillSheetNow = (gap = false): RefillSheet | null => { const t = todayRows(gap); return t.low.length ? sheetOf(t.rows, t.direct, t.heldMeds.map((m) => m.id), { own: true, ...(gap ? { gap } : {}) }) : null; };
  const printTodayReplenishList = useCallback((gap = false) => {
    const { low, rows, direct, heldMeds } = todayRows(gap);
    if (!low.length) { toast(gap ? 'ทุกชั้นมีพอถึงวันทำการหน้า — ไม่ต้องเติมก่อนหยุด' : 'วันนี้ไม่มีรายการที่ต่ำกว่าจุดต้องเติม (Min) — ยังไม่ต้องเติมหน้างาน'); return; }
    // A drug whose substock is empty stays on the sheet with quantity 0 (real request: "ก็ให้ขึ้นในใบเติมหน้างาน … เพื่อที่จะแก้ไขปัญหาที่ยาขาด");
    // printReplenishSheet lists those apart from the ones to pick.
    const ok = printReplenishSheet(rows, {
      direct,
      held: heldMeds.map((m) => ({ name: m.name, reason: m.outOfStockReason || '—' })),
      printedBy: userName(),
      gap,
    });
    if (ok) rememberSheet(sheetOf(rows, direct, heldMeds.map((m) => m.id), gap ? { gap } : {}));
    toast(ok ? 'เปิดหน้าต่างพิมพ์แล้ว — หยิบเสร็จแล้วลงที่ “ลงตามใบ”' : 'เปิดหน้าต่างพิมพ์ไม่ได้ — เบราว์เซอร์บล็อกป็อปอัป ลองอนุญาตป็อปอัปสำหรับเว็บนี้แล้วลองใหม่');
  }, [state, toast, userName]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshWhRequested = useCallback(async (force = false) => {
    const at = state.whRequestedFetchedAt;
    if (!force && at != null && Date.now() - at < 10 * 60000) return;
    patch({ whRequestedFetchedAt: Date.now() }); // set first: concurrent mounts / a failing read must not hammer the 4 docs
    try {
      const snaps = await withTimeout(Promise.all(REQ_CATEGORIES.map((c) => getDoc(whRequestRoundRef(c.id)))));
      const out: AppState['whRequested'] = {};
      const leadSamples: number[] = [];
      let newestPrint: number | null = null;
      const rounds: AppState['whRounds'] = {};
      for (const [ci, sn] of snaps.entries()) {
        if (!sn.exists()) continue;
        const r = sn.data() as WhRequestRound;
        if (Array.isArray(r.leadHistory)) leadSamples.push(...r.leadHistory);
        if (r.voidedAt) continue;
        if (typeof r.printedAt === 'number') rounds[REQ_CATEGORIES[ci]!.id] = { printedAt: r.printedAt, printedBy: r.printedBy ?? '', period: periodOf(r), sheetId: r.sheetId, sentOn: r.sentOn, sentBy: r.sentBy, editedAt: r.editedAt, editedBy: r.editedBy, countsFrom: countsFrom(r), ...roundTally(r) };
        if (typeof r.printedAt === 'number' && (newestPrint == null || r.printedAt > newestPrint)) newestPrint = r.printedAt;
        const lead = roundLeadDays(r); if (lead !== null) leadSamples.push(lead);
        for (const [medId, line] of Object.entries(r.lines || {})) {
          if (!line || !(line.qty > 0) || typeof r.printedAt !== 'number') continue;
          if (!out[medId] || r.printedAt > out[medId].printedAt) out[medId] = { printedAt: r.printedAt, sentOn: r.sentOn, qty: line.qty, received: Math.max(0, line.receivedQty ?? 0) };
        }
      }
      patch({ whRequested: out, whRoundPrintedAt: newestPrint, whRounds: rounds, whLeadStats: whLeadStatsOf(leadSamples) });
    } catch { /* non-critical: without it the alert just shows 🚨 for a drug that may already be on order */ }
  }, [state.whRequestedFetchedAt, patch]);
  // What is owed changes on another device (a sheet printed or sent, a delivery received or cancelled): read again at once, not after the ten minutes above.
  const rereadRounds = useRef(refreshWhRequested);
  useEffect(() => { rereadRounds.current = refreshWhRequested; }, [refreshWhRequested]);
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady || state.dataSyncPaused) return;
    void rereadRounds.current(); // after a pause as well
    return watchWhRounds(() => void rereadRounds.current(true), (e) => listenerFailed('whRequestRounds', e));
  }, [state.authStatus, state.dbReady, state.dataSyncPaused, listenerFailed, syncTry]);

  // "ระบบเตือนเบิก Substock (2 Weeks Cycle)" — since central-warehouse pickup only happens
  // once every two weeks (not daily like the shelf fill), what's actually needed is a
  // standing requisition list of everything under its substock par right now, ready to bring
  // along whenever that cycle comes up — not a scheduled notification demanding a specific
  // day (nothing here can page anyone; this is a static site with no backend to run a timer).
  // Shared row-building logic for both printWarehouseRequestList (everything at once, the
  // original behavior, kept as a never-removed safety net) and printWarehouseRequestByCategory
  // (the new per-category split — see its own doc comment below for why that exists). Not a
  // useCallback itself — cheap to recreate every render, only ever invoked synchronously inside
  // the two callbacks below, never during render.
  const buildWarehouseRequestRows = (categoryFilter?: ReqCategory, coming: ReadonlyMap<string, number> = new Map()) => {
    // Bug fix: unlike printTodayReplenishList right above (which already guards with
    // usesSubstock(m)), this was missing the same check — a med marked noSubstock (liquids/
    // inhalers/sprays that go straight from the central warehouse to the shelf, see
    // commitReceive) never gets substock lots, so subQty() is permanently 0 for it, but its
    // parSub field is deliberately NOT cleared when noSubstock is toggled on (see MedsScreen's
    // form, kept in case someone unchecks it later) — any such med with a leftover nonzero
    // parSub from before it was marked noSubstock showed up on this print sheet forever,
    // telling staff to request substock replenishment for a stage that doesn't exist for it.
    //
    // Bug fix (follow-up): that guard ended up silently DROPPING noSubstock meds from this
    // list entirely — wrong the other way. A noSubstock med has no substock stage, but it's
    // refilled from the exact same central-warehouse request, on the exact same 2-week cycle
    // (see this screen's own "รอบ 2 สัปดาห์" label) — its shelf (floor) IS its substock for
    // requisitioning purposes, and suggestPar() already sizes its floor par (parFloor) off the
    // same longer cover-days basis a real substock par gets (see selectors.ts). So: a med with
    // a substock stage is judged against substock/parSub as before; one without is judged
    // against floor/parFloor instead — every active med lands in exactly one of those checks,
    // never both, so nothing doubles up and nothing that actually needs requesting is missing.
    // Real-world request: "อยากให้มียาทุกตัว ถึงแม้ว่าจะสูงเกินกว่า max แล้ว ให้ใส่จำนวนที่ควรเบิก
    // เป็น 0 แทน" — matches the original Google-Sheet/HOSxP-printed form this replaced, which
    // always listed the FULL formulary with 0 for anything already at/above its own max, rather
    // than silently dropping rows that don't currently need anything. Used to filter on
    // needsWarehouseRequest() here (below par only); now lists every active med in scope, and
    // leaves the actual "0 vs a real number" distinction to the qty math below (`need` is
    // already correctly 0 — never negative — whenever curBalance is already at/over par).
    // needsWarehouseRequest() itself is untouched and still drives every OTHER "needs
    // restocking" signal in the app (ReceiveScreen's needsReceive list, HomeScreen's badge
    // count) — this is a print-sheet-only change, not a redefinition of "needs requesting".
    const items = state.meds.filter((m) => m.active && !isOnStockHold(m)
      && (!categoryFilter || reqCategoryOf(m) === categoryFilter));
    // Real-world request: a med flagged isOnStockHold() (supplier delay/discontinuation,
    // warehouse closed for fiscal year-end) is excluded from `items` above — correctly, since
    // requesting it again does nothing — but whoever carries this sheet to the warehouse should
    // still see it listed as an open question, not have it silently vanish as if the shortage
    // were resolved.
    const heldMeds = state.meds.filter((m) => m.active && isOnStockHold(m)
      && (!categoryFilter || reqCategoryOf(m) === categoryFilter));
    const rows: PickListRow[] = items.map((m) => {
      const short = usesSubstock(m);
      // The shelf surplus (floor above its Max) counts as substock supply — see shelfSurplus() in selectors.ts.
      const surplus = short ? shelfSurplus(m) : subQty(state, m.id); // no substock, yet some left there: that goes up first
      // Printed as it lies in the room, so it can be checked by counting; the surplus and what is on its way only lower the quantity, and the note says so.
      const curBalance = short ? subQty(state, m.id) : m.floor;
      const par = short ? m.parSub : m.parFloor;
      const onWay = coming.get(m.id) ?? 0;
      const need = Math.max(0, par - curBalance - surplus - onWay);
      // Round the raw shortfall to a whole multiple of this med's requisition step — for a
      // box-only med (Med.packSize set) that's real box count, never a fractional box; for
      // everything else it's the same generic magnitude step packStep() already falls back to.
      // Bug fix (real-world report, same class as suggestTransferQty's own identical fix — see
      // its doc comment in selectors.ts): always rounding UP overfills badly when the shortfall
      // lands just over a box boundary (a deficit of 101 for a 100-unit box used to round up to
      // 2 boxes/200 units instead of 1). Nearest-box for a real box size, same ceil-always
      // fallback as before for the generic magnitude step (not a physical box, no overfill risk
      // there). qty stays an exact multiple of m.packSize either way (nearest is still a multiple
      // of step), so `boxes` below is still a clean division, never a guess.
      // Bug fix (same round as listing every med regardless of par, above): the `Math.max(step,
      // ...)` floor below exists so a real shortfall never rounds DOWN to 0 boxes — correct only
      // when `need` is already known to be positive, which every row used to be guaranteed to be
      // (the old needsWarehouseRequest() filter never let a `need === 0` row reach this code).
      // Now that this list includes meds already at/above par too, `need === 0` is a real,
      // common case here — and that same floor would have wrongly forced a 1-box request for a
      // med that needs nothing at all. Short-circuit to exactly 0 first.
      const qty = orderQty(m, need);
      // Real-world request: "จำนวนที่ต้องเบิกเป็นจำนวนกล่อง...และยอดคงเหลือ ณ ปัจจุบัน" — qty above
      // is always an EXACT multiple of m.packSize whenever one is set (step === m.packSize in
      // that case), so this is a plain division, never a Math.floor-and-drop-remainder guess;
      // 0 for a med with no real box size, which printPickListSheet falls back to a plain
      // qty/unit display for (see PickListRow.boxes' own doc comment) — same as this sheet
      // showed before this round, just without the old boxBreakdownLabel() "note" line, which
      // this replaces with a real structured column instead of a small subtext string.
      const boxes = m.packSize && m.packSize > 1 ? qty / m.packSize : 0;
      // Real-world request: รหัสยา (m.code, e.g. MED-0002) isn't actually used in practice — what
      // staff actually need on this sheet is where to put the stock once the warehouse releases
      // it, i.e. the substock shelf code. A med with its own substock stage uses that shelf
      // (Med.binSub); a noSubstock med has no substock stage at all — its floor shelf IS the
      // place this requisition lands (see this function's own comment above on why noSubstock
      // meds are judged against floor par here), so fall back to its floor bin for those.
      // Real-world request: "ใบเติมหน้างานประจำ และใบเบิกจากคลังให้แยกประเภทยากิน ยาฉีดด้วยครับ" —
      // see printTodayReplenishList's own comment above on the exact same addition there.
      //
      // Real-world request: before this app, ใบเบิกยา came from a Google Sheet that listed each
      // drug's own คลังยาใหญ่ code — the number warehouse staff actually look items up by, not
      // this app's internal m.code (see Med.whCode's own doc comment, types.ts). Optional —
      // printPickListSheet only shows the column at all once at least one row sets it.
      const bulk = bulkOf(m);
      if (bulk) return { bin: short ? (m.binSub || '—') : binDisplayAll(m), name: m.name + (short ? '' : ' (ไม่มี substock)'), qty: 0, unit: bulk.unit, par: SHEET_MAX[m.id]?.max, hand: true, route: effectiveRouteOf(m), whCode: requisitionCodeOf(m), note: BULK_NOTE };
      return { bin: short ? (m.binSub || '—') : binDisplayAll(m), name: m.name + (short ? '' : ' (ไม่มี substock)'), qty, unit: m.unit, par, curBalance, boxes, route: effectiveRouteOf(m), whCode: requisitionCodeOf(m), ...(surplus > 0 || onWay > 0 ? { note: 'หัก' + [surplus > 0 ? (short ? 'บนชั้น ' : 'ที่ค้างใน substock ') + nf(surplus) : '', onWay > 0 ? 'ใบก่อนกำลังส่งมา ' + nf(onWay) : ''].filter(Boolean).join(' · ') } : {}) };
    });
    const heldRows = heldMeds.map((m) => ({
      name: m.name,
      reason: m.outOfStockReason || '—',
      since: thDate(m.outOfStockSince as number),
      expectedReturn: m.outOfStockExpectedReturn ? thDate(m.outOfStockExpectedReturn) : undefined,
    }));
    return { items, heldMeds, rows, heldRows };
  };

  const printWarehouseRequestList = useCallback(() => {
    const { items, heldMeds, rows, heldRows } = buildWarehouseRequestRows();
    // Bug fix (same round as listing every med regardless of par, buildWarehouseRequestRows'
    // own comment above): `items` now includes every active med, not just the ones below par —
    // this guard only ever fires on a genuinely empty formulary now, never "nothing needs
    // restocking today" (that's just every row printing qty 0, a normal, expected result).
    if (!items.length && !heldMeds.length) { toast('ไม่มีรายการยาที่ active อยู่ในระบบ'); return; }
    const ok = printPickListSheet(rows, 'สรุปยอดที่ควรเบิกทุกหมวด', 'จำนวนที่ควรเบิกคิดจากยอดคงเหลือเทียบกับ Max · 0 หมายถึงยังไม่ต้องเบิกเพิ่ม', { bin: 'ชั้น substock', qty: 'จำนวนที่ควรเบิก', par: 'Max' }, { printedBy: userName() }, [], heldRows, { banner: 'ใช้ดูในห้องยาเท่านั้น ไม่ใช่ใบขอเบิก — ไม่ต้องส่งคลัง' });
    toast(ok ? 'เปิดหน้าต่างพิมพ์แล้ว' : 'เปิดหน้าต่างพิมพ์ไม่ได้ — เบราว์เซอร์บล็อกป็อปอัป ลองอนุญาตป็อปอัปสำหรับเว็บนี้แล้วลองใหม่');
  }, [state, toast, userName]);

  // Real-world request: "เดิมการปริ้นใบเบิก จะปริ้นจาก gg sheet...อยากให้แอพสามารถปริ้นออกมาโดยข้อมูล
  // จากการปริ้นแบบเดิมยังครบ" — the hospital's own paper process always submitted 4 SEPARATE
  // requisition sheets (ใบเบิกยาเม็ด/ยาน้ำ/ยาฉีด/ยาใช้ภายนอก — see Med.reqCategory's own doc
  // comment, types.ts, for why this is a different split than route). Additive: the existing
  // printWarehouseRequestList above (everything at once, route-grouped) is completely unchanged
  // and still exists as a combined/fallback view — this is a NEW function alongside it, used by
  // 4 new buttons (ReceiveScreen), one per category.
  //
  // "ยาที่ค้าง" (still outstanding from last time this category was printed): the original
  // Google-Sheet column. Estimated from whRequestRounds/{category} (see whRequestRoundsRepo.ts)
  // — the ONE previous round's {qty requested, curBalance at that print time} per med — rather
  // than scanning txs history, since state.txs is capped to the 300 most-recent rows app-wide
  // (not reliably deep enough to span a ~2-week requisition cycle). "received since" is
  // estimated as (today's curBalance − that round's curBalanceAtPrint); carryOver is whatever of
  // that round's qty isn't accounted for by that rise. This is an approximation (other activity
  // between the two prints — dispensing, a separate count adjustment — can throw it off either
  // way) but matches what the original paper column itself was: an informal "still waiting" flag
  // for a human to double-check, never a precise ledger. Never added back into this round's own
  // qty/boxes (today's shortfall already reflects reality — see PickListRow.carryOver's own doc
  // comment, print.ts), so it can never double-count a request.
  //
  /** The requisition as it stands now. The sheet that is looked at before it is issued and the one that is issued come from here, so they cannot differ in how they are worked out. */
  const requisitionBody = (category: ReqCategory, owedOf: (id: string) => number, comingIds: readonly string[], replaces: boolean, now: number) => {
    const coming = new Map(comingIds.map((id) => [id, owedOf(id)] as const).filter(([, q]) => q > 0));
    const { items, rows, heldRows } = buildWarehouseRequestRows(category, coming);
    rows.forEach((row, i) => {
      const bulk = bulkOf(items[i]!);
      row.id = items[i]!.id;
      Object.assign(row, reqNameParts(items[i]!.name, items[i]!.unit), { unit: bulk?.unit ?? reqUnit(items[i]!.unit) }, bulk?.strength !== undefined ? { strength: bulk.strength } : {}); // name, strength and unit in columns of their own
      delete row.route; // the four sheets keep the old sheet's own sequence, never regrouped by route
      const no = sheetOrderOf(items[i]!), code = items[i]!.whCode;
      if (no != null) row.order = no;
      else if (code && code in WAREHOUSE_SHEET_ORDER) row.order = 1000 + WAREHOUSE_SHEET_ORDER[code]!;
      const owed = bulk ? 0 : owedOf(items[i]!.id); if (owed > 0) row.carryOver = owed;
    });
    // Lines of the old sheet that no drug in the app matches: hand-fill rows, so nothing it asked for is silently dropped.
    const asked = rows.slice();
    for (const so of sheetHandRows(state.meds, category)) rows.push({ bin: '—', ...reqNameParts(so.name, so.unit), qty: 0, hand: true, unit: reqUnit(so.unit), par: so.max, whCode: so.whCode || undefined, order: so.sheetNo, note: (so.off ? 'ปิดใช้งานในแอป' : 'ไม่มียานี้ในแอป') + ' — ตรวจนับและกรอกเอง' });
    const counted = items.filter((m) => reqCountFresh(m, now)).length;
    const sheet: WhSheetBody = {
      rows, held: heldRows, signers: signersFor(state.reqSigners), heading: 'ใบขอเบิกจากคลังใหญ่ — ยา' + reqCategoryLabel(category).replace(/^\S+\s/, ''),
      dated: true, sub: 'นับยืนยันยอดแล้ว ' + nf(counted) + '/' + nf(items.length) + ' รายการ · 0 หมายถึงยังไม่ต้องเบิกเพิ่ม',
      ...(replaces ? { banner: 'ใบนี้แทนใบขอเบิกรอบก่อนทั้งหมด — ยาที่ค้างรวมอยู่ในจำนวนที่ขอแล้ว ไม่ต้องส่งแยก' + (coming.size ? ' ยกเว้นรายการที่หมายเหตุว่า “ใบก่อนกำลังส่งมา”' : '') } : {}),
    };
    return { sheet, items, asked, coming };
  };
  const previewRequisition = (category: ReqCategory, coming: readonly string[] = []): WhSheetBody => {
    const owed = (id: string) => whOutstanding(state.whRequested[id]);
    return requisitionBody(category, owed, coming, state.meds.some((m) => reqCategoryOf(m) === category && owed(m.id) > 0), Date.now()).sheet;
  };

  // Issued once per round and category, not once per print. The staff print a sheet to check against the shelves first (printRequisitionCheck: nothing is
  // recorded) and only the corrected one goes to the warehouse; when both prints counted as requisitions, the second showed the first one's whole request
  // as "still owed", and a reprint after the goods had begun to arrive wiped what was received. The round is replaced in one transaction together with the
  // archived sheet, before the print window opens, so there is never a paper sheet the app does not know about.
  const printWarehouseRequestByCategory = useCallback(guardOnce('issueReq', async (category: ReqCategory, opts: { seen?: number | null; coming?: readonly string[]; period?: RoundKey } = {}): Promise<boolean> => {
    if (!state.meds.some((m) => m.active && reqCategoryOf(m) === category)) { toast('หมวด' + reqCategoryLabel(category).replace(/^\S+\s/, '') + ' ยังไม่มีรายการยาที่ active อยู่'); return false; }
    const now = Date.now();
    const sheetId = whRequestSheetId(category, now);
    const by = userName();
    const period = opts.period ?? roundKeyOn(isoDate(now));
    let body: WhSheetBody, made: WhSheetBody | null = null;
    try {
      body = await sendOnce(() => runTx(async (trx) => {
        const snap = await trx.get(whRequestRoundRef(category));
        const last = snap.exists() ? (snap.data() as WhRequestRound) : null;
        const prev = last?.voidedAt ? null : last; // a sheet that was called off owes nothing and is not replaced
        if (made && prev?.sheetId === sheetId) return made; // issued by an earlier try whose answer was lost
        if (opts.seen !== undefined && (prev?.printedAt ?? null) !== opts.seen) throw new Error(prev?.printedBy === by && now - prev.printedAt < 15 * 60000 ? 'round-mine' : 'round-changed');
        if (prev && periodOf(prev) > period) throw new Error('round-older');
        const owedOf = (id: string) => { const l = prev?.lines?.[id]; return l ? Math.max(0, l.qty - (l.receivedQty ?? 0)) : 0; };
        const { sheet: fresh, items, asked: want, coming } = requisitionBody(category, owedOf, opts.coming ?? [], Object.keys(prev?.lines ?? {}).some((id) => owedOf(id) > 0), now);
        const lines: Record<string, WhRequestRoundLine> = {};
        items.forEach((m, i) => { const row = want[i]!; if (row.hand) return; const c = coming.get(m.id) ?? 0; lines[m.id] = { qty: row.qty + c, curBalanceAtPrint: row.curBalance ?? 0, ...(c > 0 ? { carried: c } : {}) }; });
        const sheet: WhSheetBody = made = fresh;
        const leadHistory = Array.isArray(last?.leadHistory) ? [...last.leadHistory] : [];
        const lead = prev ? roundLeadDays(prev) : null; if (lead !== null && lead <= 60) leadHistory.push(lead);
        if (prev && typeof prev.printedAt === 'number') {
          const end = { closedAt: now, closedBy: by, ...roundTally(prev) };
          if (prev.sheetId) trx.update(whRequestSheetRef(prev.sheetId), end);
          else trx.set(whRequestSheetRef(whRequestSheetId(category, prev.printedAt)), { category, printedAt: prev.printedAt, printedBy: prev.printedBy ?? '', sheet: '', period: periodOf(prev), ...(prev.sentOn ? { sentOn: prev.sentOn, ...(prev.sentBy ? { sentBy: prev.sentBy } : {}) } : {}), ...end });
        }
        trx.set(whRequestSheetRef(sheetId), { category, printedAt: now, printedBy: by, period, sheet: JSON.stringify(sheet), ...(prev ? { before: JSON.stringify(prev) } : {}) });
        trx.set(whRequestRoundRef(category), { printedAt: now, printedBy: by, period, lines, sheetId, ...(leadHistory.length ? { leadHistory: leadHistory.slice(-12) } : {}) });
        return sheet;
      }), netWaiting);
    } catch (e) {
      if ((e as Error)?.message === 'round-mine') { toast('หมวดนี้คุณออกใบไปแล้วเมื่อครู่ — กด “ดูใบ / พิมพ์ซ้ำ” ได้เลย ไม่ต้องออกใบใหม่'); void refreshWhRequested(true); return false; }
      if ((e as Error)?.message === 'round-changed') { toast('มีคนออกใบหมวดนี้ไปก่อนแล้วเมื่อครู่ — เปิดดูใหม่ก่อนออกใบ'); void refreshWhRequested(true); return false; }
      if ((e as Error)?.message === 'round-older') { toast('หมวดนี้ออกใบของรอบหลังจากนี้ไปแล้ว — ออกใบย้อนเป็น ' + roundLabel(period) + ' ไม่ได้'); void refreshWhRequested(true); return false; }
      toastErr(e, 'ออกใบขอเบิกไม่สำเร็จ ลองใหม่อีกครั้ง'); return false;
    }
    const asked = body.rows.filter((x) => x.qty > 0).length;
    patch((st) => ({ whRoundPrintedAt: now, whRounds: { ...st.whRounds, [category]: { printedAt: now, printedBy: by, period, sheetId, asked, full: 0, part: 0, countsFrom: now } } }));
    void logAudit({ type: 'med_edited', note: 'ออก' + body.heading + ' ' + roundLabel(period) + ' · ขอ ' + nf(asked) + ' รายการ' });
    void refreshWhRequested(true);
    toast(printRequisitionBody(datedBody(body, period, now), by) ? 'ออกใบแล้ว — เปิดหน้าต่างพิมพ์ให้' : 'ออกใบและบันทึกแล้ว แต่เบราว์เซอร์ไม่ให้เปิดหน้าพิมพ์ — กด “ดูใบ / พิมพ์ซ้ำ” ของหมวดนี้');
    return true;
  }), [state, toast, toastErr, userName, runTx, patch, logAudit, guardOnce, refreshWhRequested, netWaiting]);

  /** The same sheet again, word for word. Nothing is recorded. */
  const reprintRequisition = useCallback((s: WhRequestSheet) => { // already read by whoever shows it: a browser opens the print window only right after the press, not after a wait for the network
    try {
      const body = JSON.parse(s.sheet) as WhSheetBody;
      if (!printRequisitionBody({ ...body, signers: body.signers ?? signersFor(state.reqSigners), ...(body.dated ? { series: roundLong(periodOf(s)) } : {}), sub: 'สำเนา ออกใบเมื่อ ' + thDate(s.printedAt) + ' ' + thTime(s.printedAt) + ' โดย ' + s.printedBy + ' · ' + body.sub }, userName())) toast('เบราว์เซอร์ไม่ให้เปิดหน้าพิมพ์ — อนุญาตป็อปอัปของเว็บนี้แล้วลองใหม่');
    } catch (e) { toastErr(e, 'เปิดใบเดิมไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }, [toast, toastErr, userName, state.reqSigners]);

  /** Every sheet named gets the same change, in one go: the four are usually handed over together. Correcting an older sheet only touches its archived copy. */
  const editRequisitions = useCallback(guardOnce('editReq', async (sheets: readonly ReqSheetRef[], change: { period?: RoundKey; sentOn?: string | null }): Promise<boolean> => {
    const by = userName(), now = Date.now();
    let notes: string[] = [];
    try {
      await sendOnce(() => runTx(async (trx) => {
        const at = await Promise.all(sheets.map(async (t) => {
          const [cur, arc] = await Promise.all([trx.get(whRequestRoundRef(t.category)), t.sheetId ? trx.get(whRequestSheetRef(t.sheetId)) : null]);
          const r = cur.exists() ? (cur.data() as WhRequestRound) : null;
          const isCur = !!r && !r.voidedAt && r.printedAt === t.printedAt;
          const was = isCur ? r : arc?.exists() ? (arc.data() as WhRequestSheet) : null;
          if (!was || was.voidedAt) throw new Error('round-gone');
          return { t, was, isCur, arc: !!arc?.exists() };
        }));
        notes = [];
        for (const { t, was, isCur, arc } of at) {
          const from = periodOf(was), fixed = (change.period !== undefined && change.period !== from) || (change.sentOn !== undefined && was.sentOn !== undefined && was.sentOn !== change.sentOn);
          const upd = {
            ...(change.period !== undefined ? { period: change.period } : {}),
            ...(change.sentOn === undefined ? {} : change.sentOn === null ? { sentOn: deleteField(), sentBy: deleteField() } : { sentOn: change.sentOn, sentBy: by }),
            ...(fixed ? { editedAt: now, editedBy: by } : {}),
          };
          if (isCur) trx.update(whRequestRoundRef(t.category), upd);
          if (arc) trx.update(whRequestSheetRef(t.sheetId!), upd);
          const name = reqCategoryLabel(t.category).replace(/^\S+\s/, '') + ' ' + roundLabel(from);
          const said = [change.period !== undefined && change.period !== from ? 'รอบเป็น ' + roundLabel(change.period) : '', change.sentOn !== undefined && (change.sentOn ?? undefined) !== was.sentOn ? 'วันส่งคลัง ' + (was.sentOn !== undefined ? sentLabel(was.sentOn) + ' → ' : '') + sentLabel(change.sentOn ?? undefined) : ''].filter(Boolean);
          if (said.length) notes.push(name + ': ' + said.join(' · '));
        }
      }), netWaiting);
    } catch (e) {
      if ((e as Error)?.message === 'round-gone') { toast('ใบนี้เปลี่ยนไปแล้วจากอีกเครื่อง — เปิดดูใหม่ก่อนแก้'); void refreshWhRequested(true); return false; }
      toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'); return false;
    }
    if (notes.length) void logAudit({ type: 'med_edited', note: 'ใบขอเบิก ' + notes.join(' / ') });
    void refreshWhRequested(true);
    toast(change.sentOn && change.period === undefined && change.sentOn !== SENT_UNKNOWN ? 'บันทึกวันส่งคลัง ' + sentLabel(change.sentOn) + ' แล้ว · ' + nf(sheets.length) + ' ใบ' : 'บันทึกแล้ว');
    return true;
  }), [guardOnce, runTx, userName, toast, toastErr, netWaiting, logAudit, refreshWhRequested]);

  /** The sheet stops owing anything. What it had replaced comes back with the receipts booked since: a sheet that never left the ward cannot have replaced it. */
  const voidRequisition = useCallback(guardOnce('voidReq', async (t: ReqSheetRef): Promise<boolean> => {
    const by = userName(), now = Date.now(), ref = whRequestRoundRef(t.category), arcRef = t.sheetId ? whRequestSheetRef(t.sheetId) : null;
    let back: WhRequestRound | null = null, was: WhRequestRound | null = null;
    try {
      await sendOnce(() => runTx(async (trx) => {
        const [snap, arc] = await Promise.all([trx.get(ref), arcRef ? trx.get(arcRef) : null]);
        const cur = snap.exists() ? (snap.data() as WhRequestRound) : null, kept = arc?.exists() ? (arc.data() as WhRequestSheet) : null;
        if (was && (cur?.voidedAt === now || kept?.voidedAt === now)) return; // saved by an earlier try whose answer was lost
        if (!cur || cur.voidedAt || cur.printedAt !== t.printedAt) throw new Error('round-gone');
        was = cur; back = kept?.before ? (JSON.parse(kept.before) as WhRequestRound) : null;
        if (back) {
          const oldRef = whRequestSheetRef(back.sheetId ?? whRequestSheetId(t.category, back.printedAt)), old = await trx.get(oldRef);
          const lines = { ...back.lines };
          for (const [id, l] of Object.entries(cur.lines ?? {})) if ((l.receivedQty ?? 0) > 0 && lines[id]) lines[id] = { ...lines[id], receivedQty: (lines[id].receivedQty ?? 0) + l.receivedQty! };
          const first = back.firstReceivedAt ?? cur.firstReceivedAt;
          const kold = old.exists() ? (old.data() as WhRequestSheet) : null; // its round or day may have been corrected while it was closed
          back = { ...back, lines, ...(first ? { firstReceivedAt: first } : {}), ...(kold?.period ? { period: kold.period } : {}), ...(kold?.sentOn ? { sentOn: kold.sentOn, ...(kold.sentBy ? { sentBy: kold.sentBy } : {}) } : {}) };
          trx.set(ref, back);
          if (kold) trx.update(oldRef, { closedAt: deleteField(), closedBy: deleteField(), asked: deleteField(), full: deleteField(), part: deleteField() });
        } else {
          trx.set(ref, { printedAt: cur.printedAt, printedBy: cur.printedBy ?? '', period: periodOf(cur), lines: {}, voidedAt: now, voidedBy: by, ...(cur.leadHistory ? { leadHistory: cur.leadHistory } : {}) });
        }
        if (kept) trx.update(arcRef!, { voidedAt: now, voidedBy: by });
      }), netWaiting);
    } catch (e) {
      if ((e as Error)?.message === 'round-gone') { toast('ใบนี้เปลี่ยนไปแล้วจากอีกเครื่อง — เปิดดูใหม่ก่อน'); void refreshWhRequested(true); return false; }
      toastErr(e, 'ยกเลิกใบไม่สำเร็จ ลองใหม่อีกครั้ง'); return false;
    }
    const b = back as WhRequestRound | null, w = was as WhRequestRound | null;
    void logAudit({ type: 'med_edited', note: 'ยกเลิกใบขอเบิก ' + reqCategoryLabel(t.category).replace(/^\S+\s/, '') + (w ? ' ' + roundLabel(periodOf(w)) + ' ที่พิมพ์ ' + thDate(w.printedAt) : '') + (b ? ' · กลับไปใช้ใบ ' + roundLabel(periodOf(b)) : '') });
    void refreshWhRequested(true);
    toast(b ? 'ยกเลิกใบแล้ว — กลับไปใช้ใบ ' + roundLabel(periodOf(b)) : 'ยกเลิกใบแล้ว — ยาในใบนี้ไม่ค้างส่ง');
    return true;
  }), [guardOnce, runTx, userName, toast, toastErr, netWaiting, logAudit, refreshWhRequested]);

  const saveReqSigners = useCallback(async (names: ReqSigners): Promise<boolean> => {
    if (!canEditMeds) return false;
    const next = cleanSigners(names);
    try {
      await withTimeout(updateDoc(settingsRef(), { reqSigners: next }));
      void logAudit({ type: 'par_updated', note: 'แก้ชื่อผู้ลงนามในใบขอเบิก: ' + REQ_SIGNERS.map(({ id, role }) => role + ' ' + (next[id] ?? '(ว่าง)')).join(' · ') });
      toast('บันทึกชื่อผู้ลงนามแล้ว — ใช้กับใบที่ออกต่อจากนี้'); return true;
    } catch (e) { toastErr(e, 'บันทึกชื่อผู้ลงนามไม่สำเร็จ'); return false; }
  }, [canEditMeds, logAudit, toast, toastErr]);

  /** The sheet to check the room against before anything is asked for. Records nothing. */
  const printRequisitionCheck = useCallback((category: ReqCategory) => {
    const rows = requisitionMeds(state.meds, category).filter((m) => !bulkOf(m)).map((m) => { const s = usesSubstock(m); return { bin: s ? (m.binSub || '') : binDisplayAll(m), name: m.name, unit: m.unit, packSize: m.packSize, code: requisitionCodeOf(m) ?? '', qty: s ? subQty(state, m.id) : m.floor, shelf: !s, counted: reqCountFresh(m, Date.now()) }; });
    if (!rows.length) { toast('หมวดนี้ยังไม่มีรายการยา'); return; }
    const hand = sheetHandRows(state.meds, category).map((so) => ({ bin: '', name: so.name.trim(), unit: so.unit, packSize: undefined, code: so.whCode, qty: null, shelf: false, counted: false }));
    const large = requisitionMeds(state.meds, category).flatMap((m) => { const b = bulkOf(m); return b ? [{ bin: '', name: b.strength !== undefined ? (reqNameParts(m.name, m.unit).name + ' ' + b.strength).trim() : m.name, unit: b.unit, packSize: undefined, code: requisitionCodeOf(m) ?? '', qty: null, shelf: false, counted: false }] : []; });
    if (!printRequisitionCheckSheet([...rows, ...hand, ...large], { title: reqCategoryLabel(category).replace(/^\S+\s/, ''), printedBy: userName() })) toast('เบราว์เซอร์ไม่ให้เปิดหน้าพิมพ์ — อนุญาตป็อปอัปของเว็บนี้แล้วลองใหม่');
  }, [state, toast, userName]);

  /** Books a refill of the shelf from substock: the basket, or — `late` — drugs that were carried to the shelf earlier and never entered, booked from the HOSxP
   *  screen right before the deduction (one booking either way; `late.row`: the id of a drug's row, which follows from the days of the file, so that a repeated press
   *  and a colleague attaching the same file at the same moment both find it instead of booking it again). `one`: only that drug of the basket, from its own card;
   *  the page stays where it is (`onSend` = the questions are answered, it is on its way). True = on the shelf. */
  const refill = useCallback(async (late?: { row: (medId: string) => string; cart: Record<string, number> }, one?: MedId, onSend?: () => void, ask = false, sheet?: { cart: Record<string, number>; full: ReadonlySet<string>; /** see sheetKey() */ key: (medId: string) => string; /** told of those found on the shelf already */ booked: (ids: string[]) => void }): Promise<boolean> => {
    const cart: Record<string, number> = one ? { [one]: state.cart[one] ?? 0 } : { ...(late ? late.cart : sheet ? sheet.cart : state.cart) }, from = screenNow.current;
    const ids = Object.keys(cart) as MedId[];
    const full = new Set<string>(sheet?.full); // drugs whose place is full now: what stands there is what it holds
    if (!ids.length || (one && !(cart[one]! > 0))) return false;
    // Entry guard: a refill that would push a shelf past its Max is usually a typed-quantity slip (or the wrong drug's row).
    const startedAt = Date.now();
    const overMax = late || sheet ? [] : ids.map((id) => { const m = state.meds.find((x) => x.id === id); return m && (cart[id] ?? 0) > wantTransferQty(m) ? { name: m.name, f: assessTransfer({ name: m.name, unit: m.unit, qty: cart[id] ?? 0, floor: m.floor, parFloor: shelfMaxOf(m) }) } : null; }) // never warns about the amount the app itself filled in (a full box may pass Max): asked every morning, nobody would read it any more
      .filter((x): x is { name: string; f: Finding[] } => !!x && x.f.length > 0);
    if (!ask && overMax.length && !(await confirmAsync(summarizeFlagged('เติมหน้างาน', ids.length, overMax)))) return false;
    // Counted the shelf a moment ago and found about this many more? Then the refill was probably on the shelf already (see countLikelyIncludes).
    const undoneCounts = cancelledMoveIds(state.txs, isReversalReason);
    const alreadyIn = sheet ? [] : ids.flatMap((id) => {
      const m = state.meds.find((x) => x.id === id);
      const c = m ? countLikelyIncludes(state.txs, undoneCounts, id, cart[id] ?? 0) : null;
      return m && c ? ['• ' + m.name + ': นับหน้างานเมื่อ ' + hhmmBkk(c.ts) + ' น. ได้เพิ่ม ' + nf(c.qty) + ' ' + m.unit + ' · กำลังเติม ' + nf(cart[id] ?? 0) + ' → ชั้นจะเป็น ' + nf(m.floor + (cart[id] ?? 0))] : [];
    });
    if (ask && one) {
      const m = state.meds.find((x) => x.id === one), q = cart[one]!;
      if (m && !(await askSave({
        title: 'เติมชั้นหน้างาน ถูกต้องไหม?', drug: { id: m.id, name: m.name, code: m.code }, ...entered(q, m),
        moves: [{ place: 'substock', from: subQty(state, m.id), to: subQty(state, m.id) - q, by: -q, unit: m.unit }, { place: 'ชั้นหน้างาน', from: m.floor, to: m.floor + q, by: q, unit: m.unit }],
        warn: [...overMax.flatMap((x) => x.f.map((y) => y.message)), ...(alreadyIn.length ? ['ยานี้อยู่บนชั้นแล้วตอนนับหรือเปล่า? ' + alreadyIn[0]!.slice(alreadyIn[0]!.indexOf(': ') + 2) + ' — ถ้าอยู่แล้ว กลับไปยกเลิกการนับที่ท้ายหน้านับสต็อกก่อน'] : [])],
        stop: overMax.some((x) => x.f.some((y) => y.severity === 'stop')), yes: 'ยืนยันเติม ' + entered(q, m).amount,
        ...(q < suggestTransferQty(state, m) ? { also: { label: 'ยืนยัน และชั้นเต็มแล้ว — จำว่าจุ ' + entered(m.floor + q, m).amount, pick: () => full.add(one) } } : {}),
      }))) return false;
    }
    if (!ask && alreadyIn.length && !(await confirmAsync('⚠ ยาที่จะเติมอยู่บนชั้นแล้วตอนนับหรือเปล่า?\n' + alreadyIn.join('\n') + '\nถ้าอยู่แล้ว กด “ยกเลิก” แล้วไปยกเลิกการนับที่ท้ายหน้านับสต็อก จากนั้นค่อยเติม — ยอดชั้นและ substock จะถูกทั้งคู่\nถ้าเพิ่งหยิบมาเติมหลังนับ กด “ยืนยัน”'))) return false;
    const meds = state.meds;
    let resultRows: AppState['doneRows'] = [];
    onSend?.();
    // One id per drug, fixed before anything is sent and kept until it is booked, however the drug is sent the next time: from its card or with the whole basket.
    const key = newKey(), open = new Map<string, OpenBooking>(), whole = bookings().get('transfer');
    if (whole) { Object.keys(JSON.parse(whole.sig) as object).forEach((id) => keepBooking('refill:' + id, whole)); keepBooking('transfer', null); } // sent by a version that kept the basket as one
    if (!late) for (const id of ids) { const b = bookings().get('refill:' + id); if (b) open.set(id, b); }
    const rowId = (id: string) => txRef(late ? late.row(id) : (open.get(id)?.key ?? sheet?.key(id) ?? key) + 'c' + id.replace(/[^A-Za-z0-9]/g, ''));
    const settle = (done: readonly string[]) => done.forEach((id, i) => keepBooking('refill:' + id, null, i < done.length - 1));
    const inDoubt = new Set<string>(sheet ? ids : open.keys()); // a line of a sheet may have been saved on another device a second ago
    /** Those on the shelf already, out of `which`. One booked with another number than is asked for now is not this refill: it is told apart. */
    const landed = async (which: readonly string[], read: (ref: DocumentReference) => Promise<{ exists: () => boolean; data: () => unknown }>) =>
      (await Promise.all(which.map(async (id) => { const r = await read(rowId(id)); return r.exists() ? { id, same: (r.data() as { qty?: number }).qty === cart[id] } : null; }))).filter((x): x is { id: string; same: boolean } => !!x);
    const probe = [...ids.filter((id) => !open.has(id)).slice(0, 1), ...open.keys()]; // one transaction: a drug never sent before stands for the rest
    let tries = open.size > 0;
    try {
      await sendOnce(async () => {
        if (tries) {
          const seen = await landed(ids, (ref) => withTimeout(getDoc(ref)));
          if (seen.length === ids.length && seen.every((x) => x.same)) { resultRows = ids.map((id) => { const m = meds.find((x) => x.id === id); return { name: m?.name ?? id, sub: 'บันทึกแล้วตั้งแต่ครั้งก่อน', qty: nf(cart[id]!) + ' ' + (m?.unit ?? ''), medId: id }; }); return; }
          if (seen.length) throw new Error('part-booked:' + seen.map((x) => x.id).join(','));
        }
        if (!tries && !late) ids.forEach((id, i) => keepBooking('refill:' + id, { sig: String(cart[id]), key: sheet?.key(id) ?? key, at: Date.now() }, i < ids.length - 1));
        tries = true;
        await runTx(async (trx) => {
        if (late || inDoubt.size) { // looked up inside the commit: another device (or this drug's own first try) may be booking the same refill right now
          const there = await landed(late ? ids : [...inDoubt], (ref) => trx.get(ref));
          if (late && there.length === ids.length) return;
          if (there.length) throw new Error('part-booked:' + there.map((x) => x.id).join(','));
        }
        const rows: AppState['doneRows'] = [];
        const medReads: Record<string, number> = {}, caps: Record<string, number> = {};
        const lotReads: Record<string, { qty: number; lotNo: string | undefined; exp: number | undefined }> = {};
        const lotIdsByMed: Record<string, string[]> = {};
        // Floor-lot tracking (see FloorLot in types.ts): each substock lot actually drawn from
        // below needs a matching floorLots doc read so the write phase can merge the transferred
        // qty into it instead of blindly overwriting — keyed by medId+lotNo so multiple transfers
        // of the same physical batch accumulate correctly.
        const floorLotReads: Record<string, number> = {};
        // Bug fix (flow latency): this used to walk `ids` with a plain `for` loop — every med's
        // med-doc read, live lot query, and per-lot reads all awaited one after another, with
        // zero data dependency between different meds in the cart. A 4-5 item cart (an entirely
        // normal multi-drug transfer) meant 4-5 fully serialized round trips on top of each
        // other before any write even started — 1-2+ real seconds of pure waiting on hospital
        // wifi, repeated on every transaction retry. Firing all meds' work concurrently (and each
        // med's own lot reads concurrently too, since they don't depend on each other either)
        // collapses this phase to roughly one round-trip's worth of latency regardless of cart
        // size.
        // The shelf batches a refill lands on have ids made of the lot number and expiry the live query has just shown, so they are read together with the lots
        // (3 trips to the server instead of 5: the drug, its lots, each lot, each shelf batch, the save used to wait for one another). Should a lot turn out to
        // carry another number by now, that one is read too.
        const floorLotReading = new Map<string, Promise<void>>();
        const readFloorLot = (flId: string): Promise<void> => {
          let p = floorLotReading.get(flId);
          if (!p) floorLotReading.set(flId, (p = trx.get(floorLotRef(flId)).then((snap) => { floorLotReads[flId] = (snap.data() as { qty?: number } | undefined)?.qty ?? 0; })));
          return p;
        };
        await Promise.all(ids.map(async (medId) => {
          // Bug fix (false "substock ไม่พอ" rejection + FEFO-skip risk): lotsCache (state.lots,
          // the onSnapshot cache) could miss a lot created between building the cart and
          // confirming here — e.g. a receive landing on this exact med mid-transfer. A live
          // query right before reading each lot shrinks that window to a single round trip;
          // the Firestore client SDK can't query inside the transaction itself (trx.get() only
          // takes a doc ref), so this runs just outside it, freshly on every retry.
          //
          // Bug fix (real report: "เติมหน้างานตอนเช้า...ใช้ได้แป๊ปเดียวก็ถึง limit"): this used to
          // be fetchLotsByMedId (no qty filter) — every spent lot this med has EVER had, re-read
          // in full on every item in every cart, every retry. See fetchActiveLotsByMedId's own
          // doc comment (lotsRepo.ts).
          const [medSnap, liveLotDocs] = await Promise.all([trx.get(medRef(medId)), fetchActiveLotsByMedId(medId)]);
          medReads[medId] = (medSnap.data() as { floor?: number } | undefined)?.floor ?? 0;
          caps[medId] = (medSnap.data() as { shelfCap?: number } | undefined)?.shelfCap ?? 0;
          // Bug fix (FEFO correctness): a lot doc missing/lacking `exp` (legacy import, manual
          // Firestore edit) used to default to `exp: 0` — 1970 — which sorts FIRST, ahead of
          // every lot with a real near-term expiry. That's exactly backwards for FEFO: an
          // unknown-expiry lot should never outrank one that's genuinely expiring soon.
          // Infinity sorts it LAST instead — treated as "no known urgency", not "most urgent".
          //
          // Bug fix (patient safety): an already-expired lot (exp <= now) used to sort FIRST
          // under plain soonest-expiry ordering — the most "due" lot by date is exactly the
          // one that's due to be scrapped, not transferred to the floor for dispensing to a
          // patient. Excluding it here from the actual write path means a real transfer can
          // never draw real floor stock from an expired lot — if every remaining lot for a med
          // is expired, this now correctly reports a shortage (forcing a scrapLot first)
          // instead of silently drawing from one of them. fefoLot (selectors.ts), the separate
          // UI-hint selector TransferScreen's own expiry warning reads from, deliberately keeps
          // including an expired lot — that warning is what makes this exclusion visible
          // *before* someone hits the shortage, not something this fix should hide.
          const now = Date.now();
          const orderedLots = liveLotDocs
            .map((d) => { const x = d.data() as { qty?: number; exp?: number; lotNo?: string }; return { id: d.id, qty: x.qty ?? 0, exp: x.exp ?? Infinity, floorLot: floorLotDocId(medId, x.lotNo, x.exp) }; })
            .filter((l) => l.qty > 0 && !(l.exp && l.exp <= now)).sort((a, b) => a.exp - b.exp);
          // Bug fix (Firestore read-budget waste, same mechanism as commitReconcile's
          // FEFO_LOT_CAP fix above): this used to trx.get() EVERY active substock lot this med
          // has, no matter how many are actually needed to cover this cart line's qty — a med
          // whose substock is spread across several partial-delivery lots (completely normal
          // for a fast-moving item) cost far more of this transaction's shared 20 get()/
          // exists()-call budget (every trx.get()/trx.update() here runs this project's rules,
          // each of which calls myProfile() — see commitReconcile's own comment for the exact
          // mechanism) than the transfer itself needs — and because this whole cart commits as
          // ONE transaction (not one per med, unlike commitReconcile), that waste compounds
          // across every item in the cart, not just one med. Walking the FEFO-sorted lots only
          // until the live (pre-transaction) qty already covers this line's need — plus one
          // extra lot as a margin against that live snapshot being slightly stale by the time
          // trx.get() below re-reads it fresh — keeps the common case (a handful of lots) to
          // exactly as many reads as it needs; a lot short of covering live qty by the time it's
          // actually re-read just falls back to the existing, already-handled "insufficient"
          // shortage toast below (someone else drew from it concurrently), same as today.
          const need = cart[medId];
          let runningQty = 0;
          const lotIds: string[] = [];
          for (let i = 0; i < orderedLots.length; i++) {
            lotIds.push(orderedLots[i].id);
            runningQty += orderedLots[i].qty;
            if (runningQty >= need) {
              const buffer = orderedLots[i + 1];
              if (buffer) lotIds.push(buffer.id);
              break;
            }
          }
          lotIdsByMed[medId] = lotIds;
          await Promise.all(lotIds.map(async (lotId, i) => {
            const [lotSnap] = await Promise.all([trx.get(lotRef(lotId)), readFloorLot(orderedLots[i]!.floorLot)]);
            const data = lotSnap.data() as { qty?: number; lotNo?: string; exp?: number } | undefined;
            // Bug fix: used to default a missing lotNo/exp to ''/Infinity right here — harmless
            // as long as every real lot doc always had both (the old mandatory-lot/exp UI
            // guaranteed that), but real-world request "...ไม่ต้องบังคับให้ใส่ Lot และวันหมด
            // อายุ..." means a lot genuinely CAN lack either now, and those defaults would have
            // gone straight into the floorLots write below (floorTake, further down) as a
            // literal `exp: Infinity` — turning "unknown expiry" into "never expires" on the
            // floor-lot record. Keeping the true optional value here instead; Infinity is still
            // used, but only as a local SORT key further down (fefoFloorLot/fefoLot's own
            // pattern), never written.
            lotReads[lotId] = { qty: data?.qty ?? 0, lotNo: data?.lotNo, exp: data?.exp };
            await readFloorLot(floorLotDocId(medId, data?.lotNo, data?.exp)); // the same one, unless the lot was renamed a moment ago
          }));
        }));
        // Real bug this closes: the cart's qty is capped against substock at the moment it
        // was typed (see bump()/setCartQty()), but nothing re-checked that against what's
        // actually still in the lots by the time this transaction runs — plausible any time
        // there's a real gap between building the cart and confirming (walking to the shelf,
        // the extra HAD scan step, or simply someone else's transfer/adjust/scrap landing on
        // the same lots first). Without this check the write below always credited floor with
        // the full originally-typed qty regardless of how much the lot loop actually found,
        // manufacturing floor stock substock never had. Check every item BEFORE writing
        // anything — a Firestore transaction only commits if this function returns without
        // throwing, so aborting here leaves nothing partially written.
        const shortages: string[] = [];
        // A cart is purely local state, never reflected in Firestore until commit — nothing
        // stops the med from being deleted (by someone else, another device) in the gap
        // between adding it to the cart and confirming here. Check for that too, same
        // pre-write pass as the stock-shortage check right below.
        const missing = ids.filter((medId) => !meds.find((x) => x.id === medId));
        if (missing.length) throw new Error('missing-med');
        for (const medId of ids) {
          const avail = lotIdsByMed[medId].reduce((s, lotId) => s + (lotReads[lotId]?.qty || 0), 0);
          if (avail < cart[medId]) {
            const m = meds.find((x) => x.id === medId);
            shortages.push((m?.name || medId) + ' (เหลือ ' + nf(avail) + ' ต้องการ ' + nf(cart[medId]) + ')');
          }
        }
        if (shortages.length) throw new Error('insufficient:' + shortages.join(', '));

        // Bug fix (data integrity): this used to write the tx-log doc for each item in a
        // SEPARATE writeBatch after this transaction committed — two round trips, not one
        // atomic unit. A dropped connection or thrown error in that second batch (network
        // blip right after this transaction lands, same device or not) left floor/lots
        // updated but the corresponding transfer_to_floor tx row silently missing — the exact
        // kind of gap that shows up later as "ยอดจากประวัติธุรกรรมไม่ตรงกับยอดจริง" on บัตร
        // สต็อก (SubstockCardScreen's mismatch warning), with no way to tell it apart from a
        // real out-of-band adjustment. A Firestore transaction can `set` a brand-new doc just
        // like a batch can — moving the tx-log write in here makes "stock moved" and "history
        // recorded" one all-or-nothing commit, so that specific class of ledger drift can no
        // longer happen from this path.
        const ts = Date.now();
        for (const medId of ids) {
          let need = cart[medId];
          const used: string[] = [];
          const takes: { lotNo: string | undefined; exp: number | undefined; take: number }[] = [];
          // Floor-lot tracking: accumulate per-(medId,lotNo,exp) qty drawn this round so a batch
          // split across more than one substock lot doc still lands in a single floorLots doc —
          // see floorLotDocId's own doc comment (selectors.ts) for why exp must be part of this
          // key, not just lotNo.
          const floorTake: Record<string, { add: number; exp: number | undefined; lotNo: string | undefined }> = {};
          for (const lotId of lotIdsByMed[medId]) {
            if (need <= 0) break;
            const lotData = lotReads[lotId];
            if (!lotData || lotData.qty <= 0) continue;
            const take = Math.min(need, lotData.qty);
            trx.update(lotRef(lotId), { qty: lotData.qty - take });
            need -= take;
            used.push(lotLabel(lotData.lotNo) + ' exp ' + expLabel(lotData.exp) + ' (' + nf(take) + ')');
            takes.push({ lotNo: lotData.lotNo, exp: lotData.exp, take });
            const flId = floorLotDocId(medId, lotData.lotNo, lotData.exp);
            if (!floorTake[flId]) floorTake[flId] = { add: 0, exp: lotData.exp, lotNo: lotData.lotNo };
            floorTake[flId].add += take;
          }
          for (const [flId, t] of Object.entries(floorTake)) {
            const prevQty = floorLotReads[flId] ?? 0;
            // Bug fix: `t.lotNo`/`t.exp` can now genuinely be undefined (real-world request:
            // "...ไม่ต้องบังคับให้ใส่ Lot และวันหมดอายุ...") — Firestore throws on a field
            // explicitly written as `undefined`, so a blank one is left out of the doc rather
            // than written as `lotNo: undefined`/`exp: undefined` (same fix as commitReceive's
            // own new-lot write above).
            trx.set(floorLotRef(flId), { medId, ...(t.lotNo ? { lotNo: t.lotNo } : {}), ...(t.exp != null ? { exp: t.exp } : {}), qty: prevQty + t.add });
          }
          // Safe: the missing-med check above already threw before this loop could run for
          // any medId that doesn't resolve, so every lookup here is guaranteed to hit.
          const m = meds.find((x) => x.id === medId)!;
          const onShelf = medReads[medId] + cart[medId];
          // Said to be full: this is what the place holds. Said so once and now more stands there: it holds more.
          trx.update(medRef(medId), { floor: onShelf, ...(full.has(medId) || (caps[medId]! > 0 && onShelf > caps[medId]!) ? { shelfCap: onShelf } : {}) });
          // Real-world request: "ประวัติของการรับยาจาก substock ว่ารับมากี่กล่อง จำนวนกี่เม็ด" —
          // the stock-card ledger (fetchSubstockLedger/fetchFloorLedger) reads this exact `note`
          // field, so a box-only med's history line can show the real box count it was actually
          // moved in, not just a raw unit total — same split printTodayReplenishList's own print
          // sheet already shows (boxes, never rounded away since cart[medId] isn't guaranteed to
          // land on a clean multiple of packSize).
          const boxNote = boxBreakdownLabel(m, cart[medId]);
          trx.set(rowId(medId), {
            type: 'transfer_to_floor', name: m.name, medId, qty: cart[medId], unit: m.unit, from: 'substock', to: 'floor',
            note: transferNote(takes, boxNote || undefined), ...(late ? { reason: LATE_REFILL_REASON } : {}), by: userName(), ts,
          } satisfies Omit<import('../types').Tx, 'id'>);
          rows.push({ name: m.name, sub: 'lot ' + takes.map((t) => lotLabel(t.lotNo) + ' (' + nf(t.take) + ')').join(', '), qty: nf(cart[medId]) + ' ' + m.unit, medId });
        }
        resultRows = rows;
        }, async (trx) => (await landed(probe, (ref) => trx.get(ref))).length === probe.length);
      }, netWaiting);
      if (late) return true;
      settle(ids);
      hapticSuccess();
      if (sheet) { setState((st) => ({ ...st, cart: Object.fromEntries(Object.entries(st.cart).filter(([id]) => !(id in cart))), hadOk: Object.fromEntries(Object.entries(st.hadOk).filter(([id]) => !(id in cart))) })); return true; }
      if (one) {
        setState((st) => { const { [one]: _in, ...left } = st.cart, { [one]: _ok, ...had } = st.hadOk; void _in; void _ok; return { ...st, cart: left, hadOk: had, lastRefill: { id: one, qty: cart[one] ?? 0, at: startedAt } }; });
        return true;
      }
      const moved = screenNow.current !== from;
      setState((st) => {
        const next = { ...st, cart: Object.fromEntries(Object.entries(st.cart).filter(([id]) => !(id in cart))), hadOk: {} }; // drugs added while this was being saved stay in the basket
        return moved ? next : { ...next, screen: 'done', navStack: pushNav(st.navStack, st.screen), doneKind: 'transfer', doneRows: resultRows };
      });
      if (moved) toast('เติมหน้างานสำเร็จ · ' + nf(ids.length) + ' รายการ');
      return true;
    } catch (e) {
      const msg = (e as Error)?.message || '';
      if (late && (msg.startsWith('part-booked:') || msg === 'missing-med')) {
        toast(msg === 'missing-med' ? 'มียาที่ถูกลบออกจากระบบไปแล้ว — ตรวจรายการแล้วกดอีกครั้ง' : 'ลงเติมย้อนหลังไปแล้วบางตัว (ครั้งก่อนหรือจากอีกเครื่อง) — ตรวจรายการที่ยังขาดแล้วกดอีกครั้ง'); return false;
      }
      if (late && msg.startsWith('insufficient:')) { toast('substock เหลือไม่พอสำหรับ ' + msg.slice('insufficient:'.length) + ' — ยังไม่ตัดยอด ตรวจรายการแล้วกดอีกครั้ง'); return false; }
      if (msg.startsWith('part-booked:')) { // the cart was changed after a try whose answer was lost: those drugs are on the shelf already
        const done = msg.slice('part-booked:'.length).split(','); settle(done);
        setState((st) => ({ ...st, cart: Object.fromEntries(Object.entries(st.cart).filter(([id]) => !done.includes(id))) }));
        if (sheet) { sheet.booked(done); return false; }
        toast(one ? 'ครั้งก่อนบันทึกไปแล้ว — ไม่ได้ลงซ้ำให้ ถ้าเติมเพิ่มจริง ใส่จำนวนแล้วกดบันทึกอีกครั้ง' : 'ครั้งก่อนบันทึกไปแล้ว ' + nf(done.length) + ' ตัว — เอาออกจากตะกร้าให้แล้ว ตรวจที่เหลือแล้วยืนยันอีกครั้ง');
        return false;
      }
      if (msg === 'missing-med') {
        // Bug fix (audit finding): TConfirmScreen hides a cart row whose med no longer exists, so
        // the old "go back and remove that item" advice pointed at a row nobody could see — the
        // only way out was clearing the whole cart. Drop just the ghost ids here instead.
        const ghostIds = ids.filter((medId) => !meds.find((x) => x.id === medId));
        setState((st) => {
          const nextCart = { ...st.cart };
          ghostIds.forEach((id) => { delete nextCart[id]; });
          return { ...st, cart: nextCart };
        });
        toast('มียาในตะกร้าที่ถูกลบออกจากระบบไปแล้ว — ตัดรายการนั้นออกให้แล้ว ตรวจตะกร้าที่เหลือแล้วกดยืนยันอีกครั้ง');
        return false;
      }
      if (msg.startsWith('insufficient:')) { toast('substock เหลือไม่พอสำหรับ ' + msg.slice('insufficient:'.length) + ' — น่าจะมีคนอื่นเบิกไปพร้อมกัน ' + (sheet ? 'แก้จำนวนในใบแล้วบันทึกอีกครั้ง' : 'กลับไปปรับจำนวนในตะกร้าแล้วลองใหม่')); return false; }
      // Bug fix (debugging gap, same class as commitReconcile's failedMedName — v3.236.0): this
      // whole cart commits as ONE shared transaction (unlike commitReconcile/commitReceive's
      // per-item transactions), so there's no single med to blame for an unexpected failure —
      // but naming every med actually in the cart is still strictly more than the fully
      // anonymous "เติมหน้างานไม่สำเร็จ (permission-denied)" this used to show. Ward tablets have
      // no DevTools (see toastErr's own comment on this exact gap), so this is the only
      // diagnostic signal that would otherwise exist at all.
      const cartNames = ids.map((id) => meds.find((x) => x.id === id)?.name || id).join(', ');
      toastErr(e, 'เติมหน้างานไม่สำเร็จ' + (cartNames ? ' (รายการ: ' + cartNames + ')' : '') + ' ลองใหม่อีกครั้ง');
      return false;
    }
  }, [state.cart, state.meds, state.lots, state.txs, userName, toast, toastErr, confirmAsync, askSave, runTx, netWaiting, bookings, keepBooking]);
  const bookRefill = useCallback(guardOnce('transfer', (late?: Parameters<typeof refill>[0]) => refill(late)), [guardOnce, refill]);
  /** One drug of the basket, straight from its card or the scan sheet. Live data: 473 of 477 refills in a month held a single drug, and each took three pages. */
  const refillOne = useCallback(guardOnce('refill', (id: MedId, onSend?: () => void, ask?: boolean) => refill(undefined, id, onSend, ask === true)), [guardOnce, refill]);
  const commitTransfer = useCallback(async () => { await bookRefill(); }, [bookRefill]);
  /** What was picked along a sheet, asked about once and saved together. `left`: lines nobody touched, said in the question. Sent a dozen at a time, so that one drug
   * somebody else has just emptied does not hold back the rest. Returns the drugs saved, null when it was not confirmed. */
  const refillSheet = useCallback(guardOnce('transfer', async (cart: Record<string, number>, { full, left, at, key, known }: SheetSave): Promise<{ saved: string[]; already: string[] } | null> => {
    const undoneCounts = cancelledMoveIds(state.txs, isReversalReason);
    const lines = Object.keys(cart).flatMap((id) => { const m = state.meds.find((x) => x.id === id); return m && cart[id]! > 0 ? [{ m, q: cart[id]! }] : []; });
    if (!lines.length) return null;
    const items = lines.map(({ m, q }) => {
      const have = subQty(state, m.id), seen = countLikelyIncludes(state.txs, undoneCounts, m.id, q);
      const over = q > wantTransferQty(m) ? assessTransfer({ name: m.name, unit: m.unit, qty: q, floor: m.floor, parFloor: shelfMaxOf(m) })[0]?.message : undefined;
      return { id: m.id, name: m.name, text: entered(q, m).amount + (full.includes(m.id) ? ' · ชั้นเต็ม' : ''), warn: q > have ? 'substock เหลือ ' + nf(have) + ' ' + m.unit + ' ไม่พอ' : over ?? (seen ? 'นับชั้นเมื่อ ' + hhmmBkk(seen.ts) + ' น. ได้เพิ่ม ' + nf(seen.qty) + ' — ถ้ายานี้อยู่บนชั้นแล้วตอนนับ ให้กลับไปลบออกจากใบ' : undefined) };
    });
    if (!(await askSave({
      title: 'ลงการเติมตามใบ ถูกต้องไหม?', amount: nf(lines.length) + ' รายการ', eq: 'substock → ชั้นหน้างาน', items,
      ...(left > 0 ? { facts: [['ยังไม่ได้ใส่ในใบ', nf(left) + ' รายการ — ไม่บันทึก'] as [string, string]] } : {}), yes: 'ยืนยันเติม ' + nf(lines.length) + ' รายการ',
    }))) return null;
    // Another device may have saved some of these lines while the question stood open, or may be doing so this second: those are left out, never booked twice.
    const there = refilledSince(stateForUpdateRef.current.txs, at).rows, already = new Set(lines.filter(({ m }) => (there.get(m.id)?.length ?? 0) > known(m.id)).map(({ m }) => m.id as string));
    const saved: string[] = [], isFull = new Set(full), todo = lines.filter(({ m }) => !already.has(m.id));
    let failed = false;
    for (let i = 0; i < todo.length && !failed; i += 12) {
      for (;;) {
        const part = Object.fromEntries(todo.slice(i, i + 12).filter(({ m }) => !already.has(m.id)).map(({ m, q }) => [m.id, q])), before = already.size;
        if (!Object.keys(part).length) break;
        if (await refill(undefined, undefined, undefined, false, { cart: part, full: isFull, key, booked: (ids) => ids.forEach((id) => already.add(id)) })) { saved.push(...Object.keys(part)); break; }
        if (already.size === before) { failed = true; break; } // what went wrong has been said, with the drug's name: nothing may cover it
      }
    }
    if (!failed) toast((saved.length ? 'ลงตามใบแล้ว ' + nf(saved.length) + ' รายการ' : '') + (already.size ? (saved.length ? ' · อีก ' : '') + nf(already.size) + ' รายการลงไปแล้วก่อนหน้านี้ — ไม่ลงซ้ำ' : ''));
    return { saved, already: [...already] };
  }), [guardOnce, refill, askSave, toast, state.meds, state.lots, state.txs]);
  // A refill whose answer was lost, now seen in the live list: it is on the shelf, so it leaves the basket. Left there it would read as work still to be saved.
  useEffect(() => {
    const open = [...bookings()].filter(([slot]) => slot.startsWith('refill:') && !busyKeys.current.has(slot) && !busyKeys.current.has('transfer'));
    if (!open.length) return;
    const rows = new Map(state.txs.map((t) => [t.id, t]));
    const landed = open.flatMap(([slot, b]) => { const id = slot.slice(7), t = rows.get(b.key + 'c' + id.replace(/[^A-Za-z0-9]/g, '')); return t ? [{ slot, id, t }] : []; });
    if (!landed.length) return;
    landed.forEach((x) => keepBooking(x.slot, null));
    const mine = landed.filter((x) => state.cart[x.id] === x.t.qty);
    if (!mine.length) return;
    setState((st) => ({ ...st, cart: Object.fromEntries(Object.entries(st.cart).filter(([id]) => !mine.some((x) => x.id === id))) }));
    toast('เติม ' + (mine.length === 1 ? mine[0]!.t.name : nf(mine.length) + ' ตัว') + ' บันทึกแล้วตั้งแต่ครั้งก่อน');
  }, [state.txs]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- receive ----------
  const setRecvNo = useCallback((v: string) => patch({ recvNo: latinDigits(v) }), [patch]); // the files print 0-9: a number typed in Thai figures would never be found again
  const setRecvSearch = useCallback((v: string) => patch({ recvSearch: v, recvMed: v ? null : state.recvMed }), [patch, state.recvMed]);
  const pickRecvMed = useCallback((medId: MedId) => {
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    patch({ recvMed: medId, recvSearch: m.name, recvLot: '', recvExp: '', recvQty: '' });
  }, [patch, state.meds]);
  const goReceiveFor = useCallback((medId: MedId) => {
    const m = state.meds.find((x) => x.id === medId);
    setState((st) => ({ ...st, screen: 'receive', recvTab: 'in', navStack: pushNav(st.navStack, st.screen), recvMed: medId, recvSearch: m ? m.name : '', recvLot: '', recvExp: '', recvQty: '' }));
  }, [state.meds]);
  const setRecvLot = useCallback((v: string) => patch({ recvLot: v }), [patch]);
  const setRecvExp = useCallback((v: string) => patch({ recvExp: v }), [patch]);
  const setRecvQty = useCallback((v: string) => patch({ recvQty: digitsOnly(v) }), [patch]);

  const addRecv = useCallback(async (opts?: { scanNext?: boolean }) => {
    const m = state.meds.find((x) => x.id === state.recvMed);
    const q = parseIntSafe(state.recvQty);
    // Real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวันหมดอายุ...อาจจะใส่ในบางเคสที่เป็นยา
    // ใช้น้อย เนื่องจากตอนนี้ภาระหน้างานหนัก...หากในอนาคตคงที่แล้วค่อยใส่ lot และ exp แบบเต็มรูปแบบ"
    // — lot/exp used to be mandatory here; only the quantity actually received is now required
    // (still can't legitimately skip THAT — there's no "unknown amount" equivalent). Every FEFO
    // sort and expiry-risk calc downstream already treats a missing exp as "unknown, never
    // picked/flagged as most-urgent" (fefoLot/fefoFloorLot, categoryStats, ReportScreen's aging
    // buckets, etc. — see each one's own doc comment), so a blank lot/exp here is a fully
    // supported, safe state, not a gap papered over.
    if (!m || !q) { toast('กรอกจำนวนที่รับให้ครบก่อนเพิ่มรายการ'); return; }
    const lotNo = state.recvLot.trim() || undefined;
    const expMs = state.recvExp ? new Date(state.recvExp).getTime() : undefined;
    // Bug fix (typo safety net): receiving is the one place in this app's stock flows that
    // creates a brand-new lot from scratch with no live number to sanity-check it against — a
    // NEW lot arriving today should never legitimately have an expiry already in the past, but
    // nothing here ever caught a mistyped year (e.g. 2024 instead of 2026) or a misread faded
    // label before this. commitCount/commitAllCounts/commitAllSubCounts already confirm an
    // implausible number before committing; this exact flow had no equivalent at all, even
    // though a wrong expiry here goes straight into FEFO's own pick order (see TransferScreen's
    // own expTone fix) with no further checkpoint downstream. Skipped entirely when no expiry
    // was typed at all — nothing to sanity-check.
    if (expMs != null && daysUntil(expMs) < 0 && !(await confirmAsync(
      'วันหมดอายุที่กรอก (' + thDate(expMs) + ') เป็นวันที่ผ่านไปแล้ว — ยานี้เพิ่งรับเข้าใหม่วันนี้ พิมพ์วันถูกต้องแล้วใช่ไหม?'
    ))) return;
    // Bug fix (audit finding): the check above only catches a date in the PAST. A transposed or
    // extra-digit year the other way (2072 for 2027, or a 5-digit year the date input accepts)
    // sailed through with no prompt — that lot then sorts LAST in FEFO forever, never shows as
    // near-expiry, and drops out of every expiry-risk report, while the real batch behind it is
    // picked later than it should be. No drug's shelf life is anywhere near 10 years.
    if (expMs != null && !Number.isNaN(expMs) && daysUntil(expMs) > 3650 && !(await confirmAsync(
      'วันหมดอายุที่กรอก (' + thDate(expMs) + ') อีกเกิน 10 ปีข้างหน้า — น่าจะพิมพ์ปีผิด พิมพ์วันถูกต้องแล้วใช่ไหม?'
    ))) return;
    // Same typo-safety-net idea as the expiry check above, sized off this med's own par — a
    // fat-fingered extra digit in the quantity (digitsOnly only caps total length, not
    // plausibility) sails into a committed lot otherwise, unlike the equivalent count flows.
    const par = usesSubstock(m) ? m.parSub : m.parFloor;
    if (q > Math.max(par, 20) * 8 && !(await confirmAsync(
      'จำนวนที่กรอก (' + nf(q) + ' ' + m.unit + (boxSum(q, m.packSize) ? ' = ' + boxSum(q, m.packSize) : '') + ') มากผิดปกติเมื่อเทียบกับ par (' + nf(par) + ') ของ ' + m.name + ' พิมพ์จำนวนถูกต้องแล้วใช่ไหม?'
    ))) return;
    const recvFindings = assessReceive({ name: m.name, unit: m.unit, qty: q, sub: subQty(state, m.id), parSub: usesSubstock(m) ? m.parSub : 0, packSize: bulkOf(m) ? undefined : m.packSize });
    if (recvFindings.length && !(await confirmAsync(describeFindings('รับเข้า — ' + m.name, recvFindings)))) return;
    // Bug fix: the same drug and lot could be added twice (double tap, or typed again) with no question, and both lines were booked —
    // stock counted double. Two different lots of one drug are a normal delivery and are not asked about.
    const dupLine = state.recvItems.find((it) => it.medId === m.id && (it.lotNo ?? '') === (lotNo ?? '') && (it.exp ?? null) === (expMs ?? null));
    if (dupLine && !(await confirmAsync(
      m.name + (lotNo ? ' lot ' + lotNo : '') + ' อยู่ในใบรับนี้แล้ว ' + nf(dupLine.qty) + ' ' + m.unit
      + ' — เพิ่มอีก ' + nf(q) + ' ' + m.unit + ' (รวม ' + nf(dupLine.qty + q) + ') ใช่ไหม?\n(ถ้ากดซ้ำ ให้กดยกเลิก)'
    ))) return;
    const item: RecvItem = { medId: m.id, name: m.name, unit: m.unit, lotNo: lotNo || undefined, exp: expMs, qty: q };
    patch((st) => ({
      recvTab: 'in', recvItems: [...st.recvItems, item], recvLot: '', recvExp: '', recvQty: '', recvSearch: '',
      // scanNext: real-world request, same reasoning as ScanConfirmSheet's "ยืนยัน · สแกนตัวต่อไป"
      // — receiving a whole delivery is naturally a run of items, so going straight back into the
      // camera after confirming this one saves reopening it by hand for every item in the box.
      ...(opts?.scanNext
        ? { recvMed: null, qrOpen: true, qrManualOpen: false, qrCode: '', qrManualReason: '', qrPurpose: 'receive' }
        : { recvMed: null }),
    }));
  }, [state, patch, toast, confirmAsync]);

  /** Lines read from a slip or typed from the requisition, made into lines of a receipt: the same checks as one-by-one adding, asked as a single question. */
  const checkLines = useCallback(async (lines: readonly RecvLine[], title: string): Promise<RecvItem[] | null> => {
    const items: RecvItem[] = [];
    const flagged: { name: string; f: Finding[] }[] = [];
    for (const l of lines) {
      const m = state.meds.find((x) => x.id === l.medId && x.active);
      if (!m || !(l.qty > 0 || (l.settle ?? 0) > 0)) continue;
      const exp = l.exp != null && Number.isFinite(l.exp) ? l.exp : undefined;
      items.push({ medId: m.id, name: m.name, unit: m.unit, lotNo: l.lotNo, exp, qty: l.qty, ...(l.src ? { src: l.src } : {}), ...(l.settle ? { settle: l.settle } : {}), ...(l.advance !== undefined ? { advance: l.advance } : {}), ...(l.no ? { no: l.no } : {}), ...(l.again ? { again: l.again } : {}), ...(l.price ? { price: l.price } : {}), ...(l.company ? { company: l.company } : {}), ...(l.slipDate ? { slipDate: l.slipDate } : {}), ...(l.counted !== undefined ? { counted: l.counted } : {}) });
      if (!(l.qty > 0)) continue;
      const f: Finding[] = [];
      const par = usesSubstock(m) ? m.parSub : m.parFloor;
      if (exp != null && daysUntil(exp) < 0) f.push({ code: 'exp_past', severity: 'stop', message: 'วันหมดอายุ ' + thDate(exp) + ' ผ่านไปแล้ว' });
      if (exp != null && daysUntil(exp) > 3650) f.push({ code: 'exp_far', severity: 'stop', message: 'วันหมดอายุ ' + thDate(exp) + ' อีกเกิน 10 ปี' });
      if (l.qty > Math.max(par, 20) * 8) f.push({ code: 'huge', severity: 'stop', message: nf(l.qty) + ' ' + m.unit + ' มากผิดปกติเมื่อเทียบกับ par ' + nf(par) });
      if (state.recvItems.some((it) => it.medId === m.id && (it.lotNo ?? '') === (l.lotNo ?? '') && (it.exp ?? null) === (exp ?? null))) f.push({ code: 'dup', severity: 'warn', message: 'อยู่ในใบรับนี้แล้ว จะรวมเป็นสองบรรทัด' });
      f.push(...assessReceive({ name: m.name, unit: m.unit, qty: l.qty, sub: subQty(state, m.id), parSub: usesSubstock(m) ? m.parSub : 0, ...(l.src || bulkOf(m) ? {} : { packSize: m.packSize }) })); // a slip states its own pack size, so "not a full box" says nothing
      if (f.length) flagged.push({ name: m.name, f });
    }
    if (!items.length) { toast('ยังไม่ได้ใส่จำนวนที่ได้รับ'); return null; }
    return flagged.length && !(await confirmAsync(summarizeFlagged(title, items.length, flagged))) ? null : items;
  }, [state, toast, confirmAsync]);
  const addRecvMany = useCallback(async (lines: readonly RecvLine[], title = 'รับตามใบเบิก'): Promise<boolean> => {
    const items = await checkLines(lines, title); if (!items) return false;
    patch((st) => ({ recvTab: 'in', recvItems: [...st.recvItems, ...items] }));
    toast('เพิ่มลงใบรับแล้ว ' + nf(items.length) + ' ตัว — ตรวจแล้วกด “รับเข้า substock” ด้านล่าง');
    return true;
  }, [checkLines, patch, toast]);

  const refreshAdvances = useCallback(async () => {
    try { const advances = await withTimeout(fetchOpenAdvances()); patch({ advances }); }
    catch { /* offline: the last list stays, or "not known", which the receive screen says */ }
  }, [patch]);

  // Known from the start (a handful of lines at most): every place that shows a drug's stock also says how much of it has not been accepted yet.
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady || state.dataSyncPaused) return;
    void refreshAdvances();
    return watchOpenAdvances((advances) => patch({ advances }), (e) => listenerFailed('advances', e));
  }, [state.authStatus, state.dbReady, state.dataSyncPaused, refreshAdvances, patch, listenerFailed, syncTry]);

  /** The real slip has come for units already in stock: takes `n` off the drug's open advances, oldest first, and moves what is left of the provisional lot into
   * the real one. Stock never changes. Throws when somebody else settled them meanwhile. */
  const settleAdvances = useCallback(async (it: RecvItem, slipNo: string): Promise<void> => {
    const n = it.settle ?? 0;
    const open = (await withTimeout(fetchOpenAdvances())).filter((a) => a.medId === it.medId && !a.lender); // what another hospital lent is not on this slip
    const lots = it.lotNo || it.exp != null ? (await fetchActiveLotsByMedId(it.medId)).map((d) => ({ id: d.id, ...(d.data() as { lotNo?: string; exp?: number; qty?: number; loc?: string }) })) : [];
    const m = state.meds.find((x) => x.id === it.medId);
    const trace = it.rid ? auditRef(it.rid + 's') : null, note = 'หักรับล่วงหน้า ' + it.name + ' ' + nf(n) + ' ' + it.unit + ' กับ ' + recvNoLabel(slipNo) + (it.lotNo ? ' · lot ' + it.lotNo : '') + ' — ยอดไม่เปลี่ยน';
    await sendOnce(() => runTx(async (trx) => {
      if (trace && (await trx.get(trace)).exists()) return; // settled by an earlier try whose answer was lost
      const plan: { id: string; real: string[]; to: number; full: boolean; from: { id: string; have: number; move: number } | null }[] = [];
      let need = n;
      for (const a of open) {
        if (need <= 0) break;
        const cur = (await trx.get(advanceRef(a.id))).data() as Advance | undefined;
        if (!cur?.open) continue;
        const take = Math.min(need, cur.qty - cur.settled); if (!(take > 0)) continue;
        need -= take;
        const lot = lots.find((l) => !!l.lotNo?.startsWith(ADVANCE_LOT) && l.lotNo === cur.lotNo && !(l.lotNo === it.lotNo && l.exp === it.exp) && !plan.some((p) => p.from?.id === l.id));
        const have = lot ? ((await trx.get(lotRef(lot.id))).data() as { qty?: number } | undefined)?.qty ?? 0 : 0;
        plan.push({ id: a.id, real: [...new Set([...(cur.real ?? []), ...(slipNo.trim() ? [slipNo.trim()] : [])])], to: cur.settled + take, full: cur.settled + take >= cur.qty, from: lot && have > 0 ? { id: lot.id, have, move: Math.min(take, have) } : null });
      }
      if (need > 0) throw new Error('advance-gone');
      const moved = plan.reduce((a, p) => a + (p.from?.move ?? 0), 0);
      const same = lots.find((l) => (l.lotNo ?? '') === (it.lotNo ?? '') && (l.exp ?? null) === (it.exp ?? null) && !plan.some((p) => p.from?.id === l.id));
      const sameQty = moved > 0 && same ? ((await trx.get(lotRef(same.id))).data() as { qty?: number } | undefined)?.qty ?? 0 : 0;
      // gone straight to the shelf: now that the real expiry is known, watch what is still there
      const onShelf = m && !usesSubstock(m) && it.exp != null ? Math.min(n, Math.max(0, (((await trx.get(medRef(asMedId(it.medId)))).data() as { floor?: number } | undefined)?.floor ?? 0) - stateForUpdateRef.current.floorLots.reduce((x, l) => x + (l.medId === it.medId ? l.qty : 0), 0))) : 0; // only what stands there without an expiry yet
      if (onShelf > 0) trx.set(floorLotRef(floorLotDocId(asMedId(it.medId), it.lotNo, it.exp)), shelfLot(it.medId, it.lotNo, it.exp!, onShelf), { merge: true });
      for (const p of plan) {
        trx.update(advanceRef(p.id), { settled: p.to, open: !p.full, real: p.real, ...(p.full ? { closedBy: userName(), closedTs: Date.now(), closedNote: recvNoLabel(slipNo) } : {}) });
        if (p.from) trx.update(lotRef(p.from.id), { qty: p.from.have - p.from.move });
      }
      if (moved > 0) {
        if (same && sameQty > 0) trx.update(lotRef(same.id), { qty: sameQty + moved });
        else { const nr = newLotRef(); trx.set(nr, { code: genLotCode(m?.code, asMedId(it.medId), nr.id), medId: it.medId, ...(it.lotNo ? { lotNo: it.lotNo } : {}), ...(it.exp != null ? { exp: it.exp } : {}), qty: moved, loc: 'ชั้น bulk' }); }
      }
      if (trace) trx.set(trace, { type: 'med_edited', note, by: userName(), ts: Date.now() });
    }), netWaiting);
    if (!trace) void logAudit({ type: 'med_edited', note });
  }, [state.meds, runTx, userName, logAudit, netWaiting]);

  /** Closes a line by hand: the warehouse has accepted it on a paper slip that never became a file. Stock stays as it is. */
  const closeAdvance = useCallback(guardOnce('closeAdvance', async (id: string) => {
    const a = state.advances?.find((x) => x.id === id); if (!a) return;
    const what = a.name + ' ' + nf(a.qty - a.settled) + ' ' + a.unit, lent = a.lender;
    const typed = await promptAsync(lent ? 'ไม่ต้องคืน: ' + what + ' (' + lent + ')\nปิดรายการยืมนี้ ยอดใน substock ไม่เปลี่ยน\nใส่เหตุผล เช่น คลังใหญ่คืนให้แล้ว (เว้นว่างได้)' : 'ตรวจรับแล้ว: ' + what + '\nยอดใน substock ไม่เปลี่ยน แต่ไม่ขึ้นว่ารอตรวจรับอีก\nใส่เลขที่ใบจริง (ไม่มีให้เว้นว่าง แล้วกดตกลง)');
    if (typed === null) return;
    const no = lent ? '' : latinDigits(typed.trim()), why = 'ไม่ต้องคืน' + (typed.trim() ? ' — ' + typed.trim().slice(0, 100) : '');
    try {
      const at = Date.now(); let gone = false; // closed at exactly `at` = by this very press, whose answer was lost
      await sendOnce(() => runTx(async (trx) => {
        const cur = (await trx.get(advanceRef(id))).data() as Advance | undefined;
        gone = !cur?.open && cur?.closedTs !== at; if (!cur?.open) return;
        trx.update(advanceRef(id), { open: false, ...(lent ? { settled: cur.qty } : {}), ...(no ? { real: [...new Set([...(cur.real ?? []), no])] } : {}), closedBy: userName(), closedTs: at, closedNote: lent ? why : no ? recvNoLabel(no) : CLOSED_BY_HAND });
      }), netWaiting);
      if (gone) { toast('รายการนี้ถูกบันทึกจากเครื่องอื่นแล้ว'); void refreshAdvances(); return; }
      void logAudit({ type: 'med_edited', note: lent ? 'ปิดรายการยืม ' + what + ' (' + lent + ') ' + why + ' — ยอดไม่เปลี่ยน' : 'ตรวจรับแล้ว ' + what + ' (' + (a.slip || '—') + (no ? ' → ใบ ' + no : '') + ') — ยอดไม่เปลี่ยน' });
      patch((st) => ({ advances: (st.advances ?? []).filter((x) => x.id !== id) }));
      toast((lent ? 'ปิดรายการยืมแล้ว · ' : 'บันทึกว่าตรวจรับแล้ว · ') + a.name);
    } catch (e) { toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }), [state.advances, promptAsync, userName, logAudit, patch, toast, toastErr, guardOnce, runTx, netWaiting, refreshAdvances]);

  /** The same for a whole slip: the paper with every line accepted. Lines somebody else has closed meanwhile are left as they are. */
  const acceptAdvances = useCallback(guardOnce('closeAdvance', async (ids: readonly string[], title: string) => {
    const lines = (state.advances ?? []).filter((x) => ids.includes(x.id) && !x.lender && x.qty > x.settled); if (!lines.length) return;
    const typed = await promptAsync('ตรวจรับแล้วทั้งใบ: ' + title + '\n' + lines.map((a) => '• ' + a.name + ' ' + nf(a.qty - a.settled) + ' ' + a.unit).join('\n') + '\nกดตกลงเมื่อผ่านตรวจรับครบทั้ง ' + nf(lines.length) + ' รายการเท่านั้น ถ้าบางตัวไม่ผ่าน ให้ยกเลิกแล้วกดทีละตัว\nยอดใน substock ไม่เปลี่ยน · ใส่เลขที่ใบจริง (ไม่มีให้เว้นว่าง แล้วกดตกลง)');
    if (typed === null) return;
    const no = latinDigits(typed.trim());
    try {
      const at = Date.now(), done = new Set<string>();
      for (let i = 0; i < lines.length; i += 100) {
        const part = lines.slice(i, i + 100); let ok: string[] = [];
        await sendOnce(() => runTx(async (trx) => {
          ok = [];
          const curs = await Promise.all(part.map(async (a) => ({ a, cur: (await trx.get(advanceRef(a.id))).data() as Advance | undefined })));
          for (const { a, cur } of curs) {
            if (!cur?.open) { if (cur?.closedTs === at) ok.push(a.id); continue; } // closed at exactly `at` = by this very press, whose answer was lost
            ok.push(a.id);
            trx.update(advanceRef(a.id), { open: false, ...(no ? { real: [...new Set([...(cur.real ?? []), no])] } : {}), closedBy: userName(), closedTs: at, closedNote: no ? recvNoLabel(no) : CLOSED_BY_HAND });
          }
        }), netWaiting);
        ok.forEach((id) => done.add(id));
        patch((st) => ({ advances: (st.advances ?? []).filter((x) => !done.has(x.id)) }));
      }
      if (done.size) void logAudit({ type: 'med_edited', note: 'ตรวจรับแล้วทั้งใบ ' + title + (no ? ' → ใบ ' + no : '') + ' — ' + nf(done.size) + ' รายการ ยอดไม่เปลี่ยน: ' + lines.filter((a) => done.has(a.id)).map((a) => a.name).join(', ').slice(0, 1500) });
      toast(done.size ? 'บันทึกว่าตรวจรับแล้ว ' + nf(done.size) + ' รายการ' + (done.size < lines.length ? ' · อีก ' + nf(lines.length - done.size) + ' รายการถูกบันทึกจากเครื่องอื่นแล้ว' : '') : 'รายการนี้ถูกบันทึกจากเครื่องอื่นแล้ว');
      if (done.size < lines.length) void refreshAdvances();
    } catch (e) { void refreshAdvances(); toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }), [state.advances, promptAsync, userName, logAudit, patch, toast, toastErr, guardOnce, runTx, netWaiting, refreshAdvances]);

  /** When goods on loan go back. The day is a promise, not a movement: nothing in stock changes. */
  const setLoanDue = useCallback(async (ids: readonly string[], due: string): Promise<boolean> => {
    const lines = (state.advances ?? []).filter((x) => ids.includes(x.id) && x.lender); if (!lines.length || (due && !/^\d{4}-\d\d-\d\d$/.test(due))) return false;
    try {
      const set = new Set<string>();
      await sendOnce(() => runTx(async (trx) => {
        set.clear();
        const curs = await Promise.all(lines.map(async (a) => ({ a, cur: (await trx.get(advanceRef(a.id))).data() as Advance | undefined })));
        for (const { a, cur } of curs) if (cur?.open) { set.add(a.id); trx.update(advanceRef(a.id), { due }); }
      }), netWaiting);
      patch((st) => ({ advances: (st.advances ?? []).map((x) => (set.has(x.id) ? { ...x, due } : x)) }));
      if (set.size < lines.length) void refreshAdvances();
      toast(due ? 'กำหนดคืน ' + lines[0]!.lender + ' วันที่ ' + thDate(Date.parse(due)) : 'เอากำหนดคืนออกแล้ว'); return true;
    } catch (e) { toastErr(e, 'บันทึกวันคืนไม่สำเร็จ ลองใหม่อีกครั้ง'); return false; }
  }, [state.advances, runTx, netWaiting, patch, toast, toastErr, refreshAdvances]);

  /** Borrowed goods went back: they leave substock (their provisional lot first, then whatever expires first) and stop being owed. */
  const correctOnRound = useRef<(medId: string, by: number, ts: number) => Promise<unknown>>(async () => undefined); // defined further down
  /** Goods taken back off the shelf after part of them was dispensed: that part came out of another lot, which would go on claiming units that are not there. */
  const trimShelf = useRef<(list: readonly { id: string; took: number; after: number }[]) => Promise<void>>(async () => undefined); // defined further down
  const returnAdvance = useCallback(guardOnce('closeAdvance', async (id: string) => {
    const a = state.advances?.find((x) => x.id === id); const m = a && state.meds.find((x) => x.id === a.medId); if (!a || !m) return;
    const stage = usesSubstock(m), place = stage ? 'substock' : 'ชั้นหน้างาน', have = stage ? sub(m.id) : m.floor, left = a.qty - a.settled, whose = a.lender || a.slip || 'ไม่มีเลขที่ใบ';
    let want = Math.min(left, have);
    if (!(want > 0)) { toast(place + ' ไม่มี ' + a.name + ' เหลือให้คืน'); return; }
    if (a.lender) { // a loan is often handed back in parts
      const typed = await promptAsync('คืนของที่ยืมให้ ' + a.lender + '\n' + a.name + ' ค้างคืน ' + nf(left) + ' ' + a.unit + ' · ' + place + ' มี ' + nf(have) + '\nใส่จำนวนที่คืน แอปจะหักออกจาก ' + place + ' (เว้นว่าง = คืน ' + nf(want) + ')');
      if (typed === null) return;
      const t = typed.replace(/[,\s]/g, ''), n = t ? Number(t) : want;
      if (!Number.isInteger(n) || n < 1 || n > want) { toast('จำนวนที่คืนต้องเป็นเลขเต็ม 1 ถึง ' + nf(want) + ' — ยังไม่ได้บันทึก'); return; }
      want = n;
    } else if (!(await confirmAsync('คืนของที่ยืมมา?\n' + a.name + ' ' + nf(want) + ' ' + a.unit + ' (' + whose + ')\n' + place + ': ' + nf(have) + ' → ' + nf(have - want) + (want < left ? '\n⚠ ค้างอยู่ ' + nf(left) + ' แต่มีให้คืนแค่ ' + nf(want) + ' ที่เหลือยังค้างต่อ' : '')))) return;
    try {
      const lots = stage ? (await fetchActiveLotsByMedId(m.id)).map((d) => ({ id: d.id, ...(d.data() as { lotNo?: string; exp?: number }) }))
        .sort((x, y) => Number(y.lotNo === a.lotNo) - Number(x.lotNo === a.lotNo) || (x.exp ?? Infinity) - (y.exp ?? Infinity)).slice(0, 7) : [];
      let shelfNow: number | null = null;
      await bookOnce('loan:' + id, String(want), async (trx, row) => {
        const cur = (await trx.get(advanceRef(id))).data() as Advance | undefined;
        if (!cur?.open || cur.qty - cur.settled < want) throw new Error('advance-gone');
        let need = want; const takes: { id: string; to: number }[] = []; shelfNow = null;
        if (stage) for (const l of lots) { if (need <= 0) break; const q = ((await trx.get(lotRef(l.id))).data() as { qty?: number } | undefined)?.qty ?? 0; const t = Math.min(need, q); if (t > 0) { takes.push({ id: l.id, to: q - t }); need -= t; } }
        else { const f = ((await trx.get(medRef(m.id))).data() as { floor?: number } | undefined)?.floor ?? 0; if (f < want) throw new Error('not-enough'); trx.update(medRef(m.id), { floor: f - want }); shelfNow = f - want; need = 0; }
        if (need > 0) throw new Error('not-enough');
        for (const t of takes) trx.update(lotRef(t.id), { qty: t.to });
        const to = cur.settled + want;
        trx.update(advanceRef(id), { settled: to, open: to < cur.qty, ...(to >= cur.qty ? { closedBy: userName(), closedTs: Date.now(), closedNote: a.lender ? 'คืนครบแล้ว' : 'คืนของแล้ว ' + nf(want) } : {}) });
        trx.set(row(0), { type: 'count', name: m.name, medId: m.id, qty: -want, unit: m.unit, reason: RETURN_LOAN_REASON, note: RETURN_LOAN + ' · ' + whose + (a.lender ? '' : cameNote(a.ts)), loc: stage ? 'substock' : 'floor', by: userName(), ts: Date.now() } satisfies Omit<import('../types').Tx, 'id'>);
      }, () => undefined);
      if (shelfNow != null) void trimShelf.current([{ id: m.id, took: 0, after: shelfNow }]);
      if (!a.lender) void correctOnRound.current(m.id, -want, a.ts); // not with us any more: still to come, as far as the requisition goes
      toast('คืนของแล้ว · ' + a.name + ' ' + nf(want) + ' ' + a.unit + (want < left ? ' · ยังค้างคืน ' + nf(left - want) : ''));
      void refreshAdvances();
    } catch (e) {
      const why = (e as Error)?.message;
      if (why === 'advance-gone' || why === 'not-enough') { toast(why === 'not-enough' ? 'ยอดใน' + place + 'เปลี่ยนไปแล้ว ลองใหม่อีกครั้ง' : 'รายการนี้ถูกบันทึกจากเครื่องอื่นแล้ว'); void refreshAdvances(); } else toastErr(e, 'คืนของไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [state.advances, state.meds, sub, confirmAsync, promptAsync, bookOnce, userName, refreshAdvances, toast, toastErr, guardOnce]);

  /** Everything received under this slip number on any device and not cancelled since, and the earlier goods it was set against. Found by the number itself, so half a
   * slip shows as half a slip. `mine`: rows of the receipt on this screen, which do not count. `ever`: every row the slip has had, cancelled and one's own as well. */
  const slipReceipts = useCallback(async (recvNo: string, mine?: ReadonlySet<string>): Promise<{ rows: Tx[]; settled: Advance[]; ever: Tx[] }> => {
    const no = recvNo.trim(); if (!no) return { rows: [], settled: [], ever: [] };
    const label = recvNoLabel(no) + ' ·';
    const [found, settled] = await Promise.all([withTimeout(fetchTxsByNotePrefix(label)), mine ? [] : withTimeout(fetchSettledBySlip(no)).then((l) => l.map((a) => ({ ...a, settled: unitsOnSlip(a, no) })))]);
    const ever = found.filter((t) => t.type === 'receive_from_central' && !!t.note?.startsWith(label)), all = ever.filter((t) => !mine?.has(t.id));
    if (!all.length) return { rows: [], settled, ever };
    const gone = cancelledMoveIds([...found, ...stateForUpdateRef.current.txs, ...(await withTimeout(fetchTxsByIds(all.map((t) => t.id + 'x'))))], isReversalReason);
    return { rows: all.filter((t) => !gone.has(t.id)).sort((a, b) => b.ts - a.ts), settled, ever };
  }, []);

  /** The full rows of these entries — staff, note, lot — which the packed history leaves out. What is on this device already is not read again. */
  const fetchFullRows = useCallback(async (ids: readonly string[]): Promise<Tx[]> => {
    const here = new Map(stateForUpdateRef.current.txs.map((t) => [t.id, t])), far = ids.filter((id) => !here.has(id));
    return [...ids.flatMap((id) => here.get(id) ?? []), ...(far.length ? await withTimeout(fetchTxsByIds(far), 30000) : [])];
  }, []);
  /** Everything entered since then: from the live list where it reaches back that far, otherwise from the packed history. Throws when that cannot be reached. */
  const rowsSince = useCallback(async (since: number): Promise<readonly CountRow[]> => {
    const live = stateForUpdateRef.current.txs;
    if (live.length && (live.length < 300 || live.some((t) => t.ts <= since))) return live;
    const rows = await withTimeout(loadTxRows(since), 30000), have = new Set(rows.map((r) => r.id));
    return [...rows, ...stateForUpdateRef.current.txs.filter((t) => !have.has(t.id))];
  }, []);
  /** Asks about lines nobody has looked at yet whose drug was counted when the goods may already have been there, and hands the lines back with the answer. Null: do not save. */
  const askCounted = useCallback(async (items: RecvItem[]): Promise<RecvItem[] | null> => {
    const now = Date.now(), live = stateForUpdateRef.current;
    const drugs = [...new Set(items.filter((it) => it.qty > 0 && it.counted === undefined).map((it) => it.medId))].flatMap((medId) => {
      const m = live.meds.find((x) => x.id === medId); if (!m) return [];
      const mine = items.filter((it) => it.medId === medId && it.counted === undefined), slipDate = mine.map((it) => it.slipDate).find(Boolean), from = countedFrom(slipDate, now), loc = usesSubstock(m) ? 'substock' as const : 'floor' as const;
      const seen = Math.max((loc === 'substock' ? m.lastSubCountTs : m.lastCountTs) ?? 0, ...live.txs.filter((t) => t.type === 'count' && t.medId === medId).map((t) => t.ts));
      return seen >= from ? [{ m, loc, slipDate, from, qty: mine.reduce((n, it) => n + it.qty, 0) }] : [];
    });
    if (!drugs.length) return items;
    const rows = await rowsSince(Math.min(...drugs.map((d) => d.from))).catch(() => live.txs); // out of reach: what this device has is better than not asking
    const gone = undoneIn(rows);
    const asks = drugs.flatMap((d) => { const c = countedBefore(rows, { medId: d.m.id, loc: d.loc, qty: d.qty, slipDate: d.slipDate, now }, gone); return c ? [{ ...d, c }] : []; });
    if (!asks.length) return items;
    const put = (l: RecvItem[], ids: ReadonlySet<string>, counted: boolean) => l.map((it) => (ids.has(it.medId) && it.counted === undefined ? { ...it, counted } : it));
    const ask = (l: typeof asks) => chooseAsync('⚠ ของที่กำลังรับ ถูกนับรวมไปแล้วหรือยัง?\n' + l.map(({ m, loc, c, qty }) => '• ' + m.name + ': นับ' + (loc === 'substock' ? ' substock ' : 'หน้างาน') + 'เมื่อ ' + thDate(c.ts) + ' ' + hhmmBkk(c.ts) + ' น. ' + (c.found > 0 ? 'ได้เพิ่ม ' + nf(c.found) + ' ' + m.unit : 'ไม่พบของเกิน') + ' · กำลังรับ ' + nf(qty)).join('\n')
      + '\nถ้าตอนนับมีของชุดนี้อยู่แล้ว แอปจะเก็บการรับไว้เป็นหลักฐาน แต่ไม่บวกยอดซ้ำ', ['นับรวมไว้แล้ว — ไม่บวกยอดซ้ำ', 'ของเพิ่งมาหลังนับ — บวกเข้าตามปกติ', ...(l.length > 1 ? ['แต่ละตัวไม่เหมือนกัน — ถามทีละตัว'] : [])]);
    const all = await ask(asks); if (all === null) return null;
    if (all < 2) return put(items, new Set(asks.map((a) => a.m.id as string)), all === 0);
    let out = items;
    for (const a of asks) { const one = await ask([a]); if (one === null) return null; out = put(out, new Set([a.m.id as string]), one === 0); }
    return out;
  }, [rowsSince, chooseAsync]);

  const cancelReceivePick = useCallback(() => {
    patch({ recvMed: null, recvSearch: '', recvLot: '', recvExp: '', recvQty: '' });
  }, [patch]);

  const setRecvKind = useCallback((recvKind: RecvKind) => patch({ recvKind }), [patch]);
  const setRecvLender = useCallback((recvLender: string) => patch({ recvLender }), [patch]);
  const removeRecvItem = useCallback((i: number) => patch((st) => { const recvItems = st.recvItems.filter((_, j) => j !== i); return { recvItems, ...kindAfter(recvItems) }; }), [patch]);

  // Records what was just RECEIVED against the latest printed requisition (whRequestRounds/{category}.lines.<med>.receivedQty += qty) so
  // "ขอ 500 · รับ 300 · ค้าง 200" is exact. Only drugs that are on that round (qty > 0) are touched; a receive that has nothing to do with a
  // requisition, or any failure here, never blocks or fails the receive itself (the stock is already booked).
  // One after the other: a receipt cancelled while it was still being noted (slow wifi) took nothing off, and the note that came after it stayed for good.
  const roundNotes = useRef<Promise<void>>(Promise.resolve());
  const inTurn = useCallback((job: () => Promise<void>) => (roundNotes.current = roundNotes.current.then(job, job)), []);
  const noteReceiptsAgainstRounds = useCallback((items: { medId: string; qty: number }[]) => inTurn(async () => {
    try {
      const byCat = new Map<ReqCategory, Map<string, number>>();
      for (const it of items) {
        const m = state.meds.find((x) => x.id === it.medId);
        if (!m || !(it.qty > 0) || !/^[A-Za-z0-9]+$/.test(it.medId)) continue;
        const cat = reqCategoryOf(m);
        if (!cat) continue; // a drug with no requisition category is never on a printed round
        const mm = byCat.get(cat) ?? new Map<string, number>();
        mm.set(it.medId, (mm.get(it.medId) ?? 0) + it.qty);
        byCat.set(cat, mm);
      }
      await Promise.all([...byCat].map(async ([cat, qtys]) => {
       try { // one category that fails must not leave the others showing goods as still owed
        const snap = await sendOnce(() => withTimeout(getDoc(whRequestRoundRef(cat))));
        if (!snap.exists()) return;
        const r = snap.data() as WhRequestRound;
        const upd: Record<string, unknown> = {};
        for (const [medId, q] of qtys) {
          const line = r.lines?.[medId];
          if (line && line.qty > 0) upd['lines.' + medId + '.receivedQty'] = increment(q);
        }
        if (Object.keys(upd).length) {
          // the FIRST receipt of this round also stamps when it arrived → delivery lead time = this − printedAt (see whLeadStatsOf)
          if (typeof r.firstReceivedAt !== 'number') upd['firstReceivedAt'] = Date.now();
          await withTimeout(updateDoc(whRequestRoundRef(cat), upd));
        }
       } catch { /* the stock is booked; only "ค้างส่ง" stays too high until the next requisition */ }
      }));
      patch({ whRequestedFetchedAt: null }); // next Home/Receive visit re-reads the rounds
    } catch { /* non-critical */ }
  }), [state.meds, patch, inTurn]);

  const medPricesCache = useRef<{ at: number; rows: MedPrices[] } | null>(null);
  /** Prices are written after the stock, on their own: a receipt must never fail over them. What could not be written waits on this device for the next try. */
  const savePrices = useCallback(async (rows: readonly (readonly [RecvItem, string, number])[]) => {
    const today = isoDate(Date.now());
    const lines: PriceLine[] = rows.flatMap(([it, t, q]) => (it.price && it.price.p > 0 && it.advance === undefined ? [{
      medId: it.medId, name: it.name, unit: it.unit,
      point: { t, d: it.slipDate || today, ...(it.no ? { no: it.no } : {}), p: it.price.p, k: it.price.k, q, ...(it.company ? { c: it.company } : {}), ...(it.lotNo ? { lot: it.lotNo } : {}), ...(it.exp != null ? { e: isoDate(it.exp) } : {}) },
    }] : []));
    const waiting = readPriceQueue();
    if (!lines.length && !waiting.length) return;
    const all = [...waiting, ...lines];
    writePriceQueue(all);
    try { for (let i = 0; i < all.length; i += 200) await withTimeout(addPricePoints(all.slice(i, i + 200))); const done = new Set(all.map((x) => JSON.stringify(x))); writePriceQueue(readPriceQueue().filter((x) => !done.has(JSON.stringify(x)))); medPricesCache.current = null; } catch { /* stays in the queue */ }
  }, []);
  useEffect(() => { if (state.dbReady && state.authStatus === 'signedIn' && readPriceQueue().length) void savePrices([]); }, [state.dbReady, state.authStatus, savePrices]);
  /** Every drug's price history, read once and kept until a receipt adds to it. */
  const loadMedPrices = useCallback(async (): Promise<MedPrices[]> => {
    const kept = medPricesCache.current;
    if (kept && Date.now() - kept.at < 10 * 60000) return kept.rows;
    const rows = await withTimeout(fetchMedPrices());
    medPricesCache.current = { at: Date.now(), rows };
    return rows;
  }, []);

  /** Rows this device has booked since it was opened, so that finishing a half-booked slip is not taken for receiving it twice. */
  const ownReceiptsRef = useRef(new Set<string>());
  /** Received: out of the list with those lines (and only those — more may have been added meanwhile), then the summary, unless somebody already moved on to another screen. */
  const receiveDone = useCallback((from: Screen, booked: ReadonlySet<string>, rows: AppState['doneRows'], note: string, stay: boolean) => {
    const moved = screenNow.current !== from, quiet = moved || stay;
    setState((st) => {
      const recvItems = st.recvItems.filter((it) => !it.rid || !booked.has(it.rid)), next = { ...st, recvItems, recvNo: recvItems.length ? st.recvNo : '', ...kindAfter(recvItems) };
      return quiet ? next : { ...next, screen: 'done', navStack: pushNav(st.navStack, st.screen), doneKind: 'receive', doneRows: rows, doneNote: note };
    });
    if (quiet) toast('รับเข้าสำเร็จ · ' + note);
  }, [toast]);

  /** Saves the receipt. `only`: the lines of a slip received straight from its card — they pass through the list (which survives a closed app) but wait for nobody there.
   * `sent`: every question is answered and the lines are safe on this device. `stay`: another slip is waiting, so no summary screen yet. True when all of it is saved. */
  const commitReceive = useCallback(guardOnce('receive', async (only?: RecvItem[] | unknown, { stay, sent, ask }: { stay?: boolean; sent?: () => void; ask?: boolean } = {}): Promise<boolean> => {
    // Every role receives from the central warehouse directly (short-staffed, no one to wait on for approval). The pending-approval path below, and
    // approvePendingReceive/rejectPendingReceive, are left in place: a request from before this change still gets its approve/reject, and the mechanism is there
    // again with a one-line change if staffing recovers.
    const approve = true as boolean;
    const direct = Array.isArray(only); // the button of the receive screen hands over its click event
    let items = direct ? only : state.recvItems;
    const from = screenNow.current;
    if (!items.length) return false;
    const listed = items;
    if (!direct && items.some(isTyped)) {
      const kind = state.recvKind, lender = cleanLender(state.recvLender);
      if (!kind) { toast('เลือกประเภทการรับเข้าก่อน — ผ่านตรวจรับแล้ว ยังไม่ผ่าน หรือยืมจาก รพ.อื่น'); return false; }
      if (kind === 'loan' && !lender) { toast('ใส่ชื่อโรงพยาบาลที่ให้ยืมก่อน'); return false; }
      items = items.map((it) => (isTyped(it) ? asKind(it, kind, state.recvNo, lender) : it));
    }
    const incoming = items.filter((it) => it.qty > 0); // a line fully covered by an advance brings nothing new
    // Bug fix (data integrity): recvItems is purely local state, never reflected in Firestore
    // until this commit — nothing stops the med from being deleted (by someone else, another
    // device) in the gap between adding it here and confirming. Without this check, the
    // `m && !usesSubstock(m)` test below is FALSE for a deleted med (m is undefined), which
    // falls into the substock branch and creates a real lots doc + receive_from_central tx
    // pointing at a medId that no longer exists in `meds` — an orphaned "phantom stock" entry
    // invisible to FEFO pickers and every substock-balance view, with no error shown to the
    // user at all. Same pre-write guard commitTransfer already has for its cart.
    const missingMed = items.some((it) => !state.meds.find((x) => x.id === it.medId));
    if (missingMed) { toast('มีรายการที่ถูกลบออกจากระบบไปแล้ว — กลับไปลบรายการนั้นออกจากรายการรับเข้าก่อน'); return false; }
    // Live finding (22 Dec 2026): one drug was received as 20 and, 33 seconds later on a second bill, as 200 — the first was most likely a typo and both
    // stood. Of 40 receives in ten days that was the only drug saved twice on one day, so asking costs next to nothing.
    const cancelledMoves = cancelledMoveIds(state.txs, isReversalReason);
    const todayIso = isoDate(Date.now());
    const matched = new Set(items.filter((it) => it.settle).map((it) => it.medId)); // already asked and answered against the earlier goods
    // Lines sent before whose answer was lost, and what got through of that same receipt: not "received already". A receipt that was finished is — also when it was this
    // very device a minute ago, which is how one drug came in as 20 and then as 200.
    const sentBefore = items.flatMap((it) => (it.rid ? [it.rid] : [])), own = new Set([...sentBefore, ...(sentBefore.length ? ownReceiptsRef.current : [])]);
    // The slip was checked when it was attached; counting the boxes takes half an hour, and a colleague may have booked the same slip meanwhile.
    const everOf = new Map<string, Tx[]>(); // what each slip has had booked so far; a slip that could not be looked up is not in here
    for (const no of new Set(incoming.flatMap((it) => (it.no ? [it.no] : [])))) {
      const found = await slipReceipts(no, own).catch(() => null);
      if (found) everOf.set(no, found.ever);
      const lines = incoming.filter((it) => it.no === no && it.again !== true && it.advance === undefined), known = Math.max(0, ...lines.map((it) => (typeof it.again === 'number' ? it.again : 0)));
      const rows = (lines.length && found?.rows) || [];
      if (rows.length > known && !(await confirmAsync('⚠ ใบเบิก ' + no + ' ถูกรับเข้าไปแล้ว ระหว่างที่เปิดหน้านี้ค้างไว้ (โดย ' + rows[0]!.by + ')\nถ้ารับอีก ยอดอาจซ้ำ (' + nf(lines.length) + ' รายการ)\nกด “ยกเลิก” แล้ว' + (direct ? 'ดูที่การ์ดใบเบิกว่าเหลือรายการไหน' : 'ลบรายการออกจากใบรับ') + ' · กด “ยืนยัน” เฉพาะเมื่อคลังส่งของตามใบนี้มาอีกรอบจริง'))) return false;
      if (rows.length) for (const it of lines) matched.add(it.medId); // asked about already, here or on the slip's card
    }
    const again = [...new Set(incoming.map((it) => it.medId))].filter((id) => !matched.has(id)).flatMap((medId) => {
      const before = state.txs.filter((t) => t.type === 'receive_from_central' && t.medId === medId && receivedOf(t) > 0 && isoDate(t.ts) === todayIso && !cancelledMoves.has(t.id) && !own.has(t.id));
      if (!before.length) return [];
      const it = incoming.find((x) => x.medId === medId)!;
      const last = before.reduce((a, b) => (b.ts > a.ts ? b : a));
      return ['• ' + it.name + ': รับแล้ว ' + nf(before.reduce((a, t) => a + receivedOf(t), 0)) + ' ' + it.unit + ' (ล่าสุด ' + new Date(last.ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }) + ' น. โดย ' + last.by + ') · กำลังรับเพิ่ม ' + nf(items.filter((x) => x.medId === medId).reduce((a, x) => a + x.qty, 0))];
    });
    if (!ask && again.length && !(await confirmAsync('⚠ วันนี้รับยานี้เข้าไปแล้ว — ของมาเพิ่มจริงหรือบันทึกซ้ำ?\n' + again.join('\n') + '\nถ้าครั้งก่อนลงผิด กด “ยกเลิก” แล้วยกเลิกรายการเดิมที่ “รับเข้าล่าสุดของฉัน” ก่อน'))) return false;
    // The same for a paper slip typed in by hand: its number says it, whatever day it was. Only today's goods used to be looked at, so a slip that a colleague had
    // entered the day before went in a second time without a word. Asked per drug: one paper is often typed in several sittings.
    const typedNo = direct ? '' : state.recvNo.trim(), bare = typedNo ? [...new Set(incoming.filter((it) => !it.no && !matched.has(it.medId)).map((it) => it.medId))] : [];
    const under = bare.length ? (await slipReceipts(typedNo, own).catch(() => null))?.rows ?? [] : [];
    const sameSlip = bare.flatMap((medId) => {
      const rows = under.filter((t) => t.medId === medId && isoDate(t.ts) !== todayIso); if (!rows.length) return [];
      const it = incoming.find((x) => x.medId === medId)!;
      return ['• ' + it.name + ': รับแล้ว ' + nf(rows.reduce((a, t) => a + receivedOf(t), 0)) + ' ' + it.unit + ' เมื่อ ' + thDate(rows[0]!.ts) + ' โดย ' + rows[0]!.by];
    });
    if (!ask && sameSlip.length && !(await confirmAsync('⚠ ' + recvNoLabel(typedNo) + ' เคยรับยานี้เข้าไปแล้ว — ถ้ารับอีก ยอดอาจซ้ำ\n' + sameSlip.join('\n')))) return false;
    const original = items, asked = await askCounted(items);
    if (!asked) return false;
    items = asked;
    // Typed by hand from a paper slip while an advance of the same drug is still open: the one way left to book it twice.
    const waiting = [...new Set(incoming.filter((it) => !it.settle && it.advance === undefined && !it.src).map((it) => it.medId))].flatMap((id) => { const n = (state.advances ?? []).filter((a) => a.medId === id && !a.lender).reduce((x, a) => x + a.qty - a.settled, 0); return n > 0 ? ['• ' + incoming.find((x) => x.medId === id)!.name + ': รับล่วงหน้าไว้แล้ว ' + nf(n)] : []; });
    if (!ask && waiting.length && !(await confirmAsync('⚠ ยานี้รับล่วงหน้าไว้แล้ว ยังรอใบจริง\n' + waiting.join('\n') + '\nถ้าใบนี้คือของชุดเดิม ให้ยกเลิก แล้วแนบไฟล์ใบเบิกให้แอปหัก หรือปิดรายการในการ์ด “รอใบจริง”\nของที่กำลังรับเป็นของใหม่จริงใช่ไหม?'))) return false;
    if (ask && !(await askSave({ ...receiveReview(items, state.meds, (id) => subQty(state, id)), warn: [
      ...again.map((x) => 'วันนี้รับยานี้เข้าไปแล้ว ของมาเพิ่มจริงหรือบันทึกซ้ำ? ' + x.slice(2)),
      ...sameSlip.map((x) => recvNoLabel(typedNo) + ' เคยรับยานี้เข้าไปแล้ว ถ้ารับอีกยอดอาจซ้ำ — ' + x.slice(2)),
      ...waiting.map((x) => 'รับล่วงหน้าไว้แล้ว ยังรอใบจริง — ' + x.slice(2) + ' · ถ้าเป็นของชุดเดิม ให้กลับไปแนบไฟล์ใบเบิกให้แอปหัก'),
    ] }))) return false;
    const before = new Set([...listed, ...original, ...items]), fresh = new Set<string>(), used = new Set(items.flatMap((it) => (it.rid ? [it.rid] : [])));
    // Two devices with the same slip: while the first is still sending (seconds, on slow wifi) the look-up above finds nothing yet, and both used to book the whole
    // slip. A line of a slip has one name on every device — slip, drug, batch, and which time round — so whoever comes second finds it there.
    const named = new Set<string>(), taken = new Set<string>();
    const nameOf = (it: RecvItem): string | null => {
      const had = it.no ? everOf.get(it.no) : undefined; if (!had) return null;
      for (let n = had.filter((t) => t.medId === it.medId).length; ; n++) { const id = slipRowId(it.no!, it.medId, it.lotNo, it.exp, n); if (!used.has(id)) return id; }
    };
    items = items.map((it) => { if (it.rid) return it; const name = nameOf(it), rid = name ?? newKey(); used.add(rid); (name ? named : fresh).add(rid); return { ...it, rid }; });
    const total = items.length, mine = new Set(items.map((it) => it.rid!)), nos = [...new Set(items.flatMap((it) => (it.no ? [it.no] : [])))];
    const receiptNote = () => (nos.length === 1 ? 'ใบเบิก ' + nos[0]! + ' · ' : '') + nf(total - taken.size) + ' รายการ';
    /** The lines of this saving in the receipt, whatever else has been added to it meanwhile. */
    const keep = (now: RecvItem[]) => patch((st) => ({ recvItems: [...st.recvItems.filter((it) => !before.has(it) && !(it.rid && mine.has(it.rid))), ...now] }));
    keep(items); sent?.();
    const settledRows: AppState['doneRows'] = [];
    for (const it of items.filter((x) => (x.settle ?? 0) > 0)) {
      try { await settleAdvances(it, it.no ?? state.recvNo); }
      catch (e) {
        if ((e as Error)?.message === 'advance-gone') { toast('รายการรับล่วงหน้าของ ' + it.name + ' ถูกหักไปแล้วจากเครื่องอื่น — ลบบรรทัดนี้แล้วแนบไฟล์ใหม่'); void refreshAdvances(); }
        else toastErr(e, 'หักยอดรับล่วงหน้าของ ' + it.name + ' ไม่สำเร็จ ลองกดบันทึกอีกครั้ง');
        return false;
      }
      void savePrices([[it, '', it.settle!]]); // the goods came earlier; their price came with this slip
      settledRows.push({ name: it.name, sub: 'หักจากที่รับล่วงหน้า · lot ' + lotLabel(it.lotNo) + ' · exp ' + expLabel(it.exp), qty: nf(it.settle!) + ' ' + it.unit, medId: asMedId(it.medId), still: true });
      // Written down at once, so pressing save again after a dropped connection does not settle the line a second time.
      const { settle: _done, ...rest } = it; void _done;
      items = items.flatMap((x) => (x === it ? (it.qty > 0 ? [rest] : []) : [x]));
      keep(items);
    }
    if (!items.length) {
      hapticSuccess(); void refreshAdvances();
      receiveDone(from, new Set(), settledRows, receiptNote(), !!stay);
      return true;
    }
    const slip = (it: RecvItem) => recvNoLabel(it.no ?? (direct ? '' : state.recvNo));
    if (!approve) {
      // Structured pending record per item — carries the actual medId/lot/exp/qty needed to create real stock later. A pharmacist/admin approves each one from the
      // "รออนุมัติ" list on this same screen (or rejects it with a reason); nothing here touches meds/lots stock until that happens.
      try {
        const batch = writeBatch(db);
        items.forEach((it) => {
          batch.set(newPendingReceiveRef(), {
            recvNo: it.no ?? state.recvNo, medId: it.medId, name: it.name, unit: it.unit,
            ...(it.lotNo ? { lotNo: it.lotNo } : {}), ...(it.exp != null ? { exp: it.exp } : {}),
            qty: it.qty, requestedBy: userName(), requestedByUid: state.myUid, status: 'pending', ts: Date.now(),
          });
        });
        await withTimeout(batch.commit());
        await logAudit({ type: 'receive_pending', note: recvNoLabel(state.recvNo) + ' · ' + items.length + ' รายการ — รออนุมัติ' });
        hapticSuccess();
        setState((st) => ({
          ...st, screen: 'done', navStack: pushNav(st.navStack, st.screen), doneKind: 'recvPending', doneNote: '',
          doneRows: items.map((it) => ({ name: it.name, sub: 'lot ' + lotLabel(it.lotNo) + ' · exp ' + expLabel(it.exp), qty: nf(it.qty) + ' ' + it.unit, medId: asMedId(it.medId) })),
          recvItems: [], recvNo: '',
        }));
        return true;
      } catch (e) { toastErr(e, 'บันทึกใบรับไม่สำเร็จ ลองใหม่อีกครั้ง'); return false; }
    }
    // Lines that have landed. A partial failure takes exactly these out of the list, so pressing save again sends only what is missing.
    const booked: RecvItem[] = [];
    const at = Date.now(); // one receipt, one time: its rows stay together in every list
    const newAdvance = (it: RecvItem) => ({ medId: it.medId, name: it.name, unit: it.unit, qty: it.qty, settled: 0, open: true, slip: it.advance || (it.no ?? state.recvNo).trim(), lotNo: it.lotNo ?? '', txId: it.rid!, ts: at, by: userName(), ...(it.lender ? { lender: it.lender } : {}) });
    const lotKey = (it: RecvItem) => it.medId + '|' + (it.lotNo ?? '') + '|' + (it.exp ?? '');
    /** Some lines in one step. The web SDK sends one commit at a time, so a slip of 70 lines saved line by line took 70 round trips (33 seconds on slow wifi, measured);
     * about twenty lines share one now. Each line finds its own row first (`rid`), so sending it again after a lost answer books nothing twice. */
    const book = (part: readonly RecvItem[]) => {
      let untouched = part.every((it) => fresh.has(it.rid!)); // never sent before: nothing to look for the first time round
      return sendOnce(() => runTx(async (trx) => {
        const first = untouched; untouched = false;
        const ids = [...new Set(part.map((it) => it.medId))];
        // The same batch still standing in substock gets the goods added; the live list says which, the transaction reads it again. A lot that ran out is never revived.
        const lotOf = new Map<string, string>();
        for (const it of part) { const l = stateForUpdateRef.current.lots.find((x) => x.medId === it.medId && (x.lotNo ?? '') === (it.lotNo ?? '') && (x.exp ?? null) === (it.exp ?? null) && x.qty > 0); if (l) lotOf.set(lotKey(it), l.id); }
        // What a count found has no lot of its own; the slip that comes for it later knows which one it was.
        const looseOf = new Map(part.flatMap((it) => { const l = it.counted && (it.lotNo || it.exp != null) ? stateForUpdateRef.current.lots.find((x) => x.medId === it.medId && x.lotNo === COUNT_LOT && x.qty > 0) : undefined; return l ? [[it.medId, l.id as string] as const] : []; }));
        const lotIds = [...new Set([...lotOf.values(), ...looseOf.values()])];
        const [seen, medSnaps, lotSnaps] = await Promise.all([Promise.all(first ? [] : part.map((it) => trx.get(txRef(it.rid!)))), Promise.all(ids.map((id) => trx.get(medRef(id)))), Promise.all(lotIds.map((id) => trx.get(lotRef(id))))]);
        const add = part.filter((it, k) => { const row = seen[k]; if (!row?.exists()) return true; if (named.has(it.rid!) && (row.data() as { ts?: number }).ts !== at) taken.add(it.rid!); return false; });
        if (!add.length) return;
        const liveMeds = new Map(ids.map((id, k) => [id, medSnaps[k]!.exists() ? (medSnaps[k]!.data() as { code?: string; noSubstock?: boolean; packSize?: number; floor?: number }) : null]));
        const gone = add.find((it) => !liveMeds.get(it.medId)); if (gone) throw new Error('med-gone'); // deleted by another device a moment ago: no stock for a drug that is not there
        const inLot = new Map(lotIds.map((id, k) => [id, (lotSnaps[k]!.data() as { qty?: number } | undefined)?.qty ?? 0])), standing = new Set(lotIds.filter((id) => inLot.get(id)! > 0)), loose = new Set<string>();
        const floorAdd = new Map<string, number>(), lotAdd = new Map<string, { it: RecvItem; qty: number }>(), shelf = new Map<string, { it: RecvItem; qty: number }>();
        for (const it of add) {
          const m = liveMeds.get(it.medId)!, toFloor = !!m.noSubstock, box = m.packSize ? boxBreakdownLabel({ packSize: m.packSize, unit: it.unit }, it.qty) : undefined;
          if (it.counted) {
            // counted already: the total stays. Substock: out of the lot the count made, into the real one. Shelf: the batch is watched for what stands there without one.
            const from = looseOf.get(it.medId), onShelf = () => stateForUpdateRef.current.floorLots.reduce((n, l) => n + (l.medId === it.medId ? l.qty : 0), 0) + [...shelf.values()].reduce((n, x) => n + (x.it.medId === it.medId ? x.qty : 0), 0);
            const move = Math.min(it.qty, toFloor ? Math.max(0, (m.floor ?? 0) - onShelf()) : from ? Math.max(0, inLot.get(from)!) : 0);
            if (move > 0 && toFloor && it.exp != null) { const id = floorLotDocId(asMedId(it.medId), it.lotNo, it.exp); shelf.set(id, { it, qty: (shelf.get(id)?.qty ?? 0) + move }); }
            if (move > 0 && !toFloor) { inLot.set(from!, inLot.get(from!)! - move); loose.add(from!); lotAdd.set(lotKey(it), { it, qty: (lotAdd.get(lotKey(it))?.qty ?? 0) + move }); }
          } else if (toFloor) {
            floorAdd.set(it.medId, (floorAdd.get(it.medId) ?? 0) + it.qty);
            if (it.exp != null) { const id = floorLotDocId(asMedId(it.medId), it.lotNo, it.exp); shelf.set(id, { it, qty: (shelf.get(id)?.qty ?? 0) + it.qty }); }
          } else lotAdd.set(lotKey(it), { it, qty: (lotAdd.get(lotKey(it))?.qty ?? 0) + it.qty });
          if (it.advance !== undefined) trx.set(advanceRef(it.rid!), newAdvance(it));
          trx.set(txRef(it.rid!), {
            type: 'receive_from_central', name: it.name, medId: it.medId, qty: it.counted ? 0 : it.qty, ...(it.counted ? { reportedQty: it.qty } : {}), ...(it.counted || it.lender ? { reason: [it.counted && COUNTED_IN_REASON, it.lender && loanText(it.lender)].filter(Boolean).join(' · ') } : {}), unit: it.unit, from: it.lender || 'คลังยาใหญ่', to: toFloor ? 'floor' : 'substock',
            note: slip(it) + ' · lot ' + lotLabel(it.lotNo) + ' exp ' + expLabel(it.exp) + (box ? ' · ' + box : '') + (it.src ? ' · ' + it.src : '') + (it.slipDate && it.slipDate !== todayIso ? ' · ใบลงวันที่ ' + thDate(Date.parse(it.slipDate)) : '') + (it.lender ? ' · ' + loanText(it.lender) : it.advance !== undefined ? ' · ' + WAITING_NOTE : '') + (it.counted ? ' — ของ ' + nf(it.qty) + ' ' + it.unit + ' นับรวมไว้แล้ว ยอดไม่เปลี่ยน' : toFloor ? ' — ไม่มี substock ขึ้นหน้างานทันที' : ''), by: userName(), ts: at,
          });
        }
        for (const [id, x] of shelf) trx.set(floorLotRef(id as FloorLotId), shelfLot(x.it.medId, x.it.lotNo, x.it.exp!, x.qty), { merge: true });
        for (const [id, q] of floorAdd) trx.update(medRef(id), { floor: increment(q) });
        for (const id of loose) trx.update(lotRef(id), { qty: inLot.get(id)! });
        for (const [k, x] of lotAdd) {
          const old = lotOf.get(k);
          if (old && standing.has(old)) { trx.update(lotRef(old), { qty: increment(x.qty) }); continue; }
          const nr = newLotRef(); // a field written as undefined is refused, so a blank lot or expiry is left out
          trx.set(nr, { code: genLotCode(liveMeds.get(x.it.medId)!.code, asMedId(x.it.medId), nr.id), medId: x.it.medId, ...(x.it.lotNo ? { lotNo: x.it.lotNo } : {}), ...(x.it.exp != null ? { exp: x.it.exp } : {}), qty: x.qty, loc: 'ชั้น bulk' });
        }
      }), netWaiting);
    };
    const landed = (part: readonly RecvItem[]) => { booked.push(...part); part.forEach((it) => { if (!taken.has(it.rid!)) ownReceiptsRef.current.add(it.rid!); }); patch({ recvProgress: { done: booked.length, total: items.length } }); };
    patch({ recvProgress: { done: 0, total: items.length } });
    const failed: { name: string; e: unknown }[] = [];
    await Promise.allSettled(inParts(items, (it) => it.medId, LINES_PER_COMMIT).map(async (part) => {
      try { await book(part); landed(part); return; }
      catch (e) { part.forEach((it) => fresh.delete(it.rid!)); if (isLost(e) || new Set(part.map((it) => it.medId)).size === 1) { failed.push({ name: part[0]!.name, e }); return; } }
      // Refused as a whole: one bad line must not keep the others out, so each drug goes by itself.
      for (const alone of inParts(part, (it) => it.medId, 1)) { try { await book(alone); landed(alone); } catch (e) { failed.push({ name: alone[0]!.name, e }); if (isLost(e)) return; } }
    }));
    patch({ recvProgress: null });
    if (!failed.length) ownReceiptsRef.current.clear();
    const own1 = booked.filter((it) => !taken.has(it.rid!)); // the other device has noted its own
    void savePrices(own1.map((it) => [it, it.rid!, it.qty] as const));
    void noteReceiptsAgainstRounds(own1.filter((it) => !it.lender).map((it) => ({ medId: it.medId, qty: it.qty })));
    if (settledRows.length || items.some((it) => it.advance !== undefined)) void refreshAdvances();
    const done = new Set(booked.map((it) => it.rid!));
    if (failed.length) {
      if (booked.length) setState((st) => ({ ...st, recvItems: st.recvItems.filter((it) => !it.rid || !done.has(it.rid)) }));
      const saved = booked.length ? ' — รับเข้าแล้ว ' + nf(booked.length) + ' รายการ เหลือในใบรับ ' + nf(items.length - booked.length) + ' รายการ กดบันทึกอีกครั้งจะส่งเฉพาะที่เหลือ' : '';
      const { name, e } = failed.find((f) => !isLost(f.e)) ?? failed[0]!;
      if ((e as Error)?.message === 'med-gone') { hapticError(); toast('มีรายการที่ถูกลบออกจากระบบไปแล้ว — กลับไปลบรายการนั้นออกจากรายการรับเข้าก่อน (ยา: ' + name + ')' + saved); }
      else toastErr(e, 'บันทึกใบรับไม่สำเร็จ (ยา: ' + name + ')' + (saved || ' ลองใหม่อีกครั้ง'));
      return false;
    }
    if (taken.size) toast('อีกเครื่องรับเข้าใบเบิก ' + nos.join(', ') + ' อยู่พร้อมกัน — ' + (own1.length ? nf(taken.size) + ' รายการเข้าไปแล้วจากเครื่องนั้น' : 'เข้าไปแล้วทั้ง ' + nf(taken.size) + ' รายการ') + ' เครื่องนี้ไม่ลงซ้ำ');
    if (taken.size && !own1.length && !settledRows.length) { patch((st) => { const left = st.recvItems.filter((it) => !it.rid || !done.has(it.rid)); return { recvItems: left, recvNo: left.length ? st.recvNo : '', ...kindAfter(left) }; }); return true; }
    hapticSuccess();
    receiveDone(from, done, [...settledRows, ...items.filter((it) => !taken.has(it.rid!)).map((it) => ({ name: it.name, sub: (it.counted ? 'นับรวมไว้แล้ว ยอดไม่เปลี่ยน · ' : '') + 'lot ' + lotLabel(it.lotNo) + ' · exp ' + expLabel(it.exp), qty: nf(it.qty) + ' ' + it.unit, medId: asMedId(it.medId), ...(it.counted ? { still: true } : {}) }))], receiptNote(), !!stay);
    return true;
  }), [state.recvItems, state.recvKind, state.recvLender, state.recvNo, state.myUid, state.meds, state.lots, state.txs, userName, toastErr, logAudit, guardOnce, runTx, askCounted, noteReceiptsAgainstRounds, savePrices, slipReceipts, netWaiting, state.advances, settleAdvances, refreshAdvances, confirmAsync, patch, toast, receiveDone]);

  /** A slip straight from its card into stock. `sent` is called once every question is answered and the lines are safe, so the card can go. */
  const receiveSlip = useCallback(async (lines: readonly RecvLine[], opts: { stay?: boolean; sent?: () => void; ask?: boolean } = {}): Promise<boolean> => {
    const items = await checkLines(lines, 'รับตามไฟล์ใบเบิก');
    return !!items && !!(await commitReceive(items, opts));
  }, [checkLines, commitReceive]);

  // Approve a pending receive — creates the real lot + receive_from_central tx, exactly
  // what the immediate (pharm/admin) receive path does. Wrapped in a transaction so two
  // people approving the same request at once can't both create the stock twice: the
  // second one sees status is no longer 'pending' and aborts cleanly.
  const approvePendingReceive = useCallback(guardOnce('approveReceive', async (id: string) => {
    if (!canApproveReceive) return;
    let approved: { medId: string; qty: number } | null = null;
    const at = Date.now(); // resolved at exactly `at` = by this very press, whose answer was lost
    try {
      await sendOnce(() => runTx(async (trx) => {
        const ref = pendingReceiveRef(id);
        const snap = await trx.get(ref);
        const pr = snap.data() as PendingReceive | undefined;
        if (pr && pr.status === 'approved' && pr.resolvedTs === at) return;
        if (!pr || pr.status !== 'pending') throw new Error('already-resolved');
        approved = { medId: pr.medId, qty: pr.qty }; // (re-assigned on a transaction retry)
        // Bug fix (data integrity): same class of bug as commitReceive above — a pending
        // request can sit for a while before anyone approves it, long enough for the med it
        // references to get deleted in the meantime. This used to read `m` from state.meds (the
        // client cache), which is falsy for a deleted med purely because it's missing from the
        // cache — but that check ran BEFORE this transaction, not inside it, so a delete landing
        // during the transaction's own retries wasn't caught: `trx.get()` here instead makes the
        // med doc part of this transaction's live read set, so Firestore retries (and then
        // correctly throws) if it's deleted concurrently, the same guarantee every other
        // transactional read in this file relies on.
        const mSnap = await trx.get(medRef(pr.medId));
        const m = mSnap.exists() ? (mSnap.data() as { code?: string; noSubstock?: boolean; packSize?: number }) : undefined;
        if (!m) throw new Error('missing-med');
        const boxLabel = m.packSize ? boxBreakdownLabel({ packSize: m.packSize, unit: pr.unit }, pr.qty) : undefined;
        if (m.noSubstock) {
          trx.update(medRef(pr.medId), { floor: increment(pr.qty) });
          if (pr.exp != null) trx.set(floorLotRef(floorLotDocId(asMedId(pr.medId), pr.lotNo, pr.exp)), shelfLot(pr.medId, pr.lotNo, pr.exp, pr.qty), { merge: true });
          trx.set(newTxRef(), {
            type: 'receive_from_central' as TxType, name: pr.name, medId: pr.medId, qty: pr.qty, unit: pr.unit, from: 'คลังยาใหญ่', to: 'floor',
            note: recvNoLabel(pr.recvNo) + ' · lot ' + lotLabel(pr.lotNo) + ' exp ' + expLabel(pr.exp) + (boxLabel ? ' · ' + boxLabel : '') + ' — ไม่มี substock ขึ้นหน้างานทันที — อนุมัติคำขอของ ' + pr.requestedBy, by: userName(), ts: Date.now(),
          });
        } else {
          // Bug fix (lot duplication): same fix as commitReceive's own — merge into an existing
          // ACTIVE lot with the same lotNo/exp for this med instead of always creating a new lot
          // doc for what's physically the same batch. Transactions can only trx.get() a ref
          // already known, not run a query, so the lookup runs untransacted right here (fresh on
          // every retry, same query-then-get workaround commitTransfer's FEFO lot lookup already
          // uses above) and only the one candidate doc it finds gets a proper trx.get() to
          // confirm it's still live before writing to it. fetchActiveLotsByMedId (not
          // fetchLotsByMedId) since the candidate search below already requires qty > 0 anyway
          // — see its own doc comment (lotsRepo.ts).
          const liveLotDocs = await fetchActiveLotsByMedId(pr.medId);
          const candidate = liveLotDocs.find((d) => { const l = d.data() as { lotNo?: string; exp?: number; qty?: number }; return l.lotNo === pr.lotNo && l.exp === pr.exp && (l.qty || 0) > 0; });
          let merged = false;
          if (candidate) {
            const lotSnap = await trx.get(lotRef(candidate.id));
            const existing = lotSnap.data() as { qty?: number } | undefined;
            if (existing && (existing.qty || 0) > 0) {
              trx.update(lotRef(candidate.id), { qty: increment(pr.qty) });
              merged = true;
            }
          }
          if (!merged) {
            const lotRef = newLotRef();
            // See commitReceive's identical "Bug fix" comment above — lotNo/exp are optional now,
            // so a blank one is left out of the doc rather than written as `undefined`.
            trx.set(lotRef, { code: genLotCode(m?.code, asMedId(pr.medId), lotRef.id), medId: pr.medId, ...(pr.lotNo ? { lotNo: pr.lotNo } : {}), ...(pr.exp != null ? { exp: pr.exp } : {}), qty: pr.qty, loc: 'ชั้น bulk' });
          }
          trx.set(newTxRef(), {
            type: 'receive_from_central' as TxType, name: pr.name, medId: pr.medId, qty: pr.qty, unit: pr.unit, from: 'คลังยาใหญ่', to: 'substock',
            note: recvNoLabel(pr.recvNo) + ' · lot ' + lotLabel(pr.lotNo) + ' exp ' + expLabel(pr.exp) + (boxLabel ? ' · ' + boxLabel : '') + ' — อนุมัติคำขอของ ' + pr.requestedBy, by: userName(), ts: Date.now(),
          });
        }
        trx.update(ref, { status: 'approved', resolvedBy: userName(), resolvedTs: at });
      }), netWaiting);
      // An approved pending receive is a real receipt too: count it against the latest requisition (same as a direct receive).
      if (approved) void noteReceiptsAgainstRounds([approved]);
      hapticSuccess();
      toast('อนุมัติรับเข้าแล้ว');
    } catch (e) {
      const msg = (e as Error)?.message || '';
      if (msg === 'already-resolved') { toast('รายการนี้ถูกอนุมัติหรือปฏิเสธไปแล้ว'); return; }
      if (msg === 'missing-med') { toast('ยาในคำขอนี้ถูกลบออกจากระบบไปแล้ว — อนุมัติไม่ได้ ให้ปฏิเสธคำขอนี้แทน'); return; }
      toastErr(e, 'อนุมัติไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [canApproveReceive, userName, toast, toastErr, guardOnce, noteReceiptsAgainstRounds, runTx, netWaiting]);

  const rejectPendingReceive = useCallback(guardOnce('rejectReceive', async (id: string, reason: string) => {
    if (!canApproveReceive) return;
    const pr = state.pendingReceives.find((r) => r.id === id);
    if (!pr) return;
    const at = Date.now(); // rejected at exactly `at` = by this very press
    try {
      await runTx(async (trx) => {
        const ref = pendingReceiveRef(id);
        const snap = await trx.get(ref);
        const cur = snap.data() as PendingReceive | undefined;
        if (!cur || cur.status !== 'pending') throw new Error('already-resolved');
        trx.update(ref, { status: 'rejected', resolvedBy: userName(), resolvedTs: at, rejectReason: reason || '—' });
      }, async (trx) => ((await trx.get(pendingReceiveRef(id))).data() as PendingReceive | undefined)?.resolvedTs === at);
      await logAudit({ type: 'receive_rejected', note: 'ปฏิเสธ' + recvNoLabel(pr.recvNo) + ' · ' + pr.name + ' ' + nf(pr.qty) + ' ' + pr.unit + ' (คำขอของ ' + pr.requestedBy + ') — เหตุผล: ' + (reason || '—') });
      toast('ปฏิเสธรายการแล้ว');
    } catch (e) {
      if ((e as Error)?.message === 'already-resolved') { toast('รายการนี้ถูกอนุมัติหรือปฏิเสธไปแล้ว'); return; }
      toastErr(e, 'ปฏิเสธไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [canApproveReceive, state.pendingReceives, userName, toast, toastErr, logAudit, guardOnce]);
  // ---------- adjust ----------
  // Bug fix (flow friction): re-tapping the already-active type chip (e.g. confirming "ปรับยอด"
  // is still selected) used to wipe out adjMed/adjReason too, even though nothing about the
  // workflow actually changed — only switching to a genuinely DIFFERENT type needs to clear
  // those, since the reason list and qty-field meaning differ by type.
  // Bug fix: the patient's HN belongs to the คืนยา cart, so it is kept while the cart still holds items. Since คืนยา and
  // ยาเสีย / ยาหมดอายุ became separate screens, merely opening the loss screen (which picks 'damaged') wiped the HN but left the
  // cart, and the next HN typed would have saved the first patient's returns under the second patient.
  const pickAdjType = useCallback((t: AdjType) => patch((st) => (t === st.adjType ? {} : { adjType: t, adjMed: null, adjReason: '', adjHn: st.returnCart.length > 0 ? st.adjHn : '', returnCartEdit: null })), [patch]);
  // Editing the search box after a med is already picked needs to re-open the dropdown, or
  // there's no way to fix a wrong selection short of switching the adjustment type away and
  // back — this used to just patch adjSearch with nothing clearing adjMed, so options (which
  // only ever renders while !state.adjMed) could never reappear once something was picked.
  const setAdjSearch = useCallback((v: string) => patch((st) => ({ adjSearch: v, adjMed: v ? null : st.adjMed, ...(v && st.adjMed ? { adjQty: '' } : {}) /* the amount was typed for the drug being left */ })), [patch]);
  const pickAdjMed = useCallback((medId: MedId) => {
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    patch((st) => ({ adjMed: medId, adjSearch: m.name, ...(st.adjMed === medId ? {} : { adjQty: '' }) })); // the amount was typed for the other drug
  }, [patch, state.meds]);
  const setAdjQty = useCallback((v: string) => patch({ adjQty: digitsOnly(v) }), [patch]);
  const setAdjReason = useCallback((v: string) => patch({ adjReason: v }), [patch]);
  const setAdjNote = useCallback((v: string) => patch({ adjNote: v }), [patch]);
  const setAdjHn = useCallback((v: string) => patch({ adjHn: v }), [patch]);

  // Real-world request that moved คืนยา off this function entirely: "ผู้ป่วย HN 1 คนคืนยา
  // หลายๆตัว...กรอกข้อมูลได้รวดเร็ว แต่ยังเก็บข้อมูลได้สมบูรณ์เหมือนเดิม" — see
  // addToReturnCart/commitReturnCart below for the batch flow that replaced it (คืนยา no longer
  // reaches this function from the UI at all). commitAdjust now only ever handles ปรับยอด/
  // ยาเสีย — both a plain subtraction from floor, never an addition, so the old
  // `t === 'return' ? 1 : -1` sign ternary and the HN/DrugReturnRecord branch it guarded are
  // gone rather than left as unreachable dead code.
  const commitAdjust = useCallback(guardOnce('adjust', async (ask?: unknown) => {
    const m = state.meds.find((x) => x.id === state.adjMed);
    const q = parseIntSafe(state.adjQty);
    // Bug fix (type-safety audit): this used to trust `state.adjType!` (a non-null assertion)
    // with no local guard — the only thing standing between it and a real `null` reaching
    // trx.set's `type: t` write (corrupting a txs row with `type: null` against its required,
    // closed-union TxType) was AdjustScreen.tsx's render condition gating which button calls
    // this at all, a cross-file invariant non-null assertions don't actually check at runtime.
    if (!m || !q || !state.adjReason || !state.adjType) { toast('ต้องเลือกยา จำนวน และเหตุผลให้ครบ'); return; }
    // reasons that are corrections / internal use, not breakage, are filed as 'adjust' (see utils/adjustReasons.ts)
    const t = state.adjType === 'damaged' && ADJUST_STYLE_REASONS.includes(state.adjReason) ? 'adjust' : state.adjType;
    // Bug fix (typo safety net, found auditing "หน้างานจริง" use): every other manually-typed-
    // quantity floor-deducting action (commitCount/commitAllCounts/commitAllSubCounts, addRecv)
    // flags a quantity implausible relative to the med's own par level before committing —
    // commitAdjust ("ยาเสีย"/"ปรับยอด", an equally patient-safety-adjacent write-off) never did. A
    // fat-fingered extra digit (e.g. "500" instead of "50") used to silently clamp the floor to 0
    // (`after = Math.max(0, before - q)` below) with zero warning — worse than the typo flows
    // already guarded, since there's no "insufficient" rejection here to catch it by accident.
    const review = ask === true, huge = hugeQty(q, m);
    if (!review && huge && !(await confirmAsync(
      'จำนวนที่กรอก (' + nf(q) + ' ' + m.unit + (boxSum(q, m.packSize) ? ' = ' + boxSum(q, m.packSize) : '') + ') มากผิดปกติเมื่อเทียบกับ par (' + nf(m.parFloor) + ') ของ '
      + m.name + ' พิมพ์จำนวนถูกต้องแล้วใช่ไหม?'
    ))) return;
    // Data-entry safety: deducting MORE than the floor holds silently clamps to 0 — e.g. floor 40,
    // "damaged 100" books −40 and nobody learns that 60 units never existed (a mistyped qty, or a
    // stale on-screen floor). Say so before committing, with the real applied number.
    if (!review && q > m.floor && !(await confirmAsync(
      'ยอดหน้างานของ ' + m.name + ' ในระบบมี ' + nf(m.floor) + ' ' + m.unit + ' แต่จะตัด ' + nf(q) + ' — ระบบจะตัดได้จริงแค่ ' + nf(m.floor)
      + ' (ยอดเหลือ 0) ตรวจจำนวนที่กรอกและยอดจริงที่หน้างานแล้วใช่ไหม?'
    ))) return;
    if (review && !(await askSave({
      title: 'บันทึก' + adjTypeLabel(state.adjType) + ' ถูกต้องไหม?', drug: { id: m.id, name: m.name, code: m.code }, ...entered(q, m),
      moves: [{ place: 'ชั้นหน้างาน', from: m.floor, to: Math.max(0, m.floor - q), by: -q, unit: m.unit }],
      facts: [['เหตุผล', state.adjReason], ...(state.adjNote ? [['หมายเหตุ', state.adjNote] as [string, string]] : [])],
      warn: [...(huge ? [huge] : []), ...(q > m.floor ? ['ในแอปมีบนชั้นแค่ ' + nf(m.floor) + ' ' + m.unit + ' จะตัดได้จริงแค่นั้น — ตรวจจำนวนที่กรอกกับของจริงอีกครั้ง'] : [])],
      yes: 'ยืนยันตัด ' + entered(q, m).amount,
    }))) return;
    // Bug fix (ledger accuracy): a 'damaged'/'adjust' deduction used to log qty as a flat `-q`
    // regardless of what actually happened to floor — but the write below clamps at 0
    // (Math.max(0, ...)), same guard commitReconcile already needed for the exact same reason.
    // A real, easy-to-hit case: floor reads 3 (already partly dispensed since the last sync)
    // and someone enters "damaged 10" for what they physically found — floor really only drops
    // 3→0 (delta -3), but the old code logged qty:-10 to the discrepancy log/audit trail
    // regardless, a permanent record that overstates the write-off by 7 units against a floor
    // that never held them. Track before/after like commitReconcile does and log the real
    // applied delta, not the raw typed amount.
    let before = 0, after = 0;
    try {
      // Bug fix (data integrity): the stock write and its tx-log entry used to be two separate
      // network operations (runTx here, then a standalone logTx() after it resolved) — same
      // "ledger drift" gap commitTransfer's own fix comment describes: a dropped connection
      // between the two left floor changed with no matching history row. Folded the tx-log
      // write into the same transaction (trx.set, not logTx()) so both commit atomically.
      const now = Date.now();
      await bookOnce('adjust', JSON.stringify([m.id, q, t, state.adjReason, state.adjNote]), async (trx, row) => {
        const ref = medRef(m.id);
        const snap = await trx.get(ref);
        before = (snap.data() as { floor?: number } | undefined)?.floor ?? m.floor;
        after = Math.max(0, before - q);
        trx.update(ref, { floor: after });
        trx.set(row(0), {
          type: t, name: m.name, medId: m.id, qty: after - before, unit: m.unit,
          reason: state.adjReason, note: state.adjNote || '—', loc: 'floor', by: userName(), ts: now,
        } satisfies Omit<import('../types').Tx, 'id'>);
      }, (row) => { after = m.floor; before = after - Number(row.qty ?? 0); });
      const appliedQty = after - before;
      // Bug fix (flow friction): this used to also clear adjMed/adjSearch, forcing a full
      // retype-and-repick of the same med to log a second, unrelated adjustment right after the
      // first (e.g. several "damaged" entries for the same item back-to-back) — a real extra
      // search+tap on every single commit, several times a shift, with no safety benefit: only
      // qty/reason/note actually need clearing between adjustments, not which med is selected.
      patch({ adjQty: '', adjReason: '', adjNote: '' });
      if (after < before) void trimShelfLots([{ id: m.id, took: 0, after }]); // the expiry notes of the shelf must not add up to more than what is left on it
      hapticSuccess();
      toast('บันทึกแล้ว · ' + m.name + ' ' + (appliedQty > 0 ? '+' : appliedQty < 0 ? '−' : '') + nf(Math.abs(appliedQty)) + ' ' + m.unit);
    } catch (e) {
      toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [state, userName, toast, toastErr, patch, guardOnce, confirmAsync, bookOnce]);

  // ---------- cancel a recent count (กลับไปแก้ไขการนับที่ลงผิด) ----------
  // txs are append-only (firestore.rules), so a cancel is a NEW 'count' row (reason = REVERSAL_PREFIX + original) with the opposite delta,
  // never an edit. Floor counts are lossless (one number). Substock counts that REMOVED stock were taken from real lots (FEFO) — their
  // lot identity/expiry can't be rebuilt from the log: the device that saved the count remembers them (utils/countLots), any other is pointed to "นับใหม่"; counts that ADDED stock went
  // into one "ปรับยอด (นับสต็อก)" lot, which is reduced back (never below what is still in that lot).
  // Undo one count (cancel), optionally to move it to the other place (`moveTo` — "ลงผิดที่"). Returns whether it was undone.
  const doReverseCount = useCallback(async (tx: import('../types').Tx, moveTo?: 'floor' | 'sub'): Promise<boolean> => {
    if (tx.type !== 'count' || isReversalReason(tx.reason)) return false;
    if (tx.by !== userName() && state.role !== 'admin') { toast('ยกเลิกได้เฉพาะรายการที่คุณบันทึกเอง (หรือ Admin)'); return false; }
    if (Date.now() - tx.ts > 24 * 3600000) { toast('รายการนี้เก่ากว่า 24 ชั่วโมง — ยกเลิกอัตโนมัติไม่ได้ ให้นับใหม่หรือปรับยอดพร้อมเหตุผลแทน'); return false; }
    if (state.txs.some((x) => x.type === 'count' && isReversalReason(x.reason) && (x.note ?? '').startsWith('#' + tx.id))) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); return false; }
    // Bug fix (data integrity): a count SETS the number. If the same drug was counted again in the same place after this one, that
    // later count already replaced this one's effect — undoing this delta now would knock the corrected number off by the same
    // amount again (real case: a shelf count typed by mistake at 12:38, recounted correctly at 13:43). Read the txs since this one
    // fresh (state.txs only holds the latest 300, which a single HOSxP import can push today's counts out of).
    const medOf = state.meds.find((x) => x.id === tx.medId);
    let since: import('../types').Tx[], earlier: import('../types').Tx[]; // `earlier`: this drug's own rows of the month before
    try {
      [since, earlier] = (await withTimeout(Promise.all([fetchTxsAfter(tx.ts), fetchTxsByNameSince(medOf?.name ?? tx.name, tx.ts - 31 * DAY, [tx.name, ...(medOf?.prevNames ?? [])])]))).map((q) => q.docs.map((d) => ({ ...(d.data() as import('../types').Tx), id: d.id }))) as [Tx[], Tx[]];
      since = since.filter((t) => t.ts >= tx.ts);
    } catch { toast('ตรวจประวัติการนับไม่สำเร็จ (ออฟไลน์?) — ลองใหม่อีกครั้ง'); return false; }
    const samePlace = (t: import('../types').Tx) => (t.loc === 'substock') === (tx.loc === 'substock');
    if (since.some((t) => t.type === 'count' && isReversalReason(t.reason) && (t.note ?? '').startsWith('#' + tx.id))) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); return false; }
    // a later count that was itself cancelled no longer sets the number, so it does not block this undo
    const cancelledSince = new Set(since.filter((t) => t.type === 'count' && isReversalReason(t.reason)).map((t) => /^#([A-Za-z0-9]+)/.exec(t.note ?? '')?.[1]).filter((x): x is string => !!x));
    const later = since.filter((t) => t.type === 'count' && t.medId === tx.medId && samePlace(t) && t.id !== tx.id && !isReversalReason(t.reason) && !cancelledSince.has(t.id)).sort((x, y) => x.ts - y.ts)[0];
    if (later) {
      toast('ยกเลิกไม่ได้ — ' + tx.name + ' ถูกนับ' + (tx.loc === 'substock' ? ' substock' : 'หน้างาน') + 'ใหม่แล้วเมื่อ ' + new Date(later.ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }) + ' น. ยอดตอนนี้มาจากการนับครั้งหลัง (ถ้ายังไม่ตรง ให้นับใหม่อีกครั้ง)');
      return false;
    }
    // goods whose receipt was entered as "counted already" rest on this very count: without it they would be in no balance at all
    if (since.some((t) => isCountedIn(t) && t.medId === tx.medId && (t.to !== 'floor') === (tx.loc === 'substock') && !cancelledSince.has(t.id))) { toast('ยกเลิกไม่ได้ — มีใบเบิกที่ลงว่านับรวมกับการนับนี้แล้ว ให้ยกเลิกใบนั้นที่ “รับเข้าล่าสุดของฉัน” ก่อน หรือนับใหม่'); return false; }
    // Something cancelled since then left the balance alone because of this count: taking the count back now would bring that quantity in again.
    if (since.some((t) => t.medId === tx.medId && samePlace(t) && keptCount(t))) { toast('ยกเลิกไม่ได้ — มีรายการที่ยกเลิกไปโดยยึดยอดจากการนับนี้แล้ว ให้นับใหม่แทน'); return false; }
    // With this count gone the place rests on the count before it, if there was one: that one's time comes back. Left at 0, a HOSxP file of days which that
    // earlier count already knew of was deducted a second time.
    const standing = tx.medId ? countedAfter(earlier.filter((t) => t.ts < tx.ts && t.id !== tx.id), { medId: tx.medId, loc: tx.loc === 'substock' ? 'substock' : 'floor', ts: 0 }, undoneIn([...earlier, ...since])) ?? 0 : 0;
    // A file attached since left this shelf alone because of this very count: taken back, what those days dispensed would never be deducted.
    if (tx.loc !== 'substock' && liveReconcileRows(since).some((t) => t.medId === tx.medId && t.reason === COUNTED_AFTER_REASON && !countedAfterRange(standing, t.coveredTo ?? ''))) {
      toast('ยกเลิกไม่ได้ — ไฟล์ HOSxP ที่แนบหลังจากนั้นไม่ได้ตัดยานี้ เพราะยึดยอดจากการนับนี้ ให้นับใหม่แทน'); return false;
    }
    const med = medOf;
    if (!med) { toast('ยานี้ถูกลบออกจากระบบแล้ว — ยกเลิกไม่ได้'); return false; }
    const isSub = tx.loc === 'substock';
    if (moveTo === 'sub' && !usesSubstock(med)) { toast(med.name + ' ไม่มี substock (ยาที่ไปจากคลังใหญ่ขึ้นชั้นโดยตรง) — ย้ายการนับไป substock ไม่ได้ ถ้านับผิดจำนวนให้กด “ยกเลิก” แล้วนับหน้างานใหม่'); return false; }
    const drawn = tx.qty < 0 ? countLotsOf(auth.currentUser?.uid, tx.id) : null;
    if (isSub && tx.qty < 0 && !drawn) { toast('การนับ substock ที่ตัดยอดออก ยกเลิกอัตโนมัติไม่ได้ (ตัดจาก lot จริง) — ให้ไปแท็บนับ substock แล้วนับใหม่ให้ตรงของจริง'); return false; }
    if (tx.qty !== 0 && !(await confirmAsync( // a count that agreed changed no balance: only "counted" is taken back

      (moveTo ? '🔁 ลงผิดที่ — ย้ายการนับนี้ไป ' + (moveTo === 'sub' ? '📦 substock' : '🏥 หน้างาน') + '?\nขั้นที่ 1: ยกเลิกการนับ' + (isSub ? ' substock' : 'หน้างาน') + ' ครั้งนี้ · ขั้นที่ 2: แอปพาไปแท็บ' + (moveTo === 'sub' ? ' substock' : 'หน้างาน') + ' พร้อมตัวเลขเดิม ให้ตรวจแล้วกดบันทึก\n\n' : '')
      + 'ยกเลิกการนับ ' + (isSub ? 'substock' : 'หน้างาน') + ' นี้?\n' + tx.name + ' — การนับครั้งนั้นปรับยอด ' + (tx.qty > 0 ? '+' : '') + nf(tx.qty) + ' ' + tx.unit
      + '\nระบบจะปรับยอดกลับ ' + (tx.qty > 0 ? '−' : '+') + nf(Math.abs(tx.qty)) + ' ' + tx.unit + ' และบันทึกเป็นรายการ "ยกเลิก" (ประวัติเดิมไม่ถูกลบ)'
    ))) return false;
    const now = Date.now();
    let applied = 0, first = true, shelfNow = 0;
    // A cancelled count no longer vouches for the place: its stamp goes back to the count before it, unless a later count replaced it. Left behind, the sheet before a requisition would show
    // the drug as counted, and the order would go out on a balance nobody had checked.
    const mine = medRef(asMedId(tx.medId as string)), field = isSub ? 'lastSubCountTs' : 'lastCountTs';
    const stampOf = async (trx: Transaction) => Number(((await trx.get(mine)).data() as Record<string, unknown> | undefined)?.[field] ?? 0);
    const unstamp = (trx: Transaction, stamp: number) => { if (stamp > 0 && stamp <= tx.ts + 5000) trx.update(mine, { [field]: standing }); };
    try {
      if (tx.qty === 0) {
        first = await cancelOnce(tx.id, async (trx, row) => {
          unstamp(trx, await stampOf(trx));
          trx.set(row, {
            type: 'count', name: tx.name, medId: tx.medId as string, qty: 0, unit: tx.unit, reason: REVERSAL_PREFIX + tx.reason,
            note: '#' + tx.id + ' · ยกเลิกการนับที่ตรงกับระบบ ยอดไม่เปลี่ยน', loc: isSub ? 'substock' : 'floor', by: userName(), ts: now,
          } satisfies Omit<import('../types').Tx, 'id'>);
        });
      } else if (!isSub) {
        first = await cancelOnce(tx.id, async (trx, row) => {
          const ref = medRef(asMedId(tx.medId as string));
          const snap = await trx.get(ref);
          const cur = (snap.data() as { floor?: number } | undefined)?.floor ?? med.floor;
          const next = Math.max(0, cur - tx.qty);
          applied = next - cur;
          // The cancelled count no longer vouches for this shelf: clear its time stamp, or go back to the count before it (unless a later count replaced it), otherwise the HOSxP import would
          // still treat the drug as "counted" and skip its deduction.
          const lastCount = (snap.data() as { lastCountTs?: number } | undefined)?.lastCountTs ?? 0;
          trx.update(ref, { floor: next, ...(lastCount > 0 && lastCount <= tx.ts + 5000 ? { lastCountTs: standing } : {}) }); shelfNow = next;
          trx.set(row, {
            type: 'count', name: tx.name, medId: tx.medId as string, qty: applied, unit: tx.unit, reason: REVERSAL_PREFIX + tx.reason,
            note: '#' + tx.id + ' · ย้อนยอดหน้างานกลับ ' + nf(Math.abs(applied)) + ' ' + tx.unit, loc: 'floor', by: userName(), ts: now,
          } satisfies Omit<import('../types').Tx, 'id'>);
        });
        if (first && drawn) await returnShelfLots([{ id: tx.medId as string, lots: drawn }]);
        else if (first && applied < 0) void trimShelf.current([{ id: tx.medId as string, took: 0, after: shelfNow }]);
      } else if (tx.qty < 0) {
        first = await cancelOnce(tx.id, async (trx, row) => {
          const now0 = await Promise.all(drawn!.map(async (l) => ({ ...l, doc: (await trx.get(lotRef(l.id))).data() as { qty?: number } | undefined })));
          const stamp = await stampOf(trx);
          applied = 0;
          for (const l of now0) if (l.doc) { trx.update(lotRef(l.id), { qty: Math.max(0, l.doc.qty ?? 0) + l.qty }); applied += l.qty; }
          unstamp(trx, stamp);
          trx.set(row, {
            type: 'count', name: tx.name, medId: tx.medId as string, qty: applied, unit: tx.unit, reason: REVERSAL_PREFIX + tx.reason,
            note: '#' + tx.id + ' · ย้อนยอด substock กลับ ' + nf(applied) + ' ' + tx.unit + ' เข้า lot เดิม', loc: 'substock', by: userName(), ts: now,
          } satisfies Omit<import('../types').Tx, 'id'>);
        });
      } else {
        const lotIds = (await fetchActiveLotsByMedId(asMedId(tx.medId as string))).map((d) => d.id);
        first = await cancelOnce(tx.id, async (trx, row) => {
          let need = tx.qty;
          applied = 0;
          const lots: { id: string; qty: number; lotNo: string | undefined }[] = [];
          for (const id of lotIds) { const sn = await trx.get(lotRef(id)); const d = sn.data() as { qty?: number; lotNo?: string } | undefined; lots.push({ id, qty: d?.qty ?? 0, lotNo: d?.lotNo }); }
          const stamp = await stampOf(trx);
          for (const l of lots.filter((x) => x.lotNo === COUNT_LOT && x.qty > 0)) {
            if (need <= 0) break;
            const take = Math.min(need, l.qty);
            trx.update(lotRef(l.id), { qty: l.qty - take });
            need -= take; applied -= take;
          }
          unstamp(trx, stamp);
          trx.set(row, {
            type: 'count', name: tx.name, medId: tx.medId as string, qty: applied, unit: tx.unit, reason: REVERSAL_PREFIX + tx.reason,
            note: '#' + tx.id + ' · ย้อนยอด substock กลับ ' + nf(Math.abs(applied)) + ' ' + tx.unit + (need > 0 ? ' (lot ปรับยอดเหลือไม่พอ ย้อนได้เท่านี้)' : ''), loc: 'substock', by: userName(), ts: now,
          } satisfies Omit<import('../types').Tx, 'id'>);
        });
      }
      if (!first) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); return false; }
      hapticSuccess();
      toast('ยกเลิกการนับแล้ว · ' + tx.name + (tx.qty === 0 ? ' ยอดไม่เปลี่ยน' : ' ' + (applied > 0 ? '+' : applied < 0 ? '−' : '') + nf(Math.abs(applied)) + ' ' + tx.unit));
      return true;
    } catch (e) { toastErr(e, 'ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง'); return false; }
  }, [state.txs, state.meds, state.role, userName, toast, toastErr, confirmAsync, cancelOnce]);
  const reverseCount = useCallback(guardOnce('countReverse', async (tx: import('../types').Tx) => { await doReverseCount(tx); }), [guardOnce, doReverseCount]);
  // "ลงผิดที่": undo the count, then open the OTHER place's tab on this drug with the same number filled in (from the note's
  // "ยอดที่นับ" tag) — the person checks it and saves, so the second half goes through every normal count check too.
  const moveCountPlace = useCallback(guardOnce('countMove', async (tx: import('../types').Tx) => {
    const to: 'floor' | 'sub' = tx.loc === 'substock' ? 'floor' : 'sub';
    if (!(await doReverseCount(tx, to))) return;
    const medId = asMedId(tx.medId as string);
    const counted = countedFromNote(tx.note);
    setState((st) => ({
      ...st,
      ...(counted != null ? (to === 'sub' ? { subCountInputs: { ...st.subCountInputs, [medId]: String(counted) } } : { countInputs: { ...st.countInputs, [medId]: String(counted) } }) : {}),
      screen: 'count', navStack: st.screen === 'count' ? st.navStack : pushNav(st.navStack, st.screen), countFocusId: medId, countFocusLoc: to,
    }));
  }), [guardOnce, doReverseCount]);

  // The reverse of noteReceiptsAgainstRounds: a CANCELLED receive (reverseMove) must give its quantity back to the requisition line, otherwise
  // "ขอ 500 · รับแล้ว 500" would stay green and the drug would be treated as delivered when it is not. Only when the receipt happened after the
  // round was printed (it was counted toward THIS round) and never below what was recorded; if nothing remains received on the whole round the
  // delivery-time stamp is removed too (a lead time measured from a receipt that no longer exists would be wrong).
  const unnoteReceipts = useCallback((rows: readonly { medId: string; qty: number; ts: number }[]) => inTurn(async () => {
    const byCat = new Map<ReqCategory, (typeof rows)[number][]>();
    for (const r of rows) {
      const m = state.meds.find((x) => x.id === r.medId), cat = m ? reqCategoryOf(m) : undefined;
      if (cat && r.qty > 0 && /^[A-Za-z0-9]+$/.test(r.medId)) byCat.set(cat, [...(byCat.get(cat) ?? []), r]);
    }
    await Promise.all([...byCat].map(async ([cat, list]) => {
      try {
        const snap = await withTimeout(getDoc(whRequestRoundRef(cat)));
        if (!snap.exists()) return;
        const r = snap.data() as WhRequestRound;
        const back = new Map<string, number>();
        for (const x of list) if (typeof r.printedAt === 'number' && x.ts >= countsFrom(r) && (r.lines?.[x.medId]?.qty ?? 0) > 0) back.set(x.medId, Math.min((back.get(x.medId) ?? 0) + x.qty, Math.max(0, r.lines[x.medId]!.receivedQty ?? 0)));
        const cut = [...back].filter(([, q]) => q > 0);
        if (!cut.length) return;
        const remaining = Object.values(r.lines).reduce((a, l) => a + Math.max(0, l?.receivedQty ?? 0), 0) - cut.reduce((a, [, q]) => a + q, 0);
        const upd: Record<string, unknown> = Object.fromEntries(cut.map(([id, q]) => ['lines.' + id + '.receivedQty', increment(-q)]));
        if (remaining <= 0 && typeof r.firstReceivedAt === 'number') upd['firstReceivedAt'] = deleteField();
        await withTimeout(updateDoc(whRequestRoundRef(cat), upd));
      } catch { /* non-critical */ }
    }));
    if (byCat.size) patch({ whRequestedFetchedAt: null });
  }), [state.meds, patch, inTurn]);

  /** A receipt's quantity was put right: the requisition line it was counted against changes by the difference, if the goods came after that requisition was printed. */
  const correctReceiptOnRound = useCallback((medId: string, by: number, ts: number) => inTurn(async () => {
    const m = state.meds.find((x) => x.id === medId), cat = m ? reqCategoryOf(m) : undefined;
    if (!cat || !by || !/^[A-Za-z0-9]+$/.test(medId)) return;
    try {
      const snap = await withTimeout(getDoc(whRequestRoundRef(cat)));
      const r = snap.exists() ? snap.data() as WhRequestRound : null, line = r?.lines?.[medId];
      if (!r || !line || !(line.qty > 0) || typeof r.printedAt !== 'number' || ts < countsFrom(r)) return;
      const n = Math.max(by, -Math.max(0, line.receivedQty ?? 0));
      if (n) await withTimeout(updateDoc(whRequestRoundRef(cat), { ['lines.' + medId + '.receivedQty']: increment(n) }));
      patch({ whRequestedFetchedAt: null });
    } catch { /* non-critical, as when receiving */ }
  }), [state.meds, patch, inTurn]);
  correctOnRound.current = correctReceiptOnRound;

  /** "Received so far" of one requisition line, put to what its receipts add up to. `seen`: the number the person was shown; another one by now is left alone. */
  const setRoundReceived = useCallback(guardOnce('roundFix', async (medId: string, seen: number, to: number): Promise<void> => {
    const m = state.meds.find((x) => x.id === medId), cat = m ? reqCategoryOf(m) : undefined;
    if (!m || !cat || !(to >= 0) || !/^[A-Za-z0-9]+$/.test(medId)) return;
    try {
      let moved = false;
      await sendOnce(() => runTx(async (trx) => {
        const r = (await trx.get(whRequestRoundRef(cat))).data() as WhRequestRound | undefined, now = Math.max(0, r?.lines?.[medId]?.receivedQty ?? 0);
        moved = !r?.lines?.[medId] || (now !== seen && now !== to);
        if (moved || now === to) return;
        trx.update(whRequestRoundRef(cat), { ['lines.' + medId + '.receivedQty']: to });
      }), netWaiting);
      await refreshWhRequested(true);
      if (moved) { toast('ยอดได้แล้วเปลี่ยนไปเมื่อครู่ — ดูตัวเลขล่าสุดก่อน'); return; }
      void logAudit({ type: 'med_edited', note: 'แก้ยอดได้แล้วในใบขอเบิก ' + m.name + ' ' + nf(seen) + ' → ' + nf(to) + ' ' + m.unit + ' ตามรายการรับเข้า — สต็อกไม่เปลี่ยน' });
      toast('แก้ยอดได้แล้วเป็น ' + nf(to) + ' ' + m.unit + ' · ' + m.name);
    } catch (e) { toastErr(e, 'แก้ไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }), [state.meds, guardOnce, runTx, netWaiting, refreshWhRequested, logAudit, toast, toastErr]);

  // ---------- undo เติมหน้างาน / รับเข้า ----------
  // Appends reversal rows (txs are append-only) and puts the quantities back into the SAME lots, found from the lot
  // provenance in the original note (utils/moveUndo.ts). Refuses — never guesses — when the note does not parse, the lot
  // is gone, or the stock has already moved on (floor used / lot partly transferred).
  const reverseMove = useCallback(guardOnce('moveReverse', async (tx: import('../types').Tx) => {
    const isTransfer = tx.type === 'transfer_to_floor';
    const isReceive = tx.type === 'receive_from_central';
    if (!isTransfer && !isReceive) return;
    if (tx.by !== userName() && state.role !== 'admin') { toast('ยกเลิกได้เฉพาะรายการที่คุณบันทึกเอง (หรือ Admin)'); return; }
    if (Date.now() - tx.ts > 24 * 3600000) { toast('รายการนี้เก่ากว่า 24 ชั่วโมง — ยกเลิกอัตโนมัติไม่ได้ ใช้ “ปรับยอด” พร้อมเหตุผลแทน'); return; }
    if (cancelledMoveIds(state.txs, isReversalReason).has(tx.id)) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); return; }
    const medId = tx.medId as string | undefined;
    const med = medId ? state.meds.find((x) => x.id === medId) : undefined;
    if (!medId || !med) { toast('ยานี้ถูกลบออกจากระบบแล้ว — ยกเลิกไม่ได้'); return; }
    const counted = isCountedIn(tx); // entered for the record only: nothing to take back out
    const qty = Math.abs(counted ? receivedOf(tx) : tx.qty);
    const toFloorReceive = isReceive && tx.to === 'floor';
    const takes = isTransfer ? parseTransferNote(tx.note, qty) : null;
    const rlot = isReceive ? parseReceiveNote(tx.note) : null;
    if ((isTransfer && !takes) || (isReceive && !rlot)) { toast('อ่านข้อมูล lot ของรายการนี้ไม่ได้ (รายการเก่าก่อนมีระบบยกเลิก) — ใช้ “ปรับยอด” พร้อมเหตุผลแทน'); return; }
    const kind = isTransfer ? 'เติมหน้างาน' : 'รับเข้า';
    /** A place counted after the refill holds what was counted, refill or no refill: that number stays. */
    const countedSince = (m: { lastCountTs?: number | undefined; lastSubCountTs?: number | undefined } | undefined) => ({ shelf: isTransfer && (m?.lastCountTs ?? 0) > tx.ts, sub: isTransfer && (m?.lastSubCountTs ?? 0) > tx.ts });
    const keptText = (k: { shelf: boolean; sub: boolean }) => [k.shelf && 'ชั้น', k.sub && 'substock'].filter(Boolean).join('และ ');
    const before = countedSince(med);
    if (!(await confirmAsync(
      'ยกเลิก' + kind + 'นี้?\n' + tx.name + ' ' + nf(qty) + ' ' + tx.unit
      + (isTransfer ? (before.shelf || before.sub ? '\nนับ' + keptText(before) + 'หลังเติมแล้ว ยอด' + keptText(before) + 'จึงคงตามที่นับ' + (before.sub ? '' : ' · คืนยอดเฉพาะ substock') + (before.shelf ? '' : ' · หักยอดเฉพาะชั้น') + '\nถ้าเพิ่งย้ายยากลับหลังนับ ให้นับใหม่อีกครั้ง' : '\nระบบจะคืนยาจากหน้างานกลับ substock (lot เดิม) · ต้องมียาหน้างานเหลืออยู่ครบ') : counted ? '\nของชุดนี้ลงไว้ว่านับรวมแล้ว ยอดในแอปจึงไม่เปลี่ยน ยกเลิกเฉพาะการรับ' : '\nระบบจะหักยอดที่รับเข้าออกจาก' + (toFloorReceive ? 'หน้างาน' : ' substock (lot เดิม)') + ' · ต้องยังไม่ถูกเติม/ใช้ไป')
      + '\nบันทึกเป็นรายการ "ยกเลิก" (ประวัติเดิมไม่ถูกลบ)'
    ))) return;
    // The live list may not have the reversal yet (another device, or a slow connection that DID save the first press): ask the server, only this drug's rows since the move.
    let shelfNow: number | null = null, kept = before, recounted = false; // counted after the goods had come: that count put the balance right, so only the receipt is taken back
    try {
      const since = (await withTimeout(fetchTxsByNameSince(med.name, tx.ts, [tx.name, ...(med.prevNames ?? [])]))).docs.map((d) => ({ ...(d.data() as Omit<Tx, 'id'>), id: d.id }));
      if (cancelledMoveIds(since, isReversalReason).has(tx.id)) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); return; }
      recounted = isReceive && !counted && countedAfter(since, { medId, loc: toFloorReceive ? 'floor' : 'substock', ts: tx.ts }) != null;
    } catch { toast('ตรวจประวัติไม่สำเร็จ (ออฟไลน์?) — ยังไม่ได้ยกเลิก ลองใหม่อีกครั้ง'); return; }
    const now = Date.now();
    const rsn = REVERSAL_PREFIX + kind;
    const mk = (loc: 'floor' | 'substock', q: number, detail: string) => ({ type: 'count' as const, name: tx.name, medId, qty: q, unit: tx.unit, reason: rsn, note: '#' + tx.id + ' · ' + detail, loc, by: userName(), ts: now });
    try {
      const adv = isReceive ? advanceOf(await fetchAdvancesByTx(tx.id)) : undefined;
      const allLots = await fetchLotsByMedId(medId);
      const lotsInfo = allLots.docs.map((d) => ({ id: d.id, ...(d.data() as { lotNo?: string; exp?: number; qty?: number }) }));
      const shelfLots = toFloorReceive || isTransfer ? (await fetchFloorLotsByMedId(asMedId(medId))).docs.map((d) => ({ id: d.id, ...(d.data() as { lotNo?: string; exp?: number; qty?: number }) })) : [];
      const matchLots = (label: string, expText: string) => lotsInfo.filter((l) => lotLabel(l.lotNo) === label && expLabel(l.exp) === expText).sort((a, b) => (b.qty ?? 0) - (a.qty ?? 0));
      const first = await cancelOnce(tx.id, async (trx, row) => {
        const medSnap = await trx.get(medRef(asMedId(medId)));
        const floor = (medSnap.data() as { floor?: number } | undefined)?.floor ?? 0;
        kept = countedSince(medSnap.data() as Med | undefined); shelfNow = null;
        const advNow = adv ? (await trx.get(advanceRef(adv.id))).data() as Advance | undefined : undefined;
        if (advNow && advNow.settled > 0) throw new Error('moved-on:ของชุดนี้ถูกหักกับใบจริงหรือคืนไปแล้ว');
        const dropAdvance = () => { if (adv && advNow?.open) trx.update(advanceRef(adv.id), { open: false, closedBy: userName(), closedTs: now, closedNote: rsn }); };
        if (counted || recounted) {
          dropAdvance();
          trx.set(row, { ...mk(toFloorReceive ? 'floor' : 'substock', 0, 'ยกเลิกรับเข้า (' + (counted ? 'นับรวมไว้แล้ว' : 'นับสต็อกหลังรับแล้ว') + ' ยอดไม่เปลี่ยน) ' + nf(qty) + ' ' + tx.unit), reportedQty: -qty });
        } else if (isTransfer) {
          if (!kept.shelf && floor < qty) throw new Error('moved-on:หน้างานเหลือ ' + nf(floor) + ' น้อยกว่าที่เติมไป ' + nf(qty));
          // Two substock lots with the same name and expiry read back as one: planned separately, the second write would overwrite the first and lose units.
          const merged = new Map<string, NonNullable<typeof takes>[number]>();
          for (const t of takes!) { const k = t.lotLabel + '|' + t.expText; const g = merged.get(k); merged.set(k, g ? { ...g, take: g.take + t.take } : t); }
          // Lots that counts made share one name while each has a date of its own, so the note fits several: what went up is looked for in every shelf lot it fits, and
          // each part goes back to the substock lot with that very date. Taking the fullest one instead refused to cancel a refill saved a moment ago ("หน้างานเหลือ 0").
          const offShelf: { id: string; left: number; lotNo: string | undefined; exp: number | undefined }[] = [], back = new Map<string, { qty: number; take: number }>(), anew: { lotNo: string | undefined; take: number }[] = [];
          for (const t of merged.values()) {
            const inSub = matchLots(t.lotLabel, t.expText), hit = inSub[0];
            if (!hit && !kept.sub && t.expText !== 'ไม่ทราบวันหมดอายุ') throw new Error('lot-missing:' + t.lotLabel);
            // the shelf lot of the substock lot itself, by its own id, whether or not the list had it yet
            const own = { lotNo: hit ? hit.lotNo : t.lotLabel === 'ไม่ระบุ lot' ? undefined : t.lotLabel, exp: hit?.exp }, ownId = floorLotDocId(asMedId(medId), own.lotNo, own.exp);
            const up = [...shelfLots, ...(shelfLots.some((l) => l.id === ownId) ? [] : [{ id: ownId as string, ...own, qty: 0 }])].filter((l) => lotLabel(l.lotNo) === t.lotLabel && expLabel(l.exp) === t.expText).sort((x, y) => (y.qty ?? 0) - (x.qty ?? 0));
            let need = t.take;
            for (const l of up) {
              if (need <= 0) break;
              const have = ((await trx.get(floorLotRef(l.id))).data() as { qty?: number } | undefined)?.qty ?? 0, take = Math.min(need, have);
              if (take <= 0) continue;
              need -= take; offShelf.push({ id: l.id, left: have - take, lotNo: l.lotNo, exp: l.exp });
              const to = inSub.find((x) => (x.lotNo ?? '') === (l.lotNo ?? '') && (x.exp ?? null) === (l.exp ?? null)) ?? hit;
              if (!to) { anew.push({ lotNo: l.lotNo, take }); continue; }
              const b = back.get(to.id) ?? { qty: ((await trx.get(lotRef(to.id))).data() as { qty?: number } | undefined)?.qty ?? 0, take: 0 };
              back.set(to.id, { ...b, take: b.take + take });
            }
            if (need > 0 && kept.shelf) { // the count already took these off the shelf
              if (hit) { const b = back.get(hit.id) ?? { qty: ((await trx.get(lotRef(hit.id))).data() as { qty?: number } | undefined)?.qty ?? 0, take: 0 }; back.set(hit.id, { ...b, take: b.take + need }); }
              else anew.push({ lotNo: own.lotNo, take: need });
            } else if (need > 0) throw new Error('moved-on:lot ' + t.lotLabel + ' หน้างานเหลือ ' + nf(t.take - need) + ' น้อยกว่าที่เติมไป ' + nf(t.take));
          }
          for (const l of offShelf) trx.set(floorLotRef(l.id), { medId, ...(l.lotNo ? { lotNo: l.lotNo } : {}), ...(l.exp != null ? { exp: l.exp } : {}), qty: l.left });
          if (!kept.sub) for (const [id, b] of back) trx.update(lotRef(id), { qty: b.qty + b.take });
          if (!kept.sub) for (const n of anew) { const nr = newLotRef(); trx.set(nr, { code: genLotCode(med.code, asMedId(medId), nr.id), medId, ...(n.lotNo ? { lotNo: n.lotNo } : {}), qty: n.take, loc: 'ชั้น bulk' }); }
          if (!kept.shelf) trx.update(medRef(asMedId(medId)), { floor: floor - qty });
          trx.set(row, kept.shelf ? mk('floor', 0, 'ยกเลิกเติมหน้างาน ' + nf(qty) + ' ' + tx.unit + KEPT_COUNT) : mk('floor', -qty, 'ยกเลิกเติมหน้างาน หักหน้างาน ' + nf(qty) + ' ' + tx.unit));
          trx.set(newTxRef(), kept.sub ? mk('substock', 0, 'ยกเลิกเติมหน้างาน ' + nf(qty) + ' ' + tx.unit + KEPT_COUNT) : mk('substock', qty, 'ยกเลิกเติมหน้างาน คืน substock ' + nf(qty) + ' ' + tx.unit));
        } else if (toFloorReceive) {
          if (floor < qty) throw new Error('moved-on:หน้างานเหลือ ' + nf(floor) + ' น้อยกว่าที่รับเข้า ' + nf(qty));
          const fl = shelfLots.find((l) => lotLabel(l.lotNo) === rlot!.lotLabel && expLabel(l.exp) === rlot!.expText);
          const flQty = fl ? ((await trx.get(floorLotRef(fl.id))).data() as { qty?: number } | undefined)?.qty ?? 0 : 0;
          if (fl && flQty > 0) trx.update(floorLotRef(fl.id), { qty: Math.max(0, flQty - qty) });
          trx.update(medRef(asMedId(medId)), { floor: floor - qty }); shelfNow = floor - qty;
          dropAdvance();
          trx.set(row, mk('floor', -qty, 'ยกเลิกรับเข้า หักหน้างาน ' + nf(qty) + ' ' + tx.unit));
        } else {
          const cands = matchLots(rlot!.lotLabel, rlot!.expText);
          if (!cands.length) throw new Error('lot-missing:' + rlot!.lotLabel);
          let need = qty;
          const cut: { id: string; qty: number; take: number }[] = [];
          for (const c of cands) {
            if (need <= 0) break;
            const sn = await trx.get(lotRef(c.id));
            const q = (sn.data() as { qty?: number } | undefined)?.qty ?? 0;
            const take = Math.min(need, q);
            if (take > 0) { cut.push({ id: c.id, qty: q, take }); need -= take; }
          }
          if (need > 0) throw new Error('moved-on:lot ' + rlot!.lotLabel + ' เหลือไม่พอ (ถูกเติมขึ้นหน้างาน/ใช้ไปบางส่วนแล้ว)');
          for (const c of cut) trx.update(lotRef(c.id), { qty: c.qty - c.take });
          dropAdvance();
          trx.set(row, mk('substock', -qty, 'ยกเลิกรับเข้า หัก lot ' + rlot!.lotLabel + ' ' + nf(qty) + ' ' + tx.unit));
        }
      });
      if (!first) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); return; }
      if (isReceive) { if (!lenderOf(tx)) void unnoteReceipts([{ medId, qty, ts: receivedTs(tx) }]); if (tx.note?.includes('ใบคลัง')) voidPricePoint(medId, tx.id).then(() => { medPricesCache.current = null; }, () => { /* no price was kept for it */ }); }
      if (adv) void refreshAdvances();
      if (shelfNow != null) void trimShelf.current([{ id: medId, took: 0, after: shelfNow }]);
      hapticSuccess();
      toast('ยกเลิก' + kind + 'แล้ว · ' + tx.name + ' ' + nf(qty) + ' ' + tx.unit + (recounted ? ' · นับสต็อกหลังรับแล้ว ยอดจึงไม่เปลี่ยน' : kept.shelf || kept.sub ? ' · ยอด' + keptText(kept) + 'คงตามที่นับ' : ''));
    } catch (e) {
      const msg = (e as Error)?.message || '';
      if (msg.startsWith('moved-on:')) { toast('ยกเลิกไม่ได้ — ' + msg.slice(9) + ' (ยาถูกใช้/เคลื่อนไหวต่อไปแล้ว) ใช้ “ปรับยอด” พร้อมเหตุผลแทน'); return; }
      if (msg.startsWith('lot-missing:')) { toast('ยกเลิกไม่ได้ — หา lot ' + msg.slice(12) + ' ไม่พบในระบบ ใช้ “ปรับยอด” พร้อมเหตุผลแทน'); return; }
      toastErr(e, 'ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [state.txs, state.meds, state.role, userName, toast, toastErr, guardOnce, confirmAsync, cancelOnce, unnoteReceipts, refreshAdvances]);

  /** Cancels a whole receipt: every line of it that has not been used yet, about twenty in one commit, and says which could not be and why. With a slip number the lines
   * come from the server — the live list holds the newest 300 rows only and a long slip may have begun to leave it. */
  const reverseReceipt = useCallback(guardOnce('moveReverse', async (given: readonly Tx[], no: string) => {
    const me = userName();
    let rows = given;
    if (no) { try { rows = (await slipReceipts(no)).rows; } catch { toast('ตรวจประวัติไม่สำเร็จ (ออฟไลน์?) — ยังไม่ได้ยกเลิก ลองใหม่อีกครั้ง'); return; } }
    const already = cancelledMoveIds(state.txs, isReversalReason);
    rows = rows.filter((t) => t.type === 'receive_from_central' && (t.by === me || state.role === 'admin') && Date.now() - t.ts <= 24 * 3600000 && !already.has(t.id) && !!parseReceiveNote(t.note) && state.meds.some((m) => m.id === t.medId));
    if (!rows.length) { toast('ใบนี้ถูกยกเลิกไปแล้ว หรือเก่ากว่า 24 ชั่วโมง'); return; }
    const title = no ? recvNoLabel(no) : 'ใบรับนี้';
    if (!(await confirmAsync('ยกเลิกรับเข้าทั้งใบ?\n' + title + ' · ' + nf(rows.length) + ' รายการ\nระบบจะหักยอดที่รับเข้าออกทุกรายการ (lot เดิม) · ตัวที่เติมขึ้นชั้นหรือใช้ไปแล้วจะเว้นไว้ และบอกให้ทราบ\nบันทึกเป็นรายการ "ยกเลิก" (ประวัติเดิมไม่ถูกลบ)'))) return;
    const now = Date.now(), rsn = REVERSAL_PREFIX + 'รับเข้า';
    const kept: { t: Tx; why: string }[] = [], undone: Tx[] = [];
    let lost: unknown = null, owed = false;
    try {
      const byTx = new Map<string, Advance[]>(); for (const a of await fetchAdvancesByTxs(rows.map((t) => t.id))) byTx.set(a.txId, [...(byTx.get(a.txId) ?? []), a]);
      const adv = new Map([...byTx].map(([id, l]) => [id, advanceOf(l)!.id] as const)); owed = adv.size > 0;
      const after = await rowsSince(Math.min(...rows.map((t) => t.ts))).catch(() => stateForUpdateRef.current.txs), undoneNow = undoneIn(after);
      // counted after the goods had come: that count put the balance right, so only the receipt is taken back
      const recounted = new Set(rows.filter((t) => countedAfter(after, { medId: t.medId!, loc: t.to === 'floor' ? 'floor' : 'substock', ts: t.ts }, undoneNow) != null).map((t) => t.id));
      patch({ recvProgress: { done: 0, total: rows.length, undo: true } });
      await Promise.allSettled(inParts(rows, (t) => t.medId!, LINES_PER_COMMIT).map(async (part) => {
        let runs = 0;
        try {
          const out = await sendOnce(() => runTx(async (trx) => {
            const again = runs++ > 0, live = stateForUpdateRef.current;
            const seen = await Promise.all(part.map((t) => trx.get(txRef(t.id + 'x'))));
            const res = { shelf: [] as { id: string; took: number; after: number }[], kept: [] as typeof kept, undone: again ? part.filter((_, k) => seen[k]!.exists()) : [] as Tx[] }; // there after a first try: that try was saved
            const todo = part.filter((_, k) => !seen[k]!.exists());
            const at = (l: { medId: string; lotNo?: string | undefined; exp?: number | undefined }, t: Tx) => { const n = parseReceiveNote(t.note)!; return l.medId === t.medId && lotLabel(l.lotNo) === n.lotLabel && expLabel(l.exp) === n.expText; };
            const sub = todo.filter((t) => t.to !== 'floor'), shelf = todo.filter((t) => t.to === 'floor');
            const lotIds = [...new Set(sub.flatMap((t) => live.lots.filter((l) => at(l, t)).map((l) => l.id as string)))], shelfIds = [...new Set(shelf.flatMap((t) => live.floorLots.filter((l) => at(l, t)).map((l) => l.id as string)))];
            const medIds = [...new Set(shelf.map((t) => t.medId!))], advIds = todo.flatMap((t) => (adv.has(t.id) ? [adv.get(t.id)!] : []));
            const read = async (ids: string[], ref: (id: string) => DocumentReference) => new Map(await Promise.all(ids.map(async (id) => [id, (await trx.get(ref(id))).data() as Record<string, unknown> | undefined] as const)));
            const [lots, shelfLots, meds, advs] = await Promise.all([read(lotIds, lotRef), read(shelfIds, (id) => floorLotRef(id as FloorLotId)), read(medIds, medRef), read(advIds, advanceRef)]);
            const left = new Map([...lots].map(([id, d]) => [id, numOr(d ?? {}, 'qty', 0)])), onShelf = new Map([...shelfLots].map(([id, d]) => [id, numOr(d ?? {}, 'qty', 0)])), floor = new Map([...meds].map(([id, d]) => [id, numOr(d ?? {}, 'floor', 0)]));
            const cutLots = new Set<string>(), cutShelf = new Set<string>(), cutFloor = new Set<string>();
            for (const t of todo) {
              const a = adv.get(t.id) ? advs.get(adv.get(t.id)!) as Advance | undefined : undefined, toFloor = t.to === 'floor';
              if (a && a.settled > 0) { res.kept.push({ t, why: 'ถูกหักกับใบจริงหรือคืนไปแล้ว' }); continue; }
              const still = isCountedIn(t) || recounted.has(t.id); // entered for the record only, or counted since
              if (still) { /* the balance never changed */ } else if (toFloor) {
                const f = floor.get(t.medId!) ?? 0;
                if (f < t.qty) { res.kept.push({ t, why: 'หน้างานเหลือ ' + nf(f) }); continue; }
                floor.set(t.medId!, f - t.qty); cutFloor.add(t.medId!);
                const l = live.floorLots.find((x) => at(x, t)); if (l && (onShelf.get(l.id) ?? 0) > 0) { onShelf.set(l.id, Math.max(0, onShelf.get(l.id)! - t.qty)); cutShelf.add(l.id); }
              } else {
                const mine = live.lots.filter((l) => at(l, t)).map((l) => l.id as string), have = mine.reduce((x, id) => x + (left.get(id) ?? 0), 0);
                if (have < t.qty) { res.kept.push({ t, why: 'lot นี้เหลือใน substock ' + nf(have) }); continue; }
                let need = t.qty; for (const id of mine) { const take = Math.min(need, left.get(id) ?? 0); if (take > 0) { left.set(id, left.get(id)! - take); cutLots.add(id); need -= take; } }
              }
              if (a?.open) trx.update(advanceRef(adv.get(t.id)!), { open: false, closedBy: me, closedTs: now, closedNote: rsn });
              trx.set(txRef(t.id + 'x'), { type: 'count', name: t.name, medId: t.medId!, qty: still ? 0 : -t.qty, ...(still ? { reportedQty: -receivedOf(t) } : {}), unit: t.unit, reason: rsn, note: '#' + t.id + (still ? ' · ยกเลิกรับเข้า (' + (isCountedIn(t) ? 'นับรวมไว้แล้ว' : 'นับสต็อกหลังรับแล้ว') + ' ยอดไม่เปลี่ยน) ' : ' · ยกเลิกรับเข้า หัก' + (toFloor ? 'หน้างาน ' : ' lot ' + parseReceiveNote(t.note)!.lotLabel + ' ')) + nf(receivedOf(t)) + ' ' + t.unit, loc: toFloor ? 'floor' : 'substock', by: me, ts: now });
              res.undone.push(t);
            }
            for (const id of cutLots) trx.update(lotRef(id), { qty: left.get(id)! });
            for (const id of cutShelf) trx.update(floorLotRef(id as FloorLotId), { qty: onShelf.get(id)! });
            for (const id of cutFloor) { trx.update(medRef(id), { floor: floor.get(id)! }); res.shelf.push({ id, took: 0, after: floor.get(id)! }); }
            return res;
          }), netWaiting);
          kept.push(...out.kept); undone.push(...out.undone); if (out.shelf.length) void trimShelf.current(out.shelf);
          patch({ recvProgress: { done: undone.length + kept.length, total: rows.length, undo: true } });
        } catch (e) { lost ??= e; }
      }));
    } catch (e) { lost ??= e; }
    patch({ recvProgress: null });
    if (undone.length) {
      hapticSuccess();
      void unnoteReceipts(undone.filter((t) => !lenderOf(t)).map((t) => ({ medId: t.medId!, qty: receivedOf(t), ts: receivedTs(t) })));
      void voidPricePoints(undone.filter((t) => t.note?.includes('ใบคลัง')).map((t) => ({ medId: t.medId!, txId: t.id }))).then(() => { medPricesCache.current = null; });
      if (owed) void refreshAdvances();
    }
    if (lost) { toastErr(lost, (undone.length ? 'ยกเลิกแล้ว ' + nf(undone.length) + ' จาก ' + nf(rows.length) + ' รายการ ที่เหลือ' : '') + 'ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
    if (kept.length) { await confirmAsync('ยกเลิกแล้ว ' + nf(undone.length) + ' รายการ · เว้นไว้ ' + nf(kept.length) + ' รายการ\n' + kept.slice(0, 12).map((k) => '• ' + k.t.name + ' (รับ ' + nf(receivedOf(k.t)) + ' · ' + k.why + ')').join('\n') + (kept.length > 12 ? '\n… อีก ' + nf(kept.length - 12) + ' รายการ' : '') + '\nตัวที่เว้นไว้ ให้แก้ด้วย “ปรับยอด” พร้อมเหตุผล'); return; }
    toast('ยกเลิกรับเข้าแล้ว · ' + title + ' ' + nf(undone.length) + ' รายการ');
  }), [state.txs, state.meds, state.role, userName, toast, toastErr, guardOnce, confirmAsync, runTx, netWaiting, slipReceipts, rowsSince, unnoteReceipts, refreshAdvances, patch]);

  // ---------- "แก้ไข" on a received line (utils/receiptEdit.ts) ----------
  const loadReceipt = useCallback(async (id: string): Promise<ReceiptFacts | null> => {
    // A row never changes once it is saved: one that is on this device already says what else to read, and everything is asked for at once.
    const live = stateForUpdateRef.current, rows = withTimeout(fetchTxsByIds([id, id + 'x'])), tx = live.txs.find((t) => t.id === id) ?? (await rows).find((t) => t.id === id);
    const m = tx && live.meds.find((x) => x.id === tx.medId);
    if (!tx || !m || tx.type !== 'receive_from_central') return null;
    const [found, advances, since, lots, med] = await withTimeout(Promise.all([
      rows, fetchAdvancesByTx(id), fetchTxsByNameSince(m.name, tx.ts, [tx.name, ...(m.prevNames ?? [])]),
      tx.to === 'floor' ? fetchFloorLotsByMedId(m.id) : fetchLotsByMedId(m.id), tx.to === 'floor' ? getDoc(medRef(m.id)) : null,
    ]));
    if (!found.some((t) => t.id === id)) return null; // not on the server yet
    const after = [...new Map([...found, ...since.docs.map((d) => ({ ...(d.data() as Omit<Tx, 'id'>), id: d.id }))].map((t) => [t.id, t])).values()];
    return factsOf(tx, after, advances, lots.docs.map((d) => { const l = d.data() as Partial<LotQty>; return { ...l, qty: l.qty ?? 0, id: d.id as string }; }), (med?.data() as { floor?: number } | undefined)?.floor ?? 0);
  }, []);

  const editReceipt = useCallback(guardOnce('moveReverse', async (seen: ReceiptFacts, to: { qty: number; waiting: boolean; keep: boolean; lender?: string }): Promise<'saved' | 'changed' | undefined> => {
    const tx = seen.tx, me = userName(), m = state.meds.find((x) => x.id === tx.medId);
    if (tx.by !== me && state.role !== 'admin') { toast('แก้ไขได้เฉพาะรายการที่คุณบันทึกเอง (หรือ Admin)'); return; }
    if (Date.now() - tx.ts > EDIT_DAYS * DAY) { toast('รายการนี้เก่ากว่า ' + EDIT_DAYS + ' วัน แก้ไขไม่ได้แล้ว'); return; }
    if (!m) { toast('ยานี้ถูกลบออกจากระบบแล้ว — แก้ไขไม่ได้'); return; }
    if (!parseReceiveNote(tx.note)) { toast('อ่านข้อมูล lot ของรายการนี้ไม่ได้ (รายการเก่า) — ใช้ “ปรับยอด” หรือนับสต็อกแทน'); return; }
    const place = seen.place, was = receivedOf(tx), stage = place === 'substock';
    if (to.qty > was) {
      const have = stage ? sub(m.id) : m.floor, up = planEdit(seen, to.qty, to.waiting, to.keep, to.lender).by, par = stage ? m.parSub : m.parFloor;
      const f: Finding[] = [...(to.qty > Math.max(par, 20) * 8 ? [{ code: 'huge' as const, severity: 'stop' as const, message: nf(to.qty) + ' ' + m.unit + ' มากผิดปกติเมื่อเทียบกับ par ' + nf(par) }] : []),
        ...assessReceive({ name: m.name, unit: m.unit, qty: to.qty, sub: have + up - to.qty, parSub: stage && up ? m.parSub : 0, ...(tx.note?.includes('ใบคลัง') || bulkOf(m) ? {} : { packSize: m.packSize }) })];
      if (f.length && !(await confirmAsync(describeFindings(m.name, f)))) return;
    }
    let now: ReceiptFacts | null;
    try { now = await loadReceipt(tx.id); } catch { toast('ตรวจประวัติไม่สำเร็จ (ออฟไลน์?) — ยังไม่ได้แก้ไข ลองใหม่อีกครั้ง'); return; }
    if (!now || now.gone) { toast('รายการนี้ถูกยกเลิกหรือแก้ไขไปแล้ว'); return 'changed'; }
    const plan = planEdit(now, to.qty, to.waiting, to.keep, to.lender), shown = planEdit(seen, to.qty, to.waiting, to.keep, to.lender);
    if (!plan.rowChanged && !plan.statusChanged) return 'changed';
    if (plan.stop || plan.keep !== shown.keep || plan.statusChanged !== shown.statusChanged) { toast('มีการนับหรือเคลื่อนไหวเพิ่มเมื่อครู่ — ดูตัวเลขล่าสุดแล้วกดบันทึกอีกครั้ง'); return 'changed'; }
    const at = Date.now(), came = receivedTs(tx), open = now.waiting, lots = now.lots, still = !!plan.keep, lender = to.waiting ? to.lender ?? '' : '', lentBefore = lenderOf(tx), id = plan.rowChanged ? editedId(tx.id) : tx.id, u = ' ' + tx.unit;
    const slip = open?.slip ?? slipNoOf(tx.note), named = parseReceiveNote(tx.note)!.lotLabel, lotNo = open?.lotNo ?? (named === lotLabel(undefined) ? '' : named);
    // a receipt that was waiting once before has used its own id up
    const fresh = !to.waiting ? null : plan.rowChanged ? id : open ? null : now.advances.length ? id + 'a' + now.advances.length : id;
    const newWaiting = { medId: m.id, name: tx.name, unit: tx.unit, qty: to.qty, settled: 0, open: true, slip, lotNo, txId: id, ts: open?.ts ?? came, by: me, ...(lender ? { lender, ...(open?.due && open.lender === lender ? { due: open.due } : {}) } : {}) };
    let shelfNow: number | null = null;
    try {
      await sendOnce(() => runTx(async (trx) => {
        const row = txRef(tx.id + 'x'), old = await trx.get(row);
        if (old.exists()) { const o = old.data() as { ts?: number; by?: string; qty?: number }; if (plan.rowChanged && o.by === me && (o.ts === at || o.ts === at + 1)) return; throw new Error('edit-gone'); }
        const a = open ? (await trx.get(advanceRef(open.id))).data() as Advance | undefined : undefined;
        if (open && !a?.open) { if (!plan.rowChanged && a?.closedTs === at) return; throw new Error('edit-gone'); }
        if (a && a.settled > 0) throw new Error('edit-gone');
        const there = fresh && !plan.rowChanged ? await trx.get(advanceRef(fresh)) : null;
        if (there?.exists()) { if ((there.data() as Partial<Advance>).by === me) return; throw new Error('edit-gone'); }
        let used = !plan.qtyChanged; // part of it has moved on, or no balance changes at all
        if (plan.by && !stage) {
          const floor = ((await trx.get(medRef(m.id))).data() as { floor?: number } | undefined)?.floor ?? 0;
          if (floor + plan.by < 0) throw new Error('edit-moved');
          const l = lots[0], on = l ? ((await trx.get(floorLotRef(l.id as FloorLotId))).data() as { qty?: number } | undefined)?.qty ?? 0 : 0;
          used = floor < was;
          trx.update(medRef(m.id), { floor: floor + plan.by }); shelfNow = floor + plan.by;
          if (l) trx.update(floorLotRef(l.id as FloorLotId), { qty: Math.max(0, on + plan.by) });
        } else if (plan.by) {
          const mine = await Promise.all(lots.map(async (l) => ({ ...l, qty: ((await trx.get(lotRef(l.id))).data() as { qty?: number } | undefined)?.qty ?? 0 })));
          const change = changeLots(mine, plan.by); if (!change) throw new Error('edit-moved');
          used = mine.reduce((n, l) => n + l.qty, 0) < was;
          for (const [lot, qty] of change.set) trx.update(lotRef(lot), { qty });
          if (change.add) { const nr = newLotRef(); trx.set(nr, { code: genLotCode(m.code, m.id, nr.id), medId: m.id, ...(lotNo ? { lotNo } : {}), qty: change.add, loc: 'ชั้น bulk' }); }
        }
        if (open && (plan.rowChanged || !to.waiting)) trx.update(advanceRef(open.id), { open: false, closedBy: me, closedTs: at, closedNote: to.waiting ? (plan.qtyChanged ? 'แก้จำนวนเป็น ' + nf(to.qty) : lender ? 'แก้ไขเป็น' + loanText(lender) : 'แก้ไขเป็นรอตรวจรับ') : 'แก้ไขเป็นผ่านตรวจรับแล้ว' });
        if (fresh) trx.set(advanceRef(fresh), newWaiting);
        if (!plan.rowChanged) return;
        const boxes = (n: number) => (m.packSize ? boxBreakdownLabel({ packSize: m.packSize, unit: tx.unit }, n) : undefined);
        // The card shows the balance after either row. Once part of the goods has gone, cancelling first would take it below zero for a moment, so the new row goes first.
        trx.set(row, { type: 'count', name: tx.name, medId: m.id, qty: still ? 0 : -was, ...(still ? { reportedQty: -was } : {}), unit: tx.unit, reason: REVERSAL_PREFIX + 'รับเข้า', note: '#' + tx.id + ' · ยกเลิกรับเข้า (' + (plan.qtyChanged ? 'แก้จำนวนเป็น ' + nf(to.qty) : 'แก้ประเภทการรับ') + (still ? ' ยอดไม่เปลี่ยน' : '') + ') ' + nf(was) + u, loc: place, by: me, ts: used ? at + 1 : at });
        trx.set(txRef(id), {
          type: 'receive_from_central', name: tx.name, medId: m.id, qty: still ? 0 : to.qty, ...(still ? { reportedQty: to.qty } : {}), reason: (still ? COUNTED_IN_REASON + ' · ' : '') + editedReason(came) + (lender ? ' · ' + loanText(lender) : ''), unit: tx.unit, from: lender || (lentBefore ? undefined : tx.from) || 'คลังยาใหญ่', to: place,
          note: editedNote(tx.note!, { lender, from: plan.qtyChanged ? nf(was) + u : lentBefore ? loanText(lentBefore) : open ? 'รอตรวจรับ' : 'ผ่านตรวจรับแล้ว', boxesFrom: boxes(was), boxesTo: boxes(to.qty), waiting: to.waiting, tail: still ? ' — นับสต็อกแล้ว ยอดไม่เปลี่ยน' : stage ? '' : ' — ไม่มี substock ขึ้นหน้างานทันที' }), by: me, ts: used ? at : at + 1,
        });
      }), netWaiting);
    } catch (e) {
      const why = (e as Error)?.message;
      if (why === 'edit-gone' || why === 'edit-moved') { toast(why === 'edit-gone' ? 'รายการนี้ถูกแก้ไขจากเครื่องอื่นแล้ว' : 'ยอดเปลี่ยนไปเมื่อครู่ ของชุดนี้เหลือไม่พอให้ลด — ดูตัวเลขล่าสุดอีกครั้ง'); return 'changed'; }
      toastErr(e, 'แก้ไขไม่สำเร็จ ลองใหม่อีกครั้ง'); return;
    }
    if (shelfNow != null && plan.by < 0) void trimShelf.current([{ id: m.id, took: 0, after: shelfNow }]);
    if (plan.rowChanged) {
      void correctReceiptOnRound(m.id, (lender ? 0 : to.qty) - (lentBefore ? 0 : was), came); // a loan is no delivery of the warehouse
      if (tx.note?.includes('ใบคลัง')) movePricePoint(m.id, tx.id, id, to.qty).then(() => { medPricesCache.current = null; }, () => { /* no price was kept for it */ });
    } else void logAudit({ type: 'med_edited', note: (to.waiting ? 'แก้เป็นรอตรวจรับ ' : 'แก้เป็นผ่านตรวจรับแล้ว ') + tx.name + ' ' + nf(was) + u + ' (' + recvNoLabel(slip) + ') — ยอดไม่เปลี่ยน' });
    if (open || to.waiting) void refreshAdvances();
    hapticSuccess();
    toast('แก้ไขแล้ว · ' + tx.name + (plan.qtyChanged ? ' ' + nf(was) + ' → ' + nf(to.qty) + u : '') + (plan.statusChanged ? ' · ' + (lender ? loanText(lender) : to.waiting ? 'รอตรวจรับ' : 'ผ่านตรวจรับแล้ว') : '') + (plan.by ? '' : ' · ยอดไม่เปลี่ยน'));
    return 'saved';
  }), [state.meds, state.role, sub, userName, toast, toastErr, guardOnce, confirmAsync, loadReceipt, runTx, netWaiting, correctReceiptOnRound, logAudit, refreshAdvances]);

  // ---------- today's returns: duplicate warning + cancel ----------
  const refreshTodayReturns = useCallback(async () => {
    try {
      const today = isoDate(Date.now());
      const rows = await withTimeout(fetchDrugReturnsByDateRange(today, today));
      patch({ todayReturns: rows.slice().sort((a, b) => b.ts - a.ts) });
    } catch { /* offline / slow: keep whatever we had — the warning is a safety net, never a blocker */ }
  }, [patch]);

  const followTodayReturns = useCallback(() => {
    let off = () => {}, next = 0;
    const start = () => {
      void refreshTodayReturns();
      off = watchReturnsOf(isoDate(Date.now()), (rows) => patch({ todayReturns: rows.sort((a, b) => b.ts - a.ts) }), (e) => listenerFailed('returns', e));
      next = window.setTimeout(() => { off(); start(); }, DAY - ((Date.now() + 7 * 3600000) % DAY) + 1000); // a night shift works past midnight: then "today" is another day
    };
    start();
    return () => { off(); window.clearTimeout(next); };
    // `syncTry`: a new function = the screen follows again after the list was lost
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTodayReturns, patch, listenerFailed, syncTry]);

  // "Has the daily HOSxP file been attached?" needs the last reconcile date. The live txs window (newest 300) normally holds one, but after
  // a busy stretch it can scroll out — then ONE cheap indexed read finds it (once per sign-in). See utils/selectors reconcileReminder().
  const fetchedReconcileRef = useRef(false);
  // LIVE rows only: a window that holds nothing but cancelled (reversed) reconciles proves no coverage, so the server fallback below must still run.
  const windowHasReconcile = useMemo(() => lastReconcileCoveredToIso(state.txs) !== null, [state.txs]); // a window holding only an implausible (pre-launch) covered date proves nothing either
  useEffect(() => {
    if (state.authStatus !== 'signedIn') { fetchedReconcileRef.current = false; return; }
    if (!state.dbReady || windowHasReconcile || state.txs.length === 0 || fetchedReconcileRef.current) return;
    fetchedReconcileRef.current = true;
    fetchLatestReconcileRow()
      .then((row) => patch({ lastReconcileFetched: { coveredTo: row?.coveredTo ?? null, uncertain: !!row && row.reason.startsWith('ย้อนการตัดยอด') } }))
      .catch(() => { fetchedReconcileRef.current = false; });
  }, [state.authStatus, state.dbReady, state.txs.length, windowHasReconcile, patch]);

  // Which days have a file at all (about one read per file, three weeks back): "deducted up to the 3rd" does not show that the 25th–29th were never attached.
  // Read once the app has settled, and again after a file was deducted or taken back here.
  const deductedAt = state.reconcileResult?.at, undoneNow = state.reconcileResult?.undone;
  const haveTxs = state.txs.length > 0;
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady || !haveTxs) return;
    let off = false;
    const t = window.setTimeout(() => { void (async () => {
      try {
        const spans = await fetchCoveredSpans(isoDate(Date.now() - HOLE_LOOKBACK_DAYS * DAY));
        const sure = await Promise.all(spans.map(async ({ from, to, undone }) => (!undone || priorReconcileByMed((await fetchTxsByCoveredRange(from, to)).docs.map((d) => d.data() as Tx), from, to).size ? [{ from, to }] : [])));
        if (!off) patch({ hosxpSpans: sure.flat() });
      } catch { /* offline: the home screen simply does not mention missing days */ }
    })(); }, 1200);
    return () => { off = true; window.clearTimeout(t); };
  }, [state.authStatus, state.dbReady, haveTxs, deductedAt, undoneNow, patch]);

  /** Same patient already had this drug returned today (and not cancelled) — usually a double tap or a repeated entry. */
  const returnedTodayFor = useCallback((hn: string, medId: string) => {
    const cancelled = reversedIds(state.todayReturns);
    return state.todayReturns.find((r) => r.date === isoDate(Date.now()) && r.hn === hn && r.medId === medId && !!r.id && !cancelled.has(r.id) && !r.reason.startsWith(REVERSAL_PREFIX));
  }, [state.todayReturns]);

  // "HN|drug" repeats the person already said yes to while filling the cart, so saving does not ask the same question again.
  const returnDupOkRef = useRef(new Set<string>());

  const reverseReturn = useCallback(guardOnce('returnReverse', async (rec: import('../types').DrugReturnRecord) => {
    if (!rec.id || rec.reason.startsWith(REVERSAL_PREFIX)) return;
    if (reversedIds(state.todayReturns).has(rec.id)) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); return; }
    if (!(await confirmAsync(
      'ยกเลิกรายการคืนยานี้?\nHN ' + rec.hn + ' · ' + rec.medName + ' ' + nf(rec.qty) + ' ' + rec.unit
      + ((state.meds.find((m) => m.id === rec.medId)?.lastCountTs ?? 0) > rec.ts ? '\nนับชั้นหลังคืนแล้ว ยอดชั้นจึงคงตามที่นับ' : '\nระบบจะหักยอดหน้างานออกตามจำนวนที่คืน') + ' และบันทึกเป็นรายการ "ยกเลิก" (ประวัติเดิมไม่ถูกลบ)'
    ))) return;
    const now = Date.now();
    let removed = 0, shelfNow = 0, recounted = false; // the shelf was counted after the return: that number already is what stands there
    try {
      const first = await cancelOnce(rec.id, async (trx, row) => {
        const ref = medRef(asMedId(rec.medId));
        const snap = await trx.get(ref);
        if (!snap.exists()) throw Object.assign(new Error('med missing'), { code: 'med-missing' });
        const now0 = snap.data() as { floor?: number; lastCountTs?: number }, before = now0.floor ?? 0;
        recounted = (now0.lastCountTs ?? 0) > rec.ts;
        removed = recounted ? 0 : Math.min(before, rec.qty); // never below 0: the shelf may already have been used since the return
        if (!recounted) trx.update(ref, { floor: before - removed }); shelfNow = before - removed;
        trx.set(row, {
          type: 'return', name: rec.medName, medId: rec.medId, qty: 0 - removed, unit: rec.unit,
          reason: REVERSAL_PREFIX + rec.reason, note: reversalNote(rec.id as string, removed, rec.unit) + (recounted ? KEPT_COUNT : '') + ' · HN ' + rec.hn,
          loc: 'floor', by: userName(), ts: now,
        } satisfies Omit<import('../types').Tx, 'id'>);
        trx.set(drugReturnRef(row.id), {
          medId: rec.medId, medName: rec.medName, medCode: rec.medCode, unit: rec.unit, category: rec.category,
          hn: rec.hn, qty: rec.qty, unitPrice: rec.unitPrice, value: rec.value,
          reason: REVERSAL_PREFIX + rec.reason, note: reversalNote(rec.id as string, removed, rec.unit),
          date: isoDate(now), ts: now, by: userName(),
        } satisfies import('../types').DrugReturnRecord);
      });
      if (!first) { toast('รายการนี้ถูกยกเลิกไปแล้ว'); void refreshTodayReturns(); return; }
      if (removed) void trimShelf.current([{ id: rec.medId, took: 0, after: shelfNow }]);
      hapticSuccess();
      toast('ยกเลิกรายการคืนแล้ว · ' + rec.medName + ' −' + nf(removed) + ' ' + rec.unit + (recounted ? ' (นับชั้นหลังคืนแล้ว ยอดคงตามที่นับ)' : removed < rec.qty ? ' (ชั้นเหลือไม่พอ หักได้เท่าที่มี)' : ''));
      void refreshTodayReturns();
    } catch (e) {
      if ((e as { code?: string }).code === 'med-missing') toast('ยานี้ถูกลบออกจากระบบแล้ว — ยกเลิกไม่ได้');
      else toastErr(e, 'ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [state.todayReturns, state.meds, userName, toast, toastErr, guardOnce, confirmAsync, refreshTodayReturns, cancelOnce]);

  // ---------- ตะกร้าคืนยา (return cart) — see ReturnCartItem's own doc comment (types.ts) for
  // the real-world request this answers ----------
  // Adds the currently-picked drug (adjMed/adjQty/adjReason/adjNote) as one line in the cart,
  // then resets only those per-drug fields — same "what needs clearing between items" split
  // commitAdjust's own flow-friction fix uses, mirrored the other way: here it's the DRUG that
  // changes between adds and the HN that stays, so adjHn is deliberately the one field this
  // does NOT touch.
  const addToReturnCart = useCallback(async () => {
    const m = state.meds.find((x) => x.id === state.adjMed);
    const q = parseIntSafe(state.adjQty);
    if (!m || !q || !state.adjReason) { toast('ต้องเลือกยา จำนวน และเหตุผลให้ครบ'); return; }
    // Bug fix (typo safety net, found auditing "หน้างานจริง" use): every other manually-typed-
    // quantity floor-mutating action (commitCount/commitAllCounts/commitAllSubCounts, addRecv,
    // commitWardMove/commitAdjust — the last two fixed this session) flags a quantity implausible
    // relative to the med's own par level before committing — the return-cart path shares the
    // same `state.adjQty` field and UI as commitAdjust but is a structurally separate function, so
    // that fix never carried over here. A fat-fingered return quantity (e.g. "500" instead of
    // "50") used to silently add unverified excess stock via `increment()` with zero warning —
    // arguably worse than commitAdjust's own gap, since there's no "insufficient" ceiling possible
    // on an increment at all.
    if (q > Math.max(m.parFloor, 20) * 8 && !(await confirmAsync(
      'จำนวนที่กรอก (' + nf(q) + ' ' + m.unit + (boxSum(q, m.packSize) ? ' = ' + boxSum(q, m.packSize) : '') + ') มากผิดปกติเมื่อเทียบกับ par (' + nf(m.parFloor) + ') ของ '
      + m.name + ' พิมพ์จำนวนถูกต้องแล้วใช่ไหม?'
    ))) return;
    const dupToday = returnedTodayFor(state.adjHn.trim(), m.id);
    const editIdx = state.returnCartEdit != null && state.returnCartEdit < state.returnCart.length ? state.returnCartEdit : null;
    const dupInCart = state.returnCart.some((it, j) => it.medId === m.id && j !== editIdx);
    if ((dupToday || dupInCart) && !(await confirmAsync(
      dupInCart ? m.name + ' อยู่ในตะกร้าคืนยาของ HN นี้แล้ว — เพิ่มซ้ำอีกรายการใช่ไหม?'
        : 'HN ' + state.adjHn.trim() + ' เพิ่งคืน ' + m.name + ' ไปแล้ววันนี้ (' + nf(dupToday!.qty) + ' ' + m.unit + ') — คืนซ้ำอีกครั้งใช่ไหม?\n(ถ้าเป็นการกดซ้ำ ให้ยกเลิกรายการที่ซ้ำจากรายการคืนวันนี้)'
    ))) return;
    if (dupToday && !dupInCart) returnDupOkRef.current.add(state.adjHn.trim() + '|' + m.id);
    const item: ReturnCartItem = { medId: m.id, medName: m.name, medCode: m.code, unit: m.unit, qty: q, reason: state.adjReason, note: state.adjNote || '—', category: categoryOf(m), unitPrice: m.price };
    // Editing a line: replace it where it was (keeps the cart order the person is used to) instead of appending a duplicate.
    patch((st) => ({
      returnCart: editIdx != null ? st.returnCart.map((it, j) => (j === editIdx ? item : it)) : [...st.returnCart, item],
      returnCartEdit: null, adjMed: null, adjSearch: '', adjQty: '', adjReason: '', adjNote: '',
    }));
    hapticSuccess();
  }, [state.meds, state.adjMed, state.adjQty, state.adjReason, state.adjNote, state.adjHn, state.returnCart, state.returnCartEdit, toast, patch, confirmAsync, returnedTodayFor]);

  const removeReturnCartItem = useCallback((i: number) => patch((st) => {
    const e = st.returnCartEdit;
    const left = st.returnCart.filter((_, j) => j !== i);
    const base = { returnCart: left, ...(left.length === 0 ? { returnCartRestored: false } : {}) };
    if (e == null) return base;
    // Removing the line being edited abandons the edit (form cleared); removing one above it shifts the edit index down.
    if (e === i) return { ...base, returnCartEdit: null, adjMed: null, adjSearch: '', adjQty: '', adjReason: '', adjNote: '' };
    return { ...base, returnCartEdit: i < e ? e - 1 : e };
  }), [patch]);


  const editReturnCartItem = useCallback(async (i: number) => {
    const it = state.returnCart[i];
    if (!it) return;
    if (!state.meds.find((x) => x.id === it.medId)) { toast('ยานี้ถูกลบออกจากระบบแล้ว — แก้ไขไม่ได้ ให้ลบรายการนี้แล้วเพิ่มใหม่'); return; }
    // A half-filled form (a different drug typed but not yet added) would be overwritten — ask first.
    if (state.returnCartEdit == null && state.adjMed && (state.adjQty || state.adjReason) && !(await confirmAsync('ข้อมูลที่กรอกค้างอยู่ในฟอร์มจะถูกแทนที่ด้วยรายการที่เลือกแก้ไข — ดำเนินการต่อ?'))) return;
    patch({ adjMed: it.medId as MedId, adjSearch: it.medName, adjQty: String(it.qty), adjReason: it.reason, adjNote: it.note === '—' ? '' : it.note, returnCartEdit: i });
  }, [state.returnCart, state.meds, state.returnCartEdit, state.adjMed, state.adjQty, state.adjReason, patch, toast, confirmAsync]);

  const cancelReturnCartEdit = useCallback(() => patch({ returnCartEdit: null, adjMed: null, adjSearch: '', adjQty: '', adjReason: '', adjNote: '' }), [patch]);
  const dismissReturnSaved = useCallback((reuseHn?: boolean) => patch(reuseHn && state.lastReturnSaved ? { lastReturnSaved: null, adjHn: state.lastReturnSaved.hn } : { lastReturnSaved: null }), [patch, state.lastReturnSaved]);

  // One transaction for the WHOLE batch (one item or many — the caller decides), not a loop of
  // separate commitAdjust-style calls — a dropped connection partway through a loop would leave
  // some of this one patient's drugs recorded as returned and others not, exactly the "ledger
  // drift" class of bug this codebase has fixed elsewhere (see commitReceive/commitAdjust's own
  // notes on folding separate writes into one atomic transaction). Shared by commitSingleReturn
  // (ทีละตัว — one item, immediate commit) and commitReturnCart (ทีละหลายตัว — the queued cart)
  // below, both real-world request: "อยากให้เลือกคืนยาได้ทั้งแบบทีละตัวยา หรือทีละหลายๆตัวยา".
  //
  // Bug fix (Firestore read-budget waste, same mechanism as commitReconcile's FEFO_LOT_CAP and
  // commitTransfer's FEFO-cap fixes above): this used to trx.get() every UNIQUE med in the cart
  // first, purely to compute an absolute `after = before + qty` floor value to write — one real
  // read per distinct drug, each a genuinely different document (unlike a repeated myProfile()
  // check on the same signed-in user's own profile doc, these are never cached against each
  // other). ตะกร้าคืนยา has no size cap — a single patient returning several discharge drugs in
  // one visit is exactly the scenario this flow exists for — so that read count scaled directly
  // with how many distinct drugs one patient returned, sharing the same transaction-wide
  // Firestore 20 get()/exists()-call budget as every write below; a return of enough distinct
  // drugs could hit the same permission-denied wall the #163 production incident did. Writing
  // `floor: increment(it.qty)` instead needs no read at all — it's a server-side transform that
  // correctly stacks even when the same med appears on more than one cart line (every other
  // multi-write-per-doc transaction in this file already relies on that), so the logged qty for
  // each line is always exactly `it.qty` regardless of any other line — nothing to read first.
  // Bug fix (data integrity, found auditing "หน้างานจริง" use): this used to read `m` from
  // state.meds (the client cache) via a non-null-asserted `.find()!` INSIDE the transaction — a
  // med deleted between opening the return screen and confirming (a real window: picking the
  // drug, typing qty/reason/HN) made that assertion throw a bare TypeError with no `.code`,
  // surfaced as an unhelpful generic toast — worse than the already-fixed "รายการถูกลบ" message
  // commitReceive/commitTransfer give for the same class of gap. Fixed WITHOUT adding a live
  // trx.get() per item (which would reintroduce exactly the Firestore read-budget risk this
  // function's own FEFO_LOT_CAP-style fix above deliberately eliminated — a return of several
  // distinct drugs could cost a read each, same failure class as the #163 production incident):
  // `category`/`unitPrice` are now captured into the cart item at ADD time (addToReturnCart/
  // commitSingleReturn, same vintage as medName/medCode/unit, which were already captured that
  // way), so this needs no med lookup — live, cached, or otherwise — at all. A med deleted after
  // being added to the cart is still caught, just one level up: commitReturnCart's own
  // `missingMed` pre-check (and the `!m` guard commitSingleReturn already has) before this even
  // runs, not inside the transaction.
  const writeReturnBatch = useCallback(async (items: ReturnCartItem[], hn: string) => {
    const now = Date.now();
    await bookOnce('return', JSON.stringify(items), async (trx, row) => {
      items.forEach((it, i) => {
        trx.update(medRef(it.medId), { floor: increment(it.qty) });
        trx.set(row(i), {
          type: 'return', name: it.medName, medId: it.medId, qty: it.qty, unit: it.unit,
          reason: it.reason, note: it.note, loc: 'floor', by: userName(), ts: now,
        } satisfies Omit<import('../types').Tx, 'id'>);
        trx.set(drugReturnRef(row(i).id), {
          medId: it.medId, medName: it.medName, medCode: it.medCode, unit: it.unit, category: it.category,
          hn, qty: it.qty, unitPrice: it.unitPrice, value: it.qty * it.unitPrice,
          reason: it.reason, note: it.note, date: isoDate(now), ts: now, by: userName(),
        } satisfies import('../types').DrugReturnRecord);
      });
    }, () => undefined, { who: hn });
  }, [userName, bookOnce]);

  // ทีละตัว (single) — real-world request: "อยากให้เลือกคืนยาได้ทั้งแบบทีละตัวยา หรือทีละหลายๆ
  // ตัวยา" — the ตะกร้าคืนยา flow (addToReturnCart/commitReturnCart) is genuinely better for one
  // patient returning several drugs, but adds a second tap ("เพิ่มลงตะกร้า" then "บันทึกรับคืน
  // ทั้งหมด") for the common case of just one. This commits the currently-picked drug directly,
  // never touching returnCart at all — then resets EVERY return field (med/qty/reason/note/HN),
  // unlike the cart flow's add (which keeps HN for the next drug): a single-item commit is a
  // complete, standalone action with no "next drug, same patient" expectation to preserve state
  // for, and clearing HN here closes off any risk of a later return being misattributed to a
  // patient from a commit that's already finished.
  const commitSingleReturn = useCallback(guardOnce('returnSingle', async (ask?: unknown) => {
    const m = state.meds.find((x) => x.id === state.adjMed);
    const q = parseIntSafe(state.adjQty);
    if (!m || !q || !state.adjReason) { toast('ต้องเลือกยา จำนวน และเหตุผลให้ครบ'); return; }
    if (!state.adjHn.trim()) { toast('ต้องกรอก HN ผู้ป่วยสำหรับการคืนยา'); return; }
    // Bug fix (typo safety net, found auditing "หน้างานจริง" use): same gap as addToReturnCart's
    // own fix right above — this direct single-item commit path never went through that check.
    const review = ask === true, huge = hugeQty(q, m);
    if (!review && huge && !(await confirmAsync(
      'จำนวนที่กรอก (' + nf(q) + ' ' + m.unit + (boxSum(q, m.packSize) ? ' = ' + boxSum(q, m.packSize) : '') + ') มากผิดปกติเมื่อเทียบกับ par (' + nf(m.parFloor) + ') ของ '
      + m.name + ' พิมพ์จำนวนถูกต้องแล้วใช่ไหม?'
    ))) return;
    const dupToday = returnedTodayFor(state.adjHn.trim(), m.id);
    if (!review && dupToday && !(await confirmAsync(
      'HN ' + state.adjHn.trim() + ' เพิ่งคืน ' + m.name + ' ไปแล้ววันนี้ (' + nf(dupToday.qty) + ' ' + m.unit + ') — คืนซ้ำอีกครั้งใช่ไหม?\n(ถ้าเป็นการกดซ้ำ ให้ยกเลิกรายการที่ซ้ำจากรายการคืนวันนี้)'
    ))) return;
    const hn = state.adjHn.trim();
    const item: ReturnCartItem = { medId: m.id, medName: m.name, medCode: m.code, unit: m.unit, qty: q, reason: state.adjReason, note: state.adjNote || '—', category: categoryOf(m), unitPrice: m.price };
    if (review && !(await askSave({
      title: 'รับคืนยาจากผู้ป่วย ถูกต้องไหม?', drug: { id: m.id, name: m.name, code: m.code }, ...entered(q, m),
      moves: [{ place: 'ชั้นหน้างาน', from: m.floor, to: m.floor + q, by: q, unit: m.unit }],
      facts: [['HN', hn], ['เหตุผล', state.adjReason], ...(state.adjNote ? [['หมายเหตุ', state.adjNote] as [string, string]] : [])],
      warn: [...(huge ? [huge] : []), ...(dupToday ? ['HN นี้เพิ่งคืนยานี้ไปแล้ววันนี้ ' + nf(dupToday.qty) + ' ' + m.unit + ' — คืนซ้ำอีกครั้งใช่ไหม?'] : [])],
      yes: 'ยืนยันรับคืน ' + entered(q, m).amount,
    }))) return;
    try {
      await writeReturnBatch([item], hn);
      void refreshTodayReturns();
      patch({ adjMed: null, adjSearch: '', adjQty: '', adjReason: '', adjNote: '', adjHn: '', lastReturnSaved: { ts: Date.now(), hn, items: 1, value: q * m.price, names: [m.name] } });
      hapticSuccess();
      toast('บันทึกรับคืนแล้ว · ' + m.name + ' +' + nf(q) + ' ' + m.unit);
    } catch (e) {
      toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [state.meds, state.adjMed, state.adjQty, state.adjReason, state.adjNote, state.adjHn, writeReturnBatch, toast, toastErr, patch, guardOnce, confirmAsync, returnedTodayFor, refreshTodayReturns]);

  const commitReturnCart = useCallback(guardOnce('returnCart', async (ask?: unknown) => {
    const items = state.returnCart;
    if (!items.length) return;
    if (!state.adjHn.trim()) { toast('ต้องกรอก HN ผู้ป่วยสำหรับการคืนยา'); return; }
    // A line is loaded in the form for editing: saving the whole cart now would silently keep its OLD values.
    if (state.returnCartEdit != null) { toast('กำลังแก้ไขรายการในตะกร้าอยู่ — กด “บันทึกการแก้ไข” หรือ “ยกเลิกแก้ไข” ก่อน'); return; }
    // Bug fix (data integrity): same class of gap commitReceive's own missingMed check closes —
    // the cart is purely local state, never reflected in Firestore until this commit, so nothing
    // stops a med in it from being deleted (another device, another tab) in the gap between
    // adding it here and confirming the whole batch.
    const missingMed = items.some((it) => !state.meds.find((x) => x.id === it.medId));
    if (missingMed) { toast('มีรายการที่ถูกลบออกจากระบบไปแล้ว — กลับไปลบรายการนั้นออกจากตะกร้าก่อน'); return; }
    const hn = state.adjHn.trim();
    // Bug fix: a cart restored after a crash/reload comes back without its HN (HN is never stored on the device), so the HN in
    // the field may be the NEXT patient's. Ask once before saving it under that HN.
    const review = ask === true;
    if (!review && state.returnCartRestored && !(await confirmAsync(
      'ตะกร้าคืนยานี้กู้คืนมาหลังแอปปิด/รีโหลด (' + items.length + ' รายการ: ' + items.slice(0, 3).map((i) => i.medName).join(', ') + (items.length > 3 ? ' …' : '') + ')\nเป็นยาที่ผู้ป่วย HN ' + hn + ' คืนใช่ไหม?'
    ))) return;
    // Bug fix: the "already returned today" question was asked only while adding a drug, against the HN typed at THAT moment. Filling the
    // cart first and typing (or correcting) the HN afterwards skipped it, and the same return could be booked twice.
    const repeats = items.filter((it) => returnedTodayFor(hn, it.medId) && !returnDupOkRef.current.has(hn + '|' + it.medId));
    if (!review && repeats.length && !(await confirmAsync(
      'HN ' + hn + ' เพิ่งคืนยาเหล่านี้ไปแล้ววันนี้:\n' + repeats.map((it) => '• ' + it.medName + ' (คืนไปแล้ว ' + nf(returnedTodayFor(hn, it.medId)!.qty) + ' ' + it.unit + ')').join('\n')
      + '\nบันทึกคืนซ้ำอีกครั้งใช่ไหม?'
    ))) return;
    if (review && !(await askSave({
      title: 'รับคืนยา ' + nf(items.length) + ' รายการ ถูกต้องไหม?', facts: [['HN', hn], ['เข้าที่', 'ชั้นหน้างาน']],
      items: items.map((it) => ({ id: it.medId, name: it.medName, text: '+' + nf(it.qty) + ' ' + it.unit, warn: repeats.includes(it) ? 'HN นี้เพิ่งคืนยานี้ไปแล้ววันนี้ ' + nf(returnedTodayFor(hn, it.medId)!.qty) + ' ' + it.unit : undefined })),
      warn: [...(state.returnCartRestored ? ['ตะกร้านี้กู้คืนมาหลังแอปปิด — ตรวจว่าเป็นยาของ HN ' + hn + ' จริง'] : [])],
      yes: 'ยืนยันรับคืน ' + nf(items.length) + ' รายการ',
    }))) return;
    try {
      await writeReturnBatch(items, hn);
      returnDupOkRef.current.clear();
      void refreshTodayReturns();
      patch({ returnCart: [], returnCartEdit: null, returnCartRestored: false, adjHn: '', lastReturnSaved: { ts: Date.now(), hn, items: items.length, value: items.reduce((v, it) => v + it.qty * it.unitPrice, 0), names: items.map((it) => it.medName) } });
      hapticSuccess();
      toast('บันทึกรับคืนแล้ว · HN ' + hn + ' · ' + items.length + ' รายการ');
    } catch (e) {
      // Bug fix (debugging gap, found auditing "หน้างานจริง" use): this whole cart commits as ONE
      // shared transaction (same shape as commitTransfer's own cart), so there's no single item
      // to blame for an unexpected failure — but naming every item actually in the cart is still
      // strictly more than the fully anonymous fallback this used to show, same fix commitTransfer
      // already got this session.
      toastErr(e, 'บันทึกไม่สำเร็จ (รายการ: ' + items.map((i) => i.medName).join(', ') + ') ลองใหม่อีกครั้ง');
    }
  }), [state.returnCart, state.returnCartEdit, state.returnCartRestored, state.adjHn, state.meds, writeReturnBatch, toast, toastErr, patch, guardOnce, confirmAsync, refreshTodayReturns, returnedTodayFor]);

  const scrapLot = useCallback(guardOnce('scrapLot', async (lotId: LotId) => {
    const l = state.lots.find((x) => x.id === lotId);
    if (!l) return;
    const m = state.meds.find((x) => x.id === l.medId);
    if (!m) return;
    // Bug fix (workflow safety): this zeroes a real lot's qty permanently with no undo — every
    // other destructive action in the app (delete med, full reset, merge wards) confirms first,
    // but this one, despite being the single most common destructive tap on the floor (scrapping
    // an expired lot), fired instantly. One line, not the heavier typed-confirmation used for
    // bulk/admin actions, since this is routine day-to-day work, not a rare admin operation.
    if (!(await confirmAsync('ตัด lot ' + lotLabel(l.lotNo) + ' (' + m.name + ') จำนวน ' + nf(l.qty) + ' ' + m.unit + ' ออกจาก substock ถาวร?\nกู้คืนไม่ได้'))) return;
    try {
      // Bug fix (data integrity): re-read the lot's real qty inside the same transaction that
      // zeroes it and logs the write-off — the old plain updateDoc + separate logTx() could
      // both use a stale local l.qty (understating/overstating the logged write-off value if
      // someone else's transfer/count had already changed this lot) AND leave the two writes
      // non-atomic (see commitAdjust's note on this exact class of gap).
      let realQty = l.qty;
      let alreadyEmpty = false;
      await bookOnce('scrap:' + lotId, lotId, async (trx, row) => {
        const ref = lotRef(lotId);
        const snap = await trx.get(ref);
        realQty = (snap.data() as { qty?: number } | undefined)?.qty ?? l.qty;
        // Another device already scrapped / emptied this lot while the confirm dialog was open: writing again would only add a bogus
        // "หมดอายุ −0" row to the discrepancy log (and re-create the lot doc if it had been deleted).
        alreadyEmpty = !(realQty > 0);
        if (alreadyEmpty) return;
        trx.update(ref, { qty: 0 });
        trx.set(row(0), {
          type: 'expired', name: m.name, medId: m.id, qty: -realQty, unit: m.unit,
          reason: 'หมดอายุ / ใกล้หมดอายุ', note: 'lot ' + lotLabel(l.lotNo) + ' exp ' + expLabel(l.exp) + ' · มูลค่า ' + nf(realQty * m.price) + ' บาท',
          loc: 'substock', by: userName(), ts: Date.now(),
        } satisfies Omit<import('../types').Tx, 'id'>);
      }, () => { alreadyEmpty = false; });
      if (alreadyEmpty) { toast('lot ' + lotLabel(l.lotNo) + ' มียอด 0 อยู่แล้ว (มีคนตัดออกไปก่อนหน้านี้) — ไม่ได้บันทึกซ้ำ'); return; }
      hapticSuccess();
      toast('ตัด lot ' + lotLabel(l.lotNo) + ' ออกจาก substock แล้ว · บันทึกลง discrepancy log');
    } catch (e) {
      toastErr(e, 'ตัด lot ไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [state.lots, state.meds, userName, toast, toastErr, guardOnce, confirmAsync, bookOnce]);

  /** Writes the expiry read off the pack onto a substock lot that has none (or corrects one). A lot's own lotNo/exp are locked by the security rules, so the
   * units move into a lot carrying the real date — merged when that lot already exists — and the balance never changes. `qty` < the lot: only that part. */
  const setLotExpiry = useCallback(guardOnce('setLotExpiry', async (lotId: LotId, v: { exp: number; qty: number; lotNo?: string | undefined }): Promise<boolean> => {
    const l = state.lots.find((x) => x.id === lotId);
    const m = l && state.meds.find((x) => x.id === l.medId);
    if (!l || !m || !(v.qty > 0) || !Number.isFinite(v.exp)) return false;
    if (daysUntil(v.exp) <= 0 && !(await confirmAsync('⚠ ' + m.name + ' หมดอายุแล้ว (' + thDate(v.exp) + ') — บันทึกวันนี้จริงหรือไม่?\nหลังบันทึก ยาจะขึ้นในรายการ “ยาหมดอายุ” ให้ตัดออก และจะไม่ถูกหยิบไปเติมหน้างาน'))) return false;
    const lotNo = v.lotNo ?? (l.lotNo && !/^ปรับยอด/.test(l.lotNo) ? l.lotNo : undefined);
    if (l.exp === v.exp && (l.lotNo ?? '') === (lotNo ?? '')) { toast('วันหมดอายุนี้ตรงกับที่บันทึกไว้แล้ว'); return true; }
    const target = state.lots.find((x) => x.id !== l.id && x.medId === l.medId && x.qty > 0 && x.exp === v.exp && (x.lotNo ?? '') === (lotNo ?? ''));
    try {
      let moved = 0, left: { ref: DocumentReference; from: number; into: number } | null = null;
      const fresh = newLotRef();
      const qtyIn = async (trx: Transaction, ref: DocumentReference) => ((await trx.get(ref)).data() as { qty?: number } | undefined)?.qty ?? 0;
      await runTx(async (trx) => {
        left = null;
        const from = await trx.get(lotRef(l.id));
        const have = (from.data() as { qty?: number } | undefined)?.qty ?? 0;
        const into = target ? await trx.get(lotRef(target.id)) : null;
        const intoQty = (into?.data() as { qty?: number } | undefined)?.qty ?? 0;
        moved = Math.min(v.qty, have);
        if (!(moved > 0)) return;
        trx.update(lotRef(l.id), { qty: have - moved });
        const merge = target && intoQty > 0;
        if (merge) trx.update(lotRef(target.id), { qty: intoQty + moved });
        else trx.set(fresh, { code: genLotCode(m.code, m.id, fresh.id), medId: m.id, ...(lotNo ? { lotNo } : {}), exp: v.exp, qty: moved, loc: l.loc || 'ชั้น bulk' });
        left = { ref: merge ? lotRef(target.id) : fresh, from: have - moved, into: (merge ? intoQty : 0) + moved };
      }, async (trx) => !!left && (await qtyIn(trx, lotRef(l.id))) === left.from && (await qtyIn(trx, left.ref)) === left.into);
      if (!(moved > 0)) { toast('lot นี้ไม่มียอดเหลือแล้ว (มีคนเติม/ตัดออกไปก่อนหน้านี้)'); return false; }
      hapticSuccess();
      toast('บันทึกวันหมดอายุแล้ว · ' + m.name + ' ' + nf(moved) + ' ' + m.unit + ' ถึง ' + thDate(v.exp));
      void logAudit({ type: 'med_edited', note: 'ใส่วันหมดอายุ ' + m.name + ' ' + nf(moved) + ' ' + m.unit + ': ' + expLabel(l.exp) + ' → ' + thDate(v.exp) + (lotNo ? ' · lot ' + lotNo : '') });
      return true;
    } catch (e) { toastErr(e, 'บันทึกวันหมดอายุไม่สำเร็จ ลองใหม่อีกครั้ง'); return false; }
  }), [state.lots, state.meds, toast, toastErr, guardOnce, confirmAsync, runTx, logAudit]);

  // An expired lot on the SHELF. Its number is an estimate (see FloorLot in types.ts), so there are two true answers and the app asks which: the pack was found and
  // thrown away (the shelf balance goes down with it, booked as 'expired'), or it is no longer there (only the lot note goes, the balance was right all along).
  // Until 3.456.4 it was always the second, under the same red "ตัดออก" that does lower the balance for a substock lot, so a discarded pack stayed in the balance.
  const scrapFloorLot = useCallback(guardOnce('scrapFloorLot', async (lotId: FloorLotId) => {
    const l = state.floorLots.find((x) => x.id === lotId);
    if (!l) return;
    const m = state.meds.find((x) => x.id === l.medId);
    if (!m) return;
    const out = Math.min(l.qty, m.floor);
    const note = 'lot ' + lotLabel(l.lotNo) + ' exp ' + expLabel(l.exp);
    const pick = await chooseAsync(m.name + ' ' + note + '\nในแอปมี lot นี้บนชั้น ' + nf(l.qty) + ' ' + m.unit + ' · ยอดชั้นตอนนี้ ' + nf(m.floor) + '\nไปดูที่ชั้นก่อน แล้วเลือกตามที่เจอจริง ถ้าเจอไม่ครบ ' + nf(l.qty) + ' ให้ปิดหน้านี้แล้วนับชั้นแทน',
      [...(out > 0 ? ['ทิ้งครบ ' + nf(out) + ' ' + m.unit + ' — หักยอดชั้นเหลือ ' + nf(m.floor - out)] : []), 'ไม่มีบนชั้นแล้ว — ลบแค่ข้อมูล lot ยอดไม่เปลี่ยน']);
    if (pick === null) return;
    const thrown = out > 0 && pick === 0;
    try {
      let realQty = l.qty;
      let alreadyEmpty = false;
      const ref = floorLotRef(lotId);
      const live = async (trx: Transaction) => ((await trx.get(ref)).data() as { qty?: number } | undefined)?.qty ?? l.qty;
      if (thrown) {
        await bookOnce('scrapf:' + lotId, lotId, async (trx, row) => {
          const have = await live(trx);
          const floor = ((await trx.get(medRef(m.id))).data() as { floor?: number } | undefined)?.floor ?? m.floor;
          // no more than was shown in the question, than the lot still has, than stands on the shelf
          realQty = Math.min(out, have, floor);
          alreadyEmpty = !(realQty > 0);
          if (alreadyEmpty) return;
          trx.update(ref, { qty: 0 });
          trx.update(medRef(m.id), { floor: floor - realQty });
          trx.set(row(0), {
            type: 'expired', name: m.name, medId: m.id, qty: -realQty, unit: m.unit,
            reason: 'หมดอายุ / ใกล้หมดอายุ', note: note + ' · บนชั้น · มูลค่า ' + nf(realQty * m.price) + ' บาท',
            loc: 'floor', by: userName(), ts: Date.now(),
          } satisfies Omit<import('../types').Tx, 'id'>);
        }, (row) => { alreadyEmpty = false; realQty = -Number(row.qty ?? 0); });
      } else {
        await runTx(async (trx) => {
          realQty = await live(trx);
          // Another device already emptied this lot while the question was open.
          alreadyEmpty = !(realQty > 0);
          if (alreadyEmpty) return;
          trx.update(ref, { qty: 0 });
        }, async (trx) => !alreadyEmpty && ((await trx.get(ref)).data() as { qty?: number } | undefined)?.qty === 0);
      }
      if (alreadyEmpty) { toast('lot ' + lotLabel(l.lotNo) + ' มียอด 0 อยู่แล้ว (มีคนตัดออกไปก่อนหน้านี้) — ไม่ได้บันทึกซ้ำ'); return; }
      hapticSuccess();
      toast(thrown ? 'ตัดยาหมดอายุบนชั้นแล้ว · ' + m.name + ' −' + nf(realQty) + ' ' + m.unit : 'ลบข้อมูล lot ' + lotLabel(l.lotNo) + ' บนชั้นแล้ว · ยอดชั้นไม่เปลี่ยน');
    } catch (e) {
      toastErr(e, 'ตัด lot ไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [state.floorLots, state.meds, userName, toast, toastErr, guardOnce, chooseAsync, bookOnce, runTx]);

  // ---------- report ----------
  const setReportTab = useCallback((t: AppState['reportTab']) => patch({ reportTab: t }), [patch]);

  const exportReportCsv = useCallback(async () => {
    const st = state;
    // 'kpi'/'usage'/'stockasof' never actually reach here — ReportScreen hides this generic
    // export button for all three in favor of their own date-range-scoped export
    // (exportDailyMetricsCsv / exportUsageHistoryCsv / exportStockAsOfCsv) — but the map still
    // needs every ReportTab key to satisfy state.reportTab's type below.
    const names = REPORT_FILES;
    // Bug fix (report accuracy): ReportScreen.tsx dropped OPD/IPD ward tabs a while back ("reports
    // always cover the whole formulary" — see its own comment) and every on-screen computation
    // there (aging/category/turn/insights/exec/disc) reads straight from state.meds.filter(active)
    // or state.txs with NO ward filtering at all — but this export kept scoping every branch to
    // st.wardFilter, a value ReportScreen.tsx itself never reads or sets. That value is just
    // whatever wardFilter happens to be left over from another screen (e.g. MedsScreen) — a
    // pharmacist could open Report, look at the whole-formulary aging/category/turnover numbers
    // on screen, click "Export CSV", and get a spreadsheet silently re-scoped to only OPD (or
    // only IPD) because that's what wardFilter happened to be set to elsewhere, with no visual
    // cue on this screen that anything was filtered. Matching the on-screen source of truth
    // exactly: every branch now uses the same plain active-med set ReportScreen.tsx computes.
    const meds = st.meds.filter((m) => m.active);
    let outcome: Awaited<ReturnType<typeof downloadCsv>>;
    if (st.reportTab === 'aging') {
      const medIds = new Set(meds.map((m) => m.id));
      const bDef: [string, number, number][] = [['หมดอายุแล้ว', -99999, 0], ['เหลือ ≤ 30 วัน', 0, 30], ['31–90 วัน', 30, 90], ['91–180 วัน', 90, 180], ['มากกว่า 180 วัน', 180, 99999]];
      // A lot received without an expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวัน
      // หมดอายุ...") can't be placed into any aging bucket — excluded, matching ReportScreen's
      // own on-screen buckets (same computation, kept in sync so the export never disagrees).
      const rows = bDef.map(([label, lo, hi]) => {
        const ls = st.lots.filter((l) => medIds.has(l.medId) && l.qty > 0 && l.exp != null && hasRealExp(l.exp) && daysUntil(l.exp) > lo && daysUntil(l.exp) <= hi);
        const val = ls.reduce((s, l) => s + l.qty * (meds.find((m) => m.id === l.medId)?.price || 0), 0);
        return [label, ls.length, Math.round(val)];
      });
      outcome = await downloadCsv([['ช่วงอายุคงเหลือ', 'จำนวน lot', 'มูลค่า (บาท)'], ...rows, (() => { const u = unknownExpiry(meds, st.lots); return ['ไม่ทราบวันหมดอายุ', u.lots, Math.round(u.value)]; })()], names.aging);
    } else if (st.reportTab === 'category') {
      // Same categoryStats() the on-screen table renders from — one source of truth, so an
      // exported spreadsheet can never quietly disagree with what the pharmacist just read.
      const rows = categoryStats(st, meds, st.expiryWarnDays)
        .map((r) => [r.label, r.meds, r.low, Math.round(r.value), Math.round(r.atRisk), r.used30]);
      outcome = await downloadCsv([['หมวดยา', 'จำนวนรายการยา', 'ต่ำกว่า Min', 'มูลค่าคงคลัง (บาท)', 'มูลค่าเสี่ยงหมดอายุ (บาท)', 'จ่าย 30 วัน'], ...rows], names.category);
    } else if (st.reportTab === 'turn') {
      const rows = meds.map((m) => {
        const oh = m.floor + subQty(st, m.id);
        // A drug with no recorded usage yet (used30 === 0 — new, or never HOSxP-reconciled)
        // divides by zero here; the on-screen "รายงาน" tab already guards this with
        // isFinite(doh), but this CSV export didn't, so it used to write the literal text
        // "Infinity" (or "NaN" when on-hand is also 0) into a real exported spreadsheet.
        const doh = daysOnHand(m, oh);
        return [m.name, m.unit, oh, m.used30, isFinite(doh) ? doh : ''];
      });
      outcome = await downloadCsv([['ชื่อยา', 'หน่วย', 'คงเหลือ (หน้างาน + substock)', 'จ่าย 30 วัน', 'วันคงคลัง'], ...rows], names.turn);
    } else if (st.reportTab === 'insights') {
      const anomalies = usageAnomalies(meds);
      const rows = anomalies.map((a) => [
        a.med.name, a.med.used30, a.med.usedPrev30, Math.round(a.changePct * 100),
        daysOfStockLeft(st, a.med) ?? '',
      ]);
      outcome = await downloadCsv([['ชื่อยา', 'จ่าย 30 วันล่าสุด', 'จ่าย 30 วันก่อนหน้า', 'เปลี่ยนแปลง (%)', 'เหลือใช้ (วัน)'], ...rows], names.insights);
    } else if (st.reportTab === 'exec') {
      const rows = meds.map((m) => {
        const oh = m.floor + subQty(st, m.id);
        return [m.name, m.unit, oh, Math.round(oh * m.price), m.used30];
      }).sort((a, b) => (b[3] as number) - (a[3] as number));
      outcome = await downloadCsv([['ชื่อยา', 'หน่วย', 'คงเหลือ (หน้างาน + substock)', 'มูลค่า (บาท)', 'จ่าย 30 วัน'], ...rows], names.exec);
    } else {
      // The live txs subscription is capped at the most recent 300 (kept small on purpose —
      // it only backs the "recent activity" UI). A compliance report can't silently drop
      // everything before that, so re-fetch the full collection fresh at export time.
      const txsQuery = queryAllTxs();
      if (!(await confirmLargeExport(confirmAsync, [txsQuery]))) return;
      toast('กำลังดึงประวัติทั้งหมด…');
      const types = ['adjust', 'return', 'damaged', 'expired', 'count', 'reconcile_hosxp'];
      let rows: (string | number)[][];
      try {
        const snap = await withTimeout(getDocs(txsQuery), WHOLE_HISTORY_TIMEOUT_MS);
        rows = snap.docs
          .map((d) => d.data() as { type: string; ts: number; name: string; qty: number; unit: string; loc?: string; reason?: string; note?: string; by: string; medId?: string })
          .filter((x) => types.indexOf(x.type) >= 0)
          .map((x) => [isoDate(x.ts), x.name, EVENT_TYPE_LABEL[x.type] || x.type, x.qty, x.unit, placeName(x.loc), x.reason || '', x.note || '', x.by]);
      } catch (e) { toastErr(e, 'ดึงประวัติไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
      outcome = await downloadCsv([['วันที่', 'ชื่อยา', 'ประเภท', 'จำนวน', 'หน่วย', 'ที่', 'เหตุผล', 'หมายเหตุ', 'ผู้ทำรายการ'], ...rows], names.disc);
    }
    if (outcome === 'saved') toast('ดาวน์โหลด ' + names[state.reportTab] + ' แล้ว');
    else if (outcome === 'unavailable') toast('ดาวน์โหลดไฟล์ไม่ได้ในเบราว์เซอร์นี้');
  }, [state, toast, toastErr, confirmAsync]);

  // "Dashboard สรุปภาพรวมสำหรับผู้บริหาร/หัวหน้าเภสัชกรรม" — same underlying numbers the aging/
  // category/turnover tabs already compute on screen, rolled into one headline-first printout
  // meant for someone who wants the whole-formulary picture in one glance, not to operate the
  // app. Deliberately its own function (not routed through exportReportCsv's per-tab branches)
  // since a PTC-meeting printout and a spreadsheet export serve different readers.
  const printExecutiveSummary = useCallback(async () => {
    const meds = state.meds.filter((m) => m.active);
    const totalValue = meds.reduce((s, m) => s + (m.floor + subQty(state, m.id)) * m.price, 0);
    const healthy = meds.filter((m) => toneFor(m) === 'var(--green)').length;
    const warn = meds.filter((m) => toneFor(m) === 'var(--amber)').length;
    const critical = meds.length - healthy - warn;
    const healthyPct = meds.length ? Math.round((healthy / meds.length) * 100) : 100;
    const wrong = shelfAccuracy(state.meds, shelfShortages(state.meds, state.txs)).wrong;
    const riskValue = state.lots.reduce((s, l) => {
      const m = meds.find((x) => x.id === l.medId);
      return m && l.qty > 0 && l.exp != null && daysUntil(l.exp) <= state.expiryWarnDays ? s + l.qty * m.price : s;
    }, 0);
    const monthAgo = Date.now() - 30 * DAY;
    // state.txs is the realtime cache capped to the 300 most-recent rows across ALL types — a
    // busy month can blow past that cap long before 30 days are covered. A printed PTC document
    // needs the real count, so fetch it server-side and only fall back to the capped estimate
    // (which can only ever under-count, never over-count) if that fetch fails.
    let txsThisMonth: number;
    try {
      const snap = await withTimeout(getCountFromServer(queryTxsSince(monthAgo)));
      txsThisMonth = snap.data().count;
    } catch {
      txsThisMonth = state.txs.filter((x) => x.ts >= monthAgo).length;
    }

    const unk = unknownExpiry(meds, state.lots);
    const stats: ExecSummaryStat[] = [
      { label: 'มูลค่าคงคลังยาคงเหลือรวมทั้งหมด (หน้างานและสำรองคลังย่อย)', value: nf(Math.round(totalValue)) + ' บาท' },
      { label: 'สถานภาพคลังยาโดยรวม', value: healthyPct + '% ปกติ', note: `ระดับวิกฤต ${nf(critical)} รายการ · ระดับเริ่มต่ำ ${nf(warn)} รายการ` + (wrong ? ` · ยอดบนชั้นไม่ตรงกับการจ่าย ${nf(wrong)} รายการ (รอนับ)` : ''), tone: healthyPct >= 80 ? 'green' : healthyPct >= 50 ? 'amber' : 'red' },
      { label: `มูลค่ายาที่มีความเสี่ยงหมดอายุภายใน ${state.expiryWarnDays} วัน`, value: nf(Math.round(riskValue)) + ' บาท', ...(unk.lots > 0 ? { note: 'เฉพาะ lot ที่ทราบวันหมดอายุ ' + nf(unk.total - unk.lots) + ' จาก ' + nf(unk.total) + ' lot · ไม่ทราบวัน มูลค่า ' + nf(Math.round(unk.value)) + ' บาท' } : {}), tone: riskValue > 0 || unk.lots > 0 ? 'amber' : 'green' },
      { label: 'จำนวนธุรกรรมในรอบ 30 วันที่ผ่านมา', value: nf(txsThisMonth) + ' รายการ', note: 'จำนวนรายการยาที่เปิดใช้งาน ' + nf(meds.length) + ' รายการ' },
    ];

    const byValue = meds
      .map((m) => ({ m, oh: m.floor + subQty(state, m.id), value: (m.floor + subQty(state, m.id)) * m.price }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10)
      .map((r): ExecSummaryRow => ({ name: r.m.name, unit: r.m.unit, a: nf(r.oh), b: nf(Math.round(r.value)) }));

    const byUsage = meds
      .filter((m) => m.used30 > 0)
      .map((m) => {
        const oh = m.floor + subQty(state, m.id);
        const doh = daysOnHand(m, oh);
        return { m, doh };
      })
      .sort((a, b) => b.m.used30 - a.m.used30)
      .slice(0, 10)
      .map((r): ExecSummaryRow => ({ name: r.m.name, unit: r.m.unit, a: nf(r.m.used30), b: isFinite(r.doh) ? nf(r.doh) : '—' }));

    const ok = printExecutiveSummarySheet(stats, byValue, byUsage, { printedBy: userName(), periodLabel: 'ข้อมูล ณ วันที่ ' + thDate(Date.now()) });
    toast(ok ? 'เปิดหน้าต่างพิมพ์แล้ว' : 'เปิดหน้าต่างพิมพ์ไม่ได้ — เบราว์เซอร์บล็อกป็อปอัป ลองอนุญาตป็อปอัปสำหรับเว็บนี้แล้วลองใหม่');
  }, [state, toast, userName]);

  // "ดึงข้อมูลได้ทุกอย่างที่เกี่ยวข้องกับข้อมูลในแอพ" — ก่อนหน้านี้ (v2.89.0) รวมแค่รายงานสำเร็จรูป
  // 4 ชุด + master data ยา/lot; รอบนี้ขยายให้ครบทุกคอลเลกชันจริงใน Firestore ที่แอพนี้เก็บ ไม่ใช่แค่
  // ส่วนที่มีหน้าจอ "รายงาน" ให้ดูอยู่แล้ว — ธุรกรรมทุกประเภท (ไม่ใช่แค่ discrepancy), audit log
  // เต็ม (login/อนุมัติบัญชี/แก้ไขยา ฯลฯ), รายชื่อผู้ใช้ (เฉพาะ Admin ที่มีสิทธิ์เห็นอยู่แล้ว), และ
  // ใบรับที่รออนุมัติ — เป็นไฟล์ .xlsx เดียว คนละ sheet ต่อชุดข้อมูล ไม่ต้องเปิดหลายไฟล์
  const exportAllReports = useCallback(guardOnce('exportAll', async () => {
    toast('กำลังรวบรวมข้อมูลทั้งหมด…');
    try {
      const XLSX = await import('xlsx');
      const st = state;
      const activeMeds = st.meds.filter((m) => m.active);
      const wb = XLSX.utils.book_new();
      const addSheet = (name: string, rows: (string | number)[][]) => {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
      };

      // 1) Stock aging (มูลค่ายาตามช่วงอายุคงเหลือ)
      // Bug fix (report accuracy): used to scan st.lots with no medId/active filtering at all —
      // a lot belonging to a discontinued med (active:false, unscrapped stock still physically
      // sitting on a shelf) would count here even though the on-screen aging report (and the
      // per-tab CSV export, fixed the same way above) both restrict to active meds only. Same
      // activeMeds set every other sheet in this export already uses.
      const activeMedIds = new Set(activeMeds.map((m) => m.id));
      const bDef: [string, number, number][] = [['หมดอายุแล้ว', -99999, 0], ['เหลือ ≤ 30 วัน', 0, 30], ['31–90 วัน', 30, 90], ['91–180 วัน', 90, 180], ['มากกว่า 180 วัน', 180, 99999]];
      addSheet('อายุยาคงคลัง', [['ช่วงอายุคงเหลือ', 'จำนวน lot', 'มูลค่า (บาท)'], ...bDef.map(([label, lo, hi]) => {
        const ls = st.lots.filter((l) => activeMedIds.has(l.medId) && l.qty > 0 && l.exp != null && hasRealExp(l.exp) && daysUntil(l.exp) > lo && daysUntil(l.exp) <= hi);
        const val = ls.reduce((s, l) => s + l.qty * (activeMeds.find((m) => m.id === l.medId)?.price || 0), 0);
        return [label, ls.length, Math.round(val)];
      }), (() => { const u = unknownExpiry(activeMeds, st.lots); return ['ไม่ทราบวันหมดอายุ', u.lots, Math.round(u.value)]; })()]);

      // 1b) Stock by therapeutic category (มูลค่าคงคลังแยกตามหมวดกลุ่มยา) — same
      // categoryStats() the on-screen report and the per-tab CSV both use.
      addSheet('แยกหมวดยา', [['หมวดยา', 'จำนวนรายการยา', 'ต่ำกว่า Min', 'มูลค่าคงคลัง (บาท)', 'มูลค่าเสี่ยงหมดอายุ (บาท)', 'จ่าย 30 วัน'],
        ...categoryStats(st, activeMeds, st.expiryWarnDays).map((r) => [r.label, r.meds, r.low, Math.round(r.value), Math.round(r.atRisk), r.used30])]);

      // 2) Turnover
      addSheet('อัตราหมุนเวียน', [['ชื่อยา', 'หน่วย', 'คงเหลือ (หน้างาน + substock)', 'จ่าย 30 วัน', 'วันคงคลัง'], ...activeMeds.map((m) => {
        const oh = m.floor + subQty(st, m.id);
        const doh = daysOnHand(m, oh);
        return [m.name, m.unit, oh, m.used30, isFinite(doh) ? doh : ''];
      })]);

      // 3) Usage insights — anomalies + stockout forecast, same on-device computations as the
      // "🧠 วิเคราะห์อัตโนมัติ" report tab (see selectors.ts — no external AI call involved).
      const anomalies = usageAnomalies(activeMeds);
      addSheet('การใช้ที่เปลี่ยนมาก', [['ชื่อยา', 'จ่าย 30 วันล่าสุด', 'จ่าย 30 วันก่อนหน้า', 'เปลี่ยนแปลง (%)', 'ทิศทาง'],
        ...anomalies.map((a) => [a.med.name, a.med.used30, a.med.usedPrev30, Math.round(a.changePct * 100), a.direction === 'up' ? 'เพิ่มขึ้น' : 'ลดลง'])]);
      const stockout = activeMeds
        .map((m) => ({ m, days: daysOfStockLeft(st, m) }))
        .filter((x): x is { m: Med; days: number } => x.days !== null)
        .sort((a, b) => a.days - b.days);
      addSheet('เหลือใช้กี่วัน', [['ชื่อยา', 'เหลือใช้ (วัน)'], ...stockout.map((x) => [x.m.name, x.days])]);

      // 4) Every transaction ever logged (receive/transfer/ward-move/adjust/return/damaged/
      // expired/count/reconcile — the FULL txs collection) + 5) the full audit log (login/
      // สมัครสมาชิก/อนุมัติบัญชี/แก้ไขข้อมูลยา ฯลฯ, which never shows up in txs at all) — both
      // fetched fresh rather than the capped-300 live feeds, so nothing before that cutoff
      // silently goes missing from a "ทั้งหมด" export. Bug fix (speed): these two independent
      // collections used to fetch one after the other (await, then await again) — two full
      // round trips back-to-back for no reason, since neither query depends on the other's
      // result. Promise.all runs them concurrently instead, same pattern exportAudit() already
      // uses for the same two collections — the whole export finishes in however long the
      // SLOWER of the two queries takes, not both added together.
      const allReportsTxsQuery = queryAllTxs();
      const allReportsAuditQuery = queryAllAuditLog();
      if (!(await confirmLargeExport(confirmAsync, [allReportsTxsQuery, allReportsAuditQuery]))) return;
      toast('กำลังดึงประวัติธุรกรรมและ audit log ทั้งหมด…');
      const [txSnap, auditSnap, lotSnap, shelfLotSnap] = await withTimeout(Promise.all([
        getDocs(allReportsTxsQuery),
        getDocs(allReportsAuditQuery),
        fetchAllLots(), fetchAllFloorLots(), // the live lists hold only lots with something left in them
      ]), WHOLE_HISTORY_TIMEOUT_MS);
      const txDocs = txSnap.docs.map((d) => d.data() as {
        type: string; ts: number; name: string; qty: number; unit: string; loc?: string;
        reason?: string; note?: string; by: string; from?: string; to?: string;
      });
      const discTypes = ['adjust', 'return', 'damaged', 'expired', 'count', 'reconcile_hosxp'];
      addSheet('ปรับยอดและคลาดเคลื่อน', [['วันที่', 'ชื่อยา', 'ประเภท', 'จำนวน', 'หน่วย', 'ที่', 'เหตุผล', 'หมายเหตุ', 'ผู้ทำรายการ'],
        ...txDocs.filter((x) => discTypes.indexOf(x.type) >= 0)
          .map((x) => [isoDate(x.ts), x.name, EVENT_TYPE_LABEL[x.type] || x.type, x.qty, x.unit, placeName(x.loc), x.reason || '', x.note || '', x.by])]);
      addSheet('ธุรกรรมทั้งหมด', [['วันเวลา', 'ประเภท', 'ชื่อยา', 'จำนวน', 'หน่วย', 'จาก', 'ไปที่', 'ที่', 'เหตุผล', 'หมายเหตุ', 'ผู้ทำรายการ'],
        ...txDocs.map((x) => [stampText(x.ts), EVENT_TYPE_LABEL[x.type] || x.type, x.name, x.qty, x.unit, placeName(x.from), placeName(x.to), placeName(x.loc), x.reason || '', x.note || '', x.by])]);
      addSheet('Audit log', [['วันเวลา', 'เหตุการณ์', 'ผู้ทำรายการ', 'รายละเอียด'],
        ...auditSnap.docs.map((d) => d.data() as { type: string; by: string; ts: number; note: string })
          .map((x) => [stampText(x.ts), EVENT_TYPE_LABEL[x.type] || x.type, x.by, x.note])]);

      // 6) Pending receives — ใบรับที่ยังรออนุมัติ ณ ตอนนี้ (already live-synced for every role
      // that can see the receive screen, no extra fetch needed).
      addSheet('รออนุมัติรับเข้า', [['สถานะ', 'เลขที่ใบเบิก', 'ชื่อยา', 'Lot', 'วันหมดอายุ', 'จำนวน', 'หน่วย', 'ผู้ขอ', 'ขอเมื่อ'],
        ...st.pendingReceives.map((r) => [r.status === 'pending' ? 'รออนุมัติ' : r.status === 'approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ', r.recvNo, r.name, r.lotNo || '-', expIso(r.exp), r.qty, r.unit, r.requestedBy, stampText(r.ts)])]);

      // 7) User accounts — Admin only, same restriction the live subscription itself already
      // enforces (state.users is only ever populated for role === 'admin' — see the live-data
      // effect above), so this sheet comes out simply empty for every other role, no extra guard.
      if (st.users.length) {
        addSheet('ผู้ใช้', [['ชื่อผู้ใช้', 'ชื่อ', 'หน่วยงาน', 'สิทธิ์', 'ใช้งานอยู่', 'สมัครเมื่อ', 'เข้าใช้ล่าสุด'],
          ...st.users.map((u) => [u.username, u.name, u.dept, u.role, u.active ? 'ใช่' : 'ไม่', stampText(u.createdAt), u.lastLogin ? stampText(u.lastLogin) : ''])]);
      }

      // 8) Full formulary master data — every field on Med, not just the subset the pre-built
      // reports happen to need, so this sheet alone is a complete point-in-time dump of the
      // whole formulary (dosage form, min/max par, noSubstock/shared flags, volatility — the
      // par-suggestion multiplier — and last period's usage for a real week-over-week
      // comparison, not just this period's used_30d).
      addSheet('ข้อมูลยา', [
        ['รหัส', 'ชื่อยา', 'รูปแบบยา', 'หอผู้ป่วย', 'หน่วย', 'ราคา', 'ชั้นหน้างาน', 'ชั้น IPD', 'ใช้ร่วม OPD/IPD',
         'หน้างาน', 'Min', 'Max หน้างาน', 'par substock', 'substock', 'จ่าย 30 วันล่าสุด', 'จ่าย 30 วันก่อนหน้า',
         'ตัวคูณเผื่อ', 'ไม่มี substock', 'High Alert', 'ใช้งานอยู่', 'ชั้น substock', 'Min substock', 'หมวดกลุ่มยา', 'หมวดใบเบิก', 'รหัสคลัง', 'ขนาดกล่อง', 'ชั้นจุได้', 'ล็อก Min/Max', 'ชื่อใน HOSxP'],
        ...st.meds.map((m) => [
          m.code, m.name, m.dosageForm, wardOf(m), m.unit, m.price, m.bin, m.binIpd || '', isSharedMed(m) ? 'ใช่' : 'ไม่',
          m.floor, floorMinOf(m), m.parFloor, m.parSub, subQty(st, m.id), m.used30, m.usedPrev30,
          m.volatility, m.noSubstock ? 'ใช่' : 'ไม่', m.had ? 'ใช่' : 'ไม่', m.active ? 'ใช่' : 'ไม่',
          m.binSub || '', m.subMin ?? '', m.category ? categoryLabel(m.category) : '', m.reqCategory ? reqCategoryLabel(m.reqCategory) : '', m.whCode || '', m.packSize ?? '', m.shelfCap || '', m.parLocked ? 'ใช่' : 'ไม่', (m.hosxpAliases ?? []).join(' | '),
        ]),
      ]);

      // 9) EVERY lot ever received, not just the ones still holding stock — scrapLot()/a fully-
      // transferred-out lot sets qty to 0 rather than deleting the doc (see scrapLot's own
      // comment), so a qty>0 filter here would silently drop real historical records (when a
      // lot arrived, what it was scrapped for) from a sheet whose whole point is "everything".
      // Bug fix (type-safety audit): the ONE lot sort/format site in this file that lacked the
      // `?? Infinity` guard every other `.sort((a, b) => a.exp - b.exp)` call site uses (see
      // selectors.ts's FEFO sort, AppContext.tsx:2026/2051/4921/5001/5195/etc.) — a lot doc
      // missing `exp` (a real past bug per this codebase's own comments) made `a.exp - b.exp`
      // a NaN comparison (undefined sort order for the WHOLE sheet, not just that row) and
      // `isoDate(l.exp)` render the literal string "NaN-NaN-NaN" in this admin/compliance export.
      const medName = new Map(st.meds.map((m) => [m.id as string, m.name]));
      type LotRow = { medId: string; lotNo?: string; exp?: number; qty?: number };
      addSheet('Lot ทั้งหมด', [['ชื่อยา', 'ที่', 'Lot', 'วันหมดอายุ', 'คงเหลือ', 'สถานะ'],
        ...[...lotSnap.docs.map((d) => ({ l: d.data() as LotRow, place: 'substock' })), ...shelfLotSnap.docs.map((d) => ({ l: d.data() as LotRow, place: 'floor' }))]
          .sort((a, b) => (a.l.exp ?? Number.MAX_VALUE) - (b.l.exp ?? Number.MAX_VALUE))
          .map(({ l, place }) => [medName.get(l.medId) || l.medId, placeName(place), l.lotNo || '-', expIso(l.exp), l.qty ?? 0, (l.qty ?? 0) > 0 ? 'คงเหลือ' : 'หมด/ตัดออกแล้ว'])]);

      // 10) Global settings (หน้าตั้งค่า → เกณฑ์แจ้งเตือน/par อัตโนมัติ) — real, saved app
      // configuration (see the meta/settings Firestore doc this app writes via
      // updateGlobalSettings), never included in any export before this.
      addSheet('การตั้งค่า', [
        ['การตั้งค่า', 'ค่า'],
        ['เตือนก่อนหมดอายุ (วัน)', st.expiryWarnDays],
        ['สำรองหน้างาน (วันทำการ)', st.parFloorCoverDays],
        ['สำรอง substock (วัน)', st.parSubCoverDays],
      ]);

      const fname = 'ข้อมูลทั้งหมด_' + isoDate(Date.now()) + '.xlsx';
      XLSX.writeFile(wb, fname);
      toast('ดาวน์โหลด ' + fname + ' แล้ว — รวมข้อมูลทุกอย่างในแอพเป็นไฟล์เดียว คนละ sheet');
    } catch (e) { toastErr(e, 'รวบรวมข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }), [state, toast, toastErr, guardOnce, confirmAsync]);

  // ---------- labels ----------
  const setLabelType = useCallback((t: AppState['labelType']) => patch({ labelType: t }), [patch]);
  const setLocScope = useCallback((s: AppState['locScope']) => patch({ locScope: s }), [patch]);
  const setLabelWardScope = useCallback((s: AppState['labelWardScope']) => patch({ labelWardScope: s }), [patch]);
  const toggleLabelSelected = useCallback((medId: MedId) => patch((st) => ({ labelSelected: { ...st.labelSelected, [medId]: !st.labelSelected[medId] } })), [patch]);
  const selectAllLabels = useCallback((medIds: MedId[]) => patch((st) => {
    const next = { ...st.labelSelected };
    medIds.forEach((id) => { next[id] = true; });
    return { labelSelected: next };
  }), [patch]);
  const clearLabelSelected = useCallback(() => patch({ labelSelected: {} }), [patch]);
  const printLabels = useCallback(() => {
    // Bug fix: this used to scope by state.wardFilter (which side's tab was open) to decide
    // which of a shared med's two shelf codes to print — but the OPD/IPD ward TABS were
    // removed from every operational screen (see WardTabs.tsx's deletion), leaving
    // state.wardFilter permanently stuck at 'all' with nothing left to ever change it. That
    // silently made `labelWard` always resolve to 'opd' — a shared med's IPD-side shelf label
    // became flat-out unprintable from here, with no error or indication anything was wrong.
    // Fixed at the source instead of patching the dead wardFilter read: a shared med with a
    // distinct binIpd genuinely has TWO physical shelf spots needing their own sticker, so it
    // now emits one label row per real shelf position instead of guessing which single one to
    // print — a non-shared med (one real shelf spot) still gets exactly one label, unchanged.
    // An empty picker (nobody checked anything) means "print everything active", same as
    // before this picker existed — only narrows to the checked meds once at least one is
    // actually checked, so leaving the picker untouched can never silently print less than
    // the old unconditional full-formulary behavior did.
    const selectedIds = Object.keys(state.labelSelected).filter((id) => state.labelSelected[id]);
    const selectedSet = new Set(selectedIds);
    const meds = state.meds.filter((m) => m.active && (selectedSet.size === 0 || selectedSet.has(m.id)));
    let labels: PrintLabel[] = [];
    // One combined tag line (labels have room for exactly one) — a med can be high-alert AND
    // need refrigeration at once, so both show rather than one silently winning.
    const printTag = (m: Med) => [m.had ? 'HIGH ALERT' : '', m.fridge ? '🧊 ตู้เย็น' : ''].filter(Boolean).join(' · ') || undefined;
    let heading = 'ฉลากตัวยา';
    if (state.labelType === 'med') {
      if (state.labelWardScope !== 'all') heading = 'ฉลากตัวยา (' + (state.labelWardScope === 'ipd' ? 'IPD' : 'OPD') + ')';
      labels = meds.flatMap((m): PrintLabel[] => {
        const sides: Array<{ ward: Ward; bin: string }> = isSharedMed(m) && m.binIpd
          ? [{ ward: 'opd', bin: m.bin }, { ward: 'ipd', bin: m.binIpd }]
          : [{ ward: wardOf(m), bin: binFor(m, wardOf(m)) }];
        // Real need this scope exists for: someone restocking only the OPD shelf run shouldn't
        // have to sort a mixed OPD+IPD sticker sheet by hand first — see AppState.labelWardScope.
        // A shared med prints only its matching side; a med whose single ward doesn't match the
        // chosen scope contributes nothing at all (not an empty/blank label).
        const scoped = state.labelWardScope === 'all' ? sides : sides.filter((s) => s.ward === state.labelWardScope);
        return scoped.map((s) => ({
          payload: encodeQr('med', m.code), id: m.code, title: shortLabelName(m.name),
          sub: 'หน่วย ' + m.unit + ' · ชั้น ' + s.bin, tag: printTag(m), bin: s.bin, ward: s.ward,
        }));
      });
      // Real-world request: "ปริ้นยังไงให้สามารถปริ้นตามชั้นวางเรียงไปเรื่อยๆตามลำดับ เพื่อง่ายต่อ
      // การแปะป้ายชั้นวางยา" — see binCompare()'s own doc comment (binRange.ts) for why plain
      // formulary order (what `meds` iterates in) isn't shelf order, and why reusing the picker's
      // own binSortKey() (single-prefix only) would interleave different shelf letters.
      labels.sort((a, b) => binCompare(a.bin || '', b.bin || ''));
    } else if (state.labelType === 'lot') {
      heading = 'ฉลาก lot';
      // Bug fix: this used to iterate state.lots directly, ignoring both the active-only and
      // ward-scoped `meds` set the med-label branch already correctly used — printing "ฉลาก
      // lot" while the OPD tab was open would still include IPD (and inactive-med) lots on
      // the same sheet, silently ignoring the ward tab shown right above the print button.
      const medIds = new Set(meds.map((m) => m.id));
      labels = state.lots.filter((l) => medIds.has(l.medId)).map((l) => {
        const m = meds.find((x) => x.id === l.medId)!;
        // Bug fix (consistency): every other near-expiry check in this file (categoryStats,
        // riskValue at line 1944) uses `<=`, so a lot exactly `expiryWarnDays` days out counts
        // as at-risk in every KPI/report total — this one used `<`, silently excluding that
        // same lot from the printed "ใกล้หมดอายุ" label tag on its boundary day.
        // Bug fix (patient safety): this only ever showed the near-expiry tag, silently dropping
        // HIGH ALERT status entirely for a lot label — unlike the med-label branch above (see
        // printTag()), which always combines HAD with fridge. A lot label is what staff actually
        // see while physically picking stock off the shelf; a high-alert drug's lot label used
        // to look identical to any ordinary drug's, with the one visual safety cue this app
        // deliberately built for shelf labels simply missing on this specific print path.
        // A lot with no recorded expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวัน
        // หมดอายุ...") can't be flagged near-expiry — left off the tag rather than guessed, same
        // reasoning as LabelsScreen's own preview (which this print path must match).
        const lotTag = [m.had ? 'HIGH ALERT' : '', l.exp != null && daysUntil(l.exp) <= state.expiryWarnDays ? 'ใกล้หมดอายุ' : ''].filter(Boolean).join(' · ') || undefined;
        return { payload: encodeQr('lot', l.code), id: l.code, title: m.name, sub: 'lot ' + lotLabel(l.lotNo) + ' · exp ' + expLabel(l.exp), tag: lotTag, ward: wardOf(m) };
      });
      // Same shelf-order fix as the med-label branch above — a lot label's own layout has no
      // bin field to sort by directly (see PrintLabel.bin's doc comment: adding one here would
      // switch it to the strip layout med/substock labels use, a visual change out of scope for
      // this fix), so this sorts by the real-world shelf spot the physical batch actually sits
      // in instead — binSub (substock shelf code), since every lot here IS substock stock, with
      // the floor-side bin as a fallback for a med that has no substock rack assigned at all.
      // Precomputed once per lot code (not per comparison) to keep the sort itself O(n log n).
      const lotBinByCode = new Map(state.lots.map((l) => {
        const m = meds.find((x) => x.id === l.medId);
        return [l.code, m?.binSub || m?.bin || ''] as const;
      }));
      labels.sort((a, b) => binCompare(lotBinByCode.get(a.id) || '', lotBinByCode.get(b.id) || ''));
    } else if (state.locScope === 'sub') {
      // Bug fix: the first cut of this (v3.12.0) printed a generic, drug-less location sheet
      // here (one label per SUB_LOCS code, no med name on it at all) — but a real substock
      // shelf-edge label needs to say WHICH drug goes there at a glance, exactly like the
      // "ฉลากตัวยา" floor labels already do (QR + shelf code + name + strength), not just an
      // anonymous code. Substock has no OPD/IPD split on binSub (one code per med, unlike
      // bin/binIpd) so this is the med branch above minus the two-sides fan-out — one shelf
      // strip per med that actually has a substock rack assigned, using its real 'med' QR
      // (scanning it resolves the drug directly, same as the floor labels) with binSub as the
      // shown/printed shelf code instead of bin.
      heading = 'ฉลากชั้นวาง substock';
      labels = meds.filter((m) => !m.noSubstock && m.binSub).map((m) => ({
        payload: encodeQr('med', m.code), id: m.code, title: shortLabelName(m.name),
        sub: 'หน่วย ' + m.unit + ' · substock ' + m.binSub, tag: printTag(m), bin: m.binSub,
      }));
      // Same shelf-order fix as the med-label branch above.
      labels.sort((a, b) => binCompare(a.bin || '', b.bin || ''));
    } else if (state.locScope === 'fridge') {
      // Real-world request: the pharmacy's own cold-chain fridges (vaccine/cold-drug storage,
      // 2 shared OPD+IPD service fridges — see FRIDGE_LOCS' own doc comment) need their
      // positions labeled just like LOCS does for floor shelves, printed ahead of any med
      // actually being assigned there yet — a generic location sheet, not per-med.
      heading = 'ฉลากตู้เย็น';
      labels = FRIDGE_LOCS.map(([code, name]) => ({ payload: encodeQr('loc', 'LOC-' + code), id: 'LOC-' + code, title: '🧊 ' + name, sub: 'สแกนเพื่อเปิดรายการยาในตู้นี้' }));
    } else {
      heading = 'ฉลากชั้นวาง';
      labels = LOCS.map((b) => ({ payload: encodeQr('loc', 'LOC-' + b), id: 'LOC-' + b, title: 'ชั้นจ่ายยา ' + b, sub: 'หน้างาน OPD · สแกนเพื่อเปิดรายการในชั้นนี้' }));
    }
    if (!labels.length) { toast('ไม่มีรายการให้พิมพ์ฉลาก'); return; }
    const ok = printLabelSheet(labels, heading);
    toast(ok ? 'เปิดหน้าต่างพิมพ์แล้ว — เลือกกระดาษสติกเกอร์ A4 แล้วสั่งพิมพ์' : 'เปิดหน้าต่างพิมพ์ไม่ได้ — เบราว์เซอร์บล็อกป็อปอัป ลองอนุญาตป็อปอัปสำหรับเว็บนี้แล้วลองใหม่');
  }, [state.meds, state.lots, state.labelType, state.wardFilter, state.expiryWarnDays, state.labelSelected, state.locScope, state.labelWardScope, toast]);

  // ---------- settings / par ----------
  const applyOnePar = useCallback(async (medId: MedId, which: 'sub' | 'floor') => {
    if (!canEditMeds) return;
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    const sug = suggestPar(m, state.parFloorCoverDays, effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays));
    if (!sug) { toast(m.name + ' ยังไม่มีสถิติการใช้ ไม่สามารถแนะนำ par ได้'); return; }
    try {
      // Bug fix (data integrity): this wrote the new parFloor (Max) alone, with no check
      // against the med's existing hand-set floorMin (Min) — real usage dropping enough to
      // shrink Max below a Min set back when usage was higher leaves Min > Max sitting live in
      // Firestore (observed: "Min 400 / Max 110"), reading as permanently "ต่ำกว่า Min" no
      // matter how full the shelf is. Re-derive Min whenever applying this suggestion would
      // otherwise leave it above the new Max — using suggestPar()'s own data-driven `min` (real
      // usage rate × half the cover-days Max represents), not a flat 50%-of-Max guess, so the
      // corrected Min actually reflects this drug's own demand instead of just "not above Max
      // any more". See suggestPar()'s own comment for why this replaced the old halfOfMaxRounded
      // fallback.
      const newFloorMin = which === 'floor' && typeof m.floorMin === 'number' && m.floorMin > sug.floor
        ? sug.min : undefined;
      await withTimeout(updateDoc(medRef(medId), { ...(which === 'sub' ? { parSub: sug.sub } : { parFloor: sug.floor }), ...(newFloorMin !== undefined ? { floorMin: newFloorMin } : {}) }));
      logAudit({ type: 'par_updated', note: 'ปรับ par' + (which === 'sub' ? 'substock' : 'หน้างาน') + ' ' + m.name + ' เป็น ' + nf(which === 'sub' ? sug.sub : sug.floor) + ' ตามค่าแนะนำจากสถิติ' + (newFloorMin !== undefined ? ' (ปรับ Min ลงเหลือ ' + nf(newFloorMin) + ' ตามไปด้วย เพราะ Min เดิมสูงกว่า Max ใหม่)' : '') });
      // Real-world request: "ติดตามผลหลังปรับ par ว่านิ่งจริงไหม" — see ParAdjustmentRecord's own
      // doc comment (types.ts) for why logAudit's free-text note above isn't enough for this.
      addParAdjustmentRecord({
        medId, medName: m.name, category: categoryOf(m),
        beforeFloor: m.parFloor, beforeSub: m.parSub,
        afterFloor: which === 'floor' ? sug.floor : m.parFloor, afterSub: which === 'sub' ? sug.sub : m.parSub,
        used30AtAdjust: m.used30, usedPrev30AtAdjust: m.usedPrev30,
        adjustedAt: Date.now(), adjustedBy: userName(),
      } satisfies ParAdjustmentRecord).catch((e) => console.error(e)); // best-effort — never block the real par write on this
    } catch (e) { toastErr(e, 'ปรับ par ไม่สำเร็จ'); }
  }, [canEditMeds, state.meds, state.parFloorCoverDays, state.parSubCoverDays, state.effectiveLeadTimeDays, logAudit, toast, toastErr, userName]);

  const applyAllSuggested = useCallback(guardOnce('applyAllSuggested', async () => {
    if (!canEditMeds) return;
    const effSub = effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays);
    const targets = state.meds.map((m) => ({ m, to: suggestedChange(m, state.parFloorCoverDays, effSub) })).filter((x): x is { m: Med; to: NonNullable<ReturnType<typeof suggestedChange>> } => !!x.to);
    // Bug fix (workflow safety): one tap used to rewrite Max/par of EVERY changed med (often hundreds) with no confirmation, while the two other
    // bulk "set all Min" buttons beside it already confirm. Nothing to change → say so instead of toasting "0 รายการ".
    if (!targets.length) { toast('par ทุกตัวตรงกับค่าแนะนำอยู่แล้ว ไม่มีอะไรต้องเปลี่ยน'); return; }
    if (!(await confirmAsync(
      'ใช้ค่า par แนะนำกับยา ' + nf(targets.length) + ' รายการ?\n\n'
      + 'จะเขียนทับ Min/Max หน้างาน และ par substock ของยาที่ค่าแนะนำต่างจากค่าปัจจุบัน — บันทึกค่าเดิมไว้ใน audit log/ติดตามผลการปรับ par '
      + 'แก้กลับเป็นรายตัวได้ที่หน้าจัดการรายการยา ยืนยันหรือไม่?',
    ))) return;
    try {
      // Each target now writes TWO ops (the med update + a parAdjustments record below) — half
      // the old chunk size to stay safely under Firestore's 500-write batch limit.
      for (let i = 0; i < targets.length; i += 200) {
        const batch = writeBatch(db);
        targets.slice(i, i + 200).forEach(({ m, to }) => {
          batch.update(medRef(m.id), to); // Min and Max are sized as a pair, as in the weekly update (utils/autoPar.ts): next to a new, lower Max the old Min could almost touch it
          // Real-world request: "ติดตามผลหลังปรับ par ว่านิ่งจริงไหม" — same durable record
          // applyOnePar writes for a single-med apply, here for every med this bulk action
          // actually changes.
          batch.set(newParAdjustmentRef(), {
            medId: m.id, medName: m.name, category: categoryOf(m),
            beforeFloor: m.parFloor, beforeSub: m.parSub, beforeMin: floorMinOf(m), afterFloor: to.parFloor, afterSub: to.parSub, afterMin: to.floorMin,
            used30AtAdjust: m.used30, usedPrev30AtAdjust: m.usedPrev30,
            adjustedAt: Date.now(), adjustedBy: userName(),
          } satisfies ParAdjustmentRecord);
        });
        await withTimeout(batch.commit());
      }
      logAudit({ type: 'par_updated', note: 'ใช้ค่า par แนะนำจากสถิติทั้งหมด (' + targets.length + ' รายการเปลี่ยนแปลง)' });
      toast('ปรับ par ตามค่าแนะนำแล้ว ' + targets.length + ' รายการ');
    } catch (e) { toastErr(e, 'ปรับ par ไม่สำเร็จ'); }
  }), [canEditMeds, state.meds, state.parFloorCoverDays, state.parSubCoverDays, state.effectiveLeadTimeDays, confirmAsync, logAudit, toast, toastErr, guardOnce, userName]);

  // Real-world request: "ปรับยาหน้างานทั้งหมดในแอพ min เป็น 50% ของ max" — a one-time bulk
  // normalization that writes floorMin EXPLICITLY onto every active med, not just the default-
  // fallback ratio floorMinOf() already uses for any med without a hand-set floorMin (see that
  // function and halfOfMaxRounded() above, both in selectors.ts). Unlike that fallback, this
  // OVERWRITES any custom Min a pharmacist may have hand-set for a specific drug — genuinely
  // different from "leave custom values alone, only fill in the unset ones", so it needs its
  // own explicit, confirmed action rather than happening silently as a side effect.
  const setAllMinHalfOfMax = useCallback(guardOnce('setAllMinHalfOfMax', async () => {
    if (!canEditMeds) return;
    const targets = state.meds.filter((m) => m.active && !m.parLocked && defaultFloorMin(m.parFloor) !== floorMinOf(m));
    if (!targets.length) { toast('ยาทุกตัวมี Min = 50% ของ Max อยู่แล้ว ไม่มีอะไรต้องเปลี่ยน'); return; }
    if (!(await confirmAsync(
      'ตั้งค่า Min ของยาทุกตัวเป็น 50% ของ Max?\n\n'
      + 'จะเขียนทับค่า Min ปัจจุบันของยา ' + nf(targets.length) + ' รายการ (รวมถึงตัวที่เคยตั้งเองไว้ไม่เท่ากับ 50%) '
      + 'ให้เป็น 50% ของ Max ทั้งหมด — ยาที่ Min เท่ากับ 50% ของ Max อยู่แล้วจะไม่ถูกแตะต้อง\n\n'
      + 'แก้กลับเป็นรายตัวได้ภายหลังที่หน้าจัดการรายการยา ยืนยันหรือไม่?',
    ))) return;
    try {
      for (let i = 0; i < targets.length; i += 400) {
        const batch = writeBatch(db);
        targets.slice(i, i + 400).forEach((m) => {
          batch.update(medRef(m.id), { floorMin: defaultFloorMin(m.parFloor) });
        });
        await withTimeout(batch.commit());
      }
      logAudit({ type: 'par_updated', note: 'ตั้งค่า Min ยาทุกตัวเป็น 50% ของ Max (' + nf(targets.length) + ' รายการเปลี่ยนแปลง)' });
      toast('ตั้งค่า Min เป็น 50% ของ Max แล้ว ' + nf(targets.length) + ' รายการ');
    } catch (e) { toastErr(e, 'ตั้งค่า Min ไม่สำเร็จ'); }
  }), [canEditMeds, state.meds, confirmAsync, logAudit, toast, toastErr, guardOnce]);

  // Real-world request: "วิเคราะห์ Min Max...ให้เหมาะกับการใช้งานหน้างานจริง" — setAllMinHalfOfMax
  // above writes a flat 50%-of-Max ratio for every drug alike; this sibling bulk action writes
  // suggestPar()'s own data-driven Min instead (real usage rate × half the cover-days Max
  // represents — see that function's own comment), so a drug's reorder point actually reflects
  // how fast IT moves instead of a blind fraction of its own Max. Skips any med with no real
  // usage statistics yet (suggestPar() returns null for those — same "never suggest off no data"
  // guard every other suggestion flow in this file already respects), leaving its Min untouched
  // rather than guessing.
  const setAllMinSuggested = useCallback(guardOnce('setAllMinSuggested', async () => {
    if (!canEditMeds) return;
    const effSub = effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays);
    const targets = state.meds
      .map((m) => ({ m, sug: m.active && !m.parLocked ? suggestPar(m, state.parFloorCoverDays, effSub) : null }))
      .filter((x): x is { m: Med; sug: NonNullable<ReturnType<typeof suggestPar>> } => !!x.sug && minFromSuggestion(x.m, x.sug.min) !== floorMinOf(x.m));
    if (!targets.length) { toast('ยาทุกตัวที่มีสถิติการใช้ มี Min ตรงกับค่าแนะนำจากอัตราการใช้จริงอยู่แล้ว'); return; }
    if (!(await confirmAsync(
      'ตั้งค่า Min ของยาทุกตัวตามอัตราการใช้จริง?\n\n'
      + 'จะเขียนทับค่า Min ปัจจุบันของยา ' + nf(targets.length) + ' รายการที่มีสถิติการใช้ (รวมถึงตัวที่เคยตั้งเองไว้) '
      + 'ด้วยค่าที่คำนวณจากอัตราการใช้จริงของยาตัวนั้นๆ แทนสัดส่วนคงที่ — ยาที่ไม่มีสถิติการใช้จะไม่ถูกแตะต้อง\n\n'
      + 'แก้กลับเป็นรายตัวได้ภายหลังที่หน้าจัดการรายการยา ยืนยันหรือไม่?',
    ))) return;
    try {
      for (let i = 0; i < targets.length; i += 400) {
        const batch = writeBatch(db);
        targets.slice(i, i + 400).forEach(({ m, sug }) => {
          batch.update(medRef(m.id), { floorMin: minFromSuggestion(m, sug.min) });
        });
        await withTimeout(batch.commit());
      }
      logAudit({ type: 'par_updated', note: 'ตั้งค่า Min ยาทุกตัวตามอัตราการใช้จริง (' + nf(targets.length) + ' รายการเปลี่ยนแปลง)' });
      toast('ตั้งค่า Min ตามอัตราการใช้จริงแล้ว ' + nf(targets.length) + ' รายการ');
    } catch (e) { toastErr(e, 'ตั้งค่า Min ไม่สำเร็จ'); }
  }), [canEditMeds, state.meds, state.parFloorCoverDays, state.parSubCoverDays, state.effectiveLeadTimeDays, confirmAsync, logAudit, toast, toastErr, guardOnce]);

  const debouncedParWrite = useCallback((medId: MedId, field: 'parSub' | 'parFloor', val: number) => {
    const key = 'par:' + medId + field;
    window.clearTimeout(parDebounce.current[medId + field]);
    const fire = () => {
      delete pendingFlush.current[key];
      updateDoc(medRef(medId), { [field]: val }).catch(async () => {
        toast('บันทึกค่า par ไม่สำเร็จ — กำลังดึงค่าจริงกลับมาแสดง');
        // Bug fix: the optimistic local edit above (setParSub/setParFloor, applied immediately
        // on keystroke) used to stay on screen forever on a write failure — nothing rolled it
        // back, so the field could keep showing a number that was never actually saved, with
        // only a toast (easy to miss, especially mid-typing) ever having said so. Re-read the
        // real value and restore it so the screen never silently disagrees with Firestore.
        try {
          const snap = await getDoc(medRef(medId));
          const real = (snap.data() as Record<string, unknown> | undefined)?.[field];
          if (typeof real === 'number') {
            setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, [field]: real } : x)) }));
          }
        } catch { /* best-effort rollback; the live meds listener will eventually correct it too */ }
      });
    };
    pendingFlush.current[key] = fire;
    parDebounce.current[medId + field] = window.setTimeout(fire, 500);
  }, [toast]);

  const setParSub = useCallback((medId: MedId, v: string) => {
    if (!canEditMeds) return;
    const val = parseIntSafe(v);
    setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, parSub: val } : x)) }));
    debouncedParWrite(medId, 'parSub', val);
  }, [canEditMeds, debouncedParWrite]);

  const setParFloor = useCallback((medId: MedId, v: string) => {
    if (!canEditMeds) return;
    const val = parseIntSafe(v);
    setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, parFloor: val } : x)) }));
    debouncedParWrite(medId, 'parFloor', val);
  }, [canEditMeds, debouncedParWrite]);

  const setMedBin = useCallback((medId: MedId, v: string) => {
    if (!canEditMeds) return;
    // Same widened charset as normBin/sanitizeBin — see normBin's doc comment.
    const val = v.toUpperCase().replace(/[^A-Z0-9\u0E00-\u0E7F-]/g, '').slice(0, 10);
    setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, bin: val } : x)) }));
    // Bug fix (patient safety, found auditing med add/edit form for "\u0E2B\u0E19\u0E49\u0E32\u0E07\u0E32\u0E19\u0E08\u0E23\u0E34\u0E07" use): addMed/
    // updateMedFull both confirm-block before saving a bin code already used by another active
    // med ("\u0E43\u0E0A\u0E49\u0E0B\u0E49\u0E33\u0E40\u0E2A\u0E35\u0E48\u0E22\u0E07\u0E2B\u0E22\u0E34\u0E1A\u0E22\u0E32\u0E1C\u0E34\u0E14\u0E15\u0E31\u0E27\u0E15\u0E2D\u0E19\u0E19\u0E31\u0E1A/\u0E40\u0E1A\u0E34\u0E01") \u2014 this debounced quick-edit path (MedsScreen's
    // "\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E04\u0E23\u0E1A" quick-fix row, and the OPD/IPD sibling-bin editor inside the main edit
    // form) never got that same check, silently saving a real shelf-code collision with zero
    // warning. A blocking confirmAsync here (like addMed/updateMedFull use) isn't safe for THIS
    // path specifically: `fire` below is also called synchronously, un-awaited, from the
    // pagehide/visibilitychange flush effect (see pendingFlush's own comment) when the tab is
    // closing \u2014 an unanswered confirm dialog at that moment would hang the write forever instead
    // of saving it. A non-blocking warning toast still makes the collision impossible to miss,
    // without that risk.
    const normVal = normBin(val);
    const conflict = normVal && state.meds.find((x) => x.id !== medId && x.active && normBin(x.bin) === normVal);
    if (conflict) toast('\u26A0\uFE0F \u0E23\u0E2B\u0E31\u0E2A\u0E0A\u0E31\u0E49\u0E19\u0E27\u0E32\u0E07 "' + normVal + '" \u0E0B\u0E49\u0E33\u0E01\u0E31\u0E1A\u0E22\u0E32 "' + conflict.name + '" (' + conflict.code + ') \u2014 \u0E40\u0E2A\u0E35\u0E48\u0E22\u0E07\u0E2B\u0E22\u0E34\u0E1A\u0E22\u0E32\u0E1C\u0E34\u0E14\u0E15\u0E31\u0E27\u0E15\u0E2D\u0E19\u0E19\u0E31\u0E1A/\u0E40\u0E1A\u0E34\u0E01 \u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E01\u0E48\u0E2D\u0E19');
    const key = 'bin:' + medId;
    window.clearTimeout(binDebounce.current[medId]);
    const fire = () => {
      delete pendingFlush.current[key];
      updateDoc(medRef(medId), { bin: val }).catch(async () => {
        toast('บันทึกชั้นวางไม่สำเร็จ — กำลังดึงค่าจริงกลับมาแสดง');
        // Bug fix: same rollback gap as debouncedParWrite above — restore the real saved bin
        // code on a write failure instead of leaving the field showing an unsaved value.
        try {
          const snap = await getDoc(medRef(medId));
          const real = (snap.data() as { bin?: string } | undefined)?.bin;
          if (typeof real === 'string') {
            setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, bin: real } : x)) }));
          }
        } catch { /* best-effort rollback; the live meds listener will eventually correct it too */ }
      });
    };
    pendingFlush.current[key] = fire;
    binDebounce.current[medId] = window.setTimeout(fire, 500);
  }, [canEditMeds, toast, state.meds]);

  // Real-world request: "ข้อมูลยังไม่ครบ" diagnostic filter (MedsScreen) needs a fast way to fill
  // in a missing substock shelf code right from that filtered list, without opening the full
  // edit form — same debounced-write-with-rollback shape as setMedBin above, just for binSub.
  const setMedBinSub = useCallback((medId: MedId, v: string) => {
    if (!canEditMeds) return;
    const val = normBin(v);
    setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, binSub: val || undefined } : x)) }));
    const key = 'binSub:' + medId;
    window.clearTimeout(binSubDebounce.current[medId]);
    const fire = () => {
      delete pendingFlush.current[key];
      updateDoc(medRef(medId), { binSub: val ? val : deleteField() }).catch(async () => {
        toast('บันทึกชั้นวาง substock ไม่สำเร็จ — กำลังดึงค่าจริงกลับมาแสดง');
        try {
          const snap = await getDoc(medRef(medId));
          const real = (snap.data() as { binSub?: string } | undefined)?.binSub;
          setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, binSub: real } : x)) }));
        } catch { /* best-effort rollback; the live meds listener will eventually correct it too */ }
      });
    };
    pendingFlush.current[key] = fire;
    binSubDebounce.current[medId] = window.setTimeout(fire, 500);
  }, [canEditMeds, toast]);

  // Same "ข้อมูลยังไม่ครบ" quick-fix need as setMedBinSub above, for category — a single select
  // choice rather than typed text, so written immediately (no debounce needed: there's no
  // keystroke-by-keystroke churn to coalesce for a dropdown pick).
  const setMedCategory = useCallback(async (medId: MedId, categoryId: string) => {
    if (!canEditMeds) return;
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    const prevCategory = m.category;
    setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, category: categoryId || undefined } : x)) }));
    try {
      await withTimeout(updateDoc(medRef(medId), categoryId ? { category: categoryId } : { category: deleteField() }));
    } catch (e) {
      console.error(e);
      toast('บันทึกหมวดกลุ่มยาไม่สำเร็จ — กำลังดึงค่าจริงกลับมาแสดง');
      setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, category: prevCategory } : x)) }));
    }
  }, [canEditMeds, state.meds, toast]);

  // Real-world request: "ข้อมูลที่ยังไม่ครบ อยากให้แจ้งที่ตัวยาเลย...แล้วสามารถเติมตรงนั้นได้เลยอย่าง
  // รวดเร็ว" — same "ข้อมูลยังไม่ครบ" quick-fix need as setMedCategory above, now that route
  // (see data/routes.ts — ยากิน/ยาฉีด/ยาพ่น/ยาทาภายนอก/ยาหยอดตา/ยาหยอดหู/ยาป้าย/อื่นๆ) is also
  // tracked as a field every active med should have explicitly set (see missingFields() in
  // MedsScreen.tsx). Same immediate-write-no-debounce shape as category — a tap on one chip, not
  // keystroke-by-keystroke text entry.
  const setMedRoute = useCallback(async (medId: MedId, route: '' | RouteType) => {
    if (!canEditMeds) return;
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    const prevRoute = m.route;
    setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, route: route || undefined } : x)) }));
    try {
      await withTimeout(updateDoc(medRef(medId), route ? { route } : { route: deleteField() }));
    } catch (e) {
      console.error(e);
      toast('บันทึกประเภทการให้ยาไม่สำเร็จ — กำลังดึงค่าจริงกลับมาแสดง');
      setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, route: prevRoute } : x)) }));
    }
  }, [canEditMeds, state.meds, toast]);

  /** Which paper requisition (เม็ด/น้ำ/ฉีด/ภายนอก) a drug belongs on — the same one-tap fix as setMedRoute, from the "ข้อมูลยังไม่ครบ" list. */
  const setMedReqCategory = useCallback(async (medId: MedId, cat: NonNullable<Med['reqCategory']>) => {
    if (!canEditMeds) return;
    const prev = state.meds.find((x) => x.id === medId)?.reqCategory;
    const put = (v: Med['reqCategory']) => setState((st) => ({ ...st, meds: st.meds.map((x) => (x.id === medId ? { ...x, reqCategory: v } : x)) }));
    put(cat);
    try {
      await withTimeout(updateDoc(medRef(medId), { reqCategory: cat }));
    } catch (e) {
      console.error(e);
      toast('บันทึกหมวดใบเบิกไม่สำเร็จ — กำลังดึงค่าจริงกลับมาแสดง');
      put(prev);
    }
  }, [canEditMeds, state.meds, toast]);

  /**
   * `used30`/`usedPrev30` (the daily-usage stats behind "แนะนำ par" and the turnover report)
   * come from the seed data and are never touched again on their own — there's no server to
   * run a nightly rollup. This recomputes them from real dispensing history: every
   * `reconcile_hosxp` tx (the only place patient dispensing is actually recorded — see
   * README) in the last 30 days, and the 30 days before that, summed per drug by name.
   * A drug with no reconcile history yet in a given window computes to 0 for it — expected
   * right after go-live, before HOSxP reconcile has been run daily for a while.
   */
  // `opts.silent` — real-world request: "อยากให้รันอัตโนมัติหลักจากแนบไฟล์การใช้ยาจาก hosxp" — this
  // runs automatically right after commitReconcile() below succeeds, not just once a day on the
  // GitHub Actions schedule, so par suggestions reflect today's dispensing the same day instead of
  // waiting for tomorrow's 00:30 cron run. A reconcile is routine daily data entry — follow-up
  // request "ให้ admin และเภสัชกรเป็นคนตัดยอด" confirmed a pharmacist is one of the real people who
  // do it — so this gates on `canRecomputeUsageStats` (admin OR pharm, see its own doc comment),
  // not the admin-only `canEditMeds` every other formulary edit in this file uses; a tech-
  // performed reconcile still quietly no-ops, falling back to the next scheduled run. `silent`
  // only mutes the toasts (this is a background side effect of a different action, not something
  // the person explicitly asked to watch run) — logAudit still records it, same as a manual run,
  // so there's still a trace of why these numbers moved without anyone clicking the button.
  const recomputeUsageStats = useCallback(guardOnce('recomputeUsageStats', async (opts?: { silent?: boolean }) => {
    if (!canRecomputeUsageStats) return;
    if (!opts?.silent) toast('กำลังคำนวณสถิติการใช้ยาใหม่จากประวัติ HOSxP…');
    try {
      const now = Date.now();
      // Bug fix (Firestore read volume): this used to call fetchReconcileHosxpTxs() — EVERY
      // reconcile_hosxp tx this hospital has EVER logged, unbounded, growing by roughly one row
      // per active med per day forever — even though everything below only ever keeps a row
      // whose ageDays <= 60 (bucket 0 otherwise). That was tolerable back when this only ran
      // from a manual admin button; it no longer is now that commitReconcile() auto-triggers
      // this on every single HOSxP reconcile (see this function's own "opts.silent" doc comment
      // above) — a daily routine action was re-reading the med's entire multi-year dispensing
      // history to use 60 days of it. fetchTxsAfter() bounds the QUERY itself to the same
      // window (+1 day pad for timezone-boundary safety, same convention fetchReconcileGaps
      // already uses) — same single-field `ts`-range filter Firestore can serve with no new
      // composite index, same tradeoff fetchReconcileGaps already accepts (every tx TYPE within
      // the window, not just reconcile_hosxp — filtered back out below, same as that function's
      // own client-side `type` check would need). No change to the computed result: every row
      // this used to discard via its own 60-day bucket check is now never even fetched.
      const rows = withCurrentNames(await withTimeout(loadTxRows(now - 61 * DAY), 45000), state.meds);
      const snap = { docs: rows.map((r) => ({ id: r.id, data: () => r })) };
      // Same OPD/IPD name-twin hazard as fetchSubstockLedger/matchHosxpMed — aggregating by
      // name alone would sum both wards' dispensing into one number and then write that same
      // (wrong) total onto BOTH the OPD and IPD copy, silently poisoning "แนะนำ par" for both.
      // Every reconcile_hosxp tx has carried medId since v2.20.0, so: a drug with no name-twin
      // among active meds keeps the simple name aggregation (covers tx rows from before medId
      // existed too); a drug that does have a twin only counts rows explicitly tagged with its
      // own medId — an old, medId-less row for a duplicated name is skipped rather than guessed.
      const dupNames = new Set<string>();
      const seenNames = new Set<string>();
      state.meds.forEach((m) => { if (seenNames.has(m.name)) dupNames.add(m.name); seenNames.add(m.name); });
      const curByName: Record<string, number> = {};
      const prevByName: Record<string, number> = {};
      const curById: Record<string, number> = {};
      const prevById: Record<string, number> = {};
      // Real-world report: a screenshot of 100+ "ตัดไม่ครบ" false positives a day, almost all
      // sporadically-used emergency/ICU injectables — see Med.dispenseDays30's own doc comment
      // (types.ts) and isRegularlyDispensed()'s (selectors.ts) for the full story. Tracks the
      // DISTINCT real calendar days (not raw tx count) within the last 30 that each med got a
      // reconcile_hosxp deduction — a frequency signal, separate from used30's quantity sum —
      // spreading a multi-day covered batch across its real days, same convention
      // analyzeWeekdayUsage() already uses for its own weekday/peak-day maps.
      const curDaysByName: Record<string, Set<string>> = {};
      const curDaysById: Record<string, Set<string>> = {};
      // A cancelled deduction ("ย้อนการตัดยอด HOSxP" = reversal row: positive qty + NEGATIVE reportedQty, same drug + covered range) must not leave its days
      // behind as "dispensing days": net the signed total per drug+range and count a day only while that total is still positive (same rule as liveReconcileRows).
      type CdTx = { type?: string; name?: string; medId?: string; qty?: number; reportedQty?: number; note?: string; ts?: number; coveredFrom?: string; coveredTo?: string };
      const cdKey = (t: CdTx) => (t.medId ?? t.name) + '|' + (t.coveredFrom ?? '') + '|' + (t.coveredTo ?? '');
      const cdNet = new Map<string, number>(); const cdReversed = new Set<string>();
      snap.docs.forEach((d) => {
        const t = withLegacyReported(d.data() as CdTx);
        if (t.type !== 'reconcile_hosxp' || typeof t.qty !== 'number') return;
        cdNet.set(cdKey(t), (cdNet.get(cdKey(t)) ?? 0) + (t.reportedQty ?? -t.qty));
        if ((t.reportedQty ?? 0) < 0) cdReversed.add(cdKey(t));
      });
      snap.docs.forEach((d) => {
        const x = withLegacyReported(d.data() as CdTx);
        // fetchTxsAfter() no longer filters by type server-side (see this function's own
        // comment above on why) — every other tx type (transfer/receive/adjust/count/...) in
        // this window must be excluded here instead, restoring exactly what the removed
        // server-side `where('type','==','reconcile_hosxp')` used to guarantee.
        if (x.type !== 'reconcile_hosxp') return;
        if (!x.name || typeof x.qty !== 'number' || (x.qty >= 0 && !((x.reportedQty ?? 0) > 0) && !((x.reportedQty ?? 0) < 0)) || typeof x.ts !== 'number') return; // only dispensed (negative) entries
        const ageDays = (now - x.ts) / DAY;
        if (ageDays < 0) return;
        const bucket = ageDays <= 30 ? 30 : ageDays <= 60 ? 60 : 0;
        if (!bucket) return;
        // Bug fix (data integrity): reportedQty — when set — is the real HOSxP-reported amount;
        // `qty` alone understates it whenever commitReconcile's floor clamp fired (see
        // Tx.reportedQty's own doc comment, types.ts). Falls back to qty for every row from
        // before this field existed, or where the clamp never fired — the same number this
        // always read.
        const dispensedQty: number = ((x.reportedQty ?? 0) < 0 ? (x.reportedQty as number) : Math.abs(x.reportedQty ?? x.qty));
        if (dupNames.has(x.name)) {
          if (!x.medId) return;
          const map = bucket === 30 ? curById : prevById;
          map[x.medId] = (map[x.medId] || 0) + dispensedQty;
        } else {
          const map = bucket === 30 ? curByName : prevByName;
          map[x.name] = (map[x.name] || 0) + dispensedQty;
        }
        if (bucket !== 30) return; // dispenseDays30 only ever covers the current 30-day bucket
        if ((x.reportedQty ?? 0) < 0 || (cdReversed.has(cdKey(x)) && (cdNet.get(cdKey(x)) ?? 0) <= 0)) return; // a reversal row / a cancelled deduction is not a dispensing day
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
            (curDaysById[x.medId] ??= new Set<string>()).add(dIso);
          } else {
            (curDaysByName[x.name] ??= new Set<string>()).add(dIso);
          }
        }
      });
      const targets = state.meds.filter((m) => m.active);
      // Only drugs whose figures moved are written: every written drug is one more read on every device that has the app open (Firestore's daily free quota).
      const changed = targets.map((m) => ({
        m,
        used30: dupNames.has(m.name) ? (curById[m.id] || 0) : (curByName[m.name] || 0),
        usedPrev30: dupNames.has(m.name) ? (prevById[m.id] || 0) : (prevByName[m.name] || 0),
        dispenseDays30: dupNames.has(m.name) ? (curDaysById[m.id]?.size || 0) : (curDaysByName[m.name]?.size || 0),
          // A cancelled reconcile (reversal: negative contribution) landing in a window where its original is NOT (original 31–60 days ago, reversal now) could
          // push a window total below 0 — never write a negative usage rate (suggestPar would read it as "no usage" / garbage).
      })).map((x) => ({ ...x, used30: Math.max(0, Math.round(x.used30)), usedPrev30: Math.max(0, Math.round(x.usedPrev30)) }))
        .filter((x) => x.used30 !== x.m.used30 || x.usedPrev30 !== x.m.usedPrev30 || x.dispenseDays30 !== x.m.dispenseDays30);
      for (let i = 0; i < changed.length; i += 400) {
        const batch = writeBatch(db);
        changed.slice(i, i + 400).forEach(({ m, used30, usedPrev30, dispenseDays30 }) => { batch.update(medRef(m.id), { used30, usedPrev30, dispenseDays30 }); });
        await withTimeout(batch.commit());
      }
      // Real-world request: "used30 ไม่มีการคำนวณใหม่อัตโนมัติ...ไม่มีสัญญาณเตือนว่าข้อมูลเก่าแค่ไหน
      // แล้ว" — records when this last actually ran (merged into the same shared meta/settings doc
      // expiryWarnDays/parFloorCoverDays/parSubCoverDays already live in), so SettingsScreen can
      // warn when the numbers behind every par suggestion are stale instead of staying silent.
      await withTimeout(setDoc(settingsRef(), { usageStatsRecomputedAt: now }, { merge: true }));
      logAudit({ type: 'par_updated', note: 'คำนวณสถิติการใช้ยาใหม่จากประวัติ HOSxP 60 วันล่าสุด (' + targets.length + ' รายการ)' + (opts?.silent ? ' (อัตโนมัติหลังตัดยอด HOSxP)' : '') });
      if (!opts?.silent) toast('คำนวณสถิติใหม่แล้ว ' + targets.length + ' รายการ — กด "ใช้ค่าแนะนำทั้งหมด" ด้านบนอีกครั้งเพื่ออัปเดต par ตามสถิติใหม่');
    } catch (e) {
      if (!opts?.silent) toastErr(e, 'คำนวณสถิติไม่สำเร็จ ลองใหม่อีกครั้ง');
      else console.error('recomputeUsageStats (auto-trigger after HOSxP reconcile) failed:', e);
    }
  }), [canRecomputeUsageStats, state.meds, logAudit, toast, toastErr, guardOnce]);

  /**
   * Real-world request: "นำข้อมูลการจ่ายยาหน้างานจริงในแต่ละวันจันทร์-ศุกร์ นำมาวิเคราะห์การใช้ยา
   * จริง เนื่องจากการใช้ยาแต่ละวันในคลินิกที่แตกต่างกัน...การคำนวณ min max และ par ต้องมีความ
   * แม่นยำมากๆ" — recomputeUsageStats() above already aggregates reconcile_hosxp history into a
   * single flat used30/usedPrev30 number; this instead keeps the per-weekday shape of the SAME
   * underlying tx history (every reconcile_hosxp tx has a real per-dispense `ts` — see
   * Med.weekdayPeakFactor's own doc comment for why the bulk "แนบไฟล์" usage-period import can
   * never support this), so a drug with a real clinic-day spike (data/clinics.ts) gets a floor
   * par sized to survive its actual busiest day, not just an average one.
   *
   * Only ever sets a factor for a med with enough REAL history to trust — at least
   * MIN_OCC_PER_WEEKDAY distinct calendar days of data for EVERY one of the 5 weekdays within the
   * lookback window (a med with only 2 Tuesdays of history isn't "Tuesdays are busy", it's "we
   * don't know yet"). Below MEANINGFUL_FACTOR, a drug's weekday spread is treated as genuinely
   * flat (ordinary statistical noise, not a real pattern) and no factor is set — or an existing
   * one is explicitly CLEARED if a later re-run finds the pattern has flattened out with more
   * data, so a stale factor never permanently inflates a drug's floor par after its real usage
   * shape changes. This only ever WRITES the factor field — actually changing floorMin/parFloor
   * still goes through the existing "ใช้ค่าแนะนำทั้งหมด" apply step (suggestPar() in selectors.ts
   * reads weekdayPeakFactor automatically from then on), so nothing here silently changes a live
   * par number by itself.
   */
  // `opts.silent` — see recomputeUsageStats()'s own doc comment just above for the full "why"
  // (same auto-trigger-after-HOSxP-reconcile reasoning, same canRecomputeUsageStats admin-or-
  // pharm gate, same toast-muting-only scope).
  const analyzeWeekdayUsage = useCallback(guardOnce('analyzeWeekdayUsage', async (opts?: { silent?: boolean }) => {
    if (!canRecomputeUsageStats) return;
    const LOOKBACK_DAYS = 91; // ~13 weeks — up to 13 real occurrences of each weekday to average
    const MIN_OCC_PER_WEEKDAY = 4; // below this, a weekday's own average isn't trustworthy yet
    const MEANINGFUL_FACTOR = 1.15; // peak-vs-average ratio below this reads as flat/noise
    // Real-world request: "ยาบางตัว min max par ไม่เหมาะสม...จำนวนยาในการใช้ 1 ครั้ง เยอะกว่าค่า
    // min max ปัจจุบันอย่างมาก" (เช่น phenytoin สั่ง 3 เดือน 270 เม็ดใน 1 เคส) — a single large
    // one-off dispense is, by definition, infrequent — maybe once a quarter for a given drug —
    // so it needs a LONGER window than the 91-day weekday-pattern scan above to reliably have
    // actually been seen at least once; a 91-day window sits right at the edge of missing a
    // genuinely-quarterly case entirely depending on exact timing. See Med.peakDayQty's own
    // doc comment for the full "why" and how suggestPar() uses it.
    const PEAK_LOOKBACK_DAYS = 180; // ~26 weeks — reliably covers at least one quarterly refill cycle
    if (!opts?.silent) toast('กำลังวิเคราะห์รูปแบบการใช้ยารายวันและวันจ่ายสูงสุด…');
    try {
      const now = Date.now();
      const cutoff = now - LOOKBACK_DAYS * DAY;
      const peakCutoff = now - PEAK_LOOKBACK_DAYS * DAY;
      // Bug fix (Firestore read volume): same fix as recomputeUsageStats' own identical comment
      // just above — fetchReconcileHosxpTxs() read this hospital's ENTIRE reconcile_hosxp
      // history, unbounded, every time this ran, even though nothing below ever uses a row
      // older than peakCutoff (the longer of this function's own two lookback windows).
      // fetchTxsAfter() bounds the query itself to that same window (+1 day pad) instead —
      // same tradeoff fetchReconcileGaps already accepts (every tx type in range, filtered
      // back to reconcile_hosxp client-side below, since the query can no longer do it
      // server-side without a new composite index). No change to the computed result.
      const rows = withCurrentNames(await withTimeout(loadTxRows(peakCutoff - DAY), 45000), state.meds);
      const snap = { docs: rows.map((r) => ({ id: r.id, data: () => r })) };
      // Same OPD/IPD name-twin hazard as recomputeUsageStats above — see its own comment.
      const dupNames = new Set<string>();
      const seenNames = new Set<string>();
      state.meds.forEach((m) => { if (seenNames.has(m.name)) dupNames.add(m.name); seenNames.add(m.name); });
      // key -> Map<isoDate, summed qty that day> over the longer PEAK_LOOKBACK_DAYS window — "how much went out THIS day" per med, so the
      // single worst day (peakDayQty) can be found regardless of which weekday it happened to
      // fall on, independent of whether that med has enough regular history to trust a
      // weekday-pattern average at all (an infrequent one-off never would).
      const byKeyDay = new Map<string, Map<string, number>>();
      // What each working day used by itself (workingDayShares) — what the day-to-day variability (usageCv) and the weekday
      // pattern are measured on. `byKeyDay` above instead holds demand per REFILL INTERVAL (a Fri–Sun file all on Friday) for the peak / p90.
      const byKeyDayShare = new Map<string, Map<string, number>>();
      const uses: FileUse[] = [];
      // every business day some HOSxP file covered (any drug) — the calendar a drug's zero days are counted on (a day no file covered is not a zero)
      const coveredBDays = new Set<string>();
      snap.docs.forEach((d) => {
        const x = withLegacyReported(d.data() as { type?: string; name?: string; medId?: string; qty?: number; reportedQty?: number; note?: string; ts?: number; coveredFrom?: string; coveredTo?: string });
        // fetchTxsAfter() no longer filters by type server-side — see this function's own
        // comment above on why — so every other tx type in this window must be excluded here
        // instead, restoring exactly what the removed server-side type filter used to guarantee.
        if (x.type !== 'reconcile_hosxp') return;
        if (!x.name || typeof x.qty !== 'number' || (x.qty >= 0 && !((x.reportedQty ?? 0) > 0) && !((x.reportedQty ?? 0) < 0)) || typeof x.ts !== 'number') return; // dispensed only
        if (x.ts > now) return;
        const key = dupNames.has(x.name) ? (x.medId ? 'id:' + x.medId : null) : 'name:' + x.name;
        if (!key) return;
        // Real-world explanation: "เช้าวันจันทร์จะตัดยอดหน้างานโดยแนบไฟล์ ของวันศุกร์ เสาร์และอาทิตย์
        // เป็นจำนวน 3 วัน" — a batch's qty can represent SEVERAL real calendar days combined, not
        // just the one `ts` happened to land on (always "today," even for a catch-up). It is spread over the days of its covered range
        // (coveredFrom/coveredTo — a single day at x.ts for a row from before this field existed), a day off counting for less than a working day.
        const fromIso = x.coveredFrom || isoDate(x.ts);
        const toIso = x.coveredTo || isoDate(x.ts);
        // Bug fix (data integrity): same reportedQty-over-qty preference as recomputeUsageStats
        // above — see Tx.reportedQty's own doc comment (types.ts).
        const totalQty = (x.reportedQty ?? 0) < 0 ? (x.reportedQty as number) : Math.abs(x.reportedQty ?? x.qty);
        uses.push({ key, from: fromIso, to: toIso, qty: totalQty });
      });
      const offDay = offDayWeights(uses);
      for (const { key, from, to, qty } of uses) {
        for (const { iso, share } of workingDayShares(from, to, now, offDay(key))) { // days off (weekends, holidays) are no part of a weekday pattern
          if (new Date(iso + 'T00:00:00+07:00').getTime() < peakCutoff) continue;
          let shareMap = byKeyDayShare.get(key);
          if (!shareMap) { shareMap = new Map<string, number>(); byKeyDayShare.set(key, shareMap); }
          shareMap.set(iso, (shareMap.get(iso) || 0) + qty * share);
        }
        // Peak / p90 population: this file's whole quantity by REFILL INTERVAL (days off belong to the working day before them) — see refillIntervalShares.
        for (const { iso, share } of refillIntervalShares(from, to, now)) {
          if (new Date(iso + 'T00:00:00+07:00').getTime() < peakCutoff) continue;
          coveredBDays.add(iso);
          let dayMap = byKeyDay.get(key);
          if (!dayMap) { dayMap = new Map<string, number>(); byKeyDay.set(key, dayMap); }
          dayMap.set(iso, (dayMap.get(iso) || 0) + qty * share);
        }
      }

      // the business days the history is read on: every day a file covered, minus partial imports (far fewer drugs than a normal day)
      const drugsPerDay = new Map<string, number>();
      byKeyDay.forEach((dm) => dm.forEach((q, iso) => { if (q > 0) drugsPerDay.set(iso, (drugsPerDay.get(iso) ?? 0) + 1); }));
      const calendar = usableCalendar(Array.from(coveredBDays).sort(), drugsPerDay);
      const recentDays = calendar.filter((iso) => new Date(iso + 'T00:00:00+07:00').getTime() >= cutoff);
      const outflows = substockOutflow(snap.docs.map((d) => ({ ...(d.data() as Omit<OutflowRow, 'id'>), id: d.id })), now);
      const targets = state.meds.filter((m) => m.active);
      let analyzed = 0;
      let patterned = 0;
      let peaksFound = 0;
      const writes: { id: string; weekday?: { factor: number; day: number; occ: number; pattern: number[] } | 'clear' | undefined; peak?: { qty: number; date: string; p90: number; cv?: number } | 'clear' | undefined; hist?: number[] | 'clear' | undefined; rec?: number | 'clear' | undefined; p90?: number | 'clear' | undefined; long?: number[] | 'clear' | undefined; flow?: { perDay: number; at: number } | 'clear' | undefined }[] = [];
      for (const m of targets) {
        const key = dupNames.has(m.name) ? 'id:' + m.id : 'name:' + m.name;
        let weekday: { factor: number; day: number; occ: number; pattern: number[] } | 'clear' | undefined;
        let peak: { qty: number; date: string; p90: number; cv?: number } | 'clear' | undefined;

        // Peak single-day dispense — decoupled from the weekday-pattern confidence gate below
        // (MIN_OCC_PER_WEEKDAY per weekday) on purpose: the whole point of this signal is to
        // catch an infrequent large one-off that would never accumulate enough regular
        // occurrences to pass that bar.
        const dayMap = byKeyDay.get(key);
        if (dayMap && dayMap.size > 0) {
          let peakQty = 0; let peakDate = '';
          for (const [day, qty] of dayMap) { if (qty > peakQty) { peakQty = qty; peakDate = day; } }
          const roundedPeak = Math.round(peakQty);
          // Real-world report (METFORMIN - PL 500 mg.): see Med.peakDayP90Qty's own doc comment
          // (types.ts) and suggestPar()'s (selectors.ts) — the 90th percentile of this SAME
          // dayMap's values, so a single anomalous day no longer single-handedly dictates Max/Min.
          const p90Qty = Math.round(percentile(Array.from(dayMap.values()), 0.9));
          // Real-world request (follow-up): "แทนที่ volatility (พิมพ์มือ) ด้วยค่าคำนวณจากความแปรปรวน
          // จริง" — see Med.usageCv's own doc comment (types.ts). Same dayMap as p90Qty just above
          // (no extra read); needs at least 2 real days to mean anything (coefficientOfVariation()
          // itself returns 0 below that, which would read as a false "perfectly stable" rather than
          // "not enough data yet" — left unset instead so suggestPar() keeps falling back to the
          // admin's own typed volatility until there's real variance to measure against).
          //
          // Bug fix (real-world report, follow-up): a real one-off outlier day (METFORMIN again)
          // used to blow usageCv itself way up — a single extreme value dominates both the mean
          // AND the variance of a raw series, so the "variability" this was meant to capture was
          // really just "how far the one outlier sits from everything else," not how erratic this
          // drug's NORMAL dispensing actually is. That inflated effectiveVolatility in suggestPar()
          // on top of the SAME outlier already (separately) inflating used30/avgFloor — the two
          // bugs compounded each other. Winsorize at p90Qty (the same real single-day ceiling the
          // peak clamp itself uses) before computing CV: every value above that real "busy but
          // normal" ceiling gets capped down to it first, so one extreme day can no longer drag
          // the whole figure up on its own, while real day-to-day variation BELOW that ceiling
          // still comes through untouched.
          // Measured on the per-calendar-day SHARES (not the refill-interval totals: a Friday that carries the whole weekend is structural, not
          // randomness), capped at those shares' own p90.
          const shareVals = Array.from(byKeyDayShare.get(key)?.values() ?? []);
          const shareP90 = shareVals.length ? Math.round(percentile(shareVals, 0.9)) : 0;
          const winsorized = shareVals.map((v) => Math.min(v, shareP90));
          const cvVal = shareVals.length >= 2 ? Math.round(coefficientOfVariation(winsorized) * 1000) / 1000 : undefined;
          if (roundedPeak > 0 && (roundedPeak !== m.peakDayQty || peakDate !== m.peakDayDate || p90Qty !== m.peakDayP90Qty || cvVal !== m.usageCv)) {
            peak = { qty: roundedPeak, date: peakDate, p90: p90Qty, ...(cvVal !== undefined ? { cv: cvVal } : {}) };
            peaksFound++;
          }
        } else if (m.peakDayQty || m.peakDayP90Qty || m.usageCv != null) {
          // No reconcile_hosxp history at all left within the (longer) peak window — the old
          // peak/variability figures are no longer traceable to any real remaining data; clear
          // them all rather than let stale numbers linger forever with nothing backing them.
          peak = 'clear';
        }

        const shares = byKeyDayShare.get(key), weekdayAvgs = shares ? weekdayAverages(shares, recentDays, MIN_OCC_PER_WEEKDAY) : null;
        if (weekdayAvgs) {
          analyzed++;
          const overallAvg = weekdayAvgs.reduce((s, w) => s + w.avg, 0) / 5;
          if (overallAvg > 0) {
            // Follow-up to weekdayPeakFactor: keep the FULL per-weekday shape (Mon..Fri ratio
            // to average), not just the single busiest day — see Med.weekdayPattern's own doc
            // comment for why (a drug genuinely busy on two different clinic days was
            // otherwise only ever shown its single highest one here).
            const pattern = weekdayAvgs.map((w) => Math.round((w.avg / overallAvg) * 100) / 100);
            const peakDay = weekdayAvgs.reduce((a, b) => (b.avg > a.avg ? b : a));
            const factor = peakDay.avg / overallAvg;
            if (factor >= MEANINGFUL_FACTOR) {
              // Follow-up to weekdayPeakFactor: occurrences is the SMALLEST count across all 5
              // weekdays (the least-confident one in the set), not just the peak day's own
              // count — see Med.weekdayPeakOccurrences's own doc comment for why that's the
              // honest number.
              const minOcc = Math.min(...weekdayAvgs.map((w) => w.occ));
              weekday = { factor: Math.round(factor * 100) / 100, day: peakDay.wd, occ: minOcc, pattern };
              patterned++;
            }
          }
        }
        // flattened out since the last run, or no longer used often enough to tell: an old pattern used to stay on the drug for good
        if (!weekday && (m.weekdayPeakFactor || m.weekdayPattern)) weekday = 'clear';

        // demand over N business days in a row (P95) from the real history — see utils/demandWindows.ts
        const series = calendar.map((iso) => dayMap?.get(iso) ?? 0);
        const hist = demandP95ByWindow(series);
        const rec = recentDailyMean(series);
        const recW: number | 'clear' | undefined = rec != null ? (rec !== m.recentDailyRate ? rec : undefined) : (m.recentDailyRate != null ? 'clear' : undefined);
        const histW: number[] | 'clear' | undefined = hist
          ? (JSON.stringify(hist) !== JSON.stringify(m.demandP95ByWindow ?? null) ? hist : undefined)
          : (m.demandP95ByWindow ? 'clear' : undefined);
        const p90 = demandDayP90(series);
        const p90W: number | 'clear' | undefined = p90 != null ? (p90 !== m.demandDayP90 ? p90 : undefined) : (m.demandDayP90 != null ? 'clear' : undefined);
        const long = demandP95Long(series);
        const longW: number[] | 'clear' | undefined = long
          ? (JSON.stringify(long) !== JSON.stringify(m.demandP95Long ?? null) ? long : undefined)
          : (m.demandP95Long ? 'clear' : undefined);
        // what left the substock by any route: the app's own figure once there is one; until then the one from the requisition sheets stays while it is recent
        const flowW = outflowUpdate(m.outflow, usesSubstock(m) ? outflows.get(m.id) : undefined, now);
        if (weekday || peak || histW || recW !== undefined || p90W !== undefined || longW || flowW) writes.push({ id: m.id, weekday, peak, hist: histW, rec: recW, p90: p90W, long: longW, flow: flowW });
      }
      if (!writes.length) {
        if (!opts?.silent) toast(analyzed > 0
          ? 'วิเคราะห์ ' + analyzed + ' รายการที่มีข้อมูลพอ — ไม่พบรูปแบบรายวันหรือวันจ่ายพีคใหม่ที่ต้องปรับ'
          : 'ยังไม่มียาตัวไหนมีประวัติ HOSxP ต่อเนื่องพอจะวิเคราะห์ (ต้องมีข้อมูลแต่ละวันจันทร์-ศุกร์อย่างน้อย ' + MIN_OCC_PER_WEEKDAY + ' ครั้งภายใน ' + LOOKBACK_DAYS + ' วันล่าสุด)');
        return;
      }
      for (let i = 0; i < writes.length; i += 400) {
        const batch = writeBatch(db);
        writes.slice(i, i + 400).forEach((w) => {
          const fields: Record<string, unknown> = {};
          if (w.weekday === 'clear') {
            fields.weekdayPeakFactor = deleteField(); fields.weekdayPeakDay = deleteField(); fields.weekdayPeakOccurrences = deleteField(); fields.weekdayPattern = deleteField();
          } else if (w.weekday) {
            fields.weekdayPeakFactor = w.weekday.factor; fields.weekdayPeakDay = w.weekday.day; fields.weekdayPeakOccurrences = w.weekday.occ; fields.weekdayPattern = w.weekday.pattern;
          }
          if (w.peak === 'clear') {
            fields.peakDayQty = deleteField(); fields.peakDayDate = deleteField(); fields.peakDayP90Qty = deleteField(); fields.usageCv = deleteField();
          } else if (w.peak) {
            fields.peakDayQty = w.peak.qty; fields.peakDayDate = w.peak.date; fields.peakDayP90Qty = w.peak.p90;
            if (w.peak.cv !== undefined) fields.usageCv = w.peak.cv;
          }
          if (w.hist === 'clear') fields.demandP95ByWindow = deleteField();
          else if (w.hist) fields.demandP95ByWindow = w.hist;
          if (w.rec === 'clear') fields.recentDailyRate = deleteField();
          else if (typeof w.rec === 'number') fields.recentDailyRate = w.rec;
          if (w.p90 === 'clear') fields.demandDayP90 = deleteField();
          else if (typeof w.p90 === 'number') fields.demandDayP90 = w.p90;
          if (w.long === 'clear') fields.demandP95Long = deleteField();
          else if (w.long) fields.demandP95Long = w.long;
          if (w.flow === 'clear') fields.outflow = deleteField();
          else if (w.flow) fields.outflow = w.flow;
          batch.update(medRef(w.id), fields);
        });
        await withTimeout(batch.commit());
      }
      logAudit({ type: 'par_updated', note: 'วิเคราะห์รูปแบบการใช้ยารายวัน (จ-ศ) และวันจ่ายสูงสุด จากประวัติ HOSxP ' + LOOKBACK_DAYS + '/' + PEAK_LOOKBACK_DAYS + ' วันล่าสุด — พบรูปแบบรายวันชัดเจน ' + patterned + ' รายการ, พบวันจ่ายพีคใหม่ ' + peaksFound + ' รายการ จากที่วิเคราะห์ได้ ' + analyzed + ' รายการ' + (opts?.silent ? ' (อัตโนมัติหลังตัดยอด HOSxP)' : '') });
      if (!opts?.silent) toast('วิเคราะห์แล้ว — พบรูปแบบรายวันชัดเจน ' + patterned + ' รายการ, พบวันที่จ่ายยาสูงสุดใหม่ ' + peaksFound + ' รายการ (กด "ใช้ค่าแนะนำทั้งหมด" เพื่ออัปเดต par ตามข้อมูลใหม่)');
    } catch (e) {
      if (!opts?.silent) toastErr(e, 'วิเคราะห์รูปแบบการใช้ยาไม่สำเร็จ ลองใหม่อีกครั้ง');
      else console.error('analyzeWeekdayUsage (auto-trigger after HOSxP reconcile) failed:', e);
    }
  }), [canRecomputeUsageStats, state.meds, logAudit, toast, toastErr, guardOnce]);

  /** Adds to or takes from a list kept in the settings, starting from the list as it is on the server: the one on this screen can be older than what another admin
   * has just saved (or not here yet), and saving that one back wiped the other admin's entry. */
  const changeSettingsList = useCallback(<T,>(field: 'hosxpIgnoredNames' | 'reconcileAcks', change: (cur: T[]) => T[]) => runTx(async (trx) => {
    const cur = (await trx.get(settingsRef())).data()?.[field] as unknown;
    trx.set(settingsRef(), { [field]: change(Array.isArray(cur) ? (cur as T[]) : []) }, { merge: true });
  }), [runTx]);
  // Admin: mark a HOSxP name as "not stock-tracked — skip every day" (or undo). Stored as normalised keys in meta/settings.
  const ignoreHosxpName = useCallback(async (fileText: string, ignore: boolean) => {
    if (state.role !== 'admin') { toast('เฉพาะ Admin ตั้งค่า “ข้ามทุกวัน” ได้'); return; }
    const key = hosxpNameKey(fileText);
    if (!key) return;
    try {
      await changeSettingsList<string>('hosxpIgnoredNames', (cur) => (ignore ? (cur.includes(key) ? cur : [...cur, key]) : cur.filter((k) => k !== key)));
      logAudit({ type: 'par_updated', note: (ignore ? 'ตั้งให้ข้ามทุกวัน (ไม่ตามสต็อก) ในการตัดยอด HOSxP: ' : 'ยกเลิกการข้ามทุกวัน: ') + fileText });
      toast(ignore ? 'บันทึกแล้ว — ชื่อนี้จะถูกข้ามอัตโนมัติทุกวัน' : 'ยกเลิกแล้ว — ชื่อนี้จะกลับมาให้ตัดสินใจ');
    } catch (e) { toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }, [state.role, changeSettingsList, toast, toastErr, logAudit]);

  const ackReconcileDay = useCallback(async (iso: string, ack: boolean, note?: string) => {
    if (state.role !== 'admin') { toast('เฉพาะ Admin ทำเครื่องหมายวันได้'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
    // An ack only explains a day with no import under its date; it never covers a day that really has none, so only past WORKING days can be marked.
    if (ack && iso >= isoDate(Date.now())) { toast('ทำเครื่องหมายได้เฉพาะวันที่ผ่านมาแล้ว'); return; }
    const mark: ReconcileAck = { iso, by: userName(), ts: Date.now(), note: (note || 'ตัดยอดไปแล้วในไฟล์ที่บันทึกวันที่ผิด').slice(0, 200) };
    try {
      await changeSettingsList<ReconcileAck>('reconcileAcks', (cur) => [...cur.filter((a) => a?.iso !== iso), ...(ack ? [mark] : [])]);
      logAudit({ type: 'par_updated', note: (ack ? 'ทำเครื่องหมายว่าตัดยอด HOSxP แล้ว (ไฟล์บันทึกวันที่ผิด): ' : 'ยกเลิกเครื่องหมายตัดยอด HOSxP: ') + iso });
      toast(ack ? 'ทำเครื่องหมายแล้ว — ปฏิทินจะไม่ขึ้นว่ายังไม่แนบสำหรับวันนี้' : 'ยกเลิกเครื่องหมายแล้ว');
    } catch (e) { toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }, [state.role, changeSettingsList, toast, toastErr, logAudit, userName]);

  // Persists to meta/settings (see the onSnapshot listener above) — a merge write so this
  // can be called with just the one field that changed without clobbering the other two.
  const updateGlobalSettings = useCallback(async (patchFields: Partial<{ expiryWarnDays: number; parFloorCoverDays: number; parSubCoverDays: number; idleLogoutMinutes: number; requireHadScan: boolean; autoPar: boolean; lineNotifyCategories: string[] | null }>) => {
    if (!canEditMeds) return;
    // Bug fix (data integrity): parFloorCoverDays/parSubCoverDays feed suggestPar()'s
    // `roundStep(daily * coverDays * volatility)` for the WHOLE shared formulary (this is
    // meta/settings — one doc for the entire hospital, not per-device) — SettingsScreen's own
    // input only strips non-digit characters (digitsOnly), so "0" saves through untouched.
    // roundStep(0) always returns 1 regardless of a drug's real usage rate, so a 0 here
    // (an easy fat-finger while clearing the field to retype) would make "ใช้ค่าแนะนำทั้งหมด"
    // silently overwrite every substock-backed med's suggested par ceiling to 1 unit, with no
    // confirmation gating that specific save. expiryWarnDays has no equivalent failure mode —
    // 0 there just narrows "near expiry" to lots already expired, so it's left unclamped.
    if (patchFields.parFloorCoverDays !== undefined) patchFields = { ...patchFields, parFloorCoverDays: Math.max(1, patchFields.parFloorCoverDays) };
    if (patchFields.parSubCoverDays !== undefined) patchFields = { ...patchFields, parSubCoverDays: Math.max(1, patchFields.parSubCoverDays) };
    // Bug fix (lockout risk): a fat-finger near-zero value here would auto-logout everyone on
    // the shared formulary almost immediately (including whoever just set it) with no way back
    // in except someone else fixing it from Firestore directly. 5 minutes is a hard floor —
    // still short enough to matter for "ลืมปิดหน้าจอไว้นาน" but not so short a brief pause to
    // read a label or answer a phone call triggers it.
    if (patchFields.idleLogoutMinutes !== undefined) patchFields = { ...patchFields, idleLogoutMinutes: Math.max(5, patchFields.idleLogoutMinutes) };
    try {
      await withTimeout(setDoc(settingsRef(), patchFields, { merge: true }));
      logAudit({ type: 'par_updated', note: 'แก้ไขการตั้งค่า: ' + Object.entries(patchFields).map(([k, v]) => k + '=' + v).join(', ') });
      toast('บันทึกการตั้งค่าแล้ว');
    } catch (e) { toastErr(e, 'บันทึกการตั้งค่าไม่สำเร็จ'); }
  }, [canEditMeds, logAudit, toast, toastErr]);

  // ---------- meds (formulary) management ----------
  const addingMed = useRef<{ sig: string; id: MedId } | null>(null);
  const addMed = useCallback(guardOnce('addMed', async (input: { name: string; unit: string; dosageForm: string; price: number; had: boolean; fridge?: boolean | undefined; bin: string; binSub?: string | undefined; parSub: number; parFloor: number; floorMin?: number | undefined; subMin?: number | undefined; ward: Ward; noSubstock: boolean; volatility?: number | undefined; shared?: boolean | undefined; binIpd?: string | undefined; category?: string | undefined; packSize?: number | undefined; route?: RouteType | undefined; hosxpAliases?: string[] | undefined; whCode?: string | undefined; reqCategory?: ReqCategory | undefined }): Promise<boolean> => {
    // Data-entry safety: a blank unit used to be saved silently as the placeholder "หน่วย" — which then
    // makes unrelated meds compare as the same unit (ward-move equality guard) and prints a meaningless
    // label. Require a real unit.
    if (!isRealUnit(input.unit)) { toast('ต้องระบุหน่วยของยาเป็นคำ (เช่น เม็ด, ขวด, หลอด) ก่อนบันทึก'); return false; }
    if (!canEditMeds) return false;
    const name = input.name.trim();
    if (!name) { toast('กรอกชื่อยาก่อน'); return false; }
    // Bug fix (data integrity risk): addMed never checked for an existing active med with the
    // same name — a pharmacist re-adding "Paracetamol 500mg" by mistake (fat-finger, forgot it
    // was already in the formulary) got no warning at all, silently creating a second,
    // disconnected stock record for the same real drug. Deliberately NOT a hard block: adding
    // the SAME name under a DIFFERENT ward on purpose (to later mergeWardMeds them into one
    // pooled record — see that function's own doc comment) is the app's own intended,
    // legitimate two-step workflow, so this only warns on the combinations mergeWardMeds could
    // never resolve anyway (same ward, or either side already shared/covering both wards) —
    // exactly the "genuinely accidental, no legitimate merge target" case.
    const nameConflict = state.meds.find((x) => x.active && hosxpNameKey(x.name) === hosxpNameKey(name) /* case, spacing and dots aside */
      && (input.shared || isSharedMed(x) || wardOf(x) === input.ward));
    if (nameConflict && !(await confirmAsync(
      'มียา "' + nameConflict.name + '" ที่เปิดใช้งานอยู่แล้วในฝั่ง' + wardLabel(wardOf(nameConflict))
      + ' (' + nameConflict.code + ') — เพิ่มรายการใหม่จะเป็นคนละ record แยกจากของเดิม (รวมกันไม่ได้ทีหลัง '
      + 'เพราะไม่ใช่คู่ OPD/IPD คนละฝั่ง) ยืนยันว่าต้องการเพิ่มยาตัวใหม่จริงหรือไม่?'
    ))) return false;
    // The same drug, switched off: a second record would split its history and its HOSxP names, and with both in use a file cannot tell which one to deduct.
    const offTwin = nameConflict ? undefined : state.meds.find((x) => !x.active && !x.mergedInto && hosxpNameKey(x.name) === hosxpNameKey(name) && (input.shared || isSharedMed(x) || wardOf(x) === input.ward));
    if (offTwin && !(await confirmAsync(
      'มียา "' + offTwin.name + '" (' + offTwin.code + ') อยู่แล้ว แต่ปิดใช้งานอยู่\n\n'
      + 'แนะนำ: กดยกเลิก แล้วไปที่ตัวกรอง “ปิดใช้งาน” กด “เปิดใช้งาน” ตัวเดิม ประวัติและรหัสจะอยู่ครบ\n\nยืนยันเพิ่มเป็นรายการใหม่อีกรายการหรือไม่?'
    ))) return false;
    // Bug fix (patient-safety-adjacent data integrity): nothing ever checked whether a bin/
    // binIpd code being saved already belongs to a DIFFERENT active med — a shelf bin should
    // map to exactly one drug, but a fat-fingered/misread handwritten shelf list could give two
    // unrelated meds the same code with zero warning. A staffer picking "bin A12" during a
    // count/transfer, or the auto-generated pick list, would have no way to tell them apart. A
    // soft confirm (not a hard block) since a genuine intentional reuse — e.g. retiring one
    // drug's bin for a replacement on the same shelf slot before deactivating the old record —
    // is rare but not impossible.
    const normBinVal = normBin(input.bin);
    const binConflict = normBinVal && state.meds.find((x) => x.active && normBin(x.bin) === normBinVal);
    if (binConflict && !(await confirmAsync(
      'รหัสชั้นวาง "' + normBinVal + '" ถูกใช้กับยา "' + binConflict.name + '" (' + binConflict.code + ') อยู่แล้ว — '
      + 'ใช้ซ้ำเสี่ยงหยิบยาผิดตัวตอนนับ/เบิก ยืนยันว่าต้องการใช้รหัสนี้ซ้ำจริงหรือไม่?'
    ))) return false;
    const normBinIpdVal = input.binIpd ? normBin(input.binIpd) : '';
    const binIpdConflict = normBinIpdVal && state.meds.find((x) => x.active && normBin(x.binIpd || '') === normBinIpdVal);
    if (binIpdConflict && !(await confirmAsync(
      'รหัสชั้นวาง IPD "' + normBinIpdVal + '" ถูกใช้กับยา "' + binIpdConflict.name + '" (' + binIpdConflict.code + ') อยู่แล้ว — '
      + 'ใช้ซ้ำเสี่ยงหยิบยาผิดตัวตอนนับ/เบิก ยืนยันว่าต้องการใช้รหัสนี้ซ้ำจริงหรือไม่?'
    ))) return false;
    try {
      // The QR printed on a shelf label encodes this `code` — two meds ever ending up with
      // the same code would mean two different drugs' labels both resolve to whichever one
      // got queried first. Computing "current max + 1" from the client's own local `meds`
      // list (the old approach) has a real race: two people adding a med at nearly the same
      // moment can both read the same max before either write lands, and both mint the same
      // code. A Firestore transaction against a single counter doc makes the increment atomic
      // regardless of how many people are adding meds at once — Firestore itself retries the
      // transaction if another client's commit lands first.
      // The id is fixed beforehand and the same form sent again keeps it: after a lost answer the second run finds the drug instead of adding it twice.
      const sig = JSON.stringify(input);
      if (addingMed.current?.sig !== sig) addingMed.current = { sig, id: newMedRef().id as MedId };
      const newMed = medRef(addingMed.current.id);
      const code = await runTx(async (trx) => {
        const there = await trx.get(newMed);
        if (there.exists()) return { code: String((there.data() as { code?: string }).code ?? ''), id: newMed.id };
        const seqRef = medSeqRef();
        const seqSnap = await trx.get(seqRef);
        let next: number;
        if (seqSnap.exists()) {
          next = (seqSnap.data() as { next?: number }).next || 1;
        } else {
          // First ever add since this counter existed — seed it from the highest code
          // already in the (locally-synced, presumed up to date) formulary. Safe even under
          // a concurrent race: if two clients hit this branch at once, Firestore's
          // transaction retry re-reads seqRef after the loser's next attempt and takes the
          // branch above instead, using the winner's freshly-written value.
          let max = 0;
          state.meds.forEach((m) => {
            const mm = /^MED-(\d+)$/.exec(m.code);
            if (mm) max = Math.max(max, parseInt(mm[1], 10));
          });
          next = max + 1;
        }
        trx.set(seqRef, { next: next + 1 }, { merge: true });
        const c = 'MED-' + String(next).padStart(4, '0');
        const binIpd = input.binIpd ? normBin(input.binIpd) : '';
        const binSub = input.binSub ? normBin(input.binSub) : '';
        trx.set(newMed, {
          code: c, name, unit: input.unit.trim() || 'หน่วย', dosageForm: input.dosageForm.trim(),
          // Bug fix (data integrity): every other numeric field on this same write (parSub,
          // parFloor, floorMin) is clamped with Math.max(0, ...) — price wasn't, so a typo like
          // "-50" (parseFloat('-50') is truthy, so `|| 0` never catches it) saved a negative
          // price with zero warning, silently corrupting every price-dependent number downstream
          // (มูลค่า figures, printed labels, riskValue/cost totals, AdjustScreen's scrap value).
          price: Math.max(0, input.price || 0), had: input.had, active: true,
          ...(input.fridge ? { fridge: true } : {}),
          parSub: Math.max(0, input.parSub || 0), parFloor: Math.max(0, input.parFloor || 0), floor: 0,
          // Blank Min stays UNSET (floorMinOf's 50%-of-Max default applies) — it used to be saved as 0,
          // which silently meant "never flag low".
          ...(input.floorMin !== undefined ? { floorMin: Math.max(0, input.floorMin || 0) } : {}),
          ...(input.subMin !== undefined ? { subMin: Math.max(0, input.subMin || 0) } : {}),
          bin: normBin(input.bin),
          used30: 0, usedPrev30: 0, volatility: clampVolatility(input.volatility ?? 1.1), lastCountTs: Date.now(),
          ward: input.ward, noSubstock: input.noSubstock,
          ...(input.shared ? { shared: true } : {}),
          ...(binIpd ? { binIpd } : {}),
          ...(binSub ? { binSub } : {}),
          ...(input.category ? { category: input.category } : {}),
          ...(input.packSize && input.packSize > 1 ? { packSize: Math.round(input.packSize) } : {}),
          ...(input.route ? { route: input.route } : {}),
          ...(input.hosxpAliases && input.hosxpAliases.length ? { hosxpAliases: input.hosxpAliases } : {}),
          ...(input.whCode && input.whCode.trim() ? { whCode: input.whCode.trim() } : {}),
          ...(input.reqCategory ? { reqCategory: input.reqCategory } : {}),
        });
        return { code: c, id: newMed.id };
      });
      addingMed.current = null;
      logAudit({ type: 'med_added', note: 'เพิ่มยาใหม่ ' + name + ' (' + code.code + ')' });
      toast('เพิ่ม ' + name + ' แล้ว');
      // Bug fix (flow friction): a new med is essentially never useful on the shelf without
      // its label printed — the previous behavior left the person to separately navigate to
      // "ฉลาก QR", retype the same name they just typed here, and re-select it: 3 extra taps +
      // a full retype for something the app already has in hand. Pre-selecting it here means
      // whenever they do open the Labels screen next (the near-universal next step after adding
      // a med), it's already picked and ready to print — without forcing a navigation change
      // for anyone adding several meds in a row from this same screen.
      patch({ labelType: 'med', labelSelected: { [code.id]: true } });
      return true;
    } catch (e) { toastErr(e, 'เพิ่มยาไม่สำเร็จ'); return false; }
  }), [canEditMeds, state.meds, logAudit, toast, toastErr, guardOnce, patch, confirmAsync]);

  // One consolidated save for everything about a med someone would want to fix in one place
  // — name/strength (kept together in `name`, same as everywhere else), dosage form, unit,
  // price, high-alert flag, shelf/bin, and both par levels — instead of hunting across
  // separate screens. `code` (the QR/label identifier) is deliberately never touched here —
  // labels already printed with it must keep resolving to this med.
  // Thai labels for updateMedFull's own lost-update warning below — module-scope since it's a
  // pure constant, same convention EVENT_TYPE_LABEL already uses.
  const MED_FIELD_LABEL: Record<string, string> = {
    name: 'ชื่อยา', unit: 'หน่วย', dosageForm: 'รูปแบบยา', price: 'ราคา', had: 'HAD', fridge: 'เก็บตู้เย็น',
    bin: 'ชั้นวาง', binSub: 'ชั้นวาง substock', parSub: 'par substock', parFloor: 'par หน้างาน',
    floorMin: 'Min หน้างาน', subMin: 'Min substock', parLocked: 'ล็อก Min/Max', shelfCap: 'ชั้นจุได้', ward: 'ward', noSubstock: 'ไม่มี substock', volatility: 'volatility',
    shared: 'ใช้ยอดร่วมกัน', binIpd: 'ชั้นวาง IPD', category: 'หมวดยา', packSize: 'ขนาดแพ็ค',
    route: 'ประเภทการให้ยา', hosxpAliases: 'ชื่อ HOSxP ที่รู้จัก', whCode: 'รหัสยาคลัง', reqCategory: 'หมวดใบเบิกจากคลัง',
  };
  const updateMedFull = useCallback(guardOnce('updateMedFull', async (medId: MedId, input: { name: string; unit: string; dosageForm: string; price: number; had: boolean; fridge?: boolean | undefined; bin: string; binSub?: string | undefined; parSub: number; parFloor: number; floorMin?: number | undefined; subMin?: number | undefined; parLocked?: boolean | undefined; shelfCap?: number | undefined; ward: Ward; noSubstock: boolean; volatility: number; shared?: boolean | undefined; binIpd?: string | undefined; category?: string | undefined; packSize?: number | undefined; route?: RouteType | undefined; hosxpAliases?: string[] | undefined; whCode?: string | undefined; reqCategory?: ReqCategory | undefined }, baseline: Med | null): Promise<boolean> => {
    // Data-entry safety: a blank unit used to be saved silently as the placeholder "หน่วย" — which then
    // makes unrelated meds compare as the same unit (ward-move equality guard) and prints a meaningless
    // label. Require a real unit.
    if (!isRealUnit(input.unit)) { toast('ต้องระบุหน่วยของยาเป็นคำ (เช่น เม็ด, ขวด, หลอด) ก่อนบันทึก'); return false; }
    if (!canEditMeds) return false;
    const name = input.name.trim();
    if (!name) { toast('กรอกชื่อยาก่อน'); return false; }
    // Renaming onto another drug's name (same ward, or shared) — same question as when adding.
    const before = state.meds.find((x) => x.id === medId);
    const clash = before && hosxpNameKey(before.name) !== hosxpNameKey(name)
      ? state.meds.find((x) => x.id !== medId && x.active && hosxpNameKey(x.name) === hosxpNameKey(name) && (input.shared || isSharedMed(x) || wardOf(x) === input.ward)) : undefined;
    if (clash && !(await confirmAsync('ชื่อ "' + name + '" ตรงกับยา "' + clash.name + '" (' + clash.code + ') ที่เปิดใช้งานอยู่แล้ว — ถ้าใช้ชื่อเดียวกัน ไฟล์ HOSxP จะจับคู่ไม่ได้ว่าเป็นตัวไหน ยืนยันว่าต้องการใช้ชื่อนี้จริงหรือไม่?'))) return false;
    const binIpd = input.binIpd ? normBin(input.binIpd) : '';
    const binSub = input.binSub ? normBin(input.binSub) : '';
    // Bug fix (patient-safety-adjacent data integrity): same gap as addMed's own fix — check
    // the new bin/binIpd against every OTHER active med before saving, so editing a med's
    // shelf code can't silently collide with a different, unrelated drug's bin. Excludes this
    // med's own current record (medId) since re-saving its own unchanged bin isn't a conflict.
    const normBinVal = normBin(input.bin);
    // Asked about a code that is new to this drug only: on a shelf several drugs share on purpose it used to come back with every save, whatever had been edited.
    const binConflict = normBinVal && normBinVal !== normBin(before?.bin || '') && state.meds.find((x) => x.id !== medId && x.active && normBin(x.bin) === normBinVal);
    if (binConflict && !(await confirmAsync(
      'รหัสชั้นวาง "' + normBinVal + '" ถูกใช้กับยา "' + binConflict.name + '" (' + binConflict.code + ') อยู่แล้ว — '
      + 'ใช้ซ้ำเสี่ยงหยิบยาผิดตัวตอนนับ/เบิก ยืนยันว่าต้องการใช้รหัสนี้ซ้ำจริงหรือไม่?'
    ))) return false;
    const binIpdConflict = binIpd && binIpd !== normBin(before?.binIpd || '') && state.meds.find((x) => x.id !== medId && x.active && normBin(x.binIpd || '') === binIpd);
    if (binIpdConflict && !(await confirmAsync(
      'รหัสชั้นวาง IPD "' + binIpd + '" ถูกใช้กับยา "' + binIpdConflict.name + '" (' + binIpdConflict.code + ') อยู่แล้ว — '
      + 'ใช้ซ้ำเสี่ยงหยิบยาผิดตัวตอนนับ/เบิก ยืนยันว่าต้องการใช้รหัสนี้ซ้ำจริงหรือไม่?'
    ))) return false;
    // Data-entry safety: changing the unit / pack size / no-substock flag of a med that already holds
    // stock does NOT convert the numbers — 600 เม็ด just becomes "600 ขวด". Spell out the change first.
    {
      const cur = state.meds.find((x) => x.id === medId);
      if (cur) {
        const heldFloor = cur.floor;
        const heldSub = subQty(state, medId);
        const newUnit = input.unit.trim();
        const reinterpret: string[] = [];
        if (newUnit !== cur.unit) reinterpret.push('หน่วย "' + cur.unit + '" → "' + newUnit + '"');
        if ((input.packSize || undefined) !== (cur.packSize || undefined)) reinterpret.push('ขนาดกล่อง ' + (cur.packSize ?? '—') + ' → ' + (input.packSize ?? '—'));
        if (!!input.noSubstock !== !!cur.noSubstock) reinterpret.push(input.noSubstock ? 'ปิด substock (ไม่ใช้ substock)' : 'เปิด substock');
        if (reinterpret.length && (heldFloor > 0 || heldSub > 0)) {
          if (!!input.noSubstock && !cur.noSubstock && heldSub > 0) {
            toast('ปิด substock ไม่ได้ — ยานี้ยังมีของใน substock ' + nf(heldSub) + ' ' + cur.unit + ' (ย้ายหรือตัดออกให้เป็น 0 ก่อน)');
            return false;
          }
          if (!(await confirmAsync(
            'แก้ ' + reinterpret.join(' · ') + ' ของ "' + cur.name + '" ซึ่งมีของอยู่ (หน้างาน ' + nf(heldFloor) + ' / substock ' + nf(heldSub) + ' ' + cur.unit
            + ') — ตัวเลขจะไม่ถูกแปลงให้ แค่เปลี่ยนความหมายของหน่วย ยืนยันว่าถูกต้องแล้วใช่ไหม?'
          ))) return false;
        }
      }
    }
    const gone = deleteField();
    const patch = {
      name, unit: input.unit.trim() || 'หน่วย', dosageForm: input.dosageForm.trim(),
      // Bug fix (data integrity): same clamp gap as addMed — see its own comment above.
      price: Math.max(0, input.price || 0), had: input.had,
      fridge: input.fridge ? true : gone,
      bin: normBin(input.bin),
      parSub: Math.max(0, input.parSub || 0), parFloor: Math.max(0, input.parFloor || 0),
      floorMin: input.floorMin !== undefined ? Math.max(0, input.floorMin || 0) : gone,
      subMin: input.subMin !== undefined ? Math.max(0, input.subMin || 0) : gone,
      parLocked: input.parLocked ? true : gone,
      shelfCap: input.shelfCap && input.shelfCap > 0 ? input.shelfCap : gone,
      ward: input.ward, noSubstock: input.noSubstock,
      volatility: clampVolatility(input.volatility),
      // Toggling the form's "ใช้ยอดร่วมกัน" checkbox off un-shares a med with no separate-stock
      // sibling to worry about (see MedsScreen) — deleteField both so isSharedMed() reads
      // false cleanly and no dangling IPD bin code survives the un-share.
      shared: input.shared ? true : gone,
      binIpd: binIpd ? binIpd : gone,
      binSub: binSub ? binSub : gone,
      category: input.category ? input.category : gone,
      packSize: input.packSize && input.packSize > 1 ? Math.round(input.packSize) : gone,
      route: input.route ? input.route : gone,
      hosxpAliases: input.hosxpAliases && input.hosxpAliases.length ? input.hosxpAliases : gone,
      whCode: input.whCode && input.whCode.trim() ? input.whCode.trim() : gone,
      reqCategory: input.reqCategory ? input.reqCategory : gone,
      ...(before && before.name !== name ? { prevNames: [...new Set([...(before.prevNames ?? []), before.name])].filter((n) => n !== name).slice(-9) } : {}),
    };
    // Bug fix (lost-update race, audit finding): updateMedFull always wrote the form's FULL
    // snapshot — every master-data field, not a diff — straight over whatever the live doc
    // currently held, with no check at all for whether it had changed since this admin's form
    // was opened. Two admins editing the SAME med around the same time, each changing a
    // DIFFERENT field (one fixes a bin typo, another updates a quarterly price), meant whoever
    // saved second silently reverted the other's change back to its own form's stale snapshot —
    // a true lost update, with no warning and nothing in the audit log showing a value got
    // clobbered. `baseline` (frozen by the caller at form-open time — see MedsScreen.tsx's
    // editBaselineRef) is compared against a fresh live read right before writing: any
    // difference means someone else's change would otherwise be silently overwritten, so this
    // asks first, naming exactly what changed, same "warn, don't silently act" convention
    // guardOnce's own timeout-retry confirm and processHosxp's paste-mistake safety net already
    // use elsewhere in this file.
    if (baseline) {
      // Until 3.468.5 a lost connection here ended the save without a word: the button stopped turning and the form stayed open.
      let liveSnap;
      try { liveSnap = await withTimeout(getDoc(medRef(medId))); }
      catch (e) { if (isLost(e)) toast('เน็ตช้าหรือหลุด — ยังไม่ได้บันทึก ที่กรอกไว้ยังอยู่ กด “บันทึกการแก้ไข” อีกครั้ง'); else toastErr(e, 'บันทึกไม่สำเร็จ'); return false; }
      if (!liveSnap.exists()) { toast('ยานี้ถูกลบออกจากระบบไปแล้ว — บันทึกไม่ได้'); return false; }
      const live = liveSnap.data() as Record<string, unknown>;
      const baselineRec = baseline as unknown as Record<string, unknown>;
      // JSON.stringify (not a bare !==) since hosxpAliases is an array — two freshly-read
      // arrays with the same contents are never === by reference, which would otherwise flag
      // every single save as a "lost update" even when nothing about this field actually changed.
      // What already stands as this form would write it is nobody else's change to lose: mostly this very form, sent again after its answer was lost.
      const wanted = (k: string) => { const v = (patch as Record<string, unknown>)[k]; return v === gone ? null : v ?? null; };
      const changedFields = Object.keys(MED_FIELD_LABEL).filter((k) => JSON.stringify(live[k] ?? null) !== JSON.stringify(baselineRec[k] ?? null) && JSON.stringify(live[k] ?? null) !== JSON.stringify(wanted(k)));
      if (changedFields.length && !(await confirmAsync(
        'มีคนอื่นแก้ไข ' + changedFields.map((k) => MED_FIELD_LABEL[k]).join(', ') + ' ของ "' + (typeof live.name === 'string' ? live.name : name)
        + '" ไปแล้วตั้งแต่เปิดฟอร์มนี้ — บันทึกต่อจะเขียนทับค่าที่คนอื่นแก้ไว้ด้วยค่าที่กรอกในฟอร์มนี้ทั้งหมด\n\n'
        + 'ยืนยันว่าต้องการบันทึกทับหรือไม่? (แนะนำ: ยกเลิก แล้วเปิดฟอร์มนี้ใหม่เพื่อดูค่าล่าสุดก่อน)'
      ))) return false;
    }
    try {
      await withTimeout(updateDoc(medRef(medId), patch));
      logAudit({ type: 'med_edited', note: 'แก้ไขข้อมูลยา ' + name });
      toast('บันทึกข้อมูล ' + name + ' แล้ว');
      return true;
    } catch (e) { toastErr(e, 'บันทึกไม่สำเร็จ'); return false; }
  }), [canEditMeds, state.meds, state.lots, logAudit, toast, toastErr, guardOnce, confirmAsync]);

  // Merges a still-separate OPD/IPD ward pair (same name — see the "ยาตัวเดียวกันที่วางทั้งสอง
  // ชั้น" note in MedsScreen) into one pooled record, for the real workflow at this hospital:
  // IPD one-day-dose almost always pulls straight off the OPD shelf, so keeping two separate
  // floor counts for the same physical pile of pills was actively wrong, not just redundant.
  // Per the pharmacist's own call on how to handle the merge: floor/used30/usedPrev30 are
  // summed rather than picking one side or trying to reconcile which was "more correct" —
  // today's on-screen numbers don't match the real shelf count anyway (that's the reason this
  // exists), so summing is a reasonable starting point and a physical count right after
  // merging (see CountScreen) is expected to correct it for real, not any arithmetic here.
  // The survivor is always the 'opd'-ward record (wardOf() default for legacy meds with no
  // `ward` field makes this the natural "base" identity too) — its own `bin` stays the OPD
  // shelf code, the other record's `bin` becomes `binIpd`. Drugs that genuinely keep separate
  // stock (e.g. IPD's locked injectable cabinet) simply never call this — WardMoveScreen still
  // covers moving stock between two still-separate records exactly as before.
  const mergeWardMeds = useCallback(guardOnce('mergeWardMeds', async (medIdA: MedId, medIdB: MedId) => {
    if (!canEditMeds) return;
    const a = state.meds.find((x) => x.id === medIdA);
    const b = state.meds.find((x) => x.id === medIdB);
    if (!a || !b) { toast('ไม่พบยาที่จะรวม'); return; }
    if (a.name !== b.name) { toast('รวมได้เฉพาะยาชื่อเดียวกัน (คนละ ward)'); return; }
    if (wardOf(a) === wardOf(b)) { toast('ต้องเป็นคู่ OPD/IPD คนละฝั่งเท่านั้น'); return; }
    if (isSharedMed(a) || isSharedMed(b)) { toast('มีรายการหนึ่งรวมสต็อกไปแล้ว'); return; }
    const opdMed = wardOf(a) === 'opd' ? a : b;
    const ipdMed = opdMed === a ? b : a;
    if (!(await confirmAsync(
      'รวมสต็อก "' + opdMed.name + '" ฝั่ง OPD (หน้างาน ' + nf(opdMed.floor) + ') กับฝั่ง IPD (หน้างาน ' + nf(ipdMed.floor) + ') '
      + 'เป็นยอดเดียวกัน (' + nf(opdMed.floor + ipdMed.floor) + ') พร้อมชั้นวางแยก OPD/IPD?\n\n'
      + 'ย้อนกลับไม่ได้จากหน้านี้ — แนะนำให้นับสต็อกจริงทันทีหลังรวมเพื่อยืนยันยอด'
    ))) return;
    try {
      // Bug fix (lost-update race): floor here used to come straight from state.meds (the
      // client's cached snapshot) and get written via a plain writeBatch — anything landing on
      // either side's floor between whenever that snapshot last synced and this commit (a
      // transfer/count/adjust from another device, easily minutes on a walk to confirm the
      // merge dialog) got silently overwritten/lost, not just "stale, go recount" as the old
      // comment framed it. mergeWardPairTx() re-reads both med docs live inside a transaction,
      // right before writing, so the merge uses whatever floor actually exists at commit time —
      // see its own doc comment for the orphaned-lot fix bundled into the same transaction.
      const mergedFloor = await mergeWardPairTx(runTx, opdMed, ipdMed);
      logAudit({
        type: 'med_edited',
        note: 'รวมสต็อก OPD/IPD ของ ' + opdMed.name + ' เป็นยอดเดียวกัน (' + nf(mergedFloor) + ' ' + opdMed.unit + ') ชั้นวาง OPD ' + (opdMed.bin || '—') + ' / IPD ' + (ipdMed.bin || '—'),
      });
      toast('รวมสต็อก ' + opdMed.name + ' แล้ว — แนะนำให้นับสต็อกจริงเพื่อยืนยันยอด');
    } catch (e) { toastErr(e, 'รวมสต็อกไม่สำเร็จ'); }
  }), [canEditMeds, state.meds, logAudit, toast, toastErr, confirmAsync, guardOnce, runTx]);

  // "รวมกันเลย" — do mergeWardMeds() for every still-separate OPD/IPD pair across the whole
  // formulary in one go, instead of clicking through each pair one at a time in MedsScreen.
  // Same rule mergeWardMeds already enforces per-pair, applied to the whole list: only a name
  // with EXACTLY one 'opd' and one 'ipd' active record qualifies — a name with, say, two 'opd'
  // records (a real data-entry duplicate) is left alone rather than guessing which one to
  // pair, same caution matchHosxpMed() already takes with an ambiguous name.
  const mergeAllWardPairs = useCallback(guardOnce('mergeAllWardPairs', async () => {
    if (!canEditMeds) return;
    const active = state.meds.filter((m) => m.active && !isSharedMed(m));
    const byName = new Map<string, Med[]>();
    active.forEach((m) => {
      const arr = byName.get(m.name);
      if (arr) arr.push(m); else byName.set(m.name, [m]);
    });
    const pairs: { opdMed: Med; ipdMed: Med }[] = [];
    byName.forEach((arr) => {
      if (arr.length !== 2) return;
      const opdMed = arr.find((m) => wardOf(m) === 'opd');
      const ipdMed = arr.find((m) => wardOf(m) === 'ipd');
      if (opdMed && ipdMed) pairs.push({ opdMed, ipdMed });
    });
    if (!pairs.length) { toast('ไม่มีคู่ OPD/IPD ที่ยังแยกกันอยู่ให้รวม'); return; }
    if (!(await confirmAsync(
      'รวมสต็อก OPD+IPD เป็นยอดเดียวกันทั้งหมด ' + pairs.length + ' คู่ (' + pairs.length * 2 + ' รายการยา)?\n\n'
      + 'แต่ละคู่จะบวกยอดหน้างานเข้าด้วยกัน พร้อมเก็บชั้นวางแยก OPD/IPD ไว้ — ย้อนกลับไม่ได้จากหน้านี้\n'
      + 'แนะนำให้นับสต็อกจริงทุกตัวหลังรวมเพื่อยืนยันยอด'
    ))) return;
    // Bug fix (lost-update race): this used to compute each pair's merged floor from
    // state.meds (the client's cached snapshot) once up front, then write everything via plain
    // chunked writeBatch calls — same class of bug as mergeWardMeds's single-pair version (see
    // mergeWardPairTx's own doc comment). mergeWardPairTx() re-reads both med docs live inside a
    // transaction right before writing, per pair. Sequential (not parallel) same reasoning as
    // commitAllCounts/commitAllSubCounts — a slow connection degrades into "slower", not a burst
    // of concurrent transactions contending on the same docs, and one pair's failure doesn't
    // need to abort every other pair's merge.
    const names: string[] = [];
    let ok = 0;
    let failed = 0;
    for (const p of pairs) {
      try {
        await mergeWardPairTx(runTx, p.opdMed, p.ipdMed);
        names.push(p.opdMed.name);
        ok++;
      } catch (e) { console.error(e); failed++; }
    }
    if (ok > 0) {
      logAudit({
        type: 'med_edited',
        note: 'รวมสต็อก OPD/IPD ทั้งหมด ' + ok + ' คู่ เป็นยอดเดียวกัน: '
          + names.slice(0, 20).join(', ') + (names.length > 20 ? ' และอีก ' + (names.length - 20) + ' รายการ' : ''),
      });
    }
    toast(failed > 0
      ? 'รวมสต็อกแล้ว ' + ok + ' คู่ · ไม่สำเร็จ ' + failed + ' คู่ (ลองกดปุ่มนี้อีกครั้งสำหรับคู่ที่เหลือ)'
      : 'รวมสต็อกแล้ว ' + ok + ' คู่ — แนะนำให้นับสต็อกจริงทุกตัวเพื่อยืนยันยอด');
  }), [canEditMeds, state.meds, logAudit, toast, guardOnce, runTx, confirmAsync]);

  // The common real starting point: a formulary that has NO separate IPD records at all yet
  // (every med is a plain single 'opd'-ward record) — mergeAllWardPairs() finds nothing to
  // fold together there, because there's no second record's stock to combine. This is the
  // actual fix for that case: just flip every active, not-yet-shared med to `shared: true` in
  // one go, so it shows up under the IPD tab too and both wards draw on the one stock that
  // already exists — no lots to reassign, nothing to sum, because there was never a second
  // pile of stock to begin with. `binIpd` is left unset, so binFor() shows the same one `bin`
  // for both wards until/unless someone gives a drug a distinct IPD shelf code later.
  const shareAllMeds = useCallback(guardOnce('shareAllMeds', async () => {
    if (!canEditMeds) return;
    const targets = state.meds.filter((m) => m.active && !isSharedMed(m));
    if (!targets.length) { toast('ยาทุกตัวใช้ร่วมกันทั้ง OPD/IPD อยู่แล้ว'); return; }
    if (!(await confirmAsync(
      'ให้ยาทุกตัว (' + targets.length + ' รายการ) ใช้สต็อกร่วมกันทั้ง OPD และ IPD เลย?\n\n'
      + 'จะขึ้นให้เลือกได้ทั้งในแท็บ OPD และ IPD โดยใช้ยอดคงเหลือ/par ชุดเดียวกัน (ชั้นวางยังเป็นรหัสเดิม '
      + 'จนกว่าจะไปตั้งชั้นวางฝั่ง IPD แยกเองทีหลังในหน้าแก้ไขยา)'
    ))) return;
    try {
      for (let i = 0; i < targets.length; i += 400) {
        const batch = writeBatch(db);
        targets.slice(i, i + 400).forEach((m) => batch.update(medRef(m.id), { shared: true }));
        await withTimeout(batch.commit());
      }
      logAudit({ type: 'med_edited', note: 'ตั้งให้ยาใช้สต็อกร่วมกันทั้ง OPD/IPD ทั้งหมด ' + targets.length + ' รายการ' });
      toast('ตั้งค่าแล้ว ' + targets.length + ' รายการ — ยาทั้งหมดใช้ร่วมกันทั้ง OPD/IPD แล้ว');
    } catch (e) { toastErr(e, 'ตั้งค่าไม่สำเร็จ'); }
  }), [canEditMeds, state.meds, logAudit, toast, toastErr, guardOnce]);

  // One-tap bulk fill for Med.category — see data/categorySuggest.ts for the keyword engine
  // behind it. Deliberately narrow in what it's allowed to touch: only meds with NO category
  // set yet (never overwrites a category a human already chose, including one this same
  // action set on a previous run), and only ones the keyword list actually recognizes (a med
  // it can't match keeps falling back to "ยังไม่ระบุหมวด" via categoryOf() same as before —
  // never forced into a guessed bucket just to make the uncategorized count hit zero).
  const autoCategorizeAll = useCallback(guardOnce('autoCategorizeAll', async () => {
    if (!canEditMeds) return;
    const candidates = state.meds
      .map((m) => ({ m, cat: m.category ? null : suggestCategoryId(m.name) }))
      .filter((x): x is { m: Med; cat: string } => !!x.cat);
    if (!candidates.length) { toast('ไม่มียาที่ระบบแนะนำหมวดให้ได้เพิ่มแล้ว — ที่เหลือต้องเลือกหมวดเอง'); return; }
    const uncategorizedTotal = state.meds.filter((m) => !m.category).length;
    if (!(await confirmAsync(
      'ให้ระบบจัดหมวดยาอัตโนมัติจากชื่อยา ' + candidates.length + ' รายการ (จากทั้งหมด ' + uncategorizedTotal + ' รายการที่ยังไม่มีหมวด)?\n\n'
      + 'จับคู่จากชื่อสามัญที่รู้จัก (เช่น Paracetamol → ยาแก้ปวด, Amoxicillin → ยาต้านจุลชีพ) — '
      + 'ยาที่ตั้งหมวดไว้แล้วจะไม่ถูกแก้ไข ส่วนยาที่ระบบไม่รู้จักชื่อจะยังคงเป็น "ยังไม่ระบุหมวด" ให้เลือกเองภายหลัง'
    ))) return;
    try {
      for (let i = 0; i < candidates.length; i += 400) {
        const batch = writeBatch(db);
        candidates.slice(i, i + 400).forEach(({ m, cat }) => batch.update(medRef(m.id), { category: cat }));
        await withTimeout(batch.commit());
      }
      const leftover = uncategorizedTotal - candidates.length;
      logAudit({ type: 'med_edited', note: 'จัดหมวดยาอัตโนมัติจากชื่อยา ' + candidates.length + ' รายการ' });
      toast('จัดหมวดให้แล้ว ' + candidates.length + ' รายการ' + (leftover > 0 ? ' — เหลืออีก ' + leftover + ' รายการที่ระบบไม่รู้จักชื่อ ต้องเลือกหมวดเอง' : ''));
    } catch (e) { toastErr(e, 'จัดหมวดอัตโนมัติไม่สำเร็จ'); }
  }), [canEditMeds, state.meds, logAudit, toast, toastErr, guardOnce]);

  // Bulk counterpart to the one-tap "แนะนำประเภทการให้ยา" chip in MedForm — mirrors
  // autoCategorizeAll() right above exactly: only ever suggests for a med with no `route` set
  // yet, never overwrites a human's existing choice, and anything suggestRoute() isn't
  // confident enough to guess stays unclassified (routeOf() in selectors.ts already treats
  // that the same as 'other' everywhere this is grouped/filtered, so nothing goes invisible).
  // suggestRoute() covers more than ยากิน/ยาฉีด now (see data/routes.ts/routeSuggest.ts — ยาพ่น/
  // ยาทาภายนอก/ยาหยอดตา/ยาหยอดหู/ยาป้าย too), so the type predicate here is the real RouteType,
  // not the old oral/injection-only pair.
  const autoRouteAll = useCallback(guardOnce('autoRouteAll', async () => {
    if (!canEditMeds) return;
    const candidates = state.meds
      .map((m) => ({ m, route: m.route ? null : suggestRoute(m) }))
      .filter((x): x is { m: Med; route: RouteType } => !!x.route);
    if (!candidates.length) { toast('ไม่มียาที่ระบบแนะนำประเภทการให้ยาให้ได้เพิ่มแล้ว — ที่เหลือต้องเลือกเอง'); return; }
    const unclassifiedTotal = state.meds.filter((m) => !m.route).length;
    if (!(await confirmAsync(
      'ให้ระบบแยกประเภทการให้ยาอัตโนมัติจากหน่วย/รูปแบบยา/ชื่อยา ' + candidates.length + ' รายการ (จากทั้งหมด ' + unclassifiedTotal + ' รายการที่ยังไม่ระบุ)?\n\n'
      + 'จับคู่จากหน่วย/รูปแบบยา (Vial/Amp → ยาฉีด, เม็ด/แคปซูล → ยากิน, MDI/เนบูไลเซอร์ → ยาพ่น, ครีม/ขี้ผึ้ง → ยาทาภายนอก, หยอดตา/หยอดหู ฯลฯ) — '
      + 'ยาที่ระบุไว้แล้วจะไม่ถูกแก้ไข ส่วนยาที่ระบบไม่มั่นใจ (เช่น สารน้ำ/IV fluid ที่ข้อความไม่ชัดพอ) จะยังคงเป็น "อื่นๆ" ให้เลือกเองภายหลัง'
    ))) return;
    try {
      for (let i = 0; i < candidates.length; i += 400) {
        const batch = writeBatch(db);
        candidates.slice(i, i + 400).forEach(({ m, route }) => batch.update(medRef(m.id), { route }));
        await withTimeout(batch.commit());
      }
      const leftover = unclassifiedTotal - candidates.length;
      logAudit({ type: 'med_edited', note: 'แยกประเภทการให้ยาอัตโนมัติ ' + candidates.length + ' รายการ' });
      toast('แยกประเภทให้แล้ว ' + candidates.length + ' รายการ' + (leftover > 0 ? ' — เหลืออีก ' + leftover + ' รายการที่ระบบไม่มั่นใจ ต้องเลือกเอง' : ''));
    } catch (e) { toastErr(e, 'แยกประเภทอัตโนมัติไม่สำเร็จ'); }
  }), [canEditMeds, state.meds, logAudit, toast, toastErr, guardOnce, confirmAsync]);

  const toggleMedActive = useCallback(async (medId: MedId) => {
    if (!canEditMeds) return;
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    const next = !m.active;
    // Bug fix (hidden stock): "ปิดใช้งาน" sits right next to "แก้ไขข้อมูล" and used to fire on one tap with no question — a med that still has stock
    // then vanishes from the transfer/receive/count lists (its remaining units can no longer be dispensed from the app) until someone notices.
    if (!next && (m.floor > 0 || subQty(state, medId) > 0) && !(await confirmAsync(
      'ปิดใช้งาน "' + m.name + '"?\n\nยานี้ยังมียอดคงเหลือ (หน้างาน ' + nf(m.floor) + ' · substock ' + nf(subQty(state, medId)) + ' ' + m.unit + ') '
      + 'ถ้าปิดใช้งาน จะไม่ขึ้นในหน้าเติมหน้างาน/รับเข้า/นับสต็อกอีก (ยอดยังอยู่ ไม่หาย) — ควรปรับยอดให้เป็น 0 ก่อนถ้าเลิกใช้จริง เปิดกลับได้ภายหลัง',
    ))) return;
    const twin = next ? state.meds.find((x) => x.id !== medId && x.active && hosxpNameKey(x.name) === hosxpNameKey(m.name) && (isSharedMed(x) || isSharedMed(m) || wardOf(x) === wardOf(m))) : undefined;
    if (twin && !(await confirmAsync(
      'มียา "' + twin.name + '" (' + twin.code + ') ที่ชื่อเดียวกันใช้งานอยู่แล้ว\n\nถ้าเปิดทั้งสองรายการ ไฟล์ HOSxP จะจับคู่ไม่ได้ว่าเป็นตัวไหน และยอดจะแยกกันสองที่\n\nยืนยันเปิดใช้งาน "' + m.name + '" (' + m.code + ') ด้วยหรือไม่?'
    ))) return;
    try {
      await withTimeout(updateDoc(medRef(medId), { active: next }));
      logAudit({ type: 'med_status_changed', note: (next ? 'เปิดใช้งานยา ' : 'ปิดใช้งานยา (ตัดออกจากบัญชี) ') + m.name });
      toast((next ? 'เปิดใช้งาน ' : 'ปิดใช้งาน ') + m.name + ' แล้ว');
    } catch (e) { toastErr(e, 'เปลี่ยนสถานะไม่สำเร็จ'); }
  }, [canEditMeds, state, confirmAsync, logAudit, toast, toastErr]);

  // Real-world request: "บริษัทยาไม่มาส่งยา ล่าช้า หรือเลิกผลิต อยู่ระหว่างสั่งยาบริษัทอื่น คลังปิด
  // ช่วงปลาย/ต้นปีงบประมาณ" — flags a med's supply chain as temporarily broken (see
  // Med.outOfStockSince's own doc comment). Suppresses it from "ควรเบิกจากคลังใหญ่"
  // (needsWarehouseRequest) everywhere that's computed, since nothing a requisition does can
  // fix a supply problem — repeating the same unfulfillable ask every print run is noise, not
  // help. Reason is required (not just a bare toggle) since the whole point is staff elsewhere
  // being able to see WHY at a glance — see StockHoldBanner.tsx.
  const startStockHold = useCallback(async (medId: MedId, reason: string, expectedReturnAt?: number) => {
    if (!canEditMeds) return;
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    const trimmed = reason.trim();
    if (!trimmed) { toast('กรุณาระบุเหตุผลที่ยาขาดชั่วคราว'); return; }
    try {
      await withTimeout(updateDoc(medRef(medId), {
        outOfStockSince: Date.now(),
        outOfStockReason: trimmed,
        ...(expectedReturnAt ? { outOfStockExpectedReturn: expectedReturnAt } : { outOfStockExpectedReturn: deleteField() }),
      }));
      logAudit({
        type: 'stock_hold_started',
        note: 'ทำเครื่องหมายยาขาดชั่วคราว: ' + m.name + ' — เหตุผล: ' + trimmed
          + (expectedReturnAt ? ' (คาดว่าจะมีของอีกครั้งวันที่ ' + isoDate(expectedReturnAt) + ')' : ''),
      });
      toast('ทำเครื่องหมาย ' + m.name + ' เป็นยาขาดชั่วคราวแล้ว');
    } catch (e) { toastErr(e, 'บันทึกไม่สำเร็จ'); }
  }, [canEditMeds, state.meds, logAudit, toast, toastErr]);

  // Ends an active hold started by startStockHold() above — logs how long it actually lasted
  // (not just that it ended) since "how long did we go without this drug" is exactly the kind
  // of question this whole feature exists to make answerable later via the audit log.
  const endStockHold = useCallback(async (medId: MedId, note?: string) => {
    if (!canEditMeds) return;
    const m = state.meds.find((x) => x.id === medId);
    if (!m || typeof m.outOfStockSince !== 'number') return;
    const days = Math.max(0, Math.round((Date.now() - m.outOfStockSince) / DAY));
    try {
      await withTimeout(updateDoc(medRef(medId), {
        outOfStockSince: deleteField(), outOfStockReason: deleteField(), outOfStockExpectedReturn: deleteField(),
      }));
      logAudit({
        type: 'stock_hold_ended',
        note: 'ยกเลิกสถานะยาขาดชั่วคราว: ' + m.name + ' (ขาดมา ' + nf(days) + ' วัน)' + (note?.trim() ? ' — ' + note.trim() : ''),
      });
      toast('ยกเลิกสถานะขาดชั่วคราวของ ' + m.name + ' แล้ว');
    } catch (e) { toastErr(e, 'บันทึกไม่สำเร็จ'); }
  }, [canEditMeds, state.meds, logAudit, toast, toastErr]);

  const deleteMed = useCallback(async (medId: MedId) => {
    if (!canEditMeds) return;
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return;
    if (m.floor > 0 || subQty(state, medId) > 0) { toast('ลบไม่ได้ — ยังมียอดคงเหลือที่หน้างานหรือ substock ต้องปรับยอด/ตัดออกให้เป็น 0 ก่อน'); return; }
    if (!(await confirmAsync('ลบ "' + m.name + '" ออกจากระบบถาวร? ย้อนกลับไม่ได้ — ถ้าแค่เลิกใช้ชั่วคราวแนะนำให้ "ปิดใช้งาน" แทน'))) return;
    try {
      // Bug fix (real stock deletion risk): the floor/subQty check above ran on the CACHED
      // state, before the confirm dialog — nothing stopped a receive from landing on this med
      // while the dialog sat open (or just in the round trip after "ยืนยัน"), which would mean
      // deleting real, just-arrived stock lots along with the med doc. Re-check live floor +
      // live lot quantities right before actually deleting, using the same lot docs about to
      // be deleted, so this can't silently discard stock that arrived after the check above.
      const [medSnap, lotSnap, shelfSnap] = await withTimeout(Promise.all([
        getDoc(medRef(medId)),
        fetchLotsByMedId(medId),
        fetchFloorLotsByMedId(medId),
      ]));
      const liveFloor = (medSnap.data() as { floor?: number } | undefined)?.floor ?? 0;
      const liveLotQty = lotSnap.docs.reduce((s, d) => s + ((d.data() as { qty?: number }).qty ?? 0), 0);
      if (liveFloor > 0 || liveLotQty > 0) { toast('ลบไม่ได้ — มียอดคงเหลือเข้ามาระหว่างนี้ (หน้างานหรือ substock) ต้องปรับยอด/ตัดออกให้เป็น 0 ก่อน'); return; }
      const batch = writeBatch(db);
      lotSnap.docs.forEach((d) => batch.delete(d.ref));
      shelfSnap.docs.forEach((d) => batch.delete(d.ref)); // its shelf lots too, or they stay behind without a drug
      batch.delete(medRef(medId));
      await withTimeout(batch.commit());
      logAudit({ type: 'med_deleted', note: 'ลบยา ' + m.name + ' (' + m.code + ') ออกจากระบบถาวร' });
      toast('ลบ ' + m.name + ' แล้ว');
    } catch (e) { toastErr(e, 'ลบไม่สำเร็จ'); }
  }, [canEditMeds, state, logAudit, toast, toastErr, confirmAsync]);

  // One-shot cleanup for a formulary that's accumulated deactivated drugs the hospital
  // doesn't actually carry (e.g. leftover from the initial 585-item seed) — same safety rule
  // as the single-med delete: only ever removes a med that's both inactive AND genuinely
  // empty (0 at the shelf and 0 in substock). A deactivated med someone forgot to zero out
  // first is skipped and named, never silently discarded along with real inventory value.
  // Scoped to whatever the caller passes (MedsScreen passes its currently filtered/searched
  // "ปิดใช้งาน" list) rather than always every inactive med system-wide — the button's shown
  // count and its actual effect need to match, or a ward/search filter on screen would be
  // silently ignored by the delete itself.
  const deleteAllInactiveMeds = useCallback(guardOnce('deleteAllInactiveMeds', async (medIds?: string[]) => {
    if (!canEditMeds) return;
    const scope = medIds ? new Set(medIds) : null;
    const inactive = state.meds.filter((m) => !m.active && (!scope || scope.has(m.id)));
    if (!inactive.length) { toast('ไม่มียาที่ปิดใช้งานอยู่'); return; }
    const removable = inactive.filter((m) => m.floor === 0 && subQty(state, m.id) === 0);
    const blocked = inactive.filter((m) => m.floor > 0 || subQty(state, m.id) > 0);
    if (!removable.length) {
      toast('ลบไม่ได้ — ยาที่ปิดใช้งานทั้ง ' + inactive.length + ' รายการยังมียอดคงเหลืออยู่ ต้องปรับยอดให้เป็น 0 ก่อน');
      return;
    }
    const confirmMsg = 'ลบยาที่ปิดใช้งานและยอดเป็น 0 ทั้งหมด ' + removable.length + ' รายการออกจากระบบถาวร? ย้อนกลับไม่ได้'
      + (blocked.length ? ' (อีก ' + blocked.length + ' รายการยังมียอดคงเหลือ จะไม่ถูกลบ)' : '');
    if (!(await confirmAsync(confirmMsg))) return;
    try {
      const idChunks: string[][] = [];
      for (let i = 0; i < removable.length; i += 30) idChunks.push(removable.slice(i, i + 30).map((m) => m.id));
      const lotDocs: { ref: DocumentReference; medId: MedId; qty: number }[] = [];
      // Bug fix (real stock deletion risk): lots were fetched live (good — catches a lot that
      // arrived after `removable` was computed from cached state), but their quantities were
      // never actually checked before deleting them — any lot doc found for a removable med
      // got deleted unconditionally, live qty or not. Also nothing re-checked each med's live
      // FLOOR at all; the confirm dialog can sit open for a while, and a receive/adjustment
      // landing in that window on a med judged "empty" from stale state would have its real
      // stock silently deleted along with the med doc. Re-fetch both live right before
      // deciding what's actually safe to delete.
      const liveFloorById = new Map<string, number>();
      for (const chunkIds of idChunks) {
        const [lotSnap, medSnaps] = await withTimeout(Promise.all([
          fetchLotsByMedIds(chunkIds),
          Promise.all(chunkIds.map((id) => getDoc(medRef(id)))),
        ]));
        lotSnap.docs.forEach((d) => lotDocs.push({ ref: d.ref, medId: asMedId((d.data() as { medId?: string }).medId ?? ''), qty: (d.data() as { qty?: number }).qty ?? 0 }));
        medSnaps.forEach((s) => liveFloorById.set(s.id, (s.data() as { floor?: number } | undefined)?.floor ?? 0));
      }
      const liveLotQtyByMed = new Map<string, number>();
      for (const l of lotDocs) liveLotQtyByMed.set(l.medId, (liveLotQtyByMed.get(l.medId) ?? 0) + l.qty);
      const stillEmpty = removable.filter((m) => (liveFloorById.get(m.id) ?? 0) === 0 && (liveLotQtyByMed.get(m.id) ?? 0) === 0);
      const gainedStock = removable.filter((m) => (liveFloorById.get(m.id) ?? 0) > 0 || (liveLotQtyByMed.get(m.id) ?? 0) > 0);
      if (!stillEmpty.length) { toast('ลบไม่ได้ — มียอดคงเหลือเข้ามาระหว่างนี้ในทุกรายการที่เลือก'); return; }
      const stillEmptyIds = new Set(stillEmpty.map((m) => m.id));
      // Combine into one flat list of refs before chunking — chunking meds and lots
      // separately at 400 each could put up to 800 deletes in one batch, over Firestore's
      // hard 500-per-commit limit.
      const shelfRefs: DocumentReference[] = []; // their shelf lots too, as when one drug is deleted
      for (let i = 0; i < stillEmpty.length; i += 30) (await withTimeout(Promise.all(stillEmpty.slice(i, i + 30).map((m) => fetchFloorLotsByMedId(m.id))))).forEach((s) => s.docs.forEach((d) => shelfRefs.push(d.ref)));
      const allRefs = [...stillEmpty.map((m) => medRef(m.id)), ...lotDocs.filter((l) => stillEmptyIds.has(l.medId)).map((l) => l.ref), ...shelfRefs];
      for (let i = 0; i < allRefs.length; i += 450) {
        const batch = writeBatch(db);
        allRefs.slice(i, i + 450).forEach((ref) => batch.delete(ref));
        await withTimeout(batch.commit());
      }
      logAudit({ type: 'med_deleted', note: 'ลบยาที่ปิดใช้งานทั้งหมด ' + stillEmpty.length + ' รายการ (ยอดเป็น 0) ออกจากระบบถาวร: ' + stillEmpty.map((m) => m.name).join(', ') });
      toast('ลบยาที่ปิดใช้งานแล้ว ' + stillEmpty.length + ' รายการ'
        + (blocked.length ? ' · ข้าม ' + blocked.length + ' รายการที่ยังมียอดคงเหลือ' : '')
        + (gainedStock.length ? ' · ข้ามอีก ' + gainedStock.length + ' รายการที่มียอดเข้ามาระหว่างนี้' : ''));
    } catch (e) { toastErr(e, 'ลบไม่สำเร็จ'); }
  }), [canEditMeds, state, logAudit, toast, toastErr, confirmAsync, guardOnce]);

  const setMedsFocusId = useCallback((id: MedId | null) => patch({ medsFocusId: id }), [patch]);

  // ---------- pre-delete safety snapshot ----------
  // Extra recovery layer specifically for the two go-live reset buttons below, on top of (not
  // instead of) the daily external GitHub Actions backup (scripts/backup-firestore.mjs) — that
  // backup can be up to ~24h stale, so an admin who reaches for one of these buttons an hour
  // before the next scheduled run would otherwise lose that hour's data even though everything
  // "worked as designed". This writes the exact documents about to be destroyed into a separate
  // `_preResetSnapshots` collection FIRST, chunked to stay well under Firestore's per-doc size
  // limit, so a mis-click can be undone by an admin (via scripts/restore-preresetsnapshot.mjs)
  // without waiting on — or even needing — that day's external backup.
  //
  // `_preResetSnapshots` is admin-only in firestore.rules (read AND write) — this collection
  // holds a full copy of whatever it's guarding, so it needs the same trust level as the data
  // itself. Deliberately fails CLOSED: if this write throws (most likely because the updated
  // firestore.rules exception for this collection hasn't been published to Firebase Console
  // yet), the caller must NOT proceed with the destructive delete — better to block the go-live
  // reset with a clear error than to silently perform an unrecoverable action with no safety
  // net at all.
  const snapshotBeforeDelete = useCallback(async (label: string, rows: { id: string; data: Record<string, unknown> }[]) => {
    const stamp = Date.now();
    const CHUNK = 300; // keeps each snapshot doc comfortably under Firestore's 1 MiB/doc limit
    const totalChunks = Math.max(1, Math.ceil(rows.length / CHUNK));
    const writes: Promise<void>[] = [];
    for (let i = 0; i < rows.length; i += CHUNK) {
      // Each chunk is its own document with no ordering dependency on the others, so fire them
      // all at once instead of awaiting one round trip at a time — with thousands of txs this
      // can be dozens of chunks, and the destructive delete right after this only starts once
      // ALL of them resolve, so doing this serially would multiply both the wait and the chance
      // any single chunk's withTimeout trips on a slow connection.
      writes.push(withTimeout(setDoc(preResetSnapshotRef(`${label}-${stamp}-${i}`), {
        createdAt: serverTimestamp(),
        createdBy: userName(),
        label,
        chunkIndex: i / CHUNK,
        totalChunks,
        totalDocs: rows.length,
        docs: rows.slice(i, i + CHUNK),
      })));
    }
    await Promise.all(writes);
  }, [userName]);

  // ---------- reset all stock ledgers (go-live) ----------
  // Real-world request: a hospital going live for real (after a testing/pilot period) wants a
  // clean starting point — every drug's substock card currently shows a noisy, incomplete
  // history full of test data and negative "computed from incomplete history" balances (see
  // printSubstockCardSheet's own footnote for that exact problem). This wipes every tx
  // document — the sole source SubstockCardScreen, ReportScreen's turnover/aging/discrepancy
  // views, and recomputeUsageStats() all read — so every one of those goes back to empty and
  // starts counting fresh from today.
  //
  // Deliberately narrow in scope: only `txs` is touched. `meds`/`lots` (today's real floor and
  // substock quantities) are NEVER written here, so nothing on the shelf changes — this resets
  // the paper trail, not the stock itself. `auditLog` (logins, approvals, this very action) is
  // a different collection and is untouched too; the one entry this logs there is the only
  // durable record the reset ever happened.
  //
  // Two-step confirmation given the blast radius (every drug, no partial/per-med undo): the
  // usual confirmAsync, then a typed "RESET" via promptAsync — a single tap-through dialog
  // felt too easy to hit by accident for something this size, unlike every other confirmAsync
  // call in this file which undoes at most one med/user/pair.
  const resetAllStockLedgers = useCallback(guardOnce('resetAllStockLedgers', async () => {
    if (myProfile?.role !== 'admin') { toast('เฉพาะ Admin เท่านั้นที่รีเซ็ตบัตรสต็อกได้'); return; }
    if (!(await confirmAsync(
      'รีเซ็ตบัตรสต็อกยาทุกตัว?\n\n'
      + 'จะลบ "ประวัติธุรกรรมทั้งหมด" ของยาทุกตัวถาวร (รับเข้า เติมหน้างาน ปรับยอด คืนยา ยาเสีย ตัดหมดอายุ นำเข้า HOSxP นับสต็อก ย้ายชั้นวาง) '
      + 'ยอดคงเหลือปัจจุบัน (หน้างาน/substock) จะไม่เปลี่ยนแปลง แต่บัตรสต็อก, รายงาน turnover/aging/discrepancy, '
      + 'และสถิติการใช้ยาสำหรับแนะนำ par จะกลับไปว่างเปล่าทั้งหมด เริ่มนับใหม่จากวันนี้\n\n'
      + 'ย้อนกลับไม่ได้ กู้คืนไม่ได้ — ใช้เฉพาะตอนเริ่มต้นใช้งานระบบจริงครั้งแรกเท่านั้น ยืนยันหรือไม่?',
    ))) return;
    const typed = await promptAsync('พิมพ์ RESET (ตัวพิมพ์ใหญ่) เพื่อยืนยันการลบประวัติธุรกรรมทั้งหมดถาวร — พิมพ์อย่างอื่นหรือกดยกเลิกเพื่อไม่ทำอะไรเลย');
    if (typed !== 'RESET') { toast('ยกเลิก — ไม่ได้พิมพ์ยืนยันตรงตามที่กำหนด ไม่มีอะไรถูกลบ'); return; }
    try {
      const snap = await withTimeout(fetchAllTxs(), WHOLE_HISTORY_TIMEOUT_MS);
      const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      try {
        await snapshotBeforeDelete('txs', rows);
      } catch (e) {
        toastErr(e, 'ยกเลิก — สำรองข้อมูลก่อนลบไม่สำเร็จ (อาจยังไม่ได้ publish กฎ Firestore ล่าสุด) ยังไม่มีอะไรถูกลบ');
        return;
      }
      for (let i = 0; i < rows.length; i += 450) {
        const batch = writeBatch(db);
        rows.slice(i, i + 450).forEach((r) => batch.delete(txRef(r.id)));
        await withTimeout(batch.commit());
      }
      // the packed copy of the same history (utils/txArchive.ts), or every usage figure would go on reading what was just deleted
      { const batch = writeBatch(db); (await withTimeout(fetchTxArchiveRefs())).forEach((r) => batch.delete(r)); await withTimeout(batch.commit()); }
      await logAudit({ type: 'stock_ledger_reset', note: 'รีเซ็ตบัตรสต็อกยาทุกตัว — ลบประวัติธุรกรรมทั้งหมด ' + nf(rows.length) + ' รายการ (สำรองไว้ล่วงหน้าใน _preResetSnapshots แล้ว) เพื่อเริ่มต้นใช้งานระบบจริง โดย ' + userName() });
      hapticSuccess();
      toast('รีเซ็ตบัตรสต็อกแล้ว — ลบประวัติธุรกรรม ' + nf(rows.length) + ' รายการ (สำรองไว้ก่อนลบแล้ว) ยอดคงเหลือปัจจุบันไม่เปลี่ยนแปลง');
    } catch (e) {
      toastErr(e, 'รีเซ็ตไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [myProfile, confirmAsync, promptAsync, toast, toastErr, logAudit, userName, guardOnce, snapshotBeforeDelete]);

  // Real-world request: the current deployment's floor/substock numbers are sample data (the
  // drug NAMES/codes/pars/bins are real — only the quantities aren't) left over from setting
  // the formulary up, and the hospital wants a clean zero before staff start counting for
  // real. Same shape and same reasoning as resetAllStockLedgers() just above (go-live reset,
  // scoped narrowly, double-confirmed) but touches the opposite half of the data: this zeroes
  // every med's `floor` and deletes every `lots` document (substock = sum of lot.qty — see
  // subQty() in selectors.ts, so deleting every lot IS zeroing every substock), while never
  // touching a single med's name/code/unit/par/bin/category/price/active flag or any other
  // setting. lastCountTs/lastSubCountTs are cleared too — leaving them would make CountScreen
  // claim these zeroed, never-actually-counted numbers were "recently verified".
  const resetAllQuantities = useCallback(guardOnce('resetAllQuantities', async () => {
    if (myProfile?.role !== 'admin') { toast('เฉพาะ Admin เท่านั้นที่รีเซ็ตจำนวนยาได้'); return; }
    if (!(await confirmAsync(
      'รีเซ็ตจำนวนยาทุกตัวเป็น 0?\n\n'
      + 'จะตั้งยอดหน้างานของยาทุกตัวเป็น 0 และลบ lot ทั้งหมดใน substock (ทำให้ยอด substock ของทุกตัวเป็น 0 ไปด้วย) '
      + 'ชื่อยา รหัส หน่วย ราคา par และชั้นวางของทุกตัวจะไม่เปลี่ยนแปลง — เหมาะสำหรับตอนที่ยอดจำนวนยังเป็นแค่ข้อมูลตัวอย่าง ยังไม่ใช่ของจริง\n\n'
      + 'หลังรีเซ็ตต้องนับสต็อกจริงแล้วกรอกเข้าระบบใหม่ทั้งหมดก่อนเริ่มใช้งานจริง — ย้อนกลับไม่ได้ ยืนยันหรือไม่?',
    ))) return;
    const typed = await promptAsync('พิมพ์ RESET (ตัวพิมพ์ใหญ่) เพื่อยืนยันการล้างจำนวนยาทุกตัวเป็น 0 ถาวร — พิมพ์อย่างอื่นหรือกดยกเลิกเพื่อไม่ทำอะไรเลย');
    if (typed !== 'RESET') { toast('ยกเลิก — ไม่ได้พิมพ์ยืนยันตรงตามที่กำหนด ไม่มีอะไรถูกเปลี่ยน'); return; }
    try {
      // Fresh reads, not the client's cached state.meds — that cache can be a moment stale
      // (another device's onSnapshot update not applied here yet), and the snapshot below must
      // record the actual value about to be overwritten in Firestore, not whatever this tab
      // last saw, or an undo via restore-preresetsnapshot.mjs would restore the wrong floor.
      const [medSnap, lotSnap, floorLotSnap] = await Promise.all([
        withTimeout(fetchAllMeds()),
        withTimeout(fetchAllLots()),
        withTimeout(fetchAllFloorLots()),
      ]);
      const medCount = medSnap.docs.length;
      const lotCount = lotSnap.docs.length;
      try {
        // Snapshot the OLD floor value per med (not the whole med doc — name/code/par/bin etc.
        // never change here, only `floor`) plus every lot about to be deleted, before either
        // write happens. floorLots is snapshotted too — zeroing `floor` makes every floor-lot
        // batch record stale (stock that, as of this reset, is no longer really there), so it's
        // deleted right alongside `lots` rather than left behind pointing at quantities that no
        // longer exist.
        // Bug fix (data integrity — real production incident): this used to coerce a missing
        // lastCountTs/lastSubCountTs to a literal `null` (`?? null`) rather than omitting the
        // key — harmless in THIS snapshot write itself (admin-only, bypasses rules), but
        // restoring it later via restore-preresetsnapshot.mjs's own merge update() plants that
        // literal `null` permanently into the live med doc. firestore.rules requires either
        // field be `is number` WHENEVER PRESENT (see meds.update's isActive() branch) — once
        // `null` is in there, EVERY future write to that med (not just this field) gets
        // silently rejected, with no specific error code for toastErr to name — see
        // scanMedCountTsIssues' own doc comment for the diagnostic/repair tool this same
        // incident led to. Omitting the key entirely (never writing `undefined` — the client
        // SDK rejects that outright) is both what "never actually counted" honestly means and
        // exactly what a later merge update() leaves untouched instead of overwriting.
        await snapshotBeforeDelete('meds-floor', medSnap.docs.map((d) => {
          const data = d.data() as { floor?: number; lastCountTs?: unknown; lastSubCountTs?: unknown };
          return {
            id: d.id,
            data: {
              floor: data.floor ?? 0,
              ...(typeof data.lastCountTs === 'number' ? { lastCountTs: data.lastCountTs } : {}),
              ...(typeof data.lastSubCountTs === 'number' ? { lastSubCountTs: data.lastSubCountTs } : {}),
            },
          };
        }));
        await snapshotBeforeDelete('lots', lotSnap.docs.map((d) => ({ id: d.id, data: d.data() })));
        if (floorLotSnap.docs.length) await snapshotBeforeDelete('floorLots', floorLotSnap.docs.map((d) => ({ id: d.id, data: d.data() })));
      } catch (e) {
        toastErr(e, 'ยกเลิก — สำรองข้อมูลก่อนลบไม่สำเร็จ (อาจยังไม่ได้ publish กฎ Firestore ล่าสุด) ยังไม่มีอะไรถูกเปลี่ยน');
        return;
      }
      // The stock card is a running ledger: wiping quantities WITHOUT a matching entry left every card's history disagreeing with the live stock
      // forever ("ยอดไม่ตรง") and made the daily drift check cry wolf. So each drug that actually held stock gets one 'count' row per stage
      // (หน้างาน / substock) taking it to 0, written in the same batches — the card then reads "…, รีเซ็ตจำนวนทั้งหมด −N → 0".
      const nowReset = Date.now();
      const lotSumByMed = new Map<string, number>();
      lotSnap.docs.forEach((d) => { const x = d.data() as { medId?: string; qty?: number }; if (x.medId && (x.qty ?? 0) > 0) lotSumByMed.set(x.medId, (lotSumByMed.get(x.medId) ?? 0) + (x.qty ?? 0)); });
      const resetTxs: Record<string, unknown>[] = [];
      medSnap.docs.forEach((d) => {
        const x = d.data() as { name?: string; unit?: string; floor?: number };
        if (!x.name) return;
        const fl = x.floor ?? 0; const sb = lotSumByMed.get(d.id) ?? 0;
        const mk = (loc: 'floor' | 'substock', q: number) => resetTxs.push({ type: 'count', name: x.name, medId: d.id, qty: -q, unit: x.unit || 'หน่วย', reason: 'รีเซ็ตจำนวนทั้งหมด (Admin)', note: 'รีเซ็ตจำนวนยาทุกตัวเป็น 0 — ' + (loc === 'floor' ? 'หน้างาน ' : 'substock ') + q, loc, by: userName(), ts: nowReset });
        if (fl > 0) mk('floor', fl);
        if (sb > 0) mk('substock', sb);
      });
      const ops: { ref: DocumentReference; kind: 'update' | 'delete' | 'set'; data?: Record<string, unknown> }[] = [
        ...medSnap.docs.map((d) => ({ ref: d.ref, kind: 'update' as const })),
        ...lotSnap.docs.map((d) => ({ ref: d.ref, kind: 'delete' as const })),
        ...floorLotSnap.docs.map((d) => ({ ref: d.ref, kind: 'delete' as const })),
        ...resetTxs.map((data) => ({ ref: newTxRef(), kind: 'set' as const, data })),
      ];
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach((op) => {
          if (op.kind === 'update') batch.update(op.ref, { floor: 0, lastCountTs: deleteField(), lastSubCountTs: deleteField() });
          else if (op.kind === 'set') batch.set(op.ref, op.data!);
          else batch.delete(op.ref);
        });
        await withTimeout(batch.commit());
      }
      await logAudit({ type: 'quantity_reset', note: 'รีเซ็ตจำนวนยาทุกตัวเป็น 0 — ยอดหน้างาน ' + nf(medCount) + ' รายการ, ลบ lot substock ' + nf(lotCount) + ' รายการ (สำรองไว้ล่วงหน้าใน _preResetSnapshots แล้ว) เพื่อเริ่มต้นใช้งานระบบจริง โดย ' + userName() });
      hapticSuccess();
      toast('รีเซ็ตจำนวนยาแล้ว — ยอดหน้างานและ substock ของยาทุกตัวเป็น 0 แล้ว (สำรองไว้ก่อนลบแล้ว) ชื่อยา/par/ชั้นวางยังอยู่ครบ');
    } catch (e) {
      toastErr(e, 'รีเซ็ตไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }), [myProfile, confirmAsync, promptAsync, toast, toastErr, logAudit, userName, guardOnce, snapshotBeforeDelete]);

  // Real-world request: a floor-count commit (commitCount/commitSubCount) kept failing with
  // only a generic "บันทึกไม่สำเร็จ" for one specific med — traced to firestore.rules requiring
  // lastCountTs/lastSubCountTs be `is number` WHENEVER PRESENT (meds.update's isActive()
  // branch): once either field holds anything else (a literal `null` was the one concrete way
  // this could happen — see resetAllQuantities' own snapshotBeforeDelete fix just above), EVERY
  // future write to that med gets silently rejected, not just a write touching that field, and
  // permission-denied isn't one of the codes toastErr names specifically, so it falls through to
  // the generic fallback with no clue what actually went wrong. Read-only: fetches every med
  // FRESH (not the live onSnapshot cache — see fetchStockAsOf's own comment on why a stale cache
  // can't be trusted for this kind of check) and flags any med whose raw field is present but
  // not a real number, so "is this isolated to one drug or wider" has a real answer instead of
  // staff having to hit the same error on every drug by hand to find out.
  const scanMedCountTsIssues = useCallback(async (): Promise<MedCountTsIssue[]> => {
    const snap = await withTimeout(fetchAllMeds());
    const issues: MedCountTsIssue[] = [];
    for (const d of snap.docs) {
      const x = d.data() as { name?: string; lastCountTs?: unknown; lastSubCountTs?: unknown };
      const badLastCountTs = 'lastCountTs' in x && typeof x.lastCountTs !== 'number';
      const badLastSubCountTs = 'lastSubCountTs' in x && typeof x.lastSubCountTs !== 'number';
      if (badLastCountTs || badLastSubCountTs) {
        issues.push({ medId: asMedId(d.id), medName: x.name || d.id, badLastCountTs, badLastSubCountTs });
      }
    }
    return issues.sort((a, b) => a.medName.localeCompare(b.medName, 'th'));
  }, []);

  // Repairs exactly the issues scanMedCountTsIssues() found — deleteField()s whichever field is
  // malformed on each flagged med, restoring the honest "never counted" state (the value wasn't
  // usable for its real purpose anyway) rather than guessing a replacement number. Admin-only,
  // matching every other data-maintenance action in this file (resetAllQuantities/
  // resetAllStockLedgers just above).
  // Returns whether the repair actually landed — AdminScreen used to clear its "found N bad meds"
  // list unconditionally after this resolved, so a failed repair (offline/timeout, or a
  // non-admin no-op) flipped the card to the green "ไม่พบยาที่มีข้อมูลเสีย" even though nothing
  // had been fixed.
  const repairMedCountTsIssues = useCallback(async (issues: MedCountTsIssue[]): Promise<boolean> => {
    if (!canEditMeds) { toast('เฉพาะ Admin เท่านั้นที่ซ่อมแซมข้อมูลนี้ได้'); return false; }
    if (!issues.length) return true;
    try {
      for (let i = 0; i < issues.length; i += 450) {
        const batch = writeBatch(db);
        issues.slice(i, i + 450).forEach((it) => {
          const fields: Record<string, ReturnType<typeof deleteField>> = {};
          if (it.badLastCountTs) fields.lastCountTs = deleteField();
          if (it.badLastSubCountTs) fields.lastSubCountTs = deleteField();
          batch.update(medRef(it.medId), fields);
        });
        await withTimeout(batch.commit());
      }
      await logAudit({ type: 'med_data_repair', note: 'ซ่อมแซมฟิลด์ lastCountTs/lastSubCountTs ที่เสียของยา ' + nf(issues.length) + ' รายการ: ' + issues.map((it) => it.medName).join(', ') });
      hapticSuccess();
      toast('ซ่อมแซมข้อมูลแล้ว ' + nf(issues.length) + ' รายการ — ลองบันทึกการนับสต็อกใหม่ได้เลย');
      return true;
    } catch (e) {
      toastErr(e, 'ซ่อมแซมไม่สำเร็จ ลองใหม่อีกครั้ง');
      return false;
    }
  }, [canEditMeds, toast, toastErr, logAudit]);

  // Jump straight into บัตรสต็อก substock for one med, already open — used from เสร็จสิ้น
  // (DoneScreen) so "รับเข้า/เติมหน้างานสำเร็จ แล้วอยากดูบัตรตอนนี้เลย" is one tap instead of
  // navigating to the screen and searching for the drug by name again.
  const goSubstockCardFor = useCallback((medId: MedId) => {
    setState((st) => ({ ...st, screen: 'substockcard', navStack: pushNav(st.navStack, st.screen), substockFocusId: medId }));
  }, []);
  const openLookup = useCallback((medId: MedId) => patch({ lookupMedId: medId, qrOpen: false, qrManualOpen: false, qrCode: '', qrManualReason: '' }), [patch]);
  const closeLookup = useCallback(() => patch({ lookupMedId: null }), [patch]);
  const goMedsFor = useCallback((medId: MedId) => {
    setState((st) => ({ ...st, screen: 'meds', navStack: pushNav(st.navStack, st.screen), medsFocusId: medId, lookupMedId: null }));
  }, []);
  const goCountFor = useCallback((medId: MedId, loc: 'floor' | 'sub' = 'floor') => {
    setState((st) => ({ ...st, screen: 'count', navStack: pushNav(st.navStack, st.screen), countFocusId: medId, countFocusLoc: loc }));
  }, []);
  const clearCountFocus = useCallback(() => patch({ countFocusId: null }), [patch]);
  /** Opens หน้านับสต็อก on one of its worklists ('first' = ควรนับก่อน, 'zero' = ยอด 0); null just clears the request once it has been honoured. */
  const goCountList = useCallback((scope: 'first' | 'zero' | null) => {
    if (!scope) { patch({ countStartScope: null }); return; }
    setState((st) => ({ ...st, screen: 'count', navStack: pushNav(st.navStack, st.screen), countStartScope: scope }));
  }, [patch]);
  /** Opens รับเข้า with the requisition tracker unfolded on what is overdue, or ready to be typed from a paper slip; null clears the request once honoured. */
  const goReceiveTracker = useCallback((which: import('../types').TrackerStart | null) => {
    if (!which) { patch({ recvTrackerStart: null }); return; }
    setState((st) => ({ ...st, screen: 'receive', navStack: st.screen === 'receive' ? st.navStack : pushNav(st.navStack, st.screen), recvTrackerStart: which, recvTab: 'order' }));
  }, [patch]);
  const goReqCount = useCallback((cat: ReqCategory, med?: MedId) => setState((st) => ({ ...st, screen: 'reqcount', navStack: st.screen === 'reqcount' ? st.navStack : pushNav(st.navStack, st.screen), reqCountCat: cat, reqCountMed: med ?? null })), []);
  const setRecvTab = useCallback((tab: AppState['recvTab']) => patch({ recvTab: tab }), [patch]);
  const setSubstockFocusId = useCallback((id: MedId | null) => patch({ substockFocusId: id }), [patch]);

  // ---------- virtual substock card ----------
  // Replaces the paper "ใบเบิกยาจากคลัง-จ่ายเข้าชั้นวางยา" ledger — รับ/จ่าย/คงเหลือ for one
  // med's substock, computed from real tx history instead of a card someone updates by hand.
  // adjust/return/damaged/reconcile_hosxp/ward_move all only ever touch หน้างาน (see their
  // commit functions) — the only types that ever touch substock are: a receive from the
  // central warehouse (+), a FEFO transfer out to the shelf (-, though the tx itself stores a
  // positive "amount moved" — flipped here to read as an outflow), scrapping an expired lot
  // (already stored negative), and a substock cycle count (commitSubCount — either sign,
  // loc:'substock'; a *floor* count also logs type:'count' but tagged loc:'floor', so the
  // loc check below is what keeps the two from bleeding into each other's ledger). Fetched
  // fresh each time (not the capped live 300) so the running balance is correct back to this
  // med's very first substock transaction, however long ago that was — true in 'full' mode
  // (LEDGER_RECENT_DAYS's own comment below), the only mode that still forward-sums from zero.
  // Bug fix (Firestore quota incident, real-world report: "ถึง limit อีกแล้ว" — Firestore Usage
  // showed 114K reads/day, 228% over the free-tier cap, while this hospital hadn't changed how
  // it uses the app at all): opening ANY med's stock card used to always fetch that med's ENTIRE
  // transaction history (fetchTxsByName — no date bound at all), every single time, however many
  // years of receive/transfer/count rows had piled up. Checking a few long-running, high-
  // turnover drugs' cards in a day — an entirely ordinary workflow, not a rare admin action —
  // could alone cost tens of thousands of reads. Bounding the DEFAULT ('recent') fetch to the
  // last LEDGER_RECENT_DAYS, with each row's balance anchored BACKWARD from the live value (the
  // same technique fetchStockAsOf already uses and its own doc comment argues is actually MORE
  // accurate for recent dates than forward-summing from an assumed zero baseline at the dawn of
  // time — error only ever accumulates from the gap between the window and now, never from
  // however far back history goes) keeps every number shown exactly as correct for the common
  // case, at a fraction of the read cost. The one thing this can't do: a window that doesn't
  // reach all the way back can't PROVE the books tie out against a trusted zero baseline — the
  // bounded mode's own last-row balance equals the live value BY CONSTRUCTION, so comparing them
  // would always "pass" even when something real is wrong. 'full' mode (SubstockCardScreen's own
  // explicit "โหลดประวัติทั้งหมด" action) keeps the exact original unbounded, forward-summed-
  // from-zero behavior for exactly this reason — it's the only mode the mismatch check
  // (SubstockCardScreen's own `mismatch`) is meaningful for, and the only one still wired to it.
  const LEDGER_RECENT_DAYS = 400; // ~13 months — current fiscal year plus a full prior one, comfortably
  const fetchSubstockLedger = useCallback(async (medId: MedId, mode: 'recent' | 'full' = 'recent') => {
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return [];
    // Bug fix: a noSubstock med (liquids/inhalers/sprays — see usesSubstock()) never has a
    // substock stage at all; commitReceive credits its floor directly (to:'floor', no lot ever
    // created) instead of creating a substock lot. Nothing gated this screen from being opened
    // for one anyway (SubstockCardScreen's search has no usesSubstock filter), so its real
    // receive_from_central history — which the comment below assumed was always a substock
    // credit — would get counted as substock "received" here, while subQty() (real lots, none
    // exist) correctly reads 0. That produced a permanent false "mismatch" warning on any
    // noSubstock med with receive history, and a running balance for a stock stage that was
    // never real. Nothing to show for a med with no substock stage — return empty up front.
    if (!usesSubstock(m)) return [];
    // A name query alone would merge two drugs' history the moment OPD and IPD versions of
    // the same drug share a name (see wardOf/Ward) — every tx write now also tags `medId`
    // (see the Tx type), so when this med has a same-name "twin" in the other ward, trust
    // only rows explicitly tagged for THIS med instead of everything with a matching name.
    // Older tx rows written before medId existed have none, so this narrows to nothing older
    // than that migration for a name-duplicated drug — showing an incomplete-but-correct
    // ledger beats a complete-but-wrong one that silently mixes in the other ward's stock.
    // Active twins always narrow. An INACTIVE same-name med only skips narrowing when it's
    // specifically the known, intentional loser of a merge INTO this exact med (Med.mergedInto
    // — see its own doc comment in types.ts) — the real "รวมสต็อก OPD+IPD" case, where pulling
    // its untagged old history in on purpose is correct, not a live ambiguity anymore. Any OTHER
    // inactive same-name med (an accidental duplicate deactivated for an unrelated reason, or
    // one merged into some OTHER med entirely) still narrows, same as an active twin would —
    // bug fix (audit finding): this used to treat EVERY inactive same-name med as "not a twin,
    // safe to blend in," which would have silently merged two genuinely distinct drugs' history
    // the moment either one was deactivated for any reason at all, not just a real merge.
    // mergedFromIds tracks WHICH same-name ids are trusted merge-losers (there could in
    // principle be more than one, or one alongside an unrelated duplicate) — narrowing, when it
    // happens, must still accept rows tagged with any of those, not just m.id itself, or a real
    // merged-in history would wrongly disappear the moment some OTHER unrelated duplicate also
    // shares the name. (SubstockCardScreen's own hasNameTwin applies the same mergedInto check
    // for its warning banner, though it only needs the boolean, not this id set.)
    // Bug fix (audit finding): used to trust `mergedInto === m.id` alone, with no `!x.active`
    // check — toggleMedActive() only flips `active`, it never clears `mergedInto`, so
    // reactivating a merge-loser (an ordinary, exposed "เปิดใช้งาน" action — e.g. to undo a
    // merge) leaves it `active: true` with a stale `mergedInto` still pointing here. From then
    // on it's independent again and logs its own real transactions under its own medId — exactly
    // the "live ambiguity" this whole narrowing exists to catch — but the old check kept it in
    // mergedFromIds forever, so hasNameTwin read false and this ledger applied NO medId
    // narrowing at all, blending the reactivated med's own ongoing activity into this one's
    // balance. SubstockCardScreen's own hasNameTwin already excludes an active med via
    // `(x.active || x.mergedInto !== med.id)` — must match that exactly.
    const mine = ownLedgerRows(m, state.meds);
    const snap = await withTimeout(mode === 'full' ? fetchTxsByName(m.name, m.prevNames) : fetchTxsByNameSince(m.name, Date.now() - LEDGER_RECENT_DAYS * DAY, m.prevNames));
    const rows = snap.docs
      .map((d) => d.data() as { name?: string; type: string; ts: number; qty: number; note?: string; by: string; loc?: string; medId?: string })
      .filter(mine)
      // Bug-guard: 'count' is logged for BOTH floor counts (loc:'floor', commitCount) and
      // substock counts (loc:'substock', commitSubCount) — without this loc check, a floor
      // count would wrongly appear on this substock ledger the moment 'count' was added to
      // onSide() (same class of bug the pre-existing 'expired' guard here
      // was already written to prevent, generalized to the new type).
      .filter((x) => onSide(x, 'sub'))
      .map((x) => ({ ts: x.ts, type: x.type, qty: x.type === 'transfer_to_floor' ? -Math.abs(x.qty) : x.qty, note: x.note || '', by: x.by }))
      .sort((a, b) => a.ts - b.ts);
    if (mode === 'full') {
      let bal = 0;
      return rows.map((r) => { bal += r.qty; return { ...r, balance: bal }; });
    }
    // 'recent' mode: anchor backward from the live value — see LEDGER_RECENT_DAYS' own comment
    // above for why this is both cheaper and (for a window this recent) at least as accurate.
    const out: ({ ts: number; type: string; qty: number; note: string; by: string; balance: number })[] = new Array(rows.length);
    let bal = subQty(state, m.id);
    for (let i = rows.length - 1; i >= 0; i--) { out[i] = { ...rows[i], balance: bal }; bal -= rows[i].qty; }
    return out;
  }, [state.meds, state.lots]);

  // Real-world request: a noSubstock med (liquid/inhaler/spray/injectable — see usesSubstock())
  // has no substock ledger to show (fetchSubstockLedger above returns empty for one), but staff
  // still need the SAME picture for it: how much came in from the central warehouse, how much
  // the daily HOSxP usage-cut took out, what's left — floor plays the role substock plays for
  // every other drug. Every type here already only ever touches floor (see the comment on
  // fetchSubstockLedger above) and every one is already stored with the correct sign for a
  // floor-inflow/outflow reading — unlike transfer_to_floor's flip in the substock ledger (an
  // outflow there), it's the same number read as an INFLOW here, so no sign massaging needed.
  const fetchFloorLedger = useCallback(async (medId: MedId, mode: 'recent' | 'full' = 'recent') => {
    const m = state.meds.find((x) => x.id === medId);
    if (!m) return [];
    // Same OPD/IPD name-twin hazard, and same mergedInto refinement, as fetchSubstockLedger
    // above — see its own comment for the full reasoning. Same 'recent'-vs-'full' cost/
    // correctness tradeoff too — see LEDGER_RECENT_DAYS' own comment above fetchSubstockLedger.
    // Bug fix (audit finding): used to trust `mergedInto === m.id` alone, with no `!x.active`
    // check — toggleMedActive() only flips `active`, it never clears `mergedInto`, so
    // reactivating a merge-loser (an ordinary, exposed "เปิดใช้งาน" action — e.g. to undo a
    // merge) leaves it `active: true` with a stale `mergedInto` still pointing here. From then
    // on it's independent again and logs its own real transactions under its own medId — exactly
    // the "live ambiguity" this whole narrowing exists to catch — but the old check kept it in
    // mergedFromIds forever, so hasNameTwin read false and this ledger applied NO medId
    // narrowing at all, blending the reactivated med's own ongoing activity into this one's
    // balance. SubstockCardScreen's own hasNameTwin already excludes an active med via
    // `(x.active || x.mergedInto !== med.id)` — must match that exactly.
    const mine = ownLedgerRows(m, state.meds);
    const snap = await withTimeout(mode === 'full' ? fetchTxsByName(m.name, m.prevNames) : fetchTxsByNameSince(m.name, Date.now() - LEDGER_RECENT_DAYS * DAY, m.prevNames));
    const rows = snap.docs
      .map((d) => d.data() as { name?: string; type: string; ts: number; qty: number; note?: string; by: string; loc?: string; to?: string; medId?: string })
      .filter(mine)
      // receive_from_central needs its own guard unlike the rest: a med WITH substock has this
      // type land at substock (to:'substock'), not floor — only the noSubstock case (to:'floor')
      // belongs here. Every other floor type in onSide() is only ever logged against floor
      // in the first place (see fetchSubstockLedger's comment), so no further guard needed.
      .filter((x) => onSide(x, 'floor'))
      .map((x) => ({ ts: x.ts, type: x.type, qty: x.qty, note: x.note || '', by: x.by }))
      .sort((a, b) => a.ts - b.ts);
    if (mode === 'full') {
      let bal = 0;
      return rows.map((r) => { bal += r.qty; return { ...r, balance: bal }; });
    }
    // 'recent' mode: anchor backward from the live value (med.floor) — see LEDGER_RECENT_DAYS'
    // own comment above fetchSubstockLedger for why.
    const out: ({ ts: number; type: string; qty: number; note: string; by: string; balance: number })[] = new Array(rows.length);
    let bal = m.floor;
    for (let i = rows.length - 1; i >= 0; i--) { out[i] = { ...rows[i], balance: bal }; bal -= rows[i].qty; }
    return out;
  }, [state.meds]);

  // Real-world request: "ดูยอดคงคลังย้อนหลังได้เสมอ เหมือน HOSxP" — Firestore only ever holds
  // the CURRENT floor/lot quantities, no built-in history, so a point-in-time stock level has
  // to be RECONSTRUCTED. Walks the txs log backward from the known-correct LIVE value,
  // subtracting every logged delta that happened AFTER the target date, for every med in one
  // pass — anchoring to the live value (not to an assumed zero baseline at some arbitrary point
  // in the past, which is what fetchFloorLedger/fetchSubstockLedger above effectively do for
  // their own running-balance display) means the result for any reasonably recent date is as
  // accurate as the live number itself, with error only ever accumulating from the gap between
  // the target date and now — never from however far back this med's real stock history goes,
  // which this app simply has no record of pre-dating its own txs log. Deliberately NOT
  // clamped to ≥0: a negative result is itself a real, worth-surfacing signal that some
  // stock-affecting event in that window was never logged as a tx — matching this app's "never
  // silently correct, always show" convention elsewhere (parAnomalies, usageAnomalies, ...).
  const fetchStockAsOf = useCallback(async (dateMs: number): Promise<{ medId: MedId; medName: string; unit: string; category: string; floor: number; sub: number; value: number; inactive?: boolean }[]> => {
    const snap = { docs: (await withTimeout(loadTxRows(dateMs + 1), 45000)).map((r) => ({ data: () => r })) };
    const medById = new Map(state.meds.map((m) => [m.id, m]));
    const medsByName = new Map<string, Med[]>();
    for (const m of state.meds) {
      const arr = medsByName.get(m.name) || [];
      arr.push(m);
      medsByName.set(m.name, arr);
    }
    const floorDelta = new Map<string, number>();
    const subDelta = new Map<string, number>();
    for (const d of snap.docs) {
      const x = d.data() as { type: string; qty: number; name: string; loc?: string; to?: string; medId?: string };
      // Same name-twin disambiguation as fetchFloorLedger/fetchSubstockLedger above: trust an
      // explicit medId tag when present, otherwise only attribute an untagged old row by name
      // when that name is unambiguous (no live twin) — an ambiguous row is excluded rather than
      // risked, same "incomplete-but-correct beats complete-but-wrong" reasoning.
      let medId = x.medId && medById.has(asMedId(x.medId)) ? asMedId(x.medId) : undefined;
      if (!medId) {
        const candidates = medsByName.get(x.name);
        if (candidates && candidates.length === 1) medId = candidates[0].id;
      }
      if (!medId) continue;
      if (onSide(x, 'floor')) {
        floorDelta.set(medId, (floorDelta.get(medId) || 0) + x.qty);
      }
      if (onSide(x, 'sub')) {
        const delta = x.type === 'transfer_to_floor' ? -Math.abs(x.qty) : x.qty;
        subDelta.set(medId, (subDelta.get(medId) || 0) + delta);
      }
    }
    return state.meds.map((m) => {
      const floor = m.floor - (floorDelta.get(m.id) || 0);
      // Counted for a "no substock" drug too: nine of them still held lots (24 Dec 2026), and leaving those out made this total smaller than every other report.
      const sub = subQty(state, m.id) - (subDelta.get(m.id) || 0);
      return { medId: m.id, medName: m.name, unit: m.unit, category: categoryOf(m), floor, sub, value: (floor + sub) * m.price, ...(m.active ? {} : { inactive: true }) };
    }).filter((r) => !r.inactive || r.floor !== 0 || r.sub !== 0); // switched-off drugs matter here only while they hold (or held) stock
  }, [state]);

  const exportStockAsOfCsv = useCallback(async (rows: { medName: string; unit: string; category: string; floor: number; sub: number; value: number }[], dateIso: string) => {
    const header = ['ชื่อยา', 'หมวดยา', 'หน่วย', 'หน้างาน (คำนวณ)', 'substock (คำนวณ)', 'มูลค่า (บาท)'];
    const sorted = rows.slice().sort((a, b) => b.value - a.value);
    const body = sorted.map((r) => [r.medName, categoryLabel(r.category), r.unit, r.floor, r.sub, Math.round(r.value)]);
    await downloadCsv([header, ...body], 'stock_as_of_' + dateIso + '.csv');
  }, []);

  // The exec-summary "ธุรกรรมใน 30 วันล่าสุด" stat needs a true 30-day count, but state.txs is
  // the realtime cache capped to the 300 most-recent rows across ALL types — a busy month can
  // blow past that cap long before 30 days are covered, silently under-reporting. A server-side
  // count avoids downloading every row just to show one number.
  const fetchExecTxsThisMonth = useCallback(async (): Promise<number | null> => {
    try {
      const from = Date.now() - 30 * 86400000;
      const snap = await withTimeout(getCountFromServer(queryTxsSince(from)));
      return snap.data().count;
    } catch {
      return null;
    }
  }, []);

  // ---------- KPI / daily metrics report ----------
  // Reads scripts/collect-daily-metrics.mjs's daily output (see DailyMetrics in types.ts) for
  // any caller-chosen range — a plain one-shot fetch (like fetchSubstockLedger above), not a
  // live listener: a historical report doesn't need to re-render mid-view if today's row
  // happens to land while it's open, and the collection only ever gets one new doc/day.
  const fetchDailyMetrics = useCallback(async (fromDate: string, toDate: string): Promise<DailyMetrics[]> => {
    return withTimeout(fetchDailyMetricsByDateRange(fromDate, toDate));
  }, []);

  const exportDailyMetricsCsv = useCallback(async (rows: DailyMetrics[]) => {
    const header = [
      'วันที่', 'ยาที่ใช้งาน', 'คงเหลือหน้างาน', 'คงเหลือ substock', 'มูลค่าคงคลัง (บาท)',
      'ต่ำกว่า Min', 'เร่งด่วน', 'มูลค่าใกล้หมดอายุ', 'มูลค่าหมดอายุ',
      'รับเข้า (จำนวน)', 'รับเข้า (ครั้ง)', 'เติมหน้างาน', 'จ่ายจริง (HOSxP)', 'ปรับยอด/คืน/หมดอายุ',
      'มูลค่าของเสียที่ตัดจริง', 'มูลค่าหมดอายุที่ตัดจริง', 'ธุรกรรมรวม',
      'เวลารอเบิกยาเฉลี่ย (ชม.)', 'เบิกที่อนุมัติวันนี้', 'เบิกค้างอนุมัติ (ปัจจุบัน)',
      'par ผิดพลาด', 'par ควรทบทวน', 'นับสต็อกพบส่วนต่าง', 'จับคู่ HOSxP ไม่ได้', 'ตัดยอด HOSxP วันนี้หรือไม่',
      'ผู้ใช้งานที่ทำรายการ', 'ยอดหน้างานในแอปเป็น 0', 'ในนั้นยอดไม่ตรง (ยังจ่ายได้)', 'ยาที่มีการใช้จริง', 'ยอดชั้นไม่ตรงกับการจ่าย',
    ];
    const body = rows.map((r) => [
      r.date, r.activeMedCount, r.totalFloorQty, r.totalSubQty, r.totalStockValue,
      r.lowStockCount, r.urgentLowCount, r.nearExpiryValue, r.expiredValue,
      r.receivedQty, r.receivedCount, r.transferredQty, r.dispensedQty, r.adjustQty,
      Math.round(r.damagedLossValue || 0), Math.round(r.expiredLossValue || 0), r.txCount,
      r.receiveLeadTimeAvgHours != null ? Math.round(r.receiveLeadTimeAvgHours * 10) / 10 : '', r.receiveApprovedCount, r.receivePendingBacklog,
      r.parErrorCount, r.parReviewCount, r.countDiscrepancyCount, r.hosxpUnmatchedCount, r.reconciledToday ? 'ใช่' : 'ไม่ใช่',
      r.activeUserCount, r.stockoutCount, r.stockoutUnsure ?? '', r.usedMedCount, r.shelfWrongCount ?? '',
    ]);
    await downloadCsv([header, ...body], 'kpi_' + (rows[0]?.date || '') + '_ถึง_' + (rows[rows.length - 1]?.date || '') + '.csv');
  }, []);

  // ---------- what was dispensed ("สถิติการใช้ยา") ----------
  // From the packed history: a whole fiscal year is about 25 documents plus the rows written since last night, not 40,000 rows. A file is deducted after the
  // days it covers, sometimes weeks after when it had been forgotten, hence the month added at the end.
  const fetchHistory = useCallback((fromDate: string, toDate: string) => {
    const until = new Date(toDate + 'T00:00:00+07:00').getTime() + 36 * DAY;
    return withTimeout(loadTxRows(new Date(fromDate + 'T00:00:00+07:00').getTime(), until > Date.now() ? Infinity : until), 45000);
  }, []);
  const fetchDispensing = useCallback(async (fromDate: string, toDate: string) => (await fetchHistory(fromDate, toDate)).filter((r) => r.type === 'reconcile_hosxp'), [fetchHistory]);

  // ---------- par-adjustment outcomes ("ติดตามผลหลังปรับ par ว่านิ่งจริงไหม" — see
  // ParAdjustmentRecord's own doc comment in types.ts) ----------
  // Same "plain one-shot fetch, not a live listener" shape as fetchDailyMetrics above —
  // this screen (ReportScreen.tsx's insights tab) only needs a snapshot the moment it opens.
  const fetchParAdjustments = useCallback(async (sinceMs: number): Promise<ParAdjustmentRecord[]> => {
    return withTimeout(fetchParAdjustmentsSince(sinceMs));
  }, []);

  // ---------- คืนยา (drug returns) — see DrugReturnRecord's own doc comment in types.ts ----------
  // Same "plain one-shot fetch over a caller-chosen range, not a live listener" shape as
  // fetchDailyMetrics above.
  const fetchDrugReturns = useCallback(async (fromDate: string, toDate: string): Promise<import('../types').DrugReturnRecord[]> => {
    // Cancelled returns count negative so the report nets them out (see utils/returnReasons.ts).
    return netReturnRecords(await withTimeout(fetchDrugReturnsByDateRange(fromDate, toDate)));
  }, []);

  const fetchDispensedMonths = useCallback(async (months: string[]) => withTimeout(fetchDispensedMonthsRepo(months)), []);

  const exportDrugReturnsCsv = useCallback(async (records: import('../types').DrugReturnRecord[]) => {
    const header = ['วันที่', 'HN', 'ชื่อยา', 'หมวดยา', 'จำนวนที่คืน', 'ราคาต่อหน่วย (บาท)', 'มูลค่า (บาท)', 'เหตุผล', 'หมายเหตุ', 'ผู้บันทึก'];
    const sorted = records.slice().sort((a, b) => a.date.localeCompare(b.date) || a.hn.localeCompare(b.hn));
    // `reason` is required on the type, but a real returns doc written before this field
    // existed has none at runtime regardless of what the type claims — fall back to an
    // explicit "—" rather than an empty CSV cell that reads as a blank export bug instead of
    // genuinely-missing-on-old-data.
    const body = sorted.map((r) => [r.date, r.hn, r.medName, categoryLabel(r.category), r.qty, r.unitPrice, Math.round(r.value), r.reason || '—', r.note, r.by]);
    await downloadCsv([header, ...body], 'คืนยา_' + (sorted[0]?.date || '') + '_ถึง_' + (sorted[sorted.length - 1]?.date || '') + '.csv');
  }, []);

  // ---------- เติมหน้างาน (floor refill) — see ReportTab's own "replenish" tab, ReplenishTab.tsx ----------
  // Real-world request: "สร้าง dashboard สรุปผลการเติมยา" — same "plain one-shot fetch over a
  // caller-chosen date range, not a live listener" shape as fetchDrugReturns right above.
  // Both readers below take the packed history (utils/txArchive.ts: a few documents instead of one read per row) up to NOW, not only to the last day asked for:
  // a refill cancelled after that day is not a refill either, and its cancellation row lies outside the range.
  const fetchTxsBetween = useCallback(async (fromDate: string, toDate: string): Promise<Tx[]> => {
    const to = new Date(toDate + 'T23:59:59.999+07:00').getTime(), all = await withTimeout(loadTxRows(new Date(fromDate + 'T00:00:00+07:00').getTime()), 45000);
    const cancelled = undoneIn(all);
    return all.filter((r) => r.ts <= to && !cancelled.has(r.id)) as unknown as Tx[];
  }, []);
  const fetchFloorRefills = useCallback(async (fromDate: string, toDate: string): Promise<Tx[]> => (await fetchTxsBetween(fromDate, toDate)).filter((r) => r.type === 'transfer_to_floor'), [fetchTxsBetween]);

  const exportFloorRefillsCsv = useCallback(async (found: import('../types').Tx[]) => {
    let records: Tx[]; // who, unit and lot are not in the packed history
    try { records = await fetchFullRows(found.map((r) => r.id)); } catch (e) { toastErr(e, 'โหลดรายละเอียดเพื่อทำไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
    const header = ['วันที่', 'เวลา', 'ชื่อยา', 'จำนวนที่เติม', 'หน่วย', 'จากที่', 'ไปที่', 'ผู้บันทึก'];
    const sorted = records.slice().sort((a, b) => a.ts - b.ts);
    const body = sorted.map((r) => [isoDate(r.ts), stampText(r.ts).slice(11), r.name, Math.abs(r.qty), r.unit, r.from || '—', r.to || '—', r.by]);
    await downloadCsv([header, ...body], 'เติมหน้างาน_' + (sorted[0] ? isoDate(sorted[0].ts) : '') + '_ถึง_' + (sorted[sorted.length - 1] ? isoDate(sorted[sorted.length - 1].ts) : '') + '.csv');
  }, [fetchFullRows, toastErr]);

  // ---------- count ----------
  const setCountInput = useCallback((medId: MedId, v: string) => patch((st) => ({ countInputs: { ...st.countInputs, [medId]: digitsOnly(v) } })), [patch]);

  /** The lots on the shelf after a deduction, earliest expiry first. HOSxP says nothing about batches, so this is a best guess and never blocks: it has its own
   * commit after the real one (twice a refused lot had taken the deduction down with it, 13 and 30 Oct 2026). What was dispensed is taken, and whatever else
   * stands above the shelf's own balance — a run this step missed would otherwise leave the lots too high for good, and the expiry warnings with them. A shelf
   * counted after the file's days had its lots trimmed by that count: only the excess. A count or a write-off (`took: 0`) likewise leaves no more in the lots than
   * is on the shelf: counted down to 0, the refill list used to go on saying "บนชั้น: lot X เหลือ 60". */
  const trimShelfLots = useCallback(async function trim(list: readonly { id: string; took: number; after: number }[], drew?: Map<string, { id: string; qty: number }[]>): Promise<void> {
    const LOTS = list.length === 1 && !list[0]!.took ? 12 : 7;
    const lots = new Map(list.map((x) => [x.id, stateForUpdateRef.current.floorLots.filter((l) => l.medId === x.id && l.qty > 0).sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity)).slice(0, LOTS)] as const));
    const some = list.filter((x) => lots.get(x.id)!.length);
    if (!some.length) return;
    let left: { id: FloorLotId; qty: number; med: string; take: number }[] = [];
    const qtyOf = async (trx: Transaction, id: FloorLotId) => ((await trx.get(floorLotRef(id))).data() as { qty?: number } | undefined)?.qty ?? 0;
    try {
      await runTx(async (trx) => {
        const cur = await Promise.all(some.map(async (x) => ({ x, l: await Promise.all(lots.get(x.id)!.map(async (l) => ({ id: l.id, qty: await qtyOf(trx, l.id) }))) })));
        left = [];
        for (const { x, l } of cur) {
          let need = Math.max(x.took, l.reduce((n, y) => n + Math.max(0, y.qty), 0) - x.after);
          for (const y of l) { if (need <= 0) break; if (y.qty <= 0) continue; const take = Math.min(need, y.qty); left.push({ id: y.id, qty: y.qty - take, med: x.id, take }); need -= take; }
        }
        for (const y of left) trx.update(floorLotRef(y.id), { qty: y.qty });
      }, async (trx) => left.length > 0 && (await Promise.all(left.map(async (y) => (await qtyOf(trx, y.id)) === y.qty))).every(Boolean));
      if (drew) for (const y of left) drew.set(y.med, [...(drew.get(y.med) ?? []), { id: y.id, qty: y.take }]);
    } catch (e) { if (some.length > 1 && !isLost(e)) for (const x of some) await trim([x], drew); /* best-effort — the real deduction is saved already */ }
  }, [runTx]);
  trimShelf.current = trimShelfLots;

  /** The opposite, for an undone deduction: the lots it drew on get their units back, earliest expiry first, and never more than stands on the shelf. Best effort
   * like the above, in its own commit after the balances. */
  const returnShelfLots = useCallback(async function put(list: readonly { id: string; lots: readonly { id: string; qty: number }[] }[]): Promise<void> {
    const some = list.filter((x) => x.lots.length);
    if (!some.length) return;
    let given: { id: string; qty: number }[] = [];
    try {
      await runTx(async (trx) => {
        given = [];
        const cur = await Promise.all(some.map(async (x) => {
          const ids = [...new Set([...x.lots.map((l) => l.id), ...stateForUpdateRef.current.floorLots.filter((l) => l.medId === x.id && l.qty > 0).map((l) => l.id as string)])].slice(0, 12);
          const [med, ...docs] = await Promise.all([trx.get(medRef(asMedId(x.id))), ...ids.map((id) => trx.get(floorLotRef(id as FloorLotId)))]);
          return { x, floor: (med!.data() as { floor?: number } | undefined)?.floor ?? 0, now: new Map(ids.flatMap((id, k) => (docs[k]!.exists() ? [[id, docs[k]!.data() as { qty?: number; exp?: number }] as const] : []))) };
        }));
        for (const { x, floor, now } of cur) {
          let room = floor - [...now.values()].reduce((n, l) => n + Math.max(0, l.qty ?? 0), 0);
          const back = new Map<string, number>(); for (const l of x.lots) back.set(l.id, (back.get(l.id) ?? 0) + l.qty);
          for (const [id, q] of [...back].sort((a, b) => (now.get(a[0])?.exp ?? Infinity) - (now.get(b[0])?.exp ?? Infinity))) {
            const l = now.get(id), add = Math.min(q, room); if (!l || add <= 0) continue;
            const to = Math.max(0, l.qty ?? 0) + add; given.push({ id, qty: to }); trx.update(floorLotRef(id as FloorLotId), { qty: to }); room -= add;
          }
        }
      }, async (trx) => given.length > 0 && (await Promise.all(given.map(async (y) => ((await trx.get(floorLotRef(y.id as FloorLotId))).data() as { qty?: number } | undefined)?.qty === y.qty))).every(Boolean));
    } catch (e) { if (some.length > 1 && !isLost(e)) for (const x of some) await put([x]); }
  }, [runTx]);

  // Real incident (a substock count session where 8 rows in a row were saved on the หน้างาน tab): the place being counted is
  // re-confirmed whenever it differs from the place this same person counted in the last 30 minutes — the moment of a tab
  // switch is exactly when the wrong tab gets used. Asked once per switch: after it, the latest count is in the new place.
  // The place of this device's last saved count. state.txs holds only the latest 300 txs of every kind, so one HOSxP import
  // between two count sessions can push the earlier count out of it — the ref keeps the answer for this session.
  const lastCountPlaceRef = useRef<{ loc: 'floor' | 'sub'; ts: number; by: string } | null>(null);
  const noteCountPlace = useCallback((loc: 'floor' | 'sub') => { lastCountPlaceRef.current = { loc, ts: Date.now(), by: userName() }; }, [userName]);
  const otherPlace = useCallback((loc: 'floor' | 'sub'): { lastLoc: 'floor' | 'sub'; mins: number } | null => {
    const me = userName();
    const r = lastCountPlaceRef.current;
    const fromRef = r && r.by === me && Date.now() - r.ts < 30 * 60000 ? { loc: r.loc === 'sub' ? 'substock' : 'floor', ts: r.ts } : null;
    const last = fromRef ?? state.txs
      .filter((t) => t.type === 'count' && t.by === me && !isReversalReason(t.reason) && Date.now() - t.ts < 30 * 60000)
      .sort((x, y) => y.ts - x.ts)[0];
    if (!last) return null;
    const lastLoc: 'floor' | 'sub' = last.loc === 'substock' ? 'sub' : 'floor';
    return lastLoc === loc ? null : { lastLoc, mins: Math.max(1, Math.round((Date.now() - last.ts) / 60000)) };
  }, [state.txs, userName]);
  const confirmCountPlace = useCallback(async (loc: 'floor' | 'sub', n: number): Promise<boolean> => {
    const other = otherPlace(loc);
    if (!other) return true;
    const { lastLoc, mins } = other;
    const place = (l: 'floor' | 'sub') => (l === 'sub' ? '📦 substock (คลังย่อย)' : '🏥 หน้างาน (ชั้นจ่ายยา)');
    return confirmAsync('🔁 สลับที่นับ — ตรวจก่อนบันทึก\nเมื่อ ' + mins + ' นาทีก่อนคุณบันทึกการนับ ' + place(lastLoc)
      + '\nแต่ครั้งนี้' + (n > 1 ? ' (' + n + ' รายการ)' : '') + ' จะบันทึกเป็นยอด ' + place(loc)
      + '\n\nตั้งใจนับ ' + place(loc) + ' จริงใช่ไหม? (ถ้าไม่ใช่ ให้ยกเลิก แล้วสลับแท็บด้านบน)');
  }, [otherPlace, confirmAsync]);
  /** The same, as a line in the question that reads the count back. */
  const placeWarning = useCallback((loc: 'floor' | 'sub'): string[] => {
    const other = otherPlace(loc), word = (l: 'floor' | 'sub') => (l === 'sub' ? 'substock' : 'ชั้นหน้างาน');
    return other ? ['สลับที่นับ: ' + other.mins + ' นาทีก่อนคุณนับ ' + word(other.lastLoc) + ' แต่ครั้งนี้ลงเป็นยอด ' + word(loc) + ' — ถ้าลงผิดที่ ให้กลับไปสลับแท็บด้านบน'] : [];
  }, [otherPlace]);

  /** Counted numbers, several drugs in one commit: each is set to what was counted, with a ledger row of its own holding the difference to the LIVE number, not to
   * what this device last heard. One commit per drug made a sheet of forty wait half a minute.
   * The substock is the sum of a drug's lots, and a total cannot say which lot a difference belongs to. Short: real shrinkage, out of the lots earliest expiry
   * first, the order a refill takes them in. Over: stock the app has no lot for goes into one generic "ปรับยอด" lot per drug, dated a hundred years ahead so it can
   * never raise a false expiry warning — a guessed date would be worse than admitting it is not known. An existing lot of that kind is topped up, not joined by another. */
  const bookCounts = useCallback(async (loc: 'floor' | 'sub', list: readonly { m: Med; q: number }[], reason: string): Promise<{ delta: number; note: string }[]> => {
    // The set of lots has to be fresh, not only what is in them: goods received while the shelves were being walked are a lot this device may not know, and a
    // surplus booked beside it would count them twice. A transaction cannot query, so the list is read immediately before.
    const lotIds = loc === 'sub' ? new Map(await Promise.all(list.map(async ({ m }) => [m.id, (await fetchActiveLotsByMedId(m.id)).map((d) => d.id)] as const))) : null;
    const jobs = list.map((x) => ({ ...x, slot: (lotIds ? 'subcount:' : 'count:') + x.m.id, sig: String(x.q) }));
    const rowOf = new Map<string, string>(), subTook = new Map<string, { id: string; qty: number }[]>();
    const out = await bookGroup(jobs, async (trx, open) => {
      const ts = Date.now(), by = userName();
      subTook.clear(); for (const { job, row } of open) rowOf.set(job.m.id, row.id);
      const write = (m: Med, q: number, delta: number, row: DocumentReference, less: string, more: string) => {
        const note = (delta < 0 ? 'นับได้น้อยกว่าระบบ ' + nf(Math.abs(delta)) + ' ' + m.unit + less : delta > 0 ? 'นับได้มากกว่าระบบ ' + nf(delta) + ' ' + m.unit + more : 'นับตรงกับระบบ ไม่มีส่วนต่าง') + COUNTED_TAG + nf(q) + ' ' + m.unit;
        trx.set(row, { type: 'count', name: m.name, medId: m.id, qty: delta, unit: m.unit, reason, note, loc: lotIds ? 'substock' : 'floor', by, ts } satisfies Omit<import('../types').Tx, 'id'>);
        return { delta, note };
      };
      if (!lotIds) {
        const live = await Promise.all(open.map(({ job }) => trx.get(medRef(job.m.id))));
        return open.map(({ job: { m, q }, row }, k) => {
          const delta = q - ((live[k]!.data() as { floor?: number } | undefined)?.floor ?? m.floor);
          trx.update(medRef(m.id), { floor: q, lastCountTs: ts });
          return write(m, q, delta, row, ' — คาดว่าจ่ายผ่าน HOSxP แต่ยังไม่ reconcile', ' — ควรตรวจสอบย้อนหลัง');
        });
      }
      const live = await Promise.all(open.map(({ job }) => Promise.all(lotIds.get(job.m.id)!.map(async (id) => {
        const d = (await trx.get(lotRef(id))).data() as { qty?: number; exp?: number; lotNo?: string } | undefined;
        return { id, qty: d?.qty ?? 0, exp: d?.exp ?? Infinity, lotNo: d?.lotNo }; // no expiry known: last, not first
      }))));
      return open.map(({ job: { m, q }, row }, k) => {
        const lots = live[k]!, delta = q - lots.reduce((n, l) => n + l.qty, 0);
        if (delta < 0) {
          let need = -delta;
          for (const l of lots.filter((x) => x.qty > 0).sort((a, b) => a.exp - b.exp)) { if (need <= 0) break; const take = Math.min(need, l.qty); trx.update(lotRef(l.id), { qty: l.qty - take }); need -= take; subTook.set(row.id, [...(subTook.get(row.id) ?? []), { id: l.id, qty: take }]); }
        } else if (delta > 0) {
          const old = lots.find((l) => l.lotNo === COUNT_LOT && l.qty > 0);
          if (old) trx.update(lotRef(old.id), { qty: old.qty + delta });
          else { const ref = newLotRef(); trx.set(ref, { code: genLotCode(m.code, m.id, ref.id), medId: m.id, lotNo: COUNT_LOT, exp: ts + 100 * 365 * DAY, qty: delta, loc: 'ปรับยอด' }); }
        }
        trx.update(medRef(m.id), { lastSubCountTs: ts });
        return write(m, q, delta, row, ' — ตัดออกจาก lot ที่ใกล้หมดอายุที่สุดก่อน', ' — ลงเป็น lot ปรับยอด ยังไม่ทราบวันหมดอายุจริง ควรแก้ไขเมื่อทราบ');
      });
    }, countOf);
    if (!lotIds) { const low = list.filter((_, i) => out[i]!.delta < 0); if (low.length) { const drew = new Map<string, { id: string; qty: number }[]>(); void trimShelfLots(low.map(({ m, q }) => ({ id: m.id, took: 0, after: q })), drew).then(() => keepCountLots(auth.currentUser?.uid, new Map([...drew].flatMap(([id, lots]) => (rowOf.has(id) ? [[rowOf.get(id)!, lots] as const] : []))))); } }
    else keepCountLots(auth.currentUser?.uid, subTook);
    const saved = new Map(list.map(({ m, q }) => [m.id as string, q])), key = lotIds ? 'subCountInputs' : 'countInputs';
    patch((st) => ({ [key]: Object.fromEntries(Object.entries(st[key]).filter(([id, v]) => !saved.has(id) || parseInt(v, 10) !== saved.get(id))) })); // a number typed while this one was on its way stays
    return out;
  }, [bookGroup, trimShelfLots, userName, patch]);

  /** One drug. True once saved. `onSend`: every question has been answered and the count is on its way — the walk goes on to the next shelf without waiting for it. */
  const countOne = useCallback(async (loc: 'floor' | 'sub', medId: MedId, quiet: boolean, value: number | undefined, placeKnown: boolean, onSend?: () => void, ask = false, how?: string): Promise<boolean> => {
    const q = value ?? parseInt((loc === 'sub' ? state.subCountInputs : state.countInputs)[medId] ?? '', 10);
    if (isNaN(q)) return false;
    const m = state.meds.find((x) => x.id === medId);
    if (!m) { toast('รายการนี้ถูกลบออกจากระบบไปแล้ว — ลบแถวนี้ออกจากหน้านับสต็อกแล้วรีเฟรชหน้าจอ'); return false; }
    if (!m.active) { toast('ยานี้ถูกปิดใช้งานแล้ว — ไม่บันทึกการนับ (รีเฟรชหน้าจอเพื่ออัปเดตรายการ)'); return false; }
    const had = loc === 'sub' ? subQty(state, m.id) : m.floor, review = ask && q !== had; // asked only when the balance is about to change: a count that agrees with the app enters nothing that could be wrong
    if (!review && !placeKnown && !(await confirmCountPlace(loc, 1))) return false;
    // The number of the OTHER store, an extra digit, a 0 for stock that exists, or far outside par (utils/entryGuard.ts): read back and asked before saving.
    const odd = loc === 'sub'
      ? assessCount({ name: m.name, unit: m.unit, scope: 'sub', counted: q, system: subQty(state, m.id), other: m.floor, par: m.parSub })
      : assessCount({ name: m.name, unit: m.unit, scope: 'floor', counted: q, system: m.floor, other: subQty(state, m.id), par: shelfRoomOf(m), pack: m.packSize });
    if (review) {
      if (!(await askSave({
        title: 'แก้ยอด' + (loc === 'sub' ? ' substock ' : 'ชั้นหน้างาน') + 'ตามที่นับได้ ถูกต้องไหม?', drug: { id: m.id, name: m.name, code: m.code }, amount: 'นับได้ ' + nf(q) + ' ' + m.unit, ...(boxSum(q, m.packSize) ? { eq: '= ' + boxSum(q, m.packSize) } : {}),
        moves: [{ place: loc === 'sub' ? 'substock' : 'ชั้นหน้างาน', from: had, to: q, unit: m.unit }], ...(how ? { facts: [['คิดจาก', how] as [string, string]] } : {}), warn: [...(placeKnown ? [] : placeWarning(loc)), ...odd.map((f) => f.message)], stop: odd.some((f) => f.severity === 'stop'), yes: 'ยืนยันยอด ' + nf(q),
      }))) return false;
    } else if (odd.length && !(await confirmAsync(describeFindings((loc === 'sub' ? 'นับ substock — ' : 'นับ หน้างาน — ') + m.name, odd)))) return false;
    noteCountPlace(loc); // only now: one turned back at the question was not counted here
    onSend?.();
    try {
      const [r] = await bookCounts(loc, [{ m, q }], loc === 'sub' ? 'นับสต็อก substock ประจำรอบ' : 'นับสต็อกหน้างานประจำรอบ');
      hapticSuccess();
      if (!quiet) toast(m.name + ' — ' + r!.note); // นับทีละตัว shows the result itself: a toast would lie over the next drug's buttons
      return true;
    } catch (e) { toastErr(e, (quiet ? m.name + ' — ' : '') + 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'); return false; }
  }, [state, toast, toastErr, confirmAsync, askSave, confirmCountPlace, placeWarning, noteCountPlace, bookCounts]);
  type CountOne = [medId: MedId, quiet?: boolean, value?: number, placeKnown?: boolean, onSend?: () => void, ask?: boolean, how?: string];
  const commitCount = useCallback(guardOnce('count', (...[id, quiet = false, value, known = false, onSend, ask, how]: CountOne) => countOne('floor', id, quiet, value, known, onSend, ask === true, how)), [guardOnce, countOne]);
  const commitSubCount = useCallback(guardOnce('subCount', (...[id, quiet = false, value, known = false, onSend, ask, how]: CountOne) => countOne('sub', id, quiet, value, known, onSend, ask === true, how)), [guardOnce, countOne]);

  /** Every number typed in the list, saved with one press. What could not be saved stays filled in and is named: a tablet on the ward has no console to look at. */
  const countAll = useCallback(async (loc: 'floor' | 'sub', ask = false) => {
    const place = loc === 'sub' ? 'นับ substock' : 'นับ หน้างาน';
    const entries = Object.entries(loc === 'sub' ? state.subCountInputs : state.countInputs).map(([medId, raw]) => ({ medId, q: parseInt(raw, 10), m: state.meds.find((x) => x.id === medId) })).filter((e) => !isNaN(e.q));
    if (!entries.length) { toast('ยังไม่ได้กรอกจำนวนที่นับได้สักรายการ'); return; }
    const odd = entries.flatMap(({ m, q }) => {
      const f = !m ? [] : loc === 'sub'
        ? assessCount({ name: m.name, unit: m.unit, scope: 'sub', counted: q, system: subQty(state, m.id), other: m.floor, par: m.parSub })
        : assessCount({ name: m.name, unit: m.unit, scope: 'floor', counted: q, system: m.floor, other: subQty(state, m.id), par: shelfRoomOf(m), pack: m.packSize });
      return m && f.length ? [{ id: m.id, name: m.name, f }] : [];
    });
    const had = (m: Med) => (loc === 'sub' ? subQty(state, m.id) : m.floor), moved = entries.flatMap(({ m, q }) => (m?.active && had(m) !== q ? [{ m, q }] : []));
    const review = ask && moved.length > 0, oddOf = (id: string) => { const x = odd.find((y) => y.id === id); return x && (x.f.find((y) => y.severity === 'stop') ?? x.f[0]!).message; };
    if (!review && !(await confirmCountPlace(loc, entries.length))) return;
    if (review) {
      if (!(await askSave({
        title: 'แก้ยอด' + (loc === 'sub' ? ' substock ' : 'ชั้นหน้างาน') + 'ตามที่นับได้ ' + nf(moved.length) + ' รายการ ถูกต้องไหม?',
        items: moved.map(({ m, q }) => ({ id: m.id, name: m.name, text: nf(had(m)) + ' → ' + nf(q) + ' ' + m.unit, warn: oddOf(m.id) })),
        facts: entries.length > moved.length ? [['นับตรงกับแอป', nf(entries.length - moved.length) + ' รายการ']] : [],
        warn: [...placeWarning(loc), ...odd.filter((x) => !moved.some(({ m }) => m.id === x.id)).map((x) => x.name + ' — ' + oddOf(x.id)!)], stop: odd.some((x) => x.f.some((y) => y.severity === 'stop')),
        yes: 'ยืนยันแก้ ' + nf(moved.length) + ' รายการ',
      }))) return;
    } else if (odd.length && !(await confirmAsync(summarizeFlagged(place, entries.length, odd)))) return; // one question for the whole sheet
    noteCountPlace(loc);
    const missed: string[] = [], good: { m: Med; q: number }[] = [];
    for (const { m, q, medId } of entries) if (m?.active) good.push({ m, q }); else missed.push((m?.name ?? medId) + ' (ไม่มีในระบบ/ปิดใช้งาน)');
    let ok = 0, diffs = 0, dead = false; // `dead`: no connection for a whole minute, the rest would only wait as long
    const save = async (part: readonly { m: Med; q: number }[]): Promise<void> => {
      if (dead) { missed.push(...part.map((x) => x.m.name)); return; }
      try {
        const out = await bookCounts(loc, part, (loc === 'sub' ? 'นับสต็อก substock ประจำรอบ' : 'นับสต็อกหน้างานประจำรอบ') + ' (บันทึกทั้งชุด)');
        ok += out.length; diffs += out.filter((x) => x.delta !== 0).length;
      } catch (e) {
        console.error(e);
        if (isLost(e)) dead = true;
        if (dead || part.length === 1) { const code = (e as { code?: string } | null)?.code; missed.push(...part.map((x) => x.m.name + (code ? ' (' + code + ')' : ''))); return; }
        for (const x of part) await save([x]); // refused together: one bad drug holds back only itself
      }
    };
    await inLanes(inParts(good, (x) => x.m.id, LINES_PER_COMMIT), save, 4);
    if (ok > 0) hapticSuccess();
    toast(missed.length
      ? 'บันทึกแล้ว ' + ok + ' รายการ · ไม่สำเร็จ ' + missed.length + ' รายการ: ' + missed.slice(0, 5).join(', ') + (missed.length > 5 ? ' และอีก ' + (missed.length - 5) + ' รายการ' : '') + ' (ยังค้างอยู่ในหน้าจอ ลองกดบันทึกอีกครั้ง)'
      : 'บันทึกครบ ' + ok + ' รายการ' + (diffs > 0 ? ' · มีส่วนต่าง ' + diffs + ' รายการ (ดูได้ใน Discrepancy log)' : ' · ตรงกับระบบทุกรายการ'));
  }, [state, toast, confirmAsync, askSave, confirmCountPlace, placeWarning, noteCountPlace, bookCounts]);
  const commitAllCounts = useCallback(guardOnce('countAll', (ask?: unknown) => countAll('floor', ask === true)), [guardOnce, countAll]);
  const commitAllSubCounts = useCallback(guardOnce('subCountAll', (ask?: unknown) => countAll('sub', ask === true)), [guardOnce, countAll]);
  const setSubCountInput = useCallback((medId: MedId, v: string) => patch((st) => ({ subCountInputs: { ...st.subCountInputs, [medId]: digitsOnly(v) } })), [patch]);

  // ---------- hosxp reconcile ----------
  const setHosxpText = useCallback((v: string) => patch({ hosxpText: v }), [patch]);

  const lastCoveredNow = useCallback(() => { const st = stateForUpdateRef.current; return effectiveLastCoveredTo(st.txs, st.lastReconcileFetched, st.reconcileAcks); }, []);
  const processHosxp = useCallback(async () => {
    const lines = state.hosxpText.split('\n').map((l) => l.trim()).filter(Boolean);
    // Bug fix (data integrity): see splitNameQty's own doc comment (usageImport.ts) — a plain
    // lastIndexOf(',') split here broke the moment a day's dispensed qty itself had a Thai-
    // locale thousand-separator comma (e.g. "Paracetamol 500 mg,1,234"), silently truncating
    // the quantity and corrupting the drug name with the leftover digits instead of matching
    // and floor-deducting the real 1,234 units.
    const rows = lines.map((l) => {
      const split = splitNameQty(l);
      if (!split) return null;
      const qty = parseIntSafe(split.qtyStr);
      return { name: split.name, qty, match: matchHosxpMed(state.meds, split.name) };
    }).filter((x): x is { name: string; qty: number; match: ReturnType<typeof matchHosxpMed> } => !!x);
    if (!rows.length) { toast('วางข้อมูล CSV รูปแบบ "ชื่อยา,จำนวน" ก่อนประมวลผล'); return; }
    // Bug fix (paste-mistake safety net): nothing here ever checked the pasted block itself for
    // two real, common mistakes — accidentally pasting the same content twice (a doubled
    // clipboard paste), or pasting an entire multi-sheet/multi-day report instead of just one
    // day's usage rows. Every resulting row is still gated by matchHosxpMed on commit, but that
    // only catches "this drug doesn't exist," not "this whole paste looks wrong." Flags (not
    // blocks) both: an exact repeat of the first half in the second half (the specific,
    // unambiguous signature of a doubled paste — vanishingly unlikely to occur from real,
    // once-only usage data), and a row count well beyond this formulary's own size (~580 meds)
    // for what's supposed to be a single day's dispense list.
    const half = Math.floor(lines.length / 2);
    const isDoublePaste = lines.length >= 4 && lines.length % 2 === 0 && lines.slice(0, half).join('\n') === lines.slice(half).join('\n');
    const tooManyRows = rows.length > 300;
    if ((isDoublePaste || tooManyRows) && !(await confirmAsync(
      isDoublePaste
        ? 'ข้อมูลที่วางดูเหมือนถูกวางซ้ำ 2 รอบ (' + nf(rows.length) + ' แถว) — วางซ้ำโดยไม่ตั้งใจหรือไม่? กด "ตกลง" เพื่อประมวลผลต่อตามที่วางไว้จริง'
        : 'ข้อมูลที่วางมี ' + nf(rows.length) + ' แถว มากกว่าปกติมาก (ยาทั้งฟอร์มูลารีมีประมาณ 580 รายการ) — ตรวจสอบว่าวางถูกไฟล์/ถูกช่วงวันที่ (ควรเป็นวันเดียว) แล้วใช่ไหม?'
    ))) return;
    // Defaults to yesterday-only for a brand-new deployment with no reconcile history yet, or
    // picks up right where the last reconcile's own covered range left off otherwise (see
    // smartHosxpCoveredFrom's own doc comment just above) — zero extra taps for the ordinary
    // single-day case, and no longer silently wrong for the real Monday-catch-up case either.
    const yesterdayIso = isoDate(Date.now() - DAY);
    const coveredFrom = smartHosxpCoveredFrom(lastCoveredNow(), yesterdayIso);
    patch({ hosxpKey: newKey(), hosxpRows: rows, hosxpConfirmFuzzy: false, hosxpCoveredFrom: coveredFrom, hosxpCoveredTo: yesterdayIso, hosxpAppliedRowIndexes: [], hosxpFileInfo: null });
  }, [state.hosxpText, state.meds, state.txs, patch, toast, confirmAsync]);

  // Lets the daily floor-deduction workflow attach the actual HOSxP "รายงานการใช้ยา" export
  // (.xls/.xlsx) directly instead of hand-copying it into the "ชื่อยา,จำนวน" textarea above —
  // the rows land in hosxpRows (today's floor deduction).
  // Only makes sense when the export was pulled for a single day (yesterday) — the "จำนวนที่ใช้"
  // column becomes that day's real dispensed quantity, which is exactly what a daily reconcile
  // needs; pulling it for a longer range would over-deduct the floor.
  /** A file that is being deducted, or was deducted halfway, must be finished first: putting another in its place would leave the rest of it undeducted without a word. */
  const hosxpLocked = useCallback((): string | null => {
    const st = stateForUpdateRef.current; // the newest state: a file is looked at for a moment before it is put in place
    const n = st.hosxpRows?.length ?? 0, done = (st.hosxpAppliedRowIndexes || []).length;
    if (st.busy['reconcile']) return 'กำลังตัดยอดอยู่ — รอให้เสร็จก่อน แล้วค่อยแนบไฟล์อื่น';
    return done > 0 && done < n ? 'ตัดยอดไปแล้ว ' + nf(done) + ' จาก ' + nf(n) + ' รายการของไฟล์นี้ — กดตัดยอดส่วนที่เหลือให้จบก่อน แล้วค่อยแนบไฟล์อื่น' : null;
  }, []);

  const processHosxpFile = useCallback((file: File) => {
    const locked = hosxpLocked(); if (locked) { toast(locked); return; }
    const reader = new FileReader();
    const fail = (why: string) => { if (why !== READER_LOST_TEXT) void doneWithShared(file); patch((st) => ({ attachBusy: null, attachNotes: [...st.attachNotes, { name: file.name, why }] })); };
    patch({ attachBusy: 'hosxp' });
    reader.onerror = () => fail('อ่านไฟล์ไม่สำเร็จ — ลองแนบใหม่อีกครั้ง');
    reader.onload = async () => {
      const isSpreadsheet = /\.xlsx?$/i.test(file.name) || !isPlainText(reader.result as ArrayBuffer);
      let raw: RawUsageRow[];
      let zeroRows = 0;
      let parseExtra: Pick<NonNullable<AppState['hosxpFileInfo']>, 'sheetsRead' | 'sheetsIgnored' | 'repeatedHeaders' | 'totalsIgnored' | 'fractional' | 'unread' | 'totals' | 'missingNos' | 'printedOn'> = {};
      let fileDateRange: { from: string; to: string } | null = null;
      try {
        if (isSpreadsheet) {
          const parsed = await parseHosxpUsageWorkbook(reader.result as ArrayBuffer);
          raw = parsed.rows;
          zeroRows = parsed.zeroRows;
          fileDateRange = parsed.dateRange;
          parseExtra = { sheetsRead: parsed.sheetsRead, sheetsIgnored: parsed.sheetsIgnored, repeatedHeaders: parsed.repeatedHeaders, totalsIgnored: parsed.totalsIgnored, fractional: parsed.fractional, unread: parsed.unread, totals: parsed.totals, missingNos: parsed.missingNos, printedOn: parsed.printedOn ?? null };
        } else {
          // Bytes, not readAsText: a Thai "CSV (ANSI)" (Windows-874) must not be read as UTF-8 (every name would turn to ���).
          const text = decodeTextBytes(reader.result as ArrayBuffer);
          const table = parseHosxpUsageCsvTable(text);
          if (table) {
            raw = table.rows;
            zeroRows = table.zeroRows;
            fileDateRange = table.dateRange;
            parseExtra = { sheetsRead: table.sheetsRead, sheetsIgnored: table.sheetsIgnored, repeatedHeaders: table.repeatedHeaders, totalsIgnored: table.totalsIgnored, fractional: table.fractional, unread: table.unread, totals: table.totals, missingNos: table.missingNos, printedOn: table.printedOn ?? null };
          } else {
            const parsed = parseUsageCsvTextWithSkipped(text);
            raw = parsed.rows;
            parseExtra = { unread: parsed.unread };
          }
        }
      } catch (e) {
        console.error('hosxp reconcile file parse failed:', e);
        fail(e instanceof HosxpFormatError ? e.message : readerLost(e) ? READER_LOST_TEXT : 'อ่านไฟล์นี้ไม่สำเร็จ — ตรวจสอบว่าเป็นไฟล์ Excel (.xls/.xlsx) จาก HOSxP หรือ CSV ที่มีหัวตาราง');
        return;
      }
      if (!raw.length) { fail('ไม่พบรายการยาในไฟล์นี้'); return; }
      // A date older than the app itself (e.g. Buddhist year 2555 → 2012) is a mistake in the file, not a day to deduct for: ignore it so the
      // pharmacist picks the real day, instead of the whole "missing days" arithmetic starting from 2012.
      const staleFileRange = fileDateRange && !isPlausibleCoveredDay(fileDateRange.from) ? fileDateRange : null;
      if (staleFileRange) fileDateRange = null;
      const rows = raw.map((r) => ({ name: r.name, qty: Math.round(r.qty), match: matchHosxpMed(state.meds, r.name) }));
      // Same smart default as processHosxp above (see smartHosxpCoveredFrom's own doc comment).
      // When the file states its own date range (a real HOSxP report prints it in the title rows),
      // that range — not a guess from "yesterday" — becomes the covered range, so the wrong-day
      // file is visible immediately instead of being silently filed under yesterday. Only when it
      // is a sane past range (a range reaching into today is rejected by commitReconcile anyway).
      const useFileRange = !!fileDateRange && fileDateRange.from <= fileDateRange.to && fileDateRange.to < isoDate(Date.now());
      // The file states its own date → that is the covered range. It does NOT → the app no longer assumes
      // "yesterday": the range stays empty until the pharmacist picks it and confirms (see hosxpDateCheck).
      // No date inside the file (the real report has none) → pre-fill from the days in the FILE NAME, in whichever way they are written. Failing that, a report
      // printed today is most likely the one that is due today: pre-filled as well, but the pharmacist ticks the days.
      const todayIso = isoDate(Date.now()), yIso = isoDate(Date.now() - DAY);
      const named = useFileRange ? null : detectDaysFromFilename(file.name, todayIso, APP_LIVE_FROM_ISO);
      const nameRange = named && named.to < todayIso ? named : null;
      const due = !useFileRange && !fileDateRange && !nameRange && !named && parseExtra.printedOn?.slice(0, 10) === todayIso ? { from: smartHosxpCoveredFrom(lastCoveredNow(), yIso), to: yIso } : null;
      const range = useFileRange ? fileDateRange : nameRange ?? due;
      const coveredFrom = range?.from ?? '', coveredTo = range?.to ?? '';
      const totalQty = rows.reduce((s, r) => s + r.qty, 0);
      void doneWithShared(file); // kept as an open file from here on
      patch({
        attachBusy: null, hosxpKey: newKey(), hosxpRows: rows, hosxpConfirmFuzzy: false, hosxpDateConfirmed: false, hosxpCoveredFrom: coveredFrom, hosxpCoveredTo: coveredTo, hosxpText: '', hosxpAppliedRowIndexes: [],
        hosxpFileInfo: { name: file.name, rowCount: rows.length, totalQty, dateRange: fileDateRange, nameRange, zeroRows, ...parseExtra, fingerprint: rows.length + ':' + totalQty + ':' + (rows[0]?.name ?? '') },
      });
      // What could not be read, the zero rows and the file's date all stay on the screen (see ReconcileStatusCard); only what does not is said here.
      toast('อ่านไฟล์แล้ว ' + nf(rows.length) + ' รายการ' + (staleFileRange ? ' · วันที่ในไฟล์ (' + thRangeLabelIso(staleFileRange.from, staleFileRange.to) + ') เก่ากว่าวันเริ่มใช้แอป ให้เลือกวันที่เอง' : ''));
    };
    reader.readAsArrayBuffer(file);
  }, [state.meds, state.txs, patch, toast, hosxpLocked]);

  // ---------- attaching: one way in for every file ----------
  const queueRef = useRef(state.attachQueue); queueRef.current = state.attachQueue;
  const attachFiles = useCallback(async (files: readonly File[], opts?: { replace?: boolean; front?: readonly File[] }) => {
    if (!files.length) return;
    if (state.attachBusy) { toast('กำลังอ่านไฟล์ก่อนหน้าอยู่ — รอสักครู่แล้วแนบอีกครั้ง'); return; }
    patch({ attachBusy: 'sort', attachNotes: [] });
    const sorted = await sortFiles(files);
    for (const s of sorted) if (!s.door && s.why !== READER_LOST_TEXT) void doneWithShared(s.file);
    const good = sorted.flatMap((s) => (s.door ? [{ door: s.door, file: s.file }] : [])), bad = sorted.flatMap((s) => (s.door ? [] : [{ name: s.file.name, why: s.why ?? '' }]));
    const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
    const fresh = good.filter((g) => !queueRef.current.some((x) => same(x.file, g.file)));
    const days = fresh.filter((g) => g.door === 'hosxp'), slips = fresh.filter((g) => g.door === 'slip');
    const locked = hosxpLocked(), open = !!stateForUpdateRef.current.hosxpRows?.length, screen = stateForUpdateRef.current.screen;
    const now = days.length && !locked && (!open || opts?.replace) ? days[0]! : null; // read at once; the rest wait behind it
    patch((st) => ({ attachBusy: null, attachNotes: bad, attachQueue: [...st.attachQueue, ...days.filter((d) => d !== now), ...slips] }));
    if (!fresh.length) return;
    const toSlip = !days.length || (!!opts?.front?.length && opts.front.every((f) => slips.some((s) => s.file === f))); // what was handed over last decides the screen
    if (days.length) { if (!toSlip && screen !== 'reconcile') go('reconcile'); if (now) processHosxpFile(now.file); else if (!toSlip) toast(locked ?? 'มีไฟล์ HOSxP ค้างอยู่ — ต่อคิวไว้ให้แล้ว ทำไฟล์นี้ให้เสร็จก่อน'); }
    if (toSlip) { patch({ recvTab: 'in' }); if (screen !== 'receive') go('receive'); }
    else if (slips.length) toast('ใบเบิกจากคลัง ' + nf(slips.length) + ' ไฟล์ รออยู่ที่หน้ารับเข้า');
  }, [state.attachBusy, patch, toast, go, hosxpLocked, processHosxpFile]);
  const unqueue = useCallback((file: File) => patch((st) => ({ attachQueue: st.attachQueue.filter((x) => x.file !== file) })), [patch]);
  const dropQueued = useCallback((file: File) => { void doneWithShared(file); unqueue(file); }, [unqueue]);
  const nextHosxpFile = useCallback(() => {
    const n = queueRef.current.find((x) => x.door === 'hosxp'); if (!n || hosxpLocked()) return;
    unqueue(n.file); processHosxpFile(n.file);
  }, [unqueue, processHosxpFile, hosxpLocked]);
  const takeSlipFile = useCallback((): File | null => {
    const n = queueRef.current.find((x) => x.door === 'slip'); if (!n) return null;
    unqueue(n.file); return n.file;
  }, [unqueue]);
  // Files that were picked, not shared, cannot be opened again by the app once the page is gone: their names are kept, so that nobody believes they were done.
  const hadQueue = useRef(false);
  useEffect(() => {
    if (!state.myUid) { hadQueue.current = false; return; }
    const names = state.attachQueue.filter((q) => !isParked(q.file)).map((q) => q.file.name);
    if (names.length) writeDraft('waiting', state.myUid, names); else if (hadQueue.current) writeDraft('waiting', state.myUid, null);
    hadQueue.current = names.length > 0;
  }, [state.myUid, state.attachQueue]);
  /** Once per sign-in: what was shared to the app, and the names of what was still waiting when the page went away. */
  const attachWaiting = useCallback(async () => {
    const uid = state.myUid, lost = hadQueue.current ? [] : readDraft<string[]>('waiting', uid) ?? []; // still waiting in this very page: nothing is lost
    if (lost.length) writeDraft('waiting', uid, null);
    const { files, late } = await takeSharedFiles();
    const last = Math.max(0, ...files.map((f) => f.lastModified));
    if (files.length) { await attachFiles(files, { front: files.filter((f) => f.lastModified === last) }); sharedRead(); }
    const again = [...late.map((name) => ({ name, why: 'รอเปิดนานเกินไป — แนบอีกครั้งได้เลย' })), ...lost.map((name) => ({ name, why: 'ยังไม่ได้เปิด แอปถูกโหลดใหม่ไปก่อน — แนบอีกครั้งได้เลย' }))];
    if (!again.length) return;
    patch((st) => ({ attachNotes: [...st.attachNotes, ...again] }));
    toast('มีไฟล์ที่แนบไว้แต่ยังไม่ได้เปิด ' + nf(again.length) + ' ไฟล์ — ดูชื่อไฟล์ที่หน้าแนบไฟล์');
  }, [state.myUid, attachFiles, patch, toast]);
  const clearAttachNotes = useCallback(() => patch({ attachNotes: [] }), [patch]);

  const setHosxpConfirmFuzzy = useCallback((v: boolean) => patch({ hosxpConfirmFuzzy: v }), [patch]);
  const setHosxpCoveredFrom = useCallback((v: string) => patch({ hosxpCoveredFrom: v, hosxpDateConfirmed: false }), [patch]);
  const setHosxpCoveredTo = useCallback((v: string) => patch({ hosxpCoveredTo: v, hosxpDateConfirmed: false }), [patch]);
  const setHosxpDateConfirmed = useCallback((v: boolean) => patch({ hosxpDateConfirmed: v }), [patch]);

  // Throw the attached file away and start over from step 1. Refused once part of the batch has really been
  // deducted (the remainder must be finished — see hosxpAppliedRowIndexes), otherwise always asks first.
  const discardHosxpFile = useCallback(async (hasDecisions: boolean): Promise<boolean> => {
    const rows = state.hosxpRows;
    if (!rows) return false;
    const done = (state.hosxpAppliedRowIndexes || []).length;
    if (done > 0 && done < rows.length) { toast('ตัดยอดไปแล้ว ' + done + ' รายการจากไฟล์นี้ — ลบไฟล์ไม่ได้ ต้องกดตัดยอดส่วนที่เหลือต่อให้เสร็จก่อน'); return false; }
    const ok = await confirmAsync('ลบไฟล์ที่แนบอยู่และเริ่มใหม่ตั้งแต่ขั้นแนบไฟล์? (ยังไม่มีการตัดยอดใด ๆ)' + (hasDecisions ? ' — การจับคู่/ข้าม/ยืนยันที่เลือกไว้จะหายไป' : ''));
    if (!ok) return false;
    patch({ hosxpRows: null, hosxpText: '', hosxpConfirmFuzzy: false, hosxpDateConfirmed: false, hosxpCoveredFrom: '', hosxpCoveredTo: '', hosxpAppliedRowIndexes: [], hosxpFileInfo: null });
    toast('ลบไฟล์แล้ว — แนบไฟล์ใหม่ได้เลย');
    return true;
  }, [state.hosxpRows, state.hosxpAppliedRowIndexes, patch, toast, confirmAsync]);

  // Undo one manual mapping: the row goes back to whatever the matcher originally said.
  const unresolveHosxpRow = useCallback((idx: number) => {
    const rows = state.hosxpRows;
    const r = rows?.[idx];
    if (!rows || !r || !r.prevMatch || (state.hosxpAppliedRowIndexes || []).includes(idx)) return;
    patch({ hosxpRows: rows.map((x, i) => (i === idx ? { name: x.name, qty: x.qty, match: x.prevMatch! } : x)) });
  }, [state.hosxpRows, state.hosxpAppliedRowIndexes, patch]);

  const priorRowsRef = useRef(new Map<string, number>());
  const priorIdsRef = useRef<readonly (readonly [id: string, ts: number])[]>([]);
  const fetchPriorReconcile = useCallback(async (from: string, to: string): Promise<ReconcileCoverage> => {
    // Typing a year into a date field passes through 0002, 0020 and 0202: nothing to look up, and asking would read every deduction ever made.
    if (!isPlausibleCoveredDay(from) || from > to || coveredTooLong(from, to)) return reconcileCoverage(state.txs, from, to);
    const snap = await withTimeout(fetchTxsCoveringSince(from, to), 20000);
    const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as unknown as import('../types').Tx);
    priorIdsRef.current = rows.map((t) => [t.id, t.ts] as const);
    // the row ids of a deduction count the rows of exactly these days (see commitReconcile)
    priorRowsRef.current = rows.reduce((n, t) => (t.type === 'reconcile_hosxp' && t.medId && t.coveredFrom === from && t.coveredTo === to ? n.set(t.medId, (n.get(t.medId) ?? 0) + 1) : n), new Map<string, number>());
    // With what this screen already has, never less protective than before: put together row by row, not as two totals of which the larger counts. The screen is a
    // few seconds behind the server, and a file undone a moment ago then still looked deducted: attached again at once, its lines were passed over as done.
    const has = new Set(rows.map((t) => t.id));
    return reconcileCoverage([...rows, ...state.txs.filter((t) => !has.has(t.id))], from, to);
  }, [state.txs]);

  const commitReconcile = useCallback(guardOnce('reconcile', async (late?: readonly { medId: MedId; qty: number }[]) => {
    const rows = state.hosxpRows || [];
    const meds = state.meds;
    // Real-world request: "แนบไฟล์ไปแล้ว ยืนยันตัดจ่าย แต่เหมือนมีข้อผิดพลาด...ถ้ายาถูกตัดไปแล้ว มียา
    // บางตัวที่ยังไม่ถูกตัด แล้วแนบไฟล์เพื่อตัดอีกครั้ง แล้วยาที่ถูกตัดไปแล้ว จะถูกตัดซ้ำมั้ย" — see
    // state.hosxpAppliedRowIndexes' own doc comment (types.ts) for the full gap this closes.
    // `isResuming` (a partial batch, not a fresh or fully-finished one) also means the double-run
    // and continuity confirms below would just be re-asking the SAME question the first attempt
    // already got a "yes" to — skipped for that one case only (see where they're used below).
    const appliedIdx = new Set(state.hosxpAppliedRowIndexes || []);
    let isResuming = appliedIdx.size > 0 && appliedIdx.size < rows.length;
    const hasFuzzy = rows.some((r) => r.match.kind === 'fuzzy');
    if (hasFuzzy && !state.hosxpConfirmFuzzy) { toast('กรุณายืนยันว่าตรวจสอบรายการที่จับคู่แบบไม่ตรงชื่อเป๊ะแล้ว ก่อนตัดยอด'); return; }
    // Real-world explanation: "เช้าวันจันทร์จะตัดยอดหน้างานโดยแนบไฟล์ ของวันศุกร์ เสาร์และอาทิตย์
    // เป็นจำนวน 3 วัน" (บางครั้งมากกว่านั้น) — a plain "confirm this covers only 1 day" checkbox
    // used to be factually wrong every Monday. The admin now states the real covered range
    // directly (hosxpCoveredFrom/To — see their own doc comment, types.ts); validated here the
    // same way nothing else in this flow has a date column to check automatically.
    if (!state.hosxpCoveredFrom || !state.hosxpCoveredTo) { toast('ระบุช่วงวันที่ที่ไฟล์/ข้อมูลนี้ครอบคลุมก่อนตัดยอด'); return; }
    const coveredFromTs = new Date(state.hosxpCoveredFrom + 'T00:00:00+07:00').getTime();
    const coveredToTs = new Date(state.hosxpCoveredTo + 'T00:00:00+07:00').getTime();
    if (!(coveredFromTs <= coveredToTs)) { toast('วันที่เริ่มต้องไม่เกินวันที่สิ้นสุดของช่วงที่ครอบคลุม'); return; }
    if (coveredTooLong(state.hosxpCoveredFrom, state.hosxpCoveredTo)) { toast('ช่วงวันที่ยาวเกิน 2 เดือน — ตรวจวันที่อีกครั้ง ไฟล์ตัดยอดควรเป็นของไม่กี่วัน'); return; }
    if (!isPlausibleCoveredDay(state.hosxpCoveredFrom)) { toast('วันที่เริ่มต้องไม่ก่อนวันเริ่มใช้แอป (' + APP_LIVE_FROM_ISO + ') — ตรวจวันที่ของไฟล์อีกครั้ง'); return; }
    // Identity gate: an attached FILE must be provably the one for this range — its own stated date equals the
    // covered range and that range is what is due — or the pharmacist explicitly confirmed the date.
    if (state.hosxpFileInfo) {
      const yIso = isoDate(Date.now() - DAY);
      const dateStatus = hosxpDateStatus(state.hosxpFileInfo, state.hosxpCoveredFrom, state.hosxpCoveredTo, smartHosxpCoveredFrom(lastCoveredNow(), yIso), yIso, reconcileHoles(state.hosxpSpans, state.txs, state.reconcileAcks, Date.now()));
      if (dateStatus !== 'verified' && !state.hosxpDateConfirmed && !isResuming) { toast('ยังตัดยอดไม่ได้ — ยืนยันวันที่ของไฟล์ก่อน (ติ๊กยืนยันว่าไฟล์นี้เป็นของวันที่เลือกจริง)'); return; }
    }
    if (state.hosxpCoveredTo >= isoDate(Date.now())) { toast('ช่วงวันที่ต้องไม่รวมวันนี้ — ใส่แค่เมื่อวานหรือก่อนหน้านั้น (ของวันนี้ยังไม่ควรมีไฟล์มาตัดยอด)'); return; }
    // Re-attaching a file for a range that was ALREADY reconciled (a corrected/re-pulled export, or a
    // plain double attach): per med, only the part the file reports ABOVE what that range already took
    // is deducted — meds already deducted are never taken twice. See priorReconcileByMed.
    // Continuing an interrupted run needs it just as much: a corrected file that stopped half-way still has rows that an EARLIER file already took,
    // and the row that "failed" on a slow connection may in fact have been saved. What this run's own finished rows used up is taken off first.
    let priorByMed: Map<string, number>, crossing: ReconcileCoverage['crossing'];
    try { ({ byMed: priorByMed, crossing } = await fetchPriorReconcile(state.hosxpCoveredFrom, state.hosxpCoveredTo)); }
    catch (e) { toastErr(e, 'ตรวจประวัติการตัดยอดของช่วงวันที่นี้ไม่สำเร็จ — ยังไม่ตัดยอด (กันตัดซ้ำ) ลองใหม่อีกครั้ง'); return; }
    const idsBefore = priorIdsRef.current; // the screen asks the same question while this runs
    // Lines whose answer never came at the end of the last press: the server knows. They belong to this file's own result, or "ย้อนการตัดยอด" would leave them out.
    const own = state.hosxpKey && hosxpSent().key === state.hosxpKey ? hosxpSent() : null;
    if (own) {
      const open = Object.entries(own.rows).map(([i, x]) => [Number(i), x] as const), loose = new Map<string, number>();
      try {
        const answers = await Promise.all(open.map(([i, x]) => (appliedIdx.has(i) ? null : withTimeout(getDoc(txRef(x.id))))));
        open.forEach(([i, x], k) => {
          const t = answers[k]?.data() as Tx | undefined;
          if (!appliedIdx.has(i)) {
            if (!t || t.ts !== x.ts || t.by !== userName()) return;
            appliedIdx.add(i); isResuming = true;
            noteSent([{ i, took: { medId: asMedId(t.medId!), name: t.name, txId: x.id, ts: x.ts, deducted: Math.abs(t.qty), reported: t.reportedQty ?? Math.abs(t.qty), unit: t.unit, ...(t.reason === COUNTED_AFTER_REASON ? { counted: true as const } : {}) } }]);
          }
          const r = rows[i]?.match, m = r?.kind === 'exact' || r?.kind === 'fuzzy' ? meds.find((y) => y.id === r.medId) : undefined;
          if (m) loose.set(m.id, m.floor); // cut off before the lots on the shelf were brought in line
        });
        void (async () => { for (const part of inParts([...loose], ([id]) => id, LINES_PER_COMMIT)) await trimShelfLots(part.map(([id, after]) => ({ id, took: 0, after }))); })();
      } catch (e) { toastErr(e, 'ตรวจสิ่งที่ตัดไปแล้วไม่สำเร็จ — ยังไม่ตัดยอดต่อ ลองใหม่อีกครั้ง'); return; }
      patch({ hosxpAppliedRowIndexes: Array.from(appliedIdx) });
    }
    if (appliedIdx.size) priorByMed = priorLeftAfter(priorByMed, rows, appliedIdx);
    const deltaMode = priorByMed.size > 0;
    // What the days themselves say, from the files already in (not from "was something deducted today", which asked about every second file of a morning, and
    // not from the last covered day alone, which called a late file for a missed week a repeat): days shared with a file that reaches further cannot be told
    // apart and would be taken twice; the same days again take only what is new; a working day left out in between is said, and stays on the home screen.
    const shared = !isResuming && crossing.length ? crossingText(state.hosxpCoveredFrom, state.hosxpCoveredTo, crossing) : null;
    if (shared && !state.hosxpDateConfirmed && !(await confirmAsync(shared.title + '\n⚠ ' + shared.text + '\nต้องการตัดซ้ำจริงหรือไม่?'))) return;
    const dayNotes: string[] = [];
    if (shared) dayNotes.push('⚠ จะหักซ้ำ: ' + shared.text);
    if (deltaMode && !isResuming) dayNotes.push('ℹ วันเหล่านี้เคยตัดยอด HOSxP ไปแล้ว ' + nf(priorByMed.size) + ' รายการยา — ระบบจะตัดเฉพาะส่วนที่ไฟล์นี้มีมากกว่าเดิม ไม่ตัดซ้ำ');
    const lastCoveredTo = lastCoveredNow();
    const skippedDays = isResuming ? null : summarizeCoveredRange({ fromIso: state.hosxpCoveredFrom, toIso: state.hosxpCoveredTo, lastCoveredTo, yesterdayIso: isoDate(Date.now() - DAY) })?.skippedBefore;
    if (skippedDays && !queueRef.current.some((q) => q.door === 'hosxp')) dayNotes.push('⚠ ยังไม่มีไฟล์ของ ' + thRangeLabelIso(skippedDays.fromIso, skippedDays.toIso) + ' (' + nf(skippedDays.workdays) + ' วันทำการ) — แนบตามทีหลังได้ แอปจะเตือนไว้ที่หน้าหลัก');
    if (!state.hosxpFileInfo && dayNotes.length && !(await confirmAsync(dayNotes.join('\n') + '\nตัดยอดต่อไหม?'))) return; // a file gets these lines in its own question below
    // Wrong-day protection for an attached FILE: confirm, with the file's own facts side by side
    // with the covered range about to be deducted. Always asked for a file-sourced batch (not on a
    // resume — that is a continuation of an already-confirmed run); the message escalates when the
    // date the file states disagrees with the chosen range, or when this exact file (same
    // fingerprint) was already committed before. Legacy paste batches (no file info) are unchanged.
    // Plain-language read-back of what this import will deduct for ("ไฟล์นี้จะตัดของ 4–7 ธ.ค. 2569 · 4 วัน (2 วันทำการ)") plus the ways the range can be
    // wrong (shorter than what is outstanding, starting too late, overlapping) — asked on EVERY fresh import, file or pasted text.
    const rangeSummary = summarizeCoveredRange({ fromIso: state.hosxpCoveredFrom, toIso: state.hosxpCoveredTo, lastCoveredTo, yesterdayIso: isoDate(Date.now() - DAY) });
    const rangeReadback = '📅 จะตัดยอดของวันที่ ' + thRangeLabelIso(state.hosxpCoveredFrom, state.hosxpCoveredTo) + (rangeSummary ? ' · ' + rangeSummary.days + ' วัน (' + rangeSummary.workdays + ' วันทำการ)' : '');
    const rangeWarnings: string[] = [];
    // More files were picked with this one: what they hold is not "missing" yet.
    const moreWaiting = queueRef.current.some((q) => q.door === 'hosxp');
    if (rangeSummary?.shortOfYesterday && !moreWaiting) {
      const sy = rangeSummary.shortOfYesterday, own = state.hosxpFileInfo?.dateRange;
      const byItself = !!own && own.from === state.hosxpCoveredFrom && own.to === state.hosxpCoveredTo; // the file says so itself: nothing to widen
      rangeWarnings.push((byItself ? 'ℹ' : '⚠') + ' ยังเหลือ ' + sy.workdays + ' วันทำการที่ไม่ได้ตัด (' + thRangeLabelIso(sy.fromIso, sy.toIso) + ')'
        + (byItself ? ' — แนบไฟล์ของวันเหล่านั้นต่อจากไฟล์นี้' : sy.hasHoliday ? ' มีวันหยุดคั่น: ถ้าไฟล์นี้เป็นของช่วงวันหยุดยาวที่รวมวันเหล่านั้น ให้กลับไปขยาย "ถึงวันที่" ก่อน' : ''));
    }
    if (rangeSummary?.daysOffLeft && !moreWaiting) rangeWarnings.push('ℹ วันหยุด ' + thRangeLabelIso(rangeSummary.daysOffLeft.fromIso, rangeSummary.daysOffLeft.toIso) + ' ไม่อยู่ในไฟล์ใด — ถ้ามีการจ่ายยาในวันนั้น ให้ดึงรายงานให้คลุมวันหยุดด้วย');
    const fileInfo = state.hosxpFileInfo;
    const countedRows = new Set(rows.flatMap((r) => (r.qty > 0 && (r.match.kind === 'exact' || r.match.kind === 'fuzzy') ? [r.match.medId as string] : [])).filter((id) => countedAfterRange(meds.find((m) => m.id === id)?.lastCountTs, state.hosxpCoveredTo))).size;
    if (fileInfo && !isResuming) {
      const lines: string[] = [
        'ตัดยอดหน้างานจากไฟล์ "' + fileInfo.name + '" (' + nf(fileInfo.rowCount) + ' รายการ)',
        rangeReadback,
        ...dayNotes,
        ...rangeWarnings,
        ...hosxpReadWarnings(fileInfo).map((w) => '⚠ ' + w),
        ...(late?.length ? ['↺ ลงเติมย้อนหลังจาก substock ก่อนตัด ' + nf(late.length) + ' ตัว'] : []),
        ...(countedRows > 0 ? ['✓ นับหน้างานหลังช่วงนี้แล้ว ' + nf(countedRows) + ' ตัว — ไม่ตัดซ้ำ (เก็บจำนวนจ่ายไว้ในสถิติ)'] : []),
      ];
      const mismatch = !!fileInfo.dateRange && (fileInfo.dateRange.from !== state.hosxpCoveredFrom || fileInfo.dateRange.to !== state.hosxpCoveredTo);
      if (fileInfo.dateRange) {
        const fr = fileInfo.dateRange;
        const frLabel = fr.from === fr.to ? thDate(new Date(fr.from + 'T00:00:00+07:00').getTime()) : thDate(new Date(fr.from + 'T00:00:00+07:00').getTime()) + ' ถึง ' + thDate(new Date(fr.to + 'T00:00:00+07:00').getTime());
        if (mismatch) lines.push('⚠ วันที่ที่ไฟล์ระบุไว้เอง (' + frLabel + ') ไม่ตรงกับช่วงที่เลือกไว้ — ถ้าตัดผิดวัน ยอดหน้างานจะเพี้ยน');
      } else {
        lines.push(fileInfo.nameRange && fileInfo.nameRange.from === state.hosxpCoveredFrom && fileInfo.nameRange.to === state.hosxpCoveredTo ? 'ℹ ใช้วันที่จากชื่อไฟล์ — รายงานของ HOSxP ไม่ได้พิมพ์วันที่จ่ายไว้ในตัวไฟล์' : 'ℹ ไฟล์นี้ไม่ได้ระบุวันที่ไว้ในตัวไฟล์ — ตรวจสอบช่วงวันที่ด้านบนให้ตรงกับรายงานที่ดึงมาก่อน');
      }
      const dup = state.authLog
        .filter((e) => e.type === 'hosxp_day_report')
        .map((e) => ({ e, r: parseHosxpDayReport(e.note, e.ts) }))
        .find((x) => x.r && x.r.fingerprint === fileInfo.fingerprint);
      if (dup) lines.push('⚠ ไฟล์นี้เหมือนกับไฟล์ที่เคยตัดยอดไปแล้วเมื่อ ' + thDate(dup.e.ts) + ' (ของ ' + thRangeLabelIso(dup.r!.fromIso, dup.r!.toIso) + ') — น่าจะแนบซ้ำ');
      if (!(await confirmAsync(lines.join('\n') + '\nใช่ไหม?'))) return;
    }
    const span = (state.hosxpCoveredFrom + state.hosxpCoveredTo).replace(/\D/g, '');
    // Drugs the shelf is short of because a refill was never entered: book that refill first, so that the whole amount comes off the shelf and the substock figure
    // is right again (live data: 28 % of the lines were cut short, more than half of them with enough in the substock).
    let lateDone = 0;
    if (late?.length) {
      const add = Object.fromEntries(late.filter((x) => x.qty > 0).map((x) => [x.medId, x.qty]));
      const onShelf = (id: string) => stateForUpdateRef.current.floorLots.reduce((n, l) => n + (l.medId === id ? l.qty : 0), 0);
      const had = new Map(Object.keys(add).map((id) => [id, onShelf(id)]));
      if (!(await bookRefill({ row: (id) => 'l' + span + id.replace(/[^A-Za-z0-9]/g, '') + 'n' + (priorRowsRef.current.get(id) ?? 0), cart: add }))) return;
      lateDone = had.size;
      for (let i = 0; i < 20 && [...had].some(([id, n]) => onShelf(id) < n + add[id]!); i++) await new Promise((r) => setTimeout(r, 100)); // this device must know the new lots before the deduction draws on them
    }
    const key = state.hosxpKey ?? newKey(); if (!state.hosxpKey) patch({ hosxpKey: key });
    // Going on with a file that stopped halfway: what the first part deducted stays in the result, or "ย้อนการตัดยอด" would give back only the second part.
    const before1 = isResuming && state.reconcileResult?.todo && state.reconcileResult.from === state.hosxpCoveredFrom && state.reconcileResult.to === state.hosxpCoveredTo ? state.reconcileResult : null;
    hosxpSentRef.current = { key, rows: {}, done: own?.done.length ? own.done : before1?.entries ?? [] };
    const earlier = [...hosxpSentRef.current.done]; // before this press
    // The id of a row says which days, which drug and the how-manieth row it is. Two people deducting the same day at the same moment therefore reach for the
    // same id, and the second one finds the first one's row: checking what was deducted before starting cannot see a run that starts a second later.
    const rowsSoFar = new Map(priorRowsRef.current);
    const ownRows = new Map<string, number>();
    for (const i of appliedIdx) { const x = rows[i]?.match; if (x?.kind === 'exact' || x?.kind === 'fuzzy') ownRows.set(x.medId, (ownRows.get(x.medId) ?? 0) + 1); }
    for (const [id, n] of ownRows) rowsSoFar.set(id, Math.max(n, rowsSoFar.get(id) ?? 0));
    let applied = 0, skipped = 0, zeroQty = 0, alreadyDone = 0, cutUnits = 0, alreadyUnits = 0;
    const leftOut: import('../types').HosxpLeftOut[] = [];
    const resultEntries: import('../types').ReconcileResult['entries'] = [];
    const resultClamped: import('../types').ReconcileResult['clamped'] = [];
    const resultFileName = state.hosxpFileInfo?.name ?? null;
    const resultFrom = state.hosxpCoveredFrom, resultTo = state.hosxpCoveredTo;
    let raced: import('../types').ReconcileResult['raced'];
    const buildResult = (): import('../types').ReconcileResult => ({
      at: Date.now(), from: resultFrom, to: resultTo, fileName: resultFileName, ...(raced ? { raced } : {}), ...(lateDone ? { late: lateDone } : {}), applied, alreadyDone, zeroQty,
      skipped: inOrder(skippedAt), leftOut: inOrder(leftOut), units: { rows: rows.length, file: rows.reduce((n, r) => n + r.qty, 0), cut: cutUnits, already: alreadyUnits, left: inOrder(leftOut).reduce((n, r) => n + r.qty, 0) }, clamped: [...earlier.filter((e) => !e.counted && e.deducted < e.reported).map((e) => ({ name: e.name, reported: e.reported, deducted: e.deducted, unit: e.unit })), ...inOrder(resultClamped)], entries: [...earlier, ...inOrder(resultEntries)], undone: false,
    });
    /** The same, for a run that stopped: says how much of the file is still to be deducted. */
    const stoppedResult = (): import('../types').ReconcileResult => { const x = buildResult(), u = x.units!; return { ...x, todo: { rows: rows.length - applied - alreadyDone - zeroQty - x.leftOut!.length, units: u.file - u.cut - u.already - u.left } }; };
    patch({ reconcileProgress: { done: 0, total: rows.length }, reconcileResult: before1 });
    // Bug fix (debugging gap — real incident, 2026-10-30): a failure here used to surface as a
    // completely anonymous "ประมวลผลไม่สำเร็จ (permission-denied)" — on a ward tablet with no
    // DevTools console (see toastErr's own comment on this exact gap), there was no way for
    // either staff or whoever's troubleshooting with them to know WHICH drug in a 20-150+ line
    // file actually triggered it, turning every such report into a guessing game. Set the moment
    // a row's real-deduction transaction throws (see the per-row try/catch below); surfaced in
    // the outer catch's toast if still set when it fires.
    let failedMedName: string | null = null;
    // Bug fix (debugging gap — real incident, recurring 2026-10-30 even after the
    // get()-budget/write-coupling/concurrency mechanisms already found and fixed above):
    // failedMedName alone named WHICH drug's transaction threw, but not WHAT was actually being
    // written to it — on a repeat failure (confirmed live: Adenosine 3 mg/ml Vial, same drug,
    // twice, even with CHUNK_SIZE=1 above ruling out concurrency as the cause) there was still no
    // way to tell, from the toast alone, whether `before`/`after`/the reported qty themselves were
    // sane numbers or already corrupted before ever reaching Firestore — every retry without this
    // was another blind round trip through a screenshot instead of an actual answer. Captured
    // right alongside failedMedName, from the exact same local `before`/`after`/`r.qty` already in
    // scope at the point of failure, so the NEXT occurrence (if the mechanism still isn't fixed)
    // is diagnosable from the toast text itself, no DevTools and no extra round trip required.
    let failedDebug: string | null = null;
    const skippedAt: string[] = [];
    try {
      // About twenty lines share one commit. The web SDK sends commits one after another whatever is started side by side, so one commit per drug (and one more for
      // its lots) made an ordinary file take 25–77 seconds. A group the database refuses is sent again drug by drug, so one bad drug holds back only itself.
      const jobs: { i: number; r: (typeof rows)[number]; asked: number; m: Med; row: DocumentReference }[] = [];
      rows.forEach((r0, i) => {
        if (appliedIdx.has(i)) { applied++; cutUnits += r0.qty; return; } // landed in an earlier try of this same file: never sent again
        if (r0.qty <= 0) { zeroQty++; return; }
        let r = r0;
        // Delta mode: subtract what this med's same-range reconcile already took (shared across the med's rows).
        if (deltaMode && (r.match.kind === 'exact' || r.match.kind === 'fuzzy')) {
          const have = priorByMed.get(r.match.medId) || 0, consume = Math.min(have, r.qty);
          if (consume > 0) { priorByMed.set(r.match.medId, have - consume); alreadyUnits += consume; }
          if (consume >= r.qty) { alreadyDone++; appliedIdx.add(i); return; }
          r = { ...r, qty: r.qty - consume };
        }
        // Only 'exact' and 'fuzzy' (human-confirmed above) resolve to a single med — 'ambiguous' and 'none' never touch stock, so a bad name in the source file
        // can't silently deduct from the wrong drug or get dropped without anyone noticing.
        const medId = r.match.kind === 'exact' || r.match.kind === 'fuzzy' ? r.match.medId : null, m = medId ? meds.find((x) => x.id === medId) : null;
        if (!m) {
          // Switched-off / not-in-app drugs are skipped by design (ReconcileScreen shows them as "ข้ามอัตโนมัติ") — they must not
          // be logged as "จับคู่ไม่ได้", or the unmatched audit + "ยาที่หลุดบ่อย" panel would list the same IV fluids every day.
          const why = r.match.kind === 'none' ? autoSkipReason(meds, state.hosxpIgnoredNames, r.name) : null;
          leftOut[i] = { name: r.name, qty: r.qty, why: why ?? 'skipped' };
          if (!why) { skipped++; skippedAt[i] = r.name; }
          return;
        }
        const nth = rowsSoFar.get(m.id) ?? 0; rowsSoFar.set(m.id, nth + 1);
        jobs.push({ i, r, asked: r0.qty, m, row: txRef('h' + span + m.id.replace(/[^A-Za-z0-9]/g, '') + 'n' + nth) });
      });
      type Job = (typeof jobs)[number];
      type Took = { theirs: number; sentBefore: boolean; counted: boolean; deducted: number };
      let doneRows = rows.length - jobs.length, firstError: unknown = null, refusals = 0, offline = false;
      const pace = latestOnly(REDRAW_MS);
      const showDone = () => { pace.run('applied', () => patch({ hosxpAppliedRowIndexes: Array.from(appliedIdx) })); pace.run('progress', () => patch({ reconcileProgress: { done: doneRows, total: rows.length } })); }; // what each row did is kept at once by noteSent; this is for the screen
      showDone();
      /** Deducts these lines in one commit: shelf balance and ledger row together, always. */
      const cut = async (part: readonly Job[]): Promise<void> => {
        const ts = Date.now(), ids = [...new Set(part.map((j) => j.m.id))];
        noteSent(part.map((j) => ({ i: j.i, x: { id: j.row.id, ts } })));
        let took: Took[] = [], after = new Map<string, number>(), before = new Map<string, number>();
        try {
          await sendOnce(() => runTx(async (trx) => {
            const [medSnaps, rowSnaps] = await Promise.all([Promise.all(ids.map((id) => trx.get(medRef(id)))), Promise.all(part.map((j) => trx.get(j.row)))]);
            const live = new Map(ids.map((id, k) => [id as string, medSnaps[k]!.data() as { floor?: number; lastCountTs?: number } | undefined])), moved = new Set<MedId>();
            before = new Map(ids.map((id) => [id, live.get(id)?.floor ?? part.find((j) => j.m.id === id)!.m.floor])); after = new Map(before);
            took = part.map((j, k): Took => {
              const { m, r } = j, seen = rowSnaps[k]!;
              if (seen.exists()) {
                const t = seen.data() as { qty?: number; reason?: string; ts?: number; by?: string; reportedQty?: number };
                if (t.ts !== ts || t.by !== userName()) return { theirs: t.reportedQty ?? Math.abs(t.qty ?? 0), sentBefore: false, counted: false, deducted: 0 }; // another device is deducting the same days
                return { theirs: 0, sentBefore: true, counted: t.reason === COUNTED_AFTER_REASON, deducted: Math.abs(t.qty ?? 0) }; // the answer to an earlier try was lost, the deduction was not
              }
              // Counted on a later day than the file covers (typically the "นับ" button on this very screen, or a morning count before attaching yesterday's
              // file): what was dispensed had already left the shelf when it was counted — deducting again would wipe out the correct number.
              const have = after.get(m.id)!, counted = countedAfterRange(live.get(m.id)?.lastCountTs ?? m.lastCountTs, state.hosxpCoveredTo), deducted = counted ? 0 : Math.min(Math.max(0, have), r.qty);
              if (!counted) { after.set(m.id, Math.max(0, have - r.qty)); moved.add(m.id); }
              // `qty` is the REAL change of the shelf, never the file's number: scripts/check-stock-drift.mjs replays every row against the live balance. When the
              // shelf held less than was dispensed (or was counted since), `reportedQty` carries what HOSxP said, and the usage statistics read that one.
              trx.set(j.row, {
                type: 'reconcile_hosxp', name: m.name, medId: m.id, qty: deducted ? -deducted : 0, unit: m.unit,
                reason: counted ? COUNTED_AFTER_REASON : 'นำเข้าจากไฟล์ HOSxP',
                note: 'จ่ายจริง ' + nf(r.qty) + ' ' + m.unit + ' ตามไฟล์ HOSxP' + (j.asked !== r.qty ? ' (' + DELTA_NOTE + ' ' + nf(j.asked - r.qty) + ')' : '') + (r.match.kind === 'fuzzy' ? ' (จับคู่ชื่อแบบไม่ตรงเป๊ะ — ยืนยันโดยผู้ใช้แล้ว)' : ''),
                loc: 'floor', by: userName(), ts,
                // the days the medicine was dispensed on (Fri–Sun on a Monday), apart from `ts`, the moment it was deducted
                coveredFrom: state.hosxpCoveredFrom, coveredTo: state.hosxpCoveredTo,
                ...(deducted !== r.qty ? { reportedQty: r.qty } : {}),
              } satisfies Omit<import('../types').Tx, 'id'>);
              return { theirs: 0, sentBefore: false, counted, deducted };
            });
            for (const id of moved) trx.update(medRef(id), { floor: after.get(id)! });
          }), netWaiting);
        } catch (e) {
          // On a ward tablet the message on the screen is all anybody has: which drug, and the figures that were being written.
          if (ids.length === 1 || isLost(e)) { const j = part[0]!; failedMedName ??= j.m.name; failedDebug ??= 'medId=' + j.m.id + ' reportedQty=' + j.r.qty + ' floorBefore=' + (before.get(j.m.id) ?? 0) + ' floorAfter=' + (after.get(j.m.id) ?? 0); }
          throw e;
        }
        // Remembered (on the device as well) before anything else happens: whatever stops this run later, these lines are never deducted again.
        const notes: Parameters<typeof noteSent>[0][number][] = [];
        part.forEach((j, k) => {
          const t = took[k]!, { r, m } = j;
          if (t.theirs > 0) { notes.push({ i: j.i }); if (t.theirs < r.qty) { firstError ??= new Error('other-device'); return; } alreadyDone++; alreadyUnits += r.qty; appliedIdx.add(j.i); return; }
          applied++; cutUnits += r.qty; appliedIdx.add(j.i);
          notes.push({ i: j.i, took: resultEntries[j.i] = { medId: m.id, name: m.name, txId: j.row.id, ts, deducted: t.deducted, reported: r.qty, unit: m.unit, ...(t.counted ? { counted: true as const } : {}) } });
          if (!t.counted && t.deducted < r.qty) resultClamped[j.i] = { name: m.name, reported: r.qty, deducted: t.deducted, unit: m.unit };
        });
        noteSent(notes);
        const mine = part.filter((_, k) => !took[k]!.theirs);
        const drew = new Map<string, { id: string; qty: number }[]>();
        await trimShelfLots([...new Set(mine.map((j) => j.m.id))].map((id) => ({ id, after: after.get(id)!, took: part.reduce((n, j, k) => n + (j.m.id === id && !took[k]!.theirs && !took[k]!.counted && !took[k]!.sentBefore ? j.r.qty : 0), 0) })), drew);
        for (const j of mine) { const lots = drew.get(j.m.id), e = resultEntries[j.i]; if (lots && e && !e.counted) { e.lots = lots; drew.delete(j.m.id); } } // kept on the line itself: an undo knows where the units came from
        noteSent(mine.map((j) => ({ i: j.i })));
      };
      // A lost connection, or three drugs refused, is not about one drug: no new group starts. The groups on their way finish and are remembered.
      const stop = () => offline || refusals >= 3 || (firstError !== null && refusals === 0);
      const send = async (part: readonly Job[]): Promise<void> => {
        try { await cut(part); }
        catch (e) {
          const alone = inParts(part, (j) => j.m.id, 1);
          if (isLost(e) || alone.length === 1) { firstError ??= e; if (isLost(e)) offline = true; else refusals++; return; }
          for (const one of alone) { if (stop()) return; await send(one); }
          return;
        }
        doneRows += part.length; showDone();
      };
      const parts = inParts(jobs, (j) => j.m.id, LINES_PER_COMMIT);
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(4, parts.length) }, async () => { while (!stop() && next < parts.length) await send(parts[next++]!); }));
      pace.flush();
      if (firstError !== null) throw firstError;
      const skippedNames = inOrder(skippedAt), notes: Promise<unknown>[] = [];
      // Bug fix (efficiency): a name that fails to match keeps failing every single day until
      // someone notices and fixes it — but the only trace before this was a one-line toast that
      // vanished in a few seconds, with no record to come back to later. One audit entry per
      // run, listing every skipped raw name, lets ReconcileScreen's "ยาที่หลุดบ่อย" panel
      // aggregate across recent runs and surface the ones worth actually fixing, instead of the
      // same skip being a fresh surprise every morning. Format: a human-readable count line,
      // then the raw names on their own line joined by " | " (not ",", since a real drug name
      // can itself contain a comma — see labelName.ts's own notes on this exact formulary) so
      // the aggregator can split it back out reliably.
      if (skippedNames.length) {
        notes.push(logAudit({ type: 'hosxp_unmatched', note: 'จับคู่ไม่ได้ ' + skippedNames.length + ' รายการจากไฟล์ HOSxP\n' + skippedNames.join(' | ') }));
      }
      // Real-world request: "มีอะไรที่ต้องพัฒนาอีกครับเพื่อแอพแม่นยำเรื่องชื่อยา เพื่อไม่ให้หลุดยาใน
      // รพ.ที่มีในแอพ" — hosxpMissReasons() (selectors.ts) only ever runs live, pre-commit, against
      // whatever's still in state.hosxpRows — once this commit clears that below, the specific
      // REASON a med fell through (zero_qty/not_in_file/ambiguous) was gone for good, leaving only
      // a bare name in ReconcileScreen's "ยาที่หลุดบ่อย" panel (and only for a row that WAS in the
      // file but failed to match — the opposite direction from this). One audit entry per run,
      // same "aggregate across recent runs" convention as hosxp_unmatched just above, so a med
      // that keeps falling through for the SAME reason every time stays visible instead of being
      // a fresh surprise each morning. zero_qty is deliberately excluded — it's already correctly
      // explained as "not a problem" (the file resolved it, qty was just really 0), so persisting
      // it would just add noise to a panel meant to surface things worth actually fixing. Format:
      // a count line, then '[reasonKind] med name' entries joined by ' | ' (same separator
      // convention as hosxp_unmatched — a real drug name can contain a comma, never a ']').
      const missEntries = hosxpMissReasons(meds, rows).filter((e) => e.reason.kind !== 'zero_qty');
      if (missEntries.length) {
        notes.push(logAudit({
          type: 'hosxp_miss_reasons',
          note: 'ยาที่ปกติจ่ายแต่ไม่ถูกตัดยอดจากไฟล์นี้ ' + missEntries.length + ' รายการ\n'
            + missEntries.map((e) => '[' + e.reason.kind + '] ' + e.med.name).join(' | '),
        }));
      }
      // Per-day reasons for ReconcileScreen's month calendar — unlike hosxp_miss_reasons above this
      // keeps zero_qty (the file said 0: nothing dispensed that day, a legitimate explanation) and
      // records the covered range, so each calendar day can later say exactly why a med got no cut.
      const allMissEntries = hosxpMissReasons(meds, rows);
      const leftRows = inOrder(leftOut);
      if (allMissEntries.length || leftRows.length || state.hosxpFileInfo) {
        notes.push(logAudit({
          type: 'hosxp_day_report',
          note: 'ตัดยอด HOSxP ' + state.hosxpCoveredFrom + '..' + state.hosxpCoveredTo + ' · ยาปกติจ่ายแต่ไม่ถูกตัด ' + allMissEntries.length + ' รายการ · ชื่อในไฟล์จับคู่ไม่ได้ ' + skippedNames.length + ' รายการ\n'
            + state.hosxpCoveredFrom + '..' + state.hosxpCoveredTo + '\n'
            + allMissEntries.map((e) => '[' + e.reason.kind + '] ' + e.med.name).join(' | ') + '\n'
            + skippedNames.join(' | ') + '\n'
            + (state.hosxpFileInfo?.fingerprint ?? '') + '\n'
            + leftOutNote(leftRows),
        }));
      }
      // Two devices, two files that share a day but not all of them, at the same moment: neither found the other when it looked, and their rows have different ids.
      // It cannot be prevented without a lock, but whoever finishes last can see it, say so, and offer the undo while the file is still at hand.
      const mineNow = inOrder(resultEntries).concat(earlier), began = isResuming && earlier.length ? Math.min(...earlier.map((e) => e.ts ?? Infinity)) : Infinity;
      if (mineNow.length) notes.push(withTimeout(fetchTxsCoveringSince(resultFrom, resultTo), 8000).then((snap) => {
        const now = snap.docs.map((d) => ({ ...(d.data() as object), id: d.id }) as Tx), found = racedFiles(now, new Set(idsBefore.filter(([, ts]) => ts < began).map(([id]) => id)), resultFrom, resultTo, new Set(mineNow.map((e) => e.medId)));
        if (found.files.length) raced = found;
      }).catch((e) => console.error('overlap check after the deduction failed', e)));
      await Promise.all(notes); // together: each was a round trip of its own
      patch({ hosxpRows: null, hosxpText: '', hosxpConfirmFuzzy: false, hosxpCoveredFrom: '', hosxpCoveredTo: '', hosxpAppliedRowIndexes: [], hosxpFileInfo: null, hosxpDateConfirmed: false, reconcileProgress: null, reconcileResult: buildResult() });
      hosxpSentRef.current = null; writeDraft('hosxp-sent', auth.currentUser?.uid, null);
      // Rows with qty <= 0 were previously silently dropped from this summary entirely —
      // applied + skipped could undercount rows.length with no explanation, which reads as
      // a miscount when a pharmacist checks the math. Named separately from "จับคู่ไม่ได้"
      // since it's a different reason (nothing to deduct, not a matching failure).
      if (raced) hapticError(); else if (applied > 0) hapticSuccess();
      toast(
        (raced ? '⚠ มีวันที่ถูกหักซ้ำจากอีกเครื่อง — ดูในสรุปผล · ' : '') + 'ตัดยอดแล้ว ' + applied + ' รายการ'
        + (skipped ? ' · ข้าม ' + skipped + ' รายการที่จับคู่ไม่ได้' : '')
        + (alreadyDone ? ' · ' + alreadyDone + ' รายการเคยตัดครบแล้ว (ไม่ตัดซ้ำ)' : '')
      );
      // Real-world request: "อยากให้รันอัตโนมัติหลักจากแนบไฟล์การใช้ยาจาก hosxp" (ตามด้วย "ให้ admin
      // และเภสัชกรเป็นคนตัดยอด") — fire-and-forget, AFTER the toast above (never delays the
      // person's own "เสร็จแล้ว" feedback) and sequential, not parallel (both batch-write the same
      // `meds` docs; running them one after another avoids two independent batches racing on the
      // same documents). See recomputeUsageStats()/analyzeWeekdayUsage()'s own doc comments for
      // why `silent` is safe to fire unconditionally here regardless of who's signed in — their
      // own `canRecomputeUsageStats` gate (admin or pharm — the two roles who actually perform a
      // reconcile) covers the permission check; a tech-performed reconcile still just no-ops, same
      // as always, with the nightly scheduled job still catching it up.
      if (applied > 0) {
        void saves.quiet(QUIET_MS).then(() => recomputeUsageStats({ silent: true }))
          .then(() => analyzeWeekdayUsage({ silent: true }))
          .catch((e) => console.error('Auto recompute after HOSxP reconcile failed:', e));
      }
    } catch (e) {
      // A failure partway through leaves earlier rows in this same loop already committed —
      // same partial-progress behavior as before this change, just now also reachable via a
      // timeout instead of only a hard Firestore error. `applied` still reflects how many
      // rows actually landed, worth telling the person rather than implying nothing happened.
      if (failedDebug) console.error('commitReconcile failure debug:', failedDebug);
      const got = inOrder(resultEntries).length + earlier.length > 0;
      patch({ reconcileProgress: null, ...(got ? { reconcileResult: stoppedResult() } : {}) });
      if ((e as Error | null)?.message === 'other-device') { hapticError(); toast('อีกเครื่องกำลังตัดยอดของวันเดียวกันอยู่ — รอให้เครื่องนั้นเสร็จ แล้วกดตัดยอดอีกครั้ง แอปจะตัดเฉพาะส่วนที่ยังขาด ไม่ตัดซ้ำ'); return; }
      if (got && isLost(e)) { console.error(e); hapticError(); toast('เน็ตหลุด — ตัดยอดไปแล้ว ' + nf(applied) + ' จาก ' + nf(rows.length) + ' รายการ ที่เหลือยังไม่ได้ตัด'); return; }
      toastErr(e, 'ประมวลผลไม่สำเร็จ' + (failedMedName ? ' (ยา: ' + failedMedName + ')' : '') + (applied > 0 ? ' — ตัดยอดไปแล้ว ' + applied + ' รายการก่อนเกิดปัญหา ตรวจสอบก่อนลองใหม่' : ' ลองใหม่อีกครั้ง') + (failedDebug ? ' [' + failedDebug + ']' : ''));
    }
  }), [state.hosxpKey, state.reconcileResult, netWaiting, state.hosxpRows, state.hosxpConfirmFuzzy, state.hosxpCoveredFrom, state.hosxpCoveredTo, state.hosxpAppliedRowIndexes, state.hosxpFileInfo, state.hosxpDateConfirmed, state.hosxpIgnoredNames, state.meds, state.txs, state.authLog, state.lastReconcileFetched, state.hosxpSpans, state.reconcileAcks, fetchPriorReconcile, runTx, userName, logAudit, toast, toastErr, patch, guardOnce, confirmAsync, recomputeUsageStats, analyzeWeekdayUsage]);

  // Real-world request: "ป้องกันการหลุดยาที่มีในระบบแต่ไม่ได้ถูกตัดจำนวนยา และป้องกันการหลุดวันที่
  // ยังไม่ได้แนบไฟล์" — ReconcileScreen's own notDeductedLatestDay only ever checks the single
  // MOST RECENT day that happens to have any reconcile_hosxp tx at all, so a day skipped entirely
  // (the file never attached — the exact failure mode being asked about) just silently becomes
  // invisible the moment the next day's file IS attached; nothing before this ever looked
  // backward over a whole window. Scans the last `days` calendar days (today excluded — still in
  // progress, not a real gap yet) and flags each one as either 'missing' (zero reconcile_hosxp tx
  // that day — the file was never attached) or 'partial' (reconciled, but a drug that normally
  // moves every day — active && used30 > 0 — got no deduction that day, same risk
  // notDeductedLatestDay already names, just checked across the whole window instead of only the
  // latest day).
  //
  // Real-world explanation: "วันเสาร์อาทิตย์ที่เป็นวันหยุดราชการ...โดยปกติจะไม่มีการตัดยอด ถ้า Admin
  // ไม่ได้อยู่เวรเสาร์อาทิตย์...จะตัดยอดอีกทีเช้าวันจันทร์" — this hospital routinely has NO HOSxP
  // reconcile at all on Sat/Sun (same assumption analyzeWeekdayUsage()/scripts/recompute-usage-
  // stats.mjs already make — "this hospital never reconciles on a weekend"), so every weekend day
  // used to show up here as a false 'missing' flag, every single week, with no way to ever clear
  // (the 7-day window always contains 2 of them) — permanent noise drowning out a genuine weekday
  // gap, and the all-clear message below could never actually show. Skips Sun(0)/Sat(6) entirely
  // from this scan, same as that existing precedent — a weekend day that DOES happen to carry a
  // real reconcile (an on-duty admin that particular weekend) still isn't penalized either way,
  // since it's simply never looked at here, not forced into either bucket.
  //
  // Deliberately queries Firestore directly (queryTxsByDateRange) rather than reading
  // state.txs — that's the realtime cache capped to the 300 most-recent rows across ALL tx
  // types (see fetchExecTxsThisMonth's own comment on this exact cap), and a single busy
  // reconcile day alone can be 50-150+ rows; relying on it here could make a week-old gap
  // invisible long before this function's own lookback window even started. Bounded to
  // `days` + a 1-day pad, same `ts`-range-bounded-but-type-unfiltered shape recomputeUsageStats/
  // analyzeWeekdayUsage now also use (see those functions' own comments) — this runs every time
  // ReconcileScreen mounts, not just on an explicit admin action, so it stays cheap by design.
  const fetchReconcileGaps = useCallback(async (days: number): Promise<ReconcileGapDay[]> => {
    const todayIso = isoDate(Date.now());
    const from = Date.now() - (days + 1) * DAY;
    const deductedByDay = collectDeductedByDay((await withTimeout(loadTxRows(from), 45000)).map((r) => ({ data: () => r })));
    // isRegularlyDispensed() (selectors.ts) — not the old plain `used30 > 0` — see its own doc
    // comment for why: a drug genuinely kept for rare emergency use (refer-back cases from
    // รพ.ยะลา, say) has used30 > 0 from one real dispense a month but was never actually
    // "expected to move today," and used to flood this exact panel with 100+ false positives a
    // day, burying the genuine name-mismatch problems it exists to surface.
    const regularMeds = state.meds.filter((m) => m.active && isRegularlyDispensed(m));
    const result: ReconcileGapDay[] = [];
    for (let i = 1; i <= days; i++) {
      const ts = Date.now() - i * DAY;
      const dateIso = isoDate(ts);
      if (dateIso === todayIso) continue;
      if (!isWorkingDay(dateIso)) continue; // Sat/Sun or a national holiday — this hospital never reconciles on those; the next file covers them
      const deducted = deductedByDay.get(dateIso);
      if (!deducted) {
        if (state.reconcileAcks.some((a) => a.iso === dateIso)) continue; // an admin marked it as already reconciled (file saved under a wrong date)
        result.push({ dateIso, kind: 'missing' });
        continue;
      }
      const missingMeds = regularMeds.filter((m) => !deducted.has(m.id));
      // Flag a reconciled day unless its file demonstrably looks complete (same test the calendar uses). A few regularly-dispensed drugs with no row
      // is normal — flagging every such day buried the real problems (and the list could never read "all clear").
      if (missingMeds.length) {
        const others = dedupeConsecutiveCounts([...deductedByDay.entries()].filter(([k]) => k !== dateIso && k !== todayIso).sort(([a], [b]) => a.localeCompare(b)).map(([, set]) => set.size));
        const verdict = assessFileCompleteness({ deductedCount: deducted.size, actualAbsent: missingMeds.length, regularMeds, recentDeductedCounts: others }).verdict;
        if (verdict !== 'complete') result.push({ dateIso, kind: 'partial', missingMeds });
      }
    }
    return result.sort((a, b) => b.dateIso.localeCompare(a.dateIso));
  }, [state.meds, state.reconcileAcks]);

  // Calendar view of the same data: every day of one month, with WHY a regularly-dispensed med
  // got no deduction where that's known (parsed from the 'hosxp_day_report' audit entries
  // commitReconcile writes — state.authLog is capped at the newest 300, so a very old month may
  // show 'unknown' for reasons whose run has rolled out of that window). Reads Firestore directly
  // for the month's txs (+1 day pad each side for timezone safety), never state.txs (capped 300).
  const fetchReconcileMonth = useCallback(async (monthIso: string): Promise<ReconcileMonthDay[]> => {
    const [y, mo] = monthIso.split('-').map(Number);
    // 30 days of lead-in: the days before this month are the baseline for "is this day's file a normal size"
    const from = new Date(y, mo - 1, 1).getTime() - 30 * DAY;
    const to = Math.min(Date.now(), new Date(y, mo, 1).getTime() + DAY);
    const snap = { docs: (await withTimeout(loadTxRows(from, to), 45000)).map((r) => ({ data: () => r })) };
    const reports = state.authLog
      .filter((e) => e.type === 'hosxp_day_report')
      .map((e) => parseHosxpDayReport(e.note, e.ts))
      .filter((r): r is NonNullable<typeof r> => !!r);
    return buildReconcileMonth({
      monthIso,
      todayIso: isoDate(Date.now()),
      deductedByDay: collectDeductedByDay(snap.docs),
      regularMeds: state.meds.filter((m) => m.active && isRegularlyDispensed(m)),
      reports,
      acks: state.reconcileAcks,
    });
  }, [state.meds, state.authLog, state.reconcileAcks]);

  // ---------- qr ----------
  const openScanSearch = useCallback((purpose: string) => patch({ qrOpen: true, qrManualOpen: false, qrCode: '', qrManualReason: '', qrPurpose: purpose }), [patch]);
  const closeQr = useCallback(() => patch({ qrOpen: false, qrManualOpen: false }), [patch]);
  const qrManual = useCallback(() => patch((st) => ({ qrManualOpen: !st.qrManualOpen })), [patch]);
  const setQrCode = useCallback((v: string) => patch({ qrCode: v }), [patch]);
  const setQrManualReason = useCallback((v: string) => patch({ qrManualReason: v }), [patch]);

  // ---------- one-scan-at-a-time transfer confirm (ScanConfirmSheet.tsx) ----------
  // The cart quantity itself is already live via setCartQty while this sheet is open — these
  // two just decide what happens to it, and whether the camera reopens for the next item.
  const confirmScanAndNext = useCallback(() => {
    patch({ scanConfirmMedId: null, qrOpen: true, qrCode: '', qrManualOpen: false, qrManualReason: '', qrPurpose: 'transfer' });
  }, [patch]);
  const confirmScanAndStop = useCallback(() => {
    patch({ scanConfirmMedId: null });
  }, [patch]);
  const cancelScanConfirm = useCallback((medId: MedId) => {
    // Restore the cart quantity to what it was right before THIS scan, not always 0 — see
    // lastScanConfirm's doc comment. Falls back to 0 only if the ref doesn't match (shouldn't
    // happen in practice — cancelScanConfirm only ever fires for the med the sheet is currently
    // showing, which is always the med lastScanConfirm was just set for).
    const prev = lastScanConfirm.current;
    setCartQty(medId, String(prev && prev.medId === medId ? prev.prevQty : 0));
    patch({ scanConfirmMedId: null });
  }, [patch, setCartQty]);

  /** Resolves a scanned/typed code against a specific med/lot label — the label a real
   * printed QR encodes must exist in the current data, or this reports "not found" instead
   * of pretending. Location labels (loc) don't map to one med, so they're resolved by the
   * caller (picks the neediest med in that bin). */
  const resolveMed = useCallback((p: { t: 'med' | 'lot' | 'loc'; id: string }): Med | null => {
    if (p.t === 'med') return state.meds.find((m) => m.code === p.id) || null;
    if (p.t === 'lot') {
      const l = state.lots.find((x) => x.code === p.id);
      return l ? state.meds.find((m) => m.id === l.medId) || null : null;
    }
    return null;
  }, [state.meds, state.lots]);

  const qrDecodedImpl = useCallback((raw: string, manual = false) => {
    const payload = parseQr(raw);
    if (!payload) { toast('อ่าน QR ไม่ได้ — รูปแบบรหัสไม่ถูกต้อง'); return; }
    const purpose = state.qrPurpose;

    if (purpose === 'receive' || purpose === 'transfer' || purpose === 'sheet') {
      let med: Med | null = null;
      if (payload.t === 'loc') {
        const bin = payload.id.replace(/^LOC-/, '');
        // A shared med (see isSharedMed) has TWO shelf codes — bin (OPD) and binIpd (IPD) —
        // so scanning the physical shelf label on the IPD side must still resolve it, not
        // just the OPD one it happens to be stored under. A receive scan also needs to match
        // binSub: the new "ฉลากตู้เย็น" location labels (printLabels' locScope 'fridge'
        // branch) print bare location QRs for the pharmacy's own cold-storage fridges ahead of
        // any med being assigned yet — same pre-print-the-position idea as the floor LOCS
        // sheet — and a vaccine/cold-drug's storage position lives in binSub, not bin/binIpd
        // (their รับเข้า credits substock/storage, same as any other drug's binSub rack).
        // Transfer purpose stays bin/binIpd-only: it's always resolving a FLOOR position.
        const pool = state.meds.filter((m) => m.active && (m.bin === bin || m.binIpd === bin || ((purpose === 'receive' || purpose === 'sheet') && m.binSub === bin)));
        // Bug fix: the "which one's actually running low" tie-breaker for a shared bin code
        // used subQty<parSub unconditionally for a receive scan — always false for a noSubstock
        // med (no lots, subQty always 0), so two noSubstock meds sharing one fridge binSub code
        // (e.g. two vaccines both stored in FR-VAC1) could never be told apart by need; it fell
        // through to pool[0], an arbitrary first match that might not be the drug actually being
        // received. A noSubstock med's real "running low" signal is its floor level, same check
        // transfer purpose already uses.
        med = pool.find((m) => {
          if (purpose !== 'receive') return m.floor < shelfMinOf(m);
          return usesSubstock(m) ? subQty(state, m.id) < m.parSub : m.floor < shelfMinOf(m);
        }) || pool[0] || null;
        if (!med) { toast('ไม่พบยาที่ผูกกับชั้น ' + bin + ' ในระบบ'); return; }
      } else {
        // A substock shelf-strip label (bin set to binSub — see printLabels' locScope 'sub'
        // branch) encodes a real 'med' QR just like a floor label does, so it resolves here
        // too without any special-casing: no separate location-scan path is needed since each
        // substock rack position already belongs to exactly one known drug.
        med = resolveMed(payload);
        if (!med) { toast('ไม่พบรายการนี้ในระบบ — QR อาจมาจากฉลากรุ่นเก่า ลองพิมพ์ฉลากใหม่'); return; }
        // Bug fix (real incident risk, found auditing "หน้างานจริง" use): resolveMed() has no
        // `.active` filter of its own (viewMed's own use of it, below, legitimately needs to find
        // an INACTIVE med too — e.g. looking one up in order to reactivate it), but receiving/
        // transferring real stock must never silently land on one. `toggleMedActive` only flips
        // the flag — it never touches floor/substock lot quantities — so a med deactivated while
        // real stock still sits on the shelf (an ordinary admin action: discontinuing a drug, a
        // data-entry correction) keeps that stock in the database, hidden from every active-
        // filtered screen (MedsScreen's default list, HomeScreen's "ต้องเติมหน้างาน", ReportScreen).
        // The physical QR label doesn't disappear when the med is deactivated — scanning it here
        // used to silently accept it, adding/moving real stock into a med that's now invisible
        // system-wide.
        if (!med.active) { toast(med.name + ' ถูกปิดใช้งานแล้ว — ติดต่อแอดมินก่อนรับ/เติมยานี้'); return; }
      }
      if (manual && purpose) logAudit({ type: 'qr_manual', note: 'กรอกรหัส QR ด้วยมือแทนการสแกน (' + med.name + ') — เหตุผล: ' + (state.qrManualReason.trim() || 'ไม่ระบุ') });
      if (purpose === 'sheet') { // "ลงตามใบ": opens that drug's line. Its own label in hand is also what a high-alert drug asks for; the label of a shelf is not.
        const id = med.id, proved = med.had && payload.t !== 'loc', bin = payload.id.replace(/^LOC-/, '');
        const ids = payload.t !== 'loc' ? [id as string] : state.meds.filter((m) => m.active && (m.bin === bin || m.binIpd === bin || m.binSub === bin)).map((m) => m.id as string);
        hapticSuccess();
        patch((st) => ({ qrOpen: false, qrManualOpen: false, qrCode: '', qrManualReason: '', sheetScan: { ids, at: Date.now() }, hadOk: proved ? { ...st.hadOk, [id]: true } : st.hadOk }));
      } else if (purpose === 'receive') {
        // Receiving still needs a lot no./expiry/qty typed in by hand per item (nothing on a
        // shelf label can supply those), so there's no way around closing the scanner and
        // switching to that form — same as before.
        pickRecvMed(med.id);
        hapticSuccess();
        toast('สแกนพบ ' + med.name + ' ที่ substock — กรอก lot วันหมดอายุ และจำนวนที่รับ');
        patch({ qrOpen: false, qrManualOpen: false, qrCode: '', qrManualReason: '' });
      } else {
        // Marked as short: what the substock still has may go up (the sheet that opens says it is short); with none there, say why instead of opening it.
        if (isOnStockHold(med) && subQty(state, med.id) <= 0) {
          toast(med.name + ' เป็นยาขาดชั่วคราว และ substock หมด — ไม่มีให้เติม');
          return;
        }
        // Real-world request: reverted from "camera stays open, silently keeps bumping every
        // scan" (this branch's own prior speed-focused fix) back to one-scan-at-a-time with an
        // explicit confirm step — see ScanConfirmSheet.tsx. Scanning a whole shelf run with no
        // per-item confirmation left genuine doubt about whether an item had actually been
        // added yet, and what quantity landed on it. Closing the camera and showing exactly
        // what's about to go in the cart, with an editable quantity and an explicit "ยืนยัน",
        // removes that ambiguity — slower per item, but that's the actual trade-off asked for.
        // Debounce window shortened from the old 4s to 3s: still needs to absorb a stray
        // duplicate decode right as the camera closes and reopens for "สแกนตัวต่อไป" (a slower
        // device's camera can take a couple seconds to reinitialize and get its first decode
        // while still pointed at the same label), just not the full 4s "still holding the phone
        // on this label" window from when the camera stayed open continuously.
        const now = Date.now();
        const isRepeat = lastScanBump.current?.medId === med.id && now - lastScanBump.current.ts < 3000;
        lastScanBump.current = { medId: med.id, ts: now };
        // Snapshot the cart quantity as it stood right before this scan — see lastScanConfirm's
        // doc comment — so cancelScanConfirm() can undo exactly this scan's effect (nothing, if
        // debounced) instead of always zeroing the whole med.
        lastScanConfirm.current = { medId: med.id, prevQty: state.cart[med.id] || 0 };
        if (!isRepeat) bump(med.id, 1, { step: true }); // one box, like + on the card: the sheet saves with one press, and nobody carries the whole shortfall in one hand
        hapticSuccess();
        // Real-world request: "เติมยา HAD ไม่ต้องสแกน QR ซ้ำก่อนครับ" — TConfirmScreen's own
        // high-alert re-scan step (hadPending/startHadScan above) exists to prove "the physical
        // drug actually in hand right now really is this high-alert med" before it gets
        // dispensed — but scanning THIS med's own QR code to add it to the cart just now already
        // proved exactly that (the scanner only accepted it because the decoded code matched
        // this med). Asking for a second scan of the same physical item is a pure duplicate, not
        // an extra safety check — set hadOk here too so a HAD med added by scanning never hits
        // that redundant prompt. A HAD med added by SEARCH/TAP instead (no physical scan ever
        // happened) still has to go through it on TConfirmScreen, same as before — only the
        // already-scanned case skips it.
        // Only the drug's own label proves which drug is in hand. A shelf's label lets the APP choose one of the drugs kept there, so a high-alert drug still asks for its own.
        if (med.had && payload.t !== 'loc') setState((st) => ({ ...st, hadOk: { ...st.hadOk, [med.id]: true } }));
        patch({ qrOpen: false, qrCode: '', qrManualOpen: false, qrManualReason: '', scanConfirmMedId: med.id });
      }
      return;
    }

    if (purpose === 'viewMed') {
      if (payload.t === 'loc') { toast('QR นี้เป็นตำแหน่งชั้นวาง ไม่ใช่ตัวยา — สแกนที่ฉลากตัวยาแทน'); return; }
      const med = resolveMed(payload);
      if (!med) { toast('ไม่พบรายการนี้ในระบบ — QR อาจมาจากฉลากรุ่นเก่า ลองพิมพ์ฉลากใหม่'); return; }
      // Opens the one-drug overview (stock, lots, expiry, history, shortcuts) for everyone — the old jump to จัดการรายการยา showed only master data and was admin-oriented.
      patch({ qrOpen: false, qrManualOpen: false, qrCode: '', qrManualReason: '', lookupMedId: med.id });
      return;
    }

    // forcing function: qrPurpose holds the exact medId that must be scanned
    const target = state.meds.find((m) => m.id === purpose);
    if (target) {
      if (payload.t === 'med' && payload.id === target.code) {
        if (manual) logAudit({ type: 'qr_manual', note: 'กรอกรหัส QR ด้วยมือแทนการสแกนสำหรับยา high alert ' + target.name + ' — เหตุผล: ' + (state.qrManualReason.trim() || 'ไม่ระบุ') });
        setState((st) => ({ ...st, qrOpen: false, qrManualOpen: false, qrCode: '', qrManualReason: '', hadOk: { ...st.hadOk, [purpose as string]: true } }));
        toast('ยืนยัน QR สำเร็จ — ทำรายการ high alert ต่อได้');
      } else {
        toast('QR ไม่ตรงกับ "' + target.name + '" — สแกนฉลากที่ตัวยาให้ตรงรายการ');
      }
      return;
    }

    toast('อ่าน QR ได้ แต่ไม่พบรายการที่ต้องยืนยันในหน้านี้');
  }, [state, toast, resolveMed, pickRecvMed, bump, patch, logAudit]);

  // Stable identity — <QrScanner> keeps its camera stream open across re-renders (toasts,
  // cart edits, etc.) by depending on this ref-backed wrapper instead of qrDecodedImpl directly.
  const qrDecodedRef = useRef(qrDecodedImpl);
  qrDecodedRef.current = qrDecodedImpl;
  const qrDecoded = useCallback((raw: string, manual = false) => qrDecodedRef.current(raw, manual), []);

  const startHadScan = useCallback((medId: MedId) => patch({ qrOpen: true, qrManualOpen: false, qrCode: '', qrManualReason: '', qrPurpose: medId }), [patch]);

  // ---------- done ----------
  const doneAgain = useCallback(() => go(state.doneKind === 'transfer' ? 'transfer' : 'receive'), [go, state.doneKind]);

  // ---------- admin ----------
  const setAdminTab = useCallback((t: AppState['adminTab']) => patch({ adminTab: t }), [patch]);
  const setAuditFilter = useCallback((f: AppState['auditFilter']) => patch({ auditFilter: f }), [patch]);

  // Bug fix (race — could zero out all admins): the last-active-admin guard used to count
  // from state.users (the onSnapshot cache). Two admins each demoting/disabling the OTHER at
  // nearly the same moment both read "2 active admins" from their own stale cache, both pass
  // the <=1 check, and both writes succeed independently — 0 active admins left, recoverable
  // only via the Firebase console. Firestore transactions retry automatically when a document
  // they READ changes before they commit — so re-reading every admin's live active state
  // (including the one under a concurrent write) inside the same transaction as this write
  // closes the race: whichever of the two transactions commits second gets forced to retry
  // against the first one's already-written result, and its recount then correctly blocks it.
  const lastAdminGuardedWrite = useCallback(async (targetId: string, apply: (trx: Transaction, live: { role: Role; active: boolean }) => boolean | void) => {
    const adminIds = (await getDocs(queryAdminUsers())).docs.map((d) => d.id);
    await runTx(async (trx) => {
      const targetSnap = await trx.get(userRef(targetId));
      const targetData = targetSnap.data() as { role?: Role; active?: boolean } | undefined;
      if (!targetData) throw new Error('not-found');
      const live = { role: (targetData.role ?? 'tech') as Role, active: !!targetData.active };
      // Real bug (reported: "เปลี่ยนบทบาทไม่สำเร็จ (invalid-argument)" on every attempt to demote or disable another Admin): Firestore requires ALL reads of a
      // transaction to come BEFORE its first write, but `apply` writes the target and THEN this function re-reads the other admins to recount — so any
      // change that reduces the admin count was rejected by the SDK itself. The callers' writes are therefore buffered here and only flushed after the
      // recount (writes of a non-reducing change flush right away, same as before).
      const queued: Array<() => void> = [];
      const buffered = {
        get: trx.get.bind(trx),
        update: (...a: unknown[]) => { queued.push(() => (trx.update as (...x: unknown[]) => unknown)(...a)); return buffered; },
        set: (...a: unknown[]) => { queued.push(() => (trx.set as (...x: unknown[]) => unknown)(...a)); return buffered; },
        delete: (...a: unknown[]) => { queued.push(() => (trx.delete as (...x: unknown[]) => unknown)(...a)); return buffered; },
      } as unknown as Transaction;
      const reducesAdmins = apply(buffered, live);
      if (reducesAdmins) {
        // Bug fix: `adminIds` (the list of WHO to re-check) is still a plain getDocs query run
        // outside this transaction, so it can be stale by commit time — but the fix isn't
        // re-querying that list live too (Firestore transactions can't run a live query against
        // a moving result set the way they can re-GET a specific doc). It's that this loop used
        // to only re-check `active` on each of those ids, not `role` — so an admin who got
        // demoted (role changed away from 'admin') in the gap between the query above and this
        // transaction, but is still active:true, was still counted as one of the ≥2 admins
        // needed to allow THIS demotion. Re-checking role here closes that half of the race the
        // same way the active re-check closes the other half; the id-list staleness itself only
        // ever causes under-counting (an admin promoted in that same gap gets missed), which
        // fails safe by blocking a demotion rather than allowing one it shouldn't.
        let activeAdmins = 0;
        for (const aid of adminIds) {
          if (aid === targetId) { if (live.active && live.role === 'admin') activeAdmins++; continue; }
          const s = await trx.get(userRef(aid));
          const sd = s.data() as { role?: Role; active?: boolean } | undefined;
          if (sd?.active && sd?.role === 'admin') activeAdmins++;
        }
        if (activeAdmins <= 1) throw new Error('last-admin');
      }
      for (const w of queued) w();
    });
  }, [runTx]);

  const setUserRole = useCallback(async (id: string, role: Role) => {
    // Bug fix: every other privileged mutation in this file (addMed, updateMedFull,
    // mergeWardMeds, applyAllSuggested, ...) checks a role gate before doing anything — this
    // one and toggleUserActive below didn't, relying only on AdminScreen hiding their buttons
    // and firestore.rules blocking the write server-side. Both still hold, but a client-side
    // guard here matches the app's own defense-in-depth pattern and fails with a clear message
    // instead of a round-trip to Firestore that firestore.rules then silently rejects.
    if (state.role !== 'admin') return;
    const u = state.users.find((x) => x.id === id);
    if (!u || u.role === role) return;
    if (id === state.myUid && !(await confirmAsync('คุณกำลังจะเปลี่ยนบทบาทของตัวเอง จาก ' + roleLabelFor(u.role) + ' เป็น ' + roleLabelFor(role) + ' — ยืนยันหรือไม่?'))) return;
    // Granting or taking away Admin on SOMEONE ELSE's account is the most consequential thing on this screen (an Admin can manage every account, edit the
    // formulary and reset data) — name the person and the change before doing it.
    if (id !== state.myUid && (role === 'admin' || u.role === 'admin') && !(await confirmAsync(
      role === 'admin'
        ? 'ให้สิทธิ์ Admin แก่ ' + u.name + ' (@' + u.username + ')?\nAdmin จัดการบัญชีผู้ใช้ทุกคน แก้ไขข้อมูลยา และตั้งค่าระบบได้ทั้งหมด'
        : 'ถอนสิทธิ์ Admin ของ ' + u.name + ' (@' + u.username + ') เป็น ' + roleLabelFor(role) + '?\nบัญชีนี้จะจัดการผู้ใช้อื่นและตั้งค่าระบบไม่ได้อีก (มีผลเมื่อเปิดแอปครั้งถัดไป)'))) return;
    try {
      let fromRole = u.role;
      await lastAdminGuardedWrite(id, (trx, live) => {
        fromRole = live.role;
        trx.update(userRef(id), { role });
        // Demoting the last active admin would lock the hospital out of admin functions
        // entirely (nobody left to approve accounts or promote anyone back) — the only
        // recovery would be hand-editing Firestore in the Firebase console again, same as
        // first bootstrap. Only a demotion AWAY from admin needs the live headcount below.
        return live.role === 'admin' && role !== 'admin' && live.active;
      });
      logAudit({ type: 'user_role_changed', note: 'เปลี่ยนบทบาท ' + u.name + ' จาก ' + roleLabelFor(fromRole) + ' เป็น ' + roleLabelFor(role) });
    } catch (e) {
      if ((e as Error)?.message === 'last-admin') { toast('เปลี่ยนไม่ได้ — นี่คือ Admin ที่ใช้งานอยู่คนสุดท้าย ต้องมี Admin อย่างน้อย 1 คนเสมอ'); return; }
      toastErr(e, 'เปลี่ยนบทบาทไม่สำเร็จ');
    }
  }, [state.role, state.users, state.myUid, lastAdminGuardedWrite, logAudit, toast, toastErr, confirmAsync]);

  // Admin: edit another account's display name and department. The display name is the only identity history rows carry (`by`), so two accounts must
  // never share one; the old name is remembered (User.previousNames) so the account's activity counts keep adding up. Past history rows keep the name
  // they were written with — they are append-only.
  const editUserProfile = useCallback(async (id: string, input: { name: string; dept: string }): Promise<boolean> => {
    if (state.role !== 'admin') { toast('เฉพาะ Admin แก้ไขข้อมูลบัญชีได้'); return false; }
    const u = state.users.find((x) => x.id === id);
    if (!u) return false;
    const name = normalizeDisplayName(input.name);
    const dept = normalizeDisplayName(input.dept);
    if (name.length < 2 || name.length > 60) { toast('ชื่อต้องยาว 2–60 ตัวอักษร'); return false; }
    if (dept.length < 1 || dept.length > 40) { toast('แผนก/หน่วยงานต้องยาว 1–40 ตัวอักษร'); return false; }
    const clash = state.users.find((x) => x.id !== id && displayNameKey(x.name) === displayNameKey(name));
    if (clash) { toast('มีบัญชีอื่นใช้ชื่อนี้อยู่แล้ว (@' + clash.username + ') — ใช้ชื่อซ้ำไม่ได้ เพราะประวัติเก็บเฉพาะชื่อ'); return false; }
    if (name === u.name && dept === u.dept) { toast('ไม่มีการเปลี่ยนแปลง'); return true; }
    try {
      await runTx(async (trx) => {
        const snap = await trx.get(userRef(id));
        if (!snap.exists()) throw new Error('not-found');
        const cur = snap.data() as { name?: string; previousNames?: unknown };
        const before = Array.isArray(cur.previousNames) ? cur.previousNames.filter((x): x is string => typeof x === 'string') : [];
        const prev = [...before.filter((n) => n !== name), ...(cur.name && cur.name !== name && !before.includes(cur.name) ? [cur.name] : [])].slice(-10);
        trx.update(userRef(id), { name, dept, previousNames: prev });
      });
      logAudit({ type: 'user_edited', note: 'แก้ไขข้อมูลบัญชี @' + u.username + ': ' + [name !== u.name ? 'ชื่อ "' + u.name + '" → "' + name + '"' : '', dept !== u.dept ? 'แผนก "' + u.dept + '" → "' + dept + '"' : ''].filter(Boolean).join(' · ') });
      toast('บันทึกข้อมูลของ ' + name + ' แล้ว');
      return true;
    } catch (e) {
      toastErr(e, 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง');
      return false;
    }
  }, [state.role, state.users, runTx, logAudit, toast, toastErr]);

  const toggleUserActive = useCallback(async (id: string) => {
    // Bug fix: see the same guard in setUserRole above — this had no client-side role check
    // either, relying only on the UI hiding the button and firestore.rules to block it.
    if (state.role !== 'admin') return;
    const u = state.users.find((x) => x.id === id);
    if (!u) return;
    const next = !u.active;
    if (id === state.myUid && !next && !(await confirmAsync('คุณกำลังจะปิดใช้งานบัญชีของตัวเอง — จะออกจากระบบทันที และต้องให้ Admin คนอื่นเปิดให้ใหม่ ยืนยันหรือไม่?'))) return;
    // Somebody else's: one tap locked a colleague out in the middle of a shift, and the button sits right under the role buttons.
    if (id !== state.myUid && !next && !(await confirmAsync('ปิดใช้งานบัญชีของ ' + u.name + ' (@' + u.username + ')?\nคนนี้จะเข้าใช้แอปไม่ได้จนกว่า Admin จะเปิดให้ใหม่ ข้อมูลที่เคยบันทึกไว้ยังอยู่ครบ'))) return;
    try {
      let wasFirstApproval = false;
      await lastAdminGuardedWrite(id, (trx, live) => {
        // Bug fix: this used to decide "first-time approval" vs "re-enable after being
        // disabled" with `u.active === false && u.createdAt` — but `u.active` here is always
        // false in this branch already (next=true means it was false), and every user has a
        // createdAt, so that check was tautologically always true. A previously-active account
        // that got disabled and is now being turned back on always logged/toasted as
        // "อนุมัติบัญชี" (approved), which is misleading for someone who was never a pending
        // new registration. `lastLogin` actually distinguishes the two cases: a never-logged-in
        // account is a genuine first approval; one that has logged in before is being
        // reinstated, not approved for the first time.
        // Superseded by the explicit stamps (see User.approvedAt): lastLogin is ALSO set when a
        // still-pending account merely tries to log in, so it misreads a retried signup as a
        // "reinstatement". First approval = never approved and never disabled before.
        wasFirstApproval = next && !u.approvedAt && !u.disabledAt;
        const now = Date.now();
        trx.update(userRef(id), next
          ? { active: true, ...(u.approvedAt ? {} : { approvedAt: now }), rejectedAt: null, rejectReason: null }
          : { active: false, disabledAt: now });
        return !next && live.role === 'admin' && live.active;
      });
      logAudit({ type: wasFirstApproval ? 'user_approved' : 'user_status_changed', note: (next ? (wasFirstApproval ? 'อนุมัติบัญชี ' : 'เปิดใช้งานบัญชี ') : 'ปิดใช้งานบัญชี ') + u.name });
      toast((next ? 'เปิดใช้งาน' : 'ปิดใช้งาน') + 'บัญชี ' + u.name + ' แล้ว');
    } catch (e) {
      if ((e as Error)?.message === 'last-admin') { toast('ปิดใช้งานไม่ได้ — นี่คือ Admin ที่ใช้งานอยู่คนสุดท้าย ต้องมี Admin อย่างน้อย 1 คนเสมอ'); return; }
      toastErr(e, 'เปลี่ยนสถานะไม่สำเร็จ');
    }
  }, [state.role, state.users, state.myUid, lastAdminGuardedWrite, logAudit, toast, toastErr, confirmAsync]);

  // Reject a pending signup (firestore.rules forbids deleting user docs, so "reject" keeps the
  // doc inactive but stamps it, which moves it out of the approval queue and lets the applicant
  // see why on their waiting screen). Only a non-active account can be rejected.
  const rejectUser = useCallback(async (id: string) => {
    if (state.role !== 'admin') return;
    const u = state.users.find((x) => x.id === id);
    if (!u || id === state.myUid) return;
    const reason = await promptAsync('ปฏิเสธคำขอสมัครของ ' + u.name + ' (@' + u.username + ')\nระบุเหตุผล (ผู้สมัครจะเห็นข้อความนี้) — กดยกเลิกเพื่อไม่ทำอะไร');
    if (reason === null) return;
    const why = reason.trim().slice(0, 200) || 'ไม่ได้ระบุเหตุผล';
    try {
      await lastAdminGuardedWrite(id, (trx, live) => {
        if (live.active) throw new Error('already-active');
        trx.update(userRef(id), { active: false, rejectedAt: Date.now(), rejectReason: why });
        return false;
      });
      logAudit({ type: 'user_rejected', note: 'ปฏิเสธคำขอสมัคร ' + u.name + ' — ' + why });
      toast('ปฏิเสธคำขอของ ' + u.name + ' แล้ว');
    } catch (e) {
      if ((e as Error)?.message === 'already-active') { toast('บัญชีนี้เปิดใช้งานไปแล้ว — ปฏิเสธไม่ได้ (ใช้ปิดใช้งานแทน)'); return; }
      toastErr(e, 'ปฏิเสธคำขอไม่สำเร็จ');
    }
  }, [state.role, state.users, state.myUid, promptAsync, lastAdminGuardedWrite, logAudit, toast, toastErr]);

  const addHosxpAlias = useCallback(async (medId: MedId, alias: string): Promise<boolean> => {
    if (!canEditMeds) { toast('เพิ่มชื่อ HOSxP ได้เฉพาะ Admin — แจ้ง Admin ให้เพิ่มชื่อนี้ให้'); return false; }
    const a = alias.replace(/\s+/g, ' ').trim();
    const med = state.meds.find((m) => m.id === medId);
    if (!a || !med) return false;
    if (matchHosxpMed(state.meds, a).kind !== 'none') { toast('ชื่อนี้จับคู่กับยาในแอพอยู่แล้ว — เพิ่มซ้ำไม่ได้ (ตรวจในหน้าจัดการรายการยา)'); return false; }
    try {
      await runTx(async (trx) => {
        const snap = await trx.get(medRef(medId));
        if (!snap.exists()) throw new Error('not-found');
        const cur = ((snap.data() as { hosxpAliases?: string[] }).hosxpAliases) || [];
        if (!cur.includes(a)) trx.update(medRef(medId), { hosxpAliases: [...cur, a] });
      });
      logAudit({ type: 'med_edited', note: 'เพิ่มชื่อ HOSxP ที่รู้จักของ ' + med.name + ': "' + a + '"' });
      toast('เพิ่มชื่อ "' + a + '" ให้ ' + med.name + ' แล้ว — ไฟล์ HOSxP ครั้งถัดไปจะตัดยอดยานี้ได้');
      return true;
    } catch (e) {
      toastErr(e, 'เพิ่มชื่อ HOSxP ไม่สำเร็จ');
      return false;
    }
  }, [canEditMeds, state.meds, runTx, logAudit, toast, toastErr]);

  const resolveHosxpRow = useCallback(async (idx: number, medId: MedId, saveAlias: boolean): Promise<boolean> => {
    const rows = state.hosxpRows;
    const r = rows?.[idx];
    const med = state.meds.find((m) => m.id === medId && m.active);
    if (!rows || !r || !med) return false;
    if ((state.hosxpAppliedRowIndexes || []).includes(idx)) return false; // already deducted — never remap
    patch({ hosxpRows: rows.map((x, i) => (i === idx ? { ...x, prevMatch: x.prevMatch ?? x.match, match: { kind: 'exact' as const, medId } } : x)) });
    let saved = false;
    if (saveAlias && canEditMeds) saved = await addHosxpAlias(medId, r.name);
    if (!saved) logAudit({ type: 'med_edited', note: 'จับคู่แถวไฟล์ HOSxP "' + r.name + '" (' + r.qty + ') กับ ' + med.name + ' ด้วยมือ (เฉพาะครั้งนี้)' });
    return true;
  }, [state.hosxpRows, state.hosxpAppliedRowIndexes, state.meds, patch, canEditMeds, addHosxpAlias, logAudit]);

  const resolveHosxpRowsBulk = useCallback(async (pairs: { idx: number; medId: MedId }[], saveAlias: boolean): Promise<number> => {
    const rows = state.hosxpRows;
    if (!rows || !pairs.length) return 0;
    const applied = new Set(state.hosxpAppliedRowIndexes || []);
    const valid = pairs.filter((p) => rows[p.idx] && !applied.has(p.idx) && state.meds.some((m) => m.id === p.medId && m.active));
    if (!valid.length) return 0;
    const byIdx = new Map(valid.map((p) => [p.idx, p.medId] as const));
    patch({ hosxpRows: rows.map((x, i) => (byIdx.has(i) ? { ...x, prevMatch: x.prevMatch ?? x.match, match: { kind: 'exact' as const, medId: byIdx.get(i)! } } : x)) });
    let saved = 0;
    if (saveAlias && canEditMeds) {
      for (const p of valid) { if (await addHosxpAlias(p.medId, rows[p.idx].name)) saved++; }
    }
    logAudit({ type: 'med_edited', note: 'จับคู่แถวไฟล์ HOSxP ตามคำแนะนำที่ปลอดภัย ' + valid.length + ' รายการ' + (saved ? ' (จำชื่อไว้ ' + saved + ')' : '') });
    return valid.length;
  }, [state.hosxpRows, state.hosxpAppliedRowIndexes, state.meds, patch, canEditMeds, addHosxpAlias, logAudit]);

  const dismissReconcileResult = useCallback(() => patch({ reconcileResult: null }), [patch]);

  const undoLastReconcile = useCallback(guardOnce('reconcile-undo', async () => {
    const res = state.reconcileResult;
    if (!res || res.undone || !res.entries.length) return;
    if (!(await confirmAsync(
      'ย้อนการตัดยอด HOSxP ครั้งล่าสุด (' + res.entries.length + ' รายการ ของ ' + thRangeLabelIso(res.from, res.to) + ') — ยอดหน้างานของแต่ละยาจะถูกบวกคืนเท่าที่เคยตัด (ยาที่นับใหม่หลังตัดแล้วคงยอดที่นับไว้) และบันทึกรายการย้อนไว้ในประวัติ' + (res.entries.some((e) => e.lots) ? ' ล็อตบนชั้นคืนให้ด้วย' : ' (ล็อตหน้างานไม่ถูกย้อน)') + ' ต้องการย้อนหรือไม่?'
    ))) return;
    const left: typeof res.entries = [];
    let ok = 0;
    let alreadyReversed = 0;
    let keptCounts = 0;
    // Server truth first: txs are append-only and `res.undone` lives in this device's memory only, so a reversal that already landed (the first attempt
    // timed out but was applied, or the same result is undone from a second device) must not credit the floor / write a reversal row again. Net the signed
    // total per drug for EXACTLY this range (same helper commitReconcile uses to deduct only the remainder).
    let netByMed: Map<string, number>;
    try {
      const rangeSnap = await withTimeout(fetchTxsByCoveredRange(res.from, res.to));
      netByMed = priorReconcileByMed(rangeSnap.docs.map((d) => d.data() as Tx), res.from, res.to);
    } catch (err) {
      toastErr(err, 'ตรวจสถานะการตัดยอดไม่สำเร็จ — ยังไม่ได้ย้อน ลองใหม่อีกครั้ง');
      return;
    }
    // Not enough still-applied qty left for this drug+range → it has already been reversed (net ≤ 0 is dropped by priorReconcileByMed).
    const todo = res.entries.filter((e) => {
      const net = netByMed.get(e.medId) ?? 0;
      if (net < e.reported) { alreadyReversed++; return false; }
      netByMed.set(e.medId, net - e.reported); return true;
    });
    let n = res.entries.length - todo.length;
    const show = () => patch({ reconcileProgress: { done: n, total: res.entries.length } });
    show();
    const giveBack = async (part: readonly (typeof todo)[number][]): Promise<void> => {
      const ids = [...new Set(part.map((e) => e.medId))], rowRefs = part.map((e) => (e.txId ? txRef(e.txId + 'u') : newTxRef())), at = Date.now();
      let kept = 0, lots: { id: string; lots: { id: string; qty: number }[] }[] = [];
      try {
        await sendOnce(() => runTx(async (trx) => {
          const [medSnaps, rowSnaps] = await Promise.all([Promise.all(ids.map((id) => trx.get(medRef(id)))), Promise.all(part.map((e, k) => (e.txId ? trx.get(rowRefs[k]!) : null)))]);
          const live = new Map(ids.map((id, k) => [id, medSnaps[k]!.exists() ? (medSnaps[k]!.data() as { floor?: number; lastCountTs?: number }) : null])), floor = new Map<string, number>();
          kept = 0;
          lots = ids.map((id) => ({ id, lots: part.flatMap((e) => (e.medId === id && e.lots && (live.get(id)?.lastCountTs ?? 0) <= (e.ts ?? res.at) ? e.lots : [])) }));
          part.forEach((e, k) => {
            if (rowSnaps[k]?.exists()) return; // given back by an earlier try whose answer was lost
            const m = live.get(e.medId); if (!m) throw new Error('not-found');
            // Counted since the deduction → the shelf number is a real count, not "before minus deducted": giving the units back on top would overstate it.
            const recounted = (m.lastCountTs ?? 0) > (e.ts ?? res.at); // counted after THIS line was taken, not after the whole file was finished
            const back = recounted ? 0 : e.deducted;
            if (back > 0) floor.set(e.medId, (floor.get(e.medId) ?? m.floor ?? 0) + back);
            if (recounted && e.deducted > 0) kept++;
            // Reversal convention: positive qty (stock comes back) + NEGATIVE reportedQty — every usage
            // consumer nets the original dispense against this, so demand statistics stay correct.
            trx.set(rowRefs[k]!, {
              type: 'reconcile_hosxp', name: e.name, medId: e.medId, qty: back, unit: e.unit,
              reason: 'ย้อนการตัดยอด HOSxP', note: 'ย้อนรายการที่ตัดไว้ ' + nf(e.reported) + ' ' + e.unit + ' (ช่วง ' + res.from + (res.to !== res.from ? ' ถึง ' + res.to : '') + ')' + (recounted ? ' · นับใหม่หลังตัดแล้ว จึงคงยอดที่นับไว้' : ''),
              loc: 'floor', by: userName(), ts: at, coveredFrom: res.from, coveredTo: res.to, reportedQty: -e.reported,
            } satisfies Omit<import('../types').Tx, 'id'>);
          });
          for (const [id, q] of floor) trx.update(medRef(id), { floor: q });
        }), netWaiting);
        await returnShelfLots(lots);
        ok += part.length; keptCounts += kept; n += part.length; show();
      } catch (err) {
        console.error('undo reconcile failed', err);
        const alone = inParts(part, (e) => e.medId, 1);
        if (isLost(err) || alone.length === 1) { left.push(...part); return; }
        for (const one of alone) await giveBack(one); // refused together: one bad drug holds back only itself
      }
    };
    await Promise.all(inParts(todo, (e) => e.medId, LINES_PER_COMMIT).map(giveBack));
    patch({ reconcileProgress: null, reconcileResult: { ...res, entries: left, undone: left.length === 0 } });
    if (ok > 0) hapticSuccess();
    const skippedNote = (alreadyReversed > 0 ? ' · ข้าม ' + alreadyReversed + ' รายการที่ถูกย้อนไปแล้ว (ไม่บวกยอดคืนซ้ำ)' : '') + (keptCounts > 0 ? ' · ' + keptCounts + ' ตัวนับใหม่หลังตัดแล้ว คงยอดที่นับไว้' : '');
    toast(left.length === 0 ? 'ย้อนการตัดยอดครบ ' + ok + ' รายการแล้ว' + skippedNote : 'ย้อนแล้ว ' + ok + ' รายการ · ไม่สำเร็จ ' + left.length + ' รายการ — กดย้อนอีกครั้งเพื่อทำส่วนที่เหลือ');
    if (ok > 0) {
      void saves.quiet(QUIET_MS).then(() => recomputeUsageStats({ silent: true }))
        .then(() => analyzeWeekdayUsage({ silent: true }))
        .catch((e) => console.error('Auto recompute after reconcile undo failed:', e));
    }
  }), [state.reconcileResult, confirmAsync, runTx, userName, patch, toast, toastErr, guardOnce, recomputeUsageStats, analyzeWeekdayUsage, netWaiting, returnShelfLots]);

  const fetchDemandSeries = useCallback(async (days: number) => {
    const now = Date.now();
    const snap = { docs: (await withTimeout(loadTxRows(now - (days + 1) * DAY), 45000)).map((r) => ({ data: () => r })) };
    const dates: string[] = [];
    const idx = new Map<string, number>();
    for (let i = days; i >= 1; i--) {
      const ts = now - i * DAY;
      const iso = isoDate(ts);
      if (!isWorkingDay(iso)) continue;
      if (!idx.has(iso)) { idx.set(iso, dates.length); dates.push(iso); }
    }
    const byMed = new Map<MedId, number[]>();
    snap.docs.forEach((d) => {
      const x = withLegacyReported(d.data() as { type?: string; medId?: string; qty?: number; reportedQty?: number; note?: string; ts?: number; coveredFrom?: string; coveredTo?: string });
      if (x.type !== 'reconcile_hosxp' || !x.medId || typeof x.qty !== 'number' || typeof x.ts !== 'number') return;
      if (x.qty >= 0 && !((x.reportedQty ?? 0) > 0) && !((x.reportedQty ?? 0) < 0)) return; // dispensed only (same test as the usage stats)
      const qtyTotal = ((x.reportedQty ?? 0) < 0 ? (x.reportedQty as number) : Math.abs(x.reportedQty ?? x.qty));
      // Demand per REFILL INTERVAL: a Fri–Sun file (weekend dispensing, attached on Monday) lands entirely on Friday instead of losing the weekend share.
      for (const { iso, share } of refillIntervalShares(x.coveredFrom || isoDate(x.ts), x.coveredTo || isoDate(x.ts), now)) {
        const j = idx.get(iso);
        if (j === undefined) continue; // outside the window
        let arr = byMed.get(x.medId as MedId);
        if (!arr) { arr = new Array(dates.length).fill(0); byMed.set(x.medId as MedId, arr); }
        arr[j] += qtyTotal * share;
      }
    });
    return { dates, byMed };
  }, []);

  const fetchTempPassword = useCallback(async (uid: string) => {
    if (state.role !== 'admin') return null;
    try {
      const snap = await withTimeout(getDoc(passwordResetRef(uid)));
      const d = snap.exists() ? (snap.data() as { tempPassword?: string; createdAt?: number }) : null;
      return d?.tempPassword ? { tempPassword: d.tempPassword, createdAt: d.createdAt || 0 } : null;
    } catch (e) {
      toastErr(e, 'อ่านรหัสชั่วคราวไม่สำเร็จ');
      return null;
    }
  }, [state.role, toastErr]);

  const clearTempPassword = useCallback(async (uid: string): Promise<boolean> => {
    if (state.role !== 'admin') return false;
    try {
      const batch = writeBatch(db);
      batch.delete(passwordResetRef(uid));
      await withTimeout(batch.commit());
      return true;
    } catch (e) {
      toastErr(e, 'ลบรหัสชั่วคราวไม่สำเร็จ');
      return false;
    }
  }, [state.role, toastErr]);

  const changeMyPassword = useCallback(async (newPassword: string): Promise<boolean> => {
    const cu = auth.currentUser;
    if (!cu || !state.myUid) return false;
    if (newPassword.length < 6) { toast('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร'); return false; }
    try {
      await withTimeout(updatePassword(cu, newPassword));
    } catch (e) {
      const code = (e as { code?: string })?.code || '';
      if (code === 'auth/requires-recent-login') toast('เซสชันเก่าเกินไป — ออกจากระบบแล้วเข้าสู่ระบบใหม่ด้วยรหัสชั่วคราว จากนั้นตั้งรหัสใหม่ทันที');
      else if (code === 'auth/weak-password') toast('รหัสผ่านง่ายเกินไป — ใช้อย่างน้อย 6 ตัวอักษร');
      else toastErr(e, 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
      return false;
    }
    try {
      // Clearing the flag is allowed by firestore.rules only for the owner, only to false.
      await withTimeout(setDoc(userRef(state.myUid), { mustChangePassword: false }, { merge: true }));
      toast('เปลี่ยนรหัสผ่านแล้ว');
      return true;
    } catch (e) {
      // The password HAS changed at this point — say so, or the user retries and gets confused.
      toast('ตั้งรหัสผ่านใหม่แล้ว แต่บันทึกสถานะไม่สำเร็จ (สัญญาณ?) — กด "บันทึกรหัสผ่านใหม่" อีกครั้งด้วยรหัสเดิมที่เพิ่งตั้ง');
      console.error('mustChangePassword clear failed:', e);
      return false;
    }
  }, [state.myUid, toast, toastErr]);

  const exportAudit = useCallback(async () => {
    // Same reasoning as exportReportCsv — the live subscriptions are capped at 300 each for
    // the on-screen "recent activity" feed; a real audit export needs the full history.
    const auditQuery = queryAllAuditLog();
    const auditTxsQuery = queryAllTxs();
    if (!(await confirmLargeExport(confirmAsync, [auditQuery, auditTxsQuery]))) return;
    toast('กำลังดึงประวัติทั้งหมด…');
    type Entry = { type: string; by: string; ts: number; note: string };
    let all: Entry[];
    try {
      const [auditSnap, txSnap] = await withTimeout(Promise.all([
        getDocs(auditQuery),
        getDocs(auditTxsQuery),
      ]), WHOLE_HISTORY_TIMEOUT_MS);
      all = [
        ...auditSnap.docs.map((d) => d.data() as Entry),
        ...txSnap.docs.map((d) => d.data() as { type: string; by: string; ts: number; name?: string; note?: string; qty?: number; unit?: string })
          .map((x) => ({ type: x.type, by: x.by, ts: x.ts, note: txLine(x) })),
      ];
    } catch (e) { toastErr(e, 'ดึงประวัติไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
    const outcome = await downloadCsv([['วันเวลา', 'เหตุการณ์', 'ผู้ทำรายการ', 'รายละเอียด'], ...all.sort((a, b) => b.ts - a.ts).map((e) => [stampText(e.ts), EVENT_TYPE_LABEL[e.type] || e.type, e.by, e.note])], 'audit_log.csv');
    if (outcome === 'saved') toast('ดาวน์โหลด audit_log.csv แล้ว');
  }, [toast, toastErr, confirmAsync]);

  // ---------- audit/tx history search (browse any date range, not just the live 300-cap) ----------
  const setHistoryFrom = useCallback((v: string) => patch({ historyFrom: v }), [patch]);
  const setHistoryTo = useCallback((v: string) => patch({ historyTo: v }), [patch]);
  const clearHistorySearch = useCallback(() => patch({ historyResults: null, historyTruncated: false }), [patch]);

  const searchHistory = useCallback(async () => {
    if (!state.historyFrom || !state.historyTo) { toast('เลือกช่วงวันที่ให้ครบทั้งจากและถึงก่อนค้นหา'); return; }
    const from = new Date(state.historyFrom + 'T00:00:00+07:00').getTime();
    const to = new Date(state.historyTo + 'T23:59:59.999+07:00').getTime();
    if (isNaN(from) || isNaN(to) || from > to) { toast('ช่วงวันที่ไม่ถูกต้อง — "จาก" ต้องไม่เกิน "ถึง"'); return; }
    patch({ historyLoading: true, historyResults: null });
    const CAP = 1500;
    try {
      const [auditSnap, txSnap] = await withTimeout(Promise.all([
        getDocs(queryAuditLogByDateRange(from, to)),
        getDocs(queryTxsByDateRange(from, to)),
      ]));
      const all = [
        ...auditSnap.docs.map((d) => d.data() as { type: string; by: string; ts: number; note: string }),
        ...txSnap.docs
          .map((d) => d.data() as { type: string; by: string; ts: number; name?: string; note?: string; qty?: number; unit?: string; loc?: string })
          .map((x) => ({ type: x.type, by: x.by, ts: x.ts, loc: x.loc, note: txLine(x) })),
      ].sort((a, b) => b.ts - a.ts);
      patch({ historyResults: all.slice(0, CAP), historyLoading: false, historyTruncated: all.length > CAP });
      toast(
        all.length > CAP
          ? 'พบ ' + all.length + ' รายการ — แสดง ' + CAP + ' รายการล่าสุดในช่วงนี้ ลองย่อช่วงวันที่ให้แคบลง'
          : 'พบ ' + all.length + ' รายการในช่วงวันที่เลือก'
      );
    } catch (e) {
      patch({ historyLoading: false });
      toastErr(e, 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง');
    }
  }, [state.historyFrom, state.historyTo, patch, toast, toastErr]);

  const value = useMemo<AppCtx>(() => ({
    state, myProfile, theme, toggleTheme, sub, fefo, fefoFloor, userName, roleLabel, roleLabelOf, warn, toast, respondConfirm, confirmAsync, askSave, promptAsync, respondPrompt, applyUpdate, dismissUpdate, checkForUpdateNow, dismissIdleWarning,
    notifyEnabled, notifyPermission, enableExpiryNotify, disableExpiryNotify,
    lowStockNotifyEnabled, enableLowStockNotify, disableLowStockNotify, go, back, setFormDirty, confirmLeaveIfDirty,
    setAuthMode, setAuthUsername, setAuthPassword, setAuthName, setAuthDept, setAuthRemember, signIn, signUp, logout, setDevice, seedDatabase,
    setSearch, setFilter, setWardFilter, bump, setCartQty, printPickList, printTodayReplenishList, removeFromCart, clearCart, commitTransfer, refillOne, refillSheet, refillSheetNow,
    setRecvNo, setRecvSearch, pickRecvMed, setRecvLot, setRecvExp, setRecvQty, addRecv, cancelReceivePick, removeRecvItem, commitReceive, printWarehouseRequestList,
    printWarehouseRequestByCategory, previewRequisition, reprintRequisition, editRequisitions, voidRequisition, saveReqSigners, printRequisitionCheck,
    approvePendingReceive, rejectPendingReceive, goReceiveFor,
    refreshAdvances, rowsSince, setRoundReceived, fetchFullRows, loadReceipt, editReceipt, loadMedPrices, closeAdvance, returnAdvance, acceptAdvances, setLoanDue, setRecvKind, setRecvLender, slipReceipts, receiveSlip, addRecvMany, setLotExpiry, goReqCount, goReceiveTracker, setRecvTab,
    pickAdjType, setAdjSearch, pickAdjMed, setAdjQty, setAdjReason, setAdjNote, setAdjHn, commitAdjust, commitSingleReturn, addToReturnCart, refreshWhRequested, followTodayReturns, removeReturnCartItem, editReturnCartItem, cancelReturnCartEdit, dismissReturnSaved, commitReturnCart, reverseCount, moveCountPlace, reverseMove, reverseReceipt, ignoreHosxpName, ackReconcileDay, editUserProfile, refreshTodayReturns, reverseReturn, fetchDrugReturns, fetchDispensedMonths, exportDrugReturnsCsv, fetchTxsBetween, fetchFloorRefills, exportFloorRefillsCsv, scrapLot, scrapFloorLot,
    setReportTab, exportReportCsv, exportAllReports, printExecutiveSummary,
    setLabelType, setLocScope, setLabelWardScope, toggleLabelSelected, selectAllLabels, clearLabelSelected, printLabels,
    applyOnePar, applyAllSuggested, setAllMinHalfOfMax, setAllMinSuggested, setParSub, setParFloor, setMedBin, setMedBinSub, setMedCategory, setMedRoute, setMedReqCategory, recomputeUsageStats, analyzeWeekdayUsage, updateGlobalSettings,
    addMed, updateMedFull, mergeWardMeds, mergeAllWardPairs, shareAllMeds, autoCategorizeAll, autoRouteAll, toggleMedActive, startStockHold, endStockHold, deleteMed, deleteAllInactiveMeds, resetAllStockLedgers, resetAllQuantities, scanMedCountTsIssues, repairMedCountTsIssues, setMedsFocusId,
    goSubstockCardFor, openLookup, closeLookup, goMedsFor, goCountFor, goCountList, clearCountFocus, setSubstockFocusId,
    fetchSubstockLedger, fetchFloorLedger, fetchStockAsOf, exportStockAsOfCsv, fetchDailyMetrics, exportDailyMetricsCsv, fetchDispensing, fetchHistory, fetchParAdjustments, setCountInput, commitCount, commitAllCounts, setSubCountInput, commitSubCount, commitAllSubCounts,
    setHosxpText, processHosxp, processHosxpFile, attachFiles, nextHosxpFile, takeSlipFile, dropQueued, attachWaiting, clearAttachNotes, setHosxpConfirmFuzzy, setHosxpCoveredFrom, setHosxpCoveredTo, commitReconcile, fetchReconcileGaps, fetchReconcileMonth,
    openScanSearch, closeQr, qrDecoded, qrManual, setQrCode, setQrManualReason, startHadScan,
    confirmScanAndNext, confirmScanAndStop, cancelScanConfirm,
    doneAgain,
    setAdminTab, setAuditFilter, setUserRole, toggleUserActive, rejectUser, addHosxpAlias, resolveHosxpRow, resolveHosxpRowsBulk, undoLastReconcile, dismissReconcileResult, fetchPriorReconcile, setHosxpDateConfirmed, discardHosxpFile, unresolveHosxpRow, changeMyPassword, fetchDemandSeries, fetchTempPassword, clearTempPassword, exportAudit,
    setHistoryFrom, setHistoryTo, searchHistory, clearHistorySearch, fetchExecTxsThisMonth,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [state, myProfile, theme, toggleTheme]);

  // See ChromeCtx's own comment above — dismissIdleWarning/applyUpdate/dismissUpdate/
  // respondConfirm/respondPrompt are each already a stable useCallback (deps only on `patch`,
  // itself deps-free), so this object's identity only changes when one of the state fields
  // below actually does, not on every unrelated patch() elsewhere in the app.
  // Worked out again only when a name, unit, form or place changes, not with every movement of stock.
  const namesSig = state.meds.map((m) => [m.id, m.name, m.unit, m.dosageForm, m.active, m.bin, m.binSub].join('|')).join('\n');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const namesakes = useMemo(() => sameNames(state.meds), [namesSig]);
  useEffect(() => markForPrint(namesakes), [namesakes]);
  const chromeValue = useMemo<ChromeCtxValue>(() => ({
    toast: state.toast, idleWarnVisible: state.idleWarnVisible, qrOpen: state.qrOpen, updateAvailable: state.updateAvailable,
    confirmDialog: state.confirmDialog, promptDialog: state.promptDialog,
    dismissIdleWarning, applyUpdate, dismissUpdate, respondConfirm, respondPrompt,
  }), [state.toast, state.idleWarnVisible, state.qrOpen, state.updateAvailable, state.confirmDialog, state.promptDialog, dismissIdleWarning, applyUpdate, dismissUpdate, respondConfirm, respondPrompt]);

  return (
    <Ctx.Provider value={value}>
      <ChromeCtx.Provider value={chromeValue}><SameNameCtx.Provider value={namesakes}>{children}</SameNameCtx.Provider></ChromeCtx.Provider>
    </Ctx.Provider>
  );
}

export function useApp(): AppCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

/** Narrower companion to useApp() — see ChromeCtx's own doc comment above for which
 * components should use this instead and why. */
export function useChrome(): ChromeCtxValue {
  const ctx = useContext(ChromeCtx);
  if (!ctx) throw new Error('useChrome must be used within AppProvider');
  return ctx;
}

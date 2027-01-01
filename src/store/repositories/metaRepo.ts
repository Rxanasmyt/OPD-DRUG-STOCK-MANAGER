// Repository module for the `meta` Firestore collection — see auditLogRepo.ts/usernamesRepo.ts
// for the first rounds of this same collection-at-a-time pattern. Two unrelated docs share this
// one collection: `meta/settings` (the global, admin-editable settings doc — expiryWarnDays,
// parFloorCoverDays, idleLogoutMinutes, usageStatsRecomputedAt, etc.) and `meta/medSeq` (the
// atomic counter addMed() increments inside a transaction to mint each new med's shelf-label
// code).
import { deleteField, doc, getDoc, onSnapshot, setDoc, type DocumentReference, type DocumentSnapshot, type FirestoreError, type Unsubscribe } from 'firebase/firestore';
import { db } from '../../firebase';
import { keepSheets, readSheets, type RefillSheet } from '../../utils/refillSheet';
import { readParHistory, type ParHistory } from '../../utils/parHistory';

export function settingsRef(): DocumentReference {
  return doc(db, 'meta', 'settings');
}

export function subscribeSettings(
  onNext: (snap: DocumentSnapshot) => void,
  onError: (e: FirestoreError) => void,
): Unsubscribe {
  return onSnapshot(settingsRef(), onNext, onError);
}

export function medSeqRef(): DocumentReference {
  return doc(db, 'meta', 'medSeq');
}

/** Which drug in the app a line of the warehouse's slip is (see slipKey in utils/whSlip.ts), confirmed once by anybody and then known on every device. */
const whPairsRef = () => doc(db, 'meta', 'whPairs');
export async function fetchWhPairs(): Promise<Record<string, string>> {
  const snap = await getDoc(whPairsRef());
  const p = snap.exists() ? (snap.data() as { pairs?: unknown }).pairs : null;
  return p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
}
/** null takes a pair away. */
export const saveWhPairs = (pairs: Record<string, string | null>): Promise<void> =>
  setDoc(whPairsRef(), { pairs: Object.fromEntries(Object.entries(pairs).map(([k, v]) => [k, v ?? deleteField()])) }, { merge: true });

/** The last refill sheets as printed, for the page "ลงตามใบ" on any device (utils/refillSheet.ts). */
const refillSheetsRef = () => doc(db, 'meta', 'refillSheets');
export const fetchRefillSheets = async (): Promise<RefillSheet[]> => readSheets((await getDoc(refillSheetsRef())).data()?.sheets);
export async function addRefillSheet(s: RefillSheet): Promise<void> {
  const before = await fetchRefillSheets();
  await setDoc(refillSheetsRef(), { sheets: keepSheets([s, ...before], Date.now()) });
}

/** One-off read of `meta/backupStatus` — written by the daily backup workflow AFTER a backup was verified and pushed
 * (scripts/mark-backup-status.mjs). Admin banner only; 1 read per sign-in. `null` = never written / unreadable. */
export async function fetchBackupStatus(): Promise<{ lastBackupAt: number } | null> {
  const snap = await getDoc(doc(db, 'meta', 'backupStatus'));
  const t = snap.exists() ? (snap.data() as { lastBackupAt?: unknown }).lastBackupAt : undefined;
  return typeof t === 'number' && isFinite(t) ? { lastBackupAt: t } : null;
}

/** How well Min/Max did, week by week (written each night, see utils/parHistory.ts). One read; null = not written yet. */
export const fetchParHistory = async (): Promise<ParHistory | null> => readParHistory((await getDoc(doc(db, 'meta', 'parHistory'))).data());

export interface NotifyRun { ranAt: number; result: string; error?: string; why?: string }
export type NotifyStatus = Partial<Record<'stock' | 'hosxp' | 'monthly' | 'usage', NotifyRun>>;

/** One-off read of `meta/notifyStatus` — each scheduled LINE notifier (scripts/notify-*.mjs) stamps `{ranAt, result}` here after every run,
 * even a run that had nothing to send. Admin banner only; 1 read per sign-in. `null` = never written / unreadable. */
export async function fetchNotifyStatus(): Promise<NotifyStatus | null> {
  const snap = await getDoc(doc(db, 'meta', 'notifyStatus'));
  if (!snap.exists()) return null;
  const d = snap.data() as Record<string, { ranAt?: unknown; result?: unknown; error?: unknown; why?: unknown } | undefined>;
  const out: NotifyStatus = {};
  for (const k of ['stock', 'hosxp', 'monthly', 'usage'] as const) {
    const r = d[k];
    if (r && typeof r.ranAt === 'number' && isFinite(r.ranAt) && typeof r.result === 'string') {
      out[k] = { ranAt: r.ranAt, result: r.result, ...(typeof r.error === 'string' ? { error: r.error } : {}), ...(typeof r.why === 'string' ? { why: r.why } : {}) };
    }
  }
  return out;
}

/** The per-month dispensing summaries written by scripts/compute-dispensed-monthly.mjs (`meta/dispensed-YYYY-MM`) — one small doc per month, used
 * for the return RATE on the executive returns dashboard. A month that was never computed is simply absent. */
export async function fetchDispensedMonths(months: string[]): Promise<import('../../utils/returnRates').DispensedMonth[]> {
  const snaps = await Promise.all(months.map((m) => getDoc(doc(db, 'meta', 'dispensed-' + m)).catch(() => null)));
  const out: import('../../utils/returnRates').DispensedMonth[] = [];
  snaps.forEach((snap, i) => {
    if (!snap || !snap.exists()) return;
    const d = snap.data() as { coverage?: unknown; meds?: Record<string, { name?: unknown; unit?: unknown; category?: unknown; qty?: unknown; value?: unknown }> };
    if (typeof d.coverage !== 'number' || !d.meds || typeof d.meds !== 'object') return;
    const meds = Object.entries(d.meds).flatMap(([medId, v]) => (typeof v?.qty === 'number' && typeof v?.value === 'number'
      ? [{ medId, name: String(v.name ?? ''), unit: String(v.unit ?? ''), category: String(v.category ?? 'other'), qty: v.qty, value: v.value }] : []));
    out.push({ month: months[i] as string, coverage: d.coverage, meds });
  });
  return out;
}

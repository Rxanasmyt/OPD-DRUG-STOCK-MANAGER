// The lots a count took stock out of, remembered on the device that saved it: cancelling a count typed by mistake puts the units back into the very same lots, so
// their expiry dates and the warnings that go with them come back too. The history row only says how many. Another device falls back to what it could do before.
import { readDraft, writeDraft } from './draft';

export interface LotTake { id: string; qty: number }
type Kept = Record<string, { at: number; lots: LotTake[] }>;
const KEY = 'count-lots', DAY = 24 * 3600000;

export function keepCountLots(uid: string | null | undefined, rows: ReadonlyMap<string, LotTake[]>, now = Date.now()): void {
  const some = [...rows].filter(([, lots]) => lots.length);
  if (!some.length) return;
  const old = Object.entries(readDraft<Kept>(KEY, uid) ?? {}).filter(([, x]) => now - x.at < DAY);
  writeDraft(KEY, uid, Object.fromEntries([...old, ...some.map(([id, lots]) => [id, { at: now, lots }] as const)]));
}
export const countLotsOf = (uid: string | null | undefined, txId: string): LotTake[] | null => readDraft<Kept>(KEY, uid)?.[txId]?.lots ?? null;

// Repository module for the `usageHistory` Firestore collection — see auditLogRepo.ts/
// usernamesRepo.ts for the first two rounds of this same collection-at-a-time pattern.
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import type { UsageHistoryRecord } from '../../types';

/** fetchUsageHistory()'s own query — every usageHistory doc whose `periodFrom` falls within
 * [fromDate, toDate]. */
export async function fetchUsageHistoryByPeriod(fromDate: string, toDate: string): Promise<UsageHistoryRecord[]> {
  const snap = await getDocs(query(
    collection(db, 'usageHistory'),
    where('periodFrom', '>=', fromDate), where('periodFrom', '<=', toDate),
  ));
  return snap.docs.map((d) => d.data() as UsageHistoryRecord);
}

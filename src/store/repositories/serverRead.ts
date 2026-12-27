// One-off queries that must be answered by the server.
import { disableNetwork, enableNetwork, getDocs as sdkGetDocs, type Query, type QuerySnapshot } from 'firebase/firestore';
import { db } from '../../firebase';

/** The server could not be asked. Same code as the SDK's own getDoc(), so it is reported and retried like every other lost connection. */
export class NotFromServer extends Error {
  code = 'unavailable';
  constructor() { super('ต่อฐานข้อมูลไม่ได้ในตอนนี้ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'); this.name = 'NotFromServer'; }
}

let again: Promise<void> | null = null;
/** After failures the SDK waits up to a minute before it tries its read connection again, while bookings already go through. Asking anew ends the wait (it is
 * what the SDK itself does when the phone reports a network). Reads that come together share one. */
const reconnect = (): Promise<void> => (again ??= disableNetwork(db).then(() => enableNetwork(db)).catch(() => undefined).finally(() => { window.setTimeout(() => { again = null; }, 5000); }));

/** The SDK's getDocs() does not fail when the server is out of reach: within a tenth of a second it answers from what this device happens to hold, usually
 * nothing. "Nobody has deducted this HOSxP file yet", "this slip was never received" and half a month's report then look like facts. Every caller was written to
 * say so and stop when a read fails, so here it does fail. */
export async function getDocs<A, D extends object>(q: Query<A, D>): Promise<QuerySnapshot<A, D>> {
  const snap = await sdkGetDocs(q);
  if (!snap.metadata?.fromCache) return snap;
  if (navigator.onLine === false) throw new NotFromServer();
  await reconnect();
  const second = await sdkGetDocs(q);
  if (second.metadata?.fromCache) throw new NotFromServer();
  return second;
}

import { TimeoutError } from './timeout';

/** A key for one thing that must be booked once. Letters and digits only: transaction ids are quoted as "#<id>" in the notes of a cancellation. */
export const newKey = (): string => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', b = new Uint8Array(16); crypto.getRandomValues(b); return Array.from(b, (x) => a[x % a.length]!).join(''); };

/** Letters and digits only, and no two texts alike: anything else, and the two letters used as signs here, is written as its number. */
const plain = (s: string): string => Array.from(s, (c) => (/[A-Za-pr-y0-9]/.test(c) && c !== 'Z' ? c : 'q' + c.codePointAt(0)!.toString(16).padStart(5, '0'))).join('');
/** The row of one line of a warehouse slip, the same on every device. `nth`: how many rows this drug has had under the slip before (received in parts, cancelled and
 * received again). */
export const slipRowId = (no: string, medId: string, lotNo: string | undefined, exp: number | undefined, nth: number): string => 'w' + [no.trim(), medId, lotNo ?? '', String(exp ?? '')].map(plain).join('Z') + 'Z' + nth;

/** The connection failed, not the request: nobody can say from here whether it was booked. */
export const isLost = (e: unknown): boolean => {
  const code = String((e as { code?: string } | null)?.code ?? '');
  return e instanceof TimeoutError || (e as Error | null)?.name === 'TimeoutError' || /(?:^|\/)(?:unavailable|deadline-exceeded|aborted|cancelled)$/.test(code) || (code.endsWith('failed-precondition') && typeof navigator !== 'undefined' && !navigator.onLine) || /client is offline/i.test(String((e as Error | null)?.message ?? ''));
};

const WAITS = import.meta.env.MODE === 'test' ? [1, 1] : [1000, 2000, 4000, 8000, 15000, 30000];
/** The phone says it is connected again, or the time is up. */
const pause = (ms: number): Promise<void> => new Promise((done) => {
  const go = () => { window.clearTimeout(t); window.removeEventListener('online', go); done(); };
  const t = window.setTimeout(go, ms); window.addEventListener('online', go);
});

/** Sends one booking and, when the connection drops, sends it again by itself for about a minute. ONLY for work that recognises itself: `fn` must look inside its
 * own transaction whether its row (a transaction id fixed beforehand) is already there and then do nothing. That is what makes a second try safe — the first may
 * have been booked although the answer never came. A refusal is tried once more for the same reason: rows are append-only, so sending a booked one again is refused. */
export async function sendOnce<T>(fn: () => Promise<T>, onWait?: (waiting: boolean) => void): Promise<T> {
  let refused = false;
  for (let k = 0; ; k++) {
    try { return await fn(); } catch (e) {
      const lost = isLost(e);
      if (lost ? k >= WAITS.length : refused || !(e as { code?: string } | null)?.code) throw e;
      if (!lost) { refused = true; k--; await pause(import.meta.env.MODE === 'test' ? 1 : 250); continue; }
      onWait?.(true); await pause(WAITS[k]!); onWait?.(false);
    }
  }
}

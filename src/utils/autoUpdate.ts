/**
 * When may a freshly-downloaded app version be applied (page reload) WITHOUT asking? Pharmacy staff want
 * every fix live the moment it ships — no banner to tap, no waiting — but a reload must never eat
 * something half-done. So the reload happens at the first moment that is provably idle: no write in
 * flight, no scanner/dialog open, no one typing in a field, no file being picked, and nothing half-done that somebody is still at. Pure so it is unit-tested.
 */
export interface AutoUpdateProbe {
  busy: Record<string, boolean>;
  qrOpen: boolean;
  confirmOpen: boolean;
  promptOpen: boolean;
  /** document.activeElement's tag + whether it holds typed text */
  activeTag: string | null;
  activeHasText: boolean;
  /** a file has been read, a basket or a count is open: kept through a reload, but the person would be thrown back to the first screen in the middle of it */
  inHand?: boolean;
  /** the phone's file chooser is open, or the file is just being read: it reaches nobody once the page is gone */
  picking?: boolean;
  /** since the last touch or key */
  quietMs?: number;
}
/** Untouched this long, half-done work no longer holds a new version back: a tablet left with a basket open must not stay on an old version for ever. */
export const QUIET_MS = 10 * 60000;

export function safeToAutoUpdate(p: AutoUpdateProbe): boolean {
  if (Object.values(p.busy).some(Boolean)) return false;
  if (p.qrOpen || p.confirmOpen || p.promptOpen || p.picking) return false;
  if (p.inHand && (p.quietMs ?? 0) < QUIET_MS) return false;
  const typing = (p.activeTag === 'INPUT' || p.activeTag === 'TEXTAREA') && p.activeHasText;
  return !typing;
}

export function probeActiveElement(): { activeTag: string | null; activeHasText: boolean } {
  const el = typeof document !== 'undefined' ? document.activeElement : null;
  if (!el) return { activeTag: null, activeHasText: false };
  const v = (el as HTMLInputElement).value;
  return { activeTag: el.tagName, activeHasText: typeof v === 'string' && v.length > 0 };
}

let touched = Date.now(), chooser = 0, holds = 0;
/** Work the app's state does not show (a slip being read): no new version until the returned function is called. */
export function holdUpdate(): () => void { let on = true; holds++; return () => { if (on) { on = false; holds--; } }; }
if (typeof document !== 'undefined') {
  const isFile = (t: EventTarget | null) => t instanceof HTMLInputElement && t.type === 'file';
  for (const k of ['pointerdown', 'keydown', 'input'] as const) document.addEventListener(k, () => { touched = Date.now(); chooser = 0; }, { capture: true, passive: true }); // a touch on the page: the chooser is closed again
  document.addEventListener('click', (e) => { if (isFile(e.target)) chooser = touched = Date.now(); }, true);
  for (const k of ['change', 'cancel']) document.addEventListener(k, (e) => { if (isFile(e.target)) { chooser = 0; touched = Date.now(); } }, true);
}
export const probeHands = (now = Date.now()): { picking: boolean; quietMs: number } => ({ picking: holds > 0 || (chooser > 0 && now - chooser < QUIET_MS), quietMs: now - touched });

const BACK = 'opd-back';
/** The screen to come back to after the app has reloaded itself; read once, and only right after. */
export const keepPlace = (screen: string): void => { try { sessionStorage.setItem(BACK, JSON.stringify({ screen, at: Date.now() })); } catch { /* the first screen then */ } };
export function takePlace(now = Date.now()): string | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(BACK) ?? 'null') as { screen?: unknown; at?: unknown } | null;
    sessionStorage.removeItem(BACK);
    return p && typeof p.screen === 'string' && typeof p.at === 'number' && now - p.at < 60000 ? p.screen : null;
  } catch { return null; }
}

/** Does the server's index.html point at a different JS entry than the one running right now? That is
 * proof a newer build is live, independent of the service worker and of Firestore. Throws on network
 * failure (caller treats as "no signal"). */
export async function deployedEntryDiffers(): Promise<boolean> {
  const running = [...document.querySelectorAll('script[src]')]
    .map((s) => (s as HTMLScriptElement).getAttribute('src') || '')
    .find((src) => /assets\/index-[^/]+\.js/.test(src));
  if (!running) return false;
  const res = await fetch(window.location.pathname + '?v=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) return false;
  const html = await res.text();
  const live = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
  const mine = running.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
  return !!live && !!mine && live !== mine;
}

/** Last-resort update: unregister the service worker, drop its caches, reload from the network.
 * Sign-in, Firestore data and settings are untouched. */
export async function forceFreshReload(): Promise<void> {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || [];
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = (await caches?.keys?.()) || [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch { /* reload anyway */ }
  window.location.reload();
}

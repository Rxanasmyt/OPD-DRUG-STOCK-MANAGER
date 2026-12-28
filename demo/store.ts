// Fills the in-page database before the app starts, and keeps the practice on this device only (this site's own localStorage).
import '../scripts/manual-shots/shims/firestore';
import '../scripts/manual-shots/shims/auth';
import { isoDate } from '../src/utils/format';
import { seed } from './data';
import type { Look } from './lessons';

type All = Record<string, Record<string, Record<string, unknown>>>;
interface Saved { v: number; day: string; since: number; me: { uid: string } | null; all: All }
interface Demo { me?: { uid: string } | null; onAuth?: () => void; onWrite?: () => void; fireAuth: (u: { uid: string } | null) => void; save: () => All; load: (a: All) => void; seedCollection: (p: string, rows: unknown[]) => void; dump: (p: string) => ReturnType<Look> }
const D = (window as unknown as { __demo: Demo }).__demo;
const KEY = 'practice', VERSION = 1;

let since = 0, timer = 0;
const watchers = new Set<() => void>();
const keep = () => {
  window.clearTimeout(timer); timer = 0;
  try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, day: isoDate(since), since, me: D.me ?? null, all: D.save() } satisfies Saved)); } catch { /* no room or blocked: the practice then lasts as long as the page */ }
};
const keepSoon = () => { if (!timer) timer = window.setTimeout(keep, 400); };

/** Today's practice if there is one on this device, otherwise a new one. A practice lasts one day, so that the dates in it stay "yesterday" and "today". */
export function startPractice(now = Date.now()): void {
  let old: Saved | null = null;
  try { old = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null; } catch { /* unreadable: start anew */ }
  if (old && old.v === VERSION && old.day === isoDate(now)) { since = old.since; D.load(old.all); D.me = old.me; }
  else {
    try { localStorage.clear(); } catch { /* blocked */ } // drafts of yesterday's practice would speak of drugs counted in another practice
    since = now;
    for (const [path, rows] of Object.entries(seed(now))) D.seedCollection(path, rows);
    D.me = null; keep();
  }
  D.onWrite = () => { keepSoon(); watchers.forEach((f) => f()); };
  D.onAuth = keepSoon;
  window.addEventListener('pagehide', () => { if (timer) keep(); });
}
export const practiceSince = () => since;
export const look: Look = (c) => D.dump(c);
export const watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
export const signInAs = (uid: string | null) => D.fireAuth(uid ? { uid } : null);
export function startAgain(): void {
  D.onWrite = undefined as never; D.onAuth = undefined as never; window.clearTimeout(timer); timer = 0;
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* blocked */ }
  window.location.reload();
}

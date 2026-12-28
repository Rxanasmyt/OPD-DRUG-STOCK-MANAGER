// Files handed over from another app ("แชร์" in LINE or the file manager → this app, on Android with the app installed). The service worker
// (public/sw-custom.js) parks them in a cache. Each one stays there until it has been opened or taken away, for an hour at most: every further share loads the
// app afresh, and the files still waiting their turn used to be gone with the page (25, 26, 27 shared one by one left 25 and 27).
const BOX = 'shared-files', HOUR = 3600000, READING = 'opd-shared-reading';
const keyOf = new WeakMap<File, string>(), held = new Set<string>(); // in the hands of this page already

/** Taken by whoever is signed in. `late`: lay there for more than an hour, or brought the page down twice while being read; named, never opened. */
export async function takeSharedFiles(now = Date.now()): Promise<{ files: File[]; late: string[] }> {
  if (/[?&]shared=1/.test(window.location.search)) { const u = new URL(window.location.href); u.searchParams.delete('shared'); window.history.replaceState(window.history.state, '', u); }
  const files: File[] = [], late: string[] = [];
  try {
    if (!('caches' in window) || !(await caches.has(BOX))) return { files, late };
    const box = await caches.open(BOX), keys = await box.keys(), last = JSON.parse(localStorage.getItem(READING) ?? '{}') as { n?: number; at?: number };
    let newest = 0; for (const k of keys) newest = Math.max(newest, Number((await box.match(k))?.headers.get('x-at') ?? 0));
    const crashed = newest > (last.at ?? 0) ? 0 : last.n ?? 0; // a new share also ends the page in the middle of reading: that is no crash
    for (const k of keys) {
      if (held.has(k.url)) continue;
      const r = await box.match(k); if (!r) continue;
      const name = decodeURIComponent(r.headers.get('x-name') ?? 'file'), at = Number(r.headers.get('x-at') ?? 0);
      if (now - at >= HOUR || crashed >= 2) { late.push(name); await box.delete(k); continue; }
      const f = new File([await r.blob()], name, { type: r.headers.get('content-type') ?? '', lastModified: at });
      keyOf.set(f, k.url); held.add(k.url); files.push(f);
    }
    if (files.length) localStorage.setItem(READING, JSON.stringify({ n: crashed + 1, at: now })); else localStorage.removeItem(READING);
  } catch { /* private window or storage blocked */ }
  return { files, late };
}
/** The files taken have been looked at and the page is still there. */
export const sharedRead = (): void => { try { localStorage.removeItem(READING); } catch { /* storage blocked */ } };
/** Still in the box, so it comes back by itself after a reload. */
export const isParked = (f: File): boolean => keyOf.has(f);
/** Opened, unusable or taken away: it must not come back. */
export async function doneWithShared(f: File): Promise<void> {
  const k = keyOf.get(f); if (!k) return;
  keyOf.delete(f);
  try { await (await caches.open(BOX)).delete(k); } catch { /* it runs out after an hour */ }
}
/** Signed out. `keep`: the app did it by itself, and the same person goes on later; otherwise nothing is left for the next one. */
export async function leaveShared(keep: boolean): Promise<void> {
  held.clear();
  if (!keep) try { await caches.delete(BOX); } catch { /* it runs out after an hour */ }
}

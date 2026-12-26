// Files handed over from another app ("แชร์" in LINE or the file manager → this app, on Android with the app installed). The service worker
// (public/sw-custom.js) parks them in a cache; they are taken out once, by whoever is signed in, within the hour.
const BOX = 'shared-files', HOUR = 3600000;

export async function takeSharedFiles(now = Date.now()): Promise<File[]> {
  if (/[?&]shared=1/.test(window.location.search)) { const u = new URL(window.location.href); u.searchParams.delete('shared'); window.history.replaceState(window.history.state, '', u); }
  try {
    if (!('caches' in window) || !(await caches.has(BOX))) return [];
    const box = await caches.open(BOX), out: File[] = [];
    for (const k of await box.keys()) {
      const r = await box.match(k); if (!r) continue;
      if (now - Number(r.headers.get('x-at') ?? 0) < HOUR) out.push(new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') ?? 'file'), { type: r.headers.get('content-type') ?? '' }));
    }
    await caches.delete(BOX);
    return out;
  } catch { return []; /* private window or storage blocked */ }
}

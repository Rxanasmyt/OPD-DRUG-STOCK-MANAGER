// A half-typed list kept on this device for one work shift, so leaving the screen or a reload does not throw it away. Never used for patient data.
const MAX_AGE = 8 * 3600000;
export function readDraft<T>(key: string, uid: string | null | undefined): T | null {
  if (!uid) return null;
  try {
    const p = JSON.parse(localStorage.getItem('opd-' + key + '-' + uid) ?? 'null') as { ts: number; value: T } | null;
    return p && Date.now() - p.ts < MAX_AGE ? p.value : null;
  } catch { return null; }
}
export function writeDraft<T>(key: string, uid: string | null | undefined, value: T | null): void {
  if (!uid) return;
  try {
    if (value === null) localStorage.removeItem('opd-' + key + '-' + uid);
    else localStorage.setItem('opd-' + key + '-' + uid, JSON.stringify({ ts: Date.now(), value }));
  } catch { /* storage blocked: the list still works, it is just not kept */ }
}

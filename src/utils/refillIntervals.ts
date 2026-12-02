import { bangkokWeekday, isoDate } from './format';

const DAY = 86400000;

/**
 * How one HOSxP file's quantity is split over the BUSINESS days it covers, for the per-day statistics that size the shelf
 * (peak day, 90th percentile, back-test demand series).
 *
 * The shelf is refilled on business mornings only, so what it has to survive is demand per REFILL INTERVAL: Mon–Thu are one
 * day each, but Friday's interval runs through Saturday and Sunday (this hospital dispenses at weekends and attaches that
 * data on Monday as one Fri–Sat–Sun file). So every weekend day goes to the nearest PRECEDING weekday inside the covered
 * range (Fri–Sun → all of it to Friday); a range that starts on a weekend (Sat–Mon) gives those days to the first weekday
 * that follows; a weekend-only range goes to the weekday before it. Days after `nowMs` are not counted, and the shares always
 * add up to 1 — the quantity is conserved (the old code divided by ALL covered days and then threw the weekend share away,
 * so a Fri–Sun file put only a third of its quantity on Friday while used30 kept all of it).
 *
 * Returns [{ iso, share }] with shares summing to 1 (empty only when no covered day is ≤ nowMs).
 */
export function refillIntervalShares(fromIso: string, toIso: string, nowMs: number): { iso: string; share: number }[] {
  const fromTs = new Date(fromIso + 'T00:00:00+07:00').getTime();
  const toTs = new Date(toIso + 'T00:00:00+07:00').getTime();
  const count = Math.max(1, Math.round((toTs - fromTs) / DAY) + 1);
  const days: { iso: string; weekday: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const ts = fromTs + i * DAY;
    if (ts > nowMs) continue;
    const wd = bangkokWeekday(ts);
    days.push({ iso: isoDate(ts), weekday: wd !== 0 && wd !== 6 });
  }
  if (!days.length) return [];
  const target = (idx: number): string => {
    const d = days[idx]!;
    if (d.weekday) return d.iso;
    for (let j = idx - 1; j >= 0; j--) if (days[j]!.weekday) return days[j]!.iso;           // preceding weekday in range
    for (let j = idx + 1; j < days.length; j++) if (days[j]!.weekday) return days[j]!.iso; // else the first weekday after
    let ts = fromTs - DAY;                                                                   // weekend-only range: the weekday before it
    while (bangkokWeekday(ts) === 0 || bangkokWeekday(ts) === 6) ts -= DAY;
    return isoDate(ts);
  };
  const counts = new Map<string, number>();
  days.forEach((_, i) => { const t = target(i); counts.set(t, (counts.get(t) ?? 0) + 1); });
  return Array.from(counts.entries()).sort(([a], [b]) => (a < b ? -1 : 1)).map(([iso, c]) => ({ iso, share: c / days.length }));
}

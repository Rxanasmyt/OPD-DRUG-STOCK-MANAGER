import type { MedPrices, PricePoint } from '../types';

/** Baht for one unit the app counts in (a tablet, a bottle), whatever size of pack it came in. */
export const unitPriceOf = (p: Pick<PricePoint, 'p' | 'k'>): number => p.p / (p.k || 1);

/** One delivery of a drug: the lots of one slip together, since two lots can carry two prices (omeprazole, 25 Dec 2026: 0.50 and 0.34 on one slip). */
export interface Delivery { d: string; no: string; price: number; qty: number; companies: string[]; points: PricePoint[] }
export function deliveriesOf(m: MedPrices): Delivery[] {
  const dead = new Set(m.void ?? []), by = new Map<string, PricePoint[]>();
  for (const p of m.points ?? []) if (p.p > 0 && !(p.t && dead.has(p.t))) by.set(p.d + '|' + (p.no ?? ''), [...(by.get(p.d + '|' + (p.no ?? '')) ?? []), p]);
  return [...by.values()].map((ps) => {
    const qty = ps.reduce((a, p) => a + p.q, 0);
    return { d: ps[0]!.d, no: ps[0]!.no ?? '', qty, points: ps, companies: [...new Set(ps.map((p) => p.c ?? '').filter(Boolean))], price: qty > 0 ? ps.reduce((a, p) => a + unitPriceOf(p) * p.q, 0) / qty : unitPriceOf(ps[0]!) };
  }).sort((a, b) => a.d.localeCompare(b.d) || a.no.localeCompare(b.no));
}

export type PriceMove = 'up' | 'down' | 'same' | 'first';
/** Against the price before. Under half a percent is rounding (15.52 a hundred, 279.27 for 18), not a change of price. */
export function priceMove(now: number, before: number | null | undefined): { move: PriceMove; pct: number } {
  if (!(before! > 0)) return { move: 'first', pct: 0 };
  const pct = ((now - before!) / before!) * 100;
  return { move: Math.abs(pct) < 0.5 ? 'same' : pct > 0 ? 'up' : 'down', pct };
}

/** "0.32", "13.30", "0.155": two decimals, three when the price of one unit is below a baht and needs it. */
export const baht = (v: number): string => v.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 3 : 2 });

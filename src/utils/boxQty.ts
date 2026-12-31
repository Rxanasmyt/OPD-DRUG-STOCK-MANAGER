import { nf } from './format';

/** One quantity, as it is counted by hand: full boxes and loose units. Stock is always kept in units. */
export interface BoxParts { boxes: string; loose: string }

export const isBoxed = (pack: number | undefined): pack is number => !!pack && pack > 1;
const n = (s: string) => parseInt(s, 10) || 0;

export function splitQty(value: string, pack: number | undefined): BoxParts {
  if (!isBoxed(pack) || value === '') return { boxes: '', loose: value };
  const q = n(value), b = Math.floor(q / pack), rest = q % pack;
  return q === 0 ? { boxes: '0', loose: '' } : { boxes: b ? String(b) : '', loose: rest ? String(rest) : '' };
}
/** '' while nothing at all is typed: an empty field is not the number 0. */
export function joinQty({ boxes, loose }: BoxParts, pack: number | undefined): string {
  if (!isBoxed(pack)) return loose;
  return boxes === '' && loose === '' ? '' : String(n(boxes) * pack + n(loose));
}

/** "5 กล่อง × 100" · "5 กล่อง × 100 + 20" — how a number of units is made up; '' when the drug has no box size or there is not one full box. */
export function boxSum(qty: number, pack: number | undefined): string {
  if (!isBoxed(pack) || qty < pack) return '';
  const rest = qty % pack;
  return nf(Math.floor(qty / pack)) + ' กล่อง × ' + nf(pack) + (rest ? ' + ' + nf(rest) : '');
}
/** The same with its result, for a line that is only read: "5 กล่อง × 100 = 500 เม็ด". */
export const qtyWords = (qty: number, pack: number | undefined, unit: string): string => { const b = boxSum(qty, pack); return (b ? b + ' = ' : '') + nf(qty) + ' ' + unit; };

/** A number that only makes sense in the other field: "500" boxes of 100 for a drug that never holds 50,000, or "5" loose tablets where a box holds 100.
 * Said, never changed by itself. `usual`: what the drug normally holds (par), or what is owed; 0 when not known. */
export function unitSlip(p: BoxParts, pack: number | undefined, usual: number): { to: BoxParts; qty: number; from: 'boxes' | 'loose' } | null {
  if (!isBoxed(pack)) return null;
  const b = n(p.boxes), l = n(p.loose);
  if (b >= 10 && !l) {
    const wrong = usual > 0 ? b * pack > 3 * Math.max(usual, pack) && b <= 3 * Math.max(usual, pack) : b >= pack && b >= 50;
    return wrong ? { to: splitQty(String(b), pack), qty: b, from: 'boxes' } : null;
  }
  if (!b && l > 0 && l < pack && l <= 50 && (usual > 0 ? l * pack <= 3 * Math.max(usual, pack) : true)) return { to: { boxes: String(l), loose: '' }, qty: l * pack, from: 'loose' };
  return null;
}

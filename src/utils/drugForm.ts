import type { Med } from '../types';

/** Dosage forms that can never stand for one another. A name that states none of them ("ขวด", "g.") says nothing. */
const FORMS: readonly (readonly [string, RegExp])[] = [
  ['เม็ด/แคปซูล', /เม็ด|แค[ป็บ]*ซูล|\btab(?:let)?s?\b|\bcap(?:sule)?s?\b/i],
  ['ยาฉีด', /\binj(?:ection)?\b|\bamp(?:h?o?ule)?s?\b|\bvials?\b|ฉีด|\bsyringe\b/i],
  ['ยาน้ำ', /\bsyr(?:up)?\b|\bsusp(?:ension)?\b|\belixir\b|น้ำเชื่อม|ยาน้ำ/i],
  ['ยาทา', /\bcream\b|\bcr\.|\boint(?:ment)?\b|\blotion\b|ครีม|ขี้ผึ้ง/i],
];
const formsOf = (s: string): string[] => FORMS.flatMap(([n, re]) => (re.test(s) ? [n] : []));

export const isTablet = (s: string): boolean => FORMS[0]![1].test(s);

/** The form `a` states ("เม็ด/แคปซูล") when `b` is clearly another one (an ampoule); '' when they agree or either does not say. */
export function formClash(a: string, b: string): string {
  const x = formsOf(a), y = formsOf(b);
  return x.length && y.length && !x.some((f) => y.includes(f)) ? x[0]! : '';
}

/** The form a warehouse slip states when the app's drug is clearly another one; '' when they agree or either does not say. Morphine 10 mg exists as both. */
export const otherForm = (slipName: string, m: Pick<Med, 'name' | 'unit' | 'dosageForm'>): string => formClash(slipName, [m.name, m.unit, m.dosageForm].join(' '));

/** A HOSxP name that ends in a measure, not a container: "Regular Insulin (RI) 100 units/ml. unit", "Oseltamivir 10 mg./ml. ซีซี". */
const MEASURE = /(?:^|[\s.])(units?|ยูนิต|iu|ซีซี|cc|ml|มล\.?)\s*$/i;
/** The measure the file counts in when the app counts whole containers — 40 units are not 40 vials. '' when both count the same way. */
export function measureClash(fileName: string, unit: string): string {
  const f = MEASURE.exec(fileName.trim())?.[1] ?? '';
  return f && !MEASURE.test(unit.replace(/\([^()]*\)/g, ' ').trim()) ? f : '';
}

// Drugs that share a name: "Furosemide" is a 40 mg tablet, a 500 mg tablet and two injections. In a list they differ by a few small characters at the end of the
// line, and the amount is easily typed into the wrong one. Of the hospital's 321 drugs about 130 have such a neighbour. What tells them apart — strength and
// form — is worked out here once; components/SameName.tsx shows it. Drugs with a name of their own stay as they are, so the marks keep meaning something.
import type { Med } from '../types';
import { reqNameParts } from './reqColumns';

export type FormKind = 'tab' | 'cap' | 'inj' | 'liq' | 'top' | 'inh' | 'eye' | 'ear' | 'supp' | 'enema' | 'troche' | 'powder';
export const FORM_LABEL: Record<FormKind, string> = {
  tab: 'เม็ด', cap: 'แคปซูล', inj: 'ยาฉีด', liq: 'ยาน้ำ', top: 'ยาทา', inh: 'ยาพ่น', eye: 'ยาตา', ear: 'ยาหู', supp: 'เหน็บ/สอด', enema: 'สวนทวาร', troche: 'เม็ดอม', powder: 'ผง/ซอง',
};
/** In this order: "เม็ด (VG)" is a pessary before it is a tablet, "Amphule (1 ml.)" an injection before it is a liquid. */
const KINDS: readonly (readonly [FormKind, RegExp])[] = [
  ['enema', /enema|สวนทวาร/i],
  ['inh', /\bMDI\b|inhaler|nebul|\bNB\b|evohaler|accuhaler|turbuhaler|ยาพ่น/i],
  ['supp', /suppo|\bsupp?\b|vaginal|\(VG\)|\(SP\.?\)|เหน็บ|สอดช่อง/i],
  ['eye', /\beye\b|ยาตา|หยอดตา|ป้ายตา/i],
  ['ear', /\bear\b|หยอดหู/i],
  ['inj', /\binj(?:ections?)?\b|\bamph?o?ules?\b|\bamps?\b|\bvials?\b|\bsyringe\b|intravenous|ฉีด/i],
  ['troche', /troche|lozenge|ยาอม|-อม/i],
  ['top', /\bcream\b|\bcr\.|\boint(?:ments?)?\b|\blotion\b|\bgel\b|\bpaste\b|\bjelly\b|ครีม|ขี้ผึ้ง|หลอด/i],
  ['cap', /แค[็]?[ปบ]ซูล|\bcap(?:sule)?s?\b/i],
  ['tab', /เม็ด|\btab(?:let)?s?\b/i],
  ['liq', /\bsyr(?:up)?s?\b|\bsus(?:p(?:ensions?)?)?\b|\belixir\b|\bsol(?:ution)?s?\b|\bdrops?\b|ยาน้ำ|ขวด/i],
  ['powder', /ซอง|\bsachets?\b|\bpowders?\b/i],
];
const kindIn = (s: string): FormKind | '' => KINDS.find(([, re]) => re.test(s))?.[0] ?? '';
/** What the name and unit say comes first: the "dosage form" field has tablets filed as capsules and creams as capsules. '' when nothing says. */
export const medForm = (m: Pick<Med, 'name' | 'unit'> & { dosageForm?: string }): FormKind | '' => kindIn(m.name + ' | ' + m.unit) || kindIn(m.dosageForm ?? '');

const same = (a: string) => a.replace(/[\s.]/g, '').toLowerCase();
/** "10 mg. AMLODIPINE 10 mg. เม็ด" → "AMLODIPINE 10 mg. เม็ด": the strength was typed in front as well, to tell the two apart, and the name could no longer be
 * found at the start of the line. Only when the very same strength follows; for showing, the stored name is never changed. */
export function dropLeadingStrength(name: string): string {
  const lead = /^\s*(\d[\d.,]*\s*(?:mg|mcg|g|ml|iu|u|%)\b\.?)\s*(?=[A-Za-zก-๙(])/i.exec(name);
  if (!lead) return name;
  const rest = name.slice(lead[0].length);
  return new RegExp('(?:^|[\\s-])' + same(lead[1]!).replace(/(\d)([a-z%])/, '$1\\s*$2').replace(/,/g, ',') + '\\b', 'i').test(rest) ? rest.trim() : name;
}

export interface NameParts { /** "Furosemide tab (Lasix) - PL" */ name: string; /** "40 mg." */ strength: string }
export const nameParts = (m: Pick<Med, 'name' | 'unit'>): NameParts => reqNameParts(dropLeadingStrength(m.name), m.unit);

/** Words that begin the name of quite different drugs: these need the next word as well. */
const GENERAL = /^(?:vitamin|vaccine|calcium|sodium|potassium|magnesium|ferrous|normal|acid)$/;
const NOT_A_NAME = /^(?:tab|tabs|cap|caps|inj|syr|syrup|susp|cream|ear|eye|drop|new|the|ยา|mg|mcg|iu|ml|เม็ด|ขวด|หลอด)$/;
/** What drugs of one name have in common: its first real word. '' when there is none. */
export function nameKey(name: string): string {
  const words = (dropLeadingStrength(name).toLowerCase().match(/[a-z][a-z0-9]{2,}|[ก-๙]{3,}/g) ?? []).filter((w) => !NOT_A_NAME.test(w));
  const first = words[0]; if (!first) return '';
  if (!GENERAL.test(first)) return first;
  const second = /^vitamin\s+([a-z]\d*)\b/i.exec(dropLeadingStrength(name))?.[1]?.toLowerCase() ?? words[1];
  return second ? first + ' ' + second : first;
}

export interface SameName { med: Med; others: Med[] }
/** Every drug in use that shares its name with another one, by id and by code. */
export function sameNames(meds: readonly Med[]): Map<string, SameName> {
  const groups = new Map<string, Med[]>();
  for (const m of meds) { if (!m.active) continue; const k = nameKey(m.name); if (k) groups.set(k, [...(groups.get(k) ?? []), m]); }
  const out = new Map<string, SameName>();
  for (const g of groups.values()) if (g.length > 1) for (const med of g) {
    const row = { med, others: g.filter((x) => x !== med) };
    out.set(med.id, row); if (med.code) out.set(med.code, row);
  }
  return out;
}

/** Words that say nothing about which drug it is: the form (shown as a mark of its own), the list it is on, a brand in brackets. */
const PLAIN = /^(?:pl|due|tab|tabs|tablet|cap|caps|capsule|inj|injection|syr|syrup|sus|susp|new|hcl)$/;
const wordsOf = (s: string) => s.replace(/\([^()]*[a-z]{4,}[^()]*\)/gi, ' ').split(/[\s()\-–.,]+|(?=\+)/).filter((w) => w && !/^\d|^ซีซี$/.test(w) && !PLAIN.test(w.toLowerCase()));
/** How `other` is told apart from `med` besides strength and form: "SR", "mononitrate", "+ADRENALINE". Usually nothing. */
export function differsBy(med: Pick<Med, 'name' | 'unit'>, other: Pick<Med, 'name' | 'unit'>): string {
  const mine = new Set(wordsOf(nameParts(med).name).map((w) => w.toLowerCase()));
  return wordsOf(nameParts(other).name).filter((w) => !mine.has(w.toLowerCase())).join(' ');
}

// The requisition prints a drug the way the hospital's own sheet does: name, strength and unit in columns of their own. The app keeps them in one string
// ("Furosemide tab (Lasix) - PL 40 mg. เม็ด" with the unit "เม็ด"), so they are taken apart here. Nothing is guessed: what cannot be told apart stays in the name.

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Words that may stand in a strength beside figures. */
const DOSE = /^(?:mg|mcg|µg|ug|g|gm|gram|กรัม|ม\.?ก|มก|มล|ml|cc|ซีซี|l|u|iu|unit|units|meq|mu|lf|dose|dos|doses|w|v|x)$/i;
const FORM = /\s*(?:เม็ด|แค[็]?[ปบ]ซูล|capsules?|tablets?|tabs?|ขวด|หลอด|ซอง|กล่อง|กระปุก|แผง|ห่อ|ถุง|ลูก|แท่ง|vials?|amphules?|ampoules?|amps?\.?|syringes?|nebules?|bottles?|inhaler|suppositor(?:y|ies)|implant)(?:\s*(?:ed|mdi))?\.?\s*(?:\([^()]*\)?)?$/i;

const isDose = (t: string): boolean => {
  if (t.includes(')') && !t.includes('(')) return false; // the end of a remark in brackets
  const parts = t.replace(/ม\.ก\.?/g, 'มก').replace(/(\d)([a-zµก-๙])/gi, '$1 $2').split(/[\s/+*:%;()-]+|\.(?!\d)|,(?!\d)/i).filter(Boolean);
  return parts.length ? parts.every((p) => /^\d[\d.,]*$/.test(p) || /^\.\d+$/.test(p) || DOSE.test(p)) : /^[%/+*().-]+$/.test(t);
};

export function reqNameParts(name: string, unit: string): { name: string; strength: string } {
  let s = flat(name);
  const u = flat(unit);
  if (/[^\d\s.]/.test(u) && !DOSE.test(u) && s.toLowerCase().endsWith(' ' + u.toLowerCase())) s = s.slice(0, -u.length).trim();
  else if (FORM.test(s) && s.replace(FORM, '')) s = s.replace(FORM, '');
  const tokens = s.replace(/(?:\s+[.-]|\s+\.\s*ml\.?)+$/i, '').split(' ');
  let i = tokens.length;
  while (i > 1 && isDose(tokens[i - 1]!)) i--;
  const from = i;
  while (i < tokens.length && !/\d/.test(tokens[i]!)) i++; // a strength starts with a figure: "- PL 5 mg." leaves the dash with the name
  if (i >= tokens.length) return { name: tokens.slice(0, from).join(' ').replace(/\s+[.-]$/, ''), strength: '' };
  let dose = tokens.slice(i);
  const bare = (a: string[]) => a.join('').replace(/\./g, '').toLowerCase();
  for (let k = 1; k < dose.length; k++) if (bare(dose.slice(0, k)) === bare(dose.slice(k))) { dose = dose.slice(k); break; } // "Clonazepam 2 mg 2 mg."
  return { name: tokens.slice(0, i).join(' ').replace(/\s+\.$/, ''), strength: dose.join(' ') };
}

/** One spelling per form, the size of the container kept: "Amphule (1 ml.)" → "Amp (1 ml.)", "30 dose/กล่อง" → "กล่อง (30 dose)". */
export function reqUnit(unit: string): string {
  let u = flat(unit).replace(/^1 (?=\D)/, '').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/(\S)\(/g, '$1 (');
  const per = /^(\d[^/]*)\/\s*(\D+)$/.exec(u); if (per) u = per[2]!.trim() + ' (' + per[1]!.trim() + ')';
  return u.replace(/^(?:tablets?|tabs?)\b\.?/i, 'เม็ด').replace(/^(?:capsules?\b|แค[็]?[ปบ]ซูล)/i, 'แคปซูล').replace(/^(?:amphules?|ampoules?|amps?)\b\.?/i, 'Amp').replace(/^vial\b/i, 'Vial').replace(/^syringe\b/i, 'Syringe').replace(/^nebule\b/i, 'Nebule');
}

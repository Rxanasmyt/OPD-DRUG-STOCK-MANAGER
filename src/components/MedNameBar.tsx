import type { CSSProperties, ReactNode } from 'react';
import { medColor } from '../utils/color';
import { dropLeadingStrength, nameParts } from '../utils/sameName';
import { RowName } from './RowName';
import { FormMark, useSameName } from './SameName';

/**
 * The drug name as a "bar": the generic/brand name big and bold, and the strength + form (everything from the first digit on)
 * as a tinted pill beside it — so a pharmacist hunting for "METFORMIN" sees it first and the "500 mg เม็ด" second, instead of
 * reading one flat line. The tint is the drug's own colour (same hue as its MedDot / left stripe), so the bar and the row
 * agree. 'row' sits at the top of a list row; 'sheet' is the hero header of a confirm sheet (bigger, with a colour wash).
 *
 * The two visible pieces are aria-hidden and the full name is repeated once as visually-hidden text, so a screen reader (and a text search)
 * still meets one natural "AMLODIPINE 10 mg เม็ด" instead of two fragments.
 */
export function splitMedName(name: string): { primary: string; dose: string } {
  // The strength is the first number that STARTS a word, outside any parentheses, and is followed by more text (its unit/form). That skips digits that
  // belong to the name itself: "B-100 Complex", "VITAMIN B6", "K1", "CEFTRIAZONE(CEF-3)", "DTG/3TC/TDF", "TRIAMCINOLONE (5g) Cr.", "… amp 1".
  let depth = 0;
  for (let i = 0; i < name.length; i++) {
    const c = name[i]!;
    if (c === '(' || c === '（') depth++;
    else if (c === ')' || c === '）') depth = Math.max(0, depth - 1);
    else if (depth === 0 && c >= '0' && c <= '9' && (i === 0 || /\s/.test(name[i - 1]!))) {
      const num = /^\d[\d.,]*(?:\s*[+/]\s*\d[\d.,]*)*/.exec(name.slice(i))![0];
      if (/\S/.test(name.slice(i + num.length))) {
        const primary = name.slice(0, i).trim();
        // strength-first names ("10 mg. AMLODIPINE") have nothing before the number — keep them whole rather than show an empty bar
        return primary ? { primary, dose: name.slice(i).trim() } : { primary: name, dose: '' };
      }
    }
  }
  return { primary: name, dose: '' };
}

export function MedNameBar({ name, code, variant = 'row', children, style, onOpen, openTitle }: {
  name: string; code: string; variant?: 'row' | 'sheet'; children?: ReactNode; style?: CSSProperties;
  /** the name becomes the row's button (see RowName) */
  onOpen?: () => void; openTitle?: string;
}) {
  const twin = useSameName(code), med = twin && { ...twin.med, name }, parts = med && nameParts(med);
  const plain = splitMedName(dropLeadingStrength(name)), primary = parts ? parts.name : plain.primary, dose = parts ? parts.strength : plain.dose;
  const text = (
    <>
      {primary !== name && <span className="mn-sr">{name}</span>}
      <span className="mn-name" aria-hidden={primary !== name ? true : undefined}>{primary}</span>
    </>
  );
  return (
    <div className="mn-bar" data-variant={variant} style={{ ['--mc' as string]: medColor(code), ...style }}>
      {onOpen ? <RowName onOpen={onOpen} title={openTitle}>{text}</RowName> : text}
      {dose && <span className={med ? 'mn-dose sn-dose' : 'mn-dose'} aria-hidden="true">{dose}</span>}
      {med && <span aria-hidden="true" className="sn-marks"><FormMark med={med} /></span>}
      {children}
    </div>
  );
}

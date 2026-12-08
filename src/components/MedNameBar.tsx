import type { CSSProperties, ReactNode } from 'react';
import { medColor } from '../utils/color';
import { splitTitleForDisplay } from '../utils/labelName';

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
  const { name: primary, dose } = splitTitleForDisplay(name);
  // strength-first names ("10 mg. AMLODIPINE") have nothing before the first digit — keep them whole rather than show an empty bar
  return primary ? { primary, dose } : { primary: name, dose: '' };
}

export function MedNameBar({ name, code, variant = 'row', children, style }: {
  name: string; code: string; variant?: 'row' | 'sheet'; children?: ReactNode; style?: CSSProperties;
}) {
  const { primary, dose } = splitMedName(name);
  return (
    <div className="mn-bar" data-variant={variant} style={{ ['--mc' as string]: medColor(code), ...style }}>
      {dose && <span className="mn-sr">{name}</span>}
      <span className="mn-name" aria-hidden={dose ? true : undefined}>{primary}</span>
      {dose && <span className="mn-dose" aria-hidden="true">{dose}</span>}
      {children}
    </div>
  );
}

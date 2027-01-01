// Marks for drugs that share a name (utils/sameName.ts): strength in a dark pill, form with its picture, and, where an amount is typed, what else goes by that name.
import { createContext, useContext } from 'react';
import type { Med, MedId } from '../types';
import { FORM_LABEL, differsBy, medForm, nameParts, type FormKind, type SameName } from '../utils/sameName';
import { Glyph } from './Glyph';
import { WardBadge } from './WardBadge';

/** Filled by AppProvider. Empty elsewhere: every name then shows plainly. */
export const SameNameCtx = createContext<ReadonlyMap<string, SameName>>(new Map());
export const useSameName = (idOrCode: string | null | undefined): SameName | undefined => useContext(SameNameCtx).get(idOrCode ?? '');

const PICTURE: Record<FormKind, string> = { tab: 'tablet', cap: 'pill', inj: 'syringe', liq: 'bottle', top: 'brush', inh: 'wind', eye: 'eye', ear: 'ear', supp: 'pill', enema: 'bottle', troche: 'tablet', powder: 'box' };

export function FormMark({ med }: { med: Pick<Med, 'name' | 'unit' | 'dosageForm'> }) {
  const k = medForm(med);
  return k ? <span className="sn-form" data-k={k}><Glyph e={PICTURE[k]} size={14} />{FORM_LABEL[k]}</span> : null;
}

/** A drug name inside a line of text. One with namesakes gets its marks; any other is the plain name. */
export function MedText({ m }: { m: { id?: string | null | undefined; name: string } }) {
  const s = useSameName(m.id);
  if (!s) return <>{m.name}</>;
  const med = { ...s.med, name: m.name }, p = nameParts(med); // an old entry keeps the name of its day
  return (
    <span className="sn-text">
      <span className="mn-sr">{m.name}</span>
      <span aria-hidden="true">{p.name}</span>{' '}
      <span className="sn-marks" aria-hidden="true">{p.strength && <b className="sn-dose">{p.strength}</b>}<FormMark med={med} /></span>
    </span>
  );
}

/** Beside the amount: the other drugs of this name, so that the wrong one is noticed before anything is saved. With `onPick` a press changes over to it. */
export function SameNameStrip({ med, onPick, place = 'floor' }: { med: Med; onPick?: ((id: MedId) => void) | undefined; place?: 'floor' | 'sub' }) {
  const s = useSameName(med.id);
  if (!s) return null;
  const at = (o: Med) => (place === 'sub' ? o.binSub : o.bin) || o.bin;
  return (
    <div className="sn-strip" role="note" data-testid="same-name">
      <p><Glyph e="warn" size={16} /> <span>ชื่อนี้มี <b>{s.others.length + 1} แบบ</b> — ตรวจขนาดและรูปแบบให้ตรง{onPick ? ' · ไม่ใช่ตัวนี้ แตะเปลี่ยน' : ' · แบบอื่นคือ'}</span></p>
      <div>{s.others.map((o) => {
        const inner = <>{differsBy(med, o) && <span>{differsBy(med, o)}</span>}<b>{nameParts(o).strength}</b><FormMark med={o} /><WardBadge med={o} />{at(o) && <small>ชั้น {at(o)}</small>}</>;
        return onPick ? <button key={o.id} type="button" aria-label={'เปลี่ยนเป็น ' + o.name} onClick={() => onPick(o.id)}>{inner}</button> : <span key={o.id} className="sn-other">{inner}</span>;
      })}</div>
    </div>
  );
}

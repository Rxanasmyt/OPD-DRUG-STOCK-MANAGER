// "ยอดไม่ตรง" under a line of "ลงตามใบ": what really stands on the shelf, or in the substock, is entered without leaving the sheet.
// Owner's question, Jan 2027: "กรณีที่จำนวนหน้าชั้นวางยาไม่ตรงกับความเป็นจริงสามารถปรับอะไรได้มั้ย". The goods have been moved by then while the sheet has
// not been saved yet, so the same number means two things. It is asked, never guessed: a count that already holds the picked boxes would book them twice.
import { useEffect, useRef, useState } from 'react';
import { digitsOnly, nf } from '../utils/format';
import { entered } from '../utils/saveReview';
import { binDisplayAll } from '../store/selectors';
import type { Med } from '../types';

export type CountPlace = 'floor' | 'sub';

export function SheetCount({ med, place, picked, system, busy, draft = '', onType, onSave, onClose }: {
  med: Med; place: CountPlace; /** written on the line, not saved yet */ picked: number; system: number; busy: boolean;
  /** typed earlier and not saved, in the drug's own unit; kept until it is saved or given up */ draft?: string; onType?: (v: string) => void;
  onSave: (before: number, how: string | undefined) => void; onClose: () => void;
}) {
  const first = useRef<HTMLInputElement | null>(null), last = useRef<HTMLInputElement | null>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  const pack = med.packSize && med.packSize > 1 ? med.packSize : 0;
  const [box, setBox0] = useState(() => (pack && draft !== '' ? String(Math.floor(+draft / pack)) : '')), [rest, setRest0] = useState(() => (draft === '' ? '' : pack ? (+draft % pack ? String(+draft % pack) : '') : draft)), [moved, setMoved] = useState<boolean | null>(null);
  const keep = (b: string, r: string) => onType?.(b === '' && r === '' ? '' : String((parseInt(b, 10) || 0) * pack + (parseInt(r, 10) || 0)));
  const setBox = (v: string) => { setBox0(v); keep(v, rest); }, setRest = (v: string) => { setRest0(v); keep(box, v); };
  const typed = box !== '' || rest !== '', counted = (parseInt(box, 10) || 0) * pack + (parseInt(rest, 10) || 0);
  const asks = picked > 0, known = !asks || moved !== null, floor = place === 'floor';
  const before = asks && moved ? counted + (floor ? -picked : picked) : counted;
  const p = entered(picked, med).amount, where = floor ? 'บนชั้น' : 'ใน substock';
  const how = asks && moved ? 'นับได้ ' + nf(counted) + (floor ? ' รวมที่เพิ่งเติม ' : ' หลังหยิบออก ') + nf(picked) : undefined;
  const app = entered(system, med), ok = !busy && typed && known && before >= 0, place1 = (floor ? binDisplayAll(med) : med.binSub) || '';
  return (
    <div className="rs-count" data-loc={place} data-testid="sheet-count" role="group" aria-label={'นับ' + where + ' ' + med.name}>
      <b className="rs-ch">{floor ? 'นับชั้นวางยา' : 'นับ substock'}{place1 && ' ' + place1}<small>ในแอป {app.amount}{app.eq && ' (' + nf(system) + ' ' + med.unit + ')'}</small></b>
      <div className="rs-cf">
        {pack > 0 && <label><input ref={first} inputMode="numeric" enterKeyHint="next" onKeyDown={(e) => { if (e.key === 'Enter') last.current?.focus(); }} value={box} onChange={(e) => setBox(digitsOnly(e.target.value))} aria-label={'นับได้กี่กล่อง ' + med.name} /> กล่อง <small>×{nf(pack)}</small></label>}
        <label><input ref={(el) => { last.current = el; if (!pack) first.current = el; }} inputMode="numeric" enterKeyHint="done" onKeyDown={(e) => { if (e.key === 'Enter' && ok) { e.currentTarget.blur(); onSave(before, how); } }} value={rest} onChange={(e) => setRest(digitsOnly(e.target.value))} aria-label={'นับได้กี่' + med.unit + ' ' + med.name} /> {pack > 0 ? 'เศษ ' : ''}{med.unit}</label>
      </div>
      {asks && <div className="rs-cq" role="group" aria-label="นับตอนไหน">
        <button type="button" aria-pressed={moved === false} onClick={() => setMoved(false)}>{floor ? 'นับก่อนเติม' : 'นับก่อนหยิบ'}<small>{floor ? 'ยังไม่รวม ' : 'ยังรวม '}{p}</small></button>
        <button type="button" aria-pressed={moved === true} onClick={() => setMoved(true)}>{floor ? 'นับหลังเติม' : 'นับหลังหยิบ'}<small>{floor ? 'รวม ' : 'ไม่รวม '}{p} แล้ว</small></button>
      </div>}
      {typed && known && (before < 0
        ? <p className="rs-red" role="alert">นับได้น้อยกว่าที่เพิ่งเติม ({p}) ตรวจอีกครั้ง</p>
        : asks && <p>{floor ? 'ก่อนเติม' : 'ก่อนหยิบ'} {nf(before)} → ลงใบแล้ว <b>{nf(before + (floor ? picked : -picked))}</b> {med.unit}</p>)}
      <div className="rs-cb">
        <button type="button" className="rs-cx" onClick={() => { onType?.(''); onClose(); }}>ยกเลิก</button>
        <button type="button" className="rs-full" aria-pressed="true" data-testid="sheet-count-save" disabled={!ok} onClick={() => onSave(before, how)}>{busy ? 'กำลังบันทึก…' : typed ? 'บันทึก ' + nf(counted) + ' ' + med.unit : 'บันทึกที่นับได้'}</button>
      </div>
    </div>
  );
}

// "ยอดไม่ตรง" under a line of "ลงตามใบ": what really stands on the shelf, or in the substock, is entered without leaving the sheet.
// Owner's question, Jan 2027: "กรณีที่จำนวนหน้าชั้นวางยาไม่ตรงกับความเป็นจริงสามารถปรับอะไรได้มั้ย". The goods have been moved by then while the sheet has
// not been saved yet, so the same number means two things. It is asked, never guessed: a count that already holds the picked boxes would book them twice.
import { useState } from 'react';
import { digitsOnly, nf } from '../utils/format';
import { entered } from '../utils/saveReview';
import type { Med } from '../types';

export type CountPlace = 'floor' | 'sub';

export function SheetCount({ med, place, picked, system, busy, onSave, onClose }: {
  med: Med; place: CountPlace; /** written on the line, not saved yet */ picked: number; system: number; busy: boolean;
  onSave: (before: number, how: string | undefined) => void; onClose: () => void;
}) {
  const pack = med.packSize && med.packSize > 1 ? med.packSize : 0;
  const [box, setBox] = useState(''), [rest, setRest] = useState(''), [moved, setMoved] = useState<boolean | null>(null);
  const typed = box !== '' || rest !== '', counted = (parseInt(box, 10) || 0) * pack + (parseInt(rest, 10) || 0);
  const asks = picked > 0, known = !asks || moved !== null, floor = place === 'floor';
  const before = asks && moved ? counted + (floor ? -picked : picked) : counted;
  const p = entered(picked, med).amount, where = floor ? 'บนชั้น' : 'ใน substock';
  const how = asks && moved ? 'นับได้ ' + nf(counted) + (floor ? ' รวมที่เพิ่งเติม ' : ' หลังหยิบออก ') + nf(picked) : undefined;
  return (
    <div className="rs-count" data-testid="sheet-count" role="group" aria-label={'นับ' + where + ' ' + med.name}>
      <b>นับได้จริง{where} <small>(ในแอป {nf(system)} {med.unit})</small></b>
      <div className="rs-cf">
        {pack > 0 && <label><input inputMode="numeric" enterKeyHint="next" value={box} onChange={(e) => setBox(digitsOnly(e.target.value))} aria-label={'นับได้กี่กล่อง ' + med.name} /> กล่อง <small>×{nf(pack)}</small></label>}
        <label><input inputMode="numeric" enterKeyHint="done" value={rest} onChange={(e) => setRest(digitsOnly(e.target.value))} aria-label={'นับได้กี่' + med.unit + ' ' + med.name} /> {pack > 0 ? 'เศษ ' : ''}{med.unit}</label>
      </div>
      {asks && <div className="rs-cq" role="group" aria-label="นับตอนไหน">
        <button type="button" aria-pressed={moved === false} onClick={() => setMoved(false)}>{floor ? 'นับก่อนเติม' : 'นับก่อนหยิบ'}<small>{floor ? 'ยังไม่รวม ' : 'ยังรวม '}{p}</small></button>
        <button type="button" aria-pressed={moved === true} onClick={() => setMoved(true)}>{floor ? 'นับหลังเติม' : 'นับหลังหยิบ'}<small>{floor ? 'รวม ' : 'ไม่รวม '}{p} แล้ว</small></button>
      </div>}
      {typed && known && (before < 0
        ? <p className="rs-red" role="alert">นับได้น้อยกว่าที่เพิ่งเติม ({p}) ตรวจอีกครั้ง</p>
        : asks && <p>{floor ? 'ก่อนเติม' : 'ก่อนหยิบ'} {nf(before)} → ลงใบแล้ว <b>{nf(before + (floor ? picked : -picked))}</b> {med.unit}</p>)}
      <div className="rs-cb">
        <button type="button" className="rs-cx" onClick={onClose}>ยกเลิก</button>
        <button type="button" className="rs-full" aria-pressed="true" data-testid="sheet-count-save" disabled={busy || !typed || !known || before < 0} onClick={() => onSave(before, how)}>{busy ? 'กำลังบันทึก…' : 'แก้ยอด' + (floor ? 'ชั้น' : ' substock')}</button>
      </div>
    </div>
  );
}

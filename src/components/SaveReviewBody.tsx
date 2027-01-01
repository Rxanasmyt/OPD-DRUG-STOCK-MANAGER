// What is about to be written, read back before it is: which drug, how much, and what each balance becomes. Shown by ConfirmDialog.
// Owner's request, Jan 2027: pressing save must ask first, and the question must say exactly what is being entered.
import { useRef } from 'react';
import { useApp } from '../store/AppContext';
import type { MedId, SaveReview } from '../types';
import { nf } from '../utils/format';
import { Glyph } from './Glyph';
import { MedNameBar } from './MedNameBar';
import { MedText } from './SameName';

/** The balances as they are NOW, not as they were when the question opened: a colleague's refill, receipt or deduction booked on another device meanwhile
 * would otherwise make the question promise a number the save does not give. Once answered (`live` false) it stands still while the dialog leaves. */
function useMoves(r: SaveReview, live: boolean) {
  const { state, sub } = useApp(), held = useRef<{ r: SaveReview; moves: NonNullable<SaveReview['moves']>; note: string | null } | null>(null);
  if (live || held.current?.r !== r) {
    const m = r.drug && state.meds.find((x) => x.id === r.drug!.id), moves = (r.moves ?? []).map((v) => {
      const from = m ? (v.place === 'substock' ? sub(m.id as MedId) : m.floor) : v.from;
      return { ...v, from, to: v.by === undefined ? v.to : Math.max(0, from + v.by) };
    });
    const changed = moves.filter((v, i) => v.from !== r.moves![i]!.from), short = moves.find((v) => v.place === 'substock' && v.by !== undefined && v.from + v.by < 0);
    held.current = { r, moves, note: !changed.length ? null : 'เครื่องอื่นเพิ่งบันทึกยานี้ ยอด ' + changed.map((v) => v.place).join(' และ ') + ' เปลี่ยนไปแล้ว'
      + (short ? ' — substock เหลือ ' + nf(short.from) + ' ' + short.unit + ' ไม่พอ ให้กลับไปแก้จำนวน' : changed.some((v) => v.by === undefined) ? ' — นับใหม่อีกครั้งก่อนยืนยัน' : ' ตัวเลขด้านบนเป็นยอดล่าสุด') };
  }
  return held.current!;
}

export function SaveReviewBody({ r, live = true }: { r: SaveReview; live?: boolean }) {
  const { moves, note } = useMoves(r, live);
  return (
    <div className="sv" data-testid="save-review">
      <div className="dlg-title">{r.title.replace(/ ถูกต้องไหม\?$/, '')}{/ ถูกต้องไหม\?$/.test(r.title) && <> <span style={{ whiteSpace: 'nowrap' }}>ถูกต้องไหม?</span></>}</div>
      {r.drug && <MedNameBar variant="sheet" name={r.drug.name} code={r.drug.code} />}
      {r.amount && <p className="sv-amt"><b>{r.amount}</b>{r.eq && <span>{r.eq}</span>}</p>}
      {moves.length > 0 && (
        <div className="sv-moves">{moves.map((m) => (
          <div key={m.place} data-place={m.place === 'substock' ? 'sub' : 'floor'}>
            <small>{m.place}</small>
            <span><i>{nf(m.from)}</i><em aria-label="เป็น">→</em><b>{nf(m.to)}</b></span>
            <small>{m.to === m.from ? 'ยอดไม่เปลี่ยน' : (m.to > m.from ? 'เพิ่ม ' : 'ลด ') + nf(Math.abs(m.to - m.from))} {m.unit}</small>
          </div>
        ))}</div>
      )}
      {!!r.items?.length && (
        <ul className="sv-list">{[...r.items].sort((a, b) => Number(!!b.warn) - Number(!!a.warn)).map((x, i) => <li key={i} data-warn={x.warn ? '1' : undefined}><span><MedText m={x} /></span><b>{x.text}</b>{x.warn && <p role="alert"><Glyph e="warn" size={15} /><span>{x.warn}</span></p>}</li>)}</ul>
      )}
      {!!r.facts?.length && <dl className="sv-facts">{r.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {note && <p className="sv-warn" role="alert"><Glyph e="warn" size={18} /><span>{note}</span></p>}
      {r.warn?.map((w) => <p key={w} className="sv-warn" data-stop={r.stop ? '1' : undefined} role="alert"><Glyph e="warn" size={18} /><span>{w}</span></p>)}
    </div>
  );
}

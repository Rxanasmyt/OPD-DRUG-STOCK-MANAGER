// What is about to be written, read back before it is: which drug, how much, and what each balance becomes. Shown by ConfirmDialog.
// Owner's request, Jan 2027: pressing save must ask first, and the question must say exactly what is being entered.
import type { SaveReview } from '../types';
import { nf } from '../utils/format';
import { Glyph } from './Glyph';
import { MedNameBar } from './MedNameBar';
import { MedText } from './SameName';

export function SaveReviewBody({ r }: { r: SaveReview }) {
  return (
    <div className="sv" data-testid="save-review">
      <div className="dlg-title">{r.title.replace(/ ถูกต้องไหม\?$/, '')}{/ ถูกต้องไหม\?$/.test(r.title) && <> <span style={{ whiteSpace: 'nowrap' }}>ถูกต้องไหม?</span></>}</div>
      {r.drug && <MedNameBar variant="sheet" name={r.drug.name} code={r.drug.code} />}
      {r.amount && <p className="sv-amt"><b>{r.amount}</b>{r.eq && <span>{r.eq}</span>}</p>}
      {!!r.moves?.length && (
        <div className="sv-moves">{r.moves.map((m) => (
          <div key={m.place} data-place={m.place === 'substock' ? 'sub' : 'floor'}>
            <small>{m.place}</small>
            <span><i>{nf(m.from)}</i><em aria-label="เป็น">→</em><b>{nf(m.to)}</b></span>
            <small>{m.to === m.from ? 'ยอดไม่เปลี่ยน' : (m.to > m.from ? 'เพิ่ม ' : 'ลด ') + nf(Math.abs(m.to - m.from))} {m.unit}</small>
          </div>
        ))}</div>
      )}
      {!!r.items?.length && (
        <ul className="sv-list">{r.items.map((x, i) => <li key={i}><span><MedText m={x} /></span><b>{x.text}</b></li>)}</ul>
      )}
      {!!r.facts?.length && <dl className="sv-facts">{r.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {r.warn?.map((w) => <p key={w} className="sv-warn" data-stop={r.stop ? '1' : undefined} role="alert"><Glyph e="warn" size={18} /><span>{w}</span></p>)}
    </div>
  );
}

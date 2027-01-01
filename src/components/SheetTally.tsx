// How far a count on an electronic sheet has come, what it found, and the way to the next drug.
import { nf } from '../utils/format';
import { MedText } from './SameName';
import { placeOf, type CountLine } from './SheetCountTable';

export type SheetView = 'all' | 'left' | 'diff';
export const isDiff = (x: CountLine): boolean => !!x.at && !!x.tx && x.tx.qty !== 0;
export const viewed = <T extends CountLine>(lines: readonly T[], view: SheetView): T[] => { const s = view === 'all' ? [] : lines.filter((x) => (view === 'left' ? !x.at : isDiff(x))); return s.length ? s : [...lines]; };

export function SheetProgress({ done, of, word }: { done: number; of: number; word: string }) {
  return <><div className="rs-prog" aria-hidden="true"><i style={{ width: of ? (done / of) * 100 + '%' : 0 }} /></div>{of > 0 && done === of && <p className="rs-stamp" role="status"><span>{word} {nf(of)} รายการ</span></p>}</>;
}

export function SheetTally({ lines, view, onView }: { lines: readonly CountLine[]; view: SheetView; onView: (v: SheetView) => void }) {
  const left = lines.filter((x) => !x.at).length, diff = lines.filter(isDiff).length, done = lines.length - left;
  const chip = (v: SheetView, n: number, text: string, id: string) => n > 0 && n < lines.length && <button type="button" data-v={v} data-testid={id} aria-pressed={view === v} onClick={() => onView(view === v ? 'all' : v)}>{text} <b>{nf(n)}</b></button>;
  return (
    <>
      <SheetProgress done={done} of={lines.length} word="นับครบ" />
      {done > 0 && (left > 0 || diff > 0) && <div className="rs-tally" role="group" aria-label="ดูเฉพาะ">{chip('left', left, 'ยังไม่นับ', 'hide-done')}{chip('diff', diff, 'แก้ยอด', 'show-diff')}{view !== 'all' && <button type="button" onClick={() => onView('all')}>ดูทั้งหมด</button>}</div>}
    </>
  );
}

/** Brings the next drug to the middle of the page. It only leads there: whether the balance agrees is for whoever stands at the shelf to say. */
export function NextBar({ lines, after, onGo, end }: { lines: readonly CountLine[]; after: string | null; onGo: (id: string) => void; end: { text: string; go: () => void } | null }) {
  const k = lines.findIndex((x) => x.m.id === after), next = [...lines.slice(k + 1), ...lines.slice(0, k + 1)].find((x) => !x.at), done = lines.filter((x) => x.at).length;
  if (!lines.length || (!next && !end)) return null;
  const r = 15.5, c = 2 * Math.PI * r;
  return (
    <div className="tf-bar rs-bar rs-nb" data-testid="count-bar">
      <svg viewBox="0 0 38 38" aria-hidden="true"><circle cx="19" cy="19" r={r} /><circle cx="19" cy="19" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - done / lines.length)} /><text x="19" y="22.6">{Math.floor((done / lines.length) * 100)}%</text></svg>
      <span>นับแล้ว <b>{nf(done)}/{nf(lines.length)}</b>{next && <small>ต่อไป <b>{placeOf(next.m, next.place ?? 'floor')}</b> <MedText m={next.m} /></small>}</span>
      {next ? <button type="button" className="btn-primary" data-testid="count-next" onClick={() => onGo(next.m.id)}>ตัวถัดไป</button>
        : <button type="button" className="btn-primary" data-testid="count-end" onClick={end!.go}>{end!.text}</button>}
    </div>
  );
}

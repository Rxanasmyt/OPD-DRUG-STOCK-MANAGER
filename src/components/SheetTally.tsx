// How far a count on an electronic sheet has come, what it found, and the way to the next drug.
import { useState } from 'react';
import { nf } from '../utils/format';
import { Glyph } from './Glyph';
import { MedText } from './SameName';
import { placeOf, type CountLine } from './SheetCountTable';

export type SheetView = 'all' | 'left' | 'diff';
export const isDiff = (x: CountLine): boolean => !!x.at && !!x.tx && x.tx.qty !== 0;
/** Which lines are on the page. The list stands still while it is being counted: a line that is counted after "ยังไม่นับ" was pressed keeps its place. If it left the
 * moment its answer came, everything below would move up under the finger, and the next tap would tick another drug. */
export function useSheetView<T extends CountLine>(lines: readonly T[]): { view: SheetView; setView: (v: SheetView) => void; shown: T[] } {
  const [s, set] = useState<{ view: SheetView; ids: ReadonlySet<string> }>({ view: 'all', ids: new Set() });
  const fits = (x: CountLine, v: SheetView) => v === 'all' || (v === 'left' ? !x.at : isDiff(x));
  const setView = (v: SheetView) => set({ view: v, ids: new Set(v === 'all' ? [] : lines.filter((x) => fits(x, v)).map((x) => x.m.id as string)) });
  const shown = lines.filter((x) => fits(x, s.view) || s.ids.has(x.m.id));
  return { view: s.view, setView, shown: shown.length ? shown : [...lines] };
}

export function SheetProgress({ done, of, word }: { done: number; of: number; word: string }) {
  return <><div className="rs-prog" aria-hidden="true"><i style={{ width: of ? (done / of) * 100 + '%' : 0 }} /></div>{of > 0 && done === of && <p className="rs-stamp" role="status"><span>{word} {nf(of)} รายการ</span></p>}</>;
}

export function SheetTally({ lines, view, onView }: { lines: readonly CountLine[]; view: SheetView; onView: (v: SheetView) => void }) {
  const left = lines.filter((x) => !x.at).length, diff = lines.filter(isDiff).length, done = lines.length - left;
  // Always there, never more or fewer rows of it: a strip that appears with the first tick would push the table down under the finger.
  const chip = (v: SheetView, n: number, text: string, id: string) => <button type="button" data-v={v} data-testid={id} aria-pressed={view === v} disabled={!n} onClick={() => onView(view === v ? 'all' : v)}>{text} <b>{nf(n)}</b></button>;
  return (
    <>
      <SheetProgress done={done} of={lines.length} word="นับครบ" />
      {lines.length > 0 && <div className="rs-tally" role="group" aria-label="ดูเฉพาะ">{chip('all', lines.length, 'ทั้งหมด', 'show-all')}{chip('left', left, 'ยังไม่นับ', 'hide-done')}{chip('diff', diff, 'แก้ยอด', 'show-diff')}</div>}
    </>
  );
}

/** Brings the next drug to the middle of the page. It only leads there: whether the balance agrees is for whoever stands at the shelf to say. */
export function NextBar({ lines, after, onGo, end }: { lines: readonly CountLine[]; after: string | null; onGo: (id: string) => void; end: { text: string; go: () => void } | null }) {
  const k = lines.findIndex((x) => x.m.id === after), next = [...lines.slice(k + 1), ...lines.slice(0, k + 1)].find((x) => !x.at && !x.busy), done = lines.filter((x) => x.at).length;
  if (!lines.length || (!next && (!end || done < lines.length))) return null;
  const r = 15.5, c = 2 * Math.PI * r;
  return (
    <div className="tf-bar rs-bar rs-nb" data-testid="count-bar">
      <svg viewBox="0 0 38 38" aria-hidden="true"><circle cx="19" cy="19" r={r} /><circle cx="19" cy="19" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - done / lines.length)} /><text x="19" y="22.6">{Math.floor((done / lines.length) * 100)}%</text></svg>
      <span>นับแล้ว <b>{nf(done)}/{nf(lines.length)}</b>{next && <small>ต่อไป <b>{placeOf(next.m, next.place ?? 'floor')}</b> <MedText m={next.m} /></small>}</span>
      <button type="button" className="frow-scan" aria-label="ค้นหายาในใบ" title="ค้นหายาในใบ" onClick={() => { const e = document.querySelector<HTMLInputElement>('.rs-find input'); e?.focus({ preventScroll: true }); e?.scrollIntoView?.({ block: 'center' }); }}><Glyph e="search" size={20} /></button>
      {next ? <button type="button" className="btn-primary" data-testid="count-next" onClick={() => onGo(next.m.id)}>ตัวถัดไป</button>
        : <button type="button" className="btn-primary" data-testid="count-end" onClick={end!.go}>{end!.text}</button>}
    </div>
  );
}

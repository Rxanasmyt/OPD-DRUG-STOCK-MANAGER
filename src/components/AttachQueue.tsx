import { useApp } from '../store/AppContext';
import { Glyph } from './Glyph';
import { nf } from '../utils/format';
import { READER_LOST_TEXT } from '../utils/attach';

/** An installed app has no reload button of its own, and some phones keep a failed reader until the page is loaded again. */
export const ReaderReload = ({ notes }: { notes: readonly { why: string }[] }) => (notes.some((n) => n.why === READER_LOST_TEXT)
  ? <button type="button" className="btn-outline aq-reload press-spring" data-testid="reader-reload" onClick={() => window.location.reload()}>โหลดหน้าแอปใหม่</button> : null);

/** Files picked together that wait their turn, and files that could not be used, with the reason. Nothing that was attached disappears without being named. */
export function AttachQueue({ door }: { door: 'hosxp' | 'slip' }) {
  const { state, dropQueued, clearAttachNotes } = useApp();
  const wait = state.attachQueue.filter((q) => q.door === door);
  return (
    <>
      {state.attachNotes.length > 0 && (
        <div className="aq-bad" role="alert" data-testid="attach-notes">
          <Glyph e="⚠️" size={19} />
          <div>{state.attachNotes.map((n, i) => <p key={i}><b>{n.name}</b><span>{n.why}</span></p>)}<ReaderReload notes={state.attachNotes} /></div>
          <button type="button" onClick={clearAttachNotes} aria-label="ปิดข้อความนี้">×</button>
        </div>
      )}
      {wait.length > 0 && (
        <div className="aq" data-testid="attach-queue">
          <b>รอคิวอีก {nf(wait.length)} ไฟล์</b>
          {wait.map((q) => <span key={q.file.name + q.file.lastModified}><i className="clip1">{q.file.name}</i><button type="button" onClick={() => dropQueued(q.file)} aria-label={'เอา ' + q.file.name + ' ออกจากคิว'}>×</button></span>)}
        </div>
      )}
    </>
  );
}

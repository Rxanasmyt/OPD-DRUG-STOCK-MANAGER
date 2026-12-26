import { Glyph } from './Glyph';

/** An admin's "something behind the app stopped" notice: one line on Home, what to do about it only when opened. It used to be a red bar with a paragraph under the header
 * of every screen, above work it has nothing to do with. */
export function SystemNotice({ id, title, how, onHide }: { id: string; title: string; how: string; onHide: () => void }) {
  return (
    <details className="sys-note" role="alert" data-testid={id}>
      <summary><Glyph e="⚠️" size={18} /><b>{title}</b><span className="sys-how">วิธีแก้</span></summary>
      <p>{how}</p>
      <button type="button" className="sys-x" onClick={onHide}>ซ่อนข้อความนี้ในรอบนี้</button>
    </details>
  );
}

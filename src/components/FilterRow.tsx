// Search box + one "กรอง" button, on the long drug lists (เติมหน้างาน, นับสต็อก, จัดการรายการยา).
// Sort order, category and ward used to be three to five rows of buttons above the list: on a phone the first drug sat 460–690px down an 844px
// screen. They are set once in a while, so they now fold behind this button; whatever is not at its default stays visible as a removable tag, so a
// filtered list can never look like the whole list. From 1024px there is room, and the panel is simply always open (styles.css .frow).
import { useId, useState, type ReactNode } from 'react';
import { Glyph } from './Glyph';

export interface ActiveFilter { label: string; clear: () => void }

export function FilterRow({ search, extra, active, children }: { search: ReactNode; extra?: ReactNode; active: ActiveFilter[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="frow" data-open={open ? '1' : '0'} data-testid="filter-row">
      <div className="frow-top">
        <div className="frow-search">{search}</div>
        {extra}
        <button
          type="button" className="frow-btn" data-active={active.length ? '1' : '0'} data-testid="filter-toggle"
          aria-expanded={open} aria-controls={id} aria-label={'เรียงและกรองรายการ' + (active.length ? ' — ใช้อยู่ ' + active.length + ' อย่าง' : '')}
          onClick={() => setOpen((o) => !o)}
        >
          <Glyph e="filter" size={20} />
          <span aria-hidden="true">{open ? 'ปิด' : 'กรอง'}</span>
          {active.length > 0 && <i key={active.length} aria-hidden="true">{active.length}</i>}
        </button>
      </div>
      <div className="frow-panel" id={id} data-testid="filter-panel">
        <div className="frow-in">{children}</div>
      </div>
      {active.length > 0 && (
        <div className="frow-tags" data-testid="filter-tags">
          {active.map((a) => (
            <button key={a.label} type="button" className="frow-tag" onClick={a.clear} aria-label={'เอาตัวกรองออก: ' + a.label}>
              <span className="clip1">{a.label}</span><b aria-hidden="true">✕</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import { MedText } from './SameName';
import { NearSpelling, isNearOnly } from './SearchNotes';
import { findDrugs } from '../utils/drugSearch';
// "ค้นหาทั้งแอป" for wide screens: Ctrl/⌘+K (or the search button at the top of the side menu) opens one box that finds a drug or a page, driven
// entirely from the keyboard — type, ↑↓, Enter. A drug opens the same overview sheet as the box on หน้าหลัก; a page opens as from the menu, so
// role limits and the "ข้อมูลยังไม่ได้บันทึก" question apply as usual.
import { useBackClose } from '../utils/backStack';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useApp } from '../store/AppContext';
import { subQty, hasSubToMove, shelfMinOf } from '../store/selectors';
import { nf } from '../utils/format';
import type { Screen } from '../types';
import { Glyph } from './Glyph';

export interface PalettePage { screen: Screen; label: string; icon: string; words?: string }

export function CommandPalette({ open, onClose, pages }: { open: boolean; onClose: () => void; pages: PalettePage[] }) {
  return open ? <Palette onClose={onClose} pages={pages} /> : null;
}

function Palette({ onClose, pages }: { onClose: () => void; pages: PalettePage[] }) {
  const { state, go, openLookup } = useApp();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const cameFrom = useRef<Element | null>(null);
  useBackClose(true, onClose);
  useEffect(() => {
    cameFrom.current = document.activeElement;
    input.current?.focus();
    return () => { if (cameFrom.current instanceof HTMLElement && cameFrom.current.isConnected) cameFrom.current.focus({ preventScroll: true }); };
  }, []);

  const s = q.trim().toLowerCase();
  const items = useMemo(() => {
    const pg = pages.filter((p) => !s || (p.label + ' ' + (p.words ?? '')).toLowerCase().includes(s)).map((p) => ({ kind: 'page' as const, id: 'p-' + p.screen, page: p }));
    if (!s) return pg;
    const md = findDrugs(state.meds.filter((m) => m.active), s, 8)
      .map((m) => ({ kind: 'med' as const, id: 'm-' + m.id, med: m }));
    return [...md, ...pg.slice(0, 5)];
  }, [s, pages, state.meds]);
  const cur = Math.min(at, items.length - 1);

  const run = (i: number) => {
    const it = items[i];
    if (!it) return;
    onClose();
    if (it.kind === 'med') openLookup(it.med.id); else go(it.page.screen);
  };
  const move = (d: number) => {
    if (!items.length) return;
    const next = (cur + d + items.length) % items.length;
    setAt(next);
    list.current?.children[next]?.scrollIntoView?.({ block: 'nearest' });
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    // Enter also confirms a word in an input method (IME) — that one must not open anything
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); run(cur); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'Tab') e.preventDefault(); // one field, a list driven by the arrows: nothing to tab to, and the page behind stays out of reach
  };

  return (
    <div className="pal-wrap" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pal" role="dialog" aria-modal="true" aria-label="ค้นหาทั้งแอป" onKeyDown={onKey}>
        <div className="pal-top">
          <Glyph e="search" size={22} />
          <input
            ref={input} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="ค้นหายา หรือไปที่หน้า…" aria-label="ค้นหายาหรือหน้าในแอป"
            role="combobox" aria-expanded="true" aria-controls="pal-list" aria-activedescendant={items[cur]?.id}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          />
          <button type="button" className="pal-esc" onClick={onClose} aria-label="ปิดกล่องค้นหา">Esc</button>
        </div>
        <NearSpelling show={items[0]?.kind === 'med' && isNearOnly(state.meds, q)} q={q} />
        <div className="pal-list" id="pal-list" role="listbox" aria-label="ผลการค้นหา" ref={list}>
          {items.map((it, i) => (
            <button key={it.id} id={it.id} type="button" role="option" tabIndex={-1} aria-selected={i === cur} className="pal-item" onClick={() => run(i)} onPointerMove={() => { if (cur !== i) setAt(i); }}>
              {it.kind === 'page' ? (
                <><span className="pal-ico"><Glyph e={it.page.icon} size={20} /></span><span className="pal-name">{it.page.label}</span><small>หน้าในแอป</small></>
              ) : (
                <>
                  <span className="pal-ico"><Glyph e="pill" size={20} /></span>
                  <span className="pal-name"><MedText m={it.med} /><small>{it.med.bin ? 'ชั้น ' + it.med.bin : 'ไม่ระบุชั้น'}</small></span>
                  <span className="pal-qty" data-low={it.med.parFloor > 0 && it.med.floor < shelfMinOf(it.med) ? '1' : '0'}>
                    <b>หน้างาน {nf(it.med.floor)}</b>{hasSubToMove(it.med, subQty(state, it.med.id)) && <small>substock {nf(subQty(state, it.med.id))}</small>}
                  </span>
                </>
              )}
            </button>
          ))}
        </div>
        {items.length === 0 && <div className="pal-none">ไม่พบยาหรือหน้าที่ตรงกับ “{q.trim()}”</div>}
        <div className="pal-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> เลือก</span><span><kbd>Enter</kbd> เปิด</span><span><kbd>Esc</kbd> ปิด</span></div>
      </div>
    </div>
  );
}

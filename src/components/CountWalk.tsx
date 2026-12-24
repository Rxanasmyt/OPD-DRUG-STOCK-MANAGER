import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { binDisplayAll, subQty, type ShelfShortage } from '../store/selectors';
import { digitsOnly, nf, parseIntSafe } from '../utils/format';
import { assessCount } from '../utils/entryGuard';
import type { MedId } from '../types';
import { BottomSheet } from './BottomSheet';
import { Glyph } from './Glyph';
import { MedNameBar } from './MedNameBar';

/** "นับทีละตัว": today's shelf counts one drug at a time, in the order the shelves are walked. On a phone the counting screen showed half a drug under its
 * switches and explanations, and the ten drugs of the day sit on ten different shelves. Saving goes through the same commitCount as the list, so every
 * check (wrong place, an extra digit, a zero for stock that exists) still asks. What is typed stays in the list too if the walk is closed half way. */
export function CountWalk({ ids, shortages, onClose, onMore }: { ids: readonly string[] | null; shortages: Map<string, ShelfShortage>; onClose: () => void; onMore: (() => void) | null }) {
  const { state, setCountInput, commitCount } = useApp();
  const base = useRef(new Map<string, number>());
  const saving = useRef<{ id: string; diff: number } | null>(null);
  const [diffs, setDiffs] = useState<Record<string, number>>({});
  const [last, setLast] = useState<{ id: string; diff: number; name: string; unit: string } | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [at, setAt] = useState<string | null>(null);
  const boxRef = useRef<HTMLInputElement>(null), oneRef = useRef<HTMLInputElement>(null);
  const [box, setBox] = useState<{ id: string; box: string; rem: string } | null>(null);
  const byId = useMemo(() => new Map(state.meds.map((m) => [m.id as string, m])), [state.meds]);

  useEffect(() => { // a new walk
    if (!ids) return;
    base.current = new Map(ids.map((id) => [id, byId.get(id)?.lastCountTs ?? 0]));
    saving.current = null; setDiffs({}); setLast(null); setSkipped([]); setBox(null); setAt(ids[0] ?? null);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const isDone = (id: string) => (byId.get(id)?.lastCountTs ?? 0) > (base.current.get(id) ?? 0) || !byId.get(id)?.active;
  const after = (id: string, skip: readonly string[]) => { // the next shelf still to do, wrapping round once; skipped ones are not offered again
    const list = ids ?? []; const i = list.indexOf(id);
    return [...list.slice(i + 1), ...list.slice(0, Math.max(0, i))].find((x) => !isDone(x) && !skip.includes(x)) ?? null;
  };
  // The live record says it was counted (here or on another device): note the difference and move on.
  const nowDone = at ? isDone(at) : false;
  useEffect(() => {
    if (!at || !nowDone) return;
    const s = saving.current;
    if (s?.id === at) { setDiffs((d) => ({ ...d, [at]: s.diff })); setLast({ id: at, diff: s.diff, name: byId.get(at)?.name ?? '', unit: byId.get(at)?.unit ?? '' }); };
    saving.current = null; setBox(null); setAt(after(at, skipped));
  }, [nowDone, at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!at) return; const t = window.setTimeout(() => { const el = boxRef.current ?? oneRef.current; el?.focus(); el?.select(); }, 60); return () => window.clearTimeout(t); }, [at]);

  const list = ids ?? [];
  const m = at ? byId.get(at) : undefined;
  const pack = m?.packSize && m.packSize > 1 ? m.packSize : 0;
  const typed = m ? state.countInputs[m.id] ?? '' : '';
  const has = typed !== '' && !isNaN(parseInt(typed, 10));
  const qty = has ? parseInt(typed, 10) : 0;
  const parts = !m || !has ? { box: '', rem: '' }
    : box && box.id === m.id && String(parseIntSafe(box.box) * pack + parseIntSafe(box.rem)) === typed ? box : { box: pack ? String(Math.floor(qty / pack)) : '', rem: pack ? String(qty % pack) : '' };
  const setPart = (k: 'box' | 'rem', v: string) => {
    if (!m) return;
    const n = { id: m.id as string, box: parts.box, rem: parts.rem, [k]: digitsOnly(v) };
    setBox(n);
    setCountInput(m.id, n.box === '' && n.rem === '' ? '' : String(parseIntSafe(n.box) * pack + parseIntSafe(n.rem)));
  };
  const diff = m ? qty - m.floor : 0;
  const warn = m && has ? assessCount({ name: m.name, unit: m.unit, scope: 'floor', counted: qty, system: m.floor, other: subQty(state, m.id), par: m.parFloor, pack: m.packSize })[0] : undefined;
  const busy = !!m && !!state.busy['count:' + m.id];
  const save = () => { if (!m || !has || busy) return; saving.current = { id: m.id, diff }; void commitCount(m.id as MedId, true); };
  const sh = m ? shortages.get(m.id) : undefined;
  const doneN = list.filter(isDone).length;
  const changed = Object.values(diffs).filter((d) => d !== 0).length;
  const next = at ? after(at, skipped) : null;
  const keepKeyboard = (e: React.PointerEvent) => e.preventDefault(); // the phone keyboard stays up from one drug to the next
  const enter = (go: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };

  return (
    <BottomSheet open={!!ids} onClose={onClose} title="นับชั้นทีละตัว" header={(
      <div className="cw-head" data-loc="floor">
        <span className="cw-place"><Glyph e="🏥" size={16} /> นับหน้างาน (ชั้นจ่ายยา)</span>
        <b data-testid="walk-progress">{nf(doneN)} / {nf(list.length)}</b>
      </div>
    )}>
      <div className="cw" data-testid="count-walk">
        <div className="cw-dots" aria-hidden="true">{list.map((id) => <i key={id} data-s={isDone(id) ? 'done' : id === at ? 'now' : skipped.includes(id) ? 'skip' : ''} />)}</div>
        {m ? (
          <>
            <div key={m.id} className="cw-card">
              <div className="cw-bin"><small>ไปที่ชั้น</small><b>{binDisplayAll(m) || 'ไม่ได้ระบุชั้น'}</b></div>
              <MedNameBar variant="sheet" name={m.name} code={m.code} />
              <p className="cw-why">{sh ? <>HOSxP จ่ายเกินยอดในแอป <b>{nf(sh.days)} วัน</b> รวม {nf(sh.qty)} {m.unit}</> : m.floor === 0 ? 'ในแอปเป็น 0 ยังไม่มีใครนับยืนยัน' : 'นับยืนยันยอดบนชั้น'}</p>
            </div>
            <div className="cw-in">
              {pack ? (
                <>
                  <label><input ref={boxRef} value={parts.box} onChange={(e) => setPart('box', e.target.value)} onKeyDown={enter(() => document.getElementById('cw-rem')?.focus())} onFocus={(e) => e.currentTarget.select()} inputMode="numeric" enterKeyHint="next" placeholder="0" aria-label={'กล่องที่นับได้ ' + m.name} /><span>กล่อง (×{nf(pack)})</span></label>
                  <label><input id="cw-rem" value={parts.rem} onChange={(e) => setPart('rem', e.target.value)} onKeyDown={enter(save)} onFocus={(e) => e.currentTarget.select()} inputMode="numeric" enterKeyHint="done" placeholder="0" aria-label={'เศษนอกกล่องที่นับได้ ' + m.name} /><span className="clip1">เศษ ({m.unit})</span></label>
                </>
              ) : (
                <label><input ref={oneRef} value={typed} onChange={(e) => setCountInput(m.id, e.target.value)} onKeyDown={enter(save)} onFocus={(e) => e.currentTarget.select()} inputMode="numeric" enterKeyHint="done" placeholder="นับได้" aria-label={'นับได้ ' + m.name} /><span className="clip1">{m.unit}</span></label>
              )}
            </div>
            <div className="cw-res" aria-live="polite" data-tone={!has ? '' : diff === 0 ? 'ok' : 'diff'}>
              {!has
                ? <button type="button" className="cw-zero" onPointerDown={keepKeyboard} onClick={() => { setBox(null); setCountInput(m.id, '0'); }}>ไม่มีของบนชั้น (0)</button>
                : <><b>{nf(qty)} {m.unit}</b><span>{diff === 0 ? 'ตรงกับในแอป' : 'ในแอป ' + nf(m.floor) + ' · ' + (diff > 0 ? 'เกิน ' : 'ขาด ') + nf(Math.abs(diff))}</span></>}
            </div>
            {warn && <div className="eg-warn" data-severity={warn.severity} role="alert"><Glyph e="⚠️" size={20} /><span>{warn.message}</span></div>}
            <div className="cw-go">
              <button type="button" className="btn-outline" onPointerDown={keepKeyboard} onClick={() => { const s = [...skipped, m.id as string]; setSkipped(s); setAt(after(m.id, s)); }}>ข้าม</button>
              <button type="button" className="btn-primary" data-testid="walk-save" disabled={!has || busy} onPointerDown={keepKeyboard} onClick={save}>{busy ? 'กำลังบันทึก…' : next ? 'บันทึก แล้วไปตัวถัดไป' : 'บันทึกตัวสุดท้าย'}</button>
            </div>
            {last && <p className="cw-last" role="status" key={last.id}><Glyph e="ok" size={16} /> บันทึกแล้ว: {last.name} {last.diff === 0 ? 'ตรงกับในแอป' : (last.diff > 0 ? 'ปรับเพิ่ม ' : 'ปรับลด ') + nf(Math.abs(last.diff)) + ' ' + last.unit}</p>}
            {next && <p className="cw-next">ถัดไป: ชั้น <b>{binDisplayAll(byId.get(next)!) || '–'}</b> · {byId.get(next)!.name}</p>}
          </>
        ) : ids && (
          <div className="cw-end" data-testid="walk-end">
            {doneN > 0 && <span className="cw-ok" aria-hidden="true"><Glyph e="ok" size={44} /></span>}
            <b>{doneN ? 'นับแล้ว ' + nf(doneN) + ' ตัว' : 'ยังไม่ได้นับ'}</b>
            <p>{doneN ? (changed ? 'แก้ยอดให้ตรงของจริง ' + nf(changed) + ' ตัว' : 'ยอดในแอปตรงกับของจริงทุกตัว') : ''}{skipped.length > 0 && <>{doneN ? ' · ' : ''}ข้ามไว้ {nf(skipped.length)} ตัว</>}</p>
            {skipped.some((id) => !isDone(id)) && <button type="button" className="btn-outline" onClick={() => { const s = skipped.filter((id) => !isDone(id)); setSkipped([]); setAt(s[0] ?? null); }}>กลับไปนับตัวที่ข้าม</button>}
            {onMore && <button type="button" className="btn-outline" onClick={onMore}>นับชุดถัดไป</button>}
            <button type="button" className="btn-primary" onClick={onClose}>เสร็จแล้ว</button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

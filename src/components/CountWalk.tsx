import { MedText, SameNameStrip } from './SameName';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { shelfRoomOf, binDisplayAll, reqCountPlace, subQty, subToPairCount, type PairCount, type ShelfShortage } from '../store/selectors';
import { cancelledMoveIds } from '../utils/moveUndo';
import { isReversalReason } from '../utils/returnReasons';
import type { Med } from '../types';
import { digitsOnly, nf, parseIntSafe } from '../utils/format';
import { binCompare } from '../utils/binRange';
import { assessCount } from '../utils/entryGuard';
import type { MedId } from '../types';
import { BottomSheet } from './BottomSheet';
import { Glyph } from './Glyph';
import { MedNameBar } from './MedNameBar';

/** "นับทีละตัว": today's shelf counts one drug at a time, in the order the shelves are walked. On a phone the counting screen showed half a drug under its
 * switches and explanations, and the ten drugs of the day sit on ten different shelves. Saving goes through the same commitCount as the list, so every
 * check (wrong place, an extra digit, a zero for stock that exists) still asks. What is typed stays in the list too if the walk is closed half way.
 * With `forReq` it checks a requisition instead: each drug where its balance is kept (substock, or the shelf when it has none), with the app's number shown and
 * one tap to say it is right.
 * A shelf counted higher than the app had was filled from the substock without a word, so the app's substock is too high by as much: at the end the walk goes on
 * there, for those drugs only. */
export function CountWalk({ ids: given, shortages, forReq, place, onClose, onMore }: { ids: readonly string[] | null; shortages: Map<string, ShelfShortage>; forReq?: string | undefined; /** one drug counted here from another page's row: the sheet closes itself */ place?: 'floor' | 'sub' | undefined; onClose: () => void; onMore: (() => void) | null }) {
  const { state, setCountInput, commitCount, setSubCountInput, commitSubCount } = useApp();
  const [back, setBack] = useState<PairCount[] | null>(null); // the second half: the substock of what the shelves had too much of
  const wentBack = useRef(false); // the walk itself sent the person from one place to the other: "did you switch tabs?" is not asked
  useEffect(() => { setBack(null); if (!given) wentBack.current = false; }, [given]);
  const ids = useMemo(() => (back && given ? back.map((p) => p.med.id as string) : given), [back, given]);
  const placeOf = (m: Med) => (forReq ? reqCountPlace(m) : back ? 'sub' : place ?? 'floor');
  const tsOf = (id: string) => { const m = byId.get(id); return (m ? (placeOf(m) === 'sub' ? m.lastSubCountTs : m.lastCountTs) : 0) ?? 0; };
  const binOf = (m: Med) => (placeOf(m) === 'sub' ? m.binSub : binDisplayAll(m));
  const base = useRef(new Map<string, number>());
  // Counts on their way. The walk does not wait for them: on slow wifi every shelf cost a second or two of standing still, a hundred times over before a requisition.
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const walkId = useRef(0);
  const [begun, setBegun] = useState<readonly string[] | null>(null);
  const [diffs, setDiffs] = useState<Record<string, number>>({});
  const [last, setLast] = useState<{ id: string; diff: number; name: string; unit: string } | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [at, setAt] = useState<string | null>(null);
  const [walkNo, setWalkNo] = useState(0); // so the cursor is also placed when a new walk starts at the drug the last one stopped at
  const boxRef = useRef<HTMLInputElement>(null), oneRef = useRef<HTMLInputElement>(null);
  const [box, setBox] = useState<{ id: string; box: string; rem: string } | null>(null);
  const byId = useMemo(() => new Map(state.meds.map((m) => [m.id as string, m])), [state.meds]);

  useEffect(() => { // a new walk
    if (!ids) return;
    base.current = new Map(ids.map((id) => [id, tsOf(id)]));
    walkId.current++; walking.current = false; setBegun(ids); setSent(new Set()); setDiffs({}); setLast(null); setSkipped([]); setBox(null); setAt(ids[0] ?? null); setWalkNo((n) => n + 1);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const isSaved = (id: string) => tsOf(id) > (base.current.get(id) ?? 0) || !byId.get(id)?.active;
  const isDone = (id: string) => sent.has(id) || isSaved(id);
  const after = (id: string, skip: readonly string[]) => { // the next shelf still to do, wrapping round once; skipped ones are not offered again
    const list = ids ?? []; const i = list.indexOf(id);
    return [...list.slice(i + 1), ...list.slice(0, Math.max(0, i))].find((x) => !isDone(x) && !skip.includes(x)) ?? null;
  };
  // Counted: sent from here a moment ago, or the live record says so (another device). Move on.
  const nowDone = at ? isDone(at) : false;
  useEffect(() => { if (at && nowDone) { setBox(null); setAt(after(at, skipped)); } }, [nowDone, at]); // eslint-disable-line react-hooks/exhaustive-deps
  // One that could not be saved is still to do: past the last shelf the walk goes back to it.
  const missed = !at && begun === ids ? (ids ?? []).find((id) => !isDone(id) && !skipped.includes(id)) ?? null : null;
  useEffect(() => { if (missed && !place) setAt(missed); }, [missed]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = !!place && !at && !!ids && begun === ids; // its one drug is on the way: back to the row it was opened from (a refused save says so there)
  useEffect(() => { if (over) onClose(); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  // The next drug's first box takes the cursor in the same step that shows the drug. It used to follow 60 ms later, and on a slow phone that was after the
  // person had tapped the loose-units box: "346" landed in the box field as 346 boxes. Only the opening sheet still needs the wait, and a tap there wins.
  // Checking a sheet is mostly one tap, so there no keyboard is raised.
  const touched = useRef(false), walking = useRef(false);
  const mine = () => { touched.current = true; };
  useLayoutEffect(() => {
    if (!at || forReq) return;
    const go = () => { const el = boxRef.current ?? oneRef.current; el?.focus(); el?.select(); };
    if (walking.current) { go(); return; }
    walking.current = true; touched.current = false;
    const t = window.setTimeout(() => { if (!touched.current) go(); }, 60);
    return () => window.clearTimeout(t);
  }, [at, walkNo, forReq]);

  const list = ids ?? [];
  const m = at ? byId.get(at) : undefined;
  const pack = m?.packSize && m.packSize > 1 ? m.packSize : 0;
  const loc = m ? placeOf(m) : back || forReq ? 'sub' : 'floor';
  const sys = m ? (loc === 'sub' ? subQty(state, m.id) : m.floor) : 0;
  const typed = m ? (loc === 'sub' ? state.subCountInputs : state.countInputs)[m.id] ?? '' : '';
  const type = (v: string) => { if (m) (loc === 'sub' ? setSubCountInput : setCountInput)(m.id, v); };
  const has = typed !== '' && !isNaN(parseInt(typed, 10));
  const qty = has ? parseInt(typed, 10) : 0;
  const parts = !m || !has ? { box: '', rem: '' }
    : box && box.id === m.id && String(parseIntSafe(box.box) * pack + parseIntSafe(box.rem)) === typed ? box : { box: pack ? String(Math.floor(qty / pack)) : '', rem: pack ? String(qty % pack) : '' };
  const setPart = (k: 'box' | 'rem', v: string) => {
    if (!m) return;
    const n = { id: m.id as string, box: parts.box, rem: parts.rem, [k]: digitsOnly(v) };
    setBox(n);
    type(n.box === '' && n.rem === '' ? '' : String(parseIntSafe(n.box) * pack + parseIntSafe(n.rem)));
  };
  const diff = m ? qty - sys : 0;
  const warn = m && has ? assessCount({ name: m.name, unit: m.unit, scope: loc, counted: qty, system: sys, other: loc === 'sub' ? m.floor : subQty(state, m.id), par: loc === 'sub' ? m.parSub : shelfRoomOf(m), ...(loc === 'floor' ? { pack: m.packSize } : {}) })[0] : undefined;
  const busy = !!m && !!state.busy[(loc === 'sub' ? 'subCount:' : 'count:') + m.id];
  const commit = (v?: number) => {
    if (!m || busy) return;
    const id = m.id as string, d = v === undefined ? diff : v - sys, no = walkId.current;
    const send = () => { setSent((x) => new Set(x).add(id)); setDiffs((x) => ({ ...x, [id]: d })); setLast({ id, diff: d, name: m.name, unit: m.unit }); };
    void (loc === 'sub' ? commitSubCount : commitCount)(m.id as MedId, !place, v, !!forReq || !!place || wentBack.current, send, true).then((ok) => {
      if (ok || no !== walkId.current) return;
      setSent((x) => { const n = new Set(x); n.delete(id); return n; }); setDiffs(({ [id]: _gone, ...x }) => { void _gone; return x; }); setLast((x) => (x?.id === id ? null : x));
    });
  };
  const save = () => { if (has) commit(); };
  const sh = m ? shortages.get(m.id) : undefined;
  const doneN = list.filter(isDone).length, open = list.filter((id) => sent.has(id) && !isSaved(id)).length;
  const changed = Object.values(diffs).filter((d) => d !== 0).length;
  const next = at ? after(at, skipped) : null;
  const pair = back && m ? back.find((p) => p.med.id === m.id) : undefined;
  const toBack = useMemo(() => {
    if (at || !given || forReq || back) return [];
    const mine = new Set(given);
    return subToPairCount(state.meds, state.txs, cancelledMoveIds(state.txs, isReversalReason), (id) => subQty(state, id)).filter((p) => mine.has(p.med.id)).sort((a, b) => binCompare(a.med.binSub ?? '', b.med.binSub ?? '') || a.med.name.localeCompare(b.med.name, 'th'));
  }, [at, given, forReq, back, state.meds, state.txs, state.lots]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepKeyboard = (e: React.PointerEvent) => e.preventDefault(); // the phone keyboard stays up from one drug to the next
  const enter = (go: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };

  return (
    <BottomSheet open={!!ids} onClose={onClose} title={forReq ? 'ตรวจนับก่อนเบิก — ' + forReq : place ? (place === 'sub' ? 'นับ substock' : 'นับหน้างาน') : back ? 'นับ substock ทีละตัว' : 'นับชั้นทีละตัว'} header={(
      <div className="cw-head" data-loc={loc}>
        <span className="cw-place"><Glyph e={loc === 'sub' ? '📦' : '🏥'} size={16} /> {loc === 'sub' ? 'นับ substock' : forReq ? 'ไม่มี substock — นับบนชั้น' : 'นับหน้างาน (ชั้นจ่ายยา)'}</span>
        {!place && <b data-testid="walk-progress">{nf(doneN)} / {nf(list.length)}</b>}
      </div>
    )}>
      <div className="cw" data-testid="count-walk" data-loc={loc}>
        {list.length > 24 ? <div className="cw-bar" aria-hidden="true"><i style={{ width: (doneN / list.length) * 100 + '%' }} /></div> : !place && <div className="cw-dots" aria-hidden="true">{list.map((id) => <i key={id} data-s={isDone(id) ? 'done' : id === at ? 'now' : skipped.includes(id) ? 'skip' : ''} />)}</div>}
        {m ? (
          <>
            <div key={m.id} className="cw-card">
              <div className="cw-bin"><small>ไปที่ชั้น</small><b>{binOf(m) || 'ไม่ได้ระบุชั้น'}</b></div>
              <MedNameBar variant="sheet" name={m.name} code={m.code} />
              <SameNameStrip med={m} place={loc === 'sub' ? 'sub' : 'floor'} />
              <p className="cw-why">{forReq ? <>ในแอป <b className="cw-sys">{nf(sys)} {m.unit}</b>{pack > 0 && sys >= pack ? ' (' + nf(Math.floor(sys / pack)) + ' กล่อง' + (sys % pack ? ' + ' + nf(sys % pack) : '') + ')' : ''}</> : pair && !pair.taken ? <>แอปว่า substock หมด แต่บนชั้นมีเกินแอป <b>{nf(pair.over)}</b> — นับว่ายังเหลืออยู่เท่าไร</> : pair ? <>น่าจะหยิบไปขึ้นชั้นราว <b>{nf(pair.taken)}</b> โดยไม่ได้ลง — substock น่าจะเหลือราว {nf(Math.max(0, sys - pair.taken))} {m.unit}</> : sh ? <>HOSxP จ่ายเกินยอดในแอป <b>{nf(sh.days)} วัน</b> รวม {nf(sh.qty)} {m.unit}</> : m.floor === 0 ? 'ในแอปเป็น 0 ยังไม่มีใครนับยืนยัน' : 'นับยืนยันยอดบนชั้น'}</p>
            </div>
            <div className="cw-in" onPointerDownCapture={mine} onKeyDownCapture={mine} onInputCapture={mine}>
              {pack ? (
                <>
                  <label><input ref={boxRef} value={parts.box} onChange={(e) => setPart('box', e.target.value)} onKeyDown={enter(() => document.getElementById('cw-rem')?.focus())} onFocus={(e) => e.currentTarget.select()} inputMode="numeric" enterKeyHint="next" placeholder="0" aria-label={'กล่องที่นับได้ ' + m.name} /><span>กล่อง (×{nf(pack)})</span></label>
                  <label><input id="cw-rem" value={parts.rem} onChange={(e) => setPart('rem', e.target.value)} onKeyDown={enter(save)} onFocus={(e) => e.currentTarget.select()} inputMode="numeric" enterKeyHint="done" placeholder="0" aria-label={'เศษนอกกล่องที่นับได้ ' + m.name} /><span className="clip1">เศษ ({m.unit})</span></label>
                </>
              ) : (
                <label><input ref={oneRef} value={typed} onChange={(e) => type(e.target.value)} onKeyDown={enter(save)} onFocus={(e) => e.currentTarget.select()} inputMode="numeric" enterKeyHint="done" placeholder="นับได้" aria-label={'นับได้ ' + m.name} /><span className="clip1">{m.unit}</span></label>
              )}
            </div>
            <div className="cw-res" aria-live="polite" data-tone={!has ? '' : diff === 0 ? 'ok' : 'diff'}>
              {!has
                ? <>{forReq && <button type="button" className="cw-same" data-testid="walk-same" disabled={busy} onPointerDown={keepKeyboard} onClick={() => commit(sys)}><Glyph e="ok" size={18} /> ตรง {nf(sys)} {m.unit}</button>}{(!forReq || sys > 0) && <button type="button" className="cw-zero" onPointerDown={keepKeyboard} onClick={() => { setBox(null); type('0'); }}>{loc === 'sub' ? 'ไม่มีของใน substock (0)' : 'ไม่มีของบนชั้น (0)'}</button>}</>
                : <><b>{nf(qty)} {m.unit}</b><span>{diff === 0 ? 'ตรงกับในแอป' : 'ในแอป ' + nf(sys) + ' · ' + (diff > 0 ? 'เกิน ' : 'ขาด ') + nf(Math.abs(diff))}</span></>}
            </div>
            {warn && <div className="eg-warn" data-severity={warn.severity} role="alert"><Glyph e="⚠️" size={20} /><span>{warn.message}</span></div>}
            <div className="cw-go">
              <button type="button" className="btn-outline" onPointerDown={keepKeyboard} onClick={() => { if (place) { type(''); onClose(); return; } const s = [...skipped, m.id as string]; setSkipped(s); setAt(after(m.id, s)); }}>{place ? 'ไม่นับแล้ว' : 'ข้าม'}</button>
              <button type="button" className="btn-primary" data-testid="walk-save" disabled={!has || busy} onPointerDown={keepKeyboard} onClick={save}>{busy ? 'กำลังบันทึก…' : place ? 'บันทึก' : next ? 'บันทึก แล้วไปตัวถัดไป' : 'บันทึกตัวสุดท้าย'}</button>
            </div>
            {last && !place && <p className="cw-last" role="status" key={'last-' + last.id}><Glyph e="ok" size={16} /> {open > 0 ? 'กำลังบันทึก ' + nf(open) + ' ตัว · ล่าสุด' : 'บันทึกแล้ว'}: <MedText m={last} /> {last.diff === 0 ? 'ตรงกับในแอป' : (last.diff > 0 ? 'ปรับเพิ่ม ' : 'ปรับลด ') + nf(Math.abs(last.diff)) + ' ' + last.unit}</p>}
            {next && <p className="cw-next">ถัดไป: ชั้น <b>{binOf(byId.get(next)!) || '–'}</b> · <MedText m={byId.get(next)!} /></p>}
          </>
        ) : ids && !place && (
          <div className="cw-end" data-testid="walk-end">
            {doneN > 0 && <span className="cw-ok" aria-hidden="true"><Glyph e="ok" size={44} /></span>}
            <b>{doneN ? 'นับแล้ว ' + nf(doneN) + ' ตัว' : 'ยังไม่ได้นับ'}</b>
            <p>{doneN ? (changed ? 'แก้ยอดให้ตรงของจริง ' + nf(changed) + ' ตัว' : 'ยอดในแอปตรงกับของจริงทุกตัว') : ''}{skipped.length > 0 && <>{doneN ? ' · ' : ''}ข้ามไว้ {nf(skipped.length)} ตัว</>}</p>
            {open > 0 && <p role="status" data-testid="walk-open">กำลังบันทึกอีก {nf(open)} ตัว — อย่าเพิ่งปิดแอป</p>}
            {skipped.some((id) => !isDone(id)) && <button type="button" className="btn-outline" onClick={() => { const s = skipped.filter((id) => !isDone(id)); setSkipped([]); setAt(s[0] ?? null); }}>กลับไปนับตัวที่ข้าม</button>}
            {toBack.length > 0 && <>
              <p className="cw-back">{toBack.some((p) => p.over <= 0) ? 'ชั้นมีหรือจ่ายเกินแอป ' : 'ชั้นมีเกินแอป '}{nf(toBack.length)} ตัว {toBack.some((p) => p.taken > 0) ? 'น่าจะหยิบจาก substock มาแล้วไม่ได้ลง' : 'ทั้งที่แอปว่า substock หมด'} — นับ substock ของตัวเหล่านี้ต่อ ยอดจะถูกทั้งสองที่</p>
              <button type="button" className="btn-primary" data-testid="walk-back" onClick={() => { wentBack.current = true; setBack(toBack); }}><Glyph e="📦" size={18} /> นับ substock ต่อ {nf(toBack.length)} ตัว</button>
            </>}
            {onMore && <button type="button" className="btn-outline" onClick={onMore}>นับชุดถัดไป</button>}
            <button type="button" className={toBack.length > 0 ? 'btn-outline' : 'btn-primary'} onClick={onClose}>เสร็จแล้ว</button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

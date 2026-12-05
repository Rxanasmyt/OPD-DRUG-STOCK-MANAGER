import RecentCounts from './RecentCounts';
import { assessCount } from '../utils/entryGuard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { nf, digitsOnly, parseIntSafe } from '../utils/format';
import { SearchInput } from '../components/SearchInput';
import { categoryOf, subQty, usesSubstock, binDisplayAll, daysOfStockLeft, needsZeroFloorCheck } from '../store/selectors';
import { CategoryPicker } from '../components/CategoryPicker';
import { EmptyState } from '../components/EmptyState';
import { DaysLeftBadge, UsageRateBadge } from '../components/Qty';
import type { Med, MedId } from '../types';

const DAY = 86400000;

/** How the list is ordered. 'stale' (default) is what makes a real cycle count practical:
 * a 600-item formulary can't be counted in one go, so the drugs nobody has verified in the
 * longest — and the ones never counted at all — have to float to the top on their own instead
 * of being hunted for by name. 'name' is the old alphabetical behavior, kept for when someone
 * is working down a physical shelf list. */
type Sort = 'stale' | 'name' | 'bin';
/** Extra narrowing on top of search/category — 'typed' is for reviewing what's about to be
 * committed (the batch-save preview), 'never' for "which drugs have never been counted at all". */
type Scope = 'all' | 'never' | 'typed' | 'zero';
/** Which quantity is being counted — the shelf (floor) or the back-room substock. They're
 * tracked completely differently under the hood (floor is one plain number on the med, substock
 * is the sum of real lots — see subQty() in selectors.ts), so nearly everything on this screen
 * (the system-calculated number shown, which input map is read/written, which staleness clock,
 * which commit function) has to branch on this instead of being one shared code path. */
type Loc = 'floor' | 'sub';
/** Real-world request: "ปรับการนับสต็อคให้เป็นรูปแบบนับกล่องได้ แต่ให้มีรายละเอียดว่า 1 กล่อง กี่
 * เม็ด" — someone physically counting a shelf full of boxed stock naturally counts "3 กล่อง + 5
 * เม็ดเศษ", not a pre-multiplied total; making them do that multiplication in their head (or on
 * a separate calculator) before typing it in is exactly the kind of friction this screen exists
 * to remove. 'unit' is the original single-number entry (unchanged, still the only option for a
 * med with no box size set at all); 'box' swaps the input for a boxCapable med (see below) to a
 * กล่อง+เศษ pair that gets multiplied out into the same underlying countInputs/subCountInputs
 * value commitCount/commitAllCounts already read — no change needed on the commit side. */
type EntryMode = 'unit' | 'box';

export default function CountScreen() {
  const { state, setCountInput, commitCount, commitAllCounts, setSubCountInput, commitSubCount, commitAllSubCounts, goSubstockCardFor, clearCountFocus, back } = useApp();
  // Real-world request: "ให้ทุกหน้าที่แสดงชื่อยาจำนวนยา...ให้สามารถดูบัตรสต็อคได้" — this screen
  // never got the same treatment HomeScreen/TransferScreen/ReceiveScreen/ReportScreen already
  // have. A real gap: hitting a row with "มากกว่าระบบ"/"น้อยกว่าระบบ" during a cycle count is
  // exactly when someone would want to sanity-check that discrepancy against recent transaction
  // history before committing — every other screen already trained them on "tap the row to see
  // the stock card", so this one should too. No pre-existing primary action on the row itself
  // (only the nested inputs/commit button have one), so the whole row is wired directly, same
  // rowToCard/stopRowNav pattern as HomeScreen/ReceiveScreen's own no-primary-action rows.
  const rowToCard = (medId: MedId) => ({
    role: 'button' as const,
    tabIndex: 0,
    className: 'row-interactive',
    onClick: () => goSubstockCardFor(medId),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goSubstockCardFor(medId); } },
    title: 'ดูบัตรสต็อกยานี้',
  });
  const [loc, setLoc] = useState<Loc>('floor');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('stale');
  const [scope, setScope] = useState<Scope>('all');
  const [catTab, setCatTab] = useState<'all' | string>('all');
  // Arrived from a list row's "นับ" button (goCountFor): show just that med on the floor (or substock) tab, then focus its box.
  const focusMed = state.countFocusId ? state.meds.find((x) => x.id === state.countFocusId) : undefined;
  // Remember the med + its lastCountTs at arrival; once that med's count is saved (lastCountTs moves), go back to where we came from.
  // (the floor tab watches lastCountTs, the substock tab watches lastSubCountTs)
  const shortcut = useRef<{ id: string; loc: Loc; baseline: number } | null>(null);
  const shortcutMed = shortcut.current ? state.meds.find((x) => x.id === shortcut.current!.id) : undefined;
  const shortcutTs = shortcut.current?.loc === 'sub' ? shortcutMed?.lastSubCountTs : shortcutMed?.lastCountTs;
  useEffect(() => {
    const sc = shortcut.current;
    if (!sc || !shortcutMed) return;
    if ((shortcutTs ?? 0) > sc.baseline) { shortcut.current = null; back(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcutTs]);
  useEffect(() => {
    if (!state.countFocusId || !focusMed) return;
    const target: Loc = state.countFocusLoc === 'sub' && usesSubstock(focusMed) ? 'sub' : 'floor';
    shortcut.current = { id: focusMed.id, loc: target, baseline: (target === 'sub' ? focusMed.lastSubCountTs : focusMed.lastCountTs) ?? 0 };
    setLoc(target); setScope('all'); setCatTab('all'); setQ(focusMed.code);
    clearCountFocus();
    window.setTimeout(() => {
      const nm = focusMed.name.replace(/"/g, '\\"');
      // a box-capable med shows กล่อง / เศษ boxes instead of the single total box
      const el = document.querySelector<HTMLInputElement>('input[aria-label="จำนวนที่นับได้ ' + nm + '"]') ?? document.querySelector<HTMLInputElement>('input[aria-label="จำนวนกล่องที่นับได้ ' + nm + '"]');
      el?.focus();
    }, 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.countFocusId, focusMed?.id]);
  const [entryMode, setEntryMode] = useState<EntryMode>('box');
  // Per-row กล่อง/เศษ breakdown, kept purely as local UI state (never sent anywhere on its
  // own) — the actual value that gets committed is always the multiplied-out total written into
  // countInputs/subCountInputs via setInput(), exactly like a typed unit total always was. Keyed
  // by loc+medId since floor and substock counts for the same med are entered independently and
  // shouldn't share a breakdown.
  const [boxInputs, setBoxInputs] = useState<Record<string, { box: string; rem: string }>>({});

  // Substock counting only makes sense for a med that actually keeps a separate substock at
  // all — a noSubstock med (see usesSubstock()) goes straight from the central warehouse to
  // the shelf and has no lots to count in the first place.
  const active = useMemo(() => state.meds.filter((m) => m.active && (loc === 'floor' || usesSubstock(m))), [state.meds, loc]);

  const countInputs = loc === 'floor' ? state.countInputs : state.subCountInputs;
  const setInput = loc === 'floor' ? setCountInput : setSubCountInput;
  const commitOne = loc === 'floor' ? commitCount : commitSubCount;
  const commitAll = loc === 'floor' ? commitAllCounts : commitAllSubCounts;
  const allBusyKey = loc === 'floor' ? 'countAll' : 'subCountAll';
  const oneBusyKey = (id: string) => (loc === 'floor' ? 'count:' : 'subCount:') + id;
  const systemQtyOf = (m: Med) => (loc === 'floor' ? m.floor : subQty(state, m.id));
  const lastTsOf = (m: Med) => (loc === 'floor' ? m.lastCountTs : m.lastSubCountTs);
  // Real-world report: "เคยกรอกผิดมาแล้ว ทำให้เกิด error ได้ง่าย" — countInputs/subCountInputs
  // are already two completely separate state slots (see Loc's own doc comment above), so a
  // value typed under one tab can never leak into the other's stored data however the two tabs
  // are switched between. The real gap was the batch commit button below never naming which
  // mode it was about to save — nothing stopped someone from switching tabs, not noticing, and
  // confidently tapping "save everything" while reading the wrong tab's banner. Named here so
  // the one moment that actually commits data says out loud what it's about to commit.
  const locLabel = loc === 'floor' ? 'หน้างาน (floor)' : 'substock';
  // Real-world request: "ไล่ดูตามรหัสชั้นวาง" — the shelf-position sort/filter TransferScreen
  // already offers for เติมหน้างาน, brought here too so a physical cycle count (walking the
  // shelf/substock room in one pass) doesn't have to fight an alphabetical or staleness order.
  // Floor and substock keep separate shelf codes (Med.bin/binIpd vs Med.binSub — a drug's
  // substock rack is rarely the same physical spot as its dispensing shelf), so this has to
  // branch on `loc` same as systemQtyOf/lastTsOf above.
  const binOf = (m: Med) => (loc === 'floor' ? binDisplayAll(m) : (m.binSub || ''));

  // Counts for the category chips are computed over every eligible med, not the currently
  // filtered slice — the chip's number has to mean "how many drugs are in this group",
  // otherwise tapping through the chips shows numbers that shift under you as you filter.
  const catCounts = useMemo(() => {
    const c: Record<string, number> = {};
    active.forEach((m) => { const k = categoryOf(m); c[k] = (c[k] || 0) + 1; });
    return c;
  }, [active]);

  const typedIds = useMemo(
    () => Object.keys(countInputs).filter((id) => countInputs[id] !== '' && !isNaN(parseInt(countInputs[id], 10)) && active.some((m) => m.id === id)),
    [countInputs, active],
  );
  const typedSet = useMemo(() => new Set(typedIds), [typedIds]);

  // Variance preview for the batch-save button — how many of the typed rows actually differ
  // from what the system thinks, computed before committing anything, so nobody commits 30
  // rows without knowing whether they're about to move stock or just confirm it.
  const typedDiffCount = useMemo(() => {
    let n = 0;
    typedIds.forEach((id) => {
      const m = active.find((x) => x.id === id);
      if (m && parseInt(countInputs[id], 10) !== systemQtyOf(m)) n++;
    });
    return n;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typedIds, active, countInputs, loc]);

  const zeroCount = useMemo(() => active.filter((m) => needsZeroFloorCheck(m)).length, [active]);
  const staleness = (m: Med) => { const ts = lastTsOf(m); return ts ? Date.now() - ts : Number.MAX_SAFE_INTEGER; };

  const meds = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return active
      .filter((m) => !needle || m.name.toLowerCase().indexOf(needle) >= 0 || m.code.toLowerCase().indexOf(needle) >= 0)
      .filter((m) => catTab === 'all' || categoryOf(m) === catTab)
      .filter((m) => scope === 'all' || (scope === 'never' ? !lastTsOf(m) : scope === 'zero' ? needsZeroFloorCheck(m) : typedSet.has(m.id)))
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name, 'th');
        if (sort === 'bin') {
          // Blank shelf codes sort last, same convention as TransferScreen's own bin sort —
          // an unassigned bin isn't "shelf A", it's "nobody's told the app where this lives
          // yet", and floating those to the top of a walking route would be actively wrong.
          const ab = binOf(a);
          const bb = binOf(b);
          if (!ab !== !bb) return ab ? -1 : 1;
          return ab.localeCompare(bb, 'en') || a.name.localeCompare(b.name, 'th');
        }
        // Never-counted first (MAX_SAFE_INTEGER staleness), then oldest count first; ties
        // broken by name so the order is stable rather than dependent on array order.
        return staleness(b) - staleness(a) || a.name.localeCompare(b.name, 'th');
      })
      .slice(0, 150);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, q, catTab, scope, sort, typedSet, loc]);

  const countedEver = useMemo(() => active.filter((m) => !!lastTsOf(m)).length, [active, loc]); // eslint-disable-line react-hooks/exhaustive-deps
  const countedRecently = useMemo(() => active.filter((m) => { const ts = lastTsOf(m); return ts && Date.now() - ts < 30 * DAY; }).length, [active, loc]); // eslint-disable-line react-hooks/exhaustive-deps
  const chip = (on: boolean) => ({ border: on ? '1px solid var(--green)' : '1px solid var(--border)', background: on ? 'var(--green)' : 'var(--bg-card)', color: on ? 'var(--ink-soft)' : 'var(--ink)' });

  return (
    <div style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      <div style={{ display: 'flex', gap: 7, marginBottom: 10 }}>
        <button className="chip" style={{ ...chip(loc === 'floor'), flex: 1, minHeight: 40 }} onClick={() => setLoc('floor')}>นับหน้างาน (floor)</button>
        <button className="chip" style={{ ...chip(loc === 'sub'), flex: 1, minHeight: 40 }} onClick={() => setLoc('sub')}>นับ substock</button>
      </div>
      <div className="eg-scope" data-loc={loc} data-testid="count-scope" role="status">
        <span aria-hidden="true">{loc === 'floor' ? '🏥' : '📦'}</span>
        <span>กำลังนับ <b>{loc === 'floor' ? 'หน้างาน (ชั้นจ่ายยา)' : 'substock (คลังย่อย)'}</b> — ตัวเลขที่กรอกจะกลายเป็นยอด{loc === 'floor' ? 'หน้างาน' : ' substock'}ของแต่ละยา ตรวจให้ตรงกับที่ที่กำลังนับอยู่</span>
      </div>

      {/* Only meaningful for a med with "จำนวนต่อกล่อง" set at the หน้าจัดการยา screen
          (Med.packSize) — a med with none just keeps showing the plain unit input either way
          (see boxCapable below), so switching this on never breaks counting for the rest of the
          formulary. */}
      <div style={{ display: 'flex', gap: 7, marginBottom: 10 }}>
        <button className="chip" style={{ ...chip(entryMode === 'unit'), flex: 1, minHeight: 38 }} onClick={() => setEntryMode('unit')}>นับเป็นหน่วย</button>
        <button className="chip" style={{ ...chip(entryMode === 'box'), flex: 1, minHeight: 38 }} onClick={() => setEntryMode('box')}>นับเป็นกล่อง</button>
      </div>


      {/* The long explanations used to push the search box and the list a whole screen down. Same text, one tap away. */}
      <details data-testid="count-help" className="count-help" style={{ marginBottom: 10 }}>
        <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: 'var(--green)', minHeight: 36, display: 'flex', alignItems: 'center', gap: 6 }}>ℹ️ วิธีนับ / ข้อควรรู้ (แตะเพื่ออ่าน)</summary>
      {loc === 'floor' ? (
        <div style={{ background: 'var(--green-tint)', borderRadius: 12, padding: '12px 13px', fontSize: 12.5, lineHeight: 1.6, marginBottom: 8 }}>
          ฟังก์ชันเสริม — ใช้เมื่อสงสัยว่ายอดคลาดเคลื่อนมาก หรือเมื่อมีกำลังคนพอ ไม่จำเป็นต้องทำเป็นประจำ ("นำเข้า HOSxP" ในเมนูหลักเป็นวิธีหลักที่ใช้เวลาน้อยกว่า) นับของจริงแล้วกรอก ระบบจะแก้ยอดให้ตรงและบันทึกส่วนต่างลง discrepancy log ให้อัตโนมัติ
        </div>
      ) : (
        <div style={{ background: 'var(--amber-bg)', borderRadius: 12, padding: '12px 13px', fontSize: 12.5, lineHeight: 1.6, marginBottom: 8 }}>
          นับของจริงในคลังย่อย substock (ไม่ใช่บนชั้นหน้างาน) ระบบจะเทียบกับผลรวม lot ที่มีอยู่ — ถ้านับได้{'น้อยกว่า'}จะตัดออกจาก lot ที่ใกล้หมดอายุที่สุดก่อน ถ้านับได้{'มากกว่า'}จะลงเป็น lot ใหม่แบบ "ปรับยอด" (ยังไม่ทราบวันหมดอายุจริง จนกว่าจะแก้ไข) — เหมาะมากสำหรับตั้งยอดเริ่มต้นตอนเปลี่ยนจากกระดาษมาเป็นแอพ
        </div>
      )}
      {entryMode === 'box' && (
        <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 4 }}>
          กรอกจำนวนกล่อง + เศษที่เหลือ ระบบคูณรวมเป็นจำนวนหน่วยให้อัตโนมัติ — ใช้ได้เฉพาะยาที่ตั้ง
          "จำนวนต่อกล่อง" ไว้แล้ว (หน้าจัดการยา) ยาที่ยังไม่ตั้งจะกรอกเป็นหน่วยตามปกติ
        </div>
      )}
      </details>

      {/* Coverage bar — a cycle count is a long-running job, not a one-sitting task, so the
          screen has to answer "how far through the formulary are we?" without anyone tallying
          it by hand. 30 วัน is the same window used for the usage stats elsewhere in the app. */}
      <div className="card" style={{ padding: '11px 13px', marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 7, gap: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>ความคืบหน้าการนับ</span>
          <span className="muted" style={{ fontSize: 11.5 }}>นับใน 30 วันล่าสุด {nf(countedRecently)} / {nf(active.length)} รายการ</span>
        </div>
        <div className="bar-track" style={{ height: 6, background: 'var(--border-soft)', borderRadius: 3 }}>
          <div className="bar-fill" style={{ height: '100%', transform: 'scaleX(' + Math.max(2, Math.round((countedRecently / Math.max(1, active.length)) * 100)) / 100 + ')', background: 'var(--green)', borderRadius: 3 }} />
        </div>
      </div>

      <SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อยา" style={{ marginBottom: 9 }} />

      <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, marginBottom: 8, overflowX: 'auto', paddingBottom: 2 }}>
        <button className="chip" style={{ ...chip(sort === 'stale'), flex: 'none' }} onClick={() => setSort('stale')}>เรียงตามที่ค้างนานสุด</button>
        <button className="chip" style={{ ...chip(sort === 'bin'), flex: 'none' }} onClick={() => setSort('bin')}>เรียงตามชั้นวาง</button>
        <button className="chip" style={{ ...chip(sort === 'name'), flex: 'none' }} onClick={() => setSort('name')}>เรียงตามชื่อยา</button>
      </div>
      <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, marginBottom: 8, overflowX: 'auto', paddingBottom: 2 }}>
        <button className="chip" style={{ ...chip(scope === 'all'), flex: 'none' }} onClick={() => setScope('all')}>ทั้งหมด</button>
        <button className="chip" style={{ ...chip(scope === 'never'), flex: 'none' }} onClick={() => setScope('never')}>ยังไม่เคยนับ ({nf(active.length - countedEver)})</button>
        {loc === 'floor' && (
          <button className="chip" data-testid="zero-chip" style={{ ...chip(scope === 'zero'), flex: 'none', ...(zeroCount > 0 && scope !== 'zero' ? { borderColor: 'var(--amber)', color: 'var(--amber-ink)' } : {}) }} onClick={() => setScope('zero')}>⚠ ยอด 0 ควรนับจริง ({nf(zeroCount)})</button>
        )}
        <button className="chip" style={{ ...chip(scope === 'typed'), flex: 'none' }} onClick={() => setScope('typed')}>ที่กรอกไว้ ({nf(typedIds.length)})</button>
      </div>
      <CategoryPicker value={catTab} onChange={setCatTab} counts={catCounts} total={Object.values(catCounts).reduce((a, b) => a + b, 0)} />

      {typedIds.length > 0 && (
        <button
          onClick={commitAll}
          disabled={!!state.busy[allBusyKey]}
          className="btn-primary"
          style={{ width: '100%', padding: '12px 14px', borderRadius: 11, fontSize: 13.5, fontWeight: 700, minHeight: 48, marginBottom: 12, opacity: state.busy[allBusyKey] ? 0.7 : 1 }}
        >
          {state.busy[allBusyKey]
            ? 'กำลังบันทึก…'
            : `บันทึกยอดนับ${locLabel} ที่กรอกไว้ทั้งหมด (${nf(typedIds.length)} รายการ` + (typedDiffCount > 0 ? ` · มีส่วนต่าง ${nf(typedDiffCount)})` : ' · ตรงกับระบบทุกรายการ)')}
        </button>
      )}

      <div className="card stagger" style={{ overflow: 'hidden' }}>
        {meds.map((m) => {
          const typed = countInputs[m.id] ?? '';
          const parsed = parseInt(typed, 10);
          const has = typed !== '' && !isNaN(parsed);
          const sysQty = systemQtyOf(m);
          const delta = has ? parsed - sysQty : 0;
          // Bug fix: lastCountTs/lastSubCountTs is unset for any med that's never had this
          // optional count committed (the common case — this screen is explicitly "ไม่จำเป็น
          // ต้องทำเป็นประจำ"). Date.now() - undefined is NaN, which used to render literally as
          // "นับล่าสุด NaN วันก่อน" for every such drug — a real, visible glitch, not a
          // hypothetical one.
          const ts = lastTsOf(m);
          const daysSince = ts ? Math.floor((Date.now() - ts) / DAY) : null;
          const stale = daysSince === null || daysSince >= 90;
          // A med with no packSize set has no "1 กล่อง = กี่หน่วย" conversion to offer at all —
          // it always keeps the plain unit input, in either screen mode.
          const boxCapable = !!m.packSize && m.packSize > 1;
          const useBox = entryMode === 'box' && boxCapable;
          const boxKey = loc + ':' + m.id;
          // Reconciles with `typed`/`m.packSize` rather than trusting its own leftover state —
          // two real staleness gaps this closes:
          // 1) Once this row's countInputs entry is cleared (committed, or manually cleared),
          //    typed becomes '' and the box/เศษ fields fall back to blank right along with it —
          //    without this, a just-committed row would keep showing its old 3+5 breakdown even
          //    though the underlying value it fed is gone.
          // 2) A cached {box,rem} that no longer multiplies out (under the med's CURRENT
          //    packSize) to the currently-stored total is stale, not authoritative — either
          //    because packSize was edited on another device/tab mid-count (Med.packSize comes
          //    from a live onSnapshot, so this can change under a half-typed row with zero
          //    warning), or because the row already had a plain unit total typed in 'unit' mode
          //    before switching to 'box' mode (boxInputs never had an entry for it at all).
          //    Left unreconciled, the screen would show a self-contradictory row — e.g. "กล่องละ
          //    20 หน่วย" up top with "3 กล่อง + 5 เศษ = 35" underneath (3×20+5=65, not 35) — and a
          //    tap of "บันทึก" would commit the stale, physically-wrong 35. Falling back to
          //    splitting the actual stored total under the CURRENT packSize keeps every render
          //    self-consistent; a genuinely stale breakdown just gets its box/เศษ split redrawn
          //    (nothing here can silently under/over-count what's committed).
          const bi = (() => {
            if (typed === '' || !boxCapable) return { box: '', rem: '' };
            const cached = boxInputs[boxKey];
            if (cached) {
              const cachedTotal = cached.box === '' && cached.rem === '' ? '' : String(parseIntSafe(cached.box) * (m.packSize as number) + parseIntSafe(cached.rem));
              if (cachedTotal === typed) return cached;
            }
            const totalNum = parseIntSafe(typed);
            return { box: String(Math.floor(totalNum / (m.packSize as number))), rem: String(totalNum % (m.packSize as number)) };
          })();
          const setBoxField = (which: 'box' | 'rem', v: string) => {
            const cleaned = digitsOnly(v);
            const next = { ...bi, [which]: cleaned };
            setBoxInputs((s) => ({ ...s, [boxKey]: next }));
            const total = next.box === '' && next.rem === '' ? '' : String(parseIntSafe(next.box) * (m.packSize as number) + parseIntSafe(next.rem));
            setInput(m.id, total);
          };
          return (
            <div key={m.id} {...rowToCard(m.id)} style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', background: has ? 'var(--green-tint)' : undefined, cursor: 'pointer' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {/* Bug fix (real-device report, mobile overlap): no flexWrap here — a long
                      drug name plus the shelf-bin badge could overflow sideways past this
                      column's own width (flex items default to min-width:auto, so they won't
                      shrink below their content's natural width) and land UNDER the
                      กล่อง/เศษ/− +/+ fields painted next to it. flexWrap drops it to a new line. */}
                  <div style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {/* Shown regardless of sort — useful context any time, essential while
                        walking shelf order (sort === 'bin') to confirm you're at the right spot. */}
                    {binOf(m) && <span style={{ flex: 'none', fontSize: 11, fontWeight: 700, color: 'var(--green)', background: 'var(--green-tint)', borderRadius: 6, padding: '1px 6px' }}>{binOf(m)}</span>}
                    <span>{m.name}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    ระบบคำนวณ {nf(sysQty)} {m.unit}{boxCapable && <> (กล่องละ {nf(m.packSize as number)} {m.unit})</>} · <span style={stale ? { color: 'var(--amber-ink)', fontWeight: 700 } : undefined}>นับล่าสุด {daysSince === null ? 'ยังไม่เคยนับ' : daysSince <= 0 ? 'วันนี้' : daysSince + ' วันก่อน'}</span>
                  </div>
                  {/* Real-world request: same daysOfStockLeft() addition as TransferScreen/
                      ReceiveScreen — a count that comes in low is more or less urgent to escalate
                      depending on how much real runway the drug actually has left, not just
                      whether the typed number is below par. */}
                  {/* Bug fix: project runway off the count just TYPED (not yet committed), not
                      the stale live system quantity, once something's actually typed — see
                      daysOfStockLeft()'s own "CountScreen regression" comment for why the two can
                      disagree right at the moment it matters most (deciding whether to escalate
                      before tapping "บันทึก"). Substitutes only the side actually being counted
                      (floor or substock) into the same floor+substock total the untyped default
                      already uses — the other side's live value is untouched either way. */}
                  {/* Bug fix (real-device report, mobile overlap): UsageRateBadge used to sit in
                      the title line above via marginLeft:auto — on a real phone a long drug name
                      already fills that non-wrapping row, so the badge overflowed sideways onto
                      the กล่อง/เศษ count fields next to it. Moved into this wrapping row. */}
                  <div style={{ marginTop: 3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <UsageRateBadge m={m} />
                    <DaysLeftBadge days={daysOfStockLeft(state, m, has ? (loc === 'floor' ? parsed + subQty(state, m.id) : m.floor + parsed) : undefined)} />
                  </div>
                  {has && delta !== 0 && (
                    <div style={{ fontSize: 11.5, marginTop: 2, fontWeight: 600, color: delta < 0 ? 'var(--red)' : 'var(--amber)' }}>
                      {delta < 0
                        ? 'น้อยกว่าระบบ ' + nf(Math.abs(delta)) + ' ' + m.unit + (loc === 'floor' ? ' (คาดว่าจ่ายผ่าน HOSxP)' : ' (จะตัดจาก lot ใกล้หมดอายุที่สุดก่อน)')
                        : 'มากกว่าระบบ ' + nf(delta) + ' ' + m.unit + (loc === 'sub' ? ' (จะลงเป็น lot ปรับยอด)' : '')}
                    </div>
                  )}
                  {has && delta === 0 && (
                    <div style={{ fontSize: 11.5, marginTop: 2, fontWeight: 600, color: 'var(--green)' }}>ตรงกับระบบ</div>
                  )}
                  {has && (() => {
                    const fs = assessCount({ name: m.name, unit: m.unit, scope: loc, counted: parsed, system: sysQty, other: loc === 'floor' ? subQty(state, m.id) : m.floor, par: loc === 'floor' ? m.parFloor : m.parSub });
                    return fs.length > 0 ? <div className="eg-warn" data-testid="entry-warn" data-severity={fs[0]!.severity} role="alert">{fs[0]!.severity === 'stop' ? '⛔ ' : '⚠️ '}{fs[0]!.message}</div> : null;
                  })()}
                </div>
                {/* Row itself now navigates to the stock card (rowToCard above) — the inputs
                    and commit button are the row's OTHER real actions, so their own taps must
                    not also trigger that navigation. */}
                <div onClick={(e) => e.stopPropagation()} style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
                  {useBox ? (
                    <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input
                          value={bi.box}
                          onChange={(e) => setBoxField('box', e.target.value)}
                          inputMode="numeric"
                          aria-label={'จำนวนกล่องที่นับได้ ' + m.name}
                          placeholder="กล่อง"
                          style={{ width: 52, border: '1px solid var(--border)', borderRadius: 9, padding: '9px 4px', fontSize: 16, fontWeight: 600, textAlign: 'center', minHeight: 42 }}
                        />
                        <input
                          value={bi.rem}
                          onChange={(e) => setBoxField('rem', e.target.value)}
                          inputMode="numeric"
                          aria-label={'จำนวนเศษที่นับได้ ' + m.name}
                          placeholder="เศษ"
                          style={{ width: 52, border: '1px solid var(--border)', borderRadius: 9, padding: '9px 4px', fontSize: 16, fontWeight: 600, textAlign: 'center', minHeight: 42 }}
                        />
                      </div>
                      {has && <span className="muted" style={{ fontSize: 11 }}>= {nf(parsed)} {m.unit}</span>}
                    </div>
                  ) : (
                    <input
                      value={typed}
                      onChange={(e) => setInput(m.id, e.target.value)}
                      inputMode="numeric"
                      aria-label={'จำนวนที่นับได้ ' + m.name}
                      placeholder="นับได้"
                      // Bug fix (mobile fit): under 16px, iOS Safari zooms the whole page in the
                      // moment this field is focused — a real problem on a screen meant for
                      // walking the shelf and typing a count into row after row quickly.
                      style={{ width: 78, flex: 'none', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 6px', fontSize: 16, fontWeight: 600, textAlign: 'center', minHeight: 42 }}
                    />
                  )}
                  <button
                    disabled={!has || !!state.busy[oneBusyKey(m.id)]}
                    onClick={() => commitOne(m.id)}
                    style={{ flex: 'none', border: 0, background: has ? 'var(--green)' : 'var(--border-strong)', color: has ? 'var(--ink-soft)' : 'var(--ink)', padding: '9px 12px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 42, opacity: state.busy[oneBusyKey(m.id)] ? 0.7 : 1 }}
                  >
                    {state.busy[oneBusyKey(m.id)] ? '…' : 'บันทึก'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {meds.length === 0 && <EmptyState icon="🔢" title="ไม่พบยาตามเงื่อนไขนี้" sub="ลองเปลี่ยนคำค้นหา หมวดกลุ่มยา หรือตัวกรองด้านบน" />}
      </div>
      {meds.length >= 150 && <div className="muted" style={{ fontSize: 11.5, textAlign: 'center', marginTop: 10 }}>แสดง 150 รายการแรกตามลำดับที่เลือก — ค้นหาหรือกรองเพิ่มเพื่อดูรายการอื่น</div>}
      <RecentCounts />
    </div>
  );
}

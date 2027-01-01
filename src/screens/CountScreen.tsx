import { CountWalk } from '../components/CountWalk';
import { useGrowing } from '../utils/useGrowing';
import { LotExpiryRow } from '../components/ExpiryFill';
import { shelfRoomOf, expiryMatters } from '../store/selectors';
import { binCompare, shelfZone } from '../utils/binRange';
import { hasRealExp } from '../utils/format';
import { COUNT_GOAL, countBatch, countTodoIds, shelfAccuracy, subToPairCount } from '../store/selectors';
import { cancelledMoveIds } from '../utils/moveUndo';
import { isReversalReason } from '../utils/returnReasons';
import { drugSearch } from '../utils/drugSearch';
import { FilterNote, NearSpelling, hiddenDrugReason } from '../components/SearchNotes';
import { Glyph, iconText } from '../components/Glyph';
import { MedNameBar } from '../components/MedNameBar';
import { StockSnapshot } from '../components/StockSnapshot';
import RecentCounts from './RecentCounts';
import { printCountSheet } from '../utils/print';
import { assessCount } from '../utils/entryGuard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { nf, digitsOnly, parseIntSafe, isoDate } from '../utils/format';
import { SearchInput } from '../components/SearchInput';
import { categoryOf, subQty, hasSubToMove, binDisplayAll, daysOfStockLeft, needsZeroFloorCheck, shelfShortages } from '../store/selectors';
import { CategoryPicker } from '../components/CategoryPicker';
import { FilterRow } from '../components/FilterRow';
import { flipList } from '../utils/flipList';
import { categoryLabel } from '../data/categories';
import { EmptyState } from '../components/EmptyState';
import { StockInfoLine } from '../components/Qty';
import type { Med, MedId } from '../types';

const DAY = 86400000;

/** How the list is ordered. 'stale' (default) is what makes a real cycle count practical:
 * a 600-item formulary can't be counted in one go, so the drugs nobody has verified in the
 * longest — and the ones never counted at all — have to float to the top on their own instead
 * of being hunted for by name. 'name' is the old alphabetical behavior, kept for when someone
 * is working down a physical shelf list. */
type Sort = 'stale' | 'name' | 'bin';
const SORT_LABEL = { stale: 'เรียงตามที่ค้างนานสุด', bin: 'เรียงตามชั้นวาง', name: 'เรียงตามชื่อยา' } as const;
/** Extra narrowing on top of search/category — 'typed' is for reviewing what's about to be
 * committed (the batch-save preview), 'never' for "which drugs have never been counted at all". */
type Scope = 'all' | 'never' | 'typed' | 'zero' | 'first' | 'pair';
/** Which quantity is being counted — the shelf (floor) or the back-room substock. They're
 * tracked completely differently under the hood (floor is one plain number on the med, substock
 * is the sum of real lots — see subQty() in selectors.ts), so nearly everything on this screen
 * (the system-calculated number shown, which input map is read/written, which staleness clock,
 * which commit function) has to branch on this instead of being one shared code path. */
type Loc = 'floor' | 'sub';

export default function CountScreen() {
  const { state, setCountInput, commitCount, commitAllCounts, setSubCountInput, commitSubCount, commitAllSubCounts, goSubstockCardFor, clearCountFocus, goCountList, back, toast, userName } = useApp();
  // Real-world request: "ให้ทุกหน้าที่แสดงชื่อยาจำนวนยา...ให้สามารถดูบัตรสต็อคได้" — this screen
  // never got the same treatment HomeScreen/TransferScreen/ReceiveScreen/ReportScreen already
  // have. A real gap: hitting a row with "มากกว่าระบบ"/"น้อยกว่าระบบ" during a cycle count is
  // exactly when someone would want to sanity-check that discrepancy against recent transaction
  // history before committing — every other screen already trained them on "tap the row to see
  // the stock card", so this one should too. No pre-existing primary action on the row itself
  // (only the nested inputs/commit button have one), so the whole row is wired directly, same
  // rowToCard/stopRowNav pattern as HomeScreen/ReceiveScreen's own no-primary-action rows.
  const rowToCard = (medId: MedId) => ({
    className: 'row-interactive',
    onClick: () => goSubstockCardFor(medId),
    title: 'ดูบัตรสต็อกยานี้',
  });
  const [loc, setLoc] = useState<Loc>('floor');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('stale');
  const listRef = useRef<HTMLDivElement>(null);
  const reorder = (change: () => void) => flipList(listRef.current, change);
  // Arriving from a summary row on หน้าหลัก opens straight on that worklist (floor side).
  // Until somebody picks a list, the screen opens on what is worth counting (see `scope` below).
  const [picked, setScope] = useState<Scope | null>(state.countStartScope ?? null);
  useEffect(() => { if (state.countStartScope) goCountList(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
  // A focus request that arrives while this screen is already open (e.g. "ลงผิดที่ → ย้ายไป…" from the list below) must not
  // send the person away after saving — only an arrival from another screen's shortcut does.
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!state.countFocusId || !focusMed) return;
    const target: Loc = state.countFocusLoc === 'sub' && hasSubToMove(focusMed, subQty(state, focusMed.id)) ? 'sub' : 'floor';
    shortcut.current = mountedRef.current ? null : { id: focusMed.id, loc: target, baseline: (target === 'sub' ? focusMed.lastSubCountTs : focusMed.lastCountTs) ?? 0 };
    setLoc(target); setScope('all'); setCatTab('all'); setQ(focusMed.code);
    clearCountFocus();
    window.setTimeout(() => {
      if (document.activeElement instanceof HTMLInputElement) return; // already typing somewhere
      const nm = focusMed.name.replace(/"/g, '\\"');
      // a box-capable med shows กล่อง / เศษ boxes instead of the single total box
      const el = document.querySelector<HTMLInputElement>('input[aria-label="จำนวนที่นับได้ ' + nm + '"]') ?? document.querySelector<HTMLInputElement>('input[aria-label="จำนวนกล่องที่นับได้ ' + nm + '"]');
      el?.focus();
    }, 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.countFocusId, focusMed?.id]);
  // declared AFTER the focus effect on purpose: on the first mount that effect must still see `false`
  useEffect(() => { mountedRef.current = true; }, []);
  // Per-row กล่อง/เศษ breakdown, kept purely as local UI state (never sent anywhere on its
  // own) — the actual value that gets committed is always the multiplied-out total written into
  // countInputs/subCountInputs via setInput(), exactly like a typed unit total always was. Keyed
  // by loc+medId since floor and substock counts for the same med are entered independently and
  // shouldn't share a breakdown.
  const [boxInputs, setBoxInputs] = useState<Record<string, { box: string; rem: string }>>({});

  // Substock counting only makes sense for a med that actually keeps a separate substock at
  // all — a noSubstock med (see usesSubstock()) goes straight from the central warehouse to
  // the shelf and has no lots to count in the first place.
  const active = useMemo(() => state.meds.filter((m) => m.active && (loc === 'floor' || hasSubToMove(m, subQty(state, m.id)))), [state.meds, state.lots, loc]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const locLabel = loc === 'floor' ? 'หน้างาน' : 'substock';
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

  // "ควรนับก่อน": the shelf number has already been proved too low (HOSxP dispensed more than it) — see shelfShortages().
  const shortages = useMemo(() => shelfShortages(state.meds, state.txs), [state.meds, state.txs]);
  const firstRank = useMemo(() => new Map(countTodoIds(state.meds, shortages, (id) => subQty(state, id)).map((id, i) => [id, i])), [shortages, state.meds, state.lots]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The shelf opens on the drugs whose number is already in doubt; everything else is one tap (or a search) away. */
  const scope: Scope = picked ?? (loc === 'floor' && !q.trim() && firstRank.size > 0 ? 'first' : 'all');
  const pairs = useMemo(() => subToPairCount(state.meds, state.txs, cancelledMoveIds(state.txs, isReversalReason), (id) => subQty(state, id)), [state.meds, state.txs, state.lots]); // eslint-disable-line react-hooks/exhaustive-deps
  const pairOf = useMemo(() => new Map(pairs.map((x) => [x.med.id as string, x])), [pairs]);
  // Standing at the substock shelf is the moment to read the date off a slow drug's box (see expiryMatters).
  const [expOpen, setExpOpen] = useState<string | null>(null);
  const noDate = useMemo(() => {
    const out = new Map<string, typeof state.lots>();
    const byId = new Map(state.meds.map((m) => [m.id as string, m]));
    for (const l of state.lots) { const m = byId.get(l.medId); if (m && l.qty > 0 && !hasRealExp(l.exp) && expiryMatters(m, m.floor + subQty(state, m.id))) out.set(m.id, [...(out.get(m.id) ?? []), l]); }
    return out;
  }, [state.meds, state.lots]); // eslint-disable-line react-hooks/exhaustive-deps
  const zeroCount = useMemo(() => active.filter((m) => needsZeroFloorCheck(m)).length, [active]);
  const staleness = (m: Med) => { const ts = lastTsOf(m); return ts ? Date.now() - ts : Number.MAX_SAFE_INTEGER; };

  const search = useMemo(() => drugSearch(active, q), [active, q]);
  const inFilter = (m: Med) => (catTab === 'all' || categoryOf(m) === catTab)
    && (scope === 'all' || (scope === 'never' ? !lastTsOf(m) : scope === 'zero' ? needsZeroFloorCheck(m) : scope === 'first' ? firstRank.has(m.id) : scope === 'pair' ? pairOf.has(m.id) : typedSet.has(m.id)));
  const searchHits = search.active ? active.filter(search.has) : [];
  const hitsInFilter = searchHits.filter(inFilter).length;
  const widened = searchHits.length > 0 && hitsInFilter === 0; // same rule as เติมหน้างาน: never answer "not found" because of a filter chip
  const meds = useMemo(() => {
    return active
      .filter((m) => search.has(m) && (widened || inFilter(m)))
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name, 'th');
        if (sort === 'bin') {
          // Blank shelf codes sort last, same convention as TransferScreen's own bin sort —
          // an unassigned bin isn't "shelf A", it's "nobody's told the app where this lives
          // yet", and floating those to the top of a walking route would be actively wrong.
          return binCompare(binOf(a), binOf(b)) || a.name.localeCompare(b.name, 'th');
        }
        if (scope === 'first') return (firstRank.get(a.id) ?? 0) - (firstRank.get(b.id) ?? 0); // worst first, whatever was counted when
        // Never-counted first (MAX_SAFE_INTEGER staleness), then oldest count first; ties
        // broken by name so the order is stable rather than dependent on array order.
        return staleness(b) - staleness(a) || a.name.localeCompare(b.name, 'th');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, search, widened, catTab, scope, sort, typedSet, loc, firstRank, pairOf]);

  const [shownN, moreRows] = useGrowing(meds.length, ['count', loc, scope, sort, catTab, q].join('|'), 7, 24, listRef);

  // Today's floor counts against a small daily goal: the list started at 80 drugs and nobody had counted one in the two days after it appeared.
  const countedToday = useMemo(() => { const day = isoDate(Date.now()); return state.meds.filter((m) => m.active && !!m.lastCountTs && isoDate(m.lastCountTs) === day).length; }, [state.meds]);
  const accuracy = useMemo(() => shelfAccuracy(state.meds, shortages).pct, [state.meds, shortages]);
  // One batch for นับทีละตัว: the worst ones still to do today (a full batch once the goal is met), put in the order the shelves are walked.
  const [walk, setWalk] = useState<string[] | null>(null);
  const nextBatch = () => {
    return countBatch(state.meds, [...firstRank.keys()], countedToday < COUNT_GOAL ? COUNT_GOAL - countedToday : COUNT_GOAL);
  };
  // A whole cabinet in one go: whoever is standing at the fridge does all of it, instead of ten drugs on ten different shelves.
  const zones = useMemo(() => {
    const by = new Map<string, string[]>(), of = new Map(state.meds.map((m) => [m.id as string, m]));
    for (const id of firstRank.keys()) { const m = of.get(id), z = m ? shelfZone(m.bin) : ''; if (z) by.set(z, [...(by.get(z) ?? []), id]); }
    return [...by].filter(([, ids]) => ids.length > 1).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'th'));
  }, [firstRank, state.meds]);
  const printList = (n: number) => {
    const rows = meds.slice(0, n).map((m) => { const sh = shortages.get(m.id); return { bin: binOf(m), name: m.name, unit: m.unit, packSize: m.packSize, note: sh ? 'จ่ายเกินยอดบนชั้น ' + sh.days + ' วัน' : undefined }; });
    if (!printCountSheet(rows, { place: 'หน้างาน (ชั้นจ่ายยา)', printedBy: userName() })) toast('เปิดหน้าพิมพ์ไม่ได้ — อนุญาตป๊อปอัปของเว็บนี้ในเบราว์เซอร์แล้วลองใหม่');
  };

  // Per-place figures for the switch at the top: how much of each place was counted in 30 days, and how many typed-but-unsaved
  // rows each place is holding — so a count left half-typed on the other tab is visible without switching to it.
  const placeStats = useMemo(() => {
    const now = Date.now();
    const stat = (l: Loc) => {
      const list = state.meds.filter((m) => m.active && (l === 'floor' || hasSubToMove(m, subQty(state, m.id))));
      const ids = new Set<string>(list.map((m) => m.id as string));
      const inputs = l === 'floor' ? state.countInputs : state.subCountInputs;
      const recent = list.filter((m) => { const ts = l === 'floor' ? m.lastCountTs : m.lastSubCountTs; return !!ts && now - ts < 30 * DAY; }).length;
      const pending = Object.keys(inputs).filter((id) => ids.has(id) && inputs[id] !== '' && !isNaN(parseInt(inputs[id]!, 10))).length;
      return { total: list.length, recent, pending };
    };
    return { floor: stat('floor'), sub: stat('sub') };
  }, [state.meds, state.lots, state.countInputs, state.subCountInputs]); // eslint-disable-line react-hooks/exhaustive-deps
  // Enter on the keypad ("ถัดไป") walks to the next count field down the list — กล่อง → เศษ → next drug — so a whole shelf can
  // be typed without reaching for the screen between rows. The last field just closes the keyboard.
  const focusNext = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    const all = Array.from(document.querySelectorAll<HTMLInputElement>('[data-count-field]'));
    const next = all[all.indexOf(e.currentTarget) + 1];
    if (next) { next.focus(); next.select(); } else e.currentTarget.blur();
  };
  const countedEver = useMemo(() => active.filter((m) => !!lastTsOf(m)).length, [active, loc]); // eslint-disable-line react-hooks/exhaustive-deps
  const countedRecently = useMemo(() => active.filter((m) => { const ts = lastTsOf(m); return ts && Date.now() - ts < 30 * DAY; }).length, [active, loc]); // eslint-disable-line react-hooks/exhaustive-deps
  const chip = (on: boolean) => ({ border: on ? '1px solid var(--loc)' : '1px solid var(--border)', background: on ? 'var(--loc)' : 'var(--bg-card)', color: on ? 'var(--ink-soft)' : 'var(--ink)', transition: 'background .2s, border-color .2s, color .2s' });
  const pct = Math.round((countedRecently / Math.max(1, active.length)) * 100);

  return (
    <div className="count-screen" data-loc={loc} style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      {/* Which place is being counted — one big two-way switch, stuck to the top while the list scrolls, in that place's own colour
          (หน้างาน = teal, substock = amber, as everywhere else in the app; the whole screen follows it, see .count-screen in styles.css). */}
      <div className="loc-switch" role="group" aria-label="เลือกที่ที่กำลังนับ" data-testid="loc-switch">
        <span className="loc-switch__pill" aria-hidden="true" />
        {(['floor', 'sub'] as const).map((l) => {
          const st = placeStats[l];
          return (
            <button key={l} type="button" className="loc-switch__btn" aria-pressed={loc === l} aria-label={l === 'floor' ? 'นับหน้างาน' : 'นับ substock'} onClick={() => { setLoc(l); if (l === 'sub' ? scope === 'zero' || scope === 'first' : scope === 'pair') setScope('all'); /* shelf-only lists: their chips are not on this side, so the filter must not stay on unseen */ }} data-testid={'loc-' + l}>
              <span className="loc-switch__icon" aria-hidden="true"><Glyph e={l === 'floor' ? '🏥' : '📦'} size={20} /></span>
              <span className="loc-switch__text">
                <b>{l === 'floor' ? 'หน้างาน' : 'Substock'}</b>
                <small>{l === 'floor' ? 'ชั้นจ่ายยา' : 'คลังย่อย'} · {nf(st.recent)}/{nf(st.total)}</small>
              </span>
              {st.pending > 0 && <span className="loc-switch__badge" data-testid={'loc-pending-' + l} title={'กรอกไว้ยังไม่บันทึก ' + st.pending + ' รายการ'}>{nf(st.pending)} ค้าง</span>}
            </button>
          );
        })}
      </div>
      <div key={'scope-' + loc} className="eg-scope" data-loc={loc} data-testid="count-scope" role="status">
        {/* Which place, and how far through the formulary: a cycle count is a long-running job. 30 วัน is the same window the usage stats use elsewhere. */}
        <div className="count-scope__prog-row"><span className="count-scope__title">กำลังนับ <b>{loc === 'floor' ? 'หน้างาน (ชั้นจ่ายยา)' : 'substock (คลังย่อย)'}</b></span><span>30 วันนี้นับแล้ว <b>{nf(countedRecently)}</b>/{nf(active.length)} ({pct}%)</span></div>
        <div className="count-scope__track"><div className="count-scope__fill" style={{ transform: 'scaleX(' + Math.max(2, pct) / 100 + ')' }} /></div>
        {/* The long explanations used to push the search box and the list a whole screen down. Same text, one tap away, inside the card it explains. */}
      <details data-testid="count-help" className="count-help">
        <summary className="disclosure">วิธีนับ</summary>
      <div className="count-help-body">ตัวเลขที่กรอกจะกลายเป็นยอด{loc === 'floor' ? 'หน้างาน' : ' substock '}ของแต่ละยา — ตรวจให้แน่ใจว่ายืนอยู่ที่{loc === 'floor' ? 'ชั้นหน้างาน' : 'คลัง substock '}จริง</div>
      {loc === 'floor' ? (
        <div className="count-help-body">
          ฟังก์ชันเสริม — ใช้เมื่อสงสัยว่ายอดคลาดเคลื่อนมาก หรือเมื่อมีกำลังคนพอ ไม่จำเป็นต้องทำเป็นประจำ ("นำเข้า HOSxP" ในเมนูหลักเป็นวิธีหลักที่ใช้เวลาน้อยกว่า) นับของจริงแล้วกรอก ระบบจะแก้ยอดให้ตรงและบันทึกส่วนต่างลง discrepancy log ให้อัตโนมัติ
        </div>
      ) : (
        <div className="count-help-body">
          นับของจริงในคลังย่อย substock (ไม่ใช่บนชั้นหน้างาน) ระบบจะเทียบกับผลรวม lot ที่มีอยู่ — ถ้านับได้{'น้อยกว่า'}จะตัดออกจาก lot ที่ใกล้หมดอายุที่สุดก่อน ถ้านับได้{'มากกว่า'}จะลงเป็น lot ใหม่แบบ "ปรับยอด" (ยังไม่ทราบวันหมดอายุจริง จนกว่าจะแก้ไข) — เหมาะมากสำหรับตั้งยอดเริ่มต้นตอนเปลี่ยนจากกระดาษมาเป็นแอพ
        </div>
      )}
      <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 4 }}>
        ยาที่ตั้ง “จำนวนต่อกล่อง” ไว้แล้ว (หน้าจัดการรายการยา) นับเป็นกล่อง: กรอก <b>จำนวนกล่อง</b> + <b>จำนวนหน่วยที่เหลือนอกกล่อง</b> (เช่น 3 กล่อง + 5 เม็ด) ระบบรวมเป็นจำนวนหน่วยให้ — ยาที่ยังไม่ตั้งขนาดกล่องจะกรอกเป็นจำนวนหน่วยตามปกติ · กด <b>Enter / ถัดไป</b> บนแป้นพิมพ์เพื่อไปช่องถัดไปได้ทันที
      </div>
      </details>
      </div>


      <FilterRow
        search={<SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อยา" />}
        active={[
          ...(sort !== 'stale' ? [{ label: SORT_LABEL[sort], clear: () => reorder(() => setSort('stale')) }] : []),
          ...(catTab !== 'all' ? [{ label: categoryLabel(catTab), clear: () => reorder(() => setCatTab('all')) }] : []),
        ]}
      >
        <div className="frow-grp" role="group" aria-label="เรียงลำดับ">
          {(['stale', 'bin', 'name'] as const).map((k) => (
            <button key={k} type="button" className="chip" aria-pressed={sort === k} style={chip(sort === k)} onClick={() => reorder(() => setSort(k))}>{SORT_LABEL[k]}</button>
          ))}
        </div>
        <CategoryPicker value={catTab} onChange={(v) => reorder(() => setCatTab(v))} counts={catCounts} total={Object.values(catCounts).reduce((a, b) => a + b, 0)} />
      </FilterRow>
      <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, margin: '9px 0 8px -20px', overflowX: 'auto', paddingBottom: 2 }}>
        <button className="chip" aria-pressed={scope === 'all'} style={{ ...chip(scope === 'all'), flex: 'none' }} onClick={() => reorder(() => setScope('all'))}>ทั้งหมด</button>
        {loc === 'floor' && firstRank.size > 0 && (
          <button className="chip" data-testid="first-chip" aria-pressed={scope === 'first'} style={{ ...chip(scope === 'first'), flex: 'none', ...(scope !== 'first' ? { borderColor: 'var(--red)', color: 'var(--red)' } : {}) }} onClick={() => reorder(() => setScope('first'))}>{iconText('🔻 ควรนับก่อน (')}{nf(firstRank.size)})</button>
        )}
        {loc === 'sub' && (pairs.length > 0 || scope === 'pair') && (
          <button className="chip" data-testid="pair-chip" aria-pressed={scope === 'pair'} style={{ ...chip(scope === 'pair'), flex: 'none' }} onClick={() => reorder(() => setScope('pair'))}>{iconText('🔁 นับคู่ (')}{nf(pairs.length)})</button>
        )}
        <button className="chip" aria-pressed={scope === 'never'} style={{ ...chip(scope === 'never'), flex: 'none' }} onClick={() => reorder(() => setScope('never'))}>ยังไม่เคยนับ ({nf(active.length - countedEver)})</button>
        {loc === 'floor' && (
          <button className="chip" data-testid="zero-chip" aria-pressed={scope === 'zero'} style={{ ...chip(scope === 'zero'), flex: 'none', ...(zeroCount > 0 && scope !== 'zero' ? { borderColor: 'var(--amber)', color: 'var(--amber-ink)' } : {}) }} onClick={() => reorder(() => setScope('zero'))}>{iconText('⚠ ยอด 0 ควรนับจริง (')}{nf(zeroCount)})</button>
        )}
        <button className="chip" aria-pressed={scope === 'typed'} style={{ ...chip(scope === 'typed'), flex: 'none' }} onClick={() => reorder(() => setScope('typed'))}>ที่กรอกไว้ ({nf(typedIds.length)})</button>
      </div>
      {loc === 'floor' && scope === 'first' && (
        <div className="count-first-note" role="note" data-testid="count-first-note">
          <div className="cf-top">
            <div className="cf-ring" data-done={countedToday >= COUNT_GOAL ? '1' : '0'} style={{ ['--p' as string]: Math.min(1, countedToday / COUNT_GOAL) }} data-testid="count-goal" role="img" aria-label={'วันนี้นับแล้ว ' + countedToday + ' จากเป้า ' + COUNT_GOAL + ' ตัว'}>
              <svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27" /><circle cx="32" cy="32" r="27" pathLength={1} /></svg>
              <span><b key={countedToday}>{nf(countedToday)}</b><small>/ {COUNT_GOAL}</small></span>
            </div>
            <div className="cf-txt">
              <b>{countedToday >= COUNT_GOAL ? 'ครบเป้าวันนี้แล้ว' : 'วันนี้นับอีก ' + nf(Math.min(COUNT_GOAL - countedToday, firstRank.size)) + ' ตัว'}</b>
              <span>เหลือ {nf(firstRank.size)} ตัว{firstRank.size > COUNT_GOAL ? ' · นับวันละ ' + COUNT_GOAL + ' ตัว ครบใน ~' + nf(Math.ceil(firstRank.size / COUNT_GOAL)) + ' วัน' : ''}</span>
              {accuracy != null && <span>ยอดบนชั้นตรงกับการจ่าย <b>{accuracy}%</b> ของยาที่ใช้ (14 วัน)</span>}
            </div>
          </div>
          {firstRank.size > 0 && <button type="button" className="btn-primary cw-start" data-testid="walk-start" onClick={() => setWalk(nextBatch())}><Glyph e="🔢" size={18} /> {countedToday >= COUNT_GOAL ? 'นับเพิ่มอีก' : 'เริ่มนับทีละตัว'} {nf(Math.min(firstRank.size, countedToday < COUNT_GOAL ? COUNT_GOAL - countedToday : COUNT_GOAL))} ตัว ตามลำดับชั้น</button>}
          {zones.length > 1 && (
            <div className="cf-zones" role="group" aria-label="นับทั้งตู้" data-testid="count-zones">
              <span>หรือนับทั้งตู้</span>
              <div className="scroll-fade-x">{zones.map(([z, ids]) => <button key={z} type="button" onClick={() => setWalk(countBatch(state.meds, ids, ids.length))}><b>{z}</b> {nf(ids.length)} ตัว</button>)}</div>
            </div>
          )}
          <details><summary>ทำไมต้องนับยากลุ่มนี้</summary>รวมสองกลุ่มไว้ที่เดียว: (1) ยอดบนชั้นไม่ตรงกับการจ่าย (2) ยอดเป็น 0 ที่ไม่มีใครยืนยันใน 7 วัน — กลุ่มแรก HOSxP จ่ายมากกว่ายอดที่แอปมีตั้งแต่ 2 วันขึ้นไป นับจากนับครั้งล่าสุด ยอดในแอปจึงต่ำกว่าของจริง มักเกิดจากเติมชั้นหรือรับยาแล้วไม่ได้บันทึก · ตัวที่ต้องนับเท่านั้นขึ้นก่อน (ไม่มี substock หรือ substock ในแอปหมด) แล้วตามด้วยตัวที่เกิดบ่อยสุด ส่วนตัวที่ substock ยังมี นับชั้นแล้วนับ substock ต่อตามที่แอปชวน · นับแล้วหายจากรายการทันที</details>
          <div className="count-first-print">
            {([[10, 'พิมพ์ใบเดินนับ 10 ตัวแรก'], [Infinity, 'พิมพ์ทั้งรายการ']] as const).filter(([n]) => n === 10 || meds.length > 10).map(([n, label]) => (
              <button key={n} type="button" onClick={() => printList(n)}><Glyph e="printer" size={17} /> {label}</button>
            ))}
          </div>
        </div>
      )}
      {loc === 'floor' && pairs.length > 0 && (
        <div className="pairb" data-testid="pair-banner">
          <Glyph e="📦" size={22} />
          <div><b>นับ substock ต่ออีก {nf(pairs.length)} ตัว</b><small>{pairs.slice(0, 2).map((x) => x.med.name + (x.taken ? ' (~' + nf(x.taken) + ' ' + x.med.unit + ')' : ' (แอปว่าหมด)')).join(' · ')}{pairs.length > 2 ? ' …' : ''} — {pairs.some((x) => x.over <= 0) ? 'ชั้นมีหรือจ่ายมากกว่าระบบ' : 'ชั้นมีมากกว่าระบบ'} {pairs.some((x) => x.taken > 0) ? 'น่าจะหยิบมาโดยไม่ได้ลง' : 'น่าจะมีของเข้าที่ไม่ได้ลงรับ'}</small></div>
          <button type="button" onClick={() => { setLoc('sub'); setQ(''); setCatTab('all'); setScope('pair'); document.querySelector('main')?.scrollTo({ top: 0 }); }}>นับ substock ต่อ</button>
        </div>
      )}
      {loc === 'sub' && scope === 'pair' && pairs.length === 0 && <div className="pairb pairb--done" role="status"><Glyph e="ok" size={22} /><div><b>นับคู่ครบแล้ว</b><small>ยอดชั้นและ substock ของยาที่นับล่าสุดตรงกับของจริงทั้งสองที่</small></div></div>}
      <NearSpelling show={search.fuzzy && searchHits.length > 0} q={q} />
      <FilterNote widened={widened} outside={searchHits.length - hitsInFilter} onShowAll={() => { setScope('all'); setCatTab('all'); }} />
      <div ref={listRef} key={'list-' + loc} className="card stagger count-list" style={{ overflow: 'hidden', marginTop: 10 }}>
        {meds.slice(0, shownN).map((m) => {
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
          // box counting is THE way to count a boxed med (no unit/box switch any more); a med with no box size keeps the plain total field
          const useBox = boxCapable;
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
            <div key={m.id} data-flip={m.id} {...rowToCard(m.id)} className="row-interactive count-row" data-typed={has} style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', cursor: 'pointer' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {/* Bug fix (real-device report, mobile overlap): no flexWrap here — a long
                      drug name plus the shelf-bin badge could overflow sideways past this
                      column's own width (flex items default to min-width:auto, so they won't
                      shrink below their content's natural width) and land UNDER the
                      กล่อง/เศษ/− +/+ fields painted next to it. flexWrap drops it to a new line. */}
                  <MedNameBar name={m.name} code={m.code} onOpen={() => goSubstockCardFor(m.id)} openTitle="ดูบัตรสต็อกยานี้" style={{ alignItems: 'center' }}>
                    {/* Shown regardless of sort — useful context any time, essential while
                        walking shelf order (sort === 'bin') to confirm you're at the right spot. */}
                    {binOf(m) && <span className="count-bin">{binOf(m)}</span>}
                  </MedNameBar>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    ระบบคำนวณ {nf(sysQty)} {m.unit}{boxCapable && <> (กล่องละ {nf(m.packSize as number)} {m.unit})</>} · <span style={stale ? { color: 'var(--amber-ink)', fontWeight: 700 } : undefined}>{daysSince === null ? 'ยังไม่เคยนับ' : 'นับล่าสุด ' + (daysSince <= 0 ? 'วันนี้' : daysSince + ' วันก่อน')}</span>
                  </div>
                  {loc === 'sub' && pairOf.has(m.id) && <div className="pair-hint">{pairOf.get(m.id)!.over > 0 ? 'ชั้นนับได้เกินระบบ ' + nf(pairOf.get(m.id)!.over) : 'HOSxP จ่ายเกินยอดบนชั้นในแอป'} — {pairOf.get(m.id)!.taken ? 'substock น่าจะเหลือราว ' + nf(sysQty - pairOf.get(m.id)!.taken) + ' ' + m.unit : 'แอปว่า substock หมด อาจยังมีของที่ไม่ได้ลงรับ'}</div>}
                  {loc === 'sub' && noDate.has(m.id) && (
                    <button type="button" className="count-exp" aria-expanded={expOpen === m.id} onClick={(e) => { e.stopPropagation(); setExpOpen((x) => (x === m.id ? null : m.id)); }}><Glyph e="📅" size={15} /> ไม่รู้วันหมดอายุ — {expOpen === m.id ? 'ปิด' : 'ใส่'}</button>
                  )}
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
                  <StockInfoLine m={m} showPack={false} days={daysOfStockLeft(state, m, has ? (loc === 'floor' ? parsed + subQty(state, m.id) : m.floor + parsed) : undefined)} />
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
                </div>
                {/* Row itself now navigates to the stock card (rowToCard above) — the inputs
                    and commit button are the row's OTHER real actions, so their own taps must
                    not also trigger that navigation. */}
                <div onClick={(e) => e.stopPropagation()} style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
                  {useBox ? (
                    <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                        <label style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                          <input
                            value={bi.box}
                            onChange={(e) => setBoxField('box', e.target.value)}
                            inputMode="numeric"
                            aria-label={'จำนวนกล่องที่นับได้ ' + m.name}
                            placeholder="0"
                            className="count-input"
                            data-count-field
                            enterKeyHint="next"
                            onKeyDown={focusNext}
                            onFocus={(e) => e.currentTarget.select()}
                            style={{ width: 54 }}
                          />
                          <span className="muted" style={{ fontSize: 11 }}>กล่อง</span>
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }} title={'จำนวน' + m.unit + 'ที่เหลือนอกกล่อง'}>
                          <input
                            value={bi.rem}
                            onChange={(e) => setBoxField('rem', e.target.value)}
                            inputMode="numeric"
                            aria-label={'จำนวนที่เหลือนอกกล่องที่นับได้ ' + m.name}
                            placeholder="0"
                            className="count-input"
                            data-count-field
                            enterKeyHint="next"
                            onKeyDown={focusNext}
                            onFocus={(e) => e.currentTarget.select()}
                            style={{ width: 54 }}
                          />
                          <span className="muted clip1" style={{ fontSize: 11, maxWidth: 56 }}>{m.unit}</span>
                        </label>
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
                      className="count-input"
                      data-count-field
                      enterKeyHint="next"
                      onKeyDown={focusNext}
                      onFocus={(e) => e.currentTarget.select()}
                      style={{ width: 80, flex: 'none', padding: '9px 6px' }}
                    />
                  )}
                  <button
                    disabled={!has || !!state.busy[oneBusyKey(m.id)]}
                    onClick={() => commitOne(m.id, false, undefined, false, undefined, true)}
                    className="count-save"
                    style={{ opacity: state.busy[oneBusyKey(m.id)] ? 0.7 : 1 }}
                  >
                    {state.busy[oneBusyKey(m.id)] ? '…' : 'บันทึก'}
                  </button>
                </div>
              </div>
              {loc === 'floor' && firstRank.has(m.id) && shortages.has(m.id) && !has && (() => {
                const sh = shortages.get(m.id)!;
                return <div className="count-short" data-testid="count-short"><Glyph e="🔻" size={15} /> จ่ายเกินยอดบนชั้น <b>{nf(sh.days)} วัน</b> รวม {nf(sh.qty)} {m.unit}</div>;
              })()}
              {/* Full width, under the row: beside the inputs this text had ~120px on a phone and ran to ten lines — it is the warning that catches a
                  substock number typed into the shelf. Same arguments as the check at save (commitCount), `pack` included: without it one box on a small
                  shelf turned red here and was then accepted without a word. */}
              {has && (() => {
                const fs = assessCount({ name: m.name, unit: m.unit, scope: loc, counted: parsed, system: sysQty, other: loc === 'floor' ? subQty(state, m.id) : m.floor, par: loc === 'floor' ? shelfRoomOf(m) : m.parSub, ...(loc === 'floor' ? { pack: m.packSize } : {}) });
                return fs.length > 0 ? <div className="eg-warn" data-testid="entry-warn" data-severity={fs[0]!.severity} role="alert"><Glyph e="⚠️" size={20} /><span>{fs[0]!.message}</span></div> : null;
              })()}
              {/* Once something is typed: the same animated card the stock sheets use, counting to the number just counted with the difference from the system as a +/− chip. */}
              {loc === 'sub' && expOpen === m.id && <div className="count-explots" onClick={(e) => e.stopPropagation()}>{(noDate.get(m.id) ?? []).map((l) => <LotExpiryRow key={l.id} l={l} m={m} bare />)}</div>}
              {has && <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}><StockSnapshot compact med={m} mode="count" qty={parsed} countLoc={loc} /></div>}
            </div>
          );
        })}
        {meds.length === 0 && <EmptyState icon="🔢" title="ไม่พบยาตามเงื่อนไขนี้" sub={hiddenDrugReason(state.meds, q) || 'ลองเปลี่ยนคำค้นหา หมวดกลุ่มยา หรือตัวกรองด้านบน'} />}
      </div>
      {moreRows}
      {/* Batch save floats at the bottom in the place's colour while rows are typed — reachable from anywhere in a long list. */}
      {typedIds.length > 0 && (
        <button
          onClick={() => commitAll(true)}
          disabled={!!state.busy[allBusyKey]}
          className="count-bar"
          data-testid="count-bar"
        >
          {state.busy[allBusyKey]
            ? 'กำลังบันทึก…'
            : `บันทึกยอดนับ${loc === 'sub' ? ' ' : ''}${locLabel} ที่กรอกไว้ทั้งหมด (${nf(typedIds.length)} รายการ` + (typedDiffCount > 0 ? ` · มีส่วนต่าง ${nf(typedDiffCount)})` : ' · ตรงกับระบบทุกรายการ)')}
        </button>
      )}
      <RecentCounts />
      <CountWalk ids={walk} shortages={shortages} onClose={() => setWalk(null)} onMore={firstRank.size > 0 ? () => setWalk(nextBatch()) : null} />
    </div>
  );
}

import { MedText, SameNameStrip } from '../components/SameName';
import { ExpiryFill } from '../components/ExpiryFill';
import { PickerNotes, isNearOnly } from '../components/SearchNotes';
import { findDrugs } from '../utils/drugSearch';
import { Glyph, iconText } from '../components/Glyph';
import { useEffect, useRef, useState } from 'react';
import { HnReturnHistory } from '../components/HnReturnHistory';
import { ReturnsHero, ReturnSavedCard, FrequentReturnPicks } from '../components/ReturnsHero';
import { useRefocusSearch } from '../utils/useRefocusSearch';
import { useApp } from '../store/AppContext';
import { subQty, daysUntil, toneFor, subTone } from '../store/selectors';
import { nf, lotLabel, expLabel } from '../utils/format';
import { MedDot } from '../components/MedDot';
import { Qty } from '../components/Qty';
import { WardBadge } from '../components/WardBadge';
import { EmptyState } from '../components/EmptyState';
import { SearchInput } from '../components/SearchInput';
import { NumberStepper } from '../components/NumberStepper';
import type { AdjType, MedId } from '../types';
import { RETURN_REASONS, RETURN_REASON_GROUPS } from '../utils/returnReasons';
import { RowName } from '../components/RowName';
import TodayReturns from './TodayReturns';
import RecentWriteoffs from './RecentWriteoffs';
import { ADJUST_STYLE_REASONS } from '../utils/adjustReasons';

const TYPES: [AdjType, string, string][] = [
  ['return', 'คืนยา', 'ผู้ป่วยคืน / เหลือจากหน่วยงาน'],
  ['damaged', 'ยาเสีย / ตัดออก', 'แตก หก ฉลากหลุด · ใช้ในหน่วยงาน'],
  ['expired', 'ยาหมดอายุ', 'ตัดออกจาก substock'],
];
const TYPE_ICON: Record<AdjType, string> = { return: '↩️', damaged: '🗑️', expired: '⏳', adjust: '🔢' };

// Real-world request: "อยากให้ปรับเหตุผลการคืนมีให้เลือกตามนี้คือ ปรับเปลี่ยนการรักษา
// แพ้ยา/ผลข้างเคียงการรักษา Non-compliance ได้ยาเกินจากวันนัดรอบก่อน ไม่ประสงค์รับยา
// ยาตามอาการเหลือ ยาโรคเรื้อรังเหลือเยอะ อื่นๆมีให้ใส่ข้อความเองได้" — replaces the old generic
// 3-chip list with the real clinical-return reasons staff actually pick from. "อื่นๆ" below isn't
// a real list item — it's a synthetic chip (see customReasonOpen in the component) that reveals a
// free-text input instead; nothing is ever literally stored as the word "อื่นๆ".
const REASONS: Record<AdjType, string[]> = {
  adjust: ['นับได้ต่างจากระบบ', 'บันทึกจ่ายผิดรายการ', 'เบิกใช้ในหน่วยงาน'],
  return: RETURN_REASONS, // grouped for display — see RETURN_REASON_GROUPS (utils/returnReasons.ts)
  damaged: ['ภาชนะแตก/หก', 'ฉลากหลุด ระบุไม่ได้', 'เก็บผิดอุณหภูมิ', ...ADJUST_STYLE_REASONS],
  expired: [],
};

// commitAdjust (AppContext.tsx) always treats this field as a DELTA to apply on top of the
// current floor — never the new total. That's unambiguous for "คืนยา"/"ยาเสีย" (you naturally
// think "how many came back / broke"), but "ปรับยอด" is genuinely risky: its own reason chip
// says "นับได้ต่างจากระบบ", which invites typing the number you just counted — an ABSOLUTE
// value — into a field that actually subtracts whatever you type. Real failure mode: system
// says 8, you count 5, you type "5" expecting the result to become 5; the field instead
// computes 8-5=3, a silent 2-unit stock error nobody would notice at the time. Label + a
// visible warning (adjust only, since that's the only type this specific mix-up applies to)
// close that gap without touching commitAdjust's actual math.
// Bug fix (audit finding): 'expired' left out — the whole card that reads QTY_LABEL[state.adjType]
// (below) is only ever rendered when state.adjType !== 'expired' (see the guard further down),
// so this entry was dead and risked masking a real future typo the same way an unused import would.
const QTY_LABEL: Record<Exclude<AdjType, 'expired'>, string> = {
  adjust: 'ส่วนต่างที่จะลบออกจากยอดระบบ',
  return: 'จำนวนที่คืน (เพิ่มเข้ายอดหน้างาน)',
  damaged: 'จำนวนที่ตัดออก (จะลบออกจากยอด)',
};

/** `only`: "return" = the dedicated คืนยา screen (daily work, its own menu entry); "loss" = ยาเสีย / ยาหมดอายุ. Omitted = all three (tests). */
export default function AdjustScreen({ only }: { only?: 'return' | 'loss' } = {}) {
  const {
    state, pickAdjType, setAdjSearch, pickAdjMed, setAdjQty, setAdjReason, setAdjNote, setAdjHn, commitAdjust, commitSingleReturn, addToReturnCart, removeReturnCartItem, editReturnCartItem, cancelReturnCartEdit, commitReturnCart, scrapLot, scrapFloorLot, go,
    goSubstockCardFor,
  } = useApp();
  // After a drug is added to the return list / committed, the cursor returns to this search box for the next drug (see useRefocusSearch).
  const adjSearchRef = useRef<HTMLDivElement>(null);
  useRefocusSearch(adjSearchRef, !!state.adjMed);
  // The cursor walks through the form by itself: HN → drug → number → reasons. `pickedNow`: the drug was picked here and now, not brought back by a reload,
  // which must not open the keypad of a phone.
  const pickedNow = useRef(false), hnRef = useRef<HTMLInputElement>(null), reasonsRef = useRef<HTMLDivElement>(null);
  const pick = (id: MedId) => { pickedNow.current = true; pickAdjMed(id); };
  const toReasons = () => { (document.activeElement as HTMLElement | null)?.blur(); reasonsRef.current?.focus({ preventScroll: true }); reasonsRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); };
  const saved = state.lastReturnSaved?.ts;
  // At a desk the next patient's HN can be typed at once. Not on a phone: there it would open the keypad over what was just saved.
  useEffect(() => { if (only === 'return' && window.matchMedia?.('(pointer: fine)').matches && (!document.activeElement || document.activeElement === document.body)) hnRef.current?.focus({ preventScroll: true }); }, [only, saved]);
  // each screen opens on its own kind of entry (the two used to share one screen and one type picker)
  useEffect(() => {
    if (only === 'return' && state.adjType !== 'return') pickAdjType('return');
    if (only === 'loss' && (state.adjType === 'return' || state.adjType == null)) pickAdjType('damaged');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only]);
  const types = only === 'return' ? [] : only === 'loss' ? TYPES.filter(([t]) => t !== 'return') : TYPES;
  const meds = state.meds.filter((m) => m.active);
  const adjMed = state.adjMed ? meds.find((m) => m.id === state.adjMed) : null;
  // OPD/IPD ward tabs removed — one combined picker across the whole formulary.
  const options = !state.adjMed && state.adjSearch.trim()
    ? findDrugs(meds, state.adjSearch, 10)
    : [];

  // "อื่นๆ" (คืนยา only) reveals a free-text reason input instead of picking a preset chip — the
  // typed text itself becomes state.adjReason (never the literal word "อื่นๆ"), so nothing
  // downstream (commitAdjust, DrugReturnRecord, reports) needs to know this mode exists at all.
  // Local, not global AppContext state: purely a "which input is showing" UI toggle — picking any
  // preset chip switches it back off, same as it switching on is a plain click handler.
  const [customReasonOpen, setCustomReasonOpen] = useState(false);
  // Loading a cart line into the form for editing: a reason typed by hand ("อื่นๆ") isn't one of the chips, so open the free-text box for it.
  useEffect(() => {
    if (state.returnCartEdit != null) setCustomReasonOpen(!RETURN_REASONS.includes(state.adjReason));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when an edit STARTS/changes line, not on every keystroke in the reason box
  }, [state.returnCartEdit]);

  // Real-world request: "อยากให้เลือกคืนยาได้ทั้งแบบทีละตัวยา หรือทีละหลายๆตัวยา" — which
  // submit flow (direct commitSingleReturn vs queue-then-batch addToReturnCart/commitReturnCart)
  // the per-drug section further down uses. Local, not global AppContext state: purely a "which
  // button/flow is showing" UI toggle, same shape as customReasonOpen above — no need to survive
  // a crash/reload the way the actual in-progress cart data (state.returnCart) does.
  const [returnMode, setReturnMode] = useState<'single' | 'batch'>('single');
  // คืนยา: re-open the HN field after it folded into the compact chip (see the HN block below).
  const [hnEditing, setHnEditing] = useState(false);

  // A lot received without an expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวัน
  // หมดอายุ...") can't be judged "near-expiry" at all — excluded here rather than guessed at,
  // same reasoning as categoryStats' own atRisk calc (selectors.ts).
  const scrapRows = state.lots
    .filter((l) => l.qty > 0 && l.exp != null && daysUntil(l.exp) <= 30)
    .sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity))
    .map((l) => ({ l, m: meds.find((x) => x.id === l.medId) }))
    .filter((x): x is { l: typeof x.l; m: NonNullable<typeof x.m> } => !!x.m);

  // Floor-lot tracking follow-up (see FloorLot in types.ts): same soonest-expiring-first scrap
  // list as substock's scrapRows above, but for floorLots — best-effort by nature (see that
  // type's own doc comment), so this is a secondary bookkeeping cleanup list, not a claim that
  // real floor stock is being removed (that's still commitAdjust's "ยาเสีย/หมดอายุ" job, same as
  // always — scrapFloorLot only corrects the floor-lot BATCH record, never Med.floor itself).
  const floorScrapRows = state.floorLots
    .filter((l) => l.qty > 0 && l.exp != null && daysUntil(l.exp) <= 30)
    .sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity))
    .map((l) => ({ l, m: meds.find((x) => x.id === l.medId) }))
    .filter((x): x is { l: typeof x.l; m: NonNullable<typeof x.m> } => !!x.m);

  // UI polish (real-world request: "พัฒนาในเรื่องการบันทึกข้อมูล ให้ดูสวยงามน่าใช้งาน") — the
  // ตะกร้าคืนยา list showed each item's qty/reason but never the มูลค่า (value) they add up to,
  // even though every item already carries its own unitPrice (captured at add-time — see
  // ReturnCartItem's own doc comment, types.ts). Reinforces the "ประหยัดมูลค่า" framing this
  // whole feature exists for, right at the point of entry instead of only in a report tab.
  // The reasons this shift has actually used most (today's saved returns + what is in the cart now), at most 4: a pharmacist returning
  // many drugs gives the same few reasons again and again, so they get a one-tap row above the 15-chip list.
  const quickReasons = (() => {
    const count = new Map<string, number>();
    for (const r of [...state.todayReturns.map((x) => x.reason), ...state.returnCart.map((x) => x.reason)]) {
      if (RETURN_REASONS.includes(r)) count.set(r, (count.get(r) ?? 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r]) => r);
  })();
  const cartTotalValue = state.returnCart.reduce((s, it) => s + it.qty * it.unitPrice, 0);
  // UI polish ("animation css"): same scale-pop-on-real-change pattern Qty.tsx already uses for
  // a live stock figure — never on first mount, only on an actual value change — so adding/
  // removing a cart item reads as "that number just moved" instead of silently updating.
  const cartValuePrevRef = useRef(cartTotalValue);
  const [cartValuePulsing, setCartValuePulsing] = useState(false);
  useEffect(() => {
    if (cartValuePrevRef.current === cartTotalValue) return;
    cartValuePrevRef.current = cartTotalValue;
    setCartValuePulsing(true);
    const t = window.setTimeout(() => setCartValuePulsing(false), 550);
    return () => window.clearTimeout(t);
  }, [cartTotalValue]);

  // where the pharmacist is in a return: 1 HN → 2 drug → 3 qty + reason → 4 save (drives the hero's step guide)
  const rtStep: 1 | 2 | 3 | 4 = !state.adjHn.trim() ? 1 : !adjMed ? (state.returnCart.length > 0 ? 4 : 2) : (!state.adjQty || !state.adjReason) ? 3 : 4;
  // What this screen renders, decided by `only` on the very first paint: viewType is shared with the other screen and is
  // only corrected by the effect above AFTER the first render, which used to flash the other screen's form for a frame.
  const viewType: AdjType | null = only === 'return' ? 'return' : only === 'loss' && (state.adjType === 'return' || state.adjType == null) ? 'damaged' : state.adjType;
  const isReturnScreen = viewType === 'return';

  return (
    <div className={isReturnScreen ? 'rt-screen' : 'wo-screen'} style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      {isReturnScreen && <ReturnsHero step={rtStep} />}
      {isReturnScreen && <ReturnSavedCard />}
      {types.length > 0 && <div className="grid-2" style={{ marginBottom: 13 }}>
        {types.map(([t, label, sub], idx) => {
          const active = viewType === t;
          // lots already expired or within 30 days (substock + shelf) — the reason to open ยาหมดอายุ at all
          const near = t === 'expired' ? scrapRows.length + floorScrapRows.length : 0;
          return (
            <button
              key={t}
              type="button"
              className="adj-type"
              data-type={t}
              aria-pressed={active}
              onClick={() => { setCustomReasonOpen(false); pickAdjType(t); }}
              style={idx === types.length - 1 && types.length % 2 === 1 ? { gridColumn: '1 / -1' } : undefined}
            >
              <span className="adj-type-ico" aria-hidden="true"><Glyph e={TYPE_ICON[t]} size={22} /></span>
              <span className="adj-type-txt">
                <b>{label}</b>
                <small>{sub}</small>
              </span>
              {near > 0 && <span className="adj-type-badge" data-testid="expiring-badge">{nf(near)} lot ใกล้/หมดอายุ</span>}
            </button>
          );
        })}
      </div>}

      {viewType === 'expired' && (
        <div className="card stagger" style={{ overflow: 'hidden', marginBottom: 13 }}>
          <div style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', fontSize: 13, color: 'var(--muted)' }}>lot ที่หมดอายุแล้วหรือเหลือไม่เกิน 30 วัน — ตัดออกจาก substock พร้อมบันทึกเหตุผล</div>
          {scrapRows.map(({ l, m }) => {
            const d = daysUntil(l.exp ?? Infinity);
            return (
              <div key={l.id} style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', display: 'flex', gap: 10, alignItems: 'center' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 'var(--fs-med-name)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}><span className="exp-pill" data-past={d < 0 ? '1' : '0'}>{d < 0 ? 'หมดอายุแล้ว' : d === 0 ? 'หมดวันนี้' : 'อีก ' + d + ' วัน'}</span><MedText m={m} /> <WardBadge med={m} /></div>
                  <div style={{ fontSize: 11.5, marginTop: 2, color: d < 0 ? 'var(--red)' : 'var(--amber)' }}>lot {lotLabel(l.lotNo)} · exp {expLabel(l.exp)} · {nf(l.qty)} {m.unit} · มูลค่า {nf(l.qty * m.price)} บาท</div>
                </div>
                <button onClick={() => scrapLot(l.id)} disabled={!!state.busy[`scrapLot:${l.id}`]} className="btn-danger" style={{ padding: '9px 12px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, flex: 'none', minHeight: 44, opacity: state.busy[`scrapLot:${l.id}`] ? 0.7 : 1 }}>
                  {state.busy[`scrapLot:${l.id}`] ? 'กำลังตัด…' : 'ตัดออก'}
                </button>
              </div>
            );
          })}
          {scrapRows.length === 0 && <EmptyState icon="✅" title="ไม่มี lot ใกล้หมดอายุในกลุ่มที่รู้วัน" sub="lot ที่ใส่วันหมดอายุไว้ยังเหลืออายุมากกว่า 30 วัน — lot ที่ไม่รู้วันอยู่ในรายการด้านล่าง" />}
        </div>
      )}

      {viewType === 'expired' && <ExpiryFill />}

      {viewType === 'expired' && floorScrapRows.length > 0 && (
        <div className="card stagger" style={{ overflow: 'hidden', marginBottom: 13 }}>
          <div style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', fontSize: 13, color: 'var(--muted)' }}>
            lot บนชั้นยา (หน้างาน) ที่หมดอายุแล้วหรือเหลือไม่เกิน 30 วัน — ข้อมูล lot นี้เป็นค่าประมาณ (best-effort) ตัดออกเฉพาะข้อมูล lot เท่านั้น ถ้ายามีจริงบนชั้น ให้บันทึก "ยาเสีย/หมดอายุ" แยกอีกครั้ง
          </div>
          {floorScrapRows.map(({ l, m }) => {
            const d = daysUntil(l.exp ?? Infinity);
            return (
              <div key={l.id} style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', display: 'flex', gap: 10, alignItems: 'center' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 'var(--fs-med-name)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}><MedText m={m} /> <WardBadge med={m} /></div>
                  <div style={{ fontSize: 11.5, marginTop: 2, color: d < 0 ? 'var(--red)' : 'var(--amber)' }}>lot {lotLabel(l.lotNo)} · exp {expLabel(l.exp)} · {nf(l.qty)} {m.unit}</div>
                </div>
                <button onClick={() => scrapFloorLot(l.id)} disabled={!!state.busy[`scrapFloorLot:${l.id}`]} className="btn-danger" style={{ padding: '9px 12px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, flex: 'none', minHeight: 44, opacity: state.busy[`scrapFloorLot:${l.id}`] ? 0.7 : 1 }}>
                  {state.busy[`scrapFloorLot:${l.id}`] ? 'กำลังตัด…' : 'ตัดออก'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {viewType && viewType !== 'expired' && (
        <div className={isReturnScreen ? 'card rt-card' : 'card adj-card'} data-type={viewType} style={{ padding: 12, marginBottom: 13 }}>
          {!isReturnScreen && <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 9, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Glyph e={viewType === 'adjust' ? '🔢' : '🗑'} size={19} />
            {viewType === 'adjust' ? 'ปรับยอดตามที่นับได้' : 'ตัดยาเสีย / ตัดออก'}
          </div>}

          {viewType === 'return' && (
            // Real-world request: "อยากให้เลือกคืนยาได้ทั้งแบบทีละตัวยา หรือทีละหลายๆตัวยา" —
            // ทีละหลายตัว (batch) is genuinely better for one patient returning several drugs
            // (see ตะกร้าคืนยา's own comment further down), but it costs the common one-drug
            // case a second tap ("+ เพิ่มลงตะกร้า" then "บันทึกรับคืนทั้งหมด"). ทีละตัว (single)
            // trades that batching away for a single direct commit per drug — both share the
            // same HN/search/qty/reason/note fields below; only the final action button differs
            // (see commitSingleReturn vs addToReturnCart in AppContext.tsx).
            <div className="rt-mode" data-mode={returnMode} role="group" aria-label="รูปแบบการคืน">
              <span className="rt-mode-pill" aria-hidden="true" />
              {([['single', 'ทีละตัว', 'บันทึกทันที'], ['batch', 'ทีละหลายตัว', 'ใส่ตะกร้าแล้วบันทึกครั้งเดียว']] as const).map(([m, label, sub]) => (
                <button key={m} type="button" onClick={() => setReturnMode(m)} aria-pressed={returnMode === m} aria-label={label} className="rt-mode-btn">
                  <b>{label}</b><small>{sub}</small>
                </button>
              ))}
            </div>
          )}

          {viewType === 'return' && (() => {
            // HN is entered once per patient. As soon as a drug is being picked (or the cart has items) it folds into a compact
            // chip so the drug list, reasons and the save bar get the screen; "แก้ไข" re-opens the field.
            const folded = !!state.adjHn.trim() && (!!adjMed || state.returnCart.length > 0) && !hnEditing;
            return folded ? (
              <div className="rt-hnchip" data-testid="hn-chip">
                <span className="rt-hnchip-ico" aria-hidden="true"><Glyph e="👤" size={19} /></span>
                <span className="rt-hnchip-txt"><small>ผู้ป่วย</small><b>HN {state.adjHn.trim()}</b></span>
                <button type="button" className="rt-hnchip-edit" onClick={() => setHnEditing(true)}>แก้ไข</button>
              </div>
            ) : (
              <label className="rt-hn-field" style={{ display: 'block', marginBottom: 9 }}>
                <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, marginBottom: 4 }}>
                  <Glyph e="👤" size={16} /> HN ผู้ป่วย (บังคับ — กรอกครั้งเดียวต่อผู้ป่วย 1 คน)
                </span>
                <input
                  ref={hnRef}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); adjSearchRef.current?.querySelector('input')?.focus(); } }}
                  value={state.adjHn}
                  onChange={(e) => setAdjHn(e.target.value)}
                  onBlur={() => { if (state.adjHn.trim()) setHnEditing(false); }}
                  placeholder="เช่น 1234567"
                  inputMode="numeric"
                  autoComplete="off"
                  enterKeyHint="next"
                  className="rt-hn-input"
                  style={{ width: '100%' }}
                />
              </label>
            );
          })()}

          {/* UI polish: nothing used to render here at all until HN was typed — a blank gap
              that can read as "the screen isn't doing anything" rather than "type something to
              continue." Same EmptyState component this file already uses for the scrap-rows
              list (see its own import), so the guidance reads as a natural part of the app
              instead of a bolted-on tooltip. */}
          {viewType === 'return' && state.adjHn.trim() && <HnReturnHistory hn={state.adjHn} />}

          {viewType === 'return' && !state.adjHn.trim() && (
            <EmptyState icon="🧾" title="กรอก HN ผู้ป่วยก่อน" sub="กรอกครั้งเดียวต่อผู้ป่วย 1 คน แล้วค้นหา/เลือกยาที่จะคืนต่อได้เลย — คืนได้หลายตัวภายใต้ HN เดียวกัน" />
          )}

          {viewType === 'return' && state.returnCart.length > 0 && (
            <div style={{ border: '1px solid var(--border-soft)', borderRadius: 10, overflow: 'hidden', marginBottom: 9, animation: 'pop .24s var(--ease-spring) both' }}>
              {/* UI polish: a running count + มูลค่า total reinforces the "ประหยัดมูลค่า" framing
                  this feature exists for, visible right where the data is entered — same
                  header-bar convention ReturnsTab/ReplenishTab's own tables already use.
                  green-tint (not the neutral --bg-subtle every other list header uses) ties this
                  specifically to the "✓ สามารถใช้งานได้" green language the rest of คืนยา already
                  uses (the selected-med confirmation box, the active ทีละตัว/ทีละหลายตัว chip). */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', background: 'var(--green-tint)', borderBottom: '1px solid var(--border-soft)' }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>{iconText('🧺 ตะกร้าคืนยา')}</span>
                <span className="muted" style={{ fontSize: 11 }}>{state.returnCart.length} รายการ</span>
                <span
                  style={{
                    marginLeft: 'auto', fontSize: 12.5, fontWeight: 700, color: 'var(--green)',
                    display: 'inline-block', animation: cartValuePulsing ? 'qtyPulse .55s var(--ease-spring)' : undefined,
                  }}
                >
                  {nf(cartTotalValue)} บาท
                </span>
              </div>
              <div className="stagger">
                {state.returnCart.map((it, i) => (
                  <div key={i} data-editing={state.returnCartEdit === i ? '1' : undefined} style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-soft)', display: 'flex', gap: 9, alignItems: 'flex-start', ...(state.returnCartEdit === i ? { background: 'var(--amber-bg)', boxShadow: 'inset 3px 0 0 var(--amber)' } : {}) }}>
                    <span style={{ marginTop: 5 }}><MedDot code={it.medCode} /></span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600 }}><MedText m={{ id: it.medId, name: it.medName }} /></div>
                      <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>{nf(it.qty)} {it.unit} · {it.reason}</div>
                    </div>
                    {/* Same pill language DeficitBadge/UsageRateBadge (Qty.tsx) already use for a
                        small secondary figure next to a row's main content. */}
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--green)', background: 'var(--green-tint)', borderRadius: 20, padding: '2.5px 8px', flex: 'none', marginTop: 1, whiteSpace: 'nowrap' }}>
                      {nf(it.qty * it.unitPrice)} บาท
                    </span>
                    <button
                      type="button"
                      aria-label={'แก้ไข ' + it.medName}
                      aria-pressed={state.returnCartEdit === i}
                      onClick={() => void editReturnCartItem(i)}
                      style={{ border: 0, background: 'transparent', color: 'var(--green)', fontSize: 12.5, fontWeight: 600, flex: 'none', minHeight: 44, minWidth: 44 }}
                    >
                      แก้ไข
                    </button>
                    <button onClick={() => removeReturnCartItem(i)} style={{ border: 0, background: 'transparent', color: 'var(--red)', fontSize: 12.5, flex: 'none', minHeight: 44, minWidth: 44 }}>ลบ</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(viewType !== 'return' || !!state.adjHn.trim()) && (
          <>
          {viewType === 'return' && state.returnCartEdit != null && (
            <div role="status" data-testid="return-edit-banner" style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--amber-bg)', border: '1px solid var(--amber)', color: 'var(--amber-ink)', borderRadius: 10, padding: '8px 10px', fontSize: 12.5, fontWeight: 600, marginBottom: 9 }}>
              <span style={{ flex: 1 }}>{iconText('✏️ กำลังแก้ไขรายการที่ ')}{state.returnCartEdit + 1} ในตะกร้า — แก้แล้วกด “บันทึกการแก้ไข”</span>
              <button type="button" onClick={() => { setCustomReasonOpen(false); cancelReturnCartEdit(); }} style={{ border: '1px solid var(--amber)', background: 'transparent', color: 'inherit', borderRadius: 8, padding: '6px 10px', fontSize: 12, fontWeight: 700, minHeight: 36 }}>ยกเลิกแก้ไข</button>
            </div>
          )}
          {viewType === 'return' && !adjMed && (
            <div className="muted" style={{ fontSize: 12, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
              <span aria-hidden="true">{iconText('💊')}</span> เลือกยาที่จะคืน
            </div>
          )}
          <div ref={adjSearchRef}>
          <SearchInput
            value={state.adjSearch}
            onChange={setAdjSearch}
            placeholder="ค้นหาชื่อยา"
            style={{ marginBottom: 9 }}
            onEnter={options.length === 1 && !isNearOnly(state.meds, state.adjMed ? '' : state.adjSearch) ? () => pick(options[0].id) : undefined}
          />
          </div>
          {viewType === 'return' && !adjMed && !state.adjSearch.trim() && state.returnCartEdit == null && <FrequentReturnPicks onPick={pick} />}

          <PickerNotes meds={state.meds} q={state.adjMed ? '' : state.adjSearch} found={options.length} />
          {options.length > 0 && (
            <div style={{ border: '1px solid var(--border-soft)', borderRadius: 10, maxHeight: 'min(46vh, 340px)', overflowY: 'auto', marginBottom: 9 }}>
              {options.map((m) => (
                // Real-world request: same "ดูบัตรสต็อก" pattern ReceiveScreen's own search
                // results already have — a plain <div role="button"> (not a real <button>) since
                // picking this med to adjust is still this row's own primary action, and a real
                // <button> can't contain the nested CardPeekButton <button>.
                <div key={m.id} className="row-interactive" onClick={() => pick(m.id)} style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid var(--border-soft)', background: 'var(--bg-card)', padding: '10px 8px 10px 12px', minHeight: 44, cursor: 'pointer' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}><MedDot code={m.code} /> <RowName onOpen={() => pick(m.id)}><MedText m={m} /></RowName> <WardBadge med={m} /></span>
                    <span className="muted" style={{ display: 'block', fontSize: 11.5 }}>หน้างาน <Qty value={m.floor} tone={toneFor(m)} size={11.5} /> · substock <Qty value={subQty(state, m.id)} tone={subTone(subQty(state, m.id), m.parSub)} unit={m.unit} size={11.5} /></span>
                  </div>
                  <CardPeekButton medId={m.id} name={m.name} onOpen={goSubstockCardFor} />
                </div>
              ))}
            </div>
          )}

          {adjMed && (
            <>
              <div style={{ background: 'var(--green-tint)', borderRadius: 10, padding: '9px 11px', fontSize: 13.5, fontWeight: 600, marginBottom: 9 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}><MedDot code={adjMed.code} /> <MedText m={adjMed} /> <WardBadge med={adjMed} size="md" /></span>
                <span className="muted" style={{ display: 'block', fontSize: 11.5, fontWeight: 400 }}>หน้างาน <Qty value={adjMed.floor} tone={toneFor(adjMed)} size={11.5} /> · substock <Qty value={subQty(state, adjMed.id)} tone={subTone(subQty(state, adjMed.id), adjMed.parSub)} unit={adjMed.unit} size={11.5} /></span>
              </div>
              <SameNameStrip med={adjMed} onPick={pick} />
              {viewType === 'damaged' && (
                <div className="muted" data-testid="count-hint" style={{ fontSize: 12, lineHeight: 1.5, marginBottom: 9 }}>
                  นับของแล้วยอดไม่ตรงกับระบบ? ใช้{' '}
                  <button type="button" onClick={() => go('count')} style={{ border: 0, background: 'transparent', color: 'var(--green)', textDecoration: 'underline', fontWeight: 700, padding: 0, fontSize: 12, minHeight: 32 }}>
                    หน้า "นับสต็อก" →
                  </button>{' '}
                  (กรอกยอดที่นับได้จริง ระบบคำนวณส่วนต่างให้ ทั้งเพิ่มและลด)
                </div>
              )}
              {viewType === 'adjust' && (
                <div style={{ background: 'var(--amber-bg)', border: '1px solid var(--amber)', borderRadius: 10, padding: '10px 12px', fontSize: 12, lineHeight: 1.55, color: 'var(--amber-ink)', marginBottom: 9 }}>
                  ⚠️ ช่องนี้คือ<b>ส่วนต่าง</b>ที่จะถูกลบออก ไม่ใช่ยอดที่นับได้ทั้งหมด — เช่น ระบบบอก 8 นับได้จริง 5
                  ต้องกรอก <b>3</b> (ส่วนต่าง) ไม่ใช่ 5 — หน้านี้<b>ลดยอดได้อย่างเดียว</b> ถ้านับได้<b>มากกว่า</b>ระบบต้องใช้หน้านับสต็อก · ถ้าต้องการกรอก<b>ยอดที่นับได้จริง</b>โดยตรงและให้ระบบคำนวณส่วนต่างให้เอง
                  แนะนำใช้{' '}
                  <button type="button" onClick={() => go('count')} style={{ border: 0, background: 'transparent', color: 'var(--amber-ink)', textDecoration: 'underline', fontWeight: 700, padding: 0, fontSize: 12 }}>
                    {/* Bug fix (audit finding — spelling): "นับสต๊อก" (wrong tone mark) → "นับสต็อก",
                        matching the spelling every other screen in the app uses for this feature. */}
                    หน้า "นับสต็อก" แทน →
                  </button>
                </div>
              )}
              <label style={{ display: 'block', marginBottom: 9 }}>
                <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>{QTY_LABEL[viewType]} ({adjMed.unit})</span>
                {/* คืนยา/ปรับยอด deliberately keep plain tablet-count entry (no packSize prop) —
                    "ยาคืนส่วนใหญ่ไม่ได้คืนเป็นกล่อง" — unlike every other qty field in the app,
                    which now defaults to box-primary entry (see NumberStepper's packSize prop). */}
                <NumberStepper value={state.adjQty} onChange={setAdjQty} unit={adjMed.unit} autoFocus={pickedNow.current} onEnter={toReasons} />
              </label>
              {(() => {
                // Live result of what is typed: the quantity field is a DELTA, so show the shelf number before → after (ปรับยอด/ยาเสีย remove, คืนยา adds)
                // — a typo or the "typed the counted total" mix-up is visible BEFORE saving instead of being found later on the card.
                const q = parseInt(state.adjQty, 10) || 0;
                if (!q) return null;
                const adds = viewType === 'return';
                const after = adds ? adjMed.floor + q : Math.max(0, adjMed.floor - q);
                const over = !adds && q > adjMed.floor;
                return (
                  <div data-testid="adj-preview" role="status" style={{ marginTop: -3, marginBottom: 9, padding: '8px 11px', borderRadius: 10, fontSize: 13, background: over ? 'var(--red-bg)' : 'var(--bg-subtle)', color: over ? 'var(--red)' : 'var(--ink)', fontWeight: 600 }}>
                    ยอดหน้างานจะเป็น <b>{nf(adjMed.floor)} → {nf(after)}</b> {adjMed.unit}
                    {over && <span style={{ fontWeight: 500 }}> · เกินยอดในระบบ ({nf(adjMed.floor)}) — ตัดได้จริงแค่นั้น เหลือ 0</span>}
                  </div>
                );
              })()}
              <div ref={reasonsRef} tabIndex={-1} className="muted" style={{ fontSize: 12, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5, outline: 'none' }}>
                {viewType === 'return' && <Glyph e="📝" size={16} />} เหตุผล (บังคับ)
              </div>
              {viewType === 'return' && quickReasons.length > 0 && (
                <div data-testid="quick-reasons" role="group" aria-label="เหตุผลที่ใช้บ่อยวันนี้" style={{ marginBottom: 10 }}>
                  <div className="rt-rg-h"><Glyph e="⚡" size={15} /> ใช้บ่อยวันนี้ — แตะเลือกได้เลย</div>
                  <div className="rt-rg-chips">
                    {quickReasons.map((r) => {
                      const active = !customReasonOpen && state.adjReason === r;
                      return <button key={'q-' + r} type="button" onClick={() => { setCustomReasonOpen(false); setAdjReason(r); }} className="rt-chip" data-active={active ? '1' : '0'}>{r}</button>;
                    })}
                  </div>
                </div>
              )}
              {viewType === 'return' ? (
                // the quick row already offers today's common reasons — the full list below skips them (each reason used to show twice)
                <div className="rt-reasons" data-testid="all-reasons">
                  {quickReasons.length > 0 && <div className="rt-reasons-more">เหตุผลอื่น</div>}
                  <div role="group" aria-label="เหตุผลการคืนยา">
                  {RETURN_REASON_GROUPS.map((g) => ({ ...g, reasons: g.reasons.filter((r) => !quickReasons.includes(r)) })).filter((g) => g.reasons.length > 0).map((g) => (
                    <div key={g.key} className="rt-rg">
                      <div className="rt-rg-h"><Glyph e={g.icon} size={15} /> {g.label}</div>
                      <div className="rt-rg-chips">
                        {g.reasons.map((r) => {
                          const active = !customReasonOpen && state.adjReason === r;
                          return <button key={r} type="button" onClick={() => { setCustomReasonOpen(false); setAdjReason(r); }} className="rt-chip" data-active={active ? '1' : '0'}>{r}</button>;
                        })}
                      </div>
                    </div>
                  ))}
                  <div className="rt-rg">
                    <div className="rt-rg-h"><Glyph e="✍️" size={15} /> อื่นๆ</div>
                    <div className="rt-rg-chips">
                      <button type="button" onClick={() => { setCustomReasonOpen(true); setAdjReason(''); }} className="rt-chip" data-active={customReasonOpen ? '1' : '0'}>อื่นๆ</button>
                    </div>
                  </div>
                  </div>
                </div>
              ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 9 }}>
                {REASONS[viewType].map((r) => {
                  const active = !customReasonOpen && state.adjReason === r;
                  return (
                    // Bug fix (accessibility): 38px, under the 44px minimum touch target.
                    <button key={r} onClick={() => { setCustomReasonOpen(false); setAdjReason(r); }} className="chip" style={{ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--green-tint)' : 'var(--bg-card)', color: active ? 'var(--green)' : 'var(--ink)', minHeight: 44 }}>{r}</button>
                  );
                })}
              </div>
              )}
              {customReasonOpen && viewType === 'return' && (
                <input
                  value={state.adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="ระบุเหตุผลการคืนยา"
                  autoFocus
                  style={{ width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', borderRadius: 10, padding: '11px 12px', fontSize: 14, marginBottom: 9, minHeight: 44 }}
                />
              )}
              <textarea
                value={state.adjNote}
                onChange={(e) => setAdjNote(e.target.value)}
                placeholder="รายละเอียดเพิ่มเติม เช่น เลข lot ที่นับได้ต่าง ผู้ร่วมตรวจนับ"
                style={{ width: '100%', minHeight: 66, border: '1px solid var(--border)', borderRadius: 10, padding: '11px 12px', fontSize: 13.5, resize: 'vertical' }}
              />
              {(() => {
                const isReturn = viewType === 'return';
                if (isReturn) return null; // คืนยา's save buttons live in the sticky .rt-bar below
                const isSingleReturn = isReturn && returnMode === 'single';
                const canSubmit = !!state.adjReason && !!state.adjQty && (!isSingleReturn || !!state.adjHn.trim());
                const busyKey = isSingleReturn ? 'returnSingle' : 'adjust';
                const onClick = isSingleReturn ? () => commitSingleReturn(true) : isReturn ? addToReturnCart : () => commitAdjust(true);
                // ทีละหลายตัว's "+ เพิ่มลงตะกร้า" is local state only (addToReturnCart), never
                // busy-gated; ทีละตัว's "บันทึกรับคืน" and ปรับยอด/ยาเสีย's commit both hit
                // Firestore, so both need the busy guard.
                const isNetworked = !isReturn || isSingleReturn;
                return (
                  <button
                    onClick={onClick}
                    disabled={!canSubmit || (isNetworked && !!state.busy[busyKey])}
                    style={{ width: '100%', border: 0, background: canSubmit ? 'var(--green)' : 'var(--border-strong)', color: canSubmit ? 'var(--ink-soft)' : 'var(--ink)', padding: 15, borderRadius: 11, fontSize: 15.5, fontWeight: 600, minHeight: 52, marginTop: 10, opacity: isNetworked && state.busy[busyKey] ? 0.7 : 1 }}
                  >
                    {isReturn
                      ? (isSingleReturn ? (state.busy['returnSingle'] ? 'กำลังบันทึก…' : 'บันทึกรับคืน') : '+ เพิ่มลงตะกร้า')
                      : (state.busy['adjust'] ? 'กำลังบันทึก…' : 'บันทึกตัดออก')}
                  </button>
                );
              })()}
            </>
          )}
          </>
          )}

          {viewType === 'return' && !!state.adjHn.trim() && (!!adjMed || state.returnCart.length > 0) && (() => {
            // Sticky save bar: always visible while entering a return (count + มูลค่า + the buttons), so the phone keyboard /
            // long reason list never hides the one action that matters.
            const editing = state.returnCartEdit != null;
            const single = returnMode === 'single' && !editing;
            const canAdd = !!adjMed && !!state.adjReason && !!state.adjQty;
            const pendingValue = adjMed && state.adjQty ? (parseInt(state.adjQty, 10) || 0) * adjMed.price : 0;
            // What the words beside it say: the basket as it will be saved (the line being edited with its new number, not both), or this one return.
            const line = editing ? state.returnCart[state.returnCartEdit!] : undefined;
            const barValue = state.returnCart.length === 0 ? pendingValue : cartTotalValue + (line && pendingValue ? pendingValue - line.qty * line.unitPrice : 0);
            return (
              <div className="rt-bar" data-testid="return-bar">
                <div className="rt-bar-sum">
                  <span>{iconText(state.returnCart.length > 0 ? '🧺 ตะกร้า ' + state.returnCart.length + ' รายการ' : '↩️ รับคืนครั้งนี้', 15)}</span>
                  <b>{nf(barValue)} บาท</b>
                </div>
                <div className="rt-bar-btns">
                  {adjMed && (
                    <button
                      type="button"
                      onClick={single ? () => commitSingleReturn(true) : addToReturnCart}
                      disabled={!canAdd || (single && !!state.busy['returnSingle'])}
                      className={single ? 'btn-primary rt-bar-main' : 'rt-bar-main rt-bar-alt'}
                    >
                      {single ? (state.busy['returnSingle'] ? 'กำลังบันทึก…' : 'บันทึกรับคืน') : editing ? '✓ บันทึกการแก้ไข' : '+ เพิ่มลงตะกร้า'}
                    </button>
                  )}
                  {state.returnCart.length > 0 && (
                    <button type="button" onClick={() => commitReturnCart(true)} disabled={!state.adjHn.trim() || !!state.busy['returnCart'] || editing} className="btn-primary rt-bar-main">
                      {state.busy['returnCart'] ? 'กำลังบันทึก…' : 'บันทึกรับคืนทั้งหมด (' + state.returnCart.length + ' รายการ)'}
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}
      {viewType === 'return' && <TodayReturns />}
      {(viewType === 'damaged' || viewType === 'expired') && <RecentWriteoffs kind={viewType} />}
    </div>
  );
}

// Same shape as ReceiveScreen's own CardPeekButton — a small, separate, stopPropagation'd icon
// button for a row whose own tap already does something else (picking the drug for adjustment).
function CardPeekButton({ medId, name, onOpen }: { medId: MedId; name: string; onOpen: (medId: MedId) => void }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onOpen(medId); }}
      title={'ดูบัตรสต็อก ' + name}
      aria-label={'ดูบัตรสต็อก ' + name}
      style={{ flex: 'none', border: 0, background: 'transparent', color: 'var(--green)', fontSize: 18, padding: '4px 6px', minWidth: 44, minHeight: 44 }}
    >
      <Glyph e="card" size={20} />
    </button>
  );
}

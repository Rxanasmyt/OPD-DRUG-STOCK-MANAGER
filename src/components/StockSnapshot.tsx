import { SENT_UNKNOWN } from '../utils/requisitionRounds';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { binDisplayAll, floorMinOf, shelfParOf, smallShelfDays, subMinOf, usesSubstock, whOutstanding, isAwaitingRequest, isOnStockHold } from '../store/selectors';
import { nf } from '../utils/format';
import { loansOnly, unacceptedQty, waitingOnly } from '../utils/unaccepted';
import { boxBreakdown } from './Qty';
import type { Med } from '../types';

/** Counts a number up/down to `target` (ease-out, ~0.5 s). Restarts from whatever is on screen when the target moves again (press-and-hold on +),
 * jumps straight there under prefers-reduced-motion or when `instant` (the stock itself changed — data arriving / a commit — rather than the typed quantity), and never leaves a frame running after unmount. */
function useCountTo(target: number, instant: boolean, ms = 520): number {
  const [shown, setShown] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    if (cur.current === target) return;
    const reduce = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (instant || reduce || typeof requestAnimationFrame !== 'function') { cur.current = target; setShown(target); return; }
    const from = cur.current, t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - t0) / ms)); // a rAF timestamp can precede t0 by a frame
      const v = p >= 1 ? target : Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3)));
      cur.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]); // eslint-disable-line react-hooks/exhaustive-deps -- `instant` is read at the moment the target changes, never a reason to restart
  // a real stock change shows the new number in THIS render, not one state-update later
  return instant ? target : shown;
}

/** One side of the picture (หน้างาน or substock). `from` is what is on the shelf now, `to` what it becomes after the quantity being typed
 * (equal when nothing is typed). The big number counts to `to`, a +/− chip says how much moved, and the bar shows the move as a striped segment. */
function SnapTile({ testid, title, unit, from, to, tone, low, high, lines, verb, compact, highLabel = '', waiting = 0, lent = 0 }: {
  testid: string; title: string; unit: string; from: number; to: number; tone: string; low: number; high: number; lines: (string | null)[]; verb: string; compact: boolean; highLabel?: string;
  /** units among these that the warehouse has not accepted yet */ waiting?: number; /** and those lent by another hospital */ lent?: number;
}) {
  // Only a typed quantity animates; a change of the real stock (first load, another user's edit, a commit) just shows the new number
  const prevFrom = useRef(from);
  const instant = prevFrom.current !== from;
  useEffect(() => { prevFrom.current = from; }, [from]);
  const shown = useCountTo(to, instant);
  const delta = Number.isFinite(to - from) ? to - from : 0; // a corrupt (NaN) stock figure must never produce a "+NaN" chip
  // the bar fills from empty on first paint instead of appearing full-grown
  const [ready, setReady] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setReady(true), 30); return () => window.clearTimeout(id); }, []);
  const pct = (v: number) => (high > 0 ? Math.max(0, Math.min(100, (v / high) * 100)) : 0);
  const baseW = ready ? pct(Math.min(from, to)) : 0;
  const ghostW = ready ? Math.max(0, pct(Math.max(from, to)) - pct(Math.min(from, to))) : 0;
  return (
    <div data-testid={testid} data-value={to} data-moving={delta !== 0 ? '1' : '0'} className="snap-tile" style={{ flex: 1, minWidth: 0, border: '1px solid var(--border-soft)', borderLeft: '4px solid ' + tone, borderRadius: 10, padding: compact ? '6px 8px' : '9px 10px', background: 'var(--bg-card)' }}>
      <div className="muted" style={{ fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {title}
        {delta !== 0 && <span className="snap-after">หลัง{verb}</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, flexWrap: 'wrap', margin: '2px 0 3px' }}>
        <span className="snap-num" style={{ fontSize: compact ? 21 : 26, fontWeight: 800, lineHeight: 1.1, color: tone, fontVariantNumeric: 'tabular-nums' }}>{nf(shown)}</span>
        <span className="muted" style={{ fontSize: 12 }}>{unit}</span>
        {delta !== 0 && <span key={delta} className="snap-delta" data-dir={delta > 0 ? 'up' : 'down'}>{delta > 0 ? '+' : '−'}{nf(Math.abs(delta))}</span>}
      </div>
      {high > 0 && (
        <div aria-hidden="true" style={{ position: 'relative', height: 7, borderRadius: 4, background: 'var(--bg-subtle)', margin: '2px 0 5px', overflow: 'visible', display: 'flex' }}>
          <div className="snap-fill" style={{ width: baseW + '%', height: '100%', borderRadius: '4px 0 0 4px', background: tone }} />
          <div className="snap-ghost" data-on={ghostW > 0 ? '1' : undefined} data-dir={delta >= 0 ? 'up' : 'down'} style={{ width: ghostW + '%', height: '100%', color: delta >= 0 ? tone : 'var(--red)' }} />
          {low > 0 && low < high && <div style={{ position: 'absolute', left: (low / high) * 100 + '%', top: -2, width: 2, height: 11, background: 'var(--ink)', opacity: 0.55 }} />}
          {to > high && <div className="snap-bar-over" aria-hidden="true" />}
        </div>
      )}
      {high > 0 && to > high && <div className="snap-over" data-testid={testid + '-over'}>เกิน{highLabel} {nf(to - high)} {unit.replace(/\s*\(.*\)\s*$/, '')}</div>}
      {waiting > 0 && <div className="una-chip" data-testid={testid + '-waiting'}>รอตรวจรับ {nf(waiting)}</div>}
      {lent > 0 && <div className="una-chip" data-testid={testid + '-lent'}>ยืมมา {nf(lent)}</div>}
      {(compact ? lines.filter(Boolean).slice(0, 1) : lines.filter(Boolean)).map((l, i) => <div key={i} style={{ fontSize: 11.5, lineHeight: 1.45, color: i === 0 ? 'var(--ink)' : tone, fontWeight: i === 0 ? 500 : 700 }}>{l}</div>)}
      {delta !== 0 && !compact && <div style={{ fontSize: 11.5, marginTop: 3, fontWeight: 700 }}>หลัง{verb}: <span style={{ color: tone }}>{nf(from)} → {nf(to)}</span></div>}
    </div>
  );
}

/**
 * Real request: "สแกนบาร์โค้ดแล้วต้องเห็นรายละเอียดที่ชัดเจนว่าหน้างานมีเท่าไร substock มีเท่าไร เพื่อง่ายต่อการเบิก" — the scan sheets showed
 * only the substock count in a muted sentence (เติม) or just the movement history (รับเข้า). This is the at-a-glance picture shown at the top of both:
 * หน้างาน and substock side by side — how many on hand (big), against Min/Max or par on a bar, in boxes, what is missing and what would be left
 * after the quantity typed below. Read-only; every number is the live one from the same selectors the lists use.
 *   mode "transfer": the typed qty moves substock → shelf.   mode "receive": the typed qty arrives (substock, or the shelf for a med with no substock).
 *   mode "view": just the picture, no quantity (DrugLookupSheet).
 *   mode "count": `qty` is the number just counted at `countLoc` ('floor' | 'sub'); that side shows the counted value and the difference from the system's number.
 *   Whenever a quantity is typed the big number COUNTS to the result (shelf up / substock down), a +/− chip names the move, the bar stripes the moved part, and the colour
 *   follows the RESULT (so reaching Max turns it green) — labelled "หลังเติม/รับ/นับ" so a projected number is never mistaken for what is on the shelf now.
 *   `compact` is the in-list version (เติมหน้างาน rows): same two tiles, smaller number, only the Min/Max line (the row already carries its own "ต้องเติม N" chips) and a one-line "หลังเติม".
 */
export function StockSnapshot({ med, mode, qty, compact = false, countLoc = 'floor' }: {
  med: Med; mode: 'transfer' | 'receive' | 'view' | 'count'; qty: number | null; compact?: boolean; countLoc?: 'floor' | 'sub';
}) {
  const { state, sub } = useApp();
  // A med flagged "no substock" can still hold substock lots (live data: 9 such drugs, e.g. a lozenge with 500 on the substock shelf) — hiding that
  // stock made it look like it did not exist. Show it, flagged, so someone moves it up or switches substock back on.
  const stage = usesSubstock(med);
  const stranded = !stage ? sub(med.id) : 0;
  const hasSub = stage || stranded > 0;
  const floor = med.floor;
  const subNow = hasSub ? sub(med.id) : 0;
  const { max, min, byDay, capped } = shelfParOf(med), few = smallShelfDays(med);
  const par = med.parSub, subMin = subMinOf(med);
  const req = state.whRequested[med.id];
  const owed = whOutstanding(req);
  const awaiting = isAwaitingRequest(req, Date.now());
  const held = isOnStockHold(med);
  const waiting = unacceptedQty(waitingOnly(state.advances), med.id), lent = unacceptedQty(loansOnly(state.advances), med.id);

  const typed = typeof qty === 'number' && Number.isFinite(qty) ? Math.max(0, qty) : null;
  const q = typed ?? 0;
  const counting = mode === 'count' && typed !== null;
  const floorAfter = counting ? (countLoc === 'floor' ? typed! : floor)
    : mode === 'transfer' ? floor + q : mode === 'receive' && !stage ? floor + q : floor;
  const subAfter = counting ? (countLoc === 'sub' && hasSub ? typed! : subNow)
    : mode === 'transfer' ? Math.max(0, subNow - q) : mode === 'receive' && stage ? subNow + q : subNow;
  const verb = mode === 'transfer' ? 'เติม' : mode === 'receive' ? 'รับ' : 'นับ';
  const moving = floorAfter !== floor || subAfter !== subNow;

  // No Max / par set → never green (an unconfigured level is "needs a look", same rule as toneFor() in selectors). Colour and sentences follow the RESULT.
  const floorTone = max <= 0 ? 'var(--amber-ink)' : floorAfter < min ? 'var(--red)' : floorAfter < max ? 'var(--amber-ink)' : 'var(--green)';
  const subTone = !stage || par <= 0 ? 'var(--amber-ink)' : subAfter < subMin ? (awaiting ? 'var(--amber-ink)' : 'var(--red)') : subAfter < par ? 'var(--amber-ink)' : 'var(--green)';
  const floorNeed = Math.max(0, max - floorAfter);
  const subNeed = Math.max(0, par - subAfter - owed);

  const floorLines = [
    max > 0 ? 'Min ' + nf(min) + ' · Max ' + nf(max) : 'ยังไม่ได้ตั้ง Max',
    max > 0 && floorAfter < min ? '▼ ต่ำกว่า Min — ' + (moving ? 'ยังต้องเติมอีก ' : 'ต้องเติม ') + nf(floorNeed) + ' ' + med.unit + (boxBreakdown(floorNeed, med.packSize, med.unit) ? ' (' + boxBreakdown(floorNeed, med.packSize, med.unit) + ')' : '')
      : max > 0 && floorAfter < max ? 'เติมได้อีก ' + nf(floorNeed) + ' ' + med.unit + ' ถึง Max' + (boxBreakdown(floorNeed, med.packSize, med.unit) ? ' (' + boxBreakdown(floorNeed, med.packSize, med.unit) + ')' : '')
      : max > 0 ? '✓ ถึง Max แล้ว' : null,
    capped ? 'ชั้นจุได้ ' + nf(max) + ' ' + med.unit + (few !== null ? ' — ใช้ได้ราว ' + few + ' วัน ควรเพิ่มที่วางหรือเติมบ่อยขึ้น' : '') : null,
    byDay ? 'ค่าของวันนี้ (ค่ากลาง ' + nf(floorMinOf(med)) + ' / ' + nf(med.parFloor) + ')' : null,
  ];
  const subLines = !stage ? [
    '⚠ ตั้งเป็น “ไม่มี substock” แต่ยังมียอดค้างที่ substock',
    'ย้ายขึ้นชั้นด้วย เติมหน้างาน หรือเปิด substock ให้ยานี้ที่ จัดการรายการยา',
  ] : [
    par > 0 ? 'Min ' + nf(subMin) + ' · par ' + nf(par) : 'ยังไม่ได้ตั้ง par',
    owed > 0 && mode !== 'receive' ? '📋 ค้างส่งจากคลังใหญ่ ' + nf(owed) + ' ' + med.unit + (awaiting ? ' (รอของ)' : req?.sentOn === SENT_UNKNOWN ? ' (ไม่ทราบวันส่งใบ)' : ' — เกินกำหนด ควรตามคลัง') : null,
    held ? '⏸ ขาดชั่วคราว — คลังยังไม่มีของ'
      : par > 0 && subAfter < par && subNeed > 0 ? 'ควรเบิก' + (moving ? 'เพิ่มอีก ' : 'เพิ่ม ') + nf(subNeed) + ' ' + med.unit + (boxBreakdown(subNeed, med.packSize, med.unit) ? ' (' + boxBreakdown(subNeed, med.packSize, med.unit) + ')' : '') + ' ถึง par'
      : par > 0 && subAfter >= par ? '✓ ถึง par แล้ว' : null,
  ];

  return (
    <div data-testid="stock-snapshot" style={{ display: 'flex', gap: compact ? 6 : 8, marginBottom: compact ? 0 : 12 }}>
      <SnapTile testid="snap-floor" waiting={stage ? 0 : waiting} lent={stage ? 0 : lent} title={'หน้างาน' + (binDisplayAll(med) ? ' · ชั้น ' + binDisplayAll(med) : '')} unit={med.unit} from={floor} to={floorAfter} tone={floorTone} low={min} high={max} lines={floorLines} verb={verb} compact={compact} highLabel=" Max" />
      {hasSub
        ? <SnapTile testid="snap-sub" waiting={stage ? waiting : 0} lent={stage ? lent : 0} title={'substock' + (med.binSub ? ' · หยิบ ' + med.binSub : '')} unit={med.unit} from={subNow} to={subAfter} tone={subTone} low={stage ? subMin : 0} high={stage ? par : 0} lines={subLines} verb={verb} compact={compact} highLabel=" par" />
        : null}
    </div>
  );
}

import { useApp } from '../store/AppContext';
import { floorMinOf, subMinOf, usesSubstock, whOutstanding, isAwaitingRequest, isOnStockHold } from '../store/selectors';
import { nf } from '../utils/format';
import { boxBreakdown } from './Qty';
import type { Med } from '../types';

/**
 * Real request: "สแกนบาร์โค้ดแล้วต้องเห็นรายละเอียดที่ชัดเจนว่าหน้างานมีเท่าไร substock มีเท่าไร เพื่อง่ายต่อการเบิก" — the scan sheets showed
 * only the substock count in a muted sentence (เติม) or just the movement history (รับเข้า). This is the at-a-glance picture shown at the top of both:
 * หน้างาน and substock side by side — how many on hand (big), against Min/Max or par on a bar, in boxes, what is missing and what would be left
 * after the quantity typed below. Read-only; every number is the live one from the same selectors the lists use.
 *   mode "transfer": the typed qty moves substock → shelf.   mode "receive": the typed qty arrives (substock, or the shelf for a med with no substock).
 *   mode "view": just the picture, no quantity (DrugLookupSheet).
 *   `compact` is the in-list version (เติมหน้างาน rows): same two tiles, smaller number, only the Min/Max line (the row already carries its own "ต้องเติม N" chips) and a one-line "หลังเติม".
 */
export function StockSnapshot({ med, mode, qty, compact = false }: { med: Med; mode: 'transfer' | 'receive' | 'view'; qty: number; compact?: boolean }) {
  const { state, sub } = useApp();
  // A med flagged "no substock" can still hold substock lots (live data: 9 such drugs, e.g. a lozenge with 500 on the substock shelf) — hiding that
  // stock made it look like it did not exist. Show it, flagged, so someone moves it up or switches substock back on.
  const stage = usesSubstock(med);
  const stranded = !stage ? sub(med.id) : 0;
  const hasSub = stage || stranded > 0;
  const floor = med.floor;
  const subNow = hasSub ? sub(med.id) : 0;
  const max = med.parFloor, min = floorMinOf(med);
  const par = med.parSub, subMin = subMinOf(med);
  const req = state.whRequested[med.id];
  const owed = whOutstanding(req);
  const awaiting = isAwaitingRequest(req, Date.now());
  const held = isOnStockHold(med);

  const q = Math.max(0, qty || 0);
  const floorAfter = mode === 'transfer' ? floor + q : mode === 'receive' && !stage ? floor + q : floor;
  const subAfter = mode === 'transfer' ? Math.max(0, subNow - q) : mode === 'receive' && stage ? subNow + q : subNow;

  // No Max / par set → never green (an unconfigured level is "needs a look", same rule as toneFor() in selectors)
  const floorTone = max <= 0 ? 'var(--amber-ink)' : floor < min ? 'var(--red)' : floor < max ? 'var(--amber-ink)' : 'var(--green)';
  const subTone = !stage || par <= 0 ? 'var(--amber-ink)' : subNow < subMin ? (awaiting ? 'var(--amber-ink)' : 'var(--red)') : subNow < par ? 'var(--amber-ink)' : 'var(--green)';
  const floorNeed = Math.max(0, max - floor);
  const subNeed = Math.max(0, par - subNow - owed);

  const tile = (testid: string, title: string, value: number, tone: string, low: number, high: number, lines: (string | null)[], after: number | null) => (
    <div data-testid={testid} style={{ flex: 1, minWidth: 0, border: '1px solid var(--border-soft)', borderLeft: '4px solid ' + tone, borderRadius: 10, padding: compact ? '6px 8px' : '9px 10px', background: 'var(--bg-card)' }}>
      <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>{title}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, flexWrap: 'wrap', margin: '2px 0 3px' }}>
        <span style={{ fontSize: compact ? 21 : 26, fontWeight: 800, lineHeight: 1.1, color: tone }}>{nf(value)}</span>
        <span className="muted" style={{ fontSize: 12 }}>{med.unit}</span>
      </div>
      {high > 0 && (
        <div aria-hidden="true" style={{ position: 'relative', height: 7, borderRadius: 4, background: 'var(--bg-subtle)', margin: '2px 0 5px', overflow: 'visible' }}>
          <div style={{ width: Math.min(100, (value / high) * 100) + '%', height: '100%', borderRadius: 4, background: tone }} />
          {low > 0 && low < high && <div style={{ position: 'absolute', left: (low / high) * 100 + '%', top: -2, width: 2, height: 11, background: 'var(--ink)', opacity: 0.55 }} />}
        </div>
      )}
      {(compact ? lines.filter(Boolean).slice(0, 1) : lines.filter(Boolean)).map((l, i) => <div key={i} style={{ fontSize: 11.5, lineHeight: 1.45, color: i === 0 ? 'var(--ink)' : tone, fontWeight: i === 0 ? 500 : 700 }}>{l}</div>)}
      {after !== null && q > 0 && <div style={{ fontSize: 11.5, marginTop: 3, fontWeight: 700 }}>หลัง{mode === 'transfer' ? 'เติม' : 'รับ'}: <span style={{ color: tone }}>{nf(value)} → {nf(after)}</span></div>}
    </div>
  );

  const floorLines = [
    max > 0 ? 'Min ' + nf(min) + ' · Max ' + nf(max) : 'ยังไม่ได้ตั้ง Max',
    max > 0 && floor < min ? '▼ ต่ำกว่า Min — ต้องเติม ' + nf(floorNeed) + ' ' + med.unit + (boxBreakdown(floorNeed, med.packSize, med.unit) ? ' (' + boxBreakdown(floorNeed, med.packSize, med.unit) + ')' : '')
      : max > 0 && floor < max ? 'เติมได้อีก ' + nf(floorNeed) + ' ' + med.unit + ' ถึง Max' + (boxBreakdown(floorNeed, med.packSize, med.unit) ? ' (' + boxBreakdown(floorNeed, med.packSize, med.unit) + ')' : '')
      : max > 0 ? '✓ ถึง Max แล้ว' : null,
  ];
  const subLines = !stage ? [
    '⚠ ตั้งเป็น “ไม่มี substock” แต่ยังมียอดค้างที่ substock',
    'ย้ายขึ้นชั้นด้วย เติมหน้างาน หรือเปิด substock ให้ยานี้ที่ จัดการรายการยา',
  ] : [
    par > 0 ? 'Min ' + nf(subMin) + ' · par ' + nf(par) : 'ยังไม่ได้ตั้ง par',
    owed > 0 && mode !== 'receive' ? '📋 ค้างส่งจากคลังใหญ่ ' + nf(owed) + ' ' + med.unit + (awaiting ? ' (รอของ)' : ' — เกินกำหนด ควรตามคลัง') : null,
    held ? '⏸ ขาดชั่วคราว — คลังยังไม่มีของ'
      : par > 0 && subNow < par && subNeed > 0 ? 'ควรเบิกเพิ่ม ' + nf(subNeed) + ' ' + med.unit + (boxBreakdown(subNeed, med.packSize, med.unit) ? ' (' + boxBreakdown(subNeed, med.packSize, med.unit) + ')' : '') + ' ถึง par'
      : par > 0 && subNow >= par ? '✓ ถึง par แล้ว' : null,
  ];

  return (
    <div data-testid="stock-snapshot" style={{ display: 'flex', gap: compact ? 6 : 8, marginBottom: compact ? 0 : 12 }}>
      {tile('snap-floor', 'หน้างาน' + (med.bin ? ' · ชั้น ' + med.bin : ''), floor, floorTone, min, max, floorLines, floorAfter !== floor ? floorAfter : null)}
      {hasSub
        ? tile('snap-sub', 'substock' + (med.binSub ? ' · ' + med.binSub : ''), subNow, subTone, stage ? subMin : 0, stage ? par : 0, subLines, subAfter !== subNow ? subAfter : null)
        : null}
    </div>
  );
}

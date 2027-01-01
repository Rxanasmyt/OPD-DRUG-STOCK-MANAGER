import { MedText } from './SameName';
import { iconText } from './Glyph';
import { useState } from 'react';
import { useApp } from '../store/AppContext';
import { isOnStockHold } from '../store/selectors';
import { nf, stockHoldDetail } from '../utils/format';

/**
 * Real-world request: "บริษัทยาไม่มาส่งยา ล่าช้า หรือเลิกผลิต อยู่ระหว่างสั่งยาบริษัทอื่น คลังปิด
 * ช่วงปลาย/ต้นปีงบประมาณ...แจ้งเตือนด้วยว่ามียาตัวไหนที่ยังขาดชั่วคราวทุกๆการเบิก เพื่อแจ้งเตือน
 * หรือดำเนินการหายามาใช้" — a med flagged isOnStockHold() (see MedsScreen's "ยาขาดชั่วคราว"
 * action) is already excluded from "ควรเบิกจากคลังใหญ่" everywhere that's computed (nothing a
 * requisition does fixes a real supply problem), but that silence on its own reads as "nothing
 * to do" rather than "already known, still unresolved" — this banner is the explicit reminder,
 * shown on every screen where staff actually do a เบิก (TransferScreen's เติมหน้างาน,
 * ReceiveScreen's รับเข้า/เบิกจากคลังใหญ่) plus HomeScreen for general visibility.
 *
 * Deliberately NOT dismissible-for-the-day like TransferScreen's own clinic/Friday banners —
 * those are one-time FYIs; an open stock hold is an ongoing operational fact someone should see
 * every time they're about to act on stock, for as long as it stays unresolved.
 *
 * UX (real screen at 390 px): opened by default the full list took ~280 px — most of the first screen — on Home, เติมหน้างาน and รับเข้า,
 * pushing the actual task below the fold every single visit. It now starts collapsed to ONE line that still names the drugs
 * (as many as fit), so the reminder is never hidden, and expands with a short height animation (none under prefers-reduced-motion) for the details
 * and the admin's "ยกเลิกสถานะ" buttons. Local state: every visit starts collapsed again.
 */
/** "เหตุผล · ขาดตั้งแต่ … · คาดว่าจะมีของ … (เลยกำหนดแล้ว)" — parts that are blank are left out instead of printing a stray "-". */
export function holdLine(m: { outOfStockReason?: string; outOfStockSince?: number; outOfStockExpectedReturn?: number }): string {
  const d = stockHoldDetail(m);
  return [d.reason, d.since && 'ขาดตั้งแต่ ' + d.since, d.expected && 'คาดว่าจะมีของ ' + d.expected + (d.overdue ? ' (เลยกำหนดแล้ว)' : '')].filter(Boolean).join(' · ');
}

export default function StockHoldBanner({ margin = '10px 14px 0' }: {
  /** Override for callers whose own container already carries horizontal padding (e.g.
   * HomeScreen) — TransferScreen/ReceiveScreen mount this outside their padded content div
   * (same spot their own screen-local banners sit), where the default margin is correct as-is. */
  margin?: string;
}) {
  const { state, endStockHold, sub, confirmAsync } = useApp();
  const [collapsed, setCollapsed] = useState(true);
  const canResolve = state.role === 'admin';
  const held = state.meds.filter((m) => m.active && isOnStockHold(m));
  if (!held.length) return null;

  return (
    <div style={{ margin, border: '1px solid var(--red)', background: 'var(--red-bg)', borderRadius: 10, overflow: 'hidden' }}>
      <button
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        data-testid="stock-hold-toggle"
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', border: 0, background: 'transparent', color: 'var(--red)', fontSize: 12.5, fontWeight: 600, textAlign: 'left', minHeight: 44 }}
      >
        <span style={{ flex: 'none', fontSize: 14 }} aria-hidden="true">{iconText('⏸')}</span>
        <span className="hold-line">
          <b>ยาขาดชั่วคราว {held.length} ตัว</b>{collapsed && <small> · {held.map((m, i) => <span key={m.id}>{i > 0 && ', '}<span>{m.name}</span></span>)}</small>}
        </span>
        <span style={{ flex: 'none', fontSize: 11 }} className={'hold-caret' + (collapsed ? '' : ' hold-caret--open')} aria-hidden="true">▾</span>
        <span className="sr-only">{collapsed ? 'ดูรายการ' : 'ย่อ'}</span>
      </button>
      <div className={'collapse-body' + (collapsed ? '' : ' collapse-body--open')} aria-hidden={collapsed}>
      {!collapsed && (
        <div style={{ padding: '0 12px 10px', minHeight: 0 }}>
          {held.map((m) => (
            <div key={m.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '7px 0', borderTop: '1px solid rgba(163,43,34,.15)' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}><MedText m={m} /></div>
                <div style={{ fontSize: 11, color: 'var(--red)', lineHeight: 1.5 }}>
                  {holdLine(m)}
                </div>
                {/* a held drug is left out of the refill list on purpose, so what is still in the substock is said here */}
                {sub(m.id) > 0 && <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)', lineHeight: 1.5 }}>substock ยังมี {nf(sub(m.id))} {m.unit} — ยกเลิกสถานะก่อนจึงเติมขึ้นชั้นได้</div>}
              </div>
              {canResolve && (
                <button
                  onClick={async () => { if (await confirmAsync('ยกเลิกสถานะขาดชั่วคราวของ ' + m.name + '?\n' + holdLine(m) + '\nยานี้จะกลับมาอยู่ในรายการเติมหน้างานและขอเบิกตามปกติ')) void endStockHold(m.id); }}
                  style={{ flex: 'none', border: '1px solid var(--red)', background: 'var(--bg-card)', color: 'var(--red)', borderRadius: 8, padding: '5px 9px', fontSize: 11, fontWeight: 600, minHeight: 32 }}
                >
                  ยกเลิกสถานะ
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      </div>
    </div>
  );
}

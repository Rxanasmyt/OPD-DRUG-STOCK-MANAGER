import { iconText } from './Glyph';
import { useApp } from '../store/AppContext';
import { daysOfStockLeft, usesSubstock, isOnStockHold } from '../store/selectors';
import { nf, daysUntil, thDate, lotLabel, isPlaceholderExp } from '../utils/format';
import { BottomSheet } from './BottomSheet';
import { StockSnapshot } from './StockSnapshot';
import { MedMiniCard } from './MedMiniCard';
import { MedDot } from './MedDot';
import { WardBadge } from './WardBadge';
import { HadTag, Badge } from './Badge';
import { PackSizeBadge } from './Qty';

/**
 * "ดูข้อมูลยา" — one drug, the whole picture, in one place, for EVERYONE (technicians included). Real request: make the app usable on the ward by every
 * user, so seeing the data is enough to understand the drug across the system. Opened by scanning a drug/lot QR with the header ▣ (that scan used to jump
 * to จัดการรายการยา, a master-data screen that says nothing about stock) or by tapping a result of the Home search.
 * Top to bottom: what it is (flags, shelf codes) → how much is where, against Min/Max/par (StockSnapshot) → how long it lasts → every lot with its
 * expiry, soonest first → what moved recently → shortcuts to the screens that act on it. Read-only: nothing here changes stock.
 */
export default function DrugLookupSheet() {
  const { state, closeLookup, goSubstockCardFor, goReceiveFor, goCountFor, goMedsFor } = useApp();
  const med = state.lookupMedId ? state.meds.find((m) => m.id === state.lookupMedId) : null;

  const lots = med
    ? [
        ...state.floorLots.filter((l) => l.medId === med.id && l.qty > 0).map((l) => ({ where: 'ชั้นหน้างาน', lotNo: l.lotNo, exp: l.exp, qty: l.qty })),
        ...state.lots.filter((l) => l.medId === med.id && l.qty > 0).map((l) => ({ where: 'substock', lotNo: l.lotNo, exp: l.exp, qty: l.qty })),
      ].sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity))
    : [];
  const shown = lots.slice(0, 8);
  const days = med ? daysOfStockLeft(state, med) : null;
  const go = (fn: () => void) => () => { fn(); };

  return (
    <BottomSheet open={!!med} onClose={closeLookup} title={med ? med.name : undefined}>
      {med && (
        <div data-testid="drug-lookup" style={{ paddingBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            <MedDot code={med.code} /> <span className="muted" style={{ fontSize: 12 }}>{med.code}</span>
            <WardBadge med={med} size="md" />
            {med.had && <HadTag />}
            {med.fridge && <Badge color="var(--ipd)" bg="var(--ipd-bg)">{iconText('🧊 ตู้เย็น')}</Badge>}
            {!med.active && <Badge color="var(--muted)" bg="var(--bg-subtle)">ปิดใช้งาน</Badge>}
            {isOnStockHold(med) && <Badge color="var(--red)" bg="var(--red-bg)">{iconText('⏸ ขาดชั่วคราว')}</Badge>}
            <PackSizeBadge packSize={med.packSize} unit={med.unit} />
          </div>

          <StockSnapshot med={med} mode="view" qty={0} />

          <div style={{ fontSize: 12.5, marginBottom: 12, lineHeight: 1.6 }} data-testid="lookup-usage">
            {med.used30 > 0
              ? <>ใช้ 30 วันล่าสุด <b>{nf(med.used30)} {med.unit}</b> · รวมทั้งระบบ <b>{nf(med.floor + lots.filter((l) => l.where === 'substock').reduce((a, l) => a + l.qty, 0))} {med.unit}</b>{days !== null ? <> ≈ ใช้ได้อีก <b style={{ color: days <= 14 ? 'var(--red)' : days <= 30 ? 'var(--amber-ink)' : 'var(--green)' }}>{nf(days)} วัน</b></> : null}</>
              : <span className="muted">ยังไม่มีประวัติการใช้ใน 30 วัน — ประมาณวันที่ใช้ได้ไม่ได้</span>}
          </div>

          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>Lot และวันหมดอายุ (หมดก่อนอยู่บนสุด)</div>
          {shown.length === 0 ? (
            <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>ไม่มี lot ที่บันทึกไว้ — ยอดนี้ยังไม่ได้ระบุ lot / วันหมดอายุ</div>
          ) : (
            <div style={{ border: '1px solid var(--border-soft)', borderRadius: 10, overflow: 'hidden', marginBottom: 12 }}>
              {shown.map((l, i) => {
                const d = l.exp ? daysUntil(l.exp) : null;
                const tone = d === null ? 'var(--muted)' : d < 0 ? 'var(--red)' : d <= Math.min(state.expiryWarnDays, 30) ? 'var(--red)' : d <= state.expiryWarnDays ? 'var(--amber-ink)' : 'var(--ink)';
                return (
                  <div key={i} data-testid="lookup-lot" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderTop: i ? '1px solid var(--border-soft)' : 0, fontSize: 12.5 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{lotLabel(l.lotNo)}</div>
                      <div style={{ fontSize: 11.5, color: tone, fontWeight: d !== null && d <= state.expiryWarnDays ? 700 : 500 }}>
                        {l.exp && !isPlaceholderExp(l.exp) ? (d! < 0 ? 'หมดอายุแล้ว ' : '') + thDate(l.exp) + (d! >= 0 && d! <= state.expiryWarnDays ? ' · อีก ' + nf(d!) + ' วัน' : '') : 'ไม่ทราบวันหมดอายุ'}
                      </div>
                    </div>
                    <span className="muted" style={{ fontSize: 11.5, flex: 'none' }}>{l.where}</span>
                    <b style={{ flex: 'none', minWidth: 54, textAlign: 'right' }}>{nf(l.qty)}</b>
                  </div>
                );
              })}
              {lots.length > shown.length && <div className="muted" style={{ fontSize: 11.5, padding: '6px 10px', borderTop: '1px solid var(--border-soft)' }}>และอีก {lots.length - shown.length} lot — ดูครบที่บัตรคุมยา</div>}
            </div>
          )}

          <MedMiniCard medId={med.id} unit={med.unit} hasSub={usesSubstock(med)} />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
            <button className="btn-outline" onClick={go(() => { closeLookup(); goSubstockCardFor(med.id); })} style={actionStyle}>{iconText('📋 บัตรคุมยา')}</button>
            <button className="btn-outline" onClick={go(() => { closeLookup(); goCountFor(med.id, 'floor'); })} style={actionStyle}>{iconText('🔢 นับสต็อก')}</button>
            {med.active && <button className="btn-primary" onClick={go(() => { closeLookup(); goReceiveFor(med.id); })} style={{ ...actionStyle, gridColumn: state.role === 'admin' ? undefined : '1 / -1' }}>{iconText('📦 รับเข้า')}</button>}
            {state.role === 'admin' && <button className="btn-outline" onClick={go(() => goMedsFor(med.id))} style={actionStyle}>{iconText('✏️ แก้ไขข้อมูลยา')}</button>}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

const actionStyle = { padding: 12, borderRadius: 10, fontSize: 13, fontWeight: 700, minHeight: 46 } as const;

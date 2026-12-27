import { Glyph } from './Glyph';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { nf, thDate } from '../utils/format';
import { latestMoveTs, reanchor } from '../utils/ledger';
import { subQty } from '../store/selectors';
import type { MedId } from '../types';

function MiniCardSkeleton() {
  return (
    <div style={{ marginTop: 2 }}>
      <div className="skeleton" style={{ width: 90, height: 9, borderRadius: 5, margin: '2px 2px 5px' }} />
      <div style={{ border: '1px solid var(--border-soft)', borderRadius: 8, overflow: 'hidden' }}>
        {[0, 1].map((i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 9px', borderBottom: i === 0 ? '1px solid var(--border-soft)' : 0 }}>
            <div className="skeleton" style={{ width: 48, height: 10, borderRadius: 5 }} />
            <div className="skeleton" style={{ flex: 1, height: 10, borderRadius: 5 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

// Same type→icon/label map as SubstockCardScreen.tsx (kept in sync there) — รับจากคลังใหญ่ /
// เติมหน้างาน / ตัดหมดอายุ are the only three tx types that ever touch substock. A floor
// ledger (noSubstock med, hasSub=false below) can also carry the other types SubstockCardScreen
// maps (reconcile_hosxp/adjust/return/damaged/ward_move_*/count) — unmapped ones just fall back
// to the raw type string via the `meta ? ... : r.type` title/icon fallback already in place.
const TYPE_META: Record<string, { icon: string; label: string }> = {
  receive_from_central: { icon: '📥', label: 'รับจากคลังใหญ่' },
  transfer_to_floor: { icon: '🚚', label: 'เติมหน้างาน' },
  expired: { icon: '🗑️', label: 'ตัดหมดอายุ' },
  // floor-ledger types (บัตรหน้างาน / การใช้ยา)
  reconcile_hosxp: { icon: '💊', label: 'จ่ายตาม HOSxP' },
  adjust: { icon: '✏️', label: 'ปรับยอด' },
  return: { icon: '↩️', label: 'คืนยา' },
  damaged: { icon: '⚠️', label: 'ยาเสีย/ชำรุด' },
  count: { icon: '🔢', label: 'นับสต็อก' },
};

/**
 * Compact "เคลื่อนไหวล่าสุด" panel — the last few substock movements plus a link to the full
 * บัตรสต็อก, dropped straight into the รับเข้า/เติมหน้างาน workflow. The point: someone mid-task
 * (about to receive or transfer a drug) can see its real recent history — was it just topped
 * up? has it been sitting untouched? — without leaving the form they're filling in (which
 * would abandon whatever they'd already typed) or hunting the drug down separately in
 * บัตรสต็อก afterward.
 *
 * Fetches its own ledger tail lazily on mount and fails soft — a fetch error (offline, etc.)
 * here shows nothing rather than an error banner, and NEVER blocks or interferes with the
 * receive/transfer action it's sitting inside. This is read-only decoration, not a dependency
 * of the surrounding workflow.
 */
export function MedMiniCard({ medId, unit, tailCount = 4, hasSub = true, showLabels = false }: { medId: MedId; unit: string; tailCount?: number; hasSub?: boolean; /** print each movement's type in words (the confirm screen's stock-card peek) */ showLabels?: boolean }) {
  const { state, fetchSubstockLedger, fetchFloorLedger, goSubstockCardFor } = useApp();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [rows, setRows] = useState<{ ts: number; type: string; qty: number; balance: number }[]>([]); // oldest first

  // fetchSubstockLedger/fetchFloorLedger are recreated on every realtime meds snapshot (their
  // useCallback depends on state.meds, which gets a brand-new array identity on every sync
  // regardless of whether THIS drug changed — normal in a busy pharmacy with several terminals
  // active at once). A ref sidesteps that: the effect below only re-runs when the drug being
  // shown (or which ledger it reads) actually changes, not on every unrelated stock update
  // happening anywhere else in the building — otherwise this panel would flicker/reload
  // constantly while someone's mid-transaction.
  const fetch = hasSub ? fetchSubstockLedger : fetchFloorLedger;
  const fetchRef = useRef(fetch);
  fetchRef.current = fetch;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    setRows([]);
    fetchRef.current(medId)
      .then((all) => { if (alive) setRows(all.slice(-tailCount)); })
      .catch(() => { if (alive) setFailed(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [medId, tailCount, hasSub]);

  if (loading) {
    return <MiniCardSkeleton />;
  }
  // Fail soft — offline or a slow connection shouldn't block or clutter the receive/transfer
  // form with an error the person didn't ask about; the full บัตรสต็อก screen already surfaces
  // a proper retry-able error message for when someone actually goes looking for history.
  if (failed) return null;
  const live = hasSub ? subQty(state, medId) : state.meds.find((m) => m.id === medId)?.floor;
  const tail = (live === undefined ? rows : reanchor(rows, live, latestMoveTs(state.txs, medId, hasSub ? 'sub' : 'floor'))).slice().reverse();
  if (tail.length === 0) {
    return <div className="muted" style={{ fontSize: 11.5, padding: '7px 2px' }}>ยานี้ยังไม่มีประวัติ{hasSub ? ' substock' : 'หน้างาน'}</div>;
  }

  return (
    <div style={{ marginTop: 2 }}>
      <div className="muted" style={{ fontSize: 11, fontWeight: 700, margin: '2px 2px 5px' }}>เคลื่อนไหวล่าสุด</div>
      <div style={{ border: '1px solid var(--border-soft)', borderRadius: 8, overflow: 'hidden' }}>
        {tail.map((r, i) => {
          const meta = TYPE_META[r.type];
          return (
            <div
              key={i}
              title={meta ? meta.label : r.type}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 9px', borderBottom: i < tail.length - 1 ? '1px solid var(--border-soft)' : 0, fontSize: 11.5 }}
            >
              <span className="muted" style={{ flex: 'none', display: 'inline-flex' }}>{meta ? <Glyph e={meta.icon} size={15} /> : '•'}</span>
              <span className="muted" style={{ flex: 'none', minWidth: showLabels ? undefined : 58, whiteSpace: 'nowrap' }}>{thDate(r.ts)}</span>
              {showLabels && <span className="muted clip1" style={{ flex: 1, minWidth: 0 }}>{meta ? meta.label : r.type}</span>}
              <span style={{ flex: showLabels ? 'none' : 1, whiteSpace: showLabels ? 'nowrap' : undefined, fontWeight: 700, color: r.qty > 0 ? 'var(--green)' : 'var(--red)' }}>{r.qty > 0 ? '+' : ''}{nf(r.qty)} {unit}</span>
              <span className="muted" style={{ flex: 'none' }}>เหลือ {nf(r.balance)}</span>
            </div>
          );
        })}
      </div>
      <button
        onClick={() => goSubstockCardFor(medId)}
        style={{ border: 0, background: 'transparent', color: 'var(--green)', fontSize: 11, fontWeight: 700, padding: '7px 2px 0', minHeight: 30 }}
      >
        ดูบัตรสต็อกเต็ม →
      </button>
    </div>
  );
}

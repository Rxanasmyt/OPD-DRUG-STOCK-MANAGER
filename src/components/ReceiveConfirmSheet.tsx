import { ExpiryPicker } from './ExpiryPicker';
import { expiryMatters } from '../store/selectors';
import { MedNameBar } from './MedNameBar';
import type { CSSProperties } from 'react';
import { useApp } from '../store/AppContext';
import { bulkOf, usesSubstock, whOutstanding } from '../store/selectors';
import { nf } from '../utils/format';
import { WhRequestStatus } from './WhRequestStatus';
import { BottomSheet } from './BottomSheet';
import { NumberStepper } from './NumberStepper';
import { MedDot } from './MedDot';
import { WardBadge } from './WardBadge';
import { PackSizeBadge } from './Qty';
import { MedMiniCard } from './MedMiniCard';
import { StockSnapshot } from './StockSnapshot';
import { LabelPhotoScan } from './LabelPhotoScan';

/**
 * One med, one confirm — shown as soon as a รับเข้า (receive) scan (or search/quick-pick) picks
 * a med, same "one scan at a time, no ambiguity about what's happening" request that produced
 * ScanConfirmSheet for เติมหน้างาน. Receiving already forced typing lot/exp/qty per item (never
 * silently added anything), but that form used to render inline, further down a page that also
 * has a search box and two other pickable lists above it — easy to scan, not notice where the
 * page landed, and end up unsure whether the item was actually queued. Putting it in a sheet
 * gives it the same "impossible to miss, nothing else on screen" treatment.
 */
export default function ReceiveConfirmSheet() {
  const { state, sub, setRecvLot, setRecvExp, setRecvQty, addRecv, cancelReceivePick } = useApp();
  const recvMed = state.recvMed ? state.meds.find((m) => m.id === state.recvMed) : null;
  // The latest printed requisition for this drug vs what is typed now: catches a short or over delivery while entering it.
  const req = recvMed ? state.whRequested[recvMed.id] : undefined;
  const typed = parseInt(state.recvQty, 10) || 0;
  const slow = !!recvMed && expiryMatters(recvMed, recvMed.floor + sub(recvMed.id) + typed);
  const out = whOutstanding(req);
  const reqHint = !req || typed <= 0 ? null
    : out === 0 ? { tone: 'var(--amber-ink)', text: 'ใบขอเบิกล่าสุดรับครบแล้ว — ' + nf(typed) + ' นี้เป็นของเพิ่มนอกใบขอ' }
    : typed === out ? { tone: 'var(--green)', text: '✓ ตรงกับที่ค้างส่ง (' + nf(out) + ') — รับครบ' }
    : typed < out ? { tone: 'var(--amber-ink)', text: 'น้อยกว่าที่ค้างส่ง ' + nf(out - typed) + ' ' + recvMed!.unit + ' — จะยังค้างส่งอยู่ ' + nf(out - typed) }
    : { tone: 'var(--red)', text: 'มากกว่าที่ค้างส่ง ' + nf(typed - out) + ' ' + recvMed!.unit + ' — ตรวจจำนวนในใบส่งของอีกครั้ง' };

  return (
    <BottomSheet open={!!recvMed} onClose={cancelReceivePick} title={recvMed ? recvMed.name : undefined} header={recvMed ? <MedNameBar variant="sheet" name={recvMed.name} code={recvMed.code} /> : undefined}>
      {recvMed && (
        <div style={{ paddingBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 9 }}>
            <MedDot code={recvMed.code} /> <WardBadge med={recvMed} size="md" />
            {recvMed.whCode && <span className="muted" style={{ fontSize: 12 }}>รหัสคลัง <b>{recvMed.whCode}</b></span>}
          </div>
          <StockSnapshot med={recvMed} mode="receive" qty={typed} />
          {!usesSubstock(recvMed) && (
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--amber-ink)', marginBottom: 9 }}>
              ไม่มี substock — รับเข้าแล้วขึ้นหน้างานทันที ไม่ต้องเติมอีกขั้น
            </div>
          )}
          {usesSubstock(recvMed) && (
            <div style={{ marginBottom: 9 }}>
              <MedMiniCard medId={recvMed.id} unit={recvMed.unit} />
            </div>
          )}
          {/* Real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวันหมดอายุ...อาจจะใส่ในบางเคสที่
              เป็นยาใช้น้อย เนื่องจากตอนนี้ภาระหน้างานหนัก...หากในอนาคตคงที่แล้วค่อยใส่ lot และ exp
              แบบเต็มรูปแบบ" — both fields below are optional now (only "ถ้ามี" labels below
              changed; nothing here blocks "เพิ่มลงใบรับ" when they're left blank). */}
          {req && (
            <div data-testid="recv-request-hint" style={{ marginBottom: 9 }}>
              <WhRequestStatus req={req} unit={recvMed!.unit} />
              {reqHint && <div style={{ marginTop: 4, fontSize: 12, fontWeight: 700, color: reqHint.tone }}>{reqHint.text}</div>}
            </div>
          )}
          <LabelPhotoScan onLot={setRecvLot} onExp={setRecvExp} currentLot={state.recvLot} currentExp={state.recvExp} />
          <div style={{ marginBottom: 9 }}>
            <label style={{ display: 'block', marginBottom: 9 }}>
              <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>Lot no. (ถ้ามี)</span>
              <input value={state.recvLot} onChange={(e) => setRecvLot(e.target.value)} placeholder="เช่น A2609" style={inputStyle} />
            </label>
            <div role="group" aria-label="วันหมดอายุ">
              {/* Optional for every drug (owner's request above); for slow stock the screen only says it is worth the few taps. */}
              <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>วันหมดอายุ (ถ้ามี){slow && <b style={{ color: 'var(--amber-ink)' }}> — ยานี้ใช้ช้า แนะนำให้ใส่</b>}</span>
              <ExpiryPicker value={state.recvExp} onChange={setRecvExp} />
            </div>
          </div>
          <label style={{ display: 'block', marginBottom: 4 }}>
            <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginBottom: 4 }}>
              จำนวนที่รับ ({recvMed.unit})
              {/* Real-world request: "...อยากให้มีรายละเอียดว่า 1 กล่องมีจำนวนยาเท่าไร..." —
                  right where the real received qty actually gets typed in, not just somewhere
                  earlier on the page already scrolled past. */}
              <PackSizeBadge packSize={recvMed.packSize} unit={recvMed.unit} />
              {bulkOf(recvMed) && <span style={{ fontSize: 12, color: 'var(--amber-ink)' }}>คลังจ่ายเป็น{bulkOf(recvMed)!.unit} — ใส่จำนวนขวดที่แบ่งได้</span>}
            </span>
            <NumberStepper value={state.recvQty} onChange={setRecvQty} unit={recvMed.unit} packSize={recvMed.packSize} autoFocus onEnter={() => addRecv()} />
          </label>
          <button
            onClick={cancelReceivePick}
            style={{ display: 'block', width: '100%', textAlign: 'center', border: 0, background: 'transparent', color: 'var(--red)', fontSize: 12.5, fontWeight: 600, padding: '10px 0 4px' }}
          >
            ยกเลิกรายการนี้ — ไม่รับยาตัวนี้
          </button>
          <div style={{ marginTop: 10 }}>
            <button
              onClick={() => addRecv()}
              className="btn-primary"
              style={{ width: '100%', padding: 12, borderRadius: 10, fontSize: 13, fontWeight: 700, minHeight: 46 }}
            >
              เพิ่มลงใบรับ
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

const inputStyle: CSSProperties = { width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', borderRadius: 10, padding: '11px 12px', fontSize: 16, minHeight: 44 };

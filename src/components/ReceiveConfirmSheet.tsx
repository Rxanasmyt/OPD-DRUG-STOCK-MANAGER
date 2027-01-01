import { SameNameStrip } from './SameName';
import { ExpiryPicker } from './ExpiryPicker';
import { expiryMatters } from '../store/selectors';
import { MedNameBar } from './MedNameBar';
import { useEffect, useState } from 'react';
import { useApp } from '../store/AppContext';
import { bulkOf, usesSubstock, whOutstanding } from '../store/selectors';
import { nf } from '../utils/format';
import { WhRequestStatus } from './WhRequestStatus';
import { BottomSheet } from './BottomSheet';
import { BoxQty } from './BoxQty';
import { boxSum, isBoxed } from '../utils/boxQty';
import { MedDot } from './MedDot';
import { WardBadge } from './WardBadge';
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
  const { state, sub, setRecvLot, setRecvExp, setRecvQty, addRecv, cancelReceivePick, pickRecvMed } = useApp();
  const recvMed = state.recvMed ? state.meds.find((m) => m.id === state.recvMed) : null;
  // The latest printed requisition for this drug vs what is typed now: catches a short or over delivery while entering it.
  const req = recvMed ? state.whRequested[recvMed.id] : undefined;
  const typed = parseInt(state.recvQty, 10) || 0;
  const slow = !!recvMed && expiryMatters(recvMed, recvMed.floor + sub(recvMed.id) + typed);
  const out = whOutstanding(req), bulk = recvMed ? bulkOf(recvMed) : undefined, pack = bulk ? undefined : recvMed?.packSize;
  const [past, setPast] = useState(false); // the movement history is read only when somebody opens it
  useEffect(() => setPast(false), [state.recvMed]);
  const reqHint = !req || typed <= 0 ? null
    : out === 0 ? { tone: 'amber', text: 'ใบขอเบิกล่าสุดรับครบแล้ว — ' + nf(typed) + ' นี้เป็นของเพิ่มนอกใบขอ' }
    : typed === out ? { tone: 'ok', text: '✓ ตรงกับที่ค้างส่ง (' + nf(out) + ') — รับครบ' }
    : typed < out ? { tone: 'amber', text: 'น้อยกว่าที่ค้างส่ง ' + nf(out - typed) + ' ' + recvMed!.unit + ' — จะยังค้างส่งอยู่ ' + nf(out - typed) }
    : { tone: 'red', text: 'มากกว่าที่ค้างส่ง ' + nf(typed - out) + ' ' + recvMed!.unit + ' — ตรวจจำนวนในใบส่งของอีกครั้ง' };

  return (
    <BottomSheet open={!!recvMed} onClose={cancelReceivePick} title={recvMed ? recvMed.name : undefined} header={recvMed ? <MedNameBar variant="sheet" name={recvMed.name} code={recvMed.code} /> : undefined}>
      {recvMed && (
        <div className="rs" key={recvMed.id}>
          <div className="rs-meta">
            <MedDot code={recvMed.code} /> <WardBadge med={recvMed} size="md" />
            {recvMed.whCode && <span className="muted">รหัสคลัง <b>{recvMed.whCode}</b></span>}
          </div>
          <SameNameStrip med={recvMed} place="sub" onPick={pickRecvMed} />
          {/* The quantity comes first: it is the one thing that has to be typed, and it used to stand under everything else, off the screen of a phone. */}
          {req && (
            <div className="rs-req" data-testid="recv-request-hint">
              <WhRequestStatus req={req} unit={recvMed.unit} />
              {out > 0 && boxSum(out, pack) && <small>ค้างส่ง = {boxSum(out, pack)}</small>}
            </div>
          )}
          <div className="rs-qty">
            <span className="rs-h">{isBoxed(pack) ? 'ได้รับกี่กล่อง' : 'ได้รับกี่' + recvMed.unit}{!bulk && !recvMed.packSize && <small>ยานี้ยังไม่ได้ตั้งขนาดกล่อง จึงใส่เป็น{recvMed.unit}</small>}</span>
            {bulk && <p className="rs-note">คลังจ่ายเป็น{bulk.unit} — ใส่จำนวนขวดที่แบ่งได้</p>}
            <BoxQty value={state.recvQty} onChange={setRecvQty} unit={recvMed.unit} packSize={pack} usual={Math.max(usesSubstock(recvMed) ? recvMed.parSub : recvMed.parFloor, out)} autoFocus onEnter={() => addRecv()} />
            {reqHint && <p className="rs-hint" role="status" data-tone={reqHint.tone}>{reqHint.text}</p>}
          </div>
          {/* Real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวันหมดอายุ..." — optional for every drug; for slow stock the screen only says it is worth the few taps. */}
          <div className="rs-lot">
            <span className="rs-h">Lot และวันหมดอายุ <small>{slow ? <b>ยานี้ใช้ช้า แนะนำให้ใส่</b> : 'เว้นว่างได้'}</small></span>
            <LabelPhotoScan onLot={setRecvLot} onExp={setRecvExp} currentLot={state.recvLot} currentExp={state.recvExp} />
            <input value={state.recvLot} onChange={(e) => setRecvLot(e.target.value)} placeholder="เช่น A2609" aria-label="Lot no. (ถ้ามี)" autoComplete="off" />
            <div role="group" aria-label="วันหมดอายุ"><ExpiryPicker value={state.recvExp} onChange={setRecvExp} /></div>
          </div>
          <StockSnapshot med={recvMed} mode="receive" qty={typed} />
          {!usesSubstock(recvMed) && <p className="rs-note">ไม่มี substock — รับเข้าแล้วขึ้นหน้างานทันที ไม่ต้องเติมอีกขั้น</p>}
          {usesSubstock(recvMed) && (
            <details className="rs-past" onToggle={(e) => { if (e.currentTarget.open) setPast(true); }}>
              <summary>เคลื่อนไหวล่าสุดของยานี้</summary>
              {past && <MedMiniCard medId={recvMed.id} unit={recvMed.unit} />}
            </details>
          )}
          <div className="rs-foot">
            <button type="button" className="rs-cancel" onClick={cancelReceivePick}>ยกเลิก</button>
            <button type="button" className="btn-primary" onClick={() => addRecv()}>เพิ่มลงใบรับ</button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}


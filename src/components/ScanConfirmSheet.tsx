import { SameNameStrip } from './SameName';
import { MedNameBar } from './MedNameBar';
import { useApp } from '../store/AppContext';
import { BottomSheet } from './BottomSheet';
import { NumberStepper } from './NumberStepper';
import { boxBreakdown, PackSizeBadge, shortUnit } from './Qty';
import { StockSnapshot } from './StockSnapshot';
import { nf } from '../utils/format';
import { Glyph } from './Glyph';

/**
 * One med, one confirm — shown right after a เติมหน้างาน (transfer) scan closes the camera.
 * Real-world request: the previous flow kept the camera open and silently bumped the cart on
 * every scan with no per-item confirmation, which left genuine doubt about whether an item had
 * actually been added yet and what quantity landed on it (walking a whole shelf run, easy to
 * lose track). This shows exactly what's about to go in — editable — before either scanning the
 * next item or going back to review the list, so each scan is an explicit, visible step instead
 * of a silent one.
 *
 * It saves, too. The two buttons used to say "ยืนยัน" and only put the drug in the basket: whoever scanned a shelf run and left without the last page had
 * refilled drugs the app never heard of. The basket is still there for those who want to look everything over first, and says that it is not saved.
 */
export default function ScanConfirmSheet() {
  const { state, sub, setCartQty, refillOne, toast, confirmScanAndNext, confirmScanAndStop, cancelScanConfirm, startHadScan } = useApp();
  const medId = state.scanConfirmMedId;
  const med = medId ? state.meds.find((m) => m.id === medId) : null;

  // Closing via backdrop tap/✕ (BottomSheet's own onClose) keeps whatever quantity is already
  // showing in the basket — same as "ใส่ตะกร้าไว้ก่อน" below — just without forcing a choice
  // first. Never silently discards: only the explicit "ยกเลิกรายการนี้" button does that.
  const onClose = () => confirmScanAndStop();
  // Opened by the label of a shelf, which says where one stands and not which drug is in hand: a high-alert drug asks for its own label before it can be saved.
  const unproved = !!med && med.had && state.requireHadScan && !state.hadOk[med.id];
  const qty = med ? state.cart[med.id] || 0 : 0;
  const boxes = med ? boxBreakdown(qty, med.packSize, shortUnit(med.unit)) : null;
  const amount = med ? (boxes && !boxes.startsWith('ไม่ครบ') ? boxes : nf(qty) + ' ' + shortUnit(med.unit)) : '';
  // The camera is back as soon as the questions are answered; what became of the save is said over it. A refused one is still in the basket.
  const save = (then: () => void) => { if (med) void refillOne(med.id, then, true).then((ok) => { if (ok) toast('เติม ' + med.name + ' ' + amount + ' แล้ว'); }); };

  return (
    <BottomSheet open={!!med && !state.qrOpen} onClose={onClose} title={med ? med.name : undefined} header={med ? <MedNameBar variant="sheet" name={med.name} code={med.code} /> : undefined}>
      {med && (
        <div style={{ paddingBottom: 4 }}>
          <SameNameStrip med={med} />
          <StockSnapshot med={med} mode="transfer" qty={state.cart[med.id] || 0} />
          {/* Bug fix (reported live): when substock is genuinely 0, the NumberStepper's +
              button is disabled (max=0) — but that was only explained by this line reading as
              ordinary muted helper text above it, easy to miss, so pressing + and having
              nothing happen read as broken rather than "nothing to transfer". Flips to a red
              warning line in that case so the reason is impossible to miss. */}
          <div className={sub(med.id) <= 0 ? undefined : 'muted'} style={{ fontSize: 12, marginBottom: 14, color: sub(med.id) <= 0 ? 'var(--red)' : undefined, fontWeight: sub(med.id) <= 0 ? 700 : undefined }}>
            {sub(med.id) <= 0
              ? '⚠ substock ไม่มี ' + med.unit + 'เหลือให้เติม — ต้องรับเข้า substock ก่อนถึงจะเติมหน้างานได้'
              : 'เติมจาก substock (มี ' + nf(sub(med.id)) + ' ' + med.unit + ') เข้าชั้นจ่ายยา ' + (med.bin ? '· ชั้น ' + med.bin : '')}
          </div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
            จำนวนที่จะเติม ({med.unit})
            {/* Real-world request: "...อยากให้มีรายละเอียดว่า 1 กล่องมีจำนวนยาเท่าไร..." — right
                where the actual transfer qty gets typed/stepped. */}
            <PackSizeBadge packSize={med.packSize} unit={med.unit} />
          </div>
          <NumberStepper
            value={String(state.cart[med.id] || 0)}
            onChange={(v) => setCartQty(med.id, v)}
            unit={med.unit}
            max={sub(med.id)}
            packSize={med.packSize}
          />
          <button
            onClick={() => cancelScanConfirm(med.id)}
            style={{ display: 'block', width: '100%', textAlign: 'center', border: 0, background: 'transparent', color: 'var(--red)', fontSize: 12.5, fontWeight: 600, padding: '8px 0', minHeight: 40 }}
          >
            ยกเลิกรายการนี้ — ไม่เติมยาตัวนี้
          </button>
          {unproved
            ? <button type="button" data-testid="scan-had-first" className="btn-primary sc-save" onClick={() => startHadScan(med.id)}><Glyph e="scan" size={20} /> ยา high alert — สแกนฉลากของยานี้ก่อน</button>
            : <button type="button" data-testid="scan-save-next" className="btn-primary sc-save" disabled={qty <= 0} onClick={() => save(confirmScanAndNext)}><Glyph e="ok" size={20} /> บันทึกเติม{qty > 0 ? ' ' + amount : ''} แล้วสแกนต่อ</button>}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="btn-outline sc-alt" disabled={qty <= 0 || unproved} onClick={() => save(confirmScanAndStop)}>บันทึกแล้วกลับ</button>
            <button type="button" className="btn-outline sc-alt" onClick={confirmScanAndStop}>ใส่ตะกร้าไว้ก่อน<small>ยังไม่บันทึก</small></button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

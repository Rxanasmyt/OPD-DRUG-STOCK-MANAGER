import { MedText } from '../components/SameName';
import { useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { countBatch, shelfShortages, stillBelowMin, usesSubstock } from '../store/selectors';
import { CountWalk } from '../components/CountWalk';
import { nf, fiscalYear } from '../utils/format';
import { StepIndicator, TRANSFER_STEPS, RECEIVE_STEPS } from '../components/StepIndicator';
import { StockSnapshot } from '../components/StockSnapshot';
import { MedMiniCard } from '../components/MedMiniCard';

export default function DoneScreen() {
  const { state, sub, go, doneAgain, goSubstockCardFor, goReceiveTracker } = useApp();
  const medById = (id?: string) => (id ? state.meds.find((m) => m.id === id) : undefined);
  const isTransferDone = state.doneKind === 'transfer';
  const still = state.doneKind === 'receive' && state.doneRows.length > 0 && state.doneRows.every((r) => r.still);
  const title = still ? 'ลงรับเรียบร้อย' : state.doneKind === 'receive' ? 'รับเข้า substock สำเร็จ' : state.doneKind === 'recvPending' ? 'ส่งให้เภสัชกรอนุมัติแล้ว' : 'เติมหน้างานสำเร็จ';
  // Bug fix (misleading copy): the offline branch this used to have implied an "saved locally,
  // will sync later" queued-write guarantee this screen's own commit path doesn't provide —
  // commitTransfer/commitReceive both `await` a real Firestore transaction/batch commit, which
  // only resolves once the server has ACKNOWLEDGED the write (backed by a hard ~15s timeout —
  // see withTimeout's own comment — specifically because that call hangs indefinitely while
  // genuinely offline, rather than resolving early off the local persistence cache). This
  // screen is only ever reached after that await already succeeded, so by the time anyone
  // reads this line the write is already confirmed synced — regardless of what state.online
  // happens to read at that exact instant (it could still flip in the split second after a
  // successful commit, before the browser's offline event re-renders).
  const subLine = state.doneKind === 'recvPending'
    ? 'ยอดจะเข้าสต็อกก็ต่อเมื่อเภสัชกร/แอดมินกดอนุมัติในหน้า "รับยาเข้า" — รายการอยู่ในสถานะรออนุมัติแล้ว'
    : still ? 'บันทึกเรียบร้อย ยอดคงเหลือไม่เพิ่ม เพราะยาชุดนี้อยู่ในยอดแล้ว' : 'บันทึกเรียบร้อย ยอดเปลี่ยนทันทีทุกเครื่อง';
  // Both "รับเข้า" (คลังใหญ่ → substock) and "เติมหน้างาน" (substock → ชั้นจ่ายยา) move the
  // substock number — this is exactly what the paper บัตรคุมสต็อกยา tracks, kept per
  // ปีงบประมาณ. Show it live right here instead of making someone go check a separate screen.
  const showSubstock = state.doneKind !== 'recvPending';
  // Real-world request: the real workflow scans/does ONE drug at a time (rather than batching
  // several into one cart), so for the common single-item case, show the full recent-activity
  // overview (same MedMiniCard panel TransferScreen already offers pre-transaction) right here
  // automatically instead of making someone tap "ดูบัตร →" for it every single time. Left as an
  // explicit tap-through for a genuinely multi-item transaction (below) — auto-expanding a full
  // mini card per row for, say, 10 items in one cart would bury the "ทำรายการต่อ" button under a
  // wall of ledger tails instead of helping.
  const isSingleItem = state.doneRows.length === 1;

  // Whoever has just filled these shelves still stands at them: the ones the app takes for nearly empty can be put right now.
  const [walk, setWalk] = useState<string[] | null>(null);
  const shortages = useMemo(() => shelfShortages(state.meds, state.txs), [state.meds, state.txs]);
  const below = isTransferDone ? state.doneRows.flatMap((d) => { const m = medById(d.medId); return m && stillBelowMin(m, sub(m.id), Date.now()) ? [m.id as string] : []; }) : [];

  const long = state.doneRows.length > 8;
  // A long receipt: the way on stands above the list, not under seventy lines of it.
  const buttons = (
    <div style={{ display: 'flex', gap: 9, margin: long ? '16px 0 0' : 0 }}>
      <button onClick={() => go('home')} style={{ flex: 1, border: '1px solid var(--border)', background: 'var(--bg-card)', padding: 14, borderRadius: 12, fontSize: 14.5, fontWeight: 600, minHeight: 50 }}>กลับหน้าหลัก</button>
      <button onClick={doneAgain} className="btn-primary" style={{ flex: 1, padding: 14, borderRadius: 12, fontSize: 14.5, minHeight: 50 }}>ทำรายการต่อ</button>
    </div>
  );
  const asked = state.doneKind === 'receive' && state.doneRows.some((d) => d.medId && state.whRequested[d.medId]);

  return (
    <div style={{ animation: 'fade .24s var(--ease-out)' }}>
      <StepIndicator steps={isTransferDone ? TRANSFER_STEPS : RECEIVE_STEPS} current={isTransferDone ? 2 : 1} />
      <div className="done-wrap" style={{ padding: '24px 20px 34px', textAlign: 'center' }}>
      {/* success mark: ring fills, tick draws itself, a small burst around it (all CSS, reduced-motion aware) */}
      <div className="done-check" data-kind={state.doneKind === 'recvPending' ? 'pending' : 'ok'} aria-hidden="true">
        <span className="done-burst">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ ['--a' as string]: i * 36 + 'deg' }} />)}</span>
        <svg viewBox="0 0 52 52" width="76" height="76">
          <circle className="done-ring" cx="26" cy="26" r="24" />
          {state.doneKind === 'recvPending'
            ? <path className="done-tick" d="M26 14 v13 l8 5" />
            : <path className="done-tick" d="M15 27 l8 8 l15 -17" />}
        </svg>
      </div>
      <div className="done-title">{title}</div>
      {state.doneKind === 'receive' && state.doneNote && <div className="done-note" data-testid="done-note">{state.doneNote}</div>}
      <div className="muted" style={{ fontSize: 13.5, marginTop: 6, lineHeight: 1.6 }}>{subLine}{state.doneKind === 'receive' && state.recvItems.length > 0 ? ' · ในใบรับยังมีอีก ' + nf(state.recvItems.length) + ' รายการที่ยังไม่ได้บันทึก' : ''}</div>
      {below.length > 0 && (
        <div className="done-below" data-testid="done-below">
          <span>ยอดในแอปยังต่ำกว่า Min <b>{nf(below.length)} ตัว</b> ทั้งที่ substock ยังมีของ — ชั้นไหนเต็มแล้ว นับให้ตรงตอนนี้เลย จะได้ไม่ขาดตอนตัดยอด</span>
          <button type="button" className="btn-primary" onClick={() => setWalk(countBatch(state.meds, below, below.length))}>{below.length === 1 ? 'นับชั้นนี้' : 'นับ ' + nf(below.length) + ' ตัวนี้ ตามลำดับชั้น'}</button>
        </div>
      )}
      <CountWalk ids={walk} shortages={shortages} onClose={() => setWalk(null)} onMore={null} />
      {asked && <button type="button" className="btn-outline rq-more" data-testid="done-owed" onClick={() => goReceiveTracker('cat:all')}>ดูยาที่ขอไว้แล้วยังได้ไม่ครบ</button>}
      {long && buttons}

      {showSubstock && (
        <div style={{ fontSize: 11, color: 'var(--amber-ink)', background: 'var(--amber-bg)', border: '1px solid var(--amber-border)', borderRadius: 20, padding: '4px 11px', display: 'inline-block', margin: '10px 0 0', fontWeight: 700 }}>
          บัตรคุมยา · ปีงบประมาณ {fiscalYear()}
        </div>
      )}

      <div className="card done-card" style={{ textAlign: 'left', margin: '14px 0 18px', overflow: 'hidden' }}>
        <div className="done-card-h"><span>สรุปรายการ</span><b>{nf(state.doneRows.length)} รายการ</b></div>
        {state.doneRows.map((d, i) => {
          const m = medById(d.medId);
          // A noSubstock med (liquids/sprays/injectables — see usesSubstock) never has a
          // substock balance, but it DOES have a floor-based card now (floor plays substock's
          // role for it — see fetchFloorLedger in AppContext.tsx), so still show the row, just
          // reading from floor instead of substock.
          const showRow = showSubstock && !!m;
          const hasSub = m ? usesSubstock(m) : false;
          // A long list (more than four drugs): one tidy line per drug, the whole line opens its card.
          if (showRow && state.doneRows.length > 4) {
            return (
              <button key={i} type="button" className="done-row press-spring" data-testid="done-row" onClick={() => goSubstockCardFor(d.medId!)} aria-label={`ดูบัตรคุมยา ${d.name}`}>
                <span className="dr-n"><b><MedText m={{ id: d.medId, name: d.name }} /></b><small>{hasSub ? 'substock' : 'หน้างาน'} เหลือ <em>{nf(hasSub ? sub(d.medId!) : m!.floor)}</em></small></span>
                <span className="dr-q">{d.qty}</span>
                <i aria-hidden="true">›</i>
              </button>
            );
          }
          return (
            <div key={i} style={{ padding: '10px 13px', borderBottom: '1px solid var(--border-soft)', animation: `fade .3s var(--ease-out) both`, animationDelay: `${Math.min(i, 6) * 40}ms` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 13, minWidth: 0 }}>{d.name}<span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{d.sub}</span></span>
                <span style={{ fontSize: 13.5, fontWeight: 700, flex: 'none' }}>{d.qty}</span>
              </div>
              {showRow && (
                <div style={{ marginTop: 7, paddingTop: 7, borderTop: '1px dashed var(--border-soft)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="muted" style={{ fontSize: 11.5 }}>ยอดตอนนี้</span>
                    {!isSingleItem && (
                      // Bug fix (audit finding — tap-target sweep): padding: 0 with no minHeight
                      // left this link well under the ≥44px convention used elsewhere in the app.
                      <button
                        onClick={() => goSubstockCardFor(d.medId!)}
                        className="press-spring"
                        style={{ flex: 'none', border: 0, background: 'transparent', color: 'var(--green)', fontSize: 12, fontWeight: 700, padding: 0, minHeight: 44, minWidth: 44 }}
                      >
                        ดูบัตร →
                      </button>
                    )}
                  </div>
                  <div style={{ margin: '4px 0 6px' }}><StockSnapshot compact med={m!} mode="view" qty={0} /></div>
                  {isSingleItem && <MedMiniCard medId={d.medId!} unit={m!.unit} hasSub={hasSub} />}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!long && buttons}
      </div>
    </div>
  );
}

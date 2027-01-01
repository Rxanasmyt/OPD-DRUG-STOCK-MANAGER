import { MedText } from '../components/SameName';
import { Glyph, iconText } from '../components/Glyph';
import { useGrowing } from '../utils/useGrowing';
import { StockSnapshot } from '../components/StockSnapshot';
import { useApp } from '../store/AppContext';
import { nf, thTime, lotLabel, expLabel, hasRealExp, fiscalYear } from '../utils/format';
import { binDisplayAll, effectiveRouteOf, wardOf, isSharedMed, usesSubstock } from '../store/selectors';
import { ROUTES } from '../data/routes';
import { binCompare } from '../utils/binRange';
import { useEffect, useRef, useState } from 'react';
import { PaperLedger, type LedgerRow } from '../components/PaperLedger';
import { MedDot } from '../components/MedDot';
import { HadTag } from '../components/Badge';
import { medColor } from '../utils/color';
import { StepIndicator, TRANSFER_STEPS } from '../components/StepIndicator';
import { EmptyState } from '../components/EmptyState';
import type { Med, MedId } from '../types';

/** The drug's own stock card drawn as the real paper บัตรคุมยา (components/PaperLedger) — the last few entries, shelf or substock side. */
function PaperPeek({ med, hasSub }: { med: Med; hasSub: boolean }) {
  const { fetchSubstockLedger, fetchFloorLedger, goSubstockCardFor } = useApp();
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  // the fetch functions change identity on every meds snapshot — a ref keeps this from reloading on unrelated stock updates (same as MedMiniCard)
  const fetchRef = useRef(hasSub ? fetchSubstockLedger : fetchFloorLedger);
  fetchRef.current = hasSub ? fetchSubstockLedger : fetchFloorLedger;
  useEffect(() => {
    let alive = true;
    setRows(null); setFailed(false);
    fetchRef.current(med.id).then((r) => { if (alive) setRows(r.slice(-PEEK_ROWS)); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [med.id, hasSub]);
  if (failed) return <div className="muted" style={{ fontSize: 11.5, padding: '6px 2px' }}>เปิดบัตรคุมยาไม่ได้ตอนนี้ (ออฟไลน์?) — ไม่กระทบการเติมหน้างาน</div>;
  if (!rows) return <div className="skeleton" style={{ height: 180, borderRadius: 4 }} />;
  if (!rows.length) return <div className="muted" style={{ fontSize: 11.5, padding: '6px 2px' }}>ยานี้ยังไม่มีประวัติ{hasSub ? ' substock' : 'หน้างาน'}</div>;
  return (
    <div>
      <PaperLedger rows={rows} med={med} hasSub={hasSub} yearLabel={String(fiscalYear() % 100).padStart(2, '0')} minLines={PEEK_ROWS + 2} />
      <button type="button" onClick={() => goSubstockCardFor(med.id)} style={{ border: 0, background: 'transparent', color: 'var(--green)', fontSize: 11.5, fontWeight: 700, padding: '8px 2px 0', minHeight: 32 }}>ดูบัตรคุมยาเต็ม →</button>
    </div>
  );
}
const PEEK_ROWS = 6;

function StockCardPeek({ med, hasSub, defaultOpen, onRemove }: { med: Med; hasSub: boolean; defaultOpen: boolean; onRemove: () => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const [side, setSide] = useState<'floor' | 'sub'>('floor');
  return (
    <div data-testid="stock-card-peek" style={{ marginTop: 2 }}>
      <div className="tc-foot">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="stock-card-toggle"
        style={{ border: 0, background: 'transparent', color: 'var(--green)', fontSize: 12, fontWeight: 700, padding: '6px 0', minHeight: 36, display: 'flex', alignItems: 'center', gap: 6 }}>
        <Glyph e="card" size={16} /> บัตรคุมยา <span className={'hold-caret' + (open ? ' hold-caret--open' : '')} aria-hidden="true">▾</span>
      </button>
      {/* the one destructive control on this screen: ≥ 40px tall, at the far end of the row's own foot line, away from the numbers */}
      <button type="button" onClick={onRemove} className="tc-del" aria-label={`ลบ ${med.name}`}><Glyph e="bin" size={16} /> ลบ</button>
      </div>
      <div className={'collapse-body' + (open ? ' collapse-body--open' : '')}>
        {open && (
          <div style={{ minHeight: 0 }}>
            {hasSub && (
              <div className="pcard-toggle" role="group" aria-label="ด้านของบัตร" style={{ marginBottom: 8 }}>
                <button type="button" aria-pressed={side === 'floor'} onClick={() => setSide('floor')}>หน้างาน (การใช้ยา)</button>
                <button type="button" aria-pressed={side === 'sub'} onClick={() => setSide('sub')}>substock</button>
              </div>
            )}
            <PaperPeek key={side} med={med} hasSub={hasSub && side === 'sub'} />
          </div>
        )}
      </div>
    </div>
  );
}

const routeRank = (m: Med) => ROUTES.findIndex((r) => r.id === effectiveRouteOf(m));
export default function TConfirmScreen() {
  const { state, removeFromCart, startHadScan, commitTransfer, userName, roleLabel, go } = useApp();
  const cartIds = Object.keys(state.cart) as MedId[];
  const meds = state.meds;
  // Real-world request: "ยา HAD ไม่ต้องยืนยันสแกนก่อนครับ ตอนนี้ป้ายชั้นวางยายังไม่ได้ทำ" — the
  // scan step needs a physical QR shelf label to scan; while a hospital's labels aren't printed
  // yet, this must stay empty so the gate below never blocks a transfer. See
  // state.requireHadScan's own doc comment (AppContext.tsx) for the admin-facing toggle.
  const hadPending = state.requireHadScan ? cartIds.filter((id) => meds.find((m) => m.id === id)?.had && !state.hadOk[id]) : [];

  // A med in the cart can, in principle, have been deleted from the formulary by someone else
  // (a different device/session) between adding it to the cart and reaching this confirm
  // screen — carts are purely local state, never reflected in Firestore until commit, so
  // there's nothing stopping that. `!` here used to crash the whole screen (caught by the
  // ErrorBoundary, but still a jarring "reload the app" for what should just be one stale
  // cart row) — skip rows whose med no longer resolves instead.
  const rows = cartIds
    .map((id) => {
      const m = meds.find((x) => x.id === id);
      if (!m) return null;
      let need = state.cart[id];
      let plain = 0; // from lots nobody has a number or a date for: one short line, not the same sentence for each
      const used = state.lots
        // Bug fix (audit finding): commitTransfer never draws from an already-expired lot
        // (`!(l.exp && l.exp <= now)`), but this "what will be drawn" preview used to list one
        // FIRST (soonest exp) — a pharmacist could physically pull the expired lot while the commit
        // logs/deducts the next one. Mirror the commit's own filter so the preview matches reality.
        .filter((l) => l.medId === id && l.qty > 0 && !(l.exp && l.exp <= Date.now()))
        // Bug fix (FEFO correctness): matches commitTransfer's own fallback — a lot missing
        // `exp` used to produce NaN here (Array.sort with a NaN comparator is unspecified), which
        // could make this "what will be drawn" preview silently disagree with what the commit
        // actually draws from.
        .sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity))
        .map((l) => {
          const take = Math.min(need, l.qty);
          need -= take;
          if (take > 0 && !hasRealExp(l.exp) && (!l.lotNo?.trim() || l.lotNo === 'ปรับยอด (นับสต็อก)')) { plain += take; return null; }
          return take > 0 ? `lot ${lotLabel(l.lotNo)} exp ${expLabel(l.exp)} × ${nf(take)}` : null;
        })
        .filter(Boolean);
      if (plain > 0) used.push(`ไม่ทราบ lot/วันหมดอายุ × ${nf(plain)}`);
      // Bug fix (data-integrity UX): carts are local-only, never reflected in Firestore until
      // commit — another device transferring out the same lots between adding this to the cart
      // and reaching this screen can leave less substock than the cart still asks for. commitTransfer
      // independently re-checks live and rejects the whole transfer if actually short (nothing
      // gets written), so this can never corrupt data — but without this flag, a pharmacist saw a
      // FEFO breakdown that visibly summed to less than the qty on the right with no warning at
      // all until after tapping confirm.
      const short = need > 0;
      return { id, m, used, qty: state.cart[id], short };
    })
    .filter((r): r is NonNullable<typeof r> => !!r)
    // the same order as the printed fill sheet: route group, then the substock shelves in walking order (it was the order the drugs were tapped in)
    .sort((a, b) => routeRank(a.m) - routeRank(b.m) || binCompare(a.m.binSub ?? '', b.m.binSub ?? '') || binCompare(binDisplayAll(a.m), binDisplayAll(b.m)) || a.m.name.localeCompare(b.m.name, 'th'));

  // Bug fix: this used to say "ชั้นจ่ายยา OPD" unconditionally — wrong (and actively
  // misleading, on a confirm screen) any time the cart holds IPD items, which is entirely
  // possible: TransferScreen's ward tab only scopes which meds are *offered*, not what's
  // already sitting in the cart from before a tab switch. Named after whichever ward(s) the
  // cart's items actually belong to.
  // Bug fix: this used to pick one side of a shared med via state.wardFilter (which tab was
  // open) — dead ever since the OPD/IPD ward tab UI was removed (see printPickList/printLabels
  // in AppContext.tsx for the same gap fixed the same way). A shared med pools ONE floor
  // number for both wards (isSharedMed's own doc comment in selectors.ts: "IPD just pulls off
  // the OPD shelf rather than keeping its own"), so it only genuinely has two separate
  // destinations when it also has a distinct `binIpd` — a real second physical shelf spot.
  const [shownN, moreRows] = useGrowing(rows.length, 'cart', 10);
  const cartWards = new Set(rows.flatMap((r) => (isSharedMed(r.m) && r.m.binIpd && r.m.binIpd !== r.m.bin ? ['opd', 'ipd'] : [wardOf(r.m)])));
  const destLabel = cartWards.size === 0 ? 'ชั้นจ่ายยา'
    : cartWards.size > 1 ? 'ชั้นจ่ายยา (OPD + IPD)'
    : cartWards.has('ipd') ? 'ชั้นจ่ายยา IPD' : 'ชั้นจ่ายยา OPD';

  return (
    <div style={{ animation: 'fade .18s' }}>
      <StepIndicator steps={TRANSFER_STEPS} current={1} />
      <div style={{ padding: '10px 14px 24px' }}>
      {/* Bug fix: removing the last row here used to leave a blank screen — no button, no
          message, nothing — since both action buttons below are gated on cartIds.length > 0.
          Looked exactly like the app had frozen. An explicit empty state with a way back is
          the fix, same pattern EmptyState already provides everywhere else in the app. */}
      {cartIds.length === 0 ? (
        <>
          <EmptyState icon="🛒" title="ตะกร้าว่างแล้ว" sub="ลบรายการสุดท้ายออกไปแล้ว — กลับไปเลือกยาที่จะเติมหน้างานอีกครั้ง" />
          <button onClick={() => go('transfer')} className="btn-primary" style={{ width: '100%', padding: '12px 22px', borderRadius: 11, fontSize: 14, fontWeight: 600, minHeight: 46 }}>← กลับไปเลือกยา</button>
        </>
      ) : (
      <>
      <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>เรียงตามชั้น substock · หยิบ lot หมดอายุก่อนให้อัตโนมัติ</div>

      <div className="card" style={{ overflow: 'hidden', marginBottom: 14 }}>
        {rows.slice(0, shownN).map(({ id, m, used, qty, short }, i) => (
          <div key={id} style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', borderLeft: '4px solid ' + medColor(m.code), display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-start', animation: 'fade .22s var(--ease-out) both', animationDelay: Math.min(i, 10) * 18 + 'ms' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 'var(--fs-med-name)', fontWeight: 700, lineHeight: 1.3, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <span><MedDot code={m.code} /> <MedText m={m} /></span>
                {m.had && <HadTag />}
                {m.fridge && <span title="ยาตู้เย็น — ต้องแช่เย็น" style={{ color: 'var(--fridge)', fontSize: 12 }}>{iconText('🧊')}</span>}
              </div>
              <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>{used.join('  ·  ')}</div>
              {/* The last look before the stock really moves: shelf up / substock down by exactly this quantity */}
              {short && (
                <div style={{ fontSize: 11.5, marginTop: 2, fontWeight: 600, color: 'var(--red)' }}>{iconText('⚠ substock อาจไม่พอ — ระบบจะตรวจสอบซ้ำอีกครั้งตอนยืนยัน')}</div>
              )}
              {m.fridge && (
                <div style={{ fontSize: 11.5, marginTop: 2, fontWeight: 600, color: 'var(--fridge)' }}>{iconText('🧊 ยาตู้เย็น — รีบนำเข้าตู้เย็นทันทีหลังเติมหน้างาน')}</div>
              )}
              {m.had && state.requireHadScan && (
                <div style={{ fontSize: 11.5, marginTop: 2, fontWeight: 600, color: state.hadOk[id] ? 'var(--green)' : 'var(--had)' }}>
                  {state.hadOk[id] ? '✓ ยืนยัน QR แล้ว' : 'ต้องสแกน QR ก่อนยืนยัน'}
                </div>
              )}
            </div>
            <div style={{ flex: 'none', textAlign: 'right' }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{nf(qty)} {m.unit}</div>
            </div>
            {/* The last look before the stock really moves: shelf up / substock down by exactly this quantity, full row width. */}
            <div style={{ flex: '1 0 100%' }}><StockSnapshot compact med={m} mode="transfer" qty={qty} /></div>
            {/* Real-world request: "อยากให้หน้าตรวจสอบขึ้นใบสต็อคให้เห็นภาพบัตรการใช้ยาของตัวนั้นๆด้วย" — the drug's own stock card (latest movements,
                with the running balance) right on the confirm screen: shelf (= its dispensing/usage history) or substock. Open by default for a
                small cart (≤ 3 drugs); one tap for a bigger one, so a 20-drug cart does not fire 20 ledger reads at once. */}
            <div style={{ flex: '1 0 100%' }}><StockCardPeek med={m} hasSub={usesSubstock(m)} defaultOpen={rows.length <= 3} onRemove={() => removeFromCart(id)} /></div>
          </div>
        ))}
        {moreRows}
      </div>

      <div style={{ background: 'var(--green-tint)', borderRadius: 12, padding: '12px 13px', fontSize: 12.5, lineHeight: 1.6, marginBottom: 14 }}>
        ผู้ทำรายการ <b>{userName()}</b> ({roleLabel()})<br />ปลายทาง {destLabel} · เวลา {thTime(Date.now())} น.
      </div>

      {hadPending.length > 0 && (
        // Bug fix (dark-mode contrast): same class of bug already fixed for btn-primary/
        // ErrorBoundary's button — a hardcoded '#fff' assumed --had's LIGHT-mode value (a dark
        // maroon, #8f1f4f), but dark mode's --had is a much lighter pink (#e8639e), where white
        // text measures only ~3.1:1 contrast (WCAG AA needs 4.5:1) — washed-out, hard-to-read
        // text on the one button that gates high-alert-drug scan confirmation, a real
        // dispensing-safety control. --ink-soft is the token that already flips per-theme to
        // stay readable against a saturated brand-color fill (near-white in light mode, near-
        // black in dark mode) for exactly this reason.
        <button onClick={() => startHadScan(hadPending[0])} style={{ width: '100%', border: 0, background: 'var(--had)', color: 'var(--ink-soft)', padding: 16, borderRadius: 12, fontSize: 16, fontWeight: 600, minHeight: 54, marginBottom: 9 }}>
          สแกน QR ยา high alert ({hadPending.length} รายการ)
        </button>
      )}
      {hadPending.length === 0 && (
        <button onClick={commitTransfer} disabled={!!state.busy['transfer']} className={'btn-primary' + (rows.length > 3 ? ' rcv-stick' : '')} style={{ width: '100%', padding: 16, borderRadius: 12, fontSize: 16, minHeight: 54, opacity: state.busy['transfer'] ? 0.7 : 1 }}>
          {state.busy['transfer'] ? 'กำลังบันทึก…' : 'ยืนยันการเติมหน้างาน' + (rows.length > 3 ? ` ${rows.length} รายการ` : '')}
        </button>
      )}
      </>
      )}
      </div>
    </div>
  );
}

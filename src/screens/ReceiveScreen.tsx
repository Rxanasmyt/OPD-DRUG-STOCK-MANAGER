import { MedText } from '../components/SameName';
import { RequisitionTracker } from './RequisitionTracker';
import { UnacceptedTab } from './UnacceptedTab';
import { Fold } from '../components/Fold';
import { RequisitionDesk } from '../components/RequisitionDesk';
import { WarehouseSlip } from './WarehouseSlip';
import { SavingReceipt } from '../components/SavingReceipt';
import { PickerNotes, isNearOnly } from '../components/SearchNotes';
import { findDrugs } from '../utils/drugSearch';
import { Glyph, iconText } from '../components/Glyph';
import { StockSnapshot } from '../components/StockSnapshot';
import { MedNameBar } from '../components/MedNameBar';
import { RowName } from '../components/RowName';
import RecentMoves from './RecentMoves';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRefocusSearch } from '../utils/useRefocusSearch';
import { useApp } from '../store/AppContext';
import { boxSum } from '../utils/boxQty';
import { whOutstanding, reqCatsLeft, countTodoIds, shelfShortages, usesSubstock, assessEmergency, isAwaitingRequest, subSupplyOf, shelfSurplus, needsWarehouseRequest, isBelowSubMin, whLeadDaysOf, subMinOf, subTone, daysOfStockLeft, bulkOf, orderQty, boxBreakdownLabel, reqCategoryOf, reqCountFresh } from '../store/selectors';
import { nf, lotLabel, expLabel, thDate, thTime, isoDate, thDateWithWeekday } from '../utils/format';
import { requisitionRoundFor } from '../utils/requisitionRounds';
import { isTyped, loanText } from '../utils/loans';
import { RecvKindPick } from '../components/RecvKindPick';
import { unacceptedByMed } from '../utils/unaccepted';
import { Qty, DaysLeftBadge, PackSizeBadge, UsageRateBadge, PAR_LABEL_COLOR } from '../components/Qty';
import { WardBadge } from '../components/WardBadge';
import { SearchInput } from '../components/SearchInput';
import StockHoldBanner from '../components/StockHoldBanner';
import { WhRequestStatus } from '../components/WhRequestStatus';
import type { Med, MedId } from '../types';
import { receiveReview } from '../utils/saveReview';
import { asMedId } from '../types';
import MaxCompare from './MaxCompare';
import RequisitionStatus from './RequisitionStatus';

// The "ควรเบิกจากคลังใหญ่" sort order — a noSubstock med has no substock stage to rank by (see
// needsReceive's doc comment below), so its floor/parFloor ratio stands in for it there.
function needsReceiveRatio(m: Med, curSub: number): number {
  return usesSubstock(m) ? curSub / Math.max(1, m.parSub) : m.floor / Math.max(1, m.parFloor);
}

// Real-world request: "...จำนวนยาที่ต้องเบิกจากคลัง...ถ้ามีหน่วยเป็นกล่อง บอกรายละเอียดกล่องละ
// เท่าไร ต้องเบิกกี่กล่อง...เนื่องจากการทำงานจริงเบิกยาและเติมหน้างานเป็นกล่องๆ" — requesting FROM
// the central warehouse (unlike filling the shelf from substock, which is capped by whatever's
// physically there) has no such cap, so the request itself always rounds to a whole box — same
// rounding printWarehouseRequestList's own print sheet uses, just surfaced here too so it's
// visible before ever tapping "พิมพ์ใบขอเบิก". Returns null for a med with no real box size
// set (packSize unset/≤1) — nothing to show.
//
// Bug fix (real-world report, same class as suggestTransferQty's own identical fix — see its doc
// comment in selectors.ts): rounds to the NEAREST whole box, not always up — a deficit of 101 for
// a 100-unit box used to round up to 2 boxes/200 units (nearly double) instead of 1 box/100.
// Math.max(step, …) keeps this never 0 boxes when there's a real need > 0, matching
// printWarehouseRequestList's own identical floor.
function boxRequestNote(m: Med, need: number): string | null {
  const bulk = bulkOf(m);
  if (bulk && need > 0) return 'คลังจ่ายเป็น' + bulk.unit + ' — นับขวดใหญ่แล้วกรอกในใบขอเบิกเอง';
  if (!m.packSize || m.packSize <= 1 || need <= 0) return null;
  const qty = orderQty(m, need);
  const label = boxBreakdownLabel(m, qty);
  return label ? 'เบิกเป็นกล่อง — ' + label : null;
}

/** How many "ควรเบิก" rows are open. Kept outside the screen so coming back from a drug's card finds the same list at the same place. */
let needsShown = 6;

export default function ReceiveScreen() {
  const {
    state, sub, setRecvNo, setRecvSearch, pickRecvMed,
    removeRecvItem, commitReceive, askSave, approvePendingReceive, rejectPendingReceive, openScanSearch,
    printWarehouseRequestList, promptAsync, goSubstockCardFor, refreshWhRequested, goCountFor, setRecvTab, goReceiveTracker, setReportTab, go,
  } = useApp();
  // Which drugs are already on the last printed requisition (so a below-Min drug awaiting delivery is not shown as an emergency).
  useEffect(() => { void refreshWhRequested(); }, [refreshWhRequested]);
  // The delivery window follows the warehouse's MEASURED lead time (p90 of the last rounds) once known, else the told 7 days.
  const leadDays = whLeadDaysOf(state.whLeadStats);
  // 🚨 = the stock on hand will not last until the next delivery lands (assessEmergency) — not merely "under 40 % of par".
  const emergencyOf = (m: Med) => assessEmergency(m, sub(m.id), { now: Date.now(), request: state.whRequested[m.id], leadDays });
  // An emergency worked out from a shelf number nobody trusts is a count to do, not an order to place (live, 24 Dec 2026: 35 of the 50 emergencies).
  const doubtful = useMemo(() => new Set(countTodoIds(state.meds, shelfShortages(state.meds, state.txs), sub)), [state.meds, state.txs, sub]);
  // Receiving a delivery is a run of drugs: cursor goes back to the search box when a drug is added / its sheet closes (see useRefocusSearch).
  const searchRowRef = useRef<HTMLDivElement>(null);
  useRefocusSearch(searchRowRef, !!state.recvMed);
  // Real-world request: "ให้ทุกหน้าที่แสดงชื่อยาจำนวนยา...ให้สามารถดูบัตรสต็อคได้" — every med
  // row on this screen used to be action-only (pick it to receive / remove it / approve/reject
  // it), with zero way to peek at that drug's real substock history BEFORE committing to a
  // receipt for it (a real, useful check before typing a lot/exp/qty for a drug someone isn't
  // 100% sure about). Two different affordances, since the rows themselves aren't one shape:
  // - stopRowNav(fn): for a row that's a plain (non-button) div ALREADY wrapped with its own
  //   goSubstockCardFor onClick (see rowToCard below) — stops a tap on a nested action button
  //   (approve/reject/ลบ) from also navigating away, same pattern as HomeScreen's own rows.
  // - CardPeekButton: for a row that's itself the PRIMARY action (tapping it picks the drug for
  //   receiving — pickRecvMed) — can't repurpose the whole row for navigation without breaking
  //   that, so this adds a small, separate, stopPropagation'd icon button instead.
  const rowToCard = (medId: MedId) => ({
    onClick: () => goSubstockCardFor(medId),
    title: 'ดูบัตรสต็อกยานี้',
  });
  const stopRowNav = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };

  // OPD/IPD ward tabs removed — one combined picker across the whole formulary.
  // Bug fix (perf consistency, mobile UX audit): used to re-filter the whole formulary on every
  // render (not just every keystroke — React re-renders this screen for other state changes
  // too), unmemoized — MedsScreen already got this exact fix for the same ~580-med formulary
  // (see its own "Bug fix" comment), this screen just hadn't caught up yet.
  const options = useMemo(() => (
    !state.recvMed && state.recvSearch.trim()
      ? findDrugs(state.meds.filter((m) => m.active), state.recvSearch, 12)
      : []
  ), [state.recvMed, state.recvSearch, state.meds]);
  // Bug fix: this screen used to show NOTHING until someone typed a search — a person opening
  // "รับเข้า" to see what actually needs requisitioning from the central warehouse had no way
  // to find out except typing each drug's name from memory one at a time. Same "ควรเบิกจากคลัง
  // ใหญ่" list HomeScreen already computes (substock below its par), shown here by default —
  // most urgent (lowest substock/par ratio) first — and it steps aside the moment a search is
  // typed or a med is picked, so it never competes with the actual search results above.
  //
  // Bug fix (follow-up): only ever checked usesSubstock(m) meds against substock/parSub — a
  // noSubstock med (liquids/inhalers/sprays, see usesSubstock()) has no substock stage, but it
  // IS refilled straight from this exact central-warehouse request on the exact same 2-week
  // cycle (see the "รอบ 2 สัปดาห์" print button above), and its floor par is already sized off
  // that same 2-week basis (suggestPar(), selectors.ts) — so it was silently never showing up
  // here even when its shelf genuinely needed requesting. Judge it against floor/parFloor
  // instead (its shelf IS its substock for this purpose); a substock-backed med is judged
  // against substock/parSub as before — every active med falls into exactly one check.
  // Bug fix (undercount): the header ("ควรเบิกจากคลังใหญ่ (N)") and this list used to read the
  // SAME N off the already-`.slice(0, 20)`'d array — with more than 20 real meds below their
  // central-warehouse-request threshold (an ordinary busy day, not a rare edge case), the header
  // silently showed only 20 instead of the true total, with nothing on screen hinting more
  // existed (every other capped list in this screen family — CountScreen's "แสดง 150 รายการแรก"
  // — already discloses its own cap; this one just didn't). Compute the real total first, slice
  // only for what actually renders, and expose both.
  const needsReceiveAll = useMemo(() => (state.recvTab === 'order'
    ? state.meds
        .filter((m) => m.active && needsWarehouseRequest(m, sub(m.id)))
        // What runs out first, and of those the one dispensed on most days; then the urgent ones nothing says when they will be needed (no use in 30 days), then the
        // most depleted. By the substock ratio alone 4 of the first 5 rows were drugs never dispensed (live, 28 Dec 2026: 31 of the 139 urgent ones).
        .map((m) => { const e = emergencyOf(m); return { m, group: !e.emergency ? 2 : e.daysLeft == null ? 1 : 0, days: e.emergency ? e.daysLeft ?? 0 : 0, ratio: needsReceiveRatio(m, sub(m.id)) }; })
        .sort((a, b) => a.group - b.group || a.days - b.days || (a.group ? 0 : (b.m.dispenseDays30 ?? 0) - (a.m.dispenseDays30 ?? 0)) || a.ratio - b.ratio)
        .map((x) => x.m)
    : []), [state.recvTab, state.meds, state.lots, state.whRequested, leadDays]); // eslint-disable-line react-hooks/exhaustive-deps
  const [needsMax, setNeedsMax] = useState(needsShown);
  const needsReceive = needsReceiveAll.slice(0, needsMax);
  /** A whole slip in the receipt: one short line per lot, and the save button stays in reach. */
  const longList = state.recvItems.length > 12;
  // "ล่าสุด" quick-pick chips — same idea as TransferScreen's (see its own doc comment): the
  // handful of drugs actually received most delivery days shouldn't need typing their name
  // every time. Still can't skip the lot/exp/qty entry itself (nothing on a shelf label can
  // supply those for a NEW lot — this only saves the search-and-tap step), but for a big
  // delivery with the same recurring items, cutting that step for each one adds up.
  const recentMeds = useMemo(() => {
    if (state.recvSearch.trim() || state.recvMed) return [];
    const seen = new Set<string>();
    const out: Med[] = [];
    for (const t of state.txs) {
      if (t.type !== 'receive_from_central' || !t.medId || seen.has(t.medId)) continue;
      seen.add(t.medId);
      const m = state.meds.find((x) => x.id === t.medId && x.active);
      if (m) out.push(m);
      if (out.length >= 8) break;
    }
    return out;
  }, [state.txs, state.meds, state.recvSearch, state.recvMed]);

  // Bug fix (flow friction / mistake risk): the quick-pick lists below (recentMeds, options,
  // needsReceive) never showed whether a drug was already added to THIS in-progress, not-yet-
  // committed receipt (state.recvItems) — genuinely ambiguous mid-delivery when working through
  // several items in a row, with a real risk of tapping the same drug again and double-entering
  // its lot/qty by mistake. A badge (not a disable — a real delivery can legitimately have two
  // different lots of the same drug arrive together, so re-picking it must still be possible)
  // closes the ambiguity without removing that case.
  const recvItemCountByMed = useMemo(() => {
    const counts: Record<string, number> = {};
    state.recvItems.forEach((it) => { counts[it.medId] = (counts[it.medId] || 0) + 1; });
    return counts;
  }, [state.recvItems]);

  // Bug fix (real incident risk, found auditing "หน้างานจริง" use): a med with no `reqCategory`
  // set (an optional field on the add/edit form — easy to miss, and never enforced by anything)
  // silently falls out of ALL 4 category sheets below (printWarehouseRequestByCategory's own
  // filter, AppContext.tsx, matches on `reqCategoryOf(m) === categoryFilter` — `undefined` never
  // equals any real category id). It still appears on the combined "พิมพ์รวมทุกหมวดในใบเดียว"
  // sheet, but that's explicitly the legacy fallback, not what staff actually carry to the
  // warehouse day to day (the 4-category split is the real-world request that created this
  // screen's main buttons) — so this med is never actually requested via the normal path, with
  // zero warning, a real stock-out risk for exactly the item class this feature exists to
  // prevent. Surfacing the count here (not silently fixing it — only an admin editing the med can
  // actually pick the right category) at least makes it visible before someone relies on the
  // sheets being complete.
  const missingCategoryCount = useMemo(
    () => state.meds.filter((m) => m.active && !reqCategoryOf(m)).length,
    [state.meds]
  );
  const canApprove = state.role !== 'tech';
  const reqLeft = reqCatsLeft(state.whRounds, isoDate(Date.now())).length;
  const roundFullyPrinted = reqLeft === 0;
  // Open on the round's own day and the day after; later the red line above it already says the round is unprinted, and this block pushed the box used
  // on every delivery ~200px down a phone for the rest of the fortnight.
  const printToday = !roundFullyPrinted && requisitionRoundFor(isoDate(Date.now())).daysSinceDue <= 1;
  const pending = state.pendingReceives.filter((r) => r.status === 'pending');
  const myPending = pending.filter((r) => r.requestedByUid === state.myUid);

  // Three jobs that never happen at the same moment, one at a time: goods arriving, papers still missing, goods to ask for.
  const tab = state.recvTab;
  const owedN = useMemo(() => state.meds.filter((m) => m.active && state.whRequested[m.id] && whOutstanding(state.whRequested[m.id]!) > 0).length, [state.meds, state.whRequested]);
  const waitingN = unacceptedByMed(state.advances).length;
  const slipBox = useRef<HTMLDivElement>(null);
  const attachReal = () => { setRecvTab('in'); window.setTimeout(() => { const f = slipBox.current?.querySelector<HTMLInputElement>('input[type=file]'); f?.click(); }, 60); };
  const tabs = (
    <div className="rcv-tabs" role="tablist" aria-label="งานในหน้ารับเข้า">
      {([['in', 'รับของเข้า', state.recvItems.length + (canApprove ? pending.length : myPending.length), 'รายการในใบรับหรือรออนุมัติ'], ['wait', 'รอตรวจรับ /\u00a0ยืม', waitingN, 'ตัวที่ยังไม่ผ่านตรวจรับหรือยืมมา'], ['order', 'ขอเบิก', printToday || Object.keys(state.whRounds).length ? reqLeft : 0, 'หมวดที่ยังไม่ออกใบ']] as const).map(([k, label, n, what]) => (
        <button key={k} type="button" role="tab" id={'rcv-' + k} aria-selected={tab === k} data-testid={'recv-tab-' + k} onClick={() => setRecvTab(k)}>
          {label}{n > 0 && <em aria-label={nf(n) + ' ' + what}>{nf(n)}</em>}
        </button>
      ))}
    </div>
  );

  if (tab === 'wait') return <div style={{ animation: 'fade .18s' }}>{tabs}<div style={{ padding: '4px 14px 24px' }}><UnacceptedTab onAttach={attachReal} /></div></div>;

  const needsList = (
    <>
        {state.whLeadStats && (
          <div data-testid="lead-time-line" className="muted" style={{ fontSize: 11.5, margin: '0 2px 8px' }}>
            ⏱ ของจากคลังมาส่งจริง: เฉลี่ย <b>{state.whLeadStats.avg}</b> วัน · ช้าสุด <b>{state.whLeadStats.max}</b> วัน (จาก {state.whLeadStats.n} รอบล่าสุด) — ถือว่ารอปกติถึง {leadDays + 2} วันหลังส่งใบ
          </div>
        )}
        {needsReceiveAll.length > 0 && (
          <div style={{ marginBottom: 9 }}>
            <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, margin: '2px 2px 6px' }}>ควรเบิกจากคลังใหญ่ ({needsReceiveAll.length})</div>
            {needsReceiveAll.length > needsReceive.length && (
              <div className="muted" style={{ fontSize: 11, margin: '0 2px 6px' }}>แสดง {needsReceive.length} จาก {needsReceiveAll.length} รายการ — ตัวที่เร่งด่วนอยู่บน</div>
            )}
            <div className="recv-list recv-list--needs">
              {needsReceive.map((m) => (
                <div key={m.id} className="row-interactive" onClick={() => pickRecvMed(m.id)} style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid var(--border-soft)', background: 'var(--bg-card)', padding: '10px 8px 10px 12px', minHeight: 44, cursor: 'pointer' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <MedNameBar name={m.name} code={m.code} onOpen={() => pickRecvMed(m.id)} style={{ alignItems: 'center' }}>
                      <WardBadge med={m} />
                      {m.whCode && <span className="muted" style={{ fontSize: 11 }}>· รหัสคลัง {m.whCode}</span>}
                      {recvItemCountByMed[m.id] > 0 && <span className="muted" style={{ fontSize: 11 }}>· เพิ่มแล้ว {recvItemCountByMed[m.id]} lot</span>}
                      {(() => {
                        const e = emergencyOf(m);
                        if (e.emergency) return (
                          <><span data-testid="below-submin" className="emergency-badge" title={'ของที่มีอยู่ (substock + หน้างาน) จะหมดก่อนของรอบปกติมาถึง ' + thDate(Date.parse(e.arrivalIso + 'T00:00:00+07:00'))} style={{ fontSize: 11, fontWeight: 800, color: 'var(--red)', background: 'var(--red-bg)', borderRadius: 12, padding: '3px 9px', maxWidth: '100%', overflowWrap: 'anywhere', lineHeight: 1.45 }}>
                            {iconText('🚨', 14)} {e.daysLeft != null ? 'พอใช้อีก ~' + e.daysLeft + ' วัน · ของรอบปกติมาใน ' + e.horizonDays + ' วัน' : 'ต่ำกว่า Min · ไม่มีการจ่ายใน 30 วัน'} — {e.daysLeft != null ? 'เตรียมเบิกฉุกเฉิน' : 'ถ้านับแล้วไม่มีจริงให้เบิก'}{e.emergencyQty > 0 ? ' ~' + nf(e.emergencyQty) + ' ' + m.unit : ''}
                          </span>
                          {(doubtful.has(m.id) || (e.daysLeft == null && !reqCountFresh(m, Date.now()))) && (
                            <button type="button" className="count-first-chip" data-testid="count-before-order" onClick={(ev) => { ev.stopPropagation(); goCountFor(m.id); }} title="ยอดบนชั้นในแอปไม่ตรงกับที่จ่ายจริง หรือเป็น 0 ที่ยังไม่มีใครนับยืนยัน">
                              {iconText('🔢', 14)} ยอดบนชั้นไม่น่าเชื่อ · นับก่อนเบิก
                            </button>
                          )}</>
                        );
                        if (isBelowSubMin(m, sub(m.id)) && isAwaitingRequest(state.whRequested[m.id], Date.now(), leadDays)) return (
                          <span data-testid="awaiting-delivery" title={'อยู่ในใบขอเบิกรอบล่าสุดแล้ว — ถ้าเกิน ' + (leadDays + 2) + ' วันแล้วของยังไม่มา จะกลับมาประเมินใหม่'} style={{ fontSize: 11, fontWeight: 700, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 20, padding: '2px 8px', whiteSpace: 'nowrap' }}>
                            {iconText('⏳ ขอเบิกแล้ว รอของ')}
                          </span>
                        );
                        if (isBelowSubMin(m, sub(m.id))) return (
                          <span data-testid="below-min-ok" title={'substock ต่ำกว่า Min (' + nf(subMinOf(m)) + ' ' + m.unit + ') แต่ของที่มีพอใช้จนของรอบปกติมา'} style={{ fontSize: 11, fontWeight: 700, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 20, padding: '2px 8px', whiteSpace: 'nowrap' }}>
                            ต่ำกว่า Min · พอใช้ถึงรอบเบิก{e.daysLeft != null ? ' (~' + e.daysLeft + ' วัน)' : ''}
                          </span>
                        );
                        return null;
                      })()}
                    </MedNameBar>
                    {/* The same two-tile picture as the scan/confirm sheets. A noSubstock med shows only its shelf (the number that decides whether it goes on the warehouse request — see needsReceive's doc comment). */}
                    <div style={{ marginTop: 7 }}><StockSnapshot compact med={m} mode="view" qty={0} /></div>
                    {(() => {
                      const need = Math.max(0, usesSubstock(m) ? m.parSub - subSupplyOf(m, sub(m.id)) : m.parFloor - m.floor);
                      const note = boxRequestNote(m, need);
                      return note ? <span className="muted" style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--amber-ink)' }}>{note}</span> : null;
                    })()}
                    <div style={{ marginTop: 3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <UsageRateBadge m={m} />
                      <DaysLeftBadge days={daysOfStockLeft(state, m)} />
                      <PackSizeBadge packSize={m.packSize} unit={m.unit} />
                    </div>
                    {state.whRequested[m.id] && <div style={{ marginTop: 4 }}><WhRequestStatus req={state.whRequested[m.id]} unit={m.unit} leadDays={leadDays} /></div>}
                  </div>
                  <CardPeekButton medId={m.id} name={m.name} onOpen={goSubstockCardFor} />
                </div>
              ))}
            </div>
            {needsReceiveAll.length > needsMax && (
              <button type="button" className="btn-outline rq-more" data-testid="needs-more" onClick={() => setNeedsMax((n) => (needsShown = n + 20))}>
                แสดงเพิ่ม (เหลืออีก {nf(needsReceiveAll.length - needsMax)} ตัว)
              </button>
            )}
          </div>
        )}
    </>
  );

  if (tab === 'order') return (
    <div style={{ animation: 'fade .18s' }}>
      {tabs}
      <StockHoldBanner />
      <div style={{ padding: '4px 14px 24px' }}>
      {/* Real-world request: "เดิมการปริ้นใบเบิก จะปริ้นจาก gg sheet...อยากให้แอพสามารถปริ้นออกมา
          โดยข้อมูลจากการปริ้นแบบเดิมยังครบ" — the hospital's own 4 paper sheets (ยาเม็ด/ยาน้ำ/ยาฉีด/
          ยาใช้ภายนอก), each submitted as its own document. See
          printWarehouseRequestByCategory's own doc comment (AppContext.tsx). */}
      <RequisitionStatus />
      {/* Folded once every category sheet of this round is printed (it is printed twice a month) — the list of drugs to request comes up
          first then; open while the round still needs printing. */}
      <details className="print-block" open={printToday} data-testid="print-block">
      <summary className="disclosure" style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 700, minHeight: 40, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>{iconText('🖨 ใบขอเบิกจากคลังใหญ่ (แยกตามหมวด)')}{roundFullyPrinted ? ' — รอบนี้ออกครบแล้ว' : ''}</summary>
      <RequisitionDesk />
      {missingCategoryCount > 0 && (
        <div style={{ fontSize: 12, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 10, padding: '8px 10px', marginBottom: 8 }}>
          ⚠️ มียา {missingCategoryCount} รายการที่ยังไม่ได้ตั้งหมวดใบเบิก — จะไม่ขึ้นในใบเบิกแยกหมวดทั้ง 4 ด้านบน
          (ยังขึ้นในใบรวมทุกหมวดด้านล่าง) ไปตั้งหมวดได้ที่หน้ารายการยา → แก้ไขยา → "หมวดใบเบิก"
        </div>
      )}
      <Fold title="เทียบ Max ชีตเดิม · พิมพ์รวมทุกหมวด" value="นาน ๆ ใช้">
      <MaxCompare />
      <button
        onClick={printWarehouseRequestList}
        className="btn-outline"
        style={{ width: '100%', padding: 10, borderRadius: 11, fontSize: 12, fontWeight: 600, minHeight: 40, color: 'var(--muted)' }}
      >
        {iconText('🖨 พิมพ์รวมทุกหมวด (ดูเท่านั้น ไม่นับเป็นใบขอเบิก)')}
      </button>
      </Fold>
      </details>

      <RequisitionTracker leadDays={leadDays} />
      {needsList}
      </div>
    </div>
  );

  return (
    <div style={{ animation: 'fade .18s' }}>
      {tabs}
      {state.recvProgress && <div style={{ padding: '10px 14px 0' }}><SavingReceipt /></div>}
      <div ref={slipBox} style={{ padding: '10px 14px 0', display: state.recvProgress ? 'none' : undefined }}><WarehouseSlip /></div>
      <div style={{ padding: '10px 14px 24px' }}>

      {(canApprove ? pending.length > 0 : myPending.length > 0) && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, margin: '0 2px 8px', color: 'var(--amber-ink)' }}>
            {canApprove ? `รออนุมัติ (${pending.length})` : `คำขอของคุณที่ยังรออนุมัติ (${myPending.length})`}
          </div>
          <div className="card stagger" style={{ overflow: 'hidden', borderColor: 'var(--amber)' }}>
            {(canApprove ? pending : myPending).map((r) => {
              const rMed = state.meds.find((m) => m.id === r.medId);
              return (
              <div key={r.id} className="row-interactive" {...rowToCard(asMedId(r.medId))} style={{ padding: '11px 13px', borderBottom: '1px solid var(--border-soft)', cursor: 'pointer' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <span style={{ fontSize: 'var(--fs-med-name)', fontWeight: 700, minWidth: 0, display: 'flex', alignItems: 'center', gap: 7 }}><RowName title="ดูบัตรสต็อกยานี้" onOpen={() => goSubstockCardFor(asMedId(r.medId))}><MedText m={{ id: r.medId, name: r.name }} /></RowName> {rMed && <WardBadge med={rMed} />}</span>
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--green)', flex: 'none' }}>{nf(r.qty)} {r.unit}</span>
                </div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 3, lineHeight: 1.45 }}>
                  ใบเบิก {r.recvNo.trim() || 'ไม่ระบุเลขที่'} · lot {lotLabel(r.lotNo)} · exp {expLabel(r.exp)} · ขอโดย {r.requestedBy} เมื่อ {thDate(r.ts)} {thTime(r.ts)}
                </div>
                {canApprove ? (() => {
                  const rowBusy = !!state.busy[`approveReceive:${r.id}`] || !!state.busy[`rejectReceive:${r.id}`];
                  return (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button onClick={stopRowNav(async () => { if (await askSave(receiveReview([{ medId: r.medId, name: r.name, unit: r.unit, qty: r.qty, ...(r.lotNo ? { lotNo: r.lotNo } : {}), ...(r.exp ? { exp: r.exp } : {}) }], state.meds, sub))) void approvePendingReceive(r.id); })} disabled={rowBusy} className="btn-primary" style={{ flex: 1, padding: '8px 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 600, minHeight: 44, opacity: rowBusy ? 0.7 : 1 }}>
                      {state.busy[`approveReceive:${r.id}`] ? 'กำลังบันทึก…' : 'อนุมัติ'}
                    </button>
                    <button
                      onClick={stopRowNav(async () => { const reason = await promptAsync('เหตุผลที่ปฏิเสธ (จะบันทึกลง audit log)'); if (reason !== null) rejectPendingReceive(r.id, reason.trim()); })}
                      disabled={rowBusy}
                      style={{ flex: 1, border: '1px solid var(--red)', background: 'var(--bg-card)', color: 'var(--red)', padding: '8px 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 600, minHeight: 44, opacity: rowBusy ? 0.7 : 1 }}
                    >
                      {state.busy[`rejectReceive:${r.id}`] ? 'กำลังบันทึก…' : 'ปฏิเสธ'}
                    </button>
                  </div>
                  );
                })() : (
                  <div style={{ fontSize: 11.5, color: 'var(--amber-ink)', marginTop: 6, fontWeight: 600 }}>รอเภสัชกร/แอดมินอนุมัติ</div>
                )}
              </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 12, marginBottom: 12 }}>
        {/* shown as a Thai date (weekday, day, month, BE year), read at the app's own fixed UTC+7: a delivery always counts for the day it is saved */}
        <div className="rcv-manual"><b>ไม่มีไฟล์ — ใส่ทีละตัว</b><small data-testid="recv-date">รับวันที่ {thDateWithWeekday(isoDate(Date.now()))}</small></div>
        <div ref={searchRowRef} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <SearchInput
            value={state.recvSearch}
            onChange={setRecvSearch}
            placeholder="ค้นหา / สแกนชื่อยา"
            style={{ flex: 1, minWidth: 0 }}
            onEnter={options.length === 1 && !isNearOnly(state.meds, state.recvMed ? '' : state.recvSearch) ? () => pickRecvMed(options[0].id) : undefined}
          />
          <button onClick={() => openScanSearch('receive')} title="สแกน QR รับเข้า substock" aria-label="สแกน QR รับเข้า substock" style={{ border: '1px solid var(--amber)', background: 'var(--amber-bg)', color: 'var(--amber-ink)', borderRadius: 10, width: 46, minHeight: 44, flex: 'none', display: 'grid', placeItems: 'center' }}><Glyph e="scan" size={22} /></button>
        </div>

        {owedN > 0 && !state.recvMed && !state.recvSearch && <button type="button" className="rcv-paper" data-testid="recv-paper" onClick={() => goReceiveTracker('paper')}><span>มีแต่ใบกระดาษ? ใส่จากรายการที่ขอไว้</span><small>{nf(owedN)} ตัว ›</small></button>}

        {recentMeds.length > 0 && (
          <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, marginBottom: 9, overflowX: 'auto', paddingBottom: 2 }}>
            <span className="muted" style={{ fontSize: 11, flex: 'none', alignSelf: 'center', paddingRight: 2 }}>ล่าสุด:</span>
            {recentMeds.map((m) => (
              <button
                key={m.id}
                onClick={() => pickRecvMed(m.id)}
                className="chip press-spring"
                style={{ border: '1px solid var(--amber)', background: 'var(--amber-bg)', color: 'var(--amber-ink)', flex: 'none', fontSize: 14 }}
                title={'เลือก ' + m.name}
              >
                <MedText m={m} />
              </button>
            ))}
          </div>
        )}

        <PickerNotes meds={state.meds} q={state.recvMed ? '' : state.recvSearch} found={options.length} />
        {options.length > 0 && (
          <div style={{ border: '1px solid var(--border-soft)', borderRadius: 10, maxHeight: 'min(46vh, 340px)', overflowY: 'auto', marginBottom: 9 }}>
            {options.map((m) => (
              // A plain <div role="button"> (not a real <button>) — picking this med to receive
              // is still this row's own primary action (onClick below), but a real <button>
              // can't contain the nested CardPeekButton <button> (invalid, un-clickable HTML).
              <div key={m.id} className="row-interactive" onClick={() => pickRecvMed(m.id)} style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid var(--border-soft)', background: 'var(--bg-card)', padding: '10px 8px 10px 12px', minHeight: 44, cursor: 'pointer' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {/* Bug fix (real-device report, mobile overlap): no flexWrap — a long drug
                      name could overflow sideways past this column's width and land UNDER the
                      📋 button painted next to it. flexWrap drops it to a new line instead. */}
                  <MedNameBar name={m.name} code={m.code} onOpen={() => pickRecvMed(m.id)} style={{ alignItems: 'center' }}>
                    <WardBadge med={m} />
                    {/* Real-world request: รหัสยาที่คลังยาใหญ่ใช้จริง (ดู Med.whCode's own doc
                        comment, types.ts) — ต้องเห็นตรงนี้ตอนกำลังจะรับยาจากคลัง เพื่อตรวจกับใบ
                        เบิกที่คลังออกให้ได้ทันที */}
                    {m.whCode && <span className="muted" style={{ fontSize: 11 }}>· รหัสคลัง {m.whCode}</span>}
                    {recvItemCountByMed[m.id] > 0 && <span className="muted" style={{ fontSize: 11 }}>· เพิ่มแล้ว {recvItemCountByMed[m.id]} lot</span>}
                  </MedNameBar>
                  {/* Bug fix (misleading number): this used to show "substock 0 · par N" for a
                      noSubstock med unconditionally — a real number since noSubstock meds never
                      get lots (sub(m.id) is always 0), reading as a critical shortage in a stage
                      that doesn't exist for that drug at all. The "ควรเบิกจากคลังใหญ่" list below
                      already branches on usesSubstock() correctly for this exact reason (see its
                      own comment) — this search-result list just never got the same fix, so
                      which of the two paths someone used to reach the same drug decided which
                      (correct or misleading) number they saw. */}
                  {usesSubstock(m) ? (
                    <span className="muted" style={{ display: 'block', fontSize: 11.5 }}>substock <Qty value={sub(m.id)} tone={subTone(sub(m.id), m.parSub)} size={11.5} /> · <span style={{ color: PAR_LABEL_COLOR.sub, fontWeight: 700 }}>par {nf(m.parSub)}</span>{shelfSurplus(m) > 0 && <span data-testid="shelf-surplus" style={{ color: 'var(--amber-ink)' }}> · ชั้นมีเกิน Max {nf(shelfSurplus(m))} (นับเป็นของสำรองแล้ว)</span>}</span>
                  ) : (
                    <span className="muted" style={{ display: 'block', fontSize: 11.5 }}>ไม่มี substock · หน้างาน <Qty value={m.floor} tone={subTone(m.floor, m.parFloor)} size={11.5} /> · <span style={{ color: PAR_LABEL_COLOR.max, fontWeight: 700 }}>par {nf(m.parFloor)}</span></span>
                  )}
                  {/* One thin bar for the number that matters here (substock vs par; the shelf vs Max when the drug has no substock) — the full two-tile card is kept for the "ควรเบิก" list, a search list stays light. */}
                  {(() => {
                    const stage = usesSubstock(m);
                    const cur = stage ? sub(m.id) : m.floor, cap = stage ? m.parSub : m.parFloor;
                    return cap > 0 ? (
                      <div aria-hidden="true" className="bar-track" style={{ height: 4, background: 'var(--border-soft)', borderRadius: 2, marginTop: 5 }}>
                        <div className="bar-fill" style={{ height: '100%', transform: 'scaleX(' + Math.max(3, Math.min(100, Math.round((cur / cap) * 100))) / 100 + ')', background: subTone(cur, cap), borderRadius: 2 }} />
                      </div>
                    ) : null;
                  })()}
                  <div style={{ marginTop: 3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {/* Bug fix (real-device report, mobile overlap): UsageRateBadge used to sit
                        in the title line above via marginLeft:auto — on a real phone a long drug
                        name already fills that non-wrapping row, so the badge overflowed
                        sideways onto the 📋 button next to it. Moved into this wrapping row. */}
                    <UsageRateBadge m={m} />
                    <DaysLeftBadge days={daysOfStockLeft(state, m)} />
                    {/* Real-world request: "...อยากให้มีรายละเอียดว่า 1 กล่องมีจำนวนยาเท่าไร...ให้
                        ทุกคนรู้ได้ว่า 1 กล่องจำนวนเท่าไร" — visible right here, BEFORE picking the
                        med, so whoever's about to receive a lot already knows the box size going
                        in — not just after boxRequestNote happens to have something to say. */}
                    <PackSizeBadge packSize={m.packSize} unit={m.unit} />
                  </div>
                </div>
                <CardPeekButton medId={m.id} name={m.name} onOpen={goSubstockCardFor} />
              </div>
            ))}
          </div>
        )}
      </div>

      {state.recvItems.length > 0 && !(state.recvProgress && !state.recvProgress.undo) && (
        <>
          <div className="card stagger" data-testid="recv-cart" style={{ overflow: 'hidden', marginBottom: 12 }}>
            {state.recvItems.map((it, i) => {
              const itMed = state.meds.find((m) => m.id === it.medId);
              return (
                <div key={i} className="row-interactive rcv-line" {...rowToCard(asMedId(it.medId))}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}><RowName title="ดูบัตรสต็อกยานี้" onOpen={() => goSubstockCardFor(asMedId(it.medId))}><MedText m={{ id: it.medId, name: it.name }} /></RowName> {itMed && <WardBadge med={itMed} />}</div>
                    <div className="rcv-qty">{it.settle ? <>หักรับล่วงหน้า {nf(it.settle)} · เข้าเพิ่ม <b>{nf(it.qty)}</b> {it.unit}</> : <><b>{nf(it.qty)}</b> {it.unit}{itMed && !bulkOf(itMed) && boxSum(it.qty, itMed.packSize) && <small>{boxSum(it.qty, itMed.packSize)}</small>}</>}</div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>lot {lotLabel(it.lotNo)} · exp {expLabel(it.exp)}{it.no ? ' · ใบ ' + it.no : ''}{it.advance !== undefined && <b className="adv-tag">{it.lender ? loanText(it.lender) : 'รอใบจริง'}</b>}{it.counted && <b className="adv-tag">นับรวมไว้แล้ว ยอดไม่เปลี่ยน</b>}</div>
                    {/* What the stock becomes once this med's lots in the list are received — shown once per med, on its first line, counting every lot of it. */}
                    {itMed && !longList && it.qty > 0 && state.recvItems.findIndex((x) => x.medId === it.medId) === i && (
                      <div style={{ marginTop: 7 }}><StockSnapshot compact med={itMed} mode="receive" qty={state.recvItems.reduce((a, x) => a + (x.medId === it.medId ? x.qty : 0), 0)} /></div>
                    )}
                  </div>
                  {/* Bug fix (tap target, same gap as TConfirmScreen's identical "ลบ" button —
                      audit finding): no minHeight/minWidth, under the app's own 40-44px
                      convention (AdjustScreen.tsx's own removeReturnCartItem "ลบ" button already
                      gets this right). */}
                  <button onClick={stopRowNav(() => removeRecvItem(i))} className="tc-del rcv-del" aria-label={'ลบ ' + it.name + ' ออกจากใบรับ'}><Glyph e="bin" size={16} /> ลบ</button>
                </div>
              );
            })}
          </div>
          {/* Real-world request: every role now receives directly (short-staffed right now —
              see commitReceive's `approve` in AppContext.tsx, always true) — the tech-specific
              "ส่งให้เภสัชกรอนุมัติ" branch this used to have is gone; canApprove above still
              gates the "รออนุมัติ" list further up this screen, for any request left over from
              before this change. */}
          {state.recvItems.some(isTyped) && <RecvKindPick />}
          {state.recvItems.some((it) => !it.no) && (
            <label className="rcv-no"><span>{state.recvKind === 'loan' ? 'เลขที่ใบยืม' : 'เลขที่ใบเบิก'}</span><input value={state.recvNo} placeholder="เว้นว่างได้" onChange={(e) => setRecvNo(e.target.value)} style={inputStyle} /></label>
          )}
          <button onClick={() => void commitReceive(undefined, { ask: true })} disabled={!!state.busy['receive']} className={'btn-primary' + (longList ? ' rcv-stick' : '')} style={{ width: '100%', padding: 16, borderRadius: 12, fontSize: 16, minHeight: 54, opacity: state.busy['receive'] ? 0.7 : 1 }}>
            {state.busy['receive'] ? 'กำลังบันทึก…' : longList ? 'รับเข้า substock ' + nf(state.recvItems.length) + ' รายการ' : 'รับเข้า substock'}
          </button>
        </>
      )}
      <RecentMoves kind="receive" />
      <button type="button" className="btn-outline rq-more" data-testid="goods-in-link" onClick={() => { setReportTab('goodsin'); go('report'); }}><Glyph e="📥" size={18} /> สมุดรับยาจากคลัง — ดูทุกใบที่รับเข้า</button>
      </div>
    </div>
  );
}

import type { CSSProperties } from 'react';
// Bug fix (mobile fit): a font-size under 16px on a real text input makes iOS Safari auto-
// zoom the whole page in on focus (it assumes the text needs magnifying) — every field on
// this screen (lot no., expiry, qty, ใบเบิก no.) went through this const at 14px, so tapping
// any of them mid-receive zoomed the layout out of "fits the screen" until tapping away again.
const inputStyle: CSSProperties = { width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', borderRadius: 10, padding: '11px 12px', fontSize: 16, minHeight: 44 };

// Small, separate "view stock card" affordance for a row whose own tap already does something
// else (picking the drug for receiving) — see ReceiveScreen's own "Real-world request" comment
// on rowToCard/stopRowNav above for why this can't just be the whole row like HomeScreen's own
// rows. stopPropagation is baked in here (not left to each call site) since every call site
// needs it for the same reason: this button always sits inside a row that has its own onClick.
function CardPeekButton({ medId, name, onOpen }: { medId: MedId; name: string; onOpen: (medId: MedId) => void }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onOpen(medId); }}
      title={'ดูบัตรสต็อก ' + name}
      aria-label={'ดูบัตรสต็อก ' + name}
      // Bug fix (usability): 30px was noticeably under this app's own ~44px tap-target
      // convention (every other button on this screen — rows, chips, approve/reject — is 44px+)
      // — a real mis-tap risk on a tablet used one-handed in a hurry, right next to a full-row
      // tap target with a different action (pickRecvMed).
      style={{ flex: 'none', border: 0, background: 'transparent', color: 'var(--green)', fontSize: 18, padding: '4px 6px', minWidth: 44, minHeight: 44 }}
    >
      <Glyph e="📋" size={22} />
    </button>
  );
}

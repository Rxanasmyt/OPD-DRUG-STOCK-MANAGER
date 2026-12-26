import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { binDisplayAll, boxOverMax, bulkOf, orderQty, subSupplyOf, reqCountFresh, reqCountPlace, requisitionMeds, subQty, whOutstanding, usesSubstock } from '../store/selectors';
import { REQ_CATEGORIES, REQ_SIGNERS, type ReqCategory, type ReqSigners } from '../data/reqCategories';
import type { Med } from '../types';
import { binCompare } from '../utils/binRange';
import { requisitionRoundFor } from '../utils/requisitionRounds';
import { fetchWhRequestSheets, type WhRequestSheet } from '../store/repositories/whRequestRoundsRepo';
import { isoDate, nf, thDate, thTime } from '../utils/format';
import { BottomSheet } from './BottomSheet';
import { CountWalk } from './CountWalk';
import { Glyph, iconText } from './Glyph';

const plain = (label: string) => label.replace(/^\S+\s/, '');
const shelfOf = (m: Med) => (reqCountPlace(m) === 'floor' ? binDisplayAll(m) : m.binSub ?? '');
const NONE = new Map<string, never>();

/** The four requisitions, each in the order the work is done: check the room, put the app right, then send one sheet. The check never counts as a requisition;
 * the sheet that goes to the warehouse is issued once and can be printed again as it was. */
export function RequisitionDesk() {
  const { state, printRequisitionCheck, reprintRequisition } = useApp();
  const [walk, setWalk] = useState<{ cat: ReqCategory; ids: string[] } | null>(null);
  const [issue, setIssue] = useState<ReqCategory | null>(null);
  const now = Date.now();
  const info = requisitionRoundFor(isoDate(now)), due = Date.parse(info.current.iso + 'T00:00:00+07:00');
  // A count stands for 3 days, so the next round can be counted from 3 days before it — while this round's sheet is still the one shown as sent.
  const early = info.daysToNext <= 3 && !info.isDueToday;
  const cats = useMemo(() => REQ_CATEGORIES.map((c) => { const meds = requisitionMeds(state.meds, c.id); return { ...c, meds, todo: meds.filter((m) => !reqCountFresh(m, Date.now())) }; }), [state.meds]);
  const startWalk = (cat: ReqCategory) => {
    const c = cats.find((x) => x.id === cat)!;
    const ids = (c.todo.length ? c.todo : c.meds).slice().sort((a, b) => Number(reqCountPlace(a) === 'floor') - Number(reqCountPlace(b) === 'floor') || binCompare(shelfOf(a), shelfOf(b)) || a.name.localeCompare(b.name, 'th')).map((m) => m.id as string); // the substock room first, then the shelves, each as it is walked (the paper check sheet has the same order)
    setIssue(null); setWalk({ cat, ids });
  };
  return (
    <>
      <div className="rd" data-testid="requisition-desk">
        {cats.map((c) => {
          const at = state.whRoundPrintedByCat[c.id], done = !!at && at >= due, sheet = state.whRoundSheetByCat[c.id];
          const n = c.meds.length, ok = n - c.todo.length;
          return (
            <section key={c.id} className="rd-cat" data-done={done ? '1' : undefined} data-testid={'req-' + c.id} aria-label={'ใบขอเบิก' + plain(c.label)}>
              <div className="rd-top"><b>{iconText(c.label, 19)}</b>{done ? <em data-tone="ok">ส่งใบแล้ว {thDate(at)} {thTime(at)}</em> : <em>ยังไม่ออกใบรอบนี้</em>}</div>
              <div className="rd-bar" role="img" aria-label={'นับยืนยันแล้ว ' + ok + ' จาก ' + n}><i style={{ width: n ? (ok / n) * 100 + '%' : 0 }} /></div>
              <small>{n === 0 ? 'ยังไม่มียาในหมวดนี้' : ok === n ? 'นับยืนยันครบ ' + nf(n) + ' ตัวใน 3 วันนี้' : 'นับยืนยันแล้ว ' + nf(ok) + '/' + nf(n) + ' ตัวใน 3 วันนี้'}</small>
              {done ? (
                <div className="rd-act">
                  {sheet && <button type="button" className="btn-outline" onClick={() => reprintRequisition(sheet)}>พิมพ์ซ้ำใบเดิม</button>}
                  <button type="button" className="btn-outline" onClick={() => setIssue(c.id)}>ออกใบใหม่แทน</button>
                  {early && <button type="button" className="btn-outline" data-testid={'req-early-' + c.id} disabled={!n} onClick={() => startWalk(c.id)}>นับล่วงหน้ารอบ {thDate(Date.parse(info.next.iso + 'T12:00:00+07:00'))}</button>}
                  {early && <button type="button" className="btn-outline" disabled={!n} onClick={() => printRequisitionCheck(c.id)}>พิมพ์ใบตรวจนับ</button>}
                </div>
              ) : (
                <div className="rd-act">
                  <button type="button" className="btn-outline" data-testid={'req-count-' + c.id} disabled={!n} onClick={() => startWalk(c.id)}>1. นับในแอป</button>
                  <button type="button" className="btn-outline" disabled={!n} onClick={() => printRequisitionCheck(c.id)}>หรือพิมพ์ใบตรวจนับ</button>
                  <button type="button" className={n > 0 && ok === n ? 'btn-primary' : 'btn-outline'} data-testid={'req-issue-' + c.id} disabled={!n} onClick={() => setIssue(c.id)}>2. ออกใบส่งคลัง</button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <Signers />
      <PastSheets />
      <CountWalk ids={walk?.ids ?? null} shortages={NONE} forReq={walk ? plain(REQ_CATEGORIES.find((c) => c.id === walk.cat)!.label) : ''} onClose={() => setWalk(null)} onMore={null} />
      {issue && <IssueSheet key={issue} cat={issue} todo={cats.find((c) => c.id === issue)!.todo.length} onCount={() => startWalk(issue)} onClose={() => setIssue(null)} />}
    </>
  );
}

/** The last look before a sheet goes out: what was not counted, and which of the old sheet's drugs are already on their way. */
function IssueSheet({ cat, todo, onCount, onClose }: { cat: ReqCategory; todo: number; onCount: () => void; onClose: () => void }) {
  const { state, printWarehouseRequestByCategory, refreshWhRequested } = useApp();
  useEffect(() => { void refreshWhRequested(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- what is owed must be as of now, not the ten-minute-old copy
  const [coming, setComing] = useState<string[]>([]);
  const meds = requisitionMeds(state.meds, cat);
  const at = state.whRoundPrintedByCat[cat] ?? null;
  const owed = meds.filter((m) => !bulkOf(m)).flatMap((m) => { const l = state.whRequested[m.id]; const o = whOutstanding(l); return o > 0 ? [{ m, o }] : []; });
  // Whole boxes larger than Max: right for a slow mover, wrong when the box size was typed wrong. Only the person sending the sheet can tell.
  const big = meds.filter((m) => boxOverMax(m) && !bulkOf(m)).flatMap((m) => { const s = usesSubstock(m); const need = Math.max(0, (s ? m.parSub : m.parFloor) - (s ? subSupplyOf(m, subQty(state, m.id)) : m.floor)); return need > 0 ? [{ m, need, qty: orderQty(m, need) }] : []; });
  const label = plain(REQ_CATEGORIES.find((c) => c.id === cat)!.label);
  const reissue = !!at && at >= Date.parse(requisitionRoundFor(isoDate(Date.now())).current.iso + 'T00:00:00+07:00');
  const busy = !!state.busy['issueReq:' + cat];
  const go = async () => { if (await printWarehouseRequestByCategory(cat, { seen: at, coming })) onClose(); };
  return (
    <BottomSheet open onClose={onClose} title={'ออกใบขอเบิก — ' + label}>
      <div className="rd-issue" data-testid="issue-sheet">
        {reissue && <p className="ws-note" data-tone="red"><Glyph e="⚠️" size={18} /> <span>รอบนี้ออกใบ{label}ไปแล้วเมื่อ {thDate(at)} {thTime(at)} — ใบใหม่จะ<b>แทนใบนั้น</b> ต้องแจ้งคลังให้ทิ้งใบเดิม ถ้าแค่กระดาษหาย ใช้ “พิมพ์ซ้ำใบเดิม”</span></p>}
        {state.recvItems.length > 0 && <p className="ws-note" data-tone="amber"><Glyph e="📦" size={18} /> <span>ในใบรับมี {nf(state.recvItems.length)} รายการที่ยังไม่ได้กดรับเข้า — รับเข้าก่อน ไม่อย่างนั้นใบนี้จะขอเกิน</span></p>}
        {todo > 0
          ? <p className="ws-note" data-tone="amber"><Glyph e="🔢" size={18} /> <span>ยังไม่ได้นับยืนยัน <b>{nf(todo)} จาก {nf(meds.length)} ตัว</b> — ยอดที่ผิดทำให้ขอผิด <button type="button" onClick={onCount}>นับตัวที่เหลือ</button></span></p>
          : <p className="ws-note" data-tone="ok"><Glyph e="ok" size={18} /> <span>นับยืนยันครบ {nf(meds.length)} ตัวแล้ว</span></p>}
        {big.length > 0 && (
          <details className="ws-skip" data-testid="issue-bigbox">
            <summary>1 กล่องใหญ่กว่า Max {nf(big.length)} ตัว — ดูว่าขนาดกล่องถูกไหม</summary>
            {big.map(({ m, need, qty }) => <div key={m.id}><span>{m.name}</span><small>ขาด {nf(need)} · ขอ {nf(qty / m.packSize!)} กล่อง ({nf(qty)} {m.unit})</small></div>)}
            <p className="ws-sub">ยาใช้น้อยเป็นแบบนี้ได้ตามปกติ ถ้าขนาดกล่องผิด ให้แก้ที่หน้าจัดการรายการยาก่อนออกใบ</p>
          </details>
        )}
        {owed.length > 0 && (
          <>
            <p className="ws-h">ค้างจากใบก่อน {nf(owed.length)} ตัว</p>
            <p className="ws-sub">ใบใหม่แทนใบเก่าทั้งใบ แอปขอตามยอดที่ขาดจริงตอนนี้ — ติ๊กเฉพาะตัวที่<b>คลังยืนยันว่ากำลังส่งมา</b> แอปจะหักออกให้ ตัวอื่นไม่ต้องกดอะไร</p>
            <div className="rd-owed">
              {owed.map(({ m, o }) => (
                <label key={m.id}><input type="checkbox" checked={coming.includes(m.id)} onChange={(e) => setComing((c) => (e.target.checked ? [...c, m.id as string] : c.filter((x) => x !== m.id)))} />
                  <span><b>{m.name}</b><small>ค้าง {nf(o)} {m.unit} · คงเหลือ {nf(usesSubstock(m) ? subQty(state, m.id) : m.floor)}</small></span>{coming.includes(m.id) && <em>กำลังส่งมา</em>}</label>
              ))}
            </div>
          </>
        )}
        <button type="button" className="btn-primary ws-go" data-testid="issue-go" disabled={busy} onClick={() => void go()}>{busy ? 'กำลังบันทึก…' : todo > 0 ? 'ออกใบทั้งที่ยังนับไม่ครบ' : reissue ? 'ออกใบใหม่แทนใบเดิม' : 'ออกใบและพิมพ์'}</button>
      </div>
    </BottomSheet>
  );
}

/** The names printed under the four signature lines. Anyone can see them; an admin changes them when somebody else takes over. */
function Signers() {
  const { state, saveReqSigners } = useApp();
  const [draft, setDraft] = useState<ReqSigners | null>(null);
  const [busy, setBusy] = useState(false);
  const none = !REQ_SIGNERS.some(({ id }) => state.reqSigners[id]);
  const save = async () => { setBusy(true); if (await saveReqSigners(draft ?? {})) setDraft(null); setBusy(false); };
  return (
    <details className="ws-skip rd-past" data-testid="req-signers">
      <summary>ชื่อผู้ลงนามในใบขอเบิก{none ? ' — ยังไม่ได้ใส่' : ''}</summary>
      {draft ? (
        <form className="rd-sign" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {REQ_SIGNERS.map(({ id, role }) => <label key={id}><span>{role}</span><input value={draft[id] ?? ''} maxLength={80} placeholder="เว้นว่างได้" onChange={(e) => setDraft({ ...draft, [id]: e.target.value })} /></label>)}
          <p><button type="button" onClick={() => setDraft(null)}>ยกเลิก</button><button type="submit" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button></p>
        </form>
      ) : (
        <>
          {REQ_SIGNERS.map(({ id, role }) => <div key={id}><span>{role}</span><b>{state.reqSigners[id] ?? '—'}</b></div>)}
          {state.role === 'admin' ? <button type="button" onClick={() => setDraft({ ...state.reqSigners })}>แก้ชื่อ</button> : <p className="ws-sub">แก้ได้เฉพาะ Admin</p>}
        </>
      )}
    </details>
  );
}

/** Earlier sheets, read only when somebody opens the list. */
function PastSheets() {
  const { reprintRequisition } = useApp();
  const [rows, setRows] = useState<WhRequestSheet[] | null | 'err'>(null);
  const load = () => { fetchWhRequestSheets().then(setRows, () => setRows('err')); };
  return (
    <details className="ws-skip rd-past" onToggle={(e) => { if (e.currentTarget.open) load(); }}>
      <summary>ใบขอเบิกที่ผ่านมา</summary>
      {rows === null ? <p className="ws-sub">กำลังอ่าน…</p> : rows === 'err' ? <p className="ws-sub">อ่านไม่สำเร็จ — ปิดแล้วเปิดใหม่อีกครั้ง</p> : !rows.length ? <p className="ws-sub">ยังไม่มี — แอปเริ่มเก็บสำเนาตั้งแต่ใบถัดไป</p>
        : rows.map((s) => <div key={s.id}><span><b>{plain(REQ_CATEGORIES.find((c) => c.id === s.category)?.label ?? '')}</b> {thDate(s.printedAt)} {thTime(s.printedAt)} · {s.printedBy}{s.closedAt ? ' — ขอ ' + nf(s.asked ?? 0) + ' ได้ครบ ' + nf(s.full ?? 0) + ' ได้บางส่วน ' + nf(s.part ?? 0) + ' ไม่ได้ ' + nf(Math.max(0, (s.asked ?? 0) - (s.full ?? 0) - (s.part ?? 0))) : ' — ใบที่ใช้อยู่'}</span>{s.sheet ? <button type="button" onClick={() => reprintRequisition(s.id)}>พิมพ์ซ้ำ</button> : null}</div>)}
    </details>
  );
}

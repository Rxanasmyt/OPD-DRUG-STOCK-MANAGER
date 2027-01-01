import { MedText } from './SameName';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { boxOverMax, bulkOf, orderQty, subSupplyOf, reqCountFresh, requisitionMeds, subQty, whOutstanding, usesSubstock } from '../store/selectors';
import { REQ_CATEGORIES, REQ_SIGNERS, type ReqCategory, type ReqSigners } from '../data/reqCategories';
import type { MedId, WhRoundInfo } from '../types';
import { SENT_UNKNOWN, isRoundKey, requisitionRoundFor, roundKeyOf, roundLabel, sentLabel, shiftRound, type RoundKey } from '../utils/requisitionRounds';
import { fetchWhRequestSheets, periodOf, type WhRequestSheet } from '../store/repositories/whRequestRoundsRepo';
import { isoDate, nf, thDate, thTime } from '../utils/format';
import { BottomSheet } from './BottomSheet';
import { Glyph, iconText } from './Glyph';
import { IssuedRequisition, RequisitionPreview } from './RequisitionPaper';

const plain = (label: string) => label.replace(/^\S+\s/, '');

type SheetInfo = Pick<WhRoundInfo, 'printedAt' | 'printedBy' | 'period' | 'sheetId' | 'sentOn' | 'sentBy' | 'editedAt' | 'editedBy'> & { category: ReqCategory; /** drugs of it that have come; null for a sheet that has been replaced */ got: number | null };
const nameOf = (cat: ReqCategory) => plain(REQ_CATEGORIES.find((c) => c.id === cat)!.label);
const pill = (r: Pick<WhRoundInfo, 'sentOn'>): [string, string] => (r.sentOn === undefined ? ['wait', 'พิมพ์แล้ว ยังไม่ส่ง'] : r.sentOn === SENT_UNKNOWN ? ['none', 'พิมพ์แล้ว ไม่ทราบวันส่ง'] : ['ok', 'ส่งคลังแล้ว']);

/** The four requisitions, each in the order the work is done: check the room, put the app right, print one sheet, hand it over. The check never counts as a
 * requisition; the sheet is issued once and can be printed again as it was. The month and round it belongs to, the day it was printed and the day it was handed
 * over are three separate things and are shown as such. */
export function RequisitionDesk() {
  const { state, goReqCount, printRequisitionCheck, editRequisitions, goReceiveTracker } = useApp();
  const [issue, setIssue] = useState<ReqCategory | null>(null);
  const [edit, setEdit] = useState<SheetInfo | null>(null), [look, setLook] = useState<string | null>(null);
  const now = Date.now();
  const info = requisitionRoundFor(isoDate(now)), key = roundKeyOf(info.current);
  // A count stands for 3 days, so the next round can be counted from 3 days before it — while this round's sheet is still the one shown.
  const early = info.daysToNext <= 3 && !info.isDueToday;
  const cats = useMemo(() => REQ_CATEGORIES.map((c) => { const meds = requisitionMeds(state.meds, c.id); return { ...c, meds, todo: meds.filter((m) => !reqCountFresh(m, Date.now())) }; }), [state.meds]);
  const sheetOf = (cat: ReqCategory): SheetInfo | null => { const r = state.whRounds[cat]; return r ? { ...r, category: cat, got: r.full + r.part } : null; };
  const unsent = REQ_CATEGORIES.map((c) => sheetOf(c.id)).filter((r): r is SheetInfo => !!r && r.period >= key && r.sentOn === undefined);
  const saving = !!state.busy['editReq'], sentToday = (rows: SheetInfo[]) => void editRequisitions(rows, { sentOn: isoDate(Date.now()) });
  return (
    <>
      {unsent.length > 1 && (
        <div className="rd-all" data-testid="req-unsent">
          <span>พิมพ์แล้ว <b>{nf(unsent.length)} ใบ</b> ยังไม่บันทึกวันส่งคลัง</span>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => sentToday(unsent)}>{saving ? 'กำลังบันทึก…' : 'ส่งคลังแล้ววันนี้ ทั้ง ' + nf(unsent.length) + ' ใบ'}</button>
        </div>
      )}
      <div className="rd" data-testid="requisition-desk">
        {cats.map((c) => {
          const sheet = sheetOf(c.id), done = !!sheet && sheet.period >= key;
          const round = state.whRounds[c.id], short = round ? round.asked - round.full : 0;
          const n = c.meds.length, ok = n - c.todo.length, [tone, badge] = done ? pill(sheet) : ['none', 'ยังไม่พิมพ์'];
          const fix = (what: string) => <button type="button" className="rd-fix" aria-label={'แก้' + what + ' ใบ' + plain(c.label)} onClick={() => setEdit(sheet)}>แก้</button>;
          return (
            <section key={c.id} className="rd-cat" data-done={done ? '1' : undefined} data-testid={'req-' + c.id} aria-label={'ใบขอเบิก' + plain(c.label)}>
              <div className="rd-top"><b>{iconText(c.label, 19)}</b><em data-tone={tone}>{badge}</em></div>
              <dl className="rd-facts">
                <div><dt>รอบ</dt><dd>{roundLabel(done ? sheet.period : key)}{done && fix('รอบ')}</dd></div>
                <div><dt>พิมพ์</dt><dd>{done ? thDate(sheet.printedAt) + ' ' + thTime(sheet.printedAt) + (sheet.printedBy ? ' · ' + sheet.printedBy : '') : '—'}</dd></div>
                {done && <div><dt>ส่งคลัง</dt><dd>{sentLabel(sheet.sentOn)}{fix('วันส่งคลัง')}</dd></div>}
                {!done && sheet && <div><dt>ใบก่อน</dt><dd>{roundLabel(sheet.period)} · {sheet.sentOn && sheet.sentOn !== SENT_UNKNOWN ? 'ส่ง ' + sentLabel(sheet.sentOn) : sheet.sentOn ? 'ไม่ทราบวันส่ง' : 'ยังไม่บันทึกวันส่ง'}{fix('ใบก่อน')}</dd></div>}
                {round && round.asked > 0 && <div data-testid={'req-got-' + c.id}><dt>{done ? 'ได้รับ' : 'ใบก่อนได้รับ'}</dt><dd>ครบ {nf(round.full)}/{nf(round.asked)} ตัว{short > 0 ? <button type="button" className="rd-fix" aria-label={'ดูยาที่ยังไม่ครบ ใบ' + plain(c.label)} onClick={() => goReceiveTracker(`cat:${c.id}`)}>ดูที่ไม่ครบ {nf(short)}</button> : <span className="rd-ok"><Glyph e="ok" size={16} /></span>}</dd></div>}
              </dl>
              {done && round && round.asked > 0 && <div className="rd-got" role="img" aria-label={'ครบ ' + round.full + ' บางส่วน ' + round.part + ' ยังไม่มา ' + (short - round.part)}><i data-k="full" style={{ flexGrow: round.full }} /><i data-k="part" style={{ flexGrow: round.part }} /><i style={{ flexGrow: short - round.part }} /></div>}
              {(!done || early) && <>
                <div className="rd-bar" role="img" aria-label={'นับยืนยันแล้ว ' + ok + ' จาก ' + n}><i style={{ width: n ? (ok / n) * 100 + '%' : 0 }} /></div>
                <small>{n === 0 ? 'ยังไม่มียาในหมวดนี้' : done ? 'นับเพื่อรอบถัดไปแล้ว ' + nf(ok) + '/' + nf(n) + ' ตัว' : ok === n ? 'นับยืนยันครบ ' + nf(n) + ' ตัวใน 3 วันนี้' : 'นับยืนยันแล้ว ' + nf(ok) + '/' + nf(n) + ' ตัวใน 3 วันนี้'}</small>
              </>}
              {done ? (
                <div className="rd-act">
                  {sheet.sentOn === undefined && <button type="button" className="btn-primary" data-testid={'req-sent-' + c.id} disabled={saving} onClick={() => sentToday([sheet])}>ส่งคลังแล้ววันนี้</button>}
                  {sheet.sheetId && <button type="button" className="btn-outline" data-testid={'req-look-' + c.id} onClick={() => setLook(sheet.sheetId!)}>ดูใบ / พิมพ์ซ้ำ</button>}
                  {early && sheet.period === key && <button type="button" className="btn-outline" data-testid={'req-early-' + c.id} disabled={!n} onClick={() => goReqCount(c.id)}>นับล่วงหน้ารอบ {thDate(Date.parse(info.next.iso + 'T12:00:00+07:00'))}</button>}
                  {early && sheet.period === key && <button type="button" className="btn-outline" disabled={!n} onClick={() => printRequisitionCheck(c.id)}>พิมพ์ใบตรวจนับ</button>}
                </div>
              ) : (
                <div className="rd-act">
                  <button type="button" className="btn-outline" data-testid={'req-count-' + c.id} disabled={!n} onClick={() => goReqCount(c.id)}>1. นับในแอป</button>
                  <button type="button" className="btn-outline" disabled={!n} onClick={() => printRequisitionCheck(c.id)}>หรือพิมพ์ใบตรวจนับ</button>
                  <button type="button" className={n > 0 && ok === n ? 'btn-primary' : 'btn-outline'} data-testid={'req-issue-' + c.id} disabled={!n} onClick={() => setIssue(c.id)}>2. ออกใบขอเบิก</button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <Signers />
      <PastSheets onEdit={setEdit} onLook={setLook} />
      {issue && <IssueSheet key={issue} cat={issue} todo={cats.find((c) => c.id === issue)!.todo.length} onCount={(med) => goReqCount(issue, med as MedId | undefined)} onClose={() => setIssue(null)} />}
      {look && <IssuedRequisition key={look} sheetId={look} onClose={() => setLook(null)} />}
      {edit && <EditSheet key={edit.category + edit.printedAt} sheet={edit} onReissue={() => { setEdit(null); setIssue(edit.category); }} onClose={() => setEdit(null)} />}
    </>
  );
}

/** Month and round of a sheet. The calendar's answer is chosen already; the neighbour most likely to be meant is one tap away, any other is in the list. */
function RoundPick({ value, onChange, min }: { value: RoundKey; onChange: (k: RoundKey) => void; /** nothing before this one: a sheet replaces the one it follows */ min?: RoundKey | undefined }) {
  const info = requisitionRoundFor(isoDate(Date.now())), key = roundKeyOf(info.current);
  const [first] = useState(value);
  const near = info.daysToNext <= 7 ? [shiftRound(key, 1), key, shiftRound(key, -1)] : [key, shiftRound(key, -1), shiftRound(key, 1)];
  const chips = [first, ...near.filter((k) => k !== first && (!min || k >= min)).slice(0, 1)];
  const rest = Array.from({ length: 12 }, (_, i) => shiftRound(key, 2 - i)).filter((k) => !min || k >= min);
  if (!rest.includes(value)) rest.push(value);
  return (
    <div className="rd-pick" data-testid="round-pick">
      <b>ใบนี้เป็นของรอบไหน</b>
      <div role="group" aria-label="รอบของใบขอเบิก">
        {chips.map((k) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{roundLabel(k).replace('ที่ ', ' ')}</button>)}
        <select aria-label="รอบอื่น" value={chips.includes(value) ? '' : value} data-on={chips.includes(value) ? undefined : '1'} onChange={(e) => { if (isRoundKey(e.target.value)) onChange(e.target.value); }}>
          <option value="">รอบอื่น</option>
          {rest.filter((k) => !chips.includes(k)).map((k) => <option key={k} value={k}>{roundLabel(k)}</option>)}
        </select>
      </div>
      <small>{value === key ? 'ตรงกับรอบตามปฏิทินวันนี้' : 'รอบตามปฏิทินวันนี้คือ ' + roundLabel(key) + ' — ใบนี้บันทึกเป็น' + (value > key ? 'รอบล่วงหน้า' : 'รอบที่ผ่านมา')}</small>
    </div>
  );
}

/** Puts right what the app cannot know by itself: which round a sheet was for, and the day it reached the warehouse. The day it was printed is a fact and stays. */
function EditSheet({ sheet, onReissue, onClose }: { sheet: SheetInfo; onReissue: () => void; onClose: () => void }) {
  const { state, editRequisitions, voidRequisition } = useApp();
  const [period, setPeriod] = useState(sheet.period);
  const [sent, setSent] = useState<string | null>(sheet.sentOn ?? null);
  const [kill, setKill] = useState(false);
  const today = isoDate(Date.now()), day = sent && sent !== SENT_UNKNOWN ? sent : '';
  const busy = !!state.busy['editReq'] || !!state.busy['voidReq'];
  const moved = period !== sheet.period, resent = sent !== (sheet.sentOn ?? null);
  const save = async () => { if (await editRequisitions([sheet], { ...(moved ? { period } : {}), ...(resent ? { sentOn: sent } : {}) })) onClose(); };
  return (
    <BottomSheet open onClose={onClose} title={'แก้ใบขอเบิก — ' + nameOf(sheet.category)}>
      <div className="rd-issue" data-testid="req-edit">
        <p className="ws-sub">พิมพ์เมื่อ <b>{thDate(sheet.printedAt)} {thTime(sheet.printedAt)}</b>{sheet.printedBy && ' โดย ' + sheet.printedBy} (แอปบันทึกเอง แก้ไม่ได้)</p>
        <RoundPick value={period} onChange={setPeriod} />
        <div className="rd-pick">
          <b>ส่งใบให้คลังวันไหน</b>
          <div role="group" aria-label="วันที่ส่งคลัง">
            <button type="button" aria-pressed={sent === today} onClick={() => setSent(today)}>วันนี้</button>
            <button type="button" aria-pressed={sent === SENT_UNKNOWN} onClick={() => setSent(SENT_UNKNOWN)}>ไม่ทราบวันส่ง</button>
            <button type="button" aria-pressed={sent === null} onClick={() => setSent(null)}>ยังไม่ส่ง</button>
          </div>
          <label><span>หรือเลือกวันที่</span><input type="date" max={today} value={day} onChange={(e) => { if (e.target.value && e.target.value <= today) setSent(e.target.value); }} /></label>
          <small>{day ? 'แอปนับกำหนดส่งของจาก ' + sentLabel(day) : sent === SENT_UNKNOWN ? 'ยาในใบนี้ยังค้างส่ง แต่จะไม่ขึ้นว่าเกินกำหนด' : 'ระหว่างนี้แอปนับกำหนดส่งของจากวันพิมพ์'}</small>
        </div>
        {sheet.editedAt && <p className="ws-sub">แก้ล่าสุด {thDate(sheet.editedAt)} {thTime(sheet.editedAt)}{sheet.editedBy && ' โดย ' + sheet.editedBy}</p>}
        {sheet.got !== null && (kill ? (
          <div className="ws-note rd-kill" data-tone="red" data-testid="req-void">
            <Glyph e="⚠️" size={18} />
            <span>ยกเลิกเมื่อ<b>พิมพ์ผิดหรือไม่ได้ส่งคลัง</b>เท่านั้น — ยาในใบนี้จะไม่ค้างส่งอีก ถ้าใบนี้เคยแทนใบก่อนหน้า แอปจะกลับไปใช้ใบนั้น{sheet.got > 0 && <> · <b>รับของตามใบนี้แล้ว {nf(sheet.got)} ตัว</b> ถ้าคลังได้ใบนี้ไปแล้ว ไม่ต้องยกเลิก</>}
              <button type="button" disabled={busy} data-testid="req-void-go" onClick={() => { void voidRequisition(sheet).then((ok) => { if (ok) onClose(); }); }}>{state.busy['voidReq'] ? 'กำลังยกเลิก…' : 'ยืนยันยกเลิกใบนี้'}</button></span>
          </div>
        ) : (
          <div className="rd-act rd-more">
            <button type="button" className="btn-outline" onClick={onReissue}>ออกใบใหม่แทน</button>
            <button type="button" className="btn-outline" data-tone="red" onClick={() => setKill(true)}>ยกเลิกใบนี้</button>
          </div>
        ))}
        <button type="button" className="btn-primary ws-go" data-testid="req-edit-save" disabled={busy || (!moved && !resent)} onClick={() => void save()}>{state.busy['editReq'] ? 'กำลังบันทึก…' : 'บันทึก'}</button>
      </div>
    </BottomSheet>
  );
}

/** The last look before a sheet goes out: what was not counted, and which of the old sheet's drugs are already on their way. */
/** What was chosen on the issue sheet before going to count, for when the same sheet is opened again: a tick that is lost asks the warehouse twice for what is on its way. */
let heldIssue: { cat: ReqCategory; at: number | null; coming: string[]; period: RoundKey } | null = null;

function IssueSheet({ cat, todo, onCount, onClose }: { cat: ReqCategory; todo: number; onCount: (med?: string) => void; onClose: () => void }) {
  const { state, printWarehouseRequestByCategory, refreshWhRequested } = useApp();
  useEffect(() => { void refreshWhRequested(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- what is owed must be as of now, not the ten-minute-old copy
  const [held] = useState(() => (heldIssue?.cat === cat && heldIssue.at === (state.whRounds[cat]?.printedAt ?? null) ? heldIssue : null));
  const [coming, setComing] = useState<string[]>(held?.coming ?? []), [look, setLook] = useState(false);
  const meds = requisitionMeds(state.meds, cat);
  const cur = state.whRounds[cat], at = cur?.printedAt ?? null;
  const key = roundKeyOf(requisitionRoundFor(isoDate(Date.now())).current);
  const [period, setPeriod] = useState<RoundKey>(held?.period ?? (cur && cur.period > key ? cur.period : key));
  const owed = meds.filter((m) => !bulkOf(m)).flatMap((m) => { const l = state.whRequested[m.id]; const o = whOutstanding(l); return o > 0 ? [{ m, o }] : []; });
  // Whole boxes larger than Max: right for a slow mover, wrong when the box size was typed wrong. Only the person sending the sheet can tell.
  const big = meds.filter((m) => boxOverMax(m) && !bulkOf(m)).flatMap((m) => { const s = usesSubstock(m); const need = Math.max(0, (s ? m.parSub : m.parFloor) - (s ? subSupplyOf(m, subQty(state, m.id)) : m.floor)); return need > 0 ? [{ m, need, qty: orderQty(m, need) }] : []; });
  const label = plain(REQ_CATEGORIES.find((c) => c.id === cat)!.label);
  const reissue = !!cur && cur.period === period;
  const busy = !!state.busy['issueReq:' + cat];
  const toCount = (med?: string) => { heldIssue = { cat, at, coming, period }; onCount(med); };
  useEffect(() => { heldIssue = null; }, []);
  const go = async () => { if (await printWarehouseRequestByCategory(cat, { seen: at, coming, period })) onClose(); };
  const warn = reissue && at && <p className="ws-note" data-tone="red"><Glyph e="⚠️" size={18} /> <span>{roundLabel(period).replace(' · ', ' ')} ออกใบ{label}ไปแล้วเมื่อ {thDate(at)} {thTime(at)} — ใบใหม่จะ<b>แทนใบนั้น</b> ต้องแจ้งคลังให้ทิ้งใบเดิม ถ้าแค่กระดาษหาย ใช้ “ดูใบ / พิมพ์ซ้ำ”</span></p>;
  const goButton = <button type="button" className="btn-primary ws-go" data-testid="issue-go" disabled={busy} onClick={() => void go()}>{busy ? 'กำลังบันทึก…' : todo > 0 ? 'ออกใบทั้งที่ยังนับไม่ครบ' : reissue ? 'ออกใบใหม่แทนใบเดิม' : 'ออกใบและพิมพ์'}</button>;
  if (look) return <RequisitionPreview cat={cat} coming={coming} period={period} warn={warn} onCount={toCount} onBack={() => setLook(false)}><button type="button" className="btn-outline" onClick={() => setLook(false)}>กลับ</button>{goButton}</RequisitionPreview>;
  return (
    <BottomSheet open onClose={onClose} title={'ออกใบขอเบิก — ' + label}>
      <div className="rd-issue" data-testid="issue-sheet">
        <RoundPick value={period} onChange={setPeriod} min={cur?.period} />
        <p className="rd-day"><span>วันที่พิมพ์</span><b>{thDate(Date.now())} {thTime(Date.now())} (บันทึกให้เอง)</b></p>
        {warn}
        {state.recvItems.length > 0 && <p className="ws-note" data-tone="amber"><Glyph e="📦" size={18} /> <span>ในใบรับมี {nf(state.recvItems.length)} รายการที่ยังไม่ได้กดรับเข้า — รับเข้าก่อน ไม่อย่างนั้นใบนี้จะขอเกิน</span></p>}
        {todo > 0
          ? <p className="ws-note" data-tone="amber"><Glyph e="🔢" size={18} /> <span>ยังไม่ได้นับยืนยัน <b>{nf(todo)} จาก {nf(meds.length)} ตัว</b> — ยอดที่ผิดทำให้ขอผิด <button type="button" onClick={() => toCount()}>นับตัวที่เหลือ</button></span></p>
          : <p className="ws-note" data-tone="ok"><Glyph e="ok" size={18} /> <span>นับยืนยันครบ {nf(meds.length)} ตัวแล้ว</span></p>}
        {big.length > 0 && (
          <details className="ws-skip" data-testid="issue-bigbox">
            <summary>1 กล่องใหญ่กว่า Max {nf(big.length)} ตัว — ดูว่าขนาดกล่องถูกไหม</summary>
            {big.map(({ m, need, qty }) => <div key={m.id}><span><MedText m={m} /></span><small>ขาด {nf(need)} · ขอ {nf(qty / m.packSize!)} กล่อง ({nf(qty)} {m.unit})</small></div>)}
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
                  <span><b><MedText m={m} /></b><small>ค้าง {nf(o)} {m.unit} · คงเหลือ {nf(usesSubstock(m) ? subQty(state, m.id) : m.floor)}</small></span>{coming.includes(m.id) && <em>กำลังส่งมา</em>}</label>
              ))}
            </div>
          </>
        )}
        <div className="rqp-foot"><button type="button" className="btn-outline" data-testid="issue-look" onClick={() => setLook(true)}>ดูใบก่อนออก</button>{goButton}</div>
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

/** Every sheet by month and round, read only when somebody opens the list. */
function PastSheets({ onEdit, onLook }: { onEdit: (s: SheetInfo) => void; onLook: (sheetId: string) => void }) {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<WhRequestSheet[] | null | 'err'>(null);
  useEffect(() => { if (!open) return; let on = true; fetchWhRequestSheets().then((r) => { if (on) setRows(r); }, () => { if (on) setRows('err'); }); return () => { on = false; }; }, [open, state.whRounds]); // again after a sheet was issued, corrected or called off
  const groups = useMemo(() => {
    const by = new Map<RoundKey, WhRequestSheet[]>();
    for (const s of Array.isArray(rows) ? rows : []) { const k = periodOf(s); by.set(k, [...(by.get(k) ?? []), s]); }
    const at = (s: WhRequestSheet) => REQ_CATEGORIES.findIndex((c) => c.id === s.category);
    return [...by].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, l]) => [k, l.sort((a, b) => at(a) - at(b) || b.printedAt - a.printedAt)] as const);
  }, [rows]);
  return (
    <details className="ws-skip rd-past" data-testid="req-past" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>ใบขอเบิกที่ผ่านมา</summary>
      {rows === null ? <p className="ws-sub">กำลังอ่าน…</p> : rows === 'err' ? <p className="ws-sub">อ่านไม่สำเร็จ — ปิดแล้วเปิดใหม่อีกครั้ง</p> : !rows.length ? <p className="ws-sub">ยังไม่มี — แอปเริ่มเก็บสำเนาตั้งแต่ใบถัดไป</p>
        : groups.map(([k, list]) => (
          <section key={k} aria-label={roundLabel(k)}>
            <h4>{roundLabel(k)}</h4>
            {list.map((s) => {
              const cur = state.whRounds[s.category], now = cur?.printedAt === s.printedAt ? cur : null, t = now ?? s;
              const asked = t.asked ?? 0, full = t.full ?? 0, part = t.part ?? 0;
              return (
                <div key={s.id} data-void={s.voidedAt ? '1' : undefined}>
                  <span><b>{nameOf(s.category)}</b> พิมพ์ {thDate(s.printedAt)} {thTime(s.printedAt)}{s.printedBy && ' · ' + s.printedBy}
                    <small>{s.voidedAt ? 'ยกเลิกแล้ว ' + thDate(s.voidedAt) + (s.voidedBy ? ' โดย ' + s.voidedBy : '')
                      : (s.sentOn === undefined ? 'ยังไม่บันทึกวันส่ง' : s.sentOn === SENT_UNKNOWN ? 'ไม่ทราบวันส่ง' : 'ส่งคลัง ' + sentLabel(s.sentOn))
                        + (now || s.closedAt ? ' · ขอ ' + nf(asked) + ' ได้ครบ ' + nf(full) + (part ? ' ได้บางส่วน ' + nf(part) : '') + ' ' + (now ? 'ยังไม่มา ' : 'ไม่ได้ ') + nf(Math.max(0, asked - full - part)) : '')}</small></span>
                  <p>
                    {!s.voidedAt && <button type="button" aria-label={'แก้ใบ' + nameOf(s.category) + ' ' + roundLabel(k)} onClick={() => onEdit({ ...s, period: k, sheetId: s.id, got: now ? full + part : null })}>แก้</button>}
                    {s.sheet && !s.voidedAt && <button type="button" aria-label={'ดูใบ' + nameOf(s.category) + ' ' + roundLabel(k)} onClick={() => onLook(s.id)}>ดูใบ / พิมพ์ซ้ำ</button>}
                  </p>
                </div>
              );
            })}
          </section>
        ))}
    </details>
  );
}

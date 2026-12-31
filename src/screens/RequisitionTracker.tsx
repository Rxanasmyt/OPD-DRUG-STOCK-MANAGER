import { useEffect, useMemo, useRef, useState } from 'react';
import { readDraft, writeDraft } from '../utils/draft';
import { useApp } from '../store/AppContext';
import { Glyph } from '../components/Glyph';
import { NearSpelling } from '../components/SearchNotes';
import { MedNameBar } from '../components/MedNameBar';
import { REQ_CATEGORIES } from '../data/reqCategories';
import { BoxQty } from '../components/BoxQty';
import { boxSum } from '../utils/boxQty';
import { ExpiryPicker } from '../components/ExpiryPicker';
import { bulkOf, expiryMatters, isDeliveryOverdue, reqCategoryOf, requisitionCodeOf, sheetOrderOf, usesSubstock, whOutstanding, whSince } from '../store/selectors';
import type { WhRequestLine } from '../store/selectors';
import type { Med } from '../types';
import { nf, parseIntSafe, thDate } from '../utils/format';
import { drugSearch } from '../utils/drugSearch';
import { printDeliveryChase } from '../utils/print';
import { SENT_UNKNOWN, roundLabel, sentLabel } from '../utils/requisitionRounds';

const plain = (label: string) => label.replace(/^\S+\s/, '');
const DAY = 86400000;

/** "ค้างส่งจากคลัง": what the current requisitions asked for and the warehouse has not sent. Its slip says what came, never what did not, so this is where that is
 * read and where the chase sheet is printed. Goods are normally booked by attaching the slip file; typing them drug by drug is kept behind a button for a delivery
 * that comes with paper only. Shows nothing once everything has arrived. */
export function RequisitionTracker({ leadDays }: { leadDays: number }) {
  const { state, sub, addRecvMany, toast, userName, goReceiveTracker } = useApp();
  const [open, setOpen] = useState(state.recvTrackerStart !== null || !!readDraft('rq', state.myUid));
  const [typing, setTyping] = useState(() => state.recvTrackerStart === 'paper' || !!readDraft('rq', state.myUid));
  const [cat, setCat] = useState<string>('all');
  const [only, setOnly] = useState<'owed' | 'overdue'>(state.recvTrackerStart === 'overdue' ? 'overdue' : 'owed');
  const [q, setQ] = useState('');
  const [max, setMax] = useState(40);
  const [got, setGot] = useState<Record<string, { qty: string; lot: string; exp: string; more?: boolean }>>(() => readDraft('rq', state.myUid) ?? {});
  useEffect(() => { writeDraft('rq', state.myUid, Object.values(got).some((v) => v.qty) ? got : null); }, [got, state.myUid]);
  const box = useRef<HTMLElement>(null);
  useEffect(() => { if (state.recvTrackerStart) { goReceiveTracker(null); window.setTimeout(() => box.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 350); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => state.meds.flatMap((m) => {
    const line = state.whRequested[m.id];
    const c = reqCategoryOf(m);
    return m.active && line && line.qty > 0 && c ? [{ m, line, cat: c as string, owed: whOutstanding(line), overdue: isDeliveryOverdue(line, Date.now(), leadDays) }] : [];
  }).sort((a, b) => REQ_CATEGORIES.findIndex((x) => x.id === a.cat) - REQ_CATEGORIES.findIndex((x) => x.id === b.cat)
    || (sheetOrderOf(a.m) ?? 9999) - (sheetOrderOf(b.m) ?? 9999) || a.m.name.localeCompare(b.m.name, 'th')), [state.meds, state.whRequested, leadDays]);
  const search = useMemo(() => drugSearch(all.map((r) => r.m), q), [all, q]);
  const owed = all.filter((r) => r.owed > 0);
  if (!owed.length) return null;

  const overdue = owed.filter((r) => r.overdue);
  const owing = REQ_CATEGORIES.filter((c) => state.whRounds[c.id] && owed.some((r) => r.cat === c.id));
  const noDay = owing.filter((c) => state.whRounds[c.id]!.sentOn === SENT_UNKNOWN), byPrint = owing.filter((c) => state.whRounds[c.id]!.sentOn === undefined);
  const doneN = all.length - owed.length;
  const list = (only === 'overdue' ? overdue : owed).filter((r) => (cat === 'all' || r.cat === cat) && search.has(r.m));
  const inCart = new Map<string, number>();
  for (const it of state.recvItems) inCart.set(it.medId, (inCart.get(it.medId) ?? 0) + it.qty);
  const typed = Object.entries(got).filter(([, v]) => parseIntSafe(v.qty) > 0);
  const set = (id: string, patch: Partial<{ qty: string; lot: string; exp: string; more: boolean }>) => setGot((g) => ({ ...g, [id]: { ...(g[id] ?? { qty: '', lot: '', exp: '' }), ...patch } }));
  const add = async () => {
    const ok = await addRecvMany(typed.map(([medId, v]) => ({ medId, qty: parseIntSafe(v.qty), lotNo: v.lot.trim() || undefined, exp: v.exp ? new Date(v.exp).getTime() : undefined })));
    if (ok) { setGot({}); setTyping(false); }
  };
  const print = () => {
    if (!printDeliveryChase(list.map(({ m, line, owed: o }) => ({ code: requisitionCodeOf(m), name: m.name, unit: m.unit, asked: line.qty, received: line.received, owed: o, left: usesSubstock(m) ? sub(m.id) : m.floor, date: line.sentOn === SENT_UNKNOWN ? 'ไม่ทราบ' : thDate(whSince(line)) })), { printedBy: userName() }))
      toast('เปิดหน้าพิมพ์ไม่ได้ — อนุญาตป๊อปอัปของเว็บนี้ในเบราว์เซอร์แล้วลองใหม่');
  };

  return (
    <section ref={box} className="card rq" data-testid="requisition-tracker" data-late={overdue.length ? '1' : undefined}>
      <button type="button" className="rq-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Glyph e="🚚" size={22} />
        <span className="rq-txt"><b>ค้างส่งจากคลัง {nf(owed.length)} ตัว</b>{overdue.length > 0 && <em className="rq-late">เกินกำหนด {nf(overdue.length)}</em>}</span>
        <span className="rq-chev" aria-hidden="true">⌄</span>
      </button>
      {open && (
        <div className="rq-body">
          <div className="rq-cats">
            {[{ id: 'all', label: 'ทุกหมวด' }, ...REQ_CATEGORIES.map((c) => ({ id: c.id as string, label: plain(c.label) }))].map((c) => {
              const rows = c.id === 'all' ? all : all.filter((r) => r.cat === c.id);
              if (!rows.length) return null;
              const left = rows.filter((r) => r.owed > 0).length;
              return (
                <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => { setCat(c.id); setMax(40); }}>
                  <b>{c.label}</b><small>ค้าง {nf(left)}/{nf(rows.length)}{c.id !== 'all' && rows[0]!.line.sentOn !== SENT_UNKNOWN ? ' · ' + nf(Math.max(0, Math.floor((Date.now() - whSince(rows[0]!.line)) / DAY))) + ' วัน' : ''}</small>{c.id !== 'all' && state.whRounds[c.id] && <small>{roundLabel(state.whRounds[c.id]!.period)}</small>}
                  <i style={{ width: Math.round(((rows.length - left) / rows.length) * 100) + '%' }} />
                </button>
              );
            })}
          </div>
          <div className="rq-tools">
            <input value={q} onChange={(e) => { setQ(e.target.value); setMax(40); }} placeholder="ค้นหาในใบเบิก" aria-label="ค้นหายาในใบเบิก" />
            {overdue.length > 0 && <button type="button" className="chip" aria-pressed={only === 'overdue'} onClick={() => setOnly((o) => (o === 'overdue' ? 'owed' : 'overdue'))}>เกินกำหนด ({nf(overdue.length)})</button>}
            <button type="button" className="chip" onClick={print} disabled={!list.length}><Glyph e="printer" size={16} /> พิมพ์ใบตามของ</button>
            <button type="button" className="chip" data-k="type" data-testid="rq-typing" aria-pressed={typing} onClick={() => setTyping((t) => !t)}>{typing ? 'กลับไปดูอย่างเดียว' : 'ไม่มีไฟล์ — รับตามใบกระดาษ'}</button>
          </div>
          {noDay.length > 0 && <p className="rq-hint" data-testid="rq-noday"><b>{noDay.map((c) => plain(c.label)).join(' ')}</b>: ไม่ทราบวันส่งใบ จึงไม่นับว่าเกินกำหนด — รู้วันเมื่อไร กด “แก้” ที่ใบขอเบิกด้านบน</p>}
          {byPrint.length > 0 && <p className="rq-hint" data-testid="rq-byprint"><b>{byPrint.map((c) => plain(c.label)).join(' ')}</b>: ยังไม่บันทึกวันส่งคลัง ตอนนี้นับกำหนดจากวันพิมพ์</p>}
          <NearSpelling show={search.fuzzy && list.length > 0} q={q} />
          {typing
            ? <p className="rq-hint">เรียงตามใบเบิกกระดาษ — ใส่<b>จำนวนกล่อง</b>ที่ได้รับจริง (มีเศษใส่ช่องถัดไป) แล้วกด “เพิ่มลงใบรับ” ครั้งเดียว ตัวที่ยังไม่มาเว้นว่างไว้</p>
            : <p className="rq-hint">ขอ {nf(all.length)} ตัว ได้ครบแล้ว {nf(doneN)} — แนบไฟล์ใบเบิกด้านบน แอปหักยอดค้างให้เอง</p>}
          <div className="rq-list">
            {list.slice(0, max).map((r) => <Row key={r.m.id} r={r} typing={typing} left={usesSubstock(r.m) ? sub(r.m.id) : r.m.floor} cart={inCart.get(r.m.id) ?? 0} v={got[r.m.id]} set={set} />)}
            {!list.length && <div className="rq-none">ไม่มียาที่ค้างในเงื่อนไขนี้</div>}
          </div>
          {list.length > max && <button type="button" className="btn-outline rq-more" onClick={() => setMax((n) => n + 60)}>แสดงเพิ่ม (เหลืออีก {nf(list.length - max)})</button>}
          {typing && typed.length > 0 && (
            <div className="rq-bar">
              <span>กรอกแล้ว <b>{nf(typed.length)}</b> ตัว</span>
              <button type="button" className="btn-outline" onClick={() => setGot({})}>ล้าง</button>
              <button type="button" className="btn-primary" onClick={() => void add()}>เพิ่มลงใบรับ</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Row({ r, left, cart, v, set, typing }: {
  typing: boolean;
  r: { m: Med; line: WhRequestLine; owed: number; overdue: boolean }; left: number; cart: number;
  v: { qty: string; lot: string; exp: string; more?: boolean } | undefined; set: (id: string, patch: Partial<{ qty: string; lot: string; exp: string; more: boolean }>) => void;
}) {
  const { m, line, owed } = r;
  const n = parseIntSafe(v?.qty ?? '');
  const label = m.name;
  return (
    <div className="rq-row" data-on={typing && n > 0 ? '1' : undefined} data-late={r.overdue ? '1' : undefined}>
      <div className="rq-main">
        <MedNameBar name={m.name} code={m.code} />
        <div className="rq-nums">ขอ {nf(line.qty)}{line.received > 0 && <> · ได้ {nf(line.received)}</>} · <b>ค้าง {nf(owed)}</b> {m.unit}{typing && !bulkOf(m) && boxSum(owed, m.packSize) ? ' (' + boxSum(owed, m.packSize) + ')' : ''} · คงเหลือ {nf(left)}{!typing && ' · ' + (line.sentOn === undefined ? 'พิมพ์ใบ ' + thDate(line.printedAt) : line.sentOn === SENT_UNKNOWN ? 'ไม่ทราบวันส่งใบ' : 'ส่งใบ ' + sentLabel(line.sentOn))}</div>
        {cart > 0 && <div className="rq-cart"><Glyph e="ok" size={14} /> อยู่ในใบรับแล้ว {nf(cart)}</div>}
        {typing && <div className="rq-in">
          <BoxQty compact value={v?.qty ?? ''} onChange={(qty) => set(m.id, { qty })} unit={m.unit} packSize={bulkOf(m) ? undefined : m.packSize} usual={Math.max(owed, line.qty)} name={label} total={n > 0} />
          {n !== owed && <button type="button" onClick={() => set(m.id, { qty: String(owed) })} aria-label={'ได้ครบ ' + label}>ได้ครบ</button>}
        </div>}
        {typing && n > 0 && n !== owed && <div className="rq-diff">{n < owed ? 'ได้ไม่ครบ ขาดอีก ' + nf(owed - n) : 'มากกว่าที่ค้าง ' + nf(n - owed)} {m.unit}</div>}
        {typing && n > 0 && (v?.more ? (
          <div className="rq-lot">
            <input value={v.lot} onChange={(e) => set(m.id, { lot: e.target.value })} placeholder="Lot" aria-label={'Lot ' + label} />
            <ExpiryPicker value={v.exp} onChange={(exp) => set(m.id, { exp })} name={label} withDay={false} />
          </div>
        ) : <button type="button" className="rq-addlot" onClick={() => set(m.id, { more: true })}>+ Lot / วันหมดอายุ{expiryMatters(m, left + n) ? ' (ยาใช้ช้า แนะนำให้ใส่)' : ''}</button>)}
      </div>
    </div>
  );
}

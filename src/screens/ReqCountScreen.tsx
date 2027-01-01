// "ใบตรวจนับก่อนเบิก" on the screen: the paper check sheet (utils/print.ts printRequisitionCheckSheet) as a page that books the count (owner's request, Jan 2027).
// Same order and numbers as on paper: the substock room along its shelves, then the drugs that only stand on a dispensing shelf, then what the app cannot count.
// A drug counted within the last 3 days is ticked already, whoever counted it and wherever.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { bulkOf, reqCountFresh, reqCountPlace, reqCountedTs, requisitionCodeOf, requisitionMeds, sheetHandRows, subQty } from '../store/selectors';
import { REQ_CATEGORIES, type ReqCategory } from '../data/reqCategories';
import { HOSPITAL_CREST_DATA_URI } from '../utils/crestImage';
import { printFontCss } from '../utils/printFont';
import { binCompare } from '../utils/binRange';
import { readDraft } from '../utils/draft';
import { drugSearch } from '../utils/drugSearch';
import { unsavedOnSheets, type Written } from '../utils/refillSheet';
import { hhmmBkk, nf, thDate } from '../utils/format';
import { Glyph } from '../components/Glyph';
import { CountWalk } from '../components/CountWalk';
import { NextBar, SheetTally, useSheetView } from '../components/SheetTally';
import { canUndoCount, standingCounts } from '../utils/sheetCounts';
import type { CountPlace } from '../components/SheetCount';
import { MedText } from '../components/SameName';
import { SheetCountTable, placeOf, type CountLine } from '../components/SheetCountTable';
import type { Med } from '../types';

const plain = (s: string) => s.replace(/^\S+\s/, '');
const NONE = new Map<string, never>();

export default function ReqCountScreen() {
  const { state, commitCount, commitSubCount, goReqCount, openScanSearch, printRequisitionCheck, go, setRecvTab, toast, userName, reverseCount, setCountInput, setSubCountInput } = useApp();
  const cat = state.reqCountCat, meds = state.meds;
  const [openId, setOpenId] = useState<string | null>(state.reqCountMed), [hot, setHot] = useState<string | null>(null), [lastId, setLastId] = useState<string | null>(null), [find, setFind] = useState(''), [walk, setWalk] = useState<string[] | null>(null);
  const now = Date.now();
  const cats = useMemo(() => REQ_CATEGORIES.map((c) => { const all = requisitionMeds(meds, c.id); return { id: c.id, label: plain(c.label), all, left: all.filter((m) => !reqCountFresh(m, Date.now())).length }; }), [meds]);
  const all = cats.find((c) => c.id === cat)!.all;
  const standing = useMemo(() => standingCounts(state.txs), [state.txs]);
  const line = (m: Med): CountLine & { place: CountPlace } => {
    const s = reqCountPlace(m) === 'sub', at = reqCountFresh(m, now) ? reqCountedTs(m) : undefined, tx = standing(m.id, s ? 'sub' : 'floor', at);
    return { m, place: s ? 'sub' : 'floor', code: requisitionCodeOf(m) ?? '', foot: !!bulkOf(m), picked: 0, system: s ? subQty(state, m.id) : m.floor, expired: 0, busy: !!state.busy[(s ? 'subCount:' : 'count:') + m.id], at, tx, typed: (s ? state.subCountInputs : state.countInputs)[m.id], undo: canUndoCount(tx, state.myUid, userName(), state.role === 'admin') ? () => { setOpenId(null); void reverseCount(tx!); } : undefined };
  };
  // As on paper: numbered along the shelves. What comes in a large bottle has no number there (it is written by hand), but its small ones are counted here.
  const lines = all.map(line).sort((a, b) => Number(!!a.foot) - Number(!!b.foot) || Number(a.place === 'floor') - Number(b.place === 'floor') || binCompare(placeOf(a.m, a.place), placeOf(b.m, b.place)) || a.m.name.localeCompare(b.m.name, 'th')).map((x, i) => (x.foot ? x : { ...x, n: i + 1 }));
  const left = lines.filter((x) => !x.at), { view, setView, shown } = useSheetView(lines);
  const groups = ([['sub', 'ห้อง substock'], ['floor', 'ชั้นวางยา — ยาที่ไม่มี substock']] as const).map(([place, title]) => ({ place, title, rows: shown.filter((x) => x.place === place), of: lines.filter((x) => x.place === place) })).filter((g) => g.rows.length > 0);
  const hand = useMemo(() => sheetHandRows(meds, cat), [meds, cat]);
  const save = async (x: CountLine, n: number, typed: boolean) => {
    const order = groups.flatMap((g) => g.rows), k = order.findIndex((y) => y.m.id === x.m.id), next = [...order.slice(k + 1), ...order.slice(0, Math.max(0, k))].find((y) => !y.at && !y.busy);
    const on = () => { if (typed) setOpenId((o) => (o === x.m.id ? next?.m.id ?? null : o)); }; // on its way: the next shelf does not wait for the answer. Refused, the number stays on its line
    setLastId(x.m.id); setHot(null);
    await (x.place === 'sub' ? commitSubCount : commitCount)(x.m.id, true, n, true, on, true);
  };
  useEffect(() => { if (openId) document.querySelector('.rs-count')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, [openId]);
  useEffect(() => { if (hot) document.querySelector('[data-hot]')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, [hot]);
  const pick = (id: ReqCategory) => { goReqCount(id); setOpenId(null); setView('all'); setHot(null); setLastId(null); setFind(''); };
  const show = (m: Med) => { const c = cats.find((x) => x.all.some((y) => y.id === m.id)); setFind(''); if (!c) { toast(m.name + ' ไม่อยู่ในใบขอเบิก'); return; } setView('all'); if (c.id !== cat) goReqCount(c.id); setOpenId(m.id); };
  const scanned = state.sheetScan, seen = useRef(scanned?.at ?? 0);
  useEffect(() => {
    if (!scanned || scanned.at === seen.current) return;
    seen.current = scanned.at;
    const among = scanned.ids.flatMap((id) => meds.find((m) => m.id === id) ?? []), m = among.find((x) => left.some((y) => y.m.id === x.id)) ?? among.find((x) => all.some((y) => y.id === x.id)) ?? among[0];
    if (m) show(m);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => { if (!find.trim()) return []; const pool = cats.flatMap((c) => c.all), d = drugSearch(pool, find); return pool.filter(d.has).sort((a, b) => d.rank(b) - d.rank(a) || a.name.localeCompare(b.name, 'th')).slice(0, 6); }, [cats, find]);
  // Carried already and not entered: what is counted now would not agree, and would be put wrong again once they are saved.
  const picked = Object.keys(state.cart).length + unsavedOnSheets(readDraft<Record<string, Written>>('refill-written', state.myUid), state.txs), goods = state.recvItems.length;
  const label = cats.find((c) => c.id === cat)!.label;
  const more = cats.find((c) => c.id !== cat && c.left > 0);
  const toDesk = () => { setRecvTab('order'); go('receive'); };

  return (
    <div className="work-screen rs" data-testid="req-count" style={{ animation: 'fade .18s' }}>
      <style>{printFontCss()}</style>
      <div className="rs-mode rs-cats" role="group" aria-label="หมวดของใบขอเบิก">
        {cats.map((c) => <button key={c.id} type="button" aria-pressed={c.id === cat} onClick={() => pick(c.id)}><b>{c.label}</b><small>{!c.all.length ? '—' : c.left ? nf(c.all.length - c.left) + '/' + nf(c.all.length) : '✓ ครบ ' + nf(c.all.length)}</small></button>)}
      </div>
      <div className="rs-pick" role="group" aria-label="ใบตรวจนับ">
        {left.length > 0 && <button type="button" className="chip" data-testid="one-by-one" onClick={() => setWalk(left.map((x) => x.m.id as string))}>นับทีละตัว</button>}
        <button type="button" className="chip" disabled={!lines.length} onClick={() => printRequisitionCheck(cat)}>พิมพ์ใบตรวจนับ</button>
      </div>
      <div className="rs-find">
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) show(hits[0]); }} placeholder="หายาในใบตรวจนับ" aria-label="หายาในใบตรวจนับ" />
        <button type="button" className="frow-scan" onClick={() => openScanSearch('sheet')} aria-label="สแกนฉลากหายาในใบ" title="สแกนฉลากหายาในใบ"><Glyph e="scan" size={22} /></button>
        {find.trim() !== '' && <div className="rs-hits" data-testid="sheet-hits">{hits.map((m) => <button key={m.id} type="button" onClick={() => show(m)}><span><MedText m={m} /></span><small>{placeOf(m, reqCountPlace(m))}{all.includes(m) ? '' : ' · ' + cats.find((c) => c.all.includes(m))?.label}</small></button>)}{!hits.length && <p>ไม่พบยานี้ในใบขอเบิก</p>}</div>}
      </div>
      {(picked > 0 || goods > 0) && <div className="rs-warn" role="status" data-testid="count-first">บันทึกก่อนนับ ไม่อย่างนั้นยอดจะคลาดเคลื่อน
        {picked > 0 && <button type="button" onClick={() => go(Object.keys(state.cart).length ? 'tconfirm' : 'refillsheet')}>เติมที่ยังไม่บันทึก {nf(picked)} ตัว ›</button>}
        {goods > 0 && <button type="button" onClick={() => { setRecvTab('in'); go('receive'); }}>รับเข้าที่ยังไม่บันทึก {nf(goods)} รายการ ›</button>}</div>}

      <div className="rs-paper">
        <header className="rs-lh">
          <div className="rs-org"><img src={HOSPITAL_CREST_DATA_URI} alt="" /><div><b>โรงพยาบาลกรงปินัง</b><span>ห้องยา ฝ่ายเภสัชกรรม</span></div></div>
          <h2>ใบตรวจนับก่อนเบิก — ยา{label}</h2>
          <div className="rs-facts">{thDate(now)} {hhmmBkk(now)} น.<br />ผู้นับ {userName()}<br />นับแล้ว <b data-testid="count-done">{nf(lines.length - left.length)} / {nf(lines.length)}</b></div>
        </header>
        <SheetTally lines={lines} view={view} onView={setView} />
        <p className="rs-sub">ตรงกับในแอป แตะช่อง ✓ · ไม่ตรง แตะช่อง “นับได้จริง” แล้วใส่กล่องกับเศษ</p>
        {groups.map((g) => <SheetCountTable key={g.place} place={g.place} title={g.title + ' (' + nf(g.of.filter((x) => x.at).length) + '/' + nf(g.of.length) + ')'} footTitle="คลังจ่ายเป็นขวดใหญ่ — นับขวดเล็กที่แบ่งแล้ว" lines={g.rows} openId={openId} hotId={hot} onOpen={setOpenId} onType={(m, place, v) => (place === 'sub' ? setSubCountInput : setCountInput)(m.id, v)}
          onSave={(m, n, _how, typed) => { const x = lines.find((y) => y.m.id === m.id); if (x) void save(x, n, typed); }} />)}
        {!lines.length && <p className="rs-sub">หมวดนี้ยังไม่มีรายการยา</p>}
        {hand.length > 0 && <section className="rs-nil"><h3>แอปไม่มียอด {nf(hand.length)} รายการ <span>(นับแล้วเขียนในใบขอเบิกเอง)</span></h3><div>{hand.map((h) => <p key={h.name}><b>{h.whCode || '—'}</b><span>{h.name.trim()}</span><i>{h.unit}</i></p>)}</div></section>}
      </div>
      <div style={{ padding: '14px 10px 30px', maxWidth: 842, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
        <button type="button" className={left.length || more ? 'btn-outline' : 'btn-primary'} data-testid="to-desk" style={{ width: '100%', minHeight: 52 }} onClick={toDesk}>{left.length ? 'กลับไปหน้าขอเบิก' : 'นับครบแล้ว ไปออกใบขอเบิก'}</button>
      </div>
      {!openId && <NextBar lines={lines} after={lastId} onGo={(id) => { setView('all'); setHot(id); }} end={more ? { text: 'นับต่อ: ' + more.label + ' (' + nf(more.left) + ')', go: () => pick(more.id) } : null} />}
      <CountWalk ids={walk} shortages={NONE} forReq={label} onClose={() => setWalk(null)} onMore={null} />
    </div>
  );
}

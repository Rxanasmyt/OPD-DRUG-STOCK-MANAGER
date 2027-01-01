// "ลงตามใบ": ใบเติมหน้างาน on the screen, drawn as the paper is, with what was really picked written into it.
// Owner's report, Jan 2027: the sheet was carried to the substock, and back at the screen every drug had to be found and entered again one by one, because less
// went up than the app had suggested. Here the lines stand in the order and under the numbers of the paper; nothing is filled in beforehand, a line counts once
// it has been ticked or given an amount, and the whole sheet is asked about and saved once.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import RecentMoves from './RecentMoves';
import { CartQtyInput } from '../components/CartQtyInput';
import { SheetCount, type CountPlace } from '../components/SheetCount';
import { NextBar, SheetProgress, SheetTally, useSheetView } from '../components/SheetTally';
import { canUndoCount, standingCounts } from '../utils/sheetCounts';
import { SheetCountTable, placeOf, type CountLine } from '../components/SheetCountTable';
import { binCompare } from '../utils/binRange';
import { Glyph } from '../components/Glyph';
import { EmptyState } from '../components/EmptyState';
import { MedText } from '../components/SameName';
import { HadTag } from '../components/Badge';
import { addRefillSheet, fetchRefillSheets } from '../store/repositories/metaRepo';
import { fetchTxsAfter } from '../store/repositories/txsRepo';
import { binDisplayAll, hasSubToMove, packStep, shelfCapOf, shelfParOf, smallShelfDays, suggestTransferQty, usesSubstock } from '../store/selectors';
import { HOSPITAL_CREST_DATA_URI } from '../utils/crestImage';
import { drugSearch } from '../utils/drugSearch';
import { readDraft, writeDraft } from '../utils/draft';
import { hhmmBkk, isoDate, nf, thDate } from '../utils/format';
import { printFontCss } from '../utils/printFont';
import { groupLabel, keepSheets, alongShelves, readOrder, refilledSince, sheetKey, writeOrder, unsavedOnSheets, type RefillSheet, type SheetLine, type SheetNote, type SheetOrder, type Written } from '../utils/refillSheet';
import { isReversalReason } from '../utils/returnReasons';
import { entered } from '../utils/saveReview';
import type { Med, Tx } from '../types';

const BLANK: Written = { qty: {}, full: [] };
const when = (at: number) => (isoDate(at) === isoDate(Date.now()) ? '' : thDate(at) + ' ') + hhmmBkk(at) + ' น.';
const titleOf = (s: RefillSheet) => (s.cart ? 'ใบจัดยาเติมชั้น' : s.gap ? 'ใบเติมหน้างานก่อนวันหยุด' : 'ใบเติมหน้างานประจำวัน');

export default function RefillSheetScreen() {
  const { state, sub, userName, refillSheet, refillSheetNow, reverseMove, startHadScan, openScanSearch, reverseCount, setCountInput, setSubCountInput, commitCount, commitSubCount, toast } = useApp();
  const uid = state.myUid;
  const [sheets, setSheets] = useState<RefillSheet[]>(() => keepSheets(readDraft<RefillSheet[]>('refill-sheets', uid) ?? [], Date.now()));
  const [loaded, setLoaded] = useState(false), [pick, setPick] = useState<number | null>(null);
  const [all, setAll] = useState<Record<string, Written>>(() => readDraft<Record<string, Written>>('refill-written', uid) ?? {});
  const [own, setOwn] = useState<RefillSheet | null>(() => { const s = readDraft<RefillSheet>('refill-own', uid); return s && (all[String(s.at)] || Date.now() - s.at < 2 * 3600000) ? s : null; }); // nothing written in it and hours old: the balances have moved on
  const [openId, openLine] = useState<string | null>(null), [counting, setCounting] = useState<CountPlace | null>(null), [leftIds, setLeftIds] = useState<ReadonlySet<string> | null>(null);
  const [hot, setHot] = useState<string | null>(null), [lastId, setLastId] = useState<string | null>(null);
  const setOpenId = (id: string | null, count: CountPlace | null = null) => { openLine(id); setCounting(count); };
  const [mode, setMode] = useState<'fill' | CountPlace>('fill'); // one thing at a time: filling, or counting one of the two places
  const [find, setFind] = useState(''), [order, setOrder] = useState<SheetOrder>(readOrder);
  const [older, setOlder] = useState<Tx[]>([]), [justSaved, setJustSaved] = useState<{ at: number; by: Record<string, { q: number; ts: number }> }>({ at: 0, by: {} });

  useEffect(() => {
    let live = true;
    const load = () => fetchRefillSheets().then((team) => {
      if (live) setSheets((mine) => keepSheets([...mine, ...team], Date.now()));
      // Printed here while the network was away: handed to the others now.
      const here = readDraft<RefillSheet[]>('refill-sheets', uid) ?? [], kept = keepSheets([...here, ...team], Date.now());
      const missing = here.find((s) => kept.includes(s) && !team.some((t) => t.at === s.at));
      if (missing) void addRefillSheet(missing).catch(() => { /* next time */ });
    }).catch(() => { /* offline: the sheets printed here are known */ }).finally(() => { if (live) setLoaded(true); });
    void load();
    const again = () => { if (document.visibilityState === 'visible') void load(); }; // printed at the counter while this page lay open on the phone
    document.addEventListener('visibilitychange', again);
    return () => { live = false; document.removeEventListener('visibilitychange', again); };
  }, [uid]);
  // The boxes to press open under the line: near the foot of a phone they would open behind the bar.
  useEffect(() => { if (openId) document.querySelector(counting || mode !== 'fill' ? '.rs-count' : '.rs-ed')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, [openId, counting, mode]);
  useEffect(() => { if (hot) document.querySelector('[data-hot]')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, [hot]);
  useEffect(() => { writeDraft('refill-written', uid, Object.keys(all).length ? all : null); }, [all, uid]);

  const rows = useMemo(() => [...new Map([...older, ...state.txs].map((t) => [t.id, t])).values()], [older, state.txs]);
  // Today's printed sheet first; nothing printed today: the sheet of this moment, for whoever walks with a phone.
  const ready = state.meds.length > 0 && state.dbReady;
  // Opened from "เติมก่อนหยุด": that list, not the morning's sheet of what was below Min.
  const gap = state.filter === 'pregap', fits = (s: RefillSheet) => !gap || !!s.gap;
  const today = sheets.find((s) => isoDate(s.at) === isoDate(Date.now()) && fits(s)), ownFits = own && fits(own) ? own : null;
  const makeOwn = (auto = false) => {
    const fresh = refillSheetNow(gap);
    if (!fresh) { if (!auto) toast(gap ? 'ทุกชั้นมีพอถึงวันทำการหน้า — ไม่มีใบใหม่' : 'ตอนนี้ไม่มียาที่ต่ำกว่า Min — ไม่มีใบใหม่'); return; }
    // What was written in the sheet this one replaces, and not saved yet, comes along; a drug the new sheet no longer asks for keeps its line.
    const old = own ? all[String(own.at)] : undefined, kept = own && old ? [...own.lines, ...(old.extra ?? [])].filter((l) => (old.qty[l.id] ?? 0) > 0 && (!refilledSince(rows, own.at).done.has(l.id) || old.again?.includes(l.id))) : [];
    const s = { ...fresh, lines: [...fresh.lines, ...kept.filter((l) => l.g !== 'extra' && !fresh.lines.some((x) => x.id === l.id))] };
    if (own) setAll((a) => {
      const { [String(own.at)]: _old, ...rest } = a; void _old;
      return kept.length ? { ...rest, [String(s.at)]: { qty: Object.fromEntries(kept.map((l) => [l.id, old!.qty[l.id]!])), full: old!.full.filter((id) => kept.some((l) => l.id === id)), extra: kept.filter((l) => l.g === 'extra'), sheet: s } } : rest;
    });
    setOwn(s); writeDraft('refill-own', uid, s); setOpenId(null); if (!auto) setPick(s.at);
  };
  // A sheet somebody is writing in stays, however many are printed after it, and comes first: that work is not in the app yet.
  const choices = [...new Map([...sheets, ...(own ? [own] : []), ...Object.values(all).flatMap((w) => (w.sheet ? [w.sheet] : []))].map((s) => [s.at, s])).values()].sort((a, b) => Number(!!a.own) - Number(!!b.own) || b.at - a.at);
  const left1 = (s: RefillSheet) => { const w = all[String(s.at)]; return w ? unsavedOnSheets({ [String(s.at)]: w }, rows) : 0; };
  const waiting = choices.filter(fits).find((s) => left1(s) > 0);
  const sheet = choices.find((s) => s.at === pick) ?? waiting ?? today ?? ownFits ?? null;
  const wantOwn = loaded && ready && !today && !ownFits && !waiting && pick === null, made = useRef(false);
  useEffect(() => { if (wantOwn && !made.current) { made.current = true; makeOwn(true); } }); // once: with nothing below Min there is no sheet to make
  const key = String(sheet?.at ?? ''), written = all[key] ?? BLANK;
  const write = (change: (w: Written) => Written) => { if (!sheet) return; setPick(sheet.at); setAll((a) => {
    const w = { ...change(a[key] ?? BLANK), sheet }, rest = Object.fromEntries(Object.entries(a).filter(([k]) => k !== key));
    return Object.keys(w.qty).length || w.extra?.length || w.again?.length || (sheet.at !== own?.at && !sheets.some((x) => x.at === sheet.at)) ? { ...rest, [key]: w } : rest;
  }); };
  const setQty = (id: string, q: number, full?: boolean) => write((w) => {
    const qty = { ...w.qty }; if (q > 0) qty[id] = q; else delete qty[id];
    const on = q > 0 && (full ?? w.full.includes(id));
    return { ...w, qty, full: [...w.full.filter((x) => x !== id), ...(on ? [id] : [])] };
  });
  /** Takes lines out of what is waiting to be saved. */
  const clear = (ids: readonly string[], extra = false) => write((w) => ({ qty: Object.fromEntries(Object.entries(w.qty).filter(([id]) => !ids.includes(id))), full: w.full.filter((id) => !ids.includes(id)),
    again: (w.again ?? []).filter((id) => !ids.includes(id)), extra: (w.extra ?? []).filter((l) => !extra || !ids.includes(l.id)) }));

  // On the shelf already since this sheet, from any device. The live list holds the last few hundred rows: after a long HOSxP file it may not reach back to the sheet.
  const reach = state.txs.length >= 300 ? state.txs[state.txs.length - 1]!.ts : 0, from = sheet?.at ?? 0;
  useEffect(() => {
    if (!from || reach <= from) return;
    let live = true;
    void fetchTxsAfter(from).then((s) => { if (live) setOlder(s.docs.map((d) => ({ ...(d.data() as Omit<Tx, 'id'>), id: d.id }) as Tx)); }).catch(() => { /* the live list is what there is */ });
    return () => { live = false; };
  }, [from, reach > from]); // eslint-disable-line react-hooks/exhaustive-deps
  const { done, gen, moves, known } = useMemo(() => {
    const { done: out, gen, rows: moves } = refilledSince(rows, from), known = new Map([...moves].map(([id, x]) => [id, x.length]));
    for (const [id, x] of Object.entries(justSaved.at === from ? justSaved.by : {})) if (!rows.some((t) => t.type === 'transfer_to_floor' && t.medId === id && t.ts >= x.ts)) { // saved here a moment ago, its row is still on its way
      out.set(id, (out.get(id) ?? 0) + x.q); gen.set(id, (gen.get(id) ?? 0) + 1); known.set(id, (known.get(id) ?? 0) + 1);
    }
    return { done: out, gen, moves, known };
  }, [rows, from, justSaved]);

  // Counted since the sheet was made, here or elsewhere: what the shelf holds now, and what that asks for.
  const countedIds = useMemo(() => new Set(state.txs.flatMap((t) => (t.type === 'count' && t.loc !== 'substock' && t.medId && t.ts >= from && !isReversalReason(t.reason) ? [t.medId as string] : []))), [state.txs, from]);
  const saveCount = async (m: Med, place: CountPlace, before: number, how: string | undefined, onSend?: () => void) => {
    const was = place === 'sub' ? sub(m.id) : m.floor;
    if (!(await (place === 'sub' ? commitSubCount : commitCount)(m.id, true, before, true, onSend, true, how))) return false;
    setCounting(null);
    if (mode !== 'fill') return true; // the line itself turns green, and nothing lies over the next one
    toast((place === 'sub' ? 'substock ' : 'ยอดชั้น ') + m.name + (was === before ? ' ตรงแล้ว ' + nf(before) : ' แก้แล้ว ' + nf(was) + ' → ' + nf(before)) + ' ' + m.unit);
    return true;
  };

  const medOf = useMemo(() => new Map(state.meds.map((m) => [m.id as string, m])), [state.meds]);
  const lines = [...(sheet?.lines ?? []), ...(written.extra ?? []).filter((l) => !sheet?.lines.some((x) => x.id === l.id))].map((l, i) => ({ l, n: i + 1, m: medOf.get(l.id) })).filter((x): x is { l: SheetLine; n: number; m: Med } => !!x.m);
  // A batch past its expiry is in the balance, but it is never moved to the shelf: the save refuses it.
  const expired = useMemo(() => { const o = new Map<string, number>(); for (const l of state.lots) if (l.qty > 0 && l.exp && l.exp <= Date.now()) o.set(l.medId, (o.get(l.medId) ?? 0) + l.qty); return o; }, [state.lots]);
  const usable = (id: string) => sub(id as Med['id']) - (expired.get(id) ?? 0);
  const settled = (id: string) => done.has(id) && !written.again?.includes(id);
  const open = lines.filter((x) => !settled(x.l.id)), put = open.filter((x) => (written.qty[x.l.id] ?? 0) > 0);
  const over = put.filter((x) => written.qty[x.l.id]! > usable(x.l.id));
  const scan = put.filter((x) => x.m.had && state.requireHadScan && !state.hadOk[x.m.id] && !over.includes(x)); // ยา high alert is never saved without its label
  const go1 = put.filter((x) => !scan.includes(x) && !over.includes(x)), saving = !!state.busy['transfer'];
  const save = async () => {
    const ts = Date.now(), cart = Object.fromEntries(go1.map((x) => [x.l.id, written.qty[x.l.id]!]));
    const r = await refillSheet(cart, { full: written.full, left: open.length - go1.length, at: from, key: (id) => sheetKey(from, gen.get(id) ?? 0), known: (id) => known.get(id) ?? 0 });
    if (!r) return;
    setJustSaved((j) => ({ at: from, by: { ...(j.at === from ? j.by : {}), ...Object.fromEntries(r.saved.map((id) => [id, { q: cart[id]!, ts }])) } }));
    clear([...r.saved, ...r.already]); setOpenId(null);
  };
  // Found by name or by its label: its line opens. Not on the sheet but picked all the same: it gets a line of its own at the foot.
  const show = (m: Med) => {
    setFind('');
    if (counted.some((x) => x.m.id === m.id)) { setView('all'); setOpenId(m.id); return; }
    if (!usesSubstock(m) && !lines.some((x) => x.l.id === m.id)) { toast(m.name + ' ไม่มี substock — รับจากคลังใหญ่ขึ้นชั้นโดยตรง'); return; }
    setLeftIds(null);
    if (!lines.some((x) => x.l.id === m.id)) {
      const par = shelfParOf(m), extra: SheetLine = { id: m.id, q: suggestTransferQty(state, m), h: m.floor, f: sub(m.id), mn: par.min, mx: par.max, g: 'extra' };
      write((w) => ({ ...w, extra: [...(w.extra ?? []), extra] }));
      toast(m.name + ' ไม่มีในใบ — เพิ่มบรรทัดไว้ท้ายใบให้แล้ว');
    }
    setOpenId(m.id);
  };
  // The two counts: every drug the sheet names, along the shelves of the place that is being counted.
  const since = (m: Med, place: CountPlace) => { const t = (place === 'sub' ? m.lastSubCountTs : m.lastCountTs) ?? 0; return t >= from ? t : undefined; };
  const standing = useMemo(() => standingCounts(rows), [rows]);
  const countLine = (place: CountPlace, m: Med, n?: number, picked = 0): CountLine => { const at = since(m, place), tx = standing(m.id, place, at); return { m, place, n, foot: n === undefined, picked, system: place === 'sub' ? sub(m.id) : m.floor, expired: expired.get(m.id) ?? 0, busy: !!state.busy[(place === 'sub' ? 'subCount:' : 'count:') + m.id], at, tx, typed: (place === 'sub' ? state.subCountInputs : state.countInputs)[m.id], undo: canUndoCount(tx, uid, userName(), state.role === 'admin') ? () => { setOpenId(null); void reverseCount(tx!); } : undefined }; };
  const countList = (place: CountPlace): CountLine[] => {
    const on = new Set(lines.map((x) => x.l.id)), foot = [...new Set([...(sheet?.none ?? []), ...(sheet?.direct ?? [])].map((x) => x.id))].flatMap((id) => { const m = medOf.get(id); return m && !on.has(id) ? [countLine(place, m)] : []; });
    return [...lines.map((x) => countLine(place, x.m, x.n, settled(x.l.id) ? 0 : written.qty[x.l.id] ?? 0)), ...foot].filter((x) => place === 'floor' || usesSubstock(x.m))
      .sort((a, b) => Number(!!a.foot) - Number(!!b.foot) || binCompare(placeOf(a.m, place), placeOf(b.m, place)) || a.m.name.localeCompare(b.m.name, 'th'));
  };
  const counted = mode === 'fill' ? [] : countList(mode), left = counted.filter((x) => !x.at);
  const { view, setView, shown } = useSheetView(counted);
  const saveLine = async (m: Med, n: number, how: string | undefined, typed: boolean) => {
    if (mode === 'fill') return;
    setLastId(m.id); setHot(null);
    const k = counted.findIndex((x) => x.m.id === m.id), next = counted.slice(k + 1).find((x) => !x.at && !x.busy);
    await saveCount(m, mode, n, how, () => { if (typed) openLine((now) => (now === m.id ? next?.m.id ?? null : now)); }); // on to the next one, unless another was opened meanwhile
  };
  const scanned = state.sheetScan, seenScan = useRef(scanned?.at ?? 0);
  useEffect(() => {
    if (!scanned || scanned.at === seenScan.current || !sheet) return;
    seenScan.current = scanned.at; const among = scanned.ids.filter((id) => medOf.has(id)), id = among.find((x) => open.some((o) => o.l.id === x)) ?? among.find((x) => lines.some((o) => o.l.id === x)) ?? among[0]; // drugs that share a shelf: the one this sheet asks for
    const m = id ? medOf.get(id) : undefined; if (m) show(m);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const pool = useMemo(() => state.meds.filter((m) => (m.active && (mode === 'fill' ? hasSubToMove(m, sub(m.id)) : usesSubstock(m))) || counted.some((x) => x.m.id === m.id) || lines.some((x) => x.l.id === m.id)), [state.meds, sub, lines.length, key, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => { if (!find.trim()) return []; const d = drugSearch(pool, find); return pool.filter(d.has).sort((a, b) => d.rank(b) - d.rank(a) || a.name.localeCompare(b.name, 'th')).slice(0, 6); }, [pool, find]);

  if (!sheet) return (
    <div className="work-screen" style={{ padding: 14 }}>
      {loaded && ready ? <EmptyState icon="✅" title={gap ? 'ทุกชั้นมีพอถึงวันทำการหน้า' : 'วันนี้ไม่มียาที่ต่ำกว่า Min'} sub="ยังไม่ต้องเติมหน้างาน จึงยังไม่มีใบให้ลง" /> : <p className="muted" role="status" style={{ textAlign: 'center', padding: 30 }}>กำลังเปิดใบ…</p>}
    </div>
  );

  const toMode = (k: typeof mode) => { setMode(k); setOpenId(null); setFind(''); setView('all'); setHot(null); setLastId(null); };
  const note = (title: string, rs: SheetNote[], red = false) => { const xs = rs.flatMap((r) => { const m = medOf.get(r.id); return m ? [{ r, m }] : []; }); return xs.length > 0 && (
    <section className="rs-nil" data-red={red ? '1' : undefined}><h3>{title} {nf(xs.length)} รายการ <span>(ท้ายบรรทัด: คงเหลือ / Min)</span></h3>
      <div>{xs.map(({ r, m }) => <p key={r.id}><b>{binDisplayAll(m) || '—'}</b><span><MedText m={m} /></span><i>{nf(r.h)} / {nf(r.mn)}</i></p>)}</div></section>); };
  const small = lines.flatMap((x) => { const d = smallShelfDays(x.m); return d === null ? [] : [{ m: x.m, d }]; });
  let group = '';
  const many = order === 'sub' && new Set(lines.map((x) => x.l.g)).size > 1, listed = leftIds && open.length ? lines.filter((x) => leftIds.has(x.l.id) || !settled(x.l.id)) : lines; // a line saved since then keeps its place: on a slow network the rows would move up while the next one is being ticked
  const inOrder = order === 'shelf' ? alongShelves(listed, (x) => binDisplayAll(x.m)) : listed;

  return (
    <div className="work-screen rs" style={{ animation: 'fade .18s' }}>
      <style>{printFontCss()}</style>
      <div className="rs-pick" role="group" aria-label="เลือกใบ">
        {choices.map((s) => <button key={s.at} type="button" className="chip" aria-pressed={s.at === sheet.at} data-on={s.at === sheet.at ? '1' : undefined} onClick={() => { setPick(s.at); setOpenId(null); }}>{s.own ? 'ยอดเมื่อ ' : s.cart ? 'ใบจัดยา ' : 'ใบพิมพ์ '}{when(s.at)}{left1(s) > 0 && s.at !== sheet.at ? ' · ค้าง ' + nf(left1(s)) : ''}</button>)}
        <button type="button" className="chip" data-testid="sheet-now" onClick={() => makeOwn()}>＋ ใบใหม่จากยอดตอนนี้</button>
        {mode === 'fill' && open.length < lines.length && open.length > 0 && <button type="button" className="chip" data-testid="hide-done" aria-pressed={!!leftIds} data-on={leftIds ? '1' : undefined} onClick={() => setLeftIds(leftIds ? null : new Set(open.map((x) => x.l.id)))}>เหลือเท่านั้น ({nf(open.length)})</button>}
      </div>

      <div className="rs-mode" role="group" aria-label="ทำอะไรกับใบนี้" data-testid="sheet-mode">
        {([['fill', 'เติมยา', 'หยิบขึ้นชั้น'], ['floor', 'นับชั้นวางยา', 'ยาบนชั้นจ่าย'], ['sub', 'นับ substock', 'ยาในห้อง substock']] as const).map(([k, t, d]) => <button key={k} type="button" data-m={k} aria-pressed={mode === k} onClick={() => toMode(k)}><b>{t}</b><small>{k === 'fill' && mode !== 'fill' && put.length > 0 ? 'ยังไม่บันทึก ' + nf(put.length) : d}</small></button>)}
      </div>

      <div className="rs-find">
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { e.currentTarget.blur(); show(hits[0]); } }} placeholder="หายาในใบ หรือเพิ่มยานอกใบ" aria-label="หายาในใบ หรือเพิ่มยานอกใบ" />
        <button type="button" className="frow-scan" onClick={() => openScanSearch('sheet')} aria-label="สแกนฉลากหายาในใบ" title="สแกนฉลากหายาในใบ"><Glyph e="scan" size={22} /></button>
        {find.trim() !== '' && <div className="rs-hits" data-testid="sheet-hits">{hits.map((m) => { const x = lines.find((y) => y.l.id === m.id); return <button key={m.id} type="button" onClick={() => show(m)}><span><MedText m={m} /></span><small>{x ? (x.l.g === 'extra' ? 'นอกใบ' : 'บรรทัดที่ ' + x.n) : '＋ ไม่มีในใบ เพิ่ม'}</small></button>; })}{!hits.length && <p>ไม่พบยานี้ใน substock</p>}</div>}
      </div>

      {mode === 'fill' && <div className="rs-order" role="group" aria-label="เรียงตาม" data-testid="sheet-order"><span>เรียงตาม</span>
        {(['sub', 'shelf'] as const).map((o) => <button key={o} type="button" data-o={o} aria-pressed={order === o} onClick={() => { setOrder(o); writeOrder(o); }}>{o === 'sub' ? 'ชั้น substock' : 'ชั้นวางยา'}</button>)}
      </div>}

      <div className="rs-paper" data-order={order} data-mode={mode} data-testid="refill-sheet">
        <header className="rs-lh">
          <div className="rs-org"><img src={HOSPITAL_CREST_DATA_URI} alt="" /><div><b>โรงพยาบาลกรงปินัง</b><span>ห้องยา ฝ่ายเภสัชกรรม</span></div></div>
          <h2>{mode === 'fill' ? titleOf(sheet) : mode === 'sub' ? 'ใบนับ substock' : 'ใบนับชั้นวางยา'}</h2>
          <div className="rs-facts">{sheet.own ? 'ยอดเมื่อ ' : 'พิมพ์เมื่อ '}{thDate(sheet.at)} {hhmmBkk(sheet.at)} น.<br />ผู้จัดทำ {sheet.by || '—'}<br />{mode === 'fill' ? 'ลงแล้ว ' : 'นับแล้ว '}<b data-testid="sheet-done">{mode === 'fill' ? nf(lines.length - open.length) + ' / ' + nf(lines.length) : nf(counted.length - left.length) + ' / ' + nf(counted.length)}</b></div>
        </header>
        {mode === 'fill' ? <SheetProgress done={lines.length - open.length} of={lines.length} word="ลงครบ" /> : <SheetTally lines={counted} view={view} onView={setView} />}
        {mode !== 'fill' && <><p className="rs-sub">ตรงกับในแอป แตะช่อง ✓ · ไม่ตรง แตะช่อง “นับได้จริง” แล้วใส่กล่องกับเศษ</p>
          <SheetCountTable place={mode} lines={shown} openId={openId} hotId={hot} onOpen={(id) => openLine(id)} onType={(m, place, v) => (place === 'sub' ? setSubCountInput : setCountInput)(m.id, v)} onSave={(m, n, how, typed) => void saveLine(m, n, how, typed)} /></>}
        {mode === 'fill' && <><p className="rs-sub">หยิบครบ แตะช่อง ✓ · หยิบไม่ครบ แตะช่อง “หยิบจริง” แล้วกด + ทีละกล่อง · ไม่ได้หยิบ เว้นไว้</p>
        {lines.length > 0 && <table className="rs-t">
          <thead><tr><th className="rs-no">ที่</th><th className="rs-w">หยิบจาก substock</th><th className="rs-w">เติมที่ชั้น</th><th>รายการยา</th><th className="rs-w">Min / Max</th><th className="rs-w">คงเหลือ</th><th className="rs-q">ต้องหยิบ</th><th className="rs-r">หยิบจริง</th><th className="rs-k">ครบ</th></tr></thead>
          {inOrder.map(({ l, n, m }) => {
            const head = l.g !== group && (many || l.g === 'held' || l.g === 'extra'); group = l.g;
            const had1 = done.get(l.id), was = settled(l.id) ? had1 : undefined, more = was === undefined ? had1 : undefined, goal = Math.max(0, l.q - (more ?? 0)), q = was ?? written.qty[l.id] ?? 0, have = sub(m.id), bad = expired.get(l.id) ?? 0, want = entered(l.q, m), got = q ? entered(q, m) : null, all1 = q > 0 && q >= goal, cap = shelfCapOf(m), isOpen = openId === l.id, move = moves.get(l.id)?.slice(-1)[0], mustScan = scan.some((x) => x.l.id === l.id), isFull = written.full.includes(l.id);
            const step = packStep(m), few = was === undefined && q > have - bad;
            return (
              <tbody key={l.id} data-line={n} data-state={was !== undefined ? 'done' : q ? 'put' : undefined} data-open={isOpen ? '1' : undefined}>
                {head && <tr className="rs-g"><td colSpan={9}>{groupLabel(l.g)} ({nf(lines.filter((x) => x.l.g === l.g).length)} รายการ)</td></tr>}
                <tr>
                  <td className="rs-no">{l.g === 'extra' ? '+' : n}</td>
                  <td className="rs-w rs-c"><b>{m.binSub || '—'}</b> <small>({nf(l.f)})</small></td>
                  <td className="rs-w rs-c"><b>{binDisplayAll(m) || '—'}</b></td>
                  <td className="rs-nm"><MedText m={m} />{m.had && <> <HadTag /></>}
                    <small className="rs-way">{order === 'sub' ? <><b>{m.binSub || '—'}</b> → {binDisplayAll(m) || '—'}</> : <><b>{binDisplayAll(m) || '—'}</b> ← {m.binSub || '—'}</>} · เหลือ {nf(l.h)} · Min/Max {nf(l.mn)}/{nf(l.mx)}</small>
                    {(l.s ?? 0) > 0 && <small>ยังขาด {nf(l.s!)}</small>}{cap !== null && <small>ชั้นจุได้ {nf(cap)}</small>}
                    {was === undefined && countedIds.has(l.id) && m.floor !== l.h && <small className="rs-new">นับแล้ว {nf(m.floor)} · ควรหยิบ {entered(suggestTransferQty(state, m), m).amount}</small>}
                    {order === 'shelf' && m.floor !== l.h && !(was === undefined && countedIds.has(l.id)) && <small className="rs-new">ตอนนี้บนชั้น {nf(m.floor)} {m.unit}</small>}
                    {was === undefined && bad > 0 && <small className="rs-red">มี lot หมดอายุ {nf(bad)} {m.unit} — อย่าหยิบ</small>}
                    {more !== undefined && <small>ลงไปแล้ว {entered(more, m).amount} · กำลังลงเพิ่ม</small>}
                    {mustScan && <small className="rs-red">ยา high alert <button type="button" className="rs-fix" onClick={() => startHadScan(m.id)}>สแกนฉลากก่อนบันทึก</button></small>}
                    {few && <small className="rs-red" role="alert">substock{bad > 0 ? ' ที่ยังไม่หมดอายุ' : ''} ในแอปเหลือ {nf(have - bad)} {m.unit} <button type="button" className="rs-fix" onClick={() => setOpenId(l.id, 'sub')}>ของจริงมีมากกว่า</button></small>}</td>
                  <td className="rs-w rs-c">{nf(l.mn)} / {nf(l.mx)}</td>
                  <td className="rs-w rs-n">{nf(l.h)}</td>
                  <td className="rs-q">{l.q > 0 ? <><b>{want.amount}</b>{want.eq && <small>({nf(l.q)} {m.unit})</small>}</> : '—'}</td>
                  <td className="rs-r">{was !== undefined
                    ? <button type="button" className="rs-ink" aria-expanded={isOpen} aria-label={'ลงแล้ว ' + m.name} onClick={() => setOpenId(isOpen ? null : l.id)}><b>{got!.amount}</b><small>ลงแล้ว</small></button>
                    : <button type="button" className="rs-ink" aria-expanded={isOpen} aria-label={'หยิบจริง ' + m.name} onClick={() => setOpenId(isOpen ? null : l.id)}>{got ? <><b key={q}>{got.amount}</b>{isFull && <small>เต็ม</small>}</> : <i>แตะ</i>}</button>}</td>
                  <td className="rs-k">{was !== undefined ? <span className="rs-tick" data-on="1"><b>{was >= l.q ? '✓' : '–'}</b></span>
                    : goal > 0 && <button type="button" className="rs-tick" data-on={q && all1 ? '1' : undefined} role="checkbox" aria-checked={!!q && all1} aria-label={'หยิบครบ ' + m.name + ' ' + want.amount} onClick={() => { setQty(l.id, q && all1 ? 0 : goal, false); setOpenId(null); }}>{q && all1 ? <b>✓</b> : null}</button>}</td>
                </tr>
                {isOpen && was !== undefined && <tr className="rs-ed"><td colSpan={9}><p>{move ? 'ลงโดย ' + move.by + ' ' + when(move.ts) : 'เพิ่งบันทึก'}</p><div data-testid="line-done">
                  <button type="button" className="rs-fix" disabled={(known.get(l.id) ?? 0) > (moves.get(l.id)?.length ?? 0)} onClick={() => { write((w) => ({ ...w, again: [...(w.again ?? []), l.id] })); }}>หยิบเพิ่มอีก</button>
                  <button type="button" className="rs-fix rs-undo" disabled={!move || !!state.busy['moveReverse']} onClick={() => { if (move) void reverseMove(move); }}>ลงผิด ยกเลิก{move && (moves.get(l.id)?.length ?? 0) > 1 ? ' ' + entered(move.qty, m).amount : ''}</button></div></td></tr>}
                {isOpen && was === undefined && <tr className="rs-ed"><td colSpan={9}>
                  <div>
                    <button type="button" className="rs-pm" aria-label={'ลดจำนวน ' + m.name} disabled={!q} onClick={() => setQty(l.id, Math.max(0, q - step))}>−</button>
                    <CartQtyInput med={m} value={q} onChange={(v) => { const x = parseInt(v, 10) || 0; setQty(l.id, x, x < goal && isFull); }} />
                    <button type="button" className="rs-pm" data-plus aria-label={'เพิ่มจำนวน ' + m.name} onClick={() => { const x = q + step; setQty(l.id, x, x < goal && isFull); }}>+</button>
                    {q > 0 && q < goal && q < have && <button type="button" className="rs-full" aria-pressed={isFull} onClick={() => setQty(l.id, q, !isFull)}>{isFull ? '✓ ' : ''}ชั้นเต็มแล้ว</button>}
                  </div>
                  <p>{q > 0 && q < goal && q < have ? (isFull ? 'แอปจะจำว่าชั้นนี้จุได้ ' + nf(m.floor + q) + ' ' + m.unit + ' และครั้งหน้าไม่แนะนำเกินนี้' : 'ใส่ได้เท่านี้เพราะชั้นเต็ม กด “ชั้นเต็มแล้ว” ครั้งหน้าแอปจะแนะนำให้พอดีชั้น') : m.packSize && m.packSize > 1 ? 'กด + ครั้งละ 1 กล่อง (' + nf(m.packSize) + ' ' + m.unit + ') · มีเศษ แตะตัวเลขแล้วพิมพ์เป็น' + m.unit : 'กด + ครั้งละ ' + nf(step) + ' ' + m.unit + ' หรือแตะตัวเลขแล้วพิมพ์'}</p>
                  {counting ? <SheetCount key={counting} med={m} place={counting} picked={q} system={counting === 'sub' ? have : m.floor} busy={!!state.busy[(counting === 'sub' ? 'subCount:' : 'count:') + m.id]} onSave={(b, how) => void saveCount(m, counting, b, how)} onClose={() => setCounting(null)} />
                    : <><p>ของจริงไม่ตรงกับในแอป แตะเพื่อใส่ที่นับได้</p><div className="rs-two">{(['floor', 'sub'] as const).map((k) => <button key={k} type="button" data-loc={k} aria-label={(k === 'sub' ? 'นับ substock ' : 'นับชั้นวางยา ') + m.name} onClick={() => setCounting(k)}><b>{k === 'sub' ? 'substock' : 'ชั้นวางยา'} {placeOf(m, k)}</b><small>ในแอป {entered(k === 'sub' ? have : m.floor, m).amount}</small></button>)}</div></>}
                  {!counting && (l.g === 'extra' || more !== undefined || scanned?.ids.includes(l.id)) && <div className="rs-next">{(l.g === 'extra' || more !== undefined) && <button type="button" className="rs-cx" onClick={() => { clear([l.id], more === undefined); setOpenId(null); }}>{more !== undefined ? 'ไม่ลงเพิ่มแล้ว' : 'เอาออกจากใบ'}</button>}{scanned?.ids.includes(l.id) && <button type="button" className="rs-full" onClick={() => openScanSearch('sheet')}>สแกนตัวถัดไป</button>}</div>}
                </td></tr>}
              </tbody>
            );
          })}
        </table>}
        {note('⚠ substock เป็น 0 — ต้องเบิกคลังใหญ่', sheet.none, true)}
        {note('ไม่มี substock — รับจากคลังใหญ่ขึ้นชั้นโดยตรง', sheet.direct)}
        {small.length > 0 && <section className="rs-nil" data-testid="small-shelves"><h3>ชั้นเล็กกว่าที่ใช้ {nf(small.length)} รายการ <span>(เติมเต็มแล้วยังไม่พอ 1 วันครึ่ง — ควรเพิ่มที่วาง)</span></h3>
          <div>{small.map(({ m, d }) => <p key={m.id}><b>{binDisplayAll(m) || '—'}</b><span><MedText m={m} /></span><i>พอ {d} วัน</i></p>)}</div></section>}
        </>}
        <footer className="rs-sign"><span>ผู้ลงข้อมูล <u>{userName()}</u></span><span>วันที่ <u>{thDate(Date.now())}</u></span></footer>
      </div>

      <div style={{ padding: mode === 'fill' ? '0 10px 96px' : '0 10px 20px' }}>{mode === 'fill' && <RecentMoves kind="transfer" />}</div>
      {mode !== 'fill' && !openId && <NextBar lines={counted} after={lastId} onGo={(id) => { setView('all'); setHot(id); }} end={{ text: put.length ? 'กลับไปบันทึกที่เติม' : 'กลับไปเติมยา', go: () => toMode('fill') }} />}
      {mode === 'fill' && put.length > 0 && <div className="tf-bar rs-bar" data-testid="sheet-bar">
        <span>ใส่แล้ว <b>{nf(put.length)}</b> · เหลือ {nf(open.length - put.length)}{scan.length > 0 && <small>ยา high alert {nf(scan.length)} ตัว ต้องสแกนฉลากก่อน</small>}{over.length > 0 && <small className="rs-red">substock ไม่พอ {nf(over.length)} ตัว ยังบันทึกไม่ได้</small>}</span>
        {!go1.length && scan.length > 0 ? <button type="button" className="btn-primary" data-testid="sheet-scan" onClick={() => startHadScan(scan[0]!.m.id)}>สแกนฉลาก high alert</button>
          : <button type="button" className="btn-primary" data-testid="sheet-save" disabled={saving || !go1.length} onClick={() => void save()}>{saving ? 'กำลังบันทึก…' : 'บันทึกตามใบ ' + nf(go1.length) + ' รายการ'}</button>}
      </div>}
    </div>
  );
}

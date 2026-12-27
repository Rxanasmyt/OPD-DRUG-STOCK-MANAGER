import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { Glyph } from '../components/Glyph';
import { drugSearch } from '../utils/drugSearch';
import { readDraft, writeDraft } from '../utils/draft';
import { ATTACH_ACCEPT, readerLost, READER_LOST_TEXT, warmReaders } from '../utils/attach';
import { AttachQueue } from '../components/AttachQueue';
import { daysUntil, digitsOnly, nf, parseIntSafe, thDate } from '../utils/format';
import { bulkOf, reqCategoryOf, usesSubstock, whOutstanding } from '../store/selectors';
import { advanceLot, matchSlipRow, packMeaning, readSlipFile, sameStrength, slipKey, slipComplete, SlipError, type SlipDoc, type SlipRow } from '../utils/whSlip';
import { baht, deliveriesOf, priceMove, unitPriceOf } from '../utils/medPrices';
import type { Med } from '../types';

/** Decisions made on one line. `as`: which reading of "12 X 5" is right when the price does not fit. */
interface Choice { med?: string; skip?: boolean; qty?: string; as?: 'units' | 'packs'; /** the goods themselves were counted against this line */ seen?: boolean }
interface Kept { doc: SlipDoc; file: string; choice: Record<number, Choice>; /** per drug: these are the goods received before the slip (true), or a new delivery (false) */ same?: Record<string, boolean> }
/** Lots of one drug: the same code, or the same name where the slip prints no code. */
const sameItem = (a: SlipRow, b: SlipRow) => a.code === b.code && (!!a.code || (!!a.name && a.name === b.name));
const KNOWN = 'opd-wh-known';
const readKnown = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KNOWN) ?? '{}') as Record<string, string>; } catch { return {}; } };

/** "แนบไฟล์ใบเบิกจากคลัง": the slip that comes with a delivery, read into the receipt in one go. Nothing is saved here — it fills the same receipt that is
 * otherwise typed by hand, which is checked and confirmed as before. */
export function WarehouseSlip() {
  const { state, addRecvMany, refreshAdvances, refreshWhRequested, loadMedPrices, slipReceivedBefore, attachFiles, takeSlipFile, toast } = useApp();
  const [kept, setKept] = useState<Kept | null>(() => readDraft<Kept>('whslip', state.myUid));
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<{ name: string; why: string }[]>([]);
  const [again, setAgain] = useState<number | 'wait' | 'unknown'>('wait');
  const [sure, setSure] = useState(false);
  const [checked, setChecked] = useState(false); // the paper was compared by hand, for a file the app could not read whole
  const [lastPrice, setLastPrice] = useState<Map<string, number>>(new Map());
  const [openOk, setOpenOk] = useState(false);
  const [finding, setFinding] = useState<{ i: number; q: string } | null>(null);
  const [known, setKnown] = useState(readKnown);
  const input = useRef<HTMLInputElement>(null), top = useRef<HTMLElement>(null);
  useEffect(() => { writeDraft('whslip', state.myUid, kept); }, [kept, state.myUid]);

  const rows = useMemo(() => (kept?.doc.rows ?? []).map((row, i) => {
    const auto = matchSlipRow(row, state.meds, known);
    // a drug switched off in the app is left out unless somebody asks for it
    const c: Choice = { ...(auto.state === 'off' ? { skip: true } : {}), ...(kept!.choice[i] ?? {}) };
    const med = (c.med ? state.meds.find((m) => m.id === c.med && m.active) : null) ?? (auto.state === 'ok' ? auto.med : null);
    const bulk = med ? bulkOf(med) : undefined; // one large container, divided here: only the person who divides it knows how many bottles it gave
    const ask = !!med && !bulk && !c.as && packMeaning(row, med) === 'ask';
    const full = c.as === 'packs' ? row.packs : row.packs * row.pack;
    const qty = c.qty !== undefined ? parseIntSafe(c.qty) : full;
    const todo = !c.skip && (!med || ask || ((!!row.odd || !!bulk) && !(qty > 0 && c.qty !== undefined)));
    return { row, i, c, auto, med, ask, bulk, full, qty, todo, off: !med && auto.state === 'off' };
  }), [kept, state.meds, known]);

  // Asked whenever a slip is on screen, not only when it is attached: leaving the tab and coming back used to lose the warning.
  const slipDoc = kept?.doc ?? null;
  const lookUp = async (d: SlipDoc): Promise<number | 'unknown'> => {
    const names = [...new Set(d.rows.flatMap((r) => { const m = matchSlipRow(r, state.meds, known); return m.state === 'ok' ? [m.med!.name] : []; }))];
    if (!d.recvNo || !names.length) return 0;
    try { return await slipReceivedBefore(d.recvNo, names); } catch { return 'unknown'; }
  };
  const medsReady = state.meds.length > 0;
  useEffect(() => {
    if (!slipDoc || !medsReady) return;
    let live = true; setAgain('wait');
    void lookUp(slipDoc).then((n) => { if (live) setAgain(n); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per slip; matching choices do not change whether it was received
  }, [slipDoc, medsReady]);

  // What each drug cost last time, to say what went up. Nice to know, never waited for.
  useEffect(() => {
    if (!slipDoc) return;
    let live = true;
    loadMedPrices().then((rows) => { if (live) setLastPrice(new Map(rows.flatMap((m) => { const d = deliveriesOf(m).filter((x) => x.no !== slipDoc.recvNo).pop(); return d ? [[m.medId, d.price] as const] : []; }))); }, () => { /* offline */ });
    return () => { live = false; };
  }, [slipDoc, loadMedPrices]);

  const load = async (f: File) => {
    setReading(true); setSure(false); setChecked(false);
    try {
      const doc = await readSlipFile(f);
      setKept({ doc, file: f.name, choice: {}, same: {} }); setOpenOk(false); void refreshAdvances(); void refreshWhRequested(true);
      window.setTimeout(() => top.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 120);
    } catch (e) { const why = e instanceof SlipError ? e.message : readerLost(e) ? READER_LOST_TEXT : 'อ่านไฟล์นี้ไม่สำเร็จ — ไฟล์อาจเสียหายหรือมีรหัสผ่าน ลองขอไฟล์ใหม่จากคลัง'; setErr((x) => [...x, { name: f.name, why }]); }
    finally { setReading(false); }
  };
  const pick = (f: File[]) => { if (f.length && !reading) { setErr([]); void attachFiles(f); } };
  const queued = state.attachQueue.filter((q) => q.door === 'slip').length;
  // slips picked together come up one after another: the next opens as soon as this one is in the receipt or taken away
  useEffect(() => { if (!queued || kept || reading) return; const f = takeSlipFile(); if (f) void load(f); }); // eslint-disable-line react-hooks/exhaustive-deps -- a no-op unless a slip is waiting
  useEffect(() => { warmReaders('slip'); }, []);
  const set = (i: number, p: Partial<Choice>) => setKept((k) => (k ? { ...k, choice: { ...k.choice, [i]: { ...(k.choice[i] ?? {}), ...p } } } : k));
  /** The same drug can sit on several lines (one per lot): deciding once settles them all, and the pair is remembered on this device. */
  const choose = (row: SlipRow, i: number, med: Med) => {
    setFinding(null);
    setKept((k) => { if (!k) return k; const choice = { ...k.choice }; k.doc.rows.forEach((r, j) => { if (j === i || sameItem(r, row)) choice[j] = { ...(choice[j] ?? {}), med: med.id, skip: false }; }); return { ...k, choice }; });
    if ((row.code || row.name) && sameStrength(row.name, med.name)) { const n = { ...known, [slipKey(row)]: med.id }; setKnown(n); try { localStorage.setItem(KNOWN, JSON.stringify(n)); } catch { /* just not remembered */ } }
  };

  const unchoose = (row: SlipRow, i: number) => {
    setKept((k) => { if (!k) return k; const choice = { ...k.choice }; k.doc.rows.forEach((r, j) => { if ((j === i || sameItem(r, row)) && choice[j]) { const { med: _m, ...rest } = choice[j]!; void _m; choice[j] = rest; } }); return { ...k, choice }; });
    const { [slipKey(row)]: _gone, ...rest } = known; void _gone; setKnown(rest); try { localStorage.setItem(KNOWN, JSON.stringify(rest)); } catch { /* nothing to undo */ }
    setFinding({ i, q: '' });
  };

  const fileInput = <input ref={input} type="file" multiple accept={ATTACH_ACCEPT} data-testid="slip-file" style={{ display: 'none' }} onChange={(e) => { pick([...(e.target.files ?? [])]); e.target.value = ''; }} />;
  if (!kept) return (
    <>
      {fileInput}
      <button type="button" className="ws-drop" data-testid="slip-drop" data-over={over ? '1' : undefined} disabled={reading} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); pick([...(e.dataTransfer?.files ?? [])]); }}>
        <span className="ws-ico" data-busy={reading ? '1' : undefined}><Glyph e="📎" size={24} /></span>
        <span><b>{reading ? 'กำลังอ่านไฟล์…' : 'แนบไฟล์ใบเบิกจากคลัง'}</b><small>PDF, Excel หรือ CSV — กรอกยา จำนวน lot และวันหมดอายุให้ทั้งใบ · เลือกหลายใบพร้อมกันได้</small></span>
      </button>
      {err.map((x) => <p key={x.name} className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span><b>{x.name}</b> — {x.why}</span></p>)}
      <AttachQueue door="slip" />
    </>
  );

  const { doc } = kept;
  const advance = !!doc.advance;
  const skipped = rows.filter((r) => r.c.skip), sound = rows.filter((r) => !r.todo && !r.c.skip && r.qty > 0);
  const byId = new Map(state.meds.map((m) => [m.id as string, m]));
  // Drugs on this slip that were already received ahead of it. Asked, never assumed: the warehouse can send a separate lot of the same drug on the same day.
  const waiting = new Map<string, { left: number; slips: string[] }>();
  if (!advance) for (const a of state.advances ?? []) { const w = waiting.get(a.medId) ?? { left: 0, slips: [] }; w.left += a.qty - a.settled; if (a.slip && !w.slips.includes(a.slip)) w.slips.push(a.slip); waiting.set(a.medId, w); }
  for (const it of state.recvItems) { const w = it.settle ? waiting.get(it.medId) : undefined; if (w) w.left -= it.settle!; }
  const overlap = [...new Set(sound.map((r) => r.med!.id))].flatMap((id) => { const w = waiting.get(id); return w && w.left > 0 ? [{ id, med: state.meds.find((m) => m.id === id)!, ...w, here: sound.reduce((a, r) => a + (r.med!.id === id ? r.qty : 0), 0) }] : []; });
  // Against what was asked for: whatever this receipt already holds is no longer owed.
  const inReceipt = new Map<string, number>(); for (const it of state.recvItems) inReceipt.set(it.medId, (inReceipt.get(it.medId) ?? 0) + it.qty);
  const owedOf = (id: string) => Math.max(0, whOutstanding(state.whRequested[id]) - (inReceipt.get(id) ?? 0));
  const askedOf = (id: string) => state.whRequested[id]?.qty ?? 0;
  const gotOf = (id: string) => (askedOf(id) > 0 ? state.whRequested[id]!.received + (inReceipt.get(id) ?? 0) : 0);
  // Goods typed in by hand days before their file came: together with this slip they would be more than was ever asked for. Nothing else in the app sees it
  // (the slip number is new, and the "received twice today" question only looks at today), so the same goods were counted twice without a word.
  const inCart = !!doc.recvNo && state.recvItems.some((it) => it.no === doc.recvNo);
  const before = again !== 'wait' && again !== 'unknown' && again > 0;
  const twice = [...new Set(sound.map((r) => r.med!.id))].flatMap((id) => { const got = gotOf(id), here = sound.reduce((a, r) => a + (r.med!.id === id ? r.qty : 0), 0); return got > 0 && here > owedOf(id) && !overlap.some((o) => o.id === id) ? [{ id, med: byId.get(id)!, got, asked: askedOf(id), here }] : []; });
  const repeat = before || inCart || again === 'wait' ? [] : twice; // the same slip once more is one question about the slip, not one per drug
  const open = (o: { id: string }) => kept.same?.[o.id] === undefined;
  const undecided = overlap.filter(open), unsureTwice = repeat.filter(open);
  const budget = new Map(overlap.filter((o) => kept.same?.[o.id]).map((o) => [o.id, o.left]));
  const inHand = new Map(repeat.filter((o) => kept.same?.[o.id]).map((o) => [o.id, o.got]));
  const draw = (m: Map<string, number>, id: string, want: number) => { const n = Math.min(want, m.get(id) ?? 0); if (n) m.set(id, m.get(id)! - n); return n; };
  const settledRows = sound.filter((r) => ![...undecided, ...unsureTwice].some((o) => o.id === r.med!.id)).map((r) => { const settle = draw(budget, r.med!.id, r.qty), had = draw(inHand, r.med!.id, r.qty - settle); return { ...r, settle, had, net: r.qty - settle - had }; });
  const ready = settledRows.filter((r) => r.net > 0 || r.settle > 0), inAlready = settledRows.filter((r) => !(r.net > 0 || r.settle > 0));
  const settled = ready.filter((r) => r.settle > 0);
  const setSame = (ids: string[], v: boolean | undefined) => setKept((k) => { if (!k) return k; const same = { ...(k.same ?? {}) }; for (const id of ids) { if (v === undefined) delete same[id]; else same[id] = v; } return { ...k, same }; });
  const todo = rows.filter((r) => r.todo), left = todo.length + undecided.length + unsureTwice.length;
  const whole = slipComplete(doc);
  const sum = doc.rows.reduce((a, r) => a + (r.value ?? 0), 0);
  const perMed = new Map<string, number>(); for (const r of ready) if (r.net > 0) perMed.set(r.med!.id, (perMed.get(r.med!.id) ?? 0) + r.net);
  const onSlip = new Set(rows.flatMap((r) => (r.med ? [r.med.id as string] : [])));
  const cats = new Set([...onSlip].map((id) => reqCategoryOf(byId.get(id)!)));
  const full = [...perMed].filter(([id, q]) => owedOf(id) > 0 && q >= owedOf(id));
  const excess = [...perMed].filter(([id, q]) => askedOf(id) > 0 && q > owedOf(id));
  const part = [...perMed].filter(([id, q]) => owedOf(id) > 0 && q < owedOf(id));
  const extra = [...perMed].filter(([id]) => !(askedOf(id) > 0));
  // a line still to be decided may well be the drug that looks missing
  const maybe = new Set(todo.flatMap((r) => (r.med ? [] : [r.auto.med, ...r.auto.ideas].flatMap((m) => (m ? [m.id as string] : [])))));
  const missing = Object.keys(state.whRequested).filter((id) => { const m = byId.get(id); return !!m?.active && !onSlip.has(id) && !maybe.has(id) && owedOf(id) > 0 && cats.has(reqCategoryOf(m)); });
  const asked = Object.keys(state.whRequested).length > 0 && perMed.size > 0;
  const seenN = ready.filter((r) => r.c.seen).length;
  const blocked = (before || inCart) && !sure;
  const partial = whole === false && !checked;
  const packOf = (r: (typeof rows)[number]) => (r.c.as === 'packs' ? 1 : r.bulk && r.row.packs > 0 ? Math.max(1, r.qty / r.row.packs) : r.row.pack);
  const moveOf = (r: (typeof rows)[number]) => (r.med && r.row.price ? priceMove(unitPriceOf({ p: r.row.price, k: packOf(r) }), lastPrice.get(r.med.id)) : null);
  const add = async () => {
    if (again === 'wait') { const n = await lookUp(doc); setAgain(n); if (n !== 'unknown' && n > 0 ? !sure : twice.some(open)) return; }
    const ok = await addRecvMany(ready.map((r) => { const { row, med, net, settle } = r; return { medId: med!.id, qty: net, ...(row.price && !advance ? { price: { p: row.price, k: packOf(r) } } : {}), ...(row.company ? { company: row.company } : {}), ...(doc.date ? { slipDate: doc.date } : {}), ...(settle ? { settle } : {}), ...(advance ? { advance: doc.recvNo } : {}), ...(doc.recvNo ? { no: doc.recvNo } : {}), ...(sure ? { again: true as const } : {}), lotNo: row.lot || (advance ? advanceLot(doc.recvNo) : undefined), exp: row.exp ? new Date(row.exp).getTime() : undefined, src: ['ใบคลัง ' + nf(row.packs) + 'x' + nf(row.pack), row.company, row.left !== null ? 'คลังเหลือ lot นี้ ' + nf(row.left) + ' แพ็ค' : '', settle ? 'หักรับล่วงหน้า ' + nf(settle) : '', r.had ? 'หักที่รับแล้ว ' + nf(r.had) : ''].filter(Boolean).join(' · ') }; }), 'รับตามไฟล์ใบเบิก');
    if (!ok) return;
    setKept(null);
    if (queued) { toast('เพิ่มลงใบรับแล้ว — เปิดใบถัดไปให้'); return; }
    window.setTimeout(() => document.querySelector('[data-testid=recv-cart]')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 150);
  };
  const lotLine = (r: SlipRow) => [nf(r.packs) + ' × ' + nf(r.pack), r.lot ? 'lot ' + r.lot : 'ไม่มี lot', r.exp ? 'หมดอายุ ' + thDate(new Date(r.exp).getTime()) : 'ไม่มีวันหมดอายุ', r.company ? 'บริษัท ' + r.company : '', r.price ? baht(r.price) + ' บาท/แพ็ค' : ''].filter(Boolean).join(' · ');
  const doubtful = rows.filter((r) => r.row.unsure && !r.c.skip).length;
  const moved = ready.map(moveOf).filter((m) => m && (m.move === 'up' || m.move === 'down'));
  const chips = (r: (typeof rows)[number]) => {
    const d = r.row.exp ? daysUntil(new Date(r.row.exp).getTime()) : null;
    const mv = moveOf(r);
    return <>
      {r.row.unsure && <em data-tone="red">เทียบ lot · วันหมดอายุ · บริษัท กับใบ</em>}
      {mv && (mv.move === 'up' || mv.move === 'down') && <em data-tone={mv.move === 'up' ? 'red' : 'teal'}>{mv.move === 'up' ? '▲ ราคาขึ้น ' : '▼ ราคาลง '}{nf(Math.round(Math.abs(mv.pct)))}%</em>}
      {d !== null && d < 180 && <em data-tone="red">{d < 0 ? 'หมดอายุแล้ว' : 'เหลืออายุ ' + nf(d) + ' วัน'}</em>}
      {r.row.left === 0 && <em>lot นี้หมดคลังแล้ว</em>}
      {r.med && !usesSubstock(r.med) && <em data-tone="teal">ขึ้นชั้นทันที (ไม่มี substock)</em>}
    </>;
  };

  return (
    <section ref={top} className="card ws" data-testid="wh-slip" aria-label="รับเข้าจากไฟล์ใบเบิก">
      {fileInput}
      <AttachQueue door="slip" />
      <div className="ws-head">
        <span className="ws-ico"><Glyph e="📎" size={22} /></span>
        <div><b>{doc.recvNo ? 'ใบเบิก ' + doc.recvNo : 'ใบเบิกจากคลัง'}</b><small>{[doc.date ? thDate(new Date(doc.date).getTime()) : '', nf(doc.rows.length) + ' รายการ', sum > 0 ? sum.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' บาท' : ''].filter(Boolean).join(' · ')}</small></div>
        <button type="button" className="btn-outline" onClick={() => { setKept(null); }}>เอาไฟล์ออก</button>
      </div>
      {again === 'unknown' && <p className="ws-note" data-tone="amber"><Glyph e="⚠️" size={18} /> <span>เน็ตไม่ถึง จึงยังตรวจไม่ได้ว่าใบนี้เคยรับแล้วหรือยัง — ดูใน “รับเข้าล่าสุดของฉัน” ก่อนรับ</span></p>}
      {inCart && !before && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>ใบเบิก {doc.recvNo} <b>อยู่ในใบรับด้านล่างแล้ว</b> — ถ้าเพิ่มอีกยอดจะซ้ำ{!sure && <button type="button" onClick={() => setSure(true)}>ตั้งใจเพิ่มอีกครั้ง</button>}</span></p>}
      {before && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>ใบเบิก {doc.recvNo} <b>เคยรับเข้าแล้ว</b> — ถ้ารับอีกครั้งยอดจะซ้ำ ตรวจใน “รับเข้าล่าสุดของฉัน” หรือบัตรคุมยาก่อน{!sure && <button type="button" data-testid="slip-sure" onClick={() => setSure(true)}>ตรวจแล้ว ตั้งใจรับอีกครั้ง</button>}</span></p>}
      {whole === true && <p className="ws-note" data-tone="ok"><Glyph e="ok" size={18} /> <span>อ่านครบทุกบรรทัด ตรงกับยอดรวมท้ายใบ</span></p>}
      {whole === false && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>อ่านได้ {nf(doc.rows.length)} รายการ แต่ท้ายใบบอก {doc.count !== null ? nf(doc.count) + ' รายการ' : ''}{doc.total !== null ? ' ' + nf(doc.total) + ' บาท' : ''} — เทียบกับใบกระดาษทีละบรรทัดก่อนรับ{!checked && <button type="button" data-testid="slip-checked" onClick={() => setChecked(true)}>เทียบแล้ว ตรงกับใบ</button>}</span></p>}
      {doubtful > 0 && <p className="ws-note" data-tone="amber" data-testid="slip-unsure"><Glyph e="⚠️" size={18} /> <span>ไฟล์นี้ไม่บอกชัดว่าช่องไหนคือ lot วันหมดอายุ หรือบริษัท {nf(doubtful)} บรรทัด — แตะ “ดูและแก้จำนวน” แล้วเทียบกับใบ (จำนวนยาอ่านได้ถูกต้อง)</span></p>}
      {whole === null && <p className="ws-note"><Glyph e="ℹ️" size={18} /> <span>ไฟล์นี้ไม่มียอดรวมให้เทียบ — นับจำนวนรายการเทียบกับใบกระดาษด้วย</span></p>}

      {advance && <p className="ws-note" data-tone="amber" data-testid="slip-advance"><Glyph e="⏳" size={18} /> <span><b>ใบนี้จ่ายก่อนตรวจรับ</b> — รับเข้าใช้ได้เลย แอปแยกไว้ที่แท็บ “รอตรวจรับ” พอแนบใบจริง แอปหักส่วนที่รับไปแล้วให้ ยอดไม่ซ้ำ</span></p>}
      {!advance && state.advances === null && <p className="ws-note" data-tone="amber"><Glyph e="⚠️" size={18} /> <span>ยังตรวจไม่ได้ว่ามียาตัวไหนรับล่วงหน้าไว้แล้ว (เน็ตไม่ถึง) <button type="button" onClick={() => void refreshAdvances()}>ตรวจอีกครั้ง</button></span></p>}

      {left > 0 && <p className="ws-h" data-tone="red">ต้องตัดสินใจ {nf(left)} รายการ</p>}
      {undecided.length > 1 && <div className="ws-ideas"><button type="button" data-testid="slip-same-all" onClick={() => setSame(undecided.map((o) => o.id), true)}>ยาที่รับล่วงหน้าไว้ {nf(undecided.length)} ตัว เป็นของชุดเดิมทั้งหมด</button></div>}
      {undecided.map((o) => { const cut = Math.min(o.left, o.here); return (
        <div key={'adv' + o.id} className="ws-todo" data-tone="amber" data-testid="slip-overlap">
          <b>{o.med.name}</b>
          <small>รับล่วงหน้าไว้ {nf(o.left)} {o.med.unit}{o.slips.length ? ' · ' + o.slips.join(', ') : ''} · ใบนี้ {nf(o.here)} {o.med.unit}</small>
          <p>ใบนี้คือใบจริงของชุดที่รับไปแล้วใช่ไหม</p>
          <div className="ws-ideas">
            <button type="button" onClick={() => setSame([o.id], true)}>ใช่ — {o.here > cut ? 'รับเพิ่มอีก ' + nf(o.here - cut) : 'ไม่ต้องรับเพิ่ม'}</button>
            <button type="button" data-k="alt" onClick={() => setSame([o.id], false)}>ไม่ใช่ ของใหม่ — รับเต็ม {nf(o.here)}</button>
          </div>
        </div>
      ); })}
      {unsureTwice.length > 1 && <div className="ws-ideas"><button type="button" data-testid="slip-twice-all" onClick={() => setSame(unsureTwice.map((o) => o.id), true)}>ยาที่รับเข้าไปแล้ว {nf(unsureTwice.length)} ตัว เป็นของชุดเดียวกับใบนี้ทั้งหมด</button></div>}
      {unsureTwice.map((o) => (
        <div key={'twice' + o.id} className="ws-todo" data-tone="amber" data-testid="slip-twice">
          <b>{o.med.name}</b>
          <small>ขอไว้ {nf(o.asked)} · รับเข้าไปแล้ว {nf(o.got)} · ใบนี้ {nf(o.here)} {o.med.unit}</small>
          <p>รวมกันแล้วเกินที่ขอ — ที่รับไปแล้วเป็นของชุดเดียวกับใบนี้ไหม</p>
          <div className="ws-ideas">
            <button type="button" onClick={() => setSame([o.id], true)}>ใช่ — {o.here > o.got ? 'รับเพิ่มอีก ' + nf(o.here - o.got) : 'ไม่ต้องรับซ้ำ'}</button>
            <button type="button" data-k="alt" onClick={() => setSame([o.id], false)}>ไม่ใช่ ของใหม่ — รับเต็ม {nf(o.here)}</button>
          </div>
        </div>
      ))}
      {todo.map((r) => (
        <div key={r.i} className="ws-todo" data-testid="slip-todo">
          <b>{r.row.name || 'ไม่มีชื่อในไฟล์'}</b>
          <small>{r.row.code && 'รหัส ' + r.row.code + ' · '}{lotLine(r.row)}</small>
          {!r.med ? (
            <>
              <p>{r.auto.why}</p>
              <div className="ws-ideas">
                {r.auto.state === 'check' && r.auto.med && <button type="button" onClick={() => choose(r.row, r.i, r.auto.med!)}>ใช่ — {r.auto.med.name}</button>}
                {r.auto.ideas.map((m) => { const same = sameStrength(r.row.name, m.name); return <button key={m.id} type="button" data-k={same ? undefined : 'alt'} onClick={() => choose(r.row, r.i, m)}>{m.name}{same ? '' : ' (คนละความแรง)'}</button>; })}
                <button type="button" data-k="alt" onClick={() => setFinding(finding?.i === r.i ? null : { i: r.i, q: '' })}>ค้นหายาอื่น</button>
                <button type="button" data-k="alt" onClick={() => set(r.i, { skip: true })}>ไม่รับรายการนี้</button>
              </div>
              {finding?.i === r.i && (
                <div className="ws-find">
                  <input autoFocus value={finding.q} onChange={(e) => setFinding({ i: r.i, q: e.target.value })} placeholder="พิมพ์ชื่อยาในแอป" aria-label={'ค้นหายาสำหรับ ' + r.row.name} />
                  {finding.q.trim().length > 1 && (() => { const s = drugSearch(state.meds.filter((m) => m.active), finding.q.trim().toLowerCase()); return state.meds.filter((m) => m.active && s.has(m)).slice(0, 8).map((m) => <button key={m.id} type="button" onClick={() => choose(r.row, r.i, m)}>{m.name}</button>); })()}
                </div>
              )}
            </>
          ) : r.ask ? (
            <>
              <p>{r.med.name} — “{nf(r.row.packs)} × {nf(r.row.pack)}” หมายถึงเท่าไร (ราคาในใบไม่เข้ากับหน่วยในแอป)</p>
              <div className="ws-ideas">
                <button type="button" onClick={() => set(r.i, { as: 'packs' })}>{nf(r.row.packs)} {r.med.unit}</button>
                <button type="button" onClick={() => set(r.i, { as: 'units' })}>{nf(r.row.packs * r.row.pack)} {r.med.unit}</button>
              </div>
            </>
          ) : r.bulk ? (
            <form onSubmit={(e) => { e.preventDefault(); const v = parseIntSafe(digitsOnly(String(new FormData(e.currentTarget).get('n') ?? ''))); if (v > 0) set(r.i, { qty: String(v) }); }}>
              <p>{r.med.name} — คลังจ่ายเป็น{r.bulk.unit} แบ่งเป็น{r.med.unit}ได้กี่ขวด</p>
              <div className="ws-ideas">
                <input name="n" className="ws-num" inputMode="numeric" autoComplete="off" placeholder="จำนวนขวดที่แบ่งได้" aria-label={'จำนวนที่แบ่งได้ ' + r.med.name} />
                <button type="submit">รับตามจำนวนนี้</button>
                <button type="button" data-k="alt" onClick={() => set(r.i, { skip: true })}>ยังไม่แบ่ง — ไม่รับตอนนี้</button>
              </div>
            </form>
          ) : (
            <>
              <p>จำนวน × ราคาในบรรทัดนี้ไม่เท่ากับมูลค่า อาจอ่านผิด — ดูใบกระดาษแล้วยืนยัน</p>
              <div className="ws-ideas"><button type="button" onClick={() => set(r.i, { qty: String(r.full) })}>ถูกต้อง {nf(r.full)} {r.med.unit}</button><button type="button" data-k="alt" onClick={() => set(r.i, { skip: true })}>ไม่รับรายการนี้</button></div>
            </>
          )}
        </div>
      ))}

      {ready.length > 0 && (
        <>
          <button type="button" className="ws-h ws-fold" aria-expanded={openOk} data-testid="slip-ready" onClick={() => setOpenOk((o) => !o)}><span>พร้อมรับ {nf(ready.length)} รายการ</span><small>{openOk ? 'ย่อ' : 'ดูและแก้จำนวน'}</small></button>
          <div className="ws-seen" data-done={seenN === ready.length ? '1' : undefined}><span>นับของจริงเทียบใบแล้ว <b>{nf(seenN)}/{nf(ready.length)}</b></span>{seenN < ready.length && <button type="button" data-testid="slip-seen-all" onClick={() => setKept((k) => { if (!k) return k; const choice = { ...k.choice }; for (const r of ready) choice[r.i] = { ...(choice[r.i] ?? {}), seen: true }; return { ...k, choice }; })}>นับครบทุกรายการแล้ว</button>}</div>
          {openOk && ready.map((r) => (
            <div key={r.i} className="ws-row" data-testid="slip-row">
              <input type="checkbox" className="ws-tick" checked={!!r.c.seen} aria-label={'นับของจริงแล้ว ' + r.med!.name + ' lot ' + r.row.lot} onChange={(e) => set(r.i, { seen: e.target.checked })} />
              <div><b>{r.med!.name}</b><small>{lotLine(r.row)}</small><span className="ws-chips">{chips(r)}{r.c.med && !sameStrength(r.row.name, r.med!.name) && <em data-tone="red">คนละความแรงกับในใบ</em>}{(r.c.med || known[slipKey(r.row)]) && <button type="button" onClick={() => unchoose(r.row, r.i)}>จับคู่เอง · เปลี่ยนยา</button>}{r.qty !== r.full && !r.bulk && <em data-tone="amber">แก้จาก {nf(r.full)}</em>}{r.settle > 0 && <em data-tone="amber">รับล่วงหน้าแล้ว {nf(r.settle)} · เข้าเพิ่ม {nf(r.net)}</em>}{overlap.some((o) => o.id === r.med!.id) && <button type="button" onClick={() => setSame([r.med!.id], undefined)}>เปลี่ยนคำตอบเรื่องรับล่วงหน้า</button>}{r.had > 0 && <em data-tone="amber">รับเข้าไปแล้ว {nf(r.had)} · เข้าเพิ่ม {nf(r.net)}</em>}{repeat.some((o) => o.id === r.med!.id) && <button type="button" onClick={() => setSame([r.med!.id], undefined)}>เปลี่ยนคำตอบเรื่องรับซ้ำ</button>}</span></div>
              <label><input value={r.c.qty ?? String(r.full)} inputMode="numeric" aria-label={'จำนวนรับ ' + r.med!.name + ' lot ' + r.row.lot} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set(r.i, { qty: digitsOnly(e.target.value), seen: true })} /><small className="clip1">{r.med!.unit}</small></label>
              <button type="button" aria-label={'ไม่รับ ' + r.med!.name + ' lot ' + r.row.lot} onClick={() => set(r.i, { skip: true })}>✕</button>
            </div>
          ))}
          {!openOk && moved.length > 0 && <p className="ws-sub" data-testid="slip-prices">ราคาเทียบครั้งก่อน: ขึ้น {nf(moved.filter((m) => m!.move === 'up').length)} · ลง {nf(moved.filter((m) => m!.move === 'down').length)} รายการ</p>}
          {!openOk && (() => { const n = ready.filter((r) => r.row.exp && daysUntil(new Date(r.row.exp).getTime()) < 180).length; return n > 0 ? <p className="ws-sub">มี {nf(n)} รายการที่อายุเหลือน้อยกว่า 180 วัน</p> : null; })()}
        </>
      )}
      {skipped.length > 0 && <details className="ws-skip"><summary>ไม่รับ {nf(skipped.length)} รายการ</summary>{skipped.map((r) => <div key={r.i}><span>{r.row.name}{r.off ? ' — ปิดใช้งานในแอป' : ''}</span><button type="button" onClick={() => set(r.i, { skip: false })}>รับด้วย</button></div>)}</details>}
      {inAlready.length > 0 && <details className="ws-skip" data-testid="slip-already"><summary>รับเข้าไปแล้ว ไม่รับซ้ำ {nf(inAlready.length)} รายการ</summary>{inAlready.map((r) => <div key={r.i}><span>{r.med!.name}</span><button type="button" onClick={() => setSame([r.med!.id], undefined)}>เปลี่ยนคำตอบ</button></div>)}</details>}
      {!ready.length && !left && inAlready.length > 0 && <p className="ws-note" data-tone="ok"><Glyph e="ok" size={18} /> <span>ยาในใบนี้รับเข้าไปครบแล้ว — กด “เอาไฟล์ออก” ได้เลย</span></p>}
      {settled.length > 0 && <p className="ws-sub" data-testid="slip-settled">หักของที่รับล่วงหน้าแล้ว {nf(new Set(settled.map((r) => r.med!.id)).size)} ตัว — ยอดที่เข้าเพิ่มคือส่วนที่เหลือ</p>}
      {asked && (
        <details className="ws-skip ws-cmp" data-testid="slip-compare">
          <summary><span>เทียบกับใบที่เราขอ<small>ครบ {nf(full.length)} · ไม่ครบ {nf(part.length)} · ไม่ได้ขอ {nf(extra.length)} · ขอแล้วไม่มา {nf(missing.length)}</small></span></summary>
          {[
            { t: 'มาไม่ครบ', tone: 'amber', l: part.map(([id, q]) => [id, 'ค้างส่ง ' + nf(owedOf(id)) + ' · ใบนี้ ' + nf(q) + ' · ขาด ' + nf(owedOf(id) - q)] as const) },
            { t: 'ขอแล้วไม่อยู่ในใบนี้', tone: 'red', l: missing.map((id) => [id, 'ค้างส่ง ' + nf(owedOf(id))] as const) },
            { t: 'มาโดยไม่ได้ขอ', tone: 'amber', l: extra.map(([id, q]) => [id, 'ใบนี้ ' + nf(q)] as const) },
            { t: 'มาเกินที่ขอ', tone: 'amber', l: excess.map(([id, q]) => [id, 'ค้างส่ง ' + nf(owedOf(id)) + (gotOf(id) > 0 ? ' (รับแล้ว ' + nf(gotOf(id)) + ')' : '') + ' · ใบนี้ ' + nf(q)] as const) },
          ].filter((g) => g.l.length > 0).map((g) => <section key={g.t}><b data-tone={g.tone}>{g.t} {nf(g.l.length)} ตัว</b>{g.l.map(([id, d]) => <p key={id}><span>{byId.get(id)!.name}</span><small>{d} {byId.get(id)!.unit}</small></p>)}</section>)}
          <p className="ws-sub">ส่วนที่ยังไม่มาอยู่ใน “ค้างส่งจากคลัง” ต่อไป</p>
        </details>
      )}
      <button type="button" className="btn-primary ws-go" data-testid="slip-add" disabled={!ready.length || blocked || partial} onClick={() => { if (left) toast('ยังเหลือ ' + nf(left) + ' รายการที่ต้องตัดสินใจก่อน'); else void add(); }} data-wait={left ? '1' : undefined}>
        {blocked ? (before ? 'ใบนี้เคยรับแล้ว' : 'ใบนี้อยู่ในใบรับแล้ว') : partial ? 'เทียบกับใบกระดาษก่อน' : left ? 'ตัดสินใจอีก ' + nf(left) + ' รายการก่อน' : 'เพิ่มลงใบรับ ' + nf(ready.length) + ' รายการ'}
      </button>
    </section>
  );
}

import { MedText } from '../components/SameName';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { Glyph } from '../components/Glyph';
import { BoxQty } from '../components/BoxQty';
import { isBoxed, qtyWords } from '../utils/boxQty';
import { drugSearch } from '../utils/drugSearch';
import { readDraft, writeDraft } from '../utils/draft';
import { ATTACH_ACCEPT, readerLost, READER_LOST_TEXT, warmReaders } from '../utils/attach';
import { AttachQueue, ReaderReload } from '../components/AttachQueue';
import { daysUntil, digitsOnly, latinDigits, nf, parseIntSafe, thDate, thTime } from '../utils/format';
import { bulkOf, reqCategoryOf, usesSubstock, whOutstanding } from '../store/selectors';
import { fetchWhPairs, saveWhPairs } from '../store/repositories/metaRepo';
import { slipNoOf } from '../utils/moveUndo';
import { holdUpdate } from '../utils/autoUpdate';
import { doneWithShared } from '../utils/sharedFiles';
import { acceptedSince, acceptedWithoutNo, waitingOnly } from '../utils/unaccepted';
import { fetchClosedAdvances } from '../store/repositories/advancesRepo';
import { advanceLot, likelyMed, matchSlipRow, otherForm, packMeaning, readSlipFile, receivedPerLine, sameStrength, slipKey, slipComplete, SlipError, type SlipDoc, type SlipRow } from '../utils/whSlip';
import { countedBefore, countedFrom, undoneIn, type CountRow } from '../utils/countedGoods';
import { baht, deliveriesOf, priceMove, unitPriceOf } from '../utils/medPrices';
import type { Advance, Med, Tx } from '../types';

/** Decisions made on one line. `as`: which reading of "12 X 5" is right when the price does not fit. */
interface Choice { med?: string; skip?: boolean; qty?: string | undefined; as?: 'units' | 'packs'; /** the goods themselves were counted against this line */ seen?: boolean; /** received under this slip before, and wanted once more */ more?: boolean }
interface Kept { doc: SlipDoc; file: string; /** typed, for a file that prints no number */ no?: string; choice: Record<number, Choice>; /** per drug: these are the goods received before the slip (true), or a new delivery (false) */ same?: Record<string, boolean>; /** per drug: these goods were already there when the place was counted (true), or came afterwards (false) */ counted?: Record<string, boolean> }
/** Lots of one drug: the same code, or the same name where the slip prints no code. */
const sameItem = (a: SlipRow, b: SlipRow) => a.code === b.code && (!!a.code || (!!a.name && a.name === b.name));
/** What stands under this slip's number already. */
/** `accepted`: taken in ahead and accepted by hand without a number, so they may be this slip's goods. */
type Past = { rows: Tx[]; settled: Advance[]; accepted: Advance[] } | 'wait' | 'unknown';
const KNOWN = 'opd-wh-known';
const readKnown = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KNOWN) ?? '{}') as Record<string, string>; } catch { return {}; } };
const keepKnown = (n: Record<string, string>) => { try { localStorage.setItem(KNOWN, JSON.stringify(n)); } catch { /* just not remembered on this device */ } };

/** "แนบไฟล์ใบเบิกจากคลัง": the slip that comes with a delivery, read, checked against the drugs of the app and what was asked for, and received from here in one press. */
export function WarehouseSlip() {
  const { state, receiveSlip, refreshAdvances, refreshWhRequested, loadMedPrices, slipReceipts, rowsSince, attachFiles, takeSlipFile, toast } = useApp();
  const [kept, setKept] = useState<Kept | null>(() => readDraft<Kept>('whslip', state.myUid));
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<{ name: string; why: string }[]>([]);
  const [past, setPast] = useState<Past>('wait');
  const [sure, setSure] = useState(false);
  const [checked, setChecked] = useState(false); // the paper was compared by hand, for a file the app could not read whole
  const [lastPrice, setLastPrice] = useState<Map<string, number>>(new Map());
  const [openOk, setOpenOk] = useState(false);
  const [more, setMore] = useState(false); // maker and price on every line: not needed while counting
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<number | null>(null); // the line whose number is being typed: it stays where it is, whatever stands in the box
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
    const typed = c.qty !== undefined, qty = typed ? parseIntSafe(c.qty!) : full; // an emptied box is a number on its way, not a line to leave out
    const todo = !c.skip && (!med || ask || ((!!row.odd || !!bulk) && !typed));
    return { row, i, c, auto, med, ask, bulk, full, qty, todo, off: !med && auto.state === 'off' };
  }), [kept, state.meds, known]);

  // Asked whenever a slip is on screen, not only when it is attached: leaving the tab and coming back used to lose the warning.
  const slipDoc = kept?.doc ?? null, slipNo = (slipDoc?.recvNo || kept?.no?.trim()) ?? '';
  const lookUp = useCallback(async (): Promise<Past> => { try { const [p, closed] = await Promise.all([slipReceipts(slipNo), slipDoc && !slipDoc.advance ? fetchClosedAdvances(acceptedSince(Date.now())) : []]); return { ...p, accepted: acceptedWithoutNo(closed, slipDoc?.date || undefined) }; } catch { return 'unknown'; } }, [slipReceipts, slipNo, slipDoc]);
  useEffect(() => {
    if (!slipDoc) return;
    let live = true; setPast('wait');
    const t = window.setTimeout(() => void lookUp().then((n) => { if (live) setPast(n); }), slipDoc.recvNo ? 0 : 500); // a number being typed is looked up once it stands still
    return () => { live = false; window.clearTimeout(t); };
  }, [slipDoc, lookUp]);
  // Another device may receive or cancel meanwhile. What the requisition says came is followed by the app itself, and read again on coming back to a slip.
  const reread = useRef(refreshWhRequested), leftOpen = useRef(!!slipDoc);
  useEffect(() => { reread.current = refreshWhRequested; }, [refreshWhRequested]);
  useEffect(() => {
    if (!slipDoc) return;
    if (leftOpen.current) void reread.current(true);
    leftOpen.current = false;
  }, [slipDoc]);
  // The same for what stands under this slip's number: looked up again once its rows have stopped coming in.
  const saving = !!state.busy['receive'];
  const stir = useMemo(() => {
    if (!slipNo) return '';
    const all = new Set(state.txs.map((t) => t.id as string)), its = state.txs.filter((t) => t.type === 'receive_from_central' && slipNoOf(t.note) === slipNo);
    return its.length + '/' + its.filter((t) => all.has(t.id + 'x')).length;
  }, [state.txs, slipNo]);
  const stirred = useRef({ lookUp, stir });
  useEffect(() => {
    if (stirred.current.lookUp !== lookUp) { stirred.current = { lookUp, stir }; return; } // another number: the effect above looks it up
    if (!slipDoc || saving || stirred.current.stir === stir) return;
    let live = true;
    const t = window.setTimeout(() => { stirred.current = { lookUp, stir }; void lookUp().then((n) => { if (live && n !== 'unknown') setPast(n); }); }, 1500);
    return () => { live = false; window.clearTimeout(t); };
  }, [slipDoc, stir, saving, lookUp]);
  // Pairs confirmed on any device are known on every one; those made here before that was so are handed over the first time.
  useEffect(() => {
    if (!slipDoc) return;
    let live = true;
    fetchWhPairs().then((team) => {
      const mine = readKnown(), extra = Object.entries(mine).filter(([k]) => !(k in team));
      if (live) { const all = { ...team, ...mine }; setKnown(all); keepKnown(all); }
      if (extra.length) return saveWhPairs(Object.fromEntries(extra));
    }).catch(() => { /* offline: this device's own pairs are enough */ });
    return () => { live = false; };
  }, [slipDoc]);

  // Counted since the date on the slip? Then the goods may be in that count already, and adding them now would put them in twice.
  const since = useMemo(() => countedFrom(slipDoc?.date || undefined, Date.now()), [slipDoc]);
  const countedLately = rows.some((r) => r.med && ((usesSubstock(r.med) ? r.med.lastSubCountTs : r.med.lastCountTs) ?? 0) >= since);
  const [older, setOlder] = useState<readonly CountRow[] | null>(null); // null: not looked up; saving asks by itself then
  useEffect(() => {
    if (!slipDoc || !countedLately) return;
    let live = true; setOlder(null);
    rowsSince(since).then((r) => { if (live) setOlder(r); }, () => { /* offline */ });
    return () => { live = false; };
  }, [slipDoc, countedLately, since, rowsSince]);
  const history = useMemo(() => {
    if (countedLately && !older) return null;
    const have = new Set(older?.map((t) => t.id)), all: CountRow[] = [...(older ?? []), ...state.txs.filter((t) => !have.has(t.id))], of = new Map<string, CountRow[]>();
    for (const t of all) if (t.medId && t.ts >= since) { const l = of.get(t.medId); if (l) l.push(t); else of.set(t.medId, [t]); }
    return { of, gone: undoneIn(all) };
  }, [older, countedLately, since, state.txs]);

  // What each drug cost last time, to say what went up. Nice to know, never waited for.
  useEffect(() => {
    if (!slipDoc) return;
    let live = true;
    loadMedPrices().then((rows) => { if (live) setLastPrice(new Map(rows.flatMap((m) => { const d = deliveriesOf(m).filter((x) => x.no !== slipDoc.recvNo).pop(); return d ? [[m.medId, d.price] as const] : []; }))); }, () => { /* offline */ });
    return () => { live = false; };
  }, [slipDoc, loadMedPrices]);

  const load = async (f: File) => {
    setReading(true); setSure(false); setChecked(false);
    const release = holdUpdate();
    try {
      const doc = await readSlipFile(f); void doneWithShared(f);
      setKept({ doc, file: f.name, choice: {}, same: {} }); setOpenOk(false); setQ(''); setEditing(null); setFinding(null); void refreshAdvances(); void refreshWhRequested(true);
      window.setTimeout(() => top.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 120);
    } catch (e) { const why = e instanceof SlipError ? e.message : readerLost(e) ? READER_LOST_TEXT : 'อ่านไฟล์นี้ไม่สำเร็จ — ไฟล์อาจเสียหายหรือมีรหัสผ่าน ลองขอไฟล์ใหม่จากคลัง'; if (why !== READER_LOST_TEXT) void doneWithShared(f); setErr((x) => [...x, { name: f.name, why }]); }
    finally { setReading(false); window.setTimeout(release, 1000); }
  };
  const pick = (f: File[]) => { if (f.length && !reading) { setErr([]); void attachFiles(f); } };
  const queued = state.attachQueue.filter((q) => q.door === 'slip').length;
  // slips picked together come up one after another: the next opens as soon as this one is in the receipt or taken away
  useEffect(() => { if (!queued || kept || reading) return; const f = takeSlipFile(); if (f) void load(f); }); // eslint-disable-line react-hooks/exhaustive-deps -- a no-op unless a slip is waiting
  useEffect(() => { warmReaders('slip'); }, []);
  const set = (i: number, p: Partial<Choice>) => setKept((k) => (k ? { ...k, choice: { ...k.choice, [i]: { ...(k.choice[i] ?? {}), ...p } } } : k));
  /** The same drug can sit on several lines (one per lot): deciding once settles them all, and the pair is remembered on every device. What was answered about the
   * amount was answered for the drug chosen before, so it goes with it. */
  const choose = (row: SlipRow, i: number, med: Med) => {
    setFinding(null);
    setKept((k) => { if (!k) return k; const choice = { ...k.choice }; k.doc.rows.forEach((r, j) => { if (j === i || sameItem(r, row)) { const { as: _a, qty: _q, ...was } = choice[j] ?? {}; void _a; void _q; choice[j] = { ...(was.med === med.id ? choice[j] : was), med: med.id, skip: false }; } }); return { ...k, choice }; });
    // Another form than the slip states (ampoule for tablet) is never remembered from a list or a search: one wrong tap would receive every later slip into that drug,
    // on every device. It is remembered only as the answer to the app's own question about the very drug that carries the code.
    if ((row.code || row.name) && sameStrength(row.name, med.name) && (!otherForm(row.name, med) || matchSlipRow(row, state.meds).med?.id === med.id)) { setKnown((k) => { const n = { ...k, [slipKey(row)]: med.id }; keepKnown(n); return n; }); saveWhPairs({ [slipKey(row)]: med.id }).catch(() => undefined); }
  };
  /** Every line of the same drug at once: a drug with three lots is one question, not three. */
  const setAll = (row: SlipRow, i: number, p: Partial<Choice>, like: (r: SlipRow) => boolean = () => true) => setKept((k) => { if (!k) return k; const choice = { ...k.choice }; k.doc.rows.forEach((r, j) => { if (j === i || (sameItem(r, row) && like(r))) choice[j] = { ...(choice[j] ?? {}), ...p }; }); return { ...k, choice }; });

  const unchoose = (row: SlipRow, i: number) => {
    setKept((k) => { if (!k) return k; const choice = { ...k.choice }; k.doc.rows.forEach((r, j) => { if ((j === i || sameItem(r, row)) && choice[j]) { const { med: _m, as: _a, qty: _q, ...rest } = choice[j]!; void _m; void _a; void _q; choice[j] = rest; } }); return { ...k, choice }; });
    const { [slipKey(row)]: _gone, ...rest } = known; setKnown(rest); keepKnown(rest); if (_gone) saveWhPairs({ [slipKey(row)]: null }).catch(() => undefined);
    setFinding({ i, q: '' });
  };

  const fileInput = <input ref={input} type="file" multiple accept={ATTACH_ACCEPT} data-testid="slip-file" style={{ display: 'none' }} onChange={(e) => { pick([...(e.target.files ?? [])]); e.target.value = ''; }} />;
  if (!kept) return (
    <>
      {fileInput}
      <button type="button" className="ws-drop" data-testid="slip-drop" data-over={over ? '1' : undefined} disabled={reading} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); pick([...(e.dataTransfer?.files ?? [])]); }}>
        <span className="ws-ico" data-busy={reading ? '1' : undefined}><Glyph e="📎" size={24} /></span>
        <span><b>{reading ? 'กำลังอ่านไฟล์…' : 'แนบไฟล์ใบเบิกจากคลัง'}</b><small>PDF, Excel หรือ CSV — แอปอ่านยา จำนวน lot และวันหมดอายุให้ทั้งใบ แล้วรับเข้าได้เลย · เลือกหลายใบพร้อมกันได้</small>{reading && <span className="ws-load" aria-hidden="true" />}</span>
      </button>
      {err.map((x) => <p key={x.name} className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span><b>{x.name}</b> — {x.why}</span></p>)}
      <ReaderReload notes={err} />
      <AttachQueue door="slip" />
    </>
  );

  const { doc } = kept;
  const advance = !!doc.advance;
  const skipped = rows.filter((r) => r.c.skip);
  // Lines this slip's number has received already, on whatever device: marked and left out, so that only the rest is received.
  const before = typeof past === 'object' && past.rows.length + past.settled.length > 0 && !sure;
  const { got, stray } = before ? receivedPerLine(rows.map((r) => (r.med ? { medId: r.med.id, lot: r.row.lot, exp: r.row.exp, qty: r.full } : null)), past.rows, past.settled) : { got: [] as number[], stray: 0 };
  const isIn = (r: (typeof rows)[number]) => (got[r.i] ?? 0) > 0 && !r.c.more;
  const inBefore = rows.filter((r) => isIn(r) && !r.c.skip);
  const usable = rows.filter((r) => !r.todo && !r.c.skip && !isIn(r)), sound = usable.filter((r) => r.qty > 0), empty = usable.filter((r) => r.c.qty === '');
  const allIn = before && inBefore.length > 0 && inBefore.length === rows.length - skipped.length;
  const byId = new Map(state.meds.map((m) => [m.id as string, m]));
  // Drugs on this slip that were already received ahead of it. Asked, never assumed: the warehouse can send a separate lot of the same drug on the same day.
  const waiting = new Map<string, { left: number; slips: string[] }>();
  if (!advance) for (const a of waitingOnly(state.advances)) { const w = waiting.get(a.medId) ?? { left: 0, slips: [] }; w.left += a.qty - a.settled; if (a.slip && !w.slips.includes(a.slip)) w.slips.push(a.slip); waiting.set(a.medId, w); }
  for (const it of state.recvItems) { const w = it.settle ? waiting.get(it.medId) : undefined; if (w) w.left -= it.settle!; }
  const overlap = [...new Set(sound.map((r) => r.med!.id))].flatMap((id) => { const w = waiting.get(id); return w && w.left > 0 ? [{ id, med: state.meds.find((m) => m.id === id)!, ...w, here: sound.reduce((a, r) => a + (r.med!.id === id ? r.qty : 0), 0) }] : []; });
  // Against what was asked for: whatever this receipt already holds is no longer owed.
  const inReceipt = new Map<string, number>(); for (const it of state.recvItems) inReceipt.set(it.medId, (inReceipt.get(it.medId) ?? 0) + it.qty);
  const owedOf = (id: string) => Math.max(0, whOutstanding(state.whRequested[id]) - (inReceipt.get(id) ?? 0));
  const askedOf = (id: string) => state.whRequested[id]?.qty ?? 0;
  const gotOf = (id: string) => (askedOf(id) > 0 ? state.whRequested[id]!.received + (inReceipt.get(id) ?? 0) : 0);
  // Goods typed in by hand days before their file came: together with this slip they would be more than was ever asked for. Nothing else in the app sees it
  // (the slip number is new, and the "received twice today" question only looks at today), so the same goods were counted twice without a word.
  // Typed into the receipt below and not saved yet. The same drug on the slip is most likely the same goods, whether or not the two together pass what was asked for.
  const typed = new Map<string, number>(); for (const it of state.recvItems) if (!it.src) typed.set(it.medId, (typed.get(it.medId) ?? 0) + it.qty);
  const accepted = new Map<string, number>(); if (typeof past === 'object') for (const a of past.accepted) accepted.set(a.medId, (accepted.get(a.medId) ?? 0) + a.qty - a.settled);
  const inCart = !!slipNo && state.recvItems.some((it) => it.no === slipNo);
  const twice = [...new Set(sound.map((r) => r.med!.id))].flatMap((id) => { const here = sound.reduce((a, r) => a + (r.med!.id === id ? r.qty : 0), 0), note = typed.get(id) ?? 0, hand = accepted.get(id) ?? 0, over = gotOf(id) > 0 && here > owedOf(id), got = over ? Math.max(gotOf(id), hand + note) : hand + note; return got > 0 && !overlap.some((o) => o.id === id) ? [{ id, med: byId.get(id)!, got, asked: askedOf(id), here, note, hand, over }] : []; });
  const repeat = before || inCart || past === 'wait' ? [] : twice; // the same slip once more is one question about the slip, not one per drug
  const open = (o: { id: string }) => kept.same?.[o.id] === undefined;
  const undecided = overlap.filter(open), unsureTwice = repeat.filter(open);
  const budget = new Map(overlap.filter((o) => kept.same?.[o.id]).map((o) => [o.id, o.left]));
  const inHand = new Map(repeat.filter((o) => kept.same?.[o.id]).map((o) => [o.id, o.got]));
  const draw = (m: Map<string, number>, id: string, want: number) => { const n = Math.min(want, m.get(id) ?? 0); if (n) m.set(id, m.get(id)! - n); return n; };
  const settledRows = sound.filter((r) => ![...undecided, ...unsureTwice].some((o) => o.id === r.med!.id)).map((r) => { const settle = draw(budget, r.med!.id, r.qty), had = draw(inHand, r.med!.id, r.qty - settle); return { ...r, settle, had, net: r.qty - settle - had }; });
  const ready = settledRows.filter((r) => r.net > 0 || r.settle > 0), inAlready = settledRows.filter((r) => !(r.net > 0 || r.settle > 0));
  const settled = ready.filter((r) => r.settle > 0);
  const coming = new Map<string, number>(); for (const r of ready) if (r.net > 0) coming.set(r.med!.id, (coming.get(r.med!.id) ?? 0) + r.net);
  const countAsks = history ? [...coming].flatMap(([id, qty]) => { const med = byId.get(id)!, c = countedBefore(history.of.get(id) ?? [], { medId: id, loc: usesSubstock(med) ? 'substock' : 'floor', qty, slipDate: doc.date || undefined, now: Date.now() }, history.gone); return c ? [{ id, med, qty, c }] : []; }) : [];
  const unsureCounted = countAsks.filter((o) => kept.counted?.[o.id] === undefined).sort((a, b) => Number(b.c.likely) - Number(a.c.likely));
  const wasCounted = (id: string) => (countAsks.some((o) => o.id === id) ? kept.counted?.[id] : history ? false : undefined);
  const setCounted = (ids: string[], v: boolean | undefined) => setKept((k) => { if (!k) return k; const counted = { ...(k.counted ?? {}) }; for (const id of ids) { if (v === undefined) delete counted[id]; else counted[id] = v; } return { ...k, counted }; });
  const countedN = ready.filter((r) => r.net > 0 && wasCounted(r.med!.id)).length;
  const setSame = (ids: string[], v: boolean | undefined) => setKept((k) => { if (!k) return k; const same = { ...(k.same ?? {}) }; for (const id of ids) { if (v === undefined) delete same[id]; else same[id] = v; } return { ...k, same }; });
  const todo = rows.filter((r) => r.todo && !isIn(r));
  // One question per drug, not per lot; and those the app is nearly sure of go into one list to look over.
  const asks = todo.filter((r, k) => (!r.bulk && !r.row.odd) || !r.med ? todo.findIndex((x) => (!x.med === !r.med) && sameItem(x.row, r.row) && (r.med ? x.row.pack === r.row.pack : true)) === k : true);
  const likely = asks.flatMap((r) => { const m = r.med ? null : likelyMed(r.row, r.auto); return m && finding?.i !== r.i ? [{ r, m }] : []; });
  const pairs = likely.length > 1 ? likely : [], single = asks.filter((r) => !pairs.some((p) => p.r.i === r.i));
  const lotsOf = (r: (typeof rows)[number]) => todo.filter((x) => sameItem(x.row, r.row));
  const left = asks.length + undecided.length + unsureTwice.length + (unsureCounted.length ? 1 : 0);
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
  const blocked = allIn || (inCart && !sure);
  const partial = whole === false && !checked;
  const packOf = (r: (typeof rows)[number]) => (r.c.as === 'packs' ? 1 : r.bulk && r.row.packs > 0 ? Math.max(1, r.qty / r.row.packs) : r.row.pack);
  const moveOf = (r: (typeof rows)[number]) => (r.med && r.row.price ? priceMove(unitPriceOf({ p: r.row.price, k: packOf(r) }), lastPrice.get(r.med.id)) : null);
  const add = async () => {
    if (empty.length) { setOpenOk(true); setQ(''); toast('ยังไม่ได้ใส่จำนวนของ ' + empty[0]!.med!.name); setEditing(empty[0]!.i); return; }
    let seen = past;
    if (seen === 'wait') { seen = await lookUp(); setPast(seen); if (typeof seen === 'object' ? (seen.rows.length + seen.settled.length > 0 && !sure) || seen.accepted.some((a) => sound.some((r) => r.med!.id === a.medId) && kept.same?.[a.medId] === undefined) : false) return; if (twice.some(open)) return; }
    const known = sure ? true as const : typeof seen === 'object' ? seen.rows.length : 0;
    let gone = false; const ok = await receiveSlip(ready.map((r) => { const { row, med, net, settle } = r; return { medId: med!.id, qty: net, ...(row.price && !advance ? { price: { p: row.price, k: packOf(r) } } : {}), ...(row.company ? { company: row.company } : {}), ...(doc.date ? { slipDate: doc.date } : {}), ...(settle ? { settle } : {}), ...(advance ? { advance: slipNo } : {}), ...(slipNo ? { no: slipNo } : {}), ...(known ? { again: known } : {}), ...(wasCounted(med!.id) !== undefined ? { counted: wasCounted(med!.id)! } : {}), lotNo: row.lot || (advance ? advanceLot(slipNo) : undefined), exp: row.exp ? new Date(row.exp).getTime() : undefined, src: ['ใบคลัง ' + nf(row.packs) + 'x' + nf(row.pack), row.company, row.left !== null ? 'คลังเหลือ lot นี้ ' + nf(row.left) + ' แพ็ค' : '', settle ? 'หักรับล่วงหน้า ' + nf(settle) : '', r.had ? 'หักที่รับแล้ว ' + nf(r.had) : ''].filter(Boolean).join(' · ') }; }), { stay: queued > 0, ask: true, sent: () => { gone = true; setKept(null); } });
    if (!ok && !gone) setPast(await lookUp()); // answered with no: perhaps another device was first, so say what is still to come
  };
  const lotLine = (r: SlipRow) => [nf(r.packs) + ' × ' + nf(r.pack), r.lot ? 'lot ' + r.lot : 'ไม่มี lot', r.exp ? 'หมดอายุ ' + thDate(new Date(r.exp).getTime()) : 'ไม่มีวันหมดอายุ'].join(' · ');
  /** The size of one box on this line, when its number counts boxes. */
  const boxOf = (r: (typeof rows)[number]) => (r.bulk || r.c.as === 'packs' ? undefined : r.row.pack > 1 ? r.row.pack : r.med?.packSize);
  const rowLine = (r: (typeof rows)[number]) => (!r.bulk && r.c.as !== 'packs' && r.row.pack > 1 ? nf(r.row.packs) + ' กล่อง × ' + lotLine(r.row).split(' × ').slice(1).join(' × ') : lotLine(r.row));
  const buyLine = (r: SlipRow) => [r.company ? 'บริษัท ' + r.company : '', r.price ? baht(r.price) + ' บาท/แพ็ค' : ''].filter(Boolean).join(' · ');
  const doubtful = rows.filter((r) => r.row.unsure && !r.c.skip).length;
  const moved = ready.map(moveOf).filter((m) => m && (m.move === 'up' || m.move === 'down'));
  const chips = (r: Pick<(typeof ready)[number], keyof (typeof ready)[number]>) => {
    const d = r.row.exp ? daysUntil(new Date(r.row.exp).getTime()) : null;
    const mv = moveOf(r);
    return <>
      {r.row.unsure && <em data-tone="red">เทียบ lot · วันหมดอายุ · บริษัท กับใบ</em>}
      {mv && (mv.move === 'up' || mv.move === 'down') && <em data-tone={mv.move === 'up' ? 'red' : 'teal'}>{mv.move === 'up' ? '▲ ราคาขึ้น ' : '▼ ราคาลง '}{nf(Math.round(Math.abs(mv.pct)))}%</em>}
      {d !== null && d < 180 && <em data-tone="red">{d < 0 ? 'หมดอายุแล้ว' : 'เหลืออายุ ' + nf(d) + ' วัน'}</em>}
      {asked && !r.settle && !r.had && perMed.has(r.med!.id) && ((id, q) => (!(askedOf(id) > 0) ? <em data-tone="amber">ไม่ได้ขอ</em> : q < owedOf(id) ? <em data-tone="amber">ค้างส่ง {nf(owedOf(id))} · ขาด {nf(owedOf(id) - q)}</em> : q > owedOf(id) ? <em data-tone="amber">เกินที่ค้างส่ง {nf(q - owedOf(id))}</em> : null))(r.med!.id as string, perMed.get(r.med!.id)!)}
      {r.row.left === 0 && <em>lot นี้หมดคลังแล้ว</em>}
      {r.med && !usesSubstock(r.med) && <em data-tone="teal">ขึ้นชั้นทันที (ไม่มี substock)</em>}
    </>;
  };

  const isReady = new Map(ready.map((r) => [r.i, r]));
  const listed = usable.filter((r) => isReady.has(r.i) || r.c.qty === '' || editing === r.i), hit = q.trim().toLowerCase();
  const shown = listed.filter((r) => !hit || editing === r.i || [r.med!.name, r.row.name, r.row.lot, r.row.code].some((x) => x.toLowerCase().includes(hit)));
  const quiet = editing !== null; // no question pops up above a number that is still being typed
  const when = before ? past.rows[0] ?? null : null;
  const openEdit = (r: (typeof rows)[number]) => { const was = rows.find((x) => x.i === editing); if (was) endEdit(was); setEditing(r.i); };
  const endEdit = (r: (typeof rows)[number]) => { setEditing((e) => (e === r.i ? null : e)); if (r.c.qty === '') set(r.i, { qty: undefined }); else if (r.c.qty !== undefined && r.qty === 0) set(r.i, { qty: undefined, skip: true }); };
  const find = (r: (typeof rows)[number]) => finding?.i === r.i && (
    <div className="ws-find">
      <input autoFocus value={finding.q} onChange={(e) => setFinding({ i: r.i, q: e.target.value })} placeholder="พิมพ์ชื่อยาในแอป" aria-label={'ค้นหายาสำหรับ ' + r.row.name} />
      {finding.q.trim().length > 1 && (() => { const s = drugSearch(state.meds.filter((m) => m.active), finding.q.trim().toLowerCase()); return state.meds.filter((m) => m.active && s.has(m)).slice(0, 8).map((m) => <button key={m.id} type="button" onClick={() => choose(r.row, r.i, m)}><MedText m={m} /></button>); })()}
    </div>
  );

  return (
    <section ref={top} className="card ws" data-testid="wh-slip" aria-label="รับเข้าจากไฟล์ใบเบิก">
      {fileInput}
      <AttachQueue door="slip" />
      <div className="ws-head">
        <span className="ws-ico"><Glyph e="📎" size={22} /></span>
        <div><b>{slipNo ? 'ใบเบิก ' + slipNo : 'ใบเบิกจากคลัง'}</b><small>{[doc.date ? thDate(new Date(doc.date).getTime()) : '', nf(doc.rows.length) + ' รายการ', sum > 0 ? sum.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' บาท' : ''].filter(Boolean).join(' · ')}</small>{whole === true && <em className="ws-ok"><Glyph e="ok" size={16} /> อ่านครบทุกบรรทัด ตรงกับยอดรวมท้ายใบ</em>}</div>
        <button type="button" className="btn-outline" onClick={() => { setKept(null); }}>เอาไฟล์ออก</button>
      </div>
      {!doc.recvNo && <label className="ws-no"><span>เลขที่ใบเบิก <small>ไฟล์นี้ไม่มีเลข ใส่ตามใบกระดาษ (เว้นว่างได้)</small></span><input value={kept.no ?? ''} onChange={(e) => { const v = e.target.value; setKept((k) => (k ? { ...k, no: latinDigits(v) } : k)); }} aria-label="เลขที่ใบเบิก" autoComplete="off" /></label>}
      {past === 'unknown' && <p className="ws-note" data-tone="amber"><Glyph e="⚠️" size={18} /> <span>เน็ตไม่ถึง จึงยังตรวจไม่ได้ว่าใบนี้เคยรับแล้วหรือยัง <button type="button" onClick={() => { setPast('wait'); void lookUp().then(setPast); }}>ตรวจอีกครั้ง</button></span></p>}
      {inCart && !before && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>ใบเบิก {slipNo} <b>อยู่ในใบรับด้านล่างแล้ว</b> — ถ้ารับจากตรงนี้อีกยอดจะซ้ำ{!sure && <button type="button" onClick={() => setSure(true)}>ตั้งใจรับอีกครั้ง</button>}</span></p>}
      {allIn && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>ใบเบิก {slipNo} <b>เคยรับเข้าแล้ว</b>ทั้งใบ{when ? ' เมื่อ ' + thDate(when.ts) + ' ' + thTime(when.ts) + ' โดย ' + when.by : ''} — ถ้ารับอีกครั้งยอดจะซ้ำ <button type="button" data-testid="slip-sure" onClick={() => setSure(true)}>คลังส่งมาอีกรอบ — รับซ้ำทั้งใบ</button></span></p>}
      {before && !allIn && <p className="ws-note" data-tone="amber" data-testid="slip-part"><Glyph e="⏳" size={18} /> <span><b>ใบนี้รับไปแล้ว {nf(inBefore.length)} จาก {nf(rows.length)} รายการ</b>{when ? ' (' + thDate(when.ts) + ' ' + thTime(when.ts) + ' โดย ' + when.by + ')' : ''} — แอปตัดออกให้แล้ว เหลือเฉพาะที่ยังไม่ได้รับ{stray > 0 ? ' · มีอีก ' + nf(stray) + ' รายการที่บันทึกด้วยเลขใบนี้แต่ไม่ตรงกับบรรทัดในไฟล์ ดูที่ “รับเข้าล่าสุดของฉัน”' : ''}</span></p>}
      {whole === false && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>อ่านได้ {nf(doc.rows.length)} รายการ แต่ท้ายใบบอก {doc.count !== null ? nf(doc.count) + ' รายการ' : ''}{doc.total !== null ? ' ' + nf(doc.total) + ' บาท' : ''} — เทียบกับใบกระดาษทีละบรรทัดก่อนรับ{!checked && <button type="button" data-testid="slip-checked" onClick={() => setChecked(true)}>เทียบแล้ว ตรงกับใบ</button>}</span></p>}
      {doubtful > 0 && <p className="ws-note" data-tone="amber" data-testid="slip-unsure"><Glyph e="⚠️" size={18} /> <span>ไฟล์นี้ไม่บอกชัดว่าช่องไหนคือ lot วันหมดอายุ หรือบริษัท {nf(doubtful)} บรรทัด — แตะ “ดูรายการ” แล้วเทียบกับใบ (จำนวนยาอ่านได้ถูกต้อง)</span></p>}
      {whole === null && <p className="ws-note"><Glyph e="ℹ️" size={18} /> <span>ไฟล์นี้ไม่มียอดรวมให้เทียบ — นับจำนวนรายการเทียบกับใบกระดาษด้วย</span></p>}

      {advance && <p className="ws-note" data-tone="amber" data-testid="slip-advance"><Glyph e="⏳" size={18} /> <span><b>ใบนี้จ่ายก่อนตรวจรับ</b> — รับเข้าใช้ได้เลย แอปแยกไว้ที่แท็บ “รอตรวจรับ / ยืม” พอแนบใบจริง แอปหักส่วนที่รับไปแล้วให้ ยอดไม่ซ้ำ</span></p>}
      {!advance && state.advances === null && <p className="ws-note" data-tone="amber"><Glyph e="⚠️" size={18} /> <span>ยังตรวจไม่ได้ว่ามียาตัวไหนรับล่วงหน้าไว้แล้ว (เน็ตไม่ถึง) <button type="button" onClick={() => void refreshAdvances()}>ตรวจอีกครั้ง</button></span></p>}

      {left > 0 && <p className="ws-h" data-tone="red">ต้องตัดสินใจ {nf(left)} รายการ</p>}
      {!quiet && undecided.length > 1 && <div className="ws-ideas"><button type="button" data-testid="slip-same-all" onClick={() => setSame(undecided.map((o) => o.id), true)}>ยาที่รับล่วงหน้าไว้ {nf(undecided.length)} ตัว เป็นของชุดเดิมทั้งหมด</button></div>}
      {!quiet && undecided.map((o) => { const cut = Math.min(o.left, o.here); return (
        <div key={'adv' + o.id} className="ws-todo" data-tone="amber" data-testid="slip-overlap">
          <b><MedText m={o.med} /></b>
          <small>รับล่วงหน้าไว้ {nf(o.left)} {o.med.unit}{o.slips.length ? ' · ' + o.slips.join(', ') : ''} · ใบนี้ {nf(o.here)} {o.med.unit}</small>
          <p>ใบนี้คือใบจริงของชุดที่รับไปแล้วใช่ไหม</p>
          <div className="ws-ideas">
            <button type="button" onClick={() => setSame([o.id], true)}>ใช่ — {o.here > cut ? 'รับเพิ่มอีก ' + nf(o.here - cut) : 'ไม่ต้องรับเพิ่ม'}</button>
            <button type="button" data-k="alt" onClick={() => setSame([o.id], false)}>ไม่ใช่ ของใหม่ — รับเต็ม {nf(o.here)}</button>
          </div>
        </div>
      ); })}
      {!quiet && unsureTwice.length > 1 && <div className="ws-ideas"><button type="button" data-testid="slip-twice-all" onClick={() => setSame(unsureTwice.map((o) => o.id), true)}>ยาที่รับเข้าไปแล้ว {nf(unsureTwice.length)} ตัว เป็นของชุดเดียวกับใบนี้ทั้งหมด</button></div>}
      {!quiet && unsureTwice.map((o) => (
        <div key={'twice' + o.id} className="ws-todo" data-tone="amber" data-testid="slip-twice">
          <b><MedText m={o.med} /></b>
          <small>{o.over ? 'ขอไว้ ' + nf(o.asked) + ' · รับเข้าไปแล้ว ' + nf(o.got) + (o.note > 0 ? ' (รวมที่พิมพ์ไว้ด้านล่าง ' + nf(o.note) + ' ยังไม่ได้กดรับ)' : '') : [o.hand > 0 && 'รับล่วงหน้าและกดตรวจรับแล้ว ' + nf(o.hand) + ' (ไม่ได้ใส่เลขที่ใบ)', o.note > 0 && 'พิมพ์ไว้ด้านล่างแล้ว ' + nf(o.note) + ' ยังไม่ได้กดรับ'].filter(Boolean).join(' · ')} · ใบนี้ {nf(o.here)} {o.med.unit}</small>
          <p>{o.over ? 'รวมกันแล้วเกินที่ขอ — ที่รับไปแล้วเป็นของชุดเดียวกับใบนี้ไหม' : o.hand > 0 ? 'ที่รับไปแล้วเป็นของชุดเดียวกับใบนี้ไหม' : 'ที่พิมพ์ไว้เป็นของชุดเดียวกับใบนี้ไหม'}</p>
          <div className="ws-ideas">
            <button type="button" onClick={() => setSame([o.id], true)}>ใช่ — {o.here > o.got ? 'รับเพิ่มอีก ' + nf(o.here - o.got) : 'ไม่ต้องรับซ้ำ'}</button>
            <button type="button" data-k="alt" onClick={() => setSame([o.id], false)}>ไม่ใช่ ของใหม่ — รับเต็ม {nf(o.here)}</button>
          </div>
        </div>
      ))}
      {/* last: a line that finds its drug only now may bring one more that was counted, and the whole slip is one answer */}
      {!quiet && unsureCounted.length > 0 && left === 1 && (() => { const n = unsureCounted.length, ids = unsureCounted.map((o) => o.id), like = unsureCounted.filter((o) => o.c.likely).length, all = n > 1 ? ' ทั้ง ' + nf(n) + ' ตัว' : ''; const one = (o: (typeof unsureCounted)[number]) => 'นับเมื่อ ' + thDate(o.c.ts) + ' ' + thTime(o.c.ts) + ' ' + (o.c.found > 0 ? 'ได้เพิ่ม ' + nf(o.c.found) : 'ไม่พบของเกิน') + ' · ใบนี้ ' + nf(o.qty) + ' ' + o.med.unit; return (
        <div className="ws-todo" data-tone="amber" data-testid="slip-counted">
          <b>{n > 1 ? 'ยา ' + nf(n) + ' ตัวในใบนี้ถูกนับไปแล้ว' : <MedText m={unsureCounted[0]!.med} />}</b>
          <small>{n > 1 ? (doc.date ? 'นับตั้งแต่วันที่ในใบ (' + thDate(Date.parse(doc.date)) + ') เป็นต้นมา' : 'นับในสัปดาห์นี้') + (like > 0 ? ' · ' + nf(like) + ' ตัวนับได้เพิ่มใกล้เคียงจำนวนในใบ จึงน่าจะนับรวมไว้แล้ว' : '') : one(unsureCounted[0]!)}</small>
          <p>ตอนนับ มีของใบนี้อยู่ด้วยแล้วหรือยัง — ถ้ามีแล้ว แอปลงรับให้ครบ (lot ราคา ยอดค้างส่ง) แต่ไม่บวกยอดซ้ำ</p>
          <div className="ws-ideas">
            <button type="button" data-testid="slip-counted-yes" onClick={() => setCounted(ids, true)}>มีแล้ว — ไม่บวกซ้ำ{all}</button>
            <button type="button" data-testid="slip-counted-no" data-k="alt" onClick={() => setCounted(ids, false)}>ยังไม่มี ของมาหลังนับ — บวกเข้า{all}</button>
          </div>
          {n > 1 && <details className="ws-each" open={n <= 3}><summary>แต่ละตัวไม่เหมือนกัน — ตอบทีละตัว</summary>{unsureCounted.map((o) => <p key={o.id} className="ws-pair"><span><b><MedText m={o.med} /></b><br /><small>{one(o)}</small></span><button type="button" aria-label={o.med.name + ' นับรวมไว้แล้ว'} onClick={() => setCounted([o.id], true)}>มีแล้ว</button><button type="button" aria-label={o.med.name + ' ของมาหลังนับ'} onClick={() => setCounted([o.id], false)}>ยังไม่มี</button></p>)}</details>}
        </div>
      ); })()}
      {pairs.length > 0 && (
        <div className="ws-todo" data-tone="amber" data-testid="slip-pairs">
          <b>จับคู่ยา {nf(pairs.length)} ตัว — ดูว่าเป็นยาตัวเดียวกัน</b>
          <small>รหัสในใบไม่ตรงกับในแอป แต่ชื่อและความแรงตรงกัน · ตอบครั้งเดียว ครั้งหน้าไม่ถามอีก</small>
          {pairs.map(({ r, m }) => <p key={r.i} className="ws-pair"><span><small>ในใบ</small> {r.row.name}<br /><small>ในแอป</small> <b><MedText m={m} /></b></span><button type="button" aria-label={'เปลี่ยนยาที่จับคู่กับ ' + r.row.name} onClick={() => setFinding({ i: r.i, q: '' })}>ไม่ใช่</button></p>)}
          <div className="ws-ideas"><button type="button" data-testid="slip-pairs-ok" onClick={() => pairs.forEach(({ r, m }) => choose(r.row, r.i, m))}>ถูกต้องทั้ง {nf(pairs.length)} ตัว</button></div>
        </div>
      )}
      {single.map((r) => { const lots = lotsOf(r), best = r.med ? null : likelyMed(r.row, r.auto); return (
        <div key={r.i} className="ws-todo" data-testid="slip-todo">
          <b>{r.row.name || 'ไม่มีชื่อในไฟล์'}</b>
          <small>{r.row.code && 'รหัส ' + r.row.code + ' · '}{lots.length > 1 && !r.med ? nf(lots.length) + ' lot · ' + lots.map((x) => nf(x.row.packs) + ' × ' + nf(x.row.pack)).join(' + ') : lotLine(r.row)}</small>
          {!r.med ? (
            <>
              <p>{r.auto.why}</p>
              <div className="ws-ideas">
                {r.auto.state === 'check' && r.auto.med && <button type="button" onClick={() => choose(r.row, r.i, r.auto.med!)}>ใช่ — <MedText m={r.auto.med} /></button>}
                {r.auto.ideas.map((m) => { const strength = sameStrength(r.row.name, m.name), same = strength && !otherForm(r.row.name, m); return <button key={m.id} type="button" data-k={same && (!best || best.id === m.id) ? undefined : 'alt'} onClick={() => choose(r.row, r.i, m)}><MedText m={m} />{same ? '' : strength ? ' (คนละรูปแบบ)' : ' (คนละความแรง)'}</button>; })}
                <button type="button" data-k="alt" onClick={() => setFinding(finding?.i === r.i ? null : { i: r.i, q: '' })}>ค้นหายาอื่น</button>
                <button type="button" data-k="alt" onClick={() => setAll(r.row, r.i, { skip: true })}>ไม่รับรายการนี้</button>
              </div>
              {find(r)}
            </>
          ) : r.ask ? (
            <>
              <p><MedText m={r.med} /> — “{nf(r.row.packs)} × {nf(r.row.pack)}” หมายถึงเท่าไร (ราคาในใบไม่เข้ากับหน่วยในแอป)</p>
              <div className="ws-ideas">
                <button type="button" onClick={() => setAll(r.row, r.i, { as: 'packs' }, (x) => x.pack === r.row.pack)}>{nf(r.row.packs)} {r.med.unit}</button>
                <button type="button" onClick={() => setAll(r.row, r.i, { as: 'units' }, (x) => x.pack === r.row.pack)}>{nf(r.row.packs * r.row.pack)} {r.med.unit}</button>
              </div>
            </>
          ) : r.bulk ? (
            <form onSubmit={(e) => { e.preventDefault(); const v = parseIntSafe(digitsOnly(String(new FormData(e.currentTarget).get('n') ?? ''))); if (v > 0) set(r.i, { qty: String(v) }); }}>
              <p><MedText m={r.med} /> — คลังจ่ายเป็น{r.bulk.unit} แบ่งเป็น{r.med.unit}ได้กี่ขวด</p>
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
          {r.med && (r.c.med || known[slipKey(r.row)]) && <div className="ws-ideas"><button type="button" data-k="alt" onClick={() => unchoose(r.row, r.i)}>เลือกยาผิด — เปลี่ยนยา</button></div>}
        </div>
      ); })}

      {/* a choice that does not fit the paper stays in sight: the red mark on its line sits in the folded list below */}
      {(() => { const odd = listed.filter((r, k) => r.c.med && (!sameStrength(r.row.name, r.med!.name) || otherForm(r.row.name, r.med!)) && listed.findIndex((x) => slipKey(x.row) === slipKey(r.row)) === k); return odd.length > 0 && (
        <div className="ws-todo" data-tone="red" data-testid="slip-odd" role="alert">
          <b>ยาที่เลือกไม่ตรงกับในใบ {nf(odd.length)} ตัว</b><small>ดูฉลากบนกล่องก่อนรับเข้า</small>
          {odd.map((r) => <p key={r.i} className="ws-pair"><span><small>ในใบ</small> {r.row.name}<br /><small>ที่เลือก</small> <b><MedText m={r.med!} /></b></span><button type="button" aria-label={'เปลี่ยนยาที่เลือกให้ ' + r.row.name} onClick={() => unchoose(r.row, r.i)}>เปลี่ยน</button></p>)}
        </div>
      ); })()}

      {listed.length > 0 && (
        <>
          <button type="button" className="ws-h ws-fold" aria-expanded={openOk} data-testid="slip-ready" onClick={() => { setOpenOk((o) => !o); setQ(''); }}><span>พร้อมรับ {nf(ready.length)} รายการ</span><small>{openOk ? 'ย่อ' : 'ดูรายการ · แก้จำนวน'}</small></button>
          <div className="ws-seen" data-done={seenN === ready.length ? '1' : undefined}><span>นับของจริงเทียบใบแล้ว <b>{nf(seenN)}/{nf(ready.length)}</b></span>{seenN < ready.length && <button type="button" data-testid="slip-seen-all" onClick={() => setKept((k) => { if (!k) return k; const choice = { ...k.choice }; for (const r of ready) choice[r.i] = { ...(choice[r.i] ?? {}), seen: true }; return { ...k, choice }; })}>นับครบทุกรายการแล้ว</button>}</div>
          {openOk && listed.length > 8 && <div className="ws-tools"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="หายาในใบนี้ (ชื่อ / lot)" aria-label="หายาในใบนี้" autoComplete="off" /><button type="button" className="chip" aria-pressed={more} onClick={() => setMore((m) => !m)}>บริษัท · ราคา</button></div>}
          {openOk && <div className="ws-list">{shown.map((row) => { const r = isReady.get(row.i) ?? { ...row, settle: 0, had: 0, net: row.qty }; const hole = r.c.qty === ''; return (
            <div key={r.i} className="ws-row" data-testid="slip-row" data-seen={r.c.seen ? '1' : undefined} data-hole={hole ? '1' : undefined}>
              <input type="checkbox" className="ws-tick" checked={!!r.c.seen} aria-label={'นับของจริงแล้ว ' + r.med!.name + ' lot ' + r.row.lot} onChange={(e) => set(r.i, { seen: e.target.checked })} />
              <div><b><MedText m={r.med!} /></b><small>{rowLine(r)}</small>{(more || listed.length <= 8) && buyLine(r.row) && <small>{buyLine(r.row)}</small>}<span className="ws-chips">{chips(r)}{r.c.med && !sameStrength(r.row.name, r.med!.name) && <em data-tone="red">คนละความแรงกับในใบ</em>}{r.c.med && otherForm(r.row.name, r.med!) && <em data-tone="red">ในใบเป็น{otherForm(r.row.name, r.med!)}</em>}{(r.c.med || known[slipKey(r.row)]) && <button type="button" onClick={() => unchoose(r.row, r.i)}>ในใบ: {r.row.name} · เปลี่ยนยา</button>}{r.qty !== r.full && !r.bulk && !hole && <em data-tone="amber">แก้จาก {nf(r.full)}</em>}{r.settle > 0 && <em data-tone="amber">รับล่วงหน้าแล้ว {nf(r.settle)} · เข้าเพิ่ม {nf(r.net)}</em>}{overlap.some((o) => o.id === r.med!.id) && <button type="button" onClick={() => setSame([r.med!.id], undefined)}>เปลี่ยนคำตอบเรื่องรับล่วงหน้า</button>}{r.had > 0 && <em data-tone="amber">รับเข้าไปแล้ว {nf(r.had)} · เข้าเพิ่ม {nf(r.net)}</em>}{repeat.some((o) => o.id === r.med!.id) && <button type="button" onClick={() => setSame([r.med!.id], undefined)}>เปลี่ยนคำตอบเรื่องรับซ้ำ</button>}{wasCounted(r.med!.id) && <em data-tone="amber">นับรวมไว้แล้ว · ยอดไม่เพิ่ม</em>}{countAsks.some((o) => o.id === r.med!.id) && <button type="button" onClick={() => setCounted([r.med!.id], undefined)}>เปลี่ยนคำตอบเรื่องการนับ</button>}</span></div>
              <button type="button" className="ws-qty" aria-expanded={editing === r.i} aria-label={'แก้จำนวน ' + r.med!.name + ' lot ' + r.row.lot + ' ตอนนี้ ' + (hole ? 'ยังไม่ใส่' : nf(r.qty)) + ' ' + r.med!.unit} onClick={() => (editing === r.i ? endEdit(r) : openEdit(r))}><b>{hole ? '—' : nf(r.qty)}</b><small className="clip1">{r.med!.unit}</small><i>แก้</i></button>
              <button type="button" aria-label={'ไม่รับ ' + r.med!.name + ' lot ' + r.row.lot} onClick={() => { if (editing === r.i) setEditing(null); set(r.i, { skip: true }); }}>✕</button>
              {editing === r.i && (
                <div className="ws-edit" data-testid="slip-edit">
                  <span>{isBoxed(boxOf(r)) ? 'ของจริงมากี่กล่อง' : 'ของจริงมากี่' + r.med!.unit}</span>
                  <BoxQty value={r.c.qty ?? String(r.full)} onChange={(v) => set(r.i, { qty: v, seen: true })} unit={r.med!.unit} packSize={boxOf(r)} usual={r.full} name={r.med!.name + ' lot ' + r.row.lot} autoFocus onEnter={() => endEdit(r)} />
                  <div><small>ในใบ {qtyWords(r.full, boxOf(r), r.med!.unit)}{r.c.qty !== undefined && r.qty === 0 && r.c.qty !== '' ? ' · ใส่ 0 = ไม่รับรายการนี้' : ''}</small><button type="button" onClick={() => endEdit(r)}>เสร็จ</button></div>
                </div>
              )}
            </div>
          ); })}{!shown.length && <p className="ws-sub">ไม่มี “{q}” ในรายการที่พร้อมรับ</p>}</div>}
          {!openOk && moved.length > 0 && <p className="ws-sub" data-testid="slip-prices">ราคาเทียบครั้งก่อน: ขึ้น {nf(moved.filter((m) => m!.move === 'up').length)} · ลง {nf(moved.filter((m) => m!.move === 'down').length)} รายการ</p>}
          {!openOk && (() => { const n = ready.filter((r) => r.row.exp && daysUntil(new Date(r.row.exp).getTime()) < 180).length; return n > 0 ? <p className="ws-sub">มี {nf(n)} รายการที่อายุเหลือน้อยกว่า 180 วัน</p> : null; })()}
        </>
      )}
      {skipped.length > 0 && <details className="ws-skip"><summary>ไม่รับ {nf(skipped.length)} รายการ</summary>{skipped.map((r) => <div key={r.i}><span>{r.row.name}{r.off ? ' — ปิดใช้งานในแอป' : ''}</span><button type="button" onClick={() => set(r.i, { skip: false })}>รับด้วย</button></div>)}</details>}
      {inBefore.length > 0 && <details className="ws-skip" data-testid="slip-in"><summary>รับด้วยเลขใบนี้ไปแล้ว {nf(inBefore.length)} รายการ</summary>{inBefore.map((r) => { const rest = r.full - got[r.i]!; return <div key={r.i}><span>{r.med!.name}<small> lot {r.row.lot || '—'} · {rest > 0 ? 'รับแล้ว ' + nf(got[r.i]!) + ' จาก ' + nf(r.full) : 'รับแล้ว ' + nf(got[r.i]!)} {r.med!.unit}</small></span><button type="button" onClick={() => set(r.i, { more: true, ...(rest > 0 ? { qty: String(rest) } : {}) })}>{rest > 0 ? 'รับเพิ่ม ' + nf(rest) : 'รับอีก'}</button></div>; })}</details>}
      {inAlready.length > 0 && <details className="ws-skip" data-testid="slip-already"><summary>รับเข้าไปแล้ว ไม่รับซ้ำ {nf(inAlready.length)} รายการ</summary>{inAlready.map((r) => <div key={r.i}><span>{r.med!.name}</span><button type="button" onClick={() => setSame([r.med!.id], undefined)}>เปลี่ยนคำตอบ</button></div>)}</details>}
      {!ready.length && !left && inAlready.length > 0 && <p className="ws-note" data-tone="ok"><Glyph e="ok" size={18} /> <span>{inAlready.some((r) => typed.has(r.med!.id)) ? 'ยาในใบนี้พิมพ์ไว้ด้านล่างแล้ว — กดรับเข้าที่รายการด้านล่าง แล้วเอาไฟล์นี้ออก' : 'ยาในใบนี้รับเข้าไปครบแล้ว — กด “เอาไฟล์ออก” ได้เลย'}</span></p>}
      {settled.length > 0 && <p className="ws-sub" data-testid="slip-settled">หักของที่รับล่วงหน้าแล้ว {nf(new Set(settled.map((r) => r.med!.id)).size)} ตัว — ยอดที่เข้าเพิ่มคือส่วนที่เหลือ</p>}
      {countedN > 0 && <p className="ws-sub" data-testid="slip-counted-n">{countedN === ready.length ? 'ของทุกรายการ' : nf(countedN) + ' รายการ'}นับรวมไว้แล้ว — ลงรับเป็นหลักฐาน ยอดไม่เพิ่ม</p>}
      {asked && (
        <details className="ws-skip ws-cmp" data-testid="slip-compare">
          <summary><span>เทียบกับใบที่เราขอ<span className="ws-bar" aria-hidden="true">{([['ok', full.length], ['part', part.length], ['extra', extra.length], ['miss', missing.length]] as const).map(([k, v]) => v > 0 && <i key={k} data-k={k} style={{ flexGrow: v }} />)}</span><small>{([['ok', 'ครบ', full.length], ['part', 'ไม่ครบ', part.length], ['extra', 'ไม่ได้ขอ', extra.length], ['miss', 'ขอแล้วไม่มา', missing.length]] as const).map(([k, t, v], j) => <span key={k} data-k={k}>{j ? ' · ' : ''}{t} {nf(v)}</span>)}</small></span></summary>
          {[
            { t: 'มาไม่ครบ', tone: 'amber', l: part.map(([id, q]) => [id, 'ค้างส่ง ' + nf(owedOf(id)) + ' · ใบนี้ ' + nf(q) + ' · ขาด ' + nf(owedOf(id) - q)] as const) },
            { t: 'ขอแล้วไม่อยู่ในใบนี้', tone: 'red', l: missing.map((id) => [id, 'ค้างส่ง ' + nf(owedOf(id))] as const) },
            { t: 'มาโดยไม่ได้ขอ', tone: 'amber', l: extra.map(([id, q]) => [id, 'ใบนี้ ' + nf(q)] as const) },
            { t: 'มาเกินที่ขอ', tone: 'amber', l: excess.map(([id, q]) => [id, 'ค้างส่ง ' + nf(owedOf(id)) + (gotOf(id) > 0 ? ' (รับแล้ว ' + nf(gotOf(id)) + ')' : '') + ' · ใบนี้ ' + nf(q)] as const) },
          ].filter((g) => g.l.length > 0).map((g) => <section key={g.t}><b data-tone={g.tone}>{g.t} {nf(g.l.length)} ตัว</b>{g.l.map(([id, d]) => <p key={id}><span><MedText m={byId.get(id)!} /></span><small>{d} {byId.get(id)!.unit}</small></p>)}</section>)}
          <p className="ws-sub">ส่วนที่ยังไม่มาอยู่ใน “ค้างส่งจากคลัง” ต่อไป</p>
        </details>
      )}
      <button type="button" className="btn-primary ws-go" data-testid="slip-add" data-stick={!left && (openOk || listed.length > 8) ? '1' : undefined} disabled={!ready.length || blocked || partial || saving} onClick={() => { if (left) { setEditing(null); toast('ยังเหลือ ' + nf(left) + ' รายการที่ต้องตัดสินใจก่อน'); if (!quiet) top.current?.querySelector('.ws-todo')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); } else void add(); }} data-wait={left ? '1' : undefined}>
        {saving ? 'กำลังบันทึก…' : allIn ? 'ใบนี้เคยรับแล้ว' : blocked ? 'ใบนี้อยู่ในใบรับแล้ว' : partial ? 'เทียบกับใบกระดาษก่อน' : left ? 'ตัดสินใจอีก ' + nf(left) + ' รายการก่อน' : ready.length > 0 && ready.every((r) => r.net <= 0 || wasCounted(r.med!.id)) ? 'ลงรับ ' + nf(ready.length) + ' รายการ (ยอดไม่เพิ่ม)' : 'รับเข้า substock ' + nf(ready.length) + ' รายการ'}
      </button>
      {typed.size > 0 && ready.length > 0 && !saving && <p className="ws-sub" data-testid="slip-typed">ปุ่มนี้รับเฉพาะยาในใบ — ยาที่พิมพ์ไว้เอง {nf(typed.size)} ตัวด้านล่างกดรับแยกต่างหาก</p>}
    </section>
  );
}

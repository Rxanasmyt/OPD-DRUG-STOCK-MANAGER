import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { Glyph } from '../components/Glyph';
import { drugSearch } from '../utils/drugSearch';
import { readDraft, writeDraft } from '../utils/draft';
import { daysUntil, digitsOnly, nf, parseIntSafe, thDate } from '../utils/format';
import { usesSubstock, whOutstanding } from '../store/selectors';
import { matchSlipRow, packMeaning, readSlipFile, sameStrength, slipComplete, SlipError, type SlipDoc, type SlipRow } from '../utils/whSlip';
import type { Med } from '../types';

/** Decisions made on one line. `as`: which reading of "12 X 5" is right when the price does not fit. */
interface Choice { med?: string; skip?: boolean; qty?: string; as?: 'units' | 'packs' }
interface Kept { doc: SlipDoc; file: string; choice: Record<number, Choice> }
const KNOWN = 'opd-wh-known';
const readKnown = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KNOWN) ?? '{}') as Record<string, string>; } catch { return {}; } };

/** "แนบไฟล์ใบเบิกจากคลัง": the slip that comes with a delivery, read into the receipt in one go. Nothing is saved here — it fills the same receipt that is
 * otherwise typed by hand, which is checked and confirmed as before. */
export function WarehouseSlip() {
  const { state, addRecvMany, slipReceivedBefore, setRecvNo, toast } = useApp();
  const [kept, setKept] = useState<Kept | null>(() => readDraft<Kept>('whslip', state.myUid));
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState('');
  const [again, setAgain] = useState(0);
  const [sure, setSure] = useState(false);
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
    const ask = !!med && !c.as && packMeaning(row, med) === 'ask';
    const full = c.as === 'packs' ? row.packs : row.packs * row.pack;
    const qty = c.qty !== undefined ? parseIntSafe(c.qty) : full;
    const todo = !c.skip && (!med || ask || (!!row.odd && c.qty === undefined));
    return { row, i, c, auto, med, ask, full, qty, todo, off: !med && auto.state === 'off' };
  }), [kept, state.meds, known]);

  const load = async (f: File) => {
    setReading(true); setAgain(0); setSure(false); setErr('');
    try {
      const doc = await readSlipFile(f);
      setKept({ doc, file: f.name, choice: {} }); setOpenOk(false);
      if (doc.recvNo) setRecvNo(doc.recvNo);
      const names = [...new Set(doc.rows.flatMap((r) => { const m = matchSlipRow(r, state.meds, known); return m.state === 'ok' ? [m.med!.name] : []; }))];
      if (doc.recvNo && names.length) slipReceivedBefore(doc.recvNo, names).then(setAgain, () => undefined);
      window.setTimeout(() => top.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 120);
    } catch (e) { setErr(e instanceof SlipError ? e.message : 'อ่านไฟล์นี้ไม่สำเร็จ — ไฟล์อาจเสียหายหรือมีรหัสผ่าน ลองขอไฟล์ใหม่จากคลัง'); }
    finally { setReading(false); }
  };
  const pick = (f: File | undefined) => { if (f && !reading) void load(f); };
  const set = (i: number, p: Partial<Choice>) => setKept((k) => (k ? { ...k, choice: { ...k.choice, [i]: { ...(k.choice[i] ?? {}), ...p } } } : k));
  /** The same drug can sit on several lines (one per lot): deciding once settles them all, and the pair is remembered on this device. */
  const choose = (row: SlipRow, i: number, med: Med) => {
    setFinding(null);
    setKept((k) => { if (!k) return k; const choice = { ...k.choice }; k.doc.rows.forEach((r, j) => { if (j === i || (row.code && r.code === row.code)) choice[j] = { ...(choice[j] ?? {}), med: med.id, skip: false }; }); return { ...k, choice }; });
    if (row.code && sameStrength(row.name, med.name)) { const n = { ...known, [row.code]: med.id }; setKnown(n); try { localStorage.setItem(KNOWN, JSON.stringify(n)); } catch { /* just not remembered */ } }
  };

  const unchoose = (row: SlipRow, i: number) => {
    setKept((k) => { if (!k) return k; const choice = { ...k.choice }; k.doc.rows.forEach((r, j) => { if ((j === i || (row.code && r.code === row.code)) && choice[j]) { const { med: _m, ...rest } = choice[j]!; void _m; choice[j] = rest; } }); return { ...k, choice }; });
    const { [row.code]: _gone, ...rest } = known; void _gone; setKnown(rest); try { localStorage.setItem(KNOWN, JSON.stringify(rest)); } catch { /* nothing to undo */ }
    setFinding({ i, q: '' });
  };

  const fileInput = <input ref={input} type="file" accept=".pdf,.xls,.xlsx,.csv,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" data-testid="slip-file" style={{ display: 'none' }} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />;
  if (!kept) return (
    <>
      {fileInput}
      <button type="button" className="ws-drop" data-testid="slip-drop" data-over={over ? '1' : undefined} disabled={reading} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer?.files?.[0]); }}>
        <span className="ws-ico" data-busy={reading ? '1' : undefined}><Glyph e="📎" size={24} /></span>
        <span><b>{reading ? 'กำลังอ่านไฟล์…' : 'แนบไฟล์ใบเบิกจากคลัง'}</b><small>PDF, Excel หรือ CSV — กรอกยา จำนวน lot และวันหมดอายุให้ทั้งใบ</small></span>
      </button>
      {err && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>{err}</span></p>}
    </>
  );

  const { doc } = kept;
  const todo = rows.filter((r) => r.todo), skipped = rows.filter((r) => r.c.skip), ready = rows.filter((r) => !r.todo && !r.c.skip && r.qty > 0);
  const whole = slipComplete(doc);
  const sum = doc.rows.reduce((a, r) => a + (r.value ?? 0), 0);
  const perMed = new Map<string, number>(); for (const r of ready) perMed.set(r.med!.id, (perMed.get(r.med!.id) ?? 0) + r.qty);
  const shorts = [...perMed].filter(([id, q]) => { const owed = whOutstanding(state.whRequested[id]); return owed > 0 && q < owed; }).length;
  const blocked = again > 0 && !sure;
  const add = async () => {
    const ok = await addRecvMany(ready.map(({ row, med, qty }) => ({ medId: med!.id, qty, lotNo: row.lot || undefined, exp: row.exp ? new Date(row.exp).getTime() : undefined, src: ['ใบคลัง ' + nf(row.packs) + 'x' + nf(row.pack), row.company, row.left !== null ? 'คลังเหลือ lot นี้ ' + nf(row.left) + ' แพ็ค' : ''].filter(Boolean).join(' · ') })), 'รับตามไฟล์ใบเบิก');
    if (!ok) return;
    setKept(null);
    window.setTimeout(() => document.querySelector('[data-testid=recv-cart]')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 150);
  };
  const lotLine = (r: SlipRow) => [nf(r.packs) + ' × ' + nf(r.pack), r.lot ? 'lot ' + r.lot : 'ไม่มี lot', r.exp ? 'หมดอายุ ' + thDate(new Date(r.exp).getTime()) : 'ไม่มีวันหมดอายุ'].join(' · ');
  const chips = (r: (typeof rows)[number]) => {
    const d = r.row.exp ? daysUntil(new Date(r.row.exp).getTime()) : null;
    return <>
      {d !== null && d < 180 && <em data-tone="red">{d < 0 ? 'หมดอายุแล้ว' : 'เหลืออายุ ' + nf(d) + ' วัน'}</em>}
      {r.row.left === 0 && <em>lot นี้หมดคลังแล้ว</em>}
      {r.med && !usesSubstock(r.med) && <em data-tone="teal">ขึ้นชั้นทันที (ไม่มี substock)</em>}
    </>;
  };

  return (
    <section ref={top} className="card ws" data-testid="wh-slip" aria-label="รับเข้าจากไฟล์ใบเบิก">
      {fileInput}
      <div className="ws-head">
        <span className="ws-ico"><Glyph e="📎" size={22} /></span>
        <div><b>{doc.recvNo ? 'ใบเบิก ' + doc.recvNo : 'ใบเบิกจากคลัง'}</b><small>{[doc.date ? thDate(new Date(doc.date).getTime()) : '', nf(doc.rows.length) + ' รายการ', sum > 0 ? sum.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' บาท' : ''].filter(Boolean).join(' · ')}</small></div>
        <button type="button" className="btn-outline" onClick={() => { setKept(null); setAgain(0); }}>เอาไฟล์ออก</button>
      </div>
      {again > 0 && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>ใบเบิก {doc.recvNo} <b>เคยรับเข้าแล้ว</b> — ถ้ารับอีกครั้งยอดจะซ้ำ ตรวจใน “รับเข้าล่าสุดของฉัน” หรือบัตรคุมยาก่อน{!sure && <button type="button" data-testid="slip-sure" onClick={() => setSure(true)}>ตรวจแล้ว ตั้งใจรับอีกครั้ง</button>}</span></p>}
      {whole === true && <p className="ws-note" data-tone="ok"><Glyph e="ok" size={18} /> <span>อ่านครบทุกบรรทัด ตรงกับยอดรวมท้ายใบ</span></p>}
      {whole === false && <p className="ws-note" data-tone="red" role="alert"><Glyph e="⚠️" size={18} /> <span>อ่านได้ {nf(doc.rows.length)} รายการ แต่ท้ายใบบอก {doc.count !== null ? nf(doc.count) + ' รายการ' : ''}{doc.total !== null ? ' ' + nf(doc.total) + ' บาท' : ''} — เทียบกับใบกระดาษก่อนรับ</span></p>}
      {whole === null && <p className="ws-note"><Glyph e="ℹ️" size={18} /> <span>ไฟล์นี้ไม่มียอดรวมให้เทียบ — นับจำนวนรายการเทียบกับใบกระดาษด้วย</span></p>}

      {todo.length > 0 && <p className="ws-h" data-tone="red">ต้องตัดสินใจ {nf(todo.length)} รายการ</p>}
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
          {openOk && ready.map((r) => (
            <div key={r.i} className="ws-row" data-testid="slip-row">
              <div><b>{r.med!.name}</b><small>{lotLine(r.row)}</small><span className="ws-chips">{chips(r)}{r.c.med && !sameStrength(r.row.name, r.med!.name) && <em data-tone="red">คนละความแรงกับในใบ</em>}{(r.c.med || known[r.row.code]) && <button type="button" onClick={() => unchoose(r.row, r.i)}>จับคู่เอง · เปลี่ยนยา</button>}{r.qty !== r.full && <em data-tone="amber">แก้จาก {nf(r.full)}</em>}</span></div>
              <label><input value={r.c.qty ?? String(r.full)} inputMode="numeric" aria-label={'จำนวนรับ ' + r.med!.name + ' lot ' + r.row.lot} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set(r.i, { qty: digitsOnly(e.target.value) })} /><small className="clip1">{r.med!.unit}</small></label>
              <button type="button" aria-label={'ไม่รับ ' + r.med!.name + ' lot ' + r.row.lot} onClick={() => set(r.i, { skip: true })}>✕</button>
            </div>
          ))}
          {!openOk && (() => { const n = ready.filter((r) => r.row.exp && daysUntil(new Date(r.row.exp).getTime()) < 180).length; return n > 0 ? <p className="ws-sub">มี {nf(n)} รายการที่อายุเหลือน้อยกว่า 180 วัน</p> : null; })()}
        </>
      )}
      {skipped.length > 0 && <details className="ws-skip"><summary>ไม่รับ {nf(skipped.length)} รายการ</summary>{skipped.map((r) => <div key={r.i}><span>{r.row.name}{r.off ? ' — ปิดใช้งานในแอป' : ''}</span><button type="button" onClick={() => set(r.i, { skip: false })}>รับด้วย</button></div>)}</details>}
      {shorts > 0 && <p className="ws-sub">คลังจ่ายน้อยกว่าที่ค้างส่ง {nf(shorts)} ตัว — ส่วนที่เหลือยังอยู่ใน “ติดตามใบเบิก”</p>}
      <button type="button" className="btn-primary ws-go" data-testid="slip-add" disabled={!ready.length || blocked} onClick={() => { if (todo.length) toast('ยังเหลือ ' + nf(todo.length) + ' รายการที่ต้องตัดสินใจก่อน'); else void add(); }} data-wait={todo.length ? '1' : undefined}>
        {blocked ? 'ใบนี้เคยรับแล้ว' : todo.length ? 'ตัดสินใจอีก ' + nf(todo.length) + ' รายการก่อน' : 'เพิ่มลงใบรับ ' + nf(ready.length) + ' รายการ'}
      </button>
    </section>
  );
}

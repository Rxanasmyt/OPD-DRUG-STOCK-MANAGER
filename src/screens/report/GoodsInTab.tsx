import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { goodsFigures, goodsLines, receiptsOf, type FullRow, type Receipt } from '../../utils/goodsIn';
import { drugSearch } from '../../utils/drugSearch';
import { downloadCsv } from '../../utils/csv';
import { escapeHtml, printDoc } from '../../utils/printDoc';
import { isoDate, nf, thDate } from '../../utils/format';
import { useGrowing } from '../../utils/useGrowing';
import { labelOf, periodKey, rangeOf, type Period } from '../../utils/returnsDashboard';
import type { ArchiveRow } from '../../utils/txArchive';
import { EmptyState } from '../../components/EmptyState';
import { SearchInput } from '../../components/SearchInput';
import { SkeletonList } from '../../components/Skeleton';
import { Glyph } from '../../components/Glyph';
import ReceiptEdit from '../../components/ReceiptEdit';
import { loanText } from '../../utils/loans';
import { EDIT_DAYS } from '../../utils/receiptEdit';
import { PeriodPicker } from './PeriodPicker';
import { ExecStat } from './shared';

const KEEP_MS = 10 * 60000;
/** Slip number, lot and receiver stand in the full rows, one read each: this many of the newest are read by themselves, older ones when asked for (or exported). */
const AT_ONCE = 400;
const cache = new Map<string, { at: number; rows: ArchiveRow[] }>();
/** A receipt never changes once it is saved (a cancellation is a row of its own), so what was read stays read. */
const full = new Map<string, FullRow>();
let look: { period: Period | null; q: string } = { period: null, q: '' };
/** test hook */
export const clearGoodsInCache = () => { cache.clear(); full.clear(); look = { period: null, q: '' }; };

const time = (ts: number) => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }) + ' น.';
const baht = (v: number) => nf(Math.round(v)) + ' บาท';
const title = (r: Receipt) => (r.no === undefined ? 'รับเข้า' : r.no ? 'ใบเบิก ' + r.no : 'ไม่ได้ใส่เลขที่ใบเบิก');

/** "สมุดรับยาจากคลัง": every delivery that was entered, who took it in and what was on it, and how much of what was dispensed ever came in through the app. */
export function GoodsInTab() {
  const { state, fetchHistory, fetchFullRows, setRecvTab, go, userName, toast } = useApp();
  const today = isoDate(Date.now()), nowYm = today.slice(0, 7);
  const [period, setPeriodRaw] = useState<Period>(() => look.period ?? periodKey('month', nowYm)), [q, setQRaw] = useState(look.q);
  const setPeriod = (p: Period) => { look.period = p; setPeriodRaw(p); }, setQ = (v: string) => { look.q = v; setQRaw(v); };
  const { from, to } = useMemo(() => rangeOf(period), [period]), key = period.kind + period.key;
  const [got, setGot] = useState<{ key: string; rows: ArchiveRow[] } | null>(() => { const h = cache.get(key); return h && Date.now() - h.at < KEEP_MS ? { key, rows: h.rows } : null; });
  const [failed, setFailed] = useState(false), [again, setAgain] = useState(0), [readN, setRead] = useState(0), [reading, setReading] = useState(false), [detailFailed, setDetailFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null), [allGaps, setAllGaps] = useState(false), [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    let alive = true; setFailed(false);
    const hit = cache.get(key); if (hit && Date.now() - hit.at < KEEP_MS) { setGot({ key, rows: hit.rows }); return; }
    fetchHistory(from, to < today ? to : today).then((rows) => { cache.set(key, { at: Date.now(), rows }); if (alive) setGot({ key, rows }); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, again]);

  // What was received or cancelled a moment ago is on this device already, though not in what was read ten minutes ago.
  const rows = useMemo(() => { if (got?.key !== key) return null; const m = new Map<string, ArchiveRow>(got.rows.map((r) => [r.id, r])); for (const t of state.txs) if (!m.has(t.id)) m.set(t.id, t as ArchiveRow); return [...m.values()]; }, [got, key, state.txs]);
  const lines = useMemo(() => rows && goodsLines(rows, state.meds, from, to, full), [rows, state.meds, from, to, readN]); // eslint-disable-line react-hooks/exhaustive-deps -- `full` grows with readN
  const unread = useMemo(() => (lines ?? []).filter((l) => !full.has(l.id)).map((l) => l.id).reverse(), [lines]);
  const busy = useRef(false);
  const read = async (ids: string[]) => {
    if (busy.current || !ids.length) return true;
    busy.current = true; setReading(true); setDetailFailed(false);
    try { for (const t of await fetchFullRows(ids)) full.set(t.id, { id: t.id, by: t.by, note: t.note, unit: t.unit }); for (const id of ids) if (!full.has(id)) full.set(id, { id }); return true; }
    catch { setDetailFailed(true); return false; }
    finally { busy.current = false; setReading(false); setRead((n) => n + 1); }
  };
  const known = (lines?.length ?? 0) - unread.length, first = unread.slice(0, Math.max(0, AT_ONCE - known));
  useEffect(() => { if (first.length && !detailFailed) void read(first); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, first.length, reading, detailFailed]);

  const f = useMemo(() => (rows && lines ? goodsFigures(rows, state.meds, lines, from, to, today) : null), [rows, lines, state.meds, from, to, today]);
  const receipts = useMemo(() => (lines ? receiptsOf(lines) : []), [lines]);
  const text = q.trim().toLowerCase();
  const found = useMemo(() => {
    if (!text) return receipts;
    const s = drugSearch(state.meds, text), ids = new Set(state.meds.filter((m) => s.has(m)).map((m) => m.id as string));
    return receipts.filter((r) => (r.no ?? '').toLowerCase().includes(text) || (r.by ?? '').toLowerCase().includes(text) || r.lines.some((l) => ids.has(l.medId) || (l.lot ?? '').toLowerCase().includes(text)));
  }, [receipts, text, state.meds]);
  const listRef = useRef<HTMLDivElement>(null);
  const [shown, more] = useGrowing(found.length, ['goodsin', key, text].join('|'), 14, 24, listRef);

  /** Everything on paper or in the file must be complete: what has not been read yet is read first. */
  const whole = async (): Promise<Receipt[] | null> => {
    if (unread.length && !(await read(unread))) { toast('โหลดรายละเอียดไม่สำเร็จ ลองใหม่อีกครั้ง'); return null; }
    const all = receiptsOf(goodsLines(rows ?? [], state.meds, from, to, full)), keep = new Set(found.flatMap((r) => r.lines.map((l) => l.id)));
    return text ? all.filter((r) => r.lines.some((l) => keep.has(l.id))) : all;
  };
  const csv = async () => {
    const all = await whole(); if (!all) return;
    await downloadCsv([
      ['วันที่', 'เวลา', 'เลขที่ใบเบิก', 'ชื่อยา', 'จำนวน', 'หน่วย', 'LotNo', 'วันหมดอายุ', 'เข้าที่', 'มูลค่าตามราคาขาย (บาท)', 'ผู้รับเข้า', 'หมายเหตุ'],
      ...all.slice().reverse().flatMap((r) => r.lines.map((l) => [isoDate(l.ts), time(l.ts), r.no ?? '', l.name, l.qty, l.unit, l.lot ?? '', l.exp ?? '', l.toShelf ? 'หน้างาน' : 'substock', l.cancelled ? 0 : Math.round(l.value * 100) / 100, l.by ?? '', l.cancelled ? 'ยกเลิกแล้ว' : [l.was && 'แก้จาก ' + l.was, l.counted && 'นับรวมไว้แล้ว ยอดไม่เปลี่ยน', l.lender ? loanText(l.lender) + (waiting.has(l.id) ? ' (ยังไม่คืน)' : '') : waiting.has(l.id) && 'รอตรวจรับ'].filter(Boolean).join(' · ')])),
    ], 'สมุดรับยา_' + from + '_ถึง_' + (to < today ? to : today) + '.csv');
  };
  const print = async () => {
    const all = await whole(); if (!all) return;
    const e = escapeHtml, list = all.map((r) => ({ ...r, lines: r.lines.filter((l) => !l.cancelled) })).filter((r) => r.lines.length).reverse(); let n = 0;
    const ok = printDoc({
      title: 'ทะเบียนรับยาจากคลัง', series: labelOf(period), sub: 'มูลค่าคิดตามราคาขายใน HOSxP' + (text ? ' · เฉพาะที่ค้นหา “' + q.trim() + '”' : ''), printedBy: userName(),
      facts: [nf(list.length) + ' ครั้ง · ' + nf(list.reduce((s, r) => s + r.lines.length, 0)) + ' รายการ', 'รวม ' + baht(list.reduce((s, r) => s + r.value, 0))],
      body: `<table><thead><tr><th class="no">ที่</th><th>รายการยา</th><th style="width:26mm">จำนวน</th><th style="width:30mm">LotNo</th><th style="width:22mm">หมดอายุ</th><th style="width:20mm">เข้าที่</th><th style="width:22mm">มูลค่า (บาท)</th></tr></thead><tbody>${list.map((r) => `<tr class="grp"><td colspan="7">${e(thDate(r.ts))} ${e(time(r.ts))} · ${e(title(r))}${r.by ? ' · ผู้รับเข้า ' + e(r.by) : ''} · ${nf(r.lines.length)} รายการ · ${e(baht(r.value))}</td></tr>${r.lines.map((l) => `<tr><td class="no">${++n}</td><td class="nm">${e(l.name)}${l.counted ? '<div class="s">นับรวมไว้ก่อนแล้ว ยอดไม่เปลี่ยน</div>' : ''}</td><td class="r">${nf(l.qty)} ${e(l.unit)}</td><td class="c">${e(l.lot ?? '—')}</td><td class="c">${e(l.exp ?? '—')}</td><td class="c">${l.toShelf ? 'หน้างาน' : 'substock'}</td><td class="r">${nf(Math.round(l.value))}</td></tr>`).join('')}`).join('')}</tbody></table>`,
    });
    if (!ok) toast('เบราว์เซอร์ไม่ให้เปิดหน้าพิมพ์ — อนุญาตป็อปอัปของเว็บนี้แล้วลองใหม่');
  };
  const waiting = useMemo(() => new Set((state.advances ?? []).map((a) => a.txId)), [state.advances]);
  const mayEdit = (l: { by?: string | undefined; cancelled: boolean; booked: number }) => !l.cancelled && l.by !== undefined && (l.by === userName() || state.role === 'admin') && Date.now() - l.booked <= EDIT_DAYS * 86400000;
  const receive = () => { setRecvTab('in'); go('receive'); };

  return (
    <div data-testid="goods-in">
      <PeriodPicker period={period} onPick={setPeriod} start={periodKey} />
      {!f && !failed && <SkeletonList rows={6} />}
      {!f && failed && <><EmptyState icon="⚠️" title="โหลดประวัติการรับเข้าไม่สำเร็จ" sub="ตรวจอินเทอร์เน็ตแล้วลองใหม่" /><button type="button" className="btn-outline rq-more" onClick={() => setAgain((n) => n + 1)}>ลองใหม่</button></>}
      {f && (
        <>
          <div className="grid-2 tablet-4 stagger" style={{ marginBottom: 12 }}>
            <ExecStat label="มูลค่าที่รับเข้า" value={baht(f.value)} note="ตามราคาขาย" />
            <ExecStat label="รับเข้า" value={nf(f.receipts) + ' ครั้ง'} note={nf(f.lines) + ' รายการ · ยา ' + nf(f.drugs) + ' ตัว'} />
            <ExecStat label="เทียบกับยาที่จ่าย" value={f.pct == null ? '–' : nf(f.pct) + '%'} note={f.pct == null ? 'ยังไม่มีไฟล์ HOSxP ในช่วงนี้' : 'จ่ายไป ' + baht(f.dispensedValue)} tone={f.pct != null && f.gaps.length > 0 && f.pct < 70 ? 'var(--amber)' : undefined} />
            <ExecStat label="ยาที่น่าจะลงรับไม่ครบ" value={f.tooShort ? '–' : nf(f.gaps.length) + ' ตัว'} note={f.gaps.length ? 'อย่างน้อย ' + baht(f.gapValue) : f.tooShort ? (period.kind === 'month' ? 'ช่วงสั้นไป ดูรายไตรมาส' : 'ช่วงสั้นไป ยังบอกไม่ได้') : 'ไม่พบในช่วงนี้'} tone={f.gaps.length ? 'var(--amber)' : undefined} />
          </div>

          {f.gaps.length > 0 && (
            <details className="card gi-gaps" data-testid="goods-gaps">
              <summary><span><b>ของเข้าที่น่าจะไม่ได้ลงรับ ({nf(f.gaps.length)} ตัว)</b><small>จ่ายไปมากกว่าที่ลงรับ รวมกับที่ชั้นและ substock เก็บได้เต็ม Max</small></span></summary>
              <p className="rc-help">ยอดคงเหลือที่นับแล้วถูกต้องอยู่ ไม่ต้องลงรับเพื่อแก้ยอด · ถ้ายังมีไฟล์ใบเบิก แนบย้อนหลังได้ แอปจะถามก่อนว่านับรวมไว้แล้วหรือยัง จึงไม่บวกซ้ำ</p>
              {f.gaps.slice(0, allGaps ? undefined : 10).map((g) => (
                <div key={g.med.id} className="gi-line"><span><b>{g.med.name}</b><small>จ่าย {nf(g.out)} · ลงรับ {nf(g.in)}</small></span><span><b>อย่างน้อย {nf(g.missing)} {g.med.unit}</b><small>{baht(g.value)}</small></span></div>
              ))}
              {f.gaps.length > 10 && <button type="button" className="btn-outline rq-more" onClick={() => setAllGaps((v) => !v)}>{allGaps ? 'แสดงเฉพาะ 10 ตัวแรก' : 'แสดงทั้งหมด ' + nf(f.gaps.length) + ' ตัว'}</button>}
            </details>
          )}

          {receipts.length === 0
            ? <><EmptyState icon="📥" title="ช่วงนี้ยังไม่มีการรับเข้า" sub="แนบไฟล์ใบเบิกในหน้ารับเข้า แล้วทุกใบจะมาอยู่ที่นี่เอง" /><button type="button" className="btn-outline rq-more" onClick={receive}>ไปหน้ารับเข้า</button></>
            : <>
              <SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อยา เลขที่ใบ lot หรือผู้รับ" ariaLabel="ค้นหาในสมุดรับยา" style={{ marginBottom: 9 }} />
              {detailFailed && <div className="ud-miss" role="note"><Glyph e="⚠️" size={18} /><span>โหลดเลขที่ใบ lot และชื่อผู้รับไม่สำเร็จ <button type="button" onClick={() => setDetailFailed(false)}>ลองใหม่</button></span></div>}
              <div ref={listRef} className="card" style={{ overflow: 'hidden' }}>
                {found.slice(0, shown).map((r) => {
                  const on = open === r.key, off = r.lines.length - r.standing, counted = r.lines.filter((l) => l.counted && !l.cancelled).length;
                  return (
                    <div key={r.key} className="pr-item" data-open={on ? '1' : undefined}>
                      <button type="button" className="gi-row" aria-expanded={on} data-testid="goods-receipt" data-off={r.standing === 0 ? '1' : undefined} onClick={() => setOpen(on ? null : r.key)}>
                        <span><b>{title(r)}</b><small>{thDate(r.ts)} {time(r.ts)}{r.by ? ' · ' + r.by : ''}</small>
                          {(off > 0 || counted > 0) && <small className="gi-mark">{[off > 0 && (r.standing === 0 ? 'ยกเลิกทั้งใบแล้ว' : 'ยกเลิก ' + nf(off) + ' รายการ'), counted > 0 && 'นับรวมไว้ก่อนแล้ว ' + nf(counted) + ' รายการ'].filter(Boolean).join(' · ')}</small>}</span>
                        <span><b>{nf(r.lines.length)} รายการ</b><small>{baht(r.value)}</small></span>
                        <i aria-hidden="true">{on ? '▴' : '▾'}</i>
                      </button>
                      {on && <div className="gi-lines" data-testid="goods-lines">{r.lines.map((l) => (
                        <div key={l.id} className="gi-line" data-off={l.cancelled ? '1' : undefined}>
                          <span><b>{l.name}</b><small>{[l.lot ? 'lot ' + l.lot : 'ไม่ระบุ lot', l.exp ? 'หมดอายุ ' + l.exp : '', l.toShelf ? 'เข้าหน้างาน' : ''].filter(Boolean).join(' · ')}</small>{(l.cancelled || l.counted || l.was || l.lender || waiting.has(l.id)) && <small className="gi-mark">{l.cancelled ? 'ยกเลิกแล้ว' : [l.lender ? loanText(l.lender) + (waiting.has(l.id) ? ' (ยังไม่คืน)' : '') : waiting.has(l.id) && 'รอตรวจรับ', l.was && 'แก้จาก ' + l.was, l.counted && 'นับรวมไว้ก่อนแล้ว ยอดไม่เปลี่ยน'].filter(Boolean).join(' · ')}</small>}</span>
                          <span><b>{nf(l.qty)} {l.unit}</b><small>{mayEdit(l) && <button type="button" className="gi-edit" aria-label={'แก้ไขรับเข้า ' + l.name} onClick={() => setEditing(l.id)}>แก้ไข</button>}{baht(l.value)}</small></span>
                        </div>
                      ))}</div>}
                    </div>
                  );
                })}
                {found.length === 0 && <EmptyState icon="🔍" title="ไม่พบในช่วงนี้" sub="ลองคำอื่น หรือเลือกช่วงเวลาที่กว้างขึ้น" />}
              </div>
              {more}
              {unread.length > first.length && !reading && <button type="button" className="btn-outline rq-more" onClick={() => void read(unread)}>โหลดเลขที่ใบและผู้รับของรายการเก่าอีก {nf(unread.length)} รายการ</button>}
              <div className="pr-acts"><button type="button" className="btn-outline" disabled={reading} onClick={() => void csv()}>↓ Export CSV</button><button type="button" className="btn-outline" disabled={reading} onClick={() => void print()}><Glyph e="🖨" size={18} /> พิมพ์ทะเบียนรับยา</button></div>
            </>}
        </>
      )}
      <ReceiptEdit id={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

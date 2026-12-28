import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { usesSubstock, requisitionCodeOf } from '../store/selectors';
import { fetchClosedAdvances } from '../store/repositories/advancesRepo';
import { Glyph } from '../components/Glyph';
import { EmptyState } from '../components/EmptyState';
import ReceiptEdit from '../components/ReceiptEdit';
import { downloadCsv } from '../utils/csv';
import { printUnaccepted } from '../utils/print';
import { isoDate, nf, thDate } from '../utils/format';
import { LATE_DAYS, leftOf, paperOf, unacceptedByMed, waitedDays } from '../utils/unaccepted';
import type { Advance, MedId } from '../types';
import { asMedId } from '../types';

const daysText = (d: number) => (d === 0 ? 'วันนี้' : nf(d) + ' วันแล้ว');

/** Drugs already in substock that the warehouse has not accepted yet: lent to us, or handed over before the acceptance was signed. Which drug, how many, since
 * when, on which paper — and the two ways it ends by hand (accepted on paper, or given back). The usual way is attaching the real slip. */
export function UnacceptedTab({ onAttach }: { onAttach: () => void }) {
  const { state, sub, userName, refreshAdvances, closeAdvance, returnAdvance, goSubstockCardFor, toast } = useApp();
  const [by, setBy] = useState<'med' | 'slip'>('med');
  const [open, setOpen] = useState(''), [editing, setEditing] = useState<string | null>(null);
  const [closed, setClosed] = useState<Advance[] | 'loading' | null>(null);
  useEffect(() => { void refreshAdvances(); }, [refreshAdvances]);
  const meds = useMemo(() => new Map(state.meds.map((m) => [m.id as string, m])), [state.meds]);
  const rows = useMemo(() => unacceptedByMed(state.advances), [state.advances]);
  const slips = useMemo(() => {
    const g = new Map<string, Advance[]>();
    for (const a of (state.advances ?? []).filter((x) => leftOf(x) > 0)) { const k = a.slip.trim() || 'ยืม ' + isoDate(a.ts); g.set(k, [...(g.get(k) ?? []), a]); }
    return [...g.entries()].sort((a, b) => a[1][0]!.ts - b[1][0]!.ts);
  }, [state.advances]);
  const now = (medId: string) => { const m = meds.get(medId); return m ? (usesSubstock(m) ? { place: 'substock', n: sub(m.id) } : { place: 'ชั้นหน้างาน', n: m.floor }) : null; };

  const showClosed = async () => {
    if (closed) { setClosed(null); return; }
    setClosed('loading');
    try { setClosed(await fetchClosedAdvances(Date.now() - 90 * 86400000)); } catch { setClosed(null); toast('โหลดรายการที่ตรวจรับแล้วไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  };
  const flat = () => rows.flatMap((u) => u.lines.map((a) => { const m = meds.get(a.medId), at = now(a.medId); return { code: m ? requisitionCodeOf(m) : undefined, name: a.name, unit: a.unit, got: a.qty, left: leftOf(a), stock: at?.n ?? 0, slip: a.slip.trim(), date: thDate(a.ts), days: waitedDays(a.ts), by: a.by }; }));
  const print = () => { if (!printUnaccepted(flat(), { printedBy: userName() })) toast('เปิดหน้าพิมพ์ไม่ได้ — อนุญาตป๊อปอัปของเว็บนี้ในเบราว์เซอร์แล้วลองใหม่'); };
  const csv = () => void downloadCsv([['รหัส', 'รายการยา', 'หน่วย', 'รับมา', 'ยังไม่ตรวจรับ', 'คงเหลือตอนนี้', 'เลขที่ใบ', 'วันที่รับ', 'รอมา (วัน)', 'ผู้รับ'], ...flat().map((r) => [r.code ?? '', r.name, r.unit, r.got, r.left, r.stock, r.slip || 'ยืม ไม่มีใบ', r.date, r.days, r.by])], 'unaccepted-' + isoDate(Date.now()) + '.csv');

  const line = (a: Advance, showName: boolean) => {
    const d = waitedDays(a.ts);
    return (
      <div key={a.id} className="una-line" data-testid="advance-row">
        <div>{showName && <b>{a.name}</b>}<small>{nf(leftOf(a))} {a.unit}{a.settled > 0 ? ' (จาก ' + nf(a.qty) + ')' : ''} {showName ? '' : ' · ' + paperOf(a) + ' · รับ ' + thDate(a.ts)} · โดย {a.by}{d >= LATE_DAYS ? <em> · รอมา {nf(d)} วัน</em> : ''}</small></div>
        <div className="una-act">
          <button type="button" aria-label={'ตรวจรับแล้ว ' + a.name} disabled={!!state.busy['closeAdvance']} onClick={() => closeAdvance(a.id)}>ตรวจรับแล้ว</button>
          <button type="button" aria-label={'คืนของ ' + a.name} disabled={!!state.busy['closeAdvance']} onClick={() => returnAdvance(a.id)}>คืนของแล้ว</button>
          {a.settled === 0 && <button type="button" aria-label={'แก้จำนวน ' + a.name} onClick={() => setEditing(a.txId)}>แก้จำนวน</button>}
        </div>
      </div>
    );
  };

  if (state.advances === null) return <p className="ws-sub" style={{ padding: 14 }}>กำลังโหลด…</p>;
  return (
    <div data-testid="unaccepted">
      {rows.length === 0 ? (
        <EmptyState icon="✅" title="ไม่มียาที่รอตรวจรับ" sub="ของที่ยืมมา หรือคลังจ่ายก่อนตรวจรับ จะมาอยู่ที่นี่ให้เอง จนกว่าใบจริงจะมา" />
      ) : (
        <>
          <section className="card una-head">
            <div><b>{nf(rows.length)}</b> ตัว <span>อยู่ในสต็อกแล้ว แต่ยังไม่ผ่านตรวจรับ</span></div>
            <small data-late={waitedDays(rows[0]!.since) >= LATE_DAYS ? '1' : undefined}>รอนานสุด {daysText(waitedDays(rows[0]!.since))}</small>
            <button type="button" className="btn-primary" onClick={onAttach}><Glyph e="📎" size={18} /> ใบจริงมาแล้ว — แนบไฟล์</button>
            <div className="una-tools"><button type="button" onClick={print}><Glyph e="🖨" size={16} /> พิมพ์รายการ</button><button type="button" onClick={csv}><Glyph e="⬇" size={16} /> CSV</button></div>
          </section>
          <div className="una-seg" role="tablist" aria-label="จัดกลุ่ม">
            {([['med', 'ตามยา'], ['slip', 'ตามใบ']] as const).map(([k, t]) => <button key={k} type="button" role="tab" className="chip" aria-selected={by === k} aria-pressed={by === k} onClick={() => setBy(k)}>{t}</button>)}
          </div>
          <div className="card una-list">
            {by === 'med' ? rows.map((u) => {
              const at = now(u.medId), d = waitedDays(u.since), on = open === u.medId;
              return (
                <div key={u.medId} data-testid="una-med">
                  <button type="button" className="una-row" aria-expanded={on} onClick={() => setOpen(on ? '' : u.medId)}>
                    <span><b>{u.name}</b><small>{at ? at.place + ' ตอนนี้ ' + nf(at.n) + ' ' + u.unit + ' · ' : ''}{[...new Set(u.lines.map(paperOf))].join(', ')}</small></span>
                    <span className="una-n" data-late={d >= LATE_DAYS ? '1' : undefined}><b>{nf(u.left)}</b> {u.unit}<small>{daysText(d)}</small></span>
                  </button>
                  {on && <div className="una-open">{u.lines.map((a) => line(a, false))}<button type="button" className="tf-quiet" onClick={() => goSubstockCardFor(asMedId(u.medId) as MedId)}>ดูบัตรคุมยา →</button></div>}
                </div>
              );
            }) : slips.map(([k, ls]) => (
              <div key={k} data-testid="una-slip">
                <div className="una-slip"><b>{ls[0]!.slip.trim() ? 'ใบ ' + ls[0]!.slip.trim() : 'ยืม · ไม่มีใบ'}</b><small>รับ {thDate(ls[0]!.ts)} · {nf(ls.length)} รายการ · {daysText(waitedDays(ls[0]!.ts))}</small></div>
                {ls.map((a) => line(a, true))}
              </div>
            ))}
          </div>
        </>
      )}
      <button type="button" className="tf-quiet tf-quiet--muted" style={{ margin: '4px 0 8px' }} aria-expanded={!!closed} onClick={() => void showClosed()}>{closed ? 'ซ่อนรายการที่เสร็จแล้ว ▲' : 'ดูที่ตรวจรับหรือคืนแล้ว 90 วันล่าสุด ▾'}</button>
      {closed === 'loading' ? <p className="ws-sub">กำลังโหลด…</p> : closed && (
        <div className="card una-list" data-testid="una-closed">
          {closed.length === 0 && <p className="ws-sub" style={{ padding: 13 }}>ยังไม่มี</p>}
          {closed.map((a) => (
            <div key={a.id} className="una-line"><div><b>{a.name}</b><small>{nf(a.qty)} {a.unit} · {paperOf(a)} → {a.closedNote ?? ''}{a.real?.length && !a.real.some((n) => a.closedNote?.includes(n)) ? ' (ใบ ' + a.real.join(', ') + ')' : ''}· {thDate(a.closedTs ?? a.ts)} โดย {a.closedBy ?? '—'}</small></div></div>
          ))}
        </div>
      )}
      <ReceiptEdit id={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

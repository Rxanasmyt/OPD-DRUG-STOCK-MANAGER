import { MedText } from '../components/SameName';
import { iconText } from '../components/Glyph';
// "เติมหน้างาน / รับเข้าล่าสุดของฉัน" — the caller's own moves from the last 24h, each cancellable (ลงผิดยา/ผิดจำนวน), and a receipt also as a whole.
// A cancel puts the stock back into the same lots and appends reversal rows (see AppContext.reverseMove / reverseReceipt). A received line can be put right instead:
// its quantity, or whether the warehouse has accepted it (components/ReceiptEdit).
import { useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { nf, thDate } from '../utils/format';
import { isReversalReason } from '../utils/returnReasons';
import { cancelledMoveIds, parseReceiveNote, parseTransferNote, slipNoOf } from '../utils/moveUndo';
import { isCountedIn, receivedOf } from '../utils/countedGoods';
import { lenderOf, loanText } from '../utils/loans';
import { cameAt, editedFrom, replacedIds } from '../utils/receiptEdit';
import ReceiptEdit from '../components/ReceiptEdit';
import type { Tx } from '../types';

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }) + ' น.';
/** A line put right today may have come in days ago. */
const whenOf = (ts: number) => (Date.now() - ts > 24 * 3600000 ? thDate(ts) + ' ' : '') + timeOf(ts);
const slipOf = (t: Tx) => slipNoOf(t.note);
const STEP = 30;

export default function RecentMoves({ kind }: { kind: 'transfer' | 'receive' }) {
  const { state, userName, reverseMove, reverseReceipt, myProfile } = useApp();
  const [open, setOpen] = useState(false);
  const [max, setMax] = useState(STEP);
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const me = userName();
  const type = kind === 'transfer' ? 'transfer_to_floor' : 'receive_from_central';
  const label = kind === 'transfer' ? 'เติมหน้างาน' : 'รับเข้า';
  const rows = useMemo(() => {
    const cutoff = Date.now() - 24 * 3600000;
    const cancelled = cancelledMoveIds(state.txs, isReversalReason), replaced = kind === 'receive' ? replacedIds(state.txs) : new Set<string>(), all = new Map(state.txs.map((t) => [t.id as string, t]));
    return state.txs
      .filter((t) => t.type === type && t.ts >= cutoff && !replaced.has(t.id) && (t.by === me || myProfile?.role === 'admin'))
      .map((t) => ({
        t, at: cameAt(t, all), cancelled: cancelled.has(t.id),
        readable: kind === 'transfer' ? !!parseTransferNote(t.note, Math.abs(t.qty)) : !!parseReceiveNote(t.note),
      }))
      .sort((a, b) => b.at - a.at);
  }, [state.txs, me, myProfile?.role, type, kind]);
  // Lines of one slip belong together, however many savings it took; without a number, the lines saved in one press.
  const groups = useMemo(() => {
    const g = new Map<string, typeof rows>();
    if (kind === 'receive') for (const r of rows) { const no = slipOf(r.t), k = r.t.by + '|' + (no || 't' + r.at); g.set(k, [...(g.get(k) ?? []), r]); }
    return [...g].filter(([, l]) => l.length > 1).map(([key, l]) => ({ key, l, no: slipOf(l[0]!.t), live: l.filter((r) => !r.cancelled && r.readable) }));
  }, [rows, kind]);
  const waiting = useMemo(() => new Set(kind === 'receive' ? (state.advances ?? []).map((a) => a.txId) : []), [state.advances, kind]);
  if (rows.length === 0) return null;
  const busy = !!state.busy['moveReverse'];
  const grouped = new Set(groups.flatMap((g) => g.l.map((r) => r.t.id))), single = rows.filter((r) => !grouped.has(r.t.id));
  const line = ({ t, at, cancelled, readable }: (typeof rows)[number]) => (
    <div key={t.id} className="rt-row" data-cancelled={cancelled ? '1' : '0'}>
      <div className="rt-row-main">
        <div className="rt-row-name"><MedText m={{ id: t.medId, name: t.name }} /></div>
        <div className="rt-row-sub">{whenOf(at)} · {label} {nf(Math.abs(receivedOf(t)))} {t.unit}{editedFrom(t.note) ? ' · แก้จาก ' + editedFrom(t.note) : ''}{isCountedIn(t) ? ' · นับรวมไว้แล้ว ยอดไม่เปลี่ยน' : ''}{!cancelled && waiting.has(t.id) ? <b className="rt-wait"> · {lenderOf(t) ? loanText(lenderOf(t)) : 'รอตรวจรับ'}</b> : ''}{!readable && !cancelled ? ' · รายการเก่า ยกเลิกอัตโนมัติไม่ได้ (ใช้ปรับยอด)' : ''}</div>
      </div>
      {cancelled
        ? <span className="rt-pill rt-pill--off">ยกเลิกแล้ว</span>
        : !readable
          ? <span className="rt-pill rt-pill--off">ปรับยอด</span>
          : <span className="rt-acts">
              {kind === 'receive' && <button type="button" className="rt-edit" disabled={busy} onClick={() => setEditing(t.id)} aria-label={'แก้ไขรับเข้า ' + t.name}>แก้ไข</button>}
              <button type="button" className="rt-cancel" disabled={busy} onClick={() => void reverseMove(t)} aria-label={'ยกเลิก' + label + ' ' + t.name}>ยกเลิก</button>
            </span>}
    </div>
  );
  return (
    <section className="rt-today card" data-testid={'recent-moves-' + kind} style={{ marginTop: 14 }}>
      <button type="button" className="rt-today-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">{iconText('🕘')}</span>
        <span className="rt-today-title"><b>{label}ล่าสุดของฉัน</b><small>{nf(rows.length)} รายการใน 24 ชม. — ลงผิด {kind === 'receive' ? 'แก้ไขหรือยกเลิกได้ที่นี่' : 'กด “ยกเลิก” ได้ที่นี่'}</small></span>
        <span className="rt-chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="rt-today-body">
          {groups.map((g) => { const on = unfolded === g.key, title = g.no ? 'ใบเบิก ' + g.no : 'ใบรับไม่มีเลขที่'; return (
            <div key={g.key} className="rt-slip" data-testid="recent-slip">
              <div className="rt-row">
                <button type="button" className="rt-slip-main" aria-expanded={on} onClick={() => { setUnfolded(on ? null : g.key); setMax(STEP); }}>
                  <span className="rt-row-name">{title}</span>
                  <span className="rt-row-sub">{whenOf(g.l[0]!.at)} · {nf(g.l.length)} รายการ{g.live.length < g.l.length ? ' · เหลือ ' + nf(g.live.length) : ''}{g.l[0]!.t.by !== me ? ' · ' + g.l[0]!.t.by : ''} · {on ? 'ย่อ ▴' : 'ดูทีละตัว ▾'}</span>
                </button>
                {g.live.length > 0
                  ? <button type="button" className="rt-cancel" disabled={busy} onClick={() => void reverseReceipt(g.live.map((r) => r.t), g.no)} aria-label={'ยกเลิกทั้งใบ ' + title}>ยกเลิกทั้งใบ</button>
                  : <span className="rt-pill rt-pill--off">ยกเลิกแล้ว</span>}
              </div>
              {on && g.l.slice(0, max).map(line)}
              {on && g.l.length > max && <button type="button" className="rt-more" onClick={() => setMax((n) => n + STEP)}>ดูอีก {nf(g.l.length - max)} รายการ</button>}
            </div>
          ); })}
          {single.slice(0, unfolded ? STEP : max).map(line)}
          {!unfolded && single.length > max && <button type="button" className="rt-more" onClick={() => setMax((n) => n + STEP)}>ดูอีก {nf(single.length - max)} รายการ</button>}
        </div>
      )}
      {kind === 'receive' && <ReceiptEdit id={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

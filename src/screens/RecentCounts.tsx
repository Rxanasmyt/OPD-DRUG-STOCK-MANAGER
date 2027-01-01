import { MedText } from '../components/SameName';
import { iconText } from '../components/Glyph';
// "การนับล่าสุดของฉัน" — the caller's own stock counts from the last 24h, each cancellable (ลงผิดที่/ผิดจำนวน แก้ไขได้ที่นี่).
// A cancel appends a reversal row and puts the quantity back (see AppContext.reverseCount); the original stays in the log.
import { useEffect, useMemo, useState } from 'react';
import { fetchTxsAfter } from '../store/repositories/txsRepo';
import { countedFromNote } from '../utils/countNote';
import { usesSubstock } from '../store/selectors';
import type { Tx } from '../types';
import { useApp } from '../store/AppContext';
import { countLotsOf } from '../utils/countLots';
import { nf } from '../utils/format';
import { isReversalReason } from '../utils/returnReasons';

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }) + ' น.';

export default function RecentCounts() {
  const { state, userName, reverseCount, moveCountPlace, myProfile } = useApp();
  const [open, setOpen] = useState(false);
  // The last 24 h read fresh when the list is opened: state.txs is only the latest 300 txs of every kind, and one HOSxP import
  // (150+ rows) pushes the morning's counts out of it — exactly the rows someone opens this list to fix.
  const [fetched, setFetched] = useState<Tx[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    fetchTxsAfter(Date.now() - 24 * 3600000)
      .then((snap) => { if (alive) setFetched(snap.docs.map((d) => ({ ...(d.data() as Tx), id: d.id }))); })
      .catch(() => { /* offline: fall back to the live state.txs window */ });
    return () => { alive = false; };
  }, [open]);
  const me = userName();
  const rows = useMemo(() => {
    const cutoff = Date.now() - 24 * 3600000;
    const cancelled = new Set<string>();
    const byId = new Map<string, Tx>();
    for (const t of [...(fetched ?? []), ...state.txs]) byId.set(t.id, t);
    const all = [...byId.values()];
    for (const t of all) if (t.type === 'count' && isReversalReason(t.reason)) { const m = /^#([A-Za-z0-9]+)/.exec(t.note ?? ''); if (m?.[1]) cancelled.add(m[1]); }
    return all
      .filter((t) => t.type === 'count' && !isReversalReason(t.reason) && t.ts >= cutoff && (t.by === me || myProfile?.role === 'admin'))
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 30)
      .map((t) => ({ t, cancelled: cancelled.has(t.id) }));
  }, [state.txs, fetched, me, myProfile?.role]);
  if (rows.length === 0) return null;
  const busy = !!state.busy['countReverse'] || !!state.busy['countMove'];
  // a shelf count can only move to substock for a drug that keeps one
  const canHoldSubstock = (medId: string | undefined) => { const m = state.meds.find((x) => x.id === medId); return !!m && usesSubstock(m); };
  return (
    <section className="rt-today card" data-testid="recent-counts" style={{ marginTop: 14 }}>
      <button type="button" className="rt-today-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">{iconText('🕘')}</span>
        <span className="rt-today-title"><b>การนับล่าสุดของฉัน · แก้การนับที่ลงผิด</b><small>{rows.length} รายการใน 24 ชม. — ลงผิดที่ กด “ย้ายไป…” · ผิดจำนวน กด “ยกเลิก” แล้วนับใหม่</small></span>
        <span className="rt-chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="rt-today-body">
          {rows.map(({ t, cancelled }) => {
            const sub = t.loc === 'substock';
            const lossy = sub && t.qty < 0 && !countLotsOf(state.myUid, t.id);
            return (
              <div key={t.id} className="rt-row" data-cancelled={cancelled ? '1' : '0'}>
                <div className="rt-row-main">
                  <div className="rt-row-name"><MedText m={{ id: t.medId, name: t.name }} /></div>
                  <div className="rt-row-sub">{timeOf(t.ts)} · นับ{sub ? ' substock' : 'หน้างาน'} · ปรับยอด {t.qty > 0 ? '+' : ''}{nf(t.qty)} {t.unit}{lossy ? ' · ตัดจาก lot จริง ยกเลิกอัตโนมัติไม่ได้ (ให้นับใหม่)' : ''}</div>
                </div>
                {cancelled
                  ? <span className="rt-pill rt-pill--off">ยกเลิกแล้ว</span>
                  : t.qty === 0 || lossy
                    ? <span className="rt-pill rt-pill--off">{t.qty === 0 ? 'ตรงระบบ' : 'นับใหม่'}</span>
                    : (
                      <span style={{ display: 'flex', gap: 6, flex: 'none', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {(sub || canHoldSubstock(t.medId)) && <button type="button" className="rt-cancel rt-move" disabled={busy} onClick={() => void moveCountPlace(t)} aria-label={'ลงผิดที่ ย้ายการนับ ' + t.name + ' ไป' + (sub ? 'หน้างาน' : ' substock')} title={countedFromNote(t.note) != null ? 'เติมตัวเลข ' + nf(countedFromNote(t.note)!) + ' ให้ในแท็บ' + (sub ? 'หน้างาน' : ' substock') : 'กรอกตัวเลขใหม่ในแท็บ' + (sub ? 'หน้างาน' : ' substock')}>{sub ? '→ หน้างาน' : '→ substock'}</button>}
                        <button type="button" className="rt-cancel" disabled={busy} onClick={() => void reverseCount(t)} aria-label={'ยกเลิกการนับ ' + t.name}>ยกเลิก</button>
                      </span>
                    )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

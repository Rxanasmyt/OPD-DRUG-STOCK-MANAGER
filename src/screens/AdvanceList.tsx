import { useEffect, useState } from 'react';
import { useApp } from '../store/AppContext';
import { Glyph } from '../components/Glyph';
import { nf, thDate } from '../utils/format';

/** Drugs already in stock whose real slip has not come yet: a borrowed box, or goods handed over before the warehouse accepted them. Shows nothing when there are none. */
export function AdvanceList() {
  const { state, refreshAdvances, closeAdvance } = useApp();
  const [open, setOpen] = useState(false);
  useEffect(() => { void refreshAdvances(); }, [refreshAdvances]);
  const rows = state.advances ?? [];
  if (!rows.length) return null;
  const days = (ts: number) => Math.max(0, Math.floor((Date.now() - ts) / 86400000));
  const oldest = days(rows[0]!.ts);
  return (
    <section className="card ws adv" data-testid="advances" aria-label="ของที่รับล่วงหน้า รอใบจริง">
      <button type="button" className="ws-h ws-fold" aria-expanded={open} onClick={() => setOpen((o) => !o)}><span><Glyph e="⏳" size={18} /> รอใบจริง {nf(rows.length)} รายการ</span><small>{oldest > 0 ? 'นานสุด ' + nf(oldest) + ' วัน · ' : ''}{open ? 'ย่อ' : 'ดู'}</small></button>
      {open && <>
        <p className="ws-sub">ยาเหล่านี้เข้า substock แล้ว เมื่อใบจริงมา ให้แนบไฟล์ด้านบน แอปจะถามแล้วหักให้</p>
        {rows.map((a) => (
          <div key={a.id} className="ws-row" data-testid="advance-row">
            <div><b>{a.name}</b><small>{nf(a.qty - a.settled)} {a.unit}{a.settled > 0 ? ' (จาก ' + nf(a.qty) + ')' : ''} · {a.slip || 'ไม่มีเลขที่ใบ'} · {thDate(a.ts)} · {a.by}</small></div>
            <button type="button" className="btn-outline" aria-label={'ปิดรายการ ' + a.name} disabled={!!state.busy['closeAdvance']} onClick={() => closeAdvance(a.id)}>ปิดรายการ</button>
          </div>
        ))}
      </>}
    </section>
  );
}

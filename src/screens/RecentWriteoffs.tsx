// "ตัดออกล่าสุด" under the write-off form: what was just recorded, by whom and why — the page used to be blank below the search box, and a double
// entry could only be found on the drug's own card. Read-only: a wrong write-off is corrected with นับสต็อก (the hint says so).
import { MedText } from '../components/SameName';
import { useMemo } from 'react';
import { useApp } from '../store/AppContext';
import { Glyph } from '../components/Glyph';
import { nf, isoDate } from '../utils/format';

const TZ = 'Asia/Bangkok';
const when = (ts: number) => {
  const time = new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }) + ' น.';
  return isoDate(ts) === isoDate(Date.now()) ? 'วันนี้ ' + time : new Date(ts).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: TZ }) + ' ' + time;
};

export default function RecentWriteoffs({ kind }: { kind: 'damaged' | 'expired' }) {
  const { state } = useApp();
  const rows = useMemo(() => state.txs.filter((t) => t.type === kind).sort((a, b) => b.ts - a.ts).slice(0, 8), [state.txs, kind]);
  if (rows.length === 0) return null;
  return (
    <section className="card wo-list" data-testid="recent-writeoffs">
      <h2><Glyph e="history" size={19} /> {kind === 'damaged' ? 'ตัดยาเสียล่าสุด' : 'ตัดหมดอายุล่าสุด'}</h2>
      {rows.map((t) => (
        <div key={t.id} className="wo-row">
          <div><b><MedText m={{ id: t.medId, name: t.name }} /></b><small>{when(t.ts)}{t.reason ? ' · ' + t.reason : ''}{t.by ? ' · ' + t.by : ''}</small></div>
          <span className="wo-qty">{t.qty < 0 ? '−' : ''}{nf(Math.abs(t.qty))} <small>{t.unit}</small></span>
        </div>
      ))}
      <p>ลงผิด? นับของจริงแล้วบันทึกที่หน้า “นับสต็อก” ระบบจะปรับยอดให้</p>
    </section>
  );
}

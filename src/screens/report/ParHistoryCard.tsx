// "Max พอใช้จริงไหม" week by week, at the top of the Min/Max report: what was set then against what was dispensed after it. One small read (meta/parHistory).
import { useEffect, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { fetchParHistory } from '../../store/repositories/metaRepo';
import type { ParHistory, ParWeek } from '../../utils/parHistory';
import { businessDaysIn } from '../../utils/parModel';
import { effectiveSubCoverDays } from '../../store/selectors';
import { nf, thDate } from '../../utils/format';
import { Columns } from './dashCharts';

const SHOWN = 9; // more columns than this and the dates under them run into each other on a phone
const share = ([ok, n]: [number, number]): number | null => (n > 0 ? Math.round((ok / n) * 100) : null);
const day = (w: string) => Number(w.slice(8)) + '/' + Number(w.slice(5, 7)), ms = (w: string) => Date.parse(w + 'T00:00:00+07:00');

export function ParHistoryCard() {
  const { state } = useApp();
  const [h, setH] = useState<ParHistory | null | 'failed'>(null);
  useEffect(() => { let alive = true; fetchParHistory().then((x) => { if (alive) setH(x); }, () => { if (alive) setH('failed'); }); return () => { alive = false; }; }, []);
  if (h === 'failed') return <p className="muted" role="status" style={{ fontSize: 12, margin: '0 2px 12px' }}>โหลดผลรายสัปดาห์ไม่สำเร็จ ออกจากหน้านี้แล้วเข้าใหม่อีกครั้ง</p>;
  const weeks = h?.weeks.filter((k) => k.shelf[1] > 0) ?? [];
  if (!h || !weeks.length) return null;
  const cycle = businessDaysIn(effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays)), bars = (l: readonly ParWeek[], of: (k: ParWeek) => [number, number]) => l.filter((k) => of(k)[1] > 0).slice(-SHOWN).map((k) => ({ label: day(k.w), value: share(of(k)) ?? 0 }));
  const sub = bars(weeks, (k) => k.sub);
  return (
    <section className="card dash-card" data-testid="par-history" style={{ padding: 13, marginBottom: 13 }}>
      <div className="dash-card-h"><span>Max พอใช้จริงไหม รายสัปดาห์</span></div>
      <p className="muted" style={{ fontSize: 12, lineHeight: 1.6, margin: '0 0 10px' }}>เทียบ Max ที่ตั้งไว้ต้นสัปดาห์กับยาที่จ่ายจริงหลังจากนั้น ทุกตัวที่มีการใช้ ใกล้ 100% แปลว่ายาบนชั้นพอจนถึงรอบเติมถัดไป</p>
      <div className="res-charts" style={{ padding: 0, margin: 0 }}>
        <div><div className="dash-card-h"><span>ชั้นวาง</span><small>% ที่พอใช้ {nf(state.parFloorCoverDays)} วันทำการ</small></div>
          <Columns data={bars(weeks, (k) => k.shelf)} full={100} label="Max ชั้นวางพอใช้ เป็นเปอร์เซ็นต์ รายสัปดาห์" /></div>
        {sub.length > 0 && <div><div className="dash-card-h"><span>substock</span><small>% ที่พอใช้ {nf(cycle)} วันทำการ</small></div>
          <Columns data={sub} full={100} color="var(--amber)" label="Max substock พอใช้ เป็นเปอร์เซ็นต์ รายสัปดาห์" /></div>}
      </div>
      <details className="res-how" style={{ marginTop: 6 }}><summary>ดูเป็นตาราง พร้อมมูลค่ายาถ้าเต็ม Max</summary>
        <div className="res-scroll"><table className="res-table">
          <thead><tr><th>สัปดาห์ที่เริ่ม</th><th>ชั้นวาง</th><th>substock</th><th>เต็มชั้น (บาท)</th><th>เต็ม substock (บาท)</th></tr></thead>
          <tbody>{[...h.weeks].reverse().slice(0, 26).map((k) => <tr key={k.w}><td>{thDate(ms(k.w))}</td><td>{share(k.shelf) == null ? 'รอข้อมูล' : share(k.shelf) + '%'}</td><td>{share(k.sub) == null ? 'รอข้อมูล' : share(k.sub) + '%'}</td><td>{nf(k.value[0])}</td><td>{nf(k.value[1])}</td></tr>)}</tbody>
        </table></div>
        <p className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, margin: '6px 0 0' }}>สัปดาห์ล่าสุดจะขึ้นเมื่อแนบไฟล์ HOSxP ครบช่วงแล้ว{h.weeks[0]!.w < h.since ? ' · ก่อน ' + thDate(ms(h.since)) + ' คำนวณย้อนหลังจากบันทึกการปรับ Min/Max' : ''} · มูลค่าคิดจากราคาขายปัจจุบัน</p>
      </details>
    </section>
  );
}

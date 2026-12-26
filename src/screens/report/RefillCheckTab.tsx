import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { subQty } from '../../store/selectors';
import { refillCheck, refillRecordedPct, type RefillCheckRow, type RefillVerdict } from '../../utils/refillCheck';
import { downloadCsv } from '../../utils/csv';
import { DAY, isoDate, nf } from '../../utils/format';
import type { Tx } from '../../types';
import { EmptyState } from '../../components/EmptyState';
import { SkeletonList } from '../../components/Skeleton';
import { Glyph } from '../../components/Glyph';
import { chip } from './shared';

const VERDICT: Record<RefillVerdict, { label: string; help: string }> = {
  missing: { label: 'ขึ้นชั้นโดยไม่ได้บันทึก', help: 'HOSxP จ่ายเกินยอดที่แอปมี หรือนับชั้นได้มากกว่าในแอป — แปลว่ามีของขึ้นชั้นโดยไม่ได้ลงการเติม (หรือรับเข้าแล้วไม่ได้ลง)' },
  less: { label: 'นับได้น้อยกว่าในแอป', help: 'นับชั้นแล้วได้น้อยกว่ายอดในแอป — อาจลงการเติมซ้ำ ลงเกินจำนวนจริง หรือมีของหยิบไปโดยไม่ผ่าน HOSxP' },
  shelf: { label: 'ใช้ของเดิมบนชั้น', help: 'เบิกน้อยกว่าที่จ่าย เพราะชั้นยังมีของพอ — ปกติ ไม่ใช่การลืมบันทึก' },
  stock: { label: 'เติมไว้เผื่อ', help: 'เบิกมากกว่าที่จ่าย ส่วนที่เหลืออยู่บนชั้น — ปกติ โดยเฉพาะยาที่เบิกเป็นกล่อง' },
  match: { label: 'ใกล้เคียงกัน', help: 'จำนวนที่เบิกเข้าชั้นกับที่จ่ายจริงใกล้กัน' },
};
const ORDER: RefillVerdict[] = ['missing', 'less', 'shelf', 'stock', 'match'];

/** The last range read and what is open: coming back from a drug's card shows the same list without reading Firestore again. */
let kept: { from: string; to: string; txs: Tx[] } | null = null;
let keptView: { filter: RefillVerdict | 'all'; max: number } = { filter: 'missing', max: 30 };

export function RefillCheckTab() {
  const { state, fetchTxsBetween, goSubstockCardFor, toast } = useApp();
  const [from, setFrom] = useState(() => kept?.from ?? isoDate(Date.now() - 13 * DAY));
  const [to, setTo] = useState(() => kept?.to ?? isoDate(Date.now()));
  const [data, setData] = useState(kept);
  const [loading, setLoading] = useState(false);
  const [filter, setFilterRaw] = useState(keptView.filter);
  const [max, setMaxRaw] = useState(keptView.max);
  const setFilter = (f: typeof filter) => { setFilterRaw(f); setMaxRaw(30); keptView = { filter: f, max: 30 }; };
  const reqId = useRef(0);
  const tooLong = (Date.parse(to) - Date.parse(from)) / DAY > 61;
  const bad = !from || !to || from > to || tooLong;
  const load = (f = from, t = to) => {
    const id = ++reqId.current;
    setLoading(true);
    fetchTxsBetween(f, t).then((txs) => { if (id === reqId.current) { kept = { from: f, to: t, txs }; setData(kept); } })
      .catch((e) => { if (id === reqId.current) toast((e as Error)?.message || 'โหลดรายงานไม่สำเร็จ ลองใหม่อีกครั้ง'); })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  };
  useEffect(() => { if (!kept) load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const quick = (days: number) => { const f = isoDate(Date.now() - (days - 1) * DAY), t = isoDate(Date.now()); setFrom(f); setTo(t); load(f, t); };

  const weight = (r: RefillCheckRow) => (r.verdict === 'missing' || r.verdict === 'less' ? Math.abs(r.unrecorded) : r.dispensed) * r.med.price;
  const rows = useMemo(() => (data ? refillCheck(state.meds, data.txs).sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || weight(b) - weight(a) || a.med.name.localeCompare(b.med.name, 'th')) : []), [data, state.meds]);
  const pct = refillRecordedPct(rows);
  const count = (v: RefillVerdict) => rows.filter((r) => r.verdict === v).length;
  const shown = filter === 'all' ? rows : rows.filter((r) => r.verdict === filter);
  const lastFile = useMemo(() => (data?.txs ?? []).reduce((a, t) => (t.type === 'reconcile_hosxp' && (t.reportedQty ?? 1) >= 0 && (t.coveredTo ?? '') > a ? t.coveredTo! : a), ''), [data]);
  const day = (iso: string) => new Date(iso + 'T00:00:00+07:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
  const exportCsv = () => downloadCsv([
    ['ชื่อยา', 'หน่วย', 'จ่ายจริง (HOSxP)', 'เบิกจาก substock เข้าชั้น', 'จำนวนครั้งที่เบิก', 'ขึ้น/ออกจากชั้นโดยไม่มีบันทึก', 'ผล', 'ยอดชั้นตอนนี้', 'ยอด substock ตอนนี้'],
    ...rows.map((r) => [r.med.name, r.med.unit, r.dispensed, r.refilled, r.refills, r.unrecorded, VERDICT[r.verdict].label, r.med.floor, subQty(state, r.med.id)]),
  ], 'เบิกเข้าชั้นเทียบจ่ายจริง_' + data!.from + '_ถึง_' + data!.to + '.csv');
  const field = (label: string, v: string, set: (x: string) => void) => (
    <label><span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>{label}</span>
      <input type="date" value={v} max={isoDate(Date.now())} onChange={(e) => set(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 16, minHeight: 44 }} /></label>
  );

  return (
    <div data-testid="refill-check">
      <p className="rc-intro">เทียบจำนวนที่<b>เบิกจาก substock เข้าชั้น</b>กับจำนวนที่ <b>HOSxP จ่ายจริง</b> เฉพาะยาที่มี substock — ใช้ดูว่ายาตัวไหนลืมบันทึกการเติม รายงานนี้ไม่เปลี่ยน Min/Max หรือยอดใด ๆ</p>
      <div className="grid-2" style={{ gap: 8, marginBottom: 10 }}>{field('จากวันที่', from, setFrom)}{field('ถึงวันที่', to, setTo)}</div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        {[7, 14, 30].map((d) => <button key={d} type="button" className="chip" style={chip(false)} disabled={loading} onClick={() => quick(d)}>{d} วัน</button>)}
        <button type="button" onClick={() => load()} disabled={loading || bad} className="btn-primary" style={{ marginLeft: 'auto', padding: '9px 16px', borderRadius: 11, fontSize: 13, fontWeight: 700, minHeight: 44, opacity: loading || bad ? 0.6 : 1 }}>{loading ? 'กำลังโหลด…' : 'ดึงรายงาน'}</button>
      </div>
      {bad && <div role="alert" style={{ fontSize: 12.5, color: 'var(--red)', marginBottom: 10 }}>{tooLong ? 'เลือกได้ครั้งละไม่เกิน 2 เดือน' : 'ตรวจช่วงวันที่อีกครั้ง — วันเริ่มต้องไม่อยู่หลังวันสิ้นสุด'}</div>}
      {loading && !data && <SkeletonList rows={6} />}
      {data && !loading && rows.length === 0 && <EmptyState icon="🔄" title="ไม่มีการจ่ายหรือการเติมในช่วงนี้" sub="ลองเลือกช่วงวันที่ที่มีการตัดยอด HOSxP" />}
      {data && rows.length > 0 && (
        <div style={{ opacity: loading ? 0.45 : 1, transition: 'opacity .15s var(--ease-out)' }}>
          {pct != null && (
            <section className="card rc-top">
              <div className="rc-pct"><b>{pct}%</b><span>ของมูลค่ายาที่ขึ้นชั้น มีการบันทึกการเติม</span></div>
              <div className="rc-meter" aria-hidden="true"><i style={{ transform: 'scaleX(' + pct / 100 + ')' }} /></div>
              <p>{day(data.from)} – {day(data.to)}{lastFile ? ' · ไฟล์ HOSxP ล่าสุดในช่วงนี้ถึงวันที่ ' + day(lastFile) : ' · ไม่มีไฟล์ HOSxP ในช่วงนี้'} · ยา {nf(rows.length)} ตัว</p>
            </section>
          )}
          <div className="scroll-fade-x rc-chips" role="group" aria-label="กรองตามผล">
            {ORDER.filter((v) => count(v) > 0).map((v) => <button key={v} type="button" className="chip" aria-pressed={filter === v} style={{ ...chip(filter === v), flex: 'none' }} onClick={() => setFilter(v)}>{VERDICT[v].label} ({nf(count(v))})</button>)}
            <button type="button" className="chip" aria-pressed={filter === 'all'} style={{ ...chip(filter === 'all'), flex: 'none' }} onClick={() => setFilter('all')}>ทั้งหมด ({nf(rows.length)})</button>
          </div>
          {filter !== 'all' && <p className="rc-help">{VERDICT[filter].help}</p>}
          <div className="rc-key" aria-hidden="true"><span data-k="d">จ่ายจริง</span><span data-k="r">เบิกเข้าชั้น</span></div>
          <div className="card stagger" style={{ overflow: 'hidden' }}>
            {shown.slice(0, max).map((r) => {
              const top = Math.max(r.dispensed, r.refilled, 1), sub = subQty(state, r.med.id);
              return (
                <button key={r.med.id} type="button" className="row-interactive rfc-row" data-testid="rc-row" title="ดูบัตรสต็อกยานี้" onClick={() => { keptView = { filter, max }; goSubstockCardFor(r.med.id); }}>
                  <span className="rc-name">{r.med.name}</span>
                  <span className="rc-bar" data-k="d"><i style={{ transform: 'scaleX(' + r.dispensed / top + ')' }} /><em>จ่าย {nf(r.dispensed)}</em></span>
                  <span className="rc-bar" data-k="r"><i style={{ transform: 'scaleX(' + r.refilled / top + ')' }} /><em>เบิก {nf(r.refilled)}</em></span>
                  <span className="rc-note" data-v={r.verdict}>
                    {r.verdict === 'missing' ? <><Glyph e="⚠️" size={14} /> ไม่มีบันทึก ~{nf(r.unrecorded)} {r.med.unit}{sub <= 0 ? ' · substock ในแอปเป็น 0 อาจยังไม่ได้ลงรับเข้า' : ''}</>
                      : r.verdict === 'less' ? <><Glyph e="⚠️" size={14} /> หายไป ~{nf(-r.unrecorded)} {r.med.unit}</>
                      : <>{VERDICT[r.verdict].label} · ชั้นเหลือ {nf(r.med.floor)} {r.med.unit}</>}
                  </span>
                </button>
              );
            })}
          </div>
          {shown.length === 0 && <EmptyState icon="ok" title="ไม่มียาในกลุ่มนี้" sub="เลือกกลุ่มอื่นด้านบน" />}
          {shown.length > max && <button type="button" className="btn-outline rq-more" onClick={() => { setMaxRaw(max + 40); keptView = { filter, max: max + 40 }; }}>แสดงเพิ่ม (เหลืออีก {nf(shown.length - max)} ตัว)</button>}
          <button type="button" className="btn-outline rq-more" onClick={() => void exportCsv()}>↓ Export CSV — {nf(rows.length)} ตัว</button>
        </div>
      )}
    </div>
  );
}

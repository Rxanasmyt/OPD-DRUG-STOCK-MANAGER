import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { dispensedReport, type DispenseRow } from '../../utils/dispensedReport';
import { drugSearch } from '../../utils/drugSearch';
import { downloadCsv } from '../../utils/csv';
import { useGrowing } from '../../utils/useGrowing';
import { isoDate, nf, thRangeLabelIso } from '../../utils/format';
import { categoryLabel } from '../../data/categories';
import { defaultPeriod, labelOf, monthShortTh, monthsOf, pctChange, previousPeriod, rangeOf, samePointEnd, type Period } from '../../utils/returnsDashboard';
import { EmptyState } from '../../components/EmptyState';
import { SearchInput } from '../../components/SearchInput';
import { SkeletonList } from '../../components/Skeleton';
import { Glyph, iconText } from '../../components/Glyph';
import { BarRow, Columns, TrendArea } from './dashCharts';
import { PeriodPicker } from './PeriodPicker';
import { chip, ExecStat } from './shared';

/** What was read last and how it was looked at: another period inside the same span, or coming back from a drug's card, reads nothing again. */
let kept: { from: string; to: string; at: number; rows: DispenseRow[] } | null = null;
let look: { period: Period | null; by: 'value' | 'qty'; q: string } = { period: null, by: 'value', q: '' };
/** test hook */
export const clearUsageCache = () => { kept = null; look = { period: null, by: 'value', q: '' }; };
const KEEP_MS = 10 * 60000;
/** Fewer days than this say nothing about "more or less than before". */
const MIN_DAYS = 5;

const perDayText = (n: number) => (n < 0.1 ? 'เฉลี่ยวันละไม่ถึง 0.1' : 'เฉลี่ยวันละ ' + (n < 10 ? String(Math.round(n * 10) / 10) : nf(n)));

/** "สถิติการใช้ยา": what HOSxP really dispensed, by month, quarter or fiscal year. */
export function UsageTab() {
  const { state, fetchDispensing, goSubstockCardFor, go, toast } = useApp();
  const today = isoDate(Date.now()), nowYm = today.slice(0, 7);
  const [period, setPeriodRaw] = useState<Period>(() => look.period ?? defaultPeriod('fy', nowYm));
  const [by, setByRaw] = useState(look.by), [q, setQRaw] = useState(look.q), [allCats, setAllCats] = useState(false);
  const setPeriod = (p: Period) => { look.period = p; setPeriodRaw(p); };
  const setBy = (v: 'value' | 'qty') => { look.by = v; setByRaw(v); };
  const setQ = (v: string) => { look.q = v; setQRaw(v); };
  const range = rangeOf(period), before = previousPeriod(period), beforeRange = rangeOf(before);

  const lastCut = useMemo(() => state.txs.reduce((a, t) => (t.type === 'reconcile_hosxp' ? Math.max(a, t.ts) : a), 0), [state.txs]);
  const need = { from: beforeRange.from, to: range.to < today ? range.to : today };
  const [data, setData] = useState(kept), [failed, setFailed] = useState(false), [again, setAgain] = useState(0);
  const enough = !!data && data.from <= need.from && data.to >= need.to && data.at > lastCut;
  const reqId = useRef(0);
  useEffect(() => {
    if (enough && Date.now() - data!.at < KEEP_MS) return;
    const id = ++reqId.current, from = kept && kept.from < need.from ? kept.from : need.from, to = kept && kept.to > need.to ? kept.to : need.to;
    setFailed(false);
    fetchDispensing(from, to).then((rows) => { if (id === reqId.current) { kept = { from, to, at: Date.now(), rows }; setData(kept); } })
      .catch(() => { if (id === reqId.current) { setFailed(true); toast('โหลดยอดจ่ายไม่สำเร็จ ลองใหม่อีกครั้ง'); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the period leaves what is held, or a new file was deducted
  }, [need.from, need.to, lastCut, again]);

  const covers = !!data && data.from <= need.from && data.to >= need.to;
  const cur = useMemo(() => (covers ? dispensedReport(data!.rows, state.meds, range.from, range.to, today) : null), [covers, data, state.meds, range.from, range.to, today]);
  const prev = useMemo(() => (covers ? dispensedReport(data!.rows, state.meds, beforeRange.from, samePointEnd(period, before, today) ?? beforeRange.to, today) : null), [covers, data, state.meds, beforeRange.from, beforeRange.to, today, period.kind, period.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Per day that has a file: a month with four days missing would otherwise look like a drop in use.
  const perDay = cur && cur.covered ? cur.value / cur.covered : 0;
  const change = cur && prev && cur.covered >= MIN_DAYS && prev.covered >= MIN_DAYS ? pctChange(perDay, prev.value / prev.covered) : null;

  const ranked = useMemo(() => (cur ? cur.drugs.slice().sort((a, b) => b[by] - a[by]).map((d, i) => ({ ...d, no: i + 1 })) : []), [cur, by]);
  const found = useMemo(() => { const s = drugSearch(state.meds, q); return s.active ? ranked.filter((d) => s.has(d.med)) : ranked; }, [ranked, q, state.meds]);
  const listRef = useRef<HTMLDivElement>(null);
  const [shown, more] = useGrowing(found.length, ['usage', period.kind, period.key, by, q].join('|'), 20, 40, listRef);
  const top = Math.max(1, ...ranked.slice(0, 1).map((d) => d[by]));
  const catTop = Math.max(1, cur?.byCategory[0]?.value ?? 1);
  const missingDays = cur?.missing.reduce((n, m) => n + m.days, 0) ?? 0;

  const exportCsv = () => downloadCsv([
    ['เดือน', 'ชื่อยา', 'หมวดยา', 'จำนวนที่จ่าย', 'หน่วย', 'มูลค่า (บาท)'],
    ...monthsOf(period).flatMap((m) => dispensedReport(data!.rows, state.meds, m + '-01', rangeOf({ kind: 'month', key: m }).to, today).drugs.map((d) => [m, d.med.name, categoryLabel(d.med.category), Math.round(d.qty * 10) / 10, d.med.unit, Math.round(d.value * 100) / 100])),
  ], 'สถิติการใช้ยา_' + range.from + '_ถึง_' + need.to + '.csv');

  return (
    <div data-testid="usage-report">
      <PeriodPicker period={period} onPick={setPeriod} />
      {!cur && !failed && <SkeletonList rows={6} />}
      {!cur && failed && <EmptyState icon="⚠️" title="โหลดยอดจ่ายไม่สำเร็จ" sub="ตรวจอินเทอร์เน็ตแล้วลองใหม่" />}
      {!cur && failed && <button type="button" className="btn-outline rq-more" onClick={() => setAgain((n) => n + 1)}>โหลดใหม่</button>}
      {cur && cur.covered === 0 && <EmptyState icon="📈" title="ไม่มีไฟล์ HOSxP ในช่วงนี้" sub="เลือกช่วงอื่นด้านบน — รายงานนี้ใช้ไฟล์ที่ตัดยอดทุกเช้า ไม่ต้องนำเข้าอะไรเพิ่ม" />}
      {cur && cur.covered > 0 && (
        <>
          <div className="grid-2 tablet-4 stagger" style={{ marginBottom: 12 }}>
            <ExecStat label="มูลค่ายาที่จ่าย" value={nf(cur.value) + ' บาท'} note={labelOf(period)} />
            <ExecStat label="เฉลี่ยต่อวัน" value={nf(Math.round(perDay)) + ' บาท'} note={change == null ? 'ยังไม่มีช่วงก่อนให้เทียบ' : (change > 0 ? '▲ ' : change < 0 ? '▼ ' : '') + Math.abs(change) + '% จากช่วงก่อนหน้า'} />
            <ExecStat label="ยาที่มีการจ่าย" value={nf(cur.drugs.length) + ' รายการ'} />
            <ExecStat label="วันที่มีไฟล์ HOSxP" value={nf(cur.covered) + '/' + nf(cur.expected)} note={missingDays ? 'ขาด ' + nf(missingDays) + ' วัน' : 'ครบทุกวัน'} tone={missingDays ? 'var(--amber)' : undefined} />
          </div>
          {missingDays > 0 && (
            <div className="ud-miss" role="note" data-testid="usage-missing">
              <Glyph e="⚠️" size={18} />
              <span>ยังไม่มีไฟล์ของ {cur.missing.slice(0, 4).map((m) => thRangeLabelIso(m.from, m.to)).join(' · ')}{cur.missing.length > 4 ? ' และอีก ' + nf(cur.missing.length - 4) + ' ช่วง' : ''} — ยอดรวมจึงต่ำกว่าจริง <button type="button" style={{ minHeight: 40 }} onClick={() => go('reconcile')}>ไปหน้านำเข้า HOSxP</button></span>
            </div>
          )}

          <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }}>
            <div className="dash-card-h"><span>{iconText('📈 มูลค่ายาที่จ่าย (บาท)')}</span><small>{period.kind === 'month' ? 'รายวัน' : 'รายเดือน'}</small></div>
            {period.kind === 'month'
              ? (cur.byDay.length > 1 ? <TrendArea points={cur.byDay.map((d) => ({ label: String(Number(d.day.slice(8))), value: d.value }))} label="มูลค่ายาที่จ่ายรายวัน" /> : <div className="muted" style={{ fontSize: 12 }}>มีข้อมูลวันเดียว ยังวาดแนวโน้มไม่ได้</div>)
              : <Columns data={cur.byMonth.map((m) => ({ label: monthShortTh(m.month).split(' ')[0]!, value: m.value }))} label="มูลค่ายาที่จ่ายรายเดือน" />}
          </div>

          <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="usage-cats">
            <div className="dash-card-h"><span>{iconText('🗂️ แยกตามหมวดยา')}</span><small>บาท</small></div>
            {cur.byCategory.slice(0, allCats ? undefined : 6).map((c) => <BarRow key={c.key} label={categoryLabel(c.key)} value={nf(c.value)} share={(c.value / catTop) * 100} color="#0a8f8b" sub={(cur.value ? Math.round((c.value / cur.value) * 1000) / 10 : 0) + '% ของมูลค่าทั้งหมด'} />)}
            {cur.byCategory.length > 6 && <button type="button" className="btn-outline rq-more" onClick={() => setAllCats((v) => !v)}>{allCats ? 'แสดงเฉพาะ 6 หมวดแรก' : 'แสดงทุกหมวด (' + nf(cur.byCategory.length) + ')'}</button>}
          </div>

          <div className="ud-head">
            <div className="section-eyebrow">ยาที่จ่ายมากที่สุด</div>
            <div role="group" aria-label="เรียงตาม">{([['value', 'มูลค่า'], ['qty', 'จำนวน']] as const).map(([k, t]) => <button key={k} type="button" className="chip" aria-pressed={by === k} style={chip(by === k)} onClick={() => setBy(k)}>{t}</button>)}</div>
          </div>
          <SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อยา" ariaLabel="ค้นหายาในรายงาน" style={{ marginBottom: 9 }} />
          <div ref={listRef} className="card stagger" style={{ overflow: 'hidden', marginBottom: 12 }}>
            {found.slice(0, shown).map((d) => (
              <button key={d.med.id} type="button" className="row-interactive ud-row" data-testid="usage-row" title="ดูบัตรสต็อกยานี้" onClick={() => goSubstockCardFor(d.med.id)}>
                <i>{d.no}</i>
                <span><b>{d.med.name}</b><small>{categoryLabel(d.med.category)} · {perDayText(d.qty / cur.covered)} {d.med.unit}</small></span>
                <span><b>{by === 'value' ? nf(d.value) + ' บาท' : nf(Math.round(d.qty)) + ' ' + d.med.unit}</b><small>{by === 'value' ? nf(Math.round(d.qty)) + ' ' + d.med.unit : nf(d.value) + ' บาท'}</small></span>
                <span className="dash-bar-track" aria-hidden="true"><span className="dash-bar-fill" style={{ width: Math.max(1, (d[by] / top) * 100) + '%' }} /></span>
              </button>
            ))}
            {found.length === 0 && <EmptyState icon="🔍" title="ไม่พบยานี้ในช่วงที่เลือก" sub="ยานี้อาจไม่มีการจ่ายในช่วงนี้" />}
          </div>
          {more}
          <button type="button" className="btn-outline rq-more" onClick={() => void exportCsv()}>↓ Export CSV — แยกรายเดือน ทุกรายการยา</button>
          <p className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, margin: '12px 2px 0' }}>มาจากไฟล์ HOSxP ที่ตัดยอดทุกเช้า ไม่ต้องนำเข้าอะไรเพิ่ม · ไฟล์ที่รวมหลายวันแบ่งให้แต่ละวัน โดยวันหยุดคิดน้อยกว่าวันทำการ · มูลค่าคิดจากราคาขายปัจจุบันในรายการยา ไม่ใช่ราคาทุนจากคลัง</p>
        </>
      )}
    </div>
  );
}

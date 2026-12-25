import { iconText } from '../../components/Glyph';
// "📊 แดชบอร์ดคืนยา (ผู้บริหาร)": month / quarter / Thai fiscal-year summary of the returns report for presenting to the director and heads.
// One fetch covers the period + the previous period + the same period last year (see fetchSpan); everything else is computed in utils/returnsDashboard.ts.
// No patient identifiers (HN) are shown anywhere on this page. Opens from a login-protected link: ?r=dash&k=month|quarter|fy&p=<period key>.
import { useEffect, useMemo, useState } from 'react';
import type { DrugReturnRecord } from '../../types';
import { nf, isoDate, thDate } from '../../utils/format';
import { categoryLabel } from '../../data/categories';
import { computeReturnRates, pctText, MIN_DISPENSED_QTY, type DispensedMonth } from '../../utils/returnRates';
import { EmptyState } from '../../components/EmptyState';
import { SkeletonList } from '../../components/Skeleton';
import { chip, ExecStat } from './shared';
import HospitalCrest from '../../components/HospitalCrest';
import { takeDashDeepLink } from '../../utils/deepLink';
import { Donut, TrendArea, WeekdayBars } from './dashCharts';
import {
  byWeekday, dailySeries, defaultPeriod, fetchSpan, insightsOf, WEEKDAYS_TH, returnPatterns, labelOf, listPeriods, monthShortTh, monthsOf, pctChange, periodKey, previousPeriod, rangeOf, samePointEnd, shortLabelOf, summarize, yearAgoPeriod,
  type Period, type PeriodKind, type PeriodSummary,
} from '../../utils/returnsDashboard';

const KINDS: [PeriodKind, string][] = [['month', 'รายเดือน'], ['quarter', 'รายไตรมาส'], ['fy', 'ปีงบประมาณ']];
const PALETTE = ['#02B0AE', '#7C4DFF', '#FF7043', '#FFB300', '#EC407A', '#26A69A', '#5C6BC0', '#90A4AE'];
const cache = new Map<string, DrugReturnRecord[]>();
const dispensedCache = new Map<string, DispensedMonth[]>();
/** test hook */
export const clearDashboardCache = () => { cache.clear(); dispensedCache.clear(); };

export const dashboardLink = (p: Period): string => `${window.location.origin}${import.meta.env.BASE_URL}?r=dash&k=${p.kind}&p=${p.key}`;

const dayMonth = (iso: string) => new Date(iso + 'T00:00:00+07:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

function Delta({ cur, prev, label }: { cur: number; prev: number | null; label: string }) {
  if (prev == null) return <span className="muted" style={{ fontSize: 11.5 }}>{label}: ไม่มีข้อมูลเทียบ</span>;
  const d = pctChange(cur, prev);
  if (d == null) return <span className="muted" style={{ fontSize: 11.5 }}>{label}: ไม่มีข้อมูลเทียบ</span>;
  const up = d >= 0;
  return <span style={{ fontSize: 11.5, fontWeight: 700, color: up ? 'var(--red)' : 'var(--green)' }}>{up ? '▲' : '▼'} {Math.abs(d)}% <span className="muted" style={{ fontWeight: 500 }}>{label}</span></span>;
}

/** The hero's comparison pill (white on the gradient): ▲ more returned value than the compared period, ▼ less. */
function DeltaChip({ cur, prev, label }: { cur: number; prev: number | null; label: string }) {
  const d = prev != null && prev > 0 ? pctChange(cur, prev) : null;
  if (d == null) return <span className="dash-hero-chip dash-hero-chip--none">{label}: —</span>;
  return <span className="dash-hero-chip" data-dir={d >= 0 ? 'up' : 'down'}>{d >= 0 ? '▲' : '▼'} {Math.abs(d)}% <small>{label}</small></span>;
}

function Columns({ data, color = '#0a8f8b' }: { data: { label: string; value: number }[]; color?: string }) {
  const W = 320; const H = 150; const padB = 28; const padT = 18;
  const max = Math.max(1, ...data.map((d) => Math.max(0, d.value)));
  const bw = Math.min(34, (W - 10) / data.length - 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="กราฟมูลค่าคืนยาตามช่วงเวลา" style={{ display: 'block' }}>
      {data.map((d, i) => {
        const slot = (W - 10) / data.length; const x = 5 + slot * i + (slot - bw) / 2;
        const h = Math.max(d.value > 0 ? 2 : 0, (Math.max(0, d.value) / max) * (H - padB - padT));
        return (
          <g key={d.label + i}>
            <rect x={x} y={H - padB - h} width={bw} height={h} rx={4} fill={color} opacity={d.value === max ? 1 : 0.55} className="dash-col" style={{ animationDelay: i * 40 + 'ms' }} />
            {/* 11px (was 8.5): the chart is ~330px wide, so SVG units ≈ CSS px. At 11px a value like "15,406" is ~38px wide, so every bar can only carry its
                value when its slot is wide enough (≤7 bars); with more bars (12 months) only the tallest one is labelled instead of overlapping neighbours. */}
            {d.value > 0 && (slot >= 42 || d.value === max) && <text x={x + bw / 2} y={H - padB - h - 4} fontSize={11} textAnchor="middle" fill="currentColor">{nf(d.value)}</text>}
            <text x={x + bw / 2} y={H - 10} fontSize={11} textAnchor="middle" fill="currentColor" opacity={0.75}>{d.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function BarRow({ label, value, share, color, sub }: { label: string; value: string; share: number; color: string; sub?: string | undefined }) {
  return (
    <div style={{ marginBottom: 11 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{label}</span>
        <span style={{ fontSize: 13, fontWeight: 800 }}>{value}</span>
      </div>
      {sub && <div className="muted" style={{ fontSize: 11 }}>{sub}</div>}
      <div className="dash-bar-track"><div className="dash-bar-fill" style={{ width: Math.max(2, Math.min(100, share)) + '%', background: color }} /></div>
    </div>
  );
}

export function ReturnsDashboardTab({ fetchRecords, fetchDispensed, fetchLosses, toast, nowMs = Date.now() }: { fetchRecords: (from: string, to: string) => Promise<DrugReturnRecord[]>; fetchDispensed?: ((months: string[]) => Promise<DispensedMonth[]>) | undefined; /** baht written off as ยาเสีย / ยาหมดอายุ in [from, to] (ISO dates) */ fetchLosses?: ((from: string, to: string) => Promise<{ damaged: number; expired: number }>) | undefined; toast: (t: string) => void; nowMs?: number }) {
  const nowYm = isoDate(nowMs).slice(0, 7);
  const [period, setPeriod] = useState<Period>(() => {
    const dl = takeDashDeepLink();
    return dl ? { kind: dl.kind, key: dl.key } : defaultPeriod('fy', nowYm);
  });
  const [records, setRecords] = useState<DrugReturnRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  const span = useMemo(() => fetchSpan(period), [period]);
  useEffect(() => {
    let alive = true;
    const k = span.from + '|' + span.to;
    const hit = cache.get(k);
    if (hit) { setRecords(hit); setError(false); return; } // "โหลดใหม่" clears the cache first, so a reload always misses
    setLoading(true); setError(false);
    fetchRecords(span.from, span.to).then((rows) => { if (!alive) return; cache.set(k, rows); setRecords(rows); }).catch(() => { if (alive) { setError(true); toast('โหลดข้อมูลแดชบอร์ดไม่สำเร็จ ลองใหม่อีกครั้ง'); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [span.from, span.to, reload]);

  // Dispensed quantities per month (one small doc each, written by scripts/compute-dispensed-monthly.mjs) for the return RATE. Independent of the
  // returns read: the dashboard works without it.
  const prevKey = useMemo(() => previousPeriod(period), [period]);
  const wantedMonths = useMemo(() => [...new Set([...monthsOf(period), ...monthsOf(prevKey)])].sort(), [period, prevKey]);
  const [dispensed, setDispensed] = useState<DispensedMonth[] | null>(null);
  const [dispensedFailed, setDispensedFailed] = useState(false);
  useEffect(() => {
    if (!fetchDispensed) { setDispensed([]); return; }
    let alive = true;
    const k = wantedMonths.join(',');
    const hit = dispensedCache.get(k);
    if (hit) { setDispensed(hit); setDispensedFailed(false); return; }
    setDispensed(null); setDispensedFailed(false);
    fetchDispensed(wantedMonths).then((rows) => { if (!alive) return; dispensedCache.set(k, rows); setDispensed(rows); }).catch(() => { if (alive) { setDispensed([]); setDispensedFailed(true); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedMonths.join(','), reload]);

  const prevP = useMemo(() => previousPeriod(period), [period]);
  const yoyP = useMemo(() => yearAgoPeriod(period), [period]);
  const cur = useMemo<PeriodSummary | null>(() => (records ? summarize(records, period) : null), [records, period]);
  // A period still running is compared with the same number of days of the earlier ones, never with all of them (see samePointEnd).
  const today = isoDate(nowMs);
  const prevEnd = samePointEnd(period, prevP, today);
  const yoyEnd = yoyP ? samePointEnd(period, yoyP, today) : null;
  const prev = useMemo(() => (records ? summarize(records, prevP, prevEnd) : null), [records, prevP, prevEnd]);
  const yoy = useMemo(() => (records && yoyP ? summarize(records, yoyP, yoyEnd) : null), [records, yoyP, yoyEnd]);
  const prevWhole = useMemo(() => (records && prevEnd ? summarize(records, prevP).value : null), [records, prevP, prevEnd]);
  const rates = useMemo(() => (records && dispensed ? computeReturnRates(records, dispensed, monthsOf(period)) : null), [records, dispensed, period]);
  const prevRates = useMemo(() => (records && dispensed ? computeReturnRates(records, dispensed, monthsOf(prevP)) : null), [records, dispensed, prevP]);
  const insights = useMemo(() => (cur ? insightsOf(cur, prev, yoy, period, !!prevEnd) : []), [cur, prev, yoy, period, prevEnd]);
  const patterns = useMemo(() => (records ? returnPatterns(records, period) : null), [records, period]);
  const [losses, setLosses] = useState<{ damaged: number; expired: number } | null>(null);
  useEffect(() => {
    if (!fetchLosses) { setLosses(null); return; }
    let alive = true; setLosses(null);
    const r = rangeOf(period);
    fetchLosses(r.from, r.to).then((x) => { if (alive) setLosses(x); }).catch(() => { if (alive) setLosses(null); });
    return () => { alive = false; };
  }, [fetchLosses, period]);

  const range = rangeOf(period);
  const partial = range.to > today;
  const options = useMemo(() => listPeriods(period.kind, nowYm), [period.kind, nowYm]);
  const copyLink = async () => { try { await navigator.clipboard.writeText(dashboardLink(period)); toast('คัดลอกลิงก์แล้ว — ผู้เปิดต้องล็อกอินแอปก่อน'); } catch { toast('คัดลอกไม่ได้ — คัดลอกลิงก์จากแถบที่อยู่ของเบราว์เซอร์'); } };
  const catTotal = cur ? Math.max(1, cur.byCategory.reduce((s, g) => s + Math.max(0, g.value), 0)) : 1;
  const maxMed = cur ? Math.max(1, ...cur.topMeds.map((m) => Math.max(0, m.value))) : 1;
  const series = cur ? cur.byMonth.map((m) => ({ label: monthShortTh(m.month).split(' ')[0] as string, value: m.value })) : [];
  // the trend the hero and the trend card draw: per day for a month, per month for a quarter / fiscal year
  const daily = useMemo(() => (records ? dailySeries(records, period, today) : []), [records, period, today]);
  // months that have not started yet are left off the trend (a fiscal year in progress would otherwise end in a false drop to 0)
  const trend = period.kind === 'month'
    ? daily.map((d) => ({ label: String(Number(d.day.slice(8))), value: d.value }))
    : (cur ? cur.byMonth.filter((m) => m.month <= nowYm).map((m) => ({ label: monthShortTh(m.month).split(' ')[0] as string, value: m.value })) : []);
  const weekdays = useMemo(() => (records ? byWeekday(records, period) : []), [records, period]);
  const busiest = weekdays.reduce<{ dow: number; count: number } | null>((b, d) => (d.count > (b?.count ?? 0) ? d : b), null);
  const reasonTotal = cur ? Math.max(1, cur.byReason.reduce((s, x) => s + Math.max(0, x.value), 0)) : 1;

  return (
    <div className="dash-print-root" data-testid="returns-dash">
      <div className="no-print" style={{ display: 'flex', gap: 6, marginBottom: 10 }} role="tablist" aria-label="ช่วงเวลา">
        {KINDS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={period.kind === k} data-testid={'dash-kind-' + k} className="chip" style={{ ...chip(period.kind === k), flex: '1 1 0', minWidth: 0, padding: '9px 2px', fontSize: 12.5, whiteSpace: 'nowrap', textAlign: 'center' }} onClick={() => setPeriod(defaultPeriod(k, nowYm))}>{label}</button>
        ))}
      </div>
      <div className="no-print" style={{ marginBottom: 12 }}>
        <select aria-label="เลือกช่วงเวลา" data-testid="dash-period" value={period.key} onChange={(e) => setPeriod({ kind: period.kind, key: e.target.value })} style={{ width: '100%', minHeight: 44, border: '1px solid var(--border)', borderRadius: 9, padding: '8px 10px', fontSize: 14, background: 'var(--bg-card)', color: 'var(--ink)' }}>
          {options.map((o) => <option key={o.key} value={o.key}>{shortLabelOf(o)}{o.key === periodKey(o.kind, nowYm).key ? ' (ปัจจุบัน)' : ''}</option>)}
        </select>
      </div>

      {/* paper only: the same letterhead as every other printed form (utils/printDoc.ts) */}
      <div className="dash-print-head" data-testid="dash-print-head" aria-hidden="true">
        <div className="dash-print-org"><HospitalCrest size={44} /><span><b>โรงพยาบาลกรงปินัง</b>ห้องยา ฝ่ายเภสัชกรรม</span></div>
        <div className="dash-print-title">รายงานยาคืนจากผู้ป่วย</div>
        <div className="dash-print-facts">พิมพ์เมื่อ {thDate(nowMs)}</div>
      </div>
      <div className="dash-hero">
        <div className="dash-hero-glow" aria-hidden="true" />
        <div className="dash-hero-k">แดชบอร์ดยาคืน · งานเภสัชกรรม รพ.กรงปินัง</div>
        <div className="dash-hero-title" data-testid="dash-title">{labelOf(period)}</div>
        <div className="dash-hero-range">ข้อมูล {thDate(Date.parse(range.from + 'T00:00:00+07:00'))} – {thDate(Date.parse((partial ? today : range.to) + 'T00:00:00+07:00'))}{partial ? ' (ช่วงนี้ยังไม่สิ้นสุด — เป็นข้อมูลถึงวันนี้)' : ''}</div>
        {cur && (
          <div className="dash-hero-kpi" data-testid="dash-hero-kpi">
            <div className="dash-hero-val"><small>มูลค่ายาคืนที่นำกลับมาใช้</small><b key={period.key + ':' + cur.value} className="num-rise">{nf(cur.value)}</b><span>บาท · {nf(cur.count)} ครั้ง</span></div>
            <div className="dash-hero-chips">
              <DeltaChip cur={cur.value} prev={prev ? prev.value : null} label={prevEnd ? "ช่วงก่อน จำนวนวันเท่ากัน" : "ช่วงก่อน"} />
              {yoyP && <DeltaChip cur={cur.value} prev={yoy ? yoy.value : null} label="ปีก่อน" />}
            </div>
          </div>
        )}
        {cur && trend.length > 1 && <div className="dash-hero-spark"><TrendArea points={trend} tone="light" height={70} label={'แนวโน้มมูลค่ายาคืน ' + labelOf(period)} /></div>}
      </div>

      {loading && !cur && <SkeletonList rows={5} />}
      {error && !cur && <EmptyState icon="⚠️" title="โหลดข้อมูลไม่สำเร็จ" sub="ตรวจอินเทอร์เน็ตแล้วกด “โหลดใหม่”" />}

      {cur && (
        <div className="dash-body" style={{ opacity: loading ? 0.5 : 1 }}>
          <div className="grid-2 tablet-4" style={{ marginBottom: 12 }}>
            <ExecStat label="ผู้ป่วยที่มาคืนยา (คน)" value={nf(cur.patients)} note={cur.patients ? 'เฉลี่ย ' + nf(Math.round(cur.value / cur.patients)) + ' บาท/คน' : undefined} />
            <ExecStat label="จำนวนครั้งที่คืน" value={nf(cur.count)} note={'เฉลี่ย ' + nf(cur.avg) + ' บาท/ครั้ง'} />
            <ExecStat label="ชนิดยาที่ถูกคืน" value={nf(cur.drugs)} note="ไม่นับรายการที่ยกเลิก" />
            <ExecStat label="จำนวนยารวม (คละหน่วย)" value={nf(cur.qty)} note="ดูเป็นภาพรวมเท่านั้น" />
          </div>

          {losses && (
            <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-saved-lost">
              <div className="dash-card-h"><span>{iconText('⚖️ นำกลับมาใช้ได้ เทียบกับ สูญเสีย')}</span></div>
              <div className="grid-2" style={{ gap: 8 }}>
                <div className="dash-sl dash-sl--saved"><small>{iconText('↩️ ยาคืนที่นำกลับเข้าชั้น')}</small><b>{nf(cur.value)}</b><small>บาท — ไม่ต้องเบิกใหม่</small></div>
                <div className="dash-sl dash-sl--lost"><small>{iconText('🗑 ยาเสีย + ยาหมดอายุ')}</small><b>{nf(Math.round(losses.damaged + losses.expired))}</b><small>บาท (เสีย {nf(Math.round(losses.damaged))} · หมดอายุ {nf(Math.round(losses.expired))})</small></div>
              </div>
              {(() => {
                const lost = Math.max(0, losses.damaged + losses.expired); const saved = Math.max(0, cur.value); const all = saved + lost;
                if (all <= 0) return null;
                const pct = Math.round((saved / all) * 100);
                return (
                  <div className="dash-ratio" data-testid="dash-ratio">
                    <div className="dash-ratio-bar" role="img" aria-label={'นำกลับมาใช้ได้ ' + pct + '% สูญเสีย ' + (100 - pct) + '%'}>
                      <span className="dash-ratio-saved" style={{ width: pct + '%' }} />
                      <span className="dash-ratio-lost" style={{ width: (100 - pct) + '%' }} />
                    </div>
                    <div className="dash-ratio-legend"><span><i className="dot-saved" /> นำกลับมาใช้ได้ <b>{pct}%</b></span><span><i className="dot-lost" /> สูญเสีย <b>{100 - pct}%</b></span></div>
                  </div>
                );
              })()}
              <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>มูลค่าคิดจากราคาปัจจุบันในรายการยา · ยาคืนทุกรายการถูกบันทึกกลับเข้าชั้นจ่ายยา</div>
            </div>
          )}

          {patterns && (patterns.oftenReturned.length > 0 || patterns.repeatPatients.length > 0) && (
            <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-patterns">
              <div className="dash-card-h"><span>{iconText('🔎 รูปแบบที่ควรดู')}</span></div>
              {patterns.oftenReturned.length > 0 && <>
                <div className="muted" style={{ fontSize: 12, margin: '4px 0' }}>{iconText('💊 ยาที่ถูกคืนจากผู้ป่วยหลายคน (≥ 5 คน) — อาจสั่ง/จ่ายเกินความจำเป็น')}</div>
                <ul className="dash-pat-list">{patterns.oftenReturned.map((x) => <li key={x.medId}><b>{x.name}</b> · {nf(x.patients)} ผู้ป่วย · {nf(x.times)} ครั้ง · {nf(x.value)} บาท</li>)}</ul>
              </>}
              {patterns.repeatPatients.length > 0 && <>
                {/* no HN on this executive page (patient identifiers stay on the คืนยา screen, where the per-HN history is shown to the pharmacist) */}
                <div className="muted" style={{ fontSize: 12, margin: '8px 0 4px' }}>{iconText('👤 ผู้ป่วย ')}{nf(patterns.repeatPatients.length)} รายมาคืนยาซ้ำ (≥ 3 วัน) — ดูประวัติราย HN ได้ที่หน้าคืนยา</div>
                <ul className="dash-pat-list">{patterns.repeatPatients.map((x, i) => <li key={i}>ผู้ป่วยรายที่ {i + 1} · {nf(x.visits)} วัน · {nf(x.items)} รายการ · {nf(x.value)} บาท · คืนบ่อยสุด: {x.topMed}</li>)}</ul>
              </>}
            </div>
          )}

          <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-compare">
            <div className="dash-card-h"><span>{iconText('📊 เปรียบเทียบ')}</span></div>
            <table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse' }}>
              <thead><tr className="muted" style={{ textAlign: 'right', fontSize: 11 }}><th style={{ textAlign: 'left', fontWeight: 600 }}>ช่วง</th><th style={{ fontWeight: 600 }}>ครั้ง</th><th style={{ fontWeight: 600 }}>มูลค่า (บาท)</th></tr></thead>
              <tbody>
                <tr style={{ fontWeight: 800 }}><td>{shortLabelOf(period)}</td><td style={{ textAlign: 'right' }}>{nf(cur.count)}</td><td style={{ textAlign: 'right' }}>{nf(cur.value)}</td></tr>
                <tr><td>{shortLabelOf(prevP)} ({prevEnd ? 'ถึง ' + dayMonth(prevEnd) : 'ก่อนหน้า'})</td><td style={{ textAlign: 'right' }}>{prev ? nf(prev.count) : '–'}</td><td style={{ textAlign: 'right' }}>{prev ? nf(prev.value) : '–'}</td></tr>
                {yoyP && <tr><td>{shortLabelOf(yoyP)} ({yoyEnd ? 'ถึง ' + dayMonth(yoyEnd) : 'ปีก่อน'})</td><td style={{ textAlign: 'right' }}>{yoy ? nf(yoy.count) : '–'}</td><td style={{ textAlign: 'right' }}>{yoy ? nf(yoy.value) : '–'}</td></tr>}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8 }}>
              <Delta cur={cur.value} prev={prev && prev.value > 0 ? prev.value : null} label="มูลค่า เทียบช่วงก่อนหน้า" />
              {yoyP && <Delta cur={cur.value} prev={yoy && yoy.value > 0 ? yoy.value : null} label="เทียบปีก่อน" />}
            </div>
            {prevEnd && <div className="muted" data-testid="dash-same-point" style={{ fontSize: 11.5, marginTop: 6 }}>ช่วงนี้ยังไม่จบ จึงเทียบกับช่วงก่อนในจำนวนวันเท่ากัน{prevWhole != null ? ' (ทั้งช่วงก่อนหน้า ' + nf(prevWhole) + ' บาท)' : ''}</div>}
          </div>

          {cur.count > 0 && (
            <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-rate">
              <div className="dash-card-h"><span>{iconText('📐 อัตราการคืนเทียบกับยาที่จ่าย')}</span></div>
              <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 8 }}>ยาที่จ่ายเยอะย่อมคืนเยอะ — อัตราบอกว่ายาตัวไหนคืนมากกว่าที่ปริมาณการจ่ายอธิบาย (คืน ÷ จ่าย จากยอดตัดจ่ายรายวันของ HOSxP)</div>
              {!rates ? (
                <div className="muted" style={{ fontSize: 12.5 }}>กำลังโหลดข้อมูลยอดจ่าย…</div>
              ) : rates.coveredMonths.length === 0 || rates.overall == null ? (
                <div style={{ fontSize: 12.5, lineHeight: 1.7, color: 'var(--amber-ink)' }} data-testid="dash-rate-empty">
                  {dispensedFailed ? 'โหลดข้อมูลยอดจ่ายไม่สำเร็จ — กด “โหลดใหม่”' : 'ยังไม่มีสรุปยอดจ่ายรายเดือนที่ครบของช่วงนี้ — ระบบคำนวณให้อัตโนมัติทุกคืน (เดือนที่กำลังดำเนินอยู่ต้องรอให้ข้อมูลครบก่อน) ส่วนเดือนเก่าให้ผู้ดูแลระบบรันงาน “Dispensed Monthly Summary” ย้อนหลัง'}
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 26, fontWeight: 800, color: 'var(--green)' }} data-testid="dash-rate-overall">{pctText(rates.overall)}</span>
                    <span className="muted" style={{ fontSize: 12 }}>ของมูลค่ายาที่จ่าย ({nf(rates.returnedValue)} ÷ {nf(rates.dispensedValue)} บาท)</span>
                  </div>
                  {prevRates && prevRates.overall != null && (
                    <div style={{ fontSize: 11.5, fontWeight: 700, marginTop: 2, color: rates.overall >= prevRates.overall ? 'var(--red)' : 'var(--green)' }}>
                      {rates.overall >= prevRates.overall ? '▲' : '▼'} {Math.abs((rates.overall - prevRates.overall) * 100).toFixed(1)} จุด <span className="muted" style={{ fontWeight: 500 }}>เทียบช่วงก่อนหน้า ({pctText(prevRates.overall)})</span>
                    </div>
                  )}
                  {rates.skippedMonths.length > 0 && (
                    <div style={{ fontSize: 11.5, marginTop: 6, color: 'var(--amber-ink)' }} data-testid="dash-rate-partial">{iconText('⚠ ใช้ข้อมูล ')}{rates.coveredMonths.length} จาก {rates.periodMonths.length} เดือน ({rates.coveredMonths.map((m) => monthShortTh(m)).join(', ')}) — เดือนที่ยอดจ่ายยังไม่ครบ/ยังไม่มีข้อมูลถูกตัดออก ทั้งยาคืนและยาที่จ่าย</div>
                  )}
                  {rates.drugs.length > 0 && (
                    <div style={{ marginTop: 12 }} data-testid="dash-rate-drugs">
                      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>ยาที่อัตราคืนสูงสุด</div>
                      {rates.drugs.slice(0, 8).map((d) => (
                        <BarRow key={d.medId} label={d.name + (d.flagged ? '  ⚠' : '')} value={pctText(d.rate)} share={Math.min(100, d.rate * 100 * 4)} color={d.flagged ? '#C62828' : '#0a8f8b'} sub={`คืน ${nf(d.returned)} จาก ${nf(d.dispensed)} ${d.unit} · ${nf(d.returns)} ครั้ง${d.flagged ? ' · สูงกว่าค่าเฉลี่ยอย่างน้อย 2 เท่า' : ''}`} />
                      ))}
                    </div>
                  )}
                  {rates.categories.length > 0 && (
                    <div style={{ marginTop: 8 }} data-testid="dash-rate-cats">
                      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>แยกตามหมวดยา (ตามมูลค่า)</div>
                      {rates.categories.slice(0, 5).map((c) => (
                        <div key={c.key} style={{ display: 'flex', gap: 8, fontSize: 12.5, padding: '3px 0' }}>
                          <span style={{ flex: 1 }}>{categoryLabel(c.key)}</span>
                          <span style={{ fontWeight: 800 }}>{pctText(c.rate)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="muted" style={{ fontSize: 11, lineHeight: 1.6, marginTop: 8 }}>จัดอันดับเฉพาะยาที่จ่ายตั้งแต่ {MIN_DISPENSED_QTY} หน่วยขึ้นไปและมีการคืน · ปริมาณจ่ายเป็นค่าประมาณ (แบ่งตามวันที่ไฟล์ HOSxP ครอบคลุม) · ไม่หักรายการตัดยอดที่ยกเลิก</div>
                </>
              )}
            </div>
          )}

          {cur.count === 0 ? (
            <EmptyState icon="↩️" title="ช่วงนี้ไม่มีรายการคืนยา" sub="เลือกช่วงเวลาอื่นจากรายการด้านบน" />
          ) : (
            <>
              <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-trend">
                <div className="dash-card-h"><span>{iconText('📈 แนวโน้มมูลค่ายาคืน (บาท)')}</span><small>{period.kind === 'month' ? 'รายวัน' : 'รายเดือน'}</small></div>
                {period.kind === 'month'
                  ? (trend.length > 1 ? <TrendArea points={trend} label={'มูลค่ายาคืนรายวัน ' + labelOf(period)} /> : <div className="muted" style={{ fontSize: 12 }}>ข้อมูลยังไม่พอวาดแนวโน้ม</div>)
                  : <Columns data={series} />}
              </div>

              {busiest && (
                <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-weekday">
                  <div className="dash-card-h"><span>{iconText('📅 วันที่มีการคืนยามากที่สุด')}</span><small>จำนวนครั้ง</small></div>
                  <div style={{ fontSize: 12.5, marginBottom: 8 }}>วัน<b>{WEEKDAYS_TH[busiest.dow]}</b> มีการคืนมากที่สุด ({nf(busiest.count)} ครั้ง) — ใช้วางกำลังคนที่จุดรับคืนยา</div>
                  <WeekdayBars days={weekdays} />
                </div>
              )}

              <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-cats">
                <div className="dash-card-h"><span>{iconText('🗂️ แยกตามหมวดยา')}</span></div>
                {cur.byCategory.slice(0, 8).map((g, i) => <BarRow key={g.key} label={g.label} value={nf(g.value)} share={(Math.max(0, g.value) / catTotal) * 100} color={PALETTE[Math.min(i, PALETTE.length - 1)] as string} sub={`${nf(g.count)} ครั้ง · ${Math.round((Math.max(0, g.value) / catTotal) * 100)}% ของมูลค่า`} />)}
                {cur.byCategory.length > 8 && <div className="muted" style={{ fontSize: 11.5 }}>…และอีก {cur.byCategory.length - 8} หมวด</div>}
              </div>

              <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-reasons">
                <div className="dash-card-h"><span>{iconText('🧩 แยกตามเหตุผลการคืน')}</span><small>สัดส่วนมูลค่า</small></div>
                <div className="dash-donut-wrap">
                  <Donut
                    items={cur.byReason.map((g, i) => ({ key: g.key, value: g.value, color: PALETTE[Math.min(i, PALETTE.length - 1)] as string }))}
                    center={nf(cur.byReason.length)} sub="กลุ่มเหตุผล"
                    label={'สัดส่วนมูลค่าตามเหตุผล: ' + cur.byReason.map((g) => g.label + ' ' + Math.round((Math.max(0, g.value) / reasonTotal) * 100) + '%').join(', ')}
                  />
                  <ul className="dash-legend">
                    {cur.byReason.map((g, i) => (
                      <li key={g.key}>
                        <i style={{ background: PALETTE[Math.min(i, PALETTE.length - 1)] }} />
                        <span className="dash-legend-l">{g.icon ? g.icon + ' ' : ''}{g.label}<small>{nf(g.count)} ครั้ง{g.children?.[0] ? ' · มาก: ' + g.children[0].label : ''}</small></span>
                        <span className="dash-legend-v"><b>{nf(g.value)}</b><small>{Math.round((Math.max(0, g.value) / reasonTotal) * 100)}%</small></span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-meds">
                <div className="dash-card-h"><span>{iconText('🏆 ยาที่คืนมูลค่าสูงสุด 10 อันดับ')}</span></div>
                {cur.topMeds.map((m, i) => <BarRow key={m.name + i} label={`${i + 1}. ${m.name}`} value={nf(m.value)} share={(Math.max(0, m.value) / maxMed) * 100} color="#0a8f8b" sub={`${nf(m.count)} ครั้ง · ${nf(m.qty)} ${m.unit}`} />)}
              </div>

              <div className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-insights">
                <div className="dash-card-h"><span>{iconText('💡 ข้อสังเกต')}</span></div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.8 }}>{insights.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            </>
          )}
          <div className="muted" style={{ fontSize: 11, lineHeight: 1.6, marginBottom: 12 }}>
            ที่มา: รายการ “คืนยา” ในแอป (ไม่รวมรายการที่ยกเลิก) · ปีงบประมาณไทย 1 ต.ค. – 30 ก.ย. · ไม่แสดงข้อมูลระบุตัวผู้ป่วย · อ่านข้อมูล {nf(records?.length ?? 0)} รายการ
          </div>
        </div>
      )}

      <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        <button type="button" className="btn-primary" data-testid="dash-print" onClick={() => window.print()} style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 700 }}>{iconText('🖨 พิมพ์ / บันทึกเป็น PDF')}</button>
        <button type="button" className="btn-outline" data-testid="dash-copy" onClick={() => void copyLink()} style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>{iconText('🔗 คัดลอกลิงก์แดชบอร์ด')}</button>
        <button type="button" className="btn-outline" data-testid="dash-reload" disabled={loading} onClick={() => { cache.clear(); dispensedCache.clear(); setReload((n) => n + 1); }} style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>{loading ? 'กำลังโหลด…' : '↻ โหลดใหม่'}</button>
      </div>
    </div>
  );
}

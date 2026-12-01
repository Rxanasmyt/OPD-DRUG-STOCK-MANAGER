// "📊 แดชบอร์ดคืนยา (ผู้บริหาร)": month / quarter / Thai fiscal-year summary of the returns report for presenting to the director and heads.
// One fetch covers the period + the previous period + the same period last year (see fetchSpan); everything else is computed in utils/returnsDashboard.ts.
// No patient identifiers (HN) are shown anywhere on this page. Opens from a login-protected link: ?r=dash&k=month|quarter|fy&p=<period key>.
import { useEffect, useMemo, useState } from 'react';
import type { DrugReturnRecord } from '../../types';
import { nf, isoDate, thDate } from '../../utils/format';
import { EmptyState } from '../../components/EmptyState';
import { SkeletonList } from '../../components/Skeleton';
import { chip, ExecStat } from './shared';
import { takeDashDeepLink } from '../../utils/deepLink';
import {
  defaultPeriod, fetchSpan, insightsOf, labelOf, listPeriods, monthShortTh, pctChange, periodKey, previousPeriod, rangeOf, shortLabelOf, summarize, yearAgoPeriod,
  type Period, type PeriodKind, type PeriodSummary,
} from '../../utils/returnsDashboard';

const KINDS: [PeriodKind, string][] = [['month', 'รายเดือน'], ['quarter', 'รายไตรมาส'], ['fy', 'ปีงบประมาณ']];
const PALETTE = ['#02B0AE', '#7C4DFF', '#FF7043', '#FFB300', '#EC407A', '#26A69A', '#5C6BC0', '#90A4AE'];
const cache = new Map<string, DrugReturnRecord[]>();
/** test hook */
export const clearDashboardCache = () => cache.clear();

export const dashboardLink = (p: Period): string => `${window.location.origin}${import.meta.env.BASE_URL}?r=dash&k=${p.kind}&p=${p.key}`;

function Delta({ cur, prev, label }: { cur: number; prev: number | null; label: string }) {
  if (prev == null) return <span className="muted" style={{ fontSize: 11.5 }}>{label}: ไม่มีข้อมูลเทียบ</span>;
  const d = pctChange(cur, prev);
  if (d == null) return <span className="muted" style={{ fontSize: 11.5 }}>{label}: ไม่มีข้อมูลเทียบ</span>;
  const up = d >= 0;
  return <span style={{ fontSize: 11.5, fontWeight: 700, color: up ? 'var(--red)' : 'var(--green)' }}>{up ? '▲' : '▼'} {Math.abs(d)}% <span className="muted" style={{ fontWeight: 500 }}>{label}</span></span>;
}

function Columns({ data, color = '#4527A0' }: { data: { label: string; value: number }[]; color?: string }) {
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
            <rect x={x} y={H - padB - h} width={bw} height={h} rx={3} fill={color} opacity={d.value === max ? 1 : 0.55} />
            {data.length <= 12 && d.value > 0 && <text x={x + bw / 2} y={H - padB - h - 4} fontSize={8.5} textAnchor="middle" fill="currentColor">{nf(d.value)}</text>}
            <text x={x + bw / 2} y={H - 12} fontSize={8.5} textAnchor="middle" fill="currentColor" opacity={0.7}>{d.label}</text>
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
      <div style={{ height: 6, borderRadius: 3, background: 'var(--border-soft)', marginTop: 4 }}><div style={{ width: Math.max(2, Math.min(100, share)) + '%', height: 6, borderRadius: 3, background: color }} /></div>
    </div>
  );
}

export function ReturnsDashboardTab({ fetchRecords, toast, nowMs = Date.now() }: { fetchRecords: (from: string, to: string) => Promise<DrugReturnRecord[]>; toast: (t: string) => void; nowMs?: number }) {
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

  const prevP = useMemo(() => previousPeriod(period), [period]);
  const yoyP = useMemo(() => yearAgoPeriod(period), [period]);
  const cur = useMemo<PeriodSummary | null>(() => (records ? summarize(records, period) : null), [records, period]);
  const prev = useMemo(() => (records ? summarize(records, prevP) : null), [records, prevP]);
  const yoy = useMemo(() => (records && yoyP ? summarize(records, yoyP) : null), [records, yoyP]);
  const insights = useMemo(() => (cur ? insightsOf(cur, prev, yoy, period) : []), [cur, prev, yoy, period]);

  const range = rangeOf(period);
  const today = isoDate(nowMs);
  const partial = range.to > today;
  const options = useMemo(() => listPeriods(period.kind, nowYm), [period.kind, nowYm]);
  const copyLink = async () => { try { await navigator.clipboard.writeText(dashboardLink(period)); toast('คัดลอกลิงก์แล้ว — ผู้เปิดต้องล็อกอินแอปก่อน'); } catch { toast('คัดลอกไม่ได้ — คัดลอกลิงก์จากแถบที่อยู่ของเบราว์เซอร์'); } };
  const catTotal = cur ? Math.max(1, cur.byCategory.reduce((s, g) => s + Math.max(0, g.value), 0)) : 1;
  const maxMed = cur ? Math.max(1, ...cur.topMeds.map((m) => Math.max(0, m.value))) : 1;
  const series = cur ? cur.byMonth.map((m) => ({ label: monthShortTh(m.month).split(' ')[0] as string, value: m.value })) : [];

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

      <div className="card" style={{ padding: 14, marginBottom: 12, background: 'linear-gradient(135deg,#4527A0,#7E57C2)', color: '#fff', border: 0 }}>
        <div style={{ fontSize: 11.5, opacity: 0.85, fontWeight: 600 }}>แดชบอร์ดยาคืน · งานเภสัชกรรม รพ.กรงปินัง</div>
        <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }} data-testid="dash-title">{labelOf(period)}</div>
        <div style={{ fontSize: 11.5, opacity: 0.85, marginTop: 2 }}>ข้อมูล {thDate(Date.parse(range.from + 'T00:00:00+07:00'))} – {thDate(Date.parse((partial ? today : range.to) + 'T00:00:00+07:00'))}{partial ? ' (ช่วงนี้ยังไม่สิ้นสุด — เป็นข้อมูลถึงวันนี้)' : ''}</div>
      </div>

      {loading && !cur && <SkeletonList rows={5} />}
      {error && !cur && <EmptyState icon="⚠️" title="โหลดข้อมูลไม่สำเร็จ" sub="ตรวจอินเทอร์เน็ตแล้วกด “โหลดใหม่”" />}

      {cur && (
        <div style={{ opacity: loading ? 0.5 : 1 }}>
          <div className="grid-2 tablet-4" style={{ marginBottom: 12 }}>
            <ExecStat label="มูลค่ายาคืนรวม (บาท)" value={nf(cur.value)} />
            <ExecStat label="จำนวนครั้งที่คืน" value={nf(cur.count)} note={'เฉลี่ย ' + nf(cur.avg) + ' บาท/ครั้ง'} />
            <ExecStat label="ชนิดยาที่ถูกคืน" value={nf(cur.drugs)} note="ไม่นับรายการที่ยกเลิก" />
            <ExecStat label="จำนวนยารวม (คละหน่วย)" value={nf(cur.qty)} note="ดูเป็นภาพรวมเท่านั้น" />
          </div>

          <div className="card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-compare">
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>เปรียบเทียบ</div>
            <table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse' }}>
              <thead><tr className="muted" style={{ textAlign: 'right', fontSize: 11 }}><th style={{ textAlign: 'left', fontWeight: 600 }}>ช่วง</th><th style={{ fontWeight: 600 }}>ครั้ง</th><th style={{ fontWeight: 600 }}>มูลค่า (บาท)</th></tr></thead>
              <tbody>
                <tr style={{ fontWeight: 800 }}><td>{shortLabelOf(period)}</td><td style={{ textAlign: 'right' }}>{nf(cur.count)}</td><td style={{ textAlign: 'right' }}>{nf(cur.value)}</td></tr>
                <tr><td>{shortLabelOf(prevP)} (ก่อนหน้า)</td><td style={{ textAlign: 'right' }}>{prev ? nf(prev.count) : '–'}</td><td style={{ textAlign: 'right' }}>{prev ? nf(prev.value) : '–'}</td></tr>
                {yoyP && <tr><td>{shortLabelOf(yoyP)} (ปีก่อน)</td><td style={{ textAlign: 'right' }}>{yoy ? nf(yoy.count) : '–'}</td><td style={{ textAlign: 'right' }}>{yoy ? nf(yoy.value) : '–'}</td></tr>}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8 }}>
              <Delta cur={cur.value} prev={prev && prev.value > 0 ? prev.value : null} label="มูลค่า เทียบช่วงก่อนหน้า" />
              {yoyP && <Delta cur={cur.value} prev={yoy && yoy.value > 0 ? yoy.value : null} label="เทียบปีก่อน" />}
            </div>
          </div>

          {cur.count === 0 ? (
            <EmptyState icon="↩️" title="ช่วงนี้ไม่มีรายการคืนยา" sub="เลือกช่วงเวลาอื่นจากรายการด้านบน" />
          ) : (
            <>
              {period.kind !== 'month' && (
                <div className="card" style={{ padding: 13, marginBottom: 12 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>มูลค่ายาคืนรายเดือน (บาท)</div>
                  <Columns data={series} />
                </div>
              )}

              <div className="card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-cats">
                <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>แยกตามหมวดยา</div>
                {cur.byCategory.slice(0, 8).map((g, i) => <BarRow key={g.key} label={g.label} value={nf(g.value)} share={(Math.max(0, g.value) / catTotal) * 100} color={PALETTE[Math.min(i, PALETTE.length - 1)] as string} sub={`${nf(g.count)} ครั้ง · ${Math.round((Math.max(0, g.value) / catTotal) * 100)}% ของมูลค่า`} />)}
                {cur.byCategory.length > 8 && <div className="muted" style={{ fontSize: 11.5 }}>…และอีก {cur.byCategory.length - 8} หมวด</div>}
              </div>

              <div className="card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-reasons">
                <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>แยกตามเหตุผลการคืน</div>
                {cur.byReason.map((g, i) => <BarRow key={g.key} label={`${g.icon ? g.icon + ' ' : ''}${g.label}`} value={nf(g.value)} share={(Math.max(0, g.value) / Math.max(1, cur.byReason.reduce((s, x) => s + Math.max(0, x.value), 0))) * 100} color={PALETTE[Math.min(i, PALETTE.length - 1)] as string} sub={`${nf(g.count)} ครั้ง${g.children?.[0] ? ' · มาก: ' + g.children[0].label : ''}`} />)}
              </div>

              <div className="card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-meds">
                <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>ยาที่คืนมูลค่าสูงสุด 10 อันดับ</div>
                {cur.topMeds.map((m, i) => <BarRow key={m.name + i} label={`${i + 1}. ${m.name}`} value={nf(m.value)} share={(Math.max(0, m.value) / maxMed) * 100} color="#7E57C2" sub={`${nf(m.count)} ครั้ง · ${nf(m.qty)} ${m.unit}`} />)}
              </div>

              <div className="card" style={{ padding: 13, marginBottom: 12 }} data-testid="dash-insights">
                <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>ข้อสังเกต</div>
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
        <button type="button" className="btn-primary" data-testid="dash-print" onClick={() => window.print()} style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 700 }}>🖨 พิมพ์ / บันทึกเป็น PDF</button>
        <button type="button" className="btn-outline" data-testid="dash-copy" onClick={() => void copyLink()} style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>🔗 คัดลอกลิงก์แดชบอร์ด</button>
        <button type="button" className="btn-outline" data-testid="dash-reload" disabled={loading} onClick={() => { cache.clear(); setReload((n) => n + 1); }} style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>{loading ? 'กำลังโหลด…' : '↻ โหลดใหม่'}</button>
      </div>
    </div>
  );
}

import { nf, thDate, fiscalYearStartIso, isoDate } from '../../utils/format';
import type { DrugReturnRecord } from '../../types';
import { liveReturnRecords } from '../../utils/returnReasons';
import { categoryLabel } from '../../data/categories';
import { EmptyState } from '../../components/EmptyState';
import { SkeletonList } from '../../components/Skeleton';
import { chip, ExecStat } from './shared';
import { useState } from 'react';
import { markReturnsMonthSeen } from '../../utils/deepLink';
import { groupReturns, monthRange, previousMonth, type ReturnGroup, type ReturnsView } from '../../utils/returnsSummary';

const MONTHLY_WORKFLOW_URL = 'https://github.com/Rxanasmyt/OPD-DRUG-STOCK-MANAGER/actions/workflows/monthly-returns-report.yml';

/** Admin helper: the app is a static site with no server and the MOPH Notify keys are GitHub secrets, so "send to LINE" = open the
 * "Monthly Returns Report (LINE)" workflow page and press Run workflow there (month typed in, target_time left empty = send now). */
export function SendToLineCard({ month }: { month: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(month); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the month is shown on screen */ }
  };
  return (
    <div className="card" style={{ padding: 13, marginBottom: 14 }} data-testid="send-line-card">
      <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>📨 ส่งรายงานคืนยาเดือน {month} เข้ากลุ่ม LINE (Admin)</div>
      <div className="muted" style={{ fontSize: 12, lineHeight: 1.7, marginBottom: 10 }}>
        ระบบส่งอัตโนมัติวันทำการแรกของเดือนอยู่แล้ว — ถ้าต้องการส่งซ้ำหรือส่งเดือนอื่น: กดปุ่มด้านล่างเพื่อเปิด GitHub → กด <b>Run workflow</b> → ช่อง “เดือนที่รายงาน” พิมพ์ <b>{month}</b> →
        ปล่อยช่อง “เวลาเป้าหมาย HH:MM” ว่างไว้ → กด <b>Run workflow</b> สีเขียว (ถ้าติ๊ก “ทดสอบ” จะไม่ส่งเข้ากลุ่ม) ต้องมีสิทธิ์ในโปรเจกต์ GitHub นี้
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <a href={MONTHLY_WORKFLOW_URL} target="_blank" rel="noopener noreferrer" className="btn-primary" data-testid="send-line-open" style={{ minHeight: 44, padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>เปิดหน้าส่งรายงาน (GitHub) ↗</a>
        <button type="button" onClick={() => void copy()} className="btn-outline" style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>{copied ? '✓ คัดลอกแล้ว' : 'คัดลอกเดือน ' + month}</button>
      </div>
    </div>
  );
}

export function ReturnsTab({
  rtnFrom, setRtnFrom, rtnTo, setRtnTo, rtnRecords, rtnLoading, rtnLoaded, loadReturns,
  rtnTotalValue, rtnTotalQty, exportDrugReturnsCsv, rtnView, setRtnView, canSendLine = false,
}: {
  rtnFrom: string;
  setRtnFrom: (v: string) => void;
  rtnTo: string;
  setRtnTo: (v: string) => void;
  rtnRecords: DrugReturnRecord[];
  rtnLoading: boolean;
  rtnLoaded: boolean;
  loadReturns: (range?: { from: string; to: string }) => void;
  rtnTotalValue: number;
  rtnTotalQty: number;
  exportDrugReturnsCsv: (records: DrugReturnRecord[]) => Promise<void>;
  rtnView: ReturnsView;
  setRtnView: (v: ReturnsView) => void;
  /** Admin only: show the "send this month's report to the LINE group" helper (the app has no server, so it opens the GitHub workflow). */
  canSendLine?: boolean;
}) {
  // The month the send card talks about: the selected range when it is exactly one calendar month, else last month (what the monthly job reports).
  const sendMonth = rtnFrom.slice(0, 7) === rtnTo.slice(0, 7) && /^\d{4}-\d{2}$/.test(rtnFrom.slice(0, 7)) ? rtnFrom.slice(0, 7) : previousMonth();
  return (
    <>
      <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, padding: '0 2px', marginBottom: 11 }}>
        รวมทุกครั้งที่บันทึก "คืนยา" จากหน้าปรับยอด — วันที่คือวันที่บันทึกรับคืนจริง (ไม่ใช่วันที่ผู้ป่วยมา),
        มูลค่าและหมวดยาคำนวณอัตโนมัติจากตัวยา ณ เวลาที่บันทึก เลือกช่วงวันที่แล้วกด "ดึงรายงาน"
      </div>
      <div className="grid-2" style={{ gap: 8, marginBottom: 10 }}>
        <label>
          <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>จากวันที่</span>
          <input type="date" value={rtnFrom} onChange={(e) => setRtnFrom(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 15, minHeight: 40 }} />
        </label>
        <label>
          <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>ถึงวันที่</span>
          <input type="date" value={rtnTo} onChange={(e) => setRtnTo(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 15, minHeight: 40 }} />
        </label>
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        <button className="chip" style={chip(false)} onClick={() => { setRtnFrom(isoDate(Date.now()).slice(0, 8) + '01'); setRtnTo(isoDate(Date.now())); }}>เดือนนี้</button>
        <button className="chip" style={chip(false)} data-testid="rtn-last-month" onClick={() => { const pm = previousMonth(); const r = monthRange(pm); setRtnFrom(r.from); setRtnTo(r.to); loadReturns(r); markReturnsMonthSeen(pm); }}>เดือนที่แล้ว</button>
        <button className="chip" style={chip(false)} onClick={() => { setRtnFrom(fiscalYearStartIso(Date.now())); setRtnTo(isoDate(Date.now())); }}>ปีงบประมาณนี้</button>
        <button onClick={() => loadReturns()} disabled={rtnLoading || rtnFrom > rtnTo} className="btn-primary" style={{ marginLeft: 'auto', padding: '9px 16px', borderRadius: 9, fontSize: 12.5, fontWeight: 700, minHeight: 38, opacity: rtnLoading || rtnFrom > rtnTo ? 0.6 : 1 }}>
          {rtnLoading ? 'กำลังโหลด…' : 'ดึงรายงาน'}
        </button>
      </div>
      {rtnFrom > rtnTo && <div style={{ fontSize: 12, color: 'var(--red)', marginBottom: 10 }}>"จากวันที่" ต้องไม่มากกว่า "ถึงวันที่"</div>}

      {canSendLine && <SendToLineCard month={sendMonth} />}

      {rtnLoading && !rtnLoaded && <SkeletonList rows={6} />}

      {rtnLoaded && !rtnLoading && rtnRecords.length === 0 && (
        <EmptyState icon="↩️" title="ยังไม่มีข้อมูลคืนยาในช่วงนี้" sub="ข้อมูลนี้มาจากการบันทึก “คืนยา” ในหน้าปรับยอดเท่านั้น" />
      )}

      {rtnRecords.length > 0 && (
        <div style={{ opacity: rtnLoading ? 0.45 : 1, pointerEvents: rtnLoading ? 'none' : undefined, transition: 'opacity .15s var(--ease-out)' }}>
          <button
            onClick={() => exportDrugReturnsCsv(rtnRecords)}
            className="btn-outline"
            style={{ width: '100%', padding: 12, borderRadius: 11, fontSize: 13, fontWeight: 600, minHeight: 44, marginBottom: 14 }}
          >
            ↓ Export CSV — {nf(rtnRecords.length)} รายการ
          </button>

          <div className="grid-2 tablet-4 stagger" style={{ marginBottom: 16 }}>
            <ExecStat label="มูลค่ายาคืนรวมช่วงนี้" value={nf(rtnTotalValue) + ' บาท'} />
            <ExecStat label="จำนวนรวม (คละหน่วย)" value={nf(rtnTotalQty)} note="รวมหน่วยต่างกันของยาคนละตัว ดูเป็นภาพรวมเท่านั้น" />
            <ExecStat label="จำนวนครั้งที่บันทึกคืนยา" value={nf(liveReturnRecords(rtnRecords).length)} note="ไม่นับรายการที่ยกเลิกแล้ว" />
            <ExecStat label="จำนวน HN ที่เกี่ยวข้อง" value={nf(new Set(liveReturnRecords(rtnRecords).map((r) => r.hn)).size)} />
          </div>

          <div role="tablist" aria-label="มุมมองรายงานคืนยา" style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
            {([['all', '📋 ทุกหมวด (รายการ)'], ['cat', '🗂 แยกตามหมวดหมู่ยา'], ['reason', '💬 แยกตามเหตุผลการคืน']] as const).map(([v, label]) => (
              <button key={v} role="tab" aria-selected={rtnView === v} data-testid={'rtn-view-' + v} className="chip" style={chip(rtnView === v)} onClick={() => setRtnView(v)}>{label}</button>
            ))}
          </div>

          {rtnView !== 'all' && <GroupedReturns records={rtnRecords} by={rtnView} />}

          {rtnView === 'all' && <div className="card stagger" style={{ overflow: 'hidden' }}>
            <div style={{ display: 'flex', padding: '9px 13px', background: 'var(--bg-subtle)', fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
              <span style={{ width: 58, flex: 'none' }}>วันที่</span>
              <span style={{ width: 62, flex: 'none' }}>HN</span>
              <span style={{ flex: 1 }}>ยา / หมวด</span>
              <span style={{ width: 70, textAlign: 'right', flex: 'none' }}>จำนวน</span>
              <span style={{ width: 70, textAlign: 'right', flex: 'none' }}>มูลค่า</span>
            </div>
            {rtnRecords.slice().reverse().map((r, i) => (
              <div key={r.ts + '_' + i} style={{ display: 'flex', padding: '9px 13px', borderBottom: '1px solid var(--border-soft)', fontSize: 12.5, alignItems: 'center' }}>
                <span style={{ width: 58, flex: 'none', fontSize: 11 }}>{thDate(r.ts)}</span>
                <span style={{ width: 62, flex: 'none', fontSize: 11.5, fontWeight: 600 }}>{r.hn}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--ink)' }}>{r.medName}</div>
                  <div className="muted" style={{ fontSize: 10.5 }}>
                    {categoryLabel(r.category)}
                    {/* Real-world request: "ยังไม่มีข้อมูลเหตุผลในการคืนยา" — a returns doc
                        written before DrugReturnRecord.reason existed has none at runtime
                        despite the type now requiring it; skip the line entirely rather
                        than show a bare "—" that reads as a data-entry mistake on a real,
                        simply-older record. */}
                    {r.reason && <> · {r.reason}</>}
                  </div>
                </span>
                <span style={{ width: 70, textAlign: 'right', flex: 'none' }}>{nf(r.qty)} {r.unit}</span>
                <span style={{ width: 70, textAlign: 'right', flex: 'none', fontWeight: 600 }}>{nf(Math.round(r.value))}</span>
              </div>
            ))}
          </div>}
        </div>
      )}
    </>
  );
}

// Tap a group to see its returns. Bars are each group's share of the period's total value.
function GroupedReturns({ records, by }: { records: DrugReturnRecord[]; by: 'cat' | 'reason' }) {
  const groups = groupReturns(records, by);
  const [open, setOpen] = useState<string | null>(null);
  const maxValue = Math.max(1, ...groups.map((g) => g.value));
  if (!groups.length) return null;
  return (
    <div className="card stagger" style={{ overflow: 'hidden' }} data-testid={'rtn-groups-' + by}>
      {groups.map((g: ReturnGroup) => {
        const isOpen = open === g.key;
        return (
          <div key={g.key} style={{ borderBottom: '1px solid var(--border-soft)' }}>
            <button
              type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.key)}
              style={{ width: '100%', textAlign: 'left', padding: '12px 13px', background: 'transparent', border: 0, minHeight: 52, display: 'block' }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 13.5 }}>{g.icon ? g.icon + ' ' : ''}{g.label}</span>
                <span style={{ fontWeight: 800, fontSize: 13.5 }}>{nf(g.value)} บาท</span>
                <span aria-hidden style={{ color: 'var(--muted)', fontSize: 11 }}>{isOpen ? '▲' : '▼'}</span>
              </div>
              <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{nf(g.count)} ครั้ง · {nf(g.qty)} หน่วย (คละ)</div>
              <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-subtle)', marginTop: 7, overflow: 'hidden' }}>
                <div style={{ width: Math.max(2, Math.round((Math.max(0, g.value) / maxValue) * 100)) + '%', height: '100%', background: 'var(--grad-brand, var(--green))', borderRadius: 3 }} />
              </div>
            </button>
            {isOpen && (
              <div style={{ background: 'var(--bg-subtle)', padding: '4px 13px 10px' }}>
                {g.children && g.children.length > 0 && (
                  <div style={{ padding: '6px 0 8px', fontSize: 11.5 }}>
                    {g.children.map((c) => (
                      <div key={c.label} style={{ display: 'flex', gap: 8, padding: '2px 0' }}>
                        <span style={{ flex: 1 }}>{c.label}</span><span className="muted">{nf(c.count)} ครั้ง</span><span style={{ width: 70, textAlign: 'right', fontWeight: 600 }}>{nf(c.value)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {g.records.map((r, i) => (
                  <div key={(r.id ?? r.ts) + '_' + i} style={{ display: 'flex', gap: 8, padding: '6px 0', borderTop: i || g.children?.length ? '1px solid var(--border-soft)' : undefined, fontSize: 12 }}>
                    <span style={{ width: 52, flex: 'none', fontSize: 11 }}>{thDate(r.ts)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.medName}</div>
                      <div className="muted" style={{ fontSize: 10.5 }}>HN {r.hn}{by === 'cat' && r.reason ? ' · ' + r.reason : ''}{by === 'reason' ? ' · ' + categoryLabel(r.category) : ''}</div>
                    </span>
                    <span style={{ textAlign: 'right', flex: 'none' }}>{nf(r.qty)} {r.unit}<div style={{ fontWeight: 600 }}>{nf(Math.round(r.value))}</div></span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

import { useState } from 'react';
import { useApp } from '../store/AppContext';
import type { ParAdjustmentRecord } from '../types';
import { usesSubstock } from '../store/selectors';
import { AUTO_PAR_BY, AUTO_PAR_DOWN, AUTO_PAR_UP } from '../utils/autoPar';
import { nf, thDate } from '../utils/format';
import { StatusDot } from './Badge';

/** "ปรับ Min/Max อัตโนมัติทุกสัปดาห์" — the switch, what the last run did, and the drugs it changed. */
export function AutoParCard() {
  const { state, updateGlobalSettings, fetchParAdjustments, toast, go, setReportTab } = useApp();
  const canEdit = state.role === 'admin', on = state.autoPar, last = state.autoParLast;
  const [rows, setRows] = useState<ParAdjustmentRecord[] | null>(null);
  const [open, setOpen] = useState(false);
  const locked = state.meds.filter((m) => m.active && m.parLocked);
  const pct = (x: number) => Math.round(x * 100) + '%';
  const model = state.parModel, check = model?.check?.shelf.n ? model.check : null, share = (b: { n: number; ok: number }) => pct(b.ok / b.n);
  const listed = open && !!last && !last.problem;
  const show = async () => {
    if (open || !last) { setOpen(false); return; }
    setOpen(true);
    if (rows) return;
    try { setRows((await fetchParAdjustments(last.at)).filter((r) => r.adjustedBy === AUTO_PAR_BY && r.adjustedAt === last.at).sort((a, b) => a.medName.localeCompare(b.medName, 'th'))); }
    catch { setOpen(false); toast('โหลดรายการไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  };
  const step = (label: string, a: number | undefined, b: number | undefined) => (a === undefined || b === undefined || a === b ? null
    : <span key={label} style={{ whiteSpace: 'nowrap' }}>{label} {nf(a)} → <b>{nf(b)}</b></span>);
  return (
    <div className="card" data-testid="auto-par" style={{ padding: 13, marginBottom: 13 }}>
      <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>ปรับ Min/Max อัตโนมัติทุกสัปดาห์</div>
      <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 8 }}>
        ทุกคืนวันอาทิตย์ (ใช้ได้เช้าวันจันทร์) ระบบปรับ Min/Max ชั้นวางและ par substock ตามการใช้จริง ปรับขึ้นเมื่อต่างตั้งแต่ {pct(AUTO_PAR_UP)} ปรับลงเมื่อต่างตั้งแต่ {pct(AUTO_PAR_DOWN)} ต่างน้อยกว่านั้นไม่แตะ ยาที่ล็อกไว้ไม่ถูกปรับ
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600 }}><StatusDot color={on ? 'var(--green)' : 'var(--muted)'}>{on ? 'เปิดอยู่' : 'ปิดอยู่'}</StatusDot></span>
        {canEdit && (
          <button type="button" role="switch" aria-checked={on} aria-label="ปรับ Min/Max อัตโนมัติทุกสัปดาห์" onClick={() => void updateGlobalSettings({ autoPar: !on })}
            style={{ width: 52, height: 30, borderRadius: 999, border: 'none', position: 'relative', background: on ? 'var(--green)' : 'var(--border)', transition: 'background .15s' }}>
            <span style={{ position: 'absolute', top: 3, left: on ? 25 : 3, width: 24, height: 24, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: '0 1px 3px rgba(0,0,0,.25)' }} />
          </button>
        )}
      </div>
      {model && check && (
        <div data-testid="par-check" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 6 }}>
          ระบบตรวจตัวเอง 4 สัปดาห์ล่าสุด: Max ชั้นพอใช้ <b>{share(check.shelf)}</b>{check.sub.n > 0 && <> · par substock พอใช้ทั้งรอบ <b>{share(check.sub)}</b></>}
          <span className="muted"> (เรียนจากไฟล์ HOSxP {nf(model.days)} วันทำการ)</span>
          <button type="button" className="btn-outline" onClick={() => { setReportTab('parsim'); go('report'); }} style={{ display: 'block', marginTop: 6, padding: '8px 12px', borderRadius: 9, fontSize: 12.5, minHeight: 44 }}>ดูผลรายสัปดาห์ ›</button>
          {check.shelf.ok < check.shelf.n * 0.9 && <div style={{ color: 'var(--amber-ink)' }}>ต่ำกว่า 90% ตรวจว่ามีไฟล์ HOSxP ขาดหรือจับคู่ชื่อยาผิดหรือไม่ ถ้ายอดใช้เพิ่มจริง ระบบเผื่อเพิ่มให้เองทุกคืน</div>}
        </div>
      )}
      {last?.problem ? (
        <div style={{ fontSize: 12, lineHeight: 1.6, background: 'var(--amber-bg)', color: 'var(--amber-ink)', borderRadius: 10, padding: '9px 11px' }}>
          สัปดาห์นี้ยังไม่ปรับ: {last.problem} ข้อมูลไม่ครบจะทำให้ Max ต่ำเกินจริง ตัดยอดให้ครบแล้วระบบจะปรับให้เองคืนถัดไป
        </div>
      ) : last ? (
        <div style={{ fontSize: 12, lineHeight: 1.6 }}>
          ปรับล่าสุด {thDate(last.at)}: {last.changed ? <><b>{nf(last.changed)} รายการ</b> (เพิ่ม {nf(last.up)} · ลด {nf(last.down)})</> : 'ไม่มีตัวไหนต่างพอที่ต้องปรับ'}
          {last.limited > 0 && <span className="muted"> · {nf(last.limited)} รายการเปลี่ยนมาก จึงทยอยปรับ</span>}
          {last.changed > 0 && <button type="button" className="btn-outline" aria-expanded={open} onClick={() => void show()} style={{ display: 'block', marginTop: 6, padding: '8px 12px', borderRadius: 9, fontSize: 12.5, minHeight: 44 }}>{open ? 'ซ่อนรายการที่ปรับ' : 'ดูรายการที่ปรับ'}</button>}
        </div>
      ) : on ? <div className="muted" style={{ fontSize: 12 }}>ยังไม่เคยปรับ รอบแรกคืนนี้</div> : null}
      {listed && !rows && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>กำลังโหลด…</div>}
      {listed && rows && (
        <div data-testid="auto-par-rows" style={{ marginTop: 6, maxHeight: 360, overflowY: 'auto' }}>
          {rows.map((r) => {
            const m = state.meds.find((x) => x.id === r.medId);
            return (
              <div key={r.medId} style={{ padding: '7px 0', borderTop: '1px solid var(--border-soft)', fontSize: 12, lineHeight: 1.5 }}>
                <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{r.medName}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 12px' }}>{[step('Min', r.beforeMin, r.afterMin), step('Max', r.beforeFloor, r.afterFloor), !m || usesSubstock(m) ? step('par substock', r.beforeSub, r.afterSub) : null]}</div>
              </div>
            );
          })}
        </div>
      )}
      {locked.length > 0 && <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginTop: 6 }}>ล็อกไว้ {nf(locked.length)} รายการ: {locked.slice(0, 6).map((m) => m.name).join(', ')}{locked.length > 6 ? ' …' : ''} (ปลดล็อกได้ในหน้าแก้ไขยา)</div>}
    </div>
  );
}

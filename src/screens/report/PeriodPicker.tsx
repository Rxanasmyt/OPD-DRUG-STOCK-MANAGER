import { isoDate } from '../../utils/format';
import { defaultPeriod, listPeriods, periodKey, shortLabelOf, type Period, type PeriodKind } from '../../utils/returnsDashboard';
import { chip } from './shared';

const KINDS: [PeriodKind, string][] = [['month', 'รายเดือน'], ['quarter', 'รายไตรมาส'], ['fy', 'ปีงบประมาณ']];

/** Month, quarter or Thai fiscal year: the periods the hospital reports by. */
export function PeriodPicker({ period, onPick, nowMs = Date.now(), start = defaultPeriod }: { period: Period; onPick: (p: Period) => void; nowMs?: number; /** what a kind opens on */ start?: (k: PeriodKind, nowYm: string) => Period }) {
  const nowYm = isoDate(nowMs).slice(0, 7);
  return (
    <>
      <div className="no-print" style={{ display: 'flex', gap: 6, marginBottom: 10 }} role="tablist" aria-label="ช่วงเวลา">
        {KINDS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={period.kind === k} data-testid={'dash-kind-' + k} className="chip" style={{ ...chip(period.kind === k), flex: '1 1 0', minWidth: 0, padding: '9px 2px', fontSize: 12.5, whiteSpace: 'nowrap', textAlign: 'center' }} onClick={() => onPick(start(k, nowYm))}>{label}</button>
        ))}
      </div>
      <div className="no-print" style={{ marginBottom: 12 }}>
        <select aria-label="เลือกช่วงเวลา" data-testid="dash-period" value={period.key} onChange={(e) => onPick({ kind: period.kind, key: e.target.value })} style={{ width: '100%', minHeight: 44, border: '1px solid var(--border)', borderRadius: 9, padding: '8px 10px', fontSize: 14, background: 'var(--bg-card)', color: 'var(--ink)' }}>
          {listPeriods(period.kind, nowYm).map((o) => <option key={o.key} value={o.key}>{shortLabelOf(o)}{o.key === periodKey(o.kind, nowYm).key ? ' (ปัจจุบัน)' : ''}</option>)}
        </select>
      </div>
    </>
  );
}

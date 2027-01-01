// คืนยา screen: once an HN is typed, what this patient already returned in the last 30 days (real request: "ประวัติคืนของ HN เดียวกัน") —
// helps the pharmacist talk to the patient / prescriber (e.g. the same chronic drug coming back every month). Read-only, one small query per HN.
import { MedText } from './SameName';
import { useEffect, useMemo, useState } from 'react';
import { fetchDrugReturnsByHn } from '../store/repositories/returnsRepo';
import { isReversalReason, reversedIds } from '../utils/returnReasons';
import { nf, isoDate, thDate } from '../utils/format';
import type { DrugReturnRecord } from '../types';

export const HN_HISTORY_DAYS = 30;

/** Live (not cancelled) returns of the last `days` days, newest first, plus a per-drug tally. */
export function summarizeHnReturns(rows: DrugReturnRecord[], now: number, days = HN_HISTORY_DAYS) {
  const from = isoDate(now - days * 86400000);
  const cancelled = reversedIds(rows);
  const live = rows.filter((r) => !isReversalReason(r.reason) && !(r.id && cancelled.has(r.id)) && r.date >= from).sort((a, b) => b.ts - a.ts);
  const visits = new Set(live.map((r) => r.date)).size;
  const byMed = new Map<string, { name: string; unit: string; qty: number; times: number }>();
  for (const r of live) { const t = byMed.get(r.medId) ?? { name: r.medName, unit: r.unit, qty: 0, times: 0 }; t.qty += r.qty; t.times++; byMed.set(r.medId, t); }
  return { live, visits, value: live.reduce((s, r) => s + r.value, 0), repeated: [...byMed.values()].filter((t) => t.times >= 2).sort((a, b) => b.times - a.times) };
}

export function HnReturnHistory({ hn }: { hn: string }) {
  const key = hn.trim();
  const [rows, setRows] = useState<DrugReturnRecord[] | null>(null);
  useEffect(() => {
    setRows(null);
    if (key.length < 4) return;
    let alive = true;
    const t = window.setTimeout(() => { fetchDrugReturnsByHn(key).then((r) => { if (alive) setRows(r); }).catch(() => { if (alive) setRows([]); }); }, 450);
    return () => { alive = false; window.clearTimeout(t); };
  }, [key]);
  const sum = useMemo(() => (rows ? summarizeHnReturns(rows, Date.now()) : null), [rows]);
  if (!sum || sum.live.length === 0) return null;
  return (
    <details className="hn-history" data-testid="hn-history">
      <summary className="disclosure">
        🕘 HN นี้เคยคืนยา {nf(sum.visits)} ครั้งใน {HN_HISTORY_DAYS} วัน · {nf(sum.live.length)} รายการ · {nf(Math.round(sum.value))} บาท
        {sum.repeated.length > 0 && <span className="hn-history-flag"> · คืนซ้ำ {sum.repeated.map((t) => t.name.split(' ')[0]).slice(0, 2).join(', ')}</span>}
      </summary>
      <ul>
        {sum.live.slice(0, 8).map((r) => (
          <li key={r.id ?? r.ts}><b><MedText m={{ id: r.medId, name: r.medName }} /></b> {nf(r.qty)} {r.unit} · {thDate(r.ts)} · {r.reason}</li>
        ))}
      </ul>
    </details>
  );
}

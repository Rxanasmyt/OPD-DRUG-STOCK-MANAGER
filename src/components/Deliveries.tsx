import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import type { Med } from '../types';
import type { FullRow } from '../utils/goodsIn';
import type { ArchiveRow } from '../utils/txArchive';
import { compareLines, deliveredByMed, type Compared, type Delivered } from '../utils/deliveries';
import { boxSum } from '../utils/boxQty';
import { bulkOf, reqCategoryOf } from '../store/selectors';
import { mayEditReceipt } from '../utils/receiptEdit';
import { nf, thDate, thTime } from '../utils/format';

/** Stock is booked first and the requisition noted a moment later: a drug that moved within this long is not called wrong yet. */
const SETTLE_MS = 3 * 60000;
/** What only the full rows know (slip number, lot, who); a receipt never changes once saved. */
const full = new Map<string, FullRow>();
export interface Deliveries { state: 'off' | 'reading' | 'failed' | 'ready'; of: (medId: string) => Delivered | undefined; /** slip number, lot and receiver have been read: count them in */ redraw: () => void; /** the receipts against the requisition's own number; undefined while a receipt of it is on its way */ check: (medId: string) => Compared | undefined; again: () => void }

/** The receipts behind the "received so far" of every drug on the current requisitions. Read once when the list is opened; what happens on this device later is added. */
export function useDeliveries(on: boolean, since: ReadonlyMap<string, number>): Deliveries {
  const { state, rowsSince } = useApp();
  const [got, setGot] = useState<{ from: number; rows: readonly ArchiveRow[] } | null>(null), [failed, setFailed] = useState(false), [n, setN] = useState(0), [seen, setSeen] = useState(0);
  const redraw = useCallback(() => setSeen((x) => x + 1), []);
  const from = since.size ? Math.min(...since.values()) : 0;
  useEffect(() => {
    if (!on || !from || (got && got.from <= from)) return;
    let live = true; setFailed(false);
    rowsSince(from).then((r) => { if (live) setGot({ from, rows: r as readonly ArchiveRow[] }); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [on, from, n, rowsSince]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => { if (!got) return null; const have = new Set(got.rows.map((r) => r.id)); return [...got.rows, ...(state.txs.filter((t) => !have.has(t.id)) as ArchiveRow[])]; }, [got, state.txs]);
  const by = useMemo(() => (rows ? deliveredByMed(rows, state.meds, (id) => since.get(id), Date.now(), full) : null), [rows, state.meds, since, seen]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = useMemo(() => { const m = new Map<string, number>(); for (const r of rows ?? []) if (r.medId && (r.type === 'receive_from_central' || r.type === 'count') && r.ts > (m.get(r.medId) ?? 0)) m.set(r.medId, r.ts); return m; }, [rows]);
  const compared = useMemo(() => {
    const out = new Map<string, Compared>(), cats = new Map<string, { medId: string; received: number }[]>(); if (!by) return out;
    for (const m of state.meds) { const line = state.whRequested[m.id], cat = reqCategoryOf(m); if (line && cat && since.has(m.id) && Date.now() - (last.get(m.id) ?? 0) >= SETTLE_MS) cats.set(cat, [...(cats.get(cat) ?? []), { medId: m.id, received: line.received }]); }
    for (const l of cats.values()) for (const [id, c] of compareLines(l, by)) out.set(id, c);
    return out;
  }, [by, last, since, state.meds, state.whRequested]);
  return {
    state: !on ? 'off' : by ? 'ready' : failed ? 'failed' : 'reading', of: (id) => by?.get(id), redraw,
    check: (id) => compared.get(id),
    again: () => setN((x) => x + 1),
  };
}

/** One drug of a requisition: each delivery, the newest first, with "แก้ไข" where this person may, and one press when the requisition's own number is off. */
export function DeliveryLines({ med, d, onEdit }: { med: Med; d: Deliveries; onEdit: (id: string) => void }) {
  const { state, fetchFullRows, setRoundReceived, userName } = useApp();
  const got = d.of(med.id), ids = (got?.lines ?? []).map((l) => l.id).join(' '), { redraw } = d, [missing, setMissing] = useState(false);
  useEffect(() => {
    const want = ids.split(' ').filter((id) => id && !full.has(id)); if (!want.length) return;
    let live = true; setMissing(false);
    fetchFullRows(want).then((r) => { for (const t of r) full.set(t.id, { id: t.id, by: t.by, note: t.note, unit: t.unit }); if (live) redraw(); }, () => { if (live) setMissing(true); });
    return () => { live = false; };
  }, [ids, fetchFullRows, redraw]);
  if (d.state === 'reading') return <p className="dl-none" role="status">กำลังโหลดรายการรับ…</p>;
  if (d.state === 'failed') return <p className="dl-none">โหลดรายการรับไม่สำเร็จ <button type="button" className="gi-edit" onClick={d.again}>ลองใหม่</button></p>;
  const line = state.whRequested[med.id], c = d.check(med.id), sum = c?.off ?? null, pack = bulkOf(med) ? undefined : med.packSize, busy = !!state.busy['roundFix'];
  const lines = got?.lines ?? [];
  return (
    <div className="dl" data-testid="delivery-lines">
      {lines.length === 0 && <p className="dl-none">ยังไม่มีรายการรับของยานี้ตั้งแต่ออกใบ</p>}
      {lines.map((l) => (
        <div key={l.id} className="dl-line" data-before={c?.before && l.ts < c.from ? '1' : undefined}>
          <span><b>{l.back ? 'ส่งคืนคลัง' : l.no ? 'ใบเบิก ' + l.no : l.by !== undefined ? 'ไม่ได้ใส่เลขที่ใบเบิก' : 'รับเข้า'}</b><small>{thDate(l.back ? l.booked : l.ts)} {thTime(l.back ? l.booked : l.ts)}{l.by ? ' · ' + l.by : ''}</small>{(l.lot || l.exp || l.counted || (c?.before && l.ts < c.from)) && <small>{[l.lot && 'lot ' + l.lot, l.exp && 'หมดอายุ ' + l.exp, l.counted && 'นับรวมไว้ก่อนแล้ว', c?.before && l.ts < c.from && 'ไม่ได้นับเข้าใบนี้'].filter(Boolean).join(' · ')}</small>}</span>
          <span><b>{nf(l.qty)} {med.unit}</b>{boxSum(l.qty, pack) && <small>{boxSum(l.qty, pack)}</small>}{!l.back && mayEditReceipt(l, userName(), state.role === 'admin', Date.now()) && <button type="button" className="gi-edit" aria-label={'แก้ไขรับเข้า ' + med.name} onClick={() => onEdit(l.id)}>แก้ไข</button>}</span>
        </div>
      ))}
      {missing && <p className="dl-none">โหลดเลขที่ใบและผู้รับไม่สำเร็จ</p>}
      {!!c?.before && line && line.received < line.qty && (
        <div className="dl-off" data-k="before" data-testid="delivery-before">
          <span>รับไว้ก่อนเริ่มนับของใบนี้ <b>{nf(c.before)}</b> {med.unit} จึงไม่ได้หักยอดค้าง — ถ้าเป็นของใบนี้ กดนับรวมได้ สต็อกไม่เปลี่ยน</span>
          <button type="button" className="btn-outline" disabled={busy} onClick={() => void setRoundReceived(med.id, line.received, line.received + c.before)}>{busy ? 'กำลังแก้…' : 'นับรวมเป็นของใบนี้'}</button>
        </div>
      )}
      {sum !== null && line && (
        <div className="dl-off" role="note" data-testid="delivery-off">
          <span>ใบขอเบิกจำไว้ว่าได้ <b>{nf(line.received)}</b> แต่รายการรับรวมได้ <b>{nf(sum)}</b> {med.unit}</span>
          <button type="button" className="btn-outline" disabled={busy} onClick={() => void setRoundReceived(med.id, line.received, sum)}>{busy ? 'กำลังแก้…' : 'ใช้ ' + nf(sum) + ' ตามรายการรับ'}</button>
        </div>
      )}
    </div>
  );
}

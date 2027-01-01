import { MedText } from './SameName';
import { useEffect, useState } from 'react';
import { useApp } from '../store/AppContext';
import { hhmmBkk, nf, thDate } from '../utils/format';
import { parseReceiveNote, slipNoOf } from '../utils/moveUndo';
import { receivedOf } from '../utils/countedGoods';
import { EDIT_DAYS, planEdit, receivedTs, type ReceiptFacts } from '../utils/receiptEdit';
import { asMedId, type RecvKind } from '../types';
import { BottomSheet } from './BottomSheet';
import { BoxQty } from './BoxQty';
import { qtyWords } from '../utils/boxQty';
import { bulkOf } from '../store/selectors';
import { NetWait } from './NetWait';
import { LenderField } from './RecvKindPick';
import { cleanLender, lenderOf } from '../utils/loans';

/** "แก้ไข" on one received line: the quantity that really came, and whether the warehouse has accepted it. Says what saving will do to the balance before anybody
 * presses. `id`: the row; null closes the sheet. */
export default function ReceiptEdit({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { state, sub, userName, loadReceipt, editReceipt, goCountFor, askSave } = useApp();
  const [facts, setFacts] = useState<ReceiptFacts | 'failed' | 'none' | null>(null), [again, setAgain] = useState(0);
  const [qty, setQty] = useState<string | null>(null), [picked, setPicked] = useState<RecvKind | null>(null), [lentBy, setLentBy] = useState<string | null>(null), [keep, setKeep] = useState<boolean | null>(null);
  useEffect(() => { setQty(null); setPicked(null); setLentBy(null); setKeep(null); }, [id]);
  useEffect(() => {
    let live = true; setFacts(null);
    if (id) loadReceipt(id).then((f) => { if (live) setFacts(f ?? 'none'); }, () => { if (live) setFacts('failed'); });
    return () => { live = false; };
  }, [id, again, loadReceipt]);

  const f = facts && typeof facts === 'object' ? facts : null, m = f && state.meds.find((x) => x.id === f.medId), busy = !!state.busy['moveReverse'];
  const body = () => {
    if (!f || !m) return (
      <div className="re-wait">{facts === null ? <p className="ws-sub">กำลังตรวจรายการนี้…</p> : <><p className="ws-sub">{facts === 'failed' ? 'โหลดรายการนี้ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่' : 'ไม่พบรายการนี้ หรือยาถูกลบออกจากระบบแล้ว'}</p>{facts === 'failed' && <button type="button" className="btn-outline" onClick={() => setAgain((n) => n + 1)}>ลองใหม่</button>}</>}</div>
    );
    const { tx } = f, was = receivedOf(tx), typed = qty ?? String(was), n = parseInt(typed, 10) || 0, lentNow = lenderOf(tx), kind = picked ?? (lentNow ? 'loan' : f.waiting ? 'wait' : 'ok'), wait = kind !== 'ok', lentTyped = lentBy ?? lentNow, lender = kind === 'loan' ? cleanLender(lentTyped) : '', nameless = kind === 'loan' && !lender, stage = f.place === 'substock', place = stage ? 'นับ substock ' : 'นับชั้นหน้างาน';
    const ask = f.adjusted.length > 0 && f.countedTs == null && n !== was, p = planEdit(f, n, wait, !!keep, lender), have = stage ? sub(m.id) : m.floor;
    const no = slipNoOf(tx.note), lot = parseReceiveNote(tx.note)?.lotLabel, came = receivedTs(tx), dirty = p.qtyChanged || p.statusChanged;
    const not = tx.by !== userName() && state.role !== 'admin' ? 'แก้ไขได้เฉพาะผู้ที่บันทึกรายการนี้ หรือ Admin' : Date.now() - tx.ts > EDIT_DAYS * 86400000 ? 'รายการนี้เก่ากว่า ' + EDIT_DAYS + ' วัน แก้ไขไม่ได้แล้ว' : null, locked = !!not || f.gone || f.used > 0;
    const save = async () => { const u = tx.unit;
      if (!(await askSave({ title: 'แก้รายการรับเข้า ถูกต้องไหม?', drug: { id: m.id, name: m.name, code: m.code }, amount: 'รับ ' + nf(n) + ' ' + u,
        moves: [{ place: stage ? 'substock' : 'ชั้นหน้างาน', from: have, to: have + p.by, by: p.by, unit: u }], facts: [...(n !== was ? [['เดิมลงไว้', nf(was) + ' ' + u] as [string, string]] : []), ['ประเภท', kind === 'loan' ? 'ยืมจาก ' + lender : wait ? 'ยังไม่ผ่านตรวจรับ' : 'ผ่านตรวจรับแล้ว']], yes: 'ยืนยันการแก้ไข' }))) return;
      void editReceipt(f, { qty: n, waiting: wait, keep: !!keep, ...(lender ? { lender } : {}) }).then((r) => { if (r === 'saved') onClose(); else if (r === 'changed') setAgain((k) => k + 1); }); };
    return (
      <div className="re-body" data-testid="receipt-edit">
        <b className="re-name"><MedText m={{ id: tx.medId, name: tx.name }} /></b>
        <small className="re-sub">รับเข้า {thDate(came)} {hhmmBkk(came)} น. · {no ? 'ใบเบิก ' + no : 'ไม่มีเลขที่ใบ'}{lot ? ' · lot ' + lot : ''} · โดย {tx.by}</small>
        {!locked && <>
          <div className="re-field">
            <span className="re-label">จำนวนที่รับจริง</span>
            <BoxQty value={typed} onChange={setQty} unit={tx.unit} packSize={bulkOf(m) ? undefined : m.packSize} usual={Math.max(stage ? m.parSub : m.parFloor, was)} />
            <small>ลงไว้ {qtyWords(was, bulkOf(m) ? undefined : m.packSize, tx.unit)}</small>
          </div>
          <div className="re-field" role="group" aria-label="ประเภทการรับเข้า">
            <span className="re-label">ประเภทการรับเข้า</span>
            <div className="re-pick re-pick--3">
              {([['ok', 'ผ่านตรวจรับแล้ว'], ['wait', 'ยังไม่ผ่านตรวจรับ'], ['loan', 'ยืมจาก รพ.อื่น']] as const).map(([v, t]) => <button key={t} type="button" aria-pressed={kind === v} onClick={() => setPicked(v)}>{t}</button>)}
            </div>
            {kind === 'loan' && <LenderField value={lentTyped} onChange={setLentBy} />}
            <small>{kind === 'loan' ? 'ใช้ได้ตามปกติ และอยู่ในแท็บ “รอตรวจรับ / ยืม” จนกว่าจะคืน · ไม่นับว่าคลังส่งของแล้ว' : wait ? 'คลังจ่ายมาก่อนตรวจรับ — ใช้ได้ตามปกติ และอยู่ในแท็บ “รอตรวจรับ / ยืม” จนกว่าใบจริงจะมา' : 'ของชุดนี้ไม่ต้องรอใบจริงอีก'}</small>
          </div>
          {ask && <div className="re-field" role="group" aria-label="ยอดคงเหลือ">
            <span className="re-label">หลังรับเข้า มีการปรับยอดยานี้ไปแล้ว {f.adjusted.map((a) => (a.qty > 0 ? '+' : '') + nf(a.qty)).join(', ')} {tx.unit}</span>
            <div className="re-pick">
              {([[true, 'ยอดถูกอยู่แล้ว'], [false, 'ปรับยอดด้วย']] as const).map(([v, t]) => <button key={t} type="button" aria-pressed={keep === v} onClick={() => setKeep(v)}>{t}</button>)}
            </div>
          </div>}
        </>}
        <div className="re-result" role="status" data-stop={not || p.stop ? '1' : undefined} data-testid="receipt-edit-result">
          {not ?? p.stop ?? (nameless ? <>ใส่ชื่อโรงพยาบาลที่ให้ยืม</> : !dirty ? <>แก้จำนวนหรือประเภทด้านบน แล้วกดบันทึก</>
            : p.by ? <>ยอดใน{stage ? ' substock' : 'หน้างาน'} <b>{nf(have)} → {nf(have + p.by)}</b> {tx.unit} <span className="re-by">({p.by > 0 ? 'เพิ่ม' : 'ลด'} {nf(Math.abs(p.by))})</span></>
            : <><b>ยอดใน{stage ? ' substock ' : 'หน้างาน'}ไม่เปลี่ยน</b>{p.keep === 'counted' ? ' — ' + place + 'หลังรับเข้าแล้วเมื่อ ' + thDate(f.countedTs!) + ' ' + hhmmBkk(f.countedTs!) + ' น. ยอดจึงถูกต้องอยู่ แก้เฉพาะบันทึกการรับ' : p.keep === 'counted-in' ? ' — ของชุดนี้นับรวมไว้ก่อนแล้ว แก้เฉพาะบันทึกการรับ' : p.keep === 'asked' ? ' — แก้เฉพาะบันทึกการรับ' : ''}</>)}
          {!not && !p.stop && p.qtyChanged && <small>ยอดค้างส่งในใบขอเบิกและสมุดรับยาแก้ตามให้เอง</small>}
        </div>
        {!not && p.count && <button type="button" className="btn-outline re-count" onClick={() => { onClose(); goCountFor(asMedId(f.medId), stage ? 'sub' : 'floor'); }}>ไปนับสต็อกยานี้</button>}
        {!locked && <button type="button" className="btn-primary re-save" disabled={busy || !dirty || nameless || !!p.stop || (ask && keep === null)} onClick={() => void save()}>{busy ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}</button>}
        <NetWait />
      </div>
    );
  };
  return <BottomSheet open={!!id} onClose={onClose} title="แก้ไขรายการรับเข้า">{body()}</BottomSheet>;
}

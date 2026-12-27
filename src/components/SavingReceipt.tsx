import { useEffect, useRef } from 'react';
import { useApp } from '../store/AppContext';
import { nf } from '../utils/format';
import { useStalled } from '../utils/useStalled';

/** A receipt on its way (or being taken back): how many of its lines have landed. In the list's place, so nothing can be pressed twice. */
export function SavingReceipt() {
  const { state } = useApp();
  const p = state.recvProgress, box = useRef<HTMLDivElement>(null), on = !!p;
  useEffect(() => { if (on) box.current?.scrollIntoView?.({ block: 'center' }); }, [on]);
  const slow = useStalled(on, p?.done); // each new attempt used to take the "no connection" message away again
  if (!p) return null;
  return (
    <div ref={box} className="card rcv-saving" role="status" data-testid="recv-saving">
      <b>{p.undo ? 'กำลังยกเลิก' : 'กำลังรับเข้า'} {nf(p.done)}/{nf(p.total)} รายการ</b>
      <span className="bar-track"><i className="bar-fill" style={{ transform: 'scaleX(' + Math.max(0.04, p.total ? p.done / p.total : 0) + ')' }} /></span>
      <small>{slow || state.netWait > 0 ? 'รอสัญญาณเน็ต — แอปส่งต่อให้เอง ไม่บันทึกซ้ำ' : 'อย่าเพิ่งปิดแอป'}</small>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { nf } from '../utils/format';

/** A receipt on its way (or being taken back): how many of its lines have landed. In the list's place, so nothing can be pressed twice. */
export function SavingReceipt() {
  const { state } = useApp();
  const p = state.recvProgress, box = useRef<HTMLDivElement>(null), on = !!p;
  useEffect(() => { if (on) box.current?.scrollIntoView?.({ block: 'center' }); }, [on]);
  // Nothing has moved for a while: say it is the connection, and keep saying it until something lands (each new attempt used to take the message away again).
  const [slow, setSlow] = useState(false), done = p?.done;
  useEffect(() => { setSlow(false); if (!on) return; const t = setTimeout(() => setSlow(true), 6000); return () => clearTimeout(t); }, [on, done]);
  if (!p) return null;
  return (
    <div ref={box} className="card rcv-saving" role="status" data-testid="recv-saving">
      <b>{p.undo ? 'กำลังยกเลิก' : 'กำลังรับเข้า'} {nf(p.done)}/{nf(p.total)} รายการ</b>
      <span className="bar-track"><i className="bar-fill" style={{ transform: 'scaleX(' + Math.max(0.04, p.total ? p.done / p.total : 0) + ')' }} /></span>
      <small>{slow || state.netWait > 0 ? 'รอสัญญาณเน็ต — แอปส่งต่อให้เอง ไม่บันทึกซ้ำ' : 'อย่าเพิ่งปิดแอป'}</small>
    </div>
  );
}

import { useApp } from '../store/AppContext';

/** The connection dropped in the middle of saving. The app is sending the rest again by itself (utils/sendOnce), so the one thing to say is: do not press again. */
export function NetWait() {
  const { state } = useApp();
  if (!state.netWait) return null;
  return <div className="da-look nw" role="status" data-testid="net-wait"><i aria-hidden="true" /><span><b>เน็ตหลุด — กำลังรอสัญญาณ</b><small>บันทึกต่อให้เอง ไม่ต้องกดซ้ำ ไม่ซ้ำยอด</small></span></div>;
}

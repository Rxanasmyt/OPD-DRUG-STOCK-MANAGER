import { useEffect, useState } from 'react';

export const MONTHS = ['01 ม.ค.', '02 ก.พ.', '03 มี.ค.', '04 เม.ย.', '05 พ.ค.', '06 มิ.ย.', '07 ก.ค.', '08 ส.ค.', '09 ก.ย.', '10 ต.ค.', '11 พ.ย.', '12 ธ.ค.'];
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y: string, m: string, d: string) => y + '-' + m.padStart(2, '0') + '-' + String(Math.min(Number(d) || 31, daysIn(Number(y), Number(m)))).padStart(2, '0');

/** Expiry as it is printed on a pack: month and year, the day only when there is one ("EXP 08/2027" = good until the last day of August). The browser's own
 * date box showed mm/dd/yyyy and needed a day the pack does not have. Gives an ISO date once month and year are chosen, '' before that. */
export function ExpiryPicker({ value, onChange, name = '', withDay = true }: { value: string; onChange: (iso: string) => void; name?: string; withDay?: boolean }) {
  const [p, setP] = useState({ y: '', m: '', d: '' });
  // a date that came from elsewhere (label scan, a cleared form) wins over what is half chosen here
  useEffect(() => {
    const mine = p.y && p.m ? iso(p.y, p.m, p.d) : '';
    if (value === mine) return;
    const g = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (g) setP({ y: g[1]!, m: String(Number(g[2])), d: Number(g[3]) === daysIn(Number(g[1]), Number(g[2])) ? '' : String(Number(g[3])) });
    else setP((x) => (x.y && x.m ? { y: '', m: '', d: '' } : x));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (n: typeof p) => { setP(n); onChange(n.y && n.m ? iso(n.y, n.m, n.d) : ''); };
  const now = new Date().getFullYear();
  const years = Array.from({ length: 11 }, (_, i) => String(now - 1 + i));
  if (p.y && !years.includes(p.y)) years.push(p.y);
  const half = !(p.y && p.m) && (p.y ? 'เดือน' : p.m ? 'ปี' : p.d ? 'เดือนและปี' : '');
  const of = name ? ' ' + name : '';
  return (
    <div className="xp" data-day={withDay ? '1' : undefined}>
      <select value={p.m} onChange={(e) => set({ ...p, m: e.target.value })} aria-label={'เดือนหมดอายุ' + of}><option value="">เดือน</option>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select>
      <select value={p.y} onChange={(e) => set({ ...p, y: e.target.value })} aria-label={'ปีหมดอายุ' + of}><option value="">ปี</option>{years.map((y) => <option key={y} value={y}>{y} ({(Number(y) + 543) % 100})</option>)}</select>
      {withDay && <select value={p.d} onChange={(e) => set({ ...p, d: e.target.value })} aria-label={'วันที่หมดอายุ' + of}><option value="">สิ้นเดือน</option>{Array.from({ length: p.y && p.m ? daysIn(Number(p.y), Number(p.m)) - 1 : 30 }, (_, i) => <option key={i} value={i + 1}>วันที่ {i + 1}</option>)}</select>}
      {half && <small className="xp-half" role="status">เลือก{half}ด้วย ไม่อย่างนั้นจะไม่บันทึกวันหมดอายุ</small>}
    </div>
  );
}

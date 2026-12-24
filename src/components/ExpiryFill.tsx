import { useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import type { Lot, Med } from '../types';
import { daysUntil, digitsOnly, expLabel, hasRealExp, lotLabel, nf, parseIntSafe, thDate } from '../utils/format';
import { drugSearch } from '../utils/drugSearch';
import { Glyph } from './Glyph';
import { NearSpelling } from './SearchNotes';

const MONTHS = ['01 ม.ค.', '02 ก.พ.', '03 มี.ค.', '04 เม.ย.', '05 พ.ค.', '06 มิ.ย.', '07 ก.ค.', '08 ส.ค.', '09 ก.ย.', '10 ต.ค.', '11 พ.ย.', '12 ธ.ค.'];
/** A pack says "EXP 08/2027": good until the last day of that month (Bangkok). */
export const endOfMonth = (year: number, month: number): number => Date.parse(new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) + 'T00:00:00+07:00');

/** "ใส่วันหมดอายุ": substock lots whose expiry nobody knows. Live finding (24 Dec 2026): of 171 drugs with substock only 3 had a real expiry — the rest came
 * from counts (stored with a placeholder date) or receipts without one — while Home showed a calm green "ใกล้หมดอายุ 0". */
export function ExpiryFill() {
  const { state } = useApp();
  const [tab, setTab] = useState<'unknown' | 'known'>('unknown');
  const [sort, setSort] = useState<'bin' | 'value'>('bin');
  const [q, setQ] = useState('');
  const [max, setMax] = useState(30);
  const rows = useMemo(() => {
    const byId = new Map(state.meds.filter((m) => m.active).map((m) => [m.id as string, m]));
    return state.lots.flatMap((l) => { const m = byId.get(l.medId); return m && l.qty > 0 ? [{ l, m }] : []; });
  }, [state.meds, state.lots]);
  const search = useMemo(() => drugSearch(rows.map((r) => r.m), q), [rows, q]);
  if (!rows.length) return null;
  const known = rows.filter((r) => hasRealExp(r.l.exp)), unknown = rows.filter((r) => !hasRealExp(r.l.exp));
  const list = (tab === 'known' ? known : unknown).filter((r) => search.has(r.m)).sort((a, b) => (tab === 'known' ? (a.l.exp ?? 0) - (b.l.exp ?? 0) : 0)
    || (sort === 'value' ? b.l.qty * b.m.price - a.l.qty * a.m.price : 0)
    || (!a.m.binSub !== !b.m.binSub ? (a.m.binSub ? -1 : 1) : (a.m.binSub ?? '').localeCompare(b.m.binSub ?? '', 'en', { numeric: true })) || a.m.name.localeCompare(b.m.name, 'th'));
  const pct = Math.round((known.length / rows.length) * 100);
  return (
    <section className="card xf" data-testid="expiry-fill">
      <div className="xf-head">
        <Glyph e="📅" size={24} />
        <div>
          <b>{unknown.length ? 'substock ' + nf(unknown.length) + ' lot ยังไม่รู้วันหมดอายุ' : 'รู้วันหมดอายุครบทุก lot แล้ว'}</b>
          <span>รู้แล้ว {nf(known.length)} จาก {nf(rows.length)} lot{unknown.length > 0 && ' — ล็อตที่ไม่รู้วัน แอปเตือนใกล้หมดอายุให้ไม่ได้'}</span>
        </div>
      </div>
      <div className="xf-track" role="img" aria-label={'รู้วันหมดอายุแล้ว ' + pct + '%'}><i style={{ width: pct + '%' }} /></div>
      <div className="xf-tools">
        <input value={q} onChange={(e) => { setQ(e.target.value); setMax(30); }} placeholder="ค้นหายาใน substock" aria-label="ค้นหายาเพื่อใส่วันหมดอายุ" />
        <button type="button" className="chip" aria-pressed={tab === 'unknown'} onClick={() => { setTab('unknown'); setMax(30); }}>ไม่รู้วัน ({nf(unknown.length)})</button>
        <button type="button" className="chip" aria-pressed={tab === 'known'} onClick={() => { setTab('known'); setMax(30); }}>รู้แล้ว ({nf(known.length)})</button>
        {tab === 'unknown' && <button type="button" className="chip" aria-pressed={sort === 'value'} onClick={() => setSort((s) => (s === 'bin' ? 'value' : 'bin'))}>{sort === 'bin' ? 'เรียงตามชั้น' : 'มูลค่าสูงก่อน'}</button>}
      </div>
      <NearSpelling show={search.fuzzy && list.length > 0} q={q} />
      {list.slice(0, max).map(({ l, m }) => <Row key={l.id} l={l} m={m} />)}
      {!list.length && <div className="rq-none">{q.trim() ? 'ไม่พบยานี้ในรายการ' : tab === 'known' ? 'ยังไม่มี lot ที่ใส่วันหมดอายุ' : 'ครบแล้ว'}</div>}
      {list.length > max && <button type="button" className="btn-outline rq-more" onClick={() => setMax((n) => n + 40)}>แสดงเพิ่ม (เหลืออีก {nf(list.length - max)})</button>}
    </section>
  );
}

function Row({ l, m }: { l: Lot; m: Med }) {
  const { state, setLotExpiry } = useApp();
  const thisYear = new Date().getFullYear();
  const [mo, setMo] = useState('');
  const [yr, setYr] = useState('');
  const [no, setNo] = useState('');
  const [qty, setQty] = useState('');
  const [more, setMore] = useState(false);
  const exp = mo && yr ? endOfMonth(Number(yr), Number(mo)) : null;
  const n = qty.trim() === '' ? l.qty : parseIntSafe(qty);
  const bad = n <= 0 || n > l.qty;
  const busy = !!state.busy['setLotExpiry:' + l.id];
  const days = exp != null ? daysUntil(exp) : null;
  return (
    <div className="xf-row">
      <div className="xf-name"><b>{m.name}</b><span>{m.binSub ? 'ชั้น ' + m.binSub + ' · ' : ''}{nf(l.qty)} {m.unit} · {/^ปรับยอด/.test(l.lotNo ?? '') ? 'จากการนับ' : lotLabel(l.lotNo)}{hasRealExp(l.exp) ? ' · ' + expLabel(l.exp) : ''}</span></div>
      <div className="xf-in">
        <select value={mo} onChange={(e) => setMo(e.target.value)} aria-label={'เดือนหมดอายุ ' + m.name}><option value="">เดือน</option>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select>
        <select value={yr} onChange={(e) => setYr(e.target.value)} aria-label={'ปีหมดอายุ ' + m.name}><option value="">ปี</option>{Array.from({ length: 11 }, (_, i) => thisYear - 1 + i).map((y) => <option key={y} value={y}>{y} ({(y + 543) % 100})</option>)}</select>
        <button type="button" className="btn-primary" disabled={exp == null || bad || busy} onClick={() => void setLotExpiry(l.id, { exp: exp!, qty: n, lotNo: no.trim() || undefined }).then((ok) => { if (ok) { setMo(''); setYr(''); setNo(''); setQty(''); setMore(false); } })}>{busy ? '…' : 'บันทึก'}</button>
      </div>
      {days != null && <div className="xf-say" data-tone={days <= 0 ? 'bad' : days <= state.expiryWarnDays ? 'warn' : 'ok'}>{days <= 0 ? 'หมดอายุแล้ว — ' : ''}ใช้ได้ถึง {thDate(exp!)}{days > 0 ? ' (อีก ' + nf(days) + ' วัน)' : ''}{n < l.qty && !bad ? ' · เฉพาะ ' + nf(n) + ' ' + m.unit : ''}</div>}
      {more ? (
        <div className="xf-more">
          <label>จำนวนที่เป็นวันนี้<input inputMode="numeric" value={qty} onChange={(e) => setQty(digitsOnly(e.target.value))} placeholder={nf(l.qty)} /></label>
          <label>Lot (ถ้ามี)<input value={no} onChange={(e) => setNo(e.target.value)} placeholder="เช่น A2609" /></label>
          {bad && <small>ใส่ได้ 1–{nf(l.qty)}</small>}
        </div>
      ) : exp != null && <button type="button" className="rq-addlot" onClick={() => setMore(true)}>+ มีหลายวันหมดอายุ / ใส่เลข Lot</button>}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import type { Lot, Med } from '../types';
import { ExpiryPicker } from './ExpiryPicker';
import { dailyUsageRate, expiryMatters } from '../store/selectors';
import { daysUntil, digitsOnly, expLabel, hasRealExp, lotLabel, nf, parseIntSafe, thDate } from '../utils/format';
import { drugSearch } from '../utils/drugSearch';
import { Glyph } from './Glyph';
import { NearSpelling } from './SearchNotes';

/** "ใส่วันหมดอายุ": substock lots whose expiry nobody knows. Live finding (24 Dec 2026): of 171 drugs with substock only 3 had a real expiry — the rest came
 * from counts (stored with a placeholder date) or receipts without one — while Home showed a calm green "ใกล้หมดอายุ 0". Dates are optional by the owner's
 * choice, so the list opens on slow stock only (expiryMatters); fast movers are used up long before they expire. */
export function ExpiryFill() {
  const { state, sub } = useApp();
  const [tab, setTab] = useState<'slow' | 'unknown' | 'known'>('slow');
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
  const slow = unknown.filter((r) => expiryMatters(r.m, r.m.floor + sub(r.m.id)));
  const list = (tab === 'known' ? known : tab === 'slow' ? slow : unknown).filter((r) => search.has(r.m)).sort((a, b) => (tab === 'known' ? (a.l.exp ?? 0) - (b.l.exp ?? 0) : 0)
    || (sort === 'value' ? b.l.qty * b.m.price - a.l.qty * a.m.price : 0)
    || (!a.m.binSub !== !b.m.binSub ? (a.m.binSub ? -1 : 1) : (a.m.binSub ?? '').localeCompare(b.m.binSub ?? '', 'en', { numeric: true })) || a.m.name.localeCompare(b.m.name, 'th'));
  const pct = Math.round((1 - slow.length / rows.length) * 100);
  return (
    <section className="card xf" data-testid="expiry-fill">
      <div className="xf-head">
        <Glyph e="📅" size={24} />
        <div>
          <b>{slow.length ? 'ยาใช้ช้า ' + nf(slow.length) + ' lot ยังไม่รู้วันหมดอายุ' : 'ยาใช้ช้ารู้วันหมดอายุครบแล้ว'}</b>
          <span>ใส่เฉพาะยาที่อยู่ได้เกิน ~4 เดือนหรือไม่มีการจ่าย ก็พอ — ยาที่หมุนเร็วใช้หมดก่อนหมดอายุ ไม่ต้องใส่</span>
        </div>
      </div>
      <div className="xf-track" role="img" aria-label={'ไม่ต้องห่วงเรื่องวันหมดอายุแล้ว ' + pct + '%'}><i style={{ width: pct + '%' }} /></div>
      <div className="xf-tools">
        <input value={q} onChange={(e) => { setQ(e.target.value); setMax(30); }} placeholder="ค้นหายาใน substock" aria-label="ค้นหายาเพื่อใส่วันหมดอายุ" />
        <button type="button" className="chip" aria-pressed={tab === 'slow'} onClick={() => { setTab('slow'); setMax(30); }}>ใช้ช้า ควรใส่ ({nf(slow.length)})</button>
        <button type="button" className="chip" aria-pressed={tab === 'unknown'} onClick={() => { setTab('unknown'); setMax(30); }}>ไม่รู้วันทั้งหมด ({nf(unknown.length)})</button>
        <button type="button" className="chip" aria-pressed={tab === 'known'} onClick={() => { setTab('known'); setMax(30); }}>รู้แล้ว ({nf(known.length)})</button>
        {tab !== 'known' && <button type="button" className="chip" aria-pressed={sort === 'value'} onClick={() => setSort((s) => (s === 'bin' ? 'value' : 'bin'))}>{sort === 'bin' ? 'เรียงตามชั้น' : 'มูลค่าสูงก่อน'}</button>}
      </div>
      <NearSpelling show={search.fuzzy && list.length > 0} q={q} />
      {list.slice(0, max).map(({ l, m }) => <LotExpiryRow key={l.id} l={l} m={m} />)}
      {!list.length && <div className="rq-none">{q.trim() ? 'ไม่พบยานี้ในรายการ' : tab === 'known' ? 'ยังไม่มี lot ที่ใส่วันหมดอายุ' : 'ครบแล้ว'}</div>}
      {list.length > max && <button type="button" className="btn-outline rq-more" onClick={() => setMax((n) => n + 40)}>แสดงเพิ่ม (เหลืออีก {nf(list.length - max)})</button>}
    </section>
  );
}

/** One lot: pick the date on the pack, save. `bare` leaves the drug name out (inside that drug's own row on the count screen). */
export function LotExpiryRow({ l, m, bare }: { l: Lot; m: Med; bare?: boolean }) {
  const { state, sub, setLotExpiry } = useApp();
  const [date, setDate] = useState('');
  const [no, setNo] = useState('');
  const [qty, setQty] = useState('');
  const [more, setMore] = useState(false);
  const exp = date ? new Date(date).getTime() : null; // same reading as รับเข้า, so equal dates are equal lots
  const rate = dailyUsageRate(m), lasts = rate > 0 ? Math.round((m.floor + sub(m.id)) / rate) : null;
  const n = qty.trim() === '' ? l.qty : parseIntSafe(qty);
  const bad = n <= 0 || n > l.qty;
  const busy = !!state.busy['setLotExpiry:' + l.id];
  const days = exp != null ? daysUntil(exp) : null;
  return (
    <div className="xf-row">
      <div className="xf-name">{!bare && <b>{m.name}</b>}<span>{!bare && m.binSub ? 'ชั้น ' + m.binSub + ' · ' : ''}{nf(l.qty)} {m.unit} · {/^ปรับยอด/.test(l.lotNo ?? '') ? 'จากการนับ' : lotLabel(l.lotNo)}{hasRealExp(l.exp) ? ' · ' + expLabel(l.exp) : ''}{!bare && (lasts == null ? ' · ไม่มีการจ่าย 30 วัน' : ' · ใช้ได้อีก ~' + nf(lasts) + ' วันทำการ')}</span></div>
      <div className="xf-in">
        <ExpiryPicker value={date} onChange={setDate} name={m.name} withDay={more} />
        <button type="button" className="btn-primary" disabled={exp == null || bad || busy} onClick={() => void setLotExpiry(l.id, { exp: exp!, qty: n, lotNo: no.trim() || undefined }).then((ok) => { if (ok) { setDate(''); setNo(''); setQty(''); setMore(false); } })}>{busy ? '…' : 'บันทึก'}</button>
      </div>
      {days != null && <div className="xf-say" data-tone={days <= 0 ? 'bad' : days <= state.expiryWarnDays ? 'warn' : 'ok'}>{days <= 0 ? 'หมดอายุแล้ว — ' : ''}ใช้ได้ถึง {thDate(exp!)}{days > 0 ? ' (อีก ' + nf(days) + ' วัน)' : ''}{n < l.qty && !bad ? ' · เฉพาะ ' + nf(n) + ' ' + m.unit : ''}</div>}
      {more ? (
        <div className="xf-more">
          <label>จำนวนที่เป็นวันนี้<input inputMode="numeric" value={qty} onChange={(e) => setQty(digitsOnly(e.target.value))} placeholder={nf(l.qty)} /></label>
          <label>Lot (ถ้ามี)<input value={no} onChange={(e) => setNo(e.target.value)} placeholder="เช่น A2609" /></label>
          {bad && <small>ใส่ได้ 1–{nf(l.qty)}</small>}
        </div>
      ) : exp != null && <button type="button" className="rq-addlot" onClick={() => setMore(true)}>+ มีหลายวันหมดอายุ / ระบุวันที่ / เลข Lot</button>}
    </div>
  );
}

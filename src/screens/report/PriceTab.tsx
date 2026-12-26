import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { baht, deliveriesOf, priceMove, type Delivery, type PriceMove } from '../../utils/medPrices';
import { downloadCsv } from '../../utils/csv';
import { escapeHtml, printDoc } from '../../utils/printDoc';
import { drugSearch } from '../../utils/drugSearch';
import { isoDate, nf, thDate } from '../../utils/format';
import type { Med, MedPrices } from '../../types';
import { EmptyState } from '../../components/EmptyState';
import { SearchInput } from '../../components/SearchInput';
import { SkeletonList } from '../../components/Skeleton';
import { Glyph } from '../../components/Glyph';
import { chip } from './shared';

const day = (iso: string) => thDate(Date.parse(iso + 'T12:00:00+07:00'));
const MOVE: Record<PriceMove, string> = { up: 'ราคาขึ้น', down: 'ราคาลง', same: 'เท่าเดิม', first: 'รับครั้งเดียว' };
interface Row { med: Med; ds: Delivery[]; now: number; before: number | null; move: PriceMove; pct: number }

/** The price of each delivery as a small line, oldest on the left. */
function Spark({ ds, move }: { ds: readonly Delivery[]; move: PriceMove }) {
  if (ds.length < 2) return null;
  const v = ds.slice(-24).map((d) => d.price), lo = Math.min(...v), hi = Math.max(...v), W = 84, H = 26;
  const at = v.map((x, i) => [3 + (i * (W - 6)) / (v.length - 1), hi === lo ? H / 2 : 4 + ((hi - x) * (H - 8)) / (hi - lo)] as const), end = at[at.length - 1]!;
  return (
    <svg className="pr-spark" data-move={move} viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <polyline points={at.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')} pathLength={1} /><circle cx={end[0]} cy={end[1]} r={2.6} />
    </svg>
  );
}

/** "ราคายาและบริษัท": what the central warehouse charged for each drug, delivery by delivery. It fills itself from the slips that are attached in รับเข้า. */
export function PriceTab() {
  const { state, loadMedPrices, userName, toast } = useApp();
  const [data, setData] = useState<MedPrices[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [move, setMove] = useState<PriceMove | 'all'>('all');
  const [maker, setMaker] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [max, setMax] = useState(40);
  const load = () => { setFailed(false); loadMedPrices().then(setData, () => setFailed(true)); };
  useEffect(load, [loadMedPrices]);

  const all = useMemo<Row[]>(() => {
    const byId = new Map(state.meds.map((m) => [m.id as string, m]));
    return (data ?? []).flatMap((p) => {
      const med = byId.get(p.medId), ds = deliveriesOf(p); if (!med || !ds.length) return [];
      const now = ds[ds.length - 1]!.price, before = ds.length > 1 ? ds[ds.length - 2]!.price : null;
      return [{ med, ds, now, before, ...priceMove(now, before) }];
    }).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || a.med.name.localeCompare(b.med.name, 'th'));
  }, [data, state.meds]);
  const makers = useMemo(() => [...new Set(all.flatMap((r) => r.ds.flatMap((d) => d.companies)))].sort(), [all]);
  const text = q.trim().toLowerCase();
  const rows = useMemo(() => {
    const s = drugSearch(all.map((r) => r.med), text);
    return all.filter((r) => s.has(r.med) && (!maker || r.ds.some((d) => d.companies.includes(maker))));
  }, [all, text, maker]);
  const count = (m: PriceMove) => rows.filter((r) => r.move === m).length;
  const shown = move === 'all' ? rows : rows.filter((r) => r.move === move);

  const csv = () => downloadCsv([
    ['ชื่อยา', 'หน่วย', 'วันที่ใบเบิก', 'เลขที่ใบเบิก', 'บริษัท', 'ราคาต่อแพ็ค (บาท)', 'จำนวนต่อแพ็ค', 'ราคาต่อหน่วย (บาท)', 'จำนวนที่รับ', 'LotNo', 'วันหมดอายุ'],
    ...shown.flatMap((r) => r.ds.flatMap((d) => d.points.filter((p) => !maker || p.c === maker).map((p) => [r.med.name, r.med.unit, p.d, p.no ?? '', p.c ?? '', p.p, p.k, Math.round((p.p / (p.k || 1)) * 10000) / 10000, p.q, p.lot ?? '', p.e ?? '']))),
  ], 'ราคายา_' + isoDate(Date.now()) + '.csv');
  const print = () => {
    const e = escapeHtml, sign = (r: Row) => (r.move === 'first' ? '—' : r.move === 'same' ? 'เท่าเดิม' : (r.pct > 0 ? '+' : '−') + nf(Math.round(Math.abs(r.pct) * 10) / 10) + '%');
    const ok = printDoc({
      title: 'รายงานราคายาจากคลัง', sub: 'ราคาต่อหน่วยจากใบเบิกที่รับเข้าล่าสุด เทียบกับครั้งก่อนหน้า' + (move === 'all' ? '' : ' · เฉพาะ' + MOVE[move]) + (maker ? ' · บริษัท ' + maker : ''), facts: [nf(shown.length) + ' รายการ'], printedBy: userName(),
      body: `<table><thead><tr><th class="no">ที่</th><th>รายการยา</th><th style="width:24mm">บริษัท</th><th style="width:22mm">รับล่าสุด</th><th style="width:22mm">ราคา/หน่วย</th><th style="width:22mm">ครั้งก่อน</th><th style="width:20mm">เปลี่ยน</th></tr></thead><tbody>${shown.map((r, i) => `<tr><td class="no">${i + 1}</td><td class="nm">${e(r.med.name)}</td><td class="c">${e(r.ds[r.ds.length - 1]!.companies.join(', ') || '—')}</td><td class="c nw">${e(day(r.ds[r.ds.length - 1]!.d))}</td><td class="r b">${baht(r.now)}</td><td class="r">${r.before === null ? '—' : baht(r.before)}</td><td class="r nw${r.move === 'up' ? ' red' : ''}">${sign(r)}</td></tr>`).join('')}</tbody></table>`,
    });
    if (!ok) toast('เบราว์เซอร์ไม่ให้เปิดหน้าพิมพ์ — อนุญาตป็อปอัปของเว็บนี้แล้วลองใหม่');
  };

  if (failed) return <><EmptyState icon="⚠️" title="โหลดราคายาไม่สำเร็จ" sub="ตรวจอินเทอร์เน็ตแล้วลองใหม่" /><button type="button" className="btn-outline rq-more" onClick={load}>ลองใหม่</button></>;
  if (!data) return <SkeletonList rows={6} />;
  if (!all.length) return <EmptyState icon="💰" title="ยังไม่มีข้อมูลราคา" sub="แอปเก็บราคาและบริษัทให้เองทุกครั้งที่รับเข้าจากไฟล์ใบเบิกของคลัง" />;
  return (
    <div data-testid="price-tab">
      <SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อยา" />
      <div className="scroll-fade-x rc-chips" role="group" aria-label="กรองตามราคา" style={{ marginTop: 10 }}>
        <button type="button" className="chip" aria-pressed={move === 'all'} style={{ ...chip(move === 'all'), flex: 'none' }} onClick={() => setMove('all')}>ทั้งหมด ({nf(rows.length)})</button>
        {(['up', 'down', 'same', 'first'] as const).filter((m) => count(m) > 0 || move === m).map((m) => <button key={m} type="button" className="chip" aria-pressed={move === m} style={{ ...chip(move === m), flex: 'none' }} onClick={() => setMove(m)}>{m === 'up' ? '▲ ' : m === 'down' ? '▼ ' : ''}{MOVE[m]} ({nf(count(m))})</button>)}
      </div>
      {makers.length > 1 && <label className="pr-maker"><span>บริษัท</span><select value={maker} onChange={(e) => setMaker(e.target.value)}><option value="">ทุกบริษัท ({nf(makers.length)})</option>{makers.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>}
      <p className="rc-help">ราคาที่คลังคิด ต่อ 1 หน่วยยา — ไม่ใช่ราคาขายใน HOSxP</p>
      <div className="card" style={{ overflow: 'hidden' }}>
        {shown.slice(0, max).map((r) => {
          const last = r.ds[r.ds.length - 1]!, on = open === r.med.id;
          return (
            <div key={r.med.id} className="pr-item" data-open={on ? '1' : undefined}>
              <button type="button" className="pr-row" aria-expanded={on} data-testid="price-row" onClick={() => setOpen(on ? null : r.med.id)}>
                <span className="pr-name"><b>{r.med.name}</b><small>{day(last.d)}{last.companies.length > 0 && ' · ' + last.companies.join(', ')}</small></span>
                <Spark ds={r.ds} move={r.move} />
                <span className="pr-now"><b>{baht(r.now)}</b><small data-move={r.move}>{r.move === 'up' || r.move === 'down' ? (r.move === 'up' ? '▲ ' : '▼ ') + nf(Math.round(Math.abs(r.pct) * 10) / 10) + '%' : r.move === 'same' ? 'เท่าเดิม' : 'ครั้งแรก'}</small></span>
              </button>
              {on && (
                <div className="pr-hist" data-testid="price-history">
                  {[...r.ds].reverse().flatMap((d) => d.points.map((p, i) => (
                    <div key={d.d + d.no + i}>
                      <span><b>{day(p.d)}</b><small>ใบ {p.no || '—'}</small></span>
                      <span><b>{baht(p.p / (p.k || 1))} บาท/{r.med.unit}</b><small>{baht(p.p)} ต่อแพ็ค {nf(p.k)} · รับ {nf(p.q)}</small></span>
                      <span><b>{p.c || 'ไม่ระบุบริษัท'}</b><small>{p.lot ? 'lot ' + p.lot : 'ไม่มี lot'}{p.e ? ' · หมดอายุ ' + day(p.e) : ''}</small></span>
                    </div>
                  )))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {shown.length === 0 && <EmptyState icon="💊" title="ไม่มียาในกลุ่มนี้" sub="ลองเปลี่ยนตัวกรองด้านบน" />}
      {shown.length > max && <button type="button" className="btn-outline rq-more" onClick={() => setMax(max + 60)}>แสดงเพิ่ม (เหลืออีก {nf(shown.length - max)} ตัว)</button>}
      {shown.length > 0 && <div className="pr-acts"><button type="button" className="btn-outline" onClick={() => void csv()}>↓ Export CSV ทุกครั้งที่รับ</button><button type="button" className="btn-outline" onClick={print}><Glyph e="🖨" size={18} /> พิมพ์</button></div>}
    </div>
  );
}

// "ผลการใช้แอป": the whole app in a month / quarter / fiscal year, step by step in the order of the working day — for presenting, and for seeing which step still
// leaks. Reads the packed history, the requisition sheets and the nightly figures once per period; all counting is in utils/appResults.ts. No patient, no staff name.
import { useEffect, useMemo, useState } from 'react';
import { Glyph, iconText } from '../../components/Glyph';
import HospitalCrest from '../../components/HospitalCrest';
import { EmptyState } from '../../components/EmptyState';
import { SkeletonList } from '../../components/Skeleton';
import { useApp } from '../../store/AppContext';
import { effectiveSubCoverDays } from '../../store/selectors';
import { fetchWhRequestSheets, type WhRequestSheet } from '../../store/repositories/whRequestRoundsRepo';
import { fetchParHistory } from '../../store/repositories/metaRepo';
import type { DailyMetrics } from '../../types';
import { fitOfPeriod, type ParHistory, type PeriodFit } from '../../utils/parHistory';
import type { ArchiveRow } from '../../utils/txArchive';
import { isoDate, nf, thDate, thRangeLabelIso } from '../../utils/format';
import { downloadCsv } from '../../utils/csv';
import { REPORT_FILES } from '../../utils/reportFiles';
import { businessDaysIn } from '../../utils/parModel';
import { labelOf, monthsOf, periodKey, previousPeriod, rangeOf, samePointEnd, shortLabelOf, type Period } from '../../utils/returnsDashboard';
import { addDays, cabinetFigures, cabinetsFrom, leftAlone, ledgerOf, maxFit, nextSteps, nightFigures, partsOf, pct, sheetFigures, stepFigures, type MaxFit, type NightFigures, type SheetFigures, type StepFigures } from '../../utils/appResults';
import { Columns } from './dashCharts';
import { PeriodPicker } from './PeriodPicker';

interface Loaded { at: number; rows: ArchiveRow[]; night: DailyMetrics[]; sheets: WhRequestSheet[]; par: ParHistory | null }
const cache = new Map<string, Loaded>(), KEEP_MS = 10 * 60000;
/** the period looked at last: a step opens another report, and coming back must not start over */
let looked: Period | null = null;
/** test hook */
export const clearResultsCache = () => { cache.clear(); looked = null; };

const p = (v: number | null) => (v == null ? '–' : v + '%');
const baht = (v: number) => nf(Math.round(v)) + ' บาท';
interface Step { icon: string; title: string; main: string; unit: string; /** 0–100, drawn as a bar */ meter?: number | null; lines: string[]; before: string | null }

/** The seven steps as they are shown, printed and exported. */
export function stepsOf(f: StepFigures, prev: StepFigures | null, fit: MaxFit, sheets: SheetFigures, night: NightFigures, cover: { shelf: number; sub: number }, set: { now: PeriodFit; prev: PeriodFit | null } | null = null): Step[] {
  const cov = (x: StepFigures) => pct(x.covered, x.workdays), full = (x: StepFigures) => pct(x.lines - x.short, x.lines), was = (t: (x: StepFigures) => string) => (prev ? t(prev) : null), then = set?.now.shelfPct != null ? set.now : null;
  return [
    { icon: '📎', title: 'แนบไฟล์ HOSxP และตัดยอด', main: p(cov(f)), unit: 'ของวันทำการ', meter: cov(f), before: was((x) => p(cov(x))), lines: [
      'แนบแล้ว ' + nf(f.covered) + ' จาก ' + nf(f.workdays) + ' วันทำการ · ทันภายในวันทำการถัดไป ' + nf(f.onTime) + ' จาก ' + nf(f.files) + ' ไฟล์',
      'ตัดได้ครบจำนวน ' + p(full(f)) + ' ของ ' + nf(f.lines) + ' รายการ · มูลค่ายาที่จ่าย ' + baht(f.dispensedValue)] },
    { icon: '🔄', title: 'เติมชั้นวางยา', main: nf(f.refills), unit: 'ครั้ง', before: was((x) => nf(x.refills) + ' ครั้ง'), lines: ['ยา ' + nf(f.refillDrugs) + ' ตัว ใน ' + nf(f.refillDays) + ' วัน', ...(f.lateRefills ? ['ในนั้นลงย้อนหลังตอนตัดยอด ' + nf(f.lateRefills) + ' ครั้ง'] : [])] },
    { icon: '🔢', title: 'ตรวจนับสต็อก', main: nf(f.countsShelf + f.countsSub), unit: 'ครั้ง', before: was((x) => nf(x.countsShelf + x.countsSub) + ' ครั้ง'), lines: ['หน้างาน ' + nf(f.countsShelf) + ' · substock ' + nf(f.countsSub) + ' · ยา ' + nf(f.countDrugs) + ' ตัว', 'นับแล้วตรงกับแอปพอดี ' + p(pct(f.matched, f.countsShelf + f.countsSub))] },
    { icon: '📋', title: 'ขอเบิกจากคลัง', main: nf(sheets.sheets), unit: 'ใบ', before: null, lines: sheets.asked ? ['ขอ ' + nf(sheets.asked) + ' รายการ ได้ครบ ' + p(pct(sheets.full, sheets.asked)) + (sheets.part ? ' ได้บางส่วน ' + p(pct(sheets.part, sheets.asked)) : ''), ...(sheets.open ? ['ยังรอของ ' + nf(sheets.open) + ' ใบ'] : [])] : ['ไม่มีใบที่พิมพ์จากแอปในช่วงนี้'] },
    { icon: '📦', title: 'รับเข้าจากคลัง', main: nf(Math.round(f.receivedValue)), unit: 'บาท', before: was((x) => baht(x.receivedValue)), lines: [nf(f.receipts) + ' ครั้ง ยา ' + nf(f.receiptDrugs) + ' ตัว'] },
    { icon: '↩️', title: 'คืนยาเข้าชั้น', main: nf(Math.round(f.returnedValue)), unit: 'บาท', before: was((x) => baht(x.returnedValue)), lines: [nf(f.returns) + ' ครั้ง นำกลับมาใช้ ไม่ต้องเบิกใหม่', 'ตัดยาเสีย/หมดอายุ ' + baht(f.lostValue)] },
    { icon: '📐', title: 'Min/Max', main: p(then ? then.shelfPct : fit.shelfPct), unit: 'Max ชั้นวางพอใช้', meter: then ? then.shelfPct : fit.shelfPct, before: then && set?.prev?.shelfPct != null ? p(set.prev.shelfPct) : null, lines: [
      ...(then ? ['Max ที่ตั้งไว้ในแต่ละสัปดาห์ เทียบกับยาที่จ่ายจริงใน ' + nf(cover.shelf) + ' วันทำการถัดไป', 'ถ้าใช้ Max วันนี้กับช่วงเดียวกัน จะพอ ' + p(fit.shelfPct)]
        : ['ลองใช้ Max วันนี้กับการจ่ายจริงของช่วงนี้ ยา ' + nf(fit.drugs) + ' ตัว ทุก ' + nf(cover.shelf) + ' วันทำการติดกัน']),
      ...(then?.subPct != null ? ['Max substock พอใช้ ' + p(then.subPct) + (fit.subPct != null ? ' (ถ้าใช้ค่าวันนี้ ' + p(fit.subPct) + ')' : '') + ' ของทุก ' + nf(businessDaysIn(cover.sub)) + ' วันทำการติดกัน']
        : fit.subPct != null ? ['Max substock พอใช้ ' + p(fit.subPct) + ' ของทุก ' + nf(businessDaysIn(cover.sub)) + ' วันทำการติดกัน'] : []),
      ...(night.emptyPct != null ? ['ชั้นหมดจริงเฉลี่ย ' + p(night.emptyPct) + ' ของยาที่ใช้ในแต่ละวัน'] : [])] },
  ];
}

export function ResultsTab() {
  const { state, fetchHistory, fetchDailyMetrics, refreshWhRequested, setReportTab, setRecvTab, go, goCountList, toast } = useApp(), { meds, reconcileAcks: acks, whRounds } = state;
  const [nowMs] = useState(Date.now), shelfDays = state.parFloorCoverDays, subDays = effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays);
  const today = isoDate(nowMs), nowYm = today.slice(0, 7);
  const [period, setPeriod] = useState<Period>(() => looked ?? periodKey('fy', nowYm));
  const [got, setGot] = useState<{ key: string; data: Loaded } | null>(null);
  const [failed, setFailed] = useState(false), [reload, setReload] = useState(0);
  useEffect(() => { void refreshWhRequested(); }, [refreshWhRequested]);
  const range = useMemo(() => rangeOf(period), [period]), prevP = useMemo(() => previousPeriod(period), [period]), key = period.kind + period.key;
  useEffect(() => {
    let alive = true; setFailed(false);
    const hit = cache.get(key); if (hit && Date.now() - hit.at < KEEP_MS) { setGot({ key, data: hit }); return; }
    const end = range.to < today ? range.to : today, since = rangeOf(prevP).from;
    // the ledger is the report; without the nightly figures or the sheets it still stands
    void Promise.all([fetchHistory(since, end), fetchDailyMetrics(range.from, end).catch(() => []), fetchWhRequestSheets(period.kind === 'month' && period.key === nowYm ? 24 : 120).catch(() => []), fetchParHistory().catch(() => null)])
      .then(([rows, night, sheets, par]) => { const data = { at: Date.now(), rows, night, sheets, par }; cache.set(key, data); if (alive) setGot({ key, data }); })
      .catch(() => { if (alive) { setFailed(true); toast('โหลดรายงานไม่สำเร็จ ลองใหม่อีกครั้ง'); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);
  const data = got?.key === key ? got.data : null;
  const acked = useMemo(() => new Set(acks.map((a) => a.iso)), [acks]);
  const r = useMemo(() => {
    if (!data) return null;
    const l = ledgerOf(data.rows, meds), pr = rangeOf(prevP), f = stepFigures(l, range.from, range.to, today, acked), prev = stepFigures(l, pr.from, samePointEnd(period, prevP, today) ?? pr.to, today, acked);
    const fit = maxFit(l, meds, f.from, f.to, shelfDays, subDays, nowMs), night = nightFigures(data.night), sheets = sheetFigures(data.sheets, Object.entries(whRounds).flatMap(([category, w]) => (w ? [{ category, ...w }] : [])), range.from, range.to);
    const parts = partsOf(range.from, range.to, monthsOf(period), today).map((x) => ({ ...x, f: stepFigures(l, x.from, x.to, today, acked), max: data.par ? fitOfPeriod(data.par.weeks, x.from, x.to).shelfPct : null })).filter((x) => x.f.entries > 0);
    const cabinets = cabinetFigures(l, meds, f.from, f.to).filter((c) => c.short > 0);
    const whole = prev.entries > 0 && l.start <= addDays(pr.from, 7); // the month the app was started in is no month to compare with
    const set = data.par ? { now: fitOfPeriod(data.par.weeks, range.from, range.to), prev: whole ? fitOfPeriod(data.par.weeks, pr.from, pr.to) : null } : null;
    return { f, night, parts, steps: stepsOf(f, whole ? prev : null, fit, sheets, night, { shelf: shelfDays, sub: subDays }, set), next: nextSteps(f, fit, cabinets), cabinets };
  }, [data, meds, period, prevP, range, today, acked, shelfDays, subDays, nowMs, whRounds]);
  const partial = range.to >= today, day = (iso: string) => thDate(Date.parse(iso + 'T00:00:00+07:00'));
  const cov = (x: StepFigures) => pct(x.covered, x.workdays), full = (x: StepFigures) => pct(x.lines - x.short, x.lines);
  /** where each step's single entries are kept */
  const detail = [() => go('reconcile'), () => setReportTab('replenish'), () => setReportTab('disc'), () => { setRecvTab('order'); go('receive'); }, () => setReportTab('goodsin'), () => setReportTab('rdash'), () => setReportTab('parsim')];
  const csv = async () => {
    if (!r) return;
    const out = await downloadCsv([
      ['ผลการใช้แอป', labelOf(period), 'ข้อมูล ' + day(r.f.from) + ' – ' + day(r.f.to)], [],
      ['ขั้นตอน', 'ตัวเลขหลัก', 'หน่วย', 'ช่วงก่อน', 'รายละเอียด'], ...r.steps.map((s, i) => [i + 1 + '. ' + s.title, s.main, s.unit, s.before ?? '', s.lines.join(' / ')]), [],
      ['ช่วง', 'วันทำการ', 'วันที่แนบไฟล์แล้ว', 'รายการจ่าย', 'รายการที่ตัดได้ไม่ครบ', 'ในนั้นเป็นยาที่ไม่มี substock', 'มูลค่ายาที่จ่าย', 'เติมชั้น (ครั้ง)', 'ลงเติมย้อนหลัง (ครั้ง)', 'นับหน้างาน (ครั้ง)', 'นับ substock (ครั้ง)', 'รับเข้า (ครั้ง)', 'มูลค่ารับเข้า', 'คืนยา (ครั้ง)', 'มูลค่าคืนยา', 'มูลค่ายาเสีย/หมดอายุ', 'Max ชั้นวางพอใช้ (%)'],
      ...r.parts.map(({ label, f, max }) => [label, f.workdays, f.covered, f.lines, f.short, f.shortDirect, Math.round(f.dispensedValue), f.refills, f.lateRefills, f.countsShelf, f.countsSub, f.receipts, Math.round(f.receivedValue), f.returns, Math.round(f.returnedValue), Math.round(f.lostValue), max ?? '']), [],
      ['ตู้ / ชั้น', 'ยาที่จ่าย', 'ลงแล้ว', 'รายการจ่าย', 'ตัดไม่ครบ'], ...r.cabinets.map((c) => [c.zone || 'ไม่ระบุชั้น', c.drugs, c.entered, c.lines, c.short]),
    ], REPORT_FILES.results);
    if (out === 'unavailable') toast('ดาวน์โหลดไม่ได้ในหน้านี้');
  };

  return (
    <div className="dash-print-root" data-testid="results-tab">
      <PeriodPicker period={period} onPick={(x) => { looked = x; setPeriod(x); }} nowMs={nowMs} start={periodKey} />
      <div className="dash-print-head" aria-hidden="true">
        <div className="dash-print-org"><HospitalCrest size={44} /><span><b>โรงพยาบาลกรงปินัง</b>ห้องยา ฝ่ายเภสัชกรรม</span></div>
        <div className="dash-print-title">รายงานผลการใช้แอปคลังยา</div>
        <div className="dash-print-facts">พิมพ์เมื่อ {thDate(nowMs)}</div>
      </div>
      <div className="dash-hero">
        <div className="dash-hero-glow" aria-hidden="true" />
        <div className="dash-hero-k">ผลการใช้แอป · งานเภสัชกรรม รพ.กรงปินัง</div>
        <div className="dash-hero-title" data-testid="results-title">{labelOf(period)}</div>
        {r && r.f.entries > 0 && <>
          <div className="dash-hero-range">ข้อมูล {day(r.f.from)} – {day(r.f.to)}{partial ? ' (ช่วงนี้ยังไม่จบ)' : ''}</div>
          <div className="dash-hero-kpi">
            <div className="dash-hero-val"><small>รายการที่บันทึกในแอป</small><b className="num-rise">{nf(r.f.entries)}</b><span>รายการ{r.night.usersPerDay != null ? ' · ผู้ใช้เฉลี่ย ' + r.night.usersPerDay + ' คนต่อวันทำการ' : ''}</span></div>
            <div className="dash-hero-chips"><span className="dash-hero-chip dash-hero-chip--none">แนบไฟล์ครบ {p(cov(r.f))}</span><span className="dash-hero-chip dash-hero-chip--none">ตัดได้ครบ {p(full(r.f))}</span></div>
          </div>
        </>}
      </div>
      {!data && !failed && <SkeletonList rows={6} />}
      {failed && !data && <EmptyState icon="⚠️" title="โหลดข้อมูลไม่สำเร็จ" sub="ตรวจอินเทอร์เน็ตแล้วกด “โหลดใหม่”" />}
      {r && r.f.entries === 0 && <EmptyState icon="📊" title="ช่วงนี้ยังไม่มีข้อมูล" sub="เลือกช่วงเวลาอื่นจากรายการด้านบน" />}
      {r && r.f.entries > 0 && (
        <div className="dash-body">
          <ol className="card res-steps" data-testid="results-steps">
            {r.steps.map((s, i) => (
              <li key={s.title}><button type="button" onClick={detail[i]}>
                <span className="res-ic" aria-hidden="true"><Glyph e={s.icon} size={20} /></span>
                <span className="res-tx"><b>{i + 1}. {s.title}</b>{s.lines.map((t) => <small key={t}>{t}</small>)}{s.before && <small className="res-before">ช่วงก่อน {s.before}</small>}</span>
                <span className="res-n"><b>{s.main}</b><small>{s.unit}</small></span>
                {s.meter != null && <span className="res-meter" aria-hidden="true"><i style={{ width: s.meter + '%' }} /></span>}
              </button></li>
            ))}
          </ol>
          {r.next.length > 0 && (
            <section className="card dash-card res-next" data-testid="results-next"><div className="dash-card-h"><span>{iconText('💡 ทำต่อให้ผลดีขึ้น')}</span></div><ul>{r.next.map((t) => <li key={t}>{t}</li>)}</ul></section>
          )}
          <section className="card dash-card" style={{ padding: 13, marginBottom: 12 }}>
            <div className="dash-card-h"><span>{period.kind === 'month' ? 'รายสัปดาห์' : 'รายเดือน'}</span></div>
            <div className="res-scroll"><table className="res-table" data-testid="results-table">
              <thead><tr><th>ช่วง</th><th>แนบครบ</th><th>ตัดครบ</th><th>เติม</th><th>นับ</th><th>รับเข้า (บาท)</th><th>คืนยา (บาท)</th></tr></thead>
              <tbody>{r.parts.map(({ label, f }) => <tr key={label}><td>{label}</td><td>{p(cov(f))}</td><td>{p(full(f))}</td><td>{nf(f.refills)}</td><td>{nf(f.countsShelf + f.countsSub)}</td><td>{nf(Math.round(f.receivedValue))}</td><td>{nf(Math.round(f.returnedValue))}</td></tr>)}</tbody>
            </table></div>
          </section>
          {r.cabinets.length > 0 && (
            <section className="card dash-card" style={{ padding: 13, marginBottom: 12 }} data-testid="results-cabinets">
              <div className="dash-card-h"><span>ตู้และชั้นที่ยอดยังไม่ตรง</span><small>{thRangeLabelIso(cabinetsFrom(r.f.from, r.f.to), r.f.to)}</small></div>
              <p className="muted res-cab-note">“ลงแล้ว” คือยาที่มีการเติม นับ หรือรับเข้าชั้นในแอปอย่างน้อยหนึ่งครั้งในช่วงวันนี้ ตู้ที่ลงน้อย ยอดในแอปจะไม่พอตัด</p>
              <div className="res-scroll"><table className="res-table">
                <thead><tr><th>ตู้ / ชั้น</th><th>ยาที่จ่าย</th><th>ลงแล้ว</th><th>ตัดไม่ครบ</th></tr></thead>
                <tbody>{r.cabinets.slice(0, 10).map((c) => <tr key={c.zone} data-low={leftAlone(c) ? '1' : undefined}><td>{c.zone || 'ไม่ระบุชั้น'}</td><td>{nf(c.drugs)} ตัว</td><td>{nf(c.entered)} ตัว ({p(pct(c.entered, c.drugs))})</td><td>{nf(c.short)} จาก {nf(c.lines)}</td></tr>)}</tbody>
              </table></div>
              {r.cabinets.length > 10 && <p className="muted res-cab-note">อีก {nf(r.cabinets.length - 10)} ตู้ ตัดไม่ครบรวม {nf(r.cabinets.slice(10).reduce((n, c) => n + c.short, 0))} รายการ</p>}
              <button type="button" className="btn-outline no-print" style={{ width: '100%', minHeight: 46, marginTop: 8, borderRadius: 11, fontWeight: 700 }} onClick={() => goCountList('first')}>{iconText('🔢 ไปนับทีละตู้')}</button>
            </section>
          )}
          {r.parts.length > 1 && (
            <section className="card dash-card res-charts">
              <div>
                <div className="dash-card-h"><span>แนบไฟล์ HOSxP ครบ</span><small>% ของวันทำการ</small></div>
                <Columns data={r.parts.map((x) => ({ label: x.label, value: cov(x.f) ?? 0 }))} full={100} label="แนบไฟล์ HOSxP ครบ เป็นเปอร์เซ็นต์ของวันทำการ" />
              </div>
              <div>
                <div className="dash-card-h"><span>ตัดยอดได้ครบจำนวน</span><small>% ของรายการจ่าย</small></div>
                <Columns data={r.parts.map((x) => ({ label: x.label, value: full(x.f) ?? 0 }))} full={100} label="ตัดยอดได้ครบจำนวน เป็นเปอร์เซ็นต์ของรายการจ่าย" />
              </div>
              {r.parts.some((x) => x.max != null) && <div data-testid="results-max">
                <div className="dash-card-h"><span>Max ชั้นวางพอใช้</span><small>% ของช่วง {nf(shelfDays)} วันทำการ</small></div>
                <Columns data={r.parts.filter((x) => x.max != null).map((x) => ({ label: x.label, value: Math.round(x.max!) }))} full={100} label="Max ชั้นวางที่ตั้งไว้ตอนนั้นพอใช้ เป็นเปอร์เซ็นต์" />
              </div>}
            </section>
          )}
          <details className="card dash-card res-how"><summary>ตัวเลขแต่ละตัวนับอย่างไร</summary>
            <ul>
              <li><b>แนบครบ</b> — วันทำการที่มีไฟล์ HOSxP หรือทำเครื่องหมายว่าตัดแล้ว ไม่นับเสาร์ อาทิตย์ วันหยุดราชการ และวันนี้</li>
              <li><b>ตัดได้ครบ</b> — รายการจ่ายที่ชั้นในแอปมียาพอให้ตัด ยิ่งสูงแปลว่ายอดในแอปตรงกับของจริง</li>
              <li><b>Max พอใช้</b> — นับทุกช่วง {nf(shelfDays)} วันทำการติดกันที่มีการจ่ายยา ว่า Max ชั้นที่ตั้งไว้ต้นสัปดาห์นั้นมากกว่าหรือเท่ากับที่จ่ายหรือไม่ ยาที่ไม่มี substock ใช้ช่วงเต็มรอบเบิก</li>
              <li><b>มูลค่า</b> — คิดจากราคาขายปัจจุบันในรายการยา ไม่ใช่ราคาทุน (แดชบอร์ดคืนยาใช้ราคาวันที่คืน จึงต่างกันได้เล็กน้อย)</li>
              <li><b>ช่วงก่อน</b> — {partial ? 'เทียบจำนวนวันเท่ากัน เพราะช่วงนี้ยังไม่จบ' : 'ทั้งช่วงก่อนหน้า (' + shortLabelOf(prevP) + ')'}</li>
              <li>ไม่นับรายการที่ยกเลิก และไม่มีชื่อผู้ป่วยหรือผู้ใช้ในรายงานนี้</li>
            </ul>
          </details>
        </div>
      )}
      <div className="no-print res-acts">
        <button type="button" className="btn-primary" data-testid="results-print" disabled={!r} onClick={() => window.print()}>{iconText('🖨 พิมพ์ / บันทึกเป็น PDF')}</button>
        <button type="button" className="btn-outline" data-testid="results-csv" disabled={!r} onClick={() => void csv()}>↓ Export CSV</button>
        <button type="button" className="btn-outline" onClick={() => { cache.clear(); setGot(null); setReload((n) => n + 1); }}>↻ โหลดใหม่</button>
      </div>
    </div>
  );
}

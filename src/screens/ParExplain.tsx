import { iconText } from '../components/Glyph';
// "ทำไมได้เลขนี้" — shows, for ONE med, every number suggestPar() used to arrive at its suggested
// Max / Min / par substock (parBreakdown — the same computation, not a copy), next to what's set
// now, plus an expiry-risk read the formula itself does NOT use. For the pharmacist to judge, not to act.
import { useApp } from '../store/AppContext';
import { parBreakdown, effectiveSubCoverDays, floorMinOf, shelfParFor, usesSubstock, subQty, daysOfStockLeft, daysUntil, type ModelPar, type ParBreakdown } from '../store/selectors';
import { comingWeekdays, dayProfileOf, plainWeekdays } from '../utils/dayPar';
import { isoDate, nf } from '../utils/format';
import { WEEKDAY_CLINICS, WEEKDAY_NAME } from '../data/clinics';
import type { Med } from '../types';

const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('th-TH');

/** What an ordinary week looks like for a drug whose weekdays differ: use per weekday, and the shelf Min/Max that go with it (utils/dayPar.ts). */
function ByWeekday({ med }: { med: Med }) {
  const w = dayProfileOf(med.parForecast?.wd);
  if (!w || !usesSubstock(med)) return null;
  const today = comingWeekdays(isoDate(Date.now()), 1)[0];
  return (
    <div data-testid="par-by-weekday">
      <div style={{ fontSize: 12, fontWeight: 700, margin: '10px 0 4px' }}>Min / Max หน้างานในแต่ละวัน</div>
      <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
        <thead><tr className="muted"><th style={{ textAlign: 'left' }}>วัน</th><th>ใช้เฉลี่ย</th><th>Min</th><th>Max</th></tr></thead>
        <tbody>
          {[1, 2, 3, 4, 5].map((wd) => {
            const p = shelfParFor(med, (n) => plainWeekdays(wd, n)), clinic = WEEKDAY_CLINICS[wd]?.replace(/^[^:]*: */, '');
            return (
              <tr key={wd} style={{ textAlign: 'center', borderTop: '1px solid var(--border-soft)', background: wd === today ? 'var(--bg-subtle)' : undefined, fontWeight: wd === today ? 700 : 400 }}>
                <td style={{ textAlign: 'left', padding: '5px 4px' }}>{WEEKDAY_NAME[wd]}{clinic && <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>{clinic}</div>}</td>
                <td>{f1(w.q[wd - 1]!)}</td><td>{nf(p.min)}</td><td>{nf(p.max)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>
        {med.parLocked ? 'ยาตัวนี้ล็อก Min/Max ไว้ จึงใช้ค่าที่ทีมตั้งเท่ากันทุกวัน' : `คิดจากยอดจ่ายจริงแยกตามวัน ย้อนหลังได้ถึง 6 เดือน · Min ดู 2 วันทำการข้างหน้า Max ดู ${w.cover} วัน จึงสูงขึ้นตั้งแต่ก่อนวันที่ใช้มาก · สัปดาห์ที่มีวันหยุดราชการ ค่าจะต่างจากตารางนี้`}
      </div>
    </div>
  );
}

export function ParExplain({ med }: { med: Med }) {
  const { state } = useApp();
  const b = parBreakdown(med, state.parFloorCoverDays, effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays));
  const row = (label: string, value: React.ReactNode, note?: React.ReactNode) => (
    <div style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--border-soft)', fontSize: 12, lineHeight: 1.5 }}>
      <div className="muted" style={{ flex: '0 0 38%' }}>{label}</div>
      <div style={{ flex: 1 }}><b>{value}</b>{note ? <div className="muted" style={{ fontSize: 11 }}>{note}</div> : null}</div>
    </div>
  );

  const outflowNote = b && med.outflow ? `มาจากใบเบิกและการเติมชั้น: ยาออกจาก substock จริงวันละ ${f1(med.outflow.perDay)} ${med.unit} มากกว่าที่ HOSxP เห็น (คิดจาก HOSxP อย่างเดียวได้น้อยกว่านี้) × ${b.subDays} วัน × 1.25` : '';

  // The nightly model (utils/parModel.ts): five short lines instead of a stack of rules.
  const CLASS = { A: 'กลุ่ม A ยามูลค่าสูง เผื่อน้อย', B: 'กลุ่ม B ปานกลาง', C: 'กลุ่ม C ยาราคาต่ำ เผื่อมาก' } as const;
  const modelRows = (x: ParBreakdown, m: ModelPar) => {
    const f = m.forecast, own = Math.round(f.cycle.w === m.cycleDays ? f.cycle.own * 100 : 0), unit = med.unit, boost = x.stockoutBoost > 1 ? ` เผื่อเพิ่ม ×${f1(x.stockoutBoost)} เพราะชั้นเคยหมดจริงบ่อย` : '';
    const why = (by: ModelPar['floorBy'] | ModelPar['subBy'], run: string) => (by === 'case' ? `เท่ากับใบสั่งก้อนใหญ่ปกติ 1 ครั้ง (${nf(x.p90 ?? 0)}) ซึ่งมากกว่า${run}` : by === 'typed' ? `มาจากตัวคูณเผื่อที่ทีมตั้งเอง ×${f1(x.volatility.manual)} ซึ่งมากกว่า${run}` : by === 'floor' ? 'เท่ากับ Max หน้างาน เพื่อให้เติมชั้นได้อย่างน้อยหนึ่งรอบ' : run);
    const cycle = `ยอดใช้ ${m.cycleDays} วันทำการ (${x.subDays} วัน) ในช่วงที่ใช้หนัก ${nf(Math.ceil(m.cycleNeed))} ${unit}`, cycleNote = own > 0 ? ` · ${own}% มาจากรอบที่หนักจริงของยาตัวนี้ ที่เหลือจากอัตราใช้บวกส่วนเผื่อ` : '';
    return (
      <>
        {row('1) อัตราใช้', `${f1(f.rate)} ${unit}/วันทำการ`, <>ค่าสูงสุดของเฉลี่ย 10, 20 และ 40 วันทำการล่าสุด จากไฟล์ HOSxP {nf(f.days)} วันทำการ · เดือนล่าสุด {nf(x.used30)} {x.usedPrev30 ? <>เดือนก่อน {nf(x.usedPrev30)}</> : null}</>)}
        {row('2) กลุ่มตามมูลค่าที่ใช้', CLASS[f.cls], med.had ? 'ยา High Alert ไม่ถูกจัดเป็นกลุ่ม A จึงเผื่อมากกว่ายามูลค่าสูงทั่วไป' : 'ยิ่งมูลค่าการใช้สูง ยิ่งเผื่อน้อย เพราะของค้างมีต้นทุน')}
        {row('3) Max (par หน้างาน)', `${nf(x.hasSubstock ? x.floor : x.usageMax)} ${unit}`, x.floorDrivenBy === 'outflow' ? outflowNote : why(m.floorBy, x.hasSubstock ? `ยอดใช้ ${x.floorDays} วันทำการในช่วงที่ใช้หนัก ${nf(Math.ceil(m.shelfNeed))} ${unit}` : cycle + ' (ไม่มี substock ชั้นต้องอยู่ได้จนของจากคลังใหญ่มา)') + boost)}
        {row('4) Min (จุดเติม)', `${nf(x.min)} ${unit}`, x.min < Math.floor(m.minNeed) ? `จำกัดไม่เกิน 70% ของ Max (${x.hasSubstock ? '2 วันที่ใช้หนัก' : 'ครึ่งรอบ'}ใช้ ${nf(Math.ceil(m.minNeed))}) ไม่ให้ต้องเติมทีละนิดทุกเช้า` : x.hasSubstock ? 'พอใช้ 2 วันทำการในช่วงที่ใช้หนัก เหลือน้อยกว่านี้ให้เติม' : 'พอใช้ครึ่งรอบเบิก เหลือน้อยกว่านี้ให้เตรียมเบิก')}
        {x.hasSubstock && row('5) par substock', `${nf(x.usageMax)} ${unit}`, x.subDrivenBy === 'outflow' ? outflowNote : why(m.subBy, cycle) + (m.subBy === 'run' ? cycleNote : '') + boost)}
      </>
    );
  };

  // Expiry read — informational only (the formula has no expiry ceiling).
  const lots = state.lots.filter((l) => l.medId === med.id && l.qty > 0 && l.exp != null);
  const nearestExpDays = lots.length ? Math.min(...lots.map((l) => daysUntil(l.exp as number))) : null;
  const daysLeft = daysOfStockLeft(state, med);

  return (
    <details className="card" style={{ padding: '8px 12px', marginBottom: 9 }} data-testid="par-explain">
      <summary className="disclosure" style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 700, minHeight: 36, display: 'flex', alignItems: 'center', gap: 6 }}>{iconText('🔍 ทำไมได้เลขนี้ (ที่มาของค่าแนะนำ Min / Max / par)')}</summary>
      {!b ? (
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, padding: '6px 0' }}>ยานี้ยังไม่มียอดใช้ใน 30 วัน — ระบบจึงไม่แนะนำ par (ไม่เดาจากข้อมูลที่ไม่มี) ตัวเลขที่ตั้งไว้เป็นค่าที่คนตั้งเอง</div>
      ) : (
        <div>
          {b.model ? modelRows(b, b.model) : <>
          {row('1) ยอดใช้', `เดือนล่าสุด ${nf(b.used30)} · เดือนก่อน ${b.usedPrev30 ? nf(b.usedPrev30) : '—'} ${med.unit}`,
            b.monthlyRule === 'recent' ? '10 วันทำการล่าสุดใช้มากกว่าค่าเฉลี่ยเดือน (' + (med.recentDailyRate ?? 0).toFixed(1) + ' ' + med.unit + '/วันทำการ) จึงใช้อัตราล่าสุด — ตามทันเมื่อยอดใช้เพิ่มขึ้น'
              : b.monthlyRule === 'single' ? 'มีข้อมูลเดือนเดียว จึงใช้เดือนล่าสุดอย่างเดียว'
              : b.monthlyRule === 'blend' ? 'ถ่วง 70% เดือนล่าสุด + 30% เดือนก่อน (ตามทันเมื่อใช้เพิ่มขึ้น)'
                : 'เดือนล่าสุดต่ำกว่าเดือนก่อน จึงใช้ค่าเฉลี่ยสองเดือน ไม่ให้ par หดตามเดือนที่เงียบ')}
          {row('2) อัตราใช้ต่อวัน', `${f1(b.daily)} ${med.unit}/วันทำการ`,
            <>หารยอดด้วย ~19.95 วันทำการใน 30 วัน (หักวันหยุดราชการ){b.cappedByP90 ? <> · <span style={{ color: 'var(--amber-ink)' }}>ถูกตัดที่ค่าวันใช้สูงสุดแบบตัดค่าผิดปกติ (P90 = {nf(b.p90 ?? 0)}) เพราะยอดเฉลี่ยมีวันผิดปกติปนอยู่</span></> : null}</>)}
          {row('3) วันที่ต้องครอบคลุม', `ชั้นหน้างาน ${b.floorDays} วัน · substock ${b.subDays} วัน`,
            b.hasSubstock ? 'ชั้นหน้างานเติมจาก substock ได้เร็ว จึงใช้รอบสั้น' : 'ยานี้ไม่มี substock — ชั้นหน้างานต้องรอด จนกว่าของจากคลังใหญ่จะเข้า จึงใช้รอบยาว (นับเป็นวันปฏิทิน คิดอัตราใช้เฉลี่ยรวมเสาร์-อาทิตย์ เหมือน par substock)')}
          {row('4) ตัวคูณความเสี่ยง', b.hasSubstock
            ? `ชั้นหน้างานเผื่อ ×${f1(b.shelfBuffer)} (ผันผวน ×${f1(b.volatility.effective)} / วันในสัปดาห์ ×${f1(b.weekdayEffective)} เลือกตัวที่ใหญ่กว่า) · high alert ×${f1(b.criticalityFactor)} · เคยขาดบ่อย ×${f1(b.stockoutBoost)}`
            : `ผันผวน ×${f1(b.volatility.effective)} · วันในสัปดาห์ ×${f1(b.weekdayEffective)} · high alert ×${f1(b.criticalityFactor)} · เคยขาดบ่อย ×${f1(b.stockoutBoost)}`,
            <>ผันผวน = ค่าที่ใหญ่กว่าระหว่างที่ตั้งเอง ({f1(b.volatility.manual)}) กับที่คำนวณจากการใช้จริง ({b.volatility.auto != null ? f1(b.volatility.auto) : 'ยังไม่มีข้อมูล'}) · ตัวคูณวันในสัปดาห์/high alert ใช้กับชั้นหน้างานเท่านั้น{b.hasSubstock && <> · <b>ชั้นหน้างานที่มี substock หนุนหลัง</b> ไม่คูณ “ผันผวน” กับ “วันในสัปดาห์” ซ้อนกัน (สองตัวนี้กันเรื่องเดียวกัน) — ใช้ตัวที่ใหญ่กว่าตัวเดียว และส่วนที่คำนวณจากการใช้จริงถูกจำกัดไม่เกิน ×1.5 (ค่าที่ตั้งเองสูงกว่านั้นยังใช้ตามที่ตั้ง)</>}{b.weekdayFactor > 1 && <> · วันที่ใช้เยอะสุด ×{f1(b.weekdayFactor)} คิดเฉพาะ 1 วันในช่วงที่ต้องครอบคลุม (ไม่คูณทุกวัน)</>}</>)}
          {row('5) Max (par หน้างาน)', `${nf(b.hasSubstock ? b.floor : b.usageMax)} ${med.unit}`,
            b.floorDrivenBy === 'outflow' ? outflowNote
              : b.floorDrivenBy === 'p90'
              ? <>มาจาก<b>ยอดใช้ต่อวันจริงที่เปอร์เซ็นไทล์ 90</b> ({nf(b.dayP90 ?? 0)}) × {b.floorDays} วัน{(b.dayP90 ?? 0) * b.floorDays > (b.p90Max ?? 0) ? <> = {nf(Math.ceil((b.dayP90 ?? 0) * b.floorDays))} แต่จำกัดไม่เกิน 1.25 เท่าของยอดใช้จริง {b.floorDays} วันที่หนักที่สุด → {nf(b.p90Max ?? 0)}</> : <> = {nf(b.p90Max ?? 0)}</>} สูงกว่าค่าจากอัตราเฉลี่ย ({nf(b.avgFloor)}) และยอดใช้ช่วงหนักจริง ({nf(b.historyMax ?? 0)}) — เผื่อให้ทุกวันจนถึงรอบเติมเป็นวันที่ใช้มาก</>
              : b.floorDrivenBy === 'history'
              ? <>มาจาก<b>ประวัติการใช้จริง</b>: ยอดใช้ {b.hasSubstock ? b.floorDays : Math.round(b.floorDays * 5 / 7)} วันทำการติดกันที่สูงสุด 95% ของช่วงที่ผ่านมา ({nf(b.historyMax ?? 0)}) สูงกว่าค่าจากอัตราเฉลี่ย ({nf(b.avgFloor)}) — กันชั้นหมดในช่วงที่ใช้หนักจริง</>
              : b.floorDrivenBy === 'peak'
              ? <>มาจากค่าวันใช้สูงสุด ({nf(b.peakFloor)}) ซึ่งสูงกว่าค่าจากอัตราเฉลี่ย ({nf(b.avgFloor)}) — ยานี้ใช้เป็นก้อนใหญ่เป็นครั้งคราว</>
              : <>มาจากอัตราเฉลี่ย ({nf(b.avgFloor)}) สูงกว่าค่าวันใช้สูงสุด ({nf(b.peakFloor)})</>)}
          {row('6) Min (จุดเติม)', `${nf(b.min)} ${med.unit}`,
            b.hasSubstock && b.floor >= 4 && b.p90Min != null && b.p90Min > b.min ? 'จำกัดไม่เกิน 70% ของ Max (ยอดใช้ 2 วันที่หนักคือ ' + nf(b.p90Min) + ') — Min ชิด Max เกินไปจะต้องเติมทีละนิดทุกเช้า' : b.p90Min != null && b.min > 0 && b.min === Math.min(b.floor - 1, b.p90Min) ? 'ไม่ต่ำกว่ายอดใช้ต่อวันที่เปอร์เซ็นไทล์ 90 × 2 วัน (' + nf(b.p90Min) + ((b.dayP90 ?? 0) * 2 > b.p90Min ? ', จำกัดไม่เกิน 1.25 เท่าของยอดใช้จริง 2 วันที่หนักที่สุด' : '') + ') — เหลือน้อยกว่านี้ต้องเติมทันที'
              : b.historyMin != null && b.min > 0 && b.min === Math.min(b.floor - 1, b.historyMin, Math.round(b.floor * 0.7)) ? 'ไม่ต่ำกว่ายอดใช้ 2 วันทำการติดกันที่สูงสุด 95% จากประวัติจริง (' + nf(b.historyMin) + ', ไม่เกิน 70% ของ Max) — เหลือน้อยกว่านี้ต้องเติมทันที' : b.minBy === 'usage' ? 'คำนวณจากอัตราใช้ × ครึ่งหนึ่งของวันที่ครอบคลุม' : 'ครึ่งหนึ่งของ Max (ยาที่ Max มาจากวันใช้สูงสุด/ค่าเฉลี่ยให้ Min สูงกว่า Max)')}
          {b.hasSubstock && row('7) par substock', `${nf(b.usageMax)} ${med.unit}`,
            b.subDrivenBy === 'outflow' ? outflowNote : b.subDrivenBy === 'history' ? `มาจากประวัติการใช้จริง: ยอดใช้ ${Math.round(b.subDays * 5 / 7)} วันทำการติดกันที่สูงสุด 95% ของช่วงที่ผ่านมา (${nf(b.historySub ?? 0)}) สูงกว่าค่าจากอัตราเฉลี่ย (${nf(b.avgSub)})` : b.subDrivenBy === 'floor' ? 'ไม่ต่ำกว่า par หน้างาน (เติมชั้นได้อย่างน้อยหนึ่งรอบ)' : b.subDrivenBy === 'peak' ? 'มาจากค่าวันใช้สูงสุด' : `จากอัตราเฉลี่ยแบบวันปฏิทิน × ${b.subDays} วัน × ตัวคูณผันผวน/เคยขาดบ่อย`)}
          </>}
          {b.sheetMin != null && row((b.model ? (b.hasSubstock ? '6' : '5') : b.hasSubstock ? '8' : '7') + ') ขั้นต่ำจากชีตใบเบิก', `${nf(b.sheetMin)} ${med.unit}`,
            `จากการใช้จริงได้ ${nf(b.usageMax)} แต่ไม่ลดต่ำกว่าชีตใบเบิก (หรือค่าที่ตั้งอยู่ ถ้าตั้งไว้ต่ำกว่าชีต) — ถ้าทีมต้องการน้อยกว่านี้ แก้ Max เองได้ที่หน้ารายการยา`)}
          <div data-testid="par-sources">
            <div style={{ fontSize: 12, fontWeight: 700, margin: '10px 0 4px' }}>{b.hasSubstock ? 'Max substock' : 'Max ชั้น'} จากข้อมูล 3 แหล่ง</div>
            {row('ตัดยอด HOSxP', `${nf(b.sources.hosxp)} ${med.unit}`, 'ตัวหลัก')}
            {b.hasSubstock && row('เบิก substock เข้าชั้น', b.sources.refills ? `${nf(b.sources.refills)} ${med.unit}` : 'ข้อมูลยังไม่พอ', b.sources.refills ? 'ดันขึ้นได้อย่างเดียว' : 'ต้องมีบันทึกเติมชั้นอย่างน้อย 4 วัน ห่างกันรวม 4 สัปดาห์')}
            {row('ชีตใบเบิกเดิม', b.sources.sheet ? `${nf(b.sources.sheet)} ${med.unit}` : 'ไม่มีในชีต', b.sources.sheet ? 'เป็นขั้นต่ำ ไม่ดันขึ้นเกินค่าที่ทีมตั้งไว้' : null)}
            {row('ค่าที่ใช้', `${nf(b.hasSubstock ? b.sub : b.floor)} ${med.unit}`, b.sheetMin != null ? 'มาจากชีต' : b.outflowMax != null ? 'มาจากการเบิก substock' : 'มาจาก HOSxP')}
          </div>
          <div style={{ fontSize: 12, fontWeight: 700, margin: '10px 0 4px' }}>เทียบกับที่ตั้งอยู่ตอนนี้</div>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead><tr className="muted"><th style={{ textAlign: 'left' }}> </th><th>ตั้งอยู่</th><th>ค่าแนะนำ</th><th>ต่าง</th></tr></thead>
            <tbody>
              {([['Max', med.parFloor, b.floor], ['Min', floorMinOf(med), b.min], ...(b.hasSubstock ? [['par substock', med.parSub, b.sub]] : [])] as [string, number, number][]).map(([lab, cur, sug]) => {
                const diff = sug - cur; const pct = cur > 0 ? Math.round((diff / cur) * 100) : null;
                return (
                  <tr key={lab} style={{ textAlign: 'center' }}>
                    <td style={{ textAlign: 'left' }}>{lab}</td><td>{nf(cur)}</td><td>{nf(sug)}</td>
                    <td style={{ color: Math.abs(pct ?? 100) >= 40 ? 'var(--amber-ink)' : 'var(--muted)', fontWeight: Math.abs(pct ?? 100) >= 40 ? 700 : 400 }}>{diff > 0 ? '+' : ''}{nf(diff)}{pct !== null ? ' (' + (pct > 0 ? '+' : '') + pct + '%)' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ByWeekday med={med} />
      <div style={{ fontSize: 12, fontWeight: 700, margin: '10px 0 4px' }}>ความเสี่ยงหมดอายุ (ข้อมูลประกอบ — สูตรข้างบนไม่ได้ใช้ตัวนี้)</div>
      <div style={{ fontSize: 11.5, lineHeight: 1.6 }}>
        {nearestExpDays === null ? <span className="muted">ไม่มีล็อตที่ระบุวันหมดอายุ</span> : (
          <>ล็อตที่หมดอายุเร็วที่สุดอีก <b>{nf(nearestExpDays)}</b> วัน{daysLeft !== null ? <> · ยอดรวม (หน้างาน {nf(med.floor)} + substock {nf(subQty(state, med.id))}) ใช้ได้ประมาณ <b>{nf(daysLeft)}</b> วัน</> : null}
            {daysLeft !== null && nearestExpDays >= 0 && daysLeft > nearestExpDays ? <div style={{ color: 'var(--red)', background: 'var(--red-bg)', borderRadius: 8, padding: '6px 8px', marginTop: 4 }}>{iconText('⚠ ของที่มีอยู่ใช้ไม่หมดก่อนหมดอายุ — พิจารณาลดการเบิกเพิ่ม/ใช้ล็อตเก่าก่อน และอย่าตั้ง par สูงขึ้น')}</div> : null}</>
        )}
      </div>
      <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 8 }}>ตัวเลขนี้เป็นค่าแนะนำจากสถิติเท่านั้น — ไม่ได้รวมความจุชั้นวางและเพดานวันหมดอายุ เภสัชกรเป็นผู้ตัดสินใจ (ดูผลทดสอบย้อนหลังได้ที่ รายงาน → ทดสอบ Min/Max ย้อนหลัง)</div>
    </details>
  );
}

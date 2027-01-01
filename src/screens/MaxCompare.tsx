import { MedText } from '../components/SameName';
import { iconText } from '../components/Glyph';
import { useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { BottomSheet } from '../components/BottomSheet';
import { bulkOf, compareSheetMax, effectiveSubCoverDays, type SheetMaxComparison, type SheetMaxVerdict } from '../store/selectors';
import { SHEET_MAX } from '../data/sheetMax';
import { REQ_CATEGORIES } from '../data/reqCategories';
import { downloadCsv } from '../utils/csv';
import { nf, isoDate } from '../utils/format';
import type { Med } from '../types';

// Real-world request: "ใช้ข้อมูล max จากชีท และ max จากการคำนวณในการใช้จริงในแอป มาเปรียบเทียบกัน" —
// the old Google-Sheet requisition's hand-typed Max (data/sheetMax.ts) next to the Max the app
// derives from real HOSxP usage (compareSheetMax, selectors.ts). Read-only: nothing here writes to a
// med; it exists so the sheet's numbers can be reviewed (and the par adjusted in MedsScreen) before
// the app replaces the sheet.
const VERDICT: Record<SheetMaxVerdict, { label: string; short: string; color: string; bg: string }> = {
  sheet_low: { label: 'ชีตต่ำกว่า — เสี่ยงของไม่พอ', short: 'ชีตต่ำกว่า', color: 'var(--red)', bg: 'var(--red-bg)' },
  close: { label: 'ใกล้เคียงกัน', short: 'ใกล้เคียง', color: 'var(--green)', bg: 'var(--green-tint)' },
  sheet_high: { label: 'ชีตสูงกว่า — อาจสต๊อกเกิน', short: 'ชีตสูงกว่า', color: 'var(--amber-ink)', bg: 'var(--amber-bg)' },
  no_usage: { label: 'แอปยังไม่มีสถิติการใช้', short: 'ไม่มีสถิติ', color: 'var(--muted)', bg: 'var(--bg-card)' },
};
const ORDER: SheetMaxVerdict[] = ['sheet_low', 'sheet_high', 'close', 'no_usage'];
const CAT_LABEL: Record<string, string> = Object.fromEntries(REQ_CATEGORIES.map((c) => [c.id, c.label]));

interface Row { med: Med; cmp: SheetMaxComparison; sheetNo: number; category: string }

export default function MaxCompare() {
  const { state, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [verdict, setVerdict] = useState<SheetMaxVerdict | 'all'>('all');
  const [cat, setCat] = useState<string>('all');

  const rows: Row[] = useMemo(() => {
    const sub = effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays);
    const out: Row[] = [];
    for (const m of state.meds) {
      const s = SHEET_MAX[m.id];
      if (!s || !m.active || bulkOf(m)) continue; // a drug counted in another unit there cannot be compared
      out.push({ med: m, cmp: compareSheetMax(m, s.max, state.parFloorCoverDays, sub), sheetNo: s.sheetNo, category: s.category });
    }
    // worst first: the further the ratio sits from 1 (either way), the earlier it shows
    const dist = (r: Row) => (r.cmp.ratio == null ? -1 : Math.abs(Math.log(Math.max(r.cmp.ratio, 0.01))));
    return out.sort((a, b) => ORDER.indexOf(a.cmp.verdict) - ORDER.indexOf(b.cmp.verdict) || dist(b) - dist(a));
  }, [state.meds, state.parFloorCoverDays, state.parSubCoverDays, state.effectiveLeadTimeDays]);

  const counts = useMemo(() => {
    const c: Record<SheetMaxVerdict, number> = { sheet_low: 0, close: 0, sheet_high: 0, no_usage: 0 };
    rows.forEach((r) => { if (cat === 'all' || r.category === cat) c[r.cmp.verdict]++; });
    return c;
  }, [rows, cat]);
  const shown = rows.filter((r) => (cat === 'all' || r.category === cat) && (verdict === 'all' || r.cmp.verdict === verdict));
  const chip = (active: boolean) => ({ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--grad-brand)' : 'var(--bg-card)', color: active ? '#fff' : 'var(--ink)' });

  const exportCsv = async () => {
    const header = ['หมวด', 'ลำดับในชีต', 'รายการยา', 'หน่วย', 'Max ชีต', 'Max จากการใช้จริงในแอป', 'par ที่ตั้งไว้ในแอปตอนนี้', 'ชีต ÷ แอป', 'ผล'];
    const body = rows.map((r) => [CAT_LABEL[r.category] ?? r.category, r.sheetNo, r.med.name, r.med.unit, r.cmp.sheetMax, r.cmp.appMax ?? '', r.cmp.currentPar, r.cmp.ratio == null ? '' : Math.round(r.cmp.ratio * 100) / 100, VERDICT[r.cmp.verdict].short]);
    const outcome = await downloadCsv([header, ...body], 'เทียบ-Max-ชีต-กับแอป_' + isoDate(Date.now()) + '.csv');
    toast(outcome === 'saved' ? 'ดาวน์โหลดตารางเทียบ Max แล้ว' : outcome === 'declined' ? 'ยกเลิกการดาวน์โหลด' : 'ดาวน์โหลดไม่สำเร็จ');
  };

  if (!rows.length) return null;
  return (
    <>
      <button
        type="button" data-testid="open-max-compare" onClick={() => setOpen(true)} className="btn-outline"
        style={{ width: '100%', padding: 10, borderRadius: 11, fontSize: 12.5, fontWeight: 600, minHeight: 42, marginBottom: 8 }}
      >
        {iconText('📊 เทียบ Max ชีตใบเบิกเดิม ↔ Max จากการใช้จริงในแอป')}
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="เทียบ Max ชีตใบเบิก กับ Max จากการใช้จริง">
        <div data-testid="max-compare" style={{ display: 'grid', gap: 10 }}>
          <div className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
            “Max ชีต” คือค่าที่เคยพิมพ์ไว้ในชีตใบเบิกเดิม (ธ.ค. 2569) · “Max จากการใช้จริง” คือค่าที่แอปคำนวณจากยอดจ่าย HOSxP และรอบเบิกของแต่ละยา (par substock) — ใช้ตรวจว่าค่าไหนต่ำไปหรือสูงไป แล้วปรับที่หน้ารายการยา (ที่นี่ไม่แก้ข้อมูล) · ปุ่ม “ใช้ค่าแนะนำ” จะไม่ลดยาที่ตั้ง Max ไว้เท่าชีตแล้วให้ต่ำกว่าชีต
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="chip" style={chip(verdict === 'all')} onClick={() => setVerdict('all')}>ทั้งหมด {nf(rows.filter((r) => cat === 'all' || r.category === cat).length)}</button>
            {ORDER.map((v) => (
              <button key={v} type="button" className="chip" data-testid={'mc-' + v} style={chip(verdict === v)} onClick={() => setVerdict(verdict === v ? 'all' : v)}>{VERDICT[v].short} {nf(counts[v])}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="chip" style={chip(cat === 'all')} onClick={() => setCat('all')}>ทุกหมวด</button>
            {REQ_CATEGORIES.map((c) => (
              <button key={c.id} type="button" className="chip" style={chip(cat === c.id)} onClick={() => setCat(cat === c.id ? 'all' : c.id)}>{c.label}</button>
            ))}
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            {shown.map((r) => {
              const v = VERDICT[r.cmp.verdict];
              return (
                <div key={r.med.id} data-testid="mc-row" data-verdict={r.cmp.verdict} style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35 }}><MedText m={r.med} /></div>
                    <span style={{ flex: 'none', fontSize: 11, fontWeight: 700, color: v.color, background: v.bg, borderRadius: 999, padding: '2px 8px' }}>{v.short}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, marginTop: 4 }}>
                    <span>ชีต <b>{nf(r.cmp.sheetMax)}</b></span>
                    <span>แอป <b>{r.cmp.appMax == null ? '—' : nf(r.cmp.appMax)}</b></span>
                    {r.cmp.ratio != null && <span className="muted">ชีต = {Math.round(r.cmp.ratio * 100)}% ของแอป</span>}
                    <span className="muted">par ตอนนี้ {nf(r.cmp.currentPar)} {r.med.unit}</span>
                  </div>
                </div>
              );
            })}
            {!shown.length && <div className="muted" style={{ fontSize: 13, padding: 8 }}>ไม่มีรายการในตัวกรองนี้</div>}
          </div>
          <button type="button" className="btn-outline" data-testid="mc-export" onClick={exportCsv} style={{ padding: 11, borderRadius: 11, fontSize: 13, fontWeight: 600, minHeight: 44 }}>{iconText('⬇️ ดาวน์โหลดตารางเทียบ (CSV)')}</button>
        </div>
      </BottomSheet>
    </>
  );
}

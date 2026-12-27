import { iconText } from '../components/Glyph';
import { useMemo } from 'react';
import { useApp } from '../store/AppContext';
import { requisitionRoundFor, roundKeyOf, roundLabel } from '../utils/requisitionRounds';
import { SHEET_MAX } from '../data/sheetMax';
import { reqCatsLeft, sheetHandRows } from '../store/selectors';
import { REQ_CATEGORIES } from '../data/reqCategories';
import { isoDate, thDateWithWeekday } from '../utils/format';

// Real-world request: the requisition is printed on the first working day of week 1 and week 3 of every month, and the app must replace the old
// Google Sheet completely. This panel (above the 4 print buttons) shows which round is open and whether it has been printed, and lists what the
// printed sheets cannot cover by themselves: sheet lines no drug in the app matches, and drugs the sheet listed that are switched off in the app.
export default function RequisitionStatus() {
  const { state } = useApp();
  const today = isoDate(Date.now());
  const info = useMemo(() => requisitionRoundFor(today), [today]);
  // every category sheet must be printed for the round to count as done — printing only the tablets used to show ✓ for the whole round
  const missingCats = reqCatsLeft(state.whRounds, today);
  const printedCats = REQ_CATEGORIES.filter((c) => !missingCats.includes(c));
  const unsent = printedCats.filter((c) => state.whRounds[c.id]!.sentOn === undefined).length;
  const name = roundLabel(roundKeyOf(info.current)).replace(' · ', ' ');
  const printedThisRound = missingCats.length === 0;
  const partlyPrinted = printedCats.length > 0 && !printedThisRound;

  const hand = useMemo(() => sheetHandRows(state.meds), [state.meds]);
  const offInApp = useMemo(() => {
    const byId = new Map(state.meds.map((m) => [m.id as string, m]));
    return Object.entries(SHEET_MAX)
      .filter(([id]) => { const m = byId.get(id); return !!m && !m.active && !hand.some((h) => h.whCode && h.whCode === SHEET_MAX[id]!.whCode); })
      .map(([id, s]) => ({ name: byId.get(id)!.name, category: s.category, sheetNo: s.sheetNo }))
      .sort((a, b) => a.category.localeCompare(b.category) || a.sheetNo - b.sheetNo);
  }, [state.meds, hand]);
  const catLabel = (id: string) => REQ_CATEGORIES.find((c) => c.id === id)?.label ?? id;

  const tone = printedThisRound ? (unsent ? 'amber' : 'green') : info.daysSinceDue === 0 || partlyPrinted ? 'amber' : 'red';
  const bg = tone === 'green' ? 'var(--green-tint)' : tone === 'amber' ? 'var(--amber-bg)' : 'var(--red-bg)';
  const color = tone === 'green' ? 'var(--green)' : tone === 'amber' ? 'var(--amber-ink)' : 'var(--red)';
  const nextLabel = thDateWithWeekday(info.next.iso);
  return (
    <div data-testid="requisition-status" style={{ marginBottom: 8 }}>
      <div data-testid="requisition-round" data-tone={tone} style={{ background: bg, color, borderRadius: 10, padding: '8px 11px', fontSize: 12.5, fontWeight: 600, lineHeight: 1.55, marginBottom: 6 }}>
        {printedThisRound
          ? <>{unsent ? '◐' : '✓'} ออกใบขอเบิก {name} ครบแล้ว{unsent > 0 && ' · ยังไม่บันทึกวันส่งคลัง ' + unsent + ' ใบ'} · รอบถัดไป {nextLabel} อีก {info.daysToNext} วัน</>
          : partlyPrinted
            ? <>◐ ออกใบขอเบิก {name} แล้ว {printedCats.length}/{REQ_CATEGORIES.length} หมวด — ยังไม่ออก: {missingCats.map((c) => c.label.replace(/^\S+\s/, '')).join(', ')} · รอบถัดไป {nextLabel}</>
          : info.daysSinceDue === 0
            ? <>{iconText('📅 วันนี้ถึงรอบเบิก ')}{name} — นับให้ตรงก่อน แล้วออกใบทั้ง 4 หมวดด้านล่าง</>
            : <>{iconText('⚠ รอบเบิก ')}{name} เริ่มเมื่อ {thDateWithWeekday(info.current.iso)} (เกินมา {info.daysSinceDue} วัน) — ยังไม่ได้ออกใบขอเบิก · รอบถัดไป {nextLabel}</>}
      </div>
      {(hand.length > 0 || offInApp.length > 0) && (
        <details data-testid="requisition-gaps" style={{ fontSize: 12, color: 'var(--muted)' }}>
          <summary className="disclosure" style={{ cursor: 'pointer', minHeight: 32, display: 'flex', alignItems: 'center' }}>
            ใบเบิกเดิมมี {hand.length + offInApp.length} รายการที่แอปพิมพ์ให้ไม่ได้ครบ — ดูรายการ
          </summary>
          <div style={{ lineHeight: 1.6, padding: '2px 2px 6px' }}>
            {hand.length > 0 && (
              <div><b>ไม่มียานี้ในแอปหรือปิดไว้ ({hand.length})</b> — พิมพ์เป็นแถวให้กรอกเอง: {hand.map((s) => s.name.trim()).join(' · ')}</div>
            )}
            {offInApp.length > 0 && (
              <div><b>ปิดใช้งานในแอป ({offInApp.length})</b> — ไม่ขึ้นในใบเบิก เปิดใช้งานที่หน้ารายการยาถ้ายังต้องเบิก: {offInApp.map((o) => o.name + ' (' + catLabel(o.category).replace(/^\S+\s/, '') + ')').join(' · ')}</div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

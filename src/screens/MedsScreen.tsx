import { MedText } from '../components/SameName';
import { isRealUnit } from '../utils/format';
import { useGrowing } from '../utils/useGrowing';
import { hosxpNameKey, TYPED_BUFFER_FROM } from '../store/selectors';
import { NearSpelling } from '../components/SearchNotes';
import { drugSearch } from '../utils/drugSearch';
import { Glyph, iconText } from '../components/Glyph';
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useApp } from '../store/AppContext';
import { nf, isoDate, digitsOnly, stockHoldDetail } from '../utils/format';
import { holdLine } from '../components/StockHoldBanner';
import { downloadCsv } from '../utils/csv';
import { MED_LIST_HEADER, medListRows } from '../utils/medListCsv';
import { wardOf, floorMinOf, reqCategoryOf, toneFor, subTone, isSharedMed, categoryOf, isOnStockHold, usesSubstock, daysOfStockLeft } from '../store/selectors';
import { MedDot } from '../components/MedDot';
import { Badge, HadTag } from '../components/Badge';
import { BottomSheet } from '../components/BottomSheet';
import { Qty, DaysLeftBadge, UsageRateBadge, PAR_LABEL_COLOR } from '../components/Qty';
import type { Med, MedId, Ward } from '../types';
import { EmptyState } from '../components/EmptyState';
import { SearchInput } from '../components/SearchInput';
import { CategoryPicker } from '../components/CategoryPicker';
import { FilterRow } from '../components/FilterRow';
import { flipList } from '../utils/flipList';
import { ParExplain } from './ParExplain';
import { DRUG_CATEGORIES, categoryLabel, UNCATEGORIZED } from '../data/categories';
import { FRIDGE_LOCS } from '../data/locations';
import { suggestCategoryId } from '../data/categorySuggest';
import { suggestRoute } from '../data/routeSuggest';
import { ROUTES, routeLabel, type RouteType } from '../data/routes';
import { REQ_CATEGORIES, type ReqCategory } from '../data/reqCategories';

type Filter = 'active' | 'inactive' | 'all' | 'parOne' | 'onHold' | 'incomplete';

/** Real-world request: "จาก flow งาน คิดว่าควรพัฒนาอะไรอีกครับ" — ฟีเจอร์ล่าสุดหลายตัว (รหัส
 * ชั้นวาง substock บนหน้าเติมหน้างาน, ขนาดกล่อง) มีประโยชน์เต็มที่ก็ต่อเมื่อข้อมูลยาแต่ละตัวถูก
 * กรอกไว้ครบ — ไม่มีทางรู้ได้ว่ายาตัวไหนยังขาดอยู่โดยไม่ต้องไล่เปิดทีละตัว. Checks only fields with
 * an unambiguous "this med needs it" signal (never packSize — a med with no packSize set might
 * genuinely be a loose-unit drug, not a data gap, and there is no reliable way to tell those
 * apart from the data alone):
 * - floor bin (ชั้นหน้างาน): every active med needs one, no exceptions.
 * - substock bin (ชั้น substock): only meaningful for a med that HAS a substock stage
 *   (usesSubstock() — a noSubstock med never gets one, by design, not a gap).
 * - category (หมวดกลุ่มยา): every active med should have one — categoryOf() itself falls back
 *   to UNCATEGORIZED, so "ยังไม่ระบุหมวด" never crashes anything, but that fallback is exactly
 *   the state this diagnostic is for catching and clearing out, not leaving silently forever.
 * - route (ยากิน/ยาฉีด/อื่นๆ): same reasoning as category — flagged whenever `m.route` itself is
 *   unset, even for a med effectiveRouteOf() (selectors.ts) can already guess confidently for
 *   DISPLAY purposes on TransferScreen. A live guess is not the same thing as a pharmacist having
 *   actually confirmed it: a wrong guess for one specific drug would otherwise never surface
 *   anywhere for someone to notice and correct, since TransferScreen looks identical either way. */
type MissingField = 'bin' | 'binSub' | 'category' | 'route' | 'reqCategory' | 'parFloor' | 'parSub' | 'price' | 'unit';
const MISSING_LABEL: Record<MissingField, string> = { bin: 'ชั้นหน้างาน', binSub: 'ชั้น substock', category: 'หมวดกลุ่มยา', route: 'ประเภทการให้ยา (ยากิน/ยาฉีด)', reqCategory: 'หมวดใบเบิก', parFloor: 'Max หน้างาน', parSub: 'par substock', price: 'ราคา', unit: 'หน่วย (ต้องเป็นคำ เช่น เม็ด ขวด)' };
/** Numbers that need thought (and the par guards of the full form), so they are named here but typed there. */
const IN_FORM: MissingField[] = ['parFloor', 'parSub', 'price', 'unit'];

function missingFields(m: Med): MissingField[] {
  const out: MissingField[] = [];
  if (!m.bin.trim()) out.push('bin');
  if (usesSubstock(m) && !m.binSub?.trim()) out.push('binSub');
  if (categoryOf(m) === UNCATEGORIZED) out.push('category');
  if (!m.route) out.push('route');
  // Live finding (Dec 2026): 22 drugs without a requisition category and 5 new ones without Max/par/price never showed under "ข้อมูลยังไม่ครบ" — a drug
  // with no category is on none of the four printed requisitions, and one with no Max or par is never suggested for refill or ordering.
  if (!reqCategoryOf(m)) out.push('reqCategory');
  if (!(m.parFloor > 0)) out.push('parFloor');
  if (usesSubstock(m) && !(m.parSub > 0)) out.push('parSub');
  if (!(m.price > 0)) out.push('price');
  if (!isRealUnit(m.unit)) out.push('unit');
  return out;
}

// Bug fix (mobile fit): iOS Safari auto-zooms the whole page in the instant a text input with
// a computed font-size under 16px receives focus (it assumes you need it magnified to read) —
// on an iPhone/iPad this yanked the layout out of "fits the screen" the moment anyone tapped
// into a field on this form, and stayed zoomed in until they tapped away, making data entry
// slower and more awkward than typing into a field that never needed zooming in the first
// place. 16px is the documented threshold iOS actually checks; every input on this form goes
// through this one const, so raising it here fixes every field at once.
const inputStyle = { width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', borderRadius: 10, padding: '11px 12px', fontSize: 16, minHeight: 44 };

// Bug fix: the inline per-row bin edit (setMedBin in AppContext.tsx) has always sanitized to
// uppercase-alphanumeric-only, but this form's own bin/binIpd fields just took raw typed text
// (the `uppercase` on the input was CSS display only — didn't touch the actual stored value).
// A shelf QR code (see LOCS in data/locations.ts, e.g. "A1") only ever matches a med's bin
// EXACTLY — so typing "a1", "A1 ", or "A-1" here here silently produced a bin that could never
// match its own shelf's QR code, breaking "สแกน QR ที่ชั้นวาง" for that drug with no error
// shown anywhere. Same sanitize rule as setMedBin, applied at the same point.
// Shelf code text (bin/binIpd/binSub) is never itself encoded into a QR — the printed "ฉลาก
// ตัวยา"/"ฉลากชั้นวาง substock" strip's QR always carries the med's own code (see printLabels()
// in AppContext.tsx), and this text is just what's shown on the tag next to it plus what a
// scanned FLOOR location QR (LOCS — a separate, fixed A1..D2 list, unrelated to what's typed
// here) gets string-matched against. So there was never a real QR-format reason to force
// Latin-only: this used to reject Thai script and "-" outright, even though staff naturally
// write shelf codes like "ตู้ยา-1" or "ชั้น-A" in Thai. Widened to Thai script (U+0E00-U+0E7F)
// + "-" alongside the existing A-Z0-9; length cap raised a little (8→10) since a short Thai
// label needs more code units than the equivalent Latin one.
function sanitizeBin(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9\u0E00-\u0E7F-]/g, '').slice(0, 10);
}
const WARD_COLOR: Record<Ward, string> = { opd: 'var(--green)', ipd: 'var(--ipd)' };
// Fridge-code options for a fridge med's shelf fields, split from FRIDGE_LOCS (data/locations.ts)
// so the codes offered here can never drift out of sync with what the printed ฉลากตู้เย็น sheet
// (LabelsScreen) actually generates — 'บริการ' (service) codes for the floor/dispensing fields,
// 'คลัง'/'วัคซีน' (storage) codes for the substock field.
const FRIDGE_SVC_OPTS = FRIDGE_LOCS.filter(([c]) => c.includes('SVC'));
const FRIDGE_STORE_OPTS = FRIDGE_LOCS.filter(([c]) => !c.includes('SVC'));

/** Real-world request: typing a fridge code by hand every time invites typos that then silently
 * fail to match the printed ฉลากตู้เย็น QR labels — a dropdown of the actual known codes next to
 * the free-text input (kept, in case a 5th fridge or a one-off code is ever needed) makes the
 * common case a single tap. Both stay in sync: picking from the dropdown fills the text input,
 * typing in the input still works and the dropdown just shows no match for anything outside the
 * fixed list. */
function FridgeCodeField({ value, onChange, options, style, disabled }: { value: string; onChange: (v: string) => void; options: [string, string][]; style?: CSSProperties; disabled?: boolean }) {
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      <input
        value={value}
        onChange={(e) => onChange(sanitizeBin(e.target.value))}
        placeholder={'เช่น ' + options.map(([c]) => c).join(' หรือ ')}
        disabled={disabled}
        style={{ ...inputStyle, textTransform: 'uppercase' as const, flex: 1, ...(disabled ? { background: 'var(--bg-subtle)', color: 'var(--muted)' } : {}), ...style }}
      />
      <select
        value={value}
        onChange={(e) => { if (e.target.value) onChange(e.target.value); }}
        disabled={disabled}
        aria-label="เลือกรหัสตู้เย็น"
        style={{ flex: 'none', width: 92, border: '1px solid var(--border)', borderRadius: 10, background: disabled ? 'var(--bg-subtle)' : 'var(--bg-card)', color: disabled ? 'var(--muted)' : 'var(--ink)', fontSize: 12.5, padding: '0 4px' }}
      >
        <option value="">— เลือก —</option>
        {options.map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
      </select>
    </div>
  );
}
const WARD_BG: Record<Ward, string> = { opd: 'var(--green-tint)', ipd: 'var(--ipd-bg)' };

interface MedFormValues {
  name: string;
  dosageForm: string;
  unit: string;
  price: string;
  had: boolean;
  fridge: boolean;
  bin: string;
  parSub: string;
  parFloor: string;
  floorMin: string;
  subMin: string;
  /** the weekly automatic update leaves this drug's Min/Max/par alone — Med.parLocked */
  parLocked: boolean;
  /** what the shelf place holds, in the drug's unit; blank = not known — Med.shelfCap */
  shelfCap: string;
  ward: Ward;
  noSubstock: boolean;
  volatility: string;
  // ยาที่ IPD หยิบตรงจากชั้น OPD (ไม่มีสต็อกแยก) — ดู isSharedMed()/Med.binIpd. เมื่อ true จะโชว์
  // ชั้นวางสองรหัส (OPD/IPD) แทนตัวเลือกหอผู้ป่วยเดี่ยว และ `bin`/`binIpd` ทั้งคู่บันทึกลงยา
  // รายการเดียวกัน — คนละกลไกกับ "รวมสต็อก" (mergeWardMeds) ที่ใช้ตอนมีสต็อกแยกสองรายการอยู่แล้ว
  shared: boolean;
  binIpd: string;
  // Substock's own shelf/rack code — see Med.binSub. Kept as its own field, never disabled/
  // cleared just because `noSubstock` happens to be ticked (someone may untick it again;
  // there's no reason to make them retype a code the form just erased) — the input itself is
  // only visually disabled while noSubstock is on, same treatment as par substock below it.
  binSub: string;
  category: string;
  // จำนวนหน่วยต่อกล่อง — เว้นว่างไว้ถ้ายาตัวนี้เบิกเป็นเม็ด/ชิ้นเดี่ยวได้ตามปกติ ดู Med.packSize
  packSize: string;
  // ยากิน/ยาฉีด/ฯลฯ — ดู data/routes.ts สำหรับรายการเต็ม และ Med.route's own doc comment
  // สำหรับเหตุผลที่แยกจาก category.
  route: '' | RouteType;
  // ชื่อที่ไฟล์ HOSxP อาจใช้เรียกยานี้ — หนึ่งชื่อต่อบรรทัด ดู Med.hosxpAliases's own doc comment
  hosxpAliases: string;
  // รหัสยาที่คลังยาใหญ่ใช้จริง — ดู Med.whCode's own doc comment (types.ts) สำหรับเหตุผลที่แยกจาก
  // m.code (ที่แอพสร้างให้เองอัตโนมัติ และคลังไม่ได้ใช้จริง)
  whCode: string;
  // หมวดใบเบิก 4 ประเภทเดิม (เม็ด/น้ำ/ฉีด/ภายนอก) — ดู Med.reqCategory's own doc comment (types.ts)
  // สำหรับเหตุผลที่แยกจาก route (ยากิน ครอบคลุมทั้งเม็ดและน้ำ)
  reqCategory: '' | ReqCategory;
}

function blankForm(): MedFormValues {
  // shared:true by default — most drugs at this hospital are one pooled OPD/IPD stock (IPD
  // one-day-dose pulls straight off the OPD shelf), so a brand-new med should start there and
  // let someone opt OUT (untick "เลิกใช้ร่วมกัน") for the minority that genuinely need separate
  // stock, rather than opting in every single time.
  return { name: '', dosageForm: '', unit: '', price: '', had: false, fridge: false, bin: '', parSub: '', parFloor: '', floorMin: '', subMin: '', parLocked: false, shelfCap: '', ward: 'opd', noSubstock: false, volatility: '1.10', shared: true, binIpd: '', binSub: '', category: '', packSize: '', route: '', hosxpAliases: '', whCode: '', reqCategory: '' };
}

function formFromMed(m: Med): MedFormValues {
  return {
    name: m.name, dosageForm: m.dosageForm, unit: m.unit, price: m.price ? String(m.price) : '',
    // Min: blank = still automatic (a pre-filled DEFAULT used to be saved as an explicit Min by any unrelated edit, then went stale when Max changed)
    had: m.had, fridge: !!m.fridge, bin: m.bin, parSub: String(m.parSub), parFloor: String(m.parFloor), floorMin: typeof m.floorMin === 'number' && m.floorMin <= m.parFloor ? String(m.floorMin) : '', subMin: typeof m.subMin === 'number' ? String(m.subMin) : '', parLocked: !!m.parLocked, shelfCap: m.shelfCap ? String(m.shelfCap) : '',
    ward: wardOf(m), noSubstock: !!m.noSubstock, volatility: m.volatility.toFixed(2),
    shared: isSharedMed(m), binIpd: m.binIpd || '', binSub: m.binSub || '', category: m.category || '',
    packSize: m.packSize ? String(m.packSize) : '', route: m.route || '',
    hosxpAliases: (m.hosxpAliases || []).join('\n'), whCode: m.whCode || '', reqCategory: m.reqCategory || '',
  };
}

// Shared by both addMed/updateMedFull onSubmit call sites below — splits the textarea's
// one-name-per-line text into a clean, deduped list, dropping anything blank or identical to
// the med's own name (that's already covered by the plain `name` match, no need to carry it
// twice).
function parseHosxpAliases(raw: string, name: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t || t === name.trim() || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/**
 * Real-world request: "ข้อมูลยังไม่ครบ" filter on its own only ever SAID what's missing — fixing
 * it still meant opening the full "แก้ไขข้อมูล" form per med. Inline inputs for exactly the
 * missing field(s), bound directly to the live (optimistically-updated) med so there's no local
 * component state to keep in sync — same pattern MedForm's own sibling-bin quick-edit already
 * uses (see its own "บันทึกทันทีแยกจากฟอร์มนี้" field). Lets an admin clear a whole backlog of
 * incomplete meds without leaving this filtered list.
 */
function IncompleteQuickFix({ med, missing }: { med: Med; missing: MissingField[] }) {
  const { setMedBin, setMedBinSub, setMedCategory, setMedRoute, setMedReqCategory } = useApp();
  const routeChip = (active: boolean) => ({ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--grad-brand)' : 'var(--bg-card)', color: active ? '#fff' : 'var(--ink)' });
  // Bug fix (reported live while testing): missing's live value tracks "is this STILL
  // missing right now" — if the bin input's own presence were driven by that same live value,
  // typing a single non-blank character into it (bin.trim() is now truthy) would make the
  // field stop counting as "missing" and the whole input would vanish mid-keystroke. Freeze
  // the originally-missing field set once at mount instead — this row only exists at all while
  // the med still matches the "ข้อมูลยังไม่ครบ" filter (missingFields(m).length > 0 at the call
  // site), so once every originally-missing field here is actually filled in, the whole row
  // (not just one input) correctly drops out of that filtered list on its own.
  const [frozenMissing] = useState(missing);
  return (
    <div style={{ marginTop: 6, padding: 9, background: 'var(--amber-bg)', borderRadius: 9, display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div style={{ fontSize: 11, color: 'var(--amber-ink)', fontWeight: 700 }}>
        {iconText('📋 ขาด: ')}{missing.map((f) => MISSING_LABEL[f]).join(' · ')}{missing.some((f) => IN_FORM.includes(f)) ? ' — Max / par / ราคา / หน่วย กรอกที่ปุ่ม “แก้ไขข้อมูล”' : ' — กรอกตรงนี้ได้เลย ไม่ต้องเปิดฟอร์มเต็ม'}
      </div>
      {frozenMissing.includes('bin') && (
        <label style={{ display: 'block' }}>
          <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>ชั้นหน้างาน</span>
          <input value={med.bin} onChange={(e) => setMedBin(med.id, e.target.value)} placeholder="เช่น A1 หรือ ตู้ยา-1" style={{ ...inputStyle, textTransform: 'uppercase' as const }} />
        </label>
      )}
      {frozenMissing.includes('binSub') && (
        <label style={{ display: 'block' }}>
          <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>ชั้น substock</span>
          <input value={med.binSub || ''} onChange={(e) => setMedBinSub(med.id, e.target.value)} placeholder="เช่น S12" style={{ ...inputStyle, textTransform: 'uppercase' as const }} />
        </label>
      )}
      {frozenMissing.includes('category') && (
        <label style={{ display: 'block' }}>
          <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>หมวดกลุ่มยา</span>
          <select value={med.category || ''} onChange={(e) => setMedCategory(med.id, e.target.value)} style={{ ...inputStyle, appearance: 'auto' as const }}>
            <option value="">— ยังไม่ระบุหมวด —</option>
            {DRUG_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      )}
      {frozenMissing.includes('reqCategory') && (
        <div role="group" aria-label="หมวดใบเบิก">
          <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>หมวดใบเบิกจากคลัง</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {REQ_CATEGORIES.map((c) => (
              <button key={c.id} type="button" className="chip" aria-pressed={med.reqCategory === c.id} style={routeChip(med.reqCategory === c.id)} onClick={() => setMedReqCategory(med.id, c.id)}>{iconText(c.label)}</button>
            ))}
          </div>
        </div>
      )}
      {frozenMissing.includes('route') && (
        <div>
          <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>ประเภทการให้ยา</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {ROUTES.map((r) => (
              <button key={r.id} type="button" className="chip" style={routeChip(med.route === r.id)} onClick={() => setMedRoute(med.id, med.route === r.id ? '' : r.id)}>{iconText(r.label)}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** One row of the formulary list. Memoised: opening/closing the edit sheet, typing in search or a toast used to re-render all heavy rows; now only rows
 * whose own med / stock / editing flag changed re-render (measured with 600 meds: edit-open 600 ms → see CHANGELOG). All callbacks come from one stable `actions` object. */
interface MedRowActions { ref: (id: string, el: HTMLDivElement | null) => void; hold: (id: MedId) => void; edit: (id: MedId) => void; toggle: (id: MedId) => void; del: (id: MedId) => void }
const MedRow = memo(function MedRow({ m, header, subQ, isEditing, parOneOnly, incompleteOnly, actions }: {
  m: Med; header: { label: string; items: Med[] } | null; subQ: number; isEditing: boolean; parOneOnly: boolean; incompleteOnly: boolean; actions: MedRowActions;
}) {
  const stockLeft = m.floor > 0 || subQ > 0;
  return (
  <div ref={(el) => actions.ref(m.id, el)} data-flip={m.id} style={{ borderBottom: '1px solid var(--border-soft)' }}>
    {header && (
      <div style={{ padding: '9px 13px', background: 'var(--bg-subtle)', borderBottom: '1px solid var(--border-soft)', fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>
        {header.label} · {header.items.length} รายการ
      </div>
    )}
    <div style={{ padding: '11px 13px', background: isEditing ? 'var(--green-tint)' : undefined }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 'var(--fs-med-name)', fontWeight: 700, lineHeight: 1.3, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <MedDot code={m.code} />
            <span><MedText m={m} /></span>
            {m.had && <HadTag />}
            {m.fridge && <span title="ยาตู้เย็น — ต้องแช่เย็น" style={{ color: 'var(--fridge)', fontSize: 12 }}>{iconText('🧊')}</span>}
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
            {m.code}{m.whCode ? ' · รหัสคลัง ' + m.whCode : ''} · ชั้น {isSharedMed(m) ? ('OPD ' + (m.bin || '—') + ' / IPD ' + (m.binIpd || '—')) : (m.bin || '—')}{!m.noSubstock && m.binSub ? ' · substock ' + m.binSub : ''} · {m.unit} · {nf(m.price)} บาท
          </div>
          {m.active && (
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              หน้างาน <Qty value={m.floor} tone={toneFor(m)} size={11} /> · substock <Qty value={subQ} tone={subTone(subQ, m.parSub)} unit={m.unit} size={11} />
              {/* Only surfaced under the Max=Min=1 diagnostic filter above — showing
                  the actual numbers right on the row is the whole point of that
                  filter (spot them without opening each edit form one by one). */}
              {parOneOnly && <span> · <span style={{ color: PAR_LABEL_COLOR.max, fontWeight: 700 }}>Max {nf(m.parFloor)}</span> / <span style={{ color: PAR_LABEL_COLOR.min, fontWeight: 700 }}>Min {nf(floorMinOf(m))}</span> {m.unit}</span>}
            </div>
          )}
          <div style={{ display: 'flex', gap: 5, marginTop: 5, flexWrap: 'wrap' }}>
            {/* Bug fix (real-device report, mobile overlap): UsageRateBadge used to sit
                in the title line above via marginLeft:auto — on a real phone a long
                drug name already fills that non-wrapping row, so the badge overflowed
                sideways. Moved into this already-wrapping badge row instead. */}
            <UsageRateBadge m={m} />
            {isSharedMed(m) ? (
              <Badge color="var(--green)" bg="var(--green-tint)">OPD+IPD ร่วมกัน</Badge>
            ) : (
              <Badge color={WARD_COLOR[wardOf(m)]} bg={WARD_BG[wardOf(m)]}>{wardOf(m) === 'opd' ? 'OPD' : 'IPD'}</Badge>
            )}
            {m.noSubstock && <Badge color="var(--amber-ink)" bg="var(--amber-bg)">ไม่มี substock</Badge>}
            {!!m.packSize && m.packSize > 1 && <Badge color="var(--ink)" bg="var(--bg-subtle)">เบิกเป็นกล่อง ×{nf(m.packSize)}</Badge>}
            {isOnStockHold(m) && <Badge color="var(--red)" bg="var(--red-bg)">{iconText('⏸ ขาดชั่วคราว')}</Badge>}
          </div>
          {isOnStockHold(m) && (
            <div className="muted" style={{ fontSize: 11, marginTop: 3, color: 'var(--red)' }}>
              {holdLine(m)}
            </div>
          )}
          {/* Only surfaced under the "ข้อมูลยังไม่ครบ" diagnostic filter above — same
              reasoning as parOneOnly's own inline detail: spot exactly what's missing
              without opening each med's edit form one by one. */}
          {incompleteOnly && m.active && missingFields(m).length > 0 && (
            <IncompleteQuickFix med={m} missing={missingFields(m)} />
          )}
        </div>
        {/* only the exception is labelled: "ใช้งานอยู่" on every row of a list of active drugs said nothing */}
        {!m.active && <Badge flexNone size={11} padding="4px 8px" color="var(--muted)" bg="var(--bg-subtle)">ปิดใช้งาน</Badge>}
      </div>
      {/* Editing is the daily one; the other three (used 33 times in 60 days on 449 drugs) wait behind "อื่น ๆ" instead of standing on every row. */}
      <div className="med-acts">
        <button type="button" onClick={() => actions.edit(m.id)} data-kind="main" data-on={isEditing ? '1' : '0'}>{isEditing ? 'ปิดฟอร์มแก้ไข' : 'แก้ไขข้อมูล'}</button>
        <details className="med-more"><summary aria-label={'อื่น ๆ ' + m.name}>อื่น ๆ</summary><div>
        <button
          type="button" onClick={() => actions.hold(m.id)} data-kind="hold" data-on={isOnStockHold(m) ? '1' : '0'}
          title={isOnStockHold(m) ? 'ยกเลิกขาดชั่วคราว' : 'ทำเครื่องหมายขาดชั่วคราว'} aria-label={isOnStockHold(m) ? 'ยกเลิกขาดชั่วคราว' : 'ทำเครื่องหมายขาดชั่วคราว'}
        >
          {isOnStockHold(m) ? 'เลิกขาดชั่วคราว' : 'ขาดชั่วคราว'}
        </button>
        <button type="button" onClick={() => actions.toggle(m.id)}>{m.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}</button>
        <button type="button" onClick={() => actions.del(m.id)} disabled={stockLeft} data-kind="del" title={stockLeft ? 'ยังมียอดคงเหลือ ต้องปรับยอดให้เป็น 0 ก่อน' : 'ลบถาวร'} aria-label="ลบถาวร">
          <Glyph e="bin" size={19} />
        </button>
        </div></details>
      </div>
    </div>
  </div>
  );
});

export default function MedsScreen() {
  const { state, toast, sub, addMed, updateMedFull, mergeWardMeds, mergeAllWardPairs, shareAllMeds, autoCategorizeAll, autoRouteAll, setMedBin, toggleMedActive, startStockHold, endStockHold, deleteMed, deleteAllInactiveMeds, setMedsFocusId, openScanSearch, confirmLeaveIfDirty } = useApp();
  // Real-world request: editing the master drug record is Admin-only now (was pharm+admin).
  const canEdit = state.role === 'admin';
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  // Which med's "ยาขาดชั่วคราว" sheet is open — mirrors editingId below but a separate state
  // since the two sheets are independent (never both open at once in practice, but there's no
  // reason to couple them).
  const [holdMedId, setHoldMedId] = useState<string | null>(null);
  const [wardTab, setWardTab] = useState<'all' | 'shared' | Ward>('all');
  const [catTab, setCatTab] = useState<'all' | string>('all');
  const listRef = useRef<HTMLDivElement>(null);
  const reorder = (change: () => void) => flipList(listRef.current, change);
  const [addOpen, setAddOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // Bug fix (lost-update race, audit finding): `editingMed`/`m` below is recomputed from the
  // LIVE state.meds listener on every render, so it can't itself serve as "what this edit form
  // actually started from" — another admin's concurrent save would already be reflected in it
  // before this one's own submit fires, masking the exact race this exists to catch. MedForm's
  // own `initial` prop freezes via useState(initial) ONCE at mount (see its own comment on
  // editingId's key={} forcing a remount) — this ref mirrors that same "once per editingId"
  // freeze for the full Med object, not just the form-shaped projection, so updateMedFull can
  // compare the live doc against what the admin's screen ACTUALLY showed when they opened it.
  const editBaselineRef = useRef<Med | null>(null);
  useEffect(() => {
    editBaselineRef.current = editingId ? state.meds.find((x) => x.id === editingId) ?? null : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  // A QR scan (ดูข้อมูลยา) lands here with medsFocusId set — jump straight into that med's
  // edit panel instead of leaving the person to scroll through hundreds of rows to find it.
  useEffect(() => {
    if (!state.medsFocusId) return;
    const id = state.medsFocusId;
    const target = state.meds.find((m) => m.id === id);
    setFilter('all');
    // Bug fix: this reset `filter` (active/inactive) but not the ward tab — scanning an IPD
    // med's QR while this screen's ward tab was still on "OPD" set editingId to a row that
    // the ward filter below was hiding, so nothing visibly happened (no edit panel, nothing
    // to scroll to) even though the scan itself worked fine.
    setWardTab('all');
    setCatTab('all');
    // Bug fix: this used to clear the search box instead — with a 585-item formulary and the
    // list drawn a screenful at a time, a drug far down is not on the page yet; its own name as the search puts it first.
    setQ(target ? target.name : '');
    setAddOpen(false);
    setEditingId(id);
    setMedsFocusId(null);
    window.setTimeout(() => rowRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
  }, [state.medsFocusId, state.meds, setMedsFocusId]);

  // Count for the "รวมกันเลย" bulk-merge button — same one-opd-one-ipd-only qualifying rule
  // mergeAllWardPairs() itself enforces, kept in sync here just to show an honest count.
  const mergeablePairCount = useMemo(() => {
    const byName = new Map<string, Med[]>();
    state.meds.forEach((m) => {
      if (!m.active || isSharedMed(m)) return;
      const arr = byName.get(m.name);
      if (arr) arr.push(m); else byName.set(m.name, [m]);
    });
    let n = 0;
    byName.forEach((arr) => {
      if (arr.length === 2 && arr.some((m) => wardOf(m) === 'opd') && arr.some((m) => wardOf(m) === 'ipd')) n++;
    });
    return n;
  }, [state.meds]);

  // Count for "ใช้ยาทั้งหมดร่วมกันทั้ง OPD/IPD" — every active med that isn't already shared,
  // regardless of whether it has a separate-ward counterpart at all. The common real case at a
  // formulary with no IPD records yet: mergeablePairCount above is 0 (nothing to fold two
  // records into), but this is still > 0 because every plain OPD-only med qualifies to just be
  // flagged shared outright — see shareAllMeds() in AppContext.tsx.
  const shareAllCount = useMemo(() => state.meds.filter((m) => m.active && !isSharedMed(m)).length, [state.meds]);

  // Count for "จัดหมวดหมู่ยาทั้งหมดอัตโนมัติ" — how many currently-uncategorized meds the
  // keyword engine (data/categorySuggest.ts) can actually put a category on right now. Meds
  // that already have a category, or whose name matches nothing in the keyword list, don't
  // count — see autoCategorizeAll() in AppContext.tsx for the same exact rule applied to the
  // real bulk write.
  const autoCategorizableCount = useMemo(
    () => state.meds.filter((m) => !m.category && suggestCategoryId(m.name)).length,
    [state.meds],
  );

  // Same rule as autoCategorizableCount above, for "แยกประเภทการให้ยาอัตโนมัติ" — see
  // autoRouteAll() in AppContext.tsx for the exact matching logic applied to the real bulk write.
  const autoRoutableCount = useMemo(
    () => state.meds.filter((m) => !m.route && suggestRoute(m)).length,
    [state.meds],
  );

  // Category counts computed BEFORE the category tab itself narrows anything — so each chip
  // can show how many meds are in that group under the current status/ward/search filters,
  // which is the whole point ("บางกลุ่มจ่ายออกเยอะ บางกลุ่มใช้น้อย"): the counts are what let
  // someone spot a high-volume group vs. a rarely-touched one at a glance, before even tapping.
  // "Max=Min=1" diagnostic: finds meds where the reorder point (Min) has caught all the way up
  // to the shelf's own capacity (Max) — real par data either way (a hand-set floorMin, or since
  // floorMinOf()'s default-fallback is now 50% of Max — real-world request, raised from the
  // original 30% — Max=1 now defaults to Min=1 too, `Math.round(1*0.5/1)*1 = 1`), not a bug in
  // itself. But a Min that equals Max leaves genuinely zero warning room before a shelf reads
  // "ต้องเติมด่วน", so it's worth being able to find at a glance instead of opening each med's
  // edit form one by one.
  const parOneOnly = filter === 'parOne';
  const parOneCount = useMemo(
    () => state.meds.filter((m) => m.active && m.parFloor === 1 && floorMinOf(m) === 1).length,
    [state.meds],
  );

  // Count for the "⏸ ขาดชั่วคราว" diagnostic filter — same shape as parOneCount above, for
  // meds currently flagged isOnStockHold() (see MedsScreen's "ยาขาดชั่วคราว" action/sheet).
  const onHoldOnly = filter === 'onHold';
  const onHoldCount = useMemo(
    () => state.meds.filter((m) => m.active && isOnStockHold(m)).length,
    [state.meds],
  );

  // Count for the "📋 ข้อมูลยังไม่ครบ" diagnostic filter — see missingFields()'s own doc comment
  // for exactly what counts (floor bin / substock bin / category — never packSize).
  // Real-world request: a disabled med is never getting its data completed (it's disabled —
  // nobody's restocking it), so it shouldn't compete for attention with active meds that still
  // need work. m.active here must stay in lockstep with medsBeforeWard's own 'incomplete'
  // branch below (same for onHold/parOne) — this count is what the chip itself shows, so a
  // mismatch there would make the chip's own number lie about what tapping it actually lists.
  const incompleteOnly = filter === 'incomplete';
  // Stable callbacks for the memoised <MedRow>s: the latest closures live in a ref, the object handed to rows never changes identity.
  const rowActionsRef = useRef<{ edit: (id: MedId) => void; toggle: (id: MedId) => void; del: (id: MedId) => void }>({ edit: () => {}, toggle: () => {}, del: () => {} });
  rowActionsRef.current = {
    edit: async (id) => {
      // Bug fix: switching straight from editing med A to editing med B used to skip confirmLeaveIfDirty entirely (every other close path in this
      // file — BottomSheet's own onClose, "+เพิ่มยาใหม่" — already goes through it) and silently discard A's unsaved edits. Only the "switch to a
      // different, already-open row" case needs the check — toggling the same row open/closed keeps its original no-confirm behavior.
      if (editingId && editingId !== id && !(await confirmLeaveIfDirty())) return;
      setEditingId(editingId === id ? null : id); setAddOpen(false);
    },
    toggle: (id) => { void toggleMedActive(id); },
    del: (id) => { void deleteMed(id); },
  };
  const rowActions = useMemo<MedRowActions>(() => ({
    ref: (id, el) => { rowRefs.current[id] = el; },
    hold: (id) => setHoldMedId(id),
    edit: (id) => rowActionsRef.current.edit(id),
    toggle: (id) => rowActionsRef.current.toggle(id),
    del: (id) => rowActionsRef.current.del(id),
  }), []);
  const incompleteCount = useMemo(
    () => state.meds.filter((m) => m.active && missingFields(m).length > 0).length,
    [state.meds],
  );

  // Bug fix (performance): this whole filter→filter→filter→sort→(20×filter) chain (medsBeforeWard
  // through groups below) used to be plain consts, recomputed from scratch on EVERY render of
  // this screen — not just on a search keystroke or tab change, but on any unrelated context
  // state change too (state.busy flipping during any async action anywhere, state.medsFocusId,
  // ...), since this screen re-renders whenever useApp()'s value changes at all. On a real
  // ~580-med formulary that's real, repeated work with no payoff. Memoized with the same
  // dependency shape wardCounts/catCounts below already used (and correctly relied on).
  const search = useMemo(() => drugSearch(state.meds, q), [state.meds, q]);
  const medsBeforeWard = useMemo(
    () => state.meds
      .filter((m) => (filter === 'all' ? true : filter === 'active' ? m.active : filter === 'inactive' ? !m.active : filter === 'onHold' ? m.active && isOnStockHold(m) : filter === 'incomplete' ? m.active && missingFields(m).length > 0 : m.active && m.parFloor === 1 && floorMinOf(m) === 1))
      .filter(search.has),
    [state.meds, filter, search],
  );

  // Bug fix (clarity): matchesWard() (used everywhere else — TransferScreen/ReceiveScreen/etc.)
  // deliberately puts a shared med under BOTH the "OPD" and "IPD" tab, since it really is
  // stocked on one shelf either ward draws from — correct for those actual dispensing
  // workflows. This management list is a different job (browsing/auditing the catalog, not
  // picking what to restock), where that overlap was exactly the complaint: "OPD" and "IPD"
  // here each silently included every shared med too, so the three groups were never actually
  // distinct and neither tab's count meant "OPD-only" or "IPD-only". A local, non-overlapping
  // split instead: "ร่วม OPD+IPD" (shared), "OPD" (ward-only, not shared), "IPD" (ward-only,
  // not shared) — every active/inactive med lands in exactly one of these three, so they sum
  // back up to "ทุกหอผู้ป่วย" with no double-counting.
  const wardCounts = useMemo(() => {
    const counts = { all: medsBeforeWard.length, shared: 0, opd: 0, ipd: 0 };
    medsBeforeWard.forEach((m) => {
      if (isSharedMed(m)) counts.shared++;
      else if (wardOf(m) === 'opd') counts.opd++;
      else counts.ipd++;
    });
    return counts;
  }, [medsBeforeWard]);

  const medsBeforeCat = useMemo(() => medsBeforeWard.filter((m) => {
    if (wardTab === 'all') return true;
    if (wardTab === 'shared') return isSharedMed(m);
    return !isSharedMed(m) && wardOf(m) === wardTab;
  }), [medsBeforeWard, wardTab]);

  const catCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    medsBeforeCat.forEach((m) => { const c = categoryOf(m); counts[c] = (counts[c] || 0) + 1; });
    return counts;
  }, [medsBeforeCat]);

  const meds = useMemo(
    () => medsBeforeCat
      .filter((m) => catTab === 'all' || categoryOf(m) === catTab)
      .sort((a, b) => a.name.localeCompare(b.name, 'th')),
    [medsBeforeCat, catTab],
  );

  // Grouped-by-category view of the visible list — only built (and only shown) when browsing
  // "ทุกหมวด" with nothing narrowing it down further; picking one category tab already IS the
  // narrow view, repeating its own name as a lone group header on top would be noise.
  const groups = useMemo(() => (catTab === 'all'
    ? DRUG_CATEGORIES
      .map((c) => ({ id: c.id, label: c.label, items: meds.filter((m) => categoryOf(m) === c.id) }))
      .filter((g) => g.items.length > 0)
    : null), [catTab, meds]);
  const [shownN, moreRows] = useGrowing(meds.length, ['meds', filter, wardTab, catTab, q].join('|'), 7, 24, listRef);

  const chip = (active: boolean) => ({ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--grad-brand)' : 'var(--bg-card)', color: active ? '#fff' : 'var(--ink)' });

  if (!canEdit) {
    return (
      <div style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
        <div style={{ fontSize: 12.5, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 10, padding: '10px 12px' }}>เข้าหน้านี้ไม่ได้ — การเพิ่ม/แก้ไข/ปิดใช้งาน/ลบยาสงวนไว้สำหรับ Admin เท่านั้น</div>
      </div>
    );
  }

  const bulkToolCount = [autoCategorizableCount, autoRoutableCount, shareAllCount, mergeablePairCount].filter((n) => n > 0).length;

  return (
    <div style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>

      {/* Pinned: find a drug, and the status chips. Ward and category fold behind "กรอง" (FilterRow); the first drug used to start ~690px down a phone,
          under seven rows of buttons. */}
      <div className="sticky-bar meds-bar">
        <FilterRow
          search={<SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อยา" />}
          extra={<button onClick={() => openScanSearch('viewMed')} className="frow-scan" title="สแกน QR ดูข้อมูลยา" aria-label="สแกน QR ดูข้อมูลยา"><Glyph e="scan" size={22} /></button>}
          active={[
            ...(wardTab !== 'all' ? [{ label: wardTab === 'shared' ? 'ร่วม OPD+IPD' : 'เฉพาะ ' + wardTab.toUpperCase(), clear: () => reorder(() => setWardTab('all')) }] : []),
            ...(catTab !== 'all' ? [{ label: categoryLabel(catTab), clear: () => reorder(() => setCatTab('all')) }] : []),
          ]}
        >
          {/* Bug fix (clarity): "OPD"/"IPD" used to each silently include every shared med too (see wardCounts's doc comment above) — split into 4
              non-overlapping groups so each count means what its label says. */}
          <div className="frow-grp" role="group" aria-label="หอผู้ป่วย">
            <button className="chip" style={{ ...chip(wardTab === 'all') }} onClick={() => reorder(() => setWardTab('all'))}>ทุกหอผู้ป่วย ({wardCounts.all})</button>
            <button className="chip" style={{ ...chip(wardTab === 'shared') }} onClick={() => reorder(() => setWardTab('shared'))}>ร่วม OPD+IPD ({wardCounts.shared})</button>
            <button className="chip" style={{ ...chip(wardTab === 'opd') }} onClick={() => reorder(() => setWardTab('opd'))}>OPD ({wardCounts.opd})</button>
            <button className="chip" style={{ ...chip(wardTab === 'ipd'), ...(wardTab === 'ipd' ? { background: WARD_COLOR.ipd, borderColor: WARD_COLOR.ipd, color: 'var(--ink-soft)' } : {}) }} onClick={() => reorder(() => setWardTab('ipd'))}>IPD ({wardCounts.ipd})</button>
          </div>
          <CategoryPicker value={catTab} onChange={(v) => reorder(() => setCatTab(v))} counts={catCounts} total={medsBeforeCat.length} />
        </FilterRow>
        <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, marginTop: 9, overflowX: 'auto', paddingBottom: 2 }}>
          <button className="chip" style={chip(filter === 'active')} onClick={() => reorder(() => setFilter('active'))}>ใช้งานอยู่</button>
          <button className="chip" style={chip(filter === 'inactive')} onClick={() => reorder(() => setFilter('inactive'))}>ปิดใช้งาน</button>
          <button className="chip" style={chip(filter === 'all')} onClick={() => reorder(() => setFilter('all'))}>ทั้งหมด</button>
          {/* Only shown when there is something to find — see parOneCount above. */}
          {parOneCount > 0 && (
            <button
              className="chip"
              style={chip(parOneOnly)}
              onClick={() => reorder(() => setFilter(parOneOnly ? 'active' : 'parOne'))}
            >
              Max 1 หน่วย ({parOneCount})
            </button>
          )}
          {onHoldCount > 0 && (
            <button
              className="chip"
              style={{ border: onHoldOnly ? '1px solid var(--red)' : '1px solid var(--border)', background: onHoldOnly ? 'var(--red)' : 'var(--bg-card)', color: onHoldOnly ? 'var(--ink-soft)' : 'var(--red)' }}
              onClick={() => reorder(() => setFilter(onHoldOnly ? 'active' : 'onHold'))}
            >
              {iconText('⏸ ขาดชั่วคราว (')}{onHoldCount})
            </button>
          )}
          {incompleteCount > 0 && (
            <button
              className="chip"
              style={{ border: incompleteOnly ? '1px solid var(--amber)' : '1px solid var(--border)', background: incompleteOnly ? 'var(--amber)' : 'var(--bg-card)', color: incompleteOnly ? 'var(--ink-soft)' : 'var(--amber-ink)' }}
              onClick={() => reorder(() => setFilter(incompleteOnly ? 'active' : 'incomplete'))}
            >
              {iconText('📋 ข้อมูลยังไม่ครบ (')}{incompleteCount})
            </button>
          )}
        </div>
      </div>

      <div className="meds-actions">
        <button
          onClick={async () => {
            // Closing an already-open add form, or switching away from an open (possibly
            // dirty) edit form, both go through the same confirm gate as everywhere else.
            if (!(await confirmLeaveIfDirty())) return;
            setAddOpen((v) => !v);
            setEditingId(null);
          }}
          className="btn-primary"
          style={{ padding: 13, borderRadius: 14, fontSize: 14, fontWeight: 700, minHeight: 54 }}
        >
          + เพิ่มยาใหม่
        </button>
      {/* The four whole-catalogue actions used to be full-width buttons stacked above the search box — the loudest one ("ใช้ยาทั้งหมดร่วมกัน") rewrites every
          drug and is used once, yet sat where the thumb lands. Same buttons and confirms, now folded behind one line. */}
        <details className="bulk-tools" data-testid="bulk-tools">
          <summary>
            <span className="ico-tile ico-tile--sm" data-tone="brand" aria-hidden="true"><Glyph e="spark" size={18} /></span>
            <span className="bulk-tools-txt"><b>เครื่องมือ</b><small>CSV · จัดการทั้งชุด</small></span>
            {bulkToolCount > 0 && <span className="bulk-tools-n">{bulkToolCount}</span>}
          </summary>
          <div className="bulk-tools-body">
          <p className="muted" style={{ fontSize: 12, lineHeight: 1.6, margin: '0 0 10px' }}>
            ชื่อยา ขนาด รูปแบบยา หน่วย ราคา/หน่วย par substock/หน้างาน และชั้นวาง แก้ไขได้ในที่เดียวที่นี่ — กด "แก้ไขข้อมูล" ที่รายการ หรือสแกน QR ฉลากที่ติดหน้ายา/ชั้นวางเพื่อเปิดข้อมูลรายการนั้นโดยตรง เมื่อ รพ. เพิ่มยาใหม่หรือตัดยาออกจากบัญชี ก็จัดการที่นี่เช่นกัน — ยาที่ "ปิดใช้งาน" จะไม่ขึ้นในหน้าเติมหน้างาน/รับเข้าอีก แต่ประวัติธุรกรรมเดิมยังอยู่ครบ ส่วน "ลบถาวร" ทำได้เฉพาะยาที่ยอดคงเหลือเป็น 0 แล้วเท่านั้น
          </p>
        <button
          onClick={async () => {
            const outcome = await downloadCsv([MED_LIST_HEADER, ...medListRows(state.meds)], 'รายชื่อยาในแอป_' + isoDate(Date.now()) + '.csv');
            toast(outcome === 'saved' ? 'ดาวน์โหลดรายชื่อยา ' + nf(state.meds.length) + ' รายการแล้ว' : outcome === 'declined' ? 'ยกเลิกการบันทึกไฟล์' : 'ดาวน์โหลดไม่สำเร็จ');
          }}
          className="btn-outline"
          data-testid="export-med-list"
          style={{ width: '100%', padding: '11px 14px', borderRadius: 11, fontSize: 12.5, fontWeight: 600, minHeight: 44, marginBottom: 10 }}
          title="ดาวน์โหลดรายชื่อยาทั้งหมดในแอป (รหัส ชื่อ หน่วย ใบเบิก รหัสคลัง สถานะ — ไม่มียอดคงเหลือหรือราคา) ไว้เทียบกับใบเบิก/รายการยา รพ."
        >
          {iconText('⬇️ ดาวน์โหลดรายชื่อยาทั้งหมด (CSV)')}
        </button>
          {autoCategorizableCount > 0 && (
            <button
              onClick={autoCategorizeAll}
              disabled={!!state.busy['autoCategorizeAll']}
              title="จับคู่จากชื่อยาสามัญที่ระบบรู้จัก — ยาที่ตั้งหมวดไว้แล้วจะไม่ถูกแก้ไข ยาที่ระบบไม่รู้จักชื่อจะยังไม่ถูกแตะต้อง"
              style={{ width: '100%', border: '1px solid var(--green)', background: 'var(--green-tint)', color: 'var(--green)', padding: '11px 14px', borderRadius: 11, fontSize: 12.5, fontWeight: 600, minHeight: 44, marginBottom: 10, opacity: state.busy['autoCategorizeAll'] ? 0.7 : 1 }}
            >
              {state.busy['autoCategorizeAll'] ? 'กำลังจัดหมวด…' : iconText(`🏷 จัดหมวดหมู่ยาทั้งหมดอัตโนมัติ (${autoCategorizableCount} รายการ)`)}
            </button>
          )}

          {autoRoutableCount > 0 && (
            <button
              onClick={autoRouteAll}
              disabled={!!state.busy['autoRouteAll']}
              title="จับคู่จากหน่วย/รูปแบบยาที่ระบบรู้จัก (Vial/Amp → ยาฉีด, เม็ด/แคปซูล → ยากิน, MDI/เนบูไลเซอร์ → ยาพ่น, ครีม/ขี้ผึ้ง → ยาทาภายนอก, หยอดตา/หยอดหู/ป้าย ก็แยกได้) — ยาที่ระบุไว้แล้วจะไม่ถูกแก้ไข ยาที่ระบบไม่มั่นใจจะยังไม่ถูกแตะต้อง"
              style={{ width: '100%', border: '1px solid var(--green)', background: 'var(--green-tint)', color: 'var(--green)', padding: '11px 14px', borderRadius: 11, fontSize: 12.5, fontWeight: 600, minHeight: 44, marginBottom: 10, opacity: state.busy['autoRouteAll'] ? 0.7 : 1 }}
            >
              {state.busy['autoRouteAll'] ? 'กำลังแยกประเภท…' : iconText(`💊 แยกประเภทการให้ยาทั้งหมดอัตโนมัติ (${autoRoutableCount} รายการ)`)}
            </button>
          )}
          {shareAllCount > 0 && (
            <button
              onClick={shareAllMeds}
              disabled={!!state.busy['shareAllMeds']}
              className="btn-outline"
              style={{ width: '100%', padding: '11px 14px', borderRadius: 11, fontSize: 12.5, fontWeight: 600, minHeight: 44, marginBottom: 8, opacity: state.busy['shareAllMeds'] ? 0.7 : 1 }}
            >
              {state.busy['shareAllMeds'] ? 'กำลังตั้งค่า…' : iconText(`🔗 ใช้ยาทั้งหมดร่วมกันทั้ง OPD/IPD เลย (${shareAllCount} รายการ)`)}
            </button>
          )}
          {mergeablePairCount > 0 && (
            <button
              onClick={mergeAllWardPairs}
              disabled={!!state.busy['mergeAllWardPairs']}
              style={{ width: '100%', border: '1px solid var(--green)', background: 'transparent', color: 'var(--green)', padding: '11px 14px', borderRadius: 11, fontSize: 12.5, fontWeight: 600, minHeight: 44, marginBottom: 10, opacity: state.busy['mergeAllWardPairs'] ? 0.7 : 1 }}
            >
              {state.busy['mergeAllWardPairs'] ? 'กำลังรวมสต็อก…' : iconText(`🔗 รวมสต็อก OPD+IPD ที่แยกเป็นคนละรายการอยู่ (${mergeablePairCount} คู่)`)}
            </button>
          )}
          </div>
        </details>
      </div>

      <BottomSheet open={addOpen} onClose={async () => { if (await confirmLeaveIfDirty()) setAddOpen(false); }} title="เพิ่มยาใหม่">
        <MedForm
          heading={null}
          initial={blankForm()}
          submitLabel="บันทึก"
          onCancel={() => setAddOpen(false)}
          onSubmit={async (v) => {
            // Bug fix (flow friction): this used to close the sheet right after firing addMed,
            // regardless of outcome — a failure (network error, permission check) left the
            // toast as the only feedback while every field just typed (name, dosage form,
            // price, bins, par levels, ...) was already gone, forcing a full re-entry to retry.
            // Now only closes once addMed actually confirms success.
            const ok = await addMed({ name: v.name, dosageForm: v.dosageForm, unit: v.unit, price: parseFloat(v.price) || 0, had: v.had, fridge: v.fridge, bin: v.bin, binSub: v.binSub || undefined, parSub: parseInt(v.parSub, 10) || 0, parFloor: parseInt(v.parFloor, 10) || 0, floorMin: v.floorMin.trim() === '' ? undefined : parseInt(v.floorMin, 10) || 0, subMin: v.subMin.trim() === '' ? undefined : parseInt(v.subMin, 10) || 0, ward: v.shared ? 'opd' : v.ward, noSubstock: v.noSubstock, volatility: parseFloat(v.volatility) || 1.1, shared: v.shared, binIpd: v.shared ? v.binIpd : undefined, category: v.category || undefined, packSize: parseInt(v.packSize, 10) || undefined, route: v.route || undefined, hosxpAliases: parseHosxpAliases(v.hosxpAliases, v.name), whCode: v.whCode.trim() || undefined, reqCategory: v.reqCategory || undefined });
            if (ok) setAddOpen(false);
          }}
        />
      </BottomSheet>

      {parOneOnly && (
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 10, background: 'var(--bg-subtle)', borderRadius: 10, padding: '9px 11px' }}>
          ยา {parOneCount} รายการนี้วางบนชั้นได้ 1 หน่วย (Max 1) จึงแจ้งเติมเมื่อชั้นหมด (Min 1) — ปกติสำหรับยาที่ใช้น้อยมาก
          ถ้ายาตัวไหนใช้บ่อยกว่านั้น แตะเพื่อเพิ่ม Max
        </div>
      )}
      {onHoldOnly && (
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.6, marginBottom: 10, background: 'var(--red-bg)', color: 'var(--red)', borderRadius: 10, padding: '9px 11px' }}>
          ยา {onHoldCount} รายการนี้ถูกทำเครื่องหมาย "ขาดชั่วคราว" ไว้ — ระบบจะไม่แนะนำเบิกจากคลังใหญ่
          รายการเหล่านี้จนกว่าจะกด "ยกเลิกขาดชั่วคราว" (เมื่อมีของเข้ามาจริง) แตะยาแต่ละตัวด้านล่างเพื่อ
          ดูเหตุผล/วันที่คาดว่าจะมีของ หรือยกเลิกสถานะได้เลย
        </div>
      )}
      {incompleteOnly && (
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.6, marginBottom: 10, background: 'var(--amber-bg)', color: 'var(--amber-ink)', borderRadius: 10, padding: '9px 11px' }}>
          ยา {incompleteCount} รายการนี้ยังขาดข้อมูลสำคัญ — หมวดใบเบิก, Max, par, ราคา, รหัสชั้นหน้างาน, รหัสชั้น substock
          (เฉพาะยาที่มี substock), หมวดกลุ่มยา หรือประเภทการให้ยา (ยากิน/ยาฉีด) ยังไม่ได้กรอกไว้
          ทำให้ฟีเจอร์ที่ต้องใช้ข้อมูลนี้ (เช่น ป้ายบอกตำแหน่งหยิบบนหน้าเติมหน้างาน, การจัดกลุ่มยากิน/
          ยาฉีด) ใช้งานไม่ได้เต็มที่สำหรับยาตัวนี้ — ดูรายละเอียดว่าขาดอะไรใต้ชื่อยาแต่ละตัวด้านล่าง
          แล้วกรอกตรงนั้นได้เลย หรือแตะ "แก้ไขข้อมูล" เพื่อกรอกให้ครบ
        </div>
      )}

      {filter === 'inactive' && meds.length > 0 && (
        <button
          onClick={() => deleteAllInactiveMeds(meds.map((m) => m.id))}
          disabled={!!state.busy['deleteAllInactiveMeds']}
          style={{ width: '100%', border: '1px solid var(--red)', background: 'var(--red-bg)', color: 'var(--red)', padding: '11px 14px', borderRadius: 11, fontSize: 13, fontWeight: 600, minHeight: 46, marginBottom: 10, opacity: state.busy['deleteAllInactiveMeds'] ? 0.7 : 1 }}
        >
          {/* Bug fix (misleading count): this used to show meds.length — every inactive med in
              the current filter, regardless of remaining stock — but deleteAllInactiveMeds()
              (AppContext.tsx) only ever actually deletes the subset with floor===0 AND
              subQty===0; a med with leftover stock is silently skipped (the confirm dialog it
              opens is already correct about this, listing the real removable count and calling
              out how many are blocked). The BUTTON itself — what an admin reads and decides to
              tap on before ever reaching that dialog — still overstated how many meds would
              actually be purged. Mirrors deleteAllInactiveMeds' own `removable` filter exactly. */}
          {state.busy['deleteAllInactiveMeds'] ? 'กำลังลบ…' : `ลบยาที่ปิดใช้งานและยอดเป็น 0 ทั้งหมดออกจากระบบถาวร (${meds.filter((m) => m.floor === 0 && sub(m.id) === 0).length} รายการ)`}
        </button>
      )}

      <NearSpelling show={search.fuzzy && meds.length > 0} q={q} />
      <div ref={listRef} className="card stagger meds-list" style={{ overflow: 'hidden' }}>
        {/* Category headers only render in the "ทุกหมวด" view — picking one category tab
            above is already the narrowed view, so repeating that same name as a lone header
            here would just be noise. groups (when present) determines display order, which
            is DRUG_CATEGORIES' own order rather than plain alphabetical. */}
        {(groups ? groups.flatMap((g) => g.items.map((m, i) => ({ m, header: i === 0 ? g : null }))) : meds.map((m) => ({ m, header: null })))
          .slice(0, shownN)
          .map(({ m, header }) => {
          return <MedRow key={m.id} m={m} header={header} subQ={sub(m.id)} isEditing={editingId === m.id} parOneOnly={parOneOnly} incompleteOnly={incompleteOnly} actions={rowActions} />;
        })}
        {meds.length === 0 && <EmptyState icon="💊" title="ไม่พบยาที่ค้นหา" sub="ลองเปลี่ยนคำค้นหา หรือสลับตัวกรองสถานะ/หอผู้ป่วยด้านบน" />}
      </div>
      {moreRows}

      {/* Bug fix (reported live: "จะแก้ไขรายการยาแต่ขึ้นแบบนี้ใช้ยากมาก" — screenshot showed the
          edit sheet rendering as a small clipped box overlapping the list instead of a real
          full-screen sheet). This one instance used to live INSIDE each row, inside the
          `overflow: hidden` list card above — every other BottomSheet in this file/app (see
          "เพิ่มยาใหม่" above) renders at the screen's top level instead, which is exactly what
          makes BottomSheet's own position:absolute;inset:0 trick reach all the way up to
          .app-shell (see its doc comment). Nested inside overflow:hidden, that trick still finds
          the same faraway containing block, but the intervening overflow:hidden ancestor clips
          the rendered box down to the list card's own small bounds — one instance shared across
          rows, keyed by editingId, fixes it the same way addOpen's sheet already works right. */}
      {(() => {
        const editingMed = editingId ? state.meds.find((x) => x.id === editingId) : null;
        if (!editingMed) return null;
        const m = editingMed;
        return (
          <BottomSheet open={true} onClose={async () => { if (await confirmLeaveIfDirty()) setEditingId(null); }} title={'แก้ไขข้อมูล: ' + m.name}>
            <MedForm
              // Bug fix (wrong-med data corruption): this sheet is one shared instance across
              // every row (see the comment above), so switching editingId from med A straight
              // to med B without this key left React reusing the same <MedForm> instance —
              // useState(initial) only ever consumes `initial` on first mount, so the form kept
              // showing A's (possibly half-edited) field values while onSubmit's closure had
              // already moved on to B. Saving then wrote A's stale values onto B's Firestore
              // doc. Keying by the edited med's id forces a real remount — and a fresh
              // useState(initial) read — every time editingId changes to a different med.
              key={editingId}
              heading={null}
              initial={formFromMed(m)}
              submitLabel="บันทึกการแก้ไข"
              // Real-world request: "ข้อมูลว่าจำนวนที่ชั้นวางยาตอนนี้สามารถอยู่ได้กี่วันก็มีความ
              // สำคัญ เพื่อใช้ในการประเมินว่ายาควรได้รับการเติมหรือยัง" — only meaningful for an
              // existing med with real floor+substock data (daysOfStockLeft already returns null
              // with no used30 history), so never passed for the blank "เพิ่มยาใหม่" form below.
              currentDaysLeft={daysOfStockLeft(state, m)}
              explainMed={m}
              selfId={m.id}
              onCancel={() => setEditingId(null)}
              onSubmit={async (v) => {
                // Bug fix (flow friction): same fix as addMed's own onSubmit above — this used
                // to close the sheet right after firing updateMedFull regardless of outcome, so
                // a failure (network error, permission check) lost every edited field with only
                // a toast to show for it. Now only closes once the save actually confirms success.
                const ok = await updateMedFull(m.id, { name: v.name, dosageForm: v.dosageForm, unit: v.unit, price: parseFloat(v.price) || 0, had: v.had, fridge: v.fridge, bin: v.bin, binSub: v.binSub || undefined, parSub: parseInt(v.parSub, 10) || 0, parFloor: parseInt(v.parFloor, 10) || 0, floorMin: v.floorMin.trim() === '' ? undefined : parseInt(v.floorMin, 10) || 0, subMin: v.subMin.trim() === '' ? undefined : parseInt(v.subMin, 10) || 0, shelfCap: parseInt(v.shelfCap, 10) || undefined, parLocked: v.parLocked, ward: v.shared ? 'opd' : v.ward, noSubstock: v.noSubstock, volatility: parseFloat(v.volatility) || 1.1, shared: v.shared, binIpd: v.shared ? v.binIpd : undefined, category: v.category || undefined, packSize: parseInt(v.packSize, 10) || undefined, route: v.route || undefined, hosxpAliases: parseHosxpAliases(v.hosxpAliases, v.name), whCode: v.whCode.trim() || undefined, reqCategory: v.reqCategory || undefined }, editBaselineRef.current);
                if (ok) setEditingId(null);
              }}
              // ยาชื่อเดียวกันที่แยกรายการไว้คนละ ward (คนละ Firestore doc ตามหลักการออกแบบ
              // เดิม) มักมีชั้นวางคนละที่ ให้แก้ชั้นวางของอีกฝั่งได้จากฟอร์มนี้เลยเพื่อความ
              // สะดวก โดยยังเป็นคนละ field ที่บันทึกแยก (setMedBin เขียนทันทีแบบ debounce
              // เหมือนช่องอื่นๆ) — ใช้ได้เฉพาะยาที่ "ยังไม่รวมสต็อก" เท่านั้น (ถ้ารวมแล้ว
              // isSharedMed(m) เป็น true ฟอร์มจะโชว์ชั้นวางสองรหัสของ record เดียวแทน ไม่ต้อง
              // หา sibling อีก — และ record คู่เดิมที่ปิดใช้งานไปหลังรวม ก็ไม่ควรโผล่มาให้แก้)
              sibling={isSharedMed(m) ? undefined : state.meds.find((x) => x.id !== m.id && x.active && x.name === m.name && wardOf(x) !== wardOf(m))}
              onSiblingBinChange={(siblingId, val) => setMedBin(siblingId, val)}
              onMerge={(siblingId) => mergeWardMeds(m.id, siblingId)}
              mergeBusy={!!state.busy['mergeWardMeds:' + m.id]}
            />
          </BottomSheet>
        );
      })()}

      {(() => {
        const m = holdMedId ? state.meds.find((x) => x.id === holdMedId) : null;
        if (!m) return null;
        const held = isOnStockHold(m);
        return (
          <BottomSheet open={true} onClose={() => setHoldMedId(null)} title={(held ? 'ยกเลิกขาดชั่วคราว: ' : 'ทำเครื่องหมายขาดชั่วคราว: ') + m.name}>
            <StockHoldForm
              key={holdMedId}
              med={m}
              inSub={sub(m.id)}
              onCancel={() => setHoldMedId(null)}
              onStart={async (reason, expectedReturnAt) => { await startStockHold(m.id, reason, expectedReturnAt); setHoldMedId(null); }}
              onEnd={async (note) => { await endStockHold(m.id, note); setHoldMedId(null); }}
            />
          </BottomSheet>
        );
      })()}
    </div>
  );
}

/** The one place every editable fact about a med lives — name+strength, dosage form, unit,
 * price, high-alert flag, shelf/bin, and both par levels — used both for "เพิ่มยาใหม่" (blank)
 * and a row's "แก้ไขข้อมูล" (pre-filled), so there's exactly one form to keep in sync. */
interface FormSection { id: string; icon: string; label: string; todo: string[] }
function FormSec({ s }: { s: FormSection }) {
  return <div className="mf-sec" data-sec={s.id}><Glyph e={s.icon} size={17} /><b>{s.label}</b>{s.todo.length > 0 && <small>ยังไม่ได้กรอก: {s.todo.join(' · ')}</small>}</div>;
}

/** While the name is typed: drugs already in the app that match it. A second record of the same drug splits its stock and makes HOSxP names ambiguous. */
function SimilarMeds({ name, selfId }: { name: string; selfId?: MedId | undefined }) {
  const { state } = useApp();
  const hits = useMemo(() => {
    if (!/[A-Za-z\u0E00-\u0E7F]{4,}/.test(name)) return [];
    if (selfId) return state.meds.filter((m) => m.id !== selfId && hosxpNameKey(m.name) === hosxpNameKey(name) && wardOf(m) === wardOf(state.meds.find((x) => x.id === selfId) ?? m)).slice(0, 3); // editing: only a real clash, not the other strengths
    const s = drugSearch(state.meds, name);
    return state.meds.filter((m) => m.id !== selfId && s.has(m)).sort((a, b) => s.rank(b) - s.rank(a)).slice(0, 3);
  }, [name, selfId, state.meds]);
  if (!hits.length) return null;
  return (
    <div className="mf-same" role="status" data-testid="similar-meds">
      <b>มียาชื่อคล้ายกันในแอปแล้ว — ตรวจก่อนว่าไม่ใช่ตัวเดียวกัน</b>
      {hits.map((m) => <div key={m.id}><MedDot code={m.code} /> <span><MedText m={m} /></span><small>{m.code}{m.active ? '' : ' · ปิดใช้งานอยู่ (เปิดใช้แทนการเพิ่มใหม่ได้)'}</small></div>)}
    </div>
  );
}

function MedForm({ heading, initial, submitLabel, onCancel, onSubmit, sibling, onSiblingBinChange, onMerge, mergeBusy, currentDaysLeft, explainMed, selfId }: {
  /** the drug being edited (left out of the similar-name check) */
  selfId?: MedId;
  heading: string | null;
  /** The existing med being edited — enables the "ทำไมได้เลขนี้" panel (see ParExplain.tsx). Not passed for the add form. */
  explainMed?: Med | undefined;
  initial: MedFormValues;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (v: MedFormValues) => void;
  /** The same drug's other-ward record (same name, opposite ward), if one exists — lets its
   * shelf code be edited right here instead of having to search it up as a separate row. */
  sibling?: Med | undefined;
  onSiblingBinChange?: (siblingId: MedId, val: string) => void;
  /** Folds `sibling`'s real stock into this med as one pooled OPD/IPD record — see
   * mergeWardMeds() in AppContext.tsx. Only offered when a sibling exists. */
  onMerge?: (siblingId: MedId) => void;
  /** True while this exact pair's mergeWardMeds() Firestore batch is in flight — a real write,
   * not instant, so the button shows "กำลังรวม…"/disables itself same as every other commit
   * button in the app instead of looking inert on a slow connection. */
  mergeBusy?: boolean;
  /** Real-world request: "ข้อมูลว่าจำนวนที่ชั้นวางยาตอนนี้สามารถอยู่ได้กี่วันก็มีความสำคัญ เพื่อใช้
   * ในการประเมินว่ายาควรได้รับการเติมหรือยัง" — daysOfStockLeft(state, m) computed by the caller
   * (MedsScreen already has `state` in scope; this form doesn't). undefined/omitted for the blank
   * "เพิ่มยาใหม่" form (a brand-new med has no real floor/substock history to project from yet). */
  currentDaysLeft?: number | null;
}) {
  const { state, setFormDirty } = useApp();
  const [v, setV] = useState<MedFormValues>(initial);
  const set = <K extends keyof MedFormValues>(k: K, val: MedFormValues[K]) => setV((s) => ({ ...s, [k]: val }));
  // A Min/Max typed by hand is a decision the figures cannot see: lock it, or the next weekly update would quietly undo it.
  const setPar = (k: 'parSub' | 'parFloor' | 'floorMin', raw: string) => setV((s) => ({ ...s, [k]: digitsOnly(raw), ...(explainMed && state.autoPar ? { parLocked: true } : {}) }));
  // Bug fix: tapping a different bottom-nav tab while this form was open (e.g. a reflex tap on
  // "หน้าหลัก") used to unmount it instantly with zero warning — every field typed so far just
  // vanished. go() (AppContext.tsx) now asks for confirmation first whenever this is true.
  // Cleared on unmount too, so a stale `true` can never outlive the form itself (e.g. after a
  // successful save unmounts this component via the parent closing the edit panel).
  useEffect(() => {
    setFormDirty(JSON.stringify(v) !== JSON.stringify(initial));
    return () => setFormDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  const suggestedCategory = suggestCategoryId(v.name);
  const suggestedRoute = suggestRoute({ name: v.name, unit: v.unit, dosageForm: v.dosageForm });
  // Bug fix: nothing stopped Min (floorMin) from being saved higher than Max (parFloor) — a
  // typo or a copy-paste mixup produces a shelf that's flagged "must refill" while ALSO already
  // over its own refill target, and every "suggested qty to add" computation downstream
  // (HomeScreen's quick-add button, TransferScreen's bump()) turns negative for it. Block the
  // save instead of letting a bad pair reach Firestore — cheap to catch here, expensive to
  // debug later as "the app shows a weird negative number".
  const parFloorNum = parseInt(v.parFloor, 10) || 0;
  const floorMinTyped = v.floorMin.trim() !== '' ? parseInt(v.floorMin, 10) || 0 : null;
  const minExceedsMax = floorMinTyped !== null && parFloorNum > 0 && floorMinTyped > parFloorNum;
  const parSubNum = parseInt(v.parSub, 10) || 0;
  const subMinTyped = v.subMin.trim() !== '' ? parseInt(v.subMin, 10) || 0 : null;
  const subMinExceedsPar = !v.noSubstock && subMinTyped !== null && parSubNum > 0 && subMinTyped > parSubNum;
  const formRef = useRef<HTMLDivElement>(null);
  // same fields as missingFields() — so the "ข้อมูลยังไม่ครบ" list and the form point at the same gaps
  const sections: FormSection[] = [
    { id: 'info', icon: '💊', label: 'ข้อมูลยา', todo: [...(v.name.trim() ? [] : ['ชื่อยา']), ...(isRealUnit(v.unit) ? [] : ['หน่วย']), ...(v.reqCategory ? [] : ['หมวดใบเบิก']), ...(v.category && v.category !== UNCATEGORIZED ? [] : ['หมวดกลุ่มยา']), ...(v.route ? [] : ['ประเภทการให้ยา'])] },
    { id: 'place', icon: '🏥', label: 'ราคา · ชั้นวาง', todo: [...(parseFloat(v.price) > 0 ? [] : ['ราคา']), ...(v.bin.trim() ? [] : ['ชั้นวาง']), ...(v.noSubstock || v.binSub.trim() ? [] : ['ชั้น substock'])] },
    { id: 'par', icon: '📐', label: 'Min / Max / par', todo: [...(parFloorNum > 0 ? [] : ['Max หน้างาน']), ...(v.noSubstock || parSubNum > 0 ? [] : ['par substock'])] },
    { id: 'more', icon: '📦', label: 'กล่อง · คุณสมบัติ', todo: [] },
  ];
  const setShared = (on: boolean) => setV((s) => ({ ...s, shared: on, binIpd: on ? s.binIpd : '' }));
  const chip = (active: boolean) => ({ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--grad-brand)' : 'var(--bg-card)', color: active ? '#fff' : 'var(--ink)' });

  return (
    <div className="card mf" ref={formRef} style={{ padding: 13, marginBottom: 14, animation: 'fade .16s var(--ease-out)' }}>
      {heading && <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 10 }}>{heading}</div>}
      <nav className="mf-nav" aria-label="ส่วนของฟอร์ม">
        {sections.map((x) => (
          <button key={x.id} type="button" onClick={() => formRef.current?.querySelector('[data-sec="' + x.id + '"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' })} data-todo={x.todo.length ? '1' : undefined} title={x.todo.length ? 'ยังไม่ได้กรอก: ' + x.todo.join(', ') : undefined}>
            <Glyph e={x.icon} size={16} /> {x.label}{x.todo.length > 0 && <i aria-label={'ยังไม่ได้กรอก ' + x.todo.length + ' ช่อง'}>{x.todo.length}</i>}
          </button>
        ))}
      </nav>
      <FormSec s={sections[0]!} />
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>ชื่อยา + ขนาด (เช่น Enalapril 5 mg)</span>
        <input value={v.name} onChange={(e) => set('name', e.target.value)} style={inputStyle} />
      </label>
      <SimilarMeds name={v.name} selfId={selfId} />
      {/* Real-world request: ใบเบิกยาเดิม (ก่อนใช้แอพนี้) เป็นข้อมูลใน Google Sheet ที่มีรหัสยาของ
          คลังยาใหญ่เอง — คนละรหัสกับ m.code ด้านบน (แอพสร้างให้เองอัตโนมัติ คลังไม่ได้ใช้จริง) ดู
          Med.whCode's own doc comment (types.ts). Free text เพราะยาบางตัวยังไม่มีรหัสนี้ — ไม่บังคับ
          กรอก. */}
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>รหัสยาคลังใหญ่ (ถ้ามี)</span>
        <input value={v.whCode} onChange={(e) => set('whCode', e.target.value)} placeholder="รหัสที่คลังยาใหญ่ใช้เบิก" style={inputStyle} />
      </label>
      {/* Real-world request: "เดิมการปริ้นใบเบิก จะปริ้นจาก gg sheet...อยากให้แอพสามารถปริ้นออกมาโดย
          ข้อมูลจากการปริ้นแบบเดิมยังครบ" — see Med.reqCategory's own doc comment (types.ts) for why
          this is a separate field from ประเภทการให้ยา above (ยากิน covers both เม็ดและน้ำ, which the
          hospital's own 4 paper sheets always split). Usually set automatically by
          scripts/backfill-req-categories.mjs from the sheet's own data; this is the manual
          override/first-time-entry path — no auto-suggestion button, since the user explicitly
          asked for the sheet's own category, never a guess from รูปแบบยา/หน่วย. */}
      <div style={{ marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>หมวดใบเบิกจากคลัง (เม็ด/น้ำ/ฉีด/ภายนอก)</span>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {REQ_CATEGORIES.map((c) => (
            <button key={c.id} type="button" className="chip" style={chip(v.reqCategory === c.id)} onClick={() => set('reqCategory', v.reqCategory === c.id ? '' : c.id)}>{iconText(c.label, 17)}</button>
          ))}
        </div>
      </div>
      <label style={{ display: 'block', marginBottom: v.category ? 9 : 5 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>หมวดกลุ่มยา</span>
        <select value={v.category} onChange={(e) => set('category', e.target.value)} style={{ ...inputStyle, appearance: 'auto' as const }}>
          <option value="">— ยังไม่ระบุหมวด —</option>
          {DRUG_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      {/* Suggested from the drug's own name (see data/categorySuggest.ts) — never applied on
          its own, only offered as a one-tap accept, so a wrong guess never silently lands on
          a real med. Only shown while the category is still blank; picking anything (this
          suggestion or a manual choice) hides it. */}
      {!v.category && suggestedCategory && (
        <button
          type="button"
          onClick={() => set('category', suggestedCategory)}
          style={{ display: 'block', width: '100%', textAlign: 'left', border: '1px dashed var(--green)', background: 'var(--green-tint)', color: 'var(--green)', borderRadius: 9, padding: '7px 10px', fontSize: 11.5, fontWeight: 600, marginBottom: 9 }}
        >
          ระบบแนะนำหมวด: {categoryLabel(suggestedCategory)} — แตะเพื่อใช้
        </button>
      )}
      <div className="grid-2" style={{ marginBottom: 9 }}>
        <label>
          <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>รูปแบบยา</span>
          <input value={v.dosageForm} onChange={(e) => set('dosageForm', e.target.value)} placeholder="เช่น Tablet" style={inputStyle} />
        </label>
        <label>
          <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>หน่วย</span>
          <input value={v.unit} onChange={(e) => set('unit', e.target.value)} placeholder="เช่น เม็ด" style={inputStyle} />
        </label>
      </div>
      {/* Real-world request: "แยกยากินกับยาฉีด...เพื่อง่ายต่อการเบิกยาจริงหน้างาน" — see
          Med.route's own doc comment for why this is an explicit field, not inferred on the fly
          from รูปแบบยา/หน่วย above. */}
      <div style={{ marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>ประเภทการให้ยา</span>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {ROUTES.map((r) => (
            <button key={r.id} type="button" className="chip" style={chip(v.route === r.id)} onClick={() => set('route', v.route === r.id ? '' : r.id)}>{iconText(r.label)}</button>
          ))}
        </div>
        {/* Suggested from unit/รูปแบบยา/name (see data/routeSuggest.ts) — same "one-tap accept,
            never auto-applied" convention as the category suggestion above; only shown while
            still unset. */}
        {!v.route && suggestedRoute && (
          <button
            type="button"
            onClick={() => set('route', suggestedRoute)}
            style={{ display: 'block', width: '100%', textAlign: 'left', border: '1px dashed var(--green)', background: 'var(--green-tint)', color: 'var(--green)', borderRadius: 9, padding: '7px 10px', fontSize: 11.5, fontWeight: 600, marginTop: 7 }}
          >
            ระบบแนะนำ: {iconText(routeLabel(suggestedRoute))} — แตะเพื่อใช้
          </button>
        )}
      </div>
      {/* Real-world request: "อยากให้มีระบบตรวจชื่อยาจากใบ hosxp และชื่อยาจากแอพที่แม่นยำมากกว่านี้" —
          see Med.hosxpAliases's own doc comment for why this exists and why it's still exact-match
          only (no fuzzy guessing). Free text, one name per line — matchHosxpMed() normalizes each
          the same way it normalizes `name` itself. */}
      <div style={{ marginBottom: 9 }}>
        <label style={{ display: 'block' }}>
          <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
            ชื่อที่ไฟล์ HOSxP อาจใช้เรียกยานี้ (ถ้ามี)
          </span>
          <textarea
            value={v.hosxpAliases}
            onChange={(e) => set('hosxpAliases', e.target.value)}
            rows={2}
            placeholder={'หนึ่งชื่อต่อบรรทัด เช่น\nPCM 500\nParacet 500mg'}
            style={{ ...inputStyle, resize: 'vertical' as const }}
          />
        </label>
        {/* Outside the <label> on purpose — nested inside it, this trailing explanation would
            become PART of the field's accessible name (getByLabelText computes a label's
            accessible name from ALL its text content, not just the leading span), silently
            breaking every test/screen-reader lookup keyed on the short label text above. */}
        <span className="muted" style={{ display: 'block', fontSize: 11, marginTop: 3, lineHeight: 1.4 }}>
          ใช้เมื่อไฟล์ HOSxP เขียนชื่อยานี้ไม่ตรงกับชื่อในแอพแบบที่แก้ซ้ำๆ ทุกครั้ง — ยังต้องตรงกันเป๊ะ
          (ไม่สนตัวพิมพ์เล็ก/ใหญ่และช่องว่าง) ไม่ใช่การเดาแบบคลุมเครือ
        </span>
      </div>
      <FormSec s={sections[1]!} />
      <div className="grid-2" style={{ marginBottom: 9 }}>
        <label>
          <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>ราคา/หน่วย (บาท)</span>
          <input value={v.price} onChange={(e) => set('price', e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" style={inputStyle} />
        </label>
        <label>
          <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
            {v.fridge
              ? (v.noSubstock ? '🧊 ตำแหน่งตู้เย็น (ตำแหน่งเดียว — ไม่มี substock)' : '🧊 ตำแหน่งตู้เย็น (บริการ)')
              : v.shared ? 'ชั้นวาง (OPD)' : v.ward === 'ipd' ? 'ชั้นวาง (IPD)' : 'ชั้นวาง (OPD)'}
          </span>
          {v.fridge ? (
            // A noSubstock fridge med (e.g. OPV — lives ONLY in a service fridge, or a
            // rarely-used vaccine dispensed straight out of the storage fridge, never moved to
            // a service position) has just ONE real position, and it could be either kind of
            // fridge — offer the full FRIDGE_LOCS list here instead of assuming it's always a
            // service code the way the normal 2-stage (คลัง→บริการ) case does.
            <FridgeCodeField value={v.bin} onChange={(val) => set('bin', val)} options={v.noSubstock ? FRIDGE_LOCS : FRIDGE_SVC_OPTS} style={!v.shared && v.ward === 'ipd' ? { borderColor: WARD_COLOR.ipd } : {}} />
          ) : (
            <input value={v.bin} onChange={(e) => set('bin', sanitizeBin(e.target.value))} placeholder="เช่น J4 หรือ ตู้ยา-1" style={{ ...inputStyle, textTransform: 'uppercase' as const, ...(!v.shared && v.ward === 'ipd' ? { borderColor: WARD_COLOR.ipd } : {}) }} />
          )}
        </label>
      </div>
      {/* Bug fix (usability): "เฉพาะ IPD" used to only be reachable by first unticking "ใช้ยอด
          ร่วมกัน" (on by default) and THEN picking a ward — two steps to get to a mode that's
          actually the common case for a lot of injectables (kept in a locked IPD cabinet, never
          on the OPD shelf at all). One direct 3-way choice up front instead — เฉพาะ IPD is now
          a single tap, same as เฉพาะ OPD and ใช้ร่วมกัน. */}
      <div style={{ marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>การใช้ชั้นวาง</span>
        <div style={{ display: 'flex', gap: 7 }}>
          {!sibling && (
            <button type="button" onClick={() => setShared(true)} style={{ flex: 1, border: v.shared ? '1px solid ' + WARD_COLOR.opd : '1px solid var(--border)', background: v.shared ? WARD_BG.opd : 'var(--bg-card)', color: v.shared ? WARD_COLOR.opd : 'var(--ink)', padding: '9px 4px', borderRadius: 9, fontSize: 12, fontWeight: 600, minHeight: 42 }}>ใช้ร่วมกัน<br />OPD+IPD</button>
          )}
          <button type="button" onClick={() => setV((s) => ({ ...s, shared: false, binIpd: '', ward: 'opd' }))} style={{ flex: 1, border: !v.shared && v.ward === 'opd' ? '1px solid ' + WARD_COLOR.opd : '1px solid var(--border)', background: !v.shared && v.ward === 'opd' ? WARD_BG.opd : 'var(--bg-card)', color: !v.shared && v.ward === 'opd' ? WARD_COLOR.opd : 'var(--ink)', padding: '9px 4px', borderRadius: 9, fontSize: 12, fontWeight: 600, minHeight: 42 }}>เฉพาะ<br />OPD</button>
          <button type="button" onClick={() => setV((s) => ({ ...s, shared: false, binIpd: '', ward: 'ipd' }))} style={{ flex: 1, border: !v.shared && v.ward === 'ipd' ? '1px solid ' + WARD_COLOR.ipd : '1px solid var(--border)', background: !v.shared && v.ward === 'ipd' ? WARD_BG.ipd : 'var(--bg-card)', color: !v.shared && v.ward === 'ipd' ? WARD_COLOR.ipd : 'var(--ink)', padding: '9px 4px', borderRadius: 9, fontSize: 12, fontWeight: 600, minHeight: 42 }}>เฉพาะ<br />IPD</button>
        </div>
        {v.shared ? (
          <div style={{ marginTop: 7 }}>
            <label style={{ display: 'block', marginBottom: 7 }}>
              <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>{v.fridge ? '🧊 ตำแหน่งตู้เย็น (OPD — IPD)' : 'ชั้นวาง (IPD)'}</span>
              {v.fridge ? (
                <FridgeCodeField value={v.binIpd} onChange={(val) => set('binIpd', val)} options={v.noSubstock ? FRIDGE_LOCS : FRIDGE_SVC_OPTS} style={{ borderColor: WARD_COLOR.ipd }} />
              ) : (
                <input value={v.binIpd} onChange={(e) => set('binIpd', sanitizeBin(e.target.value))} placeholder="เช่น J4 หรือ ตู้ยา-1" style={{ ...inputStyle, textTransform: 'uppercase' as const, borderColor: WARD_COLOR.ipd }} />
              )}
            </label>
            <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--green)', background: 'var(--green-tint)', borderRadius: 9, padding: '8px 10px' }}>
              ใช้สต็อกร่วมกันทั้ง OPD และ IPD — หน้างาน/par/substock เป็นยอดเดียวกันหมด ต่างกันแค่รหัสชั้นวางที่แสดงตามฝั่งที่ดู (IPD หยิบยาจากชั้น OPD ตรง ๆ)
            </div>
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 7 }}>
            {v.ward === 'ipd'
              ? 'สต็อกแยกต่างหาก เฉพาะฝั่ง IPD เท่านั้น (ไม่ขึ้นชั้น OPD เลย) — เหมาะกับยาฉีดส่วนใหญ่ที่เก็บในลิ้นชักล็อก IPD โดยเฉพาะ'
              : 'สต็อกแยกต่างหาก เฉพาะฝั่ง OPD เท่านั้น (ไม่ขึ้นชั้น IPD เลย)'}
            {' '}ถ้ายาตัวนี้ IPD จัด one-day dose โดยหยิบจากชั้น OPD ตรง ๆ (สต็อกก้อนเดียวกัน ต่างแค่ชั้นวาง) ให้เลือก "ใช้ร่วมกัน OPD+IPD" แทน
          </div>
        )}
      </div>
      {sibling && onSiblingBinChange && (
        <div className="card" style={{ padding: 11, marginBottom: 9, background: 'var(--bg-subtle)' }}>
          <label style={{ display: 'block', marginBottom: onMerge ? 9 : 0 }}>
            <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
              ชั้นวาง ({wardOf(sibling) === 'opd' ? 'OPD' : 'IPD'}) — อีกรายการของยานี้ (แยกสต็อกกันอยู่)
            </span>
            <input
              value={sibling.bin}
              onChange={(e) => onSiblingBinChange(sibling.id, e.target.value)}
              placeholder="เช่น J4 หรือ ตู้ยา-1"
              style={{ ...inputStyle, textTransform: 'uppercase' as const, borderColor: WARD_COLOR[wardOf(sibling)] }}
            />
            <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 5 }}>
              บันทึกทันทีแยกจากฟอร์มนี้ (คนละรายการยาใน DB) — แก้แค่ชั้นวาง ไม่รวมสต็อก
            </div>
          </label>
          {onMerge && (
            <button
              type="button"
              onClick={() => onMerge(sibling.id)}
              disabled={mergeBusy}
              className="btn-primary"
              style={{ width: '100%', padding: '10px 12px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, opacity: mergeBusy ? 0.7 : 1 }}
            >
              {mergeBusy ? 'กำลังรวมสต็อก…' : 'รวมสต็อก OPD+IPD เป็นยอดเดียวกัน (มีถามยืนยันอีกครั้ง)'}
            </button>
          )}
        </div>
      )}
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>{v.fridge ? '🧊 ตำแหน่งตู้เย็น (คลังวัคซีน/คลังยาเย็น)' : 'ชั้นวาง substock (คลังย่อย)'}</span>
        {v.fridge ? (
          <FridgeCodeField value={v.binSub} onChange={(val) => set('binSub', val)} options={FRIDGE_STORE_OPTS} disabled={v.noSubstock} />
        ) : (
          <input
            value={v.binSub}
            onChange={(e) => set('binSub', sanitizeBin(e.target.value))}
            placeholder="เช่น A1 หรือ ชั้น-1 — ว่างไว้ถ้ายังไม่ได้กำหนด"
            disabled={v.noSubstock}
            style={{ ...inputStyle, textTransform: 'uppercase' as const, ...(v.noSubstock ? { background: 'var(--bg-subtle)', color: 'var(--muted)' } : {}) }}
          />
        )}
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>
          {v.fridge
            ? 'ตำแหน่งจัดเก็บในตู้เย็นคลังวัคซีน/คลังยา — คนละตู้กับตำแหน่งบริการด้านบน พิมพ์ฉลากตู้เย็นได้ในหน้าฉลาก QR'
            : 'รหัสชั้น/ตู้ในคลังย่อย substock — คนละรหัสกับชั้นวางหน้างานด้านบน (คนละห้อง คนละ QR) ใช้พิมพ์ฉลากชั้นวาง substock ในหน้าฉลาก QR ได้'}
        </div>
      </label>
      {/* Real-world request: "ข้อมูลว่าจำนวนที่ชั้นวางยาตอนนี้สามารถอยู่ได้กี่วันก็มีความสำคัญ
          เพื่อใช้ในการประเมินว่ายาควรได้รับการเติมหรือยัง" — shown right above the Min/Max/par
          substock inputs below, since that's exactly the decision this number is meant to
          inform. currentDaysLeft is undefined for "เพิ่มยาใหม่" (no history to project from) and
          null when the med itself has no usage history yet (daysOfStockLeft's own contract) —
          DaysLeftBadge already renders nothing for null, so only the `=== undefined` add-form
          case needs its own guard here. */}
      <FormSec s={sections[2]!} />
      {currentDaysLeft !== undefined && (
        <div className="muted" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 9 }}>
          ของที่มีอยู่ตอนนี้ (หน้างาน+substock รวมกัน) ที่อัตราการใช้ปัจจุบัน:
          {currentDaysLeft === null ? <span>ยังไม่มีสถิติการใช้พอประเมิน</span> : <DaysLeftBadge days={currentDaysLeft} />}
        </div>
      )}
      <div className="grid-2" style={{ marginBottom: 9 }}>
        <label>
          <span style={{ display: 'block', fontSize: 12, marginBottom: 4, color: PAR_LABEL_COLOR.sub, fontWeight: 700 }}>par substock</span>
          <input value={v.parSub} onChange={(e) => setPar('parSub', e.target.value)} inputMode="numeric" disabled={v.noSubstock} style={{ ...inputStyle, ...(v.noSubstock ? { background: 'var(--bg-subtle)', color: 'var(--muted)' } : {}) }} />
        </label>
        <label>
          <span style={{ display: 'block', fontSize: 12, marginBottom: 4, color: PAR_LABEL_COLOR.max, fontWeight: 700 }}>par หน้างาน (Max — เติมขึ้นถึงจุดนี้)</span>
          <input value={v.parFloor} onChange={(e) => setPar('parFloor', e.target.value)} inputMode="numeric" style={inputStyle} />
        </label>
      </div>
      {!v.noSubstock && (
        <label style={{ display: 'block', marginBottom: 9 }}>
          <span style={{ display: 'block', fontSize: 12, marginBottom: 4, color: PAR_LABEL_COLOR.sub, fontWeight: 700 }}>Min substock (เตรียมเบิกฉุกเฉิน)</span>
          <input value={v.subMin} onChange={(e) => set('subMin', digitsOnly(e.target.value))} inputMode="numeric" placeholder="ว่างไว้ = คำนวณให้ (พอใช้ราว 10 วัน)" style={inputStyle} />
          <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>substock ต่ำกว่าจุดนี้ → ขึ้นแจ้งเตือน “🚨 เตรียมเบิกฉุกเฉิน” ที่หน้าหลัก/รับเข้า (ต่ำกว่า par เฉยๆ ยังรอเบิกรอบปกติได้)</div>
          {subMinExceedsPar && (
            <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--red)', background: 'var(--red-bg)', borderRadius: 9, padding: '8px 10px', marginTop: 6 }}>
              Min substock ({nf(subMinTyped)}) สูงกว่า par substock ({nf(parSubNum)}) — ตั้งไม่เกิน par แก้ตัวเลขก่อนบันทึก
            </div>
          )}
        </label>
      )}
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span style={{ display: 'block', fontSize: 12, marginBottom: 4, color: PAR_LABEL_COLOR.min, fontWeight: 700 }}>จุดต่ำสุดต้องเติม (Min)</span>
        <input value={v.floorMin} onChange={(e) => setPar('floorMin', e.target.value)} placeholder={parFloorNum > 0 ? 'ว่างไว้ = ' + nf(floorMinOf({ parFloor: parFloorNum } as Med)) + ' (50% ของ Max ปัดเป็นเลขลงตัว)' : 'ว่างไว้ = 50% ของ Max'} inputMode="numeric" style={inputStyle} />
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>ต่ำกว่าจุดนี้คือของจริงที่ต้องเติมตอนเช้า — คนละจุดกับ Max เพราะอัตราการใช้ OPD/IPD ไม่เท่ากัน แม้ยารหัสเดียวกันก็ตั้ง Min-Max ต่างกันได้ตามชั้นวางจริง</div>
        {minExceedsMax && (
          <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--red)', background: 'var(--red-bg)', borderRadius: 9, padding: '8px 10px', marginTop: 6 }}>
            Min ({nf(floorMinTyped)}) สูงกว่า Max ({nf(parFloorNum)}) — ต้องตั้ง Min ไม่เกิน Max แก้ตัวเลขก่อนบันทึก
          </div>
        )}
      </label>
      {explainMed && !v.noSubstock && (
        <label style={{ display: 'block', marginBottom: 9 }}>
          <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4, fontWeight: 700 }}>ชั้นหน้างานจุได้ ({v.unit || 'หน่วย'})</span>
          <input data-testid="shelf-cap" value={v.shelfCap} onChange={(e) => set('shelfCap', digitsOnly(e.target.value))} inputMode="numeric" placeholder="ว่างไว้ = ยังไม่รู้" style={inputStyle} />
          <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>แอปจำจากปุ่ม “ชั้นเต็มแล้ว” ตอนเติมยา และจะไม่แนะนำให้เติมเกินนี้ · ขยายที่วางแล้ว ให้ลบตัวเลขออก</div>
        </label>
      )}
      {explainMed && state.autoPar && (
        <label data-testid="par-lock" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 9, padding: '10px 12px', borderRadius: 11, background: v.parLocked ? 'var(--amber-bg)' : 'var(--bg-subtle)', cursor: 'pointer' }}>
          <input type="checkbox" checked={v.parLocked} onChange={(e) => set('parLocked', e.target.checked)} style={{ width: 20, height: 20, flex: 'none', marginTop: 1 }} />
          <span style={{ fontSize: 12.5, lineHeight: 1.5 }}><b>ล็อก Min/Max ตัวนี้</b><span className="muted" style={{ display: 'block', fontSize: 11 }}>{v.parLocked ? 'ระบบจะไม่ปรับให้ ใช้ตัวเลขที่ทีมตั้งไว้จนกว่าจะปลดล็อก' : 'ระบบปรับให้เองทุกสัปดาห์ตามการใช้จริง ถ้าแก้ตัวเลขเอง จะล็อกให้'}</span></span>
        </label>
      )}
      {explainMed && <ParExplain med={explainMed} />}
      <FormSec s={sections[3]!} />
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>ตัวคูณเผื่อที่ทีมตั้งเอง (volatility) — ปกติไม่ต้องแก้</span>
        <input
          value={v.volatility}
          onChange={(e) => set('volatility', e.target.value.replace(/[^0-9.]/g, ''))}
          inputMode="decimal"
          style={inputStyle}
        />
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>
          ระบบคิดส่วนเผื่อจากการใช้จริงให้แล้ว ใส่<b>มากกว่า {TYPED_BUFFER_FROM}</b> (สูงสุด 3) เฉพาะเมื่ออยากให้ Max ไม่ต่ำกว่า อัตราใช้ × จำนวนวันสำรอง × ตัวเลขนี้ เช่น รู้ว่ายากำลังจะใช้เพิ่ม · ค่า {TYPED_BUFFER_FROM} ลงมาใช้เฉพาะยาใหม่ที่ประวัติยังไม่ถึง 20 วันทำการ
        </div>
      </label>
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>จำนวนต่อกล่อง (ถ้าเบิกเป็นกล่องเท่านั้น) — เว้นว่างถ้าเบิกเป็น{v.unit || 'หน่วย'}เดี่ยวได้</span>
        <input
          value={v.packSize}
          onChange={(e) => set('packSize', digitsOnly(e.target.value))}
          inputMode="numeric"
          placeholder="เช่น 100 (เม็ด/กล่อง)"
          style={inputStyle}
        />
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>
          ตั้งไว้แล้วจำนวนที่ระบบแนะนำตอนเบิกเข้า substock หรือเติมหน้างานจะปัดขึ้นให้ลงตัวเป็นกล่องเสมอ (เบิกเป็นจำนวนเต็มกล่อง ไม่มีเศษ)
        </div>
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <button onClick={() => set('had', !v.had)} className="chip" style={{ ...chip(v.had), flex: 1, textAlign: 'center' }}>{v.had ? '✓ ยา high alert' : 'ยา high alert?'}</button>
        <button
          onClick={() => set('fridge', !v.fridge)}
          className="chip"
          style={{ border: v.fridge ? '1px solid var(--fridge)' : '1px solid var(--border)', background: v.fridge ? 'var(--fridge)' : 'var(--bg-card)', color: v.fridge ? 'var(--ink-soft)' : 'var(--ink)', flex: 1, textAlign: 'center' }}
        >
          {iconText(v.fridge ? '❄ ยาตู้เย็น ✓' : '❄ ยาตู้เย็น?')}
        </button>
        <button onClick={() => set('noSubstock', !v.noSubstock)} className="chip" style={{ ...chip(v.noSubstock), flex: 1, textAlign: 'center' }}>{v.noSubstock ? '✓ ไม่มี substock' : 'ไม่มี substock?'}</button>
      </div>
      {v.noSubstock && !v.fridge && (
        <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 9, padding: '8px 10px', marginTop: -6, marginBottom: 12 }}>
          เช่น ยาน้ำ/ยาพ่น — รับยาเข้าแล้วขึ้นหน้างานทันที ไม่ต้องเติมจาก substock อีกขั้น (par substock ปิดใช้งานให้อัตโนมัติ)
        </div>
      )}
      {v.noSubstock && v.fridge && (
        <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 9, padding: '8px 10px', marginTop: -6, marginBottom: 12 }}>
          ยาตู้เย็นที่มีตำแหน่งเดียว (ไม่ผ่าน 2 ขั้น คลัง→บริการ) — เช่น อยู่แค่ตู้เย็นบริการ (OPV) หรืออยู่แค่ตู้เย็นคลังแล้วหยิบใช้จากตรงนั้นเลย
          กรอกรหัสตู้จริงที่ช่อง "ตำแหน่งตู้เย็น" ด้านบน (เลือกจาก dropdown ได้ทั้งรหัสคลังและรหัสบริการ) รับยาเข้าแล้วขึ้นตำแหน่งนั้นทันที
        </div>
      )}
      <div className="mf-foot">
        <button onClick={onCancel} className="btn-outline" style={{ flex: 1, padding: 12, borderRadius: 10, fontSize: 13.5, minHeight: 46 }}>ยกเลิก</button>
        <button onClick={() => onSubmit(v)} disabled={!v.name.trim() || minExceedsMax || subMinExceedsPar} className="btn-primary" style={{ flex: 1, padding: 12, borderRadius: 10, fontSize: 13.5, fontWeight: 600, minHeight: 46, opacity: v.name.trim() && !minExceedsMax ? 1 : 0.5 }}>{submitLabel}</button>
      </div>
    </div>
  );
}

/** "ยาขาดชั่วคราว" sheet — real-world request: a med's supply chain can break temporarily
 * (manufacturer delay/discontinuation, warehouse closed for fiscal year-end), where nothing
 * substock/floor can do fixes it until supply resumes. Starting a hold asks why (required —
 * the whole point is staff elsewhere seeing the reason at a glance, see StockHoldBanner) and
 * optionally when it's expected back; ending one offers an optional resolution note, both
 * going into the permanent audit-log history via startStockHold()/endStockHold()
 * (AppContext.tsx) — see Med.outOfStockSince's own doc comment for why this isn't a separate
 * collection. */
function StockHoldForm({ med, inSub, onCancel, onStart, onEnd }: {
  med: Med;
  inSub: number;
  onCancel: () => void;
  onStart: (reason: string, expectedReturnAt?: number) => void;
  onEnd: (note?: string) => void;
}) {
  const held = isOnStockHold(med);
  const [reason, setReason] = useState('');
  const [expectedReturn, setExpectedReturn] = useState('');
  const [endNote, setEndNote] = useState('');

  if (held) {
    const days = Math.max(0, Math.round((Date.now() - (med.outOfStockSince as number)) / 86400000));
    return (
      <div className="card" style={{ padding: 13, marginBottom: 14, animation: 'fade .16s var(--ease-out)' }}>
        <div style={{ fontSize: 12.5, lineHeight: 1.6, marginBottom: 10, background: 'var(--red-bg)', color: 'var(--red)', borderRadius: 10, padding: '9px 11px' }}>
          ขาดชั่วคราวมา {nf(days)} วัน{(() => { const d = stockHoldDetail(med); return (d.reason ? ' — เหตุผลเดิม: ' + d.reason : '') + (d.expected ? ' · คาดว่าจะมีของ ' + d.expected + (d.overdue ? ' (เลยกำหนดแล้ว)' : '') : ''); })()}
        </div>
        <label style={{ display: 'block', marginBottom: 9 }}>
          <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>หมายเหตุการยกเลิก (ถ้ามี เช่น "ได้ของจากบริษัทใหม่แล้ว")</span>
          <textarea value={endNote} onChange={(e) => setEndNote(e.target.value)} rows={2} style={{ ...inputStyle, resize: 'vertical' as const }} />
        </label>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onCancel} className="btn-outline" style={{ flex: 1, padding: 12, borderRadius: 10, fontSize: 13.5, minHeight: 46 }}>ปิด</button>
          <button onClick={() => onEnd(endNote || undefined)} className="btn-primary" style={{ flex: 1, padding: 12, borderRadius: 10, fontSize: 13.5, fontWeight: 600, minHeight: 46 }}>ยกเลิกขาดชั่วคราว</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: 13, marginBottom: 14, animation: 'fade .16s var(--ease-out)' }}>
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>เหตุผล (จำเป็น — เช่น "บริษัทเลิกผลิต รอเปลี่ยนยี่ห้อ", "จัดส่งล่าช้า", "คลังปิดสิ้นปีงบ")</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} style={{ ...inputStyle, resize: 'vertical' as const }} />
      </label>
      <label style={{ display: 'block', marginBottom: 9 }}>
        <span className="muted" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>คาดว่าจะมีของอีกครั้งวันที่ (ถ้าทราบ)</span>
        <input type="date" value={expectedReturn} onChange={(e) => setExpectedReturn(e.target.value)} style={inputStyle} />
      </label>
      <div className="muted" style={{ fontSize: 11, lineHeight: 1.6, marginBottom: 10 }}>
        เมื่อทำเครื่องหมายแล้ว ระบบจะไม่แนะนำเบิกจากคลังใหญ่ยานี้ (ทั้งในแอปและใบพิมพ์) จนกว่าจะกด
        "ยกเลิกขาดชั่วคราว" — ยอดคงเหลือจริงยังดูได้ตามปกติ และยังเติมหน้างานได้จน substock หมด
        โดยแยกไว้ในกลุ่ม “ยาขาดชั่วคราว”
      </div>
      {inSub > 0 && <div style={{ fontSize: 13, lineHeight: 1.6, marginBottom: 10, background: 'var(--amber-bg)', color: 'var(--amber-ink)', borderRadius: 10, padding: '9px 11px' }}>
        ตอนนี้ substock ยังมี {nf(inSub)} {med.unit} — ยังเติมขึ้นชั้นได้ตามปกติ ในกลุ่ม “ยาขาด” ของหน้าเติมหน้างาน
      </div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={onCancel} className="btn-outline" style={{ flex: 1, padding: 12, borderRadius: 10, fontSize: 13.5, minHeight: 46 }}>ยกเลิก</button>
        <button
          onClick={() => onStart(reason, expectedReturn ? new Date(expectedReturn).getTime() : undefined)}
          disabled={!reason.trim()}
          className="btn-primary"
          style={{ flex: 1, padding: 12, borderRadius: 10, fontSize: 13.5, fontWeight: 600, minHeight: 46, opacity: reason.trim() ? 1 : 0.5 }}
        >
          ทำเครื่องหมายขาดชั่วคราว
        </button>
      </div>
    </div>
  );
}
